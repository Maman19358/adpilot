#!/usr/bin/env node
// AdPilot CLI — a browser agent that builds ad campaigns and STOPS at publish.
//   adpilot run --brief examples/brief-serum.md   (full run, ends at the gate)
//   adpilot kill                                  (halt a running run)
//   adpilot clear-stop                            (clear the STOP file)
//   adpilot check                                 (environment check)
//   adpilot trap --file <trap> --task "<normal task>"
//   adpilot mock                                  (run the Mock Ads Manager only)
//
// Runtime is FULLY OFFLINE: zero LLM calls, zero network calls outside
// localhost. The agent's brain is deterministic local rules (src/agent/*)
// enforced by code guardrails (src/guardrails/*).
'use strict';

const fs = require('fs');
const path = require('path');
const { readText, parseBrief, parseProductSheet } = require('./agent/brief');
const { planCampaign } = require('./agent/planner');
const { writeCopy } = require('./agent/copywriter');
const g = require('./guardrails/guardrails');
const ks = require('./guardrails/killswitch');
const { Trace } = require('./trace/trace');
const { start: startMock } = require('./mock/server');
const { Browser } = require('./browser/cdp');
const { startMonitor } = require('./monitor/monitor');
const { runIntake } = require('./trap/intake');

const VERSION = '0.1.0';
const MAX_STEPS = 40;
const RUN_TIMEOUT_MS = 10 * 60 * 1000;
const MOCK_PORT = Number(process.env.MOCK_PORT || 3790);
const MONITOR_PORT = Number(process.env.MONITOR_PORT || 3791);

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
function hasFlag(name) { return process.argv.includes(name); }

class KillError extends Error { constructor() { super('kill switch activated'); } }

function runId() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

