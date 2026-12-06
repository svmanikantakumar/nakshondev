import { workspacePath } from './workspace-path.js';

const element = id => document.getElementById(id);

function node(tag, title, className) {
  const result = document.createElement(tag);
  if (title) result.textContent = title;
  if (className) result.className = className;
  return result;
}

function settingsLink() {
  const link = node('a', 'Configure delivery targets');
  link.href = workspacePath('/integrations');
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

function summary(draft) {
  const section = node('section');
  const stack = node('dl', null, 'check-list');
  for (const [label, value] of [
    ['Frontend', draft.intake.frontend], ['Backend', draft.intake.backend], ['Middleware', draft.intake.middleware],
    ['Data', draft.intake.data], ['Hosting', `${draft.intake.hosting} · ${draft.intake.provider} · ${draft.intake.environment}`],
    ['Scale', `${draft.intake.scale} · ${draft.intake.peakUsers} peak users`], ['Testing', draft.intake.testing],
    ['Max workers', String(draft.workers)]
  ]) {
    const row = node('div');
    row.append(node('dt', label), node('dd', value));
    stack.append(row);
  }
  section.append(node('h3', 'Delivery choices'), stack);
  return section;
}

function hostChecks(checks) {
  const section = node('section');
  section.append(node('h3', 'Tools on this host'));
  if (!checks.length) {
    section.append(node('p', 'There is no built-in host check for the selected stack. Check its toolchain on the delivery target.'));
    return section;
  }
  const list = node('ul', null, 'setup-checks');
  for (const check of checks) {
    const labels = { detected: 'Detected', missing: 'Missing', unverified: 'Could not verify' };
    const item = node('li');
    item.append(node('strong', check.title), node('span', [labels[check.status], check.detail].filter(Boolean).join(' · ')));
    if (check.setupUrl) {
      const setup = node('a', `Set up ${check.title}`);
      setup.href = check.setupUrl;
      setup.target = '_blank';
      setup.rel = 'noopener';
      item.append(setup);
    }
    list.append(item);
  }
  section.append(list);
  return section;
}

function deliveryPaths(data, draft, select) {
  const section = node('section');
  section.append(node('h3', 'Delivery executor'));
  const list = node('ul', null, 'setup-checks');
  for (const entry of [{ ...data.local, id: undefined, label: 'Local delivery' }, ...data.targets]) {
    const item = node('li');
    const selected = draft.targetId === entry.id;
    item.append(node('strong', entry.label), node('span', entry.reason ?? (entry.connected ? 'Gateway reachable' :
      entry.id ? entry.capabilitiesDeclared ? 'Stack checked against declared capabilities' : 'Gateway validates this stack at Technology selection'
        : 'Supported by the built-in profiles')));
    if (selected) item.append(node('span', 'Selected', 'setup-selected'));
    else if (entry.ready) {
      const choose = node('button', `Use ${entry.label}`, 'copy-button');
      choose.type = 'button';
      choose.addEventListener('click', () => select(entry.id));
      item.append(choose);
    }
    list.append(item);
  }
  section.append(list);
  if (!data.local.ready || data.targets.some(target => !target.ready)) {
    const guide = node('ol');
    const first = node('li');
    first.append(settingsLink(), document.createTextNode(' with the repository, gateway URL, and credential reference.'));
    guide.append(first, node('li', 'Declare the supported stack and test the connection. In team mode, ask the workspace operator to configure the project target.'),
      node('li', 'Return here, select Check again, and choose the matching executor.'));
    section.append(node('h3', 'Complete repository setup'), guide);
  }
  return section;
}

export function setupReview({ check, start }) {
  const dialog = element('setup-review');
  const status = element('setup-status');
  const results = element('setup-results');
  const back = element('setup-back');
  const retry = element('setup-refresh');
  const confirm = element('setup-confirm');
  let draft;
  let submitting = false;
  let version = 0;

  async function update(refresh = false) {
    const current = ++version;
    status.textContent = 'Checking tools and integrations…';
    retry.disabled = confirm.disabled = true;
    const choices = summary(draft);
    results.replaceChildren(choices);
    try {
      const data = await check({ intake: draft.intake, targetId: draft.targetId, refresh });
      if (current !== version || !dialog.open) return;
      results.append(hostChecks(data.checks), deliveryPaths(data, draft, targetId => {
        draft.targetId = targetId;
        void update();
      }));
      const selected = draft.targetId === undefined ? data.local : data.targets.find(target => target.id === draft.targetId);
      confirm.disabled = !selected?.ready;
      const ready = data.local.ready || data.targets.some(target => target.ready);
      status.textContent = selected?.ready ? 'Review these choices before starting.' : ready
        ? 'Choose a ready executor.' : 'No compatible executor is ready. Follow the setup steps below.';
    } catch (error) {
      if (current === version && dialog.open) status.textContent = error.message;
    } finally {
      if (current === version) retry.disabled = false;
    }
  }

  retry.addEventListener('click', () => void update(true));
  back.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (submitting) event.preventDefault(); });
  confirm.addEventListener('click', async () => {
    submitting = true;
    confirm.disabled = retry.disabled = back.disabled = true;
    status.textContent = 'Starting delivery…';
    try {
      await start({ ...draft, intake: { ...draft.intake, confirmed: true } });
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submitting = false;
      retry.disabled = back.disabled = false;
    }
  });

  return request => {
    draft = request;
    dialog.showModal();
    return update();
  };
}
