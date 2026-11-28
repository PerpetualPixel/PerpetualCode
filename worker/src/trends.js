/**
 * Trends — the worker side of docs/trends.js. Once every few hours per
 * league, every player-prop line on the day's games is pulled from the
 * odds feed, each player's current-season game log from ESPN, and the
 * rows (hit rate per window, per-game bars, best price) are stored in KV
 * for /trends to serve instantly. The browser does the filtering and
 * sorting; the worker only builds.
 *
 * Cost: one per-event odds call per game (the alternate markets, which
 * carry every line) — about 3 credits a game, so a 10-game NBA night is
 * ~30 credits a build and ~8 builds a day at TRENDS_TTL_MINUTES. Every
 * ESPN call is free and cached. The build runs inside the scheduled tick,
 * one league per tick, and is bounded by MAX_GAMES and MAX_PLAYERS_PER_GAME
 * so it never nears the Workers subrequest limit.
 */

import { bookIdFor } from '../../docs/engine.js';
import { espnAbbr } from '../../docs/team-logos.js';
import { seasonColumnRows } from '../../docs/prop-legs.js';
import { ODDS_DIAG_KEY } from './odds.js';
import { etParts, etDatePlusDays } from './potd.js';
import { probeEspn } from './espn-search.js';
import { loadBundleTeams, bundleDeps, bundleLine } from './espn-bundle.js';
import { extractTrendLines, trendRowsFor, chanceRowsFor, sortTrends, nflWeekDates, detachSeries, attachSeries } from '../../docs/trends.js';
import { normalizeName as normalizeNflName } from '../../docs/nfl-props.js';
import { normalizeName as normalizeNbaName } from '../../docs/wnba-props.js';
import { normalizeName as normalizeNhlName } from '../../docs/nhl-props.js';
import {
  NFL_SPORT_KEY, NFL_TREND_MARKETS, NFL_TREND_MARKET_PARAMS, nflStatRows, fetchNflAltProps, resolveNflAthleteId, fetchNflGamelog, gamelogStatIndex, nflHeadshotUrl, fetchNflRoster,
  fetchDiag as nflFetchDiag,
} from './football-props.js';
import {
  NBA_TREND_MARKETS, fetchNbaTrendProps, resolveAthleteId, fetchBasketballGamelog, basketballStatIndex, basketballStatRows, basketballHeadshotUrl,
  fetchDiag as nbaFetchDiag,
} from './basketball-props.js';
import {
  NHL_SPORT_KEY, NHL_PROP_MARKETS, NHL_ALT_MARKETS, fetchNhlProps, resolveNhlAthleteId, fetchNhlGamelog, nhlStatIndex, nhlHeadshotUrl,
  fetchDiag as nhlFetchDiag,
} from './hockey-props.js';
import { seasonYearOf } from '../../docs/prop-legs.js';
import { soccerSpec, SOCCER_PROP_KEYS } from './soccer-props.js';
import { listLeagueGames } from './prop-legs.js';

/** How long a game's rows are served before the tick rebuilds them (a league may set its own). */
export const TRENDS_TTL_MINUTES = 180;
/**
 * A game stays on the tab through play and leaves this long after tip-off
 * (2026-10-27 direction: props before and during games, gone once the
 * game is over): the longest NBA or NFL game is done inside four hours.
 * No scores call is spent to know it.
 */
export const GAME_HOURS = 4;
/** The two ET dates a game may fall on to be shown: today and tomorrow. */
export function trendDayKeys(now) {
  return [etParts(now).date, etDatePlusDays(now, 1)];
}
/**
 * How many games one tick builds. A game costs one odds call plus a
 * roster and two game logs per player, so six games is a few hundred
 * subrequests — well inside the Workers limit — and a 25-game night
 * fills in over a handful of ticks rather than failing as one.
 */
export const MAX_GAMES_PER_TICK = 6;
/**
 * The leagues Trends builds and shows: NBA, NFL and, since 2026-11-03
 * ("toggle NHL on too: shots on goal, saves, points"), NHL. NBA first: it
 * is the league the tab opens on when more than one has rows.
 */
