# Sprint Foundry integrations

The browser, MCP clients, and direct HTTP clients share the same local delivery queue. Submit a description from any client, then use its job ID to check progress and retrieve a verified release.

Open **Integrations → IDE bridges** and select **Connect** for a detected editor. Sprint Foundry registers its MCP bridge in the editor’s native user configuration and verifies the saved entry. Activate or reload the server in the editor and complete any trust prompts there. **Copy config** is available when detection fails, another checkout owns the bridge entry, or the existing configuration uses an unsupported file format.

## Start the backend

From the platform checkout, run `npm ci --ignore-scripts` and `npm start`. The default API origin is `http://127.0.0.1:4173`. Use `node web/start.mjs --demo` for the provided example without a Codex sign-in. The backend uses the configured Codex models for live delivery, regardless of which client submits a task.

## VS Code with GitHub Copilot

Add the entry from [the Copilot configuration example](../integrations/copilot.mcp.example.json) to the workspace-root `.mcp.json` or the native Copilot user file. Replace the placeholder with the absolute path to the bridge in the Sprint Foundry checkout. For a Windows path, use forward slashes or escape the backslashes in JSON. Start the server from the Copilot MCP controls and allow the tools you want to use. [VS Code MCP configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration)

## Google Antigravity

Open **MCP Servers** in the agent panel, select **Manage MCP Servers**, then **View raw config**. Merge [the Antigravity configuration example](../integrations/antigravity.mcp.example.json) into `mcp_config.json` and replace the path placeholder. Match the API origin to the port used by Sprint Foundry. [Antigravity MCP documentation](https://antigravity.google/docs/mcp/?tab=ide#getting-started-by-surface)

## MCP tools

| Tool | Purpose |
| --- | --- |
| `submit_task` | Submit a description and user-confirmed architecture intake, with an optional worker limit and target ID. Returns a job ID. |
| `get_task` | Read status, stages, test counts, approvals, and available downloads for a job ID. |
| `list_tasks` | List the 25 most recent delivery jobs. |
| `list_targets` | List repository and deployment targets. Pass a target ID to `submit_task` for repository work. |

Use `SPRINT_FOUNDRY_API_URL` in the MCP configuration to reach another port on the same host.

## Direct HTTP and Node.js access

| Request | Purpose |
| --- | --- |
| `GET /api/config` | Get the run mode and worker limits. |
| `GET /api/targets` | List available [repository delivery targets](repository-delivery.md). |
| `POST /api/delivery-options` | Review `{ intake, targetId?, refresh? }` before confirming a task. Returns host tool checks, local delivery support, and project-scoped targets with compatibility and selected gateway health. |
| `POST /api/jobs` | Send JSON with `description`, confirmed `intake`, and optional `workers` and `targetId`. Returns HTTP 202 and an ID. |
| `GET /api/jobs` | List delivery jobs. |
| `GET /api/jobs/{id}` | Get the current report and verified artifact links. |
| `GET /api/jobs/{id}/artifacts/{index}` | Download a released artifact using the link from the job response. |

```js
import { createApiClient } from 'sprint-foundry/api';

const api = createApiClient('http://127.0.0.1:4173');
const intake = {
  frontend: 'None', backend: 'Node.js', middleware: 'None', data: 'In memory',
  hosting: 'standalone', provider: 'local', environment: 'Local machine',
  scale: 'small', peakUsers: 10, confirmed: true
};
const { id } = await api.submit('Build a dependency scheduler for JSON job lists.', 3, undefined, intake);
console.log(await api.get(id));
```

The server listens on loopback. Personal clients connect from the same host. In team mode, send a member key in `Authorization: Bearer <access-key>` or set `SPRINT_FOUNDRY_API_TOKEN` for a same-host MCP client. For a project-scoped workspace, include `?project=<id>` with HTTP requests, pass `{ token, project }` to `createApiClient`, or set `SPRINT_FOUNDRY_PROJECT` for MCP. The browser supports a configured HTTPS reverse proxy for remote access. [Team workspace setup](team-workspaces.md)
