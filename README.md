# False Green Hunter

## Judges Start Here
1. Review `PLAN.md`, `README.md`, and `package.json`.
2. Inspect deterministic core implementation in `src/`.
3. Verify test coverage and mutation testing workflow in `sample-app/` and `test/`.

## One rule
SonarQube green does not prove tests catch real breaks, so overnight Omega agents mutate code, Tirion strengthens tests that let mutants survive, and no pull request opens until mutants die and SonarQube passes.

## What this is
A Night Shift build for WeMakeDevs, sponsored by Sonar and Future AGI. A small team of agents works overnight on one boring, real developer job: finding tests that pass while the code underneath is broken.

Coverage proves lines ran. It does not prove a test would fail if the result changed. False Green Hunter mutates the target code on purpose, runs the test suite against each mutant, and treats every surviving mutant as a false green: a test that looks healthy and catches nothing.

## Live Sonar & MCP Integration
- **Live Sonar Reading (`src/sonar.js`):** Fetches live quality gate status and open issues from SonarQube Cloud / API (`/api/qualitygates/project_status` and `/api/issues/search`), mapping statuses correctly.
- **MCP Server (`src/sonar-mcp.js`):** Minimal stdio MCP JSON-RPC server providing tools `sonar_gate` and `sonar_issues`.
- **MCP Config (`sonar-mcp.json`):** Configured with `required: true`, `SONAR_API_BASE` (`http://127.0.0.1:8793`), `SONAR_TOKEN` (dummy-local-proxy for local proxy / Muse vault route or stranger route `SONAR_TOKEN` env).
- **Tirion MCP Launch Command:** `tirion --prompt --mcp-config @sonar-mcp.json`

## Omega Team & Hunt Command
- **Omega Team (`src/team.js`):** Three agents (`planner`, `hunter`, `verifier`) built using `@future-agi/omega-sdk` and `@future-agi/omega-core`.
- **Gateway Model Environment Variables:** `OMEGA_MODEL_BASE_URL` (default `http://127.0.0.1:8791/v1`), `OMEGA_MODEL` (default `openai/gpt-oss-120b`), `OMEGA_MODEL_API_KEY` (default `dummy-local-proxy`).
- **Hunt Command:** `node src/hunt.js --run-id proof-001` (or via `npm run hunt`).

## Pull-the-Plug Resume & Dry-Run Receipt
- **Checkpoint & Resume (`src/hunt.js`):** Saves `runs/<runId>-summary-checkpoint.json` before receipt step. Rerun with same run-id skips mutation/team/Tirion and resumes at receipt/report step, logging `resumed_from_checkpoint`.
- **Pull-the-Plug Rerun Steps:**
  1. Run hunt with crash flag: `FG_CRASH_AFTER=receipt-claim node src/hunt.js --run-id plug-test-01` (exits 137 immediately after ledger claim and receipt write).
  2. Restart same run-id: `node src/hunt.js --run-id plug-test-01` (completes report, exactly one receipt file, duplicate blocked).
- **Dry-Run Receipt (`src/receipt.js`):** On gate accept, claims ledger action and writes `runs/<runId>-pr-receipt.json` exactly once with `{runId, dryRun: true, gateDecision, scoreAfter, sonar, idempotencyKey, timestamp}`. Duplicate claims are blocked and counted.

## Honest Status
Gate green live when Sonar returns OK, dry-run receipt generated, no real GitHub PR yet, 6h unattended run not done yet.

## Target codebase LedgerLite sample-app/pricing.js deliberately weak tests sample-app/pricing.test.js
The mutation target is a sample app inside this repository, built for this project, with deliberately weak tests that pass on broken code (`sample-app/pricing.js` and `sample-app/pricing.test.js`). No employer code, data or secrets.

## Receipt morning report
Every run ends in a morning report a judge can check: mutation score before and after on the same commit range, surviving mutant IDs killed, test runtime, SonarQube gate link, dry-run receipt, and honest counts of actions attempted, refused and duplicates blocked, plus tokens spent.

## Setup
Node.js 22.18 or newer, npm install, cp .env.example .env, key names only GEMINI_API_KEY GROQ_API_KEY SONAR_TOKEN, never commit keys.

## Run commands
`npm test`, `npm run mutate`, `npm run hunt`.

## Run logs and proof
`runs/`, `proof/`

## Tools used
- Tirion main
- Omega
- SonarQube Cloud
- Muse supervision

## Licence
MIT
