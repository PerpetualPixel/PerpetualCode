// The accessibility basics every page must keep (WCAG 2.1 AA; the full checks are scripts/a11y/, run in a browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const DOCS = new URL('../docs/', import.meta.url);
const PAGES = fs.readdirSync(DOCS).filter((f) => f.endsWith('.html'));
const read = (f) => fs.readFileSync(new URL(f, DOCS), 'utf8');

test('every page states its language, has a title, one main region and one main heading', () => {
  assert.ok(PAGES.length >= 8, 'the pages are found');
  for (const f of PAGES) {
    const html = read(f);
    assert.match(html, /<html lang="en">/, `${f}: language`);
    assert.match(html, /<title>[^<]+<\/title>/, `${f}: title`);
    assert.equal((html.match(/<main[\s>]/g) ?? []).length, 1, `${f}: one <main>`);
    assert.ok((html.match(/<h1[\s>]/g) ?? []).length >= 1, `${f}: an <h1>`);
  }
});

test('every page a visitor lands on links the accessibility statement, and the statement names a way to report a problem', () => {
  for (const f of PAGES.filter((p) => p !== 'play.html')) assert.match(read(f), /href="accessibility\.html"/, `${f}: links the statement`);
  const statement = read('accessibility.html');
  assert.match(statement, /WCAG\) 2\.1,\s+Level AA/);
  assert.match(statement, /mailto:bugs@perpetualpicks\.com/);
});

test('no control is nested in another: nothing but a real button carries role="button" with controls inside it', () => {
  const app = fs.readFileSync(new URL('app.js', DOCS), 'utf8');
  for (const cls of ['trend-card', 'pick-leg', 'pick-board-row', 'ufc-bout ']) assert.doesNotMatch(app, new RegExp(`class="${cls}[^"]*"[^>]*role="button"`), `${cls} is not a button-like wrapper`);
  assert.doesNotMatch(read('app.html'), /<summary[^>]*>(?:(?!<\/summary>)[\s\S])*<button/, 'no button inside a summary');
});

test('the sign-in and account fields say what they are, so a browser or a password manager can fill them', () => {
  const login = read('login.html');
  for (const id of ['login-email', 'login-password', 'register-username', 'register-email', 'register-password', 'reset-password', 'forgot-identifier']) assert.match(login, new RegExp(`id="${id}"[^>]*autocomplete="[a-z-]+"`), id);
  assert.equal((login.match(/id="[a-z]+-message" role="alert"/g) ?? []).length, 6, 'each form announces its message');
  const account = read('account.html');
  for (const id of ['notif-picks-email', 'notif-picks-sms', 'notif-tracking-report']) assert.match(account, new RegExp(`id="${id}"[^>]*aria-labelledby="lbl-`), `${id} is labelled`);
});

test('the stylesheet keeps a focus ring on everything and turns motion off when the device asks', () => {
  const css = fs.readFileSync(new URL('styles.css', DOCS), 'utf8');
  assert.match(css, /\n:focus-visible \{ outline: 2px solid #e9d5ff !important;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation-duration: 0\.01ms !important;/);
  assert.match(css, /\.skip-link:focus \{ top: 12px; \}/);
  assert.doesNotMatch(css, /(?<![-\w])color:\s*var\(--accent\)/, 'the violet accent is not a text colour (under 4.5:1 on this page); --accent-text is');
});
