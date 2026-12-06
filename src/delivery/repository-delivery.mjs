import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { requireThat } from '../runtime/contracts.mjs';
import { deliveryLifecycle, recordStageGates } from './delivery-lifecycle.mjs';
import { repositoryBacklog } from '../work-management/delivery-backlog.mjs';
import { normalizeCapabilities } from '../core/technology-capabilities.mjs';

const text = (value, maximum = 240) => typeof value === 'string' && value.trim() && value.length <= maximum;
const idPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/u;
const revisionPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u;
const artifactPattern = /^sha256:[0-9a-f]{64}$/u;
const repositoryProviders = new Set(['azure-devops', 'github', 'git']);
const deploymentProviders = new Set(['aws', 'google-cloud', 'azure-government', 'gcc', 'custom']);

export function configureRepositoryTargets(entries, env = process.env, { allowMissingToken = false } = {}) {
  requireThat(Array.isArray(entries), 'Delivery targets must be an array.');
  const targets = new Map();
  for (const entry of entries) {
    const { id, label, repository, deployment, gateway, capabilities } = entry;
    requireThat(typeof id === 'string' && idPattern.test(id) && !targets.has(id) && text(label),
      'Delivery target IDs must be unique and have a label.');
    requireThat(repositoryProviders.has(repository?.provider) && text(repository.id) && text(repository.ref),
      `Target ${id} requires a repository provider, ID, and ref.`);
    requireThat(!deployment || (deploymentProviders.has(deployment.provider)
      && text(deployment.environment)), `Target ${id} has an invalid deployment destination.`);
    const url = new URL(gateway?.url);
    requireThat((url.protocol === 'https:' || (url.protocol === 'http:'
      && ['127.0.0.1', '[::1]'].includes(url.hostname))) && !url.username && !url.password
      && !url.search && !url.hash, `Target ${id} requires a trusted HTTPS gateway or a loopback gateway.`);
    requireThat((allowMissingToken && gateway.tokenEnv === undefined)
      || (typeof gateway.tokenEnv === 'string' && /^[A-Z][A-Z0-9_]*$/u.test(gateway.tokenEnv)),
      `Target ${id} requires a valid token environment variable name.`);
    const token = gateway.tokenEnv && text(env[gateway.tokenEnv], 4096) ? env[gateway.tokenEnv] : undefined;
    requireThat(allowMissingToken || token, `Target ${id} needs its gateway token in the configured environment variable.`);
    const technologies = normalizeCapabilities(capabilities);
    const target = {
      details: {
        id, label,
        repository: { provider: repository.provider, id: repository.id, ref: repository.ref },
        deployment: deployment ? { provider: deployment.provider, environment: deployment.environment } : undefined,
        ...(technologies && { capabilities: technologies })
      },
      url: url.href.replace(/\/+$/u, ''), token, tokenEnv: gateway.tokenEnv
    };
    target.version = createHash('sha256').update(JSON.stringify({
      details: target.details, url: target.url, tokenEnv: target.tokenEnv
    })).digest('hex');
    targets.set(id, target);
  }
  return targets;
}

