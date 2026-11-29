window.API_BASE = 'https://pixel-pick-odds.mgbouldering.workers.dev';
window.AUTH_TOKEN_KEY = 'pp_auth_token';
window.AUTH_USER_KEY = 'pp_auth_user';

function getToken() {
  return localStorage.getItem(window.AUTH_TOKEN_KEY);
}

function authHeaders() {
  return { 'Content-Type': 'application/json', 'Authorization': `Bearer ${getToken()}` };
}

/* textContent, not an innerHTML template — `message` is usually `data.error`
   straight off the API response, and this page holds the auth token. Same
   fix as login.js's showMessage. */
function showMessage(elementId, message, isError = false) {
  const el = document.getElementById(elementId);
  el.textContent = '';
  if (!message) return;
  const box = document.createElement('div');
  box.className = isError ? 'error' : 'success';
  box.textContent = message;
  el.append(box);
}

async function loadAccount() {
  const res = await fetch(`${window.API_BASE}/api/auth/me`, { headers: authHeaders() });
  if (res.status === 401) {
    // Token is dead (expired, or invalidated by "Sign Out Everywhere" /
    // a password change elsewhere) — clear it before redirecting, or
    // login.html's own "already logged in" check sees the stale token
    // and immediately bounces straight back to app.html.
    localStorage.removeItem(window.AUTH_TOKEN_KEY);
    localStorage.removeItem(window.AUTH_USER_KEY);
    window.location.href = 'login.html';
    return null;
  }
  if (!res.ok) throw new Error('Failed to load account');
  return res.json();
}

function renderPendingEmailBanner(pendingEmail) {
  const el = document.getElementById('pending-email-banner');
  if (!pendingEmail) {
    el.innerHTML = '';
    return;
  }
  // Assembled rather than interpolated: pendingEmail is a value the
  // account holder supplied, so it must not be able to carry markup
  // into this page's DOM.
  const banner = document.createElement('div');
  banner.className = 'pending-banner';
  banner.append('Verification pending for ');
  const strong = document.createElement('strong');
  strong.textContent = pendingEmail;
  banner.append(strong,
    '\u2014 check that inbox to confirm the change. Your current email stays active until then.');
  el.textContent = '';
  el.append(banner);
}

const SSO_LABELS = { google: 'Google', discord: 'Discord' };

/** The sign-in card: the providers the account signs in with, and for an account with no password, how to get one. */
function renderSignIn(data) {
  const providers = (Array.isArray(data.signInWith) ? data.signInWith : []).map((p) => SSO_LABELS[p]).filter(Boolean);
  const noPassword = data.hasPassword === false;
  if (!providers.length && !noPassword) return;
  const how = providers.length ? `You sign in with ${providers.join(' and ')}.` : '';
  document.getElementById('sso-card-text').textContent = noPassword
    ? `${how} This account has no password yet. Changing your email, changing your password or deleting the account asks for one, so set one first.`.trim()
    : `${how} Your password works too.`;
  const btn = document.getElementById('sso-set-password');
  btn.classList.toggle('hidden', !noPassword);
  btn.onclick = async () => {
    try {
      btn.disabled = true;
      const res = await fetch(`${window.API_BASE}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: data.email }),
      });
      const body = await res.json();
      showMessage('sso-card-message', res.ok ? 'Check your email for a link to set your password.' : body.error, !res.ok);
    } catch (err) {
      showMessage('sso-card-message', 'Connection failed: ' + err.message, true);
    } finally {
      btn.disabled = false;
    }
  };
  document.getElementById('sso-card').classList.remove('hidden');
}

function populateForm(data) {
  document.getElementById('username-input').value = data.username || '';
  document.getElementById('email-current').value = data.email;
  renderPendingEmailBanner(data.pendingEmail);
  renderSignIn(data);

  // Only the toggles the page still has (Pixel's Picks email, the weekly
  // report); each names its setting in data-field, so a toggle removed
  // from the markup is simply not filled.
  const notifications = data.notifications || {};
  document.querySelectorAll('#settings-body input[data-field]').forEach((input) => {
    input.checked = !!notifications[input.dataset.field];
  });
}

async function init() {
  if (!getToken()) {
    window.location.href = 'login.html';
    return;
  }

  // Auto-confirm an email change if we arrived here via the confirmation
  // link (?emailToken=...), same silent-auto-verify pattern login.html
  // already uses for the original signup verification link.
  const params = new URLSearchParams(window.location.search);
  const emailToken = params.get('emailToken');
  if (emailToken) {
    try {
      const res = await fetch(`${window.API_BASE}/api/account/email/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: emailToken }),
      });
      const data = await res.json();
      if (res.ok) {
        showMessage('email-message', 'Email updated successfully!', false);
      } else {
        showMessage('email-message', data.error, true);
      }
    } catch (err) {
      showMessage('email-message', 'Confirmation failed: ' + err.message, true);
    }
    window.history.replaceState({}, document.title, 'account.html');
  }

  try {
    const data = await loadAccount();
    if (!data) return;
    populateForm(data);
    await loadPickSettings();
    document.getElementById('loading-state').classList.add('hidden');
    document.getElementById('settings-body').classList.remove('hidden');
  } catch (err) {
    document.getElementById('loading-state').textContent = 'Failed to load account: ' + err.message;
  }
}

