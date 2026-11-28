/**
 * Trends (docs/trends.js): every line on a game, both sides, with the
 * player's real hit rate at that number — the pure maths behind the
 * Trends tab. Pins the extraction (best registry price per side, one
 * entry per player + stat + number), the hit flags (a push counts for
 * neither side), the window rates, and the ordering.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractTrendLines, hitFlags, hitRate, trendRowsFor, sortTrends, overNeed, underNeed, isAltLine } from '../docs/trends.js';
import { buildTrends, buildLeagueChunk, runTrendsBuild, getTrends, STAMPS_VERSION, TRENDS_TTL_MINUTES, TREND_ENABLED_SPORTS, TREND_SPORTS, GAME_HOURS, trendDayKeys, MAX_GAMES_PER_TICK, trendGamesFor, TREND_TABS, isTrendKey, trendKeysOf, getTrendsGroup } from '../worker/src/trends.js';
import { gamelogStatIndex, NFL_TREND_MARKETS } from '../worker/src/football-props.js';
import { espnAbbr } from '../docs/team-logos.js';

// No network in these tests. A run reaches the odds feed and ESPN wherever a dependency is not stubbed (the events
// listing behind an empty slate, a game log), and what the feed answers with no key decided the result: every run
// after 2026-11-26 00:00 UTC wrote an odds diagnostic and skipped a build that the runs before it did not. Each test
// file is its own process, so this reaches nothing else.
globalThis.fetch = async (url) => { throw new Error(`no network in tests: ${String(url?.url ?? url).slice(0, 100)}`); };

const NOW = Date.parse('2026-10-22T15:00:00Z');
const ctx = { waitUntil: (p) => p };
const game = { eventId: 'n1', sportKey: 'basketball_nba', sportTitle: 'NBA', commenceMs: NOW + 5 * 3.6e6, home: 'New York Knicks', away: 'Boston Celtics' };
const markets = { player_points_alternate: { stat: 'points', label: 'Pts', marketLabel: 'Points' } };
const odds = {
  bookmakers: [
    { key: 'draftkings', title: 'DraftKings', markets: [{ key: 'player_points_alternate', outcomes: [
      { name: 'Over', description: 'Jalen Brunson', point: 24.5, price: -120 },
      { name: 'Under', description: 'Jalen Brunson', point: 24.5, price: -110 },
      { name: 'Over', description: 'Jalen Brunson', point: 19.5, price: -300 },
    ] }] },
    { key: 'fanduel', title: 'FanDuel', markets: [{ key: 'player_points_alternate', outcomes: [
      { name: 'Over', description: 'Jalen Brunson', point: 24.5, price: -115 },
      { name: 'Under', description: 'Jalen Brunson', point: 24.5, price: -118 },
    ] }] },
    { key: 'pinnacle', title: 'Pinnacle', markets: [{ key: 'player_points_alternate', outcomes: [
      { name: 'Over', description: 'Jalen Brunson', point: 24.5, price: 100 },
    ] }] },
  ],
};

test('every line on a game is extracted once per player, stat and number, with the best registry price per side', () => {
  const lines = extractTrendLines(odds, game, markets, { isRegistryBook: (k) => k !== 'pinnacle' });
  assert.equal(lines.length, 2);
  const main = lines.find((l) => l.point === 24.5);
  assert.equal(main.over[0].american, -115, 'FanDuel is the best Over; Pinnacle is not a book the reader can bet');
  assert.equal(main.over[0].book, 'FanDuel');
  assert.deepEqual(main.over.map((q) => q.bookKey), ['fanduel', 'draftkings'], 'every registry book, best first');
  assert.equal(main.under[0].american, -110);
  assert.equal(main.bookCount, 2);
  const alt = lines.find((l) => l.point === 19.5);
  assert.equal(alt.under, null, 'a line only priced one way has one side');
  assert.equal(alt.id, 'n1:points:jalen brunson:19.5');
  // A deep link on the outcome rides on its quote; a book without one carries null.
  const linked = { bookmakers: [{ key: 'draftkings', title: 'DraftKings', link: 'https://dk/book', markets: [{ key: 'player_points_alternate', link: 'https://dk/market', outcomes: [{ name: 'Over', description: 'Jalen Brunson', point: 24.5, price: -120, link: 'https://dk/slip?line=1' }] }] }, { key: 'fanduel', title: 'FanDuel', markets: [{ key: 'player_points_alternate', outcomes: [{ name: 'Over', description: 'Jalen Brunson', point: 24.5, price: -115 }] }] }] };
  const [line] = extractTrendLines(linked, game, markets);
  assert.equal(line.over.find((q) => q.bookKey === 'draftkings').link, 'https://dk/slip?line=1');
  assert.equal(line.over.find((q) => q.bookKey === 'fanduel').link, null);
});

test('hit flags: a .5 line splits cleanly, an integer line pushes on the number, and pushes count for neither side', () => {
  const rows = [30, 25, 24, 18, 26].map((value) => ({ value }));
  assert.deepEqual(hitFlags(rows, 24.5, 'over'), [1, 1, 0, 0, 1]);
  assert.deepEqual(hitFlags(rows, 24.5, 'under'), [0, 0, 1, 1, 0]);
  assert.deepEqual(hitFlags(rows, 24, 'over'), [1, 1, null, 0, 1]);
  assert.deepEqual(hitFlags(rows, 24, 'under'), [0, 0, null, 1, 0]);
  assert.equal(hitRate([1, 1, null, 0]), 0.667);
  assert.equal(hitRate([null]), null);
  assert.equal(hitRate([1, 0, 1, 1, 1, 0], 5), 0.8);
  assert.equal(overNeed(24.5), 25); assert.equal(overNeed(24), 25);
  assert.equal(underNeed(24.5), 24); assert.equal(underNeed(24), 23);
});

// 22 games: the first 18 this season, the last 4 last season; BOS every third game.
const rowsFor = (values) => values.map((value, i) => ({
  value, date: NOW - (i + 1) * 864e5, season: i < 18 ? 2026 : 2025, opponent: i % 3 === 0 ? 'BOS' : `OPP${i}`, atVs: i % 2 ? '@' : 'vs', score: 'W 110-100',
}));

test('a trend row per side carries every period — L5/L10/L20, each season, head-to-head — with counts, averages and medians, the streak, the last 20 games and every book', () => {
  const [line] = extractTrendLines(odds, game, markets, { isRegistryBook: (k) => k !== 'pinnacle' }).filter((l) => l.point === 24.5);
  const values = [31, 28, 22, 27, 30, 19, 26, 25, 33, 20, 24, 29, 27, 31, 26, 22, 28, 30, 25, 27, 21, 35];
  const rows = trendRowsFor({ ...line, team: 'NYK', athleteId: '1', headshot: 'h.png' }, rowsFor(values), { opponent: 'bos' });
  assert.equal(rows.length, 2);
  const over = rows.find((r) => r.side === 'over');
  assert.equal(over.selection, 'Jalen Brunson Over 24.5 Pts');
  assert.equal(over.team, 'NYK');
  assert.equal(over.opponent, 'bos');
  assert.equal(over.headshot, 'h.png');
  assert.equal(over.games, 22);
  assert.deepEqual(over.seasons, [2026, 2025]);
  assert.equal(over.rates.l5, 0.8);
  assert.equal(over.rates.l10, 0.7);
  assert.equal(over.rates.l20, 0.75);
  assert.deepEqual(over.periods.l5, { rate: 0.8, hits: 4, games: 5, avg: 27.6, median: 28 });
  assert.equal(over.periods.s2026.games, 18);
  assert.equal(over.periods.s2025.games, 4);
  assert.equal(over.rates.s2025, 0.75, '25, 27, 21, 35 — three of four');
  // Head-to-head: games 0, 3, 6, 9, 12, 15, 18, 21 — values 31, 27, 26, 20, 27, 22, 25, 35 — six of eight clear 24.5.
  assert.deepEqual(over.periods.h2h, { rate: 0.75, hits: 6, games: 8, avg: 26.6, median: 26.5 });
  assert.equal(over.streak, 2, 'two straight hits before the 22');
  assert.equal(over.series.length, 20);
  assert.deepEqual(over.series[0], { value: 31, hit: 1, date: NOW - 864e5, season: 2026, opponent: 'BOS', atVs: 'vs', score: 'W 110-100', result: undefined });
  assert.deepEqual(over.quotes.map((q) => q.bookKey), ['fanduel', 'draftkings']);
  const under = rows.find((r) => r.side === 'under');
  assert.equal(under.rates.l10, 0.3);
  assert.equal(under.american, -110);
  // No opponent known: the head-to-head period is empty rather than wrong.
  assert.equal(trendRowsFor(line, rowsFor(values))[0].periods.h2h.games, 0);
});

test('sorting: by hit rate in the chosen period, ties to the better price; by odds; by kickoff; either direction; no rate sinks', () => {
  const r = (id, l10, l5, decimal, commenceMs) => ({ id, rates: { l10, l5 }, decimal, commenceMs, periods: { l10: { games: 10 }, l5: { games: 5 } } });
  const rows = [r('a', 0.7, 1, 1.9, 3), r('b', 0.9, 0.6, 1.3, 1), r('c', 0.9, 0.6, 1.5, 2), r('d', null, null, 1.2, 0)];
  assert.deepEqual(sortTrends(rows).map((x) => x.id), ['c', 'b', 'a', 'd']);
  assert.deepEqual(sortTrends(rows, { dir: 'asc' }).map((x) => x.id), ['a', 'c', 'b', 'd'], 'ascending still sinks the rateless row');
  assert.deepEqual(sortTrends(rows, { window: 'l5' }).map((x) => x.id), ['a', 'c', 'b', 'd']);
  assert.deepEqual(sortTrends(rows, { by: 'odds' }).map((x) => x.id), ['a', 'c', 'b', 'd'], 'longest price first');
  assert.deepEqual(sortTrends(rows, { by: 'odds', dir: 'asc' }).map((x) => x.id), ['d', 'b', 'c', 'a'], 'heaviest favourite first');
  assert.deepEqual(sortTrends(rows, { by: 'date' }).map((x) => x.id), ['d', 'b', 'c', 'a'], 'soonest kickoff first');
});

test('NBA and NFL only, every NBA prop market; the NFL keeps its week-ahead spec, rebuilt twice a day', async () => {
  assert.deepEqual(TREND_ENABLED_SPORTS, ['basketball_nba', 'americanfootball_nfl', 'icehockey_nhl', 'soccer_epl', 'soccer_spain_la_liga', 'soccer_italy_serie_a', 'soccer_germany_bundesliga', 'soccer_france_ligue_one']);
  assert.equal(TREND_SPORTS.soccer_epl.title, 'Premier League');
  assert.ok(['player_shots', 'player_shots_on_target', 'player_assists', 'player_goals', 'player_shots_on_target_alternate'].every((k) => TREND_SPORTS.soccer_epl.markets[k]), 'shots, shots on target, assists and goals');
  assert.equal(TREND_SPORTS.icehockey_nhl.ttlMinutes, 480);
  assert.ok(['player_shots_on_goal', 'player_points', 'player_assists', 'player_goals', 'player_total_saves', 'player_total_saves_alternate', 'player_goals_alternate'].every((k) => TREND_SPORTS.icehockey_nhl.markets[k]), 'shots, points, assists, goals and saves, main and alternate');
  assert.equal(TREND_SPORTS.americanfootball_nfl.ttlMinutes, 720);
  assert.ok(['player_points', 'player_threes', 'player_points_rebounds_assists', 'player_blocks_steals', 'player_rebounds_assists_alternate'].every((k) => TREND_SPORTS.basketball_nba.markets[k]), 'main and alternate lines for every NBA stat');
  assert.equal(typeof TREND_SPORTS.basketball_nba.statRows, 'function');
  assert.deepEqual(trendDayKeys(NOW), ['2026-10-22', '2026-10-23'], 'today and tomorrow, ET');
  assert.equal(GAME_HOURS, 4);
  assert.ok(TREND_SPORTS.basketball_nba.priorGamelog && TREND_SPORTS.basketball_nba.headshot, 'the NBA reads last season and shows headshots too');
  assert.ok(TREND_SPORTS.icehockey_nhl.priorGamelog && TREND_SPORTS.icehockey_nhl.headshot);
  assert.equal(TREND_SPORTS.basketball_nba.headshot('123'), 'https://a.espncdn.com/i/headshots/nba/players/full/123.png');
  assert.ok(['player_pass_completions', 'player_rush_attempts', 'player_pass_tds', 'player_receptions_alternate'].every((k) => NFL_TREND_MARKETS[k]));
  const log = { names: ['completions', 'passingAttempts', 'passingYards', 'passingTouchdowns'], labels: ['CMP', 'ATT', 'YDS', 'TD'] };
  assert.equal(gamelogStatIndex(log, 'passCompletions'), 0);
  assert.equal(gamelogStatIndex(log, 'passAttempts'), 1);
  assert.equal(gamelogStatIndex(log, 'passTds'), 3);
  assert.equal(gamelogStatIndex({ names: ['rushingAttempts', 'rushingYards'], labels: ['CAR', 'YDS'] }, 'rushAttempts'), 0);
  // A Sunday game five days out is not today's or tomorrow's; a game that tipped off two hours ago still is; one over four hours ago is gone.
  const sunday = { id: 'f1', sport_key: 'americanfootball_nfl', commence_time: new Date(NOW + 5 * 24 * 3.6e6).toISOString() };
  const env = { POTD_KV: { async get() { return null; } } };
  assert.equal((await trendGamesFor('americanfootball_nfl', [sunday], env, ctx, NOW)).length, 0);
  const live = { id: 'f2', sport_key: 'americanfootball_nfl', commence_time: new Date(NOW - 2 * 3.6e6).toISOString() };
  const over = { id: 'f3', sport_key: 'americanfootball_nfl', commence_time: new Date(NOW - 5 * 3.6e6).toISOString() };
  assert.deepEqual((await trendGamesFor('americanfootball_nfl', [live, over], env, ctx, NOW)).map((g) => g.id), ['f2']);
  // Nothing caps the slate: every game inside the window is scanned, soonest first.
  const many = Array.from({ length: 25 }, (_, i) => ({ id: `f${i}`, sport_key: 'americanfootball_nfl', commence_time: new Date(NOW + (25 - i) * 3.6e6).toISOString() }));
  const got = await trendGamesFor('americanfootball_nfl', many, env, ctx, NOW);
  assert.equal(got.length, 25);
  assert.equal(got[0].id, 'f24', 'soonest first');
});

/* ---------------------------------------------------------------- */
/* The worker build                                                  */
/* ---------------------------------------------------------------- */

