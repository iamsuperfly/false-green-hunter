import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { checkBudget } from './budget.js';
import { buildTeam, runTeamStep } from './team.js';
import { fetchSonarGate } from './sonar.js';
import { claimDryRunReceipt } from './receipt.js';
import { createLedger } from './ledger.js';

export function parseArgs(argv, config = {}) {
    const flags = {
        runId: null,
        durationHours: null,
        durationSeconds: null,
        intervalMinutes: null,
        intervalSeconds: null,
        maxCycles: null,
        skipHunt: false,
        help: false
    };

    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--help' || arg === '-h') {
            flags.help = true;
        } else if (arg === '--run-id' && argv[i + 1]) {
            flags.runId = argv[++i];
        } else if (arg === '--duration-hours' && argv[i + 1]) {
            const val = Number(argv[++i]);
            if (!Number.isFinite(val) || val <= 0) throw new Error('Invalid duration hours');
            flags.durationHours = val;
        } else if (arg === '--duration-seconds' && argv[i + 1]) {
            const val = Number(argv[++i]);
            if (!Number.isFinite(val) || val <= 0) throw new Error('Invalid duration-seconds');
            flags.durationSeconds = val;
        } else if (arg === '--interval-minutes' && argv[i + 1]) {
            const val = Number(argv[++i]);
            if (!Number.isFinite(val) || val <= 0) throw new Error('Invalid interval minutes');
            flags.intervalMinutes = val;
        } else if (arg === '--interval-seconds' && argv[i + 1]) {
            const val = Number(argv[++i]);
            if (!Number.isFinite(val) || val <= 0) throw new Error('Invalid interval-seconds');
            flags.intervalSeconds = val;
        } else if (arg === '--max-cycles' && argv[i + 1]) {
            const val = Number(argv[++i]);
            if (!Number.isFinite(val) || val <= 0) throw new Error('Invalid max-cycles');
            flags.maxCycles = val;
        } else if (arg === '--skip-hunt') {
            flags.skipHunt = true;
        }
    }

    const runId = flags.runId || `overnight-${Date.now()}`;
    
    let durationMs;
    if (flags.durationSeconds !== null) {
        if (!Number.isFinite(flags.durationSeconds)) throw new Error('Invalid duration-seconds');
        durationMs = flags.durationSeconds * 1000;
    } else {
        const hours = flags.durationHours !== null ? flags.durationHours : (config.overnightDurationHours ?? 6);
        if (!Number.isFinite(hours)) throw new Error('Invalid duration hours');
        durationMs = hours * 3600 * 1000;
    }

    let intervalMs;
    if (flags.intervalSeconds !== null) {
        if (!Number.isFinite(flags.intervalSeconds)) throw new Error('Invalid interval-seconds');
        intervalMs = flags.intervalSeconds * 1000;
    } else {
        const minutes = flags.intervalMinutes !== null ? flags.intervalMinutes : (config.overnightIntervalMinutes ?? 30);
        if (!Number.isFinite(minutes)) throw new Error('Invalid interval minutes');
        intervalMs = minutes * 60 * 1000;
    }

    let maxCycles = flags.maxCycles;
    if (maxCycles !== null) {
        if (!Number.isFinite(maxCycles)) throw new Error('Invalid max-cycles');
    } else {
        maxCycles = Math.ceil(durationMs / intervalMs);
    }

    return {
        runId,
        durationMs,
        intervalMs,
        maxCycles,
        skipHunt: flags.skipHunt,
        help: flags.help
    };
}

export function heartbeatLine(step, detail, date = new Date()) {
    return `[${date.toISOString()}] [${step}] ${detail}`;
}

export function parseJsonObject(text) {
    if (!text) return null;
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) return null;
    try {
        return JSON.parse(text.slice(start, end + 1));
    } catch {
        return null;
    }
}

