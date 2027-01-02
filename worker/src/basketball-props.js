/**
 * NBA alternate-line player props as ticket legs (docs/tickets.js)
 * — the shape of the winning slips this design was handed: "Allisha Gray
 * 2+ assists" at -320, "Tiffany Hayes 5+ points" at -500, "Sabrina Ionescu
 * 12+ points" — deep comfort-zone lines checked against the player's real
 * game log, exactly the way the Prop Play of the Day already argues its
 * legs (worker/src/prop-play.js) and the NFL module does for football
 * (worker/src/football-props.js). The pure parts are shared in
 * docs/prop-legs.js; this file knows the basketball markets, ESPN paths
 * and boxscore shape.
 *
 * Cost: one per-event odds call per game (3 markets x 1 region) at the 2am
 * draw, bounded by MAX_GAMES_SCANNED; ESPN calls are free.
 */

import { bookIdFor } from '../../docs/engine.js';
import { normalizeName } from '../../docs/wnba-props.js';
import { espnAbbr } from '../../docs/team-logos.js';
import {
  extractAltCandidates,
  propLegFrom as sharedPropLegFrom,
  clearsPropGates as sharedClearsPropGates,
  bridgeSeasonValues,
  priorSeasonKey,
  gradePropLeg,
  seasonColumnValues,
  seasonColumnRows,
} from '../../docs/prop-legs.js';
import { UPSTREAM, TREND_BOOKMAKERS, recordOddsDiag } from './odds.js';
import { searchAthleteId } from './espn-search.js';

/**
 * The league, with ESPN's path. The WNBA was here for a fortnight (its
 * alternate lines were the shape of the winning slips) and left with the
 * 2026-10-19 narrowing to four leagues; its season had ended regardless.
 */
export const BASKETBALL_SPORTS = {
  basketball_nba: { espn: 'nba', title: 'NBA' },
};
export const isBasketballSport = (sportKey) => Boolean(BASKETBALL_SPORTS[sportKey]);

/** The alternate markets scanned, the stat each settles on, and how a leg names it. */
export const BASKETBALL_ALT_MARKETS = {
  player_points_alternate: { stat: 'points', label: 'Pts', marketLabel: 'Points (alt)' },
  player_rebounds_alternate: { stat: 'rebounds', label: 'Reb', marketLabel: 'Rebounds (alt)' },
  player_assists_alternate: { stat: 'assists', label: 'Ast', marketLabel: 'Assists (alt)' },
};
export const BASKETBALL_ALT_MARKETS_PARAM = Object.keys(BASKETBALL_ALT_MARKETS).join(',');

/**
 * Conviction gates from the game log. A basketball season is long, so the
 * sample floor is higher than football's four: six games before a rate is
 * read at all, then the same 75% season / 80% last-five bars.
 */
export const PROP_GATES = { MIN_GAMES: 6, MIN_SEASON_RATE: 0.75, MIN_L5_RATE: 0.8, MIN_BOOKS: 2 };

export const MAX_GAMES_SCANNED = 6;
export const MAX_GAMELOG_LOOKUPS = 20;

const ESPN_BASE = 'https://site.web.api.espn.com/apis';
const ROSTER_TTL = 3600 * 6;
const GAMELOG_TTL = 3600 * 3;
const SCHEDULE_TTL = 3600 * 6;
const SUMMARY_TTL = 900;
const ODDS_TTL = 3600 * 3; // prop lines move slowly; the draws are at 2am and 8pm ET, and every refetch is one credit per market

const siteUrl = (sportKey) => `${ESPN_BASE}/site/v2/sports/basketball/${BASKETBALL_SPORTS[sportKey].espn}`;
const gamelogUrl = (sportKey, athleteId) => `${ESPN_BASE}/common/v3/sports/basketball/${BASKETBALL_SPORTS[sportKey].espn}/athletes/${athleteId}/gamelog`;

/* ---------------------------------------------------------------- */
/* Pure                                                              */
/* ---------------------------------------------------------------- */

export function extractBasketballAltCandidates(eventOdds, game, { now = Date.now() } = {}) {
  const title = BASKETBALL_SPORTS[game.sportKey]?.title ?? game.sportTitle;
  return extractAltCandidates(eventOdds, { ...game, sportTitle: game.sportTitle ?? title }, BASKETBALL_ALT_MARKETS, {
    now, minBooks: PROP_GATES.MIN_BOOKS, isRegistryBook: (key) => Boolean(bookIdFor(key)), normalizeName,
  });
}

