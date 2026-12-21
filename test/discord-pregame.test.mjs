/**
 * The pre-game tennis leans to the Discord (worker/src/discord-pregame.js): the owner's odds rules (no straight at -200
 * or worse, a parlay over +100, a sound spread over a moneyline with less room), the slate's size, the one message with
 * each call's narrative, grading, and the once-a-night post and its result — against a fake KV and a fake Discord.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linesOf } from '../worker/src/tennis-leans.js';
import { callOf, pregameSlate, pregameMessage, gradeEntry, runPregame, runPregameAsk, pregameStatus, PREGAME_LEDGER_KEY, PREGAME_SLATE_KEY, STRAIGHT_MIN, PARLAY_TARGET, MAX_UNITS, LEG_FLOOR, SCORE_WAIT_MS, dayLabel } from '../worker/src/discord-pregame.js';

const HOOK = 'https://discord.com/api/webhooks/823456789012345678/pregameDEF_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
const UPD = 'https://discord.com/api/webhooks/823456789012345679/updateABC_def-ghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRS';
const ROLE = '987654321098765432';
const TOMORROW = '2026-11-29';
const TIP = Date.parse('2026-11-29T18:00:00Z'); // 1 PM ET on the 29th
const NINE_PM = Date.parse('2026-11-29T02:05:00Z'); // 9:05 PM ET on the 28th
const NOON = Date.parse('2026-11-28T17:05:00Z'); // 12:05 PM ET on the 28th

function makeEnv(extra = {}) {
  const store = new Map();
  return { store, env: { ...extra, POTD_KV: { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } } } };
}
function fakeDiscord() {
  const calls = [];
  let n = 0;
  const fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method: init.method ?? 'GET', body });
    return { ok: true, status: 200, json: async () => ({ id: `90000000000000000${++n}` }) };
  };
  return { calls, fetch };
}

const quote = (american, book = 'DraftKings', bookId = 'draftkings') => ({ bookId, book, american, link: `https://sportsbook.${bookId}.com/bet` });
const opt = (over = {}) => ({
  id: 'o', market: 'ml', side: 'a', name: 'Taylor Fritz', selection: 'Taylor Fritz', short: 'Taylor Fritz ML', point: null, sideWord: null,
  prob: 0.66, implied: 0.64, edge: 0.05, american: -180, book: 'DraftKings', bookId: 'draftkings', link: 'https://sportsbook.draftkings.com/bet', quotes: [quote(-180)],
  ...over,
});
const lean = (over = {}) => ({
  matchId: 'atp:1', tour: 'atp', event: 'Paris', round: 'R32', commenceMs: TIP, a: 'Taylor Fritz', b: 'Jessica Pegula',
  side: 'a', name: 'Taylor Fritz', opponent: 'Jessica Pegula', thin: false, why: ['Taylor Fritz 66% to win by the read'],
  main: opt(), sideOptions: [], setBetting: [], ...over,
});
const pieceLean = (i, american = -250, prob = 0.8) => {
  const main = opt({ prob, edge: 0.05, american, quotes: [quote(american)], short: `Player ${i} ML`, selection: `Player ${i}`, name: `Player ${i}` });
  return lean({ matchId: `atp:${i}`, a: `Player ${i}`, b: `Opp ${i}`, name: `Player ${i}`, opponent: `Opp ${i}`, main, side: 'a' });
};

test('a sound spread at -150 with more room is taken over a moneyline at -180', () => {
  const spread = opt({ market: 'games_spread', point: -2.5, short: 'Taylor Fritz -2.5 games', prob: 0.7, edge: 0.06, american: -150, quotes: [quote(-150)] });
  const c = callOf(lean({ sideOptions: [spread] }));
  assert.equal(c.kind, 'straight');
  assert.equal(c.legs[0].market, 'games_spread');
  assert.equal(c.legs[0].american, -150);
});

test('a moneyline at -220 is never a straight: it is a parlay piece', () => {
  const c = callOf(lean({ main: opt({ american: -220, prob: 0.8, edge: 0.05, quotes: [quote(-220)] }) }));
  assert.equal(c.kind, 'piece');
});

test('a price of exactly -200 is a parlay piece too (-200 or worse)', () => {
  const c = callOf(lean({ main: opt({ american: STRAIGHT_MIN, prob: 0.8, edge: 0.05, quotes: [quote(STRAIGHT_MIN)] }) }));
  assert.equal(c.kind, 'piece');
});

test('two -250 pieces pay +96, so a third leg is added and the parlay pays over +100', () => {
  const leans = [pieceLean(1), pieceLean(2), pieceLean(3)];
  const slate = pregameSlate(leans, { tomorrow: TOMORROW, matchesTomorrow: 12 });
  assert.equal(slate.calls.length, 1);
  const p = slate.calls[0];
  assert.equal(p.kind, 'parlay');
  assert.equal(p.legs.length, 3);
  assert.ok(p.american > PARLAY_TARGET, `parlay pays ${p.american}`);
  assert.ok(p.legs.every((l) => l.american === -250));
});

test('no straight in any slate sits at -200 or worse', () => {
  const leans = [
    lean({ matchId: 'atp:1', main: opt({ american: -150, prob: 0.7, edge: 0.05, quotes: [quote(-150)] }) }),
    lean({ matchId: 'atp:2', main: opt({ american: -230, prob: 0.82, edge: 0.05, quotes: [quote(-230)] }) }),
    lean({ matchId: 'atp:3', main: opt({ american: -210, prob: 0.8, edge: 0.05, quotes: [quote(-210)] }) }),
  ];
  const slate = pregameSlate(leans, { tomorrow: TOMORROW, matchesTomorrow: 12 });
  for (const c of slate.calls.filter((x) => x.kind === 'straight')) assert.ok(c.legs[0].american > STRAIGHT_MIN);
});

test('the slate is one call for every four matches, from one to six, and five units at most', () => {
  const leans = Array.from({ length: 8 }, (_, i) => lean({ matchId: `atp:${i}`, main: opt({ american: -150, prob: 0.7, edge: 0.05, quotes: [quote(-150)] }) }));
  assert.equal(pregameSlate(leans, { tomorrow: TOMORROW, matchesTomorrow: 8 }).calls.length, 2);
  // Big slates: six calls at most, and the units stop it short of six when each call is a unit or more.
  const big = (prob) => Array.from({ length: 30 }, (_, i) => lean({ matchId: `atp:${i}`, main: opt({ american: -150, prob, edge: 0.05, quotes: [quote(-150)] }) }));
  const likely = pregameSlate(big(0.85), { tomorrow: TOMORROW, matchesTomorrow: 30 });
  assert.equal(likely.calls.length, 3, 'three 1.5u calls fit the five units');
  assert.ok(likely.units <= MAX_UNITS, `units ${likely.units}`);
  const even = pregameSlate(big(0.62), { tomorrow: TOMORROW, matchesTomorrow: 30 });
  assert.equal(even.calls.length, 5, 'five 1u calls fill the five units; a sixth would be six');
  assert.ok(even.units <= MAX_UNITS, `units ${even.units}`);
});

test('a thin read and a lean on another day are not calls', () => {
  const leans = [lean({ thin: true }), lean({ matchId: 'atp:9', commenceMs: Date.parse('2026-11-30T18:00:00Z') })];
  assert.equal(pregameSlate(leans, { tomorrow: TOMORROW, matchesTomorrow: 4 }).calls.length, 0);
});

test('the card is the owner\'s template: the match and surface, the lines, an edge and an angle, the play, the parlay leg', () => {
  const why = ['Taylor Fritz 70% to win by the read: the model\'s own 74%, the market\'s 64%, blended',
    'Form: Taylor Fritz: 7-3 in the last 10, +2.1 games a match, 3 straight-set wins; Jessica Pegula: 4-6 in the last 10, -0.8 games a match',
    'Style on hard: Taylor Fritz a big server, Jessica Pegula a baseliner; surface Elo gives Taylor Fritz 64%',
    'Taylor Fritz\'s game (big server) fits a hard court better than Jessica Pegula\'s (baseliner)',
    'DraftKings has it at -150, which asks for 60%; the read gives 70%, 10 points of room', 'Played straight: -150 pays enough alone, 1.5u at 70%'];
  const firstSet = opt({ market: 'set1_ml', short: 'Taylor Fritz 1st set', prob: 0.78, edge: 0.04, american: -260, quotes: [quote(-260)] });
  const full = lean({ why, pModel: 0.74, opponentFlags: ['fatigue'], surface: 'hard', hold: { a: 0.884, b: 0.791 }, lines: { ml: -150, spread: { point: -3.5, american: -115 }, total: 22.5 },
    main: opt({ american: -150, prob: 0.7, edge: 0.05, quotes: [quote(-150)] }), sideOptions: [firstSet] });
  const slate = pregameSlate([full], { tomorrow: TOMORROW, matchesTomorrow: 4 });
  const { payload } = pregameMessage(slate, { role: ROLE });
  assert.match(payload.content, new RegExp(`<@&${ROLE}> tomorrow's tennis leans are up`));
  assert.deepEqual(payload.allowed_mentions.roles, [ROLE]);
  assert.match(payload.embeds[0].title, /Tomorrow's tennis leans · Sunday, November 29/);
  assert.deepEqual(payload.embeds[0].description.split('\n'), [
    '**1 lean · 1.5u** for tomorrow. Pre-game, not live. Results post to tennis-results.',
    '',
    '**🎾 Taylor Fritz vs. Jessica Pegula | Hard | Sun 1:00 PM ET**',
    String.raw`📊 **Lines:** ML −150 \| Spread: −3.5 \(−115\) \| Total: 22.5`,
    '• **Edge:** T. Fritz\'s big-serve game fits a hard court better than J. Pegula\'s baseline game, and T. Fritz projects to hold 88.4% of service games to J. Pegula\'s 79.1%.',
    String.raw`• **Angle:** T. Fritz is 7-3 in the last 10 \(+2.1 games a match\); J. Pegula is 4-6 \(−0.8\) and flagged for fatigue; surface Elo makes it T. Fritz 64%.`,
    '✅ **Play:** Taylor Fritz ML (−150) · 1.5u · [DraftKings](https://sportsbook.draftkings.com/bet)',
    '🔒 **Parlay Leg:** Taylor Fritz 1st set (−260)',
  ]);
  assert.ok(!/\*\*(Who|What|When|Where|Why):\*\*/.test(payload.embeds[0].description), 'no who, what, when, where, why bullets');
  assert.match(payload.embeds[0].footer.text, /Pre-game, not live/);

  // A read with little on file: no lines row, no surface, no parlay leg, and never a blank filled in.
  const bare = pregameMessage(pregameSlate([lean()], { tomorrow: TOMORROW, matchesTomorrow: 4 }), { role: null }).payload.embeds[0].description;
  assert.deepEqual(bare.split('\n').slice(2), [
    '**🎾 Taylor Fritz vs. Jessica Pegula | Sun 1:00 PM ET**',
    '• **Edge:** The read makes Taylor Fritz ML 66% to land against a price asking 64%.',
    '• **Angle:** 66% by the read, 64% asked by the price.',
    '✅ **Play:** Taylor Fritz ML (−180) · 1u · [DraftKings](https://sportsbook.draftkings.com/bet)',
  ]);
  assert.ok(!/undefined|null|NaN/.test(bare));
});