export function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export async function fetchSonarIssueKeys({ projectKey, baseUrl, token } = {}) {
    const bUrl = baseUrl || process.env.SONAR_API_BASE || 'http://127.0.0.1:8793';
    const tkn = token || process.env.SONAR_TOKEN || 'dummy';
    const url = `${bUrl}/api/issues/search?componentKeys=${encodeURIComponent(projectKey || '')}&resolved=false&ps=100`;
    try {
        const res = await fetch(url, {
            headers: { 'Authorization': `Bearer ${tkn}` }
        });
        if (!res.ok) return [];
        const data = await res.json();
        return (data.issues || []).map(i => i.key);
    } catch {
        return [];
    }
}

export function decideModelCall({ survivingIds, seenSurvivorIds, sonarIssueKeys, seenSonarIssueKeys }) {
    const newSurvivors = survivingIds.filter(id => !seenSurvivorIds.includes(id));
    const newSonar = sonarIssueKeys.filter(k => !seenSonarIssueKeys.includes(k));

    if (newSurvivors.length === 0 && newSonar.length === 0) {
        if (survivingIds.length === 0 && sonarIssueKeys.length === 0) {
            return { call: false, newSurvivorIds: [], newSonarIssueKeys: [], reason: 'no_survivors_no_new_sonar_issues' };
        }
        return { call: false, newSurvivorIds: [], newSonarIssueKeys: [], reason: 'survivors_unchanged' };
    }

    let reason = '';
    if (newSurvivors.length > 0 && newSonar.length > 0) {
        reason = 'new_survivors_and_new_sonar_issues';
    } else if (newSurvivors.length > 0) {
        reason = 'new_survivors';
    } else {
        reason = 'new_sonar_issues';
    }

    const res = { call: true, newSurvivorIds: [], newSonarIssueKeys: [], reason };
    if (newSurvivors.length > 0) {
        res.newSurvivorIds = newSurvivors;
    }
    if (newSonar.length > 0) {
        res.newSonarIssueKeys = newSonar;
    }
    return res;
}

export function budgetAllowsModelCall(usage, config) {
    return checkBudget({ ...usage, modelCalls: usage.modelCalls + 1 }, config);
}

export function saveCheckpoint(state, runsDir = 'runs') {
    if (!fs.existsSync(runsDir)) {
        fs.mkdirSync(runsDir, { recursive: true });
    }
    const target = path.join(runsDir, `${state.runId}-overnight-checkpoint.json`);
    const tmp = `${target}.${Date.now()}.${Math.random().toString(36).slice(2)}`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, target);
}

export function loadCheckpoint(runId, runsDir = 'runs') {
    const target = path.join(runsDir, `${runId}-overnight-checkpoint.json`);
    if (!fs.existsSync(target)) return null;
    try {
        return JSON.parse(fs.readFileSync(target, 'utf8'));
    } catch {
        return null;
    }
}

