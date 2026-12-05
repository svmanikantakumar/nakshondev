import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createJobServer } from '../web/server.mjs';

async function serve(t, runJob) {
  const runsRoot = await mkdtemp(join(tmpdir(), 'sprint-foundry-http-'));
  const server = await createJobServer({ runsRoot, runJob, mode: 'fixture' });
  t.after(async () => {
    try {
      if (server.listening) {
        const closed = once(server, 'close');
        server.close();
        server.closeAllConnections();
        await closed;
      }
    } finally {
      await rm(runsRoot, { recursive: true });
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

async function submit(base, description) {
  const response = await fetch(`${base}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ description })
  });
  assert.equal(response.status, 202);
  const job = await response.json();
  assert.equal(job.status, 'queued');
  assert.ok(job.id);
  return job.id;
}

async function waitForStatus(base, id, status) {
  const deadline = Date.now() + 5000;
  let job;
  while (Date.now() < deadline) {
    const response = await fetch(`${base}/api/jobs/${id}`);
    assert.equal(response.status, 200);
    job = await response.json();
    if (job.status === status) return job;
    if (['released', 'blocked', 'failed'].includes(job.status)) break;
    await delay(20);
  }
  assert.fail(`Expected ${status}; observed ${job?.status}: ${job?.error ?? ''}`);
}

test('a description alone leads to visible sprint progress and a verified download', async t => {
  const description = 'Create a tool that trims text and converts it to lowercase.';
  const { promise: permitRelease, resolve: release } = Promise.withResolvers();
  const progress = { stages: [{ role: 'planner', stage: 'Understand task', status: 'completed' }] };
  const contents = JSON.stringify({ artifact: 'verified fixture' });
  const base = await serve(t, async ({ description: request, workers, directory, update }) => {
    assert.equal(request, description);
    assert.equal(workers, 4);
    await update({ status: 'running', report: progress });
    await permitRelease;
    await mkdir(directory);
    await writeFile(join(directory, 'release.json'), contents);
    return {
      status: 'released',
      report: { stages: [...progress.stages, { role: 'releaseTester', stage: 'Release verification', status: 'completed' }] },
      artifacts: [{ name: 'release.json', path: 'release.json' }]
    };
  });

  let id;
  try {
    id = await submit(base, description);
    const job = await waitForStatus(base, id, 'running');
    assert.equal(job.description, description);
    assert.deepEqual(job.report, progress);
    assert.deepEqual(job.artifacts, []);
    const preRelease = await fetch(`${base}/api/jobs/${id}/artifacts/0`);
    assert.equal(preRelease.status, 404);
  } finally {
    release();
  }

  const job = await waitForStatus(base, id, 'released');
  assert.deepEqual(job.report.stages.map(stage => stage.role), ['planner', 'releaseTester']);
  assert.deepEqual(job.artifacts.map(artifact => artifact.name), ['release.json']);
  const download = await fetch(new URL(job.artifacts[0].url, base));
  assert.equal(download.status, 200);
  assert.match(download.headers.get('Content-Disposition'), /attachment.*release\.json/iu);
  assert.equal(await download.text(), contents);
});

test('a blocked sprint retains its release-verification finding and exposes no download', async t => {
  const base = await serve(t, async ({ directory, update }) => {
    const report = { stages: [{ role: 'releaseTester', stage: 'Release verification', status: 'failed' }] };
    await mkdir(directory);
    await writeFile(join(directory, 'staged.json'), '{ "artifact": "unverified" }');
    await update({ status: 'running', report });
    return {
      status: 'blocked',
      report,
      error: 'The packaged acceptance check failed.',
      artifacts: [{ name: 'staged.json', path: 'staged.json' }]
    };
  });

  const id = await submit(base, 'Create a text-to-slug tool.');
  const job = await waitForStatus(base, id, 'blocked');
  assert.equal(job.error, 'The packaged acceptance check failed.');
  assert.equal(job.report.stages[0].status, 'failed');
  assert.deepEqual(job.artifacts, []);
  assert.equal((await fetch(`${base}/api/jobs/${id}/artifacts/0`)).status, 404);
});
