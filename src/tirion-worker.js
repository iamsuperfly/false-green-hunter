import { spawn } from "child_process";
import fs from "fs";
import path from "path";

function resolveTirionBin() {
  if (process.env.TIRION_BIN) {
    if (path.isAbsolute(process.env.TIRION_BIN) && fs.existsSync(process.env.TIRION_BIN)) {
      return process.env.TIRION_BIN;
    }
  }

  const candidates = [];
  if (process.env.HOME) {
    candidates.push(path.join(process.env.HOME, ".local", "bin", "tirion"));
  }
  candidates.push("/usr/local/bin/tirion");

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error("Tirion binary not found. Set TIRION_BIN environment variable to an absolute path.");
}

export function tirionCommand(promptPath) {
  const promptArg = promptPath.startsWith("@") ? promptPath : "@" + promptPath;
  return {
    command: "tirion",
    path: resolveTirionBin(),
    args: [
      "--prompt",
      promptArg,
      "--mode",
      "build",
      "--access",
      "workspace",
      "--verbose",
      "--max-model-requests",
      "40"
    ]
  };
}

export function runTirionWorker({ promptText, workDir, logPath, timeoutMs = 120000 }) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(workDir)) {
      fs.mkdirSync(workDir, { recursive: true });
    }
    const promptFilePath = path.join(workDir, "tirion-prompt.txt");
    fs.writeFileSync(promptFilePath, promptText, "utf8");

    const cmdInfo = tirionCommand("tirion-prompt.txt");
    const logStream = fs.createWriteStream(logPath, { flags: "a" });

    const env = {
      ...process.env
    };

    const child = spawn(cmdInfo.path, cmdInfo.args, {
      cwd: workDir,
      env,
      shell: false
    });

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGKILL");
      } catch {}
      reject(new Error("Tirion worker timed out after " + timeoutMs + "ms"));
    }, timeoutMs);

    child.stdout.on("data", (data) => {
      logStream.write(data);
    });

    child.stderr.on("data", (data) => {
      logStream.write(data);
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      logStream.end();
      reject(err);
    });

    child.on("close", (exitCode) => {
      clearTimeout(timer);
      logStream.end();
      if (!timedOut) {
        resolve({ exitCode: exitCode ?? 0, logPath });
      }
    });
  });
}
