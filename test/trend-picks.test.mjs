/**
 * Pixel's Picks from the Trends rows (worker/src/trend-picks.js): the
 * qualifying rule is fixed — 100% over the last 20 with ten or more
 * games, 100% head to head when there is any — and the research pass
 * passes a line on minutes, health, a blowout, or the matchup read, and
 * notes what is worth knowing otherwise.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  qualifyingRows, researchPick, runTrendPicksDaily, runTrendPicksGrading, getTrendPicks, settle, settleBet, parseVerdict, buildBets, pickQuotes, refreshLegs,
  PICK_MIN_GAMES, PICK_MAX_BETS, PICK_BOOKS, TICKET_UNITS, bestOnBoard, PICK_RULES, wideLookOpen, strongEdge, PICK_STRONG_EDGE, vettedBoard, BOARD_CHECKS,
  currentForm, formEdge, scriptRisk, allowedLastFive, matchWinProb, PICK_FORM_MIN_GAMES, PICK_FORM_EDGE, PARLAY_BAND, SCRIPT_PASS,
  edgeRoom, edgeCase, buildEdgeBet, floorLine, floorCase, buildFloorBet, floorMeasure, floorWhy, floorPreview, floorFit, FLOOR_VARIANTS, FLOOR_PARLAY, FLOOR_MAX_BETS, PICK_STYLE, FLOOR_LEG,
} from '../worker/src/trend-picks.js';

const NOW = Date.parse('2026-10-27T15:00:00Z'); // 11am ET Oct 27
const ctx = { waitUntil: (p) => p };
function makeKvStore() {
  const store = new Map();
  return { store, env: { POTD_KV: { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } } } };
}
const period = (rate, games) => ({ rate, hits: Math.round(rate * games), games, avg: 12, median: 12 });
const dec = (american) => (american < 0 ? 1 + 100 / -american : 1 + american / 100);
function row(id, { rate = 1, games = 20, h2h = period(1, 3), american = -140, player = 'Collin Sexton', commenceMs = NOW + 8 * 3.6e6, point = 9.5, side = 'over', statKey = 'points', books = { draftkings: american }, eventId = `e-${id}`, team = 'CHA', sportKey = 'basketball_nba', l10 = period(1, 10) } = {}) {
  const quotes = Object.entries(books).map(([bookKey, price]) => ({ bookKey, book: bookKey, american: price, decimal: dec(price), link: `https://${bookKey}.example/${id}` })).sort((a, b) => b.american - a.american);
  return {
    id, eventId, sportKey, sportTitle: sportKey === 'icehockey_nhl' ? 'NHL' : 'NBA', commenceMs, home: 'Charlotte Hornets', away: 'Orlando Magic',
    playerName: player, team, opponent: 'ORL', athleteId: '4', headshot: null, statKey, statLabel: 'Pts', marketLabel: 'Points', point, side,
    selection: `${player} ${side === 'over' ? 'Over' : 'Under'} ${point} Pts`, american, decimal: dec(american), book: 'DraftKings', quotes,
    seasons: [2026, 2025], rates: { l20: rate, h2h: h2h.rate, s2026: 1 }, periods: { l5: period(1, 5), l10, l20: period(rate, games), h2h, s2026: period(1, 5) }, series: [],
  };
}

test('a line qualifies at 100% over at least ten of the last 20 and 100% head to head; the best-paying 100% line per player and stat is kept, today only, not started', () => {
  const rows = [
    row('a', { american: -300, point: 7.5 }),
    row('b', { american: -140, point: 9.5 }),
    row('c', { rate: 0.95 }),
    row('d', { games: PICK_MIN_GAMES - 1 }),
    row('e', { h2h: period(0.5, 2) }),
    row('f', { h2h: period(null, 0), player: 'LaMelo Ball', american: -120 }),
    row('g', { commenceMs: NOW - 60e3, player: 'Miles Bridges' }),
    row('h', { commenceMs: NOW + 30 * 3.6e6, player: 'Brandon Miller' }),
  ];
  rows.push(row('i', { player: 'Grant Williams', books: { betrivers: -105, bovada: -102 } }));
  const q = qualifyingRows(rows, '2026-10-27', NOW);
  assert.deepEqual(q.map((g) => g.best.id).sort(), ['b', 'f'], 'the 9.5 (better price) leads its group; no head to head at all is fine; a line only BetRivers and Bovada price is not a pick');
  const sexton = q.find((g) => g.playerName === 'Collin Sexton');
  assert.deepEqual(sexton.lines.map((l) => l.id), ['b', 'a'], 'the group keeps every qualifying number, best paying first');
  assert.ok(PICK_BOOKS.includes('draftkings') && !PICK_BOOKS.includes('betrivers'));
  assert.deepEqual(pickQuotes({ quotes: [{ bookKey: 'betrivers', american: 100 }, { bookKey: 'williamhill_us', american: -120 }, { bookKey: 'prizepicks', american: -119 }, { bookKey: 'fanduel', american: -110 }] }).map((x) => x.bookId), ['fanduel', 'prizepicks', 'caesars'], 'Caesars by its feed key, PrizePicks by its own');
});

test('the bet builder: a same-book two-leg parlay nearest +100 first, three legs when that is what fits, straights between -200 and +150 otherwise, two bets at most', () => {
  const q = (rows) => qualifyingRows(rows, '2026-10-27', NOW);
  // Two heavy favourites on DraftKings make a +101 ticket; the third line rides as a straight.
  let bets = buildBets(q([
    row('a', { american: -250, player: 'Collin Sexton', books: { draftkings: -250, fanduel: -240 } }),
    row('b', { american: -230, player: 'LaMelo Ball', books: { draftkings: -230 }, eventId: 'e-2' }),
    row('c', { american: -120, player: 'Miles Bridges', books: { fanduel: -120 } }),
  ]));
  assert.equal(bets.length, 2);
  assert.equal(bets[0].type, 'parlay');
  assert.deepEqual(bets[0].legs.map((l) => `${l.group.playerName}@${l.bookId}`), ['LaMelo Ball@draftkings', 'Collin Sexton@draftkings'], 'legs in rank order: the better price ranks first among equal samples');
  assert.equal(bets[0].american, 101);
  assert.equal(bets[1].type, 'straight');
  assert.equal(bets[1].legs[0].group.playerName, 'Miles Bridges');
  assert.equal(bets[1].american, -120);
  // The parlay picks the number that makes the price: with Ball at -200, the 9.5 at -140 pairs to +157 (out), the 8.5 at -200 to +125, the 7.5 at -300 to +100.
  bets = buildBets(q([
    row('a1', { american: -140, point: 9.5 }), row('a2', { american: -200, point: 8.5 }), row('a3', { american: -300, point: 7.5 }),
    row('b', { american: -200, player: 'LaMelo Ball', eventId: 'e-2' }),
  ]));
  assert.equal(bets.length, 1);
  assert.equal(bets[0].american, 100);
  assert.equal(bets[0].legs.find((l) => l.group.playerName === 'Collin Sexton').line.point, 7.5);
  // Three -300 legs: a pair prices -129 and three together +137; the three are nearer +100, so the three it is.
  bets = buildBets(q([
    row('a', { american: -300 }), row('b', { american: -300, player: 'LaMelo Ball', eventId: 'e-2' }), row('c', { american: -300, player: 'Miles Bridges', eventId: 'e-3' }),
  ]));
  assert.equal(bets.length, 1);
  assert.equal(bets[0].legs.length, 3);
  assert.equal(bets[0].american, 137);
  // Two heavy lines alone: -260 and -350 make -128, inside the -150 floor; -400 and -400 make -167 and do not.
  bets = buildBets(q([row('a', { american: -260 }), row('b', { american: -350, player: 'LaMelo Ball', eventId: 'e-2' })]));
  assert.deepEqual(bets.map((b) => [b.type, b.american]), [['parlay', -128]]);
  bets = buildBets(q([row('a', { american: -400 }), row('b', { american: -400, player: 'LaMelo Ball', eventId: 'e-2' })]));
  assert.deepEqual(bets, []);
  // Legs on different books never share a ticket, a -250 or a +160 is no straight, and a day can come up empty.
  bets = buildBets(q([
    row('a', { american: -250, books: { draftkings: -250 } }), row('b', { american: -230, player: 'LaMelo Ball', books: { fanduel: -230 }, eventId: 'e-2' }), row('c', { american: 160, player: 'Miles Bridges' }),
  ]));
  assert.deepEqual(bets, []);
  bets = buildBets(q([row('a', { american: -180, books: { draftkings: -180 } }), row('b', { american: -230, player: 'LaMelo Ball', books: { fanduel: -230 }, eventId: 'e-2' })]));
  assert.deepEqual(bets.map((b) => [b.type, b.legs[0].group.playerName, b.american]), [['straight', 'Collin Sexton', -180]]);
  assert.equal(PICK_MAX_BETS, 2);
});

test('PrizePicks: never a single pick; two projections from two teams are a 2-pick Power Play at 3x, three make a 3-pick Flex Play at 2.25x', () => {
  const q = (rows) => qualifyingRows(rows, '2026-10-27', NOW);
  // Two Trail Blazers priced only at PrizePicks: no single picks, and one team is not a lineup.
  let bets = buildBets(q([
    row('a', { american: -137, player: 'Jrue Holiday', books: { prizepicks: -137 }, team: 'POR' }),
    row('b', { american: -137, player: 'Robert Williams', books: { prizepicks: -137 }, team: 'POR', eventId: 'e-1' }),
  ]));
  assert.deepEqual(bets, []);
  // Two teams: a 2-pick Power Play, +200 because that is what it pays, the cap notwithstanding.
  bets = buildBets(q([
    row('a', { american: -137, player: 'Jrue Holiday', books: { prizepicks: -137 }, team: 'POR' }),
    row('c', { american: -137, player: 'Derrick White', books: { prizepicks: -137 }, team: 'BOS', eventId: 'e-2' }),
  ]));
  assert.deepEqual(bets.map((b) => [b.type, b.shape, b.american, b.decimal]), [['parlay', 'power2', 200, 3]]);
  // A third projection makes the Flex Play, nearer +100 than the Power Play; the feed's -137 per leg is not the price, the table is.
  bets = buildBets(q([
    row('a', { american: -137, player: 'Jrue Holiday', books: { prizepicks: -137 }, team: 'POR' }),
    row('b', { american: -137, player: 'Robert Williams', books: { prizepicks: -137 }, team: 'POR', eventId: 'e-1' }),
    row('c', { american: -137, player: 'Derrick White', books: { prizepicks: -137 }, team: 'BOS', eventId: 'e-2' }),
  ]));
  assert.equal(bets.length, 1);
  assert.equal(bets[0].shape, 'flex3');
  assert.equal(bets[0].american, 125);
  assert.equal(bets[0].decimal, 2.25);
  assert.deepEqual(bets[0].legs.map((l) => l.group.playerName).sort(), ['Derrick White', 'Jrue Holiday', 'Robert Williams']);
  // A sportsbook parlay nearer +100 beats the lineup; a -1100 line at PrizePicks still counts as a projection.
  bets = buildBets(q([
    row('a', { american: -250, player: 'Jrue Holiday', books: { draftkings: -250, prizepicks: -137 }, team: 'POR' }),
    row('b', { american: -230, player: 'Derrick White', books: { draftkings: -230, prizepicks: -137 }, team: 'BOS', eventId: 'e-2' }),
    row('c', { american: -1100, player: 'Luka Doncic', books: { prizepicks: -1100 }, team: 'LAL', eventId: 'e-3' }),
  ]));
  assert.deepEqual(bets.map((b) => [b.type, b.shape, b.american]), [['parlay', null, 101]]);
});

test('the research pass: minutes down, listed out or questionable, or a projected blowout pass the line; a bench role, day to day, a teammate out or a lopsided projection become notes', async () => {
  const env = {};
  const base = row('a');
  const steady = Array(20).fill(32);
  const ok = await researchPick(base, env, ctx, { now: NOW, deps: { minutes: async () => steady, context: async () => null, model: async () => '{"verdict":"post","reason":"nothing in the matchup hinders it","note":"none"}' } });
  assert.equal(ok.verdict, 'post');
  assert.equal(ok.note, null);

  const down = await researchPick(base, env, ctx, { now: NOW, deps: { minutes: async () => [18, 20, 19, ...Array(17).fill(32)], context: async () => null, model: async () => null } });
  assert.equal(down.verdict, 'pass');
  assert.match(down.flags[0], /minutes are down/);

  const context = (status, teammateStatus = null, projection = null) => async () => ({
    home: { name: 'Charlotte Hornets', shortName: 'Hornets', overallRecord: '2-1', lastFive: '3-2', injuries: [{ name: 'Collin Sexton', status }, ...(teammateStatus ? [{ name: 'Mark Williams', status: teammateStatus }] : [])] },
    away: { name: 'Orlando Magic', shortName: 'Magic', overallRecord: '1-2', lastFive: '2-3', injuries: [] },
    projection,
  });
  const out = await researchPick(base, env, ctx, { now: NOW, deps: { minutes: async () => steady, context: context('Out'), model: async () => null } });
  assert.equal(out.verdict, 'pass');
  const q = await researchPick(base, env, ctx, { now: NOW, deps: { minutes: async () => steady, context: context('Questionable'), model: async () => null } });
  assert.equal(q.verdict, 'pass');
  const dtd = await researchPick(base, env, ctx, { now: NOW, deps: { minutes: async () => steady, context: context('Day-To-Day', 'Out', { home: 72, away: 28 }), model: async () => '{"verdict":"post","reason":"ok","note":"none"}' } });
  assert.equal(dtd.verdict, 'post');
  assert.match(dtd.note, /day-to-day/i);
  assert.match(dtd.note, /Mark Williams is out/);
  assert.match(dtd.note, /72% favourite/);
  const blowout = await researchPick(base, env, ctx, { now: NOW, deps: { minutes: async () => steady, context: context('Active', null, { home: 85, away: 15 }), model: async () => null } });
  assert.equal(blowout.verdict, 'pass');
  // The teammate-out note reads the player's own side: an away player's team is the away side, not the home team's.
  const awayPlayer = row('z', { player: 'Paolo Banchero', team: 'ORL' });
  const awayCtx = async () => ({ home: { name: 'Charlotte Hornets', injuries: [{ name: 'Mark Williams', status: 'Out' }] }, away: { name: 'Orlando Magic', injuries: [{ name: 'Jalen Suggs', status: 'Out' }] }, projection: null });
  const away = await researchPick(awayPlayer, env, ctx, { now: NOW, deps: { minutes: async () => steady, context: awayCtx, model: async () => null } });
  assert.match(away.note, /Jalen Suggs is out/);
  assert.doesNotMatch(away.note, /Mark Williams/);
  const bench = await researchPick(base, env, ctx, { now: NOW, deps: { minutes: async () => Array(20).fill(19), context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"The Magic switch everything, so his catch-and-shoot looks shrink."}' } });
  assert.equal(bench.verdict, 'post');
  assert.match(bench.note, /bench role/);
  assert.match(bench.note, /Magic switch everything/);
  const vetoed = await researchPick(base, env, ctx, { now: NOW, deps: { minutes: async () => steady, context: async () => null, model: async () => '{"verdict":"pass","reason":"he has shot under 9 points in both games on the second night of a back-to-back","note":"none"}' } });
  assert.equal(vetoed.verdict, 'pass');
  assert.match(vetoed.flags.at(-1), /back-to-back/);
  // Without a model reply the facts decide, and the card says the read was unavailable.
  const noModel = await researchPick(base, env, ctx, { now: NOW, deps: { minutes: async () => steady, context: async () => null, model: async () => null } });
  assert.equal(noModel.verdict, 'post');
  assert.ok(noModel.flags.includes('matchup read unavailable'));
  assert.deepEqual(parseVerdict('Sure! {"verdict":"post","reason":"fine","note":"none"} hope that helps'), { verdict: 'post', reason: 'fine', note: 'none' }, 'the JSON is read out of a chatty reply');
  assert.deepEqual(parseVerdict('{"verdict":"pass","reason":"r","note":"n"}'), { verdict: 'pass', reason: 'r', note: 'n' });
});

test('the day researches the ranked groups, builds the tickets from the ones that pass, says what passed and why, and is final once anything posts', async () => {
  const { env, store } = makeKvStore();
  const rows = [row('a'), row('b', { player: 'LaMelo Ball', american: -110, h2h: period(null, 0), eventId: 'e-2' }), row('c', { player: 'Miles Bridges', american: -105 }), row('d', { player: 'Brandon Miller', american: -102, eventId: 'e-3' }), row('h', { player: 'Luka Doncic', american: -1100, games: 20, eventId: 'e-4' })];
  const researched = [];
  const deps = {
    rowsFor: async () => rows,
    minutes: async (r) => { researched.push(r.playerName); return r.playerName === 'Miles Bridges' ? [10, 12, 11, ...Array(17).fill(30)] : Array(20).fill(32); },
    context: async () => null,
    model: async () => '{"verdict":"post","reason":"ok","note":"none"}',
  };
  const r = await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba'], style: 'classic' });
  assert.equal(r.posted, 2);
  assert.equal(r.considered, 5);
  const rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.equal(rec.version, 6);
  assert.equal(rec.usable, 4, 'a line priced -1100 everywhere can sit on no ticket');
  assert.ok(!researched.includes('Luka Doncic'), 'and is not worth a research call');
  // Every pair prices past +150, so the top two ride straight: Miller then Ball; Bridges passes on minutes; Sexton is left over.
  assert.deepEqual(rec.bets.map((b) => [b.type, b.legs[0].playerName, b.american, b.book, b.units]), [['straight', 'Brandon Miller', -102, 'DraftKings', TICKET_UNITS], ['straight', 'LaMelo Ball', -110, 'DraftKings', TICKET_UNITS]]);
  assert.equal(rec.bets[0].link, 'https://draftkings.example/d', 'a straight carries the line\'s deep link');
  assert.deepEqual(rec.passed.map((p) => p.selection), ['Miles Bridges Over 9.5 Pts']);
  assert.match(rec.passed[0].reasons[0], /minutes are down/);
  assert.deepEqual(rec.unused, [{ player: 'Collin Sexton', selection: 'Collin Sexton Over 9.5 Pts', reason: 'two bets a day' }], 'a line that passed but did not fit is listed, not lost');

  // A player's other qualifying lines ride on his one research call: Holiday's points-and-rebounds line is PrizePicks only, his points line is DraftKings -261, and with Williams at DraftKings -348 the two make a -128 ticket.
  const multi = makeKvStore();
  const calls = [];
  const mrows = [
    row('h1', { player: 'Jrue Holiday', american: -137, books: { prizepicks: -137 }, statKey: 'pr', team: 'POR', eventId: 'e-9' }),
    row('h2', { player: 'Jrue Holiday', american: -261, books: { draftkings: -261 }, statKey: 'points', point: 7.5, team: 'POR', eventId: 'e-9' }),
    row('w1', { player: 'Robert Williams', american: -348, books: { draftkings: -348 }, statKey: 'rebounds', point: 4.5, team: 'POR', eventId: 'e-9' }),
  ];
  await runTrendPicksDaily(multi.env, ctx, NOW, { deps: { ...deps, rowsFor: async () => mrows, minutes: async (r) => { calls.push(r.playerName); return Array(20).fill(32); } }, enabled: ['basketball_nba'], style: 'classic' });
  const mrec = JSON.parse(multi.store.get('trendpicks:2026-10-27'));
  assert.deepEqual(calls, ['Jrue Holiday', 'Robert Williams'], 'one research call per player');
  assert.deepEqual(mrec.bets.map((b) => [b.type, b.book, b.american, b.legs.map((l) => l.selection)]), [['parlay', 'DraftKings', -128, ['Jrue Holiday Over 7.5 Pts', 'Robert Williams Over 4.5 Pts']]]);
  assert.deepEqual(mrec.unused, []);
  assert.equal(rec.final, true);
  assert.equal(rec.bets[0].status, 'pending');
  assert.equal((await runTrendPicksDaily(env, ctx, NOW + 60e3, { deps, enabled: ['basketball_nba'], style: 'classic' })).reason, 'posted');

  // A parlay day: two -250s on DraftKings make one ticket at -104, the third line rides straight.
  const parlayDay = makeKvStore();
  const prows = [row('a', { american: -250, books: { draftkings: -250 } }), row('b', { american: -250, player: 'LaMelo Ball', books: { draftkings: -250 }, eventId: 'e-2' }), row('c', { american: -150, player: 'Brandon Miller', books: { fanduel: -150 }, eventId: 'e-3' })];
  await runTrendPicksDaily(parlayDay.env, ctx, NOW, { deps: { ...deps, rowsFor: async () => prows }, enabled: ['basketball_nba'], style: 'classic' });
  const prec = JSON.parse(parlayDay.store.get('trendpicks:2026-10-27'));
  assert.deepEqual(prec.bets.map((b) => [b.type, b.legs.map((l) => l.playerName), b.american, b.book]), [['parlay', ['Collin Sexton', 'LaMelo Ball'], -104, 'DraftKings'], ['straight', ['Brandon Miller'], -150, 'FanDuel']]);
  assert.equal(prec.bets[0].link, null, 'a parlay has no single deep link');
  assert.equal(prec.bets[0].bookUrl, 'https://sportsbook.draftkings.com/');

  // A day stored by the older build is drawn again, whatever it said.
  const old = makeKvStore();
  old.store.set('trendpicks:2026-10-27', JSON.stringify({ version: 2, date: '2026-10-27', final: true, checkedAt: NOW, bets: [] }));
  assert.equal((await runTrendPicksDaily(old.env, ctx, NOW + 60e3, { deps, enabled: ['basketball_nba'], style: 'classic' })).posted, 2);

  // A day with nothing qualifying is checked again in an hour, not every tick.
  const empty = makeKvStore();
  const none = { ...deps, rowsFor: async () => [row('x', { rate: 0.8 })] };
  assert.equal((await runTrendPicksDaily(empty.env, ctx, NOW, { deps: none, enabled: ['basketball_nba'], style: 'classic' })).posted, 0);
  assert.equal((await runTrendPicksDaily(empty.env, ctx, NOW + 10 * 60e3, { deps: none, enabled: ['basketball_nba'], style: 'classic' })).reason, 'checked recently');
  assert.equal((await runTrendPicksDaily(empty.env, ctx, NOW + 61 * 60e3, { deps: none, enabled: ['basketball_nba'], style: 'classic' })).skipped, false);
});

test('a ticket settles like the book settles it: a lost leg loses it, a pushed or voided leg drops out and it pays at the legs left, nothing left is a push', () => {
  const leg = (result, american) => ({ result, american, decimal: dec(american) });
  assert.equal(settleBet({ units: 1, legs: [leg(null, -250), leg('win', -250)] }), null, 'not until every leg is settled');
  assert.deepEqual(settleBet({ units: 1, legs: [leg('win', -250), leg('win', -250)] }), { result: 'win', net: 0.96 });
  assert.deepEqual(settleBet({ units: 1, legs: [leg('win', -250), leg('loss', -250)] }), { result: 'loss', net: -1 });
  assert.deepEqual(settleBet({ units: 1, legs: [leg('win', -250), leg('push', -250)] }), { result: 'win', net: 0.4 }, 'the push drops out and the ticket pays as a straight');
  assert.deepEqual(settleBet({ units: 1, legs: [leg('void', -250), leg('push', -250)] }), { result: 'push', net: 0 });
  assert.deepEqual(settleBet({ units: 1, legs: [leg('void', -250)] }), { result: 'void', net: 0 });
  assert.deepEqual(settleBet({ units: 1, legs: [leg('loss', -250), leg('void', -250)] }), { result: 'loss', net: -1 });
  assert.deepEqual(settleBet({ units: 1, legs: [leg('win', 100)] }), { result: 'win', net: 1 });
  // PrizePicks 3-pick Flex: 2.25x with three in, 1.25x with two, a loss under that; a DNP drops it to a 2-pick Power Play at 3x.
  const flex = (...results) => ({ units: 1, shape: 'flex3', legs: results.map((r) => leg(r, -137)) });
  assert.deepEqual(settleBet(flex('win', 'win', 'win')), { result: 'win', net: 1.25 });
  assert.deepEqual(settleBet(flex('win', 'win', 'loss')), { result: 'win', net: 0.25 });
  assert.deepEqual(settleBet(flex('win', 'loss', 'loss')), { result: 'loss', net: -1 });
  assert.deepEqual(settleBet(flex('win', 'win', 'void')), { result: 'win', net: 2 });
  assert.deepEqual(settleBet(flex('win', 'loss', 'push')), { result: 'loss', net: -1 });
  assert.deepEqual(settleBet(flex('win', 'void', 'push')), { result: 'push', net: 0 });
  assert.deepEqual(settleBet(flex('void', 'void', 'void')), { result: 'void', net: 0 });
  assert.equal(settleBet(flex('win', null, 'win')), null);
  const power = (...results) => ({ units: 1, shape: 'power2', legs: results.map((r) => leg(r, -137)) });
  assert.deepEqual(settleBet(power('win', 'win')), { result: 'win', net: 2 });
  assert.deepEqual(settleBet(power('win', 'loss')), { result: 'loss', net: -1 });
  assert.deepEqual(settleBet(power('win', 'void')), { result: 'push', net: 0 }, 'a DNP in a 2-pick is a refund');
});

test('bets are graded leg by leg off the game log once the games are over, a no-show voids its leg a day and a half on, and the history carries the record overall and per league', async () => {
  const { env } = makeKvStore();
  const rows = [row('a', { american: -250, books: { draftkings: -250 } }), row('b', { player: 'LaMelo Ball', american: -250, point: 5, side: 'under', statKey: 'assists', books: { draftkings: -250 }, eventId: 'e-2' })];
  const deps = { rowsFor: async () => rows, minutes: async () => Array(20).fill(32), context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}' };
  await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba'], style: 'classic' });
  assert.equal(settle({ point: 9.5, side: 'over' }, 10), 'win');
  assert.equal(settle({ point: 9.5, side: 'over' }, 9), 'loss');
  assert.equal(settle({ point: 5, side: 'under' }, 5), 'push');
  assert.equal(settle({ point: 5, side: 'under' }, 4), 'win');
  const early = await runTrendPicksGrading(env, ctx, NOW + 9 * 3.6e6, { deps: { actual: async () => 12 } });
  assert.equal(early.graded, 0, 'not until three hours after tip-off');
  const later = await runTrendPicksGrading(env, ctx, NOW + 12 * 3.6e6, { deps: { actual: async (p) => (p.playerName === 'Collin Sexton' ? 12 : null) } });
  assert.equal(later.graded, 0, 'one leg in, one still unknown: the ticket waits');
  const voided = await runTrendPicksGrading(env, ctx, NOW + 46 * 3.6e6, { deps: { actual: async () => null } });
  assert.equal(voided.graded, 1, 'the no-show voids his leg and the ticket pays as a straight');
  const all = await getTrendPicks(env, NOW + 46 * 3.6e6);
  assert.equal(all.history.length, 1);
  const bet = all.history[0].bets[0];
  assert.equal(bet.type, 'parlay');
  assert.deepEqual(bet.legs.map((l) => [l.playerName, l.result, l.actual]), [['Collin Sexton', 'win', 12], ['LaMelo Ball', 'void', null]]);
  assert.equal(bet.result, 'win');
  assert.equal(bet.net, 0.4);
  assert.deepEqual(all.record, { wins: 1, losses: 0, pushes: 0, voids: 0, units: 0.4, risked: 1, roi: 0.4 });
  assert.deepEqual(all.bySport.basketball_nba, all.record);
  assert.deepEqual(all.bySport.americanfootball_nfl, { wins: 0, losses: 0, pushes: 0, voids: 0, units: 0, risked: 0, roi: null });
  assert.equal('unitDollars' in all, false);
});

test('a pending ticket never moves what is tracked: a moved number is noted as current with a warning, the drawn number keeps the record, the chart, the price and the grade', async () => {
  const { env, store } = makeKvStore();
  const deps = { minutes: async () => Array(20).fill(32), context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}' };
  const brown = (point, extra = {}) => row(`jb-${point}`, { player: 'Jaylen Brown', american: -137, point, books: { prizepicks: -137 }, team: 'PHI', eventId: 'e-phi', ...extra });
  const murray = (american) => row('dm', { player: 'Dejounte Murray', american, point: 0.5, statKey: 'steals', books: { prizepicks: american }, team: 'NO', eventId: 'e-no' });
  await runTrendPicksDaily(env, ctx, NOW, { deps: { ...deps, rowsFor: async () => [brown(13.5), murray(-137)] }, enabled: ['basketball_nba'], style: 'classic' });
  let rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.deepEqual(rec.bets.map((b) => [b.shape, b.legs.map((l) => l.point)]), [['power2', [13.5, 0.5]]]);
  // The projection moves to 14.5 and the 14.5 still landed every game: the leg stays on the 13.5, notes the 14.5, and says the ticket tracks the 13.5.
  const later = await runTrendPicksDaily(env, ctx, NOW + 60e3, { deps: { ...deps, rowsFor: async () => [brown(14.5), murray(-137)] }, enabled: ['basketball_nba'], style: 'classic' });
  assert.deepEqual(later, { skipped: true, reason: 'posted', dateKey: '2026-10-27', refreshed: 1 });
  rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  let leg = rec.bets[0].legs[0];
  assert.equal(leg.point, 13.5);
  assert.equal(leg.selection, 'Jaylen Brown Over 13.5 Pts');
  assert.equal(leg.current.point, 14.5);
  assert.equal(leg.current.still, true);
  assert.deepEqual(leg.moves, [{ at: NOW + 60e3, from: 13.5, to: 14.5 }]);
  assert.match(leg.warning, /moved the line to 14\.5, which has landed every game too\. The ticket tracks the 13\.5/);
  assert.equal(rec.bets[0].american, 200);
  assert.equal(rec.refreshedAt, NOW + 60e3);
  // Nothing moved: nothing written.
  assert.equal((await runTrendPicksDaily(env, ctx, NOW + 120e3, { deps: { ...deps, rowsFor: async () => [brown(14.5), murray(-137)] }, enabled: ['basketball_nba'], style: 'classic' })).refreshed, 0);
  // It moves again to a number that has missed: still the 13.5 tracked; the warning names the record and says not to add the 16.5 without the 13.5.
  await runTrendPicksDaily(env, ctx, NOW + 180e3, { deps: { ...deps, rowsFor: async () => [brown(16.5, { rate: 0.9 }), murray(-137)] }, enabled: ['basketball_nba'], style: 'classic' });
  rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  leg = rec.bets[0].legs[0];
  assert.equal(leg.point, 13.5);
  assert.equal(leg.current.point, 16.5);
  assert.equal(leg.current.still, false);
  assert.deepEqual(leg.moves.map((m) => [m.from, m.to]), [[13.5, 14.5], [14.5, 16.5]]);
  assert.match(leg.warning, /landed 18 of the last 20.*Not used for tracking: the ticket stays on the 13\.5\. Do not add the 16\.5 to your slip unless you got the 13\.5/);
  // The 13.5 comes back: the note clears and the price follows again.
  await runTrendPicksDaily(env, ctx, NOW + 240e3, { deps: { ...deps, rowsFor: async () => [brown(13.5, { american: -150, books: { prizepicks: -150 } }), murray(-137)] }, enabled: ['basketball_nba'], style: 'classic' });
  leg = JSON.parse(store.get('trendpicks:2026-10-27')).bets[0].legs[0];
  assert.equal(leg.current, null);
  assert.equal(leg.warning, null);
  assert.equal(leg.american, -150);
  // A leg the earlier code moved onto the book's number is put back on the drawn number, from the board when a book posts it, else from its own series.
  const movedLeg = (series, moves = [{ at: NOW, from: 9.5, to: 14.5 }]) => ({ playerName: 'Jrue Holiday', opponent: 'MEM', eventId: 'e-por', statKey: 'pr', side: 'over', point: 14.5, selection: 'Jrue Holiday Over 14.5 Pts+Reb', bookId: 'prizepicks', american: -137, decimal: 1.73, commenceMs: NOW + 3.6e6, moves, series });
  const series = [22, 9, 18, 30, 12, 15, 8, 25, 11, 16, 20, 13, 10, 27, 14, 19, 9, 21, 12, 17].map((value, i) => ({ value, hit: value >= 15 ? 1 : 0, date: NOW - i * 864e5, opponent: i % 7 === 0 ? 'MEM' : 'LAL' }));
  const old = { bets: [{ id: 'o', status: 'pending', commenceMs: NOW + 3.6e6, shape: 'power2', units: 1, legs: [movedLeg(series)] }] };
  assert.equal(refreshLegs(old, [], NOW + 60e3), 1);
  const restored = old.bets[0].legs[0];
  assert.equal(restored.point, 9.5);
  assert.equal(restored.selection, 'Jrue Holiday Over 9.5 Pts+Reb');
  assert.deepEqual(restored.periods.l20, { hits: 17, games: 20, rate: 0.85 }, 'the 9.5 from its own series: 8 and 9 miss');
  assert.deepEqual(restored.periods.h2h, { hits: 3, games: 3, rate: 1 }, 'against MEM: 22, 25 and 14, all over the 9.5');
  assert.equal(restored.series.filter((g) => g.hit).length, 17);
  assert.equal(restored.current, null, 'the book pulled the line: nothing current to note');
  // A sportsbook ticket reprices from its legs when a price moves, and the game underway leaves the ticket alone.
  const sb = { bets: [{ id: 'x', status: 'pending', commenceMs: NOW + 3.6e6, shape: null, units: 1, legs: [
    { playerName: 'Collin Sexton', eventId: 'e-a', statKey: 'points', side: 'over', point: 9.5, bookId: 'draftkings', american: -250, decimal: 1.4, commenceMs: NOW + 3.6e6 },
    { playerName: 'LaMelo Ball', eventId: 'e-b', statKey: 'points', side: 'over', point: 9.5, bookId: 'draftkings', american: -250, decimal: 1.4, commenceMs: NOW + 3.6e6 },
  ] }] };
  const sbRows = [row('a', { american: -200, books: { draftkings: -200 }, eventId: 'e-a' }), row('b', { player: 'LaMelo Ball', american: -250, books: { draftkings: -250 }, eventId: 'e-b' })];
  assert.equal(refreshLegs(sb, sbRows, NOW), 1);
  assert.equal(sb.bets[0].legs[0].american, -200);
  assert.equal(sb.bets[0].american, 110, '1.5 x 1.4 = 2.1');
  assert.equal(refreshLegs(sb, [row('a', { american: -150, books: { draftkings: -150 }, eventId: 'e-a' })], NOW + 4 * 3.6e6), 0, 'tipped off: untouched');
  // The injury report: a leg whose player is listed out since the ticket posted says so; a listing that says he plays clears it.
  const inj = { bets: [{ id: 'y', status: 'pending', commenceMs: NOW + 3.6e6, shape: 'power2', american: 200, decimal: 3, units: 1, legs: [{ playerName: 'Collin Sexton', athleteId: '4', sportKey: 'basketball_nba', eventId: 'e-a', statKey: 'points', side: 'over', point: 9.5, bookId: 'prizepicks', american: -137, decimal: 1.73, commenceMs: NOW + 3.6e6 }] }] };
  assert.equal(refreshLegs(inj, [], NOW, { basketball_nba: { players: { 4: { name: 'Collin Sexton', team: 'CHA', status: 'Out', detail: 'Knee' } } } }), 1);
  assert.equal(inj.bets[0].legs[0].injury.level, 'out');
  assert.match(inj.bets[0].legs[0].injuryWarning, /Listed out \(Knee\)/);
  assert.equal(inj.bets[0].american, 200, 'a PrizePicks lineup keeps its multiplier');
  assert.equal(refreshLegs(inj, [], NOW + 60e3, { basketball_nba: { players: { 4: { name: 'Collin Sexton', team: 'CHA', status: 'Out', detail: 'Knee' } } } }), 0, 'unchanged: nothing written');
  assert.equal(refreshLegs(inj, [], NOW + 120e3, { basketball_nba: { players: {} } }), 1);
  assert.equal(inj.bets[0].legs[0].injury, null);
});

test('bestOnBoard: the highest-scoring line a listed book prices in range per league, ticket or not, with why it is short of one', () => {
  const rows = [
    row('a', { rate: 0.8, player: 'Collin Sexton', books: { draftkings: -130 } }),
    row('b', { rate: 0.95, player: 'LaMelo Ball', books: { fanduel: -115 } }),
    row('c', { player: 'Grant Williams', books: { betrivers: -105 } }),
    row('d', { player: 'Miles Bridges', books: { draftkings: -600 } }),
    row('e', { commenceMs: NOW - 60e3, player: 'Brandon Miller' }),
  ];
  const best = bestOnBoard(rows, NOW, ['basketball_nba', 'americanfootball_nfl']);
  assert.deepEqual(Object.keys(best), ['basketball_nba'], 'a league with no rows has no showcase');
  const s = best.basketball_nba;
  assert.equal(s.playerName, 'LaMelo Ball', 'the 19 of 20 line outscores the 16 of 20 one; a BetRivers-only line, a -600 line and a started game are out');
  assert.equal(s.bookId, 'fanduel');
  assert.equal(s.american, -115);
  assert.ok(s.score > 3);
  assert.deepEqual(s.shortOf, ['landed 19 of the last 20; the test is every one, or every game this season']);
  assert.deepEqual(bestOnBoard([row('y', { rate: 0.9, h2h: period(0.5, 2) })], NOW).basketball_nba.shortOf, ['landed 18 of the last 20; the test is every one, or every game this season', '1 of 2 against ORL; the test is every one']);
  assert.equal(bestOnBoard([row('z', { rate: 1 })], NOW).basketball_nba.shortOf[0], 'it qualified, but the research or the price kept it off a ticket');
});

test('no PrizePicks ticket on an alternate number: the quote is dropped, and a posted day drawn under the old rule is drawn again while nothing has tipped off', async () => {
  assert.deepEqual(pickQuotes({ marketLabel: 'Points (alt)', quotes: [{ bookKey: 'prizepicks', american: -137 }, { bookKey: 'draftkings', american: -500 }] }).map((q) => q.bookId), ['draftkings']);
  assert.deepEqual(pickQuotes({ marketLabel: 'Points', quotes: [{ bookKey: 'prizepicks', american: -137 }] }).map((q) => q.bookId), ['prizepicks']);
  const { env, store } = makeKvStore();
  const deps = { minutes: async () => Array(20).fill(32), context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}' };
  // Yesterday's code posted a PrizePicks lineup on alternate numbers; the record has no rules field.
  const oldLeg = (name, team) => ({ playerName: name, team, eventId: 'e-x', statKey: 'points', side: 'over', point: 5.5, selection: `${name} Over 5.5 Pts`, bookId: 'prizepicks', american: -137, decimal: 1.73, commenceMs: NOW + 8 * 3.6e6, marketLabel: 'Points (alt)' });
  store.set('trendpicks:2026-10-27', JSON.stringify({ version: 6, date: '2026-10-27', generatedAt: NOW - 3.6e6, checkedAt: NOW - 3.6e6, final: true, considered: 2, usable: 2, bets: [{ id: 'old', status: 'pending', commenceMs: NOW + 8 * 3.6e6, shape: 'power2', units: 1, legs: [oldLeg('Tre Jones', 'CHI'), oldLeg('VJ Edgecombe', 'PHI')] }], passed: [], unused: [] }));
  const rows = [row('a', { player: 'Collin Sexton', american: -140, books: { draftkings: -140 } }), row('b', { player: 'LaMelo Ball', american: -130, books: { draftkings: -130 }, eventId: 'e-2' })];
  const r = await runTrendPicksDaily(env, ctx, NOW, { deps: { ...deps, rowsFor: async () => rows }, enabled: ['basketball_nba'], style: 'classic' });
  assert.equal(r.skipped, false, 'drawn again, not "posted"');
  const rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.equal(rec.rules, PICK_RULES);
  assert.equal(rec.redrawnFrom, 1);
  assert.equal(rec.generatedAt, NOW - 3.6e6, 'the day keeps its first draw time');
  assert.deepEqual(rec.bets.map((b) => [b.bookId, b.legs.map((l) => l.playerName)]).sort(), [['draftkings', ['Collin Sexton']], ['draftkings', ['LaMelo Ball']]], 'two straights: the pair would parlay past +150');
  // Drawn under the current rules: posted stands.
  assert.equal((await runTrendPicksDaily(env, ctx, NOW + 60e3, { deps: { ...deps, rowsFor: async () => rows }, enabled: ['basketball_nba'], style: 'classic' })).reason, 'posted');
});

test('the box score grades a leg as soon as the runner writes it, and a no-show the box confirms voids on the spot instead of a day and a half on', async () => {
  const { env, store } = makeKvStore();
  const rows = [row('a', { american: -250, books: { draftkings: -250 } }), { ...row('b', { player: 'LaMelo Ball', american: -250, point: 5, side: 'under', statKey: 'assists', books: { draftkings: -250 }, eventId: 'e-2' }), athleteId: '5' }];
  const deps = { rowsFor: async () => rows, minutes: async () => Array(20).fill(32), context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}' };
  await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba'], style: 'classic' });
  const posted = JSON.parse(store.get(`trendpicks:2026-10-27`));
  assert.equal(posted.bets[0].legs[0].gameDate, '2026-10-27');
  // The runner's record for the game date: Sexton's line, and Ball not in a final box.
  store.set('trendpicks:box:basketball_nba:2026-10-27', JSON.stringify({ sportKey: 'basketball_nba', gameDate: '2026-10-27', at: NOW + 11 * 3.6e6, legs: {
    '4:points': { value: 12, dnp: false, reason: null, eventId: '401', at: NOW + 11 * 3.6e6 },
    '5:assists': { value: null, dnp: true, reason: 'not in the box score', eventId: '401', at: NOW + 11 * 3.6e6 },
  } }));
  const graded = await runTrendPicksGrading(env, ctx, NOW + 11.5 * 3.6e6);
  assert.equal(graded.graded, 1, 'settled three and a half hours after tip-off, not thirty-six');
  const bet = (await getTrendPicks(env, NOW + 12 * 3.6e6)).history[0].bets[0];
  assert.deepEqual(bet.legs.map((l) => [l.playerName, l.result, l.actual, l.voidReason ?? null]), [['Collin Sexton', 'win', 12, null], ['LaMelo Ball', 'void', null, 'did not play']]);
  assert.equal(bet.result, 'win');
});

test('bestOnBoard never stands a chance row as the best line: a first-basket favorite scores 5 for leading its field, not for being likely', () => {
  const chance = { ...row('fb', { player: 'Victor Wembanyama', books: { fanduel: 150 } }), yesNo: true, noLog: true, prob: 0.33, favoriteProb: 0.33 };
  const best = bestOnBoard([chance, row('b', { rate: 0.9, player: 'LaMelo Ball', books: { fanduel: -115 } })], NOW);
  assert.equal(best.basketball_nba.playerName, 'LaMelo Ball');
  assert.deepEqual(bestOnBoard([chance], NOW), {}, 'a board of chance rows alone has no best line');
});

test('a player is on one bet a day: a second line on the same player does not become a second ticket', () => {
  const q = (rows) => qualifyingRows(rows, '2026-10-27', NOW);
  // 2026-11-12: Aldama over 6.5 points and Aldama over 9.5 points and rebounds went up as two straights; he scored three.
  // Each line alone is a straight (-150 and -180); together on one book they would not be a ticket (the same player).
  let bets = buildBets(q([row('a', { american: -150, statKey: 'points' }), row('b', { american: -180, statKey: 'pointsRebounds', point: 9.5 })]));
  assert.equal(bets.length, 1, 'one player, one bet');
  assert.equal(bets[0].legs[0].group.playerName, 'Collin Sexton');
  // With another player on the board the second bet is that player, not the first one again.
  bets = buildBets(q([row('a', { american: -150, statKey: 'points' }), row('b', { american: -180, statKey: 'pointsRebounds', point: 9.5 }), row('c', { american: -160, player: 'LaMelo Ball', eventId: 'e-2', books: { fanduel: -160 } })]));
  const players = bets.flatMap((b) => b.legs.map((l) => l.group.playerName));
  assert.equal(new Set(players).size, players.length, `each player once across the day's bets: ${players.join(', ')}`);
  assert.ok(players.includes('LaMelo Ball'));
});

test('a day with nothing posted keeps what its last real look found; a late look at an empty board does not write over it', async () => {
  const { env, store } = makeKvStore();
  // One line qualifies but nothing can be built from it (-1100: outside the range a ticket takes).
  const rows = [row('a', { american: -1100 })];
  const deps = { rowsFor: async () => rows, minutes: async () => Array(20).fill(32), context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}' };
  const first = await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba'], style: 'classic' });
  assert.deepEqual([first.posted, first.considered], [0, 1]);
  const key = [...store.keys()].find((k) => k.startsWith('trendpicks:'));
  const seen = JSON.parse(store.get(key));
  assert.deepEqual([seen.considered, seen.final], [1, false]);
  // Ten hours on every game has started: there is nothing to draw from.
  const late = await runTrendPicksDaily(env, ctx, NOW + 10 * 3.6e6, { deps, enabled: ['basketball_nba'], style: 'classic' });
  assert.equal(late.reason, 'nothing left to draw');
  const kept = JSON.parse(store.get(key));
  assert.deepEqual([kept.considered, kept.usable, kept.final, kept.checkedAt, kept.closedAt], [1, seen.usable, false, NOW + 10 * 3.6e6, NOW + 10 * 3.6e6]);
  assert.deepEqual(kept.unused, seen.unused);
});

test('bestOnBoard is today\'s board: a better line on Friday\'s game is not today\'s best, and a league with no game left today has none', () => {
  const friday = NOW + 3 * 864e5;
  const rows = [
    row('today', { rate: 0.9, player: 'LaMelo Ball', books: { fanduel: -115 } }),
    row('fri', { rate: 1, player: 'Collin Sexton', commenceMs: friday, books: { fanduel: -110 } }),
    // Late tonight in the east is still today; one minute past Eastern midnight is tomorrow.
    row('late', { rate: 0.85, player: 'Miles Bridges', commenceMs: Date.parse('2026-10-28T03:30:00Z'), books: { fanduel: -120 } }),
    row('next', { rate: 1, player: 'Brandon Miller', commenceMs: Date.parse('2026-10-28T04:01:00Z'), books: { fanduel: -120 } }),
  ];
  assert.equal(bestOnBoard(rows, NOW).basketball_nba.playerName, 'LaMelo Ball');
  assert.equal(bestOnBoard(rows.filter((r) => r.id !== rows[0].id), NOW).basketball_nba.playerName, 'Miles Bridges', 'tonight\'s late game is today\'s');
  assert.deepEqual(bestOnBoard([rows[1], rows[3]], NOW), {}, 'nothing left today: no line, however good Friday\'s looks');
});

test('a parlay may mix leagues: two perfect lines priced too short to ride alone, one NHL and one NBA at one book, make the day\'s ticket', async () => {
  // 2026-11-25: 51 perfect lines, 49 priced past -450, and the two left (an NHL shots line and an NBA assists line) made no ticket because a parlay stayed in one league.
  const rows = [
    row('leo', { player: 'Ryan Leonard', american: -320, books: { fanatics: -320 }, sportKey: 'icehockey_nhl', statKey: 'sog', point: 1.5, eventId: 'e-nhl' }),
    row('max', { player: 'Tyrese Maxey', american: -330, books: { fanatics: -330 }, statKey: 'assists', point: 3.5, eventId: 'e-nba' }),
    ...['A', 'B', 'C'].map((n) => row(`short${n}`, { player: `Short ${n}`, american: -900, books: { draftkings: -900 }, eventId: `e-s${n}` })),
  ];
  const groups = qualifyingRows(rows, '2026-10-27', NOW);
  const bets = buildBets(groups);
  assert.deepEqual(bets.map((b) => [b.type, b.american, b.legs.map((l) => l.group.playerName).sort()]), [['parlay', -141, ['Ryan Leonard', 'Tyrese Maxey']]]);
  // With a same-league pair at much the same price, the same-league pair is the ticket (at these prices three legs pay past the band).
  const same = buildBets(qualifyingRows([
    row('leo2', { player: 'Ryan Leonard', american: -200, books: { fanatics: -200 }, sportKey: 'icehockey_nhl', eventId: 'e-nhl' }),
    row('emb', { player: 'Joel Embiid', american: -205, books: { fanatics: -205 }, eventId: 'e-nba2' }),
    row('max2', { player: 'Tyrese Maxey', american: -210, books: { fanatics: -210 }, eventId: 'e-nba' }),
  ], '2026-10-27', NOW));
  assert.deepEqual(same[0].legs.map((l) => l.group.playerName).sort(), ['Joel Embiid', 'Tyrese Maxey']);
  // A PrizePicks lineup stays in one league.
  const pp = buildBets(qualifyingRows([
    row('p1', { player: 'Ryan Leonard', american: -137, books: { prizepicks: -137 }, sportKey: 'icehockey_nhl', team: 'WSH', eventId: 'e-nhl' }),
    row('p2', { player: 'Tyrese Maxey', american: -137, books: { prizepicks: -137 }, team: 'PHI', eventId: 'e-nba' }),
  ], '2026-10-27', NOW));
  assert.deepEqual(pp, []);

  // The day itself: the ticket posts, is perfect, and says which leagues it holds.
  const { env, store } = makeKvStore();
  const deps = { rowsFor: async (k) => rows.filter((r) => r.sportKey === k), minutes: async () => Array(20).fill(32), context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}' };
  const r = await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba', 'icehockey_nhl'], style: 'classic' });
  assert.equal(r.posted, 1);
  const rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.deepEqual([rec.rules, rec.considered, rec.usable, rec.wide, rec.bets[0].tier, rec.bets[0].american, rec.bets[0].book], [PICK_RULES, 5, 2, false, 'perfect', -141, 'Fanatics']);
  assert.deepEqual([...rec.bets[0].leagues].sort(), ['NBA', 'NHL']);
});

test('the wider look: with no perfect ticket, strong lines (90% of the last 20 and the last 10, at a price the rate beats) are researched and make one ticket, marked strong', async () => {
  // What qualifies as strong.
  const strongOf = (rows) => qualifyingRows(rows, '2026-10-27', NOW, { strong: true }).map((g) => g.best.id);
  assert.deepEqual(strongOf([
    row('ok', { rate: 0.9, american: -300 }),
    row('cold', { rate: 0.9, american: -300, player: 'Cold Lately', l10: period(0.8, 10) }),
    row('low', { rate: 0.85, american: -300, player: 'Not Enough' }),
    row('few', { rate: 0.9, games: 9, american: -300, player: 'Few Games' }),
    row('opp', { rate: 0.9, american: -300, player: 'Bad Matchup', h2h: period(0.5, 2) }),
    row('once', { rate: 0.9, american: -300, player: 'One Meeting', h2h: period(0, 1) }),
    row('short', { rate: 0.9, american: -450, player: 'Too Short' }),
    row('deep', { rate: 0.9, american: -600, player: 'Out Of Range' }),
    row('out', { rate: 0.9, american: -300, player: 'Listed Out' }),
  ].map((r) => (r.id === 'out' ? { ...r, injury: { level: 'out' } } : r))).sort(), ['ok', 'once'], 'a miss in the last ten, under 90%, under ten games, beaten by this opponent twice, a price the rate barely beats, a price no ticket can use and a player listed out are all left out; one meeting is not a pattern');
  assert.ok(strongEdge({ hits: 18, games: 20 }, -450) < PICK_STRONG_EDGE && strongEdge({ hits: 18, games: 20 }, -300) > PICK_STRONG_EDGE);

  // When it opens: ten in the morning Eastern, or three hours before the first game.
  const at = (iso) => Date.parse(iso);
  const game = (iso) => [{ commenceMs: at(iso) }];
  assert.equal(wideLookOpen(game('2026-10-27T23:00:00Z'), '2026-10-27', at('2026-10-27T05:07:00Z')), false, '1:07 in the morning, games at seven in the evening');
  assert.equal(wideLookOpen(game('2026-10-27T23:00:00Z'), '2026-10-27', at('2026-10-27T14:00:00Z')), true, 'ten in the morning');
  assert.equal(wideLookOpen(game('2026-10-27T13:30:00Z'), '2026-10-27', at('2026-10-27T11:00:00Z')), true, 'seven in the morning with a 9:30 game');

  // The day: every perfect line is priced out; the strong ones make a ticket.
  const rows = [
    ...['A', 'B'].map((n) => row(`short${n}`, { player: `Short ${n}`, american: -900, books: { draftkings: -900 }, eventId: `e-s${n}` })),
    row('s1', { rate: 0.9, player: 'Strong One', american: -260, books: { draftkings: -260 }, eventId: 'e-1' }),
    row('s2', { rate: 0.95, player: 'Strong Two', american: -240, books: { draftkings: -240 }, eventId: 'e-2' }),
    row('s3', { rate: 0.9, player: 'Strong Three', american: -250, books: { draftkings: -250 }, eventId: 'e-3' }),
    row('s4', { rate: 0.9, player: 'Sat Down', american: -230, books: { draftkings: -230 }, eventId: 'e-4' }),
  ];
  const researched = [];
  const deps = { rowsFor: async () => rows, context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}',
    minutes: async (r) => { researched.push(r.playerName); return r.playerName === 'Sat Down' ? [10, 12, 11, ...Array(17).fill(30)] : Array(20).fill(32); } };
  // Overnight the wider look is shut: nothing posts, and the record says it has not looked wider yet.
  const night = makeKvStore();
  const early = Date.parse('2026-10-27T05:07:00Z');
  assert.equal((await runTrendPicksDaily(night.env, ctx, early, { deps, enabled: ['basketball_nba'], style: 'classic' })).posted, 0);
  const nrec = JSON.parse(night.store.get('trendpicks:2026-10-27'));
  assert.deepEqual([nrec.considered, nrec.usable, nrec.wide, nrec.strong, nrec.final], [2, 0, false, null, false]);
  assert.deepEqual(researched, [], 'and no research call is spent');
  // At eleven it is open.
  const { env, store } = makeKvStore();
  const r = await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba'], style: 'classic' });
  assert.equal(r.posted, 1, 'one ticket from the wider look, never two');
  const rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.deepEqual([rec.wide, rec.strong, rec.final, rec.bets.length], [true, 4, true, 1]);
  const bet = rec.bets[0];
  assert.deepEqual([bet.tier, bet.type, bet.book, bet.units], ['strong', 'parlay', 'DraftKings', TICKET_UNITS]);
  assert.ok(bet.american >= -150 && bet.american <= 150);
  assert.ok(!bet.legs.some((l) => l.playerName === 'Sat Down'), 'a strong line is researched like any other: minutes down keeps it off');
  assert.deepEqual(rec.passed.map((p) => p.selection), ['Sat Down Over 9.5 Pts']);
  assert.ok(bet.legs.every((l) => l.periods.l20.rate >= 0.9));
  assert.deepEqual(rec.unused.map((u) => u.reason), ['one ticket from the wider look']);

  // Nothing strong either: no ticket, and the record says the wider look ran and found none.
  const bare = makeKvStore();
  await runTrendPicksDaily(bare.env, ctx, NOW, { deps: { ...deps, rowsFor: async () => rows.slice(0, 2) }, enabled: ['basketball_nba'], style: 'classic' });
  const brec = JSON.parse(bare.store.get('trendpicks:2026-10-27'));
  assert.deepEqual([brec.wide, brec.strong, brec.bets.length, brec.final], [true, 0, 0, false]);
});

test('the board is checked: a line with a reason to stay off is never the league\'s line, a clean one is preferred to one with something to weigh, and what was passed over is kept', async () => {
  // 2026-11-25: the suggestion was Kevin Durant Over 2.5 Ast, and its own card said "Likely a trap: Marcus Smart is back".
  const back = (name) => ({ key: `back:${name}`, tone: 'bad', title: `${name} is back`, text: 'He missed 3 of the team\'s 7 games before the last one.' });
  const blow = { key: 'blowout', tone: 'warn', title: 'Blowout risk', text: 'ESPN projects an 80% favourite.' };
  const lineupOf = (map) => async (r) => map[r.playerName] ?? [];
  // Best first by score: Durant (20 of 20), Weigh (19), Clean (18).
  const rows = [
    row('kd', { player: 'Kevin Durant', rate: 1, american: -260 }),
    row('kd2', { player: 'Kevin Durant', rate: 1, american: -200, point: 10.5 }),
    row('w', { player: 'Weigh Me', rate: 0.95, american: -350, eventId: 'e-2' }),
    row('c', { player: 'Clean Line', rate: 0.9, american: -300, eventId: 'e-3' }),
  ];
  const { env } = makeKvStore();
  const opts = (lineup) => ({ enabled: ['basketball_nba'], deps: { lineup, injuriesReport: async () => ({ players: {} }), roles: async () => null } });
  assert.equal(bestOnBoard(rows, NOW, ['basketball_nba']).basketball_nba.playerName, 'Kevin Durant', 'unchecked, Durant leads the league');

  const asked = [];
  const a = await vettedBoard(rows, NOW, env, ctx, opts(async (r) => { asked.push(r.id); return ({ 'Kevin Durant': [back('Marcus Smart')], 'Weigh Me': [blow] })[r.playerName] ?? []; }));
  assert.equal(a.board.basketball_nba.playerName, 'Clean Line', 'the flagged line is passed over, and the clean line is taken ahead of the one with a blowout to weigh');
  assert.deepEqual(a.board.basketball_nba.check, { verdict: 'fair', label: 'Nothing against it', weigh: [] });
  assert.deepEqual(a.skipped, [{ sportKey: 'basketball_nba', selection: rows[1].selection, flag: 'Marcus Smart is back' }].map((x) => ({ ...x, selection: a.skipped[0].selection })));
  assert.match(a.skipped[0].selection, /^Kevin Durant Over/);
  assert.equal(asked.filter((id) => id.startsWith('kd')).length, 1, 'one check a player and stat: his other number is not checked again, nor put up');

  // Nothing clean: the best line with no reason to stay off, and it says what there is to weigh.
  const b = await vettedBoard(rows.slice(0, 3), NOW, env, ctx, opts(lineupOf({ 'Kevin Durant': [back('Marcus Smart')], 'Weigh Me': [blow] })));
  assert.equal(b.board.basketball_nba.playerName, 'Weigh Me');
  assert.deepEqual([b.board.basketball_nba.check.verdict, b.board.basketball_nba.check.weigh], ['careful', ['Blowout risk']]);

  // Every line flagged: the league has no line on the board.
  const c = await vettedBoard(rows, NOW, env, ctx, opts(async (r) => [back(`Someone on ${r.playerName}'s team`)]));
  assert.deepEqual(c.board, {});
  assert.equal(c.skipped.length, 3);
  assert.ok(BOARD_CHECKS >= 3);

  // A line the row itself flags (most of the record was for another team) is passed over without a lineup read saying so.
  const traded = { ...row('t', { player: 'New Team', rate: 1, american: -200 }), team: 'CHA', series: Array.from({ length: 20 }, (_, i) => ({ value: 14, date: NOW - (i + 1) * 2 * 86400e3, opponent: i === 4 ? 'CHA' : 'ORL' })) };
  const d = await vettedBoard([traded, rows[3]], NOW, env, ctx, opts(async () => []));
  assert.equal(d.board.basketball_nba.playerName, 'Clean Line');
  assert.equal(d.skipped[0].flag, 'Changed teams');
});

test('the same traps keep a line off a tracked ticket: a teammate back, or a record made on another team, passes it with the reason', async () => {
  const { env } = makeKvStore();
  const base = { minutes: async () => Array(20).fill(32), context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}' };
  const flag = { key: 'back:Marcus Smart', tone: 'bad', title: 'Marcus Smart is back', text: 'He missed 3 of the team\'s 7 games before the last one and averages 2.4 ast.' };
  const r = await researchPick(row('kd', { player: 'Kevin Durant' }), env, ctx, { now: NOW, deps: { ...base, lineup: async () => [flag] } });
  assert.equal(r.verdict, 'pass');
  assert.match(r.flags.join(' | '), /pass: Marcus Smart is back: He missed 3/);
  // An under is not hurt by a teammate coming back: that flag is not a reason to stay off it.
  const under = await researchPick(row('kd', { player: 'Kevin Durant', side: 'under' }), env, ctx, { now: NOW, deps: { ...base, lineup: async () => [{ ...flag, tone: 'info' }] } });
  assert.equal(under.verdict, 'post');
  // Nothing flagged: it posts as before.
  assert.equal((await researchPick(row('kd', { player: 'Kevin Durant' }), env, ctx, { now: NOW, deps: { ...base, lineup: async () => [] } })).verdict, 'post');

  // The day's record carries the checked board and what it passed over.
  const day = makeKvStore();
  const rows = [row('x', { player: 'Flagged Star', rate: 0.8, american: -150 }), row('y', { player: 'Clean Line', rate: 0.8, american: -160, eventId: 'e-2' })];
  await runTrendPicksDaily(day.env, ctx, NOW, { deps: { ...base, rowsFor: async () => rows, lineup: async (r) => (r.playerName === 'Flagged Star' ? [flag] : []), injuriesReport: async () => ({ players: {} }), roles: async () => null }, enabled: ['basketball_nba'], style: 'classic' });
  const rec = JSON.parse(day.store.get('trendpicks:2026-10-27'));
  assert.equal(rec.showcase.basketball_nba.playerName, 'Clean Line');
  assert.equal(rec.showcase.basketball_nba.check.verdict, 'fair');
  assert.deepEqual(rec.boardSkipped.map((x) => [x.selection, x.flag]), [['Flagged Star Over 9.5 Pts', 'Marcus Smart is back']]);
});


// --- the reference profile: current form, the +100 to +110 band, the risk checks ---

/** A row whose last 20 run over two seasons: `now` games this season, all landed, and `before` games before it with `beforeHits` landed. */
function formRow(id, { now = 10, before = 10, beforeHits = 7, low = 61, point = 49.5, american = -350, player = 'Bijan Robinson', statKey = 'rushYds', sportKey = 'americanfootball_nfl', team = 'ATL', home = 'Kansas City Chiefs', away = 'Atlanta Falcons', lastGame = NOW - 6 * 864e5, h2h = period(null, 0), books, eventId = `e-${id}` } = {}) {
  const games = now + before; const hits = now + beforeHits;
  const series = [
    ...Array.from({ length: now }, (_, i) => ({ value: i === 3 ? low : low + 30, hit: true, date: lastGame - i * 7 * 864e5, season: 2026 })),
    ...Array.from({ length: before }, (_, i) => ({ value: i < beforeHits ? 70 : 20, hit: i < beforeHits, date: lastGame - (now + 30 + i) * 7 * 864e5, season: 2025 })),
  ];
  const base = row(id, { rate: hits / games, games, h2h, american, player, point, statKey, sportKey, team, books: books ?? { draftkings: american }, eventId, l10: period(1, 10) });
  return { ...base, home, away, opponent: 'KC', selection: `${player} Over ${point} ${statKey}`, seasons: [2026, 2025], periods: { ...base.periods, l20: { ...period(hits / games, games), hits }, s2026: period(1, now), s2025: { rate: beforeHits / before, hits: beforeHits, games: before, avg: 50, median: 50 } }, series };
}