export const clearsPropGates = (profile) => sharedClearsPropGates(profile, PROP_GATES);
export const propLegFrom = (candidate, values) => sharedPropLegFrom(candidate, values, PROP_GATES);
export const gradeBasketballPropLeg = gradePropLeg;

const GAMELOG_LABEL = { points: 'PTS', rebounds: 'REB', assists: 'AST', blocks: 'BLK', steals: 'STL', turnovers: 'TO', minutes: 'MIN' };
const GAMELOG_NAMES = { points: ['points'], rebounds: ['rebounds', 'totalRebounds'], assists: ['assists'], blocks: ['blocks'], steals: ['steals'], turnovers: ['turnovers'], minutes: ['minutes'] };
/** Columns ESPN writes as "made-attempted": the made count is the stat. */
const GAMELOG_DASH = {
  threes: { names: ['threePointFieldGoalsMade-threePointFieldGoalsAttempted'], label: '3PT' },
  fgm: { names: ['fieldGoalsMade-fieldGoalsAttempted'], label: 'FG' },
  ftm: { names: ['freeThrowsMade-freeThrowsAttempted'], label: 'FT' },
};
/** Combined stats: the sum of their parts, game by game. */
const GAMELOG_COMBO = {
  pra: ['points', 'rebounds', 'assists'],
  pr: ['points', 'rebounds'],
  pa: ['points', 'assists'],
  ra: ['rebounds', 'assists'],
  stocks: ['blocks', 'steals'],
};

/**
 * A double double and a triple double (2027-01-02, Player search: "there's no double double stat to pick"): ten or more
 * in two, or three, of a game's points, rebounds, assists, steals and blocks. A yes-or-no stat read from the game log,
 * not a market the Trends tab prices.
 */
export const NBA_MILESTONES = {
  dd: { need: 2, label: 'Double Double', short: 'double double' },
  td: { need: 3, label: 'Triple Double', short: 'triple double' },
};
const MILESTONE_PARTS = [['points', 'PTS'], ['rebounds', 'REB'], ['assists', 'AST'], ['steals', 'STL'], ['blocks', 'BLK']];

/**
 * The markets the Trends tab scans for the NBA (2026-10-27 direction:
 * "all props" — every line a book hangs on a player, main and alternate),
 * the stat each settles on, and how a card names it. Every stat here is
 * read from ESPN's game log by basketballStatRows: a plain column, the
 * made count of a "made-attempted" column, or a sum of columns.
 */
export const NBA_TREND_MARKETS = {
  player_points: { stat: 'points', label: 'Pts', marketLabel: 'Points' },
  player_rebounds: { stat: 'rebounds', label: 'Reb', marketLabel: 'Rebounds' },
  player_assists: { stat: 'assists', label: 'Ast', marketLabel: 'Assists' },
  player_threes: { stat: 'threes', label: '3PM', marketLabel: 'Three Pointers Made' },
  player_blocks: { stat: 'blocks', label: 'Blk', marketLabel: 'Blocks' },
  player_steals: { stat: 'steals', label: 'Stl', marketLabel: 'Steals' },
  player_turnovers: { stat: 'turnovers', label: 'TO', marketLabel: 'Turnovers' },
  player_blocks_steals: { stat: 'stocks', label: 'Blk+Stl', marketLabel: 'Blocks + Steals' },
  player_points_rebounds_assists: { stat: 'pra', label: 'PRA', marketLabel: 'Points + Rebounds + Assists' },
  player_points_rebounds: { stat: 'pr', label: 'Pts+Reb', marketLabel: 'Points + Rebounds' },
  player_points_assists: { stat: 'pa', label: 'Pts+Ast', marketLabel: 'Points + Assists' },
  player_rebounds_assists: { stat: 'ra', label: 'Reb+Ast', marketLabel: 'Rebounds + Assists' },
  player_points_alternate: { stat: 'points', label: 'Pts', marketLabel: 'Points (alt)' },
  player_rebounds_alternate: { stat: 'rebounds', label: 'Reb', marketLabel: 'Rebounds (alt)' },
  player_assists_alternate: { stat: 'assists', label: 'Ast', marketLabel: 'Assists (alt)' },
  player_threes_alternate: { stat: 'threes', label: '3PM', marketLabel: 'Three Pointers Made (alt)' },
  player_blocks_alternate: { stat: 'blocks', label: 'Blk', marketLabel: 'Blocks (alt)' },
  player_steals_alternate: { stat: 'steals', label: 'Stl', marketLabel: 'Steals (alt)' },
  player_turnovers_alternate: { stat: 'turnovers', label: 'TO', marketLabel: 'Turnovers (alt)' },
  player_points_rebounds_assists_alternate: { stat: 'pra', label: 'PRA', marketLabel: 'Points + Rebounds + Assists (alt)' },
  player_points_rebounds_alternate: { stat: 'pr', label: 'Pts+Reb', marketLabel: 'Points + Rebounds (alt)' },
  player_points_assists_alternate: { stat: 'pa', label: 'Pts+Ast', marketLabel: 'Points + Assists (alt)' },
  player_rebounds_assists_alternate: { stat: 'ra', label: 'Reb+Ast', marketLabel: 'Rebounds + Assists (alt)' },
  // First basket, and first basket on the team (2026-11-08 direction, for the Parlay Builder): yes-or-no markets with no stat behind them; the chance is the market's own, normalized across the field (docs/trends.js's chanceRowsFor).
  player_first_basket: { stat: 'firstBasket', label: 'First basket', marketLabel: 'First Basket', yesNo: true, noLog: true },
  player_first_team_basket: { stat: 'firstTeamBasket', label: 'First team basket', marketLabel: 'First Basket (Team)', yesNo: true, noLog: true, byTeam: true },
};
/**
 * The market lists asked for, in order: everything, then the core eight
 * (the feed rejects a whole call over one market key it doesn't know).
 */
