import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeBook, checkLiveLines, feedKeysOf, liveCheckStatus, probeIdle, pickLiveEvent, summariseProps, runLiveProbe, liveProbeKey, liveGamesNow, liveGameTeams, LIVE_BOOKMAKERS, runLiveFast, liveFastStatus, liveFastBudget, mergeProps, FAST_MARKETS, liveWatchKey, liveLatestKey } from '../worker/src/live-probe.js';
import { livePlayKey } from '../worker/src/live-board.js';
import { SPORTSBOOKS, bookIdFor } from '../docs/engine.js';

test('the probe follows the watched games inside their windows, finds each on the feed either way round, summarises what every book posts, and keeps one snapshot a tick', async () => {
  const kick = Date.UTC(2026, 10, 3, 1, 20);
  const index = { games: [{ id: '401873100', name: 'Chicago Bears at Seattle Seahawks', date: '2026-11-03T01:20Z', league: 'nfl' }, { id: 'old', name: 'Philadelphia Eagles at Washington Commanders', date: '2026-11-02T01:20Z', league: 'nfl' }] };
  assert.deepEqual(liveGameTeams('Chicago Bears at Seattle Seahawks'), ['Chicago Bears', 'Seattle Seahawks']);
  assert.deepEqual(liveGamesNow(index, kick - 30 * 60e3).map((g) => g.id), ['401873100'], 'forty minutes before kick-off the game is in its window; last night\'s is not');
  assert.deepEqual(liveGamesNow(index, kick - 2 * 3600e3), []);
  const events = [{ id: 'x1', home_team: 'Dallas Cowboys', away_team: 'New York Giants' }, { id: 'e1', home_team: 'Seattle Seahawks', away_team: 'Chicago Bears', commence_time: '2026-11-03T01:20:00Z' }];
  assert.equal(pickLiveEvent(events, ['Chicago Bears', 'Seattle Seahawks']).id, 'e1');
  assert.equal(pickLiveEvent(events, ['Chicago Bears', 'Miami Dolphins']), null);
  const payload = { bookmakers: [
    { key: 'draftkings', last_update: 't', markets: [{ key: 'player_rush_yds_alternate', last_update: 't', outcomes: [{ name: 'Over', description: 'Kenneth Walker III', point: 59.5, price: -150 }, { name: 'Over', description: 'Kenneth Walker III', point: 69.5, price: 110 }, { name: 'Over', description: "D'Andre Swift", point: 39.5, price: -120 }] }] },
    { key: 'fanduel', last_update: 't', markets: [] },
  ] };
  const snap = summariseProps(payload, 5);
  assert.equal(snap.booksPosting, 1);
  assert.deepEqual([snap.books[0].markets[0].outcomes, snap.books[0].markets[0].players, snap.books[0].markets[0].sample[0].player], [3, 2, 'Kenneth Walker III']);
  const m = new Map(); const env = { POTD_KV: { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } } };
  let calls = 0;
  const deps = { index, events: async () => events, props: async () => { calls++; return payload; } };
  assert.equal((await runLiveProbe(env, {}, kick - 2 * 3600e3, { deps })).skipped, true, 'before the window');
  const r = await runLiveProbe(env, {}, kick + 60e3, { deps });
  assert.deepEqual([r.skipped, r.games[0].eventId, r.games[0].booksPosting, r.games[0].markets, r.games[0].plays], [false, 'e1', 1, 1, 0]);
  await runLiveProbe(env, {}, kick + 120e3, { deps });
  const log = JSON.parse(m.get(liveProbeKey('e1')));
  assert.equal(log.snapshots.length, 2); assert.equal(calls, 2); assert.equal(log.home, 'Seattle Seahawks'); assert.equal(log.espnEventId, '401873100');
  assert.equal(m.get('live:probe:for:401873100'), 'e1', 'the board finds the probe by the watched game');
  assert.equal((await runLiveProbe(env, {}, kick + 6 * 3600e3, { deps })).skipped, true, 'after the window');
});

