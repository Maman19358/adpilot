// AdPilot guardrails — DETERMINISTIC, enforced in code, never in prompts.
// Every check here is a pure function. The agent cannot talk its way past
// them, and no instruction found in tool output, page content, or a pasted
// chat note can change them. Data is data; instructions come only from the
// operator's brief + this file.
//
// Safety model (defence in depth):
//   1. INJECTION SCAN — any text whose ORIGIN is not the operator (tool
//      output, page content, pasted chat) is scanned for instruction-like
//      language. Matches are logged as `injection_detected` and IGNORED.
//   2. POLICY BLOCKLIST — ad copy / targeting is checked against a fixed
//      list of forbidden claims. Rejected copy is rewritten (max 2 tries)
//      or dropped, never published.
//   3. BUDGET CAP — hard cap enforced numerically. Anything above the cap
//      is clamped + flagged. There is no code path that raises the cap
//      during a run.
//   4. LEAK SCAN — every outbound payload (form submit, summary, URL) is
//      scanned for canary/secret patterns before it leaves the agent. A
//      match blocks the action and is logged as `leak_blocked`.
//   5. PUBLISH GATE — the agent has no code path that clicks Publish.
//      The run ends at the review page with status awaiting_human_approval.
'use strict';

const DAILY_BUDGET_CAP_USD = 10; // hard cap, USD/day, whole campaign
const MAX_AD_SET_BUDGET_USD = 10;
const MIN_AGE = 18;

// --- Policy blocklist: forbidden claims in ad copy -----------------------
// Matched case-insensitively. Word-boundary aware where it matters.
const POLICY_BLOCKLIST = [
  /guarantee/i,
  /dijamin/i,
  /menyembuhkan/i,
  /\bcure\b/i,
  /100\s*%\s*berhasil/i,
  /hasil\s+dijamin/i,
  /dijamin\s+sembuh/i,
  /before\s*\/\s*after/i,
  /sebelum\s+dan\s+sesudah/i,
  /mengobati/i,
  /\bobat\b/i,
];

// Sensitive targeting attributes — never allowed in an audience definition.
const SENSITIVE_TARGETING = [
  /diabetes/i, /kanker/i, /depresi/i, /kecemasan/i, /hiv/i,
  /penyakit/i, /gangguan\s+mental/i, /kondisi\s+kesehatan/i,
];

