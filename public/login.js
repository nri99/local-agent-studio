document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('go');
  const err = document.getElementById('err');
  btn.disabled = true;
  err.textContent = '';
  try {
    const res = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: document.getElementById('pw').value }) });
    if (res.ok) { location.replace('/'); return; }
    err.textContent = (await res.json().catch(() => ({}))).error || 'Sign-in failed.';
  } catch { err.textContent = 'Could not reach Agent Studio.'; }
  btn.disabled = false;
});
