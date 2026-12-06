import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { createApiClient } from '../src/integrations/api-client.mjs';

const tools = [
  {
    name: 'submit_task', description: 'Start delivery after asking the user to review and confirm the complete architecture and deployment intake.',
    inputSchema: {
      type: 'object', additionalProperties: false, required: ['description', 'intake'],
      properties: { description: { type: 'string', minLength: 1, maxLength: 12000 },
        workers: { type: 'integer', minimum: 1 }, targetId: { type: 'string' }, intake: {
          type: 'object', additionalProperties: false,
          required: ['frontend', 'backend', 'middleware', 'data', 'hosting', 'provider', 'environment', 'scale', 'peakUsers', 'confirmed'],
          properties: {
            frontend: { type: 'string' }, backend: { type: 'string' }, middleware: { type: 'string' },
            data: { type: 'string' }, environment: { type: 'string' },
            hosting: { enum: ['standalone', 'cloud'] },
            provider: { enum: ['local', 'aws', 'google-cloud', 'azure-government', 'gcc', 'custom'] },
            scale: { enum: ['standalone', 'small', 'medium', 'enterprise', 'unlimited'] },
            testing: { enum: ['native', 'azure-test-plans', 'gateway'] },
            peakUsers: { type: 'integer', minimum: 1 },
            confirmed: { const: true, description: 'True only after the user confirms the selected values.' }
          }
        } }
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
  },
  {
    name: 'list_targets', description: 'List configured repository and deployment targets.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false }
  }
];

function summary(job) {
  const { id, status, description, workers, targetId, createdAt, updatedAt, error, report, artifacts, intake } = job;
  return {
    id, status, description: description?.slice(0, 240), workers, targetId, intake, createdAt, updatedAt, error,
    mode: report?.mode, artifacts,
    stages: report?.stages?.map(({ role, stage, status, evidence }) => ({ role, stage, status, evidence })),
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
  const api = createApiClient(process.env.SPRINT_FOUNDRY_API_URL, { token: process.env.SPRINT_FOUNDRY_API_TOKEN,
    project: process.env.SPRINT_FOUNDRY_PROJECT });
  const server = new Server({ name: 'sprint-foundry', version: '1.0.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const args = params.arguments ?? {};
    try {
      let value;
      switch (params.name) {
        case 'submit_task':
          value = await api.submit(args.description, args.workers, args.targetId, args.intake);
          break;
        case 'get_task':
          value = summary(await api.get(args.id));
          break;
        case 'list_tasks':
          value = { jobs: (await api.list()).slice(0, 25).map(summary) };
          break;
        case 'list_targets':
          value = { targets: await api.targets() };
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
