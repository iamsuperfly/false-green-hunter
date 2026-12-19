import fs from "fs";
import path from "path";
import crypto from "crypto";
import { createLedger, actionKey } from "./ledger.js";
import { checkBudget } from "./budget.js";
import { runMutations } from "./mutation-runner.js";
import { buildTeam, runTeamStep } from "./team.js";
import { runTirionWorker } from "./tirion-worker.js";
import { evaluateGate } from "./gate.js";
import { writeMorningReport } from "./morning-report.js";
import { fetchSonarGate } from "./sonar.js";
import { claimDryRunReceipt } from "./receipt.js";

function countTestMetrics(testFilePath) {
  if (!fs.existsSync(testFilePath)) return { testCount: 0, assertionCount: 0 };
  const content = fs.readFileSync(testFilePath, "utf8");
  const testCount = (content.match(/\btest\s*\(/g) || []).length;
  const assertionCount = (content.match(/\bassert\.\w+\s*\(|\bassert\s*\(/g) || []).length;
  return { testCount, assertionCount };
}

function hashFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const content = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(content).digest("hex");
}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function createReportData({
  runId,
  mutationScoreBefore,
  mutationScoreAfter,
  mutantsKilled,
  survivingMutants,
  testRuntimeMs,
  sonarProjectUrl,
  sonarGateStatus,
  gateDecision,
  gateReasons,
  actionsAttempted,
  actionsRefused,
  duplicatesBlocked,
  tokensSpent,
  honestFailures
}) {
  return {
    runId,
    mutationScoreBefore,
    mutationScoreAfter,
    mutantsKilled,
    survivingMutants,
    testRuntimeMs,
    sonarProjectUrl,
    sonarGateStatus,
    gateDecision,
    gateReasons,
    actionsAttempted,
    actionsRefused,
    duplicatesBlocked,
    tokensSpent,
    honestFailures
  };
}

async function trackUsage(app, role, prompt, tracker) {
  const res = await runTeamStep(app, role, prompt);
  tracker.modelCalls++;
  tracker.tokensSpent += (res.usage?.totalTokens || 0);
  tracker.inputTokens += res.usage?.inputTokens || 0;
  tracker.outputTokens += res.usage?.outputTokens || 0;
  return res.content;
}

async function main() {
  try {
    await mainBody();
  } catch (err) {
    console.error(JSON.stringify({ error: err.code || err.name || 'Error', honestFailureCount: 0 }, null, 2));
    process.exitCode = 1;
  }
}

async function mainBody() {
  const args = process.argv.slice(2);
  let runId = "run-" + Date.now();
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--run-id" && args[i + 1]) {
      runId = args[i + 1];
      i++;
    }
  }

  const runsDir = "runs";
  if (!fs.existsSync(runsDir)) {
    fs.mkdirSync(runsDir, { recursive: true });
  }

  const checkpointPath = path.join(runsDir, `${runId}-summary-checkpoint.json`);
  const reportPath = path.join(runsDir, `${runId}-morning-report.md`);
  const logPath = path.join(runsDir, `${runId}.log`);

  // 5. Pull-the-plug resume: before receipt step save runs/<runId>-summary-checkpoint.json with all report data needed.
  // At start, if that checkpoint exists and report not written, skip mutation/team/Tirion and resume at receipt/report step, log resumed_from_checkpoint.
  if (fs.existsSync(checkpointPath) && !fs.existsSync(reportPath)) {
    const cpData = JSON.parse(fs.readFileSync(checkpointPath, "utf8"));
    const ledger = createLedger(runId, runsDir);
    ledger.log("resumed_from_checkpoint", JSON.stringify({ runId, timestamp: new Date().toISOString() }));

    let duplicatesBlocked = cpData.duplicatesBlocked || 0;
    if (cpData.gateDecision === "accept") {
      const claimRes = claimDryRunReceipt({
        ledger,
        runId,
        runsDir,
        data: {
          gateDecision: cpData.gateDecision,
          scoreAfter: cpData.mutationScoreAfter,
          sonar: {
            rawStatus: cpData.sonarGateStatus,
            status: cpData.sonarGateStatus,
            conditions: [],
            openIssues: 0
          }
        }
      });
      duplicatesBlocked += claimRes.duplicatesBlocked;
      cpData.duplicatesBlocked = duplicatesBlocked;
    } else {
      ledger.recordRefusal(cpData.gateReasons ? cpData.gateReasons.join(", ") : "Gate refused");
    }

    if (process.env.FG_CRASH_AFTER === "receipt-claim") {
      process.exit(137);
    }

    writeMorningReport(cpData, runsDir);

    const summary = {
      runId,
      scoreBefore: cpData.mutationScoreBefore,
      scoreAfter: cpData.mutationScoreAfter,
      killedIds: cpData.mutantsKilled,
      survivingIds: cpData.survivingMutants,
      gateDecision: cpData.gateDecision,
      gateReasons: cpData.gateReasons,
      duplicatesBlocked: cpData.duplicatesBlocked,
      modelCalls: cpData.tokensSpent > 0 ? 1 : 0,
      tokensSpent: cpData.tokensSpent,
      reportPath,
      logPath
    };
    console.log(JSON.stringify(summary, null, 2));
    if (cpData.gateDecision !== "accept") {
      if (cpData.gateReasons && cpData.gateReasons.some(r => r.includes("Sonar"))) {
        process.exitCode = 0;
      } else {
        process.exitCode = 1;
      }
    }
    return;
  }

  const ledger = createLedger(runId, runsDir);
  ledger.log("run_started", JSON.stringify({ runId, timestamp: new Date().toISOString() }));

  const configContent = fs.readFileSync("config.json", "utf8");
  const config = JSON.parse(configContent);
  const worktreeDir = path.resolve(runsDir, `${runId}-worktree`);

  const usageTracker = {
    tokensSpent: 0,
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0
  };
  const honestFailures = [];

  try {
    const initialUsage = { modelCalls: usageTracker.modelCalls, inputTokens: 0, outputTokens: 0, pullRequestAttempts: 0 };
    const budgetCheck = checkBudget(initialUsage, config);
    if (!budgetCheck.ok) {
      throw new Error(`Budget check failed initially: ${budgetCheck.reasons.join(", ")}`);
    }

    ledger.log("mutation_before", "started");
    const mutationBeforeStart = Date.now();
    const mutantResultBefore = runMutations({ requireCleanTree: true });
    const mutationBeforeRuntime = Date.now() - mutationBeforeStart;
    ledger.log("mutation_before", JSON.stringify({ status: "completed", score: mutantResultBefore.scorePercent }));

    const scoreBefore = mutantResultBefore.scorePercent;
    const survivingBefore = mutantResultBefore.results.filter(r => r.status === "survived");
    const survivingIds = survivingBefore.map(r => r.id);

    const mainTestPath = path.resolve("sample-app/pricing.test.js");
    const mainTestHashBefore = hashFile(mainTestPath);
    const pricingJsContent = fs.readFileSync(path.resolve("sample-app/pricing.js"), "utf8");
    const weakTestContent = fs.readFileSync(mainTestPath, "utf8");

    ledger.log("setup_worktree", "started");
    if (fs.existsSync(worktreeDir)) {
      fs.rmSync(worktreeDir, { recursive: true, force: true });
    }
    fs.mkdirSync(worktreeDir, { recursive: true });
    
    fs.cpSync("sample-app", path.join(worktreeDir, "sample-app"), { recursive: true });
    fs.cpSync("src", path.join(worktreeDir, "src"), { recursive: true });
    fs.copyFileSync("config.json", path.join(worktreeDir, "config.json"));
    fs.copyFileSync("package.json", path.join(worktreeDir, "package.json"));

    const { execFileSync } = await import("child_process");
    execFileSync("/usr/bin/git", ["init"], { cwd: worktreeDir, stdio: "ignore" });
    execFileSync("/usr/bin/git", ["config", "user.name", "Tirion Worker"], { cwd: worktreeDir, stdio: "ignore" });
    execFileSync("/usr/bin/git", ["config", "user.email", "worker@tirion.local"], { cwd: worktreeDir, stdio: "ignore" });
    execFileSync("/usr/bin/git", ["add", "."], { cwd: worktreeDir, stdio: "ignore" });
    execFileSync("/usr/bin/git", ["commit", "-m", "Baseline worktree commit"], { cwd: worktreeDir, stdio: "ignore" });
    ledger.log("setup_worktree", "completed");

    const worktreeTestPath = path.join(worktreeDir, "sample-app", "pricing.test.js");
    const worktreeTestHashBefore = hashFile(worktreeTestPath);

    const { app } = buildTeam();

    const plannerPrompt = `Here are the surviving mutant IDs and descriptions: ${JSON.stringify(survivingBefore)}. Name surviving mutant IDs and assign hunter one job.`;
    const plannerContent = await trackUsage(app, "planner", plannerPrompt, usageTracker);
    ledger.log("planner", plannerContent);

    const hunterPrompt = `Planner output: ${plannerContent}. Surviving mutant IDs: ${JSON.stringify(survivingBefore.map(m => m.id))}. Mutant descriptions: ${JSON.stringify(survivingBefore.map(m => m.description))}. Pricing.js source code: ${pricingJsContent}. Weak test file contents: ${weakTestContent}. Propose exact strong test assertions that kill named surviving mutants in sample-app/pricing.test.js. Test files only, never source edits.`;
    const hunterContent = await trackUsage(app, "hunter", hunterPrompt, usageTracker);
    ledger.log("hunter", hunterContent);

    const metricsBefore = countTestMetrics(worktreeTestPath);

    ledger.log("tirion_worker", "started");
    const tirionPromptText = `Absolute worktree path: ${worktreeDir}. Strengthen only ${worktreeDir}/sample-app/pricing.test.js. Never touch main tree path. Keep weak tests. Add exact assertions, run node --test ${worktreeDir}/sample-app/pricing.test.js, fix failures, reply TESTS STRENGTHENED. Surviving mutants: ${JSON.stringify(survivingBefore)}. Hunter proposal: ${hunterContent}.`;
    const tirionLogPath = path.join(runsDir, `${runId}-tirion.log`);
    
    let tirionExit = 0;
    try {
      const tirionRes = await runTirionWorker({
        promptText: tirionPromptText,
        workDir: worktreeDir,
        logPath: tirionLogPath,
        timeoutMs: 600000
      });
      tirionExit = tirionRes.exitCode;
    } catch (err) {
      tirionExit = 1;
      honestFailures.push(`Tirion worker error: ${err.message}`);
    }
    ledger.log("tirion_worker", JSON.stringify({ status: "completed", exitCode: tirionExit }));

    const mainTestHashAfter = hashFile(mainTestPath);
    const worktreeTestHashAfter = hashFile(worktreeTestPath);

    if (mainTestHashBefore !== mainTestHashAfter) {
      fs.writeFileSync(mainTestPath, weakTestContent, "utf8");
      honestFailures.push("Main tree sample-app/pricing.test.js was modified by worker; restored main file bytes.");
      ledger.log("main_tree_violation", "Main sample-app/pricing.test.js was changed by worker and restored");
    }

    if (worktreeTestHashBefore === worktreeTestHashAfter) {
      honestFailures.push("Worker made no change to worktree test file.");
      ledger.log("worker_no_change", "Worker made no change to worktree test file");
    }

    ledger.log("mutation_after", "started");
    const mutationAfterStart = Date.now();
    let mutantResultAfter = { scorePercent: scoreBefore, killed: [], survived: survivingIds, results: mutantResultBefore.results };
    let testExitCode = 1;
    try {
      const { spawnSync } = await import("child_process");
      const mutateOut = execFileSync(process.execPath, ["src/mutation-runner.js", "--allow-dirty"], { cwd: worktreeDir, encoding: "utf8" });
      const parsed = JSON.parse(mutateOut.trim());
      mutantResultAfter = parsed;

      const testRunRes = spawnSync(process.execPath, ["--test", "sample-app/pricing.test.js"], { cwd: worktreeDir, encoding: "utf8" });
      testExitCode = testRunRes.status;
      if (testExitCode !== 0) {
        honestFailures.push(`Worktree tests failed with exit code ${testExitCode}: ${testRunRes.stderr || testRunRes.stdout}`);
      }
    } catch (err) {
      testExitCode = 1;
      honestFailures.push(`Worktree test or mutation failure: ${err.message}`);
    }
    const mutationAfterRuntime = Date.now() - mutationAfterStart;
    const testRuntimeMs = mutationBeforeRuntime + mutationAfterRuntime;
    ledger.log("mutation_after", JSON.stringify({ status: "completed", score: mutantResultAfter.scorePercent }));

    const scoreAfter = mutantResultAfter.scorePercent;
    const killedIds = mutantResultAfter.results.filter(r => r.status === "killed").map(r => r.id);
    const survivingAfterIds = mutantResultAfter.results.filter(r => r.status === "survived").map(r => r.id);

    const metricsAfter = countTestMetrics(worktreeTestPath);

    const verifierPrompt = `Report evidence only: score before ${scoreBefore}%, score after ${scoreAfter}%, killed IDs ${JSON.stringify(killedIds)}, surviving IDs ${JSON.stringify(survivingAfterIds)}. Deterministic gate alone decides.`;
    const verifierContent = await trackUsage(app, "verifier", verifierPrompt, usageTracker);
    ledger.log("verifier", verifierContent);

    const changedFiles = ["sample-app/pricing.test.js"];

    // 1. Read live gate via fetchSonarGate before gate evaluation, log sonar_gate step with raw status and open issues, honest failure if error.
    ledger.log("sonar_gate", "started");
    const sonarRes = await fetchSonarGate({
      projectKey: process.env.SONAR_PROJECT_KEY || config.sonarProjectKey,
      baseUrl: process.env.SONAR_API_BASE || config.sonarApiBase,
      token: process.env.SONAR_TOKEN
    });
    ledger.log("sonar_gate", JSON.stringify({ rawStatus: sonarRes.rawStatus, status: sonarRes.status, openIssues: sonarRes.openIssues, conditions: sonarRes.conditions }));

    if (sonarRes.status === "error") {
      honestFailures.push(`Sonar gate error: ${sonarRes.rawStatus}`);
    }

    const sonarGateStatus = sonarRes.status;

    // 4. Gate accept only existing evaluateGate rules (Sonar passed + score threshold + test-only).
    const gateInput = {
      changedFiles,
      testExitCode,
      mutationScorePercent: scoreAfter,
      sonarGateStatus,
      modelCalls: usageTracker.modelCalls,
      inputTokens: usageTracker.inputTokens,
      outputTokens: usageTracker.outputTokens,
      pullRequestAttempts: 1,
      testCountBefore: metricsBefore.testCount,
      testCountAfter: metricsAfter.testCount,
      assertionCountBefore: metricsBefore.assertionCount,
      assertionCountAfter: metricsAfter.assertionCount
    };

    const gateResult = evaluateGate(gateInput, config);
    ledger.log("gate_evaluation", JSON.stringify({ decision: gateResult.decision, reasons: gateResult.reasons }));

    const countsBeforeClaim = ledger.counts();

    // 5. Pull-the-plug resume: before receipt step save runs/<runId>-summary-checkpoint.json with all report data needed.
    const reportData = createReportData({
      runId,
      mutationScoreBefore: scoreBefore,
      mutationScoreAfter: scoreAfter,
      mutantsKilled: killedIds,
      survivingMutants: survivingAfterIds,
      testRuntimeMs,
      sonarProjectUrl: config.sonarProjectUrl || "https://sonarcloud.io",
      sonarGateStatus,
      gateDecision: gateResult.decision,
      gateReasons: gateResult.reasons,
      actionsAttempted: countsBeforeClaim.attempted,
      actionsRefused: countsBeforeClaim.refused,
      duplicatesBlocked: countsBeforeClaim.duplicatesBlocked,
      tokensSpent: usageTracker.tokensSpent,
      honestFailures
    });

    fs.writeFileSync(checkpointPath, JSON.stringify(reportData, null, 2), "utf8");

    // 4. On accept, dry-run receipt only, no GitHub PR: claim pr action in ledger, write runs/<runId>-pr-receipt.json exactly once with {runId, dryRun true, gateDecision, scoreAfter, sonar raw status, idempotencyKey, timestamp}. Duplicate claim must not rewrite receipt, duplicatesBlocked counts. On refuse, no receipt, refusal recorded.
    let duplicatesBlocked = countsBeforeClaim.duplicatesBlocked;
    if (gateResult.decision === "accept") {
      const claimRes = claimDryRunReceipt({
        ledger,
        runId,
        runsDir,
        data: {
          gateDecision: gateResult.decision,
          scoreAfter,
          sonar: {
            rawStatus: sonarRes.rawStatus,
            status: sonarRes.status,
            conditions: sonarRes.conditions,
            openIssues: sonarRes.openIssues
          }
        }
      });
      duplicatesBlocked += claimRes.duplicatesBlocked;
      reportData.duplicatesBlocked = duplicatesBlocked;
    } else {
      ledger.recordRefusal(gateResult.reasons.join(", "));
    }

    if (process.env.FG_CRASH_AFTER === "receipt-claim") {
      process.exit(137);
    }

    writeMorningReport(reportData, runsDir);

    const summary = {
      runId,
      scoreBefore,
      scoreAfter,
      killedIds,
      survivingIds: survivingAfterIds,
      gateDecision: gateResult.decision,
      gateReasons: gateResult.reasons,
      duplicatesBlocked,
      modelCalls: usageTracker.modelCalls,
      tokensSpent: usageTracker.tokensSpent,
      reportPath,
      logPath
    };

    console.log(JSON.stringify(summary, null, 2));

    if (mainTestHashBefore !== mainTestHashAfter || worktreeTestHashBefore === worktreeTestHashAfter) {
      process.exitCode = 1;
    }

    if (gateResult.decision !== "accept") {
      if (gateResult.reasons.some(r => r.includes("Sonar"))) {
        process.exitCode = 0;
      } else {
        process.exitCode = 1;
      }
    }
  } catch (err) {
    honestFailures.push(`Fatal error: ${err.message}`);
    ledger.log("fatal_error", err.message);
    try {
      const reportData = createReportData({
        runId,
        mutationScoreBefore: 0,
        mutationScoreAfter: 0,
        mutantsKilled: [],
        survivingMutants: [],
        testRuntimeMs: 0,
        sonarProjectUrl: config.sonarProjectUrl || "https://sonarcloud.io",
        sonarGateStatus: "not_computed",
        gateDecision: "refuse",
        gateReasons: [err.message],
        actionsAttempted: 0,
        actionsRefused: 0,
        duplicatesBlocked: 0,
        tokensSpent: 0,
        honestFailures
      });
      writeMorningReport(reportData, runsDir);
    } catch {}

    console.error(JSON.stringify({ runId, error: err.code || err.name || 'Error', honestFailureCount: honestFailures.length }, null, 2));
    process.exitCode = 1;
  }
}

main().catch(err => {
  console.error(JSON.stringify({ error: err.code || err.name || 'Error' }, null, 2));
  process.exitCode = 1;
});
