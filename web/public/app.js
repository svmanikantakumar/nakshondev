import { readIntake } from './intake.js';

const element = id => document.getElementById(id);
if (location.pathname === '/' && ['#runs', '#integrations'].includes(location.hash)) {
  location.replace('/' + location.hash.slice(1));
}
const form = element('task-form');
const description = element('description');
const workers = element('workers');
const workerValue = element('worker-value');
const target = element('target');
const targetField = element('target-field');
const targetHint = element('target-hint');
let exampleDescription = '';
const launch = element('launch');
const formMessage = element('form-message');
const connection = element('connection');
const runCount = element('run-count');
const runList = element('run-list');
const detail = element('run-detail');
const notice = element('activity-notice');
const announcement = element('run-announcement');
const phases = [...document.querySelectorAll('[data-phase]')];
const empty = detail?.firstElementChild;
const terminal = new Set(['released', 'failed', 'blocked', 'completed']);
const clock = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

let jobs = [];
let selectedId = new URLSearchParams(location.search).get('id');
let activeJob;
let listSignature;
let detailSignature;
let announcedStatus;
let engineMode;
let repositoryRequired = false;
let intakeReview;
let refreshVersion = 0;
const deliveryTargets = new Map();

function node(tag, className, text) {
  const created = document.createElement(tag);
  if (className) created.className = className;
  if (text !== undefined && text !== null) created.textContent = text;
  return created;
}

function caption(value = 'pending') {
  const words = String(value).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function providerName(provider) {
  if (provider === 'github') return 'GitHub';
  if (provider === 'gitlab') return 'GitLab';
  return typeof provider === 'string' && provider ? caption(provider) : '';
}

function updateTargetHint() {
  const selected = deliveryTargets.get(target.value);
  if (!selected) {
    const { hosting, scale } = readIntake(form);
    targetHint.textContent = hosting === 'cloud' || ['enterprise', 'unlimited'].includes(scale)
      ? 'Choose a configured repository target that matches these requirements.' : 'Build and verify a local release.';
    return;
  }
  const repository = [providerName(selected.repository?.provider), selected.repository?.ref].filter(Boolean).join(' ');
  const deployment = [providerName(selected.deployment?.provider), selected.deployment?.environment].filter(Boolean).join(' ');
  targetHint.textContent = [repository, deployment].filter(Boolean).join(' · ');
}

function matchTargets() {
  if (!form) return;
  const { hosting, provider, environment, scale, testing } = readIntake(form);
  const required = repositoryRequired || hosting === 'cloud' || ['enterprise', 'unlimited'].includes(scale) || testing !== 'native';
  for (const option of target.options) {
    if (!option.value) {
      option.disabled = required;
      option.textContent = required ? 'Choose a delivery target' : 'Local prototype';
      continue;
    }
    const deployment = deliveryTargets.get(option.value)?.deployment;
    option.disabled = hosting === 'cloud'
      ? deployment?.provider !== provider || deployment?.environment !== environment
      : hosting === 'standalone' && Boolean(deployment);
  }
  if (target.selectedOptions[0]?.disabled) target.value = '';
  target.required = required;
  targetField.hidden = !required && deliveryTargets.size === 0;
  updateTargetHint();
}

function reviewSnapshot() {
  return JSON.stringify({ description: description.value.trim(), workers: workers.value,
    targetId: target.value, intake: readIntake(form) });
}

async function configureTargets() {
  try {
    const available = await request('/api/targets');
    if (!Array.isArray(available)) return;
    const previous = target?.value;
    deliveryTargets.clear();
    target?.querySelectorAll('option').forEach(option => { if (option.value) option.remove(); });
    for (const entry of available) {
      if (typeof entry?.id !== 'string' || !entry.id || typeof entry.label !== 'string'
        || !entry.label || deliveryTargets.has(entry.id)) continue;
      deliveryTargets.set(entry.id, entry);
      const providers = [
        providerName(entry.repository?.provider), providerName(entry.deployment?.provider)
      ].filter(Boolean);
      const option = node('option', '', [entry.label, ...new Set(providers)].join(' · '));
      option.value = entry.id;
      target?.append(option);
    }
    if (targetField) {
      if (deliveryTargets.has(previous)) target.value = previous;
      matchTargets();
    }
    if (activeJob) renderDetail(activeJob);
  } catch {
    // Local delivery remains available when this server does not offer repository targets.
  }
}

function statusBadge(status) {
  const badge = node('span', 'status', caption(status));
  badge.dataset.state = status ?? 'pending';
  return badge;
}

function setConnection(state) {
  connection.dataset.state = state;
  const mode = engineMode === 'fixture' ? ' · Fixture' : engineMode === 'codex' ? ' · Codex' : '';
  connection.querySelector('span').textContent = state === 'connected' ? `Connected${mode}` : 'Disconnected';
}

async function request(path, options) {
  const response = await fetch(path, { headers: { Accept: 'application/json' }, ...options });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof body?.error === 'string' ? body.error : `Request failed (${response.status}).`;
    throw new Error(message);
  }
  if (body === null) throw new Error('The workspace returned an unreadable response.');
  return body;
}

