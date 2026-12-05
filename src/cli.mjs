import { mkdir, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { codexRunner } from './integrations/codex.mjs';
import { requireThat } from './runtime/decision.mjs';
import { roles } from './core/roles.mjs';
import { modelConfiguration } from './integrations/model-config.mjs';
import { runSprint } from './runtime/sprint.mjs';
import { decisionProfile, textProfile, javascriptProfile, webAppProfile } from './index.mjs';

const demoRunner = async (role, { attempt, checks }) => {
  const artifacts = {
    architect: {
      story: 'As a stock manager, I want a reorder decision when stock drops below the minimum.',
      tasks: ['Implement a numerical comparison.', 'Cover equality and zero-stock boundaries.'],
      design: 'Compare current and minimum stock directly.',
      risks: ['An inclusive comparison can trigger excess orders.']
    },
    developer: {
      rules: [{ left: 'stock', op: attempt === 1 ? 'lte' : 'lt',
        right: { input: 'minimum' }, result: 'reorder' }],
      fallback: 'hold'
    },
    testDeveloper: {
      cases: [
        { input: { stock: 0, minimum: 0 }, expected: 'hold' },
        { input: { stock: 0, minimum: 1 }, expected: 'reorder' }
      ]
    }
  };
  if (Object.hasOwn(artifacts, role)) return { artifact: artifacts[role] };
  const approved = checks.every(check => check.passed);
  return { artifact: {
    approved,
    summary: approved ? 'All executable checks passed.' : 'The equality boundary failed.',
    findings: approved ? [] : ['Stock equal to the minimum must return hold.']
  } };
};

const readJson = async path => JSON.parse(await readFile(path, 'utf8'));

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true, options: { previous: { type: 'string' }, profile: { type: 'string' } }
  });
  const [mode, briefPath, configPath, outputPath] = positionals;
  requireThat((mode === 'demo' && positionals.length === 1 && !values.previous && !values.profile)
    || (mode === 'codex' && briefPath && configPath && positionals.length <= 4),
    'Usage: node src/cli.mjs demo | codex <brief.json> <models.json> [new-output-directory] [--profile <id>] [--previous <service.json>]');
  const isDemo = mode === 'demo';
  const projectProfile = [decisionProfile, textProfile, javascriptProfile, webAppProfile]
    .find(entry => entry.id === (values.profile ?? decisionProfile.id));
  requireThat(projectProfile, `Unknown project profile ${values.profile}.`);
  const brief = await readJson(isDemo ? new URL('../examples/brief.json', import.meta.url) : briefPath);
  const previous = values.previous ? await readJson(values.previous) : null;
  requireThat(!previous || (previous.profile ?? decisionProfile.id) === projectProfile.id,
    'Previous release must use the same project profile.');
  const previousAcceptance = previous?.acceptance ?? previous?.brief?.acceptance;
  requireThat(!values.previous || Array.isArray(previousAcceptance),
    'Previous service must contain a published acceptance contract.');
  const profile = isDemo ? {} : await readJson(configPath);
  const configuration = isDemo ? Object.fromEntries(Object.keys(roles).map(role => [role, {}]))
    : modelConfiguration(profile);
  const runsRoot = process.env.SPRINT_FOUNDRY_RUNS ?? 'runs';
  if (!outputPath) await mkdir(runsRoot, { recursive: true });
  const directory = resolve(outputPath ?? resolve(runsRoot, `${mode}-${randomUUID()}`));
  const report = await runSprint({
    brief, directory, previousAcceptance, configuration, profile: projectProfile, mode: isDemo ? 'fixture' : 'codex',
    invoke: isDemo ? demoRunner : codexRunner(configuration, projectProfile)
  });
  for (const iteration of report.iterations) {
    console.log(`Attempt ${iteration.attempt}: ${iteration.checks.filter(check => check.passed).length}/${iteration.checks.length} checks passed`);
  }
  console.log(`${report.status}: ${directory}`);
  if (report.error) console.error(report.error);
  if (report.status !== 'released') process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
