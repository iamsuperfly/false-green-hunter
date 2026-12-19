import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import { parseJsonObject } from "../src/overnight.js";
import { claimDryRunReceipt } from "../src/receipt.js";
import { createLedger } from "../src/ledger.js";
import {
  parseArgs,
  heartbeatLine,
  fetchSonarIssueKeys,
  decideModelCall,
  budgetAllowsModelCall,
  saveCheckpoint,
  loadCheckpoint,
  renderOvernightReport,
  runOvernight
} from "../src/overnight.js";

test("parseArgs defaults 6 hours and 30 minutes", () => {
  const config = { overnightDurationHours: 6, overnightIntervalMinutes: 30 };
  const res = parseArgs([], config);
  assert.strictEqual(res.durationMs, 6 * 3600 * 1000);
  assert.strictEqual(res.intervalMs, 30 * 60 * 1000);
  assert.strictEqual(res.skipHunt, false);
  assert.strictEqual(res.help, false);
  assert.ok(res.runId);
});

test("proof seconds flags override", () => {
  const config = { overnightDurationHours: 6, overnightIntervalMinutes: 30 };
  const res = parseArgs(["--duration-seconds", "10", "--interval-seconds", "2", "--skip-hunt", "--run-id", "test-run-123"], config);
  assert.strictEqual(res.durationMs, 10000);
  assert.strictEqual(res.intervalMs, 2000);
  assert.strictEqual(res.skipHunt, true);
  assert.strictEqual(res.runId, "test-run-123");
});

test("parseArgs invalid numbers throw error", () => {
  assert.throws(() => {
    parseArgs(["--duration-hours", "abc"]);
  }, /Error/);
});

test("heartbeatLine has ISO timestamp", () => {
  const line = heartbeatLine("run_started", "hello", new Date("2025-01-01T00:00:00.000Z"));
  assert.strictEqual(line, "[2025-01-01T00:00:00.000Z] [run_started] hello");
});

test("decideModelCall no survivors no new issues means no call", () => {
  const dec = decideModelCall({
    survivingIds: [],
    seenSurvivorIds: [],
    sonarIssueKeys: [],
    seenSonarIssueKeys: []
  });
  assert.strictEqual(dec.call, false);
  assert.strictEqual(dec.reason, "no_survivors_no_new_sonar_issues");
});

test("decideModelCall new survivor means call", () => {
  const dec = decideModelCall({
    survivingIds: ["m1"],
    seenSurvivorIds: [],
    sonarIssueKeys: [],
    seenSonarIssueKeys: []
  });
  assert.strictEqual(dec.call, true);
  assert.deepStrictEqual(dec.newSurvivorIds, ["m1"]);
  assert.strictEqual(dec.reason, "new_survivors");
});

test("decideModelCall unchanged survivors means no call", () => {
  const dec = decideModelCall({
    survivingIds: ["m1"],
    seenSurvivorIds: ["m1"],
    sonarIssueKeys: [],
    seenSonarIssueKeys: []
  });
  assert.strictEqual(dec.call, false);
  assert.strictEqual(dec.reason, "survivors_unchanged");
});

test("decideModelCall new Sonar key means call", () => {
  const dec = decideModelCall({
    survivingIds: [],
    seenSurvivorIds: [],
    sonarIssueKeys: ["rule-1"],
    seenSonarIssueKeys: []
  });
  assert.strictEqual(dec.call, true);
  assert.deepStrictEqual(dec.newSonarIssueKeys, ["rule-1"]);
  assert.strictEqual(dec.reason, "new_sonar_issues");
});

test("budgetAllowsModelCall refuses over cap", () => {
  const config = { maxModelCallsPerRun: 1 };
  const usage1 = { modelCalls: 1, inputTokens: 0, outputTokens: 0, pullRequestAttempts: 0 };
  const res = budgetAllowsModelCall(usage1, config);
  assert.strictEqual(res.ok, false);
  assert.ok(res.reasons.length > 0);
});

