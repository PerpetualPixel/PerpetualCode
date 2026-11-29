/**
 * Single sign-on (worker/src/sso.js; 2026-11-28, the owner: "I'd like for
 * users to be able to use their Google, Facebook etc (the usual) single
 * sign on to join"). A provider's token is checked with the provider before
 * it means anything, only an address the provider vouches for joins a
 * sign-on to an account, and with no client id set nothing is on.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import worker from '../worker/src/index.js';
import { hashPassword, generateJWT } from '../worker/src/auth-email.js';
import { SSO_PROVIDERS, NO_PASSWORD, TERMS_VERSION, ssoProviders, clientIdOf, verifyGoogleToken, verifyDiscordToken, handleSso, handleSsoComplete, ensureSsoTables, forgetSsoTables, forgetGoogleKeys } from '../worker/src/sso.js';
import { makeEnv, req, linkToken } from './helpers/worker-env.mjs';

const GOOGLE_ID = '1234567890-abcdefghijklmnop.apps.googleusercontent.com';
const DISCORD_ID = '1408438245594763375';
const NOW = Date.parse('2026-11-28T18:00:00Z');
const ctx = { waitUntil() {} };
const call = async (env, path, opts) => {
  const res = await worker.fetch(req(path, opts), env, ctx);
  let body = null; try { body = await res.json(); } catch { /* no body */ }
  return { status: res.status, body, headers: res.headers };
};
const read = async (res) => ({ status: res.status, body: await res.json() });

