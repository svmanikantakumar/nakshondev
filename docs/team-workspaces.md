# Team workspaces

Start team mode with `--teams` and a configuration file based on [examples/teams.json](../examples/teams.json). An operator provisions each tenant and assigns one access key per membership. Sign in at the configured origin with the key for the tenant you want to use. Multiple users of a tenant share its portfolio and runs. A user who belongs to several tenants uses a separate key for each one.

| Role | Create deliveries | Revise portfolio | Publish items to Azure DevOps | Read tenant activity |
| --- | --- | --- | --- | --- |
| Owner | Yes | Yes | Yes | Yes |
| Member | Yes | Yes | | Yes |
| Viewer | | | | Yes |

Generate each key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` and set it in the backend environment using the member's `tokenEnv`. Share keys through your organization's credential distribution process. Omit keys from JSON configuration, URLs, and Git. Restart with a replacement key to rotate a membership. Browser sessions expire after eight hours or on logout. Each membership has one active browser session. API requests use `Authorization: Bearer <access-key>`.

Run `node web/start.mjs --demo --teams examples/teams.json` with the three example environment variables set to try the two tenants. The fixture demonstrates isolation and delivery without a provider account. Non-fixture team delivery requires a tenant-scoped repository gateway. Set `targets` on the tenant using the [gateway target schema](repository-delivery.md). An operator owns provisioned targets and credentials. Each tenant also accepts an optional `azureDevOps` object with `organization`, `project`, `tokenEnv`, and optional `planId`, `suiteId`, `storyType`, and `autoPublish`. Use a dedicated `SPRINT_FOUNDRY_ADO_TOKEN_` variable for each tenant connection.

Personal mode listens on loopback for one local operator. Team mode can sit behind a TLS reverse proxy that preserves the configured `Host` and forwards exclusively to the loopback listener. Use an `https://` origin for remote users. The application uses a host-only, HTTP-only, same-site session cookie, with the Secure attribute on HTTPS. Identity and tenant scope come from the session or access key on every request, including artifact downloads. [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

Each tenant uses separate storage for runs, artifacts, and the portfolio. Team-mode integrations are configured in the operator file. Local IDE configuration remains a personal-mode capability. Same-host MCP clients can connect to a team workspace using `SPRINT_FOUNDRY_API_TOKEN` in their client environment. The global `--parallel-jobs` limit covers all tenants.

Team mode currently runs on one server process with local durable records and in-memory browser sessions. Production rollout still requires SSO, organization identity administration, shared durable queues and storage for replicas, audit retention, and verified tenant-specific execution environments.
