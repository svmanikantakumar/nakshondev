import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { unsupportedLocalTechnology, validateIntake } from '../src/core/intake.mjs';
import { deliveryLifecycle } from '../src/delivery/delivery-lifecycle.mjs';
import { lifecycleView } from '../src/delivery/lifecycle-view.mjs';
import { createWorkerPool } from '../src/delivery/worker-pool.mjs';
import { createJobStore } from './jobs.mjs';
import { projectKey, resolveProject } from './team-projects.mjs';
import { targetFit } from '../src/core/technology-capabilities.mjs';
import { createTechnologyChecks, deliveryOptions } from './technology-setup.mjs';

const publicRoot = new URL('./public/', import.meta.url);
const contentTypes = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'], ['.mjs', 'text/javascript; charset=utf-8'],
  ['.ico', 'image/x-icon'], ['.png', 'image/png'], ['.svg', 'image/svg+xml']
]);
const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/iu;
const pages = { '/': 'index.html', '/runs': 'runs.html', '/integrations': 'integrations.html',
  '/portfolio': 'portfolio.html', '/lifecycle': 'lifecycle.html', '/signin': 'signin.html' };

function json(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return { error: 'Send the task as application/json.', status: 415 };
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes <= 32_768) chunks.push(chunk);
  }
  if (bytes > 32_768) return { error: 'Task request is too large.', status: 413 };
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks));
  } catch {
    return { error: 'Task request is not valid JSON.', status: 400 };
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Send a JSON object.', status: 400 };
  return { body };
}

async function readJob(request, maxWorkers, findTarget) {
  const input = await readJson(request);
  if (input.error) return input;
  const { body } = input;
  const description = typeof body?.description === 'string' ? body.description.trim() : '';
  const workers = body?.workers ?? Math.min(4, maxWorkers);
  if (!description || description.length > 12_000) {
    return { error: 'Enter a task description of up to 12,000 characters.', status: 400 };
  }
  if (!Number.isSafeInteger(workers) || workers < 1 || workers > maxWorkers) {
    return { error: `Choose between 1 and ${maxWorkers} workers.`, status: 400 };
  }
  const targetId = body?.targetId;
  const target = targetId === undefined ? undefined : findTarget(targetId);
  if (targetId !== undefined && !target) {
    return { error: 'Choose a configured delivery target.', status: 400 };
  }
  let intake;
  try {
    intake = validateIntake(body.intake);
  } catch (error) {
    return { error: error.message, status: 400 };
  }
  const mismatch = targetFit(intake, target);
  if (mismatch) return { error: mismatch, status: 400 };
  if (['enterprise', 'unlimited'].includes(intake.scale) && !target) {
    return { error: 'Choose a repository delivery target for the confirmed scale.', status: 400 };
  }
  if (intake.testing && intake.testing !== 'native' && !target) {
    return { error: 'Choose a repository delivery target for the external testing platform.', status: 400 };
  }
  const unsupported = !target && unsupportedLocalTechnology(intake);
  if (unsupported) return { error: unsupported, status: 400 };
  return { description, workers, intake, targetId, targetVersion: target?.version };
}

