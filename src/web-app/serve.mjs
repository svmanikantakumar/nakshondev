import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate } from './javascript.mjs';

const hostPattern = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/iu;
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const tokenPattern = /^[a-z][a-z0-9_-]{0,63}$/iu;
const stateLimit = 65_536;
const requestLimit = 98_304;
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']]
]);

class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function cloneState(value) {
  const encoded = JSON.stringify(value);
  if (encoded === undefined || Buffer.byteLength(encoded) > stateLimit) {
    throw new AppError(400, 'App state must be JSON and within 64 KiB.');
  }
  return JSON.parse(encoded);
}

function declaredUi(candidate) {
  const { ui } = candidate;
  if (typeof ui?.title !== 'string' || typeof ui.description !== 'string'
    || !Array.isArray(ui.fields) || !Array.isArray(ui.actions) || ui.actions.length === 0) {
    throw new Error('The app release does not declare a valid interface.');
  }
  const fields = new Map();
  for (const field of ui.fields) {
    if (typeof field?.name !== 'string' || !tokenPattern.test(field.name)
      || typeof field.label !== 'string' || !['text', 'number'].includes(field.type)
      || fields.has(field.name)) {
      throw new Error('The app release declares an invalid field.');
    }
    fields.set(field.name, field.type);
  }
  const actions = new Set();
  for (const action of ui.actions) {
    if (typeof action?.id !== 'string' || !tokenPattern.test(action.id)
      || typeof action.label !== 'string' || actions.has(action.id)) {
      throw new Error('The app release declares an invalid action.');
    }
    actions.add(action.id);
  }
  return { ui, fields, actions };
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    throw new AppError(415, 'Send application/json.');
  }
  if (Number(request.headers['content-length']) > requestLimit) {
    throw new AppError(413, 'The action request is too large.');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes <= requestLimit) chunks.push(chunk);
  }
  if (bytes > requestLimit) throw new AppError(413, 'The action request is too large.');
  try {
    const value = JSON.parse(Buffer.concat(chunks));
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new AppError(400, 'Send a valid JSON object.');
  }
}

function actionInput(body, actions, fields) {
  if (!actions.has(body.action)) throw new AppError(400, 'Choose a declared action.');
  const inputs = body.fields;
  if (inputs === null || typeof inputs !== 'object' || Array.isArray(inputs)
    || Object.keys(inputs).length !== fields.size) {
    throw new AppError(400, 'Provide the declared action fields.');
  }
  for (const [name, type] of fields) {
    const value = inputs[name];
    const valid = type === 'text' ? typeof value === 'string' && value.length <= 4_096
      : value === null || Number.isFinite(value);
    if (!Object.hasOwn(inputs, name) || !valid) {
      throw new AppError(400, `Invalid value for field ${name}.`);
    }
  }
  return { action: body.action, fields: inputs };
}

function checkedOutput(value) {
  if (typeof value?.message !== 'string' || value.message.length > 4_096
    || !Array.isArray(value.items) || value.items.length > 100
    || !value.items.every(item => typeof item === 'string' && item.length <= 1_024)) {
    throw new AppError(422, 'The action did not return a valid result.');
  }
  try {
    return { state: cloneState(value.state), message: value.message, items: [...value.items] };
  } catch {
    throw new AppError(422, 'The action produced invalid or oversized state.');
  }
}

export function createAppServer({ brief, candidate }) {
  const { ui, fields, actions } = declaredUi(candidate);
  let state = cloneState(candidate.initialState);
  let output;
  let pending = Promise.resolve();

  async function perform(input) {
    try {
      return checkedOutput(await evaluate(brief, candidate, input));
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(422, 'The action could not complete.');
    }
  }

  function mutate(input) {
    const next = pending.then(async () => {
      const result = await perform({ ...input, state: cloneState(state) });
      state = result.state;
      output = result;
      return result;
    });
    pending = next.catch(() => {});
    return next;
  }

  return createServer({ requestTimeout: 15_000 }, async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const host = request.headers.host ?? '';
      if (!hostPattern.test(host) || !loopback.has(request.socket.remoteAddress)) {
        throw new AppError(403, 'Open the application on this machine.');
      }
      const origin = `http://${host}`;
      const url = new URL(request.url, origin);
      if (url.origin !== origin.toLowerCase()) throw new AppError(400, 'Invalid request URL.');
      const { pathname } = url;
      const { method } = request;
      if (pathname === '/api/app' && method === 'GET') return json(response, 200, { ui, state, output });
      if ((pathname === '/api/actions' || pathname === '/api/check') && method === 'POST') {
        if (request.headers.origin && request.headers.origin !== origin) {
          throw new AppError(403, 'Submit actions from the local application.');
        }
        const body = await readJson(request);
        const input = actionInput(body, actions, fields);
        const result = pathname === '/api/check'
          ? await perform({ ...input, state: cloneState(body.state) })
          : await mutate(input);
        return json(response, 200, pathname === '/api/actions' ? { state: result.state, output: result } : result);
      }
      const asset = assets.get(pathname);
      if (asset && (method === 'GET' || method === 'HEAD')) {
        const [filename, type] = asset;
        const contents = await readFile(new URL(filename, import.meta.url));
        response.writeHead(200, { 'Content-Type': type, 'Content-Length': contents.length });
        return response.end(method === 'HEAD' ? undefined : contents);
      }
      return json(response, 404, { error: 'Page not found.' });
    } catch (error) {
      if (response.headersSent) return response.destroy();
      if (error instanceof AppError) return json(response, error.status, { error: error.message });
      return json(response, 500, { error: 'The application could not serve this request.' });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const service = JSON.parse(await readFile(new URL('service.json', import.meta.url), 'utf8'));
    const port = Number(process.env.PORT ?? 0);
    if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error('PORT must be between 0 and 65535.');
    const server = createAppServer(service);
    server.on('error', error => {
      console.error(error.message);
      process.exitCode = 1;
    });
    server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}`));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