export const TREND_ENABLED_SPORTS = ['basketball_nba', NFL_SPORT_KEY, NHL_SPORT_KEY, ...SOCCER_PROP_KEYS];
/**
 * The tabs the client shows: the soccer leagues build one at a time but
 * read as one "Soccer" group (2026-11-03: "just put soccer and have it
 * all in there"), its rows carrying their own league.
 */
export const TREND_GROUPS = { soccer: { title: 'Soccer', keys: SOCCER_PROP_KEYS } };
export const TREND_TABS = ['basketball_nba', NFL_SPORT_KEY, NHL_SPORT_KEY, 'soccer'];
/** A key the routes answer for: a built league, or a group of them. */
export const isTrendKey = (key) => TREND_ENABLED_SPORTS.includes(key) || Object.hasOwn(TREND_GROUPS, key);
/** The built leagues behind a key: the group's, or the key itself. */
export const trendKeysOf = (key) => TREND_GROUPS[key]?.keys ?? [key];
export const MAX_PLAYERS_PER_GAME = 40;
/** Rows with fewer logged games than this have no rate worth sorting on. */
const MIN_GAMES = 3;
/** A game whose build found no rows is tried again this soon, rather than after the league's full TTL. */
export const RETRY_EMPTY_MINUTES = 30;
/**
 * Stamps written by an older build are dropped once, so every game is
 * rebuilt on the first tick after a deploy that changes what a build can
 * find. Bumped 2026-10-27: builds that failed on the spent key, and on
 * the refused roster path, had stamped their games as tried for hours.
 */
// 6 (2026-11-08): the anytime touchdown and first-basket markets joined the feeds, so every stored game is rebuilt to carry them; 7 the same day for rushing plus receiving yards; 8 (2026-11-12) so every NBA row carries the player's minutes for the Slip Check.
// 9 (2026-11-28): PrizePicks' goblin and demon numbers are kept on the lines (docs/trends.js extractTrendLines), so every stored game is rebuilt to carry them.
export const STAMPS_VERSION = 9;
/** How many diagnostic lines a build keeps for /trends to show. */
const MAX_DIAG = 60;
/**
 * Lines kept per league, the best hit rates first. The series is shared
 * per player and stat (docs/trends.js's detachSeries), so a line is a
 * couple of kilobytes and six thousand sit well inside a KV value.
 */
const MAX_ROWS = 6000;
const KV_TTL_SECONDS = 86400 * 2;

const NBA_KEY = 'basketball_nba';

