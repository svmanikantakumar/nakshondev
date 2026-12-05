import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { evaluate, validateArtifact, validateBrief } from '../src/runtime/javascript.mjs';
import { javascriptProfile } from '../src/profiles/javascript.mjs';
import { createLocalArtifacts } from '../src/runtime/release.mjs';

const runChild = promisify(execFile);
const brief = {
  name: 'Inventory summary',
  goal: 'Summarize item counts and label empty inventories.',
  acceptance: [
    { input: { counts: [2, 3] }, expected: { total: 5, labels: [] } },
    { input: { counts: [] }, expected: { total: 0, labels: ['empty'] } },
    { input: { counts: [0] }, expected: { total: 0, labels: [] } }
  ]
};

test('JavaScript projects accept structured JSON inputs and return structured JSON outputs', async () => {
  const candidate = { source: `function solve({ counts }) {
    return { total: counts.reduce((total, count) => total + count, 0),
      labels: counts.length === 0 ? ['empty'] : [] };
  }` };
  await validateBrief(brief);
  await validateArtifact(brief, candidate);
  for (const { input, expected } of brief.acceptance) {
    assert.deepEqual(await evaluate(brief, candidate, input), expected);
  }
});

test('guest code has no Node globals or network primitives', async () => {
  const candidate = { source: `function solve() {
    return [
      typeof process, typeof require, typeof module, typeof Buffer,
      typeof fetch, typeof XMLHttpRequest, typeof WebSocket
    ];
  }` };
  assert.deepEqual(await evaluate(brief, candidate, null), Array(7).fill('undefined'));
});

test('equivalent JSON fields use the same case identity and expected result', () => {
  const first = { amount: 2, labels: ['packed', 'verified'] };
  const reordered = { labels: ['packed', 'verified'], amount: 2 };
  assert.equal(javascriptProfile.key(brief, { input: first }),
    javascriptProfile.key(brief, { input: reordered }));
  assert.equal(javascriptProfile.matches(first, reordered), true);
  assert.equal(javascriptProfile.matches(first, { ...first, labels: ['verified', 'packed'] }), false);
});

test('evaluations do not share guest state or reinterpret JSON property names', async () => {
  const candidate = { source: `function solve(input) {
    globalThis.executionCount = (globalThis.executionCount || 0) + 1;
    return { ownInputKey: Object.hasOwn(input, '__proto__'), count: globalThis.executionCount };
  }` };
  const input = JSON.parse('{"__proto__":"ordinary data"}');
  const expected = { ownInputKey: true, count: 1 };
  assert.deepEqual(await evaluate(brief, candidate, input), expected);
  assert.deepEqual(await evaluate(brief, candidate, input), expected);
});

test('the evaluator interrupts a nonterminating function', async () => {
  const evaluator = new URL('../src/runtime/javascript.mjs', import.meta.url).href;
  const script = `
    import assert from 'node:assert/strict';
    import { evaluate } from ${JSON.stringify(evaluator)};
    await assert.rejects(
      evaluate(${JSON.stringify(brief)}, { source: 'function solve() { while (true) {} }' }, null),
      /interrupt|timeout|timed out|time limit/i
    );
  `;
  await runChild(process.execPath, ['--input-type=module', '--eval', script], {
    timeout: 8000,
    windowsHide: true
  });
});

test('the evaluator rejects asynchronous and non-JSON results', async () => {
  for (const source of [
    'async function solve() { return 1; }',
    'function solve() { return undefined; }',
    'function solve() { return NaN; }',
    'function solve() { return { nested: [undefined] }; }',
    'function solve() { const value = {}; value.self = value; return value; }'
  ]) {
    await assert.rejects(evaluate(brief, { source }, null), undefined, source);
  }
});

test('the packaged runtime includes its dependencies and rejects a changed release manifest', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sprint-foundry-js-package-'));
  try {
    const artifacts = createLocalArtifacts(join(root, 'job'), javascriptProfile.id);
    await artifacts.initialize(brief);
    const candidate = { source: 'function solve({counts}) { return {total: counts.reduce((a,b) => a+b, 0), labels: counts.length ? [] : ["empty"]}; }' };
    const checks = brief.acceptance.map(example => ({ suite: 'acceptance', ...example }));
    const { handle, results } = await artifacts.verify({
      attempt: 1, brief, candidate, checks, acceptance: brief.acceptance
    });
    assert.deepEqual(results.map(result => result.actual), checks.map(check => check.expected));
    const manifest = join(handle.staged, 'service.json');
    const original = await readFile(manifest, 'utf8');
    await writeFile(manifest, original + '\n');
    await assert.rejects(artifacts.promote(handle), /manifest changed/);
    await writeFile(manifest, original);
    await artifacts.promote(handle);
    const { stdout } = await runChild(process.execPath, ['run.mjs', 'input.json'], {
      cwd: join(root, 'job', 'release'), timeout: 10_000, windowsHide: true
    });
    assert.deepEqual(JSON.parse(stdout).result, checks[0].expected);
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 125 });
  }
});