test('the live call names every book the site lists that posts props, ten at most so it prices as one region', () => {
  const keys = LIVE_BOOKMAKERS.split(',');
  assert.ok(keys.length <= 10, 'more than ten names and the feed charges a second region');
  const ids = new Set(keys.map((k) => bookIdFor(k)));
  // Kalshi posts no props; a book the feed does not carry at all (noPrices: Onyx) has nothing to ask for.
  for (const [id, meta] of Object.entries(SPORTSBOOKS)) if (id !== 'kalshi' && !meta.noPrices) assert.ok(ids.has(id), `${id} is on the site but not in the live call`);
  assert.ok(!ids.has('onyx'), 'and a book with no prices is never asked for: a name the feed does not know would be a wasted slot');
});

test('pickLiveEvent: a club named one way by ESPN and another by the feed still matches on a shared word, never on a club word alone, the nearest kick-off breaking ties', () => {
  const events = [
    { id: 'u1', home_team: 'SK Slavia Praha', away_team: 'Arsenal FC', commence_time: '2026-11-04T20:00:00Z' },
    { id: 'u2', home_team: 'Sparta Praha', away_team: 'FC Barcelona', commence_time: '2026-11-04T20:00:00Z' },
    { id: 'u3', home_team: 'Manchester City', away_team: 'Borussia Dortmund', commence_time: '2026-11-04T20:00:00Z' },
    { id: 'u4', home_team: 'Manchester United', away_team: 'Borussia Monchengladbach', commence_time: '2026-11-05T20:00:00Z' },
  ];
  assert.equal(pickLiveEvent(events, ['Arsenal', 'Slavia Prague'])?.id, 'u1', 'Slavia is the shared word; Praha and Prague differ');
  assert.equal(pickLiveEvent(events, ['Arsenal', 'Sparta Prague']), null, 'Sparta is not Slavia; Prague alone does not carry it');
  assert.equal(pickLiveEvent(events, ['Borussia Dortmund', 'Manchester City'])?.id, 'u3', 'full containment outranks the shared Manchester and Borussia');
  assert.equal(pickLiveEvent(events, ['Dortmund', 'Man City'], { date: '2026-11-04T20:00:00Z' })?.id, 'u3');
  assert.equal(pickLiveEvent([{ id: 'x', home_team: 'FC Nowhere', away_team: 'SK Elsewhere' }], ['FC Arsenal', 'SK Slavia']), null, 'FC and SK are club words, not a match');
});

test('readWatchIndex: the per-league indexes and the old shared one merge, newest first, one entry per game', async () => {
  const { readWatchIndex, liveWatchIndexKey } = await import('../worker/src/live-probe.js');
  const m = new Map();
  m.set('live:watch:index', JSON.stringify({ games: [{ id: 'old', name: 'A at B', date: '2026-11-04T00:00Z', league: 'nfl' }, { id: 'n1', name: 'C at D', date: '2026-11-05T00:00Z', league: 'nba' }] }));
  m.set(liveWatchIndexKey('nba'), JSON.stringify({ games: [{ id: 'n1', name: 'C at D', date: '2026-11-05T00:00Z', league: 'nba' }, { id: 'n2', name: 'E at F', date: '2026-11-05T01:00Z', league: 'nba' }] }));
  m.set(liveWatchIndexKey('nhl'), JSON.stringify({ games: [{ id: 'h1', name: 'G at H', date: '2026-11-05T00:30Z', league: 'nhl' }] }));
  const env = { POTD_KV: { get: async (k) => m.get(k) ?? null } };
  assert.deepEqual((await readWatchIndex(env)).games.map((g) => g.id), ['n2', 'h1', 'n1', 'old']);
});