/** The account's pick settings (worker/src/settings.js's picks), filled from /settings; unset accounts keep the form's defaults. */
async function loadPickSettings() {
  try {
    const res = await fetch(`${window.API_BASE}/settings`, { headers: authHeaders() });
    if (!res.ok) return;
    const { settings } = await res.json();
    for (const box of document.querySelectorAll('input[name="liveBook"]')) box.checked = (settings?.liveBooks ?? []).includes(box.value);
    // The account's state, else the one this device has (chosen at sign-up, or in the app).
    window.ppFillStates?.(document.getElementById('my-state-select'), settings?.state || window.ppStoredState?.() || '');
    const mine = Array.isArray(settings?.myBooks) ? settings.myBooks : null;
    for (const box of document.querySelectorAll('input[name="myBook"]')) box.checked = Boolean(mine?.includes(box.value));
    const all = document.getElementById('my-books-all'); if (all) all.checked = Array.isArray(mine) && mine.length === 0;
    const pb = settings?.playbook;
    if (pb) { const ch = document.getElementById('playbook-channel'); const me = document.getElementById('playbook-mention'); if (ch) ch.value = pb.channel ?? ''; if (me) me.value = pb.mention ?? ''; }
  } catch { /* the form keeps its defaults; a save still works */ }
}

