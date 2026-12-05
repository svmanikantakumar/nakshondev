import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';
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

async function readJob(request, maxWorkers) {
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
  const description = typeof body?.description === 'string' ? body.description.trim() : '';
  const workers = body?.workers ?? Math.min(4, maxWorkers);
  if (!description || description.length > 12_000) {
    return { error: 'Enter a task description of up to 12,000 characters.', status: 400 };
  }
  if (!Number.isSafeInteger(workers) || workers < 1 || workers > maxWorkers) {
    return { error: `Choose between 1 and ${maxWorkers} workers.`, status: 400 };
  }
  return { description, workers };
}

async function serveAsset(response, pathname, method) {
  const filename = pathname === '/' ? 'index.html' : pathname.slice(1);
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
  runsRoot, runJob, parallelJobs = 1, maxWorkers = 6, mode = 'codex', sampleDescription
}) {
  if (typeof runJob !== 'function' || typeof runsRoot !== 'string' || !runsRoot.trim()
    || !Number.isSafeInteger(parallelJobs) || parallelJobs < 1
    || !Number.isSafeInteger(maxWorkers) || maxWorkers < 1) {
    throw new Error('Job server needs a runner, a storage directory, and positive worker limits.');
  }
  const store = await createJobStore({ runsRoot, runJob, parallelJobs });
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
      if (pathname === '/api/jobs') {
        if (method === 'GET') return json(response, 200, store.list());
        if (method === 'POST') {
          const origin = request.headers.origin;
          if (origin && origin !== `http://${host}`) {
            return json(response, 403, { error: 'Submit from the local workspace.' });
          }
          const job = await readJob(request, maxWorkers);
          if (job.error) return json(response, job.status, { error: job.error });
          return json(response, 202, await store.add(job.description, job.workers));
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
