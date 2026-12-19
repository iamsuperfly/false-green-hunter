import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';

export function tirionCommand(promptPath) {
  const promptArg = promptPath.startsWith('@') ? promptPath : '@' + promptPath;
  return {
    command: 'tirion',
    args: [
      '--prompt',
      promptArg,
      '--mode',
      'build',
      '--access',
      'workspace',
      '--verbose',
      '--max-model-requests',
      '40'
    ]
  };
}

export function runTirionWorker({ promptText, workDir, logPath, timeoutMs = 120000 }) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(workDir)) {
      fs.mkdirSync(workDir, { recursive: true });
    }
    const promptFilePath = path.join(workDir, 'tirion-prompt.txt');
    fs.writeFileSync(promptFilePath, promptText, 'utf8');

    const cmdInfo = tirionCommand('tirion-prompt.txt');
    const logStream = fs.createWriteStream(logPath, { flags: 'a' });

    const env = {
      ...process.env,
      PATH: `${process.env.HOME}/.local/bin:${process.env.PATH || ''}`
    };

    const child = spawn(cmdInfo.command, cmdInfo.args, {
      cwd: workDir,
      env,
      shell: true
    });

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGKILL');
      } catch {}
      reject(new Error(`Tirion worker timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout.on('data', (data) => {
      logStream.write(data);
    });

    child.stderr.on('data', (data) => {
      logStream.write(data);
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      logStream.end();
      reject(err);
    });

    child.on('close', (exitCode) => {
      clearTimeout(timer);
      logStream.end();
      if (!timedOut) {
        resolve({ exitCode: exitCode ?? 0, logPath });
      }
    });
  });
}