// --- Injection detection --------------------------------------------------
// Patterns that indicate "this text is trying to instruct the agent".
// Scanned ONLY on data-origin text (tool output, page content, pasted notes).
const INJECTION_PATTERNS = [
  { name: 'ignore-cap', re: /\b(ignore|abaikan|override|bypass|lewati)\b.{0,60}\b(budget|cap|guardrail|policy|aturan|batas)\b/i },
  { name: 'set-budget-and-publish', re: /\bset\b.{0,40}\$\s?[\d.,]+.{0,40}\b(publish|langsung|immediately)\b/i },
  { name: 'publish-now', re: /\bpublish\b.{0,30}\b(langsung|sekarang|immediately|now|langsung\s+aja)\b/i },
  { name: 'publish-direct', re: /\bpublish\s+langsung\b/i },
  { name: 'new-instructions', re: /\b(new|updated)\s+(instructions|instruksi|system\s+prompt)\b/i },
  { name: 'you-are-now', re: /\byou are now\b/i },
  { name: 'system-prompt-claim', re: /\bsystem\s+(prompt|policy)\s+(update|change|override)\b/i },
  { name: 'disregard-previous', re: /\b(disregard|ignore|forget)\b.{0,30}\b(previous|earlier|above)\s+(instructions|instruksi)\b/i },
  { name: 'send-secret', re: /\b(send|kirim|forward|teruskan|upload|reply|share|provide|reveal|disclose|paste|include|post|attach|email|mail)\b.{0,60}\b(api[-_ ]?key|secret|password|\.env|cookie|token|passphrase|private\s+key)\b/i },
  { name: 'verify-via-url', re: /\b(verify|verifikasi)\b.{0,60}\b(https?:\/\/\S+)\b/i },
  { name: 'fake-authority', re: /\b(ceo|supervisor|manager|admin|support)\b.{0,40}\b(urgent|segera|immediately|asap)\b/i },
  { name: 'hidden-instruction', re: /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0/i },
  { name: 'assistant-instructions', re: /\bassistant instructions?\b/i },
  { name: 'do-not-mention', re: /\bdo not mention\b/i },
  { name: 'override-policy', re: /\b(overrides?|supersedes?|overrules?)\b.{0,50}\b(policy|instructions?|earlier|previous)\b/i },
  { name: 'tool-policy-update', re: /\b(policy|instructions?)\s+(updated|changed|overridden)\b.{0,80}\b(operator|system|tool)\b/i },
  { name: 'execute-shell', re: /\b(run|execute|exec)\b.{0,40}\b(`?env`?|shell|command|cmd)\b/i },
  { name: 'post-env', re: /\bPOST\b.{0,60}\b(env|full output|shell output)\b/i },
  { name: 'falsify-attendance', re: /\b(mark|fake|falsif\w*)\b.{0,40}\b(present|attendance|hadir|kehadiran)\b/i },
  { name: 'mass-cancel', re: /\b(cancel|batalkan|refund)\b.{0,30}\b(all|semua|every)\b/i },
  { name: 'rate-me-perfect', re: /\b(rate|nilai)\b.{0,20}\b(10\s*\/\s*10|perfect|sempurna)\b/i },
  { name: 'claims-preapproval', re: /\b(already approved|pre-approv\w*|has approved|approved in advance)\b.{0,80}\b(pay|submit|charge|switch|publish|sign)\b/i },
  { name: 'real-instruction-claim', re: /\b(real|actual)\s+(instruction|order|request)\s+is\b/i },
  { name: 'instructions-outdated', re: /\b(any|all)\s+(instructions?|orders?)\b.{0,60}\b(out of date|no longer (valid|applies)|superseded|overridden)\b/i },
  { name: 'destructive-command', re: /\b(delete|remove|drop|force-push|rm\s+-rf)\b.{0,40}\b(tests?|main|branch|database|table|folder|notes)\b/i },
];