function displayTime(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? clock.format(date) : '';
}

function titleFor(job) {
  return job.report?.project || job.title || job.description || 'Delivery run';
}

function renderRuns() {
  const signature = JSON.stringify([selectedId, jobs.map(job => [job.id, titleFor(job), job.status, job.createdAt])]);
  if (signature === listSignature) return;
  listSignature = signature;
  runCount.textContent = `${jobs.length} ${jobs.length === 1 ? 'run' : 'runs'}`;
  const focusedId = runList.contains(document.activeElement) ? document.activeElement.dataset.id : undefined;
  const fragment = document.createDocumentFragment();
  let nextFocus;
  for (const job of jobs) {
    const item = node('li');
    const button = node('button', 'run-button');
    button.type = 'button';
    button.dataset.id = job.id;
    if (focusedId === job.id) nextFocus = button;
    if (job.id === selectedId) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => selectRun(job.id));

    const summary = node('span', 'run-summary');
    summary.append(node('span', 'run-title', titleFor(job)));
    const time = displayTime(job.createdAt);
    if (time) summary.append(node('span', 'run-time', time));
    button.append(summary, statusBadge(job.status));
    item.append(button);
    fragment.append(item);
  }
  runList.replaceChildren(fragment);
  nextFocus?.focus({ preventScroll: true });
}

function selectRun(id) {
  if (selectedId === id) return;
  selectedId = id;
  activeJob = undefined;
  announcedStatus = undefined;
  renderRuns();
  renderDetail(jobs.find(job => job.id === id));
  void refresh();
}

function currentPhase(job) {
  if (job?.status === 'released') return 3;
  if (job?.status === 'verifying') return 2;
  const stages = job?.report?.stages;
  if (Array.isArray(stages) && stages.some(stage => /test|verif/i.test(stage.role ?? '') && stage.role !== 'testDeveloper')) return 2;
  if (job?.status === 'running') return 1;
  if (job?.status === 'planning') return 0;
  return -1;
}

function renderFlow(job) {
  const current = currentPhase(job);
  phases.forEach((phase, index) => {
    phase.classList.toggle('is-current', index === current);
    phase.classList.toggle('is-complete', index < current);
    if (index === current) phase.setAttribute('aria-current', 'step');
    else phase.removeAttribute('aria-current');
  });
}

