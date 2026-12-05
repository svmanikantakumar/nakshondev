# Sprint Foundry development

Use Node.js 22 or newer and clone the repository into a writable checkout.

```sh
npm ci --ignore-scripts
npm test
npm run demo
node web/start.mjs --demo
```

Open [the demo workspace](http://127.0.0.1:4173), select **Use an example**, confirm intake, and start delivery. Inspect the failed first attempt and the passing retry in **Runs**. Download the packaged result and open its linked backlog in **Portfolio**. Demo mode uses fixtures and needs no editor, cloud, or Codex credentials.

## Module ownership

| Directory | Responsibility |
| --- | --- |
| `src/core` | Sprint orchestration, acceptance, intake, and role contracts |
| `src/delivery` | Planning, job coordination, capacity limits, and repository stage gates |
| `src/profiles` | Brief validation, case identity, and profile-specific agent instructions |
| `src/runtime` | Evaluators, artifact verification, and ZIP packaging |
| `src/web-app` | Packaged web application template and executable HTTP verifier |
| `src/work-management` | Native work-item persistence and delivery backlog generation |
| `src/integrations` | HTTP client, Codex invocation, model configuration, and Azure DevOps adapter |
| `web` | Loopback HTTP server, durable job state, local configuration, and page assets |
| `integrations` | MCP bridge and editor configuration examples |
| `test` | Contract, release, job, and integration tests |

The package export names stay stable. Embed the sprint coordinator using the package root and inject agent invocation and artifact handling. Add behavior through a profile when the coordinator's lifecycle already fits. Add Git, provider CI, or deployment support through the documented gateway. [Integration guide](integrations.md) and [Gateway contract](repository-delivery.md)

Test the authenticated path with the [two-tenant fixture](team-workspaces.md). Its API acceptance test covers cross-tenant visibility, download access, viewer permissions, and sign-out.

## Verify and publish a release

1. Run `npm test`, `npm run demo`, and `git diff --check` from the repository root. GitHub Actions runs the suite and fixture on Windows and Linux.
2. Start the workspace and submit the example through confirmed intake. Check the generated epic, feature, story, tasks, and test cases. Run the downloaded release using its included instructions.
3. For a provider-ready release, test the configured gateway against a staging repository and deployment. Verify the actual commit, CI run, artifact digest, case results, approvals, and deployed endpoint. Use a separate Azure DevOps test project to verify publishing.
4. Record the tested scope in the release notes. Generate sanitized evidence Markdown with `npm run evidence -- <run-directory>/evidence.json` and review it before publishing. Keep tokens, local settings, and raw run files out of Git.
