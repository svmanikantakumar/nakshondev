# Sprint Foundry

Sprint Foundry is a local AI delivery workspace. Describe the software you need in the browser. The planner derives acceptance examples and chooses a delivery profile. Workers implement and integrate the output, reviewers verify it, and the platform makes a runnable package available after release checks pass.

## Open the workspace

Use Node.js 22 or newer and an authenticated Codex CLI. Run `npm ci --ignore-scripts` followed by `npm start`, then open [Sprint Foundry on localhost](http://127.0.0.1:4173). Describe a task or choose **Use an example**, then select **Start delivery**. The run shows planning, development, integration checks, tester verdicts, and downloads when the release passes.

Every browser, HTTP, or MCP submission needs confirmed architecture intake. Select the frontend, backend, middleware and data stack, hosting model, deployment destination, and expected user scale. Enter **Platform chooses** to delegate a technology decision. In the browser, **Review setup** checks host tools and executor compatibility before **Approve and start**. If the selected stack needs a gateway, connect a matching target under Integrations and recheck setup. Cloud must match an existing deployment target. Enterprise and unlimited tiers require a repository target, and unlimited still requires a peak concurrency estimate for planning. Agent workers are configured separately from application users.

See [the enterprise delivery architecture](docs/enterprise-architecture.md) for stage ownership, evidence, platform boundaries, and production rollout criteria.

**Start delivery** opens **Lifecycle** for the new run. Use the stage navigation to open Planning, Technology selection, Architecture, UX design, Development, Integrations, Verification and validation, Production readiness, Deployment, or Post-deployment verification. Each view shows its own checks and approvals. Use **Workflow requirements** to inspect them before starting a run. [Stage ownership and execution](docs/enterprise-architecture.md)

A run creates its own epic, features, stories, tasks, and test cases. Open **Portfolio** from the run to review or revise those records. Azure DevOps publishing can run automatically when configured. [Portfolio and quality](docs/portfolio.md)

Use **team mode** for authenticated organizations and projects. Each project scopes runs, portfolio, artifacts, and targets and can assign owner, member, and viewer roles independently. [Team workspace setup](docs/team-workspaces.md)

**Max workers** controls concurrent turns for a job. Set the shared capacity and number of concurrent jobs with `node web/start.mjs --capacity 12 --parallel-jobs 3`. An intake plan can deliver up to four independent projects in one job. The built-in profiles cover numeric decisions, text pipelines, custom JavaScript over JSON data, and local browser apps with interactive forms. Requests that need capabilities outside the enabled profiles receive an explanation in the run.

The custom JavaScript runtime evaluates synchronous JSON-to-JSON functions in fresh QuickJS WebAssembly contexts with time, stack, and memory limits. Generated code has no host file system, network, Node.js APIs, or external packages. The build verifies the same source through the bundled Node.js CLI, and the released ZIP includes the runtime dependencies.

The local web app profile delivers interactive forms such as calculators. It generates labeled fields, action buttons, and a results panel, then verifies the packaged interface and actions through the running HTTP server. Extract a web-app release, run `node serve.mjs`, and open the address it prints. State is shared within one local app process and resets when that process stops.

To try the browser without Codex credentials, run `node web/start.mjs --demo` and choose **Use an example**. This fixture demonstrates a rejected first attempt and successful rework. The UI marks fixture and Codex runs separately.

## Run the sample

Use Node.js 22 or newer. Run `npm ci --ignore-scripts`, `npm test`, and `npm run demo`. The fixture demo requires no Codex credentials. An inclusive comparison first fails at the equality boundary, then a corrected rule set passes all five executable checks.

Run `node <printed-run-directory>/release/run.mjs examples/input.json` to execute the sample release. It returns `{"result":"reorder"}`.

## Run with Codex

Install and authenticate the Codex CLI. Create a JSON model profile with a `model` string set to a Codex model available to your account. Optionally override `model` and `effort` in objects keyed by the role names in [src/core/roles.mjs](src/core/roles.mjs). On Windows, point `CODEX_BIN` at the native Codex executable if `codex.exe` is unavailable on PATH.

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

The CLI accepts an owner-authored brief and acceptance examples. In the browser, the planner derives the acceptance examples from the description. All executable checks and all three tester approvals are required for release. Gate failures feed the next iteration, up to three attempts. Previously validated cases remain in the suite across attempts. A role gets one retry after its proposal fails validation or its turn times out. Other provider errors stop the sprint and are recorded. A release is written locally.

The developers and the independent acceptance and regression reviewers can work concurrently within the configured worker limit. The coordinator runs the staged package in a separate process for every acceptance and regression input. Reviewers can supply additional executable cases for a correction attempt. The release tester reviews the packaged results and prior verdicts. A passing package includes a sample input and instructions.

## Competition evidence

The [competition evidence pack](docs/codex-evidence.md) records a live six-agent sprint and the model comparison.

Each run writes an `evidence.json` file with the mode, role names, stage outputs, timestamps, requested models and reasoning levels, CLI-reported usage where available, test outcomes, tester decisions, and retrospective metrics. Fixture mode demonstrates the workflow. Run Codex mode to substantiate actual role and model usage for the competition. Review the evidence before publishing it, since the JSON can include project inputs and findings.

Run `node src/evidence.mjs <run-directory>/evidence.json` to generate the judge-facing Markdown report. The report omits project inputs, raw findings, and session identifiers. It lists completed stage runs, model and effort choices, gate results, and features planned for the final submission.

Use `examples/models-baseline.json` with the same brief to collect the single-model comparison. Pass the baseline run's `evidence.json` as a second argument to the report generator.

The [Sprint Evidence skill](skills/sprint-evidence/SKILL.md) describes the reusable Codex workflow for generating and verifying the submission evidence.

## Integrate with another platform

Use the [integration guide](docs/integrations.md) to connect VS Code Copilot, Google Antigravity, or a direct HTTP client to the workspace job API.

See the [development guide](docs/development.md) for module ownership, local verification, and release steps. The [gateway contract](docs/repository-delivery.md) covers repository delivery and deployment integrations.

The [enterprise readiness criteria](docs/enterprise-readiness.md) track the tested capabilities and the remaining release gates.

Import `runSprint` from `sprint-foundry` in an ESM host. The core uses JavaScript data and promises, so it can run inside a web worker, service, or job without launching the CLI. The host supplies the agent invoker and artifact adapter. Node.js hosts can use `codexRunner` from `sprint-foundry/codex` and `createLocalArtifacts` from `sprint-foundry/local-artifacts`.

Pass a `profile` to supply project-specific brief and artifact validation, case identity, evaluation, result comparison, and agent instructions. The exported `decisionProfile`, `textProfile`, `javascriptProfile`, and `webAppProfile` show the contract. The profile and artifact adapter can target a different runtime while preserving the sprint and release gates.

| Interface | Host supplies |
| --- | --- |
| `invoke(role, context)` | The agent turn. Return `{ artifact, threadId?, usage? }`. |
| `artifacts.initialize(brief)` | Allocate storage for this sprint. |
| `artifacts.checkpoint(snapshot)` | Persist or publish a detached JSON-compatible evidence snapshot. Calls are serialized. |
| `artifacts.verify(context)` | Stage a candidate, execute the supplied checks in order, and return `{ handle, releaseCommand, results }`. Each result has `actual` or `error`. |
| `artifacts.promote(handle)` | Publish the verified candidate after every gate passes. |

`runSprint({ brief, invoke, artifacts, configuration, previousAcceptance })` returns the terminal sprint report. A host can add queueing, progress displays, object storage, or release automation through these interfaces. Model configuration and previous acceptance examples are optional. The built-in delivery profile implements numeric decision services.

For example, a Node.js worker can assemble the same adapters the CLI uses:

```js
import { runSprint } from 'sprint-foundry';
import { codexRunner } from 'sprint-foundry/codex';
import { createLocalArtifacts } from 'sprint-foundry/local-artifacts';

export function deliver(brief, directory, configuration) {
  return runSprint({
    brief,
    configuration,
    mode: 'codex',
    invoke: codexRunner(configuration),
    artifacts: createLocalArtifacts(directory)
  });
}
```

The `configuration` object records the requested model and reasoning effort for each role. Pass the same settings to the actual agent adapter. An existing service can supply its own invoker and replace the artifact adapter without changing sprint gates.

To start a follow-on sprint from a prior release, run:

```sh
node src/cli.mjs codex examples/brief-follow-up.json examples/models.json --previous <prior-run>/release/service.json
```

Prior acceptance examples are reused as compatibility checks, included in packaged verification, and carried into the new release. The CLI accepts release files from earlier versions that store acceptance examples under `brief.acceptance`.
