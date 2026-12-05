import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createApiClient } from '../src/api-client.mjs';

const tools = [
  {
    name: 'submit_task', description: 'Start an autonomous Sprint Foundry delivery from the user’s description.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['description'],
      properties: { description: { type: 'string', minLength: 1, maxLength: 12000 },
        workers: { type: 'integer', minimum: 1 } }
    },
    annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false }
  },
  {
    name: 'get_task', description: 'Read a delivery’s status, verification outcomes, and available release downloads.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string' } }
    },
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  {
    name: 'list_tasks', description: 'List the most recent Sprint Foundry delivery jobs.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }
];

function summary(job) {
  const { id, status, description, workers, createdAt, updatedAt, error, report, artifacts } = job;
  return {
    id, status, description: description?.slice(0, 240), workers, createdAt, updatedAt, error,
    mode: report?.mode, artifacts,
    stages: report?.stages?.map(({ role, stage, status }) => ({ role, stage, status })),
    iterations: report?.iterations?.map(iteration => ({
      attempt: iteration.attempt,
      checked: iteration.checks?.length,
      passed: iteration.checks?.filter(check => check.passed).length,
      packaged: iteration.packageChecks?.length,
      packagedPassed: iteration.packageChecks?.filter(check => check.passed).length,
      approvals: iteration.reviews?.filter(review => review.approved).length
    }))
  };
}

try {
  const api = createApiClient(process.env.SPRINT_FOUNDRY_API_URL);
  const server = new Server({ name: 'sprint-foundry', version: '1.0.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const args = params.arguments ?? {};
    try {
      let value;
      switch (params.name) {
        case 'submit_task':
          value = await api.submit(args.description, args.workers);
          break;
        case 'get_task':
          value = summary(await api.get(args.id));
          break;
        case 'list_tasks':
          value = { jobs: (await api.list()).slice(0, 25).map(summary) };
          break;
        default:
          throw new Error('Unknown Sprint Foundry tool.');
      }
      return { content: [{ type: 'text', text: JSON.stringify(value) }] };
    } catch (error) {
      const message = error.cause?.code === 'ECONNREFUSED'
        ? 'Sprint Foundry is not running at the configured local API URL.' : error.message;
      return { isError: true, content: [{ type: 'text', text: message }] };
    }
  });
  await server.connect(new StdioServerTransport());
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
