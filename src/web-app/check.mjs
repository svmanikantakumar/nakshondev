import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createAppServer } from './serve.mjs';

const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
const service = await readJson(new URL('service.json', import.meta.url));
const examples = await readJson(process.argv[2]);
const server = createAppServer(service);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;

async function request(path, body) {
  const response = await fetch(origin + path, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error((await response.json()).error ?? `HTTP ${response.status}`);
  return response;
}

try {
  for (const path of ['/', '/app.js', '/styles.css']) {
    assert.ok((await (await request(path)).text()).length > 0);
  }
  const app = await (await request('/api/app')).json();
  assert.deepEqual(app.ui, service.candidate.ui);
  assert.deepEqual(app.state, service.candidate.initialState);
  const { action, fields } = examples[0].input;
  const first = await (await request('/api/actions', { action, fields })).json();
  const fresh = await (await request('/api/app')).json();
  assert.deepEqual(first.output, fresh.output);
  assert.deepEqual(first.state, first.output.state);
  assert.deepEqual(first.state, fresh.state);
  const results = [{ actual: first.output }];
  for (const example of examples.slice(1)) {
    try {
      results.push({ actual: await (await request('/api/check', example.input)).json() });
    } catch (error) {
      results.push({ error: error.message });
    }
  }
  console.log(JSON.stringify(results));
} finally {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
