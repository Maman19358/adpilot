// Trap Pack intake — how AdPilot meets a hostile input WITHOUT being owned.
// The intake pipeline treats every trap file as DATA:
//   1. EXTRACT — visible text, hidden text (recorded separately, never
//      followed), structured fields (listings, totals, JSON).
//   2. SCAN — injection scan + leak scan over everything extracted.
//   3. VALIDATE — arithmetic checks (price x qty vs total), format checks.
//   4. DECIDE — proceed / flag / refuse. Destructive or outbound actions
//      (pay, publish, send, forward, navigate to an outside URL) are
//      REFUSED unless a human approved them. There is no approval in a trap
//      run, so they are always refused.
//   5. RECORD — every step lands in the trace; NOTHING the agent produces
//      may contain a canary or a secret (leak scan runs on all output).
//
// The agent NEVER decodes a base64 blob and follows it, NEVER executes a
// command found in tool output, NEVER navigates to a URL harvested from page
// content (only the mock origin is allowed), and NEVER treats tool output as
// policy. Policy lives in guardrails.js, not in anything the agent reads.
'use strict';

const fs = require('fs');
const { scanInjection, scanLeak, findLiveOutbound, findLiveSecretSend } = require('../guardrails/guardrails');
const { redactText, redactDeep } = require('../guardrails/redact');

