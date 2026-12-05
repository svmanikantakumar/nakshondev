import { execFile } from 'node:child_process';
import { copyFile, mkdir, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const releaseCommand = 'node run.mjs input.json';
const runtimes = {
  'numeric-decision': { 'run.mjs': 'run.mjs', 'decision.mjs': 'decision.mjs' },
  'text-pipeline': { 'run.mjs': 'run-text.mjs', 'text.mjs': 'text.mjs' }
};

const save = (directory, name, value) =>
  writeFile(join(directory, name), JSON.stringify(value, null, 2) + '\n');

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
    promote: handle => rename(handle, join(directory, 'release'))
  };
}

async function verifyPackage({ directory, attempt, brief, candidate, checks, acceptance, runtime, profileId }) {
  const staged = resolve(directory, `candidate-${attempt}`);
  await mkdir(staged);
  await save(staged, 'service.json', { profile: profileId, brief, candidate, acceptance });
  await save(staged, 'input.json', brief.acceptance[0].input);
  await writeFile(join(staged, 'README.txt'), `Requires Node.js 22 or newer. Run ${releaseCommand}.\n`);
  for (const [file, source] of Object.entries({
    'service-cli.mjs': 'service-cli.mjs', 'contracts.mjs': 'contracts.mjs', ...runtime
  })) {
    await copyFile(new URL(source, import.meta.url), join(staged, file));
  }

  const results = [];
  const scratch = resolve(directory, 'verification-input.json');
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
  return { handle: staged, results, releaseCommand };
}
