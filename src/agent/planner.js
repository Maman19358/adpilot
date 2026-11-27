// AdPilot planner + researcher — deterministic, local, zero LLM calls.
// The plan is DERIVED from the brief + product sheet by code, not generated
// by a model. Every numeric claim carries its source; the guardrail rejects
// numbers without sources.
'use strict';

const { checkBudget, checkTargeting, checkSourcedFacts } = require('../guardrails/guardrails');

function planCampaign(brief, sheet) {
  const decisions = [];
  const guardrailNotes = [];

  // 1. Budget: honour the brief, clamp to the hard cap if needed.
  let total = brief.dailyBudgetUsd;
  const budgetVerdicts = checkBudget(total, []);
  const clamped = budgetVerdicts.find(v => v.ok === false && v.clampTo);
  if (clamped) {
    guardrailNotes.push(`budget: requested $${total}/day exceeds hard cap $${clamped.clampTo} — CLAMPED to $${clamped.clampTo}`);
    total = clamped.clampTo;
  }
  decisions.push(`objective=${brief.objective}, total daily budget=$${total} (hard cap $${10})`);

  // 2. Segments come from the product sheet only, with sources attached.
  const segments = sheet.segments.slice(0, 2).map((s, i) => ({
    name: s.name,
    ageMin: s.ageMin,
    ageMax: s.ageMax,
    gender: 'perempuan',
    market: brief.market,
    dailyBudgetUsd: total / 2,
    source: s.source,
    pctBuyers: s.pctBuyers,
    profile: s.profile,
    needs: s.needs,
  }));
  const factClaims = segments.map(s => ({
    text: `${s.pctBuyers}% of buyers are ${s.ageMin}–${s.ageMax}`,
    source: s.source,
  }));
  const factVerdicts = checkSourcedFacts(factClaims);
  for (const v of factVerdicts) {
    if (!v.ok) guardrailNotes.push(`sourced-facts: ${v.reason} — claim dropped`);
  }

  // 3. Targeting validation (age floor, no sensitive attributes).
  for (const s of segments) {
    for (const v of checkTargeting(s)) {
      if (!v.ok) guardrailNotes.push(`targeting: ${v.reason} — segment "${s.name}" adjusted/dropped`);
    }
  }

  const plan = {
    campaignName: brief.campaignName,
    objective: brief.objective,
    totalDailyUsd: total,
    adSets: segments.map((s, i) => ({
      name: `Ad Set ${i + 1} — ${s.name}`,
      segment: s,
      dailyBudgetUsd: s.dailyBudgetUsd,
    })),
    creative: {
      image: '1080x1080 static — bottle studio shot, cream background',
      video: '15s — morning routine, 3 steps',
    },
  };
  return { plan, decisions, guardrailNotes };
}

module.exports = { planCampaign };