test('current form qualifies a line: every game this season, most of the last 20, the worst game clear of the number, a price the record beats', () => {
  // The owner's two examples: 17 of 20 and 10 of 10 this season, lowest 61 against 50; 13 of 20 and 11 of 11.
  const bijan = formRow('bijan');
  const f = currentForm(bijan, NOW);
  assert.deepEqual([f.year, f.hits, f.games, f.rate, f.low, f.cushion], [2026, 10, 10, 1, 61, 0.23]);
  const wing = formRow('wing', { now: 11, before: 9, beforeHits: 2, low: 1, point: 0.5, american: -250, player: 'Samuele Birindelli', statKey: 'shots', sportKey: 'soccer_italy_serie_a', team: 'MON' });
  assert.deepEqual([wing.periods.l20.hits, currentForm(wing, NOW).games, currentForm(wing, NOW).cushion], [13, 11, 0.5]);
  // The games before this season count for half: 13 of 20 is short of a -250 price as it stands, and clear of it weighed by the season.
  assert.ok(strongEdge(wing.periods.l20, -250) < 0 && formEdge(wing.periods.l20, currentForm(wing, NOW), -250) >= PICK_FORM_EDGE);
  const q = qualifyingRows([bijan, wing, row('perfect', { player: 'Collin Sexton', american: -300 })], '2026-10-27', NOW);
  assert.deepEqual(q.map((g) => [g.playerName, g.tier]), [['Collin Sexton', 'perfect'], ['Samuele Birindelli', 'form'], ['Bijan Robinson', 'form']], 'the perfect line leads, then the form line with the most floor');
  assert.deepEqual([q[2].best.tier, q[2].best.form.low], ['form', 61]);
  // What does not pass.
  const no = (over) => currentForm(formRow('x', over), NOW);
  assert.equal(no({ now: PICK_FORM_MIN_GAMES - 1, before: 13, beforeHits: 13 - 1 }), null, 'too few games this season');
  assert.equal(no({ now: 8, before: 12, beforeHits: 4 }), null, 'under 65% of the last 20');
  assert.equal(no({ lastGame: NOW - 60 * 864e5 }), null, 'not playing now: the season on file ended two months ago');
  assert.equal(no({ h2h: period(0.5, 2) }), null, 'this opponent has stopped him');
  const missed = formRow('m'); missed.periods.s2026 = { ...period(0.9, 10), hits: 9 };
  assert.equal(currentForm(missed, NOW), null, 'one miss this season');
  assert.equal(currentForm({ ...formRow('o'), injury: { level: 'out' } }, NOW), null);
  // A price past what the record carries is no leg: -450 is the longest a leg goes, and 9 of 20 before this season does not beat -420.
  assert.equal(qualifyingRows([formRow('dear', { now: 8, before: 12, beforeHits: 5, american: -420 })], '2026-10-27', NOW).length, 0);
});

