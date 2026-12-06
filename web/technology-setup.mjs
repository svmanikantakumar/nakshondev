import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { normalizeTechnology, targetFit, technologyLayers } from '../src/core/technology-capabilities.mjs';
import { unsupportedLocalTechnology } from '../src/core/intake.mjs';

const execute = promisify(execFile);
const requests = {
  dotnet: ['dotnet', ['--list-sdks']], desktop: ['dotnet', ['--list-runtimes']],
  python: ['python', ['--version']], java: ['javac', ['-version']], go: ['go', ['version']],
  rust: ['rustc', ['--version']]
};
const setupLinks = {
  dotnet: 'https://dotnet.microsoft.com/download', desktop: 'https://dotnet.microsoft.com/download',
  python: 'https://www.python.org/downloads/', java: 'https://adoptium.net/', go: 'https://go.dev/dl/',
  rust: 'https://www.rust-lang.org/tools/install'
};
const versions = text => [...new Set([...text.matchAll(/\b\d+\.\d+(?:\.\d+)?\b/gu)].map(match => match[0]))];

async function runProbe(command, args) {
  const { stdout, stderr } = await execute(command, args, { timeout: 4000, windowsHide: true, maxBuffer: 64_000 });
  return `${stdout}\n${stderr}`;
}

export function createTechnologyChecks({ platform = process.platform, run = runProbe, now = Date.now } = {}) {
  const cache = new Map();
  function check(id, title, selectVersions, refresh) {
    const previous = cache.get(id);
    if (previous && (previous.pending || (!refresh && now() - previous.startedAt < 30_000))) return previous.result;
    const entry = { pending: true, startedAt: now() };
    const [command, args] = requests[id];
    entry.result = Promise.resolve().then(() => run(command, args)).then(output => {
      const installed = selectVersions(output);
      return installed.length ? { id, title, status: 'detected', detail: installed.join(', ') }
        : { id, title, status: 'missing', setupUrl: setupLinks[id] };
    }).catch(error => ({ id, title, status: error.code === 'ENOENT' ? 'missing' : 'unverified', setupUrl: setupLinks[id] }))
      .finally(() => { entry.pending = false; });
    cache.set(id, entry);
    return entry.result;
  }

  return async function technologyChecks(intake, refresh) {
    const layers = technologyLayers.map(layer => normalizeTechnology(intake[layer]));
    const checks = [];
    if (layers.includes('windows forms')) {
      checks.push({ id: 'windows', title: 'Windows host', status: platform === 'win32' ? 'detected' : 'missing' });
      if (platform === 'win32') checks.push(check('desktop', '.NET Windows Desktop runtime',
        output => output.split(/\r?\n/u).flatMap(line => /^Microsoft\.WindowsDesktop\.App (\d+\.\d+\.\d+)\s/u.exec(line)?.[1] ?? []), refresh));
    }
    if (layers.includes('windows forms') || layers.some(layer => /^(?:c#|f#|\.net|asp\.net)(?:\s|$)/u.test(layer))) {
      checks.push(check('dotnet', '.NET SDK', output => output.split(/\r?\n/u)
        .flatMap(line => /^(\d+\.\d+\.\d+)\s/u.exec(line)?.[1] ?? []), refresh));
    }
    for (const [id, title, pattern] of [
      ['python', 'Python', /^python(?:\s|$)/u], ['java', 'Java JDK', /^(?:java|jdk)(?:\s|$)/u],
      ['go', 'Go toolchain', /^go(?:\s|$)/u], ['rust', 'Rust compiler', /^rust(?:\s|$)/u]
    ]) {
      if (layers.some(layer => pattern.test(layer))) checks.push(check(id, title, versions, refresh));
    }
    if (layers.some(layer => /^(?:node(?:\.js|js)?|javascript)$/u.test(layer))) {
      checks.push({ id: 'node', title: 'Node.js', status: 'detected', detail: process.versions.node });
    }
    return Promise.all(checks);
  };
}

export function deliveryOptions(intake, targets, repositoryRequired = false) {
  const policy = repositoryRequired ? 'This workspace uses repository delivery for live runs.'
    : intake.hosting === 'cloud' ? 'Cloud delivery requires a matching environment.'
    : ['enterprise', 'unlimited'].includes(intake.scale) ? 'This scale requires a repository delivery target.'
    : intake.testing && intake.testing !== 'native' ? 'The selected testing platform requires a repository delivery target.'
    : undefined;
  const localReason = policy ?? unsupportedLocalTechnology(intake);
  return { local: { ready: !localReason, reason: localReason }, targets: targets.map(target => {
    const reason = targetFit(intake, target);
    return { id: target.id, label: target.label, ready: !reason && target.credentialReady !== false,
      capabilitiesDeclared: Boolean(target.capabilities), reason: reason ?? (target.credentialReady === false ? 'Configure the gateway credential first.' : undefined) };
  }) };
}