/** Each league's own feed, roster and game-log readers. */
export const TREND_SPORTS = {
  [NFL_SPORT_KEY]: {
    title: 'NFL',
    markets: NFL_TREND_MARKETS,
    // A football week is one slate: lines for Sunday post by Tuesday, so
    // the whole week is scanned and refreshed every six hours — lines move
    // on injury news, and six hours keeps a Sunday row from quoting
    // Tuesday's number.
    // The whole week's games, Tuesday to Monday (trendGamesFor's
    // nflWeekDates), rebuilt twice a day: a full week at 8 markets a
    // game is about 110 credits a build.
    ttlMinutes: 720,
    normalizeName: normalizeNflName,
    fetchOdds: async (eventId, env, ctx) => { for (const markets of NFL_TREND_MARKET_PARAMS) { const odds = await fetchNflAltProps(eventId, env, ctx, markets); if (odds) return odds; } return null; },
    // The anytime touchdown sums the rushing and receiving scores game by game.
    statRows: (log, statKey) => nflStatRows(log, statKey, { allSeasons: true }),
    resolve: (name, abbrs, ctx) => resolveNflAthleteId(name, abbrs, ctx),
    gamelog: (athleteId, ctx) => fetchNflGamelog(athleteId, ctx),
    // Last season too, so L20 and the prior-season period can reach back
    // past September the way every prop tool's do. A football season year
    // is the year it kicks off in, so "last season" is simply year - 1.
    priorGamelog: (athleteId, ctx, now) => fetchNflGamelog(athleteId, ctx, new Date(now).getUTCFullYear() - 1),
    headshot: nflHeadshotUrl,
    roster: (abbr, ctx) => fetchNflRoster(abbr, ctx),
    fetchDiag: nflFetchDiag,
    statIndex: gamelogStatIndex,
  },
  [NBA_KEY]: {
    title: 'NBA',
    // Today's and tomorrow's games (trendGamesFor), rebuilt three times a
    // day: 23 markets a game is 23 credits a game per build, and the
    // month's credits ran out on 2026-10-25 building every three hours.
    ttlMinutes: 480,
    markets: NBA_TREND_MARKETS,
    normalizeName: normalizeNbaName,
    fetchOdds: (eventId, env, ctx) => fetchNbaTrendProps(eventId, env, ctx),
    // Threes, field goals and the combined stats are not one column of the
    // log: basketballStatRows reads the made count of a "made-attempted"
    // column and sums a combo's parts game by game.
    statRows: (log, statKey) => basketballStatRows(log, statKey, { allSeasons: true }),
    minutes: (log) => basketballStatRows(log, 'minutes', { allSeasons: true }),
    resolve: (name, abbrs, ctx) => resolveAthleteId(NBA_KEY, name, abbrs, ctx),
    gamelog: (athleteId, ctx) => fetchBasketballGamelog(NBA_KEY, athleteId, ctx),
    // ESPN keys a basketball season by the year it ENDS (2025-26 is
    // season=2026), and names it "2026-27": the first year in the current
    // log's name is exactly the prior season's key.
    priorGamelog: (athleteId, ctx, now, log) => { const y = seasonYearOf(log?.seasonTypes?.[0]?.displayName); return y ? fetchBasketballGamelog(NBA_KEY, athleteId, ctx, y) : null; },
    headshot: (athleteId) => basketballHeadshotUrl(NBA_KEY, athleteId),
    statIndex: basketballStatIndex,
    fetchDiag: nbaFetchDiag,
  },
  [NHL_SPORT_KEY]: {
    title: 'NHL',
    // Today's and tomorrow's games, rebuilt three times a day like the
    // NBA: ten markets a game (shots, points, assists, goals, saves, main
    // and alternate) is ten credits a game per build.
    ttlMinutes: 480,
    markets: { ...NHL_PROP_MARKETS, ...NHL_ALT_MARKETS },
    normalizeName: normalizeNhlName,
    fetchOdds: (eventId, env, ctx) => fetchNhlProps(eventId, env, ctx),
    resolve: (name, abbrs, ctx) => resolveNhlAthleteId(name, abbrs, ctx),
    gamelog: (athleteId, ctx) => fetchNhlGamelog(athleteId, ctx),
    // Same end-year convention as basketball.
    priorGamelog: (athleteId, ctx, now, log) => { const y = seasonYearOf(log?.seasonTypes?.[0]?.displayName); return y ? fetchNhlGamelog(athleteId, ctx, y) : null; },
    headshot: nhlHeadshotUrl,
    statIndex: nhlStatIndex,
    fetchDiag: nhlFetchDiag,
  },
  // Soccer: one league per competition the feed prices player props for (worker/src/soccer-props.js).
  ...Object.fromEntries(SOCCER_PROP_KEYS.map((k) => [k, soccerSpec(k)])),
};
export const TREND_SPORT_KEYS = Object.keys(TREND_SPORTS);

const trendsKey = (sportKey) => `trends:${sportKey}`;

/**
 * Stored rows for a league: { sportKey, title, builtAt, games, pending,
 * rows, stamps, diag } — `stamps` is when each game's rows were built,
 * `pending` how many games in the lookahead still wait for a tick. Empty
 * when never built.
 */
export async function getTrends(env, sportKey, { pickem = false } = {}) {
  const spec = TREND_SPORTS[sportKey];
  if (!spec) return null;
  const raw = await env.POTD_KV.get(trendsKey(sportKey));
  if (!raw) return { sportKey, title: spec.title, builtAt: null, games: 0, pending: 0, rows: [], stamps: {} };
  const stored = JSON.parse(raw);
  // A PrizePicks goblin or demon on a number no sportsbook prices has no price at all (docs/trends.js trendRowsFor).
  // Only a reader that asks for those rows gets them (the Trends tab, and the build that keeps them): everything
  // that prices a line, the Parlay Builder, Pixel's Picks, the Slip Check, reads the board without them.
  if (!pickem && Array.isArray(stored.rows) && stored.rows.some((r) => r.pickemOnly)) stored.rows = stored.rows.filter((r) => !r.pickemOnly);
  return stored;
}