test('a ticket is aimed at even money to +110, two legs before three', () => {
  assert.deepEqual(PARLAY_BAND, [100, 110]);
  const q = (rows) => qualifyingRows(rows, '2026-10-27', NOW);
  // -260 with -280 pays -113 and -260 with -240 pays +96; -240 with -220 pays +106: inside the band, so it is the ticket.
  const bets = buildBets(q([
    row('a', { american: -260, player: 'One', books: { draftkings: -260 }, eventId: 'e-1' }),
    row('b', { american: -240, player: 'Two', books: { draftkings: -240 }, eventId: 'e-2' }),
    row('c', { american: -220, player: 'Three', books: { draftkings: -220 }, eventId: 'e-3' }),
    row('d', { american: -280, player: 'Four', books: { draftkings: -280 }, eventId: 'e-4' }),
  ]), { maxBets: 1 });
  assert.deepEqual([bets[0].legs.map((l) => l.group.playerName).sort(), bets[0].american], [['Three', 'Two'], 106]);
  // Three short legs land in the band; two of them alone pay -159, outside the ticket's range, so three is what fits.
  const three = buildBets(q(['One', 'Two', 'Three'].map((p, i) => row(`s${i}`, { american: -420, player: p, books: { draftkings: -420 }, eventId: `e-s${i}` }))), { maxBets: 1 });
  assert.equal(three[0].legs.length, 3);
});

