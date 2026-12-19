import test from "node:test";
import assert from "node:assert";
import http from "http";
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { fetchSonarGate, mapSonarStatus } from "../src/sonar.js";
import { claimDryRunReceipt } from "../src/receipt.js";
import { createLedger } from "../src/ledger.js";

test("mapSonarStatus maps OK to passed, ERROR to failed", () => {
  assert.strictEqual(mapSonarStatus("OK"), "passed");
  assert.strictEqual(mapSonarStatus("ERROR"), "failed");
  assert.strictEqual(mapSonarStatus("WARN"), "warning");
  assert.strictEqual(mapSonarStatus("NOT_COMPUTED"), "not_computed");
  assert.strictEqual(mapSonarStatus("unknown"), "error");
});

test("fetchSonarGate with injected/mock server", async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url.includes("project_status")) {
      res.end(JSON.stringify({
        projectStatus: {
          status: "OK",
          conditions: [{ metricKey: "coverage", status: "OK" }]
        }
      }));
    } else {
      res.end(JSON.stringify({ total: 0 }));
    }
  });

  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const result = await fetchSonarGate({ projectKey: "test-proj", baseUrl, token: "dummy" });
  assert.strictEqual(result.status, "passed");
  assert.strictEqual(result.rawStatus, "OK");
  assert.strictEqual(result.openIssues, 0);

  server.close();
});

test("receipt exactly once duplicate blocked", () => {
  const runsDir = "runs-test-" + Date.now();
  const runId = "test-run-receipt";
  const ledger = createLedger(runId, runsDir);

  const data = {
    gateDecision: "accept",
    scoreAfter: 95,
    sonar: { rawStatus: "OK", status: "passed", conditions: [], openIssues: 0 }
  };

  const first = claimDryRunReceipt({ ledger, runId, runsDir, data });
  assert.strictEqual(first.duplicatesBlocked, 0);
  assert.ok(fs.existsSync(first.receiptPath));

  const second = claimDryRunReceipt({ ledger, runId, runsDir, data });
  assert.strictEqual(second.duplicatesBlocked, 1);

  fs.rmSync(runsDir, { recursive: true, force: true });
});

test("MCP tools/list via child process stdin", async () => {
  const mcpProcess = spawn("node", ["src/sonar-mcp.js"], {
    stdio: ["pipe", "pipe", "inherit"]
  });

  let output = "";
  mcpProcess.stdout.on("data", (chunk) => {
    output += chunk.toString();
  });

  const req = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
    params: {}
  }) + "\n";

  mcpProcess.stdin.write(req);

  await new Promise(resolve => setTimeout(resolve, 500));
  mcpProcess.kill();

  assert.ok(output.includes("sonar_gate"));
  assert.ok(output.includes("sonar_issues"));
});
