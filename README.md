# False Green Hunter

Judges start here.

## One rule

SonarQube green does not prove tests catch real breaks, so overnight Omega
agents mutate code, Tirion strengthens tests that let mutants survive, and no
pull request opens until mutants die and SonarQube passes.

## What this is

A Night Shift build for WeMakeDevs, sponsored by Sonar and Future AGI.
A small team of agents works overnight on one boring, real developer job:
finding tests that pass while the code underneath is broken.

Coverage proves lines ran. It does not prove a test would fail if the result
changed. False Green Hunter mutates the target code on purpose, runs the test
suite against each mutant, and treats every surviving mutant as a false green:
a test that looks healthy and catches nothing.

## How the pieces fit

- Tirion, Sonar's coding agent, is the main coding tool. It writes this
  project and, during a run, strengthens the weak tests.
- Omega, Future AGI's agent framework, runs the overnight agent team:
  a planner, a hunter and a verifier working together.
- SonarQube Cloud is the quality gate. The main branch must pass the event
  quality gate, unchanged and not weakened. Agents read SonarQube results
  during the run and act on them. Nothing merges until SonarQube passes.
- A deterministic gate sits outside the agents. Fixed mutant set, test
  command exit code, mutation score threshold, changed-file limit, no test
  deletion, no assertion weakening, budget caps on model calls and tokens,
  and an idempotency key on every outside action so a crash and resume can
  never open the same pull request twice. The agents only propose stronger
  tests. The gate decides.

## Target codebase

The mutation target is a sample app inside this repository, built for this
project, with deliberately weak tests that pass on broken code. It is named
and documented here as the build lands. No employer code, data or secrets.

## Receipt

Every run ends in a morning report a judge can check: mutation score before
and after on the same commit range, surviving mutant IDs killed, test
runtime, SonarQube gate link, one pull request diff, and honest counts of
actions attempted, refused and duplicates blocked, plus tokens spent.
A report admitting what went wrong beats a wins-only report.

## Crash safety

Progress is saved to disk after every step. Kill the process mid-job,
restart it, and the run picks up from its last saved step. The
pull-the-plug test is part of the demo, and a stranger can rerun it from
this README.

## Setup

Requirements: Node.js 22.18 or newer.

```bash
npm install
cp .env.example .env
```

Fill in your own keys in `.env`. Key names only are listed in
`.env.example`: `GEMINI_API_KEY`, `GROQ_API_KEY`, `SONAR_TOKEN`.
Never commit `.env` or any real key.

Run instructions, the agent commands and the pull-the-plug test land here
as Tirion builds the project, commit by commit.

## Run logs and proof

- `runs/` holds the timestamped log of every step of every run, including
  the unattended overnight run.
- `proof/` holds screenshots from each stage: Tirion planning, Tirion
  building, agents working, the gate refusing, pull plug, resume, morning
  report and the SonarQube gate.

## Tools used

- Tirion by Sonar: main coding tool, builds this project and strengthens
  tests during runs.
- Omega by Future AGI: agent framework the overnight team runs on.
- SonarQube Cloud: quality gate on main.
- Muse: supervision only. Reviews diffs, runs tests, refuses weak output,
  records proof. Muse does not write the build and call it Tirion.

## Licence

MIT. See `LICENSE`.