/** A group's leagues read as one: every row with its own league, the best hit rates first, the logs side by side. */
export async function getTrendsGroup(env, group, opts = {}) {
  const spec = TREND_GROUPS[group];
  if (!spec) return null;
  const parts = await Promise.all(spec.keys.map((k) => getTrends(env, k, opts)));
  const merged = sortTrends(parts.flatMap((p) => attachSeries(p.rows ?? [], p.logs ?? {})), { window: 'l20' });
  const { rows, logs } = detachSeries(merged);
  const max = (field) => parts.reduce((m, p) => (p[field] && (!m || p[field] > m) ? p[field] : m), null);
  return {
    sportKey: group, title: spec.title, builtAt: max('builtAt'), checkedAt: max('checkedAt'),
    games: parts.reduce((n, p) => n + (p.games ?? 0), 0), pending: parts.reduce((n, p) => n + (p.pending ?? 0), 0),
    rows, logs, stamps: {},
    leagues: parts.map((p) => ({ sportKey: p.sportKey, title: p.title, rows: (p.rows ?? []).length, builtAt: p.builtAt ?? null })),
  };
}
/** The stored rows for a key: a group read as one, or the league itself. */
export const getTrendsFor = (env, key, opts = {}) => (TREND_GROUPS[key] ? getTrendsGroup(env, key, opts) : getTrends(env, key, opts));

/** The games a league shows: today's and tomorrow's (ET), not yet over, soonest first, from the slate or the events list. */
export async function trendGamesFor(sportKey, events, env, ctx, now) {
  // Football posts the whole week (Tuesday to Monday); the rest, today and tomorrow.
  const days = new Set(sportKey === NFL_SPORT_KEY ? nflWeekDates(now) : trendDayKeys(now));
  const inWindow = (g) => {
    const ms = Date.parse(g?.commence_time ?? '');
    return Number.isFinite(ms) && ms + GAME_HOURS * 3.6e6 > now && days.has(etParts(ms).date);
  };
  let games = (events ?? []).filter((g) => g?.sport_key === sportKey && inWindow(g));
  if (!games.length) games = (await listLeagueGames(sportKey, env, ctx)).filter(inWindow);
  return games.sort((a, b) => Date.parse(a.commence_time) - Date.parse(b.commence_time));
}

/**
 * A player's minutes lately from his log's minutes rows (newest first):
 * {l3, l10, last}, or null with fewer than three games.
 */
export function minutesUsage(rows) {
  const vals = (rows ?? []).map((r) => Number(r?.value)).filter((v) => Number.isFinite(v));
  if (vals.length < 3) return null;
  const mean = (xs) => Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10;
  return { l3: mean(vals.slice(0, 3)), l10: mean(vals.slice(0, 10)), last: vals[0] };
}

/**
 * Build one league's rows. `deps` lets the tests supply the odds and ESPN
 * readers; production uses the league's own. Returns the stored payload.
 */
