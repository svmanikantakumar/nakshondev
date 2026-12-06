import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createDeliveryBacklog } from '../src/work-management/delivery-backlog.mjs';
import { createPortfolio } from '../src/work-management/portfolio.mjs';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createApiClient } from '../src/integrations/api-client.mjs';
import { createTaskRunner } from '../src/delivery/task-job.mjs';
import { demoDescription, demoInvoker, planDemo } from '../src/delivery/task-fixture.mjs';
import { createJobServer } from '../web/server.mjs';

const confirmedIntake = {
  frontend: 'Platform chooses', backend: 'Node.js', middleware: 'None', data: 'In memory',
  hosting: 'standalone', provider: 'local', environment: 'Local machine', scale: 'small',
  peakUsers: 20, confirmed: true
};

test('the MCP bridge and HTTP API share a complete delivery and release', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sf-mcp-'));
  const path = join(directory, 'portfolio.json');
  let nextRemoteId = 100;
  const azureDevOps = {
    async publish(item, parentId) {
      assert.equal(Boolean(parentId), item.type !== 'epic');
      return nextRemoteId++;
    },
    async attachTestCase() {}
  };
  const portfolio = await createPortfolio({ path, azureDevOps });
  const recordBacklog = createDeliveryBacklog(portfolio, { autoPublish: true });
  const runJob = createTaskRunner({ plan: planDemo, invokeFor: demoInvoker, mode: 'fixture',
    configuration: {}, capacity: 2, recordBacklog });
  const server = await createJobServer({ runsRoot: directory, runJob, mode: 'fixture', portfolio });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = new Client({ name: 'sprint-foundry-integration-test', version: '1.0.0' });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: ['integrations/mcp.mjs'],
      env: { SPRINT_FOUNDRY_API_URL: base }, stderr: 'inherit'
    }));
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['get_task', 'list_targets', 'list_tasks', 'submit_task']);
    assert.ok(tools.find(tool => tool.name === 'submit_task').inputSchema.required.includes('intake'));
    const call = async (name, args) => {
      const response = await client.callTool({ name, arguments: args });
      assert.equal(response.isError, undefined, response.content[0].text);
      return JSON.parse(response.content[0].text);
    };
    assert.deepEqual(await call('list_targets', {}), { targets: [] });
    const rejected = await client.callTool({ name: 'submit_task', arguments: {
      description: demoDescription, workers: 2
    } });
    assert.equal(rejected.isError, true);
    assert.deepEqual(await call('list_tasks', {}), { jobs: [] });
    const { id } = await call('submit_task', { description: demoDescription, workers: 2, intake: confirmedIntake });
    let job;
    for (let attempt = 0; attempt < 120; attempt++) {
      job = await call('get_task', { id });
      if (['released', 'blocked', 'failed'].includes(job.status)) break;
      await sleep(50);
    }
    assert.equal(job.status, 'released');
    assert.equal(job.iterations.at(-1).packagedPassed, 5);
    assert.equal((await call('list_tasks', {})).jobs[0].id, id);
    const http = createApiClient(base);
    const persisted = await http.get(id);
    assert.equal(persisted.status, job.status);
    assert.deepEqual(persisted.intake, confirmedIntake);
    const lifecycle = await (await fetch(`${base}/api/jobs/${id}/lifecycle`)).json();
    assert.equal(lifecycle.grounds.find(stage => stage.id === 'technology-selection').status, 'completed');
    assert.equal(lifecycle.grounds.find(stage => stage.id === 'integration').checks[0].status, 'passed');
    assert.equal(lifecycle.grounds.find(stage => stage.id === 'verification').status, 'local-checks-passed');
    assert.equal(lifecycle.grounds.find(stage => stage.id === 'production-readiness').approvals[0].status, 'approved');
    const archive = await fetch(job.artifacts.find(artifact => artifact.name.endsWith('.zip')).url);
    assert.equal(archive.status, 200);
    assert.equal(Buffer.from(await archive.arrayBuffer()).readUInt32LE(), 0x04034b50);
    const { items } = await (await fetch(`${base}/api/portfolio`)).json();
    assert.equal(items.length, 10);
    assert.ok(items.every(item => item.source.jobId === id && item.status === 'done' && item.syncStatus === 'published'));
    assert.match(items.find(item => item.type === 'story').title, /consistent slugs/);
    for (const item of items.filter(item => item.type !== 'epic')) assert.ok(items.some(parent => parent.id === item.parentId));
    const reopened = await createPortfolio({ path, azureDevOps });
    const epic = items.find(item => item.type === 'epic');
    await reopened.save({ ...epic, title: 'Owner revised title', status: 'ready' });
    const replay = createDeliveryBacklog(reopened, { autoPublish: true });
    const repeated = await replay(id, [{ ...epic, key: epic.source.key }]);
    assert.equal(repeated.count, 1);
    assert.equal(reopened.list().items.find(item => item.id === epic.id).title, 'Owner revised title');
    assert.equal(nextRemoteId, 110);
  } finally {
    await client.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true, maxRetries: 2 });
  }
});

test('the local integration client rejects an external or non-origin URL', () => {
  for (const endpoint of ['https://example.com', 'http://example.com', 'http://127.0.0.1/unexpected']) {
    assert.throws(() => createApiClient(endpoint), /local Sprint Foundry/);
  }
});