async function serveAsset(response, pathname, method) {
  const filename = Object.hasOwn(pages, pathname) ? pages[pathname] : pathname.slice(1);
  const type = contentTypes.get(extname(filename));
  if (!type || !/^[a-z0-9][a-z0-9._-]*$/iu.test(filename)) return false;
  let content;
  try {
    content = await readFile(new URL(filename, publicRoot));
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  response.writeHead(200, { 'Content-Type': type, 'Content-Length': content.length });
  response.end(method === 'HEAD' ? undefined : content);
  return true;
}

export async function createJobServer({
  runsRoot, runJob, parallelJobs = 1, maxWorkers = 6, mode = 'codex', sampleDescription,
  targets = [], settings, portfolio, ideBridges, team, technologyChecks = createTechnologyChecks()
}) {
  if (!Number.isSafeInteger(parallelJobs) || parallelJobs < 1
    || !Number.isSafeInteger(maxWorkers) || maxWorkers < 1) {
    throw new Error('Job server needs a runner, a storage directory, and positive worker limits.');
  }
  const definitions = team?.workspaces ?? new Map([['', { runsRoot, runJob, targets, settings, portfolio, ideBridges }]]);
  const workspaces = new Map();
  const schedule = createWorkerPool(parallelJobs);
  for (const [id, workspace] of definitions) {
    if (typeof workspace.runJob !== 'function' || typeof workspace.runsRoot !== 'string' || !workspace.runsRoot.trim()) {
      throw new Error('A workspace needs a runner and storage directory.');
    }
    const store = await createJobStore({ runsRoot: workspace.runsRoot, runJob: workspace.runJob,
      parallelJobs, schedule, projectId: workspace.projectId });
    workspaces.set(id, { ...workspace, store });
  }
  return createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

    try {
      const host = request.headers.host ?? '';
      if (team ? host !== team.auth.host : !loopbackHost.test(host)) {
        return json(response, 403, { error: 'Connect using the configured workspace origin.' });
      }
      const { method } = request;
      const origin = team?.auth.origin ?? `http://${host}`;
      const url = new URL(request.url, origin);
      const { pathname } = url;
      const extension = extname(pathname);
      if ((method === 'GET' || method === 'HEAD') && contentTypes.has(extension)
        && extension !== '.html' && await serveAsset(response, pathname, method)) return;
      const teamRoute = await resolveWorkspaceAccess({ team, origin, url, method, request, response });
      if (teamRoute.handled) return;
      const member = teamRoute.member;
      const scope = workspaces.get(projectKey(member?.workspace.id ?? '', teamRoute.project?.id));
      if (!scope) return json(response, 403, { error: 'Workspace access is unavailable.' });
      const { store, settings, portfolio, ideBridges } = scope;
      const targets = scope.targets ?? [];
      const catalog = settings ? settings.list() : targets;
      const available = catalog.filter(target => target.credentialReady !== false);
      const canEditIntegrations = Boolean(settings && (!member || member.role === 'owner'));
      const findTarget = id => {
        if (!settings) return targets.find(target => target.id === id);
        const target = settings.targets.get(id);
        return target?.token ? { ...target.details, version: target.version } : undefined;
      };
      if (pathname === '/api/config' && method === 'GET') {
        return json(response, 200, { mode, maxWorkers, defaultWorkers: Math.min(4, maxWorkers), sampleDescription,
          repositoryRequired: Boolean(team && mode !== 'fixture') });
      }
      if (pathname === '/api/targets' && method === 'GET') {
        return json(response, 200, available.map(({ id, label, repository, deployment, capabilities }) => ({
          id, label, repository, deployment, capabilities
        })));
      }
      if (pathname === '/api/delivery-options' && method === 'POST') {
        if (request.headers.origin && request.headers.origin !== origin) {
          return json(response, 403, { error: 'Review setup from the local workspace.' });
        }
        const input = await readJson(request);
        if (input.error) return json(response, input.status, { error: input.error });
        let intake;
        try { intake = validateIntake({ ...input.body.intake, confirmed: true }); }
        catch (error) { return json(response, 400, { error: error.message }); }
        const options = deliveryOptions(intake, catalog, Boolean(team && mode !== 'fixture'));
        const selected = options.targets.find(target => target.id === input.body.targetId);
        const checkTarget = settings?.test ?? scope.checkTarget;
        const hostChecks = technologyChecks(intake, input.body.refresh === true);
        if (selected?.ready && checkTarget) {
          try {
            await checkTarget(selected.id);
            selected.connected = true;
          } catch (error) {
            selected.ready = false;
            selected.reason = error.code ? 'Could not check the gateway connection.' : error.message;
          }
        }
        return json(response, 200, { ...options, checks: await hostChecks });
      }
      if (pathname === '/api/delivery-stages' && method === 'GET') return json(response, 200, deliveryLifecycle);
      const lifecycle = pathname.match(/^\/api\/jobs\/([\da-f-]+)\/lifecycle$/u);
      if (lifecycle && method === 'GET') {
        const job = store.get(lifecycle[1]);
        return job ? json(response, 200, lifecycleView(job, mode)) : json(response, 404, { error: 'Task not found.' });
      }
      if (pathname === '/api/ide-bridges' && method === 'GET') {
        return json(response, 200, await ideBridges?.list(origin) ?? []);
      }
      if (ideBridges && pathname === '/api/ide-bridges' && method === 'POST') {
        if (request.headers.origin !== origin) {
          return json(response, 403, { error: 'Connect editors from the local workspace.' });
        }
        const input = await readJson(request);
        if (input.error) return json(response, input.status, { error: input.error });
        try {
          return json(response, 200, await ideBridges.provision(input.body.id, origin));
        } catch (error) {
          return json(response, 400, { error: error.code
            ? 'The editor configuration could not be saved. Use Copy config to continue manually.' : error.message });
        }
      }
      if (pathname === '/api/portfolio' && method === 'GET') {
        const data = portfolio?.list() ?? { items: [], azureDevOps: false };
        return json(response, 200, member ? { ...data, canEdit: member.role !== 'viewer', canPublish: member.role === 'owner' } : data);
      }
      if (portfolio && pathname === '/api/portfolio' && method === 'POST') {
        if (!canWrite(request, origin, teamRoute)) {
          return json(response, 403, { error: 'Update the portfolio from the local workspace.' });
        }
        const input = await readJson(request);
        if (input.error) return json(response, input.status, { error: input.error });
        try {
          const { action, item, id } = input.body;
          if (action === 'save') return json(response, 200, await portfolio.save(item));
          if (action === 'publish') {
            if (member && member.role !== 'owner') return json(response, 403, { error: 'Only workspace owners can publish items to Azure DevOps.' });
            return json(response, 200, await portfolio.publish(id));
          }
          return json(response, 400, { error: 'Choose a supported portfolio action.' });
        } catch (error) {
          return json(response, 400, { error: error.code ? 'Could not update the portfolio.' : error.message });
        }
      }
      if (pathname === '/api/integrations' && method === 'GET') {
        return json(response, 200, { editable: canEditIntegrations, targets: canEditIntegrations ? catalog : catalog.map(target => ({
          id: target.id, label: target.label, repository: target.repository, deployment: target.deployment,
          capabilities: target.capabilities, credentialReady: target.credentialReady !== false
        })) });
      }
      if (settings && pathname === '/api/integrations' && method === 'POST') {
        if (!canEditIntegrations) return json(response, 403, { error: 'Only project owners can manage gateways.' });
        if (!canWrite(request, origin, teamRoute)) {
          return json(response, 403, { error: 'Save settings from the local workspace.' });
        }
        const input = await readJson(request);
        if (input.error) return json(response, input.status, { error: input.error });
        if (!['save', 'test'].includes(input.body.action)) {
          return json(response, 400, { error: 'Choose a supported integration action.' });
        }
        try {
          const target = input.body.action === 'test'
            ? await settings.test(input.body.id)
            : await settings.save(input.body.target, input.body.token);
          return json(response, 200, target);
        } catch (error) {
          return json(response, 400, { error: error.code ? 'Could not save the integration settings.' : error.message });
        }
      }
      if (pathname === '/api/jobs') {
        if (method === 'GET') return json(response, 200, store.list());
        if (method === 'POST') {
          if (team ? !canWrite(request, origin, teamRoute) : (request.headers.origin && request.headers.origin !== origin)) {
            return json(response, 403, { error: 'Submit from the local workspace.' });
          }
          const job = await readJob(request, maxWorkers, findTarget);
          if (job.error) return json(response, job.status, { error: job.error });
          if (team && mode !== 'fixture' && !job.targetId) {
            return json(response, 400, { error: 'Choose a repository target with an executor for this team workspace.' });
          }
          return json(response, 202, await store.add({ ...job, submittedBy: member?.id }));
        }
        response.setHeader('Allow', 'GET, POST');
        return json(response, 405, { error: 'Method not supported.' });
      }
      const match = pathname.match(/^\/api\/jobs\/([\da-f-]+)(?:\/artifacts\/(\d+))?$/u);
      if (match && (method === 'GET' || method === 'HEAD')) {
        const [, id, index] = match;
        if (index === undefined) {
          const job = store.get(id);
          return job ? json(response, 200, job) : json(response, 404, { error: 'Task not found.' });
        }
        const artifact = await store.artifact(id, Number(index));
        if (!artifact) return json(response, 404, { error: 'Download not found.' });
        const name = encodeURIComponent(artifact.name).replace(/['()*]/gu, character =>
          '%' + character.charCodeAt(0).toString(16));
        response.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': artifact.size,
          'Content-Disposition': `attachment; filename*=UTF-8''${name}`
        });
        if (method === 'HEAD') return response.end();
        await pipeline(createReadStream(artifact.location), response);
        return;
      }
      if ((method === 'GET' || method === 'HEAD') && await serveAsset(response, pathname, method)) return;
      return json(response, 404, { error: 'Page not found.' });
    } catch {
      if (!response.headersSent) json(response, 500, { error: 'The local job server could not complete the request.' });
      else response.destroy();
    }
  });
}

