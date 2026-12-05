const element = id => document.getElementById(id);
const controls = element('controls');
const controlGroup = element('control-group');
const fieldList = element('fields');
const actions = element('actions');
const workspace = element('workspace');
const errorPanel = element('error-panel');
const errorText = element('error');
const retry = element('retry');
const connection = element('connection');
const message = element('message');
const items = element('items');
const count = element('result-count');

let fields = [];
let busy = false;

function makeElement(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function showConnection(state, text) {
  connection.dataset.state = state;
  connection.textContent = text;
}

function showError(text, canRetry = false) {
  errorText.textContent = text;
  retry.hidden = !canRetry;
  errorPanel.hidden = !text;
}

async function request(path, options) {
  const response = await fetch(path, options);
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('The application returned an unreadable response.');
  }
  if (!response.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${response.status}).`);
  }
  return data;
}

function renderControls(ui) {
  const formFields = document.createDocumentFragment();
  fields = ui.fields.map((field, index) => {
    const wrapper = makeElement('div');
    wrapper.className = 'field';
    const input = makeElement('input');
    input.id = `app-field-${index}`;
    input.type = field.type;
    input.name = field.name;
    if (field.type === 'number') input.step = 'any';
    const label = makeElement('label', field.label);
    label.htmlFor = input.id;
    wrapper.append(label, input);
    formFields.append(wrapper);
    return { field, input };
  });
  fieldList.replaceChildren(formFields);

  const buttons = ui.actions.map(action => {
    const button = makeElement('button', action.label);
    button.type = 'submit';
    button.value = action.id;
    return button;
  });
  actions.replaceChildren(...buttons);
}

function renderResults(output) {
  message.textContent = output
    ? output.message || 'Action completed.'
    : 'Results will appear after you run an action.';
  const values = output?.items ?? [];
  items.replaceChildren(...values.map(value => makeElement('li', value)));
  items.hidden = values.length === 0;
  count.textContent = `${values.length} ${values.length === 1 ? 'item' : 'items'}`;
  count.hidden = !output;
}

async function connect() {
  if (busy) return;
  busy = true;
  retry.disabled = true;
  showConnection('loading', 'Connecting');
  try {
    const { ui, output } = await request('/api/app');
    if (!ui || typeof ui.title !== 'string' || !Array.isArray(ui.fields) || !Array.isArray(ui.actions)) {
      throw new Error('The application settings could not be loaded.');
    }
    document.title = ui.title;
    element('app-title').textContent = ui.title;
    element('app-description').textContent = ui.description ?? '';
    renderControls(ui);
    renderResults(output);
    showError('');
    workspace.hidden = false;
    showConnection('ready', 'Connected');
  } catch (error) {
    workspace.hidden = true;
    showConnection('offline', 'Disconnected');
    showError(error.message, true);
  } finally {
    retry.disabled = false;
    busy = false;
  }
}

function fieldValues() {
  return Object.fromEntries(fields.map(({ field, input }) => [
    field.name,
    field.type === 'number' && input.value !== '' ? input.valueAsNumber
      : field.type === 'number' ? null : input.value
  ]));
}

controls.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  const action = event.submitter?.value ?? actions.firstElementChild?.value;
  if (typeof action !== 'string') return;
  const values = fieldValues();
  busy = true;
  controlGroup.disabled = true;
  controls.setAttribute('aria-busy', 'true');
  showError('');
  try {
    const { output } = await request('/api/actions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, fields: values })
    });
    renderResults(output);
    showConnection('ready', 'Connected');
  } catch (error) {
    showError(error.message);
  } finally {
    controls.removeAttribute('aria-busy');
    controlGroup.disabled = false;
    busy = false;
    if (document.activeElement === document.body) event.submitter?.focus();
  }
});

retry.addEventListener('click', connect);
void connect();
