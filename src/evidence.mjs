import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const cell = value => String(value ?? '—').replaceAll('|', '\\|').replace(/\r?\n/g, ' ');

function metrics(label, report) {
  const last = report.iterations.at(-1);
  const elapsed = ((Date.parse(report.finishedAt) - Date.parse(report.startedAt)) / 1000).toFixed(1);
  const usage = report.stages.map(stage => stage.usage).filter(Boolean);
  const total = key => usage.length > 0 && usage.every(item => Number.isFinite(item[key]))
    ? usage.reduce((sum, item) => sum + item[key], 0)
    : '—';
  return `| ${label} | ${cell(report.status)} | ${elapsed} | ${last?.checks.filter(check => check.passed).length ?? 0}/${last?.checks.length ?? 0} | ${total('input_tokens')} | ${total('output_tokens')} | ${usage.length}/${report.stages.length} |`;
}

function profile(report) {
  return [...new Set(report.stages.map(stage =>
    `${stage.role}: ${stage.model ?? 'unknown model'} (${stage.effort ?? 'unknown effort'})`))].join(', ');
}

try {
  const report = JSON.parse(await readFile(process.argv[2], 'utf8'));
  const live = report.mode === 'codex';
  const baseline = process.argv[3]
    ? JSON.parse(await readFile(process.argv[3], 'utf8'))
    : undefined;
  if (baseline && (!live || baseline.mode !== 'codex' || baseline.project !== report.project
    || !report.finishedAt || !baseline.finishedAt)) {
    throw new Error('Comparison requires completed live Codex runs for the same project.');
  }
  if (baseline) {
    const briefs = await Promise.all(process.argv.slice(2, 4).map(async path =>
      JSON.parse(await readFile(join(dirname(path), 'brief.json'), 'utf8'))));
    if (!isDeepStrictEqual(...briefs)) throw new Error('Comparison requires identical briefs.');
  }
  const overlaps = (first, second) => report.stages.some(left => left.role === first
    && report.stages.some(right => right.role === second && left.invokedAt < right.invocationFinishedAt
      && right.invokedAt < left.invocationFinishedAt));
  const gatewayStages = report.stages.filter(stage => Array.isArray(stage.subStages));
  const lines = [
    '# Codex Evidence Pack',
    '',
    `**Run mode** ${live ? 'Live Codex' : report.mode === 'fixture' ? 'Fixture simulation' : cell(report.mode)}`,
    '',
    ...(report.profile ? [`**Project profile** ${cell(report.profile)}`, ''] : []),
    `**Outcome** ${cell(report.status)}`,
    '',
    `**Run window (UTC)** ${cell(report.startedAt)} to ${cell(report.finishedAt)}`,
    '',
    '## Lifecycle and model decisions',
    '',
    '| Role | Stage | Requested model | Effort | Outcome | Input tokens | Output tokens |',
    '| --- | --- | --- | --- | --- | ---: | ---: |',
    ...report.stages.map(stage => [
      stage.role, stage.stage, stage.model, stage.effort, stage.status,
      stage.usage?.input_tokens, stage.usage?.output_tokens
    ].map(cell).join(' | ')).map(row => `| ${row} |`),
    '',
    'The example profile allocates high effort to design, medium effort to implementation and behavioral review, and low effort to the bounded release review. The table records the requested configuration for each turn.',
    '',
    '## Executable gates',
    '',
    ...report.iterations.map(({ attempt, checks, reviews }) => {
      const passed = checks.filter(check => check.passed).length;
      const approvals = reviews.filter(review => review.approved).length;
      return `- Attempt ${attempt} passed ${passed}/${checks.length} executable checks and received ${approvals}/3 tester approvals.`;
    }),
    ...report.iterations.filter(item => Array.isArray(item.packageChecks)).map(({ attempt, packageChecks }) =>
      `- Attempt ${attempt} passed ${packageChecks.filter(check => check.passed).length}/${packageChecks.length} checks against the packaged runtime in a separate process.`),
    ...report.iterations.filter(item => /^[0-9a-f]{64}$/u.test(item.packageDigest ?? '')).map(({ attempt, packageDigest }) =>
      `- Attempt ${attempt} verified service manifest SHA-256 \`${packageDigest}\`.`),
    ...gatewayStages.map(stage => `- ${cell(stage.stage)} recorded ${stage.subStages.filter(check => check.status === 'passed').length}/${stage.subStages.length} passing gateway checks and ${stage.approvals.filter(approval => approval.status === 'approved').length}/${stage.approvals.length} approvals.`),
    ...(report.backlog ? [`- The run generated ${report.backlog.count} linked work items.${report.backlog.published === undefined ? '' : ` Azure DevOps publication confirmed for ${report.backlog.published}.`}`] : []),
    ...(report.iterations.length === 0 && gatewayStages.length === 0 ? ['- The run did not reach executable gates.'] : []),
    '',
    ...(baseline ? [
      '## Model and effort comparison',
      '',
      '| Configuration | Outcome | Elapsed seconds | Final checks | Input tokens | Output tokens | Turns with usage |',
      '| --- | --- | ---: | --- | ---: | ---: | --- |',
      metrics('Primary run', report),
      metrics('Comparison run', baseline),
      '',
      `- Primary requests: ${cell(profile(report))}.`,
      `- Comparison requests: ${cell(profile(baseline))}.`,
      '',
      'This comparison uses one run per configuration. Wall-clock time includes orchestration and any retries. The recorded token totals include CLI-reported context and are not billing totals.',
      ...(baseline.stages.some(stage => stage.status === 'failed')
        ? [`Baseline turns with a runner failure: ${baseline.stages.filter(stage => stage.status === 'failed').map(stage => cell(stage.role)).join(', ')}. Release status includes provider availability.`]
        : []),
      ''
    ] : []),
    '## Codex features exercised',
    '',
    ...(live ? [
      '- **Non-interactive Codex CLI** runs each role independently from the sprint coordinator.',
      '- **Model and reasoning-effort selection** sets budgets per role and records each request.',
      '- **JSONL event stream** captures turn completion and token usage where the CLI reports it.',
      '- **Read-only sandbox and ephemeral sessions** constrain each role to proposing artifacts.',
      ...(report.stages.some(stage => stage.role === 'developer')
        ? ['- **Agent handoffs** pass the architect’s design to implementation and share executable results with testers when the sprint reaches review.']
        : []),
      ...(overlaps('developer', 'testDeveloper') && overlaps('acceptanceTester', 'regressionTester')
        ? ['- **Parallel role execution** overlaps the developer turns and the independent acceptance and regression reviews.']
        : []),
      ...(report.stages.some(stage => stage.proposal > 1)
        ? ['- **Independent correction turn** sends an artifact validation error back to its assigned role.']
        : []),
      '- **Repository instructions** document the platform’s own engineering workflow in `AGENTS.md`.'
    ] : ['- This run does not supply live Codex feature evidence.']),
    '',
    '## Planned competition evidence',
    '',
    '- Capture how Codex worktrees isolate parallel changes to the platform itself.',
    '- Record Codex review findings and their resolution on a real pull request.',
    ...(!baseline ? ['- Compare model and effort combinations on the same acceptance contract using delivered quality, duration, and token usage.'] : []),
    '- Link public repository history and the runnable release after publication.',
    ''
  ];
  console.log(lines.join('\n'));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
