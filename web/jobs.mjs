import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const activeStatuses = new Set(['queued', 'planning', 'running']);
const terminalStatuses = new Set(['released', 'failed', 'blocked']);
const jobId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u;

async function findArtifact(directory, path) {
  const root = await realpath(directory);
  const location = await realpath(resolve(directory, path));
  const child = relative(root, location);
  if (!child || child === '..' || child.startsWith(`..${sep}`) || isAbsolute(child)) {
    throw new Error('Artifact must be inside the sprint output directory.');
  }
  const info = await stat(location);
  if (!info.isFile()) throw new Error('Artifact must be a file.');
  return { location, size: info.size };
}

function publicJob(job, projectId) {
  const { artifacts, ...summary } = job;
  return {
    ...summary,
    artifacts: artifacts.map(({ name }, index) => ({
      name, url: `/api/jobs/${job.id}/artifacts/${index}${projectId ? `?project=${encodeURIComponent(projectId)}` : ''}`
    }))
  };
}

export async function createJobStore({ runsRoot, runJob, parallelJobs, schedule = work => work(), projectId }) {
  const root = resolve(runsRoot);
  const jobs = new Map();
  const queue = [];
  let running = 0;
  const jobRoot = id => join(root, id);
  const output = id => join(jobRoot(id), 'run');

  async function save(job) {
    const temporary = join(jobRoot(job.id), 'job.json.tmp');
    await writeFile(temporary, JSON.stringify(job, null, 2) + '\n', 'utf8');
    await rename(temporary, join(jobRoot(job.id), 'job.json'));
  }

  async function patch(job, changes) {
    const updated = { ...job, ...changes, updatedAt: new Date().toISOString() };
    await save(updated);
    Object.assign(job, updated);
  }

  await mkdir(root, { recursive: true });
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !jobId.test(entry.name)) continue;
    let job;
    try {
      job = JSON.parse(await readFile(join(jobRoot(entry.name), 'job.json'), 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
      continue;
    }
    if (job?.id !== entry.name || !Array.isArray(job.artifacts)) continue;
    if (job.status === 'queued' || (job.targetId && activeStatuses.has(job.status))) {
      queue.push(job);
    } else if (activeStatuses.has(job.status)) {
      await patch(job, { status: 'failed', error: 'The job server stopped before this sprint finished.' });
    }
    jobs.set(job.id, job);
  }

  async function execute(job) {
    let updates = Promise.resolve();
    const update = ({ status, report, error }) => {
      const changes = {};
      if (status !== undefined) {
        if (status !== 'planning' && status !== 'running') {
          throw new Error('A progress update must use planning or running status.');
        }
        changes.status = status;
      }
      if (report !== undefined) changes.report = structuredClone(report);
      if (error !== undefined) changes.error = String(error);
      updates = updates.then(() => patch(job, changes));
      return updates;
    };

    try {
      await update({ status: 'planning' });
      const { id, description, workers, intake, targetId, targetVersion } = job;
      const result = await runJob({ id, description, workers, intake: structuredClone(intake),
        targetId, targetVersion, directory: output(id), update, previousReport: structuredClone(job.report) });
      await updates;
      if (!terminalStatuses.has(result?.status)) throw new Error('The runner did not return a terminal status.');
      const artifacts = [];
      const downloads = result.status === 'released' ? result.artifacts ?? [] : [];
      for (const artifact of downloads) {
        if (typeof artifact.name !== 'string' || !artifact.name.trim() || typeof artifact.path !== 'string') {
          throw new Error('The runner returned an invalid download.');
        }
        await findArtifact(output(id), artifact.path);
        artifacts.push({ name: artifact.name, path: artifact.path });
      }
      await patch(job, {
        status: result.status,
        report: result.report ?? job.report,
        error: result.error,
        artifacts
      });
    } catch (error) {
      await updates.catch(() => {});
      const failure = { status: 'failed', error: error instanceof Error ? error.message : 'The sprint failed.' };
      try {
        await patch(job, failure);
      } catch {
        Object.assign(job, failure, { updatedAt: new Date().toISOString() });
      }
    }
  }

  function startQueued() {
    while (running < parallelJobs && queue.length > 0) {
      const job = queue.shift();
      running += 1;
      void schedule(() => execute(job)).finally(() => {
        running -= 1;
        startQueued();
      });
    }
  }

  startQueued();
  return {
    async add({ description, workers, intake, targetId, targetVersion, submittedBy }) {
      const now = new Date().toISOString();
      const job = { id: randomUUID(), status: 'queued', description, workers, intake, targetId, targetVersion, submittedBy,
        createdAt: now, updatedAt: now, artifacts: [] };
      await mkdir(jobRoot(job.id));
      await save(job);
      jobs.set(job.id, job);
      queue.push(job);
      startQueued();
      return { id: job.id, status: 'queued' };
    },
    list() {
      return [...jobs.values()].sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        .map(({ report, ...job }) => publicJob(job, projectId));
    },
    get(id) {
      const job = jobs.get(id);
      return job ? publicJob(job, projectId) : undefined;
    },
    async artifact(id, index) {
      const artifact = jobs.get(id)?.artifacts[index];
      if (!artifact) return undefined;
      try {
        return { name: artifact.name, ...await findArtifact(output(id), artifact.path) };
      } catch {
        return undefined;
      }
    }
  };
}
