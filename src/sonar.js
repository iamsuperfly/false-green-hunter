import http from "http";
import https from "https";
import URL from "url";

export async function fetchSonarGate({ projectKey, baseUrl, token } = {}) {
  const apiBase = baseUrl || process.env.SONAR_API_BASE || "https://sonarcloud.io";
  const apiToken = token !== undefined ? token : (process.env.SONAR_TOKEN || "");
  const projKey = projectKey || process.env.SONAR_PROJECT_KEY || "iamsuperfly_false-green-hunter";

  const makeReq = (urlStr) => {
    return new Promise((resolve, reject) => {
      const parsedUrl = new URL.URL(urlStr);
      const lib = parsedUrl.protocol === "https:" ? https : http;
      const headers = {};
      if (apiToken) {
        headers["Authorization"] = `Bearer ${apiToken}`;
      }
      const req = lib.request(parsedUrl, { method: "GET", headers }, (res) => {
        let data = "";
        res.on("data", (chunk) => { data += chunk; });
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(data));
            } catch (err) {
              reject(new Error(`JSON parse error: ${err.message}`));
            }
          } else {
            reject(new Error(`HTTP status ${res.statusCode}`));
          }
        });
      });
      req.on("error", (err) => {
        reject(new Error(`Network error: ${err.message}`));
      });
      req.setTimeout(10000, () => {
        req.destroy(new Error("Request timeout"));
      });
      req.end();
    });
  };

  try {
    const statusUrl = `${apiBase.replace(/\/$/, "")}/api/qualitygates/project_status?projectKey=${encodeURIComponent(projKey)}`;
    const issuesUrl = `${apiBase.replace(/\/$/, "")}/api/issues/search?componentKeys=${encodeURIComponent(projKey)}&resolved=false&ps=1`;

    const [statusData, issuesData] = await Promise.all([
      makeReq(statusUrl),
      makeReq(issuesUrl).catch(() => ({ total: 0 }))
    ]);

    const projectStatus = statusData.projectStatus || {};
    const rawStatus = projectStatus.status || "ERROR";
    const conditions = projectStatus.conditions || [];
    const openIssues = issuesData.total !== undefined ? issuesData.total : (issuesData.issues ? issuesData.issues.length : 0);

    const status = mapSonarStatus(rawStatus);

    return {
      status,
      rawStatus,
      conditions,
      openIssues
    };
  } catch (err) {
    // Network or HTTP failure returns status error with reason code only, never throw secret data, never log token
    let reasonCode = "SONAR_ERROR";
    const msg = err.message || "";
    if (msg.includes("ENOTFOUND") || msg.includes("ECONNREFUSED") || msg.includes("Network error")) {
      reasonCode = "SONAR_NETWORK_ERROR";
    } else if (msg.includes("HTTP status")) {
      reasonCode = `SONAR_HTTP_${msg.replace(/[^0-9]/g, "") || "ERROR"}`;
    } else if (msg.includes("timeout")) {
      reasonCode = "SONAR_TIMEOUT";
    }
    return {
      status: "error",
      rawStatus: reasonCode,
      conditions: [],
      openIssues: 0
    };
  }
}

export function mapSonarStatus(rawStatus) {
  if (!rawStatus) return "error";
  const upper = rawStatus.toUpperCase();
  if (upper === "OK" || upper === "PASSED") return "passed";
  if (upper === "ERROR" || upper === "FAILED") return "failed";
  if (upper === "WARN" || upper === "WARNING") return "warning";
  if (upper === "NOT_COMPUTED" || upper === "NONE") return "not_computed";
  return "error";
}
