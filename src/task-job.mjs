import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runSprint } from './orchestrator.mjs';
import { createLocalArtifacts } from './release.mjs';
import { createWorkerPool } from './worker-pool.mjs';
import { archiveRelease } from './release-zip.mjs';
import { validateTaskPlan } from './task-plan.mjs';

export function createTaskRunner({ plan, invokeFor, configuration, mode, capacity }) {
  const shared = createWorkerPool(capacity);
  return async function runJob({ description, workers, directory, update }) {
    const local = createWorkerPool(workers);
    const invoke = work => local(() => shared(work));
    await mkdir(directory);
    const startedAt = new Date().toISOString();
    const planStage = {
      role: 'planner', stage: 'Understand the request and define acceptance',
      status: 'running', startedAt, ...configuration.planner
    };
    const report = { mode, startedAt, stages: [planStage], iterations: [], projects: [] };
    await update({ status: 'planning', report: structuredClone(report) });
    let taskPlan;
    try {
      let correction;
      for (let attempt = 1; attempt <= 2; attempt++) {
        const result = await invoke(() => plan(description, correction));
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
    if (taskPlan.unsupported) return finish('blocked', taskPlan.unsupported);

    const snapshots = new Array(taskPlan.projects.length).fill(null);
    let pending = Promise.resolve();
    async function publish(index, snapshot) {
      snapshots[index] = snapshot;
      report.projects = snapshots.filter(Boolean);
      report.stages = [planStage, ...report.projects.flatMap(project =>
        project.stages.map(stage => ({ ...stage, project: project.project })))];
      report.iterations = report.projects.flatMap(project =>
        project.iterations.map(iteration => ({ ...iteration, project: project.project })));
      const next = structuredClone(report);
      pending = pending.catch(() => {}).then(() => update({ status: 'running', report: next }));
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

    async function finish(status, error) {
      report.status = status;
      report.finishedAt = new Date().toISOString();
      await writeFile(join(directory, 'evidence.json'), JSON.stringify(report, null, 2) + '\n');
      return { status, report, error };
    }
  };
}
