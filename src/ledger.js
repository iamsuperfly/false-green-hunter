import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function actionKey(parts) {
  const joined = parts.join(':::');
  return crypto.createHash('sha256').update(joined).digest('hex');
}

export function createLedger(runId, runsDir = 'runs') {
  if (!fs.existsSync(runsDir)) {
    fs.mkdirSync(runsDir, { recursive: true });
  }

  const logPath = path.join(runsDir, `${runId}.log`);
  const checkpointPath = path.join(runsDir, `${runId}-checkpoint.json`);
  const ledgerPath = path.join(runsDir, `${runId}-ledger.json`);

  let claimedActions = {};
  if (fs.existsSync(ledgerPath)) {
    try {
      claimedActions = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    } catch (e) {
      claimedActions = {};
    }
  }

  let attempted = 0;
  let refused = 0;
  let duplicatesBlocked = 0;

  // Load existing attempted/refused counts from ledger/checkpoint if any
  if (fs.existsSync(checkpointPath)) {
    try {
      const cp = JSON.parse(fs.readFileSync(checkpointPath, 'utf8'));
      attempted = cp.attempted || 0;
      refused = cp.refused || 0;
      duplicatesBlocked = cp.duplicatesBlocked || 0;
    } catch (e) {}
  }

  function saveCheckpoint(extra = {}) {
    const cp = {
      runId,
      attempted,
      refused,
      duplicatesBlocked,
      timestamp: new Date().toISOString(),
      ...extra
    };
    fs.writeFileSync(checkpointPath, JSON.stringify(cp, null, 2), 'utf8');
  }

  function saveLedger() {
    fs.writeFileSync(ledgerPath, JSON.stringify(claimedActions, null, 2), 'utf8');
  }

  return {
    log(step, detail) {
      const line = `[${new Date().toISOString()}] [${step}] ${detail}\n`;
      fs.appendFileSync(logPath, line, 'utf8');
      attempted++;
      saveCheckpoint();
    },

    claimAction(actionKeyVal, detail) {
      if (claimedActions[actionKeyVal]) {
        duplicatesBlocked++;
        saveCheckpoint();
        saveLedger();
        return { claimed: false, duplicateBlocked: true };
      }
      claimedActions[actionKeyVal] = { detail, timestamp: new Date().toISOString() };
      saveLedger();
      return { claimed: true };
    },

    recordRefusal(reason) {
      refused++;
      const line = `[${new Date().toISOString()}] [REFUSAL] ${reason}\n`;
      fs.appendFileSync(logPath, line, 'utf8');
      saveCheckpoint();
    },

    counts() {
      return {
        attempted,
        refused,
        duplicatesBlocked
      };
    }
  };
}
