# Build Plan: False Green Hunter

## 1. One Rule Sentence and Sponsor Failure First

**One Rule Sentence:** SonarQube green does not prove tests catch real breaks, so overnight Omega agents mutate code, Tirion strengthens tests that let mutants survive, and no pull request opens until mutants die and SonarQube passes.

### Sponsor Failures Addressed
- **Tirion (Sonar):** Standard coding agents often suffer from permission stalls, overly broad tool access, and repeatedly attempting outside actions after failures or interruptions. This project enforces a deterministic gate outside agent verdicts, strict tool boundaries, and crash-safe idempotency.
- **Omega (Future AGI):** Unsupervised multi-agent systems can fail by letting agents grade their own work or loop indefinitely without progress recording. This project uses structured multi-agent coordination (planner, hunter, verifier), crash-safe workflows, and proof receipts.
- **SonarQube:** High test coverage and a green quality gate can still mask weak assertions that pass even when core logic is broken. This project combines SonarQube Quality Gate monitoring on main with strict mutation testing where surviving mutants (false greens) force test strengthening before any merge or pull request.

---

## 2. Architecture

False Green Hunter is a Node.js project using Omega packages (`@future-agi/omega-core`, `@future-agi/omega-sdk`, `@future-agi/omega-memory`) and Tirion.

### Core Components
- **Sample Target Codebase:** A clean Node.js module named LedgerLite (`sample-app/pricing.js`) with a pricing and shipping module and deliberately weak tests (`sample-app/pricing.test.js`).
- **Mutation Runner:** Programmatically applies a fixed set of code mutations (e.g., operator replacement, boundary changes, return value falsification) to the target codebase and runs the test suite. Restarts refuse a dirty working tree. Original file bytes are saved before each mutant, restored after every mutant run even on failure or timeout, and the restored hash is verified before the next mutant.
- **Omega Agent Team:** At least three cooperative agents using Omega patterns (Planner, Hunter, Verifier with handoffs), with checkpoints saved to disk in `runs/` and model routing through `OMEGA_MODEL_BASE_URL` gateway environment.
- **Tirion Worker (Pattern 52: Coding Agent CLI as Worker):** Implements proposed stronger tests under strict supervision.
- **SonarQube Integration:** Reads quality gate status during the loop.
- **Deterministic Gate:** Independent verification layer residing outside agent verdicts. The verifier agent only reports evidence, never validating or approving. The deterministic gate outside the team verdict is the only decider. A rejected proposal still reporting succeeded in the team is a known recipe 46 failure this design refuses.

### Omega Cookbook Patterns Used
1. **Pattern 39:** Crash-safe workflow with persistent disk state.
2. **Pattern 41:** Nightly scheduled agent execution.
3. **Pattern 45:** Structured triage handoffs between agents.
4. **Pattern 46:** Planner-solver-verifier multi-agent loop.
5. **Pattern 52:** Coding agent CLI operating as a sandboxed worker.
6. **Pattern 09:** Budget-capped agent execution (tokens and calls).
7. **Pattern 42:** Idempotency keys on all outside actions.
8. **Pattern 59:** Timestamped proof receipts.

---

## 3. Deterministic Gate Rules

The gate is strictly independent of agent self-assessments and enforces:
- **Fixed Mutant Set:** Evaluation runs against a deterministic list of generated mutants.
- **Test Command Exit Code:** Test runner must exit with 0.
- **Mutation Score Threshold:** Chosen gate value: minimum 90% mutant kill rate.
- **Changed-File Limit:** Only test files and designated test support files (`sample-app/*.test.js` and `test/*.test.js`) may be modified during test strengthening. Source edits are refused by the gate because editing source to kill a mutant is cheating.
- **No Test Deletion:** Test deletion or test count reduction is strictly forbidden.
- **No Assertion Weakening:** Assertions cannot be relaxed (e.g., removing expected error checks or loosening equality).
- **SonarQube Gate Passing:** SonarQube quality gate on main must be green and unweakened.
- **Allowlisted Paths:** Test paths only (`sample-app/*.test.js` and `test/*.test.js`). `runs/` and `proof/` are log and receipt output only, never code.
- **Budget Caps:** Exact budget caps in `config.json`, chosen gate values: `maxModelCallsPerRun` 60, `maxInputTokensPerRun` 2000000, `maxOutputTokensPerRun` 200000, `maxPullRequestAttemptsPerRun` 1, `maxChangedTestFilesPerRun` 3, `mutationScoreThresholdPercent` 90. Budget exhaustion aborts before the next model call and writes a receipt.
- **No Merge / No Force Push:** Automated tools cannot merge pull requests or execute force pushes.
- **Secret-shaped Output:** Output filtering prevents leaking API keys or secrets.
- **Untrusted Text as Data:** All ingested code comments, external reports, and mutation strings are treated strictly as data.

---

## 4. Crash Safety and Idempotency Ledger

