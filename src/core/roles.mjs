export const roles = {
  architect: {
    stage: 'Backlog refinement and sprint planning', effort: 'high',
    instruction: 'Return {"story":"user story","tasks":["implementation task","test design task"],"risks":["risk"],"design":"decision and rationale"}. Plan a vertical slice against the supplied acceptance contract.'
  },
  developer: {
    stage: 'Implementation', effort: 'medium',
    instruction: 'Implement the approved story and address gate feedback when supplied.'
  },
  testDeveloper: {
    stage: 'Executable test development', effort: 'medium',
    instruction: 'Design independent executable cases against the product brief.'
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
    instruction: 'Review the packaged runtime results in packageChecks, the release instructions, prior tester verdicts, and any unresolved risk.'
  }
};

export const testers = ['acceptanceTester', 'regressionTester', 'releaseTester'];

export const uxRole = {
  stage: 'UX design', effort: 'medium',
  instruction: 'Design the user experience from the brief and acceptance requirements. Return {"journey":["user action","visible response"],"states":["normal state","error or empty state"],"accessibility":["specific observable check"]}. Describe the real product interaction. Respect the approved fields and actions. Include validation feedback and keyboard access.'
};