function makeKvStore() {
  const store = new Map();
  return { store, env: { POTD_KV: { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } } } };
}
const gamelog = {
  names: ['minutes', 'rebounds', 'assists', 'points'],
  events: Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`e${i}`, { gameDate: new Date(NOW - (i + 1) * 864e5).toISOString(), opponent: { abbreviation: 'BOS' }, atVs: '@' }])),
  seasonTypes: [{ displayName: '2026-27 Regular Season', categories: [{ events: Array.from({ length: 6 }, (_, i) => ({ eventId: `e${i}`, stats: ['34', '5', '7', String(20 + i * 2)] })) }] }],
};
const nbaGame = { id: 'n1', sport_key: 'basketball_nba', commence_time: new Date(NOW + 5 * 3.6e6).toISOString(), home_team: 'New York Knicks', away_team: 'Boston Celtics' };
const KNICKS = espnAbbr('basketball_nba', 'New York Knicks');
const deps = {
  probe: async () => 'espn probe: stubbed',
  fetchOdds: async () => odds,
  resolve: async (name, abbrs) => (abbrs[0] === KNICKS ? '3934672' : null),
  gamelog: async () => gamelog,
};

test('buildTrends builds one league\'s rows from the feed and the game logs, with the player\'s team, sorted by L10 hit rate; the chunk builder stores them', async () => {
  const { env } = makeKvStore();
  const payload = await buildLeagueChunk('basketball_nba', [nbaGame], env, ctx, NOW, { deps });
  assert.equal(payload.games, 1);
  assert.equal(payload.pending, 0);
  assert.equal(payload.rows.length, 3, 'two sides of the main line, one of the alternate');
  assert.ok(KNICKS, 'the league map knows the Knicks');
  assert.ok(payload.rows.every((r) => r.team === KNICKS.toUpperCase() && r.games === 6));
  assert.equal(payload.rows[0].rates.l10, 1, 'the alternate Over 19.5 lands every game and leads');
  assert.equal(payload.rows[0].point, 19.5);
  assert.equal(payload.rows[0].opponent, espnAbbr('basketball_nba', 'Boston Celtics').toUpperCase(), 'the other team is the head-to-head opponent');
  assert.equal(payload.rows[0].periods.h2h.games, 6, 'every logged game here was against Boston');
  assert.equal(payload.rows[0].athleteId, '3934672');
  const stored = await getTrends(env, 'basketball_nba');
  assert.equal(stored.builtAt, NOW);
  assert.equal(stored.rows.length, 3);
  assert.deepEqual(stored.stamps, { n1: NOW }, 'each game remembers when its rows were built');
  assert.deepEqual(await getTrends(env, 'icehockey_nhl'), { sportKey: 'icehockey_nhl', title: 'NHL', builtAt: null, games: 0, pending: 0, rows: [], stamps: {} });
  assert.equal(await getTrends(env, 'baseball_mlb'), null);
  // The prior season is asked for by the END year of the current log's name.
  const asked = [];
  const withPrior = { ...deps, gamelog: async (id, c, season) => { asked.push(season ?? 'current'); return gamelog; } };
  await buildTrends('basketball_nba', [nbaGame], env, ctx, NOW, { ...withPrior, priorGamelog: TREND_SPORTS.basketball_nba.priorGamelog });
  assert.deepEqual(asked, ['current'], 'the spec\'s prior reader goes through the real fetcher, which the test deps replace');
});

