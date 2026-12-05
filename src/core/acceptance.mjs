import { requireThat } from '../runtime/contracts.mjs';

export function retainAcceptance(profile, brief, previous) {
  const current = new Map();
  const retained = new Map();
  profile.checkCases(brief, previous, 0);
  for (const [cases, destination] of [[brief.acceptance, current], [previous, retained]]) {
    for (const test of cases) {
      const key = profile.key(brief, test);
      const existing = current.get(key) ?? retained.get(key);
      requireThat(!existing || profile.matches(existing.expected, test.expected),
        'Acceptance contract has conflicting outcomes for the same input.');
      if (!existing) destination.set(key, test);
    }
  }
  return [...retained.values()];
}
