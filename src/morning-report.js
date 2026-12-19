import fs from 'node:fs';
import path from 'node:path';

export function renderMorningReport(data) {
  const {
    runId = 'unknown',
    mutationScoreBefore = 0,
    mutationScoreAfter = 0,
    mutantsKilled = [],
    survivingMutants = [],
    testRuntimeMs = 0,
    sonarProjectUrl = '',
    sonarGateStatus = 'unknown',
    gateDecision = 'unknown',
    gateReasons = [],
    actionsAttempted = 0,
    actionsRefused = 0,
    duplicatesBlocked = 0,
    tokensSpent = 0,
    honestFailures = []
  } = data;

  return `# Morning Report: Run ${runId}

## Summary
- **Run ID**: ${runId}
- **Mutation Score Before**: ${mutationScoreBefore}%
- **Mutation Score After**: ${mutationScoreAfter}%
- **Test Runtime**: ${testRuntimeMs}ms
- **Gate Decision**: ${gateDecision.toUpperCase()}

## Mutants Status
- **Killed IDs**: ${mutantsKilled.length > 0 ? mutantsKilled.join(', ') : 'None'}
- **Surviving IDs**: ${survivingMutants.length > 0 ? survivingMutants.join(', ') : 'None'}

## SonarQube Gate
- **Status**: ${sonarGateStatus}
- **Project URL**: ${sonarProjectUrl || 'N/A'}

## Gate Reasons
${gateReasons.length > 0 ? gateReasons.map(r => `- ${r}`).join('\n') : '- None'}

## Ledger & Actions
- **Actions Attempted**: ${actionsAttempted}
- **Actions Refused**: ${actionsRefused}
- **Duplicates Blocked**: ${duplicatesBlocked}
- **Tokens Spent**: ${tokensSpent}

## Honest Failures
${honestFailures.length > 0 ? honestFailures.map(f => `- ${f}`).join('\n') : '- None'}
`;
}

export function writeMorningReport(data, runsDir = 'runs') {
  if (!fs.existsSync(runsDir)) {
    fs.mkdirSync(runsDir, { recursive: true });
  }
  const reportContent = renderMorningReport(data);
  const reportPath = path.join(runsDir, `${data.runId || 'run'}-morning-report.md`);
  fs.writeFileSync(reportPath, reportContent, 'utf8');
  return reportPath;
}
