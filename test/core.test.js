import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateGate } from '../src/gate.js';
import { createLedger, actionKey } from '../src/ledger.js';
import { checkBudget } from '../src/budget.js';
import { renderMorningReport, writeMorningReport } from '../src/morning-report.js';

const tempRunsDir = path.join('runs', 'test-temp-' + Date.now());

test.after(() => {
  if (fs.existsSync(tempRunsDir)) {
    fs.rmSync(tempRunsDir, { recursive: true, force: true });
  }
});

test('gate refuses source edit', () => {
  const config = { maxChangedTestFilesPerRun: 3, mutationScoreThresholdPercent: 90 };
  const input = {
    changedFiles: ['sample-app/pricing.js'],
    testExitCode: 0,
    mutationScorePercent: 100,
    sonarGateStatus: 'passed',
    modelCalls: 10,
    inputTokens: 1000,
    outputTokens: 100,
    pullRequestAttempts: 0
  };
  const res = evaluateGate(input, config);
  assert.equal(res.decision, 'refuse');
  assert.ok(res.reasons.some(r => r.includes('Source edit refused')));
});

test('gate refuses weak mutation score', () => {
  const config = { maxChangedTestFilesPerRun: 3, mutationScoreThresholdPercent: 90 };
  const input = {
    changedFiles: ['sample-app/pricing.test.js'],
    testExitCode: 0,
    mutationScorePercent: 50,
    sonarGateStatus: 'passed',
    modelCalls: 10,
    inputTokens: 1000,
    outputTokens: 100,
    pullRequestAttempts: 0
  };
  const res = evaluateGate(input, config);
  assert.equal(res.decision, 'refuse');
  assert.ok(res.reasons.some(r => r.includes('Mutation score')));
});

test('gate refuses sonar not passed', () => {
  const config = { maxChangedTestFilesPerRun: 3, mutationScoreThresholdPercent: 90 };
  const input = {
    changedFiles: ['sample-app/pricing.test.js'],
    testExitCode: 0,
    mutationScorePercent: 95,
    sonarGateStatus: 'failed',
    modelCalls: 10,
    inputTokens: 1000,
    outputTokens: 100,
    pullRequestAttempts: 0
  };
  const res = evaluateGate(input, config);
  assert.equal(res.decision, 'refuse');
  assert.ok(res.reasons.some(r => r.includes('Sonar gate status')));
});

test('gate accepts when every rule passes', () => {
  const config = { maxChangedTestFilesPerRun: 3, mutationScoreThresholdPercent: 90 };
  const input = {
    changedFiles: ['sample-app/pricing.test.js'],
    testExitCode: 0,
    mutationScorePercent: 95,
    sonarGateStatus: 'passed',
    modelCalls: 10,
    inputTokens: 1000,
    outputTokens: 100,
    pullRequestAttempts: 0,
    testCountBefore: 5,
    testCountAfter: 5,
    assertionCountBefore: 10,
    assertionCountAfter: 10
  };
  const res = evaluateGate(input, config);
  assert.equal(res.decision, 'accept');
  assert.equal(res.reasons.length, 0);
});

test('ledger duplicate blocked across a fresh ledger instance on same run id', () => {
  const runId = 'test-run-ledger';
  const ledger1 = createLedger(runId, tempRunsDir);
  const key = actionKey(['deploy', 'v1']);
  
  const res1 = ledger1.claimAction(key, 'deploy v1');
  assert.equal(res1.claimed, true);

  // Fresh ledger instance pointing to same runsDir and runId
  const ledger2 = createLedger(runId, tempRunsDir);
  const res2 = ledger2.claimAction(key, 'deploy v1');
  assert.equal(res2.claimed, false);
  assert.equal(res2.duplicateBlocked, true);

  const counts = ledger2.counts();
  assert.equal(counts.duplicatesBlocked, 1);
});

test('budget refuses over cap', () => {
  const config = { maxModelCallsPerRun: 10, maxInputTokensPerRun: 1000 };
  const usage = { modelCalls: 11, inputTokens: 500, outputTokens: 10, pullRequestAttempts: 0 };
  const res = checkBudget(usage, config);
  assert.equal(res.ok, false);
  assert.ok(res.reasons.some(r => r.includes('Model calls limit exceeded')));
});

test('morning report contains score, killed IDs, duplicates blocked and honest failures', () => {
  const data = {
    runId: 'test-report-run',
    mutationScoreBefore: 40,
    mutationScoreAfter: 90,
    mutantsKilled: ['M01', 'M02'],
    survivingMutants: ['M03'],
    testRuntimeMs: 1234,
    sonarProjectUrl: 'https://sonarcloud.io/project',
    sonarGateStatus: 'passed',
    gateDecision: 'accept',
    gateReasons: [],
    actionsAttempted: 5,
    actionsRefused: 0,
    duplicatesBlocked: 2,
    tokensSpent: 5000,
    honestFailures: ['Network timeout on remote sonar check']
  };
  const reportPath = writeMorningReport(data, tempRunsDir);
  assert.ok(fs.existsSync(reportPath));
  const content = fs.readFileSync(reportPath, 'utf8');
  assert.ok(content.includes('90%'));
  assert.ok(content.includes('M01, M02'));
  assert.ok(content.includes('2'));
  assert.ok(content.includes('Network timeout on remote sonar check'));
});
