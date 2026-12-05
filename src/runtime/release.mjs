import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { stageJavascriptDependencies } from './javascript-package.mjs';

const execute = promisify(execFile);
const cliCommand = 'node run.mjs input.json';
const runtimes = {
  'numeric-decision': { 'run.mjs': 'run.mjs', 'decision.mjs': 'decision.mjs' },
  'text-pipeline': { 'run.mjs': 'run-text.mjs', 'text.mjs': 'text.mjs' },
  'javascript-module': { 'run.mjs': 'run-javascript.mjs', 'javascript.mjs': 'javascript.mjs' },
  'local-web-app': {
    'serve.mjs': '../web-app/serve.mjs', 'check.mjs': '../web-app/check.mjs',
    'app.js': '../web-app/app.js', 'styles.css': '../web-app/styles.css',
    'index.html': '../web-app/index.html', 'javascript.mjs': 'javascript.mjs'
  }
};

const save = (directory, name, value) =>
  writeFile(join(directory, name), JSON.stringify(value, null, 2) + '\n');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function createLocalArtifacts(directory, profileId = 'numeric-decision') {
  const runtime = Object.hasOwn(runtimes, profileId) ? runtimes[profileId] : null;
  if (!runtime) throw new Error(`No packaged runtime for profile ${profileId}.`);
  return {
    async initialize(brief) {
      await mkdir(directory);
      await save(directory, 'brief.json', brief);
    },
    checkpoint: snapshot => save(directory, 'evidence.json', snapshot),
    verify: context => verifyPackage({ ...context, directory, runtime, profileId }),
    async promote({ staged, digest }) {
      if (hash(await readFile(join(staged, 'service.json'))) !== digest) {
        throw new Error('Staged service manifest changed after verification.');
      }
      await rename(staged, join(directory, 'release'));
    }
  };
}

async function verifyPackage({ directory, attempt, brief, candidate, checks, acceptance, runtime, profileId }) {
  const staged = resolve(directory, `candidate-${attempt}`);
  await mkdir(staged);
  const isWeb = profileId === 'local-web-app';
  const releaseCommand = isWeb ? 'node serve.mjs' : cliCommand;
  const packagedCandidate = isWeb ? { ...candidate, ...brief.app } : candidate;
  const service = JSON.stringify({ profile: profileId, brief, candidate: packagedCandidate, acceptance }, null, 2) + '\n';
  await writeFile(join(staged, 'service.json'), service);
  const digest = hash(service);
  await save(staged, 'input.json', brief.acceptance[0].input);
  await writeFile(join(staged, 'README.txt'), `Requires Node.js 22 or newer. Run ${releaseCommand}.${
    isWeb ? ' Open the printed local URL in a browser.' : ''
  }\n`);
  for (const [file, source] of Object.entries({
    'service-cli.mjs': 'service-cli.mjs', 'contracts.mjs': 'contracts.mjs', ...runtime
  })) {
    await copyFile(new URL(source, import.meta.url), join(staged, file));
  }
  if (profileId === 'javascript-module' || isWeb) await stageJavascriptDependencies(staged);

  const results = [];
  const scratch = resolve(directory, 'verification-input.json');
  if (isWeb) {
    await writeFile(scratch, JSON.stringify(checks));
    try {
      const { stdout } = await execute(process.execPath, ['check.mjs', scratch], {
        cwd: staged, timeout: 35_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024
      });
      return { handle: { staged, digest }, results: JSON.parse(stdout), releaseCommand, digest };
    } catch (error) {
      return { handle: { staged, digest }, results: checks.map(() => ({ error: error.message })),
        releaseCommand, digest };
    }
  }
  for (const [index, check] of checks.entries()) {
    const inputFile = index === 0 ? 'input.json' : scratch;
    if (index > 0) await writeFile(scratch, JSON.stringify(check.input));
    try {
      const { stdout } = await execute(process.execPath, ['run.mjs', inputFile], {
        cwd: staged, timeout: 10_000, windowsHide: true
      });
      const actual = JSON.parse(stdout).result;
      results.push({ actual });
    } catch (error) {
      results.push({ error: error.message });
    }
  }
  return { handle: { staged, digest }, results, releaseCommand, digest };
}
