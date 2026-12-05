const form = document.getElementById('signin-form');
const key = document.getElementById('access-key');
const submit = document.getElementById('signin-submit');
const status = document.getElementById('signin-status');

form.addEventListener('submit', async event => {
  event.preventDefault();
  submit.disabled = true;
  status.textContent = '';
  try {
    const response = await fetch('/api/session', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sign-in', key: key.value.trim() })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? 'Sign-in failed.');
    location.replace('/');
  } catch (error) {
    status.textContent = error.message;
    key.focus();
  } finally {
    key.value = '';
    submit.disabled = false;
  }
});