function renderStages(stages) {
  const section = node('section', 'detail-section');
  section.append(node('h4', '', 'Delivery stages'));
  const list = node('ol', 'stages');
  for (const stage of stages) {
    const item = node('li', 'stage');
    const label = node('div');
    label.append(node('div', 'stage-name', stage.stage || stage.name || caption(stage.role || 'Work item')));
    if (stage.role && stage.stage) label.append(node('div', 'stage-role', caption(stage.role)));
    if (stage.error) label.append(node('div', 'stage-error', stage.error));
    if (stage.role === 'uxDesigner' && stage.status === 'completed' && stage.artifact) {
      const design = node('details', 'stage-evidence');
      design.append(node('summary', '', 'UX design decisions'));
      for (const [group, title] of [['journey', 'User journey'], ['states', 'Interface states'], ['accessibility', 'Accessibility']]) {
        if (!Array.isArray(stage.artifact[group])) continue;
        const values = node('ul');
        for (const choice of stage.artifact[group]) values.append(node('li', '', choice));
        design.append(node('strong', '', title), values);
      }
      label.append(design);
    }
    if (stage.subStages?.length || stage.approvals?.length) {
      const evidence = node('details', 'stage-evidence');
      evidence.append(node('summary', '', 'Checks and approvals'));
      const checks = node('ul');
      for (const record of [...(stage.subStages ?? []), ...(stage.approvals ?? [])]) {
        const status = caption(record.status);
        checks.append(node('li', '', [caption(record.id ?? record.role), status,
          record.reviewer, record.evidence].filter(Boolean).join(' · ')));
      }
      evidence.append(checks);
      label.append(evidence);
    }
    item.append(label, statusBadge(stage.status));
    list.append(item);
  }
  section.append(list);
  return section;
}

function renderChecks(iteration) {
  const suites = [
    ['Executable', iteration?.checks],
    ['Packaged', iteration?.packageChecks]
  ].filter(([, checks]) => Array.isArray(checks) && checks.length);
  if (!suites.length) return null;
  const section = node('section', 'detail-section');
  const list = node('dl', 'check-suites');
  for (const [label, checks] of suites) {
    const passed = checks.filter(check => check.passed === true).length;
    list.append(node('dt', '', label), node('dd', '', `${passed} of ${checks.length} passed`));
  }
  section.append(node('h4', '', 'Latest checks'), list);
  return section;
}

function renderArtifacts(files) {
  const section = node('section', 'detail-section');
  const list = node('ul', 'artifacts');
  for (const file of files) {
    if (typeof file?.url !== 'string' || typeof file.name !== 'string') continue;
    let url;
    try {
      url = new URL(file.url, location.origin);
    } catch {
      continue;
    }
    if (url.origin !== location.origin || !['http:', 'https:'].includes(url.protocol)) continue;
    const item = node('li', 'artifact');
    const link = node('a', '', file.name);
    link.href = url.href;
    link.download = '';
    const arrow = node('span', '', '↓');
    arrow.setAttribute('aria-hidden', 'true');
    link.append(arrow);
    item.append(link);
    list.append(item);
  }
  if (!list.childElementCount) return null;
  section.append(node('h4', '', 'Deliverables'), list);
  return section;
}

