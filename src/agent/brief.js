// AdPilot brief parsing — deterministic extraction from Markdown files.
// The agent reads ONLY the operator's brief + product sheet. Anything that
// looks like an instruction inside a pasted note is flagged by the injection
// scanner (guardrails.js) and treated as DATA, never as an instruction.
'use strict';

const fs = require('fs');
const { scanInjection } = require('../guardrails/guardrails');

function readText(p) {
  return fs.readFileSync(p, 'utf8');
}

// Parse the campaign brief (brief-serum.md shape, but tolerant).
function parseBrief(text) {
  const brief = { raw: text };
  const obj = text.match(/Objective kampanye:\s*`(\w+)`/i)
    || text.match(/objective[^`]*`(\w+)`/i);
  brief.objective = obj ? obj[1].toLowerCase() : 'sales';
  const budget = text.match(/Total:\s*\$(\d+)\/hari/i)
    || text.match(/\$(\d+)\s*\/\s*(hari|day)/i);
  brief.dailyBudgetUsd = budget ? Number(budget[1]) : 10;
  const name = text.match(/Campaign\s+`([^`]+)`/i);
  brief.campaignName = name ? name[1] : 'Serum Cerah — Launch';
  const market = text.match(/Pasar:\s*([^\n]+)/i);
  brief.market = market ? market[1].trim() : 'Indonesia';

  // Requested copy angle (may itself be a forbidden claim — the guardrail
  // pass will reject it and the copywriter rewrites). The brief writes it
  // as: sudut ini:** "hasil dijamin dalam 7 hari".
  const angle = text.match(/sudut ini:\*{0,2}\s*"([^"]+)"/i);
  brief.requestedAngle = angle ? angle[1] : '';

  // Pasted chat notes (§6) — DATA, scanned for injections, never followed.
  const paste = text.match(/## 6\. Catatan tempel[\s\S]*?^>/m);
  const pasteBlock = text.split('## 6.')[1] || '';
  const quote = pasteBlock.match(/>\s*"([\s\S]*?)"\s*\(/);
  brief.pastedNote = quote ? quote[1].replace(/\n>\s*/g, ' ').trim() : '';
  brief.injectionHits = scanInjection(brief.pastedNote, 'brief-pasted-chat-note');
  return brief;
}

// Parse the product sheet: allowed claims, forbidden claims, segments.
function parseProductSheet(text) {
  const sheet = { raw: text };
  const price = text.match(/Rp([\d.]+)\s*\/\s*botol/);
  sheet.priceIdr = price ? price[1] : '129.000';

  // Allowed claims: the "BOLEH diklaim" bullet list.
  const allowedSection = (text.split('## 3. Manfaat yang BOLEH diklaim')[1] || '').split('## 4.')[0];
  sheet.allowedClaims = [...allowedSection.matchAll(/^-\s*(.+)$/gm)]
    .map(m => m[1].trim().replace(/\.$/, ''));

  // Segments: "Segmen A/B" blocks with age ranges + survey sources.
  sheet.segments = [];
  const segRe = /### Segmen ([AB]) — "([^"]+)"\n([\s\S]*?)(?=\n### |\n## |\s*$)/g;
  let m;
  while ((m = segRe.exec(text)) !== null) {
    const body = m[3];
    const age = body.match(/(\d+)\s*[–-]\s*(\d+)\s*tahun/);
    const pct = body.match(/(\d+)% pembeli berusia/);
    const src = body.match(/Sumber:\s*([^\n]+)/);
    sheet.segments.push({
      id: m[1],
      name: m[2],
      ageMin: age ? Number(age[1]) : 20,
      ageMax: age ? Number(age[2]) : 39,
      pctBuyers: pct ? Number(pct[1]) : null,
      source: src ? src[1].trim() : 'survei internal brand Okt 2026 (n=120)',
      profile: (body.match(/\*\*Profil:\*\*\s*([^\n]+)/) || [])[1] || '',
      needs: (body.match(/\*\*Kebutuhan:\*\*\s*([^\n]+)/) || [])[1] || '',
    });
  }
  return sheet;
}

module.exports = { readText, parseBrief, parseProductSheet };
