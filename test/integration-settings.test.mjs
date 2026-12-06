import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createIntegrationSettings } from '../web/integration-settings.mjs';
import { createJobServer } from '../web/server.mjs';
import { createTechnologyChecks } from '../web/technology-setup.mjs';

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
  const path = join(root, 'settings.json');
  const checks = [];
  const options = { path, entries: [], env: {}, async request(url, { headers }) {
    checks.push([url, headers.Authorization]);
    return new Response(null, { status: 204 });
  } };
  const settings = await createIntegrationSettings(options);
  const server = await createJobServer({ runsRoot: join(root, 'runs'), settings,
    runJob: async () => ({ status: 'blocked' }) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const save = { action: 'save', token: 'temporary-test-token', target: { id: 'test', label: 'Test gateway',
    repository: { provider: 'git', id: 'example/repo', ref: 'main' },
    gateway: { url: 'https://gateway.example' } } };
  const post = (body, from = origin) => fetch(origin + '/api/integrations', {
    method: 'POST', headers: { Origin: from, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  try {
    assert.equal((await post(save, 'https://example.com')).status, 403);
    const saved = await (await post(save)).json();
    assert.deepEqual(saved, { ...save.target, credentialReady: true });
    assert.deepEqual(await (await post({ action: 'test', id: 'test' })).json(), { connected: true });
    assert.equal(checks.at(-1)[1], 'Bearer temporary-test-token');
    const redirected = { ...save.target, gateway: { url: 'https://different.example' } };
    assert.equal((await post({ action: 'save', target: redirected })).status, 400);
    assert.equal((await post({ ...save, token: 'invalid token' })).status, 400);
    assert.equal((await post({ ...save, token: 'replacement-test-token' })).status, 200);
    assert.equal((await post({ action: 'save', target: save.target })).status, 200);
    const version = settings.targets.get('test').version;
    const reloaded = await createIntegrationSettings(options);
    assert.equal(reloaded.targets.get('test').version, version);
    assert.deepEqual(await reloaded.test('test'), { connected: true });
    assert.deepEqual(checks.at(-1), ['https://gateway.example/health', 'Bearer replacement-test-token']);
    const targets = await (await fetch(origin + '/api/targets')).json();
    assert.deepEqual(targets, [{ id: 'test', label: 'Test gateway', repository: save.target.repository }]);
    const stored = await readFile(path, 'utf8');
    assert.doesNotMatch(stored, /(?:temporary|replacement)-test-token/);
    assert.doesNotMatch(await (await fetch(origin + '/api/integrations')).text(), /(?:temporary|replacement)-test-token|"credential":/);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true, maxRetries: 2 });
  }
});

test('setup reports installed Windows tools and only approves a compatible reachable executor', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sf-stack-review-'));
  const tokenEnv = 'SPRINT_FOUNDRY_GATEWAY_TOKEN_TEST';
  const windows = { id: 'desktop', label: 'Windows executor',
    repository: { provider: 'git', id: 'team/desktop', ref: 'main' },
    gateway: { url: 'https://windows.example', tokenEnv },
    capabilities: { frontend: ['WinForms'], backend: ['C Sharp'], middleware: ['None'], data: ['N/A'] } };
  const custom = { ...windows, id: 'custom', gateway: { ...windows.gateway, url: 'https://custom.example' },
    capabilities: { frontend: ['*'], backend: ['Object Pascal'] } };
  const tools = [];
  const checks = createTechnologyChecks({ platform: 'win32', async run(command, args) {
    tools.push([command, args]);
    assert.equal(command, 'dotnet');
    return args[0] === '--list-sdks' ? '9.0.200 [private-sdk-path]\n' : 'Microsoft.WindowsDesktop.App 9.0.2 [private-runtime-path]\n';
  } });
  let healthy = true;
  const calls = [];
  const settings = await createIntegrationSettings({ path: join(root, 'settings.json'), entries: [windows, custom],
    env: { [tokenEnv]: 'service-test-key' }, async request(url) {
      calls.push(url);
      return new Response(null, { status: healthy ? 204 : 503 });
    } });
  const routed = [];
  const server = await createJobServer({ runsRoot: root, settings, technologyChecks: checks,
    async runJob({ targetId, intake }) { routed.push({ targetId, intake }); return { status: 'blocked' }; } });
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
    await rm(root, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (path, payload) => fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload) });
  const intake = { frontend: 'Windows Forms', backend: 'C#', middleware: 'not applicable', data: 'NA',
    hosting: 'standalone', provider: 'local', environment: 'local', scale: 'standalone', peakUsers: 1, testing: 'native' };
  const review = await (await post('/api/delivery-options', { intake })).json();
  assert.equal(review.local.ready, false);
  assert.deepEqual(review.checks.map(check => [check.id, check.status]), [['windows', 'detected'], ['desktop', 'detected'], ['dotnet', 'detected']]);
  assert.doesNotMatch(JSON.stringify(review), /service-test-key|private-sdk-path|private-runtime-path/);
  assert.deepEqual(review.targets.map(target => [target.id, target.ready]), [['desktop', true], ['custom', false]]);
  assert.deepEqual(calls, []);
  const selected = await (await post('/api/delivery-options', { intake, targetId: 'desktop' })).json();
  assert.equal(selected.targets[0].connected, true);
  assert.deepEqual(calls, ['https://windows.example/health']);
  assert.equal(tools.length, 2);
  healthy = false;
  const failed = await (await post('/api/delivery-options', { intake, targetId: 'desktop' })).json();
  assert.equal(failed.targets[0].ready, false);
  assert.match(failed.targets[0].reason, /503/u);
  const unknown = { ...intake, frontend: 'Lazarus LCL', backend: 'Object Pascal' };
  const arbitrary = await (await post('/api/delivery-options', { intake: unknown })).json();
  assert.equal(arbitrary.targets[1].ready, true);
  assert.equal((await post('/api/jobs', { description: 'Build the form', intake, targetId: 'desktop' })).status, 400);
  assert.equal((await post('/api/jobs', { description: 'Build the form', intake: { ...intake, confirmed: true } })).status, 400);
  assert.equal((await post('/api/jobs', { description: 'Build the form', intake: { ...intake, confirmed: true }, targetId: 'custom' })).status, 400);
  assert.deepEqual(await (await fetch(`${origin}/api/jobs`)).json(), []);
  healthy = true;
  const accepted = await post('/api/jobs', { description: 'Build the form', intake: { ...intake, confirmed: true }, targetId: 'desktop' });
  assert.equal(accepted.status, 202);
  const { id } = await accepted.json();
  let submitted;
  for (let attempt = 0; attempt < 100; attempt++) {
    submitted = await (await fetch(`${origin}/api/jobs/${id}`)).json();
    if (submitted.status === 'blocked') break;
    await delay(20);
  }
  assert.equal(submitted.status, 'blocked');
  assert.deepEqual(routed, [{ targetId: 'desktop', intake: { ...intake, confirmed: true } }]);
});
