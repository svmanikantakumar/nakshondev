import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkCases, evaluate, requireThat, validateArtifact, validateBrief } from './decision.mjs';
import { roles, testers } from './roles.mjs';

const save = (directory, name, value) =>
  writeFile(join(directory, name), JSON.stringify(value, null, 2) + '\n');

const hasText = value => typeof value === 'string' && value.trim().length > 0;

function verifyPlan(plan) {
  requireThat(hasText(plan?.story) && hasText(plan.design)
    && Array.isArray(plan.tasks) && plan.tasks.length >= 2 && plan.tasks.every(hasText)
    && Array.isArray(plan.risks) && plan.risks.every(hasText), 'Incomplete sprint plan.');
}

function verifyTests(brief, artifact) {
  checkCases(brief, artifact?.cases, 2);
  const key = test => JSON.stringify(brief.inputs.map(name => test.input[name]));
  const seen = new Set(brief.acceptance.map(key));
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

const releaseCommand = 'node run.mjs <input-json-file>';

export async function runSprint({ brief, directory, invoke, configuration, mode, maxAttempts = 3 }) {
  validateBrief(brief);
  requireThat(Number.isInteger(maxAttempts) && maxAttempts > 0, 'Invalid retry limit.');
  await mkdir(directory);
  const report = {
    project: brief.name, mode, startedAt: new Date().toISOString(),
    status: 'running', stages: [], iterations: []
  };
  await save(directory, 'brief.json', brief);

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
    await save(directory, 'evidence.json', report);
    try {
      const result = await invoke(role, context);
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
      await save(directory, 'evidence.json', report);
    }
  }

  try {
    const plan = await act('architect', { brief }, verifyPlan);
    const { cases } = await act('testDeveloper', { brief, plan }, value => verifyTests(brief, value));
    let feedback = [];
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const context = { brief, plan, attempt, feedback };
      const candidate = await act('developer', context, value => validateArtifact(brief, value));
      const check = (suite, tests) => tests.map(test => {
        const actual = evaluate(brief, candidate, test.input);
        return { suite, ...test, actual, passed: actual === test.expected };
      });
      const checks = [...check('acceptance', brief.acceptance), ...check('regression', cases)];
      const reviews = [];
      const iteration = { attempt, checks, reviews };
      report.iterations.push(iteration);
      for (const tester of testers) {
        const review = await act(tester, {
          ...context, candidate, checks, reviews, releaseCommand
        }, verifyReview);
        reviews.push({ tester, ...review });
      }
      feedback = [
        ...checks.filter(check => !check.passed),
        ...reviews.filter(review => !review.approved)
      ];
      if (feedback.length > 0) continue;

      await mkdir(join(directory, 'release'));
      const release = join(directory, 'release');
      await save(release, 'service.json', { brief, candidate });
      for (const file of ['decision.mjs', 'run.mjs']) {
        await copyFile(new URL(file, import.meta.url), join(release, file));
      }
      report.releaseCommand = releaseCommand;
      report.status = 'released';
      break;
    }
    if (report.status === 'running') report.status = 'blocked';
    report.retrospective = {
      iterations: report.iterations.length,
      failedChecks: report.iterations.flatMap(item => item.checks).filter(check => !check.passed).length,
      rejectedReviews: report.iterations.flatMap(item => item.reviews).filter(review => !review.approved).length
    };
  } catch (error) {
    report.status = 'failed';
    report.error = error.message;
  } finally {
    report.finishedAt = new Date().toISOString();
    await save(directory, 'evidence.json', report);
  }
  return report;
}
