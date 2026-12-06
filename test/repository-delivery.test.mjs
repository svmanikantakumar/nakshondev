import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { configureRepositoryTargets, createRepositoryRunner } from '../src/delivery/repository-delivery.mjs';
import { lifecycleView } from '../src/delivery/lifecycle-view.mjs';

const backlog = { title: 'Delivery', features: [{ title: 'Accounts', stories: [{ title: 'Search accounts',
  tasks: [{ title: 'Add account search' }], cases: [{ title: 'Search by name', steps: [
    { action: 'Search by an existing account name', expected: 'The account appears in the results' }
  ] }] }] }] };

test('a restarted repository run polls its saved operation without starting it again', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sf-resume-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const targets = configureRepositoryTargets([{
    id: 'repo', label: 'Repository', repository: { provider: 'git', id: 'repository', ref: 'main' },
    gateway: { url: 'https://gateway.example', tokenEnv: 'GATEWAY_TOKEN' }
  }], { GATEWAY_TOKEN: 'secret' });
  const calls = [];
  const runner = createRepositoryRunner(targets, {
    pause: async () => {}, maxPolls: 1,
    async request(url, options) {
      calls.push({ url, method: options.method });
      return Response.json({ status: 'failed' });
    }
  });
  const result = await runner({ id: 'job-resuming', targetId: 'repo', description: 'Approve a planned design',
    workers: 2, directory: root, update: async () => {}, previousReport: {
      mode: 'repository', startedAt: new Date().toISOString(), iterations: [], stages: [
        { role: 'requirements', stage: 'Planning', status: 'completed' },
        { role: 'technology-selection', stage: 'Technology selection', status: 'running', operationId: 'select-technology' }
      ]
    } });
  assert.deepEqual(calls, [{ url: 'https://gateway.example/operations/select-technology', method: undefined }]);
  assert.equal(result.status, 'blocked');
  assert.equal(result.report.stages.at(-1).operationId, 'select-technology');
});

test('repository delivery gates deployment on verified immutable artifacts and health', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sf-repository-'));
  const revision = 'a'.repeat(40);
  const artifact = 'sha256:' + 'b'.repeat(64);
  const deploymentId = 'staging-123';
  const targets = configureRepositoryTargets([{
    id: 'staging', label: 'ADO to AWS',
    repository: { provider: 'azure-devops', id: 'team/project/repo', ref: 'main' },
    deployment: { provider: 'aws', environment: 'staging' },
    gateway: { url: 'https://gateway.example', tokenEnv: 'GATEWAY_TOKEN' }
  }], { GATEWAY_TOKEN: 'test-secret' });
  try {
    for (const fault of ['none', 'artifact', 'security', 'approval', 'load', 'case']) {
      const calls = [];
      const observed = [];
      let verification;
      const run = createRepositoryRunner(targets, {
        pause: async () => {}, maxPolls: 1,
        async request(url, options) {
          assert.equal(options.headers.Authorization, 'Bearer test-secret');
          if (url.endsWith('/operations/verify-job')) return Response.json(verification);
          const context = JSON.parse(options.body);
          if (context.stage !== 'requirements') assert.equal(context.backlog.length, 5);
          calls.push(context.stage);
          assert.equal(options.headers['Idempotency-Key'], `job-1/${context.stage}`);
          const gate = {
            subStages: Object.fromEntries(context.gate.subStages.map(name => [name,
              { status: 'passed', evidence: `check-${name}` }])),
            approvals: Object.fromEntries(context.gate.approvals.map(name => [name,
              { decision: 'approved', reviewer: name, evidence: `approval-${name}` }]))
          };
          if (context.stage === 'verification') {
            const progress = { subStages: { ...gate.subStages } };
            verification = { status: 'succeeded', evidence: 'ci-42', revision,
              artifact: fault === 'artifact' ? 'different' : artifact,
              testsPassed: 12, testsFailed: 0, verifiedPeakUsers: fault === 'load' ? 5 : 20,
              passedCaseKeys: fault === 'case' ? [] : ['epic/feature-1/story-1/test-case-1'], ...gate };
            if (fault === 'security') delete verification.subStages.security;
            if (fault === 'approval') delete verification.approvals.release;
            return Response.json({ operationId: 'verify-job', progress }, { status: 202 });
          }
          return Response.json({ status: 'succeeded', evidence: context.stage, revision, artifact,
            backlog, deploymentId, environment: 'staging', healthy: true, ...gate });
        }
      });
      const result = await run({ id: 'job-1', targetId: 'staging', description: 'Deliver the feature',
        workers: 4, intake: { peakUsers: 20 }, directory: join(root, fault), update: async ({ status, report }) => {
          observed.push(lifecycleView({ status, report }));
        } });
      assert.deepEqual(calls, ['requirements', 'technology-selection', 'architecture', 'ux-design',
        'implementation', 'integration', 'verification',
        ...(fault === 'none' ? ['production-readiness', 'deployment', 'post-deployment'] : [])]);
      assert.equal(result.status, fault === 'none' ? 'released' : 'blocked');
      assert.equal(result.artifacts.length, fault === 'none' ? 1 : 0);
      const stage = result.report.stages.find(stage => stage.role === 'verification');
      assert.equal(stage.operationId, 'verify-job');
      assert.equal(stage.subStages.length, 5);
      assert.ok(observed.some(view => view.stages.some(entry => entry.role === 'verification'
        && entry.status === 'awaiting-approval' && entry.approvals.every(review => review.status === 'pending'))));
      const grounds = lifecycleView(result).grounds;
      const verificationGround = grounds.find(entry => entry.id === 'verification');
      assert.deepEqual(verificationGround.checks.map(check => check.id), ['acceptance', 'regression', 'load', 'security', 'stress']);
      assert.deepEqual(verificationGround.approvals.map(review => review.role), ['acceptance', 'regression', 'security', 'release']);
      if (fault === 'none') assert.deepEqual(verificationGround.verification, { testsPassed: 12, testsFailed: 0, plannedCases: 1, peakUsers: 20 });
      else assert.equal(grounds.find(entry => entry.id === 'production-readiness').status, 'not-run');
      assert.doesNotMatch(JSON.stringify(result), /test-secret/);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