export function renderOvernightReport(state, config = {}) {
    const sonarUrl = state.lastSonar?.sonarProjectUrl || config.sonarProjectUrl || state.sonarProjectUrl || 'http://127.0.0.1:8793';
    const started = state.startedAt || new Date().toISOString();
    const durationSec = Math.round((state.durationMs || 0) / 1000);
    
    let md = `# Overnight Run Report\n\n`;
    md += `- Run ID: ${state.runId}\n`;
    md += `- Started: ${started}\n`;
    md += `- Deadline: ${state.deadlineAt || 'N/A'}\n`;
    md += `- Duration: ${durationSec}s\n`;
    md += `- Completed: ${state.completed ? 'Yes' : 'No'}\n\n`;

    md += `## Cycles\n`;
    if (state.cycles && state.cycles.length > 0) {
        for (const c of state.cycles) {
            const scoreStr = c.score !== undefined && c.score !== null ? `${c.score}%` : 'N/A';
            md += `- Cycle ${c.cycle} (${c.kind || 'recheck'}): score=${scoreStr}, survivors=${(c.survivors || []).length}, sonarStatus=${c.sonarStatus || 'N/A'}, openIssues=${c.openIssues ?? 'N/A'}, modelDecision=${c.modelDecision?.reason || 'none'}\n`;
        }
    } else {
        md += `No cycles recorded.\n`;
    }
    md += `\n`;

    md += `## Hunt Summary\n`;
    if (state.huntSummary) {
        const hs = state.huntSummary;
        const killedList = (hs.killedIds || hs.killed || []);
        const survivingList = (hs.survivingIds || hs.survived || []);
        md += `- Score Before: ${hs.scoreBefore ?? 'N/A'}\n`;
        md += `- Score After: ${hs.scoreAfter ?? hs.scorePercent ?? 'N/A'}\n`;
        md += `- Killed IDs: ${killedList.length > 0 ? killedList.join(', ') : 'None'}\n`;
        md += `- Surviving IDs: ${survivingList.length > 0 ? survivingList.join(', ') : 'None'}\n`;
        md += `- Gate Decision: ${hs.gateDecision || 'N/A'}\n`;
    } else if (state.skipHunt) {
        md += `Hunt skipped.\n`;
    } else {
        md += `Hunt not completed or missing summary.\n`;
    }
    md += `\n`;

    md += `## Usage & Caps\n`;
    const maxCalls = config.maxModelCallsPerRun ?? 'N/A';
    const maxInputTokens = config.maxInputTokensPerRun ?? 'N/A';
    const maxOutputTokens = config.maxOutputTokensPerRun ?? 'N/A';
    const maxTokens = config.tokensSpentPerRun ?? config.tokensSpent ?? 'N/A';
    const maxPRs = config.maxPullRequestAttemptsPerRun ?? 'N/A';
    md += `- Model Calls: ${state.usage?.modelCalls || 0} / ${maxCalls}\n`;
    md += `- Input Tokens: ${state.usage?.inputTokens || 0} / ${maxInputTokens}\n`;
    md += `- Output Tokens: ${state.usage?.outputTokens || 0} / ${maxOutputTokens}\n`;
    md += `- Tokens Spent: ${state.usage?.tokensSpent || 0} / ${maxTokens}\n`;
    md += `- Pull Request Attempts: ${state.usage?.pullRequestAttempts || 0} / ${maxPRs}\n`;
    md += `- Duplicates Blocked: ${state.duplicatesBlocked || 0}\n`;
    md += `(Note: Token split breakdown not reported separately)\n\n`;

    md += `## Refusals & Failures\n`;
    md += `- Refusals: ${(state.refusals || []).length}\n`;
    if (state.refusals && state.refusals.length > 0) {
        for (const r of state.refusals) {
            md += `  - ${r.reason || r}\n`;
        }
    }
    md += `- Honest Failures: ${(state.honestFailures || []).length}\n`;
    if (state.honestFailures && state.honestFailures.length > 0) {
        for (const f of state.honestFailures) {
            md += `  - ${f}\n`;
        }
    }
    md += `\n`;

    md += `## Receipt & Sonar\n`;
    md += `- Receipt Path: ${state.receiptPath || 'None'}\n`;
    md += `- Sonar Project URL: ${sonarUrl}\n`;

    return md;
}

