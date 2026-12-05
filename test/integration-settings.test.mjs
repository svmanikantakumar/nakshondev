import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createIntegrationSettings } from '../web/integration-settings.mjs';
import { createJobServer } from '../web/server.mjs';

test('gateway settings persist without secrets and test the saved gateway only', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sf-integrations-'));
  const path = join(directory, 'settings.json');
  const entry = { id: 'staging', label: 'Staging',
    repository: { provider: 'azure-devops', id: 'org/team/repo', ref: 'main' },
    deployment: { provider: 'aws', environment: 'staging' },
    gateway: { url: 'https://gateway.example/delivery', tokenEnv: 'SPRINT_FOUNDRY_GATEWAY_TOKEN_STAGING' } };
  try {
    const options = { path, entries: [], env: { [entry.gateway.tokenEnv]: 'secret-value' },
      request: async (url, request) => {
        assert.equal(url, 'https://gateway.example/delivery/health');
        assert.equal(request.headers.Authorization, 'Bearer secret-value');
        assert.equal(request.redirect, 'error');
        return new Response(null, { status: 204 });
      } };
    const settings = await createIntegrationSettings(options);
    await assert.rejects(settings.save({ ...entry, gateway: { ...entry.gateway, tokenEnv: 'AWS_SECRET_ACCESS_KEY' } }),
      /credential variable/);
    assert.equal((await settings.save(entry)).credentialReady, true);
    assert.deepEqual(await settings.test(entry.id), { connected: true });
    assert.doesNotMatch(await readFile(path, 'utf8'), /secret-value/);
    const reloaded = await createIntegrationSettings({ ...options, env: {} });
    assert.deepEqual(reloaded.list(), [{ ...entry, credentialReady: false }]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('the browser can save and test an integration and select it for delivery', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sf-integrations-api-'));
  const tokenEnv = 'SPRINT_FOUNDRY_GATEWAY_TOKEN_TEST';
  const settings = await createIntegrationSettings({
    path: join(root, 'settings.json'), entries: [], env: { [tokenEnv]: 'temporary-test-token' },
    request: async () => new Response(null, { status: 204 })
  });
  const server = await createJobServer({ runsRoot: join(root, 'runs'), settings,
    runJob: async () => ({ status: 'blocked' }) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const save = { action: 'save', target: { id: 'test', label: 'Test gateway',
    repository: { provider: 'git', id: 'example/repo', ref: 'main' },
    gateway: { url: 'https://gateway.example', tokenEnv } } };
  const post = (body, from = origin) => fetch(origin + '/api/integrations', {
    method: 'POST', headers: { Origin: from, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  try {
    assert.equal((await post(save, 'https://example.com')).status, 403);
    assert.equal((await post(save)).status, 200);
    assert.deepEqual(await (await post({ action: 'test', id: 'test' })).json(), { connected: true });
    const targets = await (await fetch(origin + '/api/targets')).json();
    assert.deepEqual(targets, [{ id: 'test', label: 'Test gateway', repository: save.target.repository }]);
    assert.doesNotMatch(await (await fetch(origin + '/api/integrations')).text(), /temporary-test-token/);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true, maxRetries: 2 });
  }
});