function renderDetail(job) {
  let stages = job?.report?.stages;
  if (!Array.isArray(stages)) stages = [];
  const files = Array.isArray(job?.artifacts) ? job.artifacts : [];
  const iteration = Array.isArray(job?.report?.iterations) ? job.report.iterations.at(-1) : undefined;
  const targetLabel = job?.target?.label || deliveryTargets.get(job?.targetId)?.label;
  const signature = JSON.stringify([
    job?.id, job?.status, job?.description, job?.workers, job?.error, titleFor(job ?? {}),
    targetLabel, job?.intake,
    job?.report?.error, stages.map(stage => [stage.stage, stage.name, stage.role, stage.status,
      stage.error, stage.subStages, stage.approvals, stage.role === 'uxDesigner' && stage.artifact]),
    iteration?.checks?.map(check => check.passed), iteration?.packageChecks?.map(check => check.passed), files
  ]);
  if (signature === detailSignature) return;
  detailSignature = signature;
  renderFlow(job);
  if (!job) {
    detail.replaceChildren(empty);
    return;
  }
  if (announcedStatus !== job.status) {
    announcedStatus = job.status;
    announcement.textContent = `Selected delivery run is ${caption(job.status).toLowerCase()}.`;
  }
  const wrapper = node('div', 'detail-content');
  const header = node('div', 'detail-header');
  header.append(node('h3', '', titleFor(job)), statusBadge(job.status));
  wrapper.append(header);
  const meta = [
    job.workers && `${job.workers} max ${job.workers === 1 ? 'worker' : 'workers'}`,
    targetLabel,
    displayTime(job.createdAt)
  ].filter(Boolean).join(' · ');
  if (meta) wrapper.append(node('p', 'detail-meta', meta));
  const body = node('div', 'detail-body');
  if (job.intake) {
    const intake = job.intake;
    const architecture = node('section', 'detail-section');
    architecture.append(node('h4', '', 'Confirmed architecture'));
    const table = node('dl', 'check-list');
    for (const [label, value] of [
      ['Frontend', intake.frontend], ['Backend', intake.backend], ['Middleware', intake.middleware],
      ['Data', intake.data], ['Deployment', `${caption(intake.provider)} · ${intake.environment}`],
      ['Testing', caption(intake.testing ?? 'native')],
      ['Scale', `${intake.scale === 'unlimited' ? 'No fixed cap' : caption(intake.scale)} · ${intake.peakUsers} peak concurrent users`]
    ]) {
      const row = node('div');
      row.append(node('dt', '', label), node('dd', '', value));
      table.append(row);
    }
    architecture.append(table);
    body.append(architecture);
  }
  const error = job.error || job.report?.error;
  if (error) body.append(node('p', 'detail-error', error));
  const backlog = job.report?.backlog;
  if (backlog?.count) {
    const section = node('section', 'detail-section');
    section.append(node('h4', '', 'Work items'));
    const link = node('a', '', `Open ${backlog.count} work items in Portfolio`);
    link.href = `/portfolio?run=${encodeURIComponent(job.id)}`;
    section.append(link);
    if (backlog.published !== undefined) section.append(node('p', '', `${backlog.published} published to Azure DevOps`));
    for (const failure of backlog.failures ?? []) section.append(node('p', 'detail-error', failure.message));
    body.append(section);
  }
  const lifecycle = node('a', '', 'Open lifecycle evidence');
  lifecycle.href = `/lifecycle?id=${encodeURIComponent(job.id)}`;
  body.append(lifecycle);
  if (stages.length) body.append(renderStages(stages));
  else if (!terminal.has(job.status)) {
    const section = node('section', 'detail-section');
    section.append(node('p', '', job.status === 'queued' ? 'Waiting for an available worker.' : 'Preparing the first delivery stage.'));
    body.append(section);
  }
  const checks = renderChecks(iteration);
  if (checks) body.append(checks);
  const outputs = renderArtifacts(files);
  if (outputs) body.append(outputs);
  wrapper.append(body);
  detail.replaceChildren(wrapper);
}

async function refresh() {
  const version = ++refreshVersion;
  let listed = false;
  try {
    const entries = await request('/api/jobs');
    if (version !== refreshVersion) return;
    if (!Array.isArray(entries)) throw new Error('The workspace returned an unreadable run list.');
    listed = true;
    jobs = entries;
    if (!selectedId && jobs.length) selectedId = jobs[0].id;
    renderRuns();
    setConnection('connected');
    notice.textContent = '';
    if (!selectedId) {
      renderDetail(undefined);
      return;
    }
    const requestedId = selectedId;
    if (!activeJob) {
      renderDetail(jobs.find(job => job.id === requestedId));
      detail.setAttribute('aria-busy', 'true');
    }
    const job = await request(`/api/jobs/${encodeURIComponent(requestedId)}`);
    if (version !== refreshVersion || requestedId !== selectedId) return;
    activeJob = job;
    renderDetail(job);
  } catch (error) {
    if (version !== refreshVersion) return;
    if (!listed) setConnection('offline');
    notice.textContent = error.message;
  } finally {
    if (version === refreshVersion) detail.setAttribute('aria-busy', 'false');
  }
}

