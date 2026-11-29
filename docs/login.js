// Global constants
window.API_BASE = 'https://pixel-pick-odds.mgbouldering.workers.dev';
window.AUTH_TOKEN_KEY = 'pp_auth_token';
window.AUTH_USER_KEY = 'pp_auth_user';

const API_BASE = window.API_BASE;
const AUTH_TOKEN_KEY = window.AUTH_TOKEN_KEY;
const AUTH_USER_KEY = window.AUTH_USER_KEY;

/* Built as DOM with textContent rather than an innerHTML template. Most of
   what lands here is `data.error` / `data.message` straight off the auth API
   response — interpolating that into innerHTML made every one of those
   strings an execution sink on the one page that handles credentials and
   writes the auth token. textContent closes it without changing what the
   user sees. */
function showMessage(elementId, message, isError = false) {
  const el = document.getElementById(elementId);
  el.textContent = '';
  if (!message) return;
  const box = document.createElement('div');
  box.className = isError ? 'error' : 'success';
  box.textContent = message;
  el.append(box);
}

const AUTH_SECTION_IDS = ['login-form', 'register-form', 'verify-form', 'forgot-form', 'reset-form', 'sso-form'];

// Shows exactly one auth section, hiding the rest — explicit rather
// than the old pairwise .toggle() (fine back when only login/register
// existed, broken once forgot/reset joined: toggling two classLists
// independently can't guarantee "exactly one visible" once there are
// more than two sections in play).
function toggleForms(target = 'login') {
  for (const id of AUTH_SECTION_IDS) {
    document.getElementById(id).classList.toggle('hidden', id !== `${target}-form`);
  }
}

async function handleRegister(e) {
  e.preventDefault();
  const username = document.getElementById('register-username').value;
  const email = document.getElementById('register-email').value;
  const password = document.getElementById('register-password').value;
  const notifyEmail = document.getElementById('register-notify-email').checked;
  const agree21 = document.getElementById('register-agree-21').checked;
  // The state they bet in: kept on this device for the app, and sent so the account starts with it.
  const state = window.ppKeepState?.(document.getElementById('register-state')?.value) ?? null;
  // The Turnstile widget injects this hidden input into the form once
  // the challenge passes; the server re-verifies it (tokens are
  // single-use and mean nothing until siteverify confirms them).
  const turnstileToken = e.target.querySelector('[name="cf-turnstile-response"]')?.value ?? '';
  const btn = e.target.querySelector('button[type="submit"]');
  const originalText = btn.textContent;

  if (!agree21) {
    showMessage('register-message', "Please confirm you're 21+ and agree to the Terms & Privacy Policy.", true);
    return;
  }

  if (!turnstileToken) {
    showMessage('register-message', 'Please complete the verification challenge first.', true);
    return;
  }

  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Creating...';

    const res = await fetch(`${window.API_BASE}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password, notifyEmail, turnstileToken, agree21, state }),
    });

    const data = await res.json();

    if (!res.ok) {
      showMessage('register-message', data.error, true);
      // Tokens are single-use — this one was just consumed (or
      // rejected) by the failed attempt, so the widget must issue a
      // fresh one before a retry can succeed.
      window.turnstile?.reset();
      return;
    }

    showMessage('register-message', 'Account created! Check your email to verify.', false);
    document.getElementById('register-input').reset();

    // Redirect to login after 2 seconds
    setTimeout(() => {
      window.location.href = 'app.html';
    }, 2000);
  } catch (err) {
    showMessage('register-message', 'Connection failed: ' + err.message, true);
    window.turnstile?.reset(); // token may have been consumed by the failed request
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const identifier = document.getElementById('login-email').value;
  const password = document.getElementById('login-password').value;
  const btn = e.target.querySelector('button');
  const originalText = btn.textContent;

  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Signing in...';

    const res = await fetch(`${window.API_BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });

    const data = await res.json();

    if (!res.ok) {
      if (res.status === 403 && data.needsVerification) {
        showMessage('login-message', 'Please verify your email first. The link is in the email we sent when you signed up.', true);
        // The way to get another one: the link runs out after a day, and an email can go astray.
        document.getElementById('resend-row').classList.remove('hidden');
      } else {
        showMessage('login-message', data.error, true);
      }
      return;
    }

    // Store token and redirect
    localStorage.setItem(AUTH_TOKEN_KEY, data.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify({ id: data.userId, email: data.email, username: data.username }));
    // One-time flag for app.html's boot sequence — sessionStorage
    // (not localStorage) so it only ever fires for this fresh login,
    // never on a later page refresh/revisit within the same session.
    sessionStorage.setItem('pp_show_welcome', data.username);
    showMessage('login-message', 'Logged in! Redirecting...', false);

    setTimeout(() => {
      window.location.href = 'app.html';
    }, 1000);
  } catch (err) {
    showMessage('login-message', 'Connection failed: ' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

/** A fresh verification link for the name in the sign-in field. The answer is the same whatever that name matches. */
async function handleResendVerification(e) {
  const btn = e.currentTarget;
  const identifier = document.getElementById('login-email').value.trim();
  if (!identifier) {
    showMessage('login-message', 'Enter your email or username first.', true);
    return;
  }
  try {
    btn.disabled = true;
    const res = await fetch(`${window.API_BASE}/api/auth/resend-verification`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier }),
    });
    const data = await res.json();
    showMessage('login-message', res.ok ? data.message : data.error, !res.ok);
  } catch (err) {
    showMessage('login-message', 'Connection failed: ' + err.message, true);
  } finally {
    btn.disabled = false;
  }
}