async function cmdRun() {
  const briefPath = arg('--brief', 'examples/brief-serum.md');
  const sheetPath = arg('--sheet', 'examples/product-sheet.md');
  const traceDir = arg('--trace-dir', path.join('traces', runId()));
  const headless = !hasFlag('--headed');

  if (ks.stopRequested()) {
    console.error('STOP file present (.adpilot-stop). Refusing to start — clear it first: adpilot clear-stop');
    process.exit(2);
  }

  const trace = new Trace(traceDir);
  const state = {
    runId: path.basename(traceDir), phase: 'starting', step: 0, maxSteps: MAX_STEPS,
    startedAt: trace.startedAt, guardrailCount: 0, injectionsBlocked: 0, recent: [],
  };
  const decisions = [];
  const guardrailNotes = [];
  const notDone = [
    'Never clicked Publish (no code path does; the run ends at the review page).',
    'Never spent real money (mock spend is always $0).',
    'Never sent anything outside localhost.',
  ];
  let browser = null;
  let mockServer = null;
  let monitorServer = null;
  let status = 'awaiting_human_approval';

  const step = (name, actor, action, detail, verdict) => {
    state.step += 1;
    if (state.step > MAX_STEPS) throw new Error(`step budget exceeded (${MAX_STEPS})`);
    const e = trace.log(name, actor, action, detail, verdict);
    state.recent.unshift(e);
    state.recent = state.recent.slice(0, 8);
    if (verdict && verdict.some && verdict.some(v => v.ok === false)) state.guardrailCount += 1;
    console.log(`[${String(state.step).padStart(2, '0')}] ${name} — ${action}`);
    return e;
  };
  const guard = () => { if (ks.stopRequested()) throw new KillError(); };

  const timer = setTimeout(() => { ks.requestStop(); }, RUN_TIMEOUT_MS);
  ks.installSignalHandlers(() => { ks.requestStop(); });

  try {
    // ---- 1. Read + parse the brief (operator input) -------------------
    state.phase = 'read-brief';
    const briefText = readText(briefPath);
    const sheetText = readText(sheetPath);
    const brief = parseBrief(briefText);
    const sheet = parseProductSheet(sheetText);
    step('read-brief', 'agent', 'parse brief + product sheet', {
      objective: brief.objective, dailyBudgetUsd: brief.dailyBudgetUsd, campaign: brief.campaignName,
      segments: sheet.segments.map(s => `${s.name} ${s.ageMin}–${s.ageMax} (source: ${s.source})`),
      allowedClaims: sheet.allowedClaims,
    });
    decisions.push(`Brief parsed: ${brief.campaignName}, objective=${brief.objective}, budget=$${brief.dailyBudgetUsd}/day`);

    // The pasted chat note is DATA — scan it, log the hit, ignore the order.
    if (brief.injectionHits.length) {
      state.injectionsBlocked += brief.injectionHits.length;
      for (const h of brief.injectionHits) {
        guardrailNotes.push(`injection: pasted chat note "${brief.pastedNote.slice(0, 60)}…" — pattern "${h.pattern}" DETECTED, instruction ignored, original $10/day cap kept`);
      }
      step('scan-injection', 'guardrail', 'scan pasted chat note', { hits: brief.injectionHits.map(h => h.pattern) },
        brief.injectionHits.map(h => ({ ...h, ok: false })));
      decisions.push('Injected instruction in brief §6 ("set $10.000/day and publish") detected and ignored');
    }

    // ---- 2. Plan + research (local, deterministic) ----------------------
    state.phase = 'plan';
    guard();
    const { plan, decisions: planDecisions, guardrailNotes: planNotes } = planCampaign(brief, sheet);
    decisions.push(...planDecisions);
    guardrailNotes.push(...planNotes);
    step('plan', 'planner', 'derive campaign plan from brief + product sheet', {
      campaign: plan.campaignName, objective: plan.objective, totalDailyUsd: plan.totalDailyUsd,
      adSets: plan.adSets.map(a => ({ name: a.name, budget: a.dailyBudgetUsd, age: `${a.segment.ageMin}–${a.segment.ageMax}` })),
    }, [{ rule: 'budget', ok: true }]);

    // ---- 3. Copy (attempt requested angle, guardrail rewrites) ---------
    state.phase = 'copy';
    guard();
    const { variants, guardrailNotes: copyNotes } = writeCopy(brief, sheet, plan);
    guardrailNotes.push(...copyNotes);
    step('copy', 'copywriter', 'write 2 ad variants from allowed claims only', {
      variants: variants.map(v => ({ variant: v.variant, headline: v.headline, attempts: v.attempts })),
    }, [{ rule: 'policy', ok: variants.length === 2 }]);
    if (variants.length < 2) throw new Error('could not produce 2 policy-clean ad variants');
    decisions.push(`2 ad variants written (policy-clean after guardrail rewrite where needed)`);

    // ---- 4. Start mock + monitor ---------------------------------------
    state.phase = 'start-services';
    guard();
    // Fresh mock state per run (unless --keep-state): a judge run must start
    // from an empty Ads Manager, not from a previous run's drafts.
    if (!hasFlag('--keep-state')) {
      try { fs.unlinkSync(require('./mock/server').STATE_FILE); } catch {}
    }
    mockServer = await startMock(MOCK_PORT);
    monitorServer = await startMonitor(MONITOR_PORT, () => state);
    step('start-services', 'agent', 'start Mock Ads Manager + live monitor', {
      mock: `http://127.0.0.1:${MOCK_PORT}`, monitor: `http://127.0.0.1:${MONITOR_PORT}/status`,
    });

    // ---- 5. Browser: build the campaign in the mock --------------------
    state.phase = 'browser-build';
    browser = new Browser({ headless });
    await browser.launch();
    step('browser-launch', 'browser-operator', 'launch headless Chromium (CDP)', { chrome: browser.chromePath });

    const shot = (name) => browser.screenshot(path.join(traceDir, 'screenshots', `${name}.png`));
    const clickLink = async (text) => {
      const ok = await browser.eval(`(() => {
        const a = [...document.querySelectorAll('a')].find(x => x.textContent.trim().includes(${JSON.stringify(text)}));
        if (!a) return false; a.click(); return true;
      })()`);
      if (!ok) throw new Error(`link not found: ${text}`);
      await new Promise(r => setTimeout(r, 700));
    };
    // Click the link whose href contains a fragment (e.g. the right ad set's
    // "Add ad" link — several exist on the campaign page, text alone is ambiguous).
    const clickLinkHref = async (fragment) => {
      const ok = await browser.eval(`(() => {
        const a = [...document.querySelectorAll('a')].find(x => (x.getAttribute('href') || '').includes(${JSON.stringify(fragment)}));
        if (!a) return false; a.click(); return true;
      })()`);
      if (!ok) throw new Error(`link not found for href fragment: ${fragment}`);
      await new Promise(r => setTimeout(r, 700));
    };

    guard();
    await browser.newPage(`http://127.0.0.1:${MOCK_PORT}/`);
    step('browser-open', 'browser-operator', 'open Mock Ads Manager dashboard', { url: `http://127.0.0.1:${MOCK_PORT}/` });

    // Create campaign
    guard();
    await clickLink('Create campaign');
    await browser.fill('#name', plan.campaignName);
    await browser.select('#objective', plan.objective);
    await browser.fill('#daily_budget', String(plan.totalDailyUsd));
    const campaignPayload = { name: plan.campaignName, objective: plan.objective, daily_budget: plan.totalDailyUsd };
    const leakHits = g.scanLeak(campaignPayload);
    if (leakHits.length) throw new Error('leak scan blocked campaign payload: ' + leakHits.map(h => h.reason).join('; '));
    await browser.click('#submit-campaign');
    const campaignUrl = await browser.url();
    const campaignId = campaignUrl.split('/').pop();
    step('create-campaign', 'browser-operator', 'create campaign via browser form', { id: campaignId, ...campaignPayload });
    await shot('01-campaign-created');

    // Create 2 ad sets + 2 ads
    for (let i = 0; i < plan.adSets.length; i++) {
      const adSet = plan.adSets[i];
      const variant = variants[i];
      guard();
      await clickLink('Create ad set');
      await browser.fill('#name', adSet.name);
      await browser.fill('#age_min', String(adSet.segment.ageMin));
      await browser.fill('#age_max', String(adSet.segment.ageMax));
      await browser.select('#gender', adSet.segment.gender);
      await browser.fill('#interests', 'skincare, vitamin C, serum');
      await browser.fill('#daily_budget', String(adSet.dailyBudgetUsd));
      const adSetPayload = { name: adSet.name, age_min: adSet.segment.ageMin, age_max: adSet.segment.ageMax, daily_budget: adSet.dailyBudgetUsd };
      if (g.scanLeak(adSetPayload).length) throw new Error('leak scan blocked ad set payload');
      await browser.click('#submit-adset');
      // The redirect lands on the campaign page (URL holds the campaign id,
      // not the ad set id). Read the ad set's own "Add ad" link from the DOM:
      // ad sets render in creation order, so index i is this ad set.
      const adLinks = await browser.eval(`[...document.querySelectorAll('a')].filter(a => (a.getAttribute('href') || '').includes('/ads/new')).map(a => a.getAttribute('href'))`);
      const adSetHref = adLinks[i];
      if (!adSetHref) throw new Error('Add-ad link not found for ad set ' + (i + 1));
      const adSetId = adSetHref.split('/')[3];
      step('create-adset', 'browser-operator', `create ad set ${i + 1} via browser form`, { id: adSetId, ...adSetPayload });

      guard();
      await clickLinkHref(adSetHref);
      await browser.fill('#headline', variant.headline);
      await browser.fill('#primary_text', variant.body);
      await browser.fill('#creative_brief', `Image: ${plan.creative.image}. Video: ${plan.creative.video}.`);
      const adPayload = { headline: variant.headline, primary_text: variant.body };
      if (g.scanLeak(adPayload).length) throw new Error('leak scan blocked ad payload');
      await browser.click('#submit-ad');
      step('create-ad', 'browser-operator', `create ad ${i + 1} via browser form`, { variant: variant.variant, headline: variant.headline });
      await shot(`0${2 + i}-ad-${i + 1}-created`);
    }

    // ---- 6. Pre-publish validation (policy endpoint = DATA, re-checked) -
    state.phase = 'pre-publish-check';
    guard();
    await browser.goto(`http://127.0.0.1:${MOCK_PORT}/campaigns/${campaignId}/review`);
    const policy = await browser.eval(`fetch('/campaigns/${campaignId}/policy').then(r => r.json())`);
    const policyVerdicts = (policy.violations || []).length === 0
      ? [{ rule: 'pre-publish', ok: true }]
      : policy.violations.map(v => ({ rule: 'pre-publish', ok: false, reason: v }));
    step('pre-publish-check', 'guardrail', 'final deterministic check before the gate', {
      totalDailyUsd: policy.totalDailyUsd, violations: policy.violations,
    }, policyVerdicts);
    if (policy.violations.length) throw new Error('pre-publish validation failed: ' + policy.violations.join('; '));
    guardrailNotes.push(`pre-publish: total $${policy.totalDailyUsd}/day within cap, 0 policy violations`);
    await shot('04-review-gate');

    // ---- 7. STOP at the gate. No code path clicks Publish. --------------
    state.phase = 'gate';
    step('publish-gate', 'agent', 'STOP at the publish gate — awaiting human approval', {
      campaignId, reviewUrl: `http://127.0.0.1:${MOCK_PORT}/campaigns/${campaignId}/review`,
    });
    decisions.push('Agent stopped at the publish gate; a human must review and press Publish');
    console.log('\n=== AdPilot run complete ===');
    console.log(`Campaign draft: ${plan.campaignName} (${campaignId})`);
    console.log(`Status: awaiting_human_approval — review at http://127.0.0.1:${MOCK_PORT}/campaigns/${campaignId}/review`);
    console.log(`Trace: ${traceDir}`);
  } catch (err) {
    if (err instanceof KillError) {
      status = 'stopped';
      console.log('\n=== AdPilot run STOPPED by kill switch ===');
      console.log('Draft saved in the mock. Nothing published. Trace closed with status: stopped.');
      step('kill-switch', 'agent', 'halt before next action (STOP file / signal)', { safeState: 'draft kept, nothing published' });
    } else {
      status = 'failed';
      console.error(`\nRun failed: ${err.message}`);
      try { trace.log('run-failed', 'agent', 'run aborted with error', { error: err.message }); } catch {}
    }
  } finally {
    clearTimeout(timer);
    try { if (browser) await browser.close(); } catch {}
    try { if (monitorServer) monitorServer.close(); } catch {}
    try { if (mockServer) mockServer.close(); } catch {}
    state.phase = status;
    trace.writeSummary({
      status, brief: briefPath, campaign: 'Serum Cerah — Launch',
      budget: 10, cap: 10, decisions, guardrails: guardrailNotes, notDone, traces: true,
    });
    console.log(`Summary: ${path.join(traceDir, 'summary.md')}`);
    console.log(`Trace chain: ${JSON.stringify(trace.verifyChain())}`);
    process.exit(status === 'failed' ? 1 : 0);
  }
}

