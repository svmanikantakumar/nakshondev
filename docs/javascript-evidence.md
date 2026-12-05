# Custom JavaScript delivery evidence

**Run mode** Live Codex

**Outcome** released

**Run window (UTC)** 2026-12-05T10:11:04.486Z to 2026-12-05T10:12:09.896Z

## Lifecycle and model decisions

| Role | Stage | Requested model | Effort | Outcome | Input tokens | Output tokens |
| --- | --- | --- | --- | --- | ---: | ---: |
| planner | Understand the request and define acceptance | gpt-6.2-sol | high | completed | 17224 | 660 |
| architect | Backlog refinement and sprint planning | gpt-6.2-astra | high | completed | 18144 | 348 |
| developer | Implementation | gpt-6.2-sol | medium | completed | 18544 | 523 |
| testDeveloper | Executable test development | gpt-6.2-sol | medium | completed | 18543 | 539 |
| acceptanceTester | Acceptance testing | gpt-6.2-sol | medium | completed | 19882 | 70 |
| regressionTester | Regression testing | gpt-6.2-sol | medium | completed | 19888 | 174 |
| releaseTester | Release verification | gpt-6-luna | low | completed | 18858 | 69 |

The example profile allocates high effort to design, medium effort to implementation and behavioral review, and low effort to the bounded release review. The table records the requested configuration for each turn.

## Executable gates

- Attempt 1 passed 12/12 executable checks and received 3/3 tester approvals.
- Attempt 1 passed 12/12 checks through the packaged CLI in a separate process.
- Attempt 1 verified service manifest SHA-256 `3467119d7aa5fa7f761d7e73bad9b6587f2ea44bc9cc4e886f131658baf49da0`.

## Codex features exercised

- **Non-interactive Codex CLI** runs each role independently from the sprint coordinator.
- **Model and reasoning-effort selection** sets budgets per role and records each request.
- **JSONL event stream** captures turn completion and token usage where the CLI reports it.
- **Read-only sandbox and ephemeral sessions** constrain each role to proposing artifacts.
- **Agent handoffs** pass the architect’s design to implementation and share executable results with testers when the sprint reaches review.
- **Parallel role execution** overlaps the developer turns and the independent acceptance and regression reviews.
- **Repository instructions** document the platform’s own engineering workflow in `AGENTS.md`.

## Independent package verification

- Submitted the dependency scheduler through the workspace as a plain-language description. The planner selected the custom JavaScript profile. The job generated a synchronous scheduler, two independent suites, packaged runtime results, reviewer verdicts, and a downloadable ZIP.
- Extracted the ZIP into a separate folder and ran the supplied CLI against an unsorted diamond graph. It returned fetch, then lint and test, then package, with no error. The extracted service manifest matched the SHA-256 in the release record.
- Runtime tests verified that guest code cannot see Node or network globals, runs in a fresh context, and rejects non-JSON results and nonterminating functions.