export async function runOvernight(options = {}, deps = {}) {
    const config = options.config || deps.config || (fs.existsSync('config.json') ? JSON.parse(fs.readFileSync('config.json', 'utf8')) : {});
    const runsDir = options.runsDir || deps.runsDir || 'runs';
    if (!fs.existsSync(runsDir)) {
        fs.mkdirSync(runsDir, { recursive: true });
    }

    const parsed = options.parsedArgs || parseArgs(options.argv || process.argv, config);
    const nowFn = deps.now || Date.now;
    const sleepFn = deps.sleep || sleep;

    const logPath = path.join(runsDir, `${parsed.runId}-overnight.log`);
    function log(step, detail) {
        const line = heartbeatLine(step, detail, new Date());
        console.log(line);
        fs.appendFileSync(logPath, line + '\n', 'utf8');
    }

    const defaultRunHunt = async (runId, skipHunt, logFn) => {
        const huntRunId = `${runId}-c1`;
        if (skipHunt) {
            return { huntRunId, huntSummary: null, gateDecision: 'skipped', gateReasons: ['Hunt skipped'], exitCode: 0 };
        }
        const env = {
            ...process.env,
            OMEGA_MODEL_BASE_URL: process.env.OMEGA_MODEL_BASE_URL || 'http://127.0.0.1:8791/v1',
            OMEGA_MODEL: process.env.OMEGA_MODEL || 'openai/gpt-oss-120b',
            OMEGA_MODEL_API_KEY: process.env.OMEGA_MODEL_API_KEY || 'dummy',
            SONAR_API_BASE: config.sonarApiBase || process.env.SONAR_API_BASE || 'http://127.0.0.1:8793',
            SONAR_TOKEN: process.env.SONAR_TOKEN || 'dummy'
        };
        delete env.FG_CRASH_AFTER;
        const tirionBin = path.join(process.env.HOME || '', '.local/bin/tirion');
        if (fs.existsSync(tirionBin)) {
            env.TIRION_BIN = tirionBin;
        }

        return new Promise(resolve => {
            let stdout = '';
            const child = spawn(process.execPath, ['src/hunt.js', '--run-id', huntRunId], { env, stdio: ['ignore', 'pipe', 'pipe'] });
            child.stdout.on('data', chunk => {
                const s = chunk.toString();
                stdout += s;
                process.stdout.write(s);
                fs.appendFileSync(logPath, s, 'utf8');
            });
            child.stderr.on('data', chunk => {
                const s = chunk.toString();
                process.stderr.write(s);
                fs.appendFileSync(logPath, s, 'utf8');
            });
            child.on('close', exitCode => {
                const summary = parseJsonObject(stdout);
                resolve({
                    huntRunId,
                    huntSummary: summary,
                    gateDecision: summary?.gateDecision || 'refuse',
                    gateReasons: summary?.gateReasons || [],
                    exitCode
                });
            });
        });
    };

    const defaultRecheck = async (worktreePath, logFn) => {
        const targetWc = fs.existsSync(worktreePath) ? worktreePath : process.cwd();
        return new Promise(resolve => {
            let stdout = '';
            const child = spawn(process.execPath, ['src/mutation-runner.js', '--allow-dirty'], { cwd: targetWc, stdio: ['ignore', 'pipe', 'pipe'] });
            child.stdout.on('data', chunk => {
                const s = chunk.toString();
                stdout += s;
                fs.appendFileSync(logPath, s, 'utf8');
            });
            child.stderr.on('data', chunk => {
                fs.appendFileSync(logPath, chunk.toString(), 'utf8');
            });
            child.on('close', () => {
                resolve(parseJsonObject(stdout));
            });
        });
    };

    const fetchSonarFn = deps.fetchSonar || fetchSonarGate;
    const fetchIssueKeysFn = deps.fetchIssueKeys || fetchSonarIssueKeys;
    const callModelFn = deps.callModel || (async (prompt) => {
        const team = buildTeam();
        const res = await runTeamStep(team.app, 'planner', prompt);
        return { content: res.content, usage: res.usage || { inputTokens: 0, outputTokens: 0, tokensSpent: 0 } };
    });
    const runHuntFn = deps.runHunt || defaultRunHunt;
    const recheckFn = deps.recheckMutants || deps.recheck || defaultRecheck;

    let state = loadCheckpoint(parsed.runId, runsDir);
    const resumed = !!state;

    if (!state) {
        const startedAt = new Date().toISOString();
        const deadlineAt = new Date(nowFn() + parsed.durationMs).toISOString();
        state = {
            runId: parsed.runId,
            startedAt,
            deadlineAt,
            durationMs: parsed.durationMs,
            intervalMs: parsed.intervalMs,
            maxCycles: parsed.maxCycles,
            skipHunt: parsed.skipHunt,
            phase: 'init',
            cycle: 0,
            huntRunId: `${parsed.runId}-c1`,
            huntSummary: null,
            huntUsageCounted: false,
            usage: { modelCalls: 0, inputTokens: 0, outputTokens: 0, tokensSpent: 0, pullRequestAttempts: 0 },
            seenSurvivorIds: [],
            seenSonarIssueKeys: [],
            cycles: [],
            refusals: [],
            honestFailures: [],
            duplicatesBlocked: 0,
            receiptPath: null,
            receiptRefusalRecorded: false,
            lastSonar: null,
            completed: false
        };
    }

    if (state.completed) {
        log('already_completed', `Run ${state.runId} already completed.`);
        return summaryFromState(state, runsDir);
    }

    if (resumed) {
        log('resumed_from_checkpoint', `Resumed run ${state.runId} from checkpoint.`);
    } else {
        log('run_started', `Started overnight run ${state.runId}`);
    }
    saveCheckpoint(state, runsDir);

        const handleSignal = () => {
              log('interrupted', 'Process interrupted, saving checkpoint.');
        saveCheckpoint(state, runsDir);
        process.exit(130);
    };
    process.on('SIGINT', handleSignal);
    process.on('SIGTERM', handleSignal);

    try {
        const needHunt = !state.huntSummary;
        const needCycle1Record = state.cycles.length === 0;

        if (needCycle1Record || needHunt) {
            state.phase = 'cycle_1_hunt';
            state.cycle = Math.max(state.cycle, 1);
            log('cycle_start', `Starting Cycle 1 hunt`);
            saveCheckpoint(state, runsDir);

            const huntRes = await runHuntFn(parsed.runId, state.skipHunt, log);
            state.huntRunId = huntRes.huntRunId;
            state.huntSummary = huntRes.huntSummary;
            if (huntRes.gateDecision && state.huntSummary && !state.huntSummary.gateDecision) {
                state.huntSummary.gateDecision = huntRes.gateDecision;
            }

            if (huntRes.huntSummary && !state.huntUsageCounted) {
                state.usage.modelCalls += (huntRes.huntSummary.modelCalls || 0);
                state.usage.tokensSpent += (huntRes.huntSummary.tokensSpent || 0);
                state.huntUsageCounted = true;
            }

            if (!huntRes.huntSummary && !state.skipHunt) {
                state.honestFailures.push('Hunt summary missing');
            }

            const sonarBase = process.env.SONAR_API_BASE || config.sonarApiBase || 'http://127.0.0.1:8793';
            const sonarRes = await fetchSonarFn({ projectKey: config.sonarProjectKey, baseUrl: sonarBase, token: process.env.SONAR_TOKEN });
            const issueKeys = await fetchIssueKeysFn({ projectKey: config.sonarProjectKey, baseUrl: sonarBase, token: process.env.SONAR_TOKEN });
            
            state.lastSonar = sonarRes;
            const survivors = huntRes.huntSummary?.survivingIds || huntRes.huntSummary?.survived || [];
            const score = huntRes.huntSummary?.scoreAfter ?? huntRes.huntSummary?.scorePercent ?? null;

            if (needCycle1Record) {
                state.cycles.push({
                    cycle: 1,
                    kind: 'hunt',
                    score,
                    survivors,
                    sonarStatus: sonarRes?.status || 'unknown',
                    openIssues: sonarRes?.openIssues || issueKeys.length,
                    modelDecision: { call: false, reason: 'cycle_1_hunt' }
                });
            }

            for (const id of survivors) {
                if (!state.seenSurvivorIds.includes(id)) state.seenSurvivorIds.push(id);
            }
            for (const k of issueKeys) {
                if (!state.seenSonarIssueKeys.includes(k)) state.seenSonarIssueKeys.push(k);
            }

            log('cycle_result', `Cycle 1 completed. Score: ${score}, Survivors: ${survivors.length}`);
            saveCheckpoint(state, runsDir);
        }

        while (state.cycle < state.maxCycles && nowFn() < new Date(state.deadlineAt).getTime() ) {
            state.cycle++;
            const cycleNum = state.cycle;
            state.phase = `cycle_${cycleNum}_recheck`;
            log('cycle_start', `Starting cycle ${cycleNum}`);
            saveCheckpoint(state, runsDir);

            const worktreePath = path.resolve(runsDir, `${parsed.runId}-c1-worktree`);
            const recheckRes = await recheckFn(worktreePath, log);
            
            const sonarBase = process.env.SONAR_API_BASE || config.sonarApiBase || 'http://127.0.0.1:8793';
            const sonarRes = await fetchSonarFn({ projectKey: config.sonarProjectKey, baseUrl: sonarBase, token: process.env.SONAR_TOKEN });
            const issueKeys = await fetchIssueKeysFn({ projectKey: config.sonarProjectKey, baseUrl: sonarBase, token: process.env.SONAR_TOKEN });
            state.lastSonar = sonarRes;

            if (!recheckRes) {
                state.honestFailures.push(`Cycle ${cycleNum} recheck failed: null output`);
                state.cycles.push({
                    cycle: cycleNum,
                    kind: 'recheck',
                    score: null,
                    survivors: [],
                    sonarStatus: sonarRes?.status || 'unknown',
                    openIssues: sonarRes?.openIssues || issueKeys.length,
                    modelDecision: { call: false, reason: 'recheck_failed' }
                });
                saveCheckpoint(state, runsDir);
                continue;
            }

            const score = recheckRes.scorePercent ?? recheckRes.score ?? null;
            const survivors = (recheckRes.results || []).filter(r => r.status === 'survived').map(r => r.id);

            const decision = decideModelCall({
                survivingIds: survivors,
                seenSurvivorIds: state.seenSurvivorIds,
                sonarIssueKeys: issueKeys,
                seenSonarIssueKeys: state.seenSonarIssueKeys
            });

            if (decision.call) {
                const budgetCheck = budgetAllowsModelCall(state.usage, config);
                if (!budgetCheck.ok) {
                    const refusalReason = 'budget_refusal';
                    state.refusals.push(`Budget refusal cycle ${cycleNum}`);
                    const ledger = createLedger(parsed.runId, runsDir);
                    ledger.recordRefusal(`Budget refusal cycle ${cycleNum}`);
                    decision.call = false;
                    decision.reason = refusalReason;
                    log('refusal', `Budget refusal in cycle ${cycleNum}`);
                } else {
                    try {
                        const prompt = `Triage new survivors: ${JSON.stringify(survivors)} and sonar issues: ${JSON.stringify(issueKeys)}`;
                        const modelRes = await callModelFn(prompt);
                        state.usage.modelCalls++;
                        state.usage.inputTokens += (modelRes.usage?.inputTokens || 0);
                        state.usage.outputTokens += (modelRes.usage?.outputTokens || 0);
                        state.usage.tokensSpent += (modelRes.usage?.tokensSpent || modelRes.usage?.inputTokens || 0);
                        log('model_call', `Model called successfully in cycle ${cycleNum}`);
                    } catch (err) {
                        state.honestFailures.push(`Model call failed in cycle ${cycleNum}: ${err.message}`);
                    }
                }
            } else {
                log('model_decision', `Model not called in cycle ${cycleNum}: ${decision.reason}`);
            }

            for (const id of survivors) {
                if (!state.seenSurvivorIds.includes(id)) state.seenSurvivorIds.push(id);
            }
            for (const k of issueKeys) {
                if (!state.seenSonarIssueKeys.includes(k)) state.seenSonarIssueKeys.push(k);
            }

            state.cycles.push({
                cycle: cycleNum,
                kind: 'recheck',
                score,
                survivors,
                sonarStatus: sonarRes?.status || 'unknown',
                openIssues: sonarRes?.openIssues || issueKeys.length,
                modelDecision: decision
            });

            log('cycle_result', `Cycle ${cycleNum} finished. Score: ${score}, Decision: ${decision.reason}`);
            saveCheckpoint(state, runsDir);

            const timeLeft = new Date(state.deadlineAt).getTime() - nowFn();
            if (state.cycle < state.maxCycles && timeLeft > 0) {
                const sleepTime = Math.min(state.intervalMs, timeLeft);
                log('sleep', `Sleeping for ${Math.round(sleepTime / 1000)}s`);
                await sleepFn(sleepTime);
            }
        }

        state.phase = 'receipt_and_report';
        saveCheckpoint(state, runsDir);

        const gateAccept = !state.skipHunt && state.huntSummary?.gateDecision === 'accept';
        let claimAttempted = false;

        if (gateAccept) {
            state.usage.pullRequestAttempts = Math.min(1, state.usage.pullRequestAttempts + 1);
            const receiptRes = claimDryRunReceipt({ ledger: createLedger(parsed.runId, runsDir), runId: parsed.runId, runsDir, data: { gateDecision: 'accept', scoreAfter: state.huntSummary.scoreAfter, sonar: state.lastSonar || { rawStatus: 'unknown', status: 'unknown', conditions: [], openIssues: 0 } } });
            state.duplicatesBlocked += receiptRes.duplicatesBlocked;
            state.receiptPath = receiptRes.receiptPath;
            state.phase = 'receipt_claimed';
            claimAttempted = true;
            log('receipt', `Claimed dry run receipt at ${state.receiptPath} duplicatesBlocked=${state.duplicatesBlocked}`);
            saveCheckpoint(state, runsDir);
        } else if (!state.receiptRefusalRecorded) {
            const refusalReason = state.skipHunt ? 'hunt_skipped' : `gate_refused: ${state.huntSummary?.gateReasons?.join(', ') || 'unknown'}`;
            state.refusals.push(refusalReason);
            const ledger = createLedger(parsed.runId, runsDir);
            ledger.recordRefusal(refusalReason);
            state.receiptRefusalRecorded = true;
            log('refusal', `Receipt refused: ${refusalReason}`);
        }

        if (claimAttempted && process.env.FG_CRASH_AFTER === 'receipt-claim') {
            log('crash', 'Simulated crash after receipt claim');
            saveCheckpoint(state, runsDir);
            process.exit(137);
        }

        state.completed = true;
        state.phase = 'completed';
        saveCheckpoint(state, runsDir);

        const reportContent = renderOvernightReport(state, config);
        const reportPath = path.join(runsDir, `${parsed.runId}-overnight-morning-report.md`);
        fs.writeFileSync(reportPath, reportContent, 'utf8');
        log('report', `Morning report written to ${reportPath}`);

        const summary = summaryFromState(state, runsDir, reportPath, logPath);
        console.log(JSON.stringify(summary, null, 2));
        return summary;

    } finally {
        process.removeListener('SIGINT', handleSignal);
        process.removeListener('SIGTERM', handleSignal);
    }
}