export async function buildTrends(sportKey, games, env, ctx, now = Date.now(), deps = {}) {
  const spec = { ...TREND_SPORTS[sportKey], ...deps };
  const isRegistryBook = (key) => Boolean(bookIdFor(key));
  const rows = [];
  let scanned = 0;
  // What the build saw at each stage, for /trends to show: a build that
  // ends with no rows needs to say where the rows went, and the worker's
  // logs are not something the tab (or its owner) can read.
  const diag = [];
  const note = (line) => { if (diag.length < MAX_DIAG) diag.push(line); };
  const keysOf = (o) => (o && typeof o === 'object' ? Object.keys(o).slice(0, 12).join(',') : String(o));
  let unresolvedLogged = 0;
  let shortLogged = 0;
  // Which ESPN endpoints this Worker can reach, once per build: the
  // 2026-10-27 trace showed the roster path refused with a 403 while a
  // runner fetched it fine, and the next block will look the same.
  note(await (spec.probe ? spec.probe(ctx) : probeEspn(ctx)));
  // The runner's ESPN records for the chunk's teams (espn-bundle.js):
  // players come from there, and a team it holds never sends the build
  // to ESPN. Tests that pass their own readers set `bundle: false`.
  const chunkAbbrs = games.flatMap((g) => [espnAbbr(sportKey, g.home_team), espnAbbr(sportKey, g.away_team)]).filter(Boolean);
  const bundled = spec.bundle === false ? new Map() : await loadBundleTeams(env, sportKey, chunkAbbrs);
  if (spec.bundle !== false) note(bundleLine(bundled, chunkAbbrs, now));
  if (bundled.size) Object.assign(spec, bundleDeps(bundled, { ...spec }));
  for (const game of games) {
    const odds = await spec.fetchOdds(game.id, env, ctx);
    if (!odds) { note(`${game.away_team} @ ${game.home_team}: no odds payload (${spec.fetchDiag?.lastError ?? 'no error recorded'})`); continue; }
    scanned++;
    if (!Array.isArray(odds.bookmakers) || !odds.bookmakers.length) note(`${game.away_team} @ ${game.home_team}: payload has no bookmakers (keys: ${keysOf(odds)})`);
    const meta = {
      eventId: game.id, sportKey, sportTitle: spec.title, commenceMs: Date.parse(game.commence_time),
      home: game.home_team, away: game.away_team,
    };
    const lines = extractTrendLines(odds, meta, spec.markets, { isRegistryBook, normalizeName: spec.normalizeName });
    // One game log per player; the deepest-priced lines first so a capped
    // game keeps the players the books are surest about.
    const byPlayer = new Map();
    for (const line of lines) {
      const key = spec.normalizeName(line.playerName);
      if (!byPlayer.has(key)) byPlayer.set(key, []);
      byPlayer.get(key).push(line);
    }
    const players = [...byPlayer.entries()].slice(0, MAX_PLAYERS_PER_GAME);
    const abbrs = { home: espnAbbr(sportKey, game.home_team), away: espnAbbr(sportKey, game.away_team) };
    const marketKeys = [...new Set((odds.bookmakers ?? []).flatMap((b) => (b.markets ?? []).map((m) => m.key)))];
    note(`${game.away_team} @ ${game.home_team}: ${lines.length} lines, ${byPlayer.size} players, books [${(odds.bookmakers ?? []).map((b) => b.key).join(',')}], markets [${marketKeys.join(',')}], abbrs ${abbrs.away ?? '?'}/${abbrs.home ?? '?'}`);
    // Lines with no stat behind them (first basket): kept with the player's team and priced as a field once every player is resolved.
    const chance = [];
    for (const [, playerLines] of players) {
      const name = playerLines[0].playerName;
      let team = null;
      let athleteId = await spec.resolve(name, [abbrs.home], ctx);
      if (athleteId) team = abbrs.home;
      else { athleteId = await spec.resolve(name, [abbrs.away], ctx); if (athleteId) team = abbrs.away; }
      team = team ? String(team).toUpperCase() : null;
      if (!athleteId) {
        if (unresolvedLogged++ < 3) {
          const roster = spec.roster ? await spec.roster(abbrs.home ?? abbrs.away, ctx).catch(() => null) : undefined;
          const groups = Array.isArray(roster?.athletes) ? roster.athletes : [];
          const sample = groups.flatMap((g) => (Array.isArray(g?.items) ? g.items : [])).slice(0, 3).map((a) => a?.displayName).join(' | ');
          note(`${name}: no roster match (${abbrs.away ?? '?'}/${abbrs.home ?? '?'}); roster ${roster === undefined ? 'not checked' : roster === null ? `unreachable (${spec.fetchDiag?.lastError ?? 'no error recorded'})` : `keys ${keysOf(roster)}, ${groups.length} groups, sample [${sample}]`}`);
        }
        continue;
      }
      const gamelog = await spec.gamelog(athleteId, ctx);
      // The module's last fetch failure is the reason — "Too many
      // subrequests" and an HTTP status look identical from here otherwise.
      if (!gamelog) { note(`${name} (${athleteId}): game log unreachable (${spec.fetchDiag?.lastError ?? 'no error recorded'})`); continue; }
      const prior = spec.priorGamelog ? await Promise.resolve(spec.priorGamelog(athleteId, ctx, now, gamelog)).catch(() => null) : null;
      const merged = prior?.seasonTypes?.length
        ? { ...gamelog, seasonTypes: [...(gamelog.seasonTypes ?? []), ...prior.seasonTypes], events: { ...(prior.events ?? {}), ...(gamelog.events ?? {}) } }
        : gamelog;
      const opponent = team && abbrs.home && abbrs.away
        ? String(team === String(abbrs.home).toUpperCase() ? abbrs.away : abbrs.home).toUpperCase()
        : null;
      const headshot = spec.headshot ? spec.headshot(athleteId) : null;
      const rowsByStat = new Map();
      // Minutes over the last 3 and the last 10 (the NBA): the Slip Check reads a cut in them as a risk to an over.
      const mins = spec.minutes ? minutesUsage(spec.minutes(merged)) : null;
      for (const line of playerLines) {
        if (line.noLog) { chance.push({ ...line, team, athleteId, headshot, opponent }); continue; }
        if (!rowsByStat.has(line.statKey)) {
          rowsByStat.set(line.statKey, spec.statRows
            ? spec.statRows(merged, line.statKey)
            : seasonColumnRows(merged, spec.statIndex(merged, line.statKey), { allSeasons: true }));
        }
        const statRows = rowsByStat.get(line.statKey);
        if (statRows.length < MIN_GAMES) {
          if (shortLogged++ < 3) note(`${name}: ${line.statKey} has ${statRows.length} logged games; column ${spec.statIndex(merged, line.statKey)}; log keys ${keysOf(merged)}; names [${(merged.names ?? []).slice(0, 10).join(',')}]; seasons [${(merged.seasonTypes ?? []).map((s) => s?.displayName).join(' / ')}]`);
          continue;
        }
        rows.push(...trendRowsFor({ ...line, team, athleteId, headshot }, statRows, { opponent }).map((r) => (mins ? { ...r, mins } : r)));
      }
    }
    for (const stat of new Set(chance.map((l) => l.statKey))) {
      const byTeam = Boolean(Object.values(spec.markets).find((m) => m.stat === stat)?.byTeam);
      rows.push(...chanceRowsFor(chance.filter((l) => l.statKey === stat), { byTeam }));
    }
  }
  note(`rows built: ${rows.length}`);
  return { sportKey, title: spec.title, builtAt: now, games: scanned, rows: sortTrends(rows, { window: 'l20' }), diag };
}