test('the risk checks: away to a heavy favourite on a stat that needs volume is a pass, a lesser one a note; a stingy defence is said', async () => {
  const shots = { sportKey: 'soccer_italy_serie_a', statKey: 'shots', side: 'over' };
  assert.deepEqual(scriptRisk(shots, { theirs: 0.811, away: true }).level, 'pass', 'the owner\'s example: away at an 81% home favourite');
  assert.match(scriptRisk(shots, { theirs: 0.811, away: true }).text, /^away to an 81% favourite: a side pinned back/);
  assert.equal(scriptRisk(shots, { theirs: 0.65, away: true }).level, 'note');
  assert.equal(scriptRisk(shots, { theirs: 0.65, away: false }).level, 'note', 'at home against a strong side still loses the ball');
  assert.equal(scriptRisk(shots, { theirs: 0.811, away: false }).level, 'note', 'a pass only on the road');
  assert.equal(scriptRisk(shots, { theirs: 0.45, away: true }), null);
  assert.equal(scriptRisk({ ...shots, side: 'under' }, { theirs: 0.9, away: true }), null, 'an under is not hurt by it');
  assert.equal(scriptRisk({ ...shots, statKey: 'saves' }, { theirs: 0.9, away: true }), null);
  const rush = { sportKey: 'americanfootball_nfl', statKey: 'rushYds', side: 'over' };
  assert.equal(scriptRisk(rush, { theirs: SCRIPT_PASS.americanfootball_nfl, away: true }).level, 'pass');
  assert.equal(scriptRisk(rush, { theirs: 0.66, away: true }).level, 'note');
  assert.equal(scriptRisk(rush, { theirs: 0.66, away: false }), null, 'a home underdog keeps running');
  assert.equal(scriptRisk({ ...rush, statKey: 'recYds' }, { theirs: 0.8, away: true }), null, 'a team that trails throws');
  assert.equal(scriptRisk(rush, { theirs: null, away: true }), null);
  assert.equal(allowedLastFive([{ result: 'W', score: '27-13' }, { result: 'L', score: '17-20' }, { result: 'W', score: '16-24' }, { result: 'W', score: '31-10' }]), 14.8);
  assert.equal(allowedLastFive([{ result: 'W', score: '27-13' }]), null);

  // In the research: an NFL back on the road against a 78% favourite is passed; at 66% it posts with the warning and the defence said.
  // The line as the day's draw hands it to the research: with the form it qualified on.
  const back = qualifyingRows([formRow('bijan')], '2026-10-27', NOW)[0].best;
  const side = (name, lastFive = []) => ({ name, injuries: [], lastFive });
  const stingy = [{ result: 'W', score: '27-13' }, { result: 'W', score: '20-16' }, { result: 'L', score: '17-20' }, { result: 'W', score: '24-10' }];
  const prompts = [];
  const deps = (home, awayPct) => ({ minutes: async () => [], lineup: async () => [], model: async (p) => { prompts.push(p); return '{"verdict":"post","reason":"ok","note":"none"}'; },
    context: async () => ({ home: side('Kansas City Chiefs', stingy), away: { ...side('Atlanta Falcons'), injuries: [{ name: 'Jake Matthews', status: 'Out' }] }, projection: { home, away: awayPct } }) });
  const steep = await researchPick(back, {}, ctx, { now: NOW, deps: deps(78, 22) });
  assert.equal(steep.verdict, 'pass');
  assert.ok(steep.flags.some((f) => /^pass: away to a 78% favourite: a team playing from behind stops running the ball/.test(f)));
  const close = await researchPick(back, {}, ctx, { now: NOW, deps: deps(66, 34) });
  assert.equal(close.verdict, 'post');
  assert.match(close.note, /Away to a 66% favourite/);
  assert.match(close.note, /Kansas City Chiefs have allowed 14\.8 points a game over their last five/);
  const asked = prompts.at(-1);
  assert.match(asked, /This season: landed 10 of 10; his fewest in a game 61\. The line qualified on this season/);
  assert.match(asked, /He is away; the opponent is given 66% to win/);
  assert.match(asked, /Kansas City Chiefs: record unknown, last five W 27-13, W 20-16, L 17-20, W 24-10\./, 'the results in words, not as objects');
  assert.match(asked, /Out or doubtful for his own team: Jake Matthews \(Out\)/);
  assert.match(asked, /a running back's offensive linemen/);
  assert.match(asked, /a heavy home favourite does to an away side's attackers/);
});

test('soccer has no projection, so the books\' moneyline with the cut out is read once for the league and kept', async () => {
  const { env, store } = makeKvStore();
  env.ODDS_API_KEY = 'k';
  const calls = [];
  const fetcher = async (url) => { calls.push(url); return { ok: true, json: async () => [{ id: 'e-roma', home_team: 'AS Roma', away_team: 'Monza', bookmakers: [{ markets: [{ key: 'h2h', outcomes: [{ name: 'AS Roma', price: -450 }, { name: 'Monza', price: 1200 }, { name: 'Draw', price: 550 }] }] }] }] }; };
  const wing = { ...formRow('wing', { now: 11, before: 9, beforeHits: 2, low: 1, point: 0.5, american: -250, player: 'Samuele Birindelli', statKey: 'shots', sportKey: 'soccer_italy_serie_a', team: 'MON', eventId: 'e-roma' }), home: 'AS Roma', away: 'Monza' };
  const p = await matchWinProb(env, wing, { now: NOW, fetcher });
  assert.ok(p.home > 0.75 && p.home < 0.82 && Math.abs(p.home + p.away + p.draw - 1) < 0.01);
  assert.match(calls[0], /\/sports\/soccer_italy_serie_a\/odds\?apiKey=k&regions=us&markets=h2h/);
  await matchWinProb(env, wing, { now: NOW + 3600e3, fetcher });
  assert.equal(calls.length, 1, 'kept: one call, one credit');
  await matchWinProb(env, wing, { now: NOW + 9 * 3600e3, fetcher });
  assert.equal(calls.length, 2, 'read again after eight hours');
  assert.equal(await matchWinProb(env, { ...wing, eventId: 'other' }, { now: NOW, fetcher }), null);
  assert.ok(!JSON.stringify([...store.values()]).includes('apiKey'), 'the key is not kept');
  // In the research the wing-back away at the heavy favourite is a pass, with no model call spent.
  let modelCalls = 0;
  const r = await researchPick(wing, env, ctx, { now: NOW, deps: { minutes: async () => [], lineup: async () => [], context: async () => null, injuries: async () => [], winProb: async () => p, model: async () => { modelCalls += 1; return '{"verdict":"post","reason":"ok","note":"none"}'; } } });
  assert.equal(r.verdict, 'pass');
  assert.ok(r.flags.some((f) => /^pass: away to an? \d+% favourite: a side pinned back gets few touches/.test(f)));
  assert.equal(modelCalls, 0);
});

test('a ticket made with a form leg is marked form, and its leg keeps the season\'s record', async () => {
  const rows = [formRow('bijan', { american: -240, books: { draftkings: -240 } }), row('perfect', { player: 'Collin Sexton', american: -230, books: { draftkings: -230 }, eventId: 'e-p' })];
  const deps = { rowsFor: async (k) => rows.filter((r) => r.sportKey === k), context: async () => null, lineup: async () => [], injuries: async () => [], model: async () => '{"verdict":"post","reason":"ok","note":"none"}', minutes: async () => Array(20).fill(32) };
  const { env, store } = makeKvStore();
  const out = await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba', 'americanfootball_nfl'], style: 'classic' });
  assert.equal(out.posted, 1);
  const rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  const bet = rec.bets[0];
  assert.deepEqual([bet.tier, bet.type, bet.legs.length, rec.wide], ['form', 'parlay', 2, false], 'in the day\'s first look, not the wider one');
  assert.ok(bet.american >= 100 && bet.american <= 110, String(bet.american));
  const leg = bet.legs.find((l) => l.playerName === 'Bijan Robinson');
  assert.deepEqual([leg.tier, leg.form.hits, leg.form.games, leg.form.low], ['form', 10, 10, 61]);
  assert.equal(bet.legs.find((l) => l.playerName === 'Collin Sexton').tier, 'perfect');
});

test('the matchup read is told the game and both teams by name, so it goes by them and not by an abbreviation or an old club', async () => {
  const seen = [];
  const model = async (prompt) => { seen.push(prompt); return '{"verdict":"post","reason":"ok","note":"none"}'; };
  const steady = Array(20).fill(32);
  await researchPick(row('a'), {}, ctx, { now: NOW, deps: { minutes: async () => steady, context: async () => null, model } });
  await researchPick(row('z', { player: 'Paolo Banchero', team: 'ORL' }), {}, ctx, { now: NOW, deps: { minutes: async () => steady, context: async () => null, model } });
  assert.equal(seen.length, 2);
  assert.ok(seen[0].includes('Game: Orlando Magic at Charlotte Hornets (NBA).'), seen[0].slice(0, 400));
  assert.ok(seen[0].includes('Collin Sexton plays for Charlotte Hornets; the opponent is Orlando Magic.'));
  assert.ok(seen[0].includes('Against Orlando Magic: landed 3 of 3.'), 'the head to head names the opponent in full, not "ORL"');
  assert.ok(seen[1].includes('Paolo Banchero plays for Orlando Magic; the opponent is Charlotte Hornets.'));
  assert.ok(seen[1].includes('Against Charlotte Hornets: landed 3 of 3.'));
  assert.ok(seen.every((p) => p.includes('The teams are the ones the facts name') && p.includes('name no other team')));
  assert.ok(!seen.some((p) => /undefined|null/.test(p.split('Checklist')[0])), 'no blank left in the facts');
});

/* ---------- the matchup edge (2026-12-01) ---------- */

// A line under the season average that has landed lately: 16 of 20, 8 of the last 10, 4 of the last 5, twelve games this season at 12 a game against a number of 9.5.
function edgeRow(id, over = {}) {
  const r = row(id, { rate: 0.8, l10: period(0.8, 10), h2h: period(null, 0), american: -150, ...over });
  r.periods.l5 = over.l5 ?? period(0.8, 5);
  r.periods.s2026 = { ...period(0.8, 12), avg: over.avg ?? 12 };
  return r;
}
const SOFT = { key: 'matchup:defence', tone: 'info', title: 'Soft matchup: ORL against guards', text: "ORL give opposing guards 112% of their usual pts, the 2nd softest in the league (40 player games). That is in the over's favour." };
const TOUGH = { key: 'matchup:paint', tone: 'warn', title: 'Tough matchup at the basket', text: 'ORL allow the fewest paint points in the league. Weigh it before the over.' };

test('the edge test: the season average clear of the number, the recent games landed, a price the record beats; the NBA and NFL only', () => {
  const day = '2026-10-27';
  const groups = qualifyingRows([edgeRow('a')], day, NOW, { edge: true });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].tier, 'edge');
  assert.deepEqual(groups[0].best.edge, { year: 2026, avg: 12, need: 10, spare: 2, room: 0.2, games: 12 });
  assert.deepEqual(edgeRoom(edgeRow('a', { point: 3.5, avg: 4.2 })), { year: 2026, avg: 4.2, need: 4, spare: 0.2, room: 0.05, games: 12 }, 'a 4+ line at 4.2 a game is just inside');
  assert.equal(edgeRoom(edgeRow('a', { point: 11.5 })), null, 'the average has to clear the number, not sit on it');
  assert.equal(edgeRoom(edgeRow('a', { l5: period(0.4, 5) })), null, 'two of the last five is not form');
  assert.equal(edgeRoom(edgeRow('a', { rate: 0.6 })), null);
  assert.equal(edgeRoom(edgeRow('a', { h2h: period(0.5, 4) })), null, 'this opponent has been a problem');
  assert.equal(edgeRoom(edgeRow('a', { sportKey: 'icehockey_nhl' })), null, 'no matchup record is kept for the NHL');
  assert.equal(edgeRoom(edgeRow('a', { side: 'under', point: 14.5 })), null, 'overs only');
  assert.equal(edgeRoom(edgeRow('a', { statKey: 'steals' })), null, 'a stat no defence is read against');
  assert.ok(edgeRoom(edgeRow('a', { statKey: 'ra' })));
  assert.equal(qualifyingRows([edgeRow('a', { american: -400 })], day, NOW, { edge: true }).length, 0, 'no ticket can use -400');
  assert.equal(qualifyingRows([edgeRow('a', { rate: 0.7, american: -210 })], day, NOW, { edge: true }).length, 0, '14 of 20 does not beat -210');
  assert.equal(qualifyingRows([edgeRow('a', { american: -210 })], day, NOW, { edge: true }).length, 1, '16 of 20 does');
  assert.equal(qualifyingRows([edgeRow('a', { books: { prizepicks: -119 } })], day, NOW, { edge: true }).length, 0, 'PrizePicks takes no single pick');
  // Two numbers for one player and stat: the safest one a straight can use is the line, not the best paying.
  const two = qualifyingRows([edgeRow('hi', { point: 10.5, american: 100 }), edgeRow('lo', { point: 8.5, american: -170 })], day, NOW, { edge: true });
  assert.deepEqual([two.length, two[0].lines.length, two[0].best.id], [1, 1, 'lo']);
  // The other tests do not see an edge line, and the edge test does not see theirs unless it passes its own.
  assert.equal(qualifyingRows([edgeRow('a')], day, NOW).length, 0);
});

