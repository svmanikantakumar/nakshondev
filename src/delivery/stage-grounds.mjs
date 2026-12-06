import { deliveryLifecycle } from './delivery-lifecycle.mjs';

const localRoles = {
  requirements: ['planner'], 'technology-selection': ['technology-selection'], architecture: ['architect'],
  'ux-design': ['uxDesigner'], implementation: ['developer', 'testDeveloper'],
  verification: ['acceptanceTester', 'regressionTester'], 'production-readiness': ['releaseTester']
};
const localGates = {
  requirements: { steps: ['acceptance-criteria'], reviewers: ['plan-validator'] },
  'technology-selection': { steps: ['stack-fit', 'hosting-and-data'], reviewers: ['requester'] },
  architecture: { steps: ['design-rationale', 'implementation-tasks', 'risks'], reviewers: ['design-validator'] },
  'ux-design': { steps: ['user-journeys', 'interaction-states', 'accessibility'], reviewers: ['ux-validator'] },
  implementation: { steps: ['implementation-artifact', 'test-case-design'], reviewers: ['artifact-validator'] },
  integration: { steps: ['packaged-runtime'], reviewers: ['package-verifier'] },
  verification: { steps: ['acceptance', 'regression', 'load', 'security', 'stress'], reviewers: ['acceptanceTester', 'regressionTester'] },
  'production-readiness': { steps: ['packaged-checks', 'release-artifact'], reviewers: ['releaseTester'] }
};
const failure = new Set(['failed', 'invalid', 'blocked', 'interrupted']);
const live = new Set(['running', 'awaiting-approval']);
const targetWork = new Set(['load', 'security', 'stress']);

const hasFrontend = intake => intake?.frontend && !/^none$/iu.test(intake.frontend);

function latestRecords(entries) {
  return [...new Map(entries.map(entry => [`${entry.project ?? ''}/${entry.role}`, entry])).values()];
}

function state(entries, empty) {
  if (!entries.length) return empty;
  return entries.find(entry => live.has(entry.status))?.status
    ?? entries.find(entry => failure.has(entry.status))?.status ?? entries.at(-1).status;
}

function testStatus(counts, fallback) {
  if (!counts.length) return fallback;
  return counts.every(count => count.passed === count.total) ? 'passed' : 'failed';
}

function localGround(definition, entries, job, quality, finished) {
  const { id, title } = definition;
  const activities = entries.filter(entry => localRoles[id]?.includes(entry.role));
  const current = latestRecords(activities);
  const fallback = finished ? 'not-run' : 'pending';
  const attempts = quality.map(project => project.attempts.at(-1));
  const packaged = attempts.map(attempt => attempt.packaged).filter(Boolean);
  const executable = attempts.map(attempt => attempt.executable).filter(Boolean);
  const isUxApplicable = hasFrontend(job.intake) && job.report?.projects?.some(project => project.profile === 'local-web-app');
  let status = state(current, fallback);
  if (id === 'integration') {
    const integrations = attempts.map(attempt => attempt.integration).filter(Boolean);
    status = state(integrations, packaged.length ? (testStatus(packaged) === 'passed' ? 'completed' : 'failed') : fallback);
    if (finished && status === 'running') status = 'interrupted';
  }
  if (id === 'verification') {
    const reviews = attempts.flatMap(attempt => attempt.reviews.filter(review => localGates.verification.reviewers.includes(review.tester)));
    if (testStatus(executable) === 'failed' || reviews.some(review => !review.approved)) {
      status = state(current.filter(entry => live.has(entry.status)), 'failed');
    } else if (status === 'completed' && reviews.length !== attempts.length * 2) {
      status = finished ? 'not-run' : 'running';
    }
    if (status === 'completed') status = 'local-checks-passed';
  }
  if (id === 'production-readiness') {
    if (job.status === 'released' && job.artifacts?.length) status = 'completed';
    else if (attempts.some(attempt => attempt.reviews.some(review => review.tester === 'releaseTester' && !review.approved))) {
      status = state(current.filter(entry => live.has(entry.status)), 'blocked');
    } else if (status === 'completed') status = finished ? 'not-run' : 'running';
  }
  if (definition.needsDeployment || (id === 'ux-design' && !activities.length && !isUxApplicable
    && (job.report?.projects?.length || /^none$/iu.test(job.intake?.frontend ?? '')))) status = 'not-applicable';

  const policy = localGates[id] ?? definition;
  const checks = policy.steps.map(key => {
    const recorded = current.flatMap(entry => entry.checks ?? []).find(check => check.id === key);
    if (recorded) return recorded;
    let outcome = status === 'completed' ? 'passed' : status === 'not-applicable' ? 'not-applicable' : fallback;
    if (targetWork.has(key)) outcome = 'requires-target';
    if (key === 'packaged-runtime' || key === 'packaged-checks') outcome = testStatus(packaged, fallback);
    if (key === 'release-artifact' && job.status === 'released' && job.artifacts?.length) outcome = 'passed';
    if (key === 'implementation-artifact' || key === 'test-case-design') {
      const role = key === 'implementation-artifact' ? 'developer' : 'testDeveloper';
      const observed = state(current.filter(entry => entry.role === role), fallback);
      outcome = observed === 'completed' ? 'passed' : observed;
    }
    if (key === 'acceptance' || key === 'regression') {
      outcome = testStatus(attempts.map(attempt => attempt[key]).filter(Boolean), fallback);
    }
    return { id: key, status: outcome };
  });
  const approvals = policy.reviewers.map(role => {
    const recorded = current.flatMap(entry => entry.approvals ?? []).find(approval => approval.role === role);
    if (recorded) return recorded;
    if (role.endsWith('-validator') || role === 'package-verifier') {
      if (status === 'completed') return { role, status: 'approved', evidence: 'Automated validation passed.' };
      if (failure.has(status)) return { role, status: 'unverified' };
    }
    const reviews = attempts.flatMap(attempt => attempt.reviews.filter(review => review.tester === role));
    const rejected = reviews.find(review => !review.approved);
    return { role, status: rejected ? 'rejected' : reviews.length && reviews.length === attempts.length ? 'approved' :
      status === 'not-applicable' ? 'not-applicable' : fallback, evidence: (rejected ?? reviews.at(-1))?.summary };
  });
  return { id, title, status, checks, approvals, activities,
    note: status === 'not-applicable' ? definition.needsDeployment
      ? 'This run produces a local artifact. Choose a cloud delivery target to execute this stage.'
      : 'This project profile has no user interface to design.' : undefined };
}

export function stageGrounds(job, entries, quality, repository, finished) {
  return deliveryLifecycle.map(definition => {
    if (!repository) return localGround(definition, entries, job, quality, finished);
    const stage = entries.find(entry => entry.role === definition.id);
    return { id: definition.id, title: definition.title, status: stage.status,
      checks: stage.checks, approvals: stage.approvals,
      activities: stage.startedAt ? [stage] : [], verification: stage.verification,
      note: stage.status === 'not-applicable' ? 'This repository target has no deployment environment.' : undefined };
  });
}