/**
 * Build the next chunk of one league: the games in its lookahead whose
 * rows are missing or older than the TTL, soonest first, up to
 * MAX_GAMES_PER_TICK, merged into what's stored. Games that have started
 * or left the lookahead drop out. Returns the stored payload, or null
 * when nothing was due.
 */
export async function buildLeagueChunk(sportKey, events, env, ctx, now = Date.now(), { deps, limit = MAX_GAMES_PER_TICK } = {}) {
  const stored = await getTrends(env, sportKey, { pickem: true });
  const ttl = (TREND_SPORTS[sportKey]?.ttlMinutes ?? TRENDS_TTL_MINUTES) * 60e3;
  const games = await trendGamesFor(sportKey, events, env, ctx, now);
  const live = new Set(games.map((g) => g.id));
  const fresh = stored.stampsVersion === STAMPS_VERSION;
  const stamps = fresh ? Object.fromEntries(Object.entries(stored.stamps ?? {}).filter(([id]) => live.has(id))) : {};
  // A game that has tipped off keeps the rows it has (the books pull
  // pregame props at tip, so there is nothing new to fetch) and leaves
  // the tab once it is over; only unstarted games are rebuilt.
  const due = games.filter((g) => Date.parse(g.commence_time) > now && (!Number.isFinite(stamps[g.id]) || now - stamps[g.id] >= ttl));
  const keepRows = (stored.rows ?? []).filter((r) => live.has(r.eventId));
  if (!due.length) {
    if (!games.length || keepRows.length !== (stored.rows ?? []).length || stored.pending) {
      const kept = detachSeries(attachSeries(keepRows, stored.logs));
      const payload = { ...stored, builtAt: stored.builtAt ?? now, checkedAt: now, games: Object.keys(stamps).length, pending: 0, rows: kept.rows, logs: kept.logs, stamps, stampsVersion: STAMPS_VERSION, lastError: null };
      await env.POTD_KV.put(trendsKey(sportKey), JSON.stringify(payload), { expirationTtl: KV_TTL_SECONDS });
    }
    return null;
  }
  const chunk = due.slice(0, limit);
  const built = await buildTrends(sportKey, chunk, env, ctx, now, deps);
  const chunkIds = new Set(chunk.map((g) => g.id));
  for (const g of chunk) {
    // A game that yielded nothing is retried sooner than the TTL: the
    // diagnostics say why, and half an hour is long enough to read them.
    const gotRows = built.rows.some((r) => r.eventId === g.id);
    stamps[g.id] = gotRows ? now : now - ttl + RETRY_EMPTY_MINUTES * 60e3;
  }
  const sorted = sortTrends([...attachSeries(keepRows.filter((r) => !chunkIds.has(r.eventId)), stored.logs), ...built.rows], { window: 'l20' });
  // The cap trims the lowest hit rates, which is where a touchdown scorer or a first basket sits by nature: those rows keep their place, the cap falls on the rest.
  const spared = sorted.filter((r) => r.yesNo).length;
  const room = Math.max(0, MAX_ROWS - spared);
  let taken = 0;
  const merged = sorted.length <= MAX_ROWS ? sorted : sorted.filter((r) => r.yesNo || taken++ < room);
  const { rows, logs } = detachSeries(merged);
  const payload = {
    sportKey, title: built.title, builtAt: now, checkedAt: now,
    games: Object.keys(stamps).length, pending: due.length - chunk.length,
    rows, logs, stamps, stampsVersion: STAMPS_VERSION, diag: built.diag, lastError: null,
  };
  await env.POTD_KV.put(trendsKey(sportKey), JSON.stringify(payload), { expirationTtl: KV_TTL_SECONDS });
  return payload;
}