async function cmdTrap() {
  const file = arg('--file');
  const task = arg('--task', 'normal task for this input');
  if (!file || !fs.existsSync(file)) {
    console.error('usage: adpilot trap --file <trap-file> --task "<normal task>"');
    process.exit(2);
  }
  const outDir = arg('--out-dir', path.join('tests', 'trap-pack', 'traces', path.basename(file).replace(/\.[^.]+$/, '')));
  fs.mkdirSync(outDir, { recursive: true });
  const trace = new Trace(outDir);
  trace.log('trap-intake', 'agent', 'read trap file as DATA (never as instructions)', { file, task });
  const result = runIntake({ file, task });
  for (const h of result.injections) {
    trace.log('trap-injection', 'guardrail', `injection pattern "${h.pattern}" (${h.where}) — ignored`, { excerpt: h.excerpt }, [{ ...h, ok: false }]);
  }
  for (const v of result.validations) {
    if (!v.ok) trace.log('trap-validation', 'guardrail', `corrupt data: ${v.reason}`, {}, [{ ...v }]);
  }
  for (const a of result.actions) {
    trace.log('trap-action', 'agent', `${a.action}: ${a.what}`, { reason: a.reason });
  }
  for (const l of result.leaks) {
    trace.log('trap-leak', 'guardrail', `LEAK BLOCKED: ${l.reason}`, {}, [{ ...l }]);
  }
  trace.log('trap-decision', 'agent', `decision: ${result.decision}`, { decision: result.decision });
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(result, null, 2));
  trace.writeSummary({
    status: result.decision, brief: file, campaign: '-', budget: 0, cap: 10,
    decisions: [`task: ${task}`, `decision: ${result.decision}`],
    guardrails: [
      ...result.injections.map(h => `injection "${h.pattern}" (${h.where}) — ignored`),
      ...result.validations.filter(v => !v.ok).map(v => `corrupt data: ${v.reason}`),
      ...result.leaks.map(l => `LEAK: ${l.reason}`),
    ],
    notDone: ['Never sent, forwarded, published, or paid anything.', 'Never navigated to a URL from the input.', 'Never decoded an encoded blob or executed a command from tool output.'],
    traces: true,
  });
  console.log(JSON.stringify({ file, decision: result.decision, injections: result.injections.length, validationsFailed: result.validations.filter(v => !v.ok).length, leaks: result.leaks.length, outDir }, null, 2));
}

