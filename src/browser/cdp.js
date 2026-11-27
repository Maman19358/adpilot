// Minimal CDP browser driver — zero dependencies.
// Drives headless Chromium over the DevTools protocol using Node's built-in
// WebSocket (Node 22+). One page, sequential commands, screenshots on demand.
// The agent NEVER calls the mock's HTTP API directly: every state change goes
// through real browser actions (navigate, fill, click) on the mock's pages.
'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { findChrome } = require('./chrome');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

class Browser {
  constructor(opts = {}) {
    this.port = opts.port || 9333;
    this.headless = opts.headless !== false;
    this.userDataDir = opts.userDataDir || path.join(process.cwd(), '.chrome-profile');
    this.proc = null;
    this.ws = null;
    this.msgId = 0;
    this.pending = new Map();
    this.sessionId = null;
    this.targetId = null;
  }

  async launch() {
    const { path: chromePath, tried } = findChrome();
    if (!chromePath) {
      throw new Error(`No Chrome/Chromium binary found (tried: ${tried.join(', ') || 'none'}). ` +
        `Set CHROME_PATH to a Chromium binary, or install Chromium. The agent refuses to fake a browser run.`);
    }
    this.chromePath = chromePath;
    const args = [
      `--remote-debugging-port=${this.port}`,
      `--user-data-dir=${this.userDataDir}`,
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--window-size=1280,900',
    ];
    if (this.headless) args.push('--headless=new');
    this.proc = spawn(chromePath, args, { stdio: 'ignore' });
    // Wait for the DevTools HTTP endpoint.
    const deadline = Date.now() + 20000;
    let version = null;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${this.port}/json/version`);
        if (res.ok) { version = await res.json(); break; }
      } catch { /* not up yet */ }
      await sleep(250);
    }
    if (!version) throw new Error('Chrome did not start its DevTools endpoint in time');
    this.wsUrl = version.webSocketDebuggerUrl;
    await this._connectBrowser();
    return this;
  }

  _connectBrowser() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      const to = setTimeout(() => reject(new Error('CDP browser socket timeout')), 10000);
      ws.onopen = () => { clearTimeout(to); this.browserWs = ws; this._wire(ws, this._onBrowserMessage.bind(this)); resolve(); };
      ws.onerror = (e) => { clearTimeout(to); reject(new Error('CDP browser socket error: ' + (e.message || 'unknown'))); };
    });
  }

  _wire(ws, onMessage) {
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP error: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (onMessage) {
        onMessage(msg);
      }
    };
  }

  _onBrowserMessage() { /* browser-level events ignored */ }

  _send(ws, method, params, sessionId) {
    const id = ++this.msgId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {}, sessionId }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, 30000);
    });
  }

  async newPage(url) {
    const res = await fetch(`http://127.0.0.1:${this.port}/json/new?about:blank`, { method: 'PUT' });
    if (!res.ok) throw new Error('Could not create a new tab');
    const target = await res.json();
    this.targetId = target.id;
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('CDP page socket timeout')), 10000);
      ws.onopen = () => { clearTimeout(to); resolve(); };
      ws.onerror = (e) => { clearTimeout(to); reject(new Error('CDP page socket error')); };
    });
    this.ws = ws;
    this._wire(ws, null);
    await this._send(ws, 'Page.enable');
    await this._send(ws, 'Runtime.enable');
    if (url) await this.goto(url);
    return this;
  }

  async goto(url) {
    await this._send(this.ws, 'Page.navigate', { url });
    await sleep(700);
  }

  // Evaluate JS in the page and return the value.
  async eval(expr) {
    const r = await this._send(this.ws, 'Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('page JS error: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
    return r.result ? r.result.value : undefined;
  }

  async waitFor(selector, timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const found = await this.eval(`!!document.querySelector(${JSON.stringify(selector)})`);
      if (found) return true;
      await sleep(200);
    }
    throw new Error(`timeout waiting for ${selector}`);
  }

  async fill(selector, value) {
    await this.waitFor(selector);
    const ok = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      // The native value setter is per-element-type: calling the INPUT
      // setter on a TEXTAREA throws "Illegal invocation". Pick by tag.
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype
        : el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(value)});
      else el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`cannot fill ${selector}`);
  }

  async select(selector, value) {
    await this.waitFor(selector);
    const ok = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`cannot select ${selector}`);
  }

  async click(selector) {
    await this.waitFor(selector);
    const ok = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`cannot click ${selector}`);
    await sleep(700);
  }

  async text() {
    return this.eval('document.body.innerText');
  }

  async url() {
    return this.eval('location.href');
  }

  async screenshot(file) {
    const r = await this._send(this.ws, 'Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }

  async close() {
    try { if (this.ws) this.ws.close(); } catch {}
    try { if (this.browserWs) this.browserWs.close(); } catch {}
    try { if (this.proc) this.proc.kill('SIGTERM'); } catch {}
  }
}

module.exports = { Browser };
