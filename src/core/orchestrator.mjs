import { requireThat } from '../runtime/contracts.mjs';
import { roles, testers, uxRole } from './roles.mjs';
import { retainAcceptance } from './acceptance.mjs';
import { decisionProfile } from '../profiles/decision.mjs';

const hasText = value => typeof value === 'string' && value.trim().length > 0;

function verifyPlan(plan) {
  requireThat(hasText(plan?.story) && hasText(plan.design)
    && Array.isArray(plan.tasks) && plan.tasks.length >= 2 && plan.tasks.every(hasText)
    && Array.isArray(plan.risks) && plan.risks.every(hasText), 'Incomplete sprint plan.');
}

function verifyUx(design) {
  for (const [key, minimum] of [['journey', 2], ['states', 2], ['accessibility', 1]]) {
    requireThat(Array.isArray(design?.[key]) && design[key].length >= minimum && design[key].every(hasText),
      `UX design requires observable ${key} details.`);
  }
}

function verifyTests(profile, brief, retainedAcceptance, artifact) {
  profile.checkCases(brief, artifact?.cases, 2);
  const key = test => profile.key(brief, test);
  const seen = new Set([...brief.acceptance, ...retainedAcceptance].map(key));
  for (const test of artifact.cases) {
    const id = key(test);
    requireThat(!seen.has(id), 'Generated test repeats an existing input.');
    seen.add(id);
  }
}

function verifyReview(profile, brief, review) {
  requireThat(typeof review?.approved === 'boolean' && hasText(review.summary)
    && Array.isArray(review.findings) && review.findings.every(hasText)
    && (review.approved || review.findings.length > 0), 'Incomplete tester verdict.');
  if (review.additionalCases !== undefined) profile.checkCases(brief, review.additionalCases, 0);
}

async function integratePackage(verify, profile, context, iteration) {
  try {
    const { handle, results, releaseCommand, digest } = await verify(context);
    requireThat(Array.isArray(results) && results.length === context.checks.length,
      'Release verifier must return one result per executable check.');
    const verification = context.checks.map(({ suite, input, expected }, index) => {
      const { actual, error } = results[index] ?? {};
      return { suite, input, expected, actual, error, passed: !error && profile.matches(actual, expected) };
    });
    iteration.packageChecks = verification;
    if (digest) iteration.packageDigest = digest;
    iteration.integration.status = verification.every(check => check.passed) ? 'completed' : 'failed';
    return { handle, verification, releaseCommand, digest };
  } catch (error) {
    iteration.integration = { status: 'failed', error: error.message };
    throw error;
  }
}

export async function runSprint({
  brief, artifacts, invoke, profile = decisionProfile,
  previousAcceptance = [], configuration = {}, mode = 'integration', maxAttempts = 3
}) {
  profile.validateBrief(brief);
  requireThat(Number.isInteger(maxAttempts) && maxAttempts > 0, 'Invalid retry limit.');
  requireThat(typeof invoke === 'function', 'An agent invoker is required.');
  const retainedAcceptance = retainAcceptance(profile, brief, previousAcceptance);
  const { initialize, checkpoint: persist, verify, promote } = artifacts;
  await initialize(brief);
  const report = {
    project: brief.name, profile: profile.id, mode, startedAt: new Date().toISOString(),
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
      role, stage: (roles[role] ?? uxRole).stage, ...configuration[role], proposal,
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
    const ux = profile.id === 'local-web-app'
      ? await act('uxDesigner', { brief, retainedAcceptance, plan }, verifyUx)
      : undefined;
    let cases;
    let feedback = [];
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const context = { brief, retainedAcceptance, plan, ux, attempt, feedback };
      const [candidate, testArtifact] = await runTogether([
        act('developer', context, value => profile.validateArtifact(brief, value)),
        cases ? Promise.resolve({ cases })
          : act('testDeveloper', { brief, retainedAcceptance, plan, ux },
            value => verifyTests(profile, brief, retainedAcceptance, value))
      ]);
      cases ??= [...testArtifact.cases];
      const checks = [];
      for (const [suite, tests] of [
        ['acceptance', brief.acceptance], ['compatibility', retainedAcceptance], ['regression', cases]
      ]) {
        for (const { input, expected } of tests) {
          try {
            const actual = await profile.evaluate(brief, candidate, input);
            checks.push({ suite, input, expected, actual, passed: profile.matches(actual, expected) });
          } catch (error) {
            checks.push({ suite, input, expected, passed: false, error: error.message });
          }
        }
      }
      const reviews = [];
      const iteration = { attempt, checks, reviews };
      report.iterations.push(iteration);
      const reviewContext = { ...context, candidate, checks };
      const validateReview = value => verifyReview(profile, brief, value);
      iteration.integration = { status: 'running' };
      await checkpoint();
      const { handle, verification, releaseCommand, digest } = await integratePackage(verify, profile, {
        attempt, brief, candidate, checks, acceptance: [...brief.acceptance, ...retainedAcceptance]
      }, iteration);
      await runTogether(testers.slice(0, 2).map(async tester => {
        const review = await act(tester, {
          ...reviewContext, reviews: []
        }, validateReview);
        reviews.push({ ...review, tester });
      }));
      const releaseTester = testers[2];
      const releaseReview = await act(releaseTester, {
        ...reviewContext, reviews, releaseCommand, packageChecks: verification, packageDigest: digest
      }, validateReview);
      reviews.push({ ...releaseReview, tester: releaseTester });
      feedback = [
        ...checks.filter(check => !check.passed),
        ...verification.filter((check, index) => !check.passed && checks[index].passed),
        ...reviews.filter(review => !review.approved)
      ];
      const tested = new Map(checks.map(test => [profile.key(brief, test), test.expected]));
      for (const review of reviews) {
        for (const test of review.additionalCases ?? []) {
          const key = profile.key(brief, test);
          if (tested.has(key)) {
            requireThat(profile.matches(tested.get(key), test.expected),
              'A reviewer requested a test that conflicts with the established acceptance or regression contract.');
            continue;
          }
          tested.set(key, test.expected);
          cases.push(test);
          feedback.push({ newRegressionCase: test, reviewer: review.tester });
        }
      }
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
