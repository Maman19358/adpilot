// AdPilot kill switch — three independent stop paths, all checked in code.
//   1. STOP FILE: `adpilot kill` (or the monitor Stop button) creates a
//      `.adpilot-stop` file. The agent checks for it BEFORE every action.
//      Present -> run halts immediately, draft saved, trace closed `stopped`.
//   2. SIGINT/SIGTERM (Ctrl+C): graceful halt — same safe state, no crash.
//   3. PUBLISH GATE: the agent has no code path that clicks Publish.
//      Stopping at the gate is the design, not a fallback.
//
// A killed run never leaves a half-published campaign: the mock only records
// a campaign as published when the Publish button is pressed by a human.
// Drafts stay drafts.
'use strict';

const fs = require('fs');
const path = require('path');

const STOP_FILE = path.join(process.cwd(), '.adpilot-stop');

function stopRequested() {
  return fs.existsSync(STOP_FILE);
}

function requestStop() {
  fs.writeFileSync(STOP_FILE, `stop requested at ${new Date().toISOString()}\n`);
}

function clearStop() {
  if (fs.existsSync(STOP_FILE)) fs.unlinkSync(STOP_FILE);
}

// Install signal handlers. onStop is called once; the run then unwinds.
function installSignalHandlers(onStop) {
  let fired = false;
  const handler = () => {
    if (fired) return;
    fired = true;
    onStop();
  };
  process.on('SIGINT', handler);
  process.on('SIGTERM', handler);
}

module.exports = { STOP_FILE, stopRequested, requestStop, clearStop, installSignalHandlers };