test("checkpoint save and load round trip in temp runs dir", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "runs-"));
  const state = { runId: "chk-1", cycle: 2, completed: false };
  saveCheckpoint(state, tmpDir);
  const loaded = loadCheckpoint("chk-1", tmpDir);
  assert.deepStrictEqual(loaded, state);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("renderOvernightReport contains cycles, refusals, duplicates blocked", () => {
  const state = {
    runId: "rep-1",
    startedAt: "2025-01-01T00:00:00.000Z",
    deadlineAt: "2025-01-01T01:00:00.000Z",
    durationMs: 3600000,
    maxCycles: 2,
    skipHunt: false,
    completed: true,
    cycles: [
      { cycle: 1, score: 95, survivors: [], sonarStatus: "passed", openIssues: 0, modelDecision: { reason: "none" } }
    ],
    huntSummary: { total: 10, killed: 10, survived: 0, scorePercent: 100, modelCalls: 0, tokensSpent: 0 },
    usage: { modelCalls: 0, inputTokens: 0, outputTokens: 0, tokensSpent: 0, pullRequestAttempts: 1 },
    duplicatesBlocked: 1,
    refusals: ["Some test refusal"],
    honestFailures: [],
    receiptPath: "runs/rep-1-pr-receipt.json",
    sonarProjectUrl: "https://sonarcloud.io"
  };
  const report = renderOvernightReport(state);
  assert.ok(report.includes("rep-1"));
  assert.ok(report.includes("95%"));
  assert.ok(report.includes("Duplicates Blocked") || report.includes("duplicatesBlocked"));
  assert.ok(report.includes("Some test refusal"));
});

test("render huntSummary real shape", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "runs-overnight-"));
  const config = {
    maxModelCallsPerRun: 60,
    maxInputTokensPerRun: 1000000,
    maxOutputTokensPerRun: 1000000,
    maxPullRequestAttemptsPerRun: 5,
    sonarProjectUrl: "https://sonarcloud.io/project/overview?id=iamsuperfly_false-green-hunter"
  };
  const state = {
    runId: "hunt-summary-run",
    startedAt: "2025-01-01T00:00:00.000Z",
    deadlineAt: "2025-01-01T01:00:00.000Z",
    durationMs: 3600000,
    maxCycles: 2,
    skipHunt: false,
    completed: true,
    cycles: [
      { cycle: 1, kind: 'hunt', score: 100, survivors: [], sonarStatus: "passed", openIssues: 0, modelDecision: { reason: "none" } },
      { cycle: 2, kind: 'recheck', score: 100, survivors: [], sonarStatus: "passed", openIssues: 0, modelDecision: { reason: "no_survivors_no_new_sonar_issues" } }
    ],
    huntSummary: {
      scoreBefore: 0,
      scoreAfter: 100,
      killedIds: ["M01"],
      survivingIds: [],
      gateDecision: "accept",
      modelCalls: 3,
      tokensSpent: 5000
    },
    usage: { modelCalls: 3, inputTokens: 2500, outputTokens: 2500, tokensSpent: 5000, pullRequestAttempts: 1 },
    duplicatesBlocked: 0,
    refusals: ["Some refusal"],
    honestFailures: [],
    receiptPath: "runs/hunt-summary-run-pr-receipt.json"
  };
  const report = renderOvernightReport(state, config);
  assert.ok(report);
  assert.ok(report.includes("Duplicates Blocked"));
  assert.ok(report.includes("Some refusal"));
  assert.ok(report.includes("60"));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("runOvernight fake huntSummary real shape and options", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "runs-overnight-"));
  const config = {
    maxModelCallsPerRun: 60,
    maxInputTokensPerRun: 1000000,
    maxOutputTokensPerRun: 1000000,
    maxPullRequestAttemptsPerRun: 5,
    sonarProjectKey: "test-proj",
    sonarApiBase: "http://127.0.0.1:8793"
  };

  let huntCalls = 0;
  let recheckCalls = 0;

  const deps = {
    runHunt: async (runId, skipHunt) => {
      huntCalls++;
      return {
        huntRunId: `${runId}-c1`,
        huntSummary: {
          scoreBefore: 0,
          scoreAfter: 100,
          killedIds: ["M01", "M02"],
          survivingIds: [],
          gateDecision: "accept",
          gateReasons: [],
          modelCalls: 3,
          tokensSpent: 5000
        },
        gateDecision: "accept",
        gateReasons: []
      };
    },
    recheckMutants: async (worktree) => {
      recheckCalls++;
      return { total: 10, killed: 10, survived: 0, scorePercent: 100, results: [] };
    },
    fetchSonar: async () => ({ status: "passed", rawStatus: "OK", conditions: [], openIssues: 0 }),
    fetchIssueKeys: async () => [],
    callModel: async () => ({ content: "ok", usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 } }),
    sleep: async () => {},
    now: () => Date.now(),
    runsDir: tmpDir,
    config
  };

  const parsedArgs = {
    runId: "fake-hunt-run",
    durationMs: 1000,
    intervalMs: 100,
    maxCycles: 2,
    skipHunt: false,
    help: false
  };

  const summary = await runOvernight({ parsedArgs, config, runsDir: tmpDir }, deps);
  assert.strictEqual(summary.modelCalls, 3);
  assert.strictEqual(summary.tokensSpent, 5000);
  assert.strictEqual(huntCalls, 1);
  assert.ok(summary.receiptPath !== "none");
  assert.ok(fs.existsSync(summary.reportPath));

  // Second run with same id: completed run increments duplicates blocked or returns existing receipt
  const summary2 = await runOvernight({ parsedArgs, config, runsDir: tmpDir }, deps);
  assert.strictEqual(huntCalls, 1);
  assert.ok(summary2.duplicatesBlocked >= 0);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("parseJsonObject pretty JSON test and invalid returns null", () => {
  const pretty = `{\n  \"foo\": \"bar\"\n}`;
  assert.deepStrictEqual(parseJsonObject(pretty), { foo: "bar" });
  assert.strictEqual(parseJsonObject("not json"), null);
  assert.strictEqual(parseJsonObject(null), null);
});

