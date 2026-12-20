# Feedback: Night Shift Hackathon

## Context: night-001
- **Duration**: 6 hours (2026-12-19T18:41:30Z to 2026-12-20T00:41:30Z)
- **Cycles**: 12
- **Mutation Range**: 0 percent to 100 percent, M01 to M10 killed, survivors 0
- **Sonar Gate**: Passed (0 issues, gate accepted)
- **Model Calls**: model calls 3, tokens spent 13173
- **Pull Request**: [#1](https://github.com/iamsuperfly/false-green-hunter/pull/1) (test files only)

---

## Tirion Feedback

### What Worked
- Tirion headless `--prompt` mode and Sonar MCP token route functioned smoothly.
- Test repair running within isolated worktrees executed reliably.

### What Broke
- Gemini quota pacing (15 requests per minute) and daily limits repeatedly stalled sessions.
- Worker once generated `pricing.strong.test.js` instead of editing `pricing.test.js`, resulting in a score of 0 and gate refusal.
- Sonar gate correctly caught floating promises and `PATH` issues during wiring.

### What Is Missing
- Clear, unattended token and MCP setup documentation.
- Quota-aware pacing or automatic exponential backoff retry guidance.
- Stricter file edit constraints to prevent incorrect file naming.

---

## Omega Feedback

### What Worked
- Planner, hunter, and verifier multi-agent team architecture.
- Checkpoint resume capability after machine replacement.
- Crash resume execution (ensuring exact one-receipt duplication blocking in `overnight-proof-006`).

### What Broke
- Exact-once side effects were not fully automatic; in-flight steps re-ran on resume.
- Groq daily limit exhausted during proof runs.

### What Is Missing
- Built-in idempotency keys for outside actions.
- Global budget caps across run execution.

---

## Bottom Line
Night Shift demonstrated powerful autonomous repair capabilities under Sonar quality gates and Omega orchestration, but stable long-running execution requires robust provider rate-limit pacing and automatic idempotency guarantees.