function summaryFromState(state, runsDir, reportPath, logPath) {
    const lastCycle = state.cycles[state.cycles.length - 1];
    return {
        runId: state.runId,
        cycles: state.cycles.length,
        huntGateDecision: state.huntSummary?.gateDecision || (state.skipHunt ? 'skipped' : 'refuse'),
        scoreAfter: state.huntSummary?.scoreAfter ?? state.huntSummary?.scorePercent ?? lastCycle?.score ?? null,
        modelCalls: state.usage.modelCalls,
        tokensSpent: state.usage.tokensSpent,
        duplicatesBlocked: state.duplicatesBlocked,
        receiptPath: state.receiptPath || 'none',
        reportPath: reportPath || path.join(runsDir, `${state.runId}-overnight-morning-report.md`),
        logPath: logPath || path.join(runsDir, `${state.runId}-overnight.log`)
    };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const config = fs.existsSync('config.json') ? JSON.parse(fs.readFileSync('config.json', 'utf8')) : {};
    const parsed = parseArgs(process.argv.slice(2), config);
    if (parsed.help) {
        console.log(`Usage: node src/overnight.js [--run-id ID] [--duration-hours N] [--duration-seconds N] [--interval-minutes N] [--interval-seconds N] [--max-cycles N] [--skip-hunt] [--help]`);
        process.exit(0);
    }
    runOvernight({ parsedArgs: parsed, config }).catch(err => {
        console.error(JSON.stringify({ error: err.message }));
        process.exit(1);
    });
}