test('the lines row is the lean side\'s moneyline, and the spread and total nearest even money', () => {
  const leg = (market, side, point, american, implied) => ({ market, side, point, implied, quotes: [quote(american)] });
  const legs = [leg('ml', 'a', null, -150, 0.6), leg('ml', 'b', null, 125, 0.444),
    leg('games_spread', 'a', -2.5, -160, 0.615), leg('games_spread', 'a', -3.5, -115, 0.535), leg('games_spread', 'a', -4.5, 120, 0.455), leg('games_spread', 'b', 3.5, -105, 0.512),
    leg('games_total', null, 21.5, -140, 0.583), leg('games_total', null, 22.5, -110, 0.524), leg('games_total', null, 23.5, 125, 0.444)];
  assert.deepEqual(linesOf(legs, 'a'), { ml: -150, spread: { point: -3.5, american: -115 }, total: 22.5 });
  assert.deepEqual(linesOf(legs, 'b'), { ml: 125, spread: { point: 3.5, american: -105 }, total: 22.5 });
  assert.deepEqual(linesOf([leg('ml', 'a', null, -150, 0.6)], 'a'), { ml: -150, spread: null, total: null });
});

test('a parlay is each leg as its own match with its edge, then the play; a long slate drops the angles before it is cut', () => {
  const styled = (i) => { const l = pieceLean(i); return { ...l, why: [`Player ${i} 80% to win by the read`, `Style on hard: Player ${i} a complete player, Opp ${i} a returner`] }; };
  const slate = pregameSlate([styled(1), styled(2), styled(3)], { tomorrow: TOMORROW, matchesTomorrow: 4 });
  const text = pregameMessage(slate, { role: ROLE }).payload.embeds[0].description;
  assert.ok(text.includes(['**🎾 Player 1 vs. Opp 1 | Hard | Sun 1:00 PM ET**', String.raw`• **Edge:** Hard: P. 1 \(complete player\) against O. 1 \(returner\).`, '🔒 **Parlay Leg:** Player 1 ML (−250)', ''].join('\n')), text);
  assert.ok(text.endsWith('✅ **Play:** Parlay · P. 1 ML + P. 2 ML + P. 3 ML (+174) · 1u · DraftKings'), text);
  assert.equal(text.match(/✅/g).length, 1, 'one play: the legs together');
  // Six calls with long sentences: the card still fits Discord's limit, each call whole, the angles left out.
  const long = Array.from({ length: 6 }, (_, i) => ({ kind: 'straight', n: i + 1, units: 0.5, american: -150, book: 'FanDuel', prob: 0.6, legs: [{ matchId: `lower:${i}`, match: { a: `Player Number${i}`, b: `Opponent Number${i}`, event: 'ITF M15 Somewhere', commenceMs: TIP }, market: 'ml', side: 'a', short: `Player Number${i} ML`, american: -150, book: 'FanDuel', prob: 0.6, link: null, why: [], brief: { surface: 'clay', lines: 'ML −150', edge: 'e'.repeat(300), angle: 'g'.repeat(300) } }] }));
  const packed = pregameMessage({ date: TOMORROW, calls: long, units: 3 }).payload.embeds[0].description;
  assert.ok(packed.length <= 3900, `fits: ${packed.length}`);
  for (let i = 0; i < 6; i++) assert.ok(packed.includes(`✅ **Play:** Player Number${i} ML (−150) · 0.5u · FanDuel`));
  assert.match(packed, /\*\*Edge:\*\* e{300}/);
  assert.doesNotMatch(packed, /\*\*Angle:\*\*/);
  // With room, the angles are there.
  assert.match(pregameMessage({ date: TOMORROW, calls: long.slice(0, 2), units: 1 }).payload.embeds[0].description, /\*\*Angle:\*\* g{300}/);
});

test('a parlay loses on any losing leg and wins on all of them, paying its price', () => {
  const legOf = (i, american) => ({ matchId: `atp:${i}`, match: { a: `P${i}`, b: `O${i}` }, market: 'ml', side: 'a', point: null, sideWord: null, short: `P${i} ML`, american, prob: 0.8 });
  const call = { kind: 'parlay', units: 1, american: 174, legs: [legOf(1, -250), legOf(2, -250), legOf(3, -250)] };
  const won = (i) => [`atp:${i}`, { tour: 'atp', id: String(i), completed: true, statusName: 'STATUS_FINAL', winner: 'a', sets: [[6, 3], [6, 4]] }];
  const lost = (i) => [`atp:${i}`, { tour: 'atp', id: String(i), completed: true, statusName: 'STATUS_FINAL', winner: 'b', sets: [[3, 6], [4, 6]] }];
  const lossG = gradeEntry(call, new Map([won(1), lost(2)]));
  assert.equal(lossG.result, 'loss');
  assert.equal(lossG.net, -1);
  const winG = gradeEntry(call, new Map([won(1), won(2), won(3)]));
  assert.equal(winG.result, 'win');
  assert.equal(winG.net, Math.round((1.4 ** 3 - 1) * 100) / 100);
  assert.equal(gradeEntry(call, new Map([won(1)])).result, null, 'still open while a leg is not settled');
});

