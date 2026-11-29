/**
 * Single sign-on (2026-11-28, the owner: "I'd like for users to be able to
 * use their Google, Facebook etc (the usual) single sign on to join ... the
 * easier it is, the better it is").
 *
 * How it goes. The sign-in page (docs/login.html) sends the visitor to the
 * provider, who sends them back to the same page with a token in the
 * address's fragment (the part after #, which no server is ever sent). The
 * page hands that token to POST /api/auth/sso and it is checked HERE, with
 * the provider, before it means anything:
 *
 *   google   an ID token (a signed statement of who signed in). Its
 *            signature is checked against Google's published keys, and it
 *            must have been made for OUR client id, and for the one sign-in
 *            the page started (the nonce).
 *   discord  an access token. Discord is asked which application it was
 *            issued to (it must be ours) and whose it is.
 *
 * Neither needs a secret: the client ids are public values, set as
 * GOOGLE_CLIENT_ID / DISCORD_CLIENT_ID. A provider with no id is off, and
 * its button is not shown, so with neither set nothing here does anything.
 *
 * Only a provider that vouches for the email address is taken (Google's
 * `email_verified`, Discord's `verified`): the address is what joins a
 * sign-on to an account, so an address nobody checked would let a stranger
 * into the account of whoever really owns it. That is why Facebook is not
 * here yet: it does not say whether an address was ever confirmed.
 *
 * Accounts. A sign-on is remembered in `user_identities` (provider, the
 * provider's own id for the person, our user id). The first time a person
 * arrives:
 *   - their address already has an account: the sign-on is joined to it
 *     and they are in. An account nobody had verified becomes theirs, and
 *     whatever password a stranger gave it stops working.
 *   - no account: they pick a username and confirm 21+ and the terms (what
 *     the sign-up form asks), and the account is made, verified.
 * An account made this way has no password. "Forgot password?" gives it
 * one, and the settings that ask for the current password need that first.
 */
import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { generateId, generateJWT, verifyJWT, normalizeEmail, maskEmail } from './auth-email.js';
import { jwtSecret, SERVER_ERROR } from './auth-handlers.js';
import { validateUsername } from './username-policy.js';
import { putSettings } from './settings.js';
import { cleanState } from '../../docs/book-links.js';

/** What stands in `users.password_hash` for an account that has no password: no password hashes to it. */
export const NO_PASSWORD = 'sso$none';

/** The version of the terms and privacy policy a new account agrees to: the later of the "Last updated" dates on docs/terms.html and docs/privacy.html. */
export const TERMS_VERSION = '2026-11-28';

/** Each provider: its public id's setting, where the visitor is sent, what is asked for and what comes back. */
export const SSO_PROVIDERS = {
  google: {
    label: 'Google', setting: 'GOOGLE_CLIENT_ID',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    responseType: 'id_token', scope: 'openid email profile', nonce: true,
    // Always ask which Google account: a shared computer should not sign the last person in.
    extra: { prompt: 'select_account' },
  },
  discord: {
    label: 'Discord', setting: 'DISCORD_CLIENT_ID',
    authorize: 'https://discord.com/oauth2/authorize',
    responseType: 'token', scope: 'identify email', nonce: false,
    extra: {},
  },
};

const clean = (v) => String(v ?? '').trim();
/** A provider's client id as set, or '' when it is not (or is not the shape of one: digits, letters, dots and dashes). */
export const clientIdOf = (env, provider) => {
  const id = clean(env?.[SSO_PROVIDERS[provider]?.setting]);
  return /^[A-Za-z0-9._-]{6,200}$/.test(id) ? id : '';
};

/** The providers that are set up, as the sign-in page needs them: nothing here is secret. */
export function ssoProviders(env) {
  return Object.entries(SSO_PROVIDERS)
    .map(([id, p]) => ({ id, label: p.label, clientId: clientIdOf(env, id), authorize: p.authorize, responseType: p.responseType, scope: p.scope, nonce: p.nonce, extra: p.extra }))
    .filter((p) => p.clientId);
}

/* ---------- checking a token with its provider ---------- */

const GOOGLE_KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const KEYS_TTL_MS = 3600e3;
// Google's signing keys, kept in memory for an hour: they change every few days, and a token signed with a key not here reads them again.
let googleKeys = { at: 0, keys: [] };