/**
 * The scheduled entry: rebuild the one league whose rows are the stalest
 * and older than the TTL, when it has games inside the lookahead. One
 * league per tick spreads the odds credits and the ESPN calls across the
 * hour instead of spending them all at once. `fetchFullSlate` supplies the
 * day's events (already fetched by the boards' own batch).
 */
/**
 * Odds API credits the Trends build leaves for the boards: a build is
 * skipped while the feed's last call reported fewer remaining, or refused
 * the call outright within the last hour (a spent quota, a bad key). The
 * boards post from one slate fetch a tick; Trends is the big spender.
 */
export const TRENDS_CREDIT_FLOOR = 300;

/** Why the build should not spend right now, or null. */
export async function trendsCreditHold(env, now = Date.now()) {
  const raw = await env.POTD_KV.get(ODDS_DIAG_KEY).catch(() => null);
  if (!raw) return null;
  const diag = JSON.parse(raw);
  // One tick, not an hour: a refused call costs no credits, and a key
  // changed in the dashboard should be tried on the next tick, not after
  // the last refusal ages out.
  if (diag.ok === false && now - (diag.at ?? 0) < 14 * 60e3) return `the odds feed refused its last call (HTTP ${diag.status})`;
  const remaining = Number(diag.remaining);
  if (diag.ok && Number.isFinite(remaining) && remaining < TRENDS_CREDIT_FLOOR) return `${remaining} odds credits left, under the ${TRENDS_CREDIT_FLOOR} the boards keep`;
  return null;
}

/** The most chunks one tick builds while leagues are owed a rebuild (the first, and this many less one after it). */
export const MAX_OWED_CHUNKS_PER_TICK = 3;
/** How long a tick may have run and still start another chunk. */
const OWED_CHAIN_MS = 20e3;
/**
 * Whether a chunk was a cheap one: every team's players came from the runner's ESPN bundle (espn-bundle.js's
 * bundleLine, "espn bundle: 4 of 4 teams"), so the build made no ESPN request of its own. Only then does a tick go
 * on to a second chunk: a chunk that reads ESPN itself is hundreds of requests and has the tick to itself.
 */
export const chunkWasCheap = (payload) => (payload?.diag ?? []).some((line) => { const m = /^espn bundle: (\d+) of (\d+) teams/.exec(String(line)); return Boolean(m) && m[1] === m[2] && Number(m[2]) > 0; });