test('the case: the average and the run are the ground, and a soft matchup, a teammate out with the games to show for it, or a clean record against the opponent is the edge', () => {
  const [g] = qualifyingRows([edgeRow('a', { h2h: period(1, 3) })], '2026-10-27', NOW, { edge: true });
  const out = (without, withoutAvg) => ({ key: 'out:LaMelo Ball', tone: 'info', title: 'LaMelo Ball is out', name: 'LaMelo Ball', without, withoutAvg, text: 'Listed out.' });
  const full = edgeCase(g.best, [SOFT, out(3, 21.3)], { top: 58 });
  assert.equal(full.edges, 3); assert.equal(full.tough, false);
  assert.deepEqual(full.reasons.map((r) => r.key), ['room', 'form', 'matchup', 'role', 'h2h', 'minutes']);
  assert.deepEqual(full.reasons.map((r) => r.text), [
    'Averages 12 pts this season and the number asks for 10: 2 to spare.',
    'Landed in 8 of the last 10 and 4 of the last 5.',
    SOFT.text,
    'LaMelo Ball is out. In 3 recent games without LaMelo Ball: 21.3 pts a game.',
    'Landed in all 3 against ORL, 12 a game.',
    'ESPN gives the favourite 58%: a game expected to stay close, so a full night of minutes.',
  ]);
  const [bare] = qualifyingRows([edgeRow('a')], '2026-10-27', NOW, { edge: true });
  assert.equal(edgeCase(bare.best, []).edges, 0, 'a hit rate and no more');
  assert.equal(edgeCase(bare.best, [out(1, 30)]).edges, 0, 'one game without him is not a record');
  assert.equal(edgeCase(bare.best, [out(4, 8)]).edges, 0, 'the games without him did not clear the number');
  assert.equal(edgeCase(bare.best, [out(10, 14)]).edges, 0, 'out for all of the last ten: the average already has it');
  assert.equal(edgeCase(bare.best, [out(5, 14)]).edges, 1);
  assert.equal(edgeCase(bare.best, [], { top: 69 }).reasons.some((r) => r.key === 'minutes'), false, 'a 69% favourite is not a close game');
  assert.equal(edgeCase(bare.best, [TOUGH, SOFT]).tough, true);
  assert.equal(edgeCase(bare.best, [], { top: 76 }).reasons.some((r) => r.key === 'minutes'), false, 'a lopsided game is no reason');
});