test('the slate posts once in the evening, and its settled calls go to the results channel', async () => {
  const { env, store } = makeEnv();
  const leans = [pieceLean(1), pieceLean(2), pieceLean(3)];
  const card = { slate: [1, 2, 3].map((i) => ({ tour: 'atp', id: String(i), date: '2026-11-29T18:00:00Z', qualifying: false })) };
  const d = fakeDiscord();
  const deps = { fetch: d.fetch, record: { leans }, card, config: { hook: HOOK, updates: null, role: ROLE } };

  assert.equal((await runPregame(env, NOON, { deps })).posted, 0, 'not before 9 PM ET');
  assert.equal(d.calls.length, 0);

  const first = await runPregame(env, NINE_PM, { deps });
  assert.equal(first.posted, 1);
  const again = await runPregame(env, NINE_PM + 30 * 60e3, { deps });
  assert.equal(again.posted, 0, 'not twice');
  assert.equal(d.calls.filter((c) => c.url.startsWith(HOOK)).length, 1);
  assert.equal(JSON.parse(store.get(PREGAME_LEDGER_KEY)).dates[0], TOMORROW);

  // Next evening, the match is in: the call settles and its result goes to the results channel once.
  const done = { ...card, results: [1, 2, 3].map((i) => ({ tour: 'atp', id: String(i), completed: true, statusName: 'STATUS_FINAL', winner: 'a', sets: [[6, 3], [6, 4]] })) };
  const u = fakeDiscord();
  const res = await runPregame(env, NINE_PM + 24 * 3600e3, { deps: { fetch: u.fetch, record: { leans: [] }, card: done, config: { hook: HOOK, updates: UPD, role: ROLE } } });
  assert.ok(res.graded >= 1, `graded ${res.graded}`);
  assert.equal(u.calls.filter((c) => c.url.startsWith(UPD)).length, res.resultsPosted);
  assert.ok(res.resultsPosted >= 1);
  assert.ok([...store.keys()].some((k) => k.startsWith('discord:dayclear:tennis-results:')), 'the result card is cleared with the day');
});

test('the status says whether the channel and the results channel are set, never an address', async () => {
  const { env } = makeEnv({ DISCORD_PREGAME_WEBHOOK: HOOK, DISCORD_UPDATES_WEBHOOK: UPD, DISCORD_LIVE_ROLE_ID: ROLE });
  const s = await pregameStatus(env);
  assert.equal(s.channel, true);
  assert.equal(s.results, true);
  assert.equal(s.role, true);
  assert.ok(!JSON.stringify(s).includes('webhooks'));
});

test('dayLabel reads the date in ET', () => {
  assert.equal(dayLabel(TOMORROW), 'Sunday, November 29');
});

// --- the researched leans below the tours ---
import { lowerCalls, lowerLegId, LOWER_UNITS, LOWER_LEANS_STAKED } from '../worker/src/discord-pregame.js';
import { mergeLower, lowerBoard, TENNIS_LOWER_KEY, LOWER_RULE, PREGAME_ASK_KEY } from '../worker/src/tennis-lower.js';
/** The rule with the missed price on (it is off in use since 2026-11-29): the card still has to say one right when it is turned back on. */
const WITH_MISSED = { ...LOWER_RULE, edgeDog: 0.06 };

const side = (name, over = {}) => ({ id: 1, name, c: 'ESP', rank: null, r: 1400, base: 1400, trend: 0, n: 12, last10: [7, 3], l5: 'WWLWW', month: [5, 2], sv: [6, 2], beat: [{ n: 'Good Win', rk: 250, day: '2026-11-20', sc: '6-3 6-4' }], lost: [{ n: 'Bad Loss', rk: null, day: '2026-11-10', sc: '6-4 6-4' }], here: { w: 2, n: 2, dropped: 0 }, week: 2, off: 1, level: 8, home: false, flags: [], ...over });
const research = (a, b, pModel) => ({ v: 1, at: NINE_PM, depth: 'full', surface: 'clay', indoor: false, event: { name: 'M15 Monastir', country: 'TUN', tier: 0 }, a: side(a), b: side(b, { rank: 410, last10: [4, 6], l5: 'LWLLW', here: null, off: 3 }), h2h: null, adjust: [], pModel });
const listed = (id, a, b, ml, start = TIP) => ({ id, comp: 'ITF M15 Monastir TUN', compId: 'c', a, b, start, inPlay: false, ml: { a: ml[0], b: ml[1], market: `m${id}`, selA: `${id}a`, selB: `${id}b` } });
/** The board below the tours at 9 PM: an edge, a missed price, two short edges, a pick'em, a match the day after, a match with no read. */
function lowerSet() {
  const reads = { 1: research('A One', 'B Two', 0.75), 2: research('C Three', 'D Four', 0.5), 3: research('E Five', 'F Six', 0.93), 4: research('G Seven', 'H Eight', 0.93), 5: research('I Nine', 'J Ten', 0.52), 6: research('K Eleven', 'L Twelve', 0.75) };
  const page = [listed('1', 'A One', 'B Two', [-150, 120]), listed('2', 'C Three', 'D Four', [240, -320]), listed('3', 'E Five', 'F Six', [-400, 280]), listed('4', 'G Seven', 'H Eight', [-400, 280]), listed('5', 'I Nine', 'J Ten', [-115, -115]), listed('6', 'K Eleven', 'L Twelve', [-150, 120], TIP + 24 * 3600e3), listed('7', 'No Read', 'At All', [-190, 145])];
  const log = mergeLower(null, page, NINE_PM, null, reads, WITH_MISSED);
  return { log, reads, page, board: lowerBoard(log, NINE_PM, null, reads, WITH_MISSED) };
}

