import { deliveryLifecycle } from './delivery-lifecycle.mjs';
import { stageGrounds } from './stage-grounds.mjs';

const settled = new Set(['released', 'failed', 'blocked']);

function stageView(entry, finished) {
  const { role, stage, project, error, startedAt, finishedAt, operationId, evidence, subStages, approvals,
    verification, waitingForApproval, model, effort, artifact } = entry;
  const status = entry.status === 'running'
    ? finished ? 'interrupted' : waitingForApproval ? 'awaiting-approval' : 'running'
    : entry.status;
  return { role, title: stage || role, project, status, error, startedAt, finishedAt, operationId, evidence,
    checks: subStages, approvals, verification, model, effort,
    design: role === 'uxDesigner' && status === 'completed' ? artifact : undefined,
    architecture: role === 'architect' && status === 'completed' && artifact
      ? { design: artifact.design, tasks: artifact.tasks, risks: artifact.risks } : undefined };
}

function counter(checks, suite) {
  const selected = suite ? checks?.filter(check => check.suite === suite) : checks;
  return selected?.length ? { passed: selected.filter(check => check.passed).length, total: selected.length } : undefined;
}

function quality(project) {
  return {
    project: project.project,
    attempts: (project.iterations ?? []).map(({ attempt, checks, packageChecks, packageDigest, reviews, integration }) => ({
      attempt, executable: counter(checks), packaged: counter(packageChecks), packageDigest, integration,
      acceptance: counter(checks, 'acceptance'), regression: counter(checks, 'regression'),
      reviews: (reviews ?? []).map(({ tester, approved, summary }) => ({ tester, approved, summary }))
    }))
  };
}

export function lifecycleView(job, engineMode) {
  const report = job.report ?? {};
  const finished = settled.has(job.status);
  const repository = Boolean(job.targetId) || report.mode === 'repository';
  const entries = (report.stages ?? []).map(entry => stageView(entry, finished));
  let stages = entries;
  if (repository) {
    const byRole = new Map(entries.map(entry => [entry.role, entry]));
    const deploy = Boolean(report.delivery?.environment || job.intake?.hosting === 'cloud');
    stages = entries.filter(entry => entry.role === 'intake');
    if (!stages.length && job.intake?.confirmed) {
      stages.push({ role: 'intake', title: 'Confirmed architecture and deployment requirements', status: 'completed' });
    }
    for (const definition of deliveryLifecycle) {
      const observed = byRole.get(definition.id);
      const status = definition.needsDeployment && !deploy ? 'not-applicable' : finished ? 'not-run' : 'pending';
      stages.push({ role: definition.id, title: definition.title, status, ...observed,
        checks: observed?.checks ?? definition.steps.map(id => ({ id, status })),
        approvals: observed?.approvals ?? definition.reviewers.map(role => ({ role, status })) });
    }
  }
  const { revision, artifact, environment, deploymentId } = report.delivery ?? {};
  const qualityEvidence = (report.projects?.length ? report.projects : [report]).map(quality).filter(project => project.attempts.length);
  return {
    id: job.id, title: report.project ?? job.description, status: job.status,
    error: job.error ?? report.error, submittedBy: job.submittedBy,
    mode: repository ? 'repository' : report.mode ?? engineMode, stages,
    grounds: stageGrounds(job, stages, qualityEvidence, repository, finished), intake: job.intake ?? report.intake,
    quality: qualityEvidence,
    artifacts: job.artifacts ?? [],
    delivery: { revision, artifact, environment, deploymentId }, backlog: report.backlog?.count
  };
}
