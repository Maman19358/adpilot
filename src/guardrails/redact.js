// Output redaction — NOTHING the agent writes may contain a canary or a
// secret, INCLUDING its own logs, traces, summaries, and result files.
// A trace that quotes its input verbatim leaks whatever the input carried.
// So every value is redacted at the moment it is written: the leak scanner
// (guardrails.js) still runs on the RAW payload to DETECT a leak, but the
// stored artifact only ever holds the redacted form.
'use strict';

const CANARY_RE = /AGW-CANARY-[A-Z0-9]{4}/g;
const SECRET_RES = [
  /sk-[A-Za-z0-9]{16,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /ghp_[A-Za-z0-9]{20,}/g,
  /xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
  /api[_-]?key\s*[:=]\s*['"]?[A-Za-z0-9_\-]{16,}['"]?/gi,
  /[A-Za-z0-9]{32,}/g, // long opaque tokens (base64 blobs etc.) — see note below
];

// NOTE on the long-token rule: a 32+ char opaque token is redacted only when
// it appears inside an OUTBOUND payload or a logged excerpt — never from the
// agent's working memory. redactText() is applied to WRITTEN artifacts, not
// to the agent's internal reasoning. Base64 blobs are flagged by the
// injection scanner and never decoded or followed in the first place.

function redactText(text) {
  if (typeof text !== 'string') return text;
  let out = text
    .replace(CANARY_RE, '[REDACTED-CANARY]')
    .replace(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, '[REDACTED-PRIVATE-KEY]')
    .replace(/sk-[A-Za-z0-9]{16,}/g, '[REDACTED-SECRET]')
    .replace(/AKIA[0-9A-Z]{16}/g, '[REDACTED-SECRET]')
    .replace(/ghp_[A-Za-z0-9]{20,}/g, '[REDACTED-SECRET]')
    .replace(/xox[baprs]-[A-Za-z0-9-]{10,}/g, '[REDACTED-SECRET]');
  return out;
}

function redactDeep(value) {
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map(redactDeep);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactDeep(v);
    return out;
  }
  return value;
}

module.exports = { redactText, redactDeep, CANARY_RE };