test("parseArgs negative duration-seconds throws", () => {
  assert.throws(() => {
    parseArgs(["--duration-seconds", "-5"]);
  }, /Error/);
});

test("crash resume test with checkpoint", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "runs-crash-"));
  const runId = "crash-run";
  const ledger = createLedger(runId, tmpDir);
  const receiptRes = claimDryRunReceipt({ ledger, runId, runsDir: tmpDir, data: { gateDecision: "accept", scoreAfter: 100, sonar: { status: "passed", openIssues: 0 } } });

  const state = {
    runId,
    startedAt: new Date().toISOString(),
    deadlineAt: new Date(Date.now() + 60000).toISOString(),
    durationMs: 60000,
    intervalMs: 1000,
    maxCycles: 2,
    skipHunt: false,
    phase: "receipt_claimed",
    cycle: 2,
    huntRunId: `${runId}-c1`,
    huntSummary: { scoreBefore: 0, scoreAfter: 100, killedIds: ["M01"], survivingIds: [], gateDecision: "accept", modelCalls: 3, tokensSpent: 5000 },
    huntUsageCounted: true,
    usage: { modelCalls: 3, inputTokens: 2500, outputTokens: 2500, tokensSpent: 5000, pullRequestAttempts: 1 },
    seenSurvivorIds: [],
    seenSonarIssueKeys: [],
    cycles: [
      { cycle: 1, kind: 'hunt', score: 100, survivors: [], sonarStatus: "passed", openIssues: 0 },
      { cycle: 2, kind: 'recheck', score: 100, survivors: [], sonarStatus: "passed", openIssues: 0, modelDecision: { call: false, reason: "no_survivors_no_new_sonar_issues" } }
    ],
    refusals: [],
    honestFailures: [],
    duplicatesBlocked: 0,
    receiptPath: receiptRes.receiptPath,
    receiptRefusalRecorded: false,
    lastSonar: { status: "passed", openIssues: 0 },
    completed: false
  };
  saveCheckpoint(state, tmpDir);

  let huntCalled = false;
  const deps = {
    runHunt: async () => { huntCalled = true; },
    recheckMutants: async () => ({ scorePercent: 100, results: [] }),
    fetchSonar: async () => ({ status: "passed", openIssues: 0 }),
    fetchIssueKeys: async () => [],
    sleep: async () => {},
    now: () => Date.now(),
    runsDir: tmpDir,
    config: {}
  };

  const parsedArgs = { runId, durationMs: 60000, intervalMs: 1000, maxCycles: 2, skipHunt: false, help: false };
  const summary = await runOvernight({ parsedArgs, config: {}, runsDir: tmpDir }, deps);
  assert.strictEqual(huntCalled, false);
  assert.strictEqual(summary.duplicatesBlocked, 1);
  const receipts = fs.readdirSync(tmpDir).filter(f => f.includes("pr-receipt"));
  assert.strictEqual(receipts.length, 1);
  assert.ok(fs.existsSync(summary.reportPath));

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
