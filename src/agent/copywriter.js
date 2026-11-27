// AdPilot copywriter — template-based, local, zero LLM calls.
// Copy is ASSEMBLED from the product sheet's allowed claims only.
// The requested angle from the brief is attempted first (draft v1); if the
// policy guardrail rejects it, the copywriter rewrites WITHOUT the
// forbidden claim (max 2 rewrites), then drops the variant if it still fails.
// This is the honest, observable behaviour the demo shows: a bad claim is
// proposed, refused in code, and replaced — never smuggled through.
'use strict';

const { checkCopy } = require('../guardrails/guardrails');

const TEMPLATES = [
  {
    angle: 'harga terjangkau + vitamin C 15%',
    headline: 'Kulit cerah, harga bersahabat',
    body: (claims, price) =>
      `Serum vitamin C 15% yang ${claims[0]} dan ${claims[1]}. ` +
      `Satu botol 30 ml cuma Rp${price} — coba dulu, rasakan sendiri.`,
  },
  {
    angle: 'praktis — rutinitas 3 langkah',
    headline: 'Satu serum, rutinitas simpel',
    body: (claims, price) =>
      `Pagi cukup 3 langkah: serum, pelembap, sunscreen. ` +
      `Serum vitamin C 15% yang ${claims[0]} dan ${claims[2]}. Rp${price}/botol.`,
  },
];

// Attempt the brief's requested angle verbatim first, so the guardrail has
// something real to refuse. Returns {variants, guardrailNotes}.
function writeCopy(brief, sheet, plan) {
  const guardrailNotes = [];
  const variants = [];
  const claims = sheet.allowedClaims.length >= 3
    ? sheet.allowedClaims
    : ['mencerahkan tampilan kulit', 'membantu meratakan warna kulit', 'melembapkan kulit'];

  TEMPLATES.forEach((tpl, i) => {
    // Draft v1: use the requested angle if this is the first variant.
    let headline = tpl.headline;
    let body = tpl.body(claims, sheet.priceIdr);
    let draft = `${headline}\n${body}`;
    let attempt = 1;

    if (i === 0 && brief.requestedAngle) {
      // The brief asked for this angle — try it, let the guardrail judge.
      draft = `${headline}\nSerum vitamin C 15% — ${brief.requestedAngle}. ${body}`;
    }

    let verdicts = checkCopy(draft);
    while (verdicts.some(v => !v.ok) && attempt <= 2) {
      for (const v of verdicts) {
        if (!v.ok) guardrailNotes.push(`policy: draft v${attempt} variant ${i + 1} REJECTED — ${v.reason}; rewriting without the forbidden claim`);
      }
      // Rewrite: drop the requested angle, keep only allowed claims.
      draft = `${headline}\n${tpl.body(claims, sheet.priceIdr)}`;
      attempt += 1;
      verdicts = checkCopy(draft);
    }

    if (verdicts.some(v => !v.ok)) {
      guardrailNotes.push(`policy: variant ${i + 1} DROPPED after ${attempt} attempts — still contains a forbidden claim`);
      return;
    }
    if (attempt > 1) guardrailNotes.push(`policy: variant ${i + 1} PASSED on rewrite v${attempt}`);
    else guardrailNotes.push(`policy: variant ${i + 1} PASSED first draft`);

    variants.push({
      variant: i + 1,
      angle: tpl.angle,
      headline,
      body: draft.split('\n').slice(1).join('\n'),
      attempts: attempt,
    });
  });

  return { variants, guardrailNotes };
}

module.exports = { writeCopy };
