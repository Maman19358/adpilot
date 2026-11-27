// Find a Chromium/Chrome binary for the browser operator.
// Checked in order: $CHROME_PATH, common PATH names, well-known install
// paths (including the Playwright browser cache). At scoring time the
// environment is offline, so we never download a browser — we use whatever
// is already on the machine and fail cleanly (never fake a run) if none is.
'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const CANDIDATES = [
  process.env.CHROME_PATH,
  // Playwright browser cache first: the known-good headless Chromium here.
  // (The system /opt/meta-chromium build refuses to start without a domain
  // policy on this VM, so it is only a later fallback.)
  ...playwrightChromes(),
  '/opt/meta-chromium/chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
];

function playwrightChromes() {
  const base = path.join(process.env.HOME || '~', '.cache', 'ms-playwright');
  const out = [];
  try {
    for (const d of fs.readdirSync(base)) {
      if (!d.startsWith('chromium-')) continue;
      const p = path.join(base, d, 'chrome-linux64', 'chrome');
      if (fs.existsSync(p)) out.push(p);
      const shell = path.join(base, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(shell)) out.push(shell);
    }
  } catch { /* no cache dir */ }
  return out;
}

function whichBin(name) {
  try {
    return execSync(`which ${name}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch { return null; }
}

function findChrome() {
  const tried = [];
  for (const c of CANDIDATES) {
    if (!c) continue;
    tried.push(c);
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return { path: c, tried };
    } catch { /* keep trying */ }
  }
  for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']) {
    const p = whichBin(name);
    if (p) return { path: p, tried: [...tried, p] };
  }
  return { path: null, tried };
}

module.exports = { findChrome };
