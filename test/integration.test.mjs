import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate, runSprint } from 'sprint-foundry';

const brief = {
  name: 'Stock decision',
  goal: 'Reorder below the minimum and hold otherwise.',
  inputs: ['stock', 'minimum'],
  outcomes: ['reorder', 'hold'],
  acceptance: [{ input: { stock: 2, minimum: 5 }, expected: 'reorder' }]
};
const previousAcceptance = [{ input: { stock: 5, minimum: 5 }, expected: 'hold' }];
const candidate = {
  rules: [{ left: 'stock', op: 'lt', right: { input: 'minimum' }, result: 'reorder' }],
  fallback: 'hold'
};

async function invoke(role, context) {
  assert.deepEqual(context.retainedAcceptance, previousAcceptance);
  const artifacts = {
    architect: { story: 'Decide when to reorder', tasks: ['Implement', 'Verify'], risks: [], design: 'Compare stock' },
    developer: candidate,
    testDeveloper: { cases: [
      { input: { stock: 5, minimum: 6 }, expected: 'reorder' },
      { input: { stock: 8, minimum: 6 }, expected: 'hold' }
    ] }
  };
  return { artifact: artifacts[role] ?? { approved: true, summary: 'Reviewed', findings: [] } };
}

test('an external artifact adapter carries acceptance forward and cannot waive runtime failures', async () => {
  const history = [];
  const promoted = [];
  const report = await runSprint({
    brief, previousAcceptance, invoke,
    artifacts: {
      initialize: value => assert.equal(value, brief),
      checkpoint: snapshot => history.push(snapshot),
      verify({ attempt, acceptance, checks }) {
        assert.equal(acceptance.length, 2);
        return {
          handle: attempt,
          releaseCommand: 'run staged package',
          results: checks.map(check => ({
            passed: true,
            actual: attempt === 1 && check.suite === 'compatibility'
              ? 'reorder' : evaluate(brief, candidate, check.input)
          }))
        };
      },
      promote: handle => promoted.push(handle)
    }
  });
  assert.equal(report.status, 'released');
  assert.equal(report.iterations[0].packageChecks.find(check => check.suite === 'compatibility').passed, false);
  assert.deepEqual(promoted, [2]);
  assert.equal(history[0].stages[0].status, 'running');
  assert.equal(history.at(-1).status, 'released');
});

test('a conflicting prior acceptance expectation is rejected before any platform callback', async () => {
  await assert.rejects(runSprint({
    brief, invoke, artifacts: {},
    previousAcceptance: [{ input: { minimum: 5, stock: 2 }, expected: 'hold' }]
  }), /conflicting outcomes/);
});

test('reviewer-supplied checks run in the next sprint without rewriting developer evidence', async () => {
  const addition = { input: { stock: 11, minimum: 11 }, expected: 'hold' };
  const report = await runSprint({
    brief, previousAcceptance,
    async invoke(role, context) {
      if (role === 'regressionTester' && context.attempt === 1) {
        return { artifact: { approved: false, summary: 'Cover equality at a second value.',
          findings: ['Run the supplied case.'], additionalCases: [addition] } };
      }
      return invoke(role, context);
    },
    artifacts: {
      initialize() {},
      checkpoint() {},
      verify({ checks }) { return { results: checks.map(check => ({ actual: check.actual })) }; },
      promote() {}
    }
  });
  assert.equal(report.status, 'released');
  assert.equal(report.iterations.length, 2);
  assert.ok(report.iterations[1].packageChecks.some(check => check.input.stock === 11 && check.passed));
  assert.equal(report.stages.find(stage => stage.role === 'testDeveloper').artifact.cases.length, 2);
});
