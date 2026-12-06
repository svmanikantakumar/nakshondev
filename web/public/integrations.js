import { workspacePath } from './workspace-path.js';

const pathInput = document.getElementById('bridge-path');
const pathHint = document.getElementById('bridge-path-hint');
const message = document.getElementById('bridge-message');
const api = location.origin;
const placeholder = '/absolute/path/to/Sprint-Foundry/integrations/mcp.mjs';
const copies = [...document.querySelectorAll('[data-copy]')];
const configs = new Map(copies.map(button => [
  button.dataset.copy, document.getElementById(`${button.dataset.copy}-config`)
]));

document.getElementById('bridge-api').textContent = api;

function bridgePath(checkout) {
  if (!checkout) return placeholder;
  const windows = /^[a-z]:[\\/]|^\\\\/i.test(checkout);
  if (!windows && !checkout.startsWith('/')) return null;
  const separator = windows && checkout.includes('\\') ? '\\' : '/';
  const root = checkout.replace(windows ? /[\\/]+$/ : /\/+$/, '');
  return [root, 'integrations', 'mcp.mjs'].join(separator);
}

function renderConfigs() {
  const checkout = pathInput.value.trim();
  const bridge = bridgePath(checkout);
  const invalid = bridge === null;
  pathInput.setAttribute('aria-invalid', String(invalid));
  pathHint.textContent = invalid
    ? 'Enter an absolute path, such as C:/Projects/Sprint-Foundry or /home/me/Sprint-Foundry.'
    : 'The path is used here to generate the configuration.';
  message.textContent = '';

  const common = {
    command: 'node',
    args: [bridge ?? placeholder],
    env: { SPRINT_FOUNDRY_API_URL: api }
  };
  const copilot = { type: 'stdio', ...common, tools: ['submit_task', 'get_task', 'list_tasks', 'list_targets'] };
  for (const [id, output] of configs) {
    const server = id === 'copilot' ? copilot : common;
    output.textContent = JSON.stringify({ mcpServers: { sprintFoundry: server } }, null, 2);
  }
  copies.forEach(button => { button.disabled = invalid; });
}

for (const button of copies) {
  button.addEventListener('click', async () => {
    const output = configs.get(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(output.textContent);
      message.textContent = pathInput.value.trim()
        ? 'Configuration copied.'
        : 'Template copied. Replace the placeholder with your absolute checkout path.';
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(output);
      selection?.removeAllRanges();
      selection?.addRange(range);
      message.textContent = 'Configuration selected. Use your usual copy shortcut.';
    }
  });
}

pathInput.addEventListener('input', renderConfigs);
renderConfigs();

const connectors = [...document.querySelectorAll('[data-connect]')];

function showBridge(button, state) {
  const status = document.getElementById(`${button.dataset.connect}-status`);
  button.disabled = !state?.available || Boolean(state.configured);
  button.textContent = state?.configured ? 'Configured' : 'Connect';
  status.textContent = state?.error ?? (state?.configured
    ? 'Configuration saved. Activate or reload the server in your editor.'
    : state?.available ? 'Detected on this machine.' : 'Editor not detected. Copy config is available for manual setup.');
}

async function bridgeRequest(body) {
  const response = await fetch(workspacePath('/api/ide-bridges'), body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  } : undefined);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'The bridge could not be configured.');
  return data;
}

for (const button of connectors) {
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { showBridge(button, await bridgeRequest({ id: button.dataset.connect })); }
    catch (error) { showBridge(button, { available: true, error: error.message }); }
  });
}

void bridgeRequest().then(states => {
  for (const button of connectors) showBridge(button, states.find(state => state.id === button.dataset.connect));
}).catch(error => {
  for (const button of connectors) showBridge(button, { error: error.message });
});