test('the researched leans below the tours are calls: an edge or a missed price for half a unit, the short ones parlay pieces, never a pick\'em or a match with no read', () => {
  const { board, log, reads } = lowerSet();
  // Under the rule in use a missed price is no lean, so it is no call.
  assert.deepEqual(lowerCalls(lowerBoard(log, NINE_PM, null, reads), { tomorrow: TOMORROW }).straights.map((c) => c.legs[0].short), ['A One ML']);
  const { straights, pieces } = lowerCalls(board, { tomorrow: TOMORROW });
  assert.deepEqual(straights.map((c) => [c.legs[0].short, c.american, c.units, c.legs[0].find, c.legs[0].matchId]), [['A One ML', -150, LOWER_UNITS, 'edge', 'lower:1'], ['C Three ML', 240, LOWER_UNITS, 'price', 'lower:2']]);
  // A lean at -400 is too short for a parlay leg: with nothing else read from its page it is no piece at all.
  assert.deepEqual(pieces, []);
  // With the match's own page read (straight sets at -150, the game spread at -120) it goes on a ticket to win 2-0, never on the moneyline.
  const alt = (id) => ({ at: NINE_PM, a: [{ market: 'games_spread', point: -4.5, american: -120, link: `https://sportsbook.fanduel.com/addToBetslip?marketId=g${id}&selectionId=1` }, { market: 'set_spread', point: -1.5, american: -150, link: `https://sportsbook.fanduel.com/addToBetslip?marketId=s${id}&selectionId=1` }], b: [] });
  const withAlt = { ...log, matches: { ...log.matches, 3: { ...log.matches['3'], alt: alt(3) }, 4: { ...log.matches['4'], alt: alt(4) } } };
  const short = lowerCalls(lowerBoard(withAlt, NINE_PM, null, reads, WITH_MISSED), { tomorrow: TOMORROW }).pieces;
  assert.deepEqual(short.map((p) => [p.leg.short, p.leg.market, p.leg.point, p.leg.american, p.leg.ml]), [['E Five 2-0', 'set_spread', -1.5, -150, -400], ['G Seven 2-0', 'set_spread', -1.5, -150, -400]]);
  assert.ok(short.every((p) => p.prob < 0.8 && p.prob > 0.5 && /marketId=s\d/.test(p.leg.link)), 'the chance is scaled down with the price, and the link is the 2-0\'s own');
  // Two of them at -150 pay +178: one call, a parlay.
  const two = pregameSlate([], { tomorrow: TOMORROW, lower: lowerBoard(withAlt, NINE_PM, null, reads, WITH_MISSED), lowerLeans: true }).calls.find((c) => c.kind === 'parlay');
  assert.deepEqual([two.legs.map((l) => l.short), two.american], [['E Five 2-0', 'G Seven 2-0'], 178]);
  const why = straights[0].legs[0].why;
  assert.match(why[0], /^The edge: A One is 75% on the facts/);
  assert.match(why[1], /^Form: A One 7-3 in the last 10/);
  assert.match(why[2], /^A One: beat Good Win \(#250\)/);
  assert.match(why[3], /^This week: A One 2 wins here/);
  assert.match(straights[0].legs[0].link, /marketId=m1&selectionId=1a/);
  // In the slate: with the tours' calls, most likely first; the two short ones together pay too little (-400 twice is -178), so they are no call.
  const slate = pregameSlate([lean()], { tomorrow: TOMORROW, matchesTomorrow: 4, lower: board, lowerLeans: true });
  assert.deepEqual(slate.calls.map((c) => c.legs[0].short), ['Taylor Fritz ML', 'A One ML', 'C Three ML']);
  assert.equal(slate.matches, 10, 'the board\'s six matches tomorrow count toward the slate\'s size');
  assert.ok(slate.calls.every((c) => c.kind !== 'straight' || c.american > STRAIGHT_MIN));
  const text = pregameMessage(slate, { role: ROLE }).payload.embeds[0].description;
  // The card: the template, its sentences made from the research's own lines (worker/src/tennis-lower.js researchWhy).
  assert.ok(text.includes(['**🎾 A One vs. B Two | Clay | Sun 1:00 PM ET**', '📊 **Lines:** ML −150',
    '• **Edge:** Clay rating 1400 to 1400: the research makes A One 75%, and the price asks 60%.',
    String.raw`• **Angle:** A One is 7-3 in the last 10 \(6-2 on clay\), has 2 wins here this week without dropping a set and beat G. Win \(#250\) inside six weeks.`,
    '✅ **Play:** A One ML (−150) · 0.5u · [FanDuel](https://sportsbook.fanduel.com/addToBetslip?marketId=m1&selectionId=1a)'].join('\n')), text);
  assert.ok(text.includes('• **Edge:** A missed price: clay rating 1400 to 1400, and the research has C Three at 50% where the price asks 29%.'), text);
  assert.ok(!/\*\*(Who|What|When|Where|Why):\*\*|latest first|big server|baseliner/.test(text), 'no bullets from the first card, and no style claimed below the tours');
  assert.ok(!/workers\.dev/.test(text));
  // With no board, or a board with nothing researched, the slate is the tours' alone.
  assert.equal(pregameSlate([lean()], { tomorrow: TOMORROW, matchesTomorrow: 4 }).calls.length, 1);
  assert.deepEqual(lowerCalls(null, { tomorrow: TOMORROW }), { straights: [], pieces: [] });
});

test('a call below the tours is graded from the board\'s own result, and one the draw never settles is void', async () => {
  const { board, log } = lowerSet();
  const slate = pregameSlate([], { tomorrow: TOMORROW, lower: board, lowerLeans: true });
  const call = slate.calls.find((c) => c.legs[0].short === 'A One ML');
  assert.equal(gradeEntry(call, new Map()).result, null);
  const won = gradeEntry(call, new Map([[lowerLegId('1'), { lower: true, winner: 'a' }]]));
  assert.deepEqual([won.result, won.net, won.legs[0].actual], ['win', 0.33, 'A One won']);
  assert.deepEqual([gradeEntry(call, new Map([[lowerLegId('1'), { lower: true, winner: 'b' }]])).result, gradeEntry(call, new Map([[lowerLegId('1'), { lower: true, settled: true, winner: null }]])).result], ['loss', 'void']);

  // The night's run: the board's leans go up with no tour lean at all, and the result follows the board's log.
  const { env, store } = makeEnv({ DISCORD_PREGAME_WEBHOOK: HOOK, DISCORD_UPDATES_WEBHOOK: UPD, DISCORD_LIVE_ROLE_ID: ROLE });
  const d = fakeDiscord();
  const first = await runPregame(env, NINE_PM, { deps: { fetch: d.fetch, record: { leans: [] }, card: { slate: [], results: [] }, lower: board, lowerLeans: true, lowerLog: log } });
  assert.equal(first.posted, 2);
  assert.match(d.calls[0].body.embeds[0].description, /A One ML/);
  const settled = { matches: { ...log.matches, 1: { ...log.matches['1'], result: 'a' }, 2: { ...log.matches['2'], result: 'unknown' } } };
  store.set(TENNIS_LOWER_KEY, JSON.stringify(settled));
  const later = await runPregame(env, NINE_PM + 20 * 3600e3, { deps: { fetch: d.fetch, record: { leans: [] }, card: { slate: [], results: [] } } });
  assert.deepEqual([later.graded, later.resultsPosted], [2, 2]);
  const titles = d.calls.slice(1).map((c) => c.body.embeds[0].title);
  assert.ok(titles.some((t) => /WON/.test(t)) && titles.some((t) => /VOID/.test(t)));
});

test('a night that posted nothing is caught up the next morning: today\'s slate once, only the matches still to start', async () => {
  const { env, store } = makeEnv();
  const ONE_AM = Date.parse('2026-11-29T06:05:00Z'); // 1:05 AM ET on the 29th
  const started = lean({ matchId: 'atp:7', a: 'Early Bird', b: 'Night Owl', name: 'Early Bird', commenceMs: ONE_AM - 30 * 60e3, main: opt({ short: 'Early Bird ML', name: 'Early Bird' }) });
  const soon = lean({ matchId: 'atp:8', a: 'Too Soon', b: 'Other', name: 'Too Soon', commenceMs: ONE_AM + 5 * 60e3, main: opt({ short: 'Too Soon ML', name: 'Too Soon' }) });
  const card = { slate: [{ tour: 'atp', id: '1', date: '2026-11-29T18:00:00Z', qualifying: false }, { tour: 'atp', id: '7', date: new Date(ONE_AM - 30 * 60e3).toISOString(), qualifying: false }] };
  const d = fakeDiscord();
  const deps = { fetch: d.fetch, record: { leans: [started, soon, lean()] }, card, lower: null, config: { hook: HOOK, updates: null, role: ROLE } };

  const first = await runPregame(env, ONE_AM, { deps });
  assert.equal(first.posted, 1, 'the one match still to start');
  const sent = d.calls.find((c) => c.url.startsWith(HOOK)).body;
  assert.equal(sent.content, `<@&${ROLE}> today's tennis leans are up`);
  assert.match(sent.embeds[0].title, /Today's tennis leans · Sunday, November 29/);
  assert.match(sent.embeds[0].description, /^\*\*1 lean · 1u\*\* for today\. Pre-game, not live\./);
  assert.match(sent.embeds[0].description, /Taylor Fritz ML/);
  assert.doesNotMatch(sent.embeds[0].description, /Early Bird|Too Soon/, 'a match that started, or is about to, is not a pre-game call');
  assert.equal(JSON.parse(store.get(PREGAME_LEDGER_KEY)).dates[0], '2026-11-29');

  assert.equal((await runPregame(env, ONE_AM + 3600e3, { deps })).posted, 0, 'not twice');
  // That evening is the next day's post, headed "Tomorrow's".
  const night = await runPregame(env, Date.parse('2026-11-30T02:05:00Z'), { deps: { ...deps, record: { leans: [lean({ commenceMs: Date.parse('2026-11-30T18:00:00Z') })] } } });
  assert.equal(night.posted, 1);
  assert.match(d.calls.filter((c) => c.url.startsWith(HOOK))[1].body.embeds[0].title, /Tomorrow's tennis leans · Monday, November 30/);
});

test('a night that did post is not posted again in the morning, and nothing goes up from noon to 9 PM', async () => {
  const { env } = makeEnv();
  const d = fakeDiscord();
  const deps = { fetch: d.fetch, record: { leans: [lean()] }, card: { slate: [] }, lower: null, config: { hook: HOOK, updates: null, role: ROLE } };
  assert.equal((await runPregame(env, NINE_PM, { deps })).posted, 1);
  assert.equal((await runPregame(env, Date.parse('2026-11-29T06:05:00Z'), { deps })).posted, 0, 'the morning after a night that posted');
  assert.equal(d.calls.filter((c) => c.url.startsWith(HOOK)).length, 1);

  const fresh = makeEnv();
  assert.equal((await runPregame(fresh.env, Date.parse('2026-11-29T17:05:00Z'), { deps })).posted, 0, '12:05 PM ET: the catch-up is over');
  assert.equal((await runPregame(fresh.env, Date.parse('2026-11-29T16:05:00Z'), { deps })).posted, 1, '11:05 AM ET: still caught up');
});

// ---- the favourites parlays (2026-11-30) ----
import { favouriteParlays, resultMessage, FAV_UNITS, FAV_PARLAYS, FAV_TAG, FAV_LEG } from '../worker/src/discord-pregame.js';
const pricedMatch = (id, a, b, american, model, { side = 'a', start = TIP, link = `https://sportsbook.fanduel.com/addToBetslip?marketId=m${id}&selectionId=${id}a` } = {}) => ({
  id: String(id), tour: 'atp', tier: 'challenger', comp: 'Test Challenger', a, b, start, ml: { a: side === 'a' ? american : 300, b: side === 'b' ? american : 300 },
  call: { kind: 'none', reason: 'priced', text: `${side === 'a' ? a : b} has the edge on the facts`, side, name: side === 'a' ? a : b, opponent: side === 'a' ? b : a, share: model - 0.02, market: model - 0.04, model, implied: 0.72, edge: -0.01, basis: 'research', depth: 'full', why: [], link: null, fav: { american, link } },
});

test('the board keeps the favourite\'s price and slip link on a match the research agrees with and the price charges for', () => {
  const reads = { 1: research('P One', 'Q Two', 0.75) };
  const log = mergeLower(null, [listed('1', 'P One', 'Q Two', [-400, 280])], NINE_PM, null, reads);
  const [m] = lowerBoard(log, NINE_PM, null, reads).matches;
  assert.deepEqual([m.call.kind, m.call.reason, m.call.link], ['none', 'priced', null], 'no lean, and nothing offered as one');
  assert.equal(m.call.fav.american, -400);
  assert.match(m.call.fav.link, /marketId=m1&selectionId=1a/);
  const lean = lowerBoard(mergeLower(null, [listed('1', 'A One', 'B Two', [-150, 120])], NINE_PM, null, { 1: research('A One', 'B Two', 0.75) }), NINE_PM, null, { 1: research('A One', 'B Two', 0.75) }).matches[0];
  assert.deepEqual([lean.call.kind, 'fav' in lean.call], ['lean', false], 'a lean is a lean: it is not a favourites leg');
});

test('favourites parlays: two or three favourites the research agrees with, from different matches, paired until the ticket pays over +100, a quarter unit, two a night at most', () => {
  const board = { matches: [
    pricedMatch(1, 'Al One', 'Bo Two', -240, 0.81), pricedMatch(2, 'Cy Three', 'Di Four', -250, 0.74), pricedMatch(3, 'Ed Five', 'Fy Six', -230, 0.78),
    pricedMatch(4, 'Gu Seven', 'Hy Eight', -150, 0.66), pricedMatch(5, 'Io Nine', 'Jo Ten', -180, 0.7),
    pricedMatch(6, 'Ka Eleven', 'Lu Twelve', -1100, 0.9), // shorter than -250 with no other way in read: left off
    pricedMatch(7, 'Mo Thirteen', 'Ny Fourteen', 116, 0.6), // an underdog by the price is no favourite
    pricedMatch(8, 'Ob Fifteen', 'Pa Sixteen', -200, 0.55), // the research barely has him: not agreed
    pricedMatch(9, 'Qi Seventeen', 'Ro Eighteen', -220, 0.75, { start: TIP + 24 * 3600e3 }), // the day after
    { id: '10', tour: 'atp', comp: 'Test', a: 'Su Nineteen', b: 'Ty Twenty', start: TIP, ml: { a: -220, b: 170 }, call: { kind: 'none', reason: 'pickem', side: 'a', name: 'Su Nineteen', model: 0.52, share: 0.6 } },
  ] };
  const favs = favouriteParlays(board, { tomorrow: TOMORROW });
  assert.equal(favs.length, FAV_PARLAYS);
  assert.ok(favs.every((f) => f.kind === 'parlay' && f.tag === FAV_TAG && f.units === FAV_UNITS && f.american > PARLAY_TARGET && f.book === 'FanDuel' && f.legs.length >= 2 && f.legs.length <= 3));
  const used = favs.flatMap((f) => f.legs.map((l) => l.matchId));
  assert.equal(new Set(used).size, used.length, 'a match is on one ticket only');
  assert.ok(used.every((id) => ['lower:1', 'lower:2', 'lower:3', 'lower:4', 'lower:5'].includes(id)), used.join(','));
  assert.ok(favs.flatMap((f) => f.legs).every((l) => l.american >= FAV_LEG[0] && l.american <= FAV_LEG[1]));
  // The likeliest by the read lead: -240 at 79% and -230 at 76% pay +103 together, so they are a ticket of two.
  assert.deepEqual(favs[0].legs.map((l) => l.short), ['Al One ML', 'Ed Five ML']);
  assert.deepEqual(favouriteParlays(board, { tomorrow: TOMORROW, taken: new Set(['lower:1', 'lower:2', 'lower:3', 'lower:4']) }), [], 'one favourite left is no parlay');
  assert.deepEqual(favouriteParlays(null, { tomorrow: TOMORROW }), []);

  // In the slate they ride beside the leans, never in their place, and say what they are.
  const slate = pregameSlate([lean()], { tomorrow: TOMORROW, matchesTomorrow: 4, lower: board });
  assert.deepEqual(slate.calls.map((c) => c.tag ?? 'lean'), ['lean', FAV_TAG, FAV_TAG]);
  assert.equal(slate.units, Math.round((slate.calls[0].units + 2 * FAV_UNITS) * 100) / 100);
  assert.ok(slate.units <= MAX_UNITS);
  const msg = pregameMessage(slate, { role: ROLE }).payload.embeds[0].description;
  assert.match(msg.split('\n')[0], /^\*\*1 lean · [\d.]+u\*\* and 2 favourites parlays \(no edge found\) · 0\.5u for tomorrow\./);
  assert.ok(msg.includes('**🎲 Favourites parlay · no edge found**'));
  assert.ok(msg.includes('The research agrees with each favourite, and the price already charges for it. A bigger price, not a better bet. Counted on its own tally.'));
  assert.match(msg, /• Al One over Bo Two \(−240\)/);
  assert.match(msg, /✅ \*\*Play:\*\* Parlay · A\. One ML \+ E\. Five ML \(\+\d+\) · 0\.25u · FanDuel/);
  assert.ok(!msg.includes('never on the moneyline'), 'a ticket of moneylines says nothing of the other ways in');
  // With no lean at all the night still carries them, and the head says so.
  const alone = pregameSlate([], { tomorrow: TOMORROW, matchesTomorrow: 0, lower: board });
  assert.deepEqual(alone.calls.map((c) => c.tag), [FAV_TAG, FAV_TAG]);
  assert.match(pregameMessage(alone).payload.embeds[0].description.split('\n')[0], /^\*\*2 favourites parlays \(no edge found\) · 0\.5u\*\* for tomorrow\./);
});

test('a favourites parlay is graded like any parlay, its result says what it was, and the ledger keeps their count apart from the leans\'', async () => {
  const board = { matches: [pricedMatch(1, 'Al One', 'Bo Two', -150, 0.7), pricedMatch(2, 'Cy Three', 'Di Four', -150, 0.7), pricedMatch(3, 'Ed Five', 'Fy Six', -150, 0.68), pricedMatch(4, 'Gu Seven', 'Hy Eight', -150, 0.66)] };
  const store = new Map();
  const env = { POTD_KV: { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } } };
  const sent = []; let n = 0;
  const fetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200, json: async () => ({ id: `7000000000000000${++n}` }) }; };
  const UPD = 'https://discord.com/api/webhooks/923456789012345678/resultsDEF_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
  const deps = (lowerLog) => ({ deps: { fetch, config: { hook: HOOK, updates: UPD, role: null }, record: { leans: [] }, card: { slate: [], results: [] }, lower: board, lowerLog } });
  const posted = await runPregame(env, NINE_PM, deps({ matches: {} }));
  assert.equal(posted.posted, 2, 'two tickets: -150 twice pays +178');
  const lines = sent[0].body.embeds[0].description;
  assert.ok(lines.includes('Favourites parlay · no edge found'));
  // The first ticket wins both legs; the second loses one.
  const lowerLog = { matches: { 1: { id: '1', result: 'a' }, 2: { id: '2', result: 'a' }, 3: { id: '3', result: 'a' }, 4: { id: '4', result: 'b' } } };
  const graded = await runPregame(env, NINE_PM + 20 * 3600e3, deps(lowerLog));
  assert.deepEqual([graded.graded, graded.resultsPosted], [2, 2]);
  const results = sent.slice(1).map((s) => s.body.embeds[0]);
  assert.match(results[0].title, /^✅ WON · Favourites parlay \(no edge found\) · /);
  assert.match(results[1].title, /^❌ LOST · Favourites parlay \(no edge found\) · /);
  assert.match(results[0].description, /Stake 0\.25u · \*\*\+0\.44u\*\*\nFavourites parlays so far: 1-0, \+0\.44u$/);
  assert.match(results[1].description, /Favourites parlays so far: 1-1, \+0\.19u$/);
  const status = await pregameStatus({ ...env });
  assert.deepEqual([status.tally.favourites.wins, status.tally.favourites.losses, status.tally.favourites.units, status.tally.leans], [1, 1, 0.19, undefined], 'their own line; the leans\' is untouched');
  // A lean's result is worded as it always was.
  assert.match(resultMessage({ kind: 'straight', result: 'win', net: 0.4, units: 0.5, legs: [{ short: 'A One ML', american: -125, book: 'FanDuel', result: 'win' }] }, TOMORROW).payload.embeds[0].title, /^✅ WON · Pre-game lean · /);
});

test('the app is sent the favourites parlays as they were posted, each leg with how it went, and their own count', async () => {
  const { favouritesBoard } = await import('../worker/src/discord-pregame.js');
  const board = { matches: [pricedMatch(1, 'Al One', 'Bo Two', -150, 0.7), pricedMatch(2, 'Cy Three', 'Di Four', -150, 0.7), pricedMatch(3, 'Ed Five', 'Fy Six', -150, 0.68), pricedMatch(4, 'Gu Seven', 'Hy Eight', -150, 0.66)] };
  const store = new Map();
  const env = { POTD_KV: { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } } };
  let n = 0;
  const fetch = async () => ({ ok: true, status: 200, json: async () => ({ id: `7100000000000000${++n}` }) });
  const deps = (lowerLog) => ({ deps: { fetch, config: { hook: HOOK, updates: null, role: null }, record: { leans: [] }, card: { slate: [], results: [] }, lower: board, lowerLog } });
  assert.deepEqual(await favouritesBoard(env, NINE_PM), { parlays: [], tally: null }, 'nothing posted: nothing shown');
  await runPregame(env, NINE_PM, deps({ matches: {} }));
  const open = await favouritesBoard(env, NINE_PM + 60e3);
  assert.equal(open.parlays.length, 2);
  assert.deepEqual([open.parlays[0].date, open.parlays[0].units, open.parlays[0].american, open.parlays[0].result, open.parlays[0].book], [TOMORROW, 0.25, 178, null, 'FanDuel']);
  assert.deepEqual(open.parlays[0].legs.map((l) => [l.name, l.opponent, l.american, l.result]), [['Al One', 'Bo Two', -150, null], ['Cy Three', 'Di Four', -150, null]]);
  assert.equal(open.parlays[0].link, 'https://sportsbook.fanduel.com/addToBetslip?marketId[0]=m1&selectionId[0]=1a&marketId[1]=m2&selectionId[1]=2a', 'one link puts both legs on the slip');
  assert.equal(open.tally, null);
  await runPregame(env, NINE_PM + 20 * 3600e3, deps({ matches: { 1: { id: '1', result: 'a' }, 2: { id: '2', result: 'a' }, 3: { id: '3', result: 'a' }, 4: { id: '4', result: 'b' } } }));
  const done = await favouritesBoard(env, NINE_PM + 21 * 3600e3);
  assert.deepEqual(done.parlays.map((p) => [p.result, p.net, p.link, p.legs.map((l) => l.result)]), [['win', 0.44, null, ['win', 'win']], ['loss', -0.25, null, ['win', 'loss']]], 'a settled ticket has its result and no link to bet it');
  assert.deepEqual([done.tally.wins, done.tally.losses, done.tally.units], [1, 1, 0.19]);
  assert.deepEqual((await favouritesBoard(env, NINE_PM + 6 * 864e5)).parlays, [], 'a slate from days ago is no longer shown; its count stays');
  assert.ok(!JSON.stringify(done).includes('discord.com'), 'nothing of the channel is sent');
});

