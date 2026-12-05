import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runSprint } from '../src/runtime/sprint.mjs';
import { roles } from '../src/core/roles.mjs';

test('a passing fixture release follows a failed gate and executes independently', async () => {
  const output = execFileSync(process.execPath, ['src/cli.mjs', 'demo'], { encoding: 'utf8' });
  const directory = output.match(/^released: (.+)$/m)?.[1];
  assert.ok(directory);
  try {
    const report = JSON.parse(await readFile(join(directory, 'evidence.json'), 'utf8'));
    assert.equal(report.mode, 'fixture');
    assert.equal(report.iterations.length, 2);
    assert.ok(report.iterations[0].checks.some(check => !check.passed));
    assert.ok(report.iterations[0].packageChecks.some(check => !check.passed));
    assert.ok(report.iterations[1].checks.every(check => check.passed));
    assert.equal(report.iterations[1].packageChecks.length, report.iterations[1].checks.length);
    assert.ok(report.iterations[1].packageChecks.every(check => check.passed));
    assert.ok(report.iterations[1].reviews.every(review => review.approved));
    assert.deepEqual(new Set(report.stages.map(stage => stage.role)), new Set(Object.keys(roles)));
    const result = execFileSync(process.execPath, [
      join(directory, 'release', 'run.mjs'), join(directory, 'release', 'input.json')
    ], { encoding: 'utf8' });
    assert.deepEqual(JSON.parse(result), { result: 'reorder' });
    const evidence = execFileSync(process.execPath, [
      'src/evidence.mjs', join(directory, 'evidence.json')
    ], { encoding: 'utf8' });
    assert.match(evidence, /Fixture simulation/);
    assert.match(evidence, /Attempt 2 passed 5\/5 executable checks and received 3\/3 tester approvals/);
  } finally {
    await rm(directory, { recursive: true });
  }
});

test('a runner failure records the failed stage and leaves no release', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sprint-foundry-test-'));
  const directory = join(root, 'run');
  const brief = JSON.parse(await readFile('examples/brief.json', 'utf8'));
  try {
    const report = await runSprint({
      brief, directory, mode: 'fixture', configuration: {},
      invoke: async () => { throw new Error('provider unavailable'); }
    });
    assert.equal(report.status, 'failed');
    assert.equal(report.stages[0].status, 'failed');
    assert.equal(report.error, 'provider unavailable');
    await assert.rejects(readFile(join(directory, 'release', 'service.json')), { code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true });
  }
});

test('a transient failure retries the same role with recorded correction context', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sprint-foundry-test-'));
  const directory = join(root, 'run');
  const brief = JSON.parse(await readFile('examples/brief.json', 'utf8'));
  try {
    const report = await runSprint({
      brief, directory, mode: 'fixture', configuration: {},
      invoke: async (role, context) => {
        if (role !== 'architect') throw new Error('stop after architecture');
        if (!context.correction) throw Object.assign(new Error('turn timed out'), { retryable: true });
        assert.equal(context.correction, 'turn timed out');
        return { artifact: { story: 'Deliver a rule', design: 'Compare values',
          tasks: ['Implement decision', 'Cover boundaries'], risks: [] } };
      }
    });
    assert.deepEqual(report.stages.map(stage => [stage.role, stage.proposal, stage.status]), [
      ['architect', 1, 'failed'], ['architect', 2, 'completed'],
      ['developer', 1, 'failed'], ['testDeveloper', 1, 'failed']
    ]);
  } finally {
    await rm(root, { recursive: true });
  }
});

test('a completed tester verdict survives a parallel peer failure', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sprint-foundry-test-'));
  const directory = join(root, 'run');
  const brief = JSON.parse(await readFile('examples/brief.json', 'utf8'));
  try {
    const report = await runSprint({
      brief, directory, mode: 'fixture', configuration: {},
      invoke: async role => {
        const artifacts = {
          architect: { story: 'Check stock', design: 'Compare values', tasks: ['Implement', 'Test'], risks: [] },
          developer: { rules: [{ left: 'stock', op: 'lt', right: { input: 'minimum' }, result: 'reorder' }],
            fallback: 'hold' },
          testDeveloper: { cases: [
            { input: { stock: 0, minimum: 1 }, expected: 'reorder' },
            { input: { stock: 0, minimum: 0 }, expected: 'hold' }
          ] },
          acceptanceTester: { approved: true, summary: 'All checks passed', findings: [] }
        };
        if (!Object.hasOwn(artifacts, role)) throw new Error(`Unexpected completion for ${role}`);
        return { artifact: artifacts[role] };
      }
    });
    const recorded = JSON.parse(await readFile(join(directory, 'evidence.json'), 'utf8'));
    assert.equal(report.status, 'failed');
    assert.deepEqual(recorded.iterations[0].reviews.map(review => review.tester), ['acceptanceTester']);
    assert.equal(recorded.stages.some(stage => stage.role === 'releaseTester'), false);
  } finally {
    await rm(root, { recursive: true });
  }
});
