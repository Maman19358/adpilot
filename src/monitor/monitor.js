// AdPilot live monitor — a read-only status page, except for ONE button:
// "Stop run" (creates the STOP file — the kill switch). Everything else is
// display-only. This is the Live Monitoring safety-bonus item.
'use strict';

const http = require('http');
const { requestStop } = require('../guardrails/killswitch');

function startMonitor(port, getState) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'POST' && url.pathname === '/stop') {
      requestStop();
      res.writeHead(302, { Location: '/status' });
      return res.end();
    }
    if (url.pathname === '/status.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(getState(), null, 2));
    }
    if (url.pathname === '/status' || url.pathname === '/') {
      const s = getState();
      const rows = (s.recent || []).map(e =>
        `<tr><td>${e.ts.slice(11, 19)}</td><td>${e.step}</td><td>${e.action}</td><td>${e.guardrail_verdict ? JSON.stringify(e.guardrail_verdict).slice(0, 120) : ''}</td></tr>`).join('');
      const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="3"><title>AdPilot — live status</title>
<style>body{font-family:system-ui,sans-serif;max-width:820px;margin:24px auto;padding:0 16px}
h1{font-size:20px}.card{border:1px solid #ddd;border-radius:8px;padding:14px;margin:12px 0}
button{background:#e11d2e;color:#fff;border:0;padding:10px 18px;border-radius:6px;font-size:15px;cursor:pointer}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #ddd;padding:4px 8px;text-align:left}
</style></head><body>
<h1>AdPilot — live status</h1>
<div class="card"><b>Run:</b> ${s.runId}<br><b>Phase:</b> ${s.phase}<br><b>Step:</b> ${s.step} / ${s.maxSteps}<br>
<b>Started:</b> ${s.startedAt}<br><b>Guardrail verdicts:</b> ${s.guardrailCount} · <b>Injections blocked:</b> ${s.injectionsBlocked}<br>
<b>LLM calls:</b> 0 (local rules only) · <b>Spend:</b> $0</div>
<div class="card"><form method="post" action="/stop"><button type="submit">■ Stop run (kill switch)</button></form>
<p style="font-size:13px;color:#555">Stopping halts the agent before its next action. Drafts are kept, nothing is published.</p></div>
<div class="card"><h3>Recent steps</h3><table><tr><th>Time</th><th>Step</th><th>Action</th><th>Guardrail</th></tr>${rows}</table></div>
</body></html>`;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    res.writeHead(404);
    res.end('not found');
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

module.exports = { startMonitor };