const altOf = (id, sets, games = null) => ({ alt: { market: sets != null ? 'set_spread' : 'games_spread', point: sets != null ? -1.5 : games[0], american: sets ?? games[1], link: `https://sportsbook.fanduel.com/addToBetslip?marketId=x${id}&selectionId=${id}b` } });
const shortFav = (id, a, b, ml, model, alt, over = {}) => { const m = pricedMatch(id, a, b, ml, model, over); return { ...m, call: { ...m.call, ...(alt ?? {}) } }; };

test('no parlay leg is shorter than -250: a heavier favourite is on the ticket to win 2-0 or on the game spread, or not at all', () => {
  const board = { matches: [
    shortFav(1, 'Al One', 'Bo Two', -600, 0.84, altOf(1, -160)),
    shortFav(2, 'Cy Three', 'Di Four', -2000, 0.9, altOf(2, null, [-6.5, -125])),
    shortFav(3, 'Ed Five', 'Fy Six', -800, 0.86, null), // its page had only the moneyline and the set winners
    pricedMatch(4, 'Gu Seven', 'Hy Eight', -180, 0.7), pricedMatch(5, 'Io Nine', 'Jo Ten', -150, 0.6),
  ] };
  const favs = favouriteParlays(board, { tomorrow: TOMORROW });
  const legs = favs.flatMap((f) => f.legs);
  assert.ok(legs.length >= 2 && legs.every((l) => l.american >= LEG_FLOOR), JSON.stringify(legs.map((l) => [l.short, l.american])));
  assert.ok(!legs.some((l) => l.matchId === 'lower:3'), 'no other way in, so no leg');
  const one = legs.find((l) => l.matchId === 'lower:1'); const two = legs.find((l) => l.matchId === 'lower:2');
  assert.deepEqual([one.short, one.market, one.point, one.american, one.ml], ['Al One 2-0', 'set_spread', -1.5, -160, -600]);
  assert.deepEqual([two.short, two.market, two.point, two.american, two.ml], ['Cy Three -6.5 games', 'games_spread', -6.5, -125, -2000]);
  assert.match(one.link, /marketId=x1/);
  const msg = pregameMessage(pregameSlate([], { tomorrow: TOMORROW, lower: board })).payload.embeds[0].description;
  assert.ok(msg.includes('A favourite shorter than −250 is on the ticket to win 2-0 or on the game spread, never on the moneyline.'), msg);
  assert.match(msg, /• Al One to win 2-0 over Bo Two \(−160\) · moneyline −600 · /);
  assert.match(msg, /• Cy Three −6\.5 games over Di Four \(−125\) · moneyline −2000 · /);
  assert.match(msg, /✅ \*\*Play:\*\* Parlay · .*A\. One 2-0/);
  assert.ok(!/−600\)|−2000\)|−800/.test(msg.replace(/moneyline −\d+/g, '')), 'a short moneyline is never the leg\'s price');
  // On the tours the same floor picks among the read's own pieces: a -600 moneyline is no piece, straight sets at -170 is.
  const tour = callOf(lean({ main: opt({ american: -600, prob: 0.84, edge: 0.03, quotes: [quote(-600)] }), setBetting: [opt({ id: 's', market: 'set_spread', point: -1.5, short: 'Taylor Fritz -1.5 sets', american: -220, prob: 0.66, edge: 0.03, quotes: [quote(-220)] })] }));
  assert.deepEqual([tour.kind, tour.leg.market, tour.leg.american], ['piece', 'set_spread', -220]);
  assert.equal(callOf(lean({ main: opt({ american: -600, prob: 0.84, edge: 0.03, quotes: [quote(-600)] }), sideOptions: [], setBetting: [] })), null, 'nothing at the floor or longer: no call');
});

