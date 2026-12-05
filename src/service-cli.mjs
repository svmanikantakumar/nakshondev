import { readFile } from 'node:fs/promises';

export async function runService(profile) {
  try {
    const { brief, candidate } = JSON.parse(await readFile(new URL('service.json', import.meta.url), 'utf8'));
    profile.validateBrief(brief);
    profile.validateArtifact(brief, candidate);
    const input = JSON.parse(await readFile(process.argv[2], 'utf8'));
    console.log(JSON.stringify({ result: await profile.evaluate(brief, candidate, input) }));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
