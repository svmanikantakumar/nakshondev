import { workspacePath } from './workspace-path.js';

const byId = id => document.getElementById(id);
const form = byId('portfolio-form');
const fields = byId('editor-fields');
const create = byId('create-item');
const publish = byId('publish-item');
const publishHint = byId('publish-hint');
const message = byId('portfolio-message');
const tree = byId('portfolio-tree');
const stepGroup = byId('test-steps');
const stepList = byId('step-list');
const addStep = byId('add-step');
const control = name => form.elements.namedItem(name);
const runId = new URLSearchParams(location.search).get('run');

const parentTypes = {
  epic: [],
  feature: ['epic'],
  story: ['feature'],
  task: ['story'],
  'test-case': ['story', 'task']
};
const typeNames = { epic: 'Epic', feature: 'Feature', story: 'Story', task: 'Task', 'test-case': 'Test case' };
const statusNames = { draft: 'Draft', ready: 'Ready', 'in-progress': 'In progress', done: 'Done' };
const syncNames = {
  pending: 'Pending sync',
  published: 'Published',
  'suite-pending': 'Test suite pending',
  'review-required': 'Review required'
};

let items = new Map();
let azureDevOps = false;
let canEdit = true;
let canPublish = true;
let editingId;
let dirty = false;
let loading = true;
let busy = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function request(action) {
  const options = action ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action)
  } : {};
  const response = await fetch(workspacePath('/api/portfolio'), options);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? `Portfolio request failed (${response.status}).`);
  if (!data) throw new Error('The portfolio returned an unreadable response.');
  return data;
}

function setMessage(text, failed = false) {
  message.textContent = text;
  message.dataset.state = failed ? 'error' : '';
}

function syncLabel(item) {
  const parts = [
    item.remoteId ? `ADO #${item.remoteId}` : '',
    azureDevOps || item.remoteId ? syncNames[item.syncStatus] ?? '' : ''
  ];
  return parts.filter(Boolean).join(' · ');
}

function renderTree() {
  const roots = [];
  const children = new Map();
  const visible = [...items.values()].filter(item => !runId || item.source?.jobId === runId);
  const visibleIds = new Set(visible.map(item => item.id));
  for (const item of visible) {
    if (!visibleIds.has(item.parentId)) {
      roots.push(item);
    } else {
      const siblings = children.get(item.parentId) ?? [];
      siblings.push(item);
      children.set(item.parentId, siblings);
    }
  }
  const seen = new Set();
  function renderItem(item) {
    if (seen.has(item.id)) return null;
    seen.add(item.id);
    const row = element('li');
    const button = element('button', undefined, 'portfolio-item');
    button.type = 'button';
    button.dataset.id = item.id;
    button.setAttribute('aria-pressed', String(editingId === item.id));
    button.append(element('strong', item.title));
    const meta = element('span', undefined, 'portfolio-item-meta');
    meta.append(element('span', typeNames[item.type] ?? item.type, 'portfolio-item-type'),
      element('span', statusNames[item.status] ?? item.status));
    const sync = syncLabel(item);
    if (sync) meta.append(element('span', sync));
    button.append(meta);
    button.addEventListener('click', () => {
      if (!busy && editingId !== item.id) {
        edit(item.id);
        control('title').focus();
      }
    });
    row.append(button);
    const descendants = (children.get(item.id) ?? []).map(renderItem).filter(Boolean);
    if (descendants.length) {
      const group = element('ul');
      group.append(...descendants);
      row.append(group);
    }
    return row;
  }
  const rows = roots.map(renderItem).filter(Boolean);
  for (const item of visible) {
    const row = renderItem(item);
    if (row) rows.push(row);
  }
  tree.replaceChildren(...rows);
  tree.hidden = rows.length === 0;
  byId('backlog-empty').hidden = rows.length > 0;
  byId('backlog-empty').textContent = runId ? 'This run has no work items yet.' : 'Work items appear here as your runs are planned.';
}

function renderParents(selected = '') {
  const select = control('parentId');
  const allowed = parentTypes[control('type').value];
  const none = element('option', 'No parent');
  none.value = '';
  const options = [none];
  for (const item of items.values()) {
    if (!allowed.includes(item.type)) continue;
    const option = element('option', `${typeNames[item.type]} · ${item.title}`);
    option.value = item.id;
    options.push(option);
  }
  select.replaceChildren(...options);
  select.value = options.some(option => option.value === selected) ? selected : '';
  select.disabled = allowed.length === 0 || Boolean(items.get(editingId)?.remoteId);
  byId('portfolio-parent').hidden = allowed.length === 0;
}

function renumberSteps() {
  const rows = [...stepList.children];
  for (const [index, row] of rows.entries()) {
    row.querySelector('.portfolio-step-heading span').textContent = `Step ${index + 1}`;
    const remove = row.querySelector('button');
    remove.disabled = rows.length === 1;
    remove.setAttribute('aria-label', `Remove step ${index + 1}`);
  }
  addStep.disabled = rows.length >= 30;
}

function appendStep(step = {}) {
  const item = element('li', undefined, 'portfolio-step');
  const heading = element('div', undefined, 'portfolio-step-heading');
  const remove = element('button', 'Remove', 'portfolio-secondary');
  remove.type = 'button';
  remove.addEventListener('click', () => {
    item.remove();
    renumberSteps();
    addStep.focus();
    markDirty();
  });
  heading.append(element('span'), remove);
  const pair = element('div', undefined, 'portfolio-step-fields');
  for (const [key, title] of [['action', 'Action'], ['expected', 'Expected result']]) {
    const label = element('label', title);
    const area = element('textarea');
    area.name = key;
    area.rows = 2;
    area.required = true;
    area.maxLength = 1000;
    area.value = step[key] ?? '';
    label.append(area);
    pair.append(label);
  }
  item.append(heading, pair);
  stepList.append(item);
  renumberSteps();
  return item;
}