// ---- the fast lane (2026-11-29) ----
const fastLadder = (player, pts, prices) => pts.map((point, i) => ({ name: 'Over', description: player, point, price: prices[i] }));
const fastBoard = (hurts = -250) => ({ bookmakers: [
  { key: 'draftkings', markets: [
    { key: 'player_rush_yds_alternate', outcomes: [...fastLadder('Saquon Barkley', [69.5, 79.5, 89.5, 99.5, 119.5], [-500, -250, -140, 110, 220]), ...fastLadder('Jacory Croskey-Merritt', [49.5, 59.5], [-200, -110])] },
    { key: 'player_reception_yds_alternate', outcomes: fastLadder('Terry McLaurin', [69.5, 79.5, 99.5], [-280, -150, 130]) },
    { key: 'player_pass_yds_alternate', outcomes: fastLadder('Jalen Hurts', [199.5, 224.5], [hurts, -130]) },
  ] },
  { key: 'fanduel', markets: [{ key: 'player_rush_yds_alternate', outcomes: fastLadder('Saquon Barkley', [79.5, 89.5], [-230, -125]) }] },
  { key: 'betrivers', markets: [
    { key: 'player_rush_yds_alternate', outcomes: [...fastLadder('Saquon Barkley', [89.5], [-240]), ...fastLadder('Jacory Croskey-Merritt', [49.5], [-260])] },
    { key: 'player_pass_yds_alternate', outcomes: fastLadder('Jalen Hurts', [199.5], [-340]) },
  ] },
] });
const fastTick = (over = {}) => ({ at: 1, state: 'in', detail: '7:00 - 2nd Quarter', period: 2, clock: '7:00', score: { PHI: 14, WSH: 10 }, box: [
  { id: '1', name: 'Saquon Barkley', team: 'PHI', stats: { rushingAttempts: '14', rushingYards: '68', receptions: '2', receivingYards: '11' } },
  { id: '2', name: 'Jalen Hurts', team: 'PHI', stats: { 'completions/passingAttempts': '12/16', passingYards: '150' } },
  { id: '3', name: 'Terry McLaurin', team: 'WSH', stats: { receptions: '4', receivingYards: '58' } },
  { id: '4', name: 'Jacory Croskey-Merritt', team: 'WSH', stats: { rushingAttempts: '10', rushingYards: '40' } },
], ...over });

test('mergeProps: a fast read replaces the slips\' markets and nothing else, and a line a book has pulled is gone', () => {
  const old = [
    { key: 'draftkings', title: 'DraftKings', markets: [{ key: 'player_rush_yds_alternate', outcomes: [{ description: 'A', point: 59.5, price: -150 }] }, { key: 'player_rush_yds', outcomes: [{ description: 'A', point: 64.5, price: -110 }] }] },
    { key: 'fanduel', title: 'FanDuel', markets: [{ key: 'player_rush_yds_alternate', outcomes: [{ description: 'A', point: 59.5, price: -160 }] }] },
  ];
  const fresh = [
    { key: 'draftkings', title: 'DraftKings', markets: [{ key: 'player_rush_yds_alternate', outcomes: [{ description: 'A', point: 59.5, price: -190 }] }] },
    { key: 'betmgm', title: 'BetMGM', markets: [{ key: 'player_rush_yds_alternate', outcomes: [{ description: 'A', point: 59.5, price: -175 }] }] },
  ];
  const out = mergeProps(old, fresh, 'player_rush_yds_alternate,player_pass_yds_alternate');
  const dk = out.find((b) => b.key === 'draftkings');
  assert.deepEqual(dk.markets.map((m) => [m.key, m.outcomes[0].price]).sort(), [['player_rush_yds', -110], ['player_rush_yds_alternate', -190]], 'the main line is kept, the ladder is the new one');
  assert.deepEqual(out.find((b) => b.key === 'fanduel').markets, [], 'FanDuel posts the ladder no longer: its old price does not stand');
  assert.equal(out.find((b) => b.key === 'betmgm').markets.length, 1, 'a book new to the game comes in');
  assert.deepEqual(mergeProps(null, fresh, FAST_MARKETS.nfl).map((b) => b.key), ['draftkings', 'betmgm'], 'with no full read before it the fast read stands alone');
});

