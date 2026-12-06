import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runSprint } from '../core/orchestrator.mjs';
import { createLocalArtifacts } from '../runtime/release.mjs';
import { createWorkerPool } from './worker-pool.mjs';
import { archiveRelease } from '../runtime/release-zip.mjs';
import { validateTaskPlan } from './task-plan.mjs';
import { unsupportedLocalTechnology } from '../core/intake.mjs';
import { localBacklog } from '../work-management/delivery-backlog.mjs';

export function createTaskRunner({ plan, invokeFor, configuration, mode, capacity, recordBacklog }) {
  const shared = createWorkerPool(capacity);
  return async function runJob({ id, description, workers, intake, directory, update }) {
    const local = createWorkerPool(workers);
    const invoke = work => local(() => shared(work));
    await mkdir(directory, { recursive: true });
    let projects;
    let snapshots;
    const startedAt = new Date().toISOString();
    const planStage = {
      role: 'planner', stage: 'Understand the request and define acceptance',
      status: 'running', startedAt, ...configuration.planner
    };
    let technology;
    const accepted = intake ? [{
      role: 'intake', stage: 'User confirmed architecture and deployment requirements',
      status: 'completed', startedAt, finishedAt: startedAt
    }] : [];
    const report = { mode, intake, startedAt, stages: [...accepted, planStage], iterations: [], projects: [] };
    await update({ status: 'planning', report: structuredClone(report) });
    const unsupported = unsupportedLocalTechnology(intake);
    if (unsupported) {
      report.stages = accepted;
      recordTechnology(unsupported);
      return finish('blocked', unsupported);
    }
    let taskPlan;
    try {
      let correction;
      for (let attempt = 1; attempt <= 2; attempt++) {
        const result = await invoke(() => plan(description, correction, intake));
        planStage.threadId = result.threadId;
        planStage.usage = result.usage;
        try {
          taskPlan = validateTaskPlan(result.artifact);
          break;
        } catch (error) {
          correction = error.message;
        }
      }
      if (!taskPlan) throw new Error(correction);
      planStage.status = 'completed';
    } catch (error) {
      planStage.status = 'failed';
      planStage.error = error.message;
      return finish('failed', error.message);
    } finally {
      planStage.finishedAt = new Date().toISOString();
    }
    if (taskPlan.unsupported) {
      planStage.status = 'blocked';
      planStage.error = taskPlan.unsupported;
      return finish('blocked', taskPlan.unsupported);
    }
    const examples = taskPlan.projects.reduce((total, project) => total + project.brief.acceptance.length, 0);
    planStage.subStages = [{ id: 'acceptance-criteria', status: 'passed', evidence: `${examples} validated acceptance cases` }];
    const mismatch = taskPlan.projects.map(({ profile }) => unsupportedLocalTechnology(intake, profile.id)).find(Boolean);
    recordTechnology(mismatch, taskPlan.projects.map(({ profile }) => profile.id));
    if (mismatch) return finish('blocked', mismatch);

    projects = taskPlan.projects;
    snapshots = new Array(projects.length).fill(null);
    await saveBacklog('ready');
    let pending = Promise.resolve();
    async function publish(index, snapshot) {
      snapshots[index] = snapshot;
      report.projects = snapshots.filter(Boolean);
      report.stages = [...accepted, planStage, technology, ...report.projects.flatMap(project =>
        project.stages.map(stage => ({ ...stage, project: project.project })))];
      report.iterations = report.projects.flatMap(project =>
        project.iterations.map(iteration => ({ ...iteration, project: project.project })));
      pending = pending.catch(() => {}).then(async () => {
        await saveBacklog('in-progress');
        await update({ status: 'running', report: structuredClone(report) });
      });
      await pending;
    }

    await update({ status: 'running', report: structuredClone(report) });
    const attempts = await Promise.allSettled(taskPlan.projects.map(async ({ brief, profile }, index) => {
      const bundle = join(directory, `project-${index + 1}`);
      const disk = createLocalArtifacts(bundle, profile.id);
      const agent = invokeFor(profile);
      const outcome = await runSprint({
        brief, profile, configuration, mode, invoke: (role, context) => invoke(() => agent(role, context)),
        artifacts: {
          ...disk,
          async checkpoint(snapshot) {
            await disk.checkpoint(snapshot);
            await publish(index, snapshot);
          }
        }
      });
      return { bundle, outcome };
    }));
    const failed = attempts.find(attempt => attempt.status === 'rejected'
      || attempt.value.outcome.status !== 'released');
    if (failed) {
      if (failed.status === 'rejected') return finish('failed', failed.reason.message);
      return finish(failed.value.outcome.status, failed.value.outcome.error ?? 'A project did not pass every release gate.');
    }

    const artifacts = [];
    for (const [index, attempt] of attempts.entries()) {
      const name = `project-${index + 1}.zip`;
      await archiveRelease(join(attempt.value.bundle, 'release'), join(directory, name));
      artifacts.push({ name, path: name });
    }
    const result = await finish('released');
    return { ...result, artifacts: [...artifacts, { name: 'evidence.json', path: 'evidence.json' }] };

    function recordTechnology(error, profiles = []) {
      const timestamp = new Date().toISOString();
      technology = { role: 'technology-selection', stage: 'Local technology preflight',
        status: error ? 'blocked' : 'completed', startedAt: timestamp, finishedAt: timestamp, error,
        subStages: [
          { id: 'stack-fit', status: error ? 'failed' : 'passed', evidence: error ?? profiles.join(', ') },
          { id: 'hosting-and-data', status: error ? 'not-run' : 'passed', evidence: error ? undefined : 'Selected profiles fit the local runtime.' }
        ],
        approvals: intake?.confirmed ? [{ role: 'requester', status: 'approved', evidence: 'Confirmed project intake' }] : [] };
      report.stages = [...report.stages, technology];
    }

    async function saveBacklog(status, publish = false) {
      if (recordBacklog && projects) {
        report.backlog = await recordBacklog(id, localBacklog(description, projects, snapshots, status), { publish });
      }
    }

    async function finish(status, error) {
      report.status = status;
      report.finishedAt = new Date().toISOString();
      await saveBacklog(status === 'released' ? 'done' : 'in-progress', true);
      await writeFile(join(directory, 'evidence.json'), JSON.stringify(report, null, 2) + '\n');
      return { status, report, error };
    }
  };
}
