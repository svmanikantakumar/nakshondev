# Browser workspace evidence

**Run mode** Live Codex

**Outcome** released

**Run window (UTC)** 2026-12-05T09:58:58.286Z to 2026-12-05T10:00:00.205Z

## Lifecycle and model decisions

| Role | Stage | Requested model | Effort | Outcome | Input tokens | Output tokens |
| --- | --- | --- | --- | --- | ---: | ---: |
| planner | Understand the request and define acceptance | gpt-6.2-sol | high | completed | 17986 | 169 |
| architect | Backlog refinement and sprint planning | gpt-6.2-astra | high | completed | 17872 | 245 |
| developer | Implementation | gpt-6.2-sol | medium | completed | 18184 | 17 |
| testDeveloper | Executable test development | gpt-6.2-sol | medium | completed | 18160 | 134 |
| acceptanceTester | Acceptance testing | gpt-6.2-sol | medium | completed | 18443 | 82 |
| regressionTester | Regression testing | gpt-6.2-sol | medium | completed | 18451 | 267 |
| releaseTester | Release verification | gpt-6-luna | low | completed | 16802 | 111 |
| developer | Implementation | gpt-6.2-sol | medium | completed | 18483 | 17 |
| acceptanceTester | Acceptance testing | gpt-6.2-sol | medium | completed | 18799 | 72 |
| regressionTester | Regression testing | gpt-6.2-sol | medium | completed | 18809 | 113 |
| releaseTester | Release verification | gpt-6-luna | low | completed | 17138 | 62 |

The example profile allocates high effort to design, medium effort to implementation and behavioral review, and low effort to the bounded release review. The table records the requested configuration for each turn.

## Executable gates

- Attempt 1 passed 8/8 executable checks and received 1/3 tester approvals.
- Attempt 2 passed 10/10 executable checks and received 3/3 tester approvals.
- Attempt 1 passed 8/8 checks through the packaged CLI in a separate process.
- Attempt 2 passed 10/10 checks through the packaged CLI in a separate process.

## Codex features exercised

- **Non-interactive Codex CLI** runs each role independently from the sprint coordinator.
- **Model and reasoning-effort selection** sets budgets per role and records each request.
- **JSONL event stream** captures turn completion and token usage where the CLI reports it.
- **Read-only sandbox and ephemeral sessions** constrain each role to proposing artifacts.
- **Agent handoffs** pass the architect’s design to implementation and share executable results with testers when the sprint reaches review.
- **Parallel role execution** overlaps the developer turns and the independent acceptance and regression reviews.
- **Repository instructions** document the platform’s own engineering workflow in `AGENTS.md`.

## Browser verification

- Entered a description for a title-slug generator and started delivery with a worker limit of four. The planner prepared acceptance cases and selected the text pipeline profile.
- Review feedback added executable cases during rework. The final attempt passed ten checks in both the coordinator and packaged runtime and earned three tester approvals.
- Verified that the dashboard showed the final release, package link, and evidence link. The extracted package ran independently in Node.js.

## Development team

Six Codex collaborators contributed to this version. The architect defined the workflow, two developers implemented the workspace UI and job API, and three testers verified acceptance, worker scheduling, and the packaged release. The deployed workspace uses configurable worker limits.
