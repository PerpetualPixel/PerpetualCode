// The shared test harness: a browser that serves docs/ for the site's host and answers the worker's routes from the tracked
// export, and the list of page states (each page, each app tab, and the overlays a user can open) to check.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
export const need = createRequire(import.meta.url); // playwright, axe-core and pngjs: installed apart from the repo (see README.md)
const { chromium, devices } = need('playwright');
export const DOCS = fileURLToPath(new URL('../../docs', import.meta.url));
const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', ico: 'image/x-icon', webmanifest: 'application/manifest+json' };
const T = `${DOCS}/data/tracking/`; const data = (n) => { try { return JSON.parse(fs.readFileSync(T + n, 'utf8')); } catch { return null; } };
const ROUTES = {"/trend-picks":"trend-picks.json","/tennis/picks":"tennis-picks.json","/ufc/picks":"ufc-picks.json","/ufc/event":"ufc-event.json","/live/results":"live-results.json","/live/recap":"live-recap.json","/tennis/live":"tennis-live.json","/trends":"trends-nba.json","/live":"LIVE"};
/** A Live tab with one swing alert on it, so its card is drawn and checked. */
const liveSample = () => { const now = Date.now(); const books = [{ bookId: 'fanduel', book: 'FanDuel', point: 4.5, american: -118, link: 'https://sportsbook.fanduel.com/x' }, { bookId: 'draftkings', book: 'DraftKings', point: 3.5, american: -110, link: 'https://sportsbook.draftkings.com/x' }]; return { at: now, games: [], watcher: {}, cross: [], tennis: null, tennisLive: null, tennisLower: null, swing: { rule: { move: 8, units: 0 }, today: [{ id: '401:swing', at: now - 90e3, league: 'nba', gameId: '401', game: 'Houston Rockets at Los Angeles Clippers', fav: 'HOU', dog: 'LAC', favName: 'Houston Rockets', close: -4.5, deficit: 11, score: { HOU: 20, LAC: 31 }, period: 1, clock: '0.0', point: 4.5, american: -118, bookId: 'fanduel', book: 'FanDuel', link: books[0].link, books, units: 0, status: 'pending', result: null }], record: { alerts: 3, wins: 2, losses: 1, pushes: 0, pending: 1, rate: 0.667, flat: 0.8 } } }; };
const answer = (path) => {
  if (path === '/api/auth/me') return { username: 'tester', email: 'tester@example.com', pendingEmail: null, notifications: { picksEmail: true }, hasPassword: true, sso: [] };
  if (path === '/settings') return { settings: { myBooks: ['fanduel', 'draftkings'], liveBooks: ['fanduel'], state: 'NJ' } };
  if (path === '/trend-picks') { // today's tickets: a past day's two, set back to pending so the cards draw as they do on the day
    const d = data('trend-picks.json'); const day = (d.history ?? []).find((x) => (x.bets ?? []).length >= 2);
    if (day) { const soon = Date.now() + 3 * 3600e3; d.today = { ...d.today, bets: day.bets.map((b) => ({ ...b, status: 'pending', result: null, net: undefined, legs: b.legs.map((l) => ({ ...l, result: null, actual: undefined, commenceMs: soon })) })) }; }
    return d;
  }
  const f = ROUTES[path]; if (!f) return null;
  return f === 'LIVE' ? liveSample() : data(f);
};
export const VIEWS = { desktop: { viewport: { width: 1280, height: 900 } }, phone: { ...devices['iPhone 14'] }, narrow: { viewport: { width: 320, height: 640 } } };
export async function launch() { return chromium.launch(); }
export async function context(browser, view, extra = {}) {
  const ctx = await browser.newContext({ ...VIEWS[view], bypassCSP: true, ...extra });
  await ctx.route(/.*/, (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'perpetualpicks.com') { const p = DOCS + (u.pathname === '/' ? '/index.html' : u.pathname); if (fs.existsSync(p) && fs.statSync(p).isFile()) return route.fulfill({ status: 200, contentType: MIME[p.split('.').pop()] ?? 'application/octet-stream', body: fs.readFileSync(p) }); return route.fulfill({ status: 404, body: '' }); }
    if (u.hostname.endsWith('workers.dev')) { const b = answer(u.pathname); return route.fulfill({ status: b ? 200 : 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(b ?? { error: 'not mocked' }) }); }
    return route.fulfill({ status: 204, body: '' });
  });
  return ctx;
}
const SIGNED_OUT = ['index.html', 'login.html', 'accessibility.html', 'privacy.html', 'terms.html'];
const click = (sel) => async (page) => { await page.evaluate((s) => document.querySelector(s)?.click(), sel); await page.waitForTimeout(700); };
const tab = (id) => async (page) => { await page.evaluate((i) => document.getElementById(i)?.click(), id); await page.waitForTimeout(1100); };
const esc = async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(300); };
/** The states to check, in order: [label, file, steps to reach it from the state before on the same file]. */
export const STATES = [
  ['index.html', 'index.html', []], ['login.html sign in', 'login.html', []], ['login.html create account', 'login.html', [click('[data-auth-nav="register"]')]], ['login.html forgot', 'login.html', [click('[data-auth-nav="forgot"]')]],
  ['privacy.html', 'privacy.html', []], ['terms.html', 'terms.html', []], ['accessibility.html', 'accessibility.html', []], ['account.html', 'account.html', []], ['play.html', 'play.html', []],
  ['app Pixel\'s Picks', 'app.html', [tab('tabTrendPicks')]], ['app a ticket opened', 'app.html', [click('[data-pick-toggle]')]],
  ['app Live', 'app.html', [tab('tabLive')]], ['app Results', 'app.html', [tab('tabResults')]],
  ['app Trends', 'app.html', [tab('tabTrends')]], ['app a Trends line opened', 'app.html', [click('#trendsBody .trend-card .card-open')]], ['app Trends', 'app.html', [esc]],
  ['app Parlay', 'app.html', [tab('tabParlay')]], ['app Players', 'app.html', [tab('tabPlayers')]], ['app Tennis', 'app.html', [tab('tabTennis')]],
  ['app UFC', 'app.html', [tab('tabUfc')]], ['app Slip check', 'app.html', [tab('tabSlipCheck')]],
  ['app Guide', 'app.html', [click('#guideToggle')]], ['app About', 'app.html', [click('#guideClose'), click('#aboutToggle')]],
  ['app report a bug form', 'app.html', [click('.report-bug-section button')]],
  ['app Bankroll', 'app.html', [click('#aboutClose'), click('#bankrollToggle')]], ['app Tracking dashboard', 'app.html', [click('#bankrollClose'), click('#learningToggle')]],
  ['app Trends filters sheet', 'app.html', [esc, click('#learningClose, #learningPanel .overlay-close-btn'), tab('tabTrends'), click('#trendsFilterBtn')]],
  ['app Trends period sheet', 'app.html', [esc, click('#trendsPeriodBtn')]], ['app Trends sort sheet', 'app.html', [esc, click('#trendsSortBtn')]],
  ['app a ticket leg sheet', 'app.html', [esc, tab('tabTrendPicks'), click('[data-pick-toggle][aria-expanded="false"], [data-pick-toggle]'), click('.pick-leg .card-open')]],
  ['app a UFC bout sheet', 'app.html', [esc, tab('tabUfc'), click('.ufc-bout .card-open')]],
  ['app a UFC fighter sheet', 'app.html', [click('#trendsSheet [data-ufc-fighter]')]],
  ['app books question (first run)', 'app.html', [esc, async (page) => { await page.evaluate(() => { localStorage.removeItem('pixelpick.myBooks.v1'); }); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1800); }]],
];
/** Walks the states, calling fn(page, label) at each. One page per file, so steps build on each other. */
export async function walk(ctx, fn, { only = null } = {}) {
  let page = null; let at = null; const done = new Set();
  for (const [label, file, steps] of STATES) {
    if (!fs.existsSync(`${DOCS}/${file}`)) continue;
    if (only && !only(label, file)) continue;
    if (file !== at) {
      if (page) await page.close();
      page = await ctx.newPage(); at = file;
      const signedIn = !SIGNED_OUT.includes(file);
      await page.addInitScript((s) => { if (s) { localStorage.setItem('pp_auth_token', 'x'); localStorage.setItem('pixelpick.myBooks.v1', JSON.stringify(['fanduel', 'draftkings'])); } }, signedIn);
      await page.goto(`https://perpetualpicks.com/${file}`, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(file === 'app.html' ? 1600 : 900);
    }
    for (const s of steps) await s(page);
    if (done.has(label)) continue; done.add(label);
    await fn(page, label);
  }
  if (page) await page.close();
}
