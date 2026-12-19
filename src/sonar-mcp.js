import readline from "readline";
import { fetchSonarGate } from "./sonar.js";

async function main() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false
  });

  rl.on("line", async (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }

    const { id, method, params } = msg;

    if (method === "initialize") {
      const response = {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2.0",
          capabilities: {
            tools: {}
          },
          serverInfo: {
            name: "sonar-mcp",
            version: "1.0.0"
          }
        }
      };
      console.log(JSON.stringify(response));
    } else if (method === "notifications/initialized") {
      // no response required for notification
    } else if (method === "tools/list") {
      const response = {
        jsonrpc: "2.0",
        id,
        result: {
          tools: [
            {
              name: "sonar_gate",
              description: "Fetch SonarQube quality gate status",
              inputSchema: {
                type: "object",
                properties: {
                  projectKey: { type: "string" },
                  baseUrl: { type: "string" },
                  token: { type: "string" }
                }
              }
            },
            {
              name: "sonar_issues",
              description: "Fetch SonarQube quality gate and issues status",
              inputSchema: {
                type: "object",
                properties: {
                  projectKey: { type: "string" },
                  baseUrl: { type: "string" },
                  token: { type: "string" }
                }
              }
            }
          ]
        }
      };
      console.log(JSON.stringify(response));
    } else if (method === "tools/call") {
      const toolName = params?.name;
      const args = params?.arguments || {};
      let resultText = "";

      if (toolName === "sonar_gate" || toolName === "sonar_issues") {
        const baseUrl = args.baseUrl || process.env.SONAR_API_BASE || "http://127.0.0.1:8793";
        const token = args.token !== undefined ? args.token : (process.env.SONAR_TOKEN || "dummy-local-proxy");
        const projectKey = args.projectKey || process.env.SONAR_PROJECT_KEY || "iamsuperfly_false-green-hunter";

        const gateRes = await fetchSonarGate({ projectKey, baseUrl, token });
        resultText = JSON.stringify(gateRes);
      } else {
        resultText = JSON.stringify({ error: `Unknown tool: ${toolName}` });
      }

      const response = {
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: resultText
            }
          ]
        }
      };
      console.log(JSON.stringify(response));
    } else if (id !== undefined) {
      const response = {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32601,
          message: `Method not found: ${method}`
        }
      };
      console.log(JSON.stringify(response));
    }
  });
}

main().catch(() => {});
