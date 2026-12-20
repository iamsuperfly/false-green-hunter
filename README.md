# False Green Hunter

Overnight agents hunt tests that pass while code is broken.

SonarQube green does not prove tests catch real breaks, so overnight Omega agents mutate code, Tirion strengthens tests that let mutants survive, and no pull request opens until mutants die and SonarQube passes.

**Overnight mutation testing** • **Tirion test repair** • **SonarQube gate control** • **Proof-backed reports**

[GitHub Repository](https://github.com/iamsuperfly/false-green-hunter) • [SonarQube Cloud Live Gate](https://sonarcloud.io/project/overview?id=iamsuperfly_false-green-hunter) • [Proof v1 Release Tag](https://github.com/iamsuperfly/false-green-hunter/releases/tag/proof-v1) • [Demo Video](https://youtu.be/1i_-daGA2gE) • [Feedback](FEEDBACK.md) • [Morning Report](runs/night-001-overnight-morning-report.md) • [Live PR #1](https://github.com/iamsuperfly/false-green-hunter/pull/1)

---

## Table of Contents

- [60 Second Overview](#60-second-overview)
- [Judges Start Here](#judges-start-here)
- [Receipt Numbers](#receipt-numbers)
- [Screenshots & Proof Captions](#screenshots--proof-captions)
- [How It Works](#how-it-works)
- [How Tirion Is Used](#how-tirion-is-used)
- [How Omega Is Used](#how-omega-is-used)
- [How SonarQube Is Used](#how-sonarqube-is-used)
- [The Gate](#the-gate)
- [Crash Safety and Pull-the-Plug](#crash-safety-and-pull-the-plug)
- [Tech Stack](#tech-stack)
- [Quick Start for a Stranger](#quick-start-for-a-stranger)
- [Environment Variables](#environment-variables)
- [Hackathon Alignment](#hackathon-alignment)
- [Honest Status](#honest-status)
- [Tools Used](#tools-used)
- [Licence](#licence)

---

## 60 Second Overview

A standard green SonarQube check or high coverage metric does not guarantee tests actually verify application logic. High coverage often conceals assertions that never fail when underlying calculations break.

False Green Hunter automates overnight mutation hunting and test suite repair. Omega agents inspect and mutate targeted code, Tirion generates strengthened assertions in an isolated worktree for surviving mutants, and an automated Quality Gate enforces strict combined criteria: mutation score at 90 percent or higher, zero source code edits by agents outside test files, and an active SonarQube Cloud gate pass. No pull request or dry-run receipt is created until every requirement is met.

---

## Judges Start Here

1. **Review Core Documentation & Config**: Inspect `PLAN.md`, `README.md`, `package.json`, and `sonar-mcp.json`.
2. **Inspect Deterministic Implementation**: Check core engine modules in `src/` (`hunt.js`, `gate.js`, `ledger.js`, `receipt.js`, `sonar.js`, `sonar-mcp.js`, `team.js`, `tirion-worker.js`, `overnight.js`).
3. **Verify Test Suite & Sample Target**: Review `sample-app/pricing.js` alongside `sample-app/pricing.test.js` and system tests in `test/`. Run `npm test` to verify all local checks offline.
4. **Inspect Proof Artifacts & Reports**: Review night-001 evidence first (`runs/night-001-overnight.log`, `runs/night-001-overnight-morning-report.md`, `runs/night-001-pr-receipt.json`, `runs/night-001-overnight-checkpoint.json`) and proof images in `proof/selected/`. Earlier proof reports remain secondary.

---

## Receipt Numbers

| Metric / Proof Run | Run proof-004 | Run proof-005 | Run proof-006 |
| :--- | :--- | :--- | :--- |
| **Mutation Score Before** | 0% | 0% | 0% |
| **Mutation Score After** | 100% | 100% | 0% |
| **Mutants Killed** | 10 (M01 to M10) | 10 (M01 to M10) | 0 |
| **Surviving Mutants** | 0 | 0 | 10 |
| **Actions Attempted** | 13 | 13 | 16 |
| **Actions Refused** | 1 | 1 | 0 |
| **Duplicates Blocked** | 1 | 1 | 0 |
| **Tokens Spent** | 5,429 | 7,406 | 5,903 |
| **Sonar Status** | not_computed | not_computed | passed |
| **Gate Decision** | refused | refused | refused |
| **Artifact Link** | [runs/proof-004-morning-report.md](runs/proof-004-morning-report.md) | [runs/proof-005-morning-report.md](runs/proof-005-morning-report.md) | [runs/proof-006-morning-report.md](runs/proof-006-morning-report.md) |

---

## Screenshots & Proof Captions

![01 Tirion Plan](proof/selected/01-tirion-plan.png)  
*Tirion plan first*

![03 Weak Tests Mutants Survive](proof/selected/03-mutants-survived.png)  
*Weak tests let mutants survive*

![04 Hunt 0 to 100 Gate Refused](proof/selected/04-hunt-0-to-100.png)  
*Hunt 0 to 100 gate refused Sonar not computed*

![06 Sonar Live Gate OK](proof/selected/06-sonar-gate-ok.png)  
*Sonar live gate OK all conditions 0 issues at that check*

![05 Morning Report Honest Refusal](proof/selected/05-morning-report.png)  
*Morning report honest refusal*

---

## How It Works

```
                     ┌────────────────────────┐
                     │   Target Codebase      │
                     │ sample-app/pricing.js  │
                     └───────────┬────────────┘
                                 │
                                 ▼
                     ┌────────────────────────┐
                     │  Mutation Engine (M01-M10)
                     │  runMutations()        │
                     └───────────┬────────────┘
                                 │
                    Surviving Mutants Detected
                                 │
                                 ▼
┌───────────────────────────────────────────────────────────────────┐
│                    Omega Team Agents (src/team.js)               │
│  Planner (groq/gpt-oss-120b) ──► Hunter ──► Verifier (Evidence)  │
└───────────────────────────────┬───────────────────────────────────┘
                                │
                                ▼
┌───────────────────────────────────────────────────────────────────┐
│              Tirion Test Repair Worker (src/tirion-worker.js)     │
│  Isolated Worktree ──► Gemini 3.5 Flash-Lite ──► Edit Test Files  │
└───────────────────────────────┬───────────────────────────────────┘
                                │
                                ▼
┌───────────────────────────────────────────────────────────────────┐
│                 Quality Gate Evaluation (src/gate.js)              │
│  • Mutation Score ≥ 90%   • Zero Source Code Edits                │
│  • SonarQube Cloud Live Gate OK (`src/sonar.js`, MCP)             │
└───────────────────────────────┬───────────────────────────────────┘
                                │
                  ┌─────────────┴─────────────┐
                  │                           │
            Gate Accepted               Gate Refused
                  │                           │
                  ▼                           ▼
      ┌───────────────────────┐   ┌───────────────────────┐
      │ Dry-Run Receipt Claim │   │ Record Refusal Log    │
      │ Single Idempotent PR  │   │ Morning Report Writes │
      └───────────────────────┘   └───────────────────────┘
```

---

## How Tirion Is Used

Tirion serves as the automated test repair worker in `src/tirion-worker.js`. 

- **Isolated Execution**: Tirion operates inside an isolated Git worktree (`runs/<runId>-worktree`) to keep original repository tracking clean.
- **Strict Scope Limit**: Tirion is authorized to read and modify only test files (`sample-app/pricing.test.js`). If Tirion modifies target source code (`sample-app/pricing.js`), the gate immediately flags a violation and refuses the run.
- **Model Configuration**: Defaults to configured Tirion model settings (Gemini 3.5 Flash-Lite).
- **Prompt Driven**: Receives structured prompt parameters containing surviving mutant IDs and descriptions, crafting precise unit tests that kill surviving mutants.

---

## How Omega Is Used

Omega powers the multi-agent planning and mutation verification team in `src/team.js` using `@future-agi/omega-sdk` and `@future-agi/omega-core`.

- **Planner Agent**: Analyzes code layout, mutant survival profiles, and existing assertions to organize test repair goals.
- **Hunter Agent**: Isolates specific boundary gaps and zero-assertion tests in targeted modules.
- **Verifier Agent**: Operates on evidence only, cross-checking test execution output against mutant definitions without overriding gate authority.
- **Gateway Model Environment**: Configured via Groq gateway using model `openai/gpt-oss-120b`.

---

## How SonarQube Is Used

SonarQube integration validates quality gate status dynamically through both direct HTTP calls and Model Context Protocol (MCP) server endpoints.

- **Live Sonar Reading (`src/sonar.js`)**: Direct HTTP integration with SonarQube Cloud (`/api/qualitygates/project_status` and `/api/issues/search`) mapping API responses into normalized status records (`passed`, `failed`, `not_computed`).
- **MCP Server (`src/sonar-mcp.js`)**: A minimal stdio MCP JSON-RPC server presenting `sonar_gate` and `sonar_issues` tools.
- **MCP Config (`sonar-mcp.json`)**: Configured with `required: true`, referencing base URL and authentication tokens.

---

## The Gate

The automated Quality Gate (`src/gate.js`) acts as the final decision authority. It evaluates three strict criteria:

1. **Mutation Score Threshold**: Mutation score after Tirion repairs must reach or exceed 90 percent.
2. **Zero Source Edits**: Target source code (`sample-app/pricing.js`) SHA-256 hash before and after the run must match exactly.
3. **SonarQube Quality Gate Status**: Live SonarQube gate check must evaluate to `passed`.

If any criterion fails, the gate returns a refusal decision, blocking dry-run receipt claim and pull request creation.

---

## Overnight Supervisor

src/overnight.js runs the unattended loop. Cycle 1 is a full hunt. Later cycles recheck mutants in the hunt worktree and read SonarQube gate and open issues, writing a timestamped heartbeat to runs/<run-id>-overnight.log and an atomic checkpoint after every cycle. Model calls happen only when new surviving mutants or new Sonar issues appear. Unchanged survivors and no survivors make no model call. Budget caps for the whole run come from config.json. Defaults are 6 hours with a 30 minute interval. Short proof runs use --duration-seconds, --interval-seconds and --max-cycles. --skip-hunt runs recheck cycles only and honestly refuses the receipt. The run ends with runs/<run-id>-overnight-morning-report.md and, on gate accept, exactly one dry-run receipt. Killing the process and rerunning the same --run-id resumes from checkpoint without redoing a finished hunt or finished cycles.

Short proof, pull plug and resume:

```bash
FG_CRASH_AFTER=receipt-claim node src/overnight.js --run-id overnight-proof-006 --duration-seconds 900 --interval-seconds 10 --max-cycles 3
node src/overnight.js --run-id overnight-proof-006 --duration-seconds 900 --interval-seconds 10 --max-cycles 3
```

Exact 6 hour command, with model and Sonar routes up first:

```bash
npm run overnight -- --run-id night-001
```

## Crash Safety and Pull-the-Plug

False Green Hunter implements crash recovery and idempotent execution in `src/hunt.js` and `src/receipt.js`.

- **Summary Checkpoint**: Before attempting receipt claims, state data is stored in `runs/<runId>-summary-checkpoint.json`.
- **Resume Execution**: Re-running `node src/hunt.js --run-id <runId>` detects the checkpoint, skips mutation and agent steps, logs `resumed_from_checkpoint`, and resumes directly at the receipt and report step.
- **Idempotent Claiming**: The receipt system (`src/receipt.js`) enforces single-claim ledger constraints. Duplicate attempts for the same run ID are blocked and recorded in morning report metrics.
- **Simulated Plug-Pull**: Running with `FG_CRASH_AFTER=receipt-claim` immediately terminates the process (exit code 137) post-claim. Re-running the command verifies clean recovery without duplicate PR generation.
  - Command 1: `FG_CRASH_AFTER=receipt-claim node src/hunt.js --run-id plug-test-01`
  - Command 2: `node src/hunt.js --run-id plug-test-01`
  - Result: Expected exactly one dry-run receipt duplicate blocked report completed, final stranger proof pending.

---

## Tech Stack

| Component | Technology / Library | Purpose |
| :--- | :--- | :--- |
| **Runtime** | Node.js (v22.18+) | Core execution environment |
| **Agent Orchestration** | `@future-agi/omega-sdk`, `@future-agi/omega-core`, `@future-agi/omega-memory` | Multi-agent Omega team (Planner, Hunter, Verifier) |
| **Test Worker** | Tirion CLI / Gemini 3.5 Flash-Lite | Isolated test assertion generator and worktree modifier |
| **Omega Model** | Groq gateway (`openai/gpt-oss-120b`) | LLM engine for Omega team planning |
| **Code Quality** | SonarQube Cloud / MCP Server | Static code analysis and live Quality Gate verification |
| **Protocol** | Model Context Protocol (MCP) | Stdio JSON-RPC interface for Sonar integration (`sonar-mcp.js`) |
| **Test Engine** | Built-in Node.js Test Runner (`node:test`) | Executing sample application and system unit tests |

---

## Quick Start for a Stranger

### 1. Prerequisites & Installation

Clone the repository and install dependencies using Node 22.18+:

```bash
git clone https://github.com/iamsuperfly/false-green-hunter.git
cd false-green-hunter
npm install
```

### 2. Run Local Baseline Tests & Mutations (No Keys Required)

Verify tests and local mutation runner on a clean tree without external API dependencies:

```bash
npm test
npm run mutate
```

### 3. Configure Environment Variables

Export the required environment variables in your shell:

```bash
export SONAR_API_BASE=https://sonarcloud.io
export SONAR_TOKEN=your_sonarcloud_token
export SONAR_PROJECT_KEY=your_sonar_project_key
export OMEGA_MODEL_BASE_URL=https://api.groq.com/openai/v1
export OMEGA_MODEL=openai/gpt-oss-120b
export OMEGA_MODEL_API_KEY=$GROQ_API_KEY
export GEMINI_API_KEY=your_gemini_api_key
export TIRION_BIN=tirion
```

### 4. Execute Full Hunt

Run the complete pipeline under a unique run identifier:

```bash
node src/hunt.js --run-id judge-001
```

The hunt engine performs initial mutation testing, coordinates Omega planning, launches the Tirion worker in an isolated worktree, checks SonarQube gate status, logs to `runs/judge-001.log`, records checkpoint ledger, writes `runs/judge-001-morning-report.md`, and generates a dry-run PR receipt on gate acceptance.

---

## Environment Variables

| Variable | Description | Default / Example |
| :--- | :--- | :--- |
| `SONAR_API_BASE` | Base URL for SonarQube API or proxy | `https://sonarcloud.io` (Local default: `http://127.0.0.1:8793`) |
| `SONAR_TOKEN` | Authentication token for SonarQube Cloud | Stranger token or local loopback proxy dummy |
| `SONAR_PROJECT_KEY` | SonarQube project key identifier | `iamsuperfly_false-green-hunter` |
| `OMEGA_MODEL_BASE_URL` | Open-AI compatible gateway endpoint for Omega | `https://api.groq.com/openai/v1` (Local default: `http://127.0.0.1:8791/v1`) |
| `OMEGA_MODEL` | Model specification for Omega agents | `openai/gpt-oss-120b` |
| `OMEGA_MODEL_API_KEY` | API key for Omega LLM gateway | Groq API key or dummy proxy key |
| `GEMINI_API_KEY` | API key for Gemini / Tirion test repair worker | `your_gemini_api_key` |
| `TIRION_BIN` | Path to Tirion executable CLI binary | `tirion` |
| `FG_CRASH_AFTER` | Debug crash injection point for pull-plug testing | `receipt-claim` |

---

## Hackathon Alignment

| Challenge Dimension | Solution Implementation | Evidence Artifact |
| :--- | :--- | :--- |
| **Night Shift WeMakeDevs** | Autonomous overnight hunt and repair workflow for false green tests | `src/hunt.js`, `runs/*-morning-report.md` |
| **Sonar Sponsorship** | Live SonarQube Cloud gate checking and stdio MCP server integration | `src/sonar.js`, `src/sonar-mcp.js`, `sonar-mcp.json` |
| **Future AGI Sponsorship** | Multi-agent Omega team orchestrating planning, hunting, and verification | `src/team.js`, `@future-agi/omega-sdk` |
| **Crash Safety & Idempotency**| Single-claim PR receipts, summary checkpoints, resume capability | `src/receipt.js`, `src/ledger.js` |

---

## Honest Status

- **Night-001**: Final 6 hour unattended run complete, started 2026-12-19T18:41:30Z, completed 2026-12-20T00:41:30Z, 12 of 12 cycles, mutation 0 to 100 percent, M01 to M10 killed, survivors 0 every cycle, SonarQube gate passed with 0 open issues, gate accept, refusals 0, honest failures 0, duplicates blocked 0, model calls 3, tokens spent 13173. Evidence: runs/night-001-overnight.log, runs/night-001-overnight-morning-report.md, runs/night-001-pr-receipt.json, runs/night-001-overnight-checkpoint.json. Live PR opened, not merged: https://github.com/iamsuperfly/false-green-hunter/pull/1 test files only.
- **overnight-proof-006**: ran 3 cycles, hunt 0 to 100 percent, 10 of 10 mutants killed, survivors 0, Sonar passed with 0 open issues, recheck cycles made 0 supervisor model calls, total model calls 3, tokens spent 9107, crash after receipt claim exit 137, resume duplicates blocked 1, exactly 1 receipt. Report: runs/overnight-proof-006-overnight-morning-report.md. Groq daily limit was exhausted during proof, so Omega used the Gemini proxy on port 8792 by env override for that proof. Defaults remain Groq on port 8791.
- **Pull Plug**: Overnight crash and resume proof done as above. Hunt pull plug proof also done in earlier proof runs.
- **Submitted**: Night Shift form submitted. Demo video https://youtu.be/1i_-daGA2gE, X post https://x.com/iamsuperflly/status/2134554266807230854, live PR https://github.com/iamsuperfly/false-green-hunter/pull/1 open not merged.
- **Pending Deliverables**: none.
- **Tests**: 35 tests pass.

---

## Tools Used

- **Tirion Main**: Authors code, documentation, and handles test suite repair execution.
- **Omega**: Multi-agent framework managing task planning and mutant verification.
- **SonarQube Cloud / MCP**: Source quality gate inspection and standard tool serving.
- **Gemini 3.5 Flash-Lite**: LLM model powering Tirion worker test generation.
- **Groq gpt-oss-120b**: Open gateway LLM model powering Omega agents.

---

## Licence

MIT License. See [LICENSE](LICENSE) for full details.
