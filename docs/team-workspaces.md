# Team workspaces

Start team mode with `--teams` and a configuration file based on [examples/teams.json](../examples/teams.json). An operator provisions each organization and assigns one access key per membership. Sign in at the configured origin and choose an assigned project from the header. A user who belongs to several organizations uses a separate key for each one.

Define `projects` on an organization to isolate work within the tenant. Each project has its own runs, lifecycle evidence, artifacts, portfolio, and integration targets. A member's `projects` array grants access by project ID. String entries inherit the member's role. Entries such as `{"id":"customer","role":"viewer"}` set a role for that project. An owner with no explicit project assignments can access every project. Users can keep multiple projects open in different browser tabs.

| Role | Create deliveries | Revise portfolio | Publish items to Azure DevOps | Read tenant activity |
| --- | --- | --- | --- | --- |
| Owner | Yes | Yes | Yes | Yes |
| Member | Yes | Yes | | Yes |
| Viewer | | | | Yes |

Generate each key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` and set it in the backend environment using the member's `tokenEnv`. Share keys through your organization's credential distribution process. Omit keys from JSON configuration, URLs, and Git. Restart with a replacement key to rotate a membership. Browser sessions expire after eight hours or on logout. Each membership has one active browser session. API requests use `Authorization: Bearer <access-key>`.

Run `node web/start.mjs --demo --teams examples/teams.json` with the three example environment variables set to try the two organizations and their projects. The fixture demonstrates isolation and delivery without a provider account. Non-fixture delivery through team mode requires a repository gateway. Set `targets` in each project using the [gateway target schema](repository-delivery.md). Each project accepts an optional `azureDevOps` object with `organization`, `project`, `tokenEnv`, and optional `planId`, `suiteId`, `storyType`, and `autoPublish`. Use dedicated credentials for each project's provider connections.

Personal mode listens on loopback for one local operator. Team mode can sit behind a TLS reverse proxy that preserves the configured `Host` and forwards exclusively to the loopback listener. Use an `https://` origin for remote users. The application uses a host-only, HTTP-only, same-site session cookie, with the Secure attribute on HTTPS. Identity and tenant scope come from the session or access key on every request, including artifact downloads. [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)

Project-scoped HTTP calls include `?project=<id>` on workspace endpoints, including downloads. `GET /api/session` without a project returns the assigned projects. Same-host MCP clients set `SPRINT_FOUNDRY_API_TOKEN` and `SPRINT_FOUNDRY_PROJECT`. Team integrations are configured in the operator file. The global `--parallel-jobs` limit covers all organizations and projects.

Existing configurations without `projects` keep their single workspace per tenant and their existing data directory. Project-scoped configurations store new records under each tenant's `projects/<id>` directory. Introducing projects to an existing tenant requires an explicit migration of its previous work.

Team mode currently runs on one server process with local durable records and in-memory browser sessions. Production rollout still requires SSO, organization identity administration, shared durable queues and storage for replicas, audit retention, and verified tenant-specific execution environments.