document.getElementById('my-books-all')?.addEventListener('change', (e) => { if (e.target.checked) for (const box of document.querySelectorAll('input[name="myBook"]')) box.checked = false; });
document.querySelectorAll('input[name="myBook"]').forEach((box) => box.addEventListener('change', () => { if (box.checked) { const all = document.getElementById('my-books-all'); if (all) all.checked = false; } }));
window.ppFillStates?.(document.getElementById('my-state-select'), window.ppStoredState?.() ?? '');
document.getElementById('my-state-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  const original = btn.textContent;
  const value = document.getElementById('my-state-select')?.value ?? '';
  if (!value) { showMessage('my-state-message', 'Choose your state, or "Outside the U.S.".', true); return; }
  const state = value === 'none' ? null : value;
  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving...';
    const res = await fetch(`${window.API_BASE}/settings`, { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ state }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Save failed');
    window.ppKeepState?.(state ?? '');
    showMessage('my-state-message', state ? `Saved. Sportsbook links open the ${state} site where a book has one.` : 'Saved. Sportsbook links are left as they are.', false);
  } catch (err) {
    showMessage('my-state-message', err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
});
document.getElementById('my-books-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  const original = btn.textContent;
  const all = document.getElementById('my-books-all')?.checked;
  const myBooks = all ? [] : [...document.querySelectorAll('input[name="myBook"]:checked')].map((b) => b.value);
  if (!all && !myBooks.length) { showMessage('my-books-message', 'Tick the books you use, or "Show every book".', true); return; }
  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving...';
    const res = await fetch(`${window.API_BASE}/settings`, { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ myBooks }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Save failed');
    // The device copy the app reads before it asks the account, so the next open shows the same books.
    try { localStorage.setItem('pixelpick.myBooks.v1', JSON.stringify(myBooks)); localStorage.setItem('pixelpick.trendBooks.v1', JSON.stringify(data.settings?.trendBooks ?? myBooks)); localStorage.setItem('pixelpick.liveBooks.v1', JSON.stringify(data.settings?.liveBooks ?? [])); } catch { /* storage off */ }
    for (const box of document.querySelectorAll('input[name="liveBook"]')) box.checked = (data.settings?.liveBooks ?? []).includes(box.value);
    showMessage('my-books-message', myBooks.length ? `Saved. The app shows ${myBooks.length} book${myBooks.length === 1 ? '' : 's'} only.` : 'Saved. The app shows every book.', false);
  } catch (err) {
    showMessage('my-books-message', err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
});

document.getElementById('live-books-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  const original = btn.textContent;
  const liveBooks = [...document.querySelectorAll('input[name="liveBook"]:checked')].map((b) => b.value);
  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving...';
    const res = await fetch(`${window.API_BASE}/settings`, { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ liveBooks }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Save failed');
    showMessage('live-books-message', liveBooks.length ? `Saved. Live slips show ${liveBooks.length} book${liveBooks.length === 1 ? '' : 's'} first.` : 'Saved. Live slips show every book.', false);
  } catch (err) {
    showMessage('live-books-message', err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
});


document.getElementById('username-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  const original = btn.textContent;
  const username = document.getElementById('username-input').value;
  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving...';
    const res = await fetch(`${window.API_BASE}/api/account/username`, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ username }),
    });
    const data = await res.json();
    if (!res.ok) { showMessage('username-message', data.error, true); return; }
    showMessage('username-message', 'Username updated!', false);
  } catch (err) {
    showMessage('username-message', 'Connection failed: ' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
});

document.getElementById('email-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  const original = btn.textContent;
  const newEmail = document.getElementById('email-new').value;
  // The server asks for the current password before it moves an account's email (a session alone is not enough).
  const currentPassword = document.getElementById('email-password').value;
  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Sending...';
    const res = await fetch(`${window.API_BASE}/api/account/email`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ newEmail, currentPassword }),
    });
    const data = await res.json();
    if (!res.ok) { showMessage('email-message', data.error, true); return; }
    showMessage('email-message', data.message, false);
    renderPendingEmailBanner(newEmail.trim().toLowerCase());
    document.getElementById('email-new').value = '';
    document.getElementById('email-password').value = '';
  } catch (err) {
    showMessage('email-message', 'Connection failed: ' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
});

document.getElementById('password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  const original = btn.textContent;
  const currentPassword = document.getElementById('password-current').value;
  const newPassword = document.getElementById('password-new').value;
  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving...';
    const res = await fetch(`${window.API_BASE}/api/account/password`, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok) { showMessage('password-message', data.error, true); return; }
    // The server revoked every session (epoch bump) and handed this one
    // a fresh token — swap it in so THIS session keeps working while
    // all others are signed out.
    if (data.token) localStorage.setItem(window.AUTH_TOKEN_KEY, data.token);
    showMessage('password-message', 'Password updated — other devices have been signed out.', false);
    document.getElementById('password-form').reset();
  } catch (err) {
    showMessage('password-message', 'Connection failed: ' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
});