// A signing key of our own standing in for Google's, and a second one Google does not have.
const pair = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const GOOGLE_KEY = pair(); const OTHER_KEY = pair();
const jwk = (key, kid) => ({ ...key.publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function idToken(claims = {}, { key = GOOGLE_KEY, kid = 'k1', alg = 'RS256' } = {}) {
  const body = `${b64({ alg, kid, typ: 'JWT' })}.${b64({ iss: 'https://accounts.google.com', aud: GOOGLE_ID, sub: '1001', email: 'Jo@Example.com', email_verified: true, given_name: 'Jo', nonce: 'n1', iat: NOW / 1000 - 5, exp: NOW / 1000 + 3600, ...claims })}`;
  return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), key.privateKey).toString('base64url')}`;
}
const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
/** The providers: Google's keys, and Discord answering for one token. */
function providers({ discord = { app: DISCORD_ID, user: { id: '2002', username: 'jo', global_name: 'Jo', email: 'jo@example.com', verified: true } }, keys = [jwk(GOOGLE_KEY, 'k1')] } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push(String(url));
    if (String(url).includes('googleapis.com/oauth2/v3/certs')) return reply({ keys });
    if (init.headers?.Authorization !== 'Bearer discord-token-1') return reply({ message: '401: Unauthorized' }, 401);
    if (String(url).endsWith('/oauth2/@me')) return reply({ application: { id: discord.app }, scopes: ['identify', 'email'], user: discord.user });
    if (String(url).endsWith('/users/@me')) return reply(discord.user);
    return reply({}, 404);
  };
  return { fetch, calls };
}
const env0 = (extra = {}) => makeEnv({ GOOGLE_CLIENT_ID: GOOGLE_ID, DISCORD_CLIENT_ID: DISCORD_ID, ...extra });
const sso = async (env, body, p = providers()) => read(await handleSso(req('/api/auth/sso', { body }), env, { deps: { fetch: p.fetch }, now: NOW }));
const complete = async (env, body, now = NOW) => read(await handleSsoComplete(req('/api/auth/sso/complete', { body }), env, { now }));
const google = (claims) => ({ provider: 'google', token: idToken(claims), nonce: 'n1' });
const row = (env, id) => env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
const identities = async (env) => (await env.DB.prepare('SELECT provider, subject, user_id, email FROM user_identities ORDER BY provider').all()).results.map((r) => ({ ...r }));

test('with no client id set nothing is on; a provider is listed with its public values once its id is set, and never anything secret', async () => {
  forgetGoogleKeys();
  assert.deepEqual(ssoProviders({}), []);
  assert.deepEqual((await call(makeEnv(), '/api/auth/sso/providers', { method: 'GET' })).body, { providers: [] });
  assert.equal((await sso(makeEnv(), google())).status, 400, 'a sign-on for a provider that is off is refused');
  assert.equal(clientIdOf({ GOOGLE_CLIENT_ID: 'not an id <script>' }, 'google'), '', 'what is not the shape of an id is not one');

  const env = env0({ JWT_SECRET: 'a-secret-nobody-should-see-0123456789' });
  const r = await call(env, '/api/auth/sso/providers', { method: 'GET' });
  assert.deepEqual(r.body.providers.map((p) => [p.id, p.clientId, p.responseType, p.nonce]), [['google', GOOGLE_ID, 'id_token', true], ['discord', DISCORD_ID, 'token', false]]);
  for (const p of r.body.providers) assert.match(p.authorize, /^https:\/\/(accounts\.google\.com|discord\.com)\//);
  assert.ok(!JSON.stringify(r.body).includes('a-secret-nobody'));
  assert.deepEqual(Object.keys(SSO_PROVIDERS), ['google', 'discord'], 'Facebook is not here: it does not say whether an address was confirmed');
});

test('a Google token counts only when Google signed it, for our client id, for this sign-in, and it has not run out', async () => {
  forgetGoogleKeys();
  const p = providers();
  const check = (token, over = {}) => verifyGoogleToken(token, { clientId: GOOGLE_ID, nonce: 'n1', fetcher: p.fetch, now: NOW, ...over });
  assert.deepEqual(await check(idToken()), { subject: '1001', email: 'Jo@Example.com', emailVerified: true, name: 'Jo' });
  assert.equal(p.calls.length, 1);
  await check(idToken());
  assert.equal(p.calls.length, 1, 'the keys are kept, not read for every sign-in');

  assert.equal((await check(idToken({ aud: 'someone-elses-app.apps.googleusercontent.com' }))).error, 'audience', 'a token made for another site is not one for ours');
  assert.equal((await check(idToken({ nonce: 'another' }))).error, 'nonce');
  assert.equal((await check(idToken(), { nonce: '' })).error, 'nonce');
  assert.equal((await check(idToken({ exp: NOW / 1000 - 3600 }))).error, 'expired');
  assert.equal((await check(idToken({ iss: 'https://accounts.example.com' }))).error, 'issuer');
  assert.equal((await check(idToken({}, { key: OTHER_KEY }))).error, 'signature', 'signed by a key that is not Google\'s');
  assert.equal((await check(idToken({}, { alg: 'none' }))).error, 'algorithm');
  assert.equal((await check(idToken({}, { alg: 'HS256' }))).error, 'algorithm');
  // The claims changed after signing.
  const [h, , s] = idToken().split('.');
  assert.equal((await check(`${h}.${b64({ iss: 'https://accounts.google.com', aud: GOOGLE_ID, sub: '9999', email: 'victim@example.com', email_verified: true, nonce: 'n1', exp: NOW / 1000 + 3600 })}.${s}`)).error, 'signature');
  for (const junk of ['', 'a.b', 'x'.repeat(5000), null, 42]) assert.equal((await check(junk)).error, 'token');
  assert.equal((await check(idToken({ email_verified: false }))).emailVerified, false);

  // A key Google started using since the keys were read: read again, once.
  const before = p.calls.length;
  assert.equal((await check(idToken({}, { kid: 'k2' }))).error, 'key');
  assert.equal(p.calls.length, before + 1);
});

test('a Discord token counts only when Discord says it was issued to our application', async () => {
  const check = (token, p) => verifyDiscordToken(token, { clientId: DISCORD_ID, fetcher: p.fetch });
  assert.deepEqual(await check('discord-token-1', providers()), { subject: '2002', email: 'jo@example.com', emailVerified: true, name: 'Jo' });
  assert.equal((await check('discord-token-1', providers({ discord: { app: '999', user: { id: '2002', email: 'jo@example.com', verified: true } } }))).error, 'audience', 'a token another application was given is not ours');
  assert.equal((await check('some-other-token', providers())).error, 'token');
  assert.equal((await check('not a token', providers())).error, 'token');
  assert.equal((await check('discord-token-1', providers({ discord: { app: DISCORD_ID, user: { id: '2002', email: 'jo@example.com', verified: false } } }))).emailVerified, false);
});

test('a new person: a username and the two boxes, then a verified account with no password, signed in; next time straight in', async () => {
  forgetGoogleKeys();
  const env = env0();
  const first = await sso(env, google());
  assert.equal(first.status, 200);
  assert.deepEqual([first.body.needsProfile, first.body.provider, first.body.providerLabel, first.body.email], [true, 'google', 'Google', 'jo***@example.com']);
  assert.match(first.body.suggestedUsername, /^picker\d{4,6}$/, 'nothing of the person\'s name or address: a username is public');
  assert.equal(first.body.token, undefined);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first()).n, 0, 'nothing is made until the username is picked');

  // The half-made sign-up is not a session, and a session is not a sign-up.
  assert.equal((await call(env, '/api/auth/me', { method: 'GET', token: first.body.signup })).status, 401);
  assert.equal((await complete(env, { signup: generateJWT({ sso: 'google', sub: '1001', email: 'jo@example.com', until: NOW + 60e3 }, env.JWT_SECRET), username: 'jo1', agree: true })).status, 401);

  assert.equal((await complete(env, { signup: first.body.signup, username: 'jo1' })).status, 400, 'the 21+ and terms box');
  assert.equal((await complete(env, { signup: first.body.signup, username: 'x', agree: true })).status, 400);
  assert.equal((await complete(env, { signup: first.body.signup, username: 'jo1', agree: true }, NOW + 16 * 60e3)).body.restart, true, 'a quarter of an hour, no longer');

  // The state chosen on the form starts the account's settings (the test env may have no KV: then nothing is kept and the sign-up still stands).
  const kv = new Map(); if (!env.POTD_KV) env.POTD_KV = { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); }, delete: async (k) => { kv.delete(k); } };
  const made = await complete(env, { signup: first.body.signup, username: 'jo1', agree: true, notifyEmail: true, state: 'va' });
  assert.equal(made.status, 201);
  assert.equal((await (await import('../worker/src/settings.js')).getSettings(env, made.body.userId))?.state, 'VA', 'the state they chose is on the account');
  assert.deepEqual([made.body.username, made.body.email, made.body.created], ['jo1', 'jo@example.com', true]);
  const user = await row(env, made.body.userId);
  assert.deepEqual([user.email, user.email_verified, user.password_hash, user.notify_picks_email, user.username], ['jo@example.com', 1, NO_PASSWORD, 1, 'jo1']);
  assert.deepEqual(await identities(env), [{ provider: 'google', subject: '1001', user_id: user.id, email: 'jo@example.com' }]);
  assert.deepEqual((await env.DB.prepare('SELECT kind, version FROM user_consents WHERE user_id = ?').bind(user.id).all()).results.map((r) => ({ ...r })), [{ kind: 'terms+21', version: TERMS_VERSION }]);

  const me = await call(env, '/api/auth/me', { method: 'GET', token: made.body.token });
  assert.deepEqual([me.status, me.body.verified, me.body.hasPassword, me.body.signInWith], [200, true, false, ['google']]);
  assert.equal((await complete(env, { signup: first.body.signup, username: 'jo2', agree: true })).status, 409, 'the same sign-up twice makes one account');

  // Next time: straight in, whatever address Google has for the person now.
  const again = await sso(env, google({ email: 'new.address@example.com' }));
  assert.deepEqual([again.status, again.body.userId, again.body.username, again.body.needsProfile], [200, user.id, 'jo1', undefined]);
  assert.equal((await call(env, '/api/auth/me', { method: 'GET', token: again.body.token })).status, 200);

  // No password opens it; "Forgot password?" gives it one.
  for (const guess of ['', NO_PASSWORD, 'sso', 'password']) assert.equal((await call(env, '/api/auth/login', { body: { identifier: 'jo1', password: guess } })).status === 200, false, guess);
  await call(env, '/api/auth/forgot-password', { body: { identifier: 'jo1' } });
  const reset = linkToken(env, 'jo@example.com', 'resetToken');
  assert.equal((await call(env, '/api/auth/reset-password', { body: { token: reset, newPassword: 'a password of my own' } })).status, 200);
  const signedIn = await call(env, '/api/auth/login', { body: { identifier: 'jo1', password: 'a password of my own' } });
  assert.equal(signedIn.status, 200);
  assert.equal((await call(env, '/api/auth/me', { method: 'GET', token: signedIn.body.token })).body.hasPassword, true);
  assert.equal((await sso(env, google())).body.userId, user.id, 'and Google still does');
});

test('an address that already has an account: the sign-on joins it; one nobody had verified becomes this person\'s and its password stops working', async () => {
  forgetGoogleKeys();
  const env = env0();
  const hash = await hashPassword('correct horse');
  await env.DB.prepare('INSERT INTO users (id, email, password_hash, username, email_verified, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)').bind('u1', 'JO@example.com', hash, 'owner1', NOW, NOW).run();
  const r = await sso(env, google());
  assert.deepEqual([r.status, r.body.userId, r.body.username, r.body.linked], [200, 'u1', 'owner1', true]);
  assert.equal((await row(env, 'u1')).password_hash, hash, 'a verified account keeps its password');
  assert.equal((await call(env, '/api/auth/login', { body: { identifier: 'owner1', password: 'correct horse' } })).status, 200);
  assert.deepEqual((await call(env, '/api/auth/me', { method: 'GET', token: r.body.token })).body.signInWith, ['google']);

  // Discord with the same address joins the same account.
  const d = await sso(env, { provider: 'discord', token: 'discord-token-1' });
  assert.deepEqual([d.status, d.body.userId], [200, 'u1']);
  assert.deepEqual((await identities(env)).map((i) => [i.provider, i.subject, i.user_id]), [['discord', '2002', 'u1'], ['google', '1001', 'u1']]);

  // Somebody signed up with this address and a password of their own and never verified it.
  const env2 = env0();
  await env2.DB.prepare('INSERT INTO users (id, email, password_hash, username, email_verified, verification_token, verification_token_expires, session_epoch, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, 0, ?, ?)')
    .bind('s1', 'jo@example.com', await hashPassword('the stranger knows this'), 'squat1', 'tok', NOW + 3600e3, NOW, NOW).run();
  const stale = generateJWT({ userId: 's1', email: 'jo@example.com', epoch: 0 }, env2.JWT_SECRET);
  const taken = await sso(env2, google());
  assert.deepEqual([taken.status, taken.body.userId], [200, 's1']);
  const after = await row(env2, 's1');
  assert.deepEqual([after.email_verified, after.password_hash, after.verification_token, after.session_epoch], [1, NO_PASSWORD, null, 1]);
  assert.equal((await call(env2, '/api/auth/login', { body: { identifier: 'squat1', password: 'the stranger knows this' } })).status, 401);
  assert.equal((await call(env2, '/api/auth/me', { method: 'GET', token: stale })).status, 401, 'and any session it had is dead');
  assert.equal((await call(env2, '/api/auth/me', { method: 'GET', token: taken.body.token })).status, 200);
});

test('an address the provider does not vouch for joins nothing and makes nothing; a token that fails is refused without saying why', async () => {
  forgetGoogleKeys();
  const env = env0();
  await env.DB.prepare('INSERT INTO users (id, email, password_hash, username, email_verified, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)').bind('u1', 'jo@example.com', await hashPassword('correct horse'), 'owner1', NOW, NOW).run();
  const g = await sso(env, google({ email_verified: false }));
  assert.equal(g.status, 403); assert.match(g.body.error, /no verified email/);
  const d = await sso(env, { provider: 'discord', token: 'discord-token-1' }, providers({ discord: { app: DISCORD_ID, user: { id: '2002', email: 'jo@example.com', verified: false } } }));
  assert.equal(d.status, 403);
  assert.equal((await sso(env, google({ email: undefined }))).status, 403);
  assert.deepEqual(await identities(env), [], 'a stranger with an unverified copy of the address is not let into its account');

  const bad = await sso(env, { provider: 'google', token: idToken({ aud: 'another-app' }), nonce: 'n1' });
  assert.deepEqual([bad.status, bad.body.error], [401, 'That sign-in did not go through. Please try again.']);
  assert.equal((await sso(env, { provider: 'discord', token: 'discord-token-1' }, providers({ discord: { app: '999', user: { id: '1' } } }))).status, 401);
  assert.equal((await sso(env, { provider: 'facebook', token: 'x' })).status, 400);
  assert.equal((await sso(env, {})).status, 400);
});

test('a username somebody has is refused; deleting the account takes its sign-ons with it, and the same person starts again as new', async () => {
  forgetGoogleKeys();
  const env = env0();
  await env.DB.prepare('INSERT INTO users (id, email, password_hash, username, email_verified, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)').bind('u9', 'other@example.com', await hashPassword('x'.repeat(12)), 'taken1', NOW, NOW).run();
  const first = await sso(env, google());
  assert.equal((await complete(env, { signup: first.body.signup, username: 'taken1', agree: true })).status, 409);
  const made = await complete(env, { signup: first.body.signup, username: 'jo1', agree: true });
  assert.equal(made.status, 201);

  // Deleting asks for the password, which the account gets from "Forgot password?".
  assert.equal((await call(env, '/api/account', { method: 'DELETE', token: made.body.token, body: { currentPassword: NO_PASSWORD } })).status, 401);
  await call(env, '/api/auth/forgot-password', { body: { identifier: 'jo1' } });
  await call(env, '/api/auth/reset-password', { body: { token: linkToken(env, 'jo@example.com', 'resetToken'), newPassword: 'a password of my own' } });
  const login = await call(env, '/api/auth/login', { body: { identifier: 'jo1', password: 'a password of my own' } });
  assert.equal((await call(env, '/api/account', { method: 'DELETE', token: login.body.token, body: { currentPassword: 'a password of my own' } })).status, 200);
  assert.deepEqual(await identities(env), []);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM user_consents WHERE user_id = ?').bind(made.body.userId).first()).n, 0);
  assert.equal((await sso(env, google())).body.needsProfile, true);
});

test('the tables are made by the worker when they are not there; the sign-up form\'s box is kept on record when the page sends it', async () => {
  forgetGoogleKeys();
  const env = env0();
  env.DB.raw.exec('DROP TABLE user_identities; DROP TABLE user_consents;');
  forgetSsoTables();
  assert.equal((await sso(env, google())).body.needsProfile, true);
  assert.deepEqual(env.DB.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('user_identities', 'user_consents') ORDER BY name").all().map((r) => r.name), ['user_consents', 'user_identities']);
  await ensureSsoTables(env);

  // The sign-up form: the box is on record when the page sends it, and its absence stops nothing.
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('turnstile/v0/siteverify')) return new Response(JSON.stringify({ success: true, action: 'signup', hostname: 'perpetualpicks.com' }), { headers: { 'Content-Type': 'application/json' } });
    throw new Error(`no network in tests: ${url}`);
  };
  try {
    const waits = [];
    const signUp = async (body) => { const res = await worker.fetch(req('/api/auth/register', { body: { password: 'a good password', turnstileToken: 'tt', ...body } }), reg, { waitUntil(p) { waits.push(p); } }); await Promise.all(waits.splice(0)); return res.status; };
    const reg = makeEnv({ TURNSTILE_SECRET: 't' });
    assert.equal(await signUp({ email: 'a@example.com', username: 'first1', agree21: true }), 201);
    assert.equal(await signUp({ email: 'b@example.com', username: 'second1' }), 201);
    const consents = (await reg.DB.prepare('SELECT u.username, c.kind, c.version FROM user_consents c JOIN users u ON u.id = c.user_id').all()).results.map((r) => ({ ...r }));
    assert.deepEqual(consents, [{ username: 'first1', kind: 'terms+21', version: TERMS_VERSION }]);
  } finally { globalThis.fetch = realFetch; }

  assert.match(fs.readFileSync(new URL('../worker/src/migrations/0007_single_sign_on.sql', import.meta.url), 'utf8'), /CREATE TABLE IF NOT EXISTS user_identities[\s\S]*CREATE TABLE IF NOT EXISTS user_consents/, 'and the migration says the same, so applying it changes nothing');
});

test('the sign-in page: the buttons stay hidden until the worker says a provider is on, no script comes from a provider, and a return that was not started here is refused', () => {
  const html = fs.readFileSync(new URL('../docs/login.html', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../docs/login.js', import.meta.url), 'utf8');
  assert.equal((html.match(/class="sso hidden" data-sso-block/g) ?? []).length, 2, 'on the sign-in form and the sign-up form');
  for (const id of Object.keys(SSO_PROVIDERS)) assert.equal((html.match(new RegExp(`class="sso-btn sso-${id} hidden" data-sso="${id}"`, 'g')) ?? []).length, 2, id);
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /script-src 'self' https:\/\/challenges\.cloudflare\.com;/, 'the page still runs no script but its own and the sign-up challenge');
  assert.doesNotMatch(csp, /google|discord|facebook/);
  assert.match(js, /saved\.state !== state/);
  assert.match(js, /window\.history\.replaceState\(\{\}, document\.title, 'login\.html'\);\n\n  if \(!saved/, 'the token leaves the address bar before anything is done with it');
  assert.match(html, /id="sso-agree-21" required/);
  const account = fs.readFileSync(new URL('../docs/account.js', import.meta.url), 'utf8');
  assert.match(account, /data\.hasPassword === false/);
});
