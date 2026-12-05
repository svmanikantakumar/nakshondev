import { checkCases, evaluate, requireThat, validateArtifact, validateBrief } from './decision.mjs';
import { roles, testers } from './roles.mjs';
import { acceptanceKey, retainAcceptance } from './acceptance.mjs';

const hasText = value => typeof value === 'string' && value.trim().length > 0;

function verifyPlan(plan) {
  requireThat(hasText(plan?.story) && hasText(plan.design)
    && Array.isArray(plan.tasks) && plan.tasks.length >= 2 && plan.tasks.every(hasText)
    && Array.isArray(plan.risks) && plan.risks.every(hasText), 'Incomplete sprint plan.');
}

function verifyTests(brief, retainedAcceptance, artifact) {
  checkCases(brief, artifact?.cases, 2);
  const key = test => acceptanceKey(brief, test);
  const seen = new Set([...brief.acceptance, ...retainedAcceptance].map(key));
  for (const test of artifact.cases) {
    const id = key(test);
    requireThat(!seen.has(id), 'Generated test repeats an existing input.');
    seen.add(id);
  }
}

function verifyReview(review) {
  requireThat(typeof review?.approved === 'boolean' && hasText(review.summary)
    && Array.isArray(review.findings) && review.findings.every(hasText)
    && (review.approved || review.findings.length > 0), 'Incomplete tester verdict.');
}

export async function runSprint({
  brief, artifacts, invoke, previousAcceptance = [], configuration = {}, mode = 'integration', maxAttempts = 3
}) {
  validateBrief(brief);
  requireThat(Number.isInteger(maxAttempts) && maxAttempts > 0, 'Invalid retry limit.');
  requireThat(typeof invoke === 'function', 'An agent invoker is required.');
  const retainedAcceptance = retainAcceptance(brief, previousAcceptance);
  const { initialize, checkpoint: persist, verify, promote } = artifacts;
  await initialize(brief);
  const report = {
    project: brief.name, mode, startedAt: new Date().toISOString(),
    status: 'running', stages: [], iterations: []
  };
  let pendingCheckpoint = Promise.resolve();

  function checkpoint() {
    const snapshot = structuredClone(report);
    pendingCheckpoint = pendingCheckpoint.catch(() => {}).then(() => persist(snapshot));
    return pendingCheckpoint;
  }

  async function runTogether(tasks) {
    const results = await Promise.allSettled(tasks);
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    return results.map(result => result.value);
  }

  async function act(role, context, verify) {
    let correction;
    for (let proposal = 1; proposal <= 2; proposal++) {
      const result = await recordStage(role, { ...context, correction }, verify, proposal);
      if (result.valid) return result.artifact;
      correction = result.error;
    }
    throw new Error(correction);
  }

  async function recordStage(role, context, verify, proposal) {
    const stage = {
      role, stage: roles[role].stage, ...configuration[role], proposal,
      startedAt: new Date().toISOString()
    };
    report.stages.push(stage);
    stage.status = 'running';
    await checkpoint();
    try {
      let result;
      stage.invokedAt = new Date().toISOString();
      try {
        result = await invoke(role, context);
      } finally {
        stage.invocationFinishedAt = new Date().toISOString();
      }
      stage.threadId = result.threadId;
      stage.usage = result.usage;
      stage.artifact = result.artifact;
      try {
        verify(result.artifact);
      } catch (error) {
        stage.status = 'invalid';
        stage.error = error.message;
        return { valid: false, error: error.message };
      }
      stage.status = 'completed';
      return { valid: true, artifact: result.artifact };
    } catch (error) {
      stage.status = 'failed';
      stage.error = error.message;
      if (error.retryable) return { valid: false, error: error.message };
      throw error;
    } finally {
      stage.finishedAt = new Date().toISOString();
      await checkpoint();
    }
  }

  try {
    const plan = await act('architect', { brief, retainedAcceptance }, verifyPlan);
    let cases;
    let feedback = [];
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const context = { brief, retainedAcceptance, plan, attempt, feedback };
      const [candidate, testArtifact] = await runTogether([
        act('developer', context, value => validateArtifact(brief, value)),
        cases ? Promise.resolve({ cases })
          : act('testDeveloper', { brief, retainedAcceptance, plan },
            value => verifyTests(brief, retainedAcceptance, value))
      ]);
      cases = testArtifact.cases;
      const check = (suite, tests) => tests.map(test => {
        const actual = evaluate(brief, candidate, test.input);
        return { suite, ...test, actual, passed: actual === test.expected };
      });
      const checks = [
        ...check('acceptance', brief.acceptance),
        ...check('compatibility', retainedAcceptance),
        ...check('regression', cases)
      ];
      const reviews = [];
      const iteration = { attempt, checks, reviews };
      report.iterations.push(iteration);
      const reviewContext = { ...context, candidate, checks };
      await runTogether(testers.slice(0, 2).map(async tester => {
        const review = await act(tester, {
          ...reviewContext, reviews: []
        }, verifyReview);
        reviews.push({ ...review, tester });
      }));
      const { handle, results, releaseCommand } = await verify({
        attempt, brief, candidate, checks, acceptance: [...brief.acceptance, ...retainedAcceptance]
      });
      requireThat(Array.isArray(results) && results.length === checks.length,
        'Release verifier must return one result per executable check.');
      const verification = checks.map(({ suite, input, expected }, index) => {
        const { actual, error } = results[index] ?? {};
        return { suite, input, expected, actual, error, passed: !error && actual === expected };
      });
      iteration.packageChecks = verification;
      const releaseTester = testers[2];
      const releaseReview = await act(releaseTester, {
        ...reviewContext, reviews, releaseCommand, packageChecks: verification
      }, verifyReview);
      reviews.push({ ...releaseReview, tester: releaseTester });
      feedback = [
        ...checks.filter(check => !check.passed),
        ...verification.filter((check, index) => !check.passed && checks[index].passed),
        ...reviews.filter(review => !review.approved)
      ];
      if (feedback.length > 0) continue;

      await promote(handle);
      report.releaseCommand = releaseCommand;
      report.status = 'released';
      break;
    }
    if (report.status === 'running') report.status = 'blocked';
    report.retrospective = {
      iterations: report.iterations.length,
      failedChecks: report.iterations.flatMap(item => item.checks).filter(check => !check.passed).length,
      failedPackageChecks: report.iterations.flatMap(item => item.packageChecks ?? [])
        .filter(check => !check.passed).length,
      rejectedReviews: report.iterations.flatMap(item => item.reviews).filter(review => !review.approved).length
    };
  } catch (error) {
    report.status = 'failed';
    report.error = error.message;
  } finally {
    report.finishedAt = new Date().toISOString();
    await checkpoint();
  }
  return report;
}