test('a big slate builds a few games per tick, merges into what is stored, and drops games once they start', async () => {
  const { env } = makeKvStore();
  const games = Array.from({ length: 8 }, (_, i) => ({ ...nbaGame, id: `g${i}`, commence_time: new Date(NOW + (i + 1) * 3.6e6).toISOString() }));
  const first = await buildLeagueChunk('basketball_nba', games, env, ctx, NOW, { deps });
  assert.equal(first.games, MAX_GAMES_PER_TICK);
  assert.equal(first.pending, 8 - MAX_GAMES_PER_TICK);
  assert.equal(first.rows.length, 3 * MAX_GAMES_PER_TICK);
  assert.deepEqual(Object.keys(first.stamps), games.slice(0, MAX_GAMES_PER_TICK).map((g) => g.id), 'soonest games first');
  const second = await buildLeagueChunk('basketball_nba', games, env, ctx, NOW + 15 * 60e3, { deps });
  assert.equal(second.games, 8);
  assert.equal(second.pending, 0);
  assert.equal(second.rows.length, 24, 'the first chunk\'s rows are kept beside the new ones');
  assert.equal(await buildLeagueChunk('basketball_nba', games, env, ctx, NOW + 30 * 60e3, { deps }), null, 'nothing due: every game is fresh');
  // Two hours on, the first two games have tipped off: their rows stay up through play, and nothing is rebuilt.
  assert.equal(await buildLeagueChunk('basketball_nba', games, env, ctx, NOW + 2 * 3.6e6 + 1, { deps }), null);
  assert.equal((await getTrends(env, 'basketball_nba')).rows.length, 24, 'a game in play keeps its rows');
  // Five hours on, the first game is over: its rows go.
  assert.equal(await buildLeagueChunk('basketball_nba', games, env, ctx, NOW + 5 * 3.6e6 + 1, { deps }), null);
  const trimmed = await getTrends(env, 'basketball_nba');
  assert.equal(trimmed.games, 7);
  assert.equal(trimmed.rows.length, 21);
  assert.ok(trimmed.rows.every((r) => r.eventId !== 'g0'));
  // Past the league's TTL the stale games rebuild (eight hours on, every game has tipped off but the chunk still refreshes what is left), oldest stamp first.
  const nbaTtl = TREND_SPORTS.basketball_nba.ttlMinutes;
  const later = games.map((g, i) => ({ ...g, commence_time: new Date(NOW + (nbaTtl + 60 + i) * 60e3).toISOString() }));
  const rebuilt = await buildLeagueChunk('basketball_nba', later, env, ctx, NOW + (nbaTtl + 1) * 60e3, { deps });
  assert.equal(rebuilt.games, 8, 'every game is live again at its new time');
  assert.equal(rebuilt.rows.length, 24, 'six games rebuilt beside the two still-fresh ones');
  assert.equal(rebuilt.stamps.g0, NOW + (nbaTtl + 1) * 60e3);
  assert.equal(rebuilt.pending, 0);
});

test('runTrendsBuild builds one league\'s chunk per tick, the league checked longest ago first, and leaves fresh ones alone', async () => {
  const { env } = makeKvStore();
  const opts = { fetchFullSlate: async () => [nbaGame], deps: { basketball_nba: deps }, enabled: ['americanfootball_nfl', 'basketball_nba', 'icehockey_nhl'] };
  const first = await runTrendsBuild(env, ctx, NOW, opts);
  // The NFL and NHL have no games in the slate and no events list reachable, so the NBA builds.
  assert.equal(first.skipped, false);
  assert.equal(first.sportKey, 'basketball_nba');
  assert.equal(first.rows, 3);
  assert.equal(first.pending, 0);
  const again = await runTrendsBuild(env, ctx, NOW + 10 * 60e3, opts);
  assert.equal(again.skipped, true);
  const nbaTtl = TREND_SPORTS.basketball_nba.ttlMinutes;
  const laterGame = { ...nbaGame, commence_time: new Date(NOW + (nbaTtl + 120) * 60e3).toISOString() };
  const later = await runTrendsBuild(env, ctx, NOW + (nbaTtl + 1) * 60e3, { ...opts, fetchFullSlate: async () => [laterGame] });
  assert.equal(later.skipped, false);
  assert.equal(later.sportKey, 'basketball_nba');
  // Two leagues with work: each tick takes the one checked longest ago, so they alternate.
  const t0 = NOW + 2 * (nbaTtl + 1) * 60e3;
  const tomorrow = new Date(t0 + 12 * 3.6e6).toISOString();
  const two = { ...opts, fetchFullSlate: async () => [{ ...nbaGame, id: 'n2', commence_time: tomorrow }, { ...nbaGame, id: 'h1', sport_key: 'icehockey_nhl', commence_time: tomorrow }], deps: { basketball_nba: deps, icehockey_nhl: deps } };
  const a = await runTrendsBuild(env, ctx, t0, two);
  const b = await runTrendsBuild(env, ctx, t0 + 15 * 60e3, two);
  assert.deepEqual([a.sportKey, b.sportKey].sort(), ['basketball_nba', 'icehockey_nhl']);
});

test('a build that throws is written down for /trends to show, and the next tick tries again', async () => {
  const { env } = makeKvStore();
  const broken = { ...deps, fetchOdds: async () => { throw new Error('feed down'); } };
  const r = await runTrendsBuild(env, ctx, NOW, { fetchFullSlate: async () => [nbaGame], deps: { basketball_nba: broken }, enabled: ['basketball_nba'] });
  assert.equal(r.skipped, true);
  assert.equal(r.reason, 'build failed');
  const stored = await getTrends(env, 'basketball_nba');
  assert.equal(stored.builtAt, null);
  assert.match(stored.lastError, /feed down/);
  const fixed = await runTrendsBuild(env, ctx, NOW + 60e3, { fetchFullSlate: async () => [nbaGame], deps: { basketball_nba: deps }, enabled: ['basketball_nba'] });
  assert.equal(fixed.skipped, false);
  assert.equal((await getTrends(env, 'basketball_nba')).lastError, null);
});