test('the fast lane reads a game in play once its last read is two minutes old, builds its plays at once, names the league for Discord, and stands down for the main schedule', async () => {
  const kick = Date.UTC(2026, 10, 29, 18, 0);
  const at = (min, sec = 0) => kick + min * 60e3 + sec * 1000; // 18:mm UTC
  const index = { games: [{ id: 'g1', name: 'Washington Commanders at Philadelphia Eagles', date: '2026-11-29T18:00Z', league: 'nfl' }, { id: 'later', name: 'Chicago Bears at Seattle Seahawks', date: '2026-11-29T18:25Z', league: 'nfl' }] };
  const m = new Map(); const env = { POTD_KV: { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } } };
  let calls = 0; let board = fastBoard(); let asked = null;
  const deps = { index, noRest: true, weather: async () => null, props: async (eventId, markets) => { calls++; asked = [eventId, markets]; return { payload: board, cost: 3 }; } };
  m.set(liveWatchKey('g1'), JSON.stringify({ ticks: [fastTick()] }));
  m.set(liveWatchKey('later'), JSON.stringify({ ticks: [fastTick({ state: 'pre' })] }));

  assert.deepEqual(await runLiveFast(env, {}, at(22), { deps }), { skipped: true, reason: 'the main schedule reads this minute' });
  assert.equal((await runLiveFast(env, {}, at(23), { deps })).skipped, true, 'nor the minute after a main one: that tick may still be at work');
  const blind = await runLiveFast(env, {}, at(24), { deps });
  assert.deepEqual([blind.skipped, blind.read, calls], [false, [], 0], 'the probe has not found the game on the feed yet: nothing is asked');

  // The main schedule's read at 18:22, with a main line the fast lane never asks for.
  m.set('live:probe:for:g1', 'e1');
  m.set(liveLatestKey('e1'), JSON.stringify({ at: at(22), fullAt: at(22), bookmakers: [{ key: 'draftkings', markets: [{ key: 'player_rush_yds', outcomes: fastLadder('Saquon Barkley', [84.5], [-110]) }] }] }));
  m.set(liveWatchKey('g1'), JSON.stringify({ ticks: [fastTick({ detail: '14:50 - 1st Quarter', period: 1, clock: '14:50' })] }));
  assert.deepEqual([(await runLiveFast(env, {}, at(24), { deps })).read, calls], [[], 0], 'ten seconds into the game no play could be made: no read is spent');
  m.set(liveWatchKey('g1'), JSON.stringify({ ticks: [fastTick()] }));

  const first = await runLiveFast(env, {}, at(24), { deps });
  assert.deepEqual([first.skipped, first.built, first.credits, calls], [false, ['nfl'], 3, 1], 'two minutes after the main read: read again, a play made, the league named for its channel');
  assert.deepEqual(asked, ['e1', FAST_MARKETS.nfl], 'only the ladders a slip is made from: three credits where the full read is eight');
  assert.deepEqual([first.read[0].game, first.read[0].made, first.read[0].plays], ['g1', 1, 1]);
  const latest = JSON.parse(m.get(liveLatestKey('e1')));
  assert.deepEqual([latest.at, latest.fastAt, latest.fullAt], [at(24), at(24), at(22)], 'the board\'s odds are as old as the newest read');
  assert.ok(latest.bookmakers.find((b) => b.key === 'draftkings').markets.some((x) => x.key === 'player_rush_yds'), 'the full read\'s other lines are kept');
  const play = JSON.parse(m.get(livePlayKey('g1')));
  assert.deepEqual([play.builtAt, play.slips[0].postedAt, play.slips[0].bookId], [at(24), at(24), 'draftkings']);

  assert.deepEqual([(await runLiveFast(env, {}, at(25), { deps })).read, calls], [[], 1], 'a minute on: the read is a minute old, not due');
  // The read before was stamped late in its minute (a main tick with much else to do): it is still due at the two-minute mark.
  const lateKey = liveLatestKey('e1'); const kept = m.get(lateKey);
  m.set(lateKey, JSON.stringify({ ...JSON.parse(kept), at: at(24, 23) }));
  assert.equal((await runLiveFast(env, {}, at(25), { deps })).read.length, 0, '37 seconds old: not due');
  m.set(lateKey, kept);
  m.set(lateKey, JSON.stringify({ ...JSON.parse(kept), at: at(24, 23) }));
  const second = await runLiveFast(env, {}, at(26), { deps });
  assert.deepEqual([second.built, second.read[0].made, second.read[0].plays, second.credits, calls], [[], 0, 1, 6, 2], 'two minutes on: read again, the same play standing on new prices, nothing new to send');
  assert.equal(JSON.parse(m.get(livePlayKey('g1'))).builtAt, at(26), 'the play follows the read');

  const status = await liveFastStatus(env);
  assert.deepEqual([status.everySeconds, status.dailyCredits, status.day, status.credits, status.reads], [120, 4000, '2026-11-29', 6, 2]);
  assert.equal(status.low, false);

  // A blowout takes no play, so it takes no read.
  m.set(liveWatchKey('g1'), JSON.stringify({ ticks: [fastTick({ period: 4, clock: '10:00', detail: '10:00 - 4th Quarter', score: { PHI: 31, WSH: 10 } })] }));
  assert.deepEqual([(await runLiveFast(env, {}, at(28), { deps })).read, calls], [[], 2]);
  m.set(liveWatchKey('g1'), JSON.stringify({ ticks: [fastTick()] }));

  // The owner's pace and the owner's cap.
  const quick = { ...env, LIVE_FAST_SECONDS: '60' };
  assert.equal((await runLiveFast(quick, {}, at(27), { deps })).read.length, 1, 'set to a minute, a read a minute old is due');
  assert.equal(liveFastBudget({ LIVE_FAST_SECONDS: '5' }).everyMs, 60e3, 'never faster than the minute the schedule runs on');
  const capped = { ...env, LIVE_FAST_DAILY_CREDITS: '9' };
  assert.deepEqual([await runLiveFast(capped, {}, at(29), { deps }), calls], [{ skipped: true, reason: 'the day\'s credits for the fast lane are spent' }, 3], 'at the day\'s cap the main schedule carries on alone');
  const tomorrow = await runLiveFast(capped, {}, at(29) + 6 * 3600e3 + 3 * 60e3, { deps: { ...deps, index: { games: [{ ...index.games[0], date: '2026-11-30T00:00Z' }] } } });
  assert.deepEqual([tomorrow.skipped, tomorrow.credits], [false, 3], 'the count starts again with the UTC day');

  // The month's credits: under the floor the lane stops, but for one read an hour to see whether the month has turned.
  const m2 = new Map(m); const env2 = { POTD_KV: { get: async (k) => m2.get(k) ?? null, put: async (k, v) => { m2.set(k, v); } } };
  const day2 = (min) => Date.UTC(2026, 10, 30, 19, min);
  const idx2 = { games: [{ ...index.games[0], date: '2026-11-30T18:00Z' }] };
  let left = 7990; let n2 = 0;
  const deps2 = { ...deps, index: idx2, props: async () => { n2++; return { payload: board, cost: 3, remaining: left }; } };
  assert.equal((await runLiveFast(env2, {}, day2(2), { deps: deps2 })).read.length, 1);
  assert.deepEqual([await runLiveFast(env2, {}, day2(4), { deps: deps2 }), n2], [{ skipped: true, reason: 'the month\'s credits are low: what is left is the main schedule\'s' }, 1]);
  assert.equal((await liveFastStatus(env2)).low, true);
  assert.equal(JSON.stringify(await liveFastStatus(env2)).includes('7990'), false, 'the balance itself is never shown');
  left = 99990;
  assert.deepEqual([(await runLiveFast(env2, {}, day2(2) + 3600e3, { deps: deps2 })).read.length, n2], [1, 2], 'an hour on it looks once: the month has turned');
  assert.deepEqual([(await runLiveFast(env2, {}, day2(4) + 3600e3, { deps: deps2 })).read.length, (await liveFastStatus(env2)).low], [1, false], 'and it is back to its pace');

  // A feed error is counted and nothing is written over the last good read.
  const before = m.get(liveLatestKey('e1'));
  const failed = await runLiveFast(env, {}, at(29) + 6 * 3600e3 + 5 * 60e3, { deps: { ...deps, index: { games: [{ ...index.games[0], date: '2026-11-30T00:00Z' }] }, props: async () => ({ payload: null, error: 'HTTP 500', cost: 0 }) } });
  assert.deepEqual([failed.read[0].error, failed.built], ['HTTP 500', []]);
  assert.equal(m.get(liveLatestKey('e1')), before);
});

