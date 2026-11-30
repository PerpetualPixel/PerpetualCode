/**
 * The pre-game tennis leans to the Discord (worker/src/discord-pregame.js): the owner's odds rules (no straight at -200
 * or worse, a parlay over +100, a sound spread over a moneyline with less room), the slate's size, the one message with
 * each call's narrative, grading, and the once-a-night post and its result — against a fake KV and a fake Discord.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linesOf } from '../worker/src/tennis-leans.js';
import { callOf, pregameSlate, pregameMessage, gradeEntry, runPregame, pregameStatus, PREGAME_LEDGER_KEY, STRAIGHT_MIN, PARLAY_TARGET, MAX_UNITS, dayLabel } from '../worker/src/discord-pregame.js';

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
import { lowerCalls, lowerLegId, LOWER_UNITS } from '../worker/src/discord-pregame.js';
import { mergeLower, lowerBoard, TENNIS_LOWER_KEY, LOWER_RULE } from '../worker/src/tennis-lower.js';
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
  assert.deepEqual(pieces.map((p) => [p.leg.short, p.leg.american]), [['E Five ML', -400], ['G Seven ML', -400]]);
  const why = straights[0].legs[0].why;
  assert.match(why[0], /^The edge: A One is 75% on the facts/);
  assert.match(why[1], /^Form: A One 7-3 in the last 10/);
  assert.match(why[2], /^A One: beat Good Win \(#250\)/);
  assert.match(why[3], /^This week: A One 2 wins here/);
  assert.match(straights[0].legs[0].link, /marketId=m1&selectionId=1a/);
  // In the slate: with the tours' calls, most likely first; the two short ones together pay too little (-400 twice is -178), so they are no call.
  const slate = pregameSlate([lean()], { tomorrow: TOMORROW, matchesTomorrow: 4, lower: board });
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
  const slate = pregameSlate([], { tomorrow: TOMORROW, lower: board });
  const call = slate.calls.find((c) => c.legs[0].short === 'A One ML');
  assert.equal(gradeEntry(call, new Map()).result, null);
  const won = gradeEntry(call, new Map([[lowerLegId('1'), { lower: true, winner: 'a' }]]));
  assert.deepEqual([won.result, won.net, won.legs[0].actual], ['win', 0.33, 'A One won']);
  assert.deepEqual([gradeEntry(call, new Map([[lowerLegId('1'), { lower: true, winner: 'b' }]])).result, gradeEntry(call, new Map([[lowerLegId('1'), { lower: true, winner: null }]])).result], ['loss', 'void']);

  // The night's run: the board's leans go up with no tour lean at all, and the result follows the board's log.
  const { env, store } = makeEnv({ DISCORD_PREGAME_WEBHOOK: HOOK, DISCORD_UPDATES_WEBHOOK: UPD, DISCORD_LIVE_ROLE_ID: ROLE });
  const d = fakeDiscord();
  const first = await runPregame(env, NINE_PM, { deps: { fetch: d.fetch, record: { leans: [] }, card: { slate: [], results: [] }, lower: board, lowerLog: log } });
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
    pricedMatch(1, 'Al One', 'Bo Two', -260, 0.81), pricedMatch(2, 'Cy Three', 'Di Four', -250, 0.74), pricedMatch(3, 'Ed Five', 'Fy Six', -400, 0.78),
    pricedMatch(4, 'Gu Seven', 'Hy Eight', -150, 0.66), pricedMatch(5, 'Io Nine', 'Jo Ten', -180, 0.7),
    pricedMatch(6, 'Ka Eleven', 'Lu Twelve', -1100, 0.9), // shorter than -600: adds nothing to a ticket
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
  // The likeliest by the read lead: -260 at 79% and -400 at 76% pay +73 together, so a third is added.
  assert.deepEqual(favs[0].legs.map((l) => l.short), ['Al One ML', 'Ed Five ML', 'Cy Three ML']);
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
  assert.match(msg, /• Al One over Bo Two \(−260\)/);
  assert.match(msg, /✅ \*\*Play:\*\* Parlay · A\. One ML \+ E\. Five ML \+ C\. Three ML \(\+\d+\) · 0\.25u · FanDuel/);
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
