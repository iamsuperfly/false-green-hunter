import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { MUTANTS } from "./mutants.js";

const GIT_BIN = "/usr/bin/git";

function computeSha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function pushResult(results, mutant, status, descriptionSuffix = "") {
  results.push({
    id: mutant.id,
    description: mutant.description + descriptionSuffix,
    status
  });
}

export function runMutations(options = {}) {
  const requireCleanTree = options.requireCleanTree ?? true;
  const configPath = options.configPath || "config.json";
  
  let config = {};
  try {
    config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (e) {
    // default
  }

  const targetFile = config.targetFile || "sample-app/pricing.js";
  const testCommand = config.testCommand || "node --test sample-app/pricing.test.js";

  if (requireCleanTree) {
    try {
      const statusOutput = execFileSync(GIT_BIN, ["status", "--porcelain"], { encoding: "utf8" });
      const lines = statusOutput.split("\n").map(l => l.trim()).filter(Boolean);
      const nonRunsLines = lines.filter(l => !l.startsWith("?? runs/") && !l.includes("runs/"));
      if (nonRunsLines.length > 0) {
        throw new Error(`Working tree is dirty:\n${nonRunsLines.join("\n")}`);
      }
    } catch (e) {
      if (e.message && e.message.includes("Working tree is dirty")) {
        throw e;
      }
    }
  }

  const originalBytes = fs.readFileSync(targetFile);
  const originalHash = computeSha256(originalBytes);

  let total = MUTANTS.length;
  let killed = 0;
  let survived = 0;
  const results = [];
  const startTime = Date.now();

  const testCmdParts = testCommand.trim().split(/\s+/);
  if (testCmdParts.length !== 3 || testCmdParts[0] !== "node" || testCmdParts[1] !== "--test") {
    throw new Error(`Refusing unsafe testCommand: ${testCommand}`);
  }
  const testFileArg = testCmdParts[2];
  if (!/^sample-app\/[\w.-]+\.test\.js$/.test(testFileArg) && !/^test\/[\w.-]+\.test\.js$/.test(testFileArg)) {
    throw new Error(`Refusing unsafe test file argument in testCommand: ${testFileArg}`);
  }

  for (const mutant of MUTANTS) {
    let fileContent = originalBytes.toString("utf8");

    if (!fileContent.includes(mutant.find)) {
      survived++;
      pushResult(results, mutant, "survived", " [ERROR: find string absent]");
      continue;
    }

    const modifiedContent = fileContent.replace(mutant.find, mutant.replace);
    fs.writeFileSync(targetFile, modifiedContent, "utf8");

    try {
      execFileSync(process.execPath, ["--test", testFileArg], { stdio: "ignore", timeout: 30000 });
      survived++;
      pushResult(results, mutant, "survived");
    } catch (err) {
      const isTimeout = err.signal === "SIGTERM" || err.status === null || (err.message && err.message.includes("timed out"));
      if (isTimeout) {
        survived++;
        pushResult(results, mutant, "survived", " [ERROR: test timed out]");
      } else {
        killed++;
        pushResult(results, mutant, "killed");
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

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  try {
    const allowDirty = process.argv.includes("--allow-dirty");
    const report = runMutations({ requireCleanTree: !allowDirty });
    console.log(JSON.stringify(report, null, 2));
  } catch (err) {
    console.error(JSON.stringify({ error: err.code || err.name || "Error" }));
    process.exit(1);
  }
}
