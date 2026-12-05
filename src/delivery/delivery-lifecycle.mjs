import { requireThat } from '../runtime/contracts.mjs';

export const deliveryLifecycle = [
  { id: 'requirements', title: 'Planning', steps: ['business-outcome', 'acceptance-criteria', 'dependencies'],
    reviewers: ['product-owner'] },
  { id: 'technology-selection', title: 'Technology selection', steps: ['stack-fit', 'hosting-and-data', 'capacity-and-cost'],
    reviewers: ['architect'] },
  { id: 'architecture', title: 'Architecture', steps: ['system-boundaries', 'integration-contracts', 'operational-design'],
    reviewers: ['architect', 'operations'] },
  { id: 'ux-design', title: 'UX design', steps: ['user-journeys', 'interaction-states', 'accessibility'],
    reviewers: ['ux-reviewer'] },
  { id: 'implementation', title: 'Development', steps: ['repository-change', 'code-review', 'unit-tests'],
    reviewers: ['engineering-reviewer'] },
  { id: 'integration', title: 'Integrations', steps: ['environment-configuration', 'dependency-contracts', 'build-artifact'],
    reviewers: ['integration-reviewer'] },
  { id: 'verification', title: 'Verification and validation', steps: ['acceptance', 'regression', 'load', 'security', 'stress'],
    reviewers: ['acceptance', 'regression', 'security', 'release'] },
  { id: 'production-readiness', title: 'Production readiness', steps: ['rollback-plan', 'observability', 'operational-handoff'],
    reviewers: ['operations', 'release'] },
  { id: 'deployment', title: 'Deployment', steps: ['environment-check', 'deploy-artifact', 'release-record'],
    reviewers: ['environment-owner'], needsDeployment: true },
  { id: 'post-deployment', title: 'Post-deployment verification', steps: ['smoke-tests', 'health-check'],
    reviewers: ['operations'], needsDeployment: true }
];

export function recordStageGates(stage, outcome, entry, { pending = false } = {}) {
  const substages = outcome?.subStages ?? {};
  const approvals = outcome?.approvals ?? {};
  const supportedText = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 500;
  entry.subStages = stage.steps.map(id => {
    const evidence = substages[id]?.evidence;
    const reported = substages[id]?.status;
    const status = supportedText(evidence) && ['passed', 'failed'].includes(reported)
      ? reported : pending ? 'pending' : 'unverified';
    return { id, status, evidence: supportedText(evidence) ? evidence : undefined };
  });
  entry.approvals = stage.reviewers.map(role => {
    const reviewer = approvals[role]?.reviewer;
    const evidence = approvals[role]?.evidence;
    const decision = approvals[role]?.decision;
    const known = ['approved', 'rejected'].includes(decision) && supportedText(reviewer) && supportedText(evidence);
    return { role, status: known ? decision : pending ? 'pending' : 'unverified',
      reviewer: known ? reviewer : undefined, evidence: known ? evidence : undefined };
  });
  const unverified = [...entry.subStages.filter(item => item.status !== 'passed').map(item => item.id),
    ...entry.approvals.filter(item => item.status !== 'approved').map(item => item.role)];
  requireThat(pending || unverified.length === 0, `Missing passing evidence or approval: ${unverified.join(', ')}.`);
}