test('the edge ticket: the top line straight inside -180 to +120, else two heavier lines paired at one book inside -180 to +100, else none', () => {
  const groupsOf = (rows) => qualifyingRows(rows, '2026-10-27', NOW, { edge: true });
  const straight = buildEdgeBet(groupsOf([edgeRow('a', { books: { draftkings: -150, fanduel: -140 } }), edgeRow('b', { player: 'LaMelo Ball', american: -120, eventId: 'e-2', l10: period(0.7, 10) })]));
  assert.deepEqual([straight.type, straight.tier, straight.american, straight.legs[0].bookId, straight.legs[0].group.playerName], ['straight', 'edge', -140, 'fanduel', 'Collin Sexton'], 'the best of the books that price it in range');
  // Both too heavy for a straight (and landed often enough to beat their price): paired at the book that has both.
  const heavy = (id, o) => edgeRow(id, { rate: 0.95, l10: period(1, 10), l5: period(1, 5), ...o });
  const pair = buildEdgeBet(groupsOf([heavy('a', { books: { draftkings: -300, fanduel: -320 } }), heavy('b', { player: 'LaMelo Ball', books: { draftkings: -280 }, eventId: 'e-2' })]));
  assert.deepEqual([pair.type, pair.tier, pair.american, pair.legs.map((l) => l.bookId)], ['parlay', 'edge', -124, ['draftkings', 'draftkings']]);
  assert.equal(buildEdgeBet(groupsOf([heavy('a', { american: -300 })])), null, 'one heavy line and nothing to pair it with');
  assert.equal(buildEdgeBet(groupsOf([heavy('a', { american: -300 }), heavy('b', { american: -280, statKey: 'rebounds' })])), null, 'never the same player twice');
  assert.equal(buildEdgeBet([]), null);
});

test('the day: an edge ticket stands beside the others, its own, with its reasons on the leg; with nothing behind a line tonight there is none', async () => {
  const { env, store } = makeKvStore();
  const rows = [row('p', { player: 'Brandon Miller', american: -110, eventId: 'e-9' }), edgeRow('a'), edgeRow('b', { player: 'LaMelo Ball', american: -125, eventId: 'e-2' })];
  const researched = [];
  const deps = {
    rowsFor: async () => rows,
    minutes: async (r) => { researched.push(r.playerName); return Array(20).fill(32); },
    context: async () => ({ projection: { home: 61, away: 39 }, home: { name: 'Charlotte Hornets', injuries: [] }, away: { name: 'Orlando Magic', injuries: [] } }),
    model: async () => '{"verdict":"post","reason":"ok","note":"none"}',
    lineup: async (r) => (r.playerName === 'Collin Sexton' ? [SOFT] : []),
  };
  const r = await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba'], style: 'classic' });
  assert.equal(r.posted, 2);
  const rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.deepEqual(rec.bets.map((b) => [b.id, b.tier, b.type, b.legs[0].playerName, b.american]), [['2026-10-27:1', 'perfect', 'straight', 'Brandon Miller', -110], ['2026-10-27:2', 'edge', 'straight', 'Collin Sexton', -150]]);
  const leg = rec.bets[1].legs[0];
  assert.equal(leg.tier, 'edge'); assert.equal(leg.edge.need, 10);
  assert.deepEqual(leg.case, ['Averages 12 pts this season and the number asks for 10: 2 to spare.', 'Landed in 8 of the last 10 and 4 of the last 5.', SOFT.text, 'ESPN gives the favourite 61%: a game expected to stay close, so a full night of minutes.']);
  assert.deepEqual([rec.edge.considered, rec.edge.withEdge, rec.edge.researched, rec.edge.posted, rec.edge.tries], [2, 1, 1, true, 1]);
  assert.ok(!researched.includes('LaMelo Ball'), 'a line with nothing behind it tonight costs no research call');
  // The model is told what the line stands on.
  let prompt = '';
  const again = makeKvStore();
  await runTrendPicksDaily(again.env, ctx, NOW, { deps: { ...deps, model: async (p) => { if (/Collin Sexton/.test(p)) prompt = p; return '{"verdict":"post","reason":"ok","note":"none"}'; } }, enabled: ['basketball_nba'], style: 'classic' });
  assert.match(prompt, /This season: averages 12 over 12 games; the number asks for 10\. The line qualified on that average/);
  assert.match(prompt, /Matchup: ORL give opposing guards 112%/);
  // Nothing behind any line: no edge ticket, and the day is as it was.
  const none = makeKvStore();
  await runTrendPicksDaily(none.env, ctx, NOW, { deps: { ...deps, lineup: async () => [] }, enabled: ['basketball_nba'], style: 'classic' });
  const plain = JSON.parse(none.store.get('trendpicks:2026-10-27'));
  assert.deepEqual(plain.bets.map((b) => b.tier), ['perfect']);
  assert.deepEqual([plain.edge.withEdge, plain.edge.posted], [0, false]);
  // A bench role, or minutes just cut, is no edge line; neither is one with a teammate back. None costs a research call.
  for (const [what, over] of [['bench', { edgeMinutes: async () => Array(12).fill(19) }], ['cut', { edgeMinutes: async () => [20, 21, 19, ...Array(9).fill(33)] }], ['back', { lineup: async () => [SOFT, { key: 'back:Miles Bridges', tone: 'bad', title: 'Miles Bridges is back', text: 'He missed 4.' }] }]]) {
    const kv = makeKvStore(); const calls = [];
    await runTrendPicksDaily(kv.env, ctx, NOW, { deps: { ...deps, ...over, rowsFor: async () => [edgeRow('a')], minutes: async (r) => { calls.push(r.playerName); return Array(20).fill(32); } }, enabled: ['basketball_nba'], style: 'classic' });
    const day = JSON.parse(kv.store.get('trendpicks:2026-10-27'));
    assert.deepEqual([what, day.bets.length, day.edge.withEdge, calls.length], [what, 0, 0, 0]);
  }
  const starter = makeKvStore();
  await runTrendPicksDaily(starter.env, ctx, NOW, { deps: { ...deps, edgeMinutes: async () => Array(12).fill(33), rowsFor: async () => [edgeRow('a')] }, enabled: ['basketball_nba'], style: 'classic' });
  assert.deepEqual(JSON.parse(starter.store.get('trendpicks:2026-10-27')).bets.map((b) => b.tier), ['edge']);
  // A tough matchup takes the line off whatever else it has.
  const tough = makeKvStore();
  await runTrendPicksDaily(tough.env, ctx, NOW, { deps: { ...deps, lineup: async () => [SOFT, TOUGH] }, enabled: ['basketball_nba'], style: 'classic' });
  assert.deepEqual(JSON.parse(tough.store.get('trendpicks:2026-10-27')).bets.map((b) => b.tier), ['perfect']);
  // Its record is kept apart.
  const picks = await getTrendPicks(env, NOW);
  assert.deepEqual(Object.keys(picks.byTier), ['perfect', 'form', 'strong', 'edge', 'floor']);
});