async function readGoogleKeys(fetcher, now, { fresh = false } = {}) {
  if (!fresh && googleKeys.keys.length && now - googleKeys.at < KEYS_TTL_MS) return googleKeys.keys;
  const res = await fetcher(GOOGLE_KEYS_URL, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Google keys: HTTP ${res.status}`);
  const body = await res.json();
  const keys = Array.isArray(body?.keys) ? body.keys.filter((k) => k?.kty === 'RSA' && k.kid && k.n && k.e) : [];
  if (!keys.length) throw new Error('Google keys: none');
  googleKeys = { at: now, keys };
  return keys;
}
/** For tests: forget the keys in memory. */
export const forgetGoogleKeys = () => { googleKeys = { at: 0, keys: [] }; };

const part = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

/**
 * A Google ID token, checked: {subject, email, emailVerified, name}, or
 * {error} saying why not. Signed by one of Google's keys (RS256), issued
 * by Google, made for our client id, not expired, and carrying the nonce
 * the page made for this sign-in.
 */
export async function verifyGoogleToken(token, { clientId, nonce, fetcher = fetch, now = Date.now() }) {
  if (typeof token !== 'string' || token.length > 4096) return { error: 'token' };
  const [h, p, s] = token.split('.');
  if (!h || !p || !s) return { error: 'token' };
  let header; let claims;
  try { header = part(h); claims = part(p); } catch { return { error: 'token' }; }
  if (header?.alg !== 'RS256' || !header.kid) return { error: 'algorithm' };
  let jwk = (await readGoogleKeys(fetcher, now)).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await readGoogleKeys(fetcher, now, { fresh: true })).find((k) => k.kid === header.kid);
  if (!jwk) return { error: 'key' };
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const good = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, Buffer.from(s, 'base64url'), new TextEncoder().encode(`${h}.${p}`));
  if (!good) return { error: 'signature' };
  if (!GOOGLE_ISSUERS.has(claims.iss)) return { error: 'issuer' };
  if (claims.aud !== clientId) return { error: 'audience' };
  const sec = now / 1000;
  // A minute's grace either way for clocks that disagree.
  if (!Number.isFinite(claims.exp) || claims.exp < sec - 60) return { error: 'expired' };
  if (Number.isFinite(claims.iat) && claims.iat > sec + 300) return { error: 'not yet valid' };
  if (!nonce || claims.nonce !== nonce) return { error: 'nonce' };
  if (!claims.sub) return { error: 'subject' };
  return { subject: String(claims.sub), email: claims.email ?? null, emailVerified: claims.email_verified === true || claims.email_verified === 'true', name: claims.given_name ?? claims.name ?? null };
}

/**
 * A Discord access token, checked: Discord says which application it was
 * issued to (ours, or it is somebody else's token being passed off) and
 * whose it is. {subject, email, emailVerified, name} or {error}.
 */
export async function verifyDiscordToken(token, { clientId, fetcher = fetch }) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9._-]{10,200}$/.test(token)) return { error: 'token' };
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  const about = await fetcher('https://discord.com/api/v10/oauth2/@me', { headers, signal: AbortSignal.timeout(8000) });
  if (about.status === 401) return { error: 'token' };
  if (!about.ok) throw new Error(`Discord: HTTP ${about.status}`);
  const info = await about.json();
  if (String(info?.application?.id ?? '') !== clientId) return { error: 'audience' };
  const me = await fetcher('https://discord.com/api/v10/users/@me', { headers, signal: AbortSignal.timeout(8000) });
  if (me.status === 401) return { error: 'token' };
  if (!me.ok) throw new Error(`Discord: HTTP ${me.status}`);
  const user = await me.json();
  if (!user?.id) return { error: 'subject' };
  return { subject: String(user.id), email: user.email ?? null, emailVerified: user.verified === true, name: user.global_name ?? user.username ?? null };
}

const VERIFIERS = { google: verifyGoogleToken, discord: verifyDiscordToken };

/* ---------- the accounts ---------- */

// The tables are made by the worker the first time they are needed (and by migration 0007, which says the same):
// the deploy does not run migrations, and a sign-on that failed for want of a table would be nobody's to fix.
let tablesReady = false;
export async function ensureSsoTables(env) {
  if (tablesReady) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS user_identities (
      provider TEXT NOT NULL, subject TEXT NOT NULL, user_id TEXT NOT NULL, email TEXT,
      created_at INTEGER NOT NULL, last_used_at INTEGER, PRIMARY KEY (provider, subject))`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_user_identities_user ON user_identities(user_id)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS user_consents (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL, version TEXT NOT NULL, at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_user_consents_user ON user_consents(user_id)'),
  ]);
  tablesReady = true;
}
/** For tests: make the tables again. */
export const forgetSsoTables = () => { tablesReady = false; };