// Notification toggles save immediately on change — no separate submit
// button, matches the instant feel of a settings switch rather than a form.
document.querySelectorAll('#settings-body input[data-field]').forEach((input) => {
  input.addEventListener('change', async () => {
    const field = input.dataset.field;
    try {
      const res = await fetch(`${window.API_BASE}/api/account/notifications`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ [field]: input.checked }),
      });
      const data = await res.json();
      if (!res.ok) {
        showMessage('notif-message', data.error, true);
        input.checked = !input.checked; // revert on failure
        return;
      }
      showMessage('notif-message', 'Saved.', false);
      setTimeout(() => showMessage('notif-message', ''), 1500);
    } catch (err) {
      showMessage('notif-message', 'Connection failed: ' + err.message, true);
      input.checked = !input.checked;
    }
  });
});

document.getElementById('delete-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!confirm('This permanently deletes your account and everything saved to it. There is no undo. Continue?')) return;
  const btn = e.target.querySelector('button');
  const original = btn.textContent;
  const currentPassword = document.getElementById('delete-password').value;
  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Deleting...';
    const res = await fetch(`${window.API_BASE}/api/account`, {
      method: 'DELETE',
      headers: authHeaders(),
      body: JSON.stringify({ currentPassword }),
    });
    const data = await res.json();
    if (!res.ok) { showMessage('delete-message', data.error, true); return; }
    localStorage.removeItem(window.AUTH_TOKEN_KEY);
    localStorage.removeItem(window.AUTH_USER_KEY);
    alert('Your account has been deleted.');
    window.location.href = 'login.html';
  } catch (err) {
    showMessage('delete-message', 'Connection failed: ' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
});

document.getElementById('signout-all-btn').addEventListener('click', async () => {
  if (!confirm('Sign out on every device, including this one?')) return;
  try {
    const res = await fetch(`${window.API_BASE}/api/account/logout-all`, {
      method: 'POST',
      headers: authHeaders(),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showMessage('session-message', data.error ?? 'Something went wrong — try again.', true);
      return;
    }
  } catch (err) {
    showMessage('session-message', 'Connection failed: ' + err.message, true);
    return;
  }
  localStorage.removeItem(window.AUTH_TOKEN_KEY);
  localStorage.removeItem(window.AUTH_USER_KEY);
  window.location.href = 'login.html';
});

document.getElementById('signout-btn').addEventListener('click', () => {
  if (!confirm('Are you sure you want to sign out?')) return;
  // The server is told, so this session is dead there too (keepalive: the
  // request outlives the page). Signing out goes ahead either way.
  try {
    fetch(`${window.API_BASE}/api/auth/logout`, { method: 'POST', headers: authHeaders(), keepalive: true }).catch(() => {});
  } catch { /* signing out never waits on this */ }
  localStorage.removeItem(window.AUTH_TOKEN_KEY);
  localStorage.removeItem(window.AUTH_USER_KEY);
  window.location.href = 'login.html';
});

init();

document.getElementById('playbook-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  const original = btn.textContent;
  const channel = document.getElementById('playbook-channel').value.trim();
  const mention = document.getElementById('playbook-mention').value.trim();
  if (channel && !/^https:\/\/(www\.)?(ptb\.|canary\.)?(discord\.com|discordapp\.com|discord\.gg)\//i.test(channel)) { showMessage('playbook-message', 'The channel link should be a discord.com link (open the channel in Discord and copy its link).', true); return; }
  if (mention && !/^(<@!?)?\d{5,25}>?$/.test(mention)) { showMessage('playbook-message', 'The user id is the number Discord copies with "Copy User ID".', true); return; }
  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving...';
    const res = await fetch(`${window.API_BASE}/settings`, { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ playbook: { channel, mention } }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Save failed');
    const saved = data.settings?.playbook ?? { channel: '', mention: '' };
    try { localStorage.setItem('pixelpick.playbook.v1', JSON.stringify({ channel: saved.channel ?? '', mention: saved.mention ?? '' })); } catch { /* storage off */ }
    showMessage('playbook-message', `Saved.${saved.channel ? ' Tickets open your channel in one tap.' : ''}${saved.mention ? ' Messages tag Playbook for real.' : ''}`, false);
  } catch (err) {
    showMessage('playbook-message', err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
});
