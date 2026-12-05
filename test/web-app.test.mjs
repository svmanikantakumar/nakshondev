import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createLocalArtifacts } from '../src/runtime/release.mjs';
import { validateTaskPlan } from '../src/delivery/task-plan.mjs';
import { webAppProfile } from '../src/profiles/web-app.mjs';
import { runSprint } from '../src/core/orchestrator.mjs';

test('an invalid UX design stops a browser project before implementation', async () => {
  const brief = {
    name: 'Continue form', goal: 'Show a confirmation',
    app: { initialState: null, ui: { title: 'Continue form', description: 'A simple flow',
      fields: [], actions: [{ id: 'continue', label: 'Continue' }] } },
    acceptance: [{ input: { state: null, action: 'continue', fields: {} },
      expected: { state: null, message: 'Done', items: [] } }]
  };
  const roles = [];
  const report = await runSprint({
    brief, profile: webAppProfile,
    artifacts: { initialize() {}, checkpoint() {}, verify() {}, promote() {} },
    async invoke(role, context) {
      roles.push(role);
      assert.equal(context.brief, brief);
      return { artifact: role === 'architect'
        ? { story: 'Continue', design: 'One action', tasks: ['Build', 'Verify'], risks: [] }
        : { journey: [] } };
    }
  });
  assert.equal(report.status, 'failed');
  assert.deepEqual(roles, ['architect', 'uxDesigner', 'uxDesigner']);
  assert.match(report.error, /UX design requires observable journey/);
});

test('a ledger test using text in a numeric field identifies the case and reports the valid input type', () => {
  const brief = { app: { ui: {
    fields: [{ name: 'description', type: 'text' }, { name: 'amount', type: 'number' }],
    actions: [{ id: 'addincome' }]
  } } };
  const testCase = {
    input: { state: [], action: 'addincome', fields: { description: 'Refund', amount: 'unknown' } },
    expected: { state: [], message: 'Enter a valid amount', items: [] }
  };
  assert.throws(() => webAppProfile.checkCases(brief, [testCase], 1),
    /case 1 field "amount" must be a number or null for blank/);
  testCase.input.fields.amount = null;
  assert.doesNotThrow(() => webAppProfile.checkCases(brief, [testCase], 1));
});

test('the browser profile packages calculator controls and verifies actions over HTTP', async () => {
  const app = { initialState: null, ui: {
    title: 'Calculator', description: 'Add and divide numbers',
    fields: [{ name: 'left', label: 'First number', type: 'number' },
      { name: 'right', label: 'Second number', type: 'number' }],
    actions: [{ id: 'add', label: 'Add' }, { id: 'divide', label: 'Divide' }]
  } };
  const example = (action, left, right, message) => ({
    input: { state: null, action, fields: { left, right } }, expected: { state: null, message, items: [] }
  });
  const acceptance = [example('add', 3, 4, '7'), example('divide', 7, 0, 'Cannot divide by zero'),
    example('add', null, 1, 'Enter two numbers')];
  const { projects: [{ brief, profile }] } = validateTaskPlan({
    projects: [{ profile: 'local-web-app', brief: { name: 'Calculator', goal: 'Add and divide', app, acceptance } }]
  });
  const candidate = { source: `function solve({state,action,fields:{left,right}}) {
    let message;
    if (left === null || right === null) message = 'Enter two numbers';
    else if (action === 'divide' && right === 0) message = 'Cannot divide by zero';
    else message = String(action === 'add' ? left + right : left / right);
    return {state,message,items:[]};
  }` };
  const root = await mkdtemp(join(tmpdir(), 'sf-web-app-'));
  try {
    const artifacts = createLocalArtifacts(join(root, 'job'), profile.id);
    await artifacts.initialize(brief);
    const { results, releaseCommand, handle } = await artifacts.verify({
      attempt: 1, brief, candidate, acceptance, checks: acceptance
    });
    assert.deepEqual(results.map(result => result.actual), acceptance.map(example => example.expected));
    assert.equal(releaseCommand, 'node serve.mjs');
    await artifacts.promote(handle);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 2 });
  }
});