export const NBA_TREND_MARKET_PARAMS = [
  Object.keys(NBA_TREND_MARKETS).join(','),
  // Without the first-basket markets, in case the feed refuses one of them.
  Object.keys(NBA_TREND_MARKETS).filter((k) => !NBA_TREND_MARKETS[k].yesNo).join(','),
  ['player_points', 'player_rebounds', 'player_assists', 'player_threes', 'player_points_rebounds_assists', 'player_points_alternate', 'player_rebounds_alternate', 'player_assists_alternate'].join(','),
];

/**
 * The player's per-game values for one stat, most recent first, current
 * season only (docs/prop-legs.js's currentSeasonBlocks). ESPN's basketball
 * game log carries one PTS/REB/AST column each, so the short label is
 * unambiguous; the camelCase key is still read first.
 */
export function parseBasketballGamelogValues(gamelog, statKey) {
  const names = Array.isArray(gamelog?.names) ? gamelog.names : [];
  const labels = Array.isArray(gamelog?.labels) ? gamelog.labels : [];
  let idx = names.findIndex((n) => GAMELOG_NAMES[statKey]?.includes(n));
  if (idx < 0) idx = labels.indexOf(GAMELOG_LABEL[statKey]);
  return seasonColumnValues(gamelog, idx);
}

/**
 * Per-player final rows from an ESPN basketball summary: points, rebounds,
 * assists. The boxscore's single statistics block lists every player who
 * dressed, with a DNP flagged on the athlete rather than by absence — a
 * player who did not play is left out so the leg voids as a book would.
 */
export function basketballBoxscoreRows(summary) {
  const rows = [];
  for (const team of summary?.boxscore?.players ?? []) {
    for (const stat of team.statistics ?? []) {
      const keys = Array.isArray(stat.keys) ? stat.keys : [];
      const labels = Array.isArray(stat.labels) ? stat.labels : Array.isArray(stat.names) ? stat.names : [];
      const col = (key, label) => { const i = keys.indexOf(key); return i >= 0 ? i : labels.indexOf(label); };
      const idx = { points: col('points', 'PTS'), rebounds: col('rebounds', 'REB'), assists: col('assists', 'AST') };
      for (const athlete of stat.athletes ?? []) {
        const name = athlete.athlete?.displayName;
        if (!name) continue;
        if (athlete.didNotPlay === true || !Array.isArray(athlete.stats) || !athlete.stats.length) continue;
        const row = { name };
        for (const [k, i] of Object.entries(idx)) {
          if (i < 0) continue;
          const value = Number(athlete.stats[i]);
          if (Number.isFinite(value)) row[k] = value;
        }
        rows.push(row);
      }
    }
  }
  return rows;
}

/* ---------------------------------------------------------------- */
/* Impure: fetching                                                  */
/* ---------------------------------------------------------------- */