function renderSteps() {
  const active = control('type').value === 'test-case';
  stepGroup.hidden = !active;
  stepGroup.disabled = !active;
  if (active && stepList.childElementCount === 0) appendStep();
}

function renderActions() {
  fields.disabled = loading || busy || !canEdit || Boolean(runId && !editingId);
  create.disabled = loading || busy || !canEdit;
  create.hidden = Boolean(runId) || !canEdit;
  const item = items.get(editingId);
  const parent = items.get(item?.parentId);
  let hint = '';
  if (!canPublish) hint = canEdit ? 'A workspace owner can publish work items.' : 'You have read-only access.';
  else if (!azureDevOps) hint = 'Configure Azure DevOps before publishing work items.';
  else if (!item) hint = 'Save the work item before publishing.';
  else if (dirty) hint = 'Save your changes before publishing.';
  else if (item.syncStatus === 'review-required') hint = 'Review the previous Azure DevOps create attempt before retrying.';
  else if (parent && !parent.remoteId) hint = 'Publish the parent work item first.';
  else if (item.syncStatus === 'published') hint = 'This version is published.';
  publish.disabled = loading || busy || Boolean(hint);
  publishHint.textContent = hint;
  publishHint.hidden = !hint;
  publish.textContent = item?.syncStatus === 'suite-pending' ? 'Finish test suite sync' : 'Publish to Azure DevOps';
}

function markDirty() {
  dirty = true;
  renderActions();
}

function edit(id) {
  const item = items.get(id);
  editingId = item?.id;
  dirty = false;
  byId('editor-title').textContent = item ? `Edit ${typeNames[item.type].toLowerCase()}` : 'New work item';
  const sync = item ? syncLabel(item) : '';
  byId('editor-sync').textContent = sync;
  byId('editor-sync').hidden = !sync;
  control('type').value = item?.type ?? 'epic';
  control('type').disabled = Boolean(item);
  control('status').value = item?.status ?? 'draft';
  control('title').value = item?.title ?? '';
  control('description').value = item?.description ?? '';
  renderParents(item?.parentId);
  stepList.replaceChildren();
  for (const step of item?.steps ?? []) appendStep(step);
  renderSteps();
  renderTree();
  renderActions();
  setMessage('');
}

function readEditor() {
  const type = control('type').value;
  const parentId = control('parentId').value;
  return {
    ...(editingId ? { id: editingId } : {}),
    type,
    title: control('title').value.trim(),
    description: control('description').value.trim(),
    status: control('status').value,
    ...(parentId ? { parentId } : {}),
    ...(type === 'test-case' ? {
      steps: [...stepList.children].map(row => ({
        action: row.querySelector('[name="action"]').value.trim(),
        expected: row.querySelector('[name="expected"]').value.trim()
      }))
    } : {})
  };
}

async function refresh() {
  const data = await request();
  if (!Array.isArray(data.items)) throw new Error('The portfolio returned an unreadable work item list.');
  items = new Map(data.items.map(item => [item.id, item]));
  azureDevOps = data.azureDevOps === true;
  canEdit = data.canEdit !== false;
  canPublish = data.canPublish !== false;
  byId('ado-connection').textContent = azureDevOps ? 'Azure DevOps configured' : 'Azure DevOps not configured';
}

async function update(payload) {
  if (busy) return;
  busy = true;
  renderActions();
  setMessage('');
  try {
    const item = await request(payload);
    if (typeof item?.id !== 'string') throw new Error('The portfolio did not return the work item.');
    items.set(item.id, item);
    edit(item.id);
    setMessage(payload.action === 'save' ? 'Work item saved.' : 'Work item published to Azure DevOps.');
  } catch (error) {
    if (payload.action === 'publish') {
      try {
        await refresh();
        edit(payload.id);
      } catch {
        // Preserve the currently displayed record if refresh also fails.
      }
    }
    setMessage(error.message, true);
  } finally {
    busy = false;
    renderActions();
  }
}

create.addEventListener('click', () => {
  edit();
  control('title').focus();
});
control('type').addEventListener('change', () => {
  renderParents(control('parentId').value);
  renderSteps();
});
form.addEventListener('input', markDirty);
form.addEventListener('change', markDirty);
addStep.addEventListener('click', () => {
  appendStep().querySelector('textarea').focus();
  markDirty();
});
form.addEventListener('submit', event => {
  event.preventDefault();
  const item = readEditor();
  if (!item.title || item.steps?.some(step => !step.action || !step.expected)) {
    setMessage('Enter a title and fill in both fields for each test step.', true);
    return;
  }
  void update({ action: 'save', item });
});
publish.addEventListener('click', () => {
  if (!publish.disabled && editingId) void update({ action: 'publish', id: editingId });
});

async function start() {
  try {
    byId('all-items').hidden = !runId;
    await refresh();
    loading = false;
    edit(runId ? [...items.values()].find(item => item.source?.jobId === runId && item.type === 'epic')?.id : undefined);
  } catch (error) {
    byId('ado-connection').textContent = 'Portfolio unavailable';
    byId('backlog-empty').textContent = 'Work items could not be loaded.';
    const notice = byId('portfolio-error');
    notice.hidden = false;
    notice.textContent = error.message;
  } finally {
    byId('backlog').setAttribute('aria-busy', 'false');
  }
}

void start();
