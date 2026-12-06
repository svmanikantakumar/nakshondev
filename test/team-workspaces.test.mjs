import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createPortfolio } from '../src/work-management/portfolio.mjs';
import { createJobServer } from '../web/server.mjs';
import { createTeamAuth } from '../web/team-auth.mjs';
import { createTeamWorkspaces } from '../web/team-workspaces.mjs';

const env = {
  SPRINT_FOUNDRY_MEMBER_TOKEN_ALICE: 'A'.repeat(43),
  SPRINT_FOUNDRY_MEMBER_TOKEN_VIEWER: 'V'.repeat(43),
  SPRINT_FOUNDRY_MEMBER_TOKEN_MIXED: 'M'.repeat(43),
  SPRINT_FOUNDRY_MEMBER_TOKEN_BOB: 'B'.repeat(43),
  SPRINT_FOUNDRY_GATEWAY_TOKEN_ALPHA: 'test-gateway-token-alpha',
  SPRINT_FOUNDRY_GATEWAY_TOKEN_BETA: 'test-gateway-token-beta'
};
const origin = 'http://127.0.0.1';
const tenants = [
  { id: 'alpha', name: 'Alpha', members: [
    { id: 'alice', role: 'owner', tokenEnv: 'SPRINT_FOUNDRY_MEMBER_TOKEN_ALICE' },
    { id: 'reader', role: 'viewer', tokenEnv: 'SPRINT_FOUNDRY_MEMBER_TOKEN_VIEWER' }
  ] },
  { id: 'beta', name: 'Beta', members: [{ id: 'bob', role: 'member', tokenEnv: 'SPRINT_FOUNDRY_MEMBER_TOKEN_BOB' }] }
].map(tenant => ({ ...tenant, targets: [{ id: tenant.id, label: tenant.name,
  repository: { provider: 'git', id: tenant.id, ref: 'main' },
  gateway: { url: 'https://gateway.example', tokenEnv: `SPRINT_FOUNDRY_GATEWAY_TOKEN_${tenant.id.toUpperCase()}` }
}] }));
const intake = { frontend: 'None', backend: 'Node.js', middleware: 'None', data: 'In memory', hosting: 'standalone',
  provider: 'local', environment: 'Local machine', scale: 'small', peakUsers: 2, confirmed: true };

