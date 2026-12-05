import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createIdeBridges } from '../web/ide-bridges.mjs';
import { createJobServer } from '../web/server.mjs';

test('one-click provisioning preserves existing servers and verifies the configured bridge', async () => {
  const home = await mkdtemp(join(tmpdir(), 'sf-ide-bridges-'));
  try {
    const copilot = join(home, 'copilot.json');
    const antigravity = join(home, 'antigravity.json');
    const prior = { mcpServers: { docs: { command: 'existing' } }, extra: true };
    await writeFile(copilot, JSON.stringify(prior));
    const origin = 'http://127.0.0.1:4178';
    const bridges = createIdeBridges({
      candidates: { copilot: { path: copilot, executables: ['code'] },
        antigravity: { path: antigravity, executables: ['agy'] } },
      detect: async name => name === 'code', bridgePath: '/fixture/bridge.mjs', nodePath: '/fixture/node'
    });
    assert.deepEqual(await bridges.list(origin), [
      { id: 'copilot', available: true, configured: false },
      { id: 'antigravity', available: false, configured: false }
    ]);
    await assert.rejects(bridges.provision('antigravity', origin), /not detected/);
    assert.equal((await bridges.provision('copilot', origin)).configured, true);
    const saved = JSON.parse(await readFile(copilot, 'utf8'));
    assert.equal(saved.extra, true);
    assert.deepEqual(saved.mcpServers.docs, prior.mcpServers.docs);
    assert.equal(saved.mcpServers.sprintFoundry.env.SPRINT_FOUNDRY_API_URL, origin);
    assert.equal((await bridges.list(origin))[0].configured, true);
    await bridges.provision('copilot', 'http://127.0.0.1:4180');
    assert.equal((await bridges.list(origin))[0].configured, false);
    await writeFile(copilot, '{"mcpServers":{"sprintFoundry":{"command":"elsewhere"}}}');
    await assert.rejects(bridges.provision('copilot', origin), /points elsewhere/);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test('one-click Antigravity provisioning can create the native user config', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sf-ide-new-config-'));
  try {
    const path = join(root, 'config', 'mcp_config.json');
    const bridges = createIdeBridges({
      candidates: { antigravity: { path, executables: ['agy'] } },
      detect: async () => true, bridgePath: '/fixture/bridge.mjs', nodePath: '/fixture/node'
    });
    await bridges.provision('antigravity', 'http://127.0.0.1:4178');
    const { mcpServers } = JSON.parse(await readFile(path, 'utf8'));
    assert.deepEqual(mcpServers.sprintFoundry.args, ['/fixture/bridge.mjs']);
    assert.equal(mcpServers.sprintFoundry.type, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('only the same-origin Integrations UI may provision an editor', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sf-ide-http-'));
  const calls = [];
  const server = await createJobServer({ runsRoot: directory, runJob: async () => ({ status: 'blocked' }),
    ideBridges: {
      list: async () => [{ id: 'copilot', available: true, configured: false }],
      provision: async (id, origin) => {
        calls.push({ id, origin });
        return { id, configured: true };
      }
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = from => fetch(origin + '/api/ide-bridges', {
    method: 'POST', headers: { Origin: from, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'copilot' })
  });
  try {
    assert.equal((await post('https://other.example')).status, 403);
    assert.deepEqual(calls, []);
    assert.deepEqual(await (await post(origin)).json(), { id: 'copilot', configured: true });
    assert.deepEqual(calls, [{ id: 'copilot', origin }]);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
