import { buildSummary, buildStage, buildStageNav } from './lifecycle-panel.js';
import { workspacePath } from './workspace-path.js';

const byId = id => document.getElementById(id);
const picker = byId('delivery-run');
const layout = byId('lifecycle-layout');
const panel = byId('lifecycle-view');
const nav = byId('lifecycle-stages');
const summary = byId('lifecycle-summary');
const status = byId('lifecycle-status');
const start = byId('start-delivery');
const follow = byId('follow-stage');
const runLink = byId('open-run');
const backlogLink = byId('open-backlog');
const live = new Set(['running', 'awaiting-approval']);
const stopped = new Set(['failed', 'blocked', 'invalid', 'interrupted']);
let selected;
let selectedStage;
let requirementsOnly;
let latest;
let listKey;
let navKey;
let panelKey;
let summaryKey;
let refreshVersion = 0;

function readLocation() {
  const query = new URLSearchParams(location.search);
  selected = query.get('id');
  selectedStage = query.get('stage');
  requirementsOnly = query.get('view') === 'workflow' && !selected;
}

function linkTo(stage) {
  const query = new URLSearchParams();
  if (selected) query.set('id', selected);
  if (requirementsOnly) query.set('view', 'workflow');
  if (stage) query.set('stage', stage);
  return workspacePath(query.size ? `/lifecycle?${query}` : '/lifecycle');
}

async function request(url) {
  const response = await fetch(workspacePath(url));
  if (response.status === 401) location.replace('/signin');
  if (!response.ok) throw new Error(response.status === 404 ? 'That delivery run is unavailable in this workspace.' : 'Delivery activity could not be loaded.');
  return response.json();
}

function display(view, focus = false) {
  const stages = view.grounds;
  const current = stages.find(stage => live.has(stage.status)) ?? stages.find(stage => stopped.has(stage.status))
    ?? (view.status === 'released' ? stages.findLast(stage => stage.status === 'completed') : undefined)
    ?? stages.find(stage => stage.status === 'pending') ?? stages[0];
  const index = stages.findIndex(stage => stage.id === (selectedStage ?? current.id));
  const stage = index < 0 ? current : stages[index];
  const position = stages.indexOf(stage);
  const next = stages[position + 1];
  const previous = stages[position - 1];
  const stepKey = JSON.stringify([view.id, stage.id, stages.map(step => [step.title, step.status])]);
  if (stepKey !== navKey) {
    nav.replaceChildren(buildStageNav(stages, stage.id, linkTo, Boolean(view.id)));
    navKey = stepKey;
  }
  const detailKey = JSON.stringify([view.id, stage, view.error, view.status, view.intake, view.quality, view.delivery, view.artifacts]);
  if (detailKey !== panelKey) {
    panel.replaceChildren(buildStage(stage, view, previous, next, linkTo));
    panelKey = detailKey;
  }
  const overviewKey = JSON.stringify([view.id, view.title, view.status, view.mode, view.error, view.submittedBy]);
  if (overviewKey !== summaryKey) {
    summary.replaceChildren(buildSummary(view));
    summaryKey = overviewKey;
  }
  follow.hidden = !view.id || !selectedStage;
  follow.href = linkTo();
  layout.hidden = false;
  if (focus) byId('ground-title')?.focus();
}

readLocation();
let definitions;
async function refresh() {
  const version = ++refreshVersion;
  try {
    const runs = await request('/api/jobs');
    if (version !== refreshVersion) return;
    if (!selected && !requirementsOnly) selected = runs[0]?.id;
    const missing = selected && !runs.some(job => job.id === selected);
    const key = JSON.stringify([missing, runs.map(({ id, description }) => [id, description])]);
    if (key !== listKey) {
      const options = [new Option('Workflow requirements', ''), ...runs.map(job => new Option(job.description.slice(0, 100), job.id))];
      if (missing) options.push(new Option('Unavailable run', selected));
      picker.replaceChildren(...options);
      listKey = key;
    }
    picker.value = selected ?? '';
    runLink.hidden = !selected || Boolean(missing);
    if (selected) runLink.href = workspacePath(`/runs?id=${encodeURIComponent(selected)}`);
    if (!selected && !definitions) definitions = await request('/api/delivery-stages');
    const view = selected ? await request(`/api/jobs/${encodeURIComponent(selected)}/lifecycle`) : {
      grounds: definitions.map(stage => ({ id: stage.id, title: stage.title, status: 'required', activities: [],
        checks: stage.steps.map(id => ({ id, status: 'required' })),
        approvals: stage.reviewers.map(role => ({ role, status: 'required' })),
        note: stage.needsDeployment ? 'Available on targets with a deployment environment.' : undefined })),
      quality: [], delivery: {}
    };
    if (version !== refreshVersion) return;
    latest = view;
    display(view);
    backlogLink.hidden = !view.backlog;
    if (view.backlog) backlogLink.href = workspacePath(`/portfolio?run=${encodeURIComponent(view.id)}`);
    start.hidden = Boolean(view.id);
    status.textContent = '';
  } catch (error) {
    if (version !== refreshVersion) return;
    latest = undefined;
    status.textContent = error.message;
    layout.hidden = backlogLink.hidden = true;
    summary.replaceChildren();
    summaryKey = undefined;
  }
}

picker.addEventListener('change', () => {
  selected = picker.value || null;
  selectedStage = null;
  requirementsOnly = !selected;
  history.pushState(null, '', linkTo());
  void refresh();
});

layout.addEventListener('click', event => {
  const link = event.target.closest('a[data-ground]');
  if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !latest) return;
  event.preventDefault();
  selectedStage = link.dataset.ground || null;
  history.pushState(null, '', linkTo(selectedStage));
  display(latest, true);
});
follow.dataset.ground = '';
window.addEventListener('popstate', () => {
  readLocation();
  void refresh();
});

await refresh();
setInterval(() => { if (!document.hidden && selected) void refresh(); }, 2500);
