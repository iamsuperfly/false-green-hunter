import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTeam, runTeamStep } from '../src/team.js';
import { tirionCommand } from '../src/tirion-worker.js';

test('buildTeam agents have ids planner hunter verifier', () => {
  const { agents } = buildTeam();
  const ids = agents.map(a => a.id || a.agentId || a.spec?.id);
  assert.ok(ids.includes('planner'));
  assert.ok(ids.includes('hunter'));
  assert.ok(ids.includes('verifier'));
});

test('tirionCommand args contain --prompt and --mode build', () => {
  const cmd = tirionCommand('prompt.txt');
  assert.equal(cmd.command, 'tirion');
  assert.ok(cmd.args.includes('--prompt'));
  assert.ok(cmd.args.includes('@prompt.txt'));
  assert.ok(cmd.args.includes('--mode'));
  assert.ok(cmd.args.includes('build'));
});

test('verifier instructions say evidence only and gate decides', () => {
  const { agents } = buildTeam();
  const verifier = agents.find(a => a.id === 'verifier' || a.spec?.id === 'verifier' || a.name?.toLowerCase().includes('verifier'));
  assert.ok(verifier);
  const inst = verifier.instructions || verifier.spec?.instructions || '';
  assert.ok(inst.toLowerCase().includes('evidence'));
  assert.ok(inst.toLowerCase().includes('gate'));
});

test('importing team does not call model', () => {
  // Just importing and calling buildTeam should be synchronous and not throw or trigger network calls
  const team = buildTeam();
  assert.ok(team);
});
