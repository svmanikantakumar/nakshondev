import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { codexRunner, invokeCodex } from '../src/codex.mjs';
import { modelConfiguration } from '../src/model-config.mjs';
import { createTaskRunner } from '../src/task-job.mjs';
import { planningPrompt } from '../src/task-plan.mjs';
import { demoDescription, demoInvoker, planDemo } from '../src/task-fixture.mjs';
import { createJobServer } from './server.mjs';

try {
  const { values } = parseArgs({
    options: {
      demo: { type: 'boolean' },
      port: { type: 'string', default: '4173' },
      models: { type: 'string', default: 'examples/models.json' },
      capacity: { type: 'string', default: '6' },
      'parallel-jobs': { type: 'string', default: '2' }
    }
  });
  const mode = values.demo ? 'fixture' : 'codex';
  const configuration = values.demo ? {} : modelConfiguration(JSON.parse(await readFile(values.models, 'utf8')));
  const capacity = Number(values.capacity);
  const runsRoot = resolve(process.env.SPRINT_FOUNDRY_RUNS ?? 'runs', 'web');
  const runJob = createTaskRunner({
    capacity, mode, configuration,
    plan: values.demo ? planDemo : (description, correction) =>
      invokeCodex(`${planningPrompt}\n${JSON.stringify({ description, correction })}`, configuration.planner),
    invokeFor: values.demo ? demoInvoker : profile => codexRunner(configuration, profile)
  });
  const server = await createJobServer({
    runsRoot, runJob, parallelJobs: Number(values['parallel-jobs']), maxWorkers: capacity, mode,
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
