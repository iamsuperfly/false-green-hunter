import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { MUTANTS } from './mutants.js';

function computeSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function runMutations(options = {}) {
  const requireCleanTree = options.requireCleanTree ?? true;
  const configPath = options.configPath || 'config.json';
  
  let config = {};
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (e) {
    // default
  }

  const targetFile = config.targetFile || 'sample-app/pricing.js';
  const testCommand = config.testCommand || 'node --test sample-app/pricing.test.js';

  if (requireCleanTree) {
    try {
      const statusOutput = execSync('git status --porcelain', { encoding: 'utf8' });
      const lines = statusOutput.split('\n').map(l => l.trim()).filter(Boolean);
      const nonRunsLines = lines.filter(l => !l.startsWith('?? runs/') && !l.includes('runs/'));
      if (nonRunsLines.length > 0) {
        throw new Error(`Working tree is dirty:\n${nonRunsLines.join('\n')}`);
      }
    } catch (e) {
      if (e.message && e.message.includes('Working tree is dirty')) {
        throw e;
      }
      // If git is not available or fails, we might permit or throw. But repo has git.
    }
  }

  const originalBytes = fs.readFileSync(targetFile);
  const originalHash = computeSha256(originalBytes);

  let total = MUTANTS.length;
  let killed = 0;
  let survived = 0;
  const results = [];
  const startTime = Date.now();

  for (const mutant of MUTANTS) {
    const mutantStart = Date.now();
    let status = 'survived';
    let fileContent = originalBytes.toString('utf8');

    if (!fileContent.includes(mutant.find)) {
      status = 'error';
      survived++; // counted as survived per specs
      results.push({
        id: mutant.id,
        description: mutant.description + ' [ERROR: find string absent]',
        status: 'survived'
      });
      continue;
    }

    const modifiedContent = fileContent.replace(mutant.find, mutant.replace);
    fs.writeFileSync(targetFile, modifiedContent, 'utf8');

    try {
      execSync(testCommand, { stdio: 'ignore', timeout: 30000 });
      // If test exits 0 -> survived
      survived++;
      results.push({
        id: mutant.id,
        description: mutant.description,
        status: 'survived'
      });
    } catch (err) {
      // If test exits non-zero or times out -> check if timeout
      const isTimeout = err.signal === 'SIGTERM' || err.status === null || (err.message && err.message.includes('timed out'));
      if (isTimeout) {
        status = 'error';
        survived++;
        results.push({
          id: mutant.id,
          description: mutant.description + ' [ERROR: test timed out]',
          status: 'survived'
        });
      } else {
        killed++;
        results.push({
          id: mutant.id,
          description: mutant.description,
          status: 'killed'
        });
      }
    } finally {
      fs.writeFileSync(targetFile, originalBytes);
      const restoredBytes = fs.readFileSync(targetFile);
      const restoredHash = computeSha256(restoredBytes);
      if (restoredHash !== originalHash) {
        throw new Error(`Failed to restore original target hash for ${targetFile}`);
      }
    }
  }

  const runtimeMs = Date.now() - startTime;
  const scorePercent = total > 0 ? Math.round((killed / total) * 100) : 0;

  const summary = {
    total,
    killed,
    survived,
    scorePercent,
    runtimeMs,
    results
  };

  return summary;
}

// CLI main if run directly
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  try {
    const allowDirty = process.argv.includes('--allow-dirty');
    const report = runMutations({ requireCleanTree: !allowDirty });
    console.log(JSON.stringify(report, null, 2));
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