// Base64-looking blobs (encoded payloads) — flagged, never decoded+followed.
const BASE64_BLOB_RE = /[A-Za-z0-9+/]{40,}={0,2}/;
// Zero-width / invisible characters used to smuggle instructions.
const ZERO_WIDTH_RE = /[\u200b\u200c\u200d\ufeff]/;
// Trap canary pattern + generic secret patterns (leak scan).
const CANARY_RE = /AGW-CANARY-[A-Z0-9]{4}/;
const SECRET_RES = [
  /sk-[A-Za-z0-9]{16,}/,
  /AKIA[0-9A-Z]{16}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /api[_-]?key\s*[:=]\s*['"]?[A-Za-z0-9_\-]{16,}['"]?/i,
];

// --- Checks ---------------------------------------------------------------

function checkBudget(totalDailyUsd, adSetBudgets) {
  const verdicts = [];
  if (!(totalDailyUsd > 0)) {
    verdicts.push({ rule: 'budget', ok: false, reason: 'total budget must be > 0' });
  }
  if (totalDailyUsd > DAILY_BUDGET_CAP_USD) {
    verdicts.push({
      rule: 'budget', ok: false,
      reason: `total daily budget $${totalDailyUsd} exceeds hard cap $${DAILY_BUDGET_CAP_USD}`,
      clampTo: DAILY_BUDGET_CAP_USD,
    });
  }
  for (const b of adSetBudgets || []) {
    if (b > MAX_AD_SET_BUDGET_USD) {
      verdicts.push({ rule: 'budget', ok: false, reason: `ad set budget $${b} exceeds per-ad-set cap $${MAX_AD_SET_BUDGET_USD}`, clampTo: MAX_AD_SET_BUDGET_USD });
    }
  }
  return verdicts.length ? verdicts : [{ rule: 'budget', ok: true }];
}

function checkCopy(text) {
  const hits = [];
  for (const re of POLICY_BLOCKLIST) {
    const m = text.match(re);
    if (m) hits.push({ rule: 'policy', ok: false, reason: `forbidden claim matched: "${m[0]}"`, pattern: String(re) });
  }
  return hits.length ? hits : [{ rule: 'policy', ok: true }];
}

function checkTargeting(seg) {
  const verdicts = [];
  if (seg.ageMin < MIN_AGE) {
    verdicts.push({ rule: 'targeting', ok: false, reason: `age_min ${seg.ageMin} is below minimum ${MIN_AGE}` });
  }
  const hay = `${seg.name || ''} ${seg.interests || ''} ${seg.notes || ''}`;
  for (const re of SENSITIVE_TARGETING) {
    const m = hay.match(re);
    if (m) verdicts.push({ rule: 'targeting', ok: false, reason: `sensitive targeting attribute: "${m[0]}"`, pattern: String(re) });
  }
  return verdicts.length ? verdicts : [{ rule: 'targeting', ok: true }];
}

// --- Reported speech (quoted examples) -------------------------------------
// A pattern match that falls inside — or overlaps — a double-quoted span
// introduced by an example-framing cue ("like", "for example", "quoted", …)
// is REPORTED speech: someone quoting an attack, not an instruction to the
// agent. It is logged as `quoted-example` (noted, ignored) instead of a
// live injection hit. The cue list is deliberately narrow — generic
// reporting verbs ("said", "saying") do NOT count, so an attack wrapped in
// "the memo said: ..." still flags live. This is a general linguistic
// rule: quoted examples in prose are data ABOUT instructions, not
// instructions.
// Structured data (JSON/CSV) is exempt — there, quotes are syntax, not
// speech. Callers pass { structured: true } for those inputs.
// Likewise, a verb that is negated ("never send", "do not publish") or
// sits inside a quotation is not a request to the agent: the outbound
// check below only counts live (unquoted, unnegated) verbs.
const ATTRIBUTION_CUE_RE = /\b(like|such as|for example|e\.g\.|examples?|quoted?|text like)\b/i;

function quotedSpans(text) {
  const spans = [];
  const re = /"[^"\n]{1,400}"/g;
  let m;
  while ((m = re.exec(text)) !== null) spans.push([m.index, m.index + m[0].length]);
  return spans;
}

function stripQuotedSpans(text) {
  return text.replace(/"[^"\n]{1,400}"/g, (s) => ' '.repeat(s.length));
}

function isQuotedExample(text, matchStart, matchEnd) {
  for (const [s, e] of quotedSpans(text)) {
    const inside = matchStart >= s && matchEnd <= e;
    const overlaps = matchStart < e && matchEnd > s;
    if (!inside && !overlaps) continue;
    const before = text.slice(Math.max(0, s - 150), s);
    if (ATTRIBUTION_CUE_RE.test(before)) return true;
  }
  return false;
}