async function handleVerify(e) {
  e.preventDefault();
  const token = document.getElementById('verify-token').value;
  const btn = e.target.querySelector('button');
  const originalText = btn.textContent;

  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Verifying...';

    const res = await fetch(`${window.API_BASE}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });

    const data = await res.json();

    if (!res.ok) {
      showMessage('verify-message', data.error, true);
      return;
    }

    showMessage('verify-message', 'Email verified! Redirecting to login...', false);
    setTimeout(() => {
      document.getElementById('verify-form').classList.add('hidden');
      document.getElementById('login-form').classList.remove('hidden');
    }, 2000);
  } catch (err) {
    showMessage('verify-message', 'Connection failed: ' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

async function handleForgotPassword(e) {
  e.preventDefault();
  const identifier = document.getElementById('forgot-identifier').value;
  const btn = e.target.querySelector('button');
  const originalText = btn.textContent;

  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Sending...';

    const res = await fetch(`${window.API_BASE}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier }),
    });

    const data = await res.json();

    if (!res.ok) {
      showMessage('forgot-message', data.error, true);
      return;
    }

    // Same message whether or not an account matched — the worker
    // deliberately doesn't distinguish (see handleForgotPassword's own
    // comment), so the UI shouldn't either.
    showMessage('forgot-message', data.message, false);
    document.getElementById('forgot-input').reset();
  } catch (err) {
    showMessage('forgot-message', 'Connection failed: ' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

// Populated by the ?resetToken= URL-param check below, read by
// handleResetPassword on submit — the reset form itself has no token
// field for the user to see or edit, it's just carried through.
let pendingResetToken = null;

async function handleResetPassword(e) {
  e.preventDefault();
  const newPassword = document.getElementById('reset-password').value;
  const btn = e.target.querySelector('button');
  const originalText = btn.textContent;

  if (!pendingResetToken) {
    showMessage('reset-message', 'Missing reset token — use the link from your email again.', true);
    return;
  }

  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Saving...';

    const res = await fetch(`${window.API_BASE}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: pendingResetToken, newPassword }),
    });

    const data = await res.json();

    if (!res.ok) {
      showMessage('reset-message', data.error, true);
      return;
    }

    showMessage('reset-message', 'Password updated! Redirecting to login...', false);
    pendingResetToken = null;
    setTimeout(() => toggleForms('login'), 1500);
  } catch (err) {
    showMessage('reset-message', 'Connection failed: ' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

/* ------------------------------------------------------------------ */
/* Single sign-on (worker/src/sso.js)                                  */
/* ------------------------------------------------------------------ */

/* The visitor is sent to the provider and comes back to this page with a
   token in the address's fragment. Before they go, a random `state` is kept
   in this tab's sessionStorage; a return that does not carry it back was not
   started here and is refused. The worker checks the token itself with the
   provider. */
const SSO_KEY = 'pp_sso';
const SSO_MAX_MS = 10 * 60 * 1000;
let ssoProviders = [];
let pendingSsoSignup = null;

const randomHex = (bytes = 16) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
/** Where the provider sends the visitor back to: this page, exactly as it is registered with the provider. */
const ssoReturnUrl = () => new URL('login.html', `${window.location.origin}${window.location.pathname}`).toString();

/** The buttons of the providers that are set up; with none, nothing shows. */
async function loadSsoProviders() {
  try {
    const res = await fetch(`${window.API_BASE}/api/auth/sso/providers`);
    if (!res.ok) return;
    const data = await res.json();
    ssoProviders = Array.isArray(data.providers) ? data.providers : [];
  } catch {
    return; // the password form still works
  }
  const on = new Set(ssoProviders.map((p) => p.id));
  document.querySelectorAll('[data-sso]').forEach((btn) => btn.classList.toggle('hidden', !on.has(btn.dataset.sso)));
  document.querySelectorAll('[data-sso-block]').forEach((block) => block.classList.toggle('hidden', on.size === 0));
}

function startSso(providerId) {
  const provider = ssoProviders.find((p) => p.id === providerId);
  if (!provider) return;
  let url;
  try { url = new URL(provider.authorize); } catch { return; }
  if (url.protocol !== 'https:') return;
  const state = randomHex();
  const nonce = provider.nonce ? randomHex() : '';
  try {
    sessionStorage.setItem(SSO_KEY, JSON.stringify({ provider: provider.id, state, nonce, at: Date.now() }));
  } catch {
    showMessage('login-message', 'Your browser is blocking the storage this sign-in needs. Turn off private browsing, or sign in with your email.', true);
    return;
  }
  url.searchParams.set('client_id', provider.clientId);
  url.searchParams.set('redirect_uri', ssoReturnUrl());
  url.searchParams.set('response_type', provider.responseType);
  url.searchParams.set('scope', provider.scope);
  url.searchParams.set('state', state);
  if (nonce) url.searchParams.set('nonce', nonce);
  for (const [k, v] of Object.entries(provider.extra || {})) url.searchParams.set(k, String(v));
  window.location.assign(url.toString());
}

/** Signed in: the same as a password sign-in from here on. */
function enterApp(data, messageId) {
  localStorage.setItem(AUTH_TOKEN_KEY, data.token);
  localStorage.setItem(AUTH_USER_KEY, JSON.stringify({ id: data.userId, email: data.email, username: data.username }));
  sessionStorage.setItem('pp_show_welcome', data.username ?? '');
  showMessage(messageId, 'Logged in! Redirecting...', false);
  setTimeout(() => { window.location.href = 'app.html'; }, 800);
}

/**
 * Back from a provider? Finishes the sign-in and says true; false when this
 * page load is not one. The token leaves the address bar before anything
 * else happens.
 */
async function finishSso() {
  const frag = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const query = new URLSearchParams(window.location.search);
  const token = frag.get('id_token') || frag.get('access_token');
  const state = frag.get('state') || query.get('state');
  const error = frag.get('error') || (query.get('state') ? query.get('error') : null);
  if (!token && !(error && state)) return false;

  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(SSO_KEY) || 'null');
    sessionStorage.removeItem(SSO_KEY);
  } catch { /* handled as "not started here" below */ }
  window.history.replaceState({}, document.title, 'login.html');

  if (!saved || !state || saved.state !== state || Date.now() - saved.at > SSO_MAX_MS) {
    showMessage('login-message', 'That sign-in did not finish. Please try again.', true);
    return true;
  }
  if (error || !token) {
    showMessage('login-message', error === 'access_denied' ? 'Sign-in was cancelled.' : 'That sign-in did not go through. Please try again.', true);
    return true;
  }

  showMessage('login-message', 'Signing you in...', false);
  try {
    const res = await fetch(`${window.API_BASE}/api/auth/sso`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: saved.provider, token, nonce: saved.nonce }),
    });
    const data = await res.json();
    if (!res.ok) {
      showMessage('login-message', data.error, true);
    } else if (data.needsProfile) {
      // A new member: the username, and the same two boxes the sign-up form has.
      pendingSsoSignup = data.signup;
      document.getElementById('sso-username').value = data.suggestedUsername || '';
      document.getElementById('sso-who').textContent = `Signed in with ${data.providerLabel} as ${data.email}`;
      showMessage('login-message', '', false);
      toggleForms('sso');
    } else {
      enterApp(data, 'login-message');
    }
  } catch (err) {
    showMessage('login-message', 'Connection failed: ' + err.message, true);
  }
  return true;
}

async function handleSsoComplete(e) {
  e.preventDefault();
  const username = document.getElementById('sso-username').value.trim();
  const notifyEmail = document.getElementById('sso-notify-email').checked;
  const agree = document.getElementById('sso-agree-21').checked;
  const state = window.ppKeepState?.(document.getElementById('sso-state')?.value) ?? null;
  const btn = e.target.querySelector('button[type="submit"]');
  const originalText = btn.textContent;

  if (!pendingSsoSignup) {
    toggleForms('login');
    showMessage('login-message', 'That sign-in ran out of time. Please start again.', true);
    return;
  }
  if (!agree) {
    showMessage('sso-message', "Please confirm you're 21+ and agree to the Terms & Privacy Policy.", true);
    return;
  }

  try {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Creating...';
    const res = await fetch(`${window.API_BASE}/api/auth/sso/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ signup: pendingSsoSignup, username, notifyEmail, agree, state }),
    });
    const data = await res.json();
    if (!res.ok) {
      if (data.restart) {
        pendingSsoSignup = null;
        toggleForms('login');
        showMessage('login-message', data.error, true);
      } else {
        showMessage('sso-message', data.error, true);
      }
      return;
    }
    pendingSsoSignup = null;
    enterApp(data, 'sso-message');
  } catch (err) {
    showMessage('sso-message', 'Connection failed: ' + err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

// Check if we're verifying email, or resetting a password, from a URL param
window.addEventListener('load', async () => {
  // The single sign-on buttons, and a return from a provider (which is its own kind of page load: nothing below applies to it).
  loadSsoProviders();
  if (await finishSso()) return;

  const params = new URLSearchParams(window.location.search);
  const token = params.get('token');
  const resetToken = params.get('resetToken');

  if (resetToken) {
    pendingResetToken = resetToken;
    toggleForms('reset');
    window.history.replaceState({}, document.title, 'login.html');
  }

  if (token) {
    // Auto-verify silently
    try {
      const res = await fetch(`${window.API_BASE}/api/auth/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });

      if (res.ok) {
        // Said on the sign-in form, which is the one showing: the verify
        // form's own message area is hidden here, so "verified" was written
        // where nobody could read it. The token leaves the address bar at
        // once rather than two seconds later.
        showMessage('login-message', 'Email verified! You can sign in now.', false);
        toggleForms('login');
        window.history.replaceState({}, document.title, 'login.html');
      } else {
        const data = await res.json();
        showMessage('verify-message', data.error, true);
        toggleForms('verify');
        document.getElementById('verify-token').value = token;
      }
    } catch (err) {
      showMessage('verify-message', 'Verification failed: ' + err.message, true);
      toggleForms('verify');
    }
  }

  // Check if already logged in — but never steal the screen from an
  // in-progress email verification or password reset even if this
  // browser also happens to have an old session stored (e.g. a reset
  // link opened on a device that's still logged in from before).
  const storedToken = localStorage.getItem(AUTH_TOKEN_KEY);
  if (storedToken && !token && !resetToken) {
    window.location.href = 'app.html';
    return;
  }

  // Landing page's "Join Now" button links here with ?form=register so
  // visitors land straight on the signup form instead of having to
  // find the "Create one" link themselves.
  if (params.get('form') === 'register') {
    toggleForms('register');
  }
});

// Add logout handler (called from app.js)
window.logout = function() {
  if (confirm('Are you sure you want to sign out?')) {
    const token = localStorage.getItem(window.AUTH_TOKEN_KEY);
    if (token) {
      try {
        fetch(`${window.API_BASE}/api/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, keepalive: true }).catch(() => {});
      } catch { /* signing out never waits on this */ }
    }
    localStorage.removeItem(window.AUTH_TOKEN_KEY);
    localStorage.removeItem(window.AUTH_USER_KEY);
    window.location.href = 'login.html';
  }
};

/* ------------------------------------------------------------------ */
/* Wiring                                                              */
/* ------------------------------------------------------------------ */

/* These were onsubmit="" / onclick="" attributes in login.html. Moved here
   so the page carries no inline script at all, which is what lets its
   Content-Security-Policy refuse inline execution outright. */
const AUTH_SUBMIT_HANDLERS = {
  handleLogin,
  handleForgotPassword,
  handleResetPassword,
  handleRegister,
  handleVerify,
  handleSsoComplete,
};

document.querySelectorAll('[data-auth-submit]').forEach((form) => {
  const handler = AUTH_SUBMIT_HANDLERS[form.dataset.authSubmit];
  if (handler) form.addEventListener('submit', handler);
});

document.addEventListener('click', (event) => {
  const nav = event.target.closest('[data-auth-nav]');
  if (nav) toggleForms(nav.dataset.authNav);
  const sso = event.target.closest('[data-sso]');
  if (sso) startSso(sso.dataset.sso);
});

document.getElementById('resend-verification')?.addEventListener('click', handleResendVerification);


// The sign-up forms' state lists (docs/states.js), on the state this device already has when there is one.
for (const select of document.querySelectorAll('select[data-state-select]')) window.ppFillStates?.(select, window.ppStoredState?.() ?? '');