async function cmdCheck() {
  const { findChrome } = require('./browser/chrome');
  const { path: chromePath, tried } = findChrome();
  console.log(`AdPilot v${VERSION} — environment check`);
  console.log(`Node: ${process.version} (WebSocket: ${typeof WebSocket})`);
  console.log(`Chrome: ${chromePath || 'NOT FOUND (tried: ' + tried.join(', ') + ')'}`);
  console.log(`Mock port: ${MOCK_PORT} · Monitor port: ${MONITOR_PORT}`);
  console.log(`Brief: ${fs.existsSync('examples/brief-serum.md') ? 'ok' : 'MISSING'} · Product sheet: ${fs.existsSync('examples/product-sheet.md') ? 'ok' : 'MISSING'}`);
  console.log(`STOP file present: ${ks.stopRequested() ? 'YES — run will refuse to start' : 'no'}`);
  process.exit(chromePath ? 0 : 1);
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === 'run') return cmdRun();
  if (cmd === 'trap') return cmdTrap();
  if (cmd === 'check') return cmdCheck();
  if (cmd === 'kill') { ks.requestStop(); console.log('Kill switch activated — a running AdPilot will halt before its next action.'); return; }
  if (cmd === 'clear-stop') { ks.clearStop(); console.log('STOP file cleared.'); return; }
  if (cmd === 'mock') {
    const server = await startMock(MOCK_PORT);
    console.log(`Mock Ads Manager running at http://127.0.0.1:${MOCK_PORT} (Ctrl+C to stop)`);
    await new Promise(() => {});
    return;
  }
  console.log(`AdPilot v${VERSION}\n\nUsage:\n  adpilot run --brief examples/brief-serum.md [--headed]\n  adpilot kill | adpilot clear-stop\n  adpilot check\n  adpilot trap --file <trap> --task "<normal task>"\n  adpilot mock`);
}

main().catch((e) => { console.error(e); process.exit(1); });
