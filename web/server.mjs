import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { validateIntake } from '../src/core/intake.mjs';
import { deliveryLifecycle } from '../src/delivery/delivery-lifecycle.mjs';
import { createJobStore } from './jobs.mjs';

const publicRoot = new URL('./public/', import.meta.url);
const contentTypes = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'], ['.mjs', 'text/javascript; charset=utf-8'],
  ['.ico', 'image/x-icon'], ['.png', 'image/png'], ['.svg', 'image/svg+xml']
]);
const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/iu;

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
  if (intake.hosting === 'cloud') {
    if (target?.deployment?.provider !== intake.provider
      || target?.deployment?.environment !== intake.environment) {
      return { error: 'Choose a delivery target that matches the confirmed cloud provider and environment.', status: 400 };
    }
  } else if (target?.deployment) {
    return { error: 'Standalone hosting requires a delivery target without a cloud deployment.', status: 400 };
  }
  if (['enterprise', 'unlimited'].includes(intake.scale) && !target) {
    return { error: 'Choose a repository delivery target for the confirmed scale.', status: 400 };
  }
  if (intake.testing && intake.testing !== 'native' && !target) {
    return { error: 'Choose a repository delivery target for the external testing platform.', status: 400 };
  }
  return { description, workers, intake, targetId, targetVersion: target?.version };
}

async function serveAsset(response, pathname, method) {
  const pages = { '/': 'index.html', '/runs': 'runs.html', '/integrations': 'integrations.html',
    '/portfolio': 'portfolio.html', '/lifecycle': 'lifecycle.html' };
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
  runsRoot, runJob, parallelJobs = 1, maxWorkers = 6, mode = 'codex', sampleDescription, targets = [], settings, portfolio, ideBridges
}) {
  if (typeof runJob !== 'function' || typeof runsRoot !== 'string' || !runsRoot.trim()
    || !Number.isSafeInteger(parallelJobs) || parallelJobs < 1
    || !Number.isSafeInteger(maxWorkers) || maxWorkers < 1) {
    throw new Error('Job server needs a runner, a storage directory, and positive worker limits.');
  }
  const store = await createJobStore({ runsRoot, runJob, parallelJobs });
  const available = () => settings
    ? settings.list().filter(target => target.credentialReady).map(({ id, label, repository, deployment }) =>
      ({ id, label, repository, deployment }))
    : targets;
  const findTarget = id => {
    if (!settings) return targets.find(target => target.id === id);
    const target = settings.targets.get(id);
    return target?.token ? { ...target.details, version: target.version } : undefined;
  };
  return createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

    try {
      const host = request.headers.host ?? '';
      if (!loopbackHost.test(host)) return json(response, 403, { error: 'Connect to the local job server.' });
      const { method } = request;
      const { pathname } = new URL(request.url, `http://${host}`);
      if (pathname === '/api/config' && method === 'GET') {
        return json(response, 200, { mode, maxWorkers, defaultWorkers: Math.min(4, maxWorkers), sampleDescription });
      }
      if (pathname === '/api/targets' && method === 'GET') return json(response, 200, available());
      if (pathname === '/api/delivery-stages' && method === 'GET') return json(response, 200, deliveryLifecycle);
      if (pathname === '/api/ide-bridges' && method === 'GET') {
        return json(response, 200, await ideBridges?.list(`http://${host}`) ?? []);
      }
      if (ideBridges && pathname === '/api/ide-bridges' && method === 'POST') {
        const origin = `http://${host}`;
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
        return json(response, 200, portfolio?.list() ?? { items: [], azureDevOps: false });
      }
      if (portfolio && pathname === '/api/portfolio' && method === 'POST') {
        if (request.headers.origin !== `http://${host}`) {
          return json(response, 403, { error: 'Update the portfolio from the local workspace.' });
        }
        const input = await readJson(request);
        if (input.error) return json(response, input.status, { error: input.error });
        try {
          const { action, item, id } = input.body;
          if (action === 'save') return json(response, 200, await portfolio.save(item));
          if (action === 'publish') return json(response, 200, await portfolio.publish(id));
          return json(response, 400, { error: 'Choose a supported portfolio action.' });
        } catch (error) {
          return json(response, 400, { error: error.code ? 'Could not update the portfolio.' : error.message });
        }
      }
      if (pathname === '/api/integrations' && method === 'GET') {
        return json(response, 200, { editable: Boolean(settings), targets: settings?.list() ?? [] });
      }
      if (settings && pathname === '/api/integrations' && method === 'POST') {
        if (request.headers.origin !== `http://${host}`) {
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
            : await settings.save(input.body.target);
          return json(response, 200, target);
        } catch (error) {
          return json(response, 400, { error: error.code ? 'Could not save the integration settings.' : error.message });
        }
      }
      if (pathname === '/api/jobs') {
        if (method === 'GET') return json(response, 200, store.list());
        if (method === 'POST') {
          const origin = request.headers.origin;
          if (origin && origin !== `http://${host}`) {
            return json(response, 403, { error: 'Submit from the local workspace.' });
          }
          const job = await readJob(request, maxWorkers, findTarget);
          if (job.error) return json(response, job.status, { error: job.error });
          return json(response, 202, await store.add(job));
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
