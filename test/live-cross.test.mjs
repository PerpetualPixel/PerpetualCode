/**
 * The multi-game live parlay (worker/src/live-cross.js; 2026-11-29, the owner: "You may use players from different
 * games ... put together a safer parlay and unit size accordingly. So maybe it's -150 but it's 3 guys to get a
 * couple more points or a couple rebounds and they are on pace to get them before the game ends and they usually
 * meet that line or near it. These parlays should be posted too").
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CROSS_ON, CROSS_RULE, safeLegs, buildCross, crossUnits, historyAt, runCross, readCross, getCrossBoard, crossKey } from '../worker/src/live-cross.js';
import { crossPost, gradeCross, crossWhy, slipLine, slipMessage, syncBasketballDiscord, liveBookRedirect, DISCORD_NBA_LEDGER_KEY } from '../worker/src/discord-nba.js';
import { liveSlipHash } from '../docs/live-slips.js';

const NOW = Date.parse('2026-11-30T02:10:00Z');
const o = (player, point, price, link = null) => ({ name: 'Over', description: player, point, price, link });
const tickOf = (box, over = {}) => ({ at: NOW - 30e3, state: 'in', detail: '6:00 - 3rd', period: 3, clock: '6:00', score: { AAA: 80, BBB: 78 }, box, ...over });
const man = (id, name, team, stats) => ({ id, name, team, stats: { fouls: '1', ...Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, String(v)])) } });
const log = (...values) => values.map((value) => ({ value }));
const G1 = { id: 'g1', name: 'Oklahoma City Thunder at Denver Nuggets', league: 'nba', date: '2026-11-30T01:00:00Z' };
const G2 = { id: 'g2', name: 'Philadelphia 76ers at Boston Celtics', league: 'nba', date: '2026-11-30T01:00:00Z' };
const G3 = { id: 'g3', name: 'San Antonio Spurs at Dallas Mavericks', league: 'nba', date: '2026-11-30T01:00:00Z' };
const T1 = tickOf([man('1', 'Shai Gilgeous-Alexander', 'OKC', { points: 28, rebounds: 4 }), man('9', 'New Guy', 'DEN', { points: 20 })], { score: { OKC: 80, DEN: 78 } });
const T2 = tickOf([man('2', 'Tyrese Maxey', 'PHI', { points: 22, assists: 5 })], { score: { PHI: 70, BOS: 72 } });
const T3 = tickOf([man('3', 'Victor Wembanyama', 'SA', { points: 18, rebounds: 9 })], { score: { SA: 75, DAL: 74 } });
const book = (key, lines) => ({ key, markets: [{ key: 'player_points_alternate', outcomes: lines.filter((l) => l[0] === 'p').map((l) => o(l[1], l[2], l[3], `https://${key}.example/${l[1].split(' ')[0]}-${l[2]}`)) }, { key: 'player_rebounds_alternate', outcomes: lines.filter((l) => l[0] === 'r').map((l) => o(l[1], l[2], l[3], `https://${key}.example/${l[1].split(' ')[0]}-${l[2]}`)) }] });
const P1 = { at: NOW - 60e3, bookmakers: [book('fanduel', [['p', 'Shai Gilgeous-Alexander', 30.5, -600], ['p', 'Shai Gilgeous-Alexander', 34.5, -260], ['p', 'New Guy', 22.5, -500]]), book('draftkings', [['p', 'Shai Gilgeous-Alexander', 30.5, -650]])] };
const P2 = { at: NOW - 60e3, bookmakers: [book('fanduel', [['p', 'Tyrese Maxey', 24.5, -500]]), book('draftkings', [['p', 'Tyrese Maxey', 24.5, -480]])] };
const P3 = { at: NOW - 60e3, bookmakers: [book('fanduel', [['r', 'Victor Wembanyama', 10.5, -550], ['r', 'Victor Wembanyama', 13.5, -260]]), book('draftkings', [['r', 'Victor Wembanyama', 10.5, -520]])] };
const LOGS = {
  '1:points': log(33, 31, 36, 29, 40, 32, 35, 31, 28, 34), // over 30.5 in 8 of 10; over 34.5 in 3
  '2:points': log(27, 25, 30, 22, 26, 31, 25, 28, 24, 29), // over 24.5 in 8 of 10
  '3:rebounds': log(12, 11, 9, 14, 11, 13, 12, 10, 11, 15), // over 10.5 in 8 of 10; over 13.5 in 2
};

test('a safe leg: needs a little more, on pace for it, usually gets there, at a real short price', () => {
  const legs = safeLegs(G1, P1, T1, LOGS);
  assert.deepEqual(legs.map((l) => [l.bookId, l.player, l.point]), [['draftkings', 'Shai Gilgeous-Alexander', 30.5], ['fanduel', 'Shai Gilgeous-Alexander', 30.5]]);
  const sga = legs.find((l) => l.bookId === 'fanduel');
  assert.deepEqual([sga.current, sga.need, sga.pace, sga.hist, sga.gameId, sga.game], [28, 3, 45, { hits: 8, games: 10 }, 'g1', G1.name], 'he has 28 with three eighths of the game left: three more for 30.5, a number he passed in 8 of his last 10');
  assert.ok(!legs.some((l) => l.point === 34.5), '34.5 is a number he reaches in 3 of 10: not one he usually meets');
  assert.ok(!legs.some((l) => l.player === 'New Guy'), 'a player with no game log on file is not used');
  // The tests one at a time.
  const one = (over) => safeLegs(G1, over.payload ?? P1, over.tick ?? T1, over.logs ?? LOGS, over.opts).filter((l) => l.bookId === 'fanduel').length;
  assert.equal(one({}), 1);
  assert.equal(one({ tick: tickOf([man('1', 'Shai Gilgeous-Alexander', 'OKC', { points: 20 })], { score: { OKC: 80, DEN: 78 } }) }), 0, 'needing eleven more is not "a couple more points"');
  assert.equal(one({ tick: { ...T1, period: 1, clock: '6:00', detail: '6:00 - 1st' } }), 0, 'too early: the pace is a few minutes of noise');
  assert.equal(one({ tick: { ...T1, period: 4, clock: '2:00', detail: '2:00 - 4th' } }), 0, 'too late: little game left');
  assert.equal(one({ tick: { ...T1, state: 'post' } }), 0);
  assert.equal(one({ tick: { ...T1, score: { OKC: 100, DEN: 70 } } }), 0, 'a blowout: the starters sit');
  assert.equal(one({ tick: tickOf([{ ...man('1', 'Shai Gilgeous-Alexander', 'OKC', { points: 28 }), stats: { points: '28', fouls: '5' } }], { score: { OKC: 80, DEN: 78 } }) }), 0, 'foul trouble: his minutes are not his own');
  assert.equal(one({ logs: { '1:points': log(33, 20, 21, 29, 40, 22, 25, 31, 28, 34) } }), 0, 'over the number in 4 of 10: not usual');
  assert.equal(one({ logs: { '1:points': log(33, 31, 36) } }), 0, 'three games is too few to say what is usual');
  assert.equal(one({ logs: { '1:points': log(52, 49, 55, 47, 51, 50, 48, 53, 46, 50) } }), 0, 'on pace for 45 when he averages 50: over the number, but not a good night by his own measure');
  assert.equal(one({ payload: { ...P1, bookmakers: [book('fanduel', [['p', 'Shai Gilgeous-Alexander', 30.5, -600]])] } }), 0, 'a number only one book prices cannot be checked against anything');
  // 2026-11-29, the first ticket made: a player on 4 points for 7.5 with over half the game left. Inside the pace test, and not "a couple more".
  const quiet = safeLegs(G1, { ...P1, bookmakers: [book('fanduel', [['p', 'Shai Gilgeous-Alexander', 7.5, -425]]), book('draftkings', [['p', 'Shai Gilgeous-Alexander', 7.5, -450]])] }, tickOf([man('1', 'Shai Gilgeous-Alexander', 'OKC', { points: 4 })], { period: 2, clock: '4:48', detail: '4:48 - 2nd', score: { OKC: 40, DEN: 38 } }), { '1:points': log(9, 8, 12, 10, 7, 11, 9, 8, 10, 12) });
  assert.deepEqual(quiet, [], 'he has barely half the number: not a leg');
  assert.equal(sga.average, 32.9);
  assert.equal(one({ payload: { ...P1, bookmakers: [book('fanduel', [['p', 'Shai Gilgeous-Alexander', 30.5, -1200]])] } }), 0, 'shorter than -800 pays nothing');
  assert.equal(one({ payload: { ...P1, bookmakers: [book('fanduel', [['p', 'Shai Gilgeous-Alexander', 30.5, -150]])] } }), 0, 'longer than -250 is not a safe leg\'s price');
  assert.equal(one({ payload: { ...P1, bookmakers: [book('fanduel', [['p', 'Shai Gilgeous-Alexander', 30.5, -260]]), book('draftkings', [['p', 'Shai Gilgeous-Alexander', 30.5, -650]]), book('betmgm', [['p', 'Shai Gilgeous-Alexander', 30.5, -700]])] } }), 0, 'far better than every other book on the same number: not a price to build on');
  assert.equal(one({ opts: { taken: new Set(['shai gilgeous-alexander|points']) } }), 0, 'already on one of the day\'s tickets');
  assert.deepEqual(historyAt(LOGS['3:rebounds'], 10.5), { hits: 8, games: 10 });
  assert.equal(historyAt(null, 10.5), null);
});

test('the ticket: one player a game, all at one book, three before two, the price nearest -150, and a stake that wins about a unit', () => {
  const legsByGame = new Map([['g1', safeLegs(G1, P1, T1, LOGS)], ['g2', safeLegs(G2, P2, T2, LOGS)], ['g3', safeLegs(G3, P3, T3, LOGS)]]);
  const t = buildCross(legsByGame);
  assert.deepEqual(t.legs.map((l) => [l.gameId, l.player, l.point]), [['g1', 'Shai Gilgeous-Alexander', 30.5], ['g2', 'Tyrese Maxey', 24.5], ['g3', 'Victor Wembanyama', 10.5]]);
  assert.ok(t.legs.every((l) => l.bookId === t.bookId), 'a parlay is at one book');
  assert.ok(t.decimal >= CROSS_RULE.band[0] && t.decimal <= CROSS_RULE.band[1]);
  // FanDuel: 1.1667 x 1.2 x 1.1818 = 1.6545 (-153); DraftKings: 1.1538 x 1.2083 x 1.1923 = 1.6623 (-151), the nearer to -150.
  assert.deepEqual([t.bookId, t.american, t.units], ['draftkings', -151, 1.5]);
  assert.deepEqual([crossUnits(1.667), crossUnits(1.9), crossUnits(1.45), crossUnits(1.3)], [1.5, 1, 2, 2], '-150 carries a unit and a half, -110 one, -220 two, and never more');
  const two = buildCross(new Map([['g1', safeLegs(G1, P1, T1, LOGS)], ['g2', safeLegs(G2, P2, T2, LOGS)]]));
  assert.equal(two, null, 'two legs at -650 and -480 pay too little (about -260): no ticket rather than one outside the band');
  assert.equal(buildCross(new Map([['g1', safeLegs(G1, P1, T1, LOGS)]])), null, 'one game is not a multi-game parlay');
  assert.equal(buildCross(new Map()), null);
  assert.deepEqual(CROSS_ON, ['nba']);
});

function makeEnv() {
  const m = new Map();
  const env = { POTD_KV: { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } } };
  const setGame = (g, tick, payload, ev) => { m.set(`live:watch:${g.id}`, JSON.stringify({ ticks: [tick] })); m.set(`live:probe:for:${g.id}`, ev); m.set(`live:probe:${ev}:latest`, JSON.stringify(payload)); };
  return { m, env, setGame };
}
const INDEX = { games: [G1, G2, G3] };

test('one look a tick: a ticket is made when it can be, kept, and not made again too soon or too often', async () => {
  const { m, env, setGame } = makeEnv();
  setGame(G1, T1, P1, 'e1'); setGame(G2, T2, P2, 'e2'); setGame(G3, T3, P3, 'e3');
  const deps = { index: INDEX, logs: LOGS };
  assert.equal((await runCross(env, 'nfl', NOW, { deps })).reason, 'league off');
  const r = await runCross(env, 'nba', NOW, { deps });
  assert.deepEqual([r.made.id, r.made.bookId, r.made.american, r.made.units, r.made.legs.length], [`cross:nba:${NOW}`, 'draftkings', -151, 1.5, 3]);
  assert.equal((await readCross(env, 'nba')).plays.length, 1);
  assert.equal((await runCross(env, 'nba', NOW + 8 * 60e3, { deps })).reason, 'one was made a short while ago');
  // Later the same night: the same three players are on the day's ticket, and there is no other to make one from.
  const later = NOW + 40 * 60e3;
  const fresh = (p) => ({ ...p, at: later - 60e3 });
  setGame(G1, { ...T1, at: later }, fresh(P1), 'e1'); setGame(G2, { ...T2, at: later }, fresh(P2), 'e2'); setGame(G3, { ...T3, at: later }, fresh(P3), 'e3');
  assert.equal((await runCross(env, 'nba', later, { deps })).reason, 'no combination inside the price band');
  // Odds read too long ago give no leg; with no game logs nothing is made.
  const { env: env2, setGame: set2 } = makeEnv();
  set2(G1, T1, { ...P1, at: NOW - 10 * 60e3 }, 'e1'); set2(G2, T2, P2, 'e2'); set2(G3, T3, { ...P3, at: NOW - 10 * 60e3 }, 'e3');
  assert.equal((await runCross(env2, 'nba', NOW, { deps })).reason, 'fewer than two games in play with fresh odds');
  const { env: env3, setGame: set3 } = makeEnv();
  set3(G1, T1, P1, 'e1'); set3(G2, T2, P2, 'e2'); set3(G3, T3, P3, 'e3');
  assert.equal((await runCross(env3, 'nba', NOW, { deps: { index: INDEX } })).reason, 'no game logs on file');
  // The day's cap.
  m.set(crossKey('nba'), JSON.stringify({ plays: [1, 2, 3].map((i) => ({ id: `x${i}`, league: 'nba', postedAt: NOW - i * 3600e3, legs: [], status: 'open' })) }));
  assert.equal((await runCross(env, 'nba', NOW + 3600e3, { deps })).reason, 'the day has its tickets', 'three in an Eastern day');
});

test('on the board a ticket shows where its players stand now and every book\'s price, and leaves when its games are over', async () => {
  const { env, setGame } = makeEnv();
  setGame(G1, T1, P1, 'e1'); setGame(G2, T2, P2, 'e2'); setGame(G3, T3, P3, 'e3');
  const deps = { index: INDEX, logs: LOGS };
  await runCross(env, 'nba', NOW, { deps });
  const soon = NOW + 4 * 60e3;
  setGame(G1, tickOf([man('1', 'Shai Gilgeous-Alexander', 'OKC', { points: 30 })], { at: soon, period: 3, clock: '2:00', detail: '2:00 - 3rd', score: { OKC: 88, DEN: 84 } }), { ...P1, at: soon }, 'e1');
  const [t] = await getCrossBoard(env, soon, { deps });
  assert.deepEqual([t.cross, t.units, t.legs.length], [true, 1.5, 3]);
  assert.deepEqual([t.legs[0].current, t.legs[0].postedCurrent, t.legs[0].cleared, t.legs[0].clock], [30, 28, false, '2:00 - 3rd'], 'he has two more since it was posted');
  assert.deepEqual(t.books.map((b) => [b.bookId, b.american]), [['fanduel', -153], ['draftkings', -151]].sort((a, b) => b[1] - a[1]), 'both books have all three legs, each from its own game');
  assert.equal(t.books[0].legs.length, 3);
  // A leg reached: the ticket is shown as posted, with no book list (no book has that line any more).
  setGame(G1, tickOf([man('1', 'Shai Gilgeous-Alexander', 'OKC', { points: 31 })], { at: soon, score: { OKC: 90, DEN: 84 } }), { ...P1, at: soon }, 'e1');
  const [hit] = await getCrossBoard(env, soon, { deps });
  assert.equal(hit.legs[0].cleared, true);
  assert.equal('books' in hit, false);
  // Every game over: it is in the results, not on the board.
  for (const [g, tk, p, e] of [[G1, T1, P1, 'e1'], [G2, T2, P2, 'e2'], [G3, T3, P3, 'e3']]) setGame(g, { ...tk, state: 'post' }, p, e);
  assert.deepEqual(await getCrossBoard(env, soon, { deps }), []);
});

test('in the channel: posted once with its stake, its reason and every book; settled from each game\'s final box at that stake', async () => {
  const { m, env, setGame } = makeEnv();
  setGame(G1, T1, P1, 'e1'); setGame(G2, T2, P2, 'e2'); setGame(G3, T3, P3, 'e3');
  const { made } = await runCross(env, 'nba', NOW, { deps: { index: INDEX, logs: LOGS } });
  const post = crossPost(made);
  assert.deepEqual([post.id, post.gameId, post.cross, post.units, post.game], [made.id, 'cross', true, 1.5, 'Multi-game parlay · OKC, PHI, SA']);
  const lines = slipLine(post).split('\n');
  assert.match(lines[0], /\*\*MULTI-GAME LIVE PARLAY\*\* · −151 at DraftKings · 1\.5u$/);
  assert.equal(lines[1], 'Shai Gilgeous-Alexander Over 30.5 Points (Oklahoma City Thunder at Denver Nuggets)', 'each leg names its own game');
  assert.equal(lines[3], 'Victor Wembanyama Over 10.5 Rebounds (San Antonio Spurs at Dallas Mavericks)');
  assert.equal(crossWhy(post), 'Why: each needs only a little more and is on pace · Gilgeous-Alexander needs 3, 8 of last 10 · Maxey needs 3, 8 of last 10 · Wembanyama needs 2, 8 of last 10');
  assert.equal(lines[4], crossWhy(post));
  assert.ok(slipMessage(post).plain.embeds[0].description.includes('Recommended **1.5u**'));

  // Sent once by the basketball sync, with a button a book and the card's link.
  const calls = []; let n = 0;
  const fetch = async (url, init) => { const form = typeof init.body !== 'string'; calls.push(JSON.parse(form ? init.body.get('payload_json') : init.body)); return { ok: true, status: 200, json: async () => ({ id: `9000000000000000${++n}` }) }; };
  const HOOK = 'https://discord.com/api/webhooks/423456789012345678/nbaDEF_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
  const deps = { deps: { fetch, games: async () => [], play: async () => null, watch: async (id) => JSON.parse(m.get(`live:watch:${id}`) ?? 'null'), config: { hook: HOOK, role: null, results: null }, testId: '', render: async () => null } };
  assert.deepEqual(await syncBasketballDiscord(env, NOW + 30e3, deps), { posted: 1, settled: 0, failed: 0 });
  assert.match(calls[0].content, /MULTI-GAME LIVE PARLAY\*\* · best price −151 at DraftKings · 1\.5u/);
  assert.match(calls[0].content, /Also up at: FanDuel −153/);
  assert.deepEqual(calls[0].components.map((r) => r.components.map((c) => c.label)), [['Best: DraftKings −151', 'FanDuel −153'], ['Every book, live in the app']]);
  assert.equal(calls[0].components[1].components[0].url, `https://perpetualpicks.com/app.html${liveSlipHash('nba', 'cross', post)}`);
  assert.deepEqual(await syncBasketballDiscord(env, NOW + 90e3, deps), { posted: 0, settled: 0, failed: 0 }, 'not twice');
  // A book's button: all three legs on one slip, each from its own game.
  assert.equal(await liveBookRedirect(env, `live:nba:${made.id}`, 'draftkings', { userAgent: 'Mozilla/5.0 (Windows NT 10.0)', region: 'VA' }), `https://perpetualpicks.com/app.html${liveSlipHash('nba', 'cross', post)}`, 'these made-up links are not a book\'s slip links: the card');

  // One game ends with its leg short: lost at once, at the stake.
  const fin = (box, score) => ({ ...tickOf(box, { score }), state: 'post', at: NOW + 3600e3 });
  assert.equal(gradeCross(post, new Map()), null);
  assert.equal(gradeCross(post, new Map([['g1', fin([man('1', 'Shai Gilgeous-Alexander', 'OKC', { points: 34 })], { OKC: 110, DEN: 104 })]])), null, 'one leg home and two games still on: not yet');
  const lost = gradeCross(post, new Map([['g2', fin([man('2', 'Tyrese Maxey', 'PHI', { points: 23 })], { PHI: 100, BOS: 104 })]]));
  assert.deepEqual([lost.result, lost.profit, lost.status], ['loss', -1.5, 'graded']);
  const finals = new Map([['g1', fin([man('1', 'Shai Gilgeous-Alexander', 'OKC', { points: 34 })], {})], ['g2', fin([man('2', 'Tyrese Maxey', 'PHI', { points: 27 })], {})], ['g3', fin([man('3', 'Victor Wembanyama', 'SA', { rebounds: 12 })], {})]]);
  const won = gradeCross(post, finals);
  assert.deepEqual([won.result, won.profit, won.legs.map((l) => [l.final, l.hit])], ['win', Math.round((made.decimal - 1) * 1.5 * 100) / 100, [[34, true], [27, true], [12, true]]]);
  assert.equal(gradeCross(post, new Map([...finals, ['g3', fin([], {})]])).result, 'void', 'a player missing from a final box: void, stake returned');
  // In the sync: settled when the games are over.
  for (const [g, t] of finals) m.set(`live:watch:${g}`, JSON.stringify({ ticks: [t] }));
  assert.deepEqual(await syncBasketballDiscord(env, NOW + 2 * 3600e3, deps), { posted: 0, settled: 1, failed: 0 });
  const kept = JSON.parse(m.get(DISCORD_NBA_LEDGER_KEY)).posts[made.id];
  assert.deepEqual([kept.state, kept.post.result, kept.post.profit], ['done', 'win', won.profit]);
  const worker = fs.readFileSync(new URL('../worker/src/index.js', import.meta.url), 'utf8');
  assert.match(worker, /CROSS_ON\.map\(\(league\) => runCross\(env, league, now\)/, 'looked for after each main read of the odds');
  assert.match(worker, /const cross = await getCrossBoard\(env, now\)/, 'and on the board the app reads');
});
