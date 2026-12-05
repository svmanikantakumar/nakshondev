import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { requireThat } from '../runtime/contracts.mjs';

const parents = { epic: [], feature: ['epic'], story: ['feature'], task: ['story'], 'test-case': ['story', 'task'] };
const statuses = new Set(['draft', 'ready', 'in-progress', 'done']);
const now = () => new Date().toISOString();

function text(value, limit, label, required = true) {
  requireThat(typeof value === 'string' && value.length <= limit && (!required || value.trim()), `Invalid ${label}.`);
  return value.trim();
}

export async function createPortfolio({ path, azureDevOps }) {
  let records = [];
  try { records = JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const items = new Map(records.map(item => [item.id, item]));
  let pending = Promise.resolve();

  function serialize(work) {
    const result = pending.then(work);
    pending = result.catch(() => {});
    return result;
  }

  async function persistAll(next) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path + '.tmp', JSON.stringify([...next.values()], null, 2) + '\n', { mode: 0o600 });
    await rename(path + '.tmp', path);
    for (const [id, item] of next) items.set(id, item);
  }

  async function persist(item) {
    await persistAll(new Map(items).set(item.id, item));
    return structuredClone(item);
  }

  function fields(input, previous, parent) {
    requireThat(input && Object.hasOwn(parents, input.type), 'Choose a valid work item type.');
    requireThat(!input.id || previous?.type === input.type, 'The existing item and work item type must match.');
    requireThat(statuses.has(input.status), 'Choose a valid work item status.');
    requireThat(!input.parentId || (parent && parents[input.type].includes(parent.type)), 'Choose a parent of an allowed work item type.');
    let steps;
    if (input.type === 'test-case') {
      requireThat(Array.isArray(input.steps) && input.steps.length > 0 && input.steps.length <= 30,
        'A test case needs one to thirty steps.');
      steps = input.steps.map(step => ({
        action: text(step?.action, 1000, 'test step action'),
        expected: text(step?.expected, 1000, 'test step expected result')
      }));
    }
    return { type: input.type, title: text(input.title, 240, 'title'),
      description: text(input.description ?? '', 12_000, 'description', false),
      status: input.status, parentId: input.parentId || undefined, steps };
  }

  return {
    list: () => ({ items: structuredClone([...items.values()]), azureDevOps: Boolean(azureDevOps) }),
    save(input) {
      return serialize(async () => {
        const previous = input?.id ? items.get(input.id) : undefined;
        const values = fields(input, previous, items.get(input?.parentId));
        requireThat(!previous?.remoteId || values.parentId === previous.parentId, 'The parent of an Azure DevOps item is fixed after publication.');
        return persist({
          ...previous, ...values, id: previous?.id ?? randomUUID(),
          manuallyRevised: previous?.source ? true : undefined,
          syncStatus: previous?.syncStatus === 'review-required' ? 'review-required' : 'pending',
          createdAt: previous?.createdAt ?? now(), updatedAt: now()
        });
      });
    },
    recordDelivery(jobId, drafts) {
      return serialize(async () => {
        const found = new Map([...items.values()].filter(item => item.source?.jobId === jobId)
          .map(item => [item.source.key, item]));
        const next = new Map(items);
        const seen = new Set();
        const result = [];
        let changed = false;
        for (const draft of drafts) {
          requireThat(typeof draft.key === 'string' && draft.key.length > 0 && !seen.has(draft.key), 'Duplicate delivery backlog entry.');
          seen.add(draft.key);
          const previous = found.get(draft.key);
          const parent = draft.parentKey ? found.get(draft.parentKey) : undefined;
          requireThat(!draft.parentKey || parent, 'A delivery backlog parent is missing.');
          const values = fields({ ...draft, id: previous?.id, parentId: parent?.id }, previous, parent);
          let item = previous;
          if (!item) {
            item = { ...values, id: randomUUID(), source: { jobId, key: draft.key },
              syncStatus: 'pending', createdAt: now(), updatedAt: now() };
          } else if (!item.manuallyRevised && (item.status !== values.status
            || item.title !== values.title || item.description !== values.description)) {
            item = { ...item, title: values.title, description: values.description,
              status: values.status, updatedAt: now() };
          }
          changed ||= item !== previous;
          next.set(item.id, item);
          found.set(draft.key, item);
          result.push(item);
        }
        if (changed) await persistAll(next);
        return structuredClone(result);
      });
    },
    publish(id) {
      return serialize(async () => {
        requireThat(azureDevOps, 'Configure Azure DevOps before publishing.');
        let item = items.get(id);
        requireThat(item, 'Work item not found.');
        if (item.syncStatus === 'published') return structuredClone(item);
        requireThat(item.syncStatus !== 'review-required', 'Check the previous Azure DevOps create attempt before retrying.');
        const parent = items.get(item.parentId);
        requireThat(!parent || parent.remoteId, 'Publish the parent work item first.');
        if (item.syncStatus !== 'suite-pending') {
          if (!item.remoteId) item = await persist({ ...item, syncStatus: 'review-required' });
          let remoteId;
          try { remoteId = await azureDevOps.publish(item, parent?.remoteId); }
          catch (error) {
            if (!item.remoteId && error.definitelyNotApplied) await persist({ ...item, syncStatus: 'pending' });
            throw error;
          }
          item = await persist({ ...item, remoteId,
            syncStatus: item.type === 'test-case' ? 'suite-pending' : 'published' });
        }
        if (item.syncStatus === 'suite-pending') {
          await azureDevOps.attachTestCase(item.remoteId);
          item = await persist({ ...item, syncStatus: 'published' });
        }
        return item;
      });
    }
  };
}