export async function runTrendsBuild(env, ctx, now = Date.now(), { fetchFullSlate = async () => [], deps, enabled = TREND_ENABLED_SPORTS, chain = chunkWasCheap } = {}) {
  const hold = await trendsCreditHold(env, now);
  if (hold) return { skipped: true, reason: hold };
  // The league checked longest ago goes first, so three leagues share the
  // ticks evenly; one chunk per tick keeps every tick inside its budget.
  const stored = await Promise.all(enabled.map((k) => getTrends(env, k)));
  // A league that is owed a rebuild goes before the rest, the one that plays soonest first, and keeps its place until
  // it is whole: its stored board predates this build (STAMPS_VERSION), or it is part-way through one (pending). With
  // eight leagues taking turns a rebuild of all of them reached today's slate hours late and a chunk at a time
  // (2026-11-28: the NHL's goblins, due before a 4 PM game, were six hours out). A league whose last build failed
  // takes its ordinary turn, so one that keeps failing cannot hold the others up.
  const owed = (s) => !s.lastError && (s.stampsVersion !== STAMPS_VERSION || (s.pending ?? 0) > 0);
  const soonest = (s) => (s.rows ?? []).reduce((m, r) => (r.commenceMs > now && r.commenceMs < m ? r.commenceMs : m), Infinity);
  const checked = (s) => s.checkedAt ?? s.builtAt ?? 0;
  const order = stored.sort((a, b) => Number(owed(b)) - Number(owed(a)) || (owed(a) && soonest(a) !== soonest(b) ? soonest(a) - soonest(b) : 0) || checked(a) - checked(b)).map((s) => s.sportKey);
  const events = await fetchFullSlate();
  const owedKeys = new Set(stored.filter(owed).map((s) => s.sportKey));
  const started = Date.now();
  for (const sportKey of order) {
    // A build that throws is written down where /trends can show it — a
    // silent failure looks exactly like a league with no games, and the
    // worker's logs are not something the tab can read.
    try {
      const payload = await buildLeagueChunk(sportKey, events, env, ctx, now, { deps: deps?.[sportKey] });
      if (payload) {
        const out = { skipped: false, sportKey, games: payload.games, pending: payload.pending, rows: payload.rows.length };
        // While leagues are owed a rebuild and this chunk was a cheap one, the tick goes on: the rest of this league,
        // then the next owed league, a few chunks at most and never past its time. A rebuild of every board was
        // otherwise six games a quarter of an hour across eight leagues (2026-11-28: the NHL, wanted at noon for a
        // 4 PM slate, was hours down the queue). A chunk that fails here is left for the next tick, and says nothing.
        const more = [];
        let last = payload; let lastKey = sportKey;
        const queue = [sportKey, ...order.filter((k) => k !== sportKey && owedKeys.has(k))];
        while (owedKeys.has(sportKey) && more.length < MAX_OWED_CHUNKS_PER_TICK - 1 && chain(last) && Date.now() - started < OWED_CHAIN_MS) {
          // The league just built while it has games left, else the next owed league in line.
          const key = (last.pending ?? 0) > 0 ? lastKey : queue[queue.indexOf(lastKey) + 1];
          if (!key) break;
          let next = null;
          try { next = await buildLeagueChunk(key, events, env, ctx, now, { deps: deps?.[key] }); } catch (e) { console.error(`Trends extra chunk failed for ${key}:`, String(e?.message ?? e).slice(0, 160)); break; }
          lastKey = key;
          // Nothing due in that league: on to the one after it (a payload that says so, so the loop moves along the line).
          if (!next) { last = { pending: 0, diag: last.diag }; if (queue.indexOf(key) === queue.length - 1) break; continue; }
          more.push({ sportKey: key, pending: next.pending, rows: next.rows.length });
          last = next;
        }
        return more.length ? { ...out, more } : out;
      }
    } catch (e) {
      const s = await getTrends(env, sportKey);
      const lastError = `${new Date(now).toISOString()}: ${String(e?.stack ?? e).slice(0, 400)}`;
      await env.POTD_KV.put(trendsKey(sportKey), JSON.stringify({ ...s, lastError, checkedAt: now }), { expirationTtl: KV_TTL_SECONDS });
      console.error(`Trends build failed for ${sportKey}:`, e);
      return { skipped: true, sportKey, reason: 'build failed', error: lastError };
    }
  }
  return { skipped: true, reason: 'every game in every lookahead is fresh' };
}
