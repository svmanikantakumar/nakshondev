import { readFile } from 'node:fs/promises';

const cell = value => String(value ?? '—').replaceAll('|', '\\|').replace(/\r?\n/g, ' ');

try {
  const report = JSON.parse(await readFile(process.argv[2], 'utf8'));
  const live = report.mode === 'codex';
  const lines = [
    '# Codex Evidence Pack',
    '',
    `**Run mode** ${live ? 'Live Codex' : 'Fixture simulation'}  `,
    `**Outcome** ${cell(report.status)}  `,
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
    ...(report.iterations.length === 0 ? ['- The run did not reach executable gates.'] : []),
    '',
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
      ...(report.stages.some(stage => stage.proposal > 1)
        ? ['- **Independent correction turn** sends an artifact validation error back to its assigned role.']
        : []),
      '- **Repository instructions** document the platform’s own engineering workflow in `AGENTS.md`.'
    ] : ['- Fixture mode exercises the workflow with scripted responses. Live feature evidence requires a Codex run.']),
    '',
    '## Planned competition evidence',
    '',
    '- Capture how Codex worktrees isolate parallel changes to the platform itself.',
    '- Record Codex review findings and their resolution on a real pull request.',
    '- Version a reusable skill for a repeated evidence-pack workflow once the format stabilizes.',
    '- Compare model and effort combinations on the same acceptance contract using delivered quality, duration, and token usage.',
    '- Link public repository history and the runnable release after publication.',
    ''
  ];
  console.log(lines.join('\n'));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