test('the day: a ticket posted before the later look opens gets the edge ticket added when it does, once, and an edge-only day does not take the wider look', async () => {
  const { env, store } = makeKvStore();
  const EARLY = Date.parse('2026-10-27T11:00:00Z'); // 7am ET: the later look is not open (first game at 7pm)
  const rows = [row('p', { player: 'Brandon Miller', american: -110, eventId: 'e-9' }), edgeRow('a')];
  const deps = { rowsFor: async () => rows, minutes: async () => Array(20).fill(32), context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}', lineup: async () => [SOFT] };
  assert.equal((await runTrendPicksDaily(env, ctx, EARLY, { deps, enabled: ['basketball_nba'], style: 'classic' })).posted, 1);
  assert.deepEqual(JSON.parse(store.get('trendpicks:2026-10-27')).bets.map((b) => b.tier), ['perfect']);
  assert.equal((await runTrendPicksDaily(env, ctx, EARLY + 3600e3, { deps, enabled: ['basketball_nba'], style: 'classic' })).reason, 'posted', 'still too early');
  const added = await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba'], style: 'classic' });
  assert.deepEqual([added.skipped, added.posted, added.edge], [false, 1, true], 'reported as a post, so it is sent');
  const rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.deepEqual(rec.bets.map((b) => [b.id, b.tier, b.legs[0].playerName]), [['2026-10-27:1', 'perfect', 'Brandon Miller'], ['2026-10-27:2', 'edge', 'Collin Sexton']]);
  assert.equal(rec.bets[1].postedAt, NOW);
  assert.equal((await runTrendPicksDaily(env, ctx, NOW + 3600e3, { deps, enabled: ['basketball_nba'], style: 'classic' })).reason, 'posted');
  assert.equal(JSON.parse(store.get('trendpicks:2026-10-27')).bets.length, 2, 'one edge ticket a day');
  // A player already on a ticket is not put on the edge ticket.
  const same = makeKvStore();
  await runTrendPicksDaily(same.env, ctx, NOW, { deps: { ...deps, rowsFor: async () => [row('p', { american: -110 }), edgeRow('a', { statKey: 'rebounds' })] }, enabled: ['basketball_nba'], style: 'classic' });
  assert.deepEqual(JSON.parse(same.store.get('trendpicks:2026-10-27')).bets.map((b) => b.tier), ['perfect']);
  // An edge ticket alone makes the day; the strong lines are not looked at on top of it.
  const only = makeKvStore();
  const strong = row('s', { player: 'Miles Bridges', rate: 0.95, american: -120, eventId: 'e-5' });
  await runTrendPicksDaily(only.env, ctx, NOW, { deps: { ...deps, rowsFor: async () => [edgeRow('a'), strong], lineup: async (r) => (r.playerName === 'Collin Sexton' ? [SOFT] : []) }, enabled: ['basketball_nba'], style: 'classic' });
  const day = JSON.parse(only.store.get('trendpicks:2026-10-27'));
  assert.deepEqual([day.bets.map((b) => b.tier), day.wide, day.final], [['edge'], false, true]);
});

/* ---------- the high floor (2026-12-09) ---------- */

// A number far under what he does: about 15 a game with little swing, a number of 9.5, 19 of 20 this season (one miss), 19 of the last 20, five of five.
const FLOOR_VALUES = [15, 17, 13, 16, 14, 18, 15, 16, 12, 17, 14, 16];
function floorRow(id, over = {}) {
  const r = row(id, { rate: 0.95, l10: period(1, 10), h2h: period(null, 0), american: -400, ...over });
  r.periods.l5 = over.l5 ?? period(1, 5);
  const games = over.seasonGames ?? 20;
  r.periods.s2026 = { rate: over.seasonRate ?? 19 / 20, hits: Math.round((over.seasonRate ?? 19 / 20) * games), games, avg: 15.25, median: 15.5 };
  r.series = (over.values ?? FLOOR_VALUES).map((value, i) => ({ value, season: 2026, date: NOW - (i + 1) * 2 * 864e5, opponent: 'DEN' }));
  return r;
}

test('a floor leg: an NBA over on points, rebounds, assists or their sums, his rule passed and a standard deviation under the average, at a price that agrees', () => {
  const f = floorLine(floorRow('a'), NOW);
  assert.deepEqual([f.year, f.games, f.hits, f.avg, f.need, f.low, f.fit], [2026, 20, 19, 15.3, 10, 12, true]);
  assert.ok(f.z > 2.5 && f.sd > 1.5 && f.sd < 2);
  assert.equal(floorLine(floorRow('a', { point: 13.5 }), NOW), null, 'a number inside his usual swing is no floor');
  assert.equal(floorLine(floorRow('a', { l5: period(0.8, 5) }), NOW), null, 'four of the last five is not all of them');
  assert.equal(floorLine(floorRow('a', { seasonRate: 0.8 }), NOW), null);
  assert.equal(floorLine(floorRow('a', { rate: 0.85 }), NOW), null, '17 of 20 is short of 90%');
  assert.equal(floorLine(floorRow('a', { statKey: 'threes' }), NOW), null, 'threes were the weakest stat in the back-test');
  assert.equal(floorLine(floorRow('a', { side: 'under' }), NOW), null);
  assert.equal(floorLine(floorRow('a', { sportKey: 'icehockey_nhl' }), NOW), null, 'the back-test is the NBA\'s');
  assert.equal(floorLine(floorRow('a', { h2h: period(0.5, 4) }), NOW), null);
  assert.equal(floorLine(floorRow('a', { values: FLOOR_VALUES.slice(0, 6) }), NOW), null, 'too few games to know his swing');
  const day = '2026-10-27';
  const q = (o) => qualifyingRows([floorRow('a', o)], day, NOW, { floor: true });
  assert.deepEqual([q({}).length, q({})[0].tier, q({})[0].best.floor.need], [1, 'floor', 10]);
  assert.equal(q({ american: -200 }).length, 0, 'a perfect record at -200 is a line the book knows something about');
  assert.equal(q({ american: -900 }).length, 0, 'and past -700 two of them pay nothing');
  assert.equal(q({ books: { prizepicks: -400 } }).length, 0);
  assert.deepEqual(FLOOR_LEG, [-700, -250]);
  assert.equal(PICK_STYLE, 'floor', 'the floor ticket is the day\'s ticket');
});

test('the floor\'s case: the average against the number and the run; a soft matchup, a clean record against the opponent and a team favoured stand with it', () => {
  const [g] = qualifyingRows([floorRow('a', { h2h: period(1, 3) })], '2026-10-27', NOW, { floor: true });
  const c = floorCase(g.best, [SOFT], { spread: -9.5 });
  assert.deepEqual(c.reasons.map((r) => r.key), ['floor', 'run', 'matchup', 'h2h', 'favoured']);
  assert.deepEqual(c.reasons.map((r) => r.text), [
    'Averages 15.3 pts this season and the number asks for 10. The fewest in a game this season: 12.',
    'Landed in 19 of 20 this season (one miss), 19 of the last 20 and all of the last 5.',
    SOFT.text,
    'Landed in all 3 against ORL, 12 a game.',
    'CHA are favoured by 9.5: a game going their way, not one the starters sit out.',
  ]);
  assert.equal(c.supports, 3); assert.equal(c.tough, false);
  assert.equal(floorCase(g.best, [], { spread: -14 }).supports, 1, 'a 14-point favourite sits its starters late: no reason');
  assert.equal(floorCase(g.best, [], { spread: 4 }).supports, 1);
  assert.equal(floorCase(g.best, [TOUGH]).tough, true);
});

test('the floor ticket: two legs, different players, one book, the pair between -220 and +100 and as near -180 to -130 as the board allows', () => {
  const groupsOf = (rows) => qualifyingRows(rows, '2026-10-27', NOW, { floor: true });
  const b = (player, eventId, books) => floorRow(player, { player, eventId, books });
  const bet = buildFloorBet(groupsOf([b('A One', 'e1', { draftkings: -400, fanduel: -380 }), b('B Two', 'e2', { draftkings: -350, fanduel: -700 })]));
  // DraftKings has both at -165; FanDuel's pair would be -225, too short.
  assert.deepEqual([bet.type, bet.tier, bet.american, bet.legs.map((l) => `${l.group.playerName} ${l.american} ${l.bookId}`).sort()], ['parlay', 'floor', -165, ['A One -400 draftkings', 'B Two -350 draftkings']]);
  // Inside the band before outside it: two legs at -300 make -129, a point out; either with the -600 makes -180.
  const band = buildFloorBet(groupsOf([b('A One', 'e1', { draftkings: -300 }), b('B Two', 'e2', { draftkings: -300 }), b('C Three', 'e3', { draftkings: -600 })]));
  assert.deepEqual([band.american, band.legs.some((l) => l.group.playerName === 'C Three')], [-180, true]);
  assert.equal(buildFloorBet(groupsOf([b('A One', 'e1', { draftkings: -400 }), b('B Two', 'e2', { fanduel: -350 })])), null, 'no book has both');
  assert.equal(buildFloorBet(groupsOf([b('A One', 'e1', { draftkings: -650 }), b('B Two', 'e2', { draftkings: -650 })])), null, 'two legs at -650 make -302: too short to play');
  assert.equal(buildFloorBet(groupsOf([b('A One', 'e1', { draftkings: -400 }), floorRow('x', { player: 'A One', statKey: 'pra', books: { draftkings: -350 } })])), null, 'never the same player twice');
  assert.equal(buildFloorBet(groupsOf([b('A One', 'e1', { draftkings: -400 })])), null, 'one leg is not the ticket');
  // Two games, always.
  const games = buildFloorBet(groupsOf([b('A One', 'e1', { draftkings: -400 }), b('B Two', 'e1', { draftkings: -350 }), b('C Three', 'e2', { draftkings: -350 })]));
  assert.equal(new Set(games.legs.map((l) => l.group.eventId)).size, 2);
  assert.equal(buildFloorBet(groupsOf([b('A One', 'e1', { draftkings: -400 }), b('B Two', 'e1', { draftkings: -350 })])), null, 'two legs of one game are a same-game parlay, at a price of the book\'s own: never the ticket');
});

test('the day in the floor style: one two-leg floor ticket, its reasons on each leg, no other kind of ticket; every line that passed is kept and graded for the measure', async () => {
  const { env, store } = makeKvStore();
  const rows = [
    row('p', { player: 'Brandon Miller', american: -110, eventId: 'e-9' }), // a perfect line the classic style would post
    floorRow('a', { player: 'A One', eventId: 'e1', books: { draftkings: -400 } }),
    floorRow('b', { player: 'B Two', eventId: 'e2', books: { draftkings: -350 }, team: 'ORL' }),
    floorRow('c', { player: 'C Bench', eventId: 'e3', books: { draftkings: -300 } }),
    floorRow('d', { player: 'D Hurt', eventId: 'e4', books: { draftkings: -300 } }),
  ];
  const researched = [];
  const deps = {
    rowsFor: async () => rows,
    minutes: async (r) => { researched.push(r.playerName); return r.playerName === 'D Hurt' ? [10, 11, 12, ...Array(17).fill(33)] : Array(20).fill(33); },
    edgeMinutes: async (r) => (r.playerName === 'C Bench' ? Array(12).fill(18) : Array(12).fill(33)),
    context: async () => null,
    model: async () => '{"verdict":"post","reason":"ok","note":"none"}',
    lineup: async (r) => (r.playerName === 'A One' ? [SOFT] : []),
    spread: async (r) => (r.playerName === 'B Two' ? -6.5 : null),
  };
  const out = await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba'] });
  assert.equal(out.posted, 1);
  const rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.deepEqual(rec.bets.map((b) => [b.tier, b.type, b.american, b.legs.map((l) => l.playerName).sort()]), [['floor', 'parlay', -165, ['A One', 'B Two']]]);
  const legOf = (name) => rec.bets[0].legs.find((l) => l.playerName === name);
  assert.equal(legOf('A One').tier, 'floor'); assert.equal(legOf('A One').floor.need, 10);
  assert.match(legOf('A One').case.join(' '), /Averages 15\.3 pts this season and the number asks for 10\..*Landed in 19 of 20 this season \(one miss\).*ORL give opposing guards/);
  assert.match(legOf('B Two').case.join(' '), /ORL are favoured by 6\.5/);
  assert.ok(!researched.includes('Brandon Miller') && !researched.includes('C Bench'), 'a classic line and a bench player cost no research');
  // The pair is built first and its two legs researched: the third line, which research would pass on, is never asked about.
  assert.deepEqual([rec.floor.considered, rec.floor.screened, rec.floor.researched, rec.floor.posted, rec.floor.tries, rec.floor.skip], [4, 3, 2, true, 1, []]);
  assert.ok(!researched.includes('D Hurt'));
  // The measure: the three lines in a real role, ticket or not, each graded once its game is in.
  assert.deepEqual(rec.floorPool.map((e) => [e.legs[0].playerName, e.american, e.status]).sort(), [['A One', -400, 'pending'], ['B Two', -350, 'pending'], ['D Hurt', -300, 'pending']]);
  await runTrendPicksGrading(env, ctx, NOW + 30 * 3600e3, { deps: { actual: async (leg) => (leg.playerName === 'B Two' ? 8 : 14) } });
  const graded = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.deepEqual([graded.bets[0].result, graded.bets[0].legs.map((l) => `${l.playerName} ${l.result}`).sort()], ['loss', ['A One win', 'B Two loss']]);
  assert.deepEqual(graded.floorPool.map((e) => `${e.legs[0].playerName} ${e.legs[0].result}`).sort(), ['A One win', 'B Two loss', 'D Hurt win']);
  const picks = await getTrendPicks(env, NOW + 30 * 3600e3);
  assert.deepEqual([picks.floorMeasure.lines, picks.floorMeasure.hits, picks.floorMeasure.rate], [3, 2, 0.667]);
  assert.ok(picks.floorMeasure.priced > 0.76 && picks.floorMeasure.priced < 0.78, 'what the three prices asked for');
  assert.deepEqual(picks.byTier.floor, { wins: 0, losses: 1, pushes: 0, voids: 0, units: -1, risked: 1, roi: -1 });
  assert.equal(floorMeasure([]), null);
});

