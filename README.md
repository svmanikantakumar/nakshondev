# Sprint Foundry

Sprint Foundry takes an Agile story and an acceptance contract through planning, implementation, testing, rework, and a runnable release. The first version delivers decision services that map numeric inputs to named outcomes using ordered rules.

## Run the sample

Use Node.js 22 or newer. Run `npm test` and `npm run demo`. The fixture demo runs without credentials or dependencies. An inclusive comparison first fails at the equality boundary, then a corrected rule set passes all five executable checks.

Run `node <printed-run-directory>/release/run.mjs examples/input.json` to execute the sample release. It returns `{"result":"reorder"}`.

## Run with Codex

Install and authenticate the Codex CLI. Create a JSON model profile with a `model` string set to a Codex model available to your account. Optionally override `model` and `effort` in objects keyed by the role names in [src/roles.mjs](src/roles.mjs). On Windows, point `CODEX_BIN` at the native Codex executable if `codex.exe` is unavailable on PATH.

Run `node src/cli.mjs codex examples/brief.json examples/models.json`. Adjust the sample profile to match the models available to your account. Set `SPRINT_FOUNDRY_RUNS` to choose the default output directory for runs.

Each role gets a separate non-interactive Codex session in a temporary read-only working directory. Choose models that support the requested reasoning levels. The default effort is high for architectural design, medium for implementation and behavioral review, and low for release checklist review.

| Role | Responsibility |
| --- | --- |
| Architect | Refine the story, plan sprint tasks, and record design decisions and risks |
| Developer 1 | Implement the ordered decision rules |
| Developer 2 | Independently write executable regression cases |
| Tester 1 | Review acceptance coverage and results |
| Tester 2 | Review regression coverage and boundary behavior |
| Tester 3 | Verify release readiness |

The product owner supplies the brief and acceptance examples. All executable checks and all three tester approvals are required for release. Gate failures feed the next iteration, up to three attempts. The independently developed test suite stays fixed across those attempts. A role gets one retry after its proposal fails validation or its turn times out. Other provider errors stop the sprint and are recorded. A release is written locally.

The developers work concurrently from the approved plan. Acceptance and regression reviewers run concurrently after executable checks. The coordinator then runs the staged package in a separate Node.js process for every acceptance and regression input. The release tester reviews those results and the other testers’ verdicts. A passing package is promoted to `release/` with a sample input and instructions. The coordinator waits for every in-flight role to finish before reporting a terminal failure.

## Competition evidence

The [competition evidence pack](docs/codex-evidence.md) records a live six-agent sprint and the model comparison.

Each run writes an `evidence.json` file with the mode, role names, stage outputs, timestamps, requested models and reasoning levels, CLI-reported usage where available, test outcomes, tester decisions, and retrospective metrics. Fixture mode demonstrates the workflow. Run Codex mode to substantiate actual role and model usage for the competition. Review the evidence before publishing it, since the JSON can include project inputs and findings.

Run `node src/evidence.mjs <run-directory>/evidence.json` to generate the judge-facing Markdown report. The report omits project inputs, raw findings, and session identifiers. It lists completed stage runs, model and effort choices, gate results, and features planned for the final submission.

Use `examples/models-baseline.json` with the same brief to collect the single-model comparison. Pass the baseline run's `evidence.json` as a second argument to the report generator.

The [Sprint Evidence skill](skills/sprint-evidence/SKILL.md) describes the reusable Codex workflow for generating and verifying the submission evidence.
