import { checkCases, requireThat } from './decision.mjs';

export function acceptanceKey(brief, test) {
  return JSON.stringify(brief.inputs.map(name => test.input[name]));
}

export function retainAcceptance(brief, previous) {
  const current = new Map();
  const retained = new Map();
  checkCases(brief, previous, 0);
  for (const [cases, destination] of [[brief.acceptance, current], [previous, retained]]) {
    for (const test of cases) {
      const key = acceptanceKey(brief, test);
      const existing = current.get(key) ?? retained.get(key);
      requireThat(!existing || existing.expected === test.expected,
        'Acceptance contract has conflicting outcomes for the same input.');
      if (!existing) destination.set(key, test);
    }
  }
  return [...retained.values()];
}
