import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createApiClient } from '../src/api-client.mjs';
import { createTaskRunner } from '../src/task-job.mjs';
import { demoDescription, demoInvoker, planDemo } from '../src/task-fixture.mjs';
import { createJobServer } from '../web/server.mjs';

test('the MCP bridge and HTTP API share a complete delivery and release', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sf-mcp-'));
  const runJob = createTaskRunner({ plan: planDemo, invokeFor: demoInvoker, mode: 'fixture', configuration: {}, capacity: 2 });
  const server = await createJobServer({ runsRoot: directory, runJob, mode: 'fixture' });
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
    assert.deepEqual(tools.map(tool => tool.name).sort(), ['get_task', 'list_tasks', 'submit_task']);
    const call = async (name, args) => {
      const response = await client.callTool({ name, arguments: args });
      assert.equal(response.isError, undefined, response.content[0].text);
      return JSON.parse(response.content[0].text);
    };
    const { id } = await call('submit_task', { description: demoDescription, workers: 2 });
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
    assert.equal((await http.get(id)).status, job.status);
    const archive = await fetch(job.artifacts.find(artifact => artifact.name.endsWith('.zip')).url);
    assert.equal(archive.status, 200);
    assert.equal(Buffer.from(await archive.arrayBuffer()).readUInt32LE(), 0x04034b50);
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
