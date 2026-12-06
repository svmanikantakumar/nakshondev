# Codex Evidence Pack

## v0.10.1 gateway credentials in the UI

- In a Windows browser, an isolated workspace saved a Windows Forms and C# delivery target using only the Integrations form. The token input cleared after save, and the authenticated health check passed against a loopback gateway fixture.
- The automated suite verified replacement, persistence after reopening the settings store, restrictions on sending a saved credential to a new endpoint, and project-owner authorization across tenant and project scopes.

## v0.10.0 delivery setup review

- The browser checked a Windows Forms and C# intake against the local system and detected the Windows Desktop runtime and .NET SDK. The review kept approval unavailable until a matching executor could be selected and displayed the gateway setup steps.
- A supported fixture was reviewed, explicitly approved, and released through the same browser flow. The API suite exercised custom stack declarations, matching and incompatible targets, and selected gateway health using test responses. A real Windows Forms build and release remains a gateway verification milestone.

## v0.9.0 project isolation

- A browser fixture signed into Product Studio, launched a run in Delivery Platform, switched to Customer Portal, and verified its separate run history. Returning to Delivery Platform showed the released artifact on a project-scoped download link.
- The HTTP suite verified project roles, team members with different permissions per project, direct cross-project download denial, and two organizations using the same project ID. It also exercised the original single-workspace team configuration.
- These tests verify workspace authorization and the fixture delivery path. The staging tests required for enterprise sign-off are recorded in [Enterprise readiness criteria](enterprise-readiness.md).

## v0.8.0 lifecycle navigation

- A browser fixture opened Verification and validation requirements from New Task before submission. It showed independent acceptance, regression, load, security, and stress checks and four required approval roles.
- Submitting confirmed intake opened the run lifecycle directly. The fixture showed a failed first attempt, a passing second attempt, and verified downloads in Production readiness. The recorded local backend checks cover acceptance and regression. Load, security, stress, and deployment require a configured repository or deployment target.

## v0.7.0 lifecycle and tenant verification

- Two browser identities signed into separate fixture tenants on one platform process. The first submitted a delivery and inspected its lifecycle, including the first failed attempt, the second attempt's five passing executable and packaged checks, and all three reviewer verdicts. The second tenant could not see that run.
- The HTTP suite verified the same isolation for run IDs, lifecycle evidence, portfolio records, targets, and artifact downloads. It also verified the viewer's write restrictions and sign-out. Gateway fixtures verified pending approvals and downstream stage blocking. The earlier live Codex runs below provide the model and effort evidence.

## v0.6.0 prerelease verification

- The browser fixture accepted a description and confirmed intake, recovered from a failed first attempt, and released after five acceptance and regression cases passed in both the executable and packaged checks. It generated one epic, one feature, one story, two tasks, and five test cases. [Runnable fixture release](https://github.com/svmanikantakumar/nakshondev/releases/tag/v0.6.0)
- The suite exercised local agent handoffs, packaged browser HTTP actions, the MCP bridge, IDE configuration, Azure DevOps publication with simulated responses, and gateway gates including interrupted-operation recovery. The release commit passed CI on Windows and Linux. [GitHub Actions](https://github.com/svmanikantakumar/nakshondev/actions/runs/47558673530)
- For this milestone, the fixture and simulated provider responses substantiate workflow behavior. The live Codex runs below substantiate model and reasoning-effort use. A live Azure DevOps and cloud staging run is pending.

## Live Codex evidence

[MCP and HTTP integrations](integrations.md) share the same release workflow. An official MCP SDK client submitted a live Codex task, followed its second attempt through 9/9 executable and 9/9 packaged checks, and received the release and evidence download links after all three approvals.

[Custom JavaScript delivery evidence](javascript-evidence.md) records a live dependency scheduler generated from a browser description and verified in a standalone WebAssembly-backed package.

[Browser workspace evidence](browser-evidence.md) traces a plain-language request from intake to a downloadable release package using the integrated workspace.

[Follow-on sprint evidence](follow-up-evidence.md) shows a live release that carried the original acceptance contract forward through the modular integration interface.

**Run mode** Live Codex  
**Outcome** released  
**Run window (UTC)** 2026-12-05T09:06:25.122Z to 2026-12-05T09:06:52.580Z

## Lifecycle and model decisions

| Role | Stage | Requested model | Effort | Outcome | Input tokens | Output tokens |
| --- | --- | --- | --- | --- | ---: | ---: |
| architect | Backlog refinement and sprint planning | gpt-6.2-astra | high | completed | 17847 | 174 |
| developer | Implementation | gpt-6.2-sol | medium | completed | 18084 | 56 |
| testDeveloper | Executable test development | gpt-6.2-sol | medium | completed | 18065 | 103 |
| acceptanceTester | Acceptance testing | gpt-6.2-sol | medium | completed | 18297 | 46 |
| regressionTester | Regression testing | gpt-6.2-sol | medium | completed | 18305 | 48 |
| releaseTester | Release verification | gpt-6-luna | low | completed | 16493 | 43 |

The example profile allocates high effort to design, medium effort to implementation and behavioral review, and low effort to the bounded release review. The table records the requested configuration for each turn.

## Executable gates

- Attempt 1 passed 7/7 executable checks and received 3/3 tester approvals.
- Attempt 1 passed 7/7 checks through the packaged CLI in a separate process.

## Codex features exercised

- **Non-interactive Codex CLI** runs each role independently from the sprint coordinator.
- **Model and reasoning-effort selection** sets budgets per role and records each request.
- **JSONL event stream** captures turn completion and token usage where the CLI reports it.
- **Read-only sandbox and ephemeral sessions** constrain each role to proposing artifacts.
- **Agent handoffs** pass the architect’s design to implementation and share executable results with testers when the sprint reaches review.
- **Parallel role execution** overlaps the developer turns and the independent acceptance and regression reviews.
- **Repository instructions** document the platform’s own engineering workflow in `AGENTS.md`.

## Additional Codex workflow evidence

- Codex built-in review identified three issues in the parallel evidence workflow. The fixes preserve completed peer verdicts, record both model configurations in comparisons, and measure overlap at the invocation boundary.
- An isolated Git worktree at commit 02fbad8 reproduced all four integration tests and the fixture rework loop.
- The repository versions the [Sprint Evidence skill](../skills/sprint-evidence/SKILL.md) for repeatable report generation and verification.

## Earlier model and effort comparison

Both runs used the stock reorder brief and the parallel coordinator before packaged CLI verification was added. Each profile ran once.

| Requested profile | Outcome | Executable checks | Tester sign-offs | Elapsed |
| --- | --- | ---: | ---: | ---: |
| Astra high for architecture, Sol medium for implementation and behavioral review, Luna low for release review | Released | 7/7 | 3/3 | 30.2 s |
| Sol medium for all six roles | Release tester timed out twice | 8/8 | 2/3 | 201.0 s |

The owner-supplied acceptance examples were the same. The test developers generated different regression cases. Timing includes runner and provider behavior, so these two observations do not isolate a model effect.