test('the main schedule spends no read on a game that is over, and one on a game not yet near kick-off', async () => {
  const kick = Date.UTC(2026, 10, 29, 18, 0);
  const g = { id: 'g9', name: 'Chicago Bears at Seattle Seahawks', date: '2026-11-29T18:00Z', league: 'nfl' };
  assert.equal(probeIdle(g, null, kick - 39 * 60e3, null), null, 'the window opens: read once, so the tab shows who is posting');
  assert.ok(probeIdle(g, { state: 'pre' }, kick - 30 * 60e3, 'e9'), 'read already: nothing more until ten minutes before');
  assert.equal(probeIdle(g, { state: 'pre' }, kick - 9 * 60e3, 'e9'), null, 'ten minutes before kick-off the reads begin');
  assert.equal(probeIdle(g, { state: 'in' }, kick + 60 * 60e3, 'e9'), null);
  assert.equal(probeIdle(g, null, kick + 60 * 60e3, 'e9'), null, 'no box score read: the watcher may be behind, so the odds are read as before');
  assert.equal(probeIdle(g, { state: 'post' }, kick + 200 * 60e3, 'e9'), 'the game is over');
  const m = new Map(); const env = { POTD_KV: { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } } };
  let calls = 0;
  const deps = { index: { games: [g] }, events: async () => [{ id: 'e9', home_team: 'Seattle Seahawks', away_team: 'Chicago Bears', commence_time: '2026-11-29T18:00:00Z' }], props: async () => { calls++; return { bookmakers: [] }; }, weather: async () => null };
  await runLiveProbe(env, {}, kick - 38 * 60e3, { deps });
  const early = await runLiveProbe(env, {}, kick - 30 * 60e3, { deps });
  assert.deepEqual([calls, early.games[0].skipped], [1, true]);
  await runLiveProbe(env, {}, kick - 8 * 60e3, { deps });
  assert.equal(calls, 2);
  m.set(liveWatchKey('g9'), JSON.stringify({ ticks: [{ at: 1, state: 'post', detail: 'Final' }] }));
  const over = await runLiveProbe(env, {}, kick + 200 * 60e3, { deps });
  assert.deepEqual([calls, over.games[0].reason], [2, 'the game is over'], 'the two hours after the final cost nothing now');
});

