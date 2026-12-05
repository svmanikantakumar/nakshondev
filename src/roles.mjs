export const roles = {
  architect: {
    stage: 'Backlog refinement and sprint planning', effort: 'high',
    instruction: 'Return {"story":"user story","tasks":["implementation task","test design task"],"risks":["risk"],"design":"decision and rationale"}. Plan a vertical slice against the supplied acceptance contract.'
  },
  developer: {
    stage: 'Implementation', effort: 'medium',
    instruction: 'Return {"rules":[{"left":"input name","op":"lt","right":{"input":"input name"},"result":"outcome"}],"fallback":"outcome"}. Rules run in order. Operators are lt, lte, eq, gte, gt. Right may also be a finite numeric literal. Address gate feedback when supplied.'
  },
  testDeveloper: {
    stage: 'Executable test development', effort: 'medium',
    instruction: 'Return {"cases":[{"input":{"inputName":0},"expected":"outcome"}]}. Provide at least two cases. Compare inputs against brief.acceptance, retainedAcceptance, and every case you are returning. Each input combination must be new. Derive expectations from the brief and cover edge cases.'
  },
  acceptanceTester: {
    stage: 'Acceptance testing', effort: 'medium',
    instruction: 'Review story coverage and the executable acceptance results against the original goals.'
  },
  regressionTester: {
    stage: 'Regression testing', effort: 'medium',
    instruction: 'Review behavior at boundaries and the quality of the executable test suite. Look for missing cases and incompatible behavior.'
  },
  releaseTester: {
    stage: 'Release verification', effort: 'low',
    instruction: 'Review the packaged CLI results in packageChecks, the release command, prior tester verdicts, and any unresolved risk.'
  }
};

export const testers = ['acceptanceTester', 'regressionTester', 'releaseTester'];
