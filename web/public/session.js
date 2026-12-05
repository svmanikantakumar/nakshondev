const response = await fetch('/api/session');
if (response.status === 401) location.replace('/signin');
if (response.ok) {
  const session = await response.json();
  if (session.mode === 'team') {
    const area = document.createElement('div');
    area.className = 'team-session';
    const label = document.createElement('span');
    label.textContent = `${session.workspace.name} · ${session.id}`;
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
    area.append(label, button);
    document.querySelector('.topbar-inner').append(area);
    if (session.role === 'viewer') {
      const form = document.getElementById('task-form');
      const submit = form?.querySelector('button[type="submit"]');
      if (submit) submit.hidden = true;
      form?.addEventListener('submit', event => event.preventDefault(), { capture: true });
    }
  }
}
