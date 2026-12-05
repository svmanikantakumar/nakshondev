import { checkCases, evaluate, validateArtifact, validateBrief } from '../runtime/text.mjs';

export const textProfile = {
  id: 'text-pipeline',
  validateBrief,
  validateArtifact,
  checkCases,
  evaluate,
  key: (_brief, test) => test.input,
  matches: (actual, expected) => actual === expected,
  instructions: {
    developer: 'Return {"steps":["trim","lowercase"]}. Steps run in order. Available steps are trim, lowercase, uppercase, collapse-whitespace, hyphenate (replace each whitespace run with a hyphen), and remove-punctuation (keep letters, numbers, whitespace and hyphens).',
    testDeveloper: 'Return {"cases":[{"input":"Example","expected":"example"}]}. Supply at least two distinct string inputs absent from brief.acceptance and retainedAcceptance. Derive each expected result from the product brief.'
  }
};