test('a leg that is not a moneyline is graded from the score on file: straight sets lost the moment the other player goes through, void when no score ever comes', () => {
  const board = { matches: [shortFav(1, 'Al One', 'Bo Two', -600, 0.84, altOf(1, -160)), shortFav(2, 'Cy Three', 'Di Four', -900, 0.88, altOf(2, null, [-4.5, -130]))] };
  const [call] = favouriteParlays(board, { tomorrow: TOMORROW });
  assert.deepEqual(call.legs.map((l) => l.market).sort(), ['games_spread', 'set_spread']);
  const at = TIP + 6 * 3600e3;
  const grade = (one, two, now = at) => gradeEntry(call, new Map([['lower:1', { lower: true, ...one }], ['lower:2', { lower: true, ...two }]]), now);
  assert.equal(grade({}, {}).result, null, 'nothing read yet');
  assert.equal(grade({ settled: true, winner: 'a' }, { settled: true, winner: 'a' }).result, null, 'the winner alone does not settle 2-0 or a spread');
  const lost = grade({ settled: true, winner: 'b' }, {});
  assert.deepEqual([lost.result, lost.net, lost.legs.find((l) => l.matchId === 'lower:1').actual], ['loss', -0.25, 'Bo Two won']);
  const won = grade({ winner: 'a', sets: [[6, 3], [6, 4]] }, { winner: 'a', sets: [[6, 2], [6, 3]] });
  assert.equal(won.result, 'win');
  assert.ok(won.net > 0.4 && won.net < 0.5, String(won.net));
  assert.equal(grade({ winner: 'a', sets: [[6, 3], [4, 6], [6, 4]] }, { winner: 'a', sets: [[6, 2], [6, 3]] }).result, 'loss', 'a set dropped');
  assert.equal(grade({ winner: 'a', sets: [[6, 3], [6, 4]] }, { winner: 'a', sets: [[7, 6], [7, 5]] }).result, 'loss', 'won by three games against a spread of 4.5');
  assert.equal(grade({}, {}, TIP + SCORE_WAIT_MS + 60e3).result, 'void', 'two days with no score');
});