async function serveTeams(t, definitions) {
  const root = await mkdtemp(join(tmpdir(), 'sf-teams-'));
  const auth = createTeamAuth({ origin, tenants: definitions }, { env });
  const workspaces = await createTeamWorkspaces(auth, { runsRoot: root, env, mode: 'codex',
    async makeWorkspace({ directory }) {
      const portfolio = await createPortfolio({ path: join(directory, 'portfolio.json') });
      return { portfolio, async runJob({ description, directory: output }) {
        await mkdir(output);
        await writeFile(join(output, 'release.txt'), description);
        return { status: 'released', report: { mode: 'repository', stages: [{ role: 'requirements', status: 'completed',
          evidence: 'validated backlog', subStages: [{ id: 'acceptance-criteria', status: 'passed' }] }] },
        artifacts: [{ name: 'release.txt', path: 'release.txt' }] };
      } };
    }
  });
  const server = await createJobServer({ team: { auth, workspaces } });
  t.after(async () => {
    if (server.listening) {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    }
    await rm(root, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  return function request(path, { token, cookie, body, browserOrigin } = {}) {
    return new Promise((resolve, reject) => {
      const req = httpRequest(url + path, { method: body ? 'POST' : 'GET',
        headers: { Host: '127.0.0.1', ...(token && { Authorization: `Bearer ${token}` }),
          ...(cookie && { Cookie: cookie }), ...(browserOrigin && { Origin: browserOrigin }),
          ...(body && { 'Content-Type': 'application/json' }) } }, async response => {
        try {
          const chunks = [];
          for await (const chunk of response) chunks.push(chunk);
          resolve(new Response(Buffer.concat(chunks), { status: response.statusCode, headers: response.headers }));
        } catch (error) { reject(error); }
      });
      req.on('error', reject);
      req.end(body && JSON.stringify(body));
    });
  };
}

async function waitForRelease(request, path, identity) {
  let job;
  for (let attempt = 0; attempt < 100; attempt++) {
    job = await (await request(path, identity)).json();
    if (job.status === 'released') return job;
    await delay(20);
  }
  assert.fail(`Expected a release, reached ${job?.status}.`);
}

test('legacy team sessions scope runs, lifecycle, portfolio, artifacts and targets to the authenticated tenant', async t => {
  const request = await serveTeams(t, tenants);
  const alice = { token: env.SPRINT_FOUNDRY_MEMBER_TOKEN_ALICE };
  const bob = { token: env.SPRINT_FOUNDRY_MEMBER_TOKEN_BOB };
  const viewer = { token: env.SPRINT_FOUNDRY_MEMBER_TOKEN_VIEWER };
  const signIn = { action: 'sign-in', key: alice.token };
  assert.equal((await request('/lifecycle')).headers.get('location'), '/signin');
  assert.equal((await request('/api/jobs')).status, 401);
  assert.equal((await request('/api/session', { body: signIn, browserOrigin: 'https://somewhere.example' })).status, 403);
  const session = await request('/api/session', { body: signIn, browserOrigin: origin });
  assert.equal(session.status, 200);
  assert.equal((await session.json()).workspace.id, 'alpha');
  const cookie = session.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly; SameSite=Strict/u);
  assert.ok(!cookie.includes(alice.token));
  const browser = { cookie: cookie.split(';')[0] };
  assert.equal((await request('/api/session', browser)).status, 200);

  assert.deepEqual((await (await request('/api/targets', alice)).json()).map(target => target.id), ['alpha']);
  assert.deepEqual((await (await request('/api/targets', bob)).json()).map(target => target.id), ['beta']);
  const integrations = await (await request('/api/integrations', alice)).json();
  assert.equal(integrations.editable, true);
  assert.doesNotMatch(JSON.stringify(integrations), /test-gateway-token/);
  const readOnly = await (await request('/api/integrations', viewer)).json();
  assert.equal(readOnly.editable, false);
  assert.doesNotMatch(JSON.stringify(readOnly), /SPRINT_FOUNDRY_|test-gateway-token|gateway.example/);
  const save = { action: 'save', item: { type: 'epic', title: 'Alpha work', status: 'ready' } };
  assert.equal((await request('/api/portfolio', { ...browser, body: save })).status, 403);
  assert.equal((await request('/api/portfolio', { ...viewer, body: save })).status, 403);
  assert.equal((await request('/api/portfolio', { ...browser, browserOrigin: origin, body: save })).status, 200);
  assert.deepEqual((await (await request('/api/portfolio', bob)).json()).items, []);

  const submission = { description: 'Alpha release', targetId: 'alpha', intake };
  assert.equal((await request('/api/jobs', { ...viewer, body: submission })).status, 403);
  assert.equal((await request('/api/jobs', { ...bob, body: submission })).status, 400);
  const added = await request('/api/jobs', { ...alice, body: { ...submission, tenant: 'beta', submittedBy: 'bob' } });
  assert.equal(added.status, 202);
  const { id } = await added.json();
  const job = await waitForRelease(request, `/api/jobs/${id}`, viewer);
  assert.equal(job.submittedBy, 'alice');
  assert.equal((await request(`/api/jobs/${id}/lifecycle`, viewer)).status, 200);
  assert.equal(await (await request(job.artifacts[0].url, viewer)).text(), 'Alpha release');
  assert.deepEqual(await (await request('/api/jobs', bob)).json(), []);
  for (const resource of [`/api/jobs/${id}`, `/api/jobs/${id}/lifecycle`, job.artifacts[0].url]) {
    assert.equal((await request(resource, bob)).status, 404);
  }
  assert.equal((await request('/api/session', { ...browser, browserOrigin: origin, body: { action: 'sign-out' } })).status, 200);
  assert.equal((await request('/api/session', browser)).status, 401);
});

test('project membership scopes reads, writes and downloads within and across organizations', async t => {
  const [alpha, beta] = tenants;
  const request = await serveTeams(t, [
    { ...alpha, targets: undefined,
      projects: [{ id: 'public', name: 'Team delivery', targets: alpha.targets }, { id: 'internal', name: 'Internal platform' }],
      members: [...alpha.members.map(member => member.role === 'viewer' ? { ...member, projects: ['public'] } : member),
        { id: 'mixed', role: 'member', tokenEnv: 'SPRINT_FOUNDRY_MEMBER_TOKEN_MIXED',
          projects: [{ id: 'public', role: 'viewer' }, { id: 'internal', role: 'member' }] }] },
    { ...beta, targets: undefined, projects: [{ id: 'public', name: 'Research', targets: beta.targets }],
      members: beta.members.map(member => ({ ...member, projects: ['public'] })) }
  ]);
  const owner = { token: env.SPRINT_FOUNDRY_MEMBER_TOKEN_ALICE };
  const reader = { token: env.SPRINT_FOUNDRY_MEMBER_TOKEN_VIEWER };
  const other = { token: env.SPRINT_FOUNDRY_MEMBER_TOKEN_BOB };
  const mixed = { token: env.SPRINT_FOUNDRY_MEMBER_TOKEN_MIXED };
  assert.deepEqual((await (await request('/api/session', owner)).json()).projects.map(project => project.id), ['public', 'internal']);
  assert.deepEqual((await (await request('/api/session', reader)).json()).projects.map(project => project.id), ['public']);
  assert.equal((await request('/runs?id=existing', owner)).headers.get('location'), '/runs?id=existing&project=public');
  assert.equal((await request('/workspace-path.js', owner)).status, 200);
  assert.equal((await request('/styles.css', owner)).status, 200);
  assert.equal((await request('/signin', owner)).headers.get('location'), '/?project=public');
  assert.equal((await request('/api/jobs', owner)).status, 400);
  assert.equal((await request('/api/jobs?project=internal', reader)).status, 404);
  assert.equal((await request('/api/jobs?project=public&project=internal', owner)).status, 404);
  assert.deepEqual(await (await request('/api/targets?project=internal', owner)).json(), []);
  assert.deepEqual((await (await request('/api/targets?project=public', other)).json()).map(target => target.id), ['beta']);

  const integration = { action: 'save', token: 'internal-gateway-token', target: {
    ...alpha.targets[0], id: 'new-executor', gateway: { url: 'https://internal.example' }
  } };
  const settingsPath = '/api/integrations?project=internal';
  assert.equal((await request(settingsPath, { ...reader, body: integration })).status, 404);
  assert.equal((await request(settingsPath, { ...mixed, body: integration })).status, 403);
  const registered = await request(settingsPath, { ...owner, body: integration });
  assert.equal(registered.status, 200);
  assert.doesNotMatch(await registered.text(), /internal-gateway-token/);
  assert.deepEqual((await (await request('/api/targets?project=internal', owner)).json()).map(target => target.id), ['new-executor']);
  assert.deepEqual((await (await request('/api/targets?project=public', owner)).json()).map(target => target.id), ['alpha']);

  const save = { action: 'save', item: { type: 'epic', title: 'Public project work', status: 'ready' } };
  assert.equal((await request('/api/portfolio?project=public', { ...owner, body: save })).status, 200);
  assert.equal((await request('/api/portfolio?project=public', { ...reader, body: save })).status, 403);
  assert.equal((await request('/api/portfolio?project=public', { ...mixed, body: save })).status, 403);
  assert.deepEqual((await (await request('/api/portfolio?project=internal', owner)).json()).items, []);
  assert.equal((await request('/api/portfolio?project=internal', { ...mixed, body: save })).status, 200);
  assert.deepEqual((await (await request('/api/portfolio?project=public', other)).json()).items, []);

  const submission = { description: 'Release from Alpha', targetId: 'alpha', intake };
  assert.equal((await request('/api/jobs?project=internal', { ...owner, body: submission })).status, 400);
  const added = await request('/api/jobs?project=public', { ...owner, body: { ...submission, project: 'internal' } });
  assert.equal(added.status, 202);
  const { id } = await added.json();
  const lifecycle = `/api/jobs/${id}/lifecycle`;
  const job = await waitForRelease(request, `/api/jobs/${id}?project=public`, reader);
  const download = job.artifacts[0].url;
  assert.equal(download, `/api/jobs/${id}/artifacts/0?project=public`);
  assert.equal(await (await request(download, reader)).text(), 'Release from Alpha');
  assert.equal((await request(`${lifecycle}?project=public`, reader)).status, 200);
  assert.equal((await request(`${lifecycle}?project=internal`, owner)).status, 404);
  assert.equal((await request(download.replace('project=public', 'project=internal'), owner)).status, 404);
  assert.equal((await request(download, other)).status, 404);
  assert.equal((await request(`${lifecycle}?project=public`, other)).status, 404);
});