function canWrite(request, origin, { member }) {
  return member?.role !== 'viewer' && (request.headers.origin === origin
    || Boolean(member && request.headers.authorization && !request.headers.origin));
}

async function resolveWorkspaceAccess({ team, origin, url, method, request, response }) {
  const { pathname, searchParams } = url;
  if (!team) {
    if (pathname !== '/api/session') return {};
    json(response, 200, { mode: 'personal' });
    return { handled: true };
  }
  const { auth } = team;
  if (pathname === '/api/session' && method === 'POST') {
    if (request.headers.origin !== origin) {
      json(response, 403, { error: 'Sign in from the workspace origin.' });
      return { handled: true };
    }
    const input = await readJson(request);
    if (input.error) json(response, input.status, { error: input.error });
    else if (input.body.action === 'sign-out') {
      response.setHeader('Set-Cookie', auth.signOut(request));
      json(response, 200, { signedOut: true });
    } else {
      const session = input.body.action === 'sign-in' ? auth.signIn(request, input.body.key) : undefined;
      if (!session) json(response, 401, { error: 'The access key is invalid.' });
      else {
        response.setHeader('Set-Cookie', session.cookie);
        json(response, 200, { mode: 'team', ...session.member });
      }
    }
    return { handled: true };
  }
  const member = auth.authenticate(request);
  if (member) return scopeTeamRequest(member, { pathname, searchParams, method, response });
  if ((method === 'GET' || method === 'HEAD') && !pathname.startsWith('/api/')) {
    if (Object.hasOwn(pages, pathname) && pathname !== '/signin') {
      response.writeHead(302, { Location: '/signin' });
      response.end();
    } else if (!await serveAsset(response, pathname, method)) json(response, 404, { error: 'Page not found.' });
  } else json(response, 401, { error: 'Sign in to access the workspace.' });
  return { handled: true };
}

function scopeTeamRequest(member, { pathname, searchParams, method, response }) {
  const { project, defaultProject, unavailable } = resolveProject(member, searchParams);
  if (unavailable) json(response, 404, { error: 'Project not found.' });
  else if (pathname === '/api/session' && method === 'GET') {
    const selected = project ?? defaultProject;
    json(response, 200, { mode: 'team', ...member, role: selected?.role ?? member.role, project: selected });
  } else if (defaultProject && pathname.startsWith('/api/')) {
    json(response, 400, { error: 'Choose an explicit project for workspace API requests.' });
  } else if (defaultProject && Object.hasOwn(pages, pathname)) {
    searchParams.set('project', defaultProject.id);
    response.writeHead(302, { Location: `${pathname === '/signin' ? '/' : pathname}?${searchParams}` });
    response.end();
  } else return { member: project ? { ...member, role: project.role } : member, project };
  return { handled: true };
}
