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

## Omega Team & Hunt Command
- **Omega Team (`src/team.js`):** Three agents (`planner`, `hunter`, `verifier`) built using `@future-agi/omega-sdk` and `@future-agi/omega-core`.
- **Gateway Model Environment Variables:** `OMEGA_MODEL_BASE_URL` (default `http://127.0.0.1:8792/v1`), `OMEGA_MODEL` (default `gemini-3.5-flash-lite`), `OMEGA_MODEL_API_KEY` (default `dummy-local-proxy`).
- **Groq Fallback Shape:** Same gateway shape with `OMEGA_MODEL_BASE_URL` `http://127.0.0.1:8791/v1` and `OMEGA_MODEL` `openai/gpt-oss-120b`.
- **Hunt Command:** `node src/hunt.js --run-id proof-001` (or via `npm run hunt`).

## Honest Status
Short proof only. 6 hour unattended run, Sonar token, pull request creation and demo not done yet. Sonar gate not computed in short proof, so pull request refused correctly by design.

## Target codebase LedgerLite sample-app/pricing.js deliberately weak tests sample-app/pricing.test.js
The mutation target is a sample app inside this repository, built for this project, with deliberately weak tests that pass on broken code (`sample-app/pricing.js` and `sample-app/pricing.test.js`). No employer code, data or secrets.

## Receipt morning report
Every run ends in a morning report a judge can check: mutation score before and after on the same commit range, surviving mutant IDs killed, test runtime, SonarQube gate link, one pull request diff, and honest counts of actions attempted, refused and duplicates blocked, plus tokens spent. A report admitting what went wrong beats a wins-only report.

## Crash safety
Progress is saved to disk after every step. Kill the process mid-job, restart it, and the run picks up from its last saved step. The pull-the-plug test is part of the demo, and a stranger can rerun it from this README.

## Setup
Node.js 22.18 or newer, npm install, cp .env.example .env, key names only GEMINI_API_KEY GROQ_API_KEY SONAR_TOKEN, never commit keys.

## Run commands
npm test, npm run mutate, note mutate refuses a dirty tree.

## Run logs and proof
runs/, proof/

## Tools used
- Tirion main
- Omega
- SonarQube Cloud
- Muse supervision only reviews diffs runs tests refuses weak output records proof, Muse does not write the build and call it Tirion

## Licence
MIT
