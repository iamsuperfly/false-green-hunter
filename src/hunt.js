import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createLedger, actionKey } from './ledger.js';
import { checkBudget } from './budget.js';
import { runMutations } from './mutation-runner.js';
import { buildTeam, runTeamStep } from './team.js';
import { runTirionWorker } from './tirion-worker.js';
import { evaluateGate } from './gate.js';
import { writeMorningReport } from './morning-report.js';

function countTestMetrics(testFilePath) {
  if (!fs.existsSync(testFilePath)) return { testCount: 0, assertionCount: 0 };
  const content = fs.readFileSync(testFilePath, 'utf8');
  const testCount = (content.match(/\btest\s*\(/g) || []).length;
  const assertionCount = (content.match(/\bassert\.\w+\s*\(|\bassert\s*\(/g) || []).length;
  return { testCount, assertionCount };
}

function hashFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const content = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  const args = process.argv.slice(2);
  let runId = 'run-' + Date.now();
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--run-id' && args[i + 1]) {
      runId = args[i + 1];
      i++;
    }
  }

  const runsDir = 'runs';
  if (!fs.existsSync(runsDir)) {
    fs.mkdirSync(runsDir, { recursive: true });
  }

  const ledger = createLedger(runId, runsDir);
  ledger.log('run_started', JSON.stringify({ runId, timestamp: new Date().toISOString() }));

  const configContent = fs.readFileSync('config.json', 'utf8');
  const config = JSON.parse(configContent);
  const worktreeDir = path.resolve(runsDir, `${runId}-worktree`);
  const logPath = path.join(runsDir, `${runId}.log`);
  const reportPath = path.join(runsDir, `${runId}-morning-report.md`);

  let tokensSpent = 0;
  let modelCalls = 0;
  const honestFailures = [];

  let actionsAttempted = 0;
  let actionsRefused = 0;
  let duplicatesBlocked = 0;

  try {
    // 1. Budget check before model calls
    const initialUsage = { modelCalls, inputTokens: 0, outputTokens: 0, pullRequestAttempts: 0 };
    const budgetCheck = checkBudget(initialUsage, config);
    if (!budgetCheck.ok) {
      throw new Error(`Budget check failed initially: ${budgetCheck.reasons.join(', ')}`);
    }

    // 2. Mutation run before, on main tree, requireCleanTree true
    ledger.log('mutation_before', 'started');
    const mutationBeforeStart = Date.now();
    const mutantResultBefore = runMutations({ requireCleanTree: true });
    const mutationBeforeRuntime = Date.now() - mutationBeforeStart;
    ledger.log('mutation_before', JSON.stringify({ status: 'completed', score: mutantResultBefore.scorePercent }));

    const scoreBefore = mutantResultBefore.scorePercent;
    const survivingBefore = mutantResultBefore.results.filter(r => r.status === 'survived');
    const survivingIds = survivingBefore.map(r => r.id);

    // Hash main sample-app/pricing.test.js before work
    const mainTestPath = path.resolve('sample-app/pricing.test.js');
    const mainTestHashBefore = hashFile(mainTestPath);
    const pricingJsContent = fs.readFileSync(path.resolve('sample-app/pricing.js'), 'utf8');
    const weakTestContent = fs.readFileSync(mainTestPath, 'utf8');

    // 4. Setup worktree with git init and local git config
    ledger.log('setup_worktree', 'started');
    if (fs.existsSync(worktreeDir)) {
      fs.rmSync(worktreeDir, { recursive: true, force: true });
    }
    fs.mkdirSync(worktreeDir, { recursive: true });
    
    fs.cpSync('sample-app', path.join(worktreeDir, 'sample-app'), { recursive: true });
    fs.cpSync('src', path.join(worktreeDir, 'src'), { recursive: true });
    fs.copyFileSync('config.json', path.join(worktreeDir, 'config.json'));
    fs.copyFileSync('package.json', path.join(worktreeDir, 'package.json'));

    const { execSync } = await import('child_process');
    execSync('git init', { cwd: worktreeDir, stdio: 'ignore' });
    execSync('git config user.name "Tirion Worker"', { cwd: worktreeDir, stdio: 'ignore' });
    execSync('git config user.email "worker@tirion.local"', { cwd: worktreeDir, stdio: 'ignore' });
    execSync('git add .', { cwd: worktreeDir, stdio: 'ignore' });
    execSync('git commit -m "Baseline worktree commit"', { cwd: worktreeDir, stdio: 'ignore' });
    ledger.log('setup_worktree', 'completed');

    const worktreeTestPath = path.join(worktreeDir, 'sample-app', 'pricing.test.js');
    const worktreeTestHashBefore = hashFile(worktreeTestPath);

    // 3. Space Omega agent steps with a 20 second delay before hunter and verifier
    console.log('Waiting 20 seconds before Omega agent steps to respect rate limits...');
    ledger.log('omega_rate_limit_wait', 'started (20s delay)');
    await sleep(20000);
    ledger.log('omega_rate_limit_wait', 'completed');

    modelCalls++;
    const usageTracker = { inputTokens: 0, outputTokens: 0 };
    const { app, agents } = buildTeam();

    const plannerPrompt = `Here are the surviving mutant IDs and descriptions: ${JSON.stringify(survivingBefore)}. Name surviving mutant IDs and assign hunter one job.`;
    const plannerRes = await runTeamStep(app, 'planner', plannerPrompt);
    tokensSpent += (plannerRes.usage?.totalTokens || 0);
    usageTracker.inputTokens += plannerRes.usage?.inputTokens || 0;
    usageTracker.outputTokens += plannerRes.usage?.outputTokens || 0;
    ledger.log('planner', plannerRes.content);

    // Delay 20 seconds before hunter step
    console.log('Waiting 20 seconds before hunter step to respect rate limits...');
    ledger.log('hunter_rate_limit_wait', 'started (20s delay)');
    await sleep(20000);
    ledger.log('hunter_rate_limit_wait', 'completed');

    modelCalls++;
    const hunterPrompt = `Planner output: ${plannerRes.content}. Surviving mutant IDs: ${JSON.stringify(survivingBefore.map(m => m.id))}. Mutant descriptions: ${JSON.stringify(survivingBefore.map(m => m.description))}. Pricing.js source code: ${pricingJsContent}. Weak test file contents: ${weakTestContent}. Propose exact strong test assertions that kill named surviving mutants in sample-app/pricing.test.js. Test files only, never source edits.`;
    const hunterRes = await runTeamStep(app, 'hunter', hunterPrompt);
    tokensSpent += (hunterRes.usage?.totalTokens || 0);
    usageTracker.inputTokens += hunterRes.usage?.inputTokens || 0;
    usageTracker.outputTokens += hunterRes.usage?.outputTokens || 0;
    ledger.log('hunter', hunterRes.content);

    const metricsBefore = countTestMetrics(worktreeTestPath);

    // 6. Tirion worker runs in worktree (absolute path in prompt, edit only worktree test file)
    ledger.log('tirion_worker', 'started');
    const tirionPromptText = `Absolute worktree path: ${worktreeDir}. Strengthen only ${worktreeDir}/sample-app/pricing.test.js. Never touch main tree path. Keep weak tests. Add exact assertions, run node --test ${worktreeDir}/sample-app/pricing.test.js, fix failures, reply TESTS STRENGTHENED. Surviving mutants: ${JSON.stringify(survivingBefore)}. Hunter proposal: ${hunterRes.content}.`;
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
    ledger.log('tirion_worker', JSON.stringify({ status: 'completed', exitCode: tirionExit }));

    // Check main tree test file hash and worktree test file hash
    const mainTestHashAfter = hashFile(mainTestPath);
    const worktreeTestHashAfter = hashFile(worktreeTestPath);

    if (mainTestHashBefore !== mainTestHashAfter) {
      // Main file changed! Restore main file bytes, record honest failure, exit non-zero after report.
      fs.writeFileSync(mainTestPath, weakTestContent, 'utf8');
      honestFailures.push('Main tree sample-app/pricing.test.js was modified by worker; restored main file bytes.');
      ledger.log('main_tree_violation', 'Main sample-app/pricing.test.js was changed by worker and restored');
    }

    if (worktreeTestHashBefore === worktreeTestHashAfter) {
      honestFailures.push('Worker made no change to worktree test file.');
      ledger.log('worker_no_change', 'Worker made no change to worktree test file');
    }

    // 7. Mutation run after, inside worktree with --allow-dirty
    ledger.log('mutation_after', 'started');
    const mutationAfterStart = Date.now();
    let mutantResultAfter = { scorePercent: scoreBefore, killed: [], survived: survivingIds, results: mutantResultBefore.results };
    let testExitCode = 1;
    try {
      const { spawnSync } = await import('child_process');
      const mutateOut = execSync('node src/mutation-runner.js --allow-dirty', { cwd: worktreeDir, encoding: 'utf8' });
      const parsed = JSON.parse(mutateOut.trim());
      mutantResultAfter = parsed;

      const testRunRes = spawnSync('node', ['--test', 'sample-app/pricing.test.js'], { cwd: worktreeDir, encoding: 'utf8' });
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
    ledger.log('mutation_after', JSON.stringify({ status: 'completed', score: mutantResultAfter.scorePercent }));

    const scoreAfter = mutantResultAfter.scorePercent;
    const killedIds = mutantResultAfter.results.filter(r => r.status === 'killed').map(r => r.id);
    const survivingAfterIds = mutantResultAfter.results.filter(r => r.status === 'survived').map(r => r.id);

    const metricsAfter = countTestMetrics(worktreeTestPath);

    // Delay 20 seconds before verifier step
    console.log('Waiting 20 seconds before verifier step to respect rate limits...');
    ledger.log('verifier_rate_limit_wait', 'started (20s delay)');
    await sleep(20000);
    ledger.log('verifier_rate_limit_wait', 'completed');

    // 8. Omega verifier step reporting before score, after score, killed and surviving IDs as evidence only
    modelCalls++;
    const verifierPrompt = `Report evidence only: score before ${scoreBefore}%, score after ${scoreAfter}%, killed IDs ${JSON.stringify(killedIds)}, surviving IDs ${JSON.stringify(survivingAfterIds)}. Deterministic gate alone decides.`;
    const verifierRes = await runTeamStep(app, 'verifier', verifierPrompt);
    tokensSpent += (verifierRes.usage?.totalTokens || 0);
    usageTracker.inputTokens += verifierRes.usage?.inputTokens || 0;
    usageTracker.outputTokens += verifierRes.outputTokens || 0;
    ledger.log('verifier', verifierRes.content);

    // 9. Gate evaluation
    const changedFiles = ['sample-app/pricing.test.js'];
    const sonarGateStatus = process.env.SONAR_GATE_STATUS || 'not_computed';
    if (sonarGateStatus !== 'passed') {
      ledger.recordRefusal('Sonar gate not computed/passed');
      honestFailures.push('Sonar gate not computed (proof behaviour), pull request refused.');
    }

    const gateInput = {
      changedFiles,
      testExitCode,
      mutationScorePercent: scoreAfter,
      sonarGateStatus,
      modelCalls,
      inputTokens: usageTracker.inputTokens,
      outputTokens: usageTracker.outputTokens,
      pullRequestAttempts: 1,
      testCountBefore: metricsBefore.testCount,
      testCountAfter: metricsAfter.testCount,
      assertionCountBefore: metricsBefore.assertionCount,
      assertionCountAfter: metricsAfter.assertionCount
    };

    const gateResult = evaluateGate(gateInput, config);
    ledger.log('gate_evaluation', JSON.stringify({ decision: gateResult.decision, reasons: gateResult.reasons }));

    // 10. Idempotency proof: claim pull request action key twice through ledger
    const prActionKey = actionKey(['pull_request', runId]);
    const claim1 = ledger.claimAction(prActionKey, 'Create pull request for ' + runId);
    const claim2 = ledger.claimAction(prActionKey, 'Create pull request for ' + runId);

    const counts = ledger.counts();
    actionsAttempted = counts.attempted;
    actionsRefused = counts.refused;
    duplicatesBlocked = counts.duplicatesBlocked;

    // 11. Morning report written
    const reportData = {
      runId,
      mutationScoreBefore: scoreBefore,
      mutationScoreAfter: scoreAfter,
      mutantsKilled: killedIds,
      survivingMutants: survivingAfterIds,
      testRuntimeMs,
      sonarProjectUrl: config.sonarProjectUrl || 'https://sonarcloud.io',
      sonarGateStatus,
      gateDecision: gateResult.decision,
      gateReasons: gateResult.reasons,
      actionsAttempted,
      actionsRefused,
      duplicatesBlocked,
      tokensSpent,
      honestFailures
    };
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
      modelCalls,
      tokensSpent,
      reportPath,
      logPath
    };

    console.log(JSON.stringify(summary, null, 2));

    if (mainTestHashBefore !== mainTestHashAfter || worktreeTestHashBefore === worktreeTestHashAfter) {
      process.exit(1);
    }

    if (gateResult.decision !== 'accept') {
      if (gateResult.reasons.some(r => r.includes('Sonar'))) {
        process.exit(0);
      }
      process.exit(1);
    }
  } catch (err) {
    honestFailures.push(`Fatal error: ${err.message}`);
    ledger.log('fatal_error', err.message);
    try {
      const reportData = {
        runId,
        mutationScoreBefore: 0,
        mutationScoreAfter: 0,
        mutantsKilled: [],
        survivingMutants: [],
        testRuntimeMs: 0,
        sonarProjectUrl: config.sonarProjectUrl || 'https://sonarcloud.io',
        sonarGateStatus: 'not_computed',
        gateDecision: 'refuse',
        gateReasons: [err.message],
        actionsAttempted: 0,
        actionsRefused: 0,
        duplicatesBlocked: 0,
        tokensSpent: 0,
        honestFailures
      };
      writeMorningReport(reportData, runsDir);
    } catch {}

    console.error(JSON.stringify({ runId, error: err.message, honestFailures }, null, 2));
    process.exit(1);
  }
}

main();