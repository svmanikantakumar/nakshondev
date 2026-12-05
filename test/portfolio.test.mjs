import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAzureDevOps } from '../src/integrations/azure-devops.mjs';
import { createPortfolio } from '../src/work-management/portfolio.mjs';

test('native stories and test cases publish to Azure DevOps with a traceable link and suite membership', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sf-portfolio-'));
  const path = join(root, 'portfolio.json');
  const requests = [];
  const azureDevOps = createAzureDevOps({
    organization: 'example', project: 'Delivery', token: 'mock-token', planId: 2, suiteId: 3
  }, async (url, options) => {
    assert.equal(new URL(url).hostname, 'dev.azure.com');
    assert.equal(options.redirect, 'error');
    requests.push({ url, method: options.method, body: JSON.parse(options.body) });
    if (url.includes('/testplan/')) return new Response(null, { status: 204 });
    return Response.json({ id: 100 + requests.length });
  });
  try {
    const portfolio = await createPortfolio({ path, azureDevOps });
    const story = await portfolio.save({ type: 'story', title: 'Verify access', status: 'ready' });
    const check = await portfolio.save({ type: 'test-case', title: 'Access denied', status: 'ready', parentId: story.id,
      steps: [{ action: 'Open a restricted view', expected: 'Show access denied' }] });
    await assert.rejects(portfolio.publish(check.id), /parent/);
    assert.equal((await portfolio.publish(story.id)).remoteId, 101);
    assert.equal((await portfolio.publish(check.id)).remoteId, 102);
    assert.match(requests[0].url, /workitems\/\$User%20Story/u);
    assert.ok(requests[1].body.some(operation => operation.value?.url?.endsWith('/workitems/101')));
    assert.ok(requests[1].body.some(operation => operation.path.endsWith('.Steps')
      && operation.value.includes('Show access denied')));
    assert.deepEqual(requests[2].body, [{ workItem: { id: 102 } }]);
    const reopened = await createPortfolio({ path, azureDevOps });
    assert.equal((await reopened.publish(check.id)).remoteId, 102);
    assert.equal(requests.length, 3);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
