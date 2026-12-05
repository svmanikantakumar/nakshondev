import { readFile } from 'node:fs/promises';
import { evaluate, validateArtifact, validateBrief } from './decision.mjs';

try {
  const { brief, candidate } = JSON.parse(await readFile(new URL('service.json', import.meta.url), 'utf8'));
  validateBrief(brief);
  validateArtifact(brief, candidate);
  const input = JSON.parse(await readFile(process.argv[2], 'utf8'));
  console.log(JSON.stringify({ result: evaluate(brief, candidate, input) }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