test('the floor look waits for the later look, is tried again while nothing posts, never researches a passed player twice, and joins tickets an older build put up', async () => {
  const EARLY = Date.parse('2026-10-27T11:00:00Z'); // 7am ET
  const rows = [floorRow('a', { player: 'A One', eventId: 'e1', books: { draftkings: -400 } }), floorRow('d', { player: 'D Hurt', eventId: 'e4', books: { draftkings: -300 } })];
  const calls = [];
  const deps = { rowsFor: async () => rows, minutes: async (r) => { calls.push(r.playerName); return r.playerName === 'D Hurt' ? [10, 11, 12, ...Array(17).fill(33)] : Array(20).fill(33); }, context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}', lineup: async () => [], spread: async () => null };
  const { env, store } = makeKvStore();
  const early = await runTrendPicksDaily(env, ctx, EARLY, { deps, enabled: ['basketball_nba'] });
  assert.deepEqual([early.posted, calls.length, JSON.parse(store.get('trendpicks:2026-10-27')).floor ?? null], [0, 0, null], 'too early: nothing looked at');
  await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba'] });
  let rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.deepEqual([rec.final, rec.bets.length, rec.floor.tries, rec.floor.skip, calls.sort()], [false, 0, 1, ['d hurt'], ['A One', 'D Hurt']], 'one leg passed research, and one leg is no ticket');
  // An hour on a second line is up: the passed player is not researched again, and the ticket posts.
  rows.push(floorRow('b', { player: 'B Two', eventId: 'e2', books: { draftkings: -350 } }));
  calls.length = 0;
  const later = await runTrendPicksDaily(env, ctx, NOW + 3600e3, { deps, enabled: ['basketball_nba'] });
  rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.deepEqual([later.posted, rec.final, rec.bets[0].tier, rec.floor.tries, calls.includes('D Hurt')], [1, true, 'floor', 2, false]);
  assert.equal(rec.floorPool.length, 3, 'the pool keeps the first look\'s lines and adds the second\'s');
  assert.equal((await runTrendPicksDaily(env, ctx, NOW + 2 * 3600e3, { deps, enabled: ['basketball_nba'] })).reason, 'posted', 'one floor ticket a day');
  // A day an older build already put a ticket on gets the floor ticket beside it.
  const old = makeKvStore();
  const both = [row('p', { player: 'Brandon Miller', american: -110, eventId: 'e-9' }), floorRow('a', { player: 'A One', eventId: 'e1', books: { draftkings: -400 } }), floorRow('b', { player: 'B Two', eventId: 'e2', books: { draftkings: -350 } })];
  await runTrendPicksDaily(old.env, ctx, NOW, { deps: { ...deps, rowsFor: async () => both }, enabled: ['basketball_nba'], style: 'classic' });
  assert.deepEqual(JSON.parse(old.store.get('trendpicks:2026-10-27')).bets.map((b) => b.tier), ['perfect']);
  const added = await runTrendPicksDaily(old.env, ctx, NOW + 3600e3, { deps: { ...deps, rowsFor: async () => both }, enabled: ['basketball_nba'] });
  assert.deepEqual([added.posted, added.floor, JSON.parse(old.store.get('trendpicks:2026-10-27')).bets.map((b) => [b.id, b.tier])], [1, true, [['2026-10-27:1', 'perfect'], ['2026-10-27:2', 'floor']]]);
});

test('a day with no floor ticket says what the board held: how the passing lines were priced, and what the lines inside the price band missed', () => {
  const rows = [
    floorRow('deep', { player: 'A Deep', american: -1500 }), // passes, priced past the band
    floorRow('ok', { player: 'B Fits', american: -400 }), // passes, inside it
    floorRow('thin', { player: 'C Thin', american: -300, point: 13.5 }), // inside the band, a number inside his swing
    floorRow('cold', { player: 'D Cold', american: -350, l5: period(0.8, 5) }), // inside the band, four of the last five
    floorRow('three', { player: 'E Threes', american: -300, statKey: 'threes' }), // not a floor stat: not counted
  ];
  const why = floorWhy(rows, '2026-10-27', NOW);
  assert.deepEqual([why.lines, why.pass, why.short, why.inBand, why.long, why.band], [4, 2, 1, 1, 0, 3]);
  assert.deepEqual(why.bandMiss, { 'depth under the average': 1, 'last five': 1 });
  assert.deepEqual(why.nearest, [{ selection: 'A Deep Over 9.5 Pts', american: -1500, z: why.nearest[0].z }]);
  assert.deepEqual(why.closest.map((c) => [c.selection, c.american, c.miss]), [['D Cold Over 9.5 Pts', -350, 'last five'], ['C Thin Over 13.5 Pts', -300, 'depth under the average']]);
});

test('the preview sets each setting beside the one in use on a day\'s board: the players that qualify and the pair the builder would take', async () => {
  const rows = [
    floorRow('a', { player: 'A One', eventId: 'e1', books: { draftkings: -400 } }),
    floorRow('b', { player: 'B Two', eventId: 'e2', books: { draftkings: -900 } }), // passes, priced past the band in use
    floorRow('c', { player: 'C Three', eventId: 'e3', books: { draftkings: -300 }, l5: period(0.8, 5) }), // four of five: only a looser test takes it
  ];
  const out = await floorPreview({}, '2026-10-27', NOW, { deps: { rowsFor: async () => rows } });
  assert.deepEqual(Object.keys(out.variants), Object.keys(FLOOR_VARIANTS));
  assert.deepEqual([out.variants['in use'].players, out.variants['in use'].ticket], [1, null]);
  // The shorter legs let B in, but -400 with -900 makes -257: past what a ticket may be.
  assert.deepEqual([out.variants['legs to -1200'].players, out.variants['legs to -1200'].ticket], [2, null]);
  const looser = out.variants['looser: 80% season, 4 of 5, 85% of 20, 0.75 sd'];
  assert.deepEqual([looser.players, looser.ticket.american, looser.ticket.legs.map((l) => l.selection).sort()], [2, -150, ['A One Over 9.5 Pts', 'C Three Over 9.5 Pts']]);
  assert.deepEqual([out.date, out.why.lines, out.why.pass, out.why.short], ['2026-10-27', 3, 2, 1]);
});

test('the floor look builds the pair first and researches its legs: four well-ranked players who cannot make a pair do not use up the look', async () => {
  const { env, store } = makeKvStore();
  // Four players with a soft matchup behind them, all in one game: no two of them are a ticket. Two more, plainer, in two other games.
  const rows = [
    ...['W One', 'X Two', 'Y Three', 'Z Four'].map((player, i) => floorRow(`s${i}`, { player, eventId: 'same', books: { draftkings: -400 } })),
    floorRow('a', { player: 'A One', eventId: 'e1', books: { draftkings: -400 } }),
    floorRow('b', { player: 'B Two', eventId: 'e2', books: { draftkings: -350 } }),
  ];
  const researched = [];
  const deps = { rowsFor: async () => rows, minutes: async (r) => { researched.push(r.playerName); return Array(20).fill(33); }, edgeMinutes: async () => Array(12).fill(33), context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}', lineup: async (r) => (/One$|Two$|Three$|Four$/.test(r.playerName) && r.eventId === 'same' ? [SOFT] : []), spread: async () => null };
  const out = await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba'] });
  const rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  // Two tickets a day at most: each takes one of the four and one of the two others, so each is two games.
  assert.equal(out.posted, 2);
  assert.ok(rec.bets.every((b) => b.tier === 'floor' && new Set(b.legs.map((l) => l.eventId)).size === 2), 'two games a ticket');
  assert.equal(new Set(rec.bets.flatMap((b) => b.legs.map((l) => l.playerName))).size, 4, 'no player on both');
  assert.equal(researched.length, 4, 'only the pairs\' legs are researched');
  assert.deepEqual([rec.floor.screened, rec.floor.researched, rec.floor.posted], [6, 4, true]);
  assert.ok(rec.bets[0].legs.every((l) => l.case?.length >= 2), 'each leg carries its own case');
  // A leg the research passes on makes way for the next pair, inside the same look.
  const second = makeKvStore(); const calls = [];
  const three = [floorRow('a', { player: 'A One', eventId: 'e1', books: { draftkings: -400 } }), floorRow('b', { player: 'B Two', eventId: 'e2', books: { draftkings: -350 } }), floorRow('c', { player: 'C Three', eventId: 'e3', books: { draftkings: -360 } })];
  await runTrendPicksDaily(second.env, ctx, NOW, { deps: { ...deps, rowsFor: async () => three, lineup: async () => [], minutes: async (r) => { calls.push(r.playerName); return r.playerName === 'B Two' ? [10, 11, 12, ...Array(17).fill(33)] : Array(20).fill(33); } }, enabled: ['basketball_nba'] });
  const day = JSON.parse(second.store.get('trendpicks:2026-10-27'));
  assert.deepEqual([day.bets.length, day.bets[0].legs.map((l) => l.playerName).sort(), day.floor.skip, calls.length], [1, ['A One', 'C Three'], ['b two'], 3]);
});

/* ---------- the profile (2026-12-21) ---------- */

test('the profile: a points number missed once or twice this season, and in the last 20 too; never-missed numbers, rebounds and assists alone, and three misses are kept for the measure and off the ticket', () => {
  const fit = (o) => floorLine(floorRow('a', o), NOW)?.fit;
  assert.equal(fit({}), true, '19 of 20 on points');
  assert.equal(fit({ statKey: 'pr' }), true); assert.equal(fit({ statKey: 'pa' }), true);
  assert.equal(fit({ seasonRate: 1 }), false, 'never missed this season: the edge of what he does');
  assert.equal(fit({ rate: 1 }), false, 'never missed in the last 20');
  assert.equal(fit({ seasonRate: 0.85 }), false, 'three misses in 20');
  assert.equal(fit({ seasonGames: 12, seasonRate: 11 / 12 }), false, 'twelve games is too few to say');
  for (const statKey of ['rebounds', 'assists', 'ra', 'pra']) assert.equal(fit({ statKey }), false, statKey);
  assert.equal(floorFit({ statKey: 'points', floor: { games: 25, hits: 24 }, l20: { hits: 19, games: 20 } }), true);
  assert.equal(floorFit({ statKey: 'points', floor: { games: 25, hits: 24 }, l20: { hits: 20, games: 20 } }), false);
  assert.equal(floorFit({}), false);
  // A line off the profile still passes the wider test (it goes in the pool), but the builder does not take it.
  const groups = qualifyingRows([floorRow('a', { player: 'A One', eventId: 'e1', books: { draftkings: -400 } }), floorRow('b', { player: 'B Two', eventId: 'e2', statKey: 'rebounds', books: { draftkings: -350 } })], '2026-10-27', NOW, { floor: true });
  assert.deepEqual(groups.map((g) => [g.playerName, g.fit]), [['A One', true], ['B Two', false]]);
  assert.equal(buildFloorBet(groups), null);
  assert.equal(buildFloorBet(groups, FLOOR_VARIANTS['before the profile (to 2026-12-21)']).american, -165);
  // The ticket sits between -200 and +100.
  assert.deepEqual([FLOOR_PARLAY, FLOOR_MAX_BETS], [[-200, 100], 2]);
  const two = (a, b) => buildFloorBet(qualifyingRows([floorRow('a', { player: 'A One', eventId: 'e1', books: { draftkings: a } }), floorRow('b', { player: 'B Two', eventId: 'e2', books: { draftkings: b } })], '2026-10-27', NOW, { floor: true }));
  assert.equal(two(-480, -310).american, -167, 'the owner\'s own ticket: 5+ at -480 with 10+ at -310');
  assert.equal(two(-525, -500), null, '-233 is past it');
});

test('the day with the profile: the ticket takes only numbers that fit, the pool keeps the rest, a bench scorer at twenty minutes is in a real role, and the measure sets the fit lines against the rest', async () => {
  const { env, store } = makeKvStore();
  const rows = [
    floorRow('a', { player: 'A One', eventId: 'e1', books: { draftkings: -480 } }),
    floorRow('b', { player: 'B Bench', eventId: 'e2', books: { draftkings: -310 } }),
    floorRow('n', { player: 'N Never', eventId: 'e3', books: { draftkings: -400 }, seasonRate: 1 }),
    floorRow('r', { player: 'R Boards', eventId: 'e4', books: { draftkings: -400 }, statKey: 'rebounds' }),
    floorRow('d', { player: 'D Deep Bench', eventId: 'e5', books: { draftkings: -400 } }),
  ];
  const deps = { rowsFor: async () => rows, minutes: async () => Array(20).fill(30), edgeMinutes: async (r) => (r.playerName === 'B Bench' ? Array(12).fill(21) : r.playerName === 'D Deep Bench' ? Array(12).fill(14) : Array(12).fill(33)), context: async () => null, model: async () => '{"verdict":"post","reason":"ok","note":"none"}', lineup: async () => [], spread: async () => null };
  const out = await runTrendPicksDaily(env, ctx, NOW, { deps, enabled: ['basketball_nba'] });
  const rec = JSON.parse(store.get('trendpicks:2026-10-27'));
  assert.equal(out.posted, 1);
  assert.deepEqual([rec.bets[0].american, rec.bets[0].legs.map((l) => l.playerName).sort()], [-167, ['A One', 'B Bench']]);
  assert.deepEqual([rec.floor.considered, rec.floor.fit, rec.floor.screened], [5, 3, 2], 'five pass the wider test, three fit, two of those are in a real role');
  assert.deepEqual(rec.floorPool.map((e) => `${e.legs[0].playerName} ${e.legs[0].floor.fit}`).sort(), ['A One true', 'B Bench true', 'N Never false', 'R Boards false']);
  await runTrendPicksGrading(env, ctx, NOW + 30 * 3600e3, { deps: { actual: async (leg) => (leg.playerName === 'N Never' ? 7 : 14) } });
  const m = (await getTrendPicks(env, NOW + 30 * 3600e3)).floorMeasure;
  assert.deepEqual([m.lines, m.hits, m.fit.lines, m.fit.hits, m.rest.lines, m.rest.hits], [4, 3, 2, 2, 2, 1]);
});
