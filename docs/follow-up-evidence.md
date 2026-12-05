# Follow-on sprint evidence

**Run mode** Live Codex

**Outcome** released

**Run window (UTC)** 2026-12-05T09:39:53.849Z to 2026-12-05T09:40:26.581Z

## Lifecycle and model decisions

| Role | Stage | Requested model | Effort | Outcome | Input tokens | Output tokens |
| --- | --- | --- | --- | --- | ---: | ---: |
| architect | Backlog refinement and sprint planning | gpt-6.2-astra | high | completed | 17897 | 241 |
| developer | Implementation | gpt-6.2-sol | medium | completed | 18201 | 74 |
| testDeveloper | Executable test development | gpt-6.2-sol | medium | completed | 18185 | 125 |
| acceptanceTester | Acceptance testing | gpt-6.2-sol | medium | completed | 18506 | 67 |
| regressionTester | Regression testing | gpt-6.2-sol | medium | completed | 18516 | 51 |
| releaseTester | Release verification | gpt-6-luna | low | completed | 16822 | 57 |

The example profile allocates high effort to design, medium effort to implementation and behavioral review, and low effort to the bounded release review. The table records the requested configuration for each turn.

## Executable gates

- Attempt 1 passed 10/10 executable checks and received 3/3 tester approvals.
- Attempt 1 passed 10/10 checks through the packaged CLI in a separate process.

## Codex features exercised

- **Non-interactive Codex CLI** runs each role independently from the sprint coordinator.
- **Model and reasoning-effort selection** sets budgets per role and records each request.
- **JSONL event stream** captures turn completion and token usage where the CLI reports it.
- **Read-only sandbox and ephemeral sessions** constrain each role to proposing artifacts.
- **Agent handoffs** pass the architect’s design to implementation and share executable results with testers when the sprint reaches review.
- **Parallel role execution** overlaps the developer turns and the independent acceptance and regression reviews.
- **Repository instructions** document the platform’s own engineering workflow in `AGENTS.md`.

## Compatibility and integration

- Implemented an audit outcome for negative stock. All three acceptance examples from v0.1.0 passed in the new packaged service.
- The CLI composes the portable sprint coordinator with Node.js adapters. An integration test exercised the same exported coordinator with an in-memory adapter and verified that a bundled runtime failure blocks promotion.