test('a build keeps a diagnostic trace, and a game whose build came up empty retries after 30 minutes instead of the full TTL', async () => {
  const { env } = makeKvStore();
  const noPlayers = { ...deps, resolve: async () => null, roster: async () => ({ athletes: [{ items: [{ displayName: 'Someone Else' }] }] }) };
  const payload = await buildLeagueChunk('basketball_nba', [nbaGame], env, ctx, NOW, { deps: noPlayers });
  assert.equal(payload.rows.length, 0);
  assert.equal(payload.games, 1);
  assert.ok(payload.diag.some((l) => /Jalen Brunson: no roster match/.test(l) && /sample \[Someone Else\]/.test(l)), payload.diag.join('\n'));
  assert.ok(payload.diag.some((l) => /2 lines, 1 players/.test(l)));
  assert.equal(payload.diag.at(-1), 'rows built: 0');
  const opts = { fetchFullSlate: async () => [nbaGame], deps: { basketball_nba: noPlayers }, enabled: ['basketball_nba'] };
  assert.equal((await runTrendsBuild(env, ctx, NOW + 10 * 60e3, opts)).skipped, true, 'ten minutes on, still fresh');
  const retried = await runTrendsBuild(env, ctx, NOW + 31 * 60e3, opts);
  assert.equal(retried.skipped, false, 'an empty build is retried after half an hour');
  const full = await buildTrends('basketball_nba', [nbaGame], env, ctx, NOW, deps);
  assert.equal(full.diag.at(-1), 'rows built: 3');
});

test('an unreachable game log names the fetch failure, so a subrequest limit reads as one', async () => {
  const { env } = makeKvStore();
  const fetchDiag = { lastError: 'Too many subrequests for /apis/common/v3/sports/basketball/nba/athletes/3934672/gamelog' };
  const payload = await buildTrends('basketball_nba', [nbaGame], env, ctx, NOW, { ...deps, gamelog: async () => null, fetchDiag });
  assert.equal(payload.rows.length, 0);
  assert.ok(payload.diag.some((l) => /game log unreachable \(Too many subrequests/.test(l)), payload.diag.join('\n'));
});

test('the build keeps its hands off the odds credits the boards need: a spent quota or a refused call holds it', async () => {
  const { trendsCreditHold, TRENDS_CREDIT_FLOOR } = await import('../worker/src/trends.js');
  const { env } = makeKvStore();
  assert.equal(await trendsCreditHold(env, NOW), null, 'nothing recorded yet: build');
  await env.POTD_KV.put('odds:diag', JSON.stringify({ at: NOW - 60e3, ok: false, status: 401, detail: 'OUT_OF_USAGE_CREDITS' }));
  assert.match(await trendsCreditHold(env, NOW), /refused its last call \(HTTP 401\)/);
  assert.equal(await trendsCreditHold(env, NOW + 15 * 60e3), null, 'a tick on, try again');
  await env.POTD_KV.put('odds:diag', JSON.stringify({ at: NOW, ok: true, status: 200, remaining: String(TRENDS_CREDIT_FLOOR - 1) }));
  assert.match(await trendsCreditHold(env, NOW), /odds credits left, under the/);
  await env.POTD_KV.put('odds:diag', JSON.stringify({ at: NOW, ok: true, status: 200, remaining: '48000' }));
  assert.equal(await trendsCreditHold(env, NOW), null);
  const opts = { fetchFullSlate: async () => [nbaGame], deps: { basketball_nba: deps }, enabled: ['basketball_nba'] };
  await env.POTD_KV.put('odds:diag', JSON.stringify({ at: NOW, ok: true, status: 200, remaining: '10' }));
  assert.equal((await runTrendsBuild(env, ctx, NOW, opts)).skipped, true);
  assert.equal(TREND_SPORTS.basketball_nba.ttlMinutes, 480);
});

test('stamps from an older build are dropped once: every live game is rebuilt on the first tick after the bump, then the stamps hold', async () => {
  const { env } = makeKvStore();
  const first = await buildLeagueChunk('basketball_nba', [nbaGame], env, ctx, NOW, { deps });
  assert.equal(first.stampsVersion, STAMPS_VERSION);
  assert.equal(await buildLeagueChunk('basketball_nba', [nbaGame], env, ctx, NOW + 60e3, { deps }), null, 'fresh stamps hold');
  // A record written before the bump: its games were stamped by a build that could not find anything.
  await env.POTD_KV.put(`trends:${nbaGame.sport_key}`, JSON.stringify({ ...first, stampsVersion: STAMPS_VERSION - 1 }));
  const rebuilt = await buildLeagueChunk('basketball_nba', [nbaGame], env, ctx, NOW + 2 * 60e3, { deps });
  assert.ok(rebuilt, 'the stale stamps are ignored and the game is rebuilt');
  assert.equal(rebuilt.stamps[nbaGame.id], NOW + 2 * 60e3);
  assert.equal(rebuilt.stampsVersion, STAMPS_VERSION);
});

test('the stored shape shares one series per player and stat, and every line gets its own back with the right hit flags', async () => {
  const { detachSeries, attachSeries, logKeyFor } = await import('../docs/trends.js');
  const { env } = makeKvStore();
  const built = await buildTrends('basketball_nba', [nbaGame], env, ctx, NOW, deps);
  assert.ok(built.rows.length >= 2);
  const { rows, logs } = detachSeries(built.rows);
  assert.ok(rows.every((r) => !('series' in r) && r.logKey === logKeyFor(r)));
  assert.ok(Object.keys(logs).length < rows.length, 'lines on the same player and stat share a log');
  assert.ok(Object.values(logs).every((games) => games.every((g) => !('hit' in g))), 'the flags are the line\'s, not the log\'s');
  const back = attachSeries(JSON.parse(JSON.stringify(rows)), JSON.parse(JSON.stringify(logs)));
  assert.deepEqual(back.map((r) => r.series), built.rows.map((r) => r.series), 'the round trip is exact, pushes included');
  assert.deepEqual(attachSeries([{ point: 1.5, side: 'over', statKey: 'x', playerName: 'nobody' }], logs)[0].series, [], 'a line with no log shows an empty series');
  const { env: kv } = makeKvStore();
  const stored = await buildLeagueChunk('basketball_nba', [nbaGame], kv, ctx, NOW, { deps });
  assert.ok(stored.logs && stored.rows.every((r) => r.logKey in stored.logs), 'the chunk stores the shared shape');
});

test('football posts the whole week: a Sunday game on a Wednesday is in the window, a game next Tuesday is not', async () => {
  const { env } = makeKvStore();
  const wed = Date.parse('2026-10-28T16:00:00Z');
  const game = (id, iso) => ({ id, sport_key: 'americanfootball_nfl', commence_time: iso, home_team: 'Detroit Lions', away_team: 'Minnesota Vikings' });
  const games = await trendGamesFor('americanfootball_nfl', [game('thu', '2026-10-30T00:15:00Z'), game('sun', '2026-11-01T18:00:00Z'), game('mon', '2026-11-03T01:15:00Z'), game('nextThu', '2026-11-06T01:15:00Z'), game('done', '2026-10-27T00:15:00Z')], env, ctx, wed);
  assert.deepEqual(games.map((g) => g.id), ['thu', 'sun', 'mon'], 'Thursday, Sunday and Monday night (which is Tuesday 01:15 UTC, still Monday in the East); not next week, not Monday\'s finished game');
});

test('extractTrendLines: PrizePicks is not quoted on an alternate market (a goblin or demon pays its own multiplier), only on a standard one', () => {
  const mk = { player_points: { stat: 'points', label: 'Pts', marketLabel: 'Points' }, player_points_alternate: { stat: 'points', label: 'Pts', marketLabel: 'Points (alt)' } };
  const o = { bookmakers: [
    { key: 'prizepicks', title: 'PrizePicks', markets: [
      { key: 'player_points', outcomes: [{ name: 'Over', description: 'Tre Jones', point: 9.5, price: -137 }] },
      { key: 'player_points_alternate', outcomes: [{ name: 'Over', description: 'Tre Jones', point: 5.5, price: -137 }] },
    ] },
    { key: 'draftkings', title: 'DraftKings', markets: [{ key: 'player_points_alternate', outcomes: [{ name: 'Over', description: 'Tre Jones', point: 5.5, price: -600 }] }] },
  ] };
  const lines = extractTrendLines(o, game, mk);
  const at = (point) => lines.find((l) => l.point === point);
  assert.deepEqual(at(9.5).over.map((q) => q.bookKey), ['prizepicks']);
  assert.deepEqual(at(5.5).over.map((q) => q.bookKey), ['draftkings']);
  assert.equal(isAltLine(at(5.5)), true);
  assert.equal(isAltLine(at(9.5)), false);
});

test('the soccer leagues read as one Soccer tab: rows side by side with their own league, best rates first, the logs merged', async () => {
  assert.deepEqual(TREND_TABS, ['basketball_nba', 'americanfootball_nfl', 'icehockey_nhl', 'soccer']);
  assert.ok(isTrendKey('soccer') && isTrendKey('soccer_epl') && !isTrendKey('soccer_mls'));
  assert.deepEqual(trendKeysOf('soccer').length, 5); assert.deepEqual(trendKeysOf('basketball_nba'), ['basketball_nba']);
  const store = new Map();
  const env = { POTD_KV: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); } } };
  const row = (sportKey, id, l20) => ({ id, sportKey, sportTitle: sportKey, playerName: id, athleteId: id, statKey: 'shots', point: 1.5, side: 'over', rates: { l20 }, periods: { l20: { rate: l20, hits: Math.round(l20 * 20), games: 20 } }, logKey: `${id}:shots` });
  store.set('trends:soccer_epl', JSON.stringify({ sportKey: 'soccer_epl', title: 'Premier League', builtAt: 10, checkedAt: 11, games: 2, pending: 1, rows: [row('soccer_epl', 'saka', 0.8)], logs: { 'saka:shots': [{ value: 3, date: 1 }] }, stamps: {} }));
  store.set('trends:soccer_spain_la_liga', JSON.stringify({ sportKey: 'soccer_spain_la_liga', title: 'La Liga', builtAt: 20, checkedAt: 21, games: 3, pending: 0, rows: [row('soccer_spain_la_liga', 'yamal', 0.95)], logs: { 'yamal:shots': [{ value: 4, date: 1 }] }, stamps: {} }));
  const g = await getTrendsGroup(env, 'soccer');
  assert.equal(g.sportKey, 'soccer'); assert.equal(g.title, 'Soccer');
  assert.deepEqual([g.builtAt, g.checkedAt, g.games, g.pending], [20, 21, 5, 1]);
  assert.deepEqual(g.rows.map((r) => [r.id, r.sportKey]), [['yamal', 'soccer_spain_la_liga'], ['saka', 'soccer_epl']], 'the better rate first, each row with its league');
  assert.ok(g.logs['saka:shots'] && g.logs['yamal:shots'], 'both logs ride along');
  assert.deepEqual(g.leagues.map((l) => [l.sportKey, l.rows]).filter((l) => l[1]), [['soccer_epl', 1], ['soccer_spain_la_liga', 1]]);
  assert.equal(await getTrendsGroup(env, 'nope'), null);
});