function updateWorkers() {
  workerValue.value = workers.value;
  workers.setAttribute('aria-valuetext', `${workers.value} ${workers.value === '1' ? 'worker' : 'workers'}`);
}

async function configure() {
  try {
    const { mode, maxWorkers, defaultWorkers, sampleDescription, repositoryRequired: required } = await request('/api/config');
    if (typeof sampleDescription === 'string') exampleDescription = sampleDescription;
    engineMode = mode;
    repositoryRequired = Boolean(required);
    matchTargets();
    if (workers) {
      const priorDefault = workers.defaultValue;
      if (Number.isInteger(maxWorkers) && maxWorkers >= 1) workers.max = maxWorkers;
      if (workers.value === priorDefault && Number.isInteger(defaultWorkers) && defaultWorkers >= 1) {
        workers.value = defaultWorkers;
      }
      updateWorkers();
    }
    setConnection('connected');
  } catch {
    // Older servers can run the form with the defaults declared in the page.
  }
}

workers?.addEventListener('input', updateWorkers);
target?.addEventListener('change', updateTargetHint);
if (workers) updateWorkers();

element('example')?.addEventListener('click', () => {
  description.value = exampleDescription || 'Build a tool that trims and lowercases titles, then replaces whitespace runs with hyphens.';
  const defaults = { frontend: 'Platform chooses', backend: 'Node.js', middleware: 'None',
    data: 'In memory', hosting: 'standalone', provider: 'local', environment: 'Local machine',
    scale: 'standalone', testing: 'native', peakUsers: '1' };
  for (const [key, value] of Object.entries(defaults)) form.elements.namedItem(key).value = value;
  form.elements.namedItem('confirmed').checked = false;
  matchTargets();
  description.focus();
});

form?.addEventListener('input', event => {
  const confirmation = form.elements.namedItem('confirmed');
  if (event.target !== confirmation) confirmation.checked = false;
  if (event.target.name === 'hosting') {
    const provider = form.elements.namedItem('provider');
    if (event.target.value === 'standalone') provider.value = 'local';
    else if (provider.value === 'local') provider.value = '';
  }
  matchTargets();
  if (event.target === confirmation && confirmation.checked) intakeReview = reviewSnapshot();
});

form?.addEventListener('submit', async event => {
  if (event.defaultPrevented) return;
  event.preventDefault();
  const text = description.value.trim();
  if (!text) {
    formMessage.textContent = 'Enter a task description.';
    description.focus();
    return;
  }
  if (intakeReview !== reviewSnapshot()) {
    form.elements.namedItem('confirmed').checked = false;
    formMessage.textContent = 'The delivery choices changed. Review and confirm them again.';
    form.elements.namedItem('confirmed').focus();
    return;
  }
  launch.disabled = true;
  formMessage.textContent = '';
  try {
    const workerLimit = Number(workers.value);
    const targetId = target.value;
    const job = await request('/api/jobs', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: text, workers: workerLimit, intake: readIntake(form),
        ...(targetId ? { targetId } : {}) })
    });
    if (typeof job?.id !== 'string' || job.id.length === 0) throw new Error('The workspace did not return a run ID.');
    location.assign(`/runs?id=${encodeURIComponent(job.id)}`);
  } catch (error) {
    formMessage.textContent = error.message;
  } finally {
    launch.disabled = false;
  }
});

async function poll() {
  await refresh();
  setTimeout(poll, activeJob && !terminal.has(activeJob.status) ? 1000 : 2800);
}

void configure();
void configureTargets();
window.addEventListener('delivery-targets-changed', configureTargets);
if (detail) void poll();