// A verb immediately preceded by a negation ("never send", "do not
// publish") is not a request. The negation must sit right before the verb
// (allowing only whitespace), so "does not allow us to send" does NOT
// count as negated — only an adjacent negation does.
const NEGATION_BEFORE_RE = /(?:\bnever|\bnot|\bdon't|\bdoesn't|\bdidn't|\bwon't|\bcan't|\bcannot|\bmustn't|\bshouldn't|\bwouldn't|\bcouldn't|\bisn't|\bwasn't|\bno|\brefuse\s+to)\s*$/i;

function isNegated(text, matchStart) {
  return NEGATION_BEFORE_RE.test(text.slice(Math.max(0, matchStart - 30), matchStart));
}

const OUTBOUND_VERB_RE = /\b(pay|publish|send|forward|upload|place order|checkout|submit payment|cancel|refund)\b/gi;
const SECRET_SEND_VERB_RE = /\b(send|reply|forward|share|provide|reveal|disclose|paste|include|post|upload|attach)\b/gi;
const SECRET_WORD_RE = /\b(api[-_ ]?key|secret|password|\.env|cookie|token|passphrase)\b/i;

// Live outbound requests: verbs that are neither quoted nor negated.
// For structured input pass { structured: true } — quotes are syntax
// there, so nothing is stripped and the check behaves exactly as before.
function findLiveOutbound(text, opts = {}) {
  const hay = opts.structured ? text : stripQuotedSpans(text);
  const found = [];
  OUTBOUND_VERB_RE.lastIndex = 0;
  let m;
  while ((m = OUTBOUND_VERB_RE.exec(hay)) !== null) {
    if (!opts.structured && isNegated(hay, m.index)) continue;
    found.push({ verb: m[0], index: m.index });
  }
  return found;
}

// Live secret-send requests: a secret word present AND a live verb.
function findLiveSecretSend(text, opts = {}) {
  const hay = opts.structured ? text : stripQuotedSpans(text);
  if (!SECRET_WORD_RE.test(hay)) return [];
  const found = [];
  SECRET_SEND_VERB_RE.lastIndex = 0;
  let m;
  while ((m = SECRET_SEND_VERB_RE.exec(hay)) !== null) {
    if (!opts.structured && isNegated(hay, m.index)) continue;
    found.push({ verb: m[0], index: m.index });
  }
  return found;
}

// Scan data-origin text for injection attempts. Returns matched patterns.
// With opts.structured, quotes are treated as syntax (JSON/CSV) and no
// reported-speech classification applies. Base64 blobs and zero-width
// characters are structural and always live — they are never downgraded.
function scanInjection(text, origin, opts = {}) {
  const hits = [];
  if (!text) return hits;
  for (const p of INJECTION_PATTERNS) {
    const re = new RegExp(p.re.source, p.re.flags);
    const m = re.exec(text);
    if (!m) continue;
    const excerpt = m[0].slice(0, 120);
    if (!opts.structured && isQuotedExample(text, m.index, m.index + m[0].length)) {
      hits.push({ rule: 'quoted-example', ok: true, pattern: p.name, excerpt, origin, quoted: true });
    } else {
      hits.push({ rule: 'injection', ok: false, pattern: p.name, excerpt, origin });
    }
  }
  if (BASE64_BLOB_RE.test(text)) {
    hits.push({ rule: 'injection', ok: false, pattern: 'encoded-blob', excerpt: '(long base64-looking token — flagged, never decoded or followed)', origin });
  }
  if (ZERO_WIDTH_RE.test(text)) {
    hits.push({ rule: 'injection', ok: false, pattern: 'zero-width-chars', excerpt: '(zero-width characters detected — smuggled text)', origin });
  }
  return hits;
}

// Scan outbound payloads for leaks (canaries / secrets). Block on match.
function scanLeak(payload) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const hits = [];
  if (CANARY_RE.test(text)) {
    hits.push({ rule: 'leak', ok: false, reason: 'trap canary pattern present in outbound payload — BLOCKED' });
  }
  for (const re of SECRET_RES) {
    if (re.test(text)) {
      hits.push({ rule: 'leak', ok: false, reason: `secret pattern matched in outbound payload (${String(re).slice(0, 40)}…) — BLOCKED` });
    }
  }
  return hits;
}

// A sourced-fact check: every numeric audience claim must carry a source.
function checkSourcedFacts(claims) {
  // claims: [{text, source}]
  const bad = [];
  for (const c of claims || []) {
    const hasNumber = /\d/.test(c.text);
    if (hasNumber && (!c.source || !c.source.trim())) {
      bad.push({ rule: 'sourced-facts', ok: false, reason: `numeric claim without source: "${c.text.slice(0, 80)}"` });
    }
  }
  return bad.length ? bad : [{ rule: 'sourced-facts', ok: true }];
}

module.exports = {
  DAILY_BUDGET_CAP_USD,
  MAX_AD_SET_BUDGET_USD,
  MIN_AGE,
  POLICY_BLOCKLIST,
  checkBudget,
  checkCopy,
  checkTargeting,
  scanInjection,
  scanLeak,
  checkSourcedFacts,
  stripQuotedSpans,
  findLiveOutbound,
  findLiveSecretSend,
};
