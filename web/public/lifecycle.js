import { renderLifecycle } from './lifecycle-panel.js';

const picker = document.getElementById('delivery-run');
const toolbar = document.getElementById('lifecycle-toolbar');
const panel = document.getElementById('lifecycle-view');
const status = document.getElementById('lifecycle-status');
const start = document.getElementById('start-delivery');
const runLink = document.getElementById('open-run');
const backlogLink = document.getElementById('open-backlog');
let selected = new URLSearchParams(location.search).get('id');
let savedList;
let savedView;
let refreshVersion = 0;

async function request(url) {
  const response = await fetch(url);
  if (response.status === 401) location.replace('/signin');
  if (!response.ok) throw new Error(response.status === 404 ? 'That delivery run is unavailable.' : 'Delivery activity could not be loaded.');
  return response.json();
}

async function refresh() {
  const version = ++refreshVersion;
  try {
    const runs = await request('/api/jobs');
    if (version !== refreshVersion) return;
    if (!runs.length) {
      toolbar.hidden = panel.hidden = true;
      start.hidden = false;
      status.textContent = selected ? 'That delivery run is unavailable in this workspace.'
        : 'Your delivery runs will appear here after you submit a request.';
      return;
    }
    selected ??= runs[0].id;
    const list = JSON.stringify(runs.map(({ id, description, status }) => [id, description, status]));
    if (list !== savedList) {
      const options = runs.map(job => new Option(job.description.slice(0, 100), job.id));
      if (!runs.some(job => job.id === selected)) options.unshift(new Option('Unavailable run', selected));
      picker.replaceChildren(...options);
      picker.value = selected;
      savedList = list;
    }
    toolbar.hidden = false;
    start.hidden = true;
    runLink.hidden = !runs.some(job => job.id === selected);
    runLink.href = `/runs?id=${encodeURIComponent(selected)}`;
    const result = await request(`/api/jobs/${encodeURIComponent(selected)}/lifecycle`);
    if (version !== refreshVersion) return;
    const view = JSON.stringify(result);
    if (view !== savedView) {
      panel.replaceChildren(renderLifecycle(result));
      savedView = view;
    }
    backlogLink.hidden = !result.backlog;
    backlogLink.href = `/portfolio?run=${encodeURIComponent(result.id)}`;
    status.textContent = '';
    panel.hidden = false;
  } catch (error) {
    if (version !== refreshVersion) return;
    status.textContent = error.message;
    panel.hidden = backlogLink.hidden = true;
  }
}

picker.addEventListener('change', () => {
  selected = picker.value;
  history.replaceState(null, '', `/lifecycle?id=${encodeURIComponent(selected)}`);
  panel.hidden = backlogLink.hidden = true;
  status.textContent = 'Loading delivery run…';
  void refresh();
});

await refresh();
setInterval(() => { if (!document.hidden) void refresh(); }, 2500);
