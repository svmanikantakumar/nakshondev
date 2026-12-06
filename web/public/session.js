import { workspacePath } from './workspace-path.js';

for (const link of document.querySelectorAll('a[href^="/"]')) {
  const href = link.getAttribute('href');
  if (!href.startsWith('//')) link.href = workspacePath(href);
}

const response = await fetch(workspacePath('/api/session'));
if (response.status === 401) location.replace('/signin');
if (response.ok) {
  const session = await response.json();
  if (session.mode === 'team') {
    const area = document.createElement('div');
    area.className = 'team-session';
    const label = document.createElement('span');
    label.textContent = `${session.workspace.name} · ${session.id}`;
    area.append(label);
    if (session.project && session.projects.length > 1) {
      const picker = document.createElement('select');
      picker.setAttribute('aria-label', 'Project');
      for (const project of session.projects) picker.append(new Option(project.name, project.id));
      picker.value = session.project.id;
      picker.addEventListener('change', () => location.assign(workspacePath(location.pathname, picker.value)));
      area.append(picker);
    } else if (session.project) {
      const project = document.createElement('strong');
      project.textContent = session.project.name;
      area.append(project);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy-button';
    button.textContent = 'Sign out';
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const signedOut = await fetch('/api/session', { method: 'POST',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sign-out' }) });
        if (!signedOut.ok) throw new Error();
        location.replace('/signin');
      } catch {
        button.textContent = 'Retry sign out';
        button.disabled = false;
      }
    });
    area.append(button);
    document.querySelector('.topbar-inner').append(area);
    if (session.role === 'viewer') {
      const form = document.getElementById('task-form');
      const submit = form?.querySelector('button[type="submit"]');
      if (submit) submit.hidden = true;
      form?.addEventListener('submit', event => event.preventDefault(), { capture: true });
    }
  }
}
