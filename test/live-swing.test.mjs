/**
 * The swing alert (worker/src/live-swing.js): an NBA favourite behind after one quarter whose live spread is eight
 * points better than it closed is posted once, with the real price, at no units, and graded at the final.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SWING, elapsedOf, swingRead, favLines, swingLines, gradeSwing, swingRecord, swingMessage, runLiveSwing, gradeSwings, getSwing, SWING_PLAYS_KEY, SWING_STATE_KEY } from '../worker/src/live-swing.js';
import { closeFrom } from '../scripts/live-watch.mjs';

const TIP = Date.parse('2026-12-10T00:10:00Z');
const NOW = TIP + 36 * 60e3; // the first quarter just over
const HOOK = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';
const RESULTS = 'https://discord.com/api/webhooks/223456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';
const ROLE = '1448000000000000001';
function makeEnv() {
  const store = new Map();
  return { store, env: { POTD_KV: { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); }, async list() { return { keys: [] }; } } } };
}
function fakeDiscord() {
  const calls = []; let n = 0;
  return { calls, fetch: async (url, init = {}) => { const body = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null; calls.push({ url, method: init.method ?? 'GET', body }); return { ok: true, status: 200, json: async () => ({ id: `99000000000000000${++n}` }) }; } };
}
const GAME = { id: '401', name: 'Houston Rockets at Los Angeles Clippers', date: new Date(TIP).toISOString(), league: 'nba' };
// The Rockets closed 4.5-point favourites on the road: the home spread is +4.5.
const logOf = ({ hou = 20, lac = 31, period = 1, clock = '0.0', state = 'in', at = NOW - 30e3, close = 4.5 } = {}) => ({ espnEventId: '401', name: GAME.name, date: GAME.date, league: 'nba', ...(close == null ? {} : { close: { spread: close, at: TIP - 600e3 } }), ticks: [{ at, state, period, clock, score: { HOU: hou, LAC: lac }, home: 'LAC', away: 'HOU', box: [] }] });
const feed = (lines) => ({ payload: { home_team: 'Los Angeles Clippers', away_team: 'Houston Rockets', bookmakers: Object.entries(lines).map(([key, [point, price]]) => ({ key, title: key, markets: [{ key: 'spreads', outcomes: [{ name: 'Houston Rockets', point, price, link: `https://book.example/${key}/hou` }, { name: 'Los Angeles Clippers', point: -point, price: -110 }] }] })) }, cost: 1 });

test('the game clock in seconds played, and the standing of a game: the favourite from the close, what it trails by, and whether it is in the window', () => {
  assert.deepEqual([elapsedOf({ period: 1, clock: '0.0' }), elapsedOf({ period: 2, clock: '12:00' }), elapsedOf({ period: 2, clock: '9:00' }), elapsedOf({ period: 1, clock: '7:41' }), elapsedOf({ period: 5, clock: '2:30' }), elapsedOf({ period: 2, clock: '' })], [720, 720, 900, 259, 3030, null]);
  const r = swingRead(logOf(), NOW);
  assert.deepEqual([r.fav, r.dog, r.favHome, r.close, r.deficit, r.elapsed, r.fairMove, r.due], ['HOU', 'LAC', false, -4.5, 11, 720, 12.1, true]);
  assert.equal(swingRead(logOf({ hou: 28, lac: 31 }), NOW).due, false, 'three behind: a line with no opinion has not moved eight');
  assert.equal(swingRead(logOf({ hou: 31, lac: 20 }), NOW).due, false, 'the favourite ahead is not the swing');
  assert.equal(swingRead(logOf({ period: 1, clock: '2:10' }), NOW).due, false, 'not before the quarter ends');
  assert.equal(swingRead(logOf({ period: 2, clock: '10:30' }), NOW).due, true, 'the first minutes of the second');
  assert.equal(swingRead(logOf({ period: 2, clock: '8:59' }), NOW).due, false, 'three minutes in, the window is shut');
  assert.equal(swingRead(logOf({ close: null }), NOW), null, 'no closing spread on file');
  assert.equal(swingRead(logOf({ close: -1 }), NOW), null, 'a one-point favourite is no favourite');
  assert.equal(swingRead(logOf({ at: NOW - 6 * 60e3 }), NOW), null, 'a score six minutes old');
  assert.equal(swingRead(logOf({ state: 'pre' }), NOW), null);
  const home = swingRead(logOf({ close: -6.5, hou: 30, lac: 20 }), NOW);
  assert.deepEqual([home.fav, home.favHome, home.close, home.deficit, home.due], ['LAC', true, -6.5, 10, true], 'a home favourite behind');
});

test('the watcher keeps the closing spread: refreshed until tip-off, never after', () => {
  const log = {};
  log.close = closeFrom(log, { state: 'pre', odds: { details: 'HOU -3.5' }, home: 'LAC', away: 'HOU', now: 1 });
  log.close = closeFrom(log, { state: 'pre', odds: { details: 'HOU -4.5' }, home: 'LAC', away: 'HOU', now: 2 });
  assert.deepEqual(log.close, { spread: 4.5, at: 2 });
  assert.deepEqual(closeFrom(log, { state: 'in', odds: { details: 'LAC -2.5' }, home: 'LAC', away: 'HOU', now: 3 }), { spread: 4.5, at: 2 }, 'a line read during the game does not replace it');
  assert.deepEqual(closeFrom({}, { state: 'in', odds: { spread: 6, homeTeamOdds: { favorite: true } }, home: 'LAC', away: 'HOU', now: 4 }), { spread: -6, at: 4, late: true }, 'a game first seen in play takes the line ESPN still shows');
  assert.equal(closeFrom({}, { state: 'pre', odds: null, home: 'LAC', away: 'HOU' }), null);
});

test('the trigger: a listed book has the favourite eight points better than it closed, at a spread\'s price; the most points first', () => {
  const lines = favLines(feed({ draftkings: [3.5, -110], fanduel: [4.5, -118], betmgm: [2.5, -105], williamhill_us: [5.5, -160] }).payload, false);
  assert.deepEqual(lines.map((l) => [l.bookId, l.point, l.american]), [['draftkings', 3.5, -110], ['fanduel', 4.5, -118], ['betmgm', 2.5, -105], ['caesars', 5.5, -160]]);
  assert.equal(lines[0].link, 'https://book.example/draftkings/hou');
  // Closed -4.5: +3.5 is the number. +2.5 is seven better, and +5.5 at -160 is another bet.
  assert.deepEqual(swingLines(lines, -4.5).map((l) => [l.bookId, l.point]), [['fanduel', 4.5], ['draftkings', 3.5]]);
  assert.deepEqual(swingLines(favLines(feed({ draftkings: [2.5, -110] }).payload, false), -4.5), []);
  assert.deepEqual(favLines(feed({ draftkings: [-3.5, -110] }).payload, true).map((l) => l.point), [3.5], 'the home side when the home team is the favourite');
});

test('the minute: a game in the window is read once, the number posted once with the role, the books and why, at no units; then graded at the final', async () => {
  const { env, store } = makeEnv();
  const d = fakeDiscord();
  let log = logOf(); let reads = 0;
  const deps = { index: { games: [GAME] }, watch: async () => log, eventId: async () => 'feed-1', spreads: async () => { reads++; return feed({ draftkings: [3.5, -110], fanduel: [4.5, -118], betmgm: [2.5, -105] }); }, fetch: d.fetch, config: { hook: HOOK, results: RESULTS, role: ROLE }, grade: false };
  const out = await runLiveSwing(env, {}, NOW, { deps });
  assert.deepEqual(out, { looked: 1, read: 1, posted: 1, graded: 0 });
  const plays = JSON.parse(store.get(SWING_PLAYS_KEY)).plays;
  assert.deepEqual(plays.map((p) => [p.id, p.fav, p.favName, p.close, p.deficit, p.point, p.american, p.book, p.units, p.status, p.books.length]), [['401:swing', 'HOU', 'Houston Rockets', -4.5, 11, 4.5, -118, 'FanDuel', 0, 'pending', 2]]);
  const sent = d.calls[0];
  assert.ok(sent.url.startsWith(HOOK) && sent.method === 'POST');
  assert.equal(sent.body.content, `<@&${ROLE}> 🏀 **SWING ALERT** · Houston Rockets +4.5 live · −118 at FanDuel · closed −4.5, down 11 after the 1st · tracked, no units`);
  assert.deepEqual(sent.body.allowed_mentions, { parse: [], users: [], roles: [ROLE] });
  const text = sent.body.embeds[0].description;
  assert.match(text, /HOU 20, LAC 31 · end of the 1st/);
  assert.match(text, /Closed \*\*HOU −4\.5\*\*\. Live \*\*\+4\.5\*\* at FanDuel: 9 points better\./);
  assert.match(text, /tracked at no units until its own record says more/);
  assert.match(text, /\*\*FanDuel\*\* \+4\.5 −118 · \[Open\]\(https:\/\/book\.example\/fanduel\/hou\)\n\*\*DraftKings\*\* \+3\.5 −110/);
  assert.deepEqual(sent.body.components[0].components.map((b) => b.label), ['FanDuel +4.5 −118', 'DraftKings +3.5 −110', 'Live board']);
  assert.doesNotMatch(JSON.stringify(sent.body), /workers\.dev/);
  // The next minutes: not read again, not posted again.
  await runLiveSwing(env, {}, NOW + 60e3, { deps: { ...deps, watch: async () => logOf({ period: 2, clock: '11:10', at: NOW + 30e3 }) } });
  await runLiveSwing(env, {}, NOW + 180e3, { deps: { ...deps, watch: async () => logOf({ period: 2, clock: '9:30', at: NOW + 150e3 }) } });
  assert.deepEqual([reads, d.calls.length], [1, 1]);
  // The final: Houston lose by three, and +4.5 covers. The result goes to the results channel, with the record.
  log = logOf({ hou: 108, lac: 111, period: 4, clock: '0.0', state: 'post', at: NOW + 2 * 3600e3 });
  const done = await gradeSwings(env, NOW + 2.2 * 3600e3, { deps });
  assert.equal(done, 1);
  const graded = JSON.parse(store.get(SWING_PLAYS_KEY)).plays[0];
  assert.deepEqual([graded.status, graded.result, graded.net, graded.final], ['graded', 'win', 0.85, { HOU: 108, LAC: 111 }]);
  const res = d.calls[1];
  assert.ok(res.url.startsWith(RESULTS));
  assert.match(res.body.content, /^✅ \*\*SWING ALERT COVERED\*\* · Houston Rockets \+4\.5 · final HOU 108, LAC 111$/);
  assert.deepEqual(res.body.allowed_mentions, { parse: [], users: [] }, 'a result tags no one');
  assert.match(res.body.embeds[0].description, /Swing alerts so far: 1-0, \+0\.85 units at one unit each\./);
  const view = await getSwing(env, NOW + 2.3 * 3600e3);
  assert.deepEqual([view.record, view.today.length, view.today[0].messageId, view.rule], [{ alerts: 1, wins: 1, losses: 0, pushes: 0, pending: 0, rate: 1, flat: 0.85 }, 1, undefined, { move: 8, units: 0 }]);
});

test('no number, no post: the game is read again two minutes on, three times at most, and a game outside its first hour is not looked at', async () => {
  const { env, store } = makeEnv();
  const d = fakeDiscord(); let reads = 0;
  const deps = { index: { games: [GAME] }, watch: async () => logOf({ at: Date.now() }), eventId: async () => 'feed-1', spreads: async () => { reads++; return feed({ draftkings: [2.5, -110] }); }, fetch: d.fetch, config: { hook: HOOK, role: ROLE }, grade: false };
  const at = (ms) => ({ deps: { ...deps, watch: async () => logOf({ at: ms - 20e3 }) } });
  for (const m of [0, 1, 2, 3, 4, 5, 6, 7]) await runLiveSwing(env, {}, NOW + m * 60e3, at(NOW + m * 60e3));
  assert.deepEqual([reads, d.calls.length, store.has(SWING_PLAYS_KEY)], [3, 0, false], 'read at minutes 0, 2 and 4, and no more');
  const st = JSON.parse(store.get(SWING_STATE_KEY));
  assert.deepEqual([st.credits, st.games['401'].reads, st.games['401'].last.best], [3, 3, 2.5]);
  const late = await runLiveSwing(env, {}, TIP + 2 * 3600e3, at(TIP + 2 * 3600e3));
  assert.equal(late.looked, 0);
  const nfl = await runLiveSwing(env, {}, NOW, { deps: { ...deps, index: { games: [{ ...GAME, league: 'nfl' }] } } });
  assert.equal(nfl.looked, 0, 'the NBA only');
  // No feed id for the game: nothing to read.
  const noId = makeEnv();
  assert.deepEqual(await runLiveSwing(noId.env, {}, NOW, { deps: { ...deps, eventId: async () => null, watch: async () => logOf() } }), { looked: 1, read: 0, posted: 0, graded: 0 });
});

test('the grade and the record: the margin and the points taken; a push returns nothing; the record says what one unit an alert would have made', () => {
  const play = { fav: 'HOU', dog: 'LAC', point: 3.5, american: -110 };
  const fin = (hou, lac, state = 'post') => ({ state, score: { HOU: hou, LAC: lac } });
  assert.deepEqual(gradeSwing(play, fin(100, 103)), { result: 'win', final: { HOU: 100, LAC: 103 }, net: 0.91 });
  assert.equal(gradeSwing(play, fin(100, 104)).result, 'loss');
  assert.deepEqual([gradeSwing({ ...play, point: 3 }, fin(100, 103)).result, gradeSwing({ ...play, point: 3 }, fin(100, 103)).net], ['push', 0]);
  assert.equal(gradeSwing(play, fin(100, 90, 'in')), null, 'not until the final');
  assert.deepEqual(swingRecord([{ result: 'win', net: 0.91 }, { result: 'loss', net: -1 }, { result: 'win', net: 0.87 }, { result: 'push', net: 0 }, { result: null }]), { alerts: 5, wins: 2, losses: 1, pushes: 1, pending: 1, rate: 0.667, flat: 0.78 });
  const lost = swingMessage({ ...play, favName: 'Houston Rockets', game: 'Houston Rockets at Los Angeles Clippers', close: -4.5, deficit: 11, score: { HOU: 20, LAC: 31 }, period: 1, book: 'DraftKings', result: 'loss', final: { HOU: 95, LAC: 110 }, books: [] });
  assert.match(lost.payload.content, /^❌ \*\*SWING ALERT MISSED\*\*/);
  assert.equal(lost.payload.components, undefined);
  assert.equal(SWING.units, 0);
});