/** The last fetch this module could not complete — what a Trends diagnostic line quotes beside "unreachable". */
export const fetchDiag = { lastError: null };
const noteFetchError = (url, what) => { fetchDiag.lastError = `${what} for ${new URL(url).pathname.slice(0, 80)}`; };

async function cachedJson(url, ttl, ctx, env = null) {
  const cache = globalThis.caches?.default ?? null;
  const cacheKey = cache ? new Request(`https://pixel-pick.cache/basketball-props/${encodeURIComponent(url)}`) : null;
  try {
    const hit = cache ? await cache.match(cacheKey) : null;
    if (hit) return hit.json();
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    // An Odds API call reports its outcome and the credits left (odds.js's
    // recordOddsDiag) — with Trends the only spender, this is where /version
    // learns the balance.
    if (env && url.startsWith(UPSTREAM)) {
      recordOddsDiag(env, ctx, res.ok
        ? { at: Date.now(), sport: 'basketball_nba', ok: true, status: res.status, remaining: res.headers.get('x-requests-remaining'), used: res.headers.get('x-requests-used'), lastCost: res.headers.get('x-requests-last') }
        : { at: Date.now(), sport: 'basketball_nba', ok: false, status: res.status, detail: (await res.clone().text().catch(() => '')).slice(0, 200) });
    }
    if (!res.ok) { noteFetchError(url, `HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 80)}`); return null; }
    const body = await res.text();
    if (cache) {
      ctx.waitUntil(cache.put(cacheKey, new Response(body, {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${ttl}` },
      })));
    }
    return JSON.parse(body);
  } catch (e) {
    noteFetchError(url, String(e?.message ?? e).slice(0, 120));
    return null;
  }
}

export async function fetchAltProps(sportKey, oddsEventId, env, ctx, markets = BASKETBALL_ALT_MARKETS_PARAM) {
  const url = new URL(`${UPSTREAM}/sports/${sportKey}/events/${oddsEventId}/odds`);
  url.searchParams.set('apiKey', (env.ODDS_API_KEY ?? '').trim());
  // Named books in place of a region (odds.js's TREND_BOOKMAKERS): the same credits, the owner's books included.
  url.searchParams.set('bookmakers', TREND_BOOKMAKERS);
  url.searchParams.set('markets', markets);
  url.searchParams.set('oddsFormat', 'american');
  url.searchParams.set('dateFormat', 'iso');
  // Deep links to the book's slip for each line, where the book offers
  // one — a request flag, not a credit.
  url.searchParams.set('includeLinks', 'true');
  return cachedJson(url.toString(), ODDS_TTL, ctx, env);
}

export async function resolveAthleteId(sportKey, playerName, teamAbbrs, ctx) {
  const target = normalizeName(playerName);
  for (const abbr of teamAbbrs) {
    if (!abbr) continue;
    const roster = await cachedJson(`${siteUrl(sportKey)}/teams/${abbr.toLowerCase()}/roster`, ROSTER_TTL, ctx);
    for (const group of roster?.athletes ?? []) {
      const items = Array.isArray(group?.items) ? group.items : Array.isArray(group) ? group : [group];
      for (const athlete of items) {
        if (athlete?.displayName && normalizeName(athlete.displayName) === target) return athlete.id;
      }
    }
  }
  // The roster path is refused from a Worker (an HTML 403, 2026-10-27);
  // ESPN's search answers the same name on another path.
  return searchAthleteId(playerName, BASKETBALL_SPORTS[sportKey]?.espn ?? 'nba', ctx, { normalizeName });
}

/** ESPN's event id for a matchup, via the home team's schedule — needed at grading time. */
export async function resolveBasketballEspnEventId(sportKey, home, away, ctx) {
  const homeAbbr = espnAbbr(sportKey, home);
  const awayAbbr = espnAbbr(sportKey, away);
  if (!homeAbbr || !awayAbbr) return null;
  const schedule = await cachedJson(`${siteUrl(sportKey)}/teams/${homeAbbr.toLowerCase()}/schedule`, SCHEDULE_TTL, ctx);
  const match = (schedule?.events ?? []).find((e) => {
    const comp = e.competitions?.[0];
    if (comp?.status?.type?.completed) return false;
    return comp?.competitors?.some((c) => c.team?.abbreviation?.toLowerCase() === awayAbbr.toLowerCase());
  });
  return match?.id ?? null;
}

/** The final per-player rows for a game, or null while it isn't final. */
export async function fetchFinalBasketballStats(sportKey, espnEventId, ctx) {
  if (!espnEventId || !BASKETBALL_SPORTS[sportKey]) return null;
  const summary = await cachedJson(`${siteUrl(sportKey)}/summary?event=${espnEventId}`, SUMMARY_TTL, ctx);
  if (!summary?.header?.competitions?.[0]?.status?.type?.completed) return null;
  return basketballBoxscoreRows(summary);
}

/**
 * Gated prop legs for a set of WNBA/NBA games (Odds API event objects).
 * Same shape as the NFL collector: safest line first per player + stat,
 * one game-log lookup each, every skip traced.
 */
export async function collectBasketballPropLegs(games, env, ctx, now = Date.now(), { trace = [] } = {}) {
  const legs = [];
  for (const sportKey of Object.keys(BASKETBALL_SPORTS)) {
    const scanned = (games ?? [])
      .filter((g) => g?.sport_key === sportKey && new Date(g.commence_time).getTime() > now)
      .sort((a, b) => new Date(a.commence_time) - new Date(b.commence_time))
      .slice(0, MAX_GAMES_SCANNED);
    if (!scanned.length) continue;

    let candidates = [];
    for (const game of scanned) {
      const odds = await fetchAltProps(sportKey, game.id, env, ctx);
      const extracted = extractBasketballAltCandidates(odds, {
        eventId: game.id, sportKey, sportTitle: game.sport_title ?? BASKETBALL_SPORTS[sportKey].title,
        commenceMs: new Date(game.commence_time).getTime(), home: game.home_team, away: game.away_team,
      }, { now });
      trace.push(`${game.away_team} @ ${game.home_team}: ${extracted.length} safe-band alternates`);
      candidates = candidates.concat(extracted);
    }

    candidates.sort((x, y) => x.decimal - y.decimal);
    const seen = new Set();
    const shortlist = [];
    for (const c of candidates) {
      const key = `${normalizeName(c.playerName)}|${c.statKey}`;
      if (seen.has(key)) continue;
      seen.add(key);
      shortlist.push(c);
      if (shortlist.length >= MAX_GAMELOG_LOOKUPS) break;
    }

    const espnEventIds = new Map();
    for (const c of shortlist) {
      const abbrs = [espnAbbr(sportKey, c.home), espnAbbr(sportKey, c.away)];
      const athleteId = await resolveAthleteId(sportKey, c.playerName, abbrs, ctx);
      if (!athleteId) { trace.push(`${c.playerName}: no roster match`); continue; }
      const gamelog = await cachedJson(gamelogUrl(sportKey, athleteId), GAMELOG_TTL, ctx);
      let values = parseBasketballGamelogValues(gamelog, c.statKey);
      let bridged = 0;
      // Early in the season the gate cannot be met from this season alone:
      // top the sample up from the end of last season (docs/prop-legs.js's
      // bridgeSeasonValues) and say so on the leg.
      if (values.length < PROP_GATES.MIN_GAMES) {
        const prior = await fetchBasketballGamelog(sportKey, athleteId, ctx, priorSeasonKey(gamelog, now)).catch(() => null);
        ({ values, bridged } = bridgeSeasonValues(values, parseBasketballGamelogValues(prior, c.statKey), { minGames: PROP_GATES.MIN_GAMES }));
        if (bridged) trace.push(`${c.playerName}: ${bridged} games from last season bridge a ${values.length - bridged}-game start`);
      }
      if (!values.length) { trace.push(`${c.playerName}: no ${c.statKey} in the game log`); continue; }
      const leg = propLegFrom(c, values);
      if (!leg) { trace.push(`${c.selection}: gates or edge missed`); continue; }
      if (!espnEventIds.has(c.eventId)) espnEventIds.set(c.eventId, await resolveBasketballEspnEventId(sportKey, c.home, c.away, ctx));
      legs.push({ ...leg, profile: { ...leg.profile, bridged }, espnEventId: espnEventIds.get(c.eventId) ?? null });
    }
    trace.push(`${BASKETBALL_SPORTS[sportKey].title} prop legs qualified: ${legs.length}`);
  }
  return legs;
}


/** The player's ESPN game log (current season), cached; null when unreachable. Shared with worker/src/trends.js. */
export async function fetchBasketballGamelog(sportKey, athleteId, ctx, season = null) {
  if (!BASKETBALL_SPORTS[sportKey]) return null;
  return cachedJson(`${gamelogUrl(sportKey, athleteId)}${season ? `?season=${season}` : ''}`, GAMELOG_TTL, ctx);
}

/** ESPN's headshot for a player id. */
export const basketballHeadshotUrl = (sportKey, athleteId) => (athleteId && BASKETBALL_SPORTS[sportKey] ? `https://a.espncdn.com/i/headshots/${BASKETBALL_SPORTS[sportKey].espn}/players/full/${athleteId}.png` : null);

/** Which game-log column carries `statKey`, by key first then label; -1 when absent. */
export function basketballStatIndex(gamelog, statKey) {
  const names = Array.isArray(gamelog?.names) ? gamelog.names : [];
  const labels = Array.isArray(gamelog?.labels) ? gamelog.labels : [];
  const dash = GAMELOG_DASH[statKey];
  const wantNames = dash ? dash.names : (GAMELOG_NAMES[statKey] ?? []);
  const idx = names.findIndex((n) => wantNames.includes(n));
  if (idx >= 0) return idx;
  const label = dash ? dash.label : GAMELOG_LABEL[statKey];
  return label ? labels.indexOf(label) : -1;
}

/** Every NBA Trends prop payload for a game: every market first, the core eight if the feed refuses the list. */
export async function fetchNbaTrendProps(oddsEventId, env, ctx) {
  for (const markets of NBA_TREND_MARKET_PARAMS) {
    const odds = await fetchAltProps('basketball_nba', oddsEventId, env, ctx, markets);
    if (odds) return odds;
  }
  return null;
}

/**
 * Per-game rows of one Trends stat from a basketball game log, most recent
 * first (docs/prop-legs.js's seasonColumnRows shape): a plain column, the
 * made count of a "made-attempted" column (threes, field goals, free
 * throws), or a combined stat summed game by game from its parts — a game
 * missing any part is left out rather than summed short.
 */
export function basketballStatRows(gamelog, statKey, { allSeasons = true } = {}) {
  const parts = GAMELOG_COMBO[statKey];
  if (parts) {
    const partRows = parts.map((p) => basketballStatRows(gamelog, p, { allSeasons }));
    if (partRows.some((rows) => !rows.length)) return [];
    const byEvent = new Map(partRows[0].map((r) => [r.eventId, { ...r }]));
    for (const rows of partRows.slice(1)) {
      const seen = new Set();
      for (const r of rows) {
        const sum = byEvent.get(r.eventId);
        if (sum) { sum.value += r.value; seen.add(r.eventId); }
      }
      for (const id of [...byEvent.keys()]) if (!seen.has(id)) byEvent.delete(id);
    }
    return [...byEvent.values()].sort((x, y) => y.date - x.date);
  }
  const parse = GAMELOG_DASH[statKey]
    ? (v) => Number(String(v ?? '').split('-')[0])
    : (v) => Number(String(v ?? '').replace(/,/g, ''));
  return seasonColumnRows(gamelog, basketballStatIndex(gamelog, statKey), { parse, allSeasons });
}

/**
 * Per-game rows of a double double or a triple double, most recent first: value 1 when the game had one, 0 when it did
 * not, and the game's line ("28 PTS · 12 REB · 4 AST") as `detail`. A game missing its points, rebounds or assists is
 * left out; a log with no steals or blocks column is read on the three it has.
 */
export function basketballMilestoneRows(gamelog, statKey, { allSeasons = true } = {}) {
  const need = NBA_MILESTONES[statKey]?.need;
  if (!need) return [];
  const parts = MILESTONE_PARTS.map(([key, tag]) => ({ tag, rows: new Map(basketballStatRows(gamelog, key, { allSeasons }).map((r) => [r.eventId, r])) }));
  const [points, rebounds, assists] = parts;
  const out = [];
  for (const [id, base] of points.rows) {
    if (!rebounds.rows.has(id) || !assists.rows.has(id)) continue;
    const line = parts.map((p) => ({ tag: p.tag, value: p.rows.get(id)?.value })).filter((x) => Number.isFinite(x.value));
    const tens = line.filter((x) => x.value >= 10).length;
    // The three every line shows, and steals or blocks only when they are one of the tens.
    out.push({ ...base, value: tens >= need ? 1 : 0, detail: line.filter((x, i) => i < 3 || x.value >= 10).map((x) => `${x.value} ${x.tag}`).join(' · ') });
  }
  return out.sort((x, y) => y.date - x.date);
}