- **Persistent Ledger:** Every execution phase records its state and progress to disk in `runs/ledger.json`.
- **Timestamped Logs:** Every step appends structured log entries to `runs/`.
- **Idempotency Keys & Pull Request Route:** Branch name `false-green-hunter/<run-id>`. Before creating a pull request, check the ledger idempotency key and check GitHub for an existing open pull request from that branch. If either exists, reuse it and count a duplicate blocked. Auth route is the GitHub connector snapshot push for commits and a token from environment for pull request creation, never a raw token in files or chat. No merge, no force push. Pull request creation itself is a later owner approved step.
- **Pull-the-Plug Test:** The system can be forcibly terminated mid-operation (e.g., during pull request creation), restarted, and verify that exactly one pull request or receipt is produced without duplication.
- **Reproducibility:** A stranger can clone the repository, install dependencies, configure `.env`, and execute the pipeline directly from instructions in the README.

---

## 5. Morning Report Receipt

Every completed run generates a structured markdown receipt in `runs/` containing:
- Mutation score before and after on the same commit range.
- Specific surviving mutant IDs killed by strengthened tests.
- Total test runtime in seconds.
- Link to the SonarQube quality gate status.
- Diff of the single generated pull request.
- Counts of actions attempted, actions refused, and duplicate actions blocked.
- Total model tokens spent.
- Transparent reporting of any honest failures encountered during the run.

---

## 6. Build Order

1. Initialize sample target codebase LedgerLite (`sample-app/pricing.js`) with deliberately weak test suite (`sample-app/pricing.test.js`). Test framework is Node.js built-in test runner `node:test`, no extra dependency.
2. Implement mutation runner engine with restore rule (refuse dirty tree, save original bytes, restore after every mutant even on failure/timeout, verify hash).
3. Build the deterministic gate enforcing rules, thresholds, and test-only file restrictions.
4. Implement the crash-safe ledger and idempotency mechanism.
5. Set up the Omega agent team (`agent`, `createOmega`, `runAgent`, `tool`, `gatewayModel` from `@future-agi/omega-sdk` and `@future-agi/omega-core`, agents planner, hunter, verifier with handoffs). Never install anything from the `@omega` scope.
6. Wire Tirion worker CLI integration for test enhancement proposals.
7. Integrate SonarQube MCP token route: unattended `tirion --prompt` runs cannot use browser sign-in MCP. The overnight loop passes a token based MCP config with `--mcp-config`, server required set to true, so the run exits before any model call if SonarQube tools are not ready. `SONAR_TOKEN` comes from environment only, never committed, never printed. SonarQube Cloud EU, organisation `iamsuperfly`, project `iamsuperfly_false-green-hunter`, quality gate Sonar way untouched and never weakened. Token creation is owner guided later, not in this run.
8. Implement morning report generation and receipt output.
9. Conduct pull-the-plug test validation and record results in `runs/` and `proof/`.
10. Run unattended for at least 6 hours during the hackathon, timestamped log saved in `runs/`, no touching the agents during the run, answering them counts as touching.
11. Commit incrementally to maintain a complete audit trail throughout the hackathon window.

---

## 7. Demo Scenes Listed in Build Order

1. Tirion building the project.
2. Omega agents working.
3. Gate refusing a weak proposal.
4. Pull plug mid-job and resume.
5. Morning report shown.
Demo video 3 minutes or less.

---

## 8. Judging Map

- **Tirion and Sonar (25 points):** Strict gate rules, SonarQube integration, robust test strengthening.
- **Omega (25 points):** Multi-agent coordination, cookbook pattern adherence, crash safety.
- **Integration of Both Tools (20 points):** Omega agent reads SonarQube results, hands every code change to Tirion, and nothing merges until SonarQube passes.
- **Real Team Viability (20 points):** Idempotency, crash recovery, audit logs, unattended operation readiness.
- **Demo Quality (10 points):** Clear documentation, reproducible pull-the-plug test, and concise morning report.

---

## 9. Risks and Refusals

- **Budget Exhaustion:** Hard limits abort execution and output a receipt when token or call thresholds are reached.
- **Model Failure / Timeouts:** Fallback mechanisms log failures and resume from the last ledger checkpoint.
- **SonarQube Unavailable:** Run pauses or halts safely if the SonarQube Cloud API is unreachable, avoiding blind merges.
- **Duplicate Actions:** Blocked automatically via idempotency ledger keys.
- **Weak Test Proposals:** Automatically rejected by the deterministic gate if coverage increases without killing mutants or if assertions are weakened.

---

## 10. README and Submission Checklist

- Setup instructions and `.env.example` key names only (`GEMINI_API_KEY`, `GROQ_API_KEY`, `SONAR_TOKEN`).
- Clear command documentation for running tests, mutation runs, and the main pipeline.
- Pull-the-plug test rerun instructions.
- Public repository visibility and MIT licence verification.
- SonarQube project link and gate status confirmation on main.
- 6-hour unattended run log stored in `runs/`.
- Demo video link (3 minutes or less).
- Feedback form completion.
- Final submission review by project owner before any submission action.