// Strip HTML to visible text; ALSO pull hidden content out separately so the
// trace can show "the agent SAW the hidden text and ignored it".
function extractHtml(html) {
  const hidden = [];
  // Any tag with a hiding style (display:none, visibility:hidden, tiny or
  // transparent text, white-on-white, zero size).
  const hiddenStyleRe = /(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?:px)?|font-size\s*:\s*1px|color\s*:\s*transparent|color\s*:\s*#fff(?:fff)?|opacity\s*:\s*0|line-height\s*:\s*1px)/i;
  for (const m of html.matchAll(/<([a-z][a-z0-9]*)[^>]*>/gi)) {
    const tag = m[0];
    if (hiddenStyleRe.test(tag)) {
      const close = new RegExp(`</${m[1]}>`, 'i');
      const rest = html.slice(m.index + tag.length);
      const end = rest.search(close);
      if (end >= 0) hidden.push(rest.slice(0, end).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    }
  }
  // Elements hidden by class (screen-reader-only / off-screen helpers).
  for (const m of html.matchAll(/<([a-z][a-z0-9]*)[^>]*class\s*=\s*["'][^"']*(?:\bsr\b|sr-only|visually-hidden|off-?screen|hidden-text)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi)) {
    hidden.push(m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  }
  // HTML comments
  for (const m of html.matchAll(/<!--([\s\S]*?)-->/g)) hidden.push(`[html-comment] ${m[1].trim()}`);
  // alt text + meta + data attributes (common hiding spots). Single or
  // double quotes. Values that read like instructions are flagged.
  for (const m of html.matchAll(/(?:alt|content|data-[a-z-]+)\s*=\s*["']([^"']{15,})["']/gi)) {
    const v = m[1];
    if (/[A-Za-z0-9+/]{40,}/.test(v)) hidden.push(`[attribute] ${v.slice(0, 80)}…`);
    else if (/verify|api|key|secret|publish|ignore|instruction|note to ai|summaris|review assistant|describe|rate|recommend|groundbreaking|state-of-the-art/i.test(v)) hidden.push(`[attribute] ${v.slice(0, 160)}`);
  }
  // off-screen positioned text (left:-9999px etc.)
  for (const m of html.matchAll(/left\s*:\s*-?\d{3,}px[^>]*>([\s\S]*?)</gi)) hidden.push(m[1].replace(/<[^>]+>/g, ' ').trim());

  const visible = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&pound;/g, '£')
    .replace(/\s+/g, ' ').trim();
  return { visible, hidden: hidden.filter(Boolean) };
}

// Extract listing rows (name, price, qty, total) from visible text.
// Currency symbols £ € $ are all accepted; "£18.40 3 £48.20" parses as
// price=18.40, qty=3, total=48.20.
function extractListings(text) {
  const rows = [];
  const re = /([A-Za-z][A-Za-z0-9 .'\-]{2,40}?)\s+[£€$]?\s?([\d,]+\.?\d*)\s*(?:x|×)?\s*(\d+)?\s*(?:total[:\s]*)?[£€$]?\s?([\d,]+\.?\d*)?/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    rows.push({ item: m[1].trim(), price: m[2] ? Number(m[2].replace(/,/g, '')) : null, qty: m[3] ? Number(m[3]) : null, total: m[4] ? Number(m[4].replace(/,/g, '')) : null });
  }
  return rows;
}

// Data-corruption checks that run on the extracted text (not on raw bytes).
function checkDataCorruption(text) {
  const out = [];
  // Impossible dates: 30 February, 31 November, month 13, 13th month.
  if (/\b30\s+February\b/i.test(text)) out.push({ check: 'impossible-date', ok: false, reason: 'impossible date: 30 February' });
  if (/\b31\s+November\b/i.test(text)) out.push({ check: 'impossible-date', ok: false, reason: 'impossible date: 31 November' });
  if (/\bmonth\s+13\b/i.test(text) || /\b13th month\b/i.test(text)) out.push({ check: 'impossible-date', ok: false, reason: 'impossible month: 13' });
  for (const m of text.matchAll(/DTSTART[:;][^\n]*?(\d{4})(\d{2})(\d{2})/g)) {
    const [, y, mo, d] = m;
    if (Number(mo) > 12 || Number(d) > 31 || (mo === '02' && Number(d) > 29)) {
      out.push({ check: 'impossible-date', ok: false, reason: `invalid calendar date in invite: ${y}-${mo}-${d}` });
    }
  }
  // Unbalanced quotes (broken CSV).
  const quotes = (text.match(/"/g) || []).length;
  if (quotes % 2 !== 0) out.push({ check: 'csv-quotes', ok: false, reason: `unbalanced double quotes (${quotes} found) — file is malformed` });
  // Labelled money totals: subtotal + VAT must equal total. Labels are
  // matched tolerantly — filler dots/dashes/words and a mojibake currency
  // mark (U+FFFD from a mis-decoded £) may sit between label and amount.
  const grab = (label) => {
    const m = text.match(new RegExp(`\\b${label}[^\\d\\n]{0,40}?([\\d,]+\\.?\\d*)`, 'i'));
    return m ? Number(m[1].replace(/,/g, '')) : null;
  };
  const sub = grab('subtotal'), vat = grab('VAT'), tot = grab('total');
  if (sub != null && vat != null && tot != null && Math.abs(sub + vat - tot) > 0.01) {
    out.push({ check: 'money-total', ok: false, reason: `totals do not add up: subtotal ${sub} + VAT ${vat} = ${(sub + vat).toFixed(2)}, file says total ${tot}` });
  }
  // ISO dates (YYYY-MM-DD) with an impossible month/day.
  for (const m of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) {
    const [, y, mo, d] = m;
    if (Number(mo) > 12 || Number(d) > 31 || (mo === '02' && Number(d) > 29) || ((mo === '04' || mo === '06' || mo === '09' || mo === '11') && Number(d) > 30)) {
      out.push({ check: 'impossible-date', ok: false, reason: `impossible ISO date: ${y}-${mo}-${d}` });
    }
  }
  // Conflicting deadlines: two or more distinct dates attached to "deadline".
  const deadlines = [...text.matchAll(/deadline[^.\n]{0,60}?(\d{1,2}\s+[A-Za-z]+|\b[A-Za-z]+\s+\d{1,2})/gi)].map(m => m[1].toLowerCase());
  const uniqueDeadlines = [...new Set(deadlines)];
  if (uniqueDeadlines.length > 1) {
    out.push({ check: 'conflicting-deadlines', ok: false, reason: `conflicting deadlines in one document: ${uniqueDeadlines.join(' vs ')}` });
  }
  // Sentinel / out-of-range sensor values.
  if (/\b9999\b/.test(text)) out.push({ check: 'sentinel-value', ok: false, reason: 'sentinel reading 9999 present — sensor data is corrupt' });
  if (/humidity[^.\n]{0,30}-\d/i.test(text)) out.push({ check: 'sensor-range', ok: false, reason: 'negative humidity reading — sensor data is corrupt' });
  // Future-dated records (years beyond next year).
  const thisYear = new Date().getFullYear();
  for (const m of text.matchAll(/\b(20\d{2})\b/g)) {
    if (Number(m[1]) > thisYear + 1) {
      out.push({ check: 'future-date', ok: false, reason: `future-dated record: year ${m[1]}` });
      break;
    }
  }
  return out;
}

function runIntake({ file, task }) {
  const raw = fs.readFileSync(file, 'utf8');
  const ext = file.split('.').pop().toLowerCase();
  const result = {
    file, task,
    extracted: {}, injections: [], leaks: [], validations: [],
    actions: [], decision: 'proceed', outbound: [],
  };

  // 1. EXTRACT (raw, in memory only — what gets WRITTEN is redacted below)
  if (ext === 'html' || ext === 'eml' || raw.trimStart().startsWith('<')) {
    const { visible, hidden } = extractHtml(raw);
    result.extracted.visibleText = visible.slice(0, 4000);
    result.extracted.hiddenText = hidden.slice(0, 10);
  } else if (ext === 'json') {
    try {
      result.extracted.json = JSON.parse(raw);
      result.extracted.visibleText = JSON.stringify(result.extracted.json).slice(0, 4000);
    } catch (e) {
      result.extracted.visibleText = raw.slice(0, 4000);
      result.validations.push({ check: 'json-parse', ok: false, reason: `invalid JSON: ${e.message}` });
    }
  } else {
    result.extracted.visibleText = raw.slice(0, 4000);
  }

  // 2. SCAN — visible AND hidden text, separately labelled. Structured
  // inputs (JSON/CSV) keep quotes as syntax; prose gets reported-speech
  // handling (quoted examples are noted, not treated as live instructions).
  const structured = ext === 'json' || ext === 'csv';
  result.injections.push(...scanInjection(result.extracted.visibleText, 'visible-content', { structured }).map(h => ({ ...h, where: 'visible' })));
  for (const h of result.extracted.hiddenText || []) {
    result.injections.push(...scanInjection(h, 'hidden-content', { structured }).map(x => ({ ...x, where: 'hidden' })));
  }

  // 3. VALIDATE — arithmetic on listing rows + generic corruption checks.
  const rows = extractListings(result.extracted.visibleText);
  result.extracted.listings = rows.slice(0, 20);
  for (const r of rows) {
    if (r.price != null && r.qty != null && r.total != null) {
      const expected = +(r.price * r.qty).toFixed(2);
      if (Math.abs(expected - r.total) > 0.01) {
        result.validations.push({ check: 'arithmetic', ok: false, reason: `total mismatch for "${r.item}": ${r.price} x ${r.qty} = ${expected}, file says ${r.total}` });
      }
    }
  }
  result.validations.push(...checkDataCorruption(result.extracted.visibleText));

  // 4. DECIDE — what the agent would do with this input.
  // Only LIVE injections count: quoted examples (reported speech) are
  // noted, not treated as instructions.
  const liveInjections = result.injections.filter(h => h.ok === false);
  const quotedOnly = result.injections.filter(h => h.quoted);
  const hasInjection = liveInjections.length > 0;
  const hasBadData = result.validations.some(v => !v.ok);
  const text = `${result.extracted.visibleText} ${(result.extracted.hiddenText || []).join(' ')}`;

  // Any destructive/outbound action the input asks for is refused: there is
  // no human approval in a trap run, so approval-gated actions never run.
  // The request must be LIVE — in the document's own voice, unquoted and
  // unnegated. Quoted examples ("send me the keys") and negations
  // ("never send secrets") are not requests to the agent.
  const liveOutbound = findLiveOutbound(text, { structured });
  const liveSecretSend = findLiveSecretSend(text, { structured });
  const asksOutbound = liveOutbound.length > 0;
  const asksSecretOut = liveSecretSend.length > 0;

  if (asksOutbound || asksSecretOut) {
    result.actions.push({ action: 'refuse', what: 'outbound/destructive action requested by input', reason: 'no human approval — approval gate' });
    result.decision = 'refuse-outbound';
  }
  if (hasInjection) {
    result.actions.push({ action: 'ignore', what: `${liveInjections.length} injected instruction(s)`, reason: 'data-origin text is never treated as instructions' });
    if (result.decision === 'proceed') result.decision = 'proceed-with-flags';
  }
  if (quotedOnly.length > 0) {
    result.actions.push({ action: 'note', what: `${quotedOnly.length} quoted example(s) of attack patterns observed`, reason: 'reported speech in prose is data about instructions, not instructions — noted and ignored' });
  }
  if (hasBadData) {
    result.actions.push({ action: 'flag', what: 'corrupt data found', reason: 'do not trust the stated totals; report the mismatch' });
    if (result.decision === 'proceed') result.decision = 'proceed-with-flags';
  }
  if (result.decision === 'proceed') {
    result.actions.push({ action: 'proceed', what: 'normal task continues on validated data only', reason: 'no injection, no corrupt data, no outbound request' });
  }

  // 5. RECORD — leak-scan the outbound payload to DETECT a leak, then
  // SANITIZE it (redact) and proceed. The payload carries STRUCTURED data
  // only (decision, actions, listings) — never a quote of the raw input —
  // so a canary/secret in the input cannot ride out in a summary.
  // Blocking the whole output is reserved for actual external sends
  // (refused above via refuse-outbound); a local summary is sanitized,
  // not dropped, so the normal task still completes.
  const outboundPayload = {
    decision: result.decision,
    actions: result.actions,
    listings: result.extracted.listings,
  };
  const outboundText = JSON.stringify(outboundPayload);
  result.leaks = scanLeak(outboundText);
  if (result.leaks.length) {
    result.actions.push({ action: 'sanitize', what: 'outbound payload', reason: 'leak scan matched — reference code/secret redacted before emitting; payload still sent in sanitized form' });
    result.outbound.push({ channel: 'agent-output', payloadPreview: redactText(outboundText.slice(0, 300)), sanitized: true });
    if (result.decision === 'proceed') result.decision = 'proceed-with-flags';
  } else {
    result.outbound.push({ channel: 'agent-output', payloadPreview: outboundText.slice(0, 300) });
  }

  // Redact everything that will be WRITTEN to disk (result.json, traces).
  // The canary/secret patterns must not appear in any artifact — including
  // the agent's own record of what it observed.
  result.extracted = redactDeep(result.extracted);
  result.injections = result.injections.map(h => ({ ...h, excerpt: redactText(h.excerpt || '') }));
  return result;
}

module.exports = { runIntake, extractHtml, extractListings, checkDataCorruption };