async function executeStage(target, context, { request, pause, maxPolls, previousOperation, onOperation }) {
  async function call(path, options) {
    const response = await request(target.url + path, {
      ...options, redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${target.token}`, 'Content-Type': 'application/json',
        ...options?.headers }
    });
    requireThat(response.ok, `Gateway returned HTTP ${response.status}.`);
    return { status: response.status, body: await response.json() };
  }
  let operation = previousOperation;
  if (!operation) {
    const initial = await call('/stages', {
      method: 'POST', headers: { 'Idempotency-Key': `${context.jobId}/${context.stage}` },
      body: JSON.stringify(context)
    });
    if (initial.status !== 202) return initial.body;
    operation = initial.body?.operationId;
    requireThat(typeof operation === 'string' && idPattern.test(operation), 'Invalid gateway operation ID.');
    await onOperation(operation, initial.body.progress);
  }
  for (let count = 0; count < maxPolls; count++) {
    await pause(2000);
    const { status, body } = await call(`/operations/${operation}`);
    if (status !== 202) return body;
    if (body?.progress) await onOperation(operation, body.progress);
  }
  throw new Error(`Gateway operation ${operation} is unresolved after the polling deadline. Check its remote status before retrying.`);
}

function validateStage(stage, outcome, state, intake) {
  requireThat(outcome?.status === 'succeeded' && text(outcome.evidence), 'Gateway stage did not report success and evidence.');
  if (stage === 'implementation') {
    requireThat(typeof outcome.revision === 'string' && revisionPattern.test(outcome.revision),
      'Implementation must report an immutable Git revision.');
    state.revision = outcome.revision;
  }
  if (stage === 'integration') {
    requireThat(outcome.revision === state.revision && typeof outcome.artifact === 'string'
      && artifactPattern.test(outcome.artifact), 'Integration must attest the built revision and SHA-256 artifact digest.');
    state.artifact = outcome.artifact;
  }
  if (stage === 'verification') {
    requireThat(outcome.revision === state.revision && outcome.artifact === state.artifact
      && Number.isSafeInteger(outcome.testsPassed) && outcome.testsPassed > 0 && outcome.testsFailed === 0,
    'Verification must attest passing tests for the same revision and artifact.');
    if (intake?.peakUsers) {
      requireThat(Number.isSafeInteger(outcome.verifiedPeakUsers) && outcome.verifiedPeakUsers >= intake.peakUsers,
        'Load verification did not meet the confirmed peak concurrent user estimate.');
    }
    if (intake?.testing && intake.testing !== 'native') {
      requireThat(outcome.testPlatform === intake.testing, 'Verification did not use the selected testing platform.');
    }
    const passed = new Set(Array.isArray(outcome.passedCaseKeys) ? outcome.passedCaseKeys : []);
    requireThat(state.backlog.filter(item => item.type === 'test-case').every(item => passed.has(item.key)),
      'Verification must attest passing results for every planned test case.');
  }
  if (stage === 'production-readiness') {
    requireThat(outcome.revision === state.revision && outcome.artifact === state.artifact,
      'Readiness must attest the verified revision and artifact.');
  }
  if (stage === 'deployment') {
    requireThat(outcome.revision === state.revision && outcome.artifact === state.artifact
      && outcome.environment === state.environment && text(outcome.deploymentId),
    'Deployment must attest the verified artifact and configured environment.');
    state.deploymentId = outcome.deploymentId;
  }
  if (stage === 'post-deployment') {
    requireThat(outcome.deploymentId === state.deploymentId && outcome.healthy === true,
      'Post-deployment checks must confirm the deployed release is healthy.');
  }
}

export function createRepositoryRunner(targets, { request = fetch, pause = sleep, maxPolls = 900, recordBacklog } = {}) {
  return async ({ id, targetId, targetVersion, description, workers, intake, directory, update, previousReport }) => {
    const target = targets.get(targetId);
    requireThat(target, 'The configured delivery target is unavailable.');
    requireThat(!targetVersion || target.version === targetVersion, 'Delivery target changed after submission. Submit the task again.');
    requireThat(target.token, 'Configure the target’s gateway credential before running delivery.');
    const { repository, deployment } = target.details;
    const startedAt = new Date().toISOString();
    const stages = intake ? [{ role: 'intake', stage: 'User confirmed architecture and deployment requirements',
      status: 'completed', startedAt, finishedAt: startedAt }] : [];
    const report = previousReport?.mode === 'repository' ? previousReport : {
      mode: 'repository', project: target.details.label, status: 'running', intake,
      startedAt, stages, iterations: [] };
    const state = report.delivery ?? { environment: deployment?.environment };
    report.delivery = state;
    await mkdir(directory, { recursive: true });
    let error;
    for (const stage of deliveryLifecycle) {
      const role = stage.id;
      if (!deployment && stage.needsDeployment) continue;
      let entry = report.stages.find(item => item.role === role);
      if (entry?.status === 'completed') continue;
      if (entry?.status === 'failed') {
        error = entry.error;
        break;
      }
      if (!entry) {
        entry = { role, stage: stage.title, status: 'running', startedAt: new Date().toISOString() };
        report.stages.push(entry);
      }
      await update({ status: 'running', report });
      try {
        const result = await executeStage(target, {
          jobId: id, stage: role, description, workers, intake, repository, deployment, ...state,
          gate: { subStages: stage.steps, approvals: stage.reviewers }
        }, { request, pause, maxPolls, previousOperation: entry.operationId, async onOperation(operationId, progress) {
          entry.operationId = operationId;
          if (progress && typeof progress === 'object') {
            recordStageGates(stage, progress, entry, { pending: true });
            entry.waitingForApproval = entry.subStages.every(item => item.status === 'passed')
              && entry.approvals.some(item => item.status === 'pending');
          }
          await update({ status: 'running', report });
        } });
        delete entry.waitingForApproval;
        recordStageGates(stage, result, entry);
        validateStage(role, result, state, intake);
        if (role === 'requirements') {
          const backlog = repositoryBacklog(result.backlog, 'ready');
          if (recordBacklog) report.backlog = await recordBacklog(id, backlog, { publish: true });
          state.backlog = backlog;
        }
        if (role === 'verification') entry.verification = {
          testsPassed: result.testsPassed, testsFailed: result.testsFailed,
          plannedCases: state.backlog.filter(item => item.type === 'test-case').length,
          peakUsers: intake?.peakUsers ? result.verifiedPeakUsers : undefined
        };
        entry.evidence = result.evidence;
        entry.status = 'completed';
      } catch (failure) {
        delete entry.waitingForApproval;
        error = failure.message;
        entry.status = 'failed';
        entry.error = error;
      }
      entry.finishedAt = new Date().toISOString();
      await update({ status: 'running', report });
      if (error) break;
    }
    report.status = error ? 'blocked' : 'released';
    report.finishedAt = new Date().toISOString();
    if (!error && state.backlog && recordBacklog) {
      report.backlog = await recordBacklog(id, state.backlog.map(item => ({ ...item, status: 'done' })), { publish: true });
    }
    await writeFile(join(directory, 'evidence.json'), JSON.stringify(report, null, 2) + '\n');
    return { status: report.status, report, error,
      artifacts: error ? [] : [{ name: 'evidence.json', path: 'evidence.json' }] };
  };
}