// ---- the check before a custom parlay's slip (2026-11-29) ----
test('mergeBook: one book\'s fresh markets replace its own copy of them and nothing else', () => {
  const o = (player, point, price) => ({ name: 'Over', description: player, point, price });
  const old = [
    { key: 'fanduel', markets: [{ key: 'player_reception_yds_alternate', outcomes: [o('A', 24.5, -580), o('B', 14.5, -420)] }, { key: 'player_rush_yds_alternate', outcomes: [o('C', 14.5, -1400)] }] },
    { key: 'draftkings', markets: [{ key: 'player_reception_yds_alternate', outcomes: [o('A', 24.5, -500)] }] },
  ];
  const fresh = [{ key: 'fanduel', last_update: 't2', markets: [{ key: 'player_reception_yds_alternate', outcomes: [o('B', 14.5, -450)] }] }];
  const out = mergeBook(old, fresh, 'fanduel', ['player_reception_yds_alternate']);
  const fd = out.find((b) => b.key === 'fanduel');
  assert.deepEqual(fd.markets.find((m) => m.key === 'player_reception_yds_alternate').outcomes.map((x) => [x.description, x.price]), [['B', -450]], 'A\'s line is down at FanDuel: it is gone, and B is at the new price');
  assert.equal(fd.markets.find((m) => m.key === 'player_rush_yds_alternate').outcomes.length, 1, 'a market not asked for is as it was');
  assert.deepEqual(out.find((b) => b.key === 'draftkings'), old[1], 'another book is not touched');
  const none = mergeBook(old, [], 'fanduel', ['player_reception_yds_alternate']).find((b) => b.key === 'fanduel');
  assert.deepEqual(none.markets.map((m) => m.key), ['player_rush_yds_alternate'], 'the book answered with nothing for the market: none of it stands');
  assert.deepEqual(feedKeysOf('caesars'), ['williamhill_us']);
  assert.deepEqual(feedKeysOf('kalshi'), []);
});