test('a manual post adds to the day\'s slate once: only matches on no call already out, the day\'s units still capped, graded with the rest', async () => {
  const TODAY = '2026-11-29';
  const MORNING = Date.parse('2026-11-29T14:00:00Z'); // 9 AM ET, four hours before the matches
  const board = { matches: [pricedMatch(1, 'Al One', 'Bo Two', -150, 0.7), pricedMatch(2, 'Cy Three', 'Di Four', -150, 0.7), shortFav(3, 'Ed Five', 'Fy Six', -700, 0.85, altOf(3, -170)), pricedMatch(5, 'Io Nine', 'Jo Ten', -140, 0.66, { start: MORNING + 60e3 })] };
  const { env, store } = makeEnv();
  const d = fakeDiscord();
  const config = { hook: HOOK, updates: UPD, role: ROLE };
  const deps = (over = {}) => ({ deps: { fetch: d.fetch, config, record: { leans: [] }, card: { slate: [], results: [] }, lower: board, ...over } });
  // Nothing asked: nothing read past the one key, nothing sent.
  assert.deepEqual(await runPregameAsk(env, MORNING, deps()), { asked: false });
  // Last night's post put a lean on match 1.
  const posted = [{ kind: 'straight', n: 1, units: 0.5, prob: 0.6, american: -110, book: 'FanDuel', legs: [{ matchId: 'lower:1', match: { matchId: 'lower:1', tour: 'atp', a: 'Al One', b: 'Bo Two', commenceMs: TIP }, market: 'ml', side: 'a', short: 'Al One ML', american: -110, book: 'FanDuel' }] }];
  store.set(PREGAME_SLATE_KEY(TODAY), JSON.stringify({ date: TODAY, postedAt: NINE_PM, messageId: '1', calls: posted }));
  store.set(PREGAME_LEDGER_KEY, JSON.stringify({ posted: { [TODAY]: { state: 'open', at: NINE_PM, messageId: '1', calls: 1, units: 0.5 } }, dates: [TODAY] }));
  store.set(PREGAME_ASK_KEY, JSON.stringify({ at: MORNING - 60e3 }));
  const out = await runPregameAsk(env, MORNING, deps({ ask: undefined }));
  assert.deepEqual([out.asked, out.posted, out.units, out.date], [true, 1, 0.25, TODAY]);
  assert.equal(store.has(PREGAME_ASK_KEY), false, 'the ask is taken down');
  assert.equal(d.calls.length, 1);
  const body = d.calls[0].body;
  assert.equal(body.content, `<@&${ROLE}> more of today's tennis leans are up`);
  assert.match(body.embeds[0].title, /^🎾 Today's tennis leans, added · /);
  const text = body.embeds[0].description;
  assert.match(text.split('\n')[0], /for today\. Added to the slate already posted\./);
  assert.ok(!text.includes('Al One'), 'the match already called is not called again');
  assert.ok(!text.includes('Io Nine'), 'a match about to start is no pre-game call');
  assert.match(text, /Ed Five to win 2-0 over Fy Six \(−170\) · moneyline −700/);
  assert.ok(!/workers\.dev/.test(JSON.stringify(body)));
  const rec = JSON.parse(store.get(PREGAME_SLATE_KEY(TODAY)));
  assert.deepEqual(rec.calls.map((c) => [c.n, c.tag ?? 'lean']), [[1, 'lean'], [2, FAV_TAG]]);
  assert.equal(rec.calls[1].postedAt, MORNING);
  const status = await pregameStatus({ ...env, DISCORD_PREGAME_WEBHOOK: HOOK });
  assert.deepEqual([status.calls, status.units, status.lastAsk.posted], [2, 0.75, 1]);
  // Asked again a minute later (the store slow to forget the ask): answered already, nothing sent.
  assert.equal((await runPregameAsk(env, MORNING + 60e3, deps({ ask: { at: MORNING - 60e3 } }))).reason, 'answered');
  // A fresh ask twenty minutes on: every remaining favourite is on a ticket or alone, so nothing new, and it says so.
  const again = await runPregameAsk(env, MORNING + 20 * 60e3, deps({ ask: { at: MORNING + 19 * 60e3 } }));
  assert.deepEqual([again.posted, again.reason], [0, 'nothing new clears the rules']);
  assert.equal(d.calls.length, 1);
  // An ask left lying for an hour is dropped.
  assert.equal((await runPregameAsk(env, MORNING + 3 * 3600e3, deps({ ask: { at: MORNING + 3600e3 } }))).reason, 'stale');
  // The added ticket is graded with the rest: the 2-0 leg from the score.
  const graded = await runPregame(env, MORNING + 12 * 3600e3, { deps: { fetch: d.fetch, config, record: { leans: [] }, card: { slate: [], results: [] }, lower: { matches: [] }, lowerLog: { matches: { 1: { id: '1', result: 'a' }, 2: { id: '2', result: 'a' }, 3: { id: '3', result: 'a' } } }, scores: new Map([['lower:3', { winner: 'a', sets: [[6, 2], [6, 4]], ret: false }]]) } });
  assert.equal(graded.graded, 2);
  const fav = JSON.parse(store.get(PREGAME_SLATE_KEY(TODAY))).calls[1];
  assert.deepEqual([fav.result, fav.legs.find((l) => l.market === 'set_spread').actual], ['win', '6-2 6-4: straight sets']);
});

test('the other lines are calls too: a total with room is a straight, a likely line shorter than -250 is a parlay piece (a moneyline never), and likely legs together are taken under even money', () => {
  const total = (over = {}) => opt({ id: 't', market: 'games_total', side: null, name: null, selection: 'Over 20.5 games', short: 'Over 20.5 games', point: 20.5, sideWord: 'over', prob: 0.72, implied: 0.6, edge: 0.12, american: -150, quotes: [quote(-150)], ...over });
  // A match with a side and a total: the one with the most room for its chance is the call; the other rides as its parlay leg when likelier.
  const both = callOf(lean({ also: [total()] }));
  assert.deepEqual([both.kind, both.legs[0].short, both.legs[0].market, both.legs[0].sideWord, both.legs[0].point], ['straight', 'Over 20.5 games', 'games_total', 'over', 20.5]);
  assert.match(both.legs[0].brief.edge, /The read makes Over 20\.5 games 72% to land against a price asking 60%\./);
  // A match with no side to lean and a total that clears: still a call.
  const only = lean({ side: null, name: null, main: total(), sideOptions: [], setBetting: [], also: [] });
  assert.equal(callOf(only).legs[0].short, 'Over 20.5 games');
  const slate = pregameSlate([only], { tomorrow: TOMORROW, matchesTomorrow: 4 });
  assert.equal(slate.calls.length, 1);
  const text = pregameMessage(slate).payload.embeds[0].description;
  assert.match(text, /✅ \*\*Play:\*\* Over 20\.5 games \(−150\) · /);
  // Graded from the score like any total.
  const done = gradeEntry(slate.calls[0], new Map([[only.matchId, { sets: [[7, 6], [6, 4]], completed: true, statusName: 'STATUS_FINAL', winner: 'a' }]]));
  assert.deepEqual([done.result, done.legs[0].actual], ['win', '7-6 6-4: 23 games']);
  // A first-set total and the sets played are calls the same way; aces are not this channel's.
  assert.equal(callOf(lean({ side: null, main: total({ market: 'set1_total', short: '1st set over 8.5 games', point: 8.5 }), sideOptions: [], also: [] })).legs[0].market, 'set1_total');
  assert.equal(callOf(lean({ side: null, main: total({ market: 'aces', short: 'Fritz 8+ aces' }), sideOptions: [], also: [] })), null);

  // A piece: the player to win a set at -450 is one (88% by the read); a moneyline at -450 is not.
  const winsASet = (name, id) => opt({ id: `s${id}`, market: 'set_spread', point: 1.5, name, selection: `${name} +1.5 sets`, short: `${name} to win a set`, prob: 0.88, implied: 0.818, edge: 0.06, american: -450, quotes: [quote(-450)] });
  const heavy = (id, name, b) => lean({ matchId: `atp:${id}`, a: name, b, name, main: opt({ name, short: `${name} ML`, american: -450, prob: 0.86, edge: 0.04, quotes: [quote(-450)] }), sideOptions: [], setBetting: [winsASet(name, id)] });
  const piece = callOf(heavy(1, 'Al One', 'Bo Two'));
  assert.deepEqual([piece.kind, piece.leg.short, piece.leg.american], ['piece', 'Al One to win a set', -450]);
  // Three of them pay -121: under even money, and still a ticket, because the read has every leg at 75% or better.
  const three = pregameSlate([heavy(1, 'Al One', 'Bo Two'), heavy(2, 'Cy Three', 'Di Four'), heavy(3, 'Ed Five', 'Fy Six')], { tomorrow: TOMORROW, matchesTomorrow: 12 });
  assert.equal(three.calls.length, 1);
  const [t] = three.calls;
  assert.deepEqual([t.kind, t.safe, t.legs.length, t.american, t.units], ['parlay', true, 3, -121, 1]);
  const card = pregameMessage(three).payload.embeds[0].description;
  assert.ok(card.includes('Every leg is 75% or better by the read, so this one is taken under even money.'), card);
  assert.match(card, /✅ \*\*Play:\*\* Parlay · A\. One to win a set \+ C\. Three to win a set \+ E\. Five to win a set \(−121\) · 1u · /);
  // Two of them pay -202: shorter than the -150 such a ticket is taken at, so no call.
  assert.equal(pregameSlate([heavy(1, 'Al One', 'Bo Two'), heavy(2, 'Cy Three', 'Di Four')], { tomorrow: TOMORROW, matchesTomorrow: 8 }).calls.length, 0);
  // A total in a parlay is named for its match on the ticket's line.
  const short = (id, a, b) => lean({ matchId: `atp:${id}`, a, b, side: null, name: null, main: total({ short: 'Over 18.5 games', point: 18.5, prob: 0.86, edge: 0.05, american: -400, quotes: [quote(-400)] }), sideOptions: [], setBetting: [], also: [] });
  const mixed = pregameSlate([short(7, 'Jannik Sinner', 'Taylor Fritz'), heavy(1, 'Al One', 'Bo Two'), heavy(2, 'Cy Three', 'Di Four')], { tomorrow: TOMORROW, matchesTomorrow: 12 });
  assert.match(pregameMessage(mixed).payload.embeds[0].description, /Sinner\/Fritz Over 18\.5 games/);
});

test('below the tours a lean too short to take alone goes on a ticket as its player to win a set, graded by who went through', () => {
  const way = (id, point, american, prob) => ({ market: 'set_spread', point, american, link: `https://sportsbook.fanduel.com/addToBetslip?marketId=w${id}&selectionId=1`, prob, edge: 0.04 });
  const leanMatch = (id, a, b, american, share, ways) => ({ id: String(id), tour: 'atp', tier: 'challenger', comp: 'Test Challenger', a, b, start: TIP, ml: { a: american, b: 250 }, open: { a: american, b: 250 },
    call: { kind: 'lean', find: 'edge', basis: 'research', side: 'a', name: a, opponent: b, american, share, model: share + 0.03, market: share - 0.06, implied: share - 0.05, edge: 0.05, how: 'parlay', why: [], link: `https://sportsbook.fanduel.com/addToBetslip?marketId=m${id}&selectionId=${id}a`, ...(ways ? { ways } : {}) } });
  const board = { matches: [
    leanMatch(1, 'Al One', 'Bo Two', -320, 0.82, [way(1, 1.5, -450, 0.9)]),
    leanMatch(2, 'Cy Three', 'Di Four', -300, 0.8, [way(2, 1.5, -420, 0.89)]),
    leanMatch(3, 'Ed Five', 'Fy Six', -340, 0.83, [way(3, 1.5, -480, 0.91)]),
    leanMatch(4, 'Gu Seven', 'Hy Eight', -230, 0.76, null), // no way in read: its moneyline is a piece at -230
    leanMatch(5, 'Io Nine', 'Jo Ten', -420, 0.84, [way(5, -1.5, -150, 0.64)]), // 2-0 at a price to take alone
  ] };
  const { straights, pieces } = lowerCalls(board, { tomorrow: TOMORROW });
  assert.deepEqual(straights.map((c) => [c.legs[0].short, c.american, c.units, c.legs[0].ml]), [['Io Nine 2-0', -150, LOWER_UNITS, -420]]);
  assert.deepEqual(pieces.map((p) => [p.leg.short, p.leg.american]).sort(), [['Al One to win a set', -450], ['Cy Three to win a set', -420], ['Ed Five to win a set', -480], ['Gu Seven ML', -230]].sort());
  // The player went through: to win a set is won on the draw alone, before any score is on file.
  const [call] = pregameSlate([], { tomorrow: TOMORROW, lower: { matches: board.matches.slice(0, 3) }, lowerLeans: true }).calls;
  assert.deepEqual([call.kind, call.safe, call.legs.length], ['parlay', true, 3]);
  const settled = (winner) => ({ lower: true, settled: true, winner });
  const won = gradeEntry(call, new Map([['lower:1', settled('a')], ['lower:2', settled('a')], ['lower:3', settled('a')]]), TIP + 6 * 3600e3);
  assert.deepEqual([won.result, won.legs[0].actual], ['win', 'Ed Five won']);
  // The player lost the match: whether a set was taken is the score's to say.
  assert.equal(gradeEntry(call, new Map([['lower:1', settled('b')], ['lower:2', settled('a')], ['lower:3', settled('a')]]), TIP + 6 * 3600e3).result, null);
  const lostIn2 = gradeEntry(call, new Map([['lower:1', { lower: true, winner: 'b', sets: [[3, 6], [4, 6]] }], ['lower:2', settled('a')], ['lower:3', settled('a')]]), TIP + 6 * 3600e3);
  assert.equal(lostIn2.result, 'loss');
  const lostIn3 = gradeEntry(call, new Map([['lower:1', { lower: true, winner: 'b', sets: [[6, 3], [4, 6], [2, 6]] }], ['lower:2', settled('a')], ['lower:3', settled('a')]]), TIP + 6 * 3600e3);
  assert.equal(lostIn3.result, 'win', 'lost the match and still took a set');
});

test('since 2026-12-21 the researched leans below the tours are not staked: the night\'s slate leaves them out, and the favourites parlays still ride', () => {
  assert.equal(LOWER_LEANS_STAKED, false);
  const { board } = lowerSet();
  const staked = pregameSlate([], { tomorrow: TOMORROW, lower: board, lowerLeans: true });
  const now = pregameSlate([], { tomorrow: TOMORROW, lower: board });
  assert.ok(staked.calls.some((c) => !c.tag), 'with the old setting the leans are calls');
  assert.deepEqual(now.calls.filter((c) => !c.tag), [], 'no lean below the tours is a call');
  assert.equal(now.calls.length, now.calls.filter((c) => c.tag).length, 'only the tagged favourites parlays, where the board has them');
  // A tour lean beside them is untouched.
  assert.equal(pregameSlate([lean()], { tomorrow: TOMORROW, matchesTomorrow: 4, lower: board }).calls.filter((c) => !c.tag).length, 1);
});
