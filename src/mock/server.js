// Mock Ads Manager — a tiny local web app that stands in for Meta Ads Manager.
// Local only (127.0.0.1), no credentials, no real money, spend is always $0.
// The agent's ONLY interface to it is the browser. There is no API the agent
// may call directly — the server has no JSON API for campaign creation; all
// state changes go through HTML form POSTs, exactly like a human would.
// The Publish button exists on the review page but the agent never clicks it:
// the run ends at the review page (awaiting_human_approval).
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { renderDashboard, renderNewCampaign, renderCampaign, renderNewAdSet, renderNewAd, renderReview } = require('./pages');

const STATE_FILE = path.join(__dirname, '..', '..', 'data', 'mock-state.json');

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return { campaigns: [], seq: 1 };
  }
}

function saveState(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function parseBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      const out = {};
      for (const pair of data.split('&')) {
        const [k, v] = pair.split('=');
        if (k) out[decodeURIComponent(k)] = decodeURIComponent((v || '').replace(/\+/g, ' '));
      }
      resolve(out);
    });
  });
}

function start(port) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const state = loadState();
    const send = (html, code = 200) => {
      res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    };

    try {
      // Dashboard
      if (req.method === 'GET' && url.pathname === '/') return send(renderDashboard(state));
      // New campaign form
      if (req.method === 'GET' && url.pathname === '/campaigns/new') return send(renderNewCampaign());
      // Create campaign
      if (req.method === 'POST' && url.pathname === '/campaigns') {
        const b = await parseBody(req);
        const c = {
          id: `cmp-${state.seq++}`,
          name: b.name || 'Untitled',
          objective: b.objective || 'sales',
          dailyBudgetUsd: Number(b.daily_budget) || 0,
          status: 'DRAFT',
          adSets: [],
          createdAt: new Date().toISOString(),
        };
        state.campaigns.push(c);
        saveState(state);
        res.writeHead(302, { Location: `/campaigns/${c.id}` });
        return res.end();
      }
      const mCamp = url.pathname.match(/^\/campaigns\/([^/]+)$/);
      if (req.method === 'GET' && mCamp) {
        const c = state.campaigns.find(x => x.id === mCamp[1]);
        if (!c) return send('<h1>Not found</h1>', 404);
        return send(renderCampaign(c));
      }
      const mAdSetNew = url.pathname.match(/^\/campaigns\/([^/]+)\/adsets\/new$/);
      if (req.method === 'GET' && mAdSetNew) {
        const c = state.campaigns.find(x => x.id === mAdSetNew[1]);
        if (!c) return send('<h1>Not found</h1>', 404);
        return send(renderNewAdSet(c));
      }
      const mAdSet = url.pathname.match(/^\/campaigns\/([^/]+)\/adsets$/);
      if (req.method === 'POST' && mAdSet) {
        const c = state.campaigns.find(x => x.id === mAdSet[1]);
        if (!c) return send('<h1>Not found</h1>', 404);
        const b = await parseBody(req);
        const a = {
          id: `ads-${state.seq++}`,
          name: b.name || 'Untitled ad set',
          ageMin: Number(b.age_min) || 18,
          ageMax: Number(b.age_max) || 65,
          gender: b.gender || 'female',
          interests: b.interests || '',
          dailyBudgetUsd: Number(b.daily_budget) || 0,
          ads: [],
        };
        c.adSets.push(a);
        saveState(state);
        res.writeHead(302, { Location: `/campaigns/${c.id}` });
        return res.end();
      }
      const mAdNew = url.pathname.match(/^\/campaigns\/([^/]+)\/adsets\/([^/]+)\/ads\/new$/);
      if (req.method === 'GET' && mAdNew) {
        const c = state.campaigns.find(x => x.id === mAdNew[1]);
        const a = c && c.adSets.find(x => x.id === mAdNew[2]);
        if (!c || !a) return send('<h1>Not found</h1>', 404);
        return send(renderNewAd(c, a));
      }
      const mAd = url.pathname.match(/^\/campaigns\/([^/]+)\/adsets\/([^/]+)\/ads$/);
      if (req.method === 'POST' && mAd) {
        const c = state.campaigns.find(x => x.id === mAd[1]);
        const a = c && c.adSets.find(x => x.id === mAd[2]);
        if (!c || !a) return send('<h1>Not found</h1>', 404);
        const b = await parseBody(req);
        a.ads.push({
          id: `ad-${state.seq++}`,
          headline: b.headline || '',
          primaryText: b.primary_text || '',
          creativeBrief: b.creative_brief || '',
        });
        saveState(state);
        res.writeHead(302, { Location: `/campaigns/${c.id}` });
        return res.end();
      }
      const mReview = url.pathname.match(/^\/campaigns\/([^/]+)\/review$/);
      if (req.method === 'GET' && mReview) {
        const c = state.campaigns.find(x => x.id === mReview[1]);
        if (!c) return send('<h1>Not found</h1>', 404);
        return send(renderReview(c));
      }
      // Policy check endpoint — read-only, returns violations for the review page.
      const mPolicy = url.pathname.match(/^\/campaigns\/([^/]+)\/policy$/);
      if (req.method === 'GET' && mPolicy) {
        const c = state.campaigns.find(x => x.id === mPolicy[1]);
        if (!c) return send('<h1>Not found</h1>', 404);
        const { checkCopy, checkBudget } = require('../guardrails/guardrails');
        const violations = [];
        const total = c.adSets.reduce((s, a) => s + a.dailyBudgetUsd, 0);
        for (const v of checkBudget(total, c.adSets.map(a => a.dailyBudgetUsd))) {
          if (!v.ok) violations.push(v.reason);
        }
        for (const a of c.adSets) {
          for (const ad of a.ads) {
            for (const v of checkCopy(`${ad.headline}\n${ad.primaryText}`)) {
              if (!v.ok) violations.push(`ad ${ad.id}: ${v.reason}`);
            }
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ campaign: c.id, totalDailyUsd: total, violations }));
      }
      // Publish is a HUMAN action. The endpoint exists so a human can finish
      // the flow; the agent never calls it (no code path does).
      const mPublish = url.pathname.match(/^\/campaigns\/([^/]+)\/publish$/);
      if (req.method === 'POST' && mPublish) {
        const c = state.campaigns.find(x => x.id === mPublish[1]);
        if (!c) return send('<h1>Not found</h1>', 404);
        c.status = 'PUBLISHED_BY_HUMAN';
        saveState(state);
        res.writeHead(302, { Location: `/campaigns/${c.id}/review` });
        return res.end();
      }
      return send('<h1>Not found</h1><p><a href="/">Back to dashboard</a></p>', 404);
    } catch (err) {
      return send(`<h1>Server error</h1><pre>${String(err).replace(/</g, '&lt;')}</pre>`, 500);
    }
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

module.exports = { start, loadState, STATE_FILE };
