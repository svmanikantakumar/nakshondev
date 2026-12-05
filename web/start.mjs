import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { codexRunner, invokeCodex } from '../src/integrations/codex.mjs';
import { modelConfiguration } from '../src/integrations/model-config.mjs';
import { createTaskRunner } from '../src/delivery/task-job.mjs';
import { planningPrompt } from '../src/delivery/task-plan.mjs';
import { demoDescription, demoInvoker, planDemo } from '../src/delivery/task-fixture.mjs';
import { createJobServer } from './server.mjs';
import { createRepositoryRunner } from '../src/delivery/repository-delivery.mjs';
import { createIntegrationSettings } from './integration-settings.mjs';
import { createPortfolio } from '../src/work-management/portfolio.mjs';
import { createIdeBridges } from './ide-bridges.mjs';
import { createAzureDevOps } from '../src/integrations/azure-devops.mjs';
import { createDeliveryBacklog } from '../src/work-management/delivery-backlog.mjs';
import { createTeamAuth } from './team-auth.mjs';
import { createTeamWorkspaces } from './team-workspaces.mjs';

try {
  const { values } = parseArgs({
    options: {
      demo: { type: 'boolean' },
      port: { type: 'string', default: '4173' },
      models: { type: 'string', default: 'examples/models.json' },
      capacity: { type: 'string', default: '6' },
      targets: { type: 'string' },
      teams: { type: 'string' },
      'parallel-jobs': { type: 'string', default: '2' }
    }
  });
  const mode = values.demo ? 'fixture' : 'codex';
  const configuration = values.demo ? {} : modelConfiguration(JSON.parse(await readFile(values.models, 'utf8')));
  const capacity = Number(values.capacity);
  const runsRoot = resolve(process.env.SPRINT_FOUNDRY_RUNS ?? 'runs', 'web');
  async function makeWorkspace({ directory, configured, azureDevOps, autoPublish, repositoryOnly }) {
    const portfolio = await createPortfolio({ path: resolve(directory, 'portfolio.json'), azureDevOps });
    const recordBacklog = createDeliveryBacklog(portfolio, { autoPublish: Boolean(azureDevOps) && autoPublish });
    const runRepository = createRepositoryRunner(configured ?? new Map(), { recordBacklog });
    const runLocal = createTaskRunner({
      capacity, mode, configuration, recordBacklog,
      plan: values.demo ? planDemo : (description, correction, intake) =>
        invokeCodex(`${planningPrompt}\n${JSON.stringify({ description, correction, intake })}`, configuration.planner),
      invokeFor: values.demo ? demoInvoker : profile => codexRunner(configuration, profile)
    });
    return { portfolio, runJob(options) {
      if (options.targetId) return runRepository(options);
      if (repositoryOnly) throw new Error('Team delivery requires a tenant-scoped repository executor.');
      return runLocal(options);
    } };
  }
  let workspace;
  if (values.teams) {
    if (values.targets) throw new Error('Configure delivery targets inside the teams file.');
    const auth = createTeamAuth(JSON.parse(await readFile(values.teams, 'utf8')));
    const workspaces = await createTeamWorkspaces(auth, { runsRoot, makeWorkspace, mode });
    workspace = { team: { auth, workspaces } };
  } else {
    const entries = values.targets && !values.demo ? JSON.parse(await readFile(values.targets, 'utf8')) : [];
    const settings = values.demo ? undefined : await createIntegrationSettings({
      path: resolve(runsRoot, 'integration-targets.json'), entries
    });
    const azureDevOps = !values.demo && process.env.SPRINT_FOUNDRY_ADO_TOKEN ? createAzureDevOps({
      organization: process.env.SPRINT_FOUNDRY_ADO_ORGANIZATION,
      project: process.env.SPRINT_FOUNDRY_ADO_PROJECT,
      token: process.env.SPRINT_FOUNDRY_ADO_TOKEN,
      planId: process.env.SPRINT_FOUNDRY_ADO_PLAN_ID,
      suiteId: process.env.SPRINT_FOUNDRY_ADO_SUITE_ID,
      storyType: process.env.SPRINT_FOUNDRY_ADO_STORY_TYPE
    }) : undefined;
    workspace = { ...await makeWorkspace({ directory: runsRoot, configured: settings?.targets, azureDevOps,
      autoPublish: process.env.SPRINT_FOUNDRY_ADO_AUTO_PUBLISH === 'true' }), runsRoot, settings,
      ideBridges: values.demo ? undefined : createIdeBridges() };
  }
  const server = await createJobServer({
    ...workspace,
    parallelJobs: Number(values['parallel-jobs']), maxWorkers: capacity, mode,
    sampleDescription: demoDescription
  });
  server.on('error', error => {
    console.error(error.message);
    process.exitCode = 1;
  });
  server.listen(Number(values.port), '127.0.0.1', () => {
    console.log(`Sprint Foundry (${mode}) http://127.0.0.1:${server.address().port}`);
  });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
