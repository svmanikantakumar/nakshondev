import { execFile } from 'node:child_process';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
export const releaseCommand = 'node run.mjs input.json';

export async function verifyPackage({ directory, attempt, brief, candidate, checks }) {
  const staged = resolve(directory, `candidate-${attempt}`);
  await mkdir(staged);
  await writeFile(join(staged, 'service.json'), JSON.stringify({ brief, candidate }, null, 2) + '\n');
  await writeFile(join(staged, 'input.json'), JSON.stringify(brief.acceptance[0].input, null, 2) + '\n');
  await writeFile(join(staged, 'README.txt'), `Requires Node.js 22 or newer. Run ${releaseCommand}.\n`);
  for (const file of ['decision.mjs', 'run.mjs']) {
    await copyFile(new URL(file, import.meta.url), join(staged, file));
  }

  const verification = [];
  const scratch = resolve(directory, 'verification-input.json');
  for (const [index, check] of checks.entries()) {
    const inputFile = index === 0 ? 'input.json' : scratch;
    if (index > 0) await writeFile(scratch, JSON.stringify(check.input));
    const entry = { suite: check.suite, input: check.input, expected: check.expected };
    try {
      const { stdout } = await execute(process.execPath, ['run.mjs', inputFile], {
        cwd: staged, timeout: 10_000, windowsHide: true
      });
      const actual = JSON.parse(stdout).result;
      verification.push({ ...entry, actual, passed: actual === check.expected });
    } catch (error) {
      verification.push({ ...entry, passed: false, error: error.message });
    }
  }
  return { staged, verification };
}
