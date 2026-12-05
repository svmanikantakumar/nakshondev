import { requireThat } from './contracts.mjs';

const transforms = new Map([
  ['trim', value => value.trim()],
  ['lowercase', value => value.toLowerCase()],
  ['uppercase', value => value.toUpperCase()],
  ['collapse-whitespace', value => value.replace(/\s+/gu, ' ')],
  ['hyphenate', value => value.replace(/\s+/gu, '-')],
  ['remove-punctuation', value => value.replace(/[^\p{L}\p{N}\s-]/gu, '')]
]);

export function checkCases(_brief, cases, minimum) {
  requireThat(Array.isArray(cases) && cases.length >= minimum, 'Too few text cases.');
  for (const test of cases) {
    requireThat(typeof test?.input === 'string' && typeof test.expected === 'string',
      'Text cases require string inputs and expected outputs.');
  }
}

export function validateBrief(brief) {
  requireThat(typeof brief?.name === 'string' && brief.name.trim()
    && typeof brief.goal === 'string' && brief.goal.trim(), 'A project name and goal are required.');
  checkCases(brief, brief.acceptance, 1);
}

export function validateArtifact(_brief, candidate) {
  requireThat(Array.isArray(candidate?.steps) && candidate.steps.length > 0
    && candidate.steps.length <= 12 && candidate.steps.every(step => transforms.has(step)),
  'Text artifacts require one to twelve registered transformation steps.');
}

export function evaluate(_brief, candidate, input) {
  requireThat(typeof input === 'string', 'Text input must be a JSON string.');
  return candidate.steps.reduce((value, step) => transforms.get(step)(value), input);
}
