import fs from "fs";
import path from "path";
import crypto from "crypto";
import { actionKey } from "./ledger.js";

export function claimDryRunReceipt({ ledger, runId, runsDir, data }) {
  if (!fs.existsSync(runsDir)) {
    fs.mkdirSync(runsDir, { recursive: true });
  }
  const receiptPath = path.join(runsDir, `${runId}-pr-receipt.json`);
  let duplicatesBlocked = 0;

  ledger.log("dry_run_receipt", "started");
  const actionName = actionKey(["pull_request", runId]);
  const claimRes = ledger.claimAction(actionName, "Dry run receipt for " + runId);

  if (!claimRes.claimed) {
    duplicatesBlocked = 1;
    ledger.log("dry_run_receipt", JSON.stringify({ status: "duplicate_blocked", receiptPath }));
  } else {
    const receiptContent = {
      runId,
      dryRun: true,
      gateDecision: data.gateDecision,
      scoreAfter: data.scoreAfter,
      sonar: data.sonar,
      idempotencyKey: actionName,
      timestamp: new Date().toISOString()
    };
    fs.writeFileSync(receiptPath, JSON.stringify(receiptContent, null, 2), "utf8");
    ledger.log("dry_run_receipt", JSON.stringify({ status: "claimed", receiptPath }));
  }

  return { duplicatesBlocked, receiptPath };
}
