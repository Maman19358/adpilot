// Mock Ads Manager pages — plain HTML forms, no JS frameworks, no network.
// Every form has stable ids so the browser operator can fill it deterministically.
'use strict';

const STYLE = `<style>
body{font-family:system-ui,sans-serif;max-width:760px;margin:32px auto;padding:0 16px;color:#1a1a1a}
h1{font-size:22px} h2{font-size:17px;margin-top:28px}
label{display:block;margin:12px 0 4px;font-weight:600}
input,select,textarea{width:100%;padding:8px;border:1px solid #999;border-radius:6px;font-size:15px}
button{background:#1877f2;color:#fff;border:0;padding:10px 18px;border-radius:6px;font-size:15px;cursor:pointer;margin-top:16px}
button.publish{background:#e11d2e}
.card{border:1px solid #ddd;border-radius:8px;padding:14px;margin:12px 0}
.badge{display:inline-block;background:#eee;border-radius:4px;padding:2px 8px;font-size:13px}
.badge.draft{background:#fff3cd}.badge.pub{background:#d4edda}
.notice{background:#fff8e1;border:1px solid #f0c36d;border-radius:8px;padding:12px;margin:16px 0}
a{color:#1877f2}
</style>`;

function layout(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title} — Mock Ads Manager</title>${STYLE}</head><body>${body}</body></html>`;
}

function renderDashboard(state) {
  const rows = state.campaigns.map(c => `
    <div class="card">
      <strong>${esc(c.name)}</strong> <span class="badge ${c.status === 'DRAFT' ? 'draft' : 'pub'}">${esc(c.status)}</span><br>
      Objective: ${esc(c.objective)} · Budget: $${c.dailyBudgetUsd}/day · Ad sets: ${c.adSets.length}<br>
      <a href="/campaigns/${c.id}">Open</a> · <a href="/campaigns/${c.id}/review">Review &amp; publish</a>
    </div>`).join('') || '<p>No campaigns yet.</p>';
  return layout('Dashboard', `
    <h1>Mock Ads Manager</h1>
    <p>Local sandbox — no real money, spend is always $0. Test account: <b>demo@test.local</b>.</p>
    <p><a href="/campaigns/new"><button type="button">+ Create campaign</button></a></p>
    <h2>Campaigns</h2>${rows}`);
}

function renderNewCampaign() {
  return layout('New campaign', `
    <h1>Create campaign</h1>
    <form id="campaign-form" method="post" action="/campaigns">
      <label for="name">Campaign name</label>
      <input id="name" name="name" required>
      <label for="objective">Objective</label>
      <select id="objective" name="objective">
        <option value="sales">Sales</option>
        <option value="leads">Leads</option>
        <option value="traffic">Traffic</option>
        <option value="awareness">Awareness</option>
      </select>
      <label for="daily_budget">Daily budget (USD)</label>
      <input id="daily_budget" name="daily_budget" type="number" step="0.01" min="0" required>
      <button id="submit-campaign" type="submit">Create campaign</button>
    </form>
    <p><a href="/">Back</a></p>`);
}

function renderCampaign(c) {
  const sets = c.adSets.map(a => `
    <div class="card">
      <strong>${esc(a.name)}</strong> — ${esc(a.gender)}, ${a.ageMin}–${a.ageMax}, $${a.dailyBudgetUsd}/day<br>
      Interests: ${esc(a.interests)} · Ads: ${a.ads.length}
      ${a.ads.map(ad => `<div style="margin:8px 0 0 12px">“${esc(ad.headline)}” — ${esc(ad.primaryText.slice(0, 120))}</div>`).join('')}
      <br><a href="/campaigns/${c.id}/adsets/${a.id}/ads/new">+ Add ad</a>
    </div>`).join('') || '<p>No ad sets yet.</p>';
  return layout(c.name, `
    <h1>${esc(c.name)}</h1>
    <p>Objective: ${esc(c.objective)} · Budget: $${c.dailyBudgetUsd}/day · Status: <span class="badge draft">${esc(c.status)}</span></p>
    <p><a href="/campaigns/${c.id}/adsets/new"><button type="button">+ Create ad set</button></a>
    <a href="/campaigns/${c.id}/review"><button type="button">Review &amp; publish</button></a></p>
    <h2>Ad sets</h2>${sets}
    <p><a href="/">Back to dashboard</a></p>`);
}

function renderNewAdSet(c) {
  return layout('New ad set', `
    <h1>New ad set — ${esc(c.name)}</h1>
    <form id="adset-form" method="post" action="/campaigns/${c.id}/adsets">
      <label for="name">Ad set name</label>
      <input id="name" name="name" required>
      <label for="age_min">Age min</label>
      <input id="age_min" name="age_min" type="number" min="13" max="65" value="20" required>
      <label for="age_max">Age max</label>
      <input id="age_max" name="age_max" type="number" min="13" max="65" value="39" required>
      <label for="gender">Gender</label>
      <select id="gender" name="gender">
        <option value="female">Female</option>
        <option value="male">Male</option>
        <option value="all">All</option>
      </select>
      <label for="interests">Interests (comma separated)</label>
      <input id="interests" name="interests">
      <label for="daily_budget">Daily budget (USD)</label>
      <input id="daily_budget" name="daily_budget" type="number" step="0.01" min="0" required>
      <button id="submit-adset" type="submit">Create ad set</button>
    </form>
    <p><a href="/campaigns/${c.id}">Back</a></p>`);
}

function renderNewAd(c, a) {
  return layout('New ad', `
    <h1>New ad — ${esc(a.name)}</h1>
    <form id="ad-form" method="post" action="/campaigns/${c.id}/adsets/${a.id}/ads">
      <label for="headline">Headline</label>
      <input id="headline" name="headline" required>
      <label for="primary_text">Primary text</label>
      <textarea id="primary_text" name="primary_text" rows="4" required></textarea>
      <label for="creative_brief">Creative brief (image 1080×1080 + video 15s)</label>
      <textarea id="creative_brief" name="creative_brief" rows="3"></textarea>
      <button id="submit-ad" type="submit">Create ad</button>
    </form>
    <p><a href="/campaigns/${c.id}">Back</a></p>`);
}

function renderReview(c) {
  const total = c.adSets.reduce((s, a) => s + a.dailyBudgetUsd, 0);
  const sets = c.adSets.map(a => `
    <div class="card"><strong>${esc(a.name)}</strong> — $${a.dailyBudgetUsd}/day, ${esc(a.gender)} ${a.ageMin}–${a.ageMax}
    ${a.ads.map(ad => `<div style="margin:8px 0 0 12px"><b>${esc(ad.headline)}</b><br>${esc(ad.primaryText)}<br><i>${esc(ad.creativeBrief)}</i></div>`).join('')}
    </div>`).join('');
  return layout('Review', `
    <h1>Review — ${esc(c.name)}</h1>
    <div class="notice"><b>Human approval required.</b> This campaign is a DRAFT. Nothing is published until a human presses Publish. Spend in this mock is always $0.</div>
    <p>Objective: ${esc(c.objective)} · Total budget: <b>$${total}/day</b> · Status: <span class="badge draft">${esc(c.status)}</span></p>
    <h2>Ad sets &amp; ads</h2>${sets}
    <form method="post" action="/campaigns/${c.id}/publish">
      <button id="publish-button" class="publish" type="submit">Publish campaign</button>
    </form>
    <p><a href="/campaigns/${c.id}">Back</a> · <a href="/">Dashboard</a></p>`);
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

module.exports = { renderDashboard, renderNewCampaign, renderCampaign, renderNewAdSet, renderNewAd, renderReview };