test('bestQuote is the longest price whatever order the quotes arrived in; sortQuotes lists them best first', async () => {
  const { bestQuote, sortQuotes } = await import('../docs/trends.js');
  const quotes = [{ book: 'Fanatics', bookKey: 'fanatics', american: -450, decimal: 1.2222 }, { book: 'DraftKings', bookKey: 'draftkings', american: -361, decimal: 1.277 }, { book: 'Caesars', bookKey: 'williamhill_us', american: -480, decimal: 1.2083 }];
  assert.equal(bestQuote(quotes).book, 'DraftKings');
  assert.deepEqual(sortQuotes(quotes).map((q) => q.book), ['DraftKings', 'Fanatics', 'Caesars']);
  assert.equal(bestQuote([{ book: 'A', american: -120 }, { book: 'B', american: 110 }]).book, 'B', 'American odds alone still rank');
  assert.equal(bestQuote([]), null);
});

test('a yes-or-no market reads as Over 0.5 on the player; a first-basket field is priced as chances that sum to one, the favorite at five stars', async () => {
  const { extractTrendLines, chanceRowsFor, legScore, sortTrends } = await import('../docs/trends.js');
  const game = { eventId: 'g1', sportKey: 'basketball_nba', sportTitle: 'NBA', commenceMs: 1, home: 'Boston Celtics', away: 'New York Knicks' };
  const markets = { player_first_basket: { stat: 'firstBasket', label: 'First basket', marketLabel: 'First Basket', yesNo: true, noLog: true }, player_anytime_td: { stat: 'anyTd', label: 'TD', marketLabel: 'Anytime Touchdown', yesNo: true } };
  const odds = { bookmakers: [
    { key: 'draftkings', title: 'DraftKings', markets: [{ key: 'player_first_basket', outcomes: [{ name: 'Yes', description: 'Jayson Tatum', price: 400 }, { name: 'Yes', description: 'Jalen Brunson', price: 500 }, { name: 'Yes', description: 'Payton Pritchard', price: 2000 }] }] },
    { key: 'fanduel', title: 'FanDuel', markets: [{ key: 'player_first_basket', outcomes: [{ name: 'Jayson Tatum', price: 450 }] }, { key: 'player_anytime_td', outcomes: [{ name: 'Yes', description: 'Saquon Barkley', price: -150 }, { name: 'No', description: 'Saquon Barkley', price: 120 }] }] },
  ] };
  const lines = extractTrendLines(odds, game, markets);
  const tatum = lines.find((l) => l.playerName === 'Jayson Tatum');
  assert.equal(tatum.point, 0.5); assert.equal(tatum.yesNo, true); assert.equal(tatum.noLog, true);
  assert.equal(tatum.over[0].american, 450, 'the player named as the outcome is a Yes; the best price leads');
  const td = lines.find((l) => l.playerName === 'Saquon Barkley');
  assert.equal(td.over[0].american, -150); assert.equal(td.under[0].american, 120, 'a No is the Under');
  const rows = chanceRowsFor(lines.filter((l) => l.statKey === 'firstBasket').map((l) => ({ ...l, team: 'BOS' })));
  assert.equal(rows.length, 3);
  const sum = rows.reduce((s, r) => s + r.prob, 0); assert.ok(Math.abs(sum - 1) < 0.01, `chances sum to one (${sum})`);
  const fav = rows.find((r) => r.playerName === 'Jayson Tatum');
  assert.equal(fav.fieldRank, 1); assert.equal(fav.fieldSize, 3); assert.equal(legScore(fav), 5);
  assert.equal(fav.selection, 'Jayson Tatum First Basket'); assert.equal(fav.side, 'over'); assert.equal(fav.yesNo, true);
  const long = rows.find((r) => r.playerName === 'Payton Pritchard');
  assert.ok(legScore(long) < 1.5, `a long shot ranks low (${legScore(long)})`);
  assert.equal(legScore({ ...fav, injury: { level: 'out' } }), 0);
  // By team: each side's field sums to one on its own.
  const byTeam = chanceRowsFor(lines.filter((l) => l.statKey === 'firstBasket').map((l) => ({ ...l, team: l.playerName === 'Jalen Brunson' ? 'NY' : 'BOS' })), { byTeam: true });
  assert.equal(byTeam.find((r) => r.playerName === 'Jalen Brunson').prob, 1);
  // On a sorted board a chance row keeps a place by its chance rather than sinking with no rate.
  const sorted = sortTrends([{ rates: { l20: 0.1 }, decimal: 2 }, fav, { rates: {}, decimal: 3 }], { window: 'l20' });
  assert.equal(sorted[0], fav);
});

test('suggestedUnits sizes a stake by confidence: by the chance when a model gives one, else by the Pixel score, half a unit to two', async () => {
  const { suggestedUnits } = await import('../docs/trends.js');
  assert.deepEqual([5, 4.7, 4.5, 4.2, 3.9, 3.5, 3, 0].map((score) => suggestedUnits({ score })), [2, 2, 1.5, 1.5, 1, 1, 0.5, 0.5]);
  assert.deepEqual([0.9, 0.8, 0.75, 0.7, 0.62, 0.6, 0.55].map((prob) => suggestedUnits({ prob })), [2, 2, 1.5, 1.5, 1, 1, 0.5]);
  assert.equal(suggestedUnits({ score: 5, prob: 0.55 }), 0.5, 'the chance wins over the score');
  assert.equal(suggestedUnits(), 0.5);
});

