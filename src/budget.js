export function checkBudget(usage, config) {
  const reasons = [];

  const maxModelCalls = config.maxModelCallsPerRun ?? 60;
  const maxInputTokens = config.maxInputTokensPerRun ?? 2000000;
  const maxOutputTokens = config.maxOutputTokensPerRun ?? 200000;
  const maxPullRequests = config.maxPullRequestAttemptsPerRun ?? 1;

  if ((usage.modelCalls ?? 0) > maxModelCalls) {
    reasons.push(`Model calls limit exceeded: ${usage.modelCalls} > ${maxModelCalls}`);
  }
  if ((usage.inputTokens ?? 0) > maxInputTokens) {
    reasons.push(`Input tokens limit exceeded: ${usage.inputTokens} > ${maxInputTokens}`);
  }
  if ((usage.outputTokens ?? 0) > maxOutputTokens) {
    reasons.push(`Output tokens limit exceeded: ${usage.outputTokens} > ${maxOutputTokens}`);
  }
  if ((usage.pullRequestAttempts ?? 0) > maxPullRequests) {
    reasons.push(`Pull request attempts limit exceeded: ${usage.pullRequestAttempts} > ${maxPullRequests}`);
  }

  return {
    ok: reasons.length === 0,
    reasons
  };
}