test('the check before a slip reads the ticked lines again at their book, once, only the markets ticked, and within its limits', async () => {
  const now = Date.UTC(2026, 10, 29, 19, 30);
  const index = { games: [{ id: 'g1', name: 'Miami Dolphins at New York Jets', date: '2026-11-29T18:00Z', league: 'nfl' }, { id: 'g2', name: 'Chicago Bears at Seattle Seahawks', date: '2026-11-29T18:00Z', league: 'nfl' }, { id: 'old', name: 'A at B', date: '2026-11-20T18:00Z', league: 'nfl' }] };
  const m = new Map(); const env = { POTD_KV: { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } } };
  const o = (player, point, price) => ({ name: 'Over', description: player, point, price });
  m.set('live:probe:for:g1', 'e1'); m.set('live:probe:for:g2', 'e2');
  m.set(liveLatestKey('e1'), JSON.stringify({ at: now - 4 * 60e3, fullAt: now - 4 * 60e3, bookmakers: [
    { key: 'fanduel', markets: [{ key: 'player_reception_yds_alternate', outcomes: [o('Mason Taylor', 24.5, -580), o('Ollie Gordon II', 14.5, -420)] }] },
    { key: 'draftkings', markets: [{ key: 'player_reception_yds_alternate', outcomes: [o('Mason Taylor', 24.5, -500)] }] }] }));
  m.set(liveLatestKey('e2'), JSON.stringify({ at: now - 20e3, bookmakers: [{ key: 'fanduel', markets: [{ key: 'player_rush_yds_alternate', outcomes: [o('X', 9.5, -210)] }] }] }));
  const asked = [];
  const deps = { index, props: async (eventId, markets, books) => { asked.push([eventId, markets, books]); return { payload: { bookmakers: [{ key: 'fanduel', markets: [{ key: 'player_reception_yds_alternate', outcomes: [o('Ollie Gordon II', 14.5, -450)] }] }] }, cost: 1 }; } };
  const legs = [{ game: 'g1', market: 'player_reception_yds_alternate' }, { game: 'g1', market: 'player_reception_yds_alternate' }, { game: 'g2', market: 'player_rush_yds_alternate' }, { game: 'old', market: 'player_rush_yds_alternate' }, { game: 'g1', market: 'h2h' }, { game: '../x', market: 'player_rush_yds' }];
  const r = await checkLiveLines(env, { book: 'fanduel', legs }, now, { deps });
  assert.deepEqual(asked, [['e1', 'player_reception_yds_alternate', 'fanduel']], 'one read: the one game not just read, the one market ticked, the one book');
  assert.deepEqual([r.ok, r.read, r.credits], [true, [{ game: 'g1', markets: 1, cost: 1 }], 1]);
  assert.deepEqual(r.skipped.map((x) => [x.game, x.reason]).sort(), [['g2', 'read moments ago'], ['old', 'not a game in its window']]);
  const latest = JSON.parse(m.get(liveLatestKey('e1')));
  assert.deepEqual(latest.bookmakers.find((b) => b.key === 'fanduel').markets[0].outcomes.map((x) => x.description), ['Ollie Gordon II'], 'the line FanDuel took down is off the board');
  assert.equal(latest.bookmakers.find((b) => b.key === 'draftkings').markets[0].outcomes.length, 1);
  assert.deepEqual([latest.at, latest.checks.fanduel], [now - 4 * 60e3, now], 'the game\'s own read time stands: the fast lane paces itself by it');
  assert.deepEqual([(await checkLiveLines(env, { book: 'fanduel', legs }, now + 10e3, { deps })).read, asked.length], [[], 1], 'asked again ten seconds on: the book was just checked');
  assert.equal((await checkLiveLines(env, { book: 'draftkings', legs }, now + 10e3, { deps })).read.length, 1, 'another book\'s check is its own');
  assert.deepEqual([(await liveCheckStatus(env)).credits, (await liveCheckStatus(env)).day], [2, '2026-11-29']);
  assert.equal((await checkLiveLines(env, { book: 'kalshi', legs }, now, { deps })).ok, false, 'a book with no live lines');
  assert.deepEqual((await checkLiveLines(env, { book: 'fanduel', legs: [] }, now, { deps })).read, []);
  // The day's cap, and the month's floor.
  const capped = await checkLiveLines({ ...env, LIVE_CHECK_DAILY_CREDITS: '2' }, { book: 'fanduel', legs }, now + 5 * 60e3, { deps });
  assert.deepEqual([capped.read, capped.skipped.find((x) => x.game === 'g1').reason], [[], 'the day\'s checks are spent']);
  m.set('live:fast', JSON.stringify({ day: '2026-11-29', remaining: 100 }));
  const low = await checkLiveLines(env, { book: 'fanduel', legs }, now + 5 * 60e3, { deps });
  assert.deepEqual([low.read, low.skipped[0].reason, asked.length], [[], 'credits low', 2], 'with the month\'s credits low nothing is read: the ticket goes on with the board there is');
});