test('winLikelihood pulls the last-20 hit rate toward the price, as five more games, so a short log or a long price cannot read as a lock', async () => {
  const { winLikelihood, suggestedUnits } = await import('../docs/trends.js');
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} vs ${b}`);
  near(winLikelihood({ hits: 12, games: 14, american: -105 }), 0.766);
  near(winLikelihood({ hits: 16, games: 20, american: -270 }), 0.786);
  near(winLikelihood({ hits: 20, games: 20, american: -200 }), 0.933);
  near(winLikelihood({ hits: 0, games: 0, american: 150 }), 0.4);
  assert.equal(winLikelihood({ hits: 9, games: 10 }), 0.9, 'no price: the plain rate');
  assert.equal(winLikelihood(), null);
  assert.equal(suggestedUnits({ prob: winLikelihood({ hits: 0, games: 0, american: 150 }) }), 0.5, 'a plus-money line with no log is a half unit');
});

import { livePace, PACE_NEAR } from '../docs/trends.js';
test('livePace is PrizePicks\' pace: the line times the share of the game played is the target, the number over it the pace', () => {
  // The owner's own screenshot: 12.5 aces, 5 on the board, a target pace of 4.2, 119%.
  assert.deepEqual(livePace(5, 12.5, 0.336), { target: 4.2, pct: 119, level: 'ahead' });
  assert.deepEqual(livePace(8, 25, 0.5), { target: 12.5, pct: 64, level: 'behind' }, '8 of 25 at the half is well behind');
  assert.equal(livePace(11, 25, 0.5).level, 'near'); assert.ok(livePace(11, 25, 0.5).pct >= PACE_NEAR);
  assert.equal(livePace(12.5, 25, 0.5).pct, 100); assert.equal(livePace(12.5, 25, 0.5).level, 'ahead', 'dead on pace counts as on it');
  assert.equal(livePace(26, 25, 1.4).target, 25, 'overtime never asks for more than the line');
  assert.equal(livePace(3, 10, 0), null, 'no clock yet, no pace'); assert.equal(livePace(3, 0, 0.5), null); assert.equal(livePace(null, 10, 0.5), null);
  assert.equal(livePace(0, 10, 0.25).pct, 0);
});

test('hitFlags: "to record" a number counts the number itself and anything more, with no push', () => {
  const rows = [{ value: 15 }, { value: 14 }, { value: 22 }, { value: 0 }];
  assert.deepEqual(hitFlags(rows, 15, 'record'), [1, 0, 1, 0], 'to record 15: the game with exactly 15 counts');
  assert.deepEqual(hitFlags(rows, 15, 'over'), [null, 0, 1, 0], 'over 15: exactly 15 is a push');
  assert.deepEqual(hitFlags(rows, 14, 'over'), [1, null, 1, 0], 'what the owner had to type before: over 14');
  assert.deepEqual(hitFlags(rows, 14.5, 'record'), hitFlags(rows, 14.5, 'over'), 'on a half number the two agree');
  assert.deepEqual(hitFlags(rows, 0, 'record'), [1, 1, 1, 1]);
});

// --- PrizePicks goblins and demons (2026-11-28, the owner: "PrizePicks goblins are not on the website. Can we fix this") ---
import { pickemKind, PICKEM_WORDS } from '../docs/trends.js';

test('a PrizePicks alternate number is kept on its line as a goblin or a demon, never with a price; a number no sportsbook prices gets a line of its own', async () => {
  // Over: easier than the standard number is a goblin, harder a demon. Under: the other way round.
  assert.deepEqual([pickemKind('over', 1.5, 3.5), pickemKind('over', 4.5, 3.5), pickemKind('under', 1.5, 3.5), pickemKind('under', 4.5, 3.5), pickemKind('over', 1.5, undefined)], ['goblin', 'demon', 'demon', 'goblin', 'alt']);
  assert.deepEqual(Object.keys(PICKEM_WORDS), ['goblin', 'demon', 'alt']);

  const mk = { player_shots_on_goal: { stat: 'shots', label: 'SOG', marketLabel: 'Shots on Goal' }, player_shots_on_goal_alternate: { stat: 'shots', label: 'SOG', marketLabel: 'Shots on Goal' } };
  const pp = (point, name = 'Over', link = null) => ({ name, description: 'Kyle Connor', point, price: -137, ...(link ? { link } : {}) });
  const o = { bookmakers: [
    { key: 'prizepicks', title: 'PrizePicks', markets: [
      { key: 'player_shots_on_goal', outcomes: [pp(3.5), pp(3.5, 'Under')] },
      { key: 'player_shots_on_goal_alternate', outcomes: [pp(1.5, 'Over', 'https://app.prizepicks.com/?projections=1-o-1.5'), pp(2.5), pp(3.5), pp(4.5), pp(0.5), pp(1.5, 'Under'),
        // A player PrizePicks posts no standard number for.
        { name: 'Over', description: 'Cole Perfetti', point: 0.5, price: -137 }] },
    ] },
    { key: 'draftkings', title: 'DraftKings', markets: [{ key: 'player_shots_on_goal_alternate', outcomes: [{ name: 'Over', description: 'Kyle Connor', point: 1.5, price: -900 }, { name: 'Over', description: 'Kyle Connor', point: 4.5, price: 190 }] }] },
  ] };
  const lines = extractTrendLines(o, game, mk);
  const at = (point, name = 'Kyle Connor') => lines.find((l) => l.point === point && l.playerName === name);
  // The standard number is quoted as it always was, and is neither.
  assert.deepEqual([at(3.5).over.map((q) => [q.bookKey, q.american]), at(3.5).pickem], [[['prizepicks', -137]], undefined]);
  // A number a sportsbook prices too: the sportsbook's price stands alone, and the line is tagged.
  assert.deepEqual(at(1.5).over.map((q) => [q.bookKey, q.american]), [['draftkings', -900]], 'PrizePicks is never given a price on an alternate number');
  assert.deepEqual(at(1.5).pickem, { over: { bookKey: 'prizepicks', book: 'PrizePicks', kind: 'goblin', link: 'https://app.prizepicks.com/?projections=1-o-1.5' }, under: { bookKey: 'prizepicks', book: 'PrizePicks', kind: 'demon', link: null } });
  assert.equal(at(4.5).pickem.over.kind, 'demon');
  // Numbers no sportsbook prices: lines of their own, with no quotes at all.
  assert.deepEqual([at(2.5).over, at(2.5).under, at(2.5).bookCount, at(2.5).pickem.over.kind], [null, null, 0, 'goblin']);
  assert.equal(at(0.5).pickem.over.kind, 'goblin');
  assert.equal(at(0.5, 'Cole Perfetti').pickem.over.kind, 'alt', 'no standard number to measure it against');
  for (const l of lines) for (const q of [...(l.over ?? []), ...(l.under ?? [])]) assert.ok(q.bookKey !== 'prizepicks' || l.point === 3.5, 'the flat price is on the standard number only');

  // The rows: a priced line carries the tag beside its price; an unpriced one is a row with no price, marked as such.
  const log = [2, 2, 2, 2, 9, 1, 3, 4].map((value, i) => ({ value, season: 2027, date: NOW - i * 864e5, opponent: 'NJ' }));
  const priced = trendRowsFor(at(1.5), log);
  assert.deepEqual(priced.map((r) => [r.side, r.american, r.bookKey, r.pickem?.kind, r.pickemOnly, r.quotes.length]), [['over', -900, 'draftkings', 'goblin', undefined, 1], ['under', null, null, 'demon', true, 0]]);
  const only = trendRowsFor(at(2.5), log);
  assert.deepEqual(only.map((r) => [r.side, r.american, r.decimal, r.book, r.pickem.kind, r.pickemOnly, r.rates.l5]), [['over', null, null, null, 'goblin', true, 0.2]]);
  assert.equal(priced[0].rates.l5, 1, 'and the hit rate is the line\'s own, whoever posts it');
  assert.equal(trendRowsFor(at(3.5), log)[0].pickem, undefined);

  // Stored: everything that prices a line reads the board without the unpriced rows; the Trends tab asks for them.
  const store = new Map();
  const env = { POTD_KV: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); } } };
  store.set('trends:icehockey_nhl', JSON.stringify({ sportKey: 'icehockey_nhl', title: 'NHL', builtAt: 1, rows: [...priced, ...only], logs: {}, stamps: {} }));
  assert.deepEqual((await getTrends(env, 'icehockey_nhl')).rows.map((r) => r.id), [priced[0].id]);
  assert.deepEqual((await getTrends(env, 'icehockey_nhl', { pickem: true })).rows.map((r) => r.id), [priced[0].id, priced[1].id, only[0].id]);
  assert.ok(STAMPS_VERSION >= 9, 'and every stored game is rebuilt to carry them');
});

test('a build keeps the goblins and demons of a game through the next build of another game', async () => {
  const store = new Map();
  const env = { POTD_KV: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); } } };
  const row = (id, eventId, over = {}) => ({ id, eventId, sportKey: 'icehockey_nhl', playerName: id, athleteId: id, statKey: 'shots', point: 1.5, side: 'over', commenceMs: NOW + 3600e3, rates: { l20: 0.9 }, periods: { l20: { rate: 0.9, hits: 18, games: 20 } }, quotes: [{ american: -200, decimal: 1.5, bookKey: 'draftkings', book: 'DraftKings' }], american: -200, decimal: 1.5, logKey: `${id}:shots`, ...over });
  store.set('trends:icehockey_nhl', JSON.stringify({ sportKey: 'icehockey_nhl', title: 'NHL', builtAt: NOW - 60e3, stampsVersion: STAMPS_VERSION, stamps: { g1: NOW - 60e3 }, pending: 1,
    rows: [row('a', 'g1'), row('b', 'g1', { pickemOnly: true, pickem: { kind: 'goblin', bookKey: 'prizepicks', book: 'PrizePicks', link: null }, quotes: [], american: null, decimal: null })], logs: { 'a:shots': [{ value: 3, date: 1 }], 'b:shots': [{ value: 2, date: 1 }] } }));
  // Nothing is due (the one game was just built): the stored board is tidied and written back, the unpriced row with it.
  const events = [{ id: 'g1', sport_key: 'icehockey_nhl', commence_time: new Date(NOW + 3600e3).toISOString(), home_team: 'New Jersey Devils', away_team: 'Winnipeg Jets' }];
  await buildLeagueChunk('icehockey_nhl', events, env, ctx, NOW);
  const after = JSON.parse(store.get('trends:icehockey_nhl'));
  assert.deepEqual(after.rows.map((r) => [r.id, Boolean(r.pickemOnly)]), [['a', false], ['b', true]]);
});

test('a league owed a rebuild goes first, the one that plays soonest at the head, and keeps its place until it is whole; one whose last build failed takes its ordinary turn', async () => {
  const { env, store } = makeKvStore();
  const at = (h) => new Date(NOW + h * 3.6e6).toISOString();
  const row = (id, eventId, sportKey, h) => ({ id, eventId, sportKey, playerName: id, athleteId: id, statKey: 'points', point: 9.5, side: 'over', commenceMs: NOW + h * 3.6e6, rates: { l20: 0.9 }, periods: { l20: { rate: 0.9, hits: 18, games: 20 } }, quotes: [{ american: -200, decimal: 1.5, bookKey: 'draftkings', book: 'DraftKings' }], american: -200, decimal: 1.5, logKey: `${id}:points` });
  // Eight NHL games tonight and one NBA game tomorrow, both boards from before this build's version; the NBA was checked longer ago, so it used to go first.
  const nhl = Array.from({ length: 8 }, (_, i) => ({ ...nbaGame, id: `h${i}`, sport_key: 'icehockey_nhl', commence_time: at(4 + i / 10) }));
  const nba = [{ ...nbaGame, id: 'n9', commence_time: at(20) }];
  store.set('trends:icehockey_nhl', JSON.stringify({ sportKey: 'icehockey_nhl', title: 'NHL', builtAt: NOW - 60e3, checkedAt: NOW - 60e3, stampsVersion: STAMPS_VERSION - 1, stamps: Object.fromEntries(nhl.map((g) => [g.id, NOW - 60e3])), pending: 0, rows: nhl.map((g) => row(`r${g.id}`, g.id, 'icehockey_nhl', 4)), logs: {} }));
  store.set('trends:basketball_nba', JSON.stringify({ sportKey: 'basketball_nba', title: 'NBA', builtAt: NOW - 3600e3, checkedAt: NOW - 3600e3, stampsVersion: STAMPS_VERSION - 1, stamps: { n9: NOW - 3600e3 }, pending: 0, rows: [row('rn9', 'n9', 'basketball_nba', 20)], logs: {} }));
  const opts = { fetchFullSlate: async () => [...nba, ...nhl], deps: { basketball_nba: deps, icehockey_nhl: deps }, enabled: ['basketball_nba', 'icehockey_nhl'] };
  const ticks = [];
  for (let i = 0; i < 4; i++) { const r = await runTrendsBuild(env, ctx, NOW + i * 5 * 60e3, opts); ticks.push(r.skipped ? 'none' : `${r.sportKey}:${r.pending}`); }
  assert.deepEqual(ticks, ['icehockey_nhl:2', 'icehockey_nhl:0', 'basketball_nba:0', 'none'], 'tonight\'s slate first and finished, then tomorrow\'s, then nothing is owed');
  assert.equal(JSON.parse(store.get('trends:icehockey_nhl')).stampsVersion, STAMPS_VERSION);

  // A league whose build keeps failing is not held at the front: the other league still gets its turn.
  const two = makeKvStore();
  two.store.set('trends:icehockey_nhl', JSON.stringify({ sportKey: 'icehockey_nhl', title: 'NHL', builtAt: NOW - 60e3, checkedAt: NOW - 60e3, stampsVersion: STAMPS_VERSION - 1, stamps: {}, pending: 0, rows: [row('rh0', 'h0', 'icehockey_nhl', 4)], logs: {} }));
  two.store.set('trends:basketball_nba', JSON.stringify({ sportKey: 'basketball_nba', title: 'NBA', builtAt: NOW - 3600e3, checkedAt: NOW - 3600e3, stampsVersion: STAMPS_VERSION - 1, stamps: {}, pending: 0, rows: [row('rn9', 'n9', 'basketball_nba', 20)], logs: {} }));
  const broken = { ...deps, fetchOdds: async () => { throw new Error('odds are down'); } };
  const failing = { fetchFullSlate: async () => [...nba, nhl[0]], deps: { basketball_nba: deps, icehockey_nhl: broken }, enabled: ['basketball_nba', 'icehockey_nhl'] };
  const first = await runTrendsBuild(two.env, ctx, NOW, failing);
  assert.deepEqual([first.sportKey, first.reason], ['icehockey_nhl', 'build failed']);
  const second = await runTrendsBuild(two.env, ctx, NOW + 5 * 60e3, failing);
  assert.deepEqual([second.skipped, second.sportKey], [false, 'basketball_nba']);
});

test('while leagues are owed a rebuild, a tick whose chunk was a cheap one goes on to the next chunks: three at most, the league in hand first', async () => {
  const { chunkWasCheap, MAX_OWED_CHUNKS_PER_TICK } = await import('../worker/src/trends.js');
  assert.equal(MAX_OWED_CHUNKS_PER_TICK, 3);
  assert.equal(chunkWasCheap({ diag: ['espn probe: roster 403', 'espn bundle: 4 of 4 teams, 103 players, oldest 12.5h'] }), true);
  assert.equal(chunkWasCheap({ diag: ['espn bundle: 3 of 4 teams, 80 players, oldest 2h'] }), false, 'a team the bundle does not hold sends the build to ESPN: that chunk has the tick to itself');
  assert.equal(chunkWasCheap({ diag: ['espn bundle: 0 of 0 teams'] }), false);
  assert.equal(chunkWasCheap({ diag: [] }), false);
  assert.equal(chunkWasCheap(null), false);

  const at = (h) => new Date(NOW + h * 3.6e6).toISOString();
  const row = (id, eventId, sportKey, h) => ({ id, eventId, sportKey, playerName: id, athleteId: id, statKey: 'points', point: 9.5, side: 'over', commenceMs: NOW + h * 3.6e6, rates: { l20: 0.9 }, periods: { l20: { rate: 0.9, hits: 18, games: 20 } }, quotes: [{ american: -200, decimal: 1.5, bookKey: 'draftkings', book: 'DraftKings' }], american: -200, decimal: 1.5, logKey: `${id}:points` });
  const seed = (store, nhlCount) => {
    const nhl = Array.from({ length: nhlCount }, (_, i) => ({ ...nbaGame, id: `h${i}`, sport_key: 'icehockey_nhl', commence_time: at(4 + i / 10) }));
    const nba = [{ ...nbaGame, id: 'n9', commence_time: at(20) }];
    store.set('trends:icehockey_nhl', JSON.stringify({ sportKey: 'icehockey_nhl', title: 'NHL', builtAt: NOW - 60e3, checkedAt: NOW - 60e3, stampsVersion: STAMPS_VERSION - 1, stamps: {}, pending: 0, rows: nhl.map((g) => row(`r${g.id}`, g.id, 'icehockey_nhl', 4)), logs: {} }));
    store.set('trends:basketball_nba', JSON.stringify({ sportKey: 'basketball_nba', title: 'NBA', builtAt: NOW - 3600e3, checkedAt: NOW - 3600e3, stampsVersion: STAMPS_VERSION - 1, stamps: {}, pending: 0, rows: [row('rn9', 'n9', 'basketball_nba', 20)], logs: {} }));
    return { fetchFullSlate: async () => [...nba, ...nhl], deps: { basketball_nba: deps, icehockey_nhl: deps }, enabled: ['basketball_nba', 'icehockey_nhl'] };
  };

  // Eight NHL games and one NBA game, every chunk a cheap one: the whole of it in one tick.
  const a = makeKvStore();
  const optsA = { ...seed(a.store, 8), chain: () => true };
  const one = await runTrendsBuild(a.env, ctx, NOW, optsA);
  assert.deepEqual([one.sportKey, one.pending, one.more.map((m) => `${m.sportKey}:${m.pending}`)], ['icehockey_nhl', 2, ['icehockey_nhl:0', 'basketball_nba:0']]);
  assert.equal((await runTrendsBuild(a.env, ctx, NOW + 5 * 60e3, optsA)).skipped, true, 'and nothing is owed after it');

  // Twenty games: three chunks a tick, no more.
  const b = makeKvStore();
  const big = await runTrendsBuild(b.env, ctx, NOW, { ...seed(b.store, 20), chain: () => true });
  assert.deepEqual([big.pending, big.more.map((m) => `${m.sportKey}:${m.pending}`)], [14, ['icehockey_nhl:8', 'icehockey_nhl:2']]);

  // A chunk that was not a cheap one has the tick to itself, as before.
  const c = makeKvStore();
  const plain = await runTrendsBuild(c.env, ctx, NOW, seed(c.store, 8));
  assert.deepEqual([plain.sportKey, plain.pending, plain.more], ['icehockey_nhl', 2, undefined]);

  // A further chunk that fails is left for the next tick: the first one stands and nothing is written down against the league.
  const d = makeKvStore();
  let calls = 0;
  const flaky = { ...deps, fetchOdds: async (...args) => { if (++calls > 6) throw new Error('odds are down'); return deps.fetchOdds(...args); } };
  const opts = seed(d.store, 8);
  const part = await runTrendsBuild(d.env, ctx, NOW, { ...opts, deps: { ...opts.deps, icehockey_nhl: flaky }, chain: () => true });
  assert.deepEqual([part.skipped, part.sportKey, part.pending, part.more], [false, 'icehockey_nhl', 2, undefined]);
  assert.equal(JSON.parse(d.store.get('trends:icehockey_nhl')).lastError, null);
});

test('with no standard number posted for the player, a goblin or demon is told by the sportsbooks\' price on the same side, and by the player\'s other numbers', async () => {
  const { pickemKindByPrice, pickemOf } = await import('../docs/trends.js');
  assert.deepEqual([-650, -150, -149, -110, 105, 110, 300, null, undefined].map(pickemKindByPrice), ['goblin', 'goblin', 'alt', 'alt', 'alt', 'demon', 'demon', 'alt', 'alt']);

  const mk = { player_shots_on_goal: { stat: 'shots', label: 'SOG', marketLabel: 'Shots on Goal' }, player_shots_on_goal_alternate: { stat: 'shots', label: 'SOG', marketLabel: 'Shots on Goal' } };
  const pp = (name, point, side = 'Over') => ({ name: side, description: name, point, price: -137 });
  const dk = (name, point, price, side = 'Over') => ({ name: side, description: name, point, price });
  const o = { bookmakers: [
    // PrizePicks posts no standard number for either player: every number of theirs is an alternate.
    { key: 'prizepicks', title: 'PrizePicks', markets: [{ key: 'player_shots_on_goal_alternate', outcomes: [pp('Kyle Connor', 0.5), pp('Kyle Connor', 1.5), pp('Kyle Connor', 2.5), pp('Kyle Connor', 3.5), pp('Kyle Connor', 4.5), pp('Kyle Connor', 5.5), pp('Lane Hutson', 0.5), pp('Lane Hutson', 1.5, 'Under')] }] },
    { key: 'draftkings', title: 'DraftKings', markets: [{ key: 'player_shots_on_goal_alternate', outcomes: [dk('Kyle Connor', 1.5, -650), dk('Kyle Connor', 2.5, -120), dk('Kyle Connor', 4.5, 240), dk('Lane Hutson', 1.5, -400, 'Under')] }] },
    { key: 'betmgm', title: 'BetMGM', markets: [{ key: 'player_shots_on_goal_alternate', outcomes: [dk('Kyle Connor', 1.5, -500)] }] },
  ] };
  const lines = extractTrendLines(o, game, mk);
  const kind = (name, point, side = 'over') => lines.find((l) => l.playerName === name && l.point === point).pickem[side].kind;
  assert.equal(kind('Kyle Connor', 1.5), 'goblin', 'well odds-on at the sportsbooks');
  assert.equal(kind('Kyle Connor', 0.5), 'goblin', 'no sportsbook prices it, and it is an easier number than one of his goblins');
  assert.equal(kind('Kyle Connor', 2.5), 'alt', 'near even money says nothing either way');
  assert.equal(kind('Kyle Connor', 3.5), 'alt', 'between a goblin and a demon, with no price');
  assert.equal(kind('Kyle Connor', 4.5), 'demon');
  assert.equal(kind('Kyle Connor', 5.5), 'demon', 'a harder number than one of his demons');
  assert.equal(kind('Lane Hutson', 1.5, 'under'), 'goblin');
  assert.equal(kind('Lane Hutson', 0.5), 'alt', 'nothing to go by');

  // A board built before this: the kind stored is 'alt', and the row's own sportsbook prices settle it when it is shown.
  const stored = { pickem: { kind: 'alt', link: 'x', bookKey: 'prizepicks', book: 'PrizePicks' }, quotes: [{ american: -650, decimal: 1.154, bookKey: 'draftkings' }, { american: -500, decimal: 1.2, bookKey: 'betmgm' }] };
  assert.deepEqual([pickemOf(stored).kind, pickemOf(stored).link], ['goblin', 'x']);
  assert.equal(pickemOf({ pickem: { kind: 'alt' }, quotes: [{ american: 180, decimal: 2.8, bookKey: 'fanduel' }] }).kind, 'demon');
  assert.equal(pickemOf({ pickem: { kind: 'alt' }, quotes: [] }).kind, 'alt');
  assert.equal(pickemOf({ pickem: { kind: 'alt' }, quotes: [{ american: -137, decimal: 1.73, bookKey: 'prizepicks' }] }).kind, 'alt', 'PrizePicks\' own flat price says nothing');
  assert.equal(pickemOf({ pickem: { kind: 'demon' }, quotes: [{ american: -650, decimal: 1.154, bookKey: 'draftkings' }] }).kind, 'demon', 'a kind measured against the standard number stands');
  assert.equal(pickemOf({ quotes: [] }), null);
});
