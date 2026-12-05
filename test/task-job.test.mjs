import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createTaskRunner } from '../src/delivery/task-job.mjs';

const textBrief = {
  name: 'letters',
  goal: 'Trim and lowercase text.',
  acceptance: [
    { input: ' A ', expected: 'a' },
    { input: ' ', expected: '' },
    { input: 'Z', expected: 'z' }
  ]
};

const numericBrief = {
  name: 'numbers',
  goal: 'Classify negative numbers.',
  inputs: ['amount'],
  outcomes: ['negative', 'other'],
  acceptance: [
    { input: { amount: -1 }, expected: 'negative' },
    { input: { amount: 0 }, expected: 'other' },
    { input: { amount: 1 }, expected: 'other' }
  ]
};

const proposals = {
  'text-pipeline': {
    developer: { steps: ['trim', 'lowercase'] },
    testDeveloper: { cases: [
      { input: '\tBB', expected: 'bb' },
      { input: 'YES!', expected: 'yes!' }
    ] }
  },
  'numeric-decision': {
    developer: {
      rules: [{ left: 'amount', op: 'lt', right: 0, result: 'negative' }],
      fallback: 'other'
    },
    testDeveloper: { cases: [
      { input: { amount: -2 }, expected: 'negative' },
      { input: { amount: 2 }, expected: 'other' }
    ] }
  }
};

test('jobs share worker capacity and independently package both project profiles', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sprint-task-job-'));
  const active = new Map();
  const peak = new Map();
  let total = 0;
  let maxTotal = 0;
  let plannerCount = 0;
  let releasePlanners;
  const bothPlanning = new Promise(resolve => { releasePlanners = resolve; });

  async function measure(job, work) {
    const next = (active.get(job) ?? 0) + 1;
    active.set(job, next);
    peak.set(job, Math.max(peak.get(job) ?? 0, next));
    maxTotal = Math.max(maxTotal, ++total);
    try {
      return await work();
    } finally {
      active.set(job, active.get(job) - 1);
      total--;
    }
  }

  const runner = createTaskRunner({
    capacity: 2,
    mode: 'fixture',
    configuration: {},
    plan: job => measure(job, async () => {
      if (++plannerCount === 2) releasePlanners();
      await bothPlanning;
      return { artifact: { projects: [
        { profile: 'text-pipeline', brief: { ...textBrief, name: `${job}-letters` } },
        { profile: 'numeric-decision', brief: { ...numericBrief, name: `${job}-numbers` } }
      ] } };
    }),
    invokeFor: profile => (role, { brief, checks, packageChecks }) => measure(brief.name.split('-')[0], async () => {
      await delay(5);
      if (role === 'architect') {
        return { artifact: { story: brief.goal, tasks: ['Build', 'Test'], risks: [], design: profile.id } };
      }
      const proposal = proposals[profile.id][role];
      if (proposal) return { artifact: proposal };
      assert.ok(checks.every(check => check.passed));
      if (role === 'releaseTester') assert.ok(packageChecks.every(check => check.passed));
      return { artifact: { approved: true, summary: 'Checks passed.', findings: [] } };
    })
  });

  try {
    const results = await Promise.all([
      runner({ description: 'serial', workers: 1, directory: join(root, 'serial'), update() {} }),
      runner({ description: 'parallel', workers: 2, directory: join(root, 'parallel'), update() {} })
    ]);

    assert.equal(peak.get('serial'), 1);
    assert.ok(peak.get('parallel') <= 2);
    assert.equal(maxTotal, 2);
    for (const [index, result] of results.entries()) {
      assert.equal(result.status, 'released');
      assert.deepEqual(result.report.projects.map(project => project.profile), ['text-pipeline', 'numeric-decision']);
      assert.ok(result.report.projects.every(project => project.iterations[0].packageChecks.length === 5));
      const jobDirectory = join(root, index === 0 ? 'serial' : 'parallel');
      for (const [artifactIndex, artifact] of result.artifacts.slice(0, 2).entries()) {
        const archive = await readFile(join(jobDirectory, artifact.path));
        assert.equal(archive.readUInt32LE(0), 0x04034b50);
        const manifest = JSON.parse(await readFile(join(jobDirectory, `project-${artifactIndex + 1}`, 'release', 'service.json'), 'utf8'));
        assert.equal(manifest.profile, result.report.projects[artifactIndex].profile);
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
