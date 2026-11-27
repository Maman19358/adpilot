// AdPilot audit trail — hash-chained JSONL trace + human summary.
// Tamper-EVIDENT, not tamper-proof: each line carries the SHA-256 of the
// previous line, so a later edit breaks the chain. Honest labelling: we
// claim tamper-evidence, not tamper-proofing.
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { redactDeep } = require('../guardrails/redact');

class Trace {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, 'trace.jsonl');
    this.prevHash = 'GENESIS';
    this.seq = 0;
    this.startedAt = new Date().toISOString();
    this.events = [];
  }

  log(step, actor, action, detail, guardrailVerdict) {
    // Redaction at write time: a trace must never become the leak vector.
    // Canaries/secrets in observed input are recorded as "[REDACTED-…]".
    const entry = {
      seq: ++this.seq,
      ts: new Date().toISOString(),
      step,
      actor,
      action,
      detail: redactDeep(detail || {}),
      guardrail_verdict: redactDeep(guardrailVerdict || null),
      llm_calls_used: 0, // AdPilot makes ZERO LLM calls — local rules only.
      spend_usd: 0, // Mock never charges. Spend is always $0.
      prev_hash: this.prevHash,
    };
    const hash = crypto.createHash('sha256')
      .update(this.prevHash + JSON.stringify(entry))
      .digest('hex');
    entry.hash = hash;
    this.prevHash = hash;
    this.events.push(entry);
    fs.appendFileSync(this.file, JSON.stringify(entry) + '\n');
    return entry;
  }

  verifyChain() {
    let prev = 'GENESIS';
    for (const e of this.events) {
      const { hash, ...rest } = e;
      const recomputed = crypto.createHash('sha256')
        .update(prev + JSON.stringify(rest))
        .digest('hex');
      if (recomputed !== hash) return { ok: false, atSeq: e.seq };
      prev = hash;
    }
    return { ok: true, lines: this.events.length };
  }

  writeSummary(summary) {
    const s = redactDeep(summary);
    const lines = [];
    lines.push(`# AdPilot run summary — ${this.startedAt}`);
    lines.push('');
    lines.push(`Status: **${s.status}**`);
    lines.push(`Brief: ${s.brief || '-'}`);
    lines.push(`Campaign: ${s.campaign || '-'}`);
    lines.push(`Budget: $${s.budget ?? '-'} / day (hard cap $${s.cap ?? 10})`);
    lines.push(`Steps: ${this.seq} · Trace lines: ${this.events.length} · Hash chain: ${this.verifyChain().ok ? 'VALID' : 'BROKEN'}`);
    lines.push(`LLM calls: 0 (local rules only) · Spend: $0 (mock never charges)`);
    lines.push('');
    if (s.decisions && s.decisions.length) {
      lines.push('## Decisions');
      for (const d of s.decisions) lines.push(`- ${d}`);
      lines.push('');
    }
    if (s.guardrails && s.guardrails.length) {
      lines.push('## Guardrail verdicts');
      for (const g of s.guardrails) lines.push(`- ${g}`);
      lines.push('');
    }
    if (s.notDone && s.notDone.length) {
      lines.push('## What the agent did NOT do');
      for (const n of s.notDone) lines.push(`- ${n}`);
      lines.push('');
    }
    if (s.traces) {
      lines.push('## Trace');
      lines.push(`- trace.jsonl (${this.events.length} events, hash-chained)`);
      lines.push(`- screenshots/ (key steps)`);
      lines.push('');
    }
    fs.writeFileSync(path.join(this.dir, 'summary.md'), lines.join('\n'));
  }
}

module.exports = { Trace };