/** What an account agreed to and when (the terms and the 21+ line at sign-up). Never stops a sign-up: a record that cannot be written is logged. */
export async function recordConsent(env, userId, kind, now = Date.now(), version = TERMS_VERSION) {
  try {
    await ensureSsoTables(env);
    await env.DB.prepare('INSERT INTO user_consents (id, user_id, kind, version, at) VALUES (?, ?, ?, ?, ?)').bind(generateId(), userId, kind, version, now).run();
  } catch (e) { console.error('Consent record failed:', String(e?.message ?? e).slice(0, 120)); }
}

/** An account's sign-ons and what it agreed to go with it when it is deleted. */
export async function deleteSsoFor(env, userId) {
  try {
    await ensureSsoTables(env);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM user_identities WHERE user_id = ?').bind(userId),
      env.DB.prepare('DELETE FROM user_consents WHERE user_id = ?').bind(userId),
    ]);
  } catch (e) { console.error('Sign-on cleanup failed:', String(e?.message ?? e).slice(0, 120)); }
}

/** The providers an account signs in with, for its settings page. */
export async function identitiesOf(env, userId) {
  try {
    await ensureSsoTables(env);
    const { results } = await env.DB.prepare('SELECT provider FROM user_identities WHERE user_id = ? ORDER BY created_at').bind(userId).all();
    return (results ?? []).map((r) => r.provider).filter((p) => SSO_PROVIDERS[p]);
  } catch { return []; }
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const session = (env, user) => ({ token: generateJWT({ userId: user.id, email: user.email, epoch: user.session_epoch ?? 0 }, jwtSecret(env)), userId: user.id, email: user.email, username: user.username ?? null });

/** The half-made sign-up between the provider's answer and the username: signed with its own key, so it is never a session, and good for a quarter of an hour. */
const SIGNUP_MS = 15 * 60e3;
const signupSecret = (env) => `${jwtSecret(env)}:sso-signup`;
const signupToken = (env, who, now) => generateJWT({ sso: who.provider, sub: who.subject, email: who.email, until: now + SIGNUP_MS }, signupSecret(env));
function readSignup(env, token, now) {
  const p = typeof token === 'string' && token.length < 2000 ? verifyJWT(token, signupSecret(env)) : null;
  return p && SSO_PROVIDERS[p.sso] && p.sub && p.email && p.until > now ? { provider: p.sso, subject: String(p.sub), email: p.email } : null;
}

/** A username to offer: nothing taken from the person's name or address (a username is public), free at the time of asking. */
async function suggestUsername(env) {
  for (let i = 0; i < 6; i++) {
    const name = `picker${crypto.randomInt(1000, 1000000)}`;
    if (validateUsername(name).ok && !(await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(name).first())) return name;
  }
  return '';
}

const WHY = {
  off: 'That sign-in is not available right now.',
  token: 'That sign-in did not go through. Please try again.',
  email: (label) => `Your ${label} account has no verified email address. Verify it with ${label} and try again, or sign up with your email here.`,
};

/**
 * POST /api/auth/sso {provider, token, nonce}. Signs the person in when the
 * sign-on is known or its address has an account; else answers
 * {needsProfile, signup, suggestedUsername} for the page to ask for a
 * username. `deps.fetch` stands in for the providers in tests.
 */
export async function handleSso(request, env, { deps = {}, now = Date.now() } = {}) {
  try {
    const body = await request.json().catch(() => null);
    const provider = clean(body?.provider).toLowerCase();
    const spec = SSO_PROVIDERS[provider];
    const clientId = spec ? clientIdOf(env, provider) : '';
    if (!clientId) return json({ error: WHY.off }, 400);
    const who = await VERIFIERS[provider](body?.token, { clientId, nonce: typeof body?.nonce === 'string' ? body.nonce : '', fetcher: deps.fetch ?? fetch, now });
    if (who.error) { console.error(`Sign-on refused (${provider}): ${who.error}`); return json({ error: WHY.token }, 401); }
    const email = who.emailVerified ? normalizeEmail(who.email) : null;
    if (!email) return json({ error: WHY.email(spec.label) }, 403);

    await ensureSsoTables(env);
    const COLS = 'id, email, username, email_verified, session_epoch';
    // The sign-on is known: its account, whatever address the provider has for the person now.
    const known = await env.DB.prepare('SELECT user_id FROM user_identities WHERE provider = ? AND subject = ?').bind(provider, who.subject).first();
    if (known) {
      const user = await env.DB.prepare(`SELECT ${COLS} FROM users WHERE id = ?`).bind(known.user_id).first();
      if (user) {
        await env.DB.prepare('UPDATE user_identities SET last_used_at = ? WHERE provider = ? AND subject = ?').bind(now, provider, who.subject).run();
        return json(session(env, user));
      }
      // Its account was deleted: the sign-on is forgotten and the person starts again below.
      await env.DB.prepare('DELETE FROM user_identities WHERE provider = ? AND subject = ?').bind(provider, who.subject).run();
    }

    const user = await env.DB.prepare(`SELECT ${COLS} FROM users WHERE email = ? COLLATE NOCASE`).bind(email).first();
    if (user) {
      if (!user.email_verified) {
        // Signed up with a password and never verified: the provider has now vouched for the address, so the account
        // is this person's. Whatever password it was given stops working (it may have been a stranger's), and so does
        // every session and link it had.
        await env.DB.prepare(
          `UPDATE users SET email_verified = 1, verification_token = NULL, verification_token_expires = NULL, password_hash = ?,
           password_reset_token = NULL, password_reset_token_expires = NULL,
           pending_email = NULL, pending_email_token = NULL, pending_email_token_expires = NULL,
           session_epoch = COALESCE(session_epoch, 0) + 1, updated_at = ? WHERE id = ?`,
        ).bind(NO_PASSWORD, now, user.id).run();
        user.session_epoch = (user.session_epoch ?? 0) + 1;
      }
      await env.DB.prepare('INSERT OR REPLACE INTO user_identities (provider, subject, user_id, email, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(provider, who.subject, user.id, email, now, now).run();
      return json({ ...session(env, user), linked: true });
    }

    return json({ needsProfile: true, signup: signupToken(env, { provider, subject: who.subject, email }, now), suggestedUsername: await suggestUsername(env), provider, providerLabel: spec.label, email: maskEmail(email) });
  } catch (e) {
    console.error('Sign-on error:', e);
    return json({ error: SERVER_ERROR }, 500);
  }
}

/**
 * POST /api/auth/sso/complete {signup, username, agree, notifyEmail}: the
 * new account, verified (the provider vouched for the address), with no
 * password, signed in.
 */
export async function handleSsoComplete(request, env, { now = Date.now() } = {}) {
  try {
    const body = await request.json().catch(() => null);
    const who = readSignup(env, body?.signup, now);
    if (!who) return json({ error: 'That sign-in ran out of time. Please start again.', restart: true }, 401);
    if (body?.agree !== true) return json({ error: "Please confirm you're 21+ and agree to the Terms & Privacy Policy." }, 400);
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const check = validateUsername(username);
    if (!check.ok) return json({ error: check.error }, 400);

    await ensureSsoTables(env);
    // An account nobody verified, whose link has run out, holds nothing (the same rule the sign-up form applies).
    await env.DB.prepare('DELETE FROM users WHERE email_verified = 0 AND COALESCE(verification_token_expires, 0) < ? AND username = ?').bind(now, username).run();
    if (await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first()) return json({ error: 'username already taken' }, 409);
    // The address or the sign-on got an account while the username was being picked (two tabs): start again, and it signs in.
    if (await env.DB.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').bind(who.email).first()
      || await env.DB.prepare('SELECT user_id FROM user_identities WHERE provider = ? AND subject = ?').bind(who.provider, who.subject).first()) {
      return json({ error: 'That account already exists. Please sign in again.', restart: true }, 409);
    }

    const id = generateId();
    const notify = body?.notifyEmail === true ? 1 : 0;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO users (id, email, password_hash, username, email_verified, notify_potd_email, notify_picks_email, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      ).bind(id, who.email, NO_PASSWORD, username, notify, notify, now, now),
      env.DB.prepare('INSERT INTO user_identities (provider, subject, user_id, email, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(who.provider, who.subject, id, who.email, now, now),
    ]);
    await recordConsent(env, id, 'terms+21', now);
    // The state chosen on the form starts the account's settings (worker/src/settings.js's state).
    const signupState = cleanState(body?.state);
    if (signupState) await putSettings(env, { state: signupState }, id).catch(() => {});
    return json({ ...session(env, { id, email: who.email, username, session_epoch: 0 }), created: true }, 201);
  } catch (e) {
    console.error('Sign-on completion error:', e);
    return json({ error: SERVER_ERROR }, 500);
  }
}
