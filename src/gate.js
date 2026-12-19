export function evaluateGate(input, config) {
  const reasons = [];

  // 1. changedFiles must match sample-app/*.test.js or test/*.test.js only, source edits refused, count at most maxChangedTestFilesPerRun.
  const changedFiles = input.changedFiles || [];
  const maxChangedTestFiles = config.maxChangedTestFilesPerRun ?? 3;

  if (changedFiles.length > maxChangedTestFiles) {
    reasons.push(`Too many changed test files (${changedFiles.length} > ${maxChangedTestFiles})`);
  }

  for (const f of changedFiles) {
    const isTestFile = /^sample-app\/.*\.test\.js$/.test(f) || /^test\/.*\.test\.js$/.test(f);
    if (!isTestFile) {
      reasons.push(`Source edit refused: ${f}`);
    }
  }

  // 2. testExitCode must be 0
  if (input.testExitCode !== 0) {
    reasons.push(`Test exit code is not 0 (got ${input.testExitCode})`);
  }

  // 3. mutationScorePercent at least threshold
  const threshold = config.mutationScoreThresholdPercent ?? 90;
  if ((input.mutationScorePercent ?? 0) < threshold) {
    reasons.push(`Mutation score ${input.mutationScorePercent}% is below threshold ${threshold}%`);
  }

  // 4. test count and assertion count must not drop
  if (input.testCountBefore !== undefined && input.testCountAfter !== undefined) {
    if (input.testCountAfter < input.testCountBefore) {
      reasons.push(`Test count dropped from ${input.testCountBefore} to ${input.testCountAfter}`);
    }
  }
  if (input.assertionCountBefore !== undefined && input.assertionCountAfter !== undefined) {
    if (input.assertionCountAfter < input.assertionCountBefore) {
      reasons.push(`Assertion count dropped from ${input.assertionCountBefore} to ${input.assertionCountAfter}`);
    }
  }

  // 5. sonarGateStatus must be "passed", anything else refuses, gate never weakened
  if (input.sonarGateStatus !== 'passed') {
    reasons.push(`Sonar gate status is "${input.sonarGateStatus}", must be "passed"`);
  }

  // 6. budget caps from config must not be exceeded
  if (input.modelCalls > (config.maxModelCallsPerRun ?? 60)) {
    reasons.push(`Model calls ${input.modelCalls} exceeded budget ${config.maxModelCallsPerRun}`);
  }
  if (input.inputTokens > (config.maxInputTokensPerRun ?? 2000000)) {
    reasons.push(`Input tokens ${input.inputTokens} exceeded budget ${config.maxInputTokensPerRun}`);
  }
  if (input.outputTokens > (config.maxOutputTokensPerRun ?? 200000)) {
    reasons.push(`Output tokens ${input.outputTokens} exceeded budget ${config.maxOutputTokensPerRun}`);
  }
  if (input.pullRequestAttempts > (config.maxPullRequestAttemptsPerRun ?? 1)) {
    reasons.push(`Pull request attempts ${input.pullRequestAttempts} exceeded budget ${config.maxPullRequestAttemptsPerRun}`);
  }

  const decision = reasons.length === 0 ? 'accept' : 'refuse';
  return { decision, reasons };
}
