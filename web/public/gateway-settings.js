import { workspacePath } from './workspace-path.js';

const element = id => document.getElementById(id);
const form = element('gateway-form');
const fields = form.elements;
const list = element('gateway-list');
const message = element('gateway-message');
const testButton = element('gateway-test');
const newButton = element('gateway-new');
const layers = ['frontend', 'backend', 'middleware', 'data'];
let targets = [];
let selected;
let editable = false;
let busy = false;
let dirty = false;

async function request(body) {
  const response = await fetch(workspacePath('/api/integrations'), body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  } : undefined);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'The settings request failed.');
  return result;
}

function renderList() {
  element('gateway-empty').hidden = targets.length > 0;
  list.replaceChildren(...targets.map(target => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = target.label;
    button.setAttribute('aria-pressed', String(target.id === selected?.id));
    button.disabled = busy;
    button.addEventListener('click', () => {
      message.textContent = '';
      select(target);
    });
    const status = document.createElement('small');
    status.textContent = target.credentialReady ? 'Credential ready' : 'Credential needed';
    item.append(button, status);
    return item;
  }));
}

function deploymentFields() {
  const deploy = Boolean(fields.deploymentProvider.value);
  element('gateway-environment').hidden = !deploy;
  fields.environment.required = deploy;
}

function select(target) {
  selected = target;
  dirty = false;
  form.reset();
  fields.label.value = target?.label ?? '';
  fields.id.value = target?.id ?? '';
  fields.id.readOnly = Boolean(target);
  fields.repositoryProvider.value = target?.repository.provider ?? 'azure-devops';
  fields.repositoryId.value = target?.repository.id ?? '';
  fields.ref.value = target?.repository.ref ?? 'main';
  fields.deploymentProvider.value = target?.deployment?.provider ?? '';
  fields.environment.value = target?.deployment?.environment ?? '';
  fields.url.value = target?.gateway?.url ?? '';
  element('gateway-credential-note').textContent = target?.credentialReady
    ? 'A token is configured. Leave blank to keep it, or enter a new token to replace it.'
    : 'Paste the bearer token issued by your delivery gateway. Add it before testing the connection.';
  for (const layer of layers) fields[layer].value = target?.capabilities?.[layer]?.join(', ') ?? '';
  element('gateway-editor-title').textContent = editable ? target ? 'Edit delivery target' : 'New delivery target' : 'Delivery target details';
  form.querySelector('.gateway-credential').hidden = !editable;
  deploymentFields();
  controls();
}

function controls() {
  for (const control of fields) control.disabled = busy || !editable;
  testControls();
  newButton.disabled = busy || !editable;
  renderList();
}

function testControls() {
  testButton.disabled = busy || dirty || !editable || !selected?.credentialReady;
}

async function perform(operation) {
  if (busy) return;
  busy = true;
  message.textContent = '';
  controls();
  try { await operation(); }
  catch (error) { message.textContent = error.message; }
  finally { busy = false; controls(); }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const value = name => fields[name].value.trim();
  const provider = value('deploymentProvider');
  const capabilities = Object.fromEntries(layers.map(layer => [layer, value(layer).split(',').map(name => name.trim()).filter(Boolean)])
    .filter(([, names]) => names.length));
  const target = {
    id: value('id'), label: value('label'),
    repository: { provider: value('repositoryProvider'), id: value('repositoryId'), ref: value('ref') },
    deployment: provider ? { provider, environment: value('environment') } : undefined,
    gateway: { url: value('url') }, capabilities
  };
  const token = value('gatewayToken') || undefined;
  void perform(async () => {
    const saved = await request({ action: 'save', target, token });
    targets = [...targets.filter(item => item.id !== saved.id), saved].sort((a, b) => a.label.localeCompare(b.label));
    select(saved);
    message.textContent = saved.credentialReady ? 'Target saved. Select Test connection to verify it.' : 'Target saved. Add a gateway token to test the connection.';
    window.dispatchEvent(new Event('delivery-targets-changed'));
  });
});

newButton.addEventListener('click', () => {
  message.textContent = '';
  select();
  fields.label.focus();
});
fields.deploymentProvider.addEventListener('change', deploymentFields);
form.addEventListener('input', () => {
  dirty = true;
  testControls();
});
testButton.addEventListener('click', () => void perform(async () => {
  await request({ action: 'test', id: selected.id });
  message.textContent = 'Gateway health check passed.';
}));

void perform(async () => {
  ({ targets, editable } = await request());
  if (!editable) message.textContent = 'A project owner can configure gateways in a live workspace.';
  select(targets[0]);
});
