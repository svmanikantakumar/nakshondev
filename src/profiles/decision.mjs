import { checkCases, evaluate, validateArtifact, validateBrief } from '../runtime/decision.mjs';

export const decisionProfile = {
  id: 'numeric-decision',
  validateBrief,
  validateArtifact,
  checkCases,
  evaluate,
  key: (brief, test) => JSON.stringify(brief.inputs.map(name => test.input[name])),
  matches: (actual, expected) => actual === expected,
  instructions: {
    developer: 'Return {"rules":[{"left":"input name","op":"lt","right":{"input":"input name"},"result":"outcome"}],"fallback":"outcome"}. Rules run in order. Operators are lt, lte, eq, gte, gt. Right may also be a finite numeric literal. Address gate feedback when supplied.',
    testDeveloper: 'Return {"cases":[{"input":{"inputName":0},"expected":"outcome"}]}. Provide at least two cases. Compare inputs against brief.acceptance, retainedAcceptance, and every case you are returning. Each input combination must be new. Derive expectations from the brief and cover edge cases.'
  }
};
