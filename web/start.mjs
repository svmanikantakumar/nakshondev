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

try {
  const { values } = parseArgs({
    options: {
      demo: { type: 'boolean' },
      port: { type: 'string', default: '4173' },
      models: { type: 'string', default: 'examples/models.json' },
      capacity: { type: 'string', default: '6' },
      targets: { type: 'string' },
      'parallel-jobs': { type: 'string', default: '2' }
    }
  });
  const mode = values.demo ? 'fixture' : 'codex';
  const configuration = values.demo ? {} : modelConfiguration(JSON.parse(await readFile(values.models, 'utf8')));
  const capacity = Number(values.capacity);
  const runsRoot = resolve(process.env.SPRINT_FOUNDRY_RUNS ?? 'runs', 'web');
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
  const portfolio = await createPortfolio({ path: resolve(runsRoot, 'portfolio.json'), azureDevOps });
  const recordBacklog = createDeliveryBacklog(portfolio, {
    autoPublish: Boolean(azureDevOps) && process.env.SPRINT_FOUNDRY_ADO_AUTO_PUBLISH === 'true'
  });
  const runRepository = createRepositoryRunner(settings?.targets ?? new Map(), { recordBacklog });
  const runJob = createTaskRunner({
    capacity, mode, configuration, recordBacklog,
    plan: values.demo ? planDemo : (description, correction, intake) =>
      invokeCodex(`${planningPrompt}\n${JSON.stringify({ description, correction, intake })}`, configuration.planner),
    invokeFor: values.demo ? demoInvoker : profile => codexRunner(configuration, profile)
  });
  const server = await createJobServer({
    runsRoot, runJob: options => options.targetId ? runRepository(options) : runJob(options),
    parallelJobs: Number(values['parallel-jobs']), maxWorkers: capacity, mode,
    sampleDescription: demoDescription, settings, portfolio, ideBridges: values.demo ? undefined : createIdeBridges()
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
