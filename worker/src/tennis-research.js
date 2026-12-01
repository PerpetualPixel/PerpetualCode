/**
 * The research behind the Challenger and ITF leans (2026-11-29, the owner:
 * "I see the picks for tennis are just looking at the favorites, based off
 * of odds. I would like an agent or a worker to go out and find information
 * on both players per match. Find any stats on them, look at who they beat,
 * how they're playing recently, what surface it is, where they're playing
 * at, and really almost do a deep dive on every lean ... find the edge on
 * each match and post those leans. If there's no clear edge, it's a 50/50
 * ... then don't offer it as a lean. Filter out those pick'em matches").
 *
 * Until now a lean below the tours was the price with the week's ranking
 * set against it (worker/src/tennis-lower.js): the book's own favourite,
 * nearly every time. What a deep dive needs is every player's results: who
 * they played, who won, on what surface, where, in which round.
 *
 * The metered source the grading has a key for lists the completed matches
 * of a span of days, men's or women's, tour to ITF, five hundred a call.
 * So instead of a call per player (two a match, a few hundred a day) this
 * keeps the results themselves: the last two days are read again a few
 * times a day, and the calls left over walk back a week at a time until
 * RESEARCH_DAYS are on file. Every player's history is then in the
 * database (D1, table tennis_matches), for every match, at no further
 * cost. On the free plan (50 calls a day, shared with the grading, the
 * live scores and the weekly rankings) this takes RESEARCH_DAILY calls a
 * day; a paid plan raises that from the worker's variables
 * (TENNIS_RESEARCH_DAILY, TENNIS_RESEARCH_DAYS) with no change here.
 *
 * From the results every player gets a rating (rateMatches): a start from
 * the week's ranking points where the player is ranked (the same curve the
 * old read used), moved by each result against the rating of the player
 * across the net, overall and on each surface. The rating is the read's
 * backbone; the facts a card shows (form, who they beat, the surface, the
 * week so far, the head to head) are read from the same rows.
 *
 * The shape of the source's answer was not known when this was written
 * (its documentation could not be read from where the work was done), so
 * the reader takes the fields by several names, keeps the first rows as
 * they came for checking (`shape`), tries the forms of the call in turn
 * until one is answered with matches, and stops until it is looked at
 * when rows come that it cannot read: a wrong guess costs a few calls,
 * never the day's.
 */
import { nameKey } from './tennis-card-parse.js';
import { rankOf, getLowerRanks } from './tennis-lower-ranks.js';
import { edgeCall, LOWER_RULE, LOWER_READS_KEY, TENNIS_LOWER_KEY } from './tennis-lower.js';

export const RESEARCH_STATE_KEY = 'tennis:research:state';
export const RESEARCH_RATINGS_KEY = 'tennis:research:ratings';
export const RESEARCH_BACKTEST_KEY = 'tennis:research:backtest';
export const RESEARCH_FIXTURES_KEY = 'tennis:research:fixtures';
const HOST = 'tennis-api-atp-wta-itf.p.rapidapi.com';
/** The free plan's share of the source's 50 calls a day: the live scores take 10, the grading a handful, the rankings a few on a Monday. */
export const RESEARCH_DAILY = 24;
/**
 * The calls of the day the walk back may not take: they are for the day's own results (three reads a tour) and its
 * fixtures (two a tour). On the first full day the walk back spent all twenty calls in the first twenty-five minutes
 * after midnight Eastern, and nothing was left to read that day's results or the evening's fixtures with.
 */
export const RESEARCH_RESERVE = 12;
/** How far back the results are kept. */
export const RESEARCH_DAYS = 180;
export const RESEARCH_PAGE = 500;
/** The last two days are read again this often: a match that ended this morning is in tomorrow's read of its winner. */
export const RESEARCH_FRESH_MS = 8 * 3600e3;
/** The days walked back in one call. */
export const RESEARCH_SPAN_DAYS = 7;
/** The most pages read of one span before it is taken as done. */
const MAX_PAGES = 12;
const TOURS = ['atp', 'wta'];
/** The reader's version: a state kept by an older reader is begun again by this one (2: the source's prices are kept with each result). */
const VERSION = 2;
const STATE_TTL = 60 * 86400;
const INCLUDE = 'round,tournament,tournament.court,tournament.rank,tournament.country';
/**
 * The forms of the call, tried in turn until the source answers one: a
 * span of days or a single day, singles only or everything, with the
 * tournament's details or without.
 */
export const CALL_FORMS = [
  { span: true, filter: true, include: true },
  { span: true, filter: false, include: true },
  { span: false, filter: true, include: true },
  { span: false, filter: false, include: true },
  { span: false, filter: false, include: false },
];

const numOf = (...vals) => { for (const v of vals) { if (v == null || v === '' || typeof v === 'boolean' || typeof v === 'object') continue; const n = Number(v); if (Number.isFinite(n)) return n; } return null; };
const textOf = (...vals) => { for (const v of vals) { if (typeof v === 'string' && v.trim()) return v.trim(); if (v && typeof v === 'object' && typeof v.name === 'string' && v.name.trim()) return v.name.trim(); } return null; };
const rowsOf = (body) => { if (Array.isArray(body)) return body; for (const k of ['data', 'results', 'result', 'matches', 'events']) if (Array.isArray(body?.[k])) return body[k]; return Object.values(body ?? {}).find(Array.isArray) ?? []; };
const dayStr = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (day, n) => dayStr(Date.parse(`${day}T12:00:00Z`) + n * 864e5);
const etDay = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(ms);
const readJson = async (env, key) => { const raw = await env.POTD_KV.get(key).catch(() => null); if (!raw) return null; try { return JSON.parse(raw); } catch { return null; } };
const positive = (v, fallback) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : fallback; };
/** The plan's two numbers: the worker's variables when set, the free plan's otherwise. */
export const researchBudget = (env) => ({ daily: positive(env?.TENNIS_RESEARCH_DAILY, RESEARCH_DAILY), days: Math.round(positive(env?.TENNIS_RESEARCH_DAYS, RESEARCH_DAYS)) });

/** The sets of a score as [[winner's games, loser's games]...] in the order written: "6-4 3-6 7-6(5)" is three. */
export function setsOf(score) {
  const out = [];
  for (const m of String(score ?? '').matchAll(/(\d{1,2})\s*[-:]\s*(\d{1,2})(?:\s*\(\d+\))?/g)) out.push([Number(m[1]), Number(m[2])]);
  return out;
}
/** The surface a court is counted under: the source's court ids are 1 hard, 2 clay, 3 indoor hard, 4 carpet, 5 grass, 6 acrylic. */
export const surfaceOf = (court, name = '') => {
  const n = String(name ?? '').toLowerCase();
  if (court === 2 || /clay/.test(n)) return 'clay';
  if (court === 5 || /grass/.test(n)) return 'grass';
  if ([1, 3, 4, 6].includes(court) || /hard|carpet|acrylic/.test(n)) return 'hard';
  return null;
};
export const isIndoor = (court, name = '') => court === 3 || court === 4 || /^i\.|indoor|carpet/i.test(String(name ?? ''));
export const SURFACE_WORD = { hard: 'hard', clay: 'clay', grass: 'grass' };

/**
 * One completed match as the database keeps it, or null for a row that is
 * not one (a doubles pair, a row without two players' ids, a match not
 * played): {id, tour, day, tid, tname, tier, court, courtName, country,
 * round, roundName, wId, wName, wC, lId, lName, lC, score, kind, wOdd,
 * lOdd}. `kind` is 'ret' for a retirement and null for a match played
 * out. The odds are the source's own decimal prices for the two players
 * before the match, where it has them: what a read is tested against
 * (backtest, below).
 *
 * The winner is the source's own word for it where it gives one (the
 * winner's id); else the player with more sets in the score as written
 * for the first player; else the first player, which is how the source
 * lists a completed match.
 */
export function parseResult(r, tour) {
  if (!r || typeof r !== 'object') return null;
  const key = String(r.matchKey ?? r.matchId ?? '').split('-').map(Number);
  const keyed = key.length === 4 && key.every(Number.isFinite) ? key : null;
  const n1 = textOf(r.player1, r.player1Name, r.participant1, r.home); const n2 = textOf(r.player2, r.player2Name, r.participant2, r.away);
  const id1 = numOf(r.player1Id, r.player1?.id, r.player1_id, r.id1, keyed?.[0]); const id2 = numOf(r.player2Id, r.player2?.id, r.player2_id, r.id2, keyed?.[1]);
  if (!n1 || !n2 || id1 == null || id2 == null || id1 === id2) return null;
  if (n1.includes('/') || n2.includes('/')) return null;
  const score = textOf(r.result, r.score) ?? '';
  const type = `${textOf(r.result_type, r.resultType, r.status) ?? ''} ${score}`;
  if (/\bw\/?o\b|walk\s*over|cancel|not played|postpon|\bbye\b/i.test(type)) return null;
  const sets = setsOf(score);
  if (!sets.length) return null;
  const iso = textOf(r.date, r.matchDate, r.dateOnly, r.startDate) ?? (numOf(r.startTimestamp) ? new Date(numOf(r.startTimestamp) * 1000).toISOString() : null);
  const day = /^\d{4}-\d{2}-\d{2}/.test(String(iso ?? '')) ? String(iso).slice(0, 10) : null;
  if (!day) return null;
  const won1 = sets.filter(([a, b]) => a > b).length; const won2 = sets.filter(([a, b]) => b > a).length;
  const said = numOf(r.match_winner, r.matchWinner, r.winnerId, r.winner_id, r.winner?.id, typeof r.winner === 'number' ? r.winner : null);
  const first = said === id1 ? true : said === id2 ? false : won1 !== won2 ? won1 > won2 : true;
  const t = r.tournament && typeof r.tournament === 'object' ? r.tournament : {};
  const court = numOf(t.courtId, t.court?.id, r.courtId); const courtName = textOf(t.court, r.court);
  const p = (which) => ({ id: which === 1 ? id1 : id2, name: which === 1 ? n1 : n2, c: textOf((which === 1 ? r.player1 : r.player2)?.countryAcr, (which === 1 ? r.player1 : r.player2)?.country?.acronym) });
  const w = p(first ? 1 : 2); const l = p(first ? 2 : 1);
  const rid = numOf(r.id, r.matchId, r.match_id);
  const price = (v) => { const n = numOf(v); return n != null && n > 1 && n < 200 ? n : null; };
  const o1 = price(r.odd1 ?? r.odds1); const o2 = price(r.odd2 ?? r.odds2);
  return {
    id: `${tour}:${rid ?? `${day}:${Math.min(id1, id2)}:${Math.max(id1, id2)}`}`, tour, day,
    tid: numOf(r.tournamentId, t.id, keyed?.[2]), tname: textOf(t.name, r.tournamentName, r.league), tier: numOf(t.rankId, t.rank?.id, r.rankId), court, courtName,
    country: textOf(t.countryAcr, t.country?.acronym, t.country?.name, typeof t.country === 'string' ? t.country : null),
    round: numOf(r.roundId, r.round?.id, keyed?.[3]), roundName: textOf(r.round, r.roundName),
    wId: w.id, wName: w.name, wC: w.c, lId: l.id, lName: l.name, lC: l.c,
    // The score is kept the winner's games first, whoever the source listed first.
    score: (first ? sets : sets.map(([a, b]) => [b, a])).map(([a, b]) => `${a}-${b}`).join(' '),
    kind: /ret|aband|default|disq/i.test(type) ? 'ret' : null,
    wOdd: o1 != null && o2 != null ? (first ? o1 : o2) : null, lOdd: o1 != null && o2 != null ? (first ? o2 : o1) : null,
    said: said != null, first,
  };
}

/**
 * A match still to be played, for the one thing a result cannot say of
 * it: which tournament the two players meet in (its court, its country,
 * its level). {tour, day, id1, id2, tid, tname, court, courtName,
 * country, tier}, or null for a doubles pair or a row without two ids.
 * The first live board read a match at this week's Challenger as last
 * week's ITF event, where both players had been: a name and a guess are
 * not the draw.
 */
export function parseFixture(r, tour) {
  if (!r || typeof r !== 'object') return null;
  const key = String(r.matchKey ?? '').split('-').map(Number);
  const keyed = key.length === 4 && key.every(Number.isFinite) ? key : null;
  const n1 = textOf(r.player1, r.player1Name, r.participant1) ?? ''; const n2 = textOf(r.player2, r.player2Name, r.participant2) ?? '';
  const id1 = numOf(r.player1Id, r.player1?.id, keyed?.[0]); const id2 = numOf(r.player2Id, r.player2?.id, keyed?.[1]);
  if (id1 == null || id2 == null || id1 === id2 || n1.includes('/') || n2.includes('/')) return null;
  const iso = textOf(r.date, r.matchDate, r.dateOnly);
  const t = r.tournament && typeof r.tournament === 'object' ? r.tournament : {};
  const tid = numOf(r.tournamentId, t.id, keyed?.[2]);
  if (tid == null) return null;
  return { tour, day: /^\d{4}-\d{2}-\d{2}/.test(String(iso ?? '')) ? String(iso).slice(0, 10) : null, id1, id2, tid, tname: textOf(t.name, r.tournamentName, r.league), court: numOf(t.courtId, t.court?.id), courtName: textOf(t.court), country: textOf(t.countryAcr, t.country?.acronym), tier: numOf(t.rankId, t.rank?.id) };
}
/** The name a fixture is kept under: the tour and the two players' ids, the lower first. */
export const fixtureKey = (tour, id1, id2) => `${tour}:${Math.min(id1, id2)}:${Math.max(id1, id2)}`;
/**
 * When a day's fixtures are read: once from 18:00 UTC the day before (the
 * order of play is out by then), and once from 05:00 UTC on the day.
 * Returns the [day, slot] pairs that are open at `now`.
 */
export function fixtureSlots(now) {
  const today = dayStr(now); const hour = new Date(now).getUTCHours();
  return [...(hour >= 5 ? [[today, 'day']] : []), ...(hour >= 18 ? [[addDays(today, 1), 'eve']] : [])];
}

/** A page of the source's results: {rows, raw, more, seen: {doubles, unread}}. */
export function parseResults(body, tour, pageSize = RESEARCH_PAGE) {
  const raw = rowsOf(body);
  const rows = []; let doubles = 0;
  for (const r of raw) {
    const row = parseResult(r, tour);
    if (row) rows.push(row);
    else if (String(textOf(r?.player1, r?.player1Name, r?.participant1) ?? '').includes('/')) doubles += 1;
  }
  const more = typeof body?.hasNextPage === 'boolean' ? body.hasNextPage : raw.length >= pageSize;
  return { rows, raw: raw.length, more, doubles };
}

let tablesReady = false;
/** The results table, made the first time it is needed (the worker's migrations are not run for it). */
export async function ensureResearchTables(env) {
  if (tablesReady) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS tennis_matches (
      id TEXT PRIMARY KEY, tour TEXT NOT NULL, day TEXT NOT NULL, tid INTEGER, tname TEXT, tier INTEGER, court INTEGER, court_name TEXT, country TEXT,
      round INTEGER, round_name TEXT, w_id INTEGER NOT NULL, w_name TEXT, w_c TEXT, l_id INTEGER NOT NULL, l_name TEXT, l_c TEXT, score TEXT, kind TEXT, at INTEGER NOT NULL)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_tennis_matches_w ON tennis_matches(tour, w_id, day)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_tennis_matches_l ON tennis_matches(tour, l_id, day)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_tennis_matches_day ON tennis_matches(day)'),
  ]);
  // The prices came after the table was first made: a column that is already there says so, and that is all it says.
  for (const col of ['w_odd', 'l_odd']) await env.DB.prepare(`ALTER TABLE tennis_matches ADD COLUMN ${col} REAL`).run().catch(() => {});
  tablesReady = true;
}
/** For tests: make the table again. */
export const forgetResearchTables = () => { tablesReady = false; };

/** The rows written to the database, a row read twice written once. */
export async function storeMatches(env, rows, now = Date.now()) {
  await ensureResearchTables(env);
  const sql = `INSERT OR REPLACE INTO tennis_matches (id, tour, day, tid, tname, tier, court, court_name, country, round, round_name, w_id, w_name, w_c, l_id, l_name, l_c, score, kind, at, w_odd, l_odd)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  for (let i = 0; i < rows.length; i += 50) {
    await env.DB.batch(rows.slice(i, i + 50).map((m) => env.DB.prepare(sql).bind(m.id, m.tour, m.day, m.tid ?? null, m.tname ?? null, m.tier ?? null, m.court ?? null, m.courtName ?? null, m.country ?? null,
      m.round ?? null, m.roundName ?? null, m.wId, m.wName ?? null, m.wC ?? null, m.lId, m.lName ?? null, m.lC ?? null, m.score ?? null, m.kind ?? null, now, m.wOdd ?? null, m.lOdd ?? null)));
  }
  return rows.length;
}

/* ---------------------------------------------------------------- the ratings */

/**
 * A rating from ranking points: the curve the old read set the price
 * against (a win share of each side's points to the power 0.85), put on
 * the usual scale, where 400 apart is ten to one. A hundred points, about
 * the 450th player in the world, is 1500.
 */
export const ratingFromPoints = (points) => 1500 + 147.7 * Math.log((Math.max(0, Number(points) || 0) + 10) / 110);
/** Where a player with no ranking on file starts, by the level of the first match seen: the lowest ITF events, then everything above them. */
export const UNRANKED_START = { 0: 1150, 1: 1230, other: 1300 };
/**
 * How far one result moves a rating: far for a player little is known of,
 * less with every match on file. A ranked player's start is itself a
 * year of results, so it counts as RANKED_PRIOR matches already seen; an
 * unranked player's start is a guess from the level, and counts as few.
 */
export const RANKED_PRIOR = 40;
export const UNRANKED_PRIOR = 8;
const kOf = (n, prior) => 250 / (n + prior + 5) ** 0.4;
/** A retirement says less than a match played out. */
const RET_WEIGHT = 0.5;
/** The surface's own rating counts for up to half the read, in full from this many matches on it. */
export const SURFACE_FULL = 16;
const expect = (ra, rb) => 1 / (1 + 10 ** ((rb - ra) / 400));

/**
 * Every player's rating from the results, the oldest first. `rows` are
 * the database's rows (snake case, as selected), `ranks` the week's
 * rankings. Returns a Map of `${tour}:${id}` to {name, c, r, n, last,
 * r30, ranked, s: {hard: [r, n], clay: [r, n], grass: [r, n]}}: `r` the
 * rating, `n` the matches on file, `last` the day of the latest, `r30`
 * the rating thirty days before `now`. `onMatch(m, winner, loser, net)`
 * is shown each match before it is counted, the two players as they
 * stood going in and the winner's net head to head: what a read of that
 * match would have had (the back-test).
 */
export function rateMatches(rows, ranks = null, { now = Date.now(), onMatch = null } = {}) {
  const players = new Map();
  const met = new Map();
  const monthAgo = dayStr(now - 30 * 864e5);
  const get = (tour, id, name, c, tier) => {
    const key = `${tour}:${id}`;
    let p = players.get(key);
    if (!p) {
      const rk = rankOf(ranks?.[tour] ?? null, name);
      p = { name, c: c ?? null, r: rk ? ratingFromPoints(rk.points) : UNRANKED_START[tier] ?? UNRANKED_START.other, n: 0, last: null, r30: null, ranked: Boolean(rk), s: {}, days: [], retLoss: false };
      players.set(key, p);
    }
    if (name) p.name = name;
    if (c) p.c = c;
    return p;
  };
  for (const m of rows) {
    const w = get(m.tour, m.w_id, m.w_name, m.w_c, m.tier); const l = get(m.tour, m.l_id, m.l_name, m.l_c, m.tier);
    if (m.day >= monthAgo) { if (w.r30 == null) w.r30 = w.r; if (l.r30 == null) l.r30 = l.r; }
    const pair = `${m.tour}:${Math.min(m.w_id, m.l_id)}:${Math.max(m.w_id, m.l_id)}`;
    const net = (met.get(pair) ?? 0) * (m.w_id < m.l_id ? 1 : -1);
    if (onMatch) onMatch(m, w, l, net);
    met.set(pair, (met.get(pair) ?? 0) + (m.w_id < m.l_id ? 1 : -1));
    const played = setsOf(m.score).length;
    for (const p of [w, l]) { p.days.push([m.day, played]); if (p.days.length > 6) p.days.shift(); }
    w.retLoss = false; l.retLoss = m.kind === 'ret';
    const weight = m.kind === 'ret' ? RET_WEIGHT : 1;
    const e = expect(w.r, l.r);
    const kw = kOf(w.n, w.ranked ? RANKED_PRIOR : UNRANKED_PRIOR) * weight; const kl = kOf(l.n, l.ranked ? RANKED_PRIOR : UNRANKED_PRIOR) * weight;
    const surface = surfaceOf(m.court, m.court_name);
    if (surface) {
      // A surface's rating starts from where the player stood when first seen on it.
      const sw = w.s[surface] ?? (w.s[surface] = [w.r, 0]); const sl = l.s[surface] ?? (l.s[surface] = [l.r, 0]);
      const es = expect(sw[0], sl[0]);
      sw[0] += kOf(sw[1], w.ranked ? RANKED_PRIOR : UNRANKED_PRIOR) * weight * (1 - es); sl[0] -= kOf(sl[1], l.ranked ? RANKED_PRIOR : UNRANKED_PRIOR) * weight * (1 - es);
      sw[1] += 1; sl[1] += 1;
    }
    w.r += kw * (1 - e); l.r -= kl * (1 - e);
    w.n += 1; l.n += 1; w.last = m.day; l.last = m.day;
  }
  for (const p of players.values()) if (p.r30 == null) p.r30 = p.r;
  return players;
}

/** A player's rating for a match on a surface: the overall one, moved toward the surface's own by how much is on file there. */
export function ratingOn(p, surface) {
  const s = surface ? p?.s?.[surface] : null;
  if (!p) return null;
  if (!s || !s[1]) return p.r;
  const w = Math.min(0.5, (s[1] / SURFACE_FULL) * 0.5);
  return p.r * (1 - w) + s[0] * w;
}
/** One player's share of a match from the two ratings. */
export const shareFromRatings = (ra, rb) => expect(ra, rb);

/** The ratings as kept: {at, days, players: {key: [name, country, rating, matches, last day, rating 30 days ago, ranked, hard, n, clay, n, grass, n]}}. */
export function packRatings(players, now, extra = {}) {
  const out = {};
  const r1 = (x) => Math.round(x * 10) / 10;
  for (const [key, p] of players) out[key] = [p.name, p.c, r1(p.r), p.n, p.last, r1(p.r30), p.ranked ? 1 : 0, ...['hard', 'clay', 'grass'].flatMap((s) => (p.s[s] ? [r1(p.s[s][0]), p.s[s][1]] : [null, 0]))];
  return { at: now, v: VERSION, ...extra, players: out };
}
export function unpackPlayer(key, row) {
  if (!row) return null;
  const [name, c, r, n, last, r30, ranked, hr, hn, cr, cn, gr, gn] = row;
  const s = {}; if (hn) s.hard = [hr, hn]; if (cn) s.clay = [cr, cn]; if (gn) s.grass = [gr, gn];
  return { key, id: Number(key.split(':')[1]), tour: key.split(':')[0], name, c, r, n, last, r30, ranked: Boolean(ranked), s };
}

const indexes = new WeakMap();
const surname = (key) => key.split(' ').filter(Boolean).at(-1) ?? '';
/**
 * The player a sportsbook's name is, from the ratings: the same name; else
 * the one player of that tour with the same surname and first initial.
 * Where two players share a name, the one seen on court most lately.
 */
export function findPlayer(ratings, tour, name) {
  if (!ratings?.players) return null;
  let index = indexes.get(ratings);
  if (!index) {
    index = new Map();
    for (const [key, row] of Object.entries(ratings.players)) { const k = `${key.split(':')[0]}|${nameKey(row[0])}`; if (!index.has(k)) index.set(k, []); index.get(k).push(key); }
    indexes.set(ratings, index);
  }
  const want = nameKey(name); if (!want) return null;
  const latest = (keys) => [...keys].sort((x, y) => String(ratings.players[y][4] ?? '').localeCompare(String(ratings.players[x][4] ?? '')))[0];
  const exact = index.get(`${tour}|${want}`);
  if (exact?.length) { const key = latest(exact); return unpackPlayer(key, ratings.players[key]); }
  const sn = surname(want); if (sn.length < 4) return null;
  const near = [];
  for (const [k, keys] of index) { const [t, nk] = k.split('|'); if (t === tour && surname(nk) === sn && nk[0] === want[0]) near.push(...keys); }
  return near.length === 1 ? unpackPlayer(near[0], ratings.players[near[0]]) : null;
}

/** Every result on file from `since` on, the oldest first, as the ratings read them. */
async function allRows(env, since) {
  const out = [];
  for (let offset = 0; ; offset += 20000) {
    const { results } = await env.DB.prepare('SELECT tour, day, tid, tier, court, court_name, country, w_id, w_name, w_c, l_id, l_name, l_c, score, kind, w_odd, l_odd FROM tennis_matches WHERE day >= ? ORDER BY day, id LIMIT 20000 OFFSET ?').bind(since, offset).all();
    out.push(...(results ?? []));
    if (!results || results.length < 20000) break;
  }
  return out;
}

/** The ratings made again from everything on file, and kept. Returns how many players and matches. */
export async function rebuildRatings(env, now = Date.now(), days = RESEARCH_DAYS) {
  await ensureResearchTables(env);
  const rows = await allRows(env, dayStr(now - days * 864e5));
  const ranks = await getLowerRanks(env).catch(() => null);
  // The rule is tested on a pass of its own, made without the rankings: each match's read as it would have stood going in, against the
  // price the source kept and the result. This week's ranking is itself made of the results being tested (a player's points today hold
  // the matches of the months before), so a rating started from it would know some of what it is asked to call. Started from the level
  // alone, the test is the harder of the two, and nothing in it is known early.
  const samples = [];
  rateMatches(rows, null, { now, onMatch: (m, w, l, net) => { const s = sampleOf(m, w, l, net); if (s) samples.push(s); } });
  const players = rateMatches(rows, ranks, { now });
  await env.POTD_KV.put(RESEARCH_RATINGS_KEY, JSON.stringify(packRatings(players, now, { matches: rows.length, from: rows[0]?.day ?? null, to: rows.at(-1)?.day ?? null })), { expirationTtl: STATE_TTL });
  await env.POTD_KV.put(RESEARCH_BACKTEST_KEY, JSON.stringify({ at: now, from: rows[0]?.day ?? null, to: rows.at(-1)?.day ?? null, matches: rows.length, ...summariseBacktest(samples) }), { expirationTtl: STATE_TTL }).catch(() => {});
  return { players: players.size, matches: rows.length };
}
export const getResearchRatings = (env) => readJson(env, RESEARCH_RATINGS_KEY);
export const getResearchBacktest = (env) => readJson(env, RESEARCH_BACKTEST_KEY);

/* ---------------------------------------------------------------- what is set on a rating for the match, and the test of the rule */

/**
 * What is set on a rating for the match itself, in rating points (twenty
 * is about three points of win share between even players). They are
 * small on purpose: the results are the read, and these are the things a
 * results table cannot see. Each is said on the card when it applies.
 */
export const READ_ADJUST = { home: 20, rust: -30, load: -15, retired: -40, h2h: 15, h2hCap: 30 };
/** No match in this many days is rust; a retirement inside RETIRED_DAYS is still a doubt. */
export const RUST_DAYS = 35;
export const RETIRED_DAYS = 14;
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
/** The rating points a player's flags are worth: {home, rust, load, retired}. */
export const flagPoints = (f) => (f.home ? READ_ADJUST.home : 0) + (f.rust ? READ_ADJUST.rust : 0) + (f.load ? READ_ADJUST.load : 0) + (f.retired ? READ_ADJUST.retired : 0);
/** The rating points of a head to head, for the player who leads it by `net`. */
export const h2hPoints = (net) => Math.sign(net) * Math.min(READ_ADJUST.h2hCap, Math.abs(net) * READ_ADJUST.h2h);
/** A player's flags going into a match on `day`, from the ratings' running state. */
function flagsGoingIn(p, day, country) {
  const off = p.last ? daysBetween(p.last, day) : null;
  const from = addDays(day, -3);
  const last3 = p.days.filter(([d]) => d >= from);
  return { home: Boolean(country && p.c && String(country).toUpperCase() === String(p.c).toUpperCase()), rust: off != null && off > RUST_DAYS, retired: Boolean(p.retLoss) && off != null && off <= RETIRED_DAYS, load: last3.length >= 3 && last3.reduce((n, [, s]) => n + s, 0) >= 7 };
}

/** The matches each player needs on file for a read: fewer than the first is no read, fewer than the second a partial one. */
export const READ_PARTIAL = 4;
export const READ_FULL = 8;

/**
 * One match as the back-test keeps it, from the two players as they stood
 * going in: the research's share for the winner with and without the
 * match's adjustments, the price's share for the winner, the two prices.
 * Null for a match with no prices, above the Challenger and ITF levels,
 * or with too little on file for either player.
 */
function sampleOf(m, w, l, net) {
  if (!(m.w_odd > 1) || !(m.l_odd > 1) || (m.tier ?? 0) > 1) return null;
  const least = Math.min(w.n, l.n);
  if (least < READ_PARTIAL) return null;
  const surface = surfaceOf(m.court, m.court_name);
  const rw = ratingOn(w, surface); const rl = ratingOn(l, surface);
  const fw = flagsGoingIn(w, m.day, m.country); const fl = flagsGoingIn(l, m.day, m.country);
  const iw = 1 / m.w_odd; const il = 1 / m.l_odd;
  return { p0: expect(rw, rl), p: expect(rw + flagPoints(fw) + h2hPoints(net), rl + flagPoints(fl)), mk: iw / (iw + il), iw, il, wOdd: m.w_odd, lOdd: m.l_odd, depth: least >= READ_FULL ? 'full' : 'partial', odd: (m.w_id + m.l_id) % 2 === 1, ret: m.kind === 'ret' };
}

/** The rules the back-test runs side by side: the one in use, and each of its numbers moved. */
export const BACKTEST_RULES = {
  'in use': LOWER_RULE,
  'weight 0.3': { ...LOWER_RULE, weight: { full: 0.3, partial: 0.2 } },
  'weight 0.7': { ...LOWER_RULE, weight: { full: 0.7, partial: 0.5 } },
  'edge 0.02': { ...LOWER_RULE, edge: 0.02 },
  'edge 0.05': { ...LOWER_RULE, edge: 0.05, edgeDog: 0.08 },
  'edge 0.08': { ...LOWER_RULE, edge: 0.08, edgeDog: 0.1 },
  'with missed prices': { ...LOWER_RULE, edgeDog: 0.06 },
  'full reads only': { ...LOWER_RULE, weight: { full: 0.5 } },
  'no limit apart': { ...LOWER_RULE, apart: 9 },
};

/**
 * The back-test's figures from its samples: how well the price, the
 * research and blends of the two called the winners (log loss, lower is
 * better); how the research's disagreements with the price turned out;
 * and each rule's leans at a unit each, at the prices the source kept.
 */
export function summariseBacktest(samples) {
  const r3 = (x) => Math.round(x * 1000) / 1000; const r2 = (x) => Math.round(x * 100) / 100;
  const n = samples.length;
  if (!n) return { samples: 0 };
  const loss = (f) => r3(-samples.reduce((t, s) => t + Math.log(Math.min(0.999, Math.max(0.001, f(s)))), 0) / n);
  const calls = { price: loss((s) => s.mk), research: loss((s) => s.p), 'research, no adjustments': loss((s) => s.p0) };
  for (const w of [0.2, 0.3, 0.4, 0.5, 0.6, 0.7]) calls[`blend ${w}`] = loss((s) => s.mk + w * (s.p - s.mk));
  // Where the research and the price disagree about a player, how often that player won, against what the price said.
  const gaps = [[0.05, 0.1], [0.1, 0.15], [0.15, 0.25], [0.25, 1]].map(([lo, hi]) => {
    let k = 0; let won = 0; let priced = 0; let units = 0;
    for (const s of samples) {
      // The side the research likes more than the price does: the winner's when its share by research is the higher of the two.
      const up = s.p - s.mk; const side = up >= 0 ? 'w' : 'l'; const gap = Math.abs(up);
      if (gap < lo || gap >= hi) continue;
      k += 1; priced += side === 'w' ? s.mk : 1 - s.mk;
      if (side === 'w') { won += 1; units += s.wOdd - 1; } else units -= 1;
    }
    return { gap: `${lo}-${hi}`, n: k, won: k ? r3(won / k) : null, priced: k ? r3(priced / k) : null, units: r2(units), roi: k ? r3(units / k) : null };
  });
  const rules = {};
  for (const [name, rule] of Object.entries(BACKTEST_RULES)) {
    const t = { leans: 0, wins: 0, units: 0, edge: { n: 0, wins: 0, units: 0 }, price: { n: 0, wins: 0, units: 0 }, fav: { n: 0, wins: 0, units: 0 }, dog: { n: 0, wins: 0, units: 0 }, none: {} };
    for (const s of samples) {
      // Which of the two is called player A is the match's own coin: the rule must not know the winner.
      const aWon = s.odd;
      const pModel = aWon ? s.p : 1 - s.p; const mA = aWon ? s.mk : 1 - s.mk;
      const implied = aWon ? { a: s.iw, b: s.il } : { a: s.il, b: s.iw };
      const c = edgeCall({ pModel, market: { a: mA, b: 1 - mA }, implied, depth: s.depth }, rule);
      if (c.kind !== 'lean') { t.none[c.reason] = (t.none[c.reason] ?? 0) + 1; continue; }
      const win = (c.side === 'a') === aWon; const taken = win ? s.wOdd : s.lOdd; const u = win ? taken - 1 : -1;
      t.leans += 1; t.wins += win ? 1 : 0; t.units += u;
      // By what was found (a clear edge, a missed price) and by the price taken (under even money, or even and over).
      for (const b of [t[c.find], taken >= 2 ? t.dog : t.fav]) { b.n += 1; b.wins += win ? 1 : 0; b.units += u; }
    }
    const fin = (b) => ({ n: b.n, wins: b.wins, units: r2(b.units), roi: b.n ? r3(b.units / b.n) : null });
    rules[name] = { leans: t.leans, wins: t.wins, units: r2(t.units), roi: t.leans ? r3(t.units / t.leans) : null, share: r3(t.leans / n), edge: fin(t.edge), price: fin(t.price), fav: fin(t.fav), dog: fin(t.dog), none: t.none };
  }
  // Every favourite by the price at a unit each: what the book's cut costs with no read at all.
  let favUnits = 0; for (const s of samples) favUnits += s.mk >= 0.5 ? s.wOdd - 1 : -1;
  return { samples: n, full: samples.filter((s) => s.depth === 'full').length, cut: r3(samples.reduce((t, s) => t + s.iw + s.il - 1, 0) / n), calls, gaps, rules, favourites: { units: r2(favUnits), roi: r3(favUnits / n) } };
}

/* ---------------------------------------------------------------- the reader */

/** The next read: the last two days' results when they are due again, then a day's fixtures when its slot is open and unread, else the next week back of the tour that is less far back; null when all is on file. */
export function nextJob(state, now, days) {
  const today = dayStr(now);
  for (const tour of TOURS) if (!(now - (state.fresh?.[tour] ?? 0) < RESEARCH_FRESH_MS)) return { kind: 'fresh', tour, from: addDays(today, -1), to: today, page: 1 };
  for (const [day, slot] of fixtureSlots(now)) for (const tour of TOURS) if (!state.fx?.[`${tour}:${day}:${slot}`]) return { kind: 'fixtures', tour, day, slot, page: 1 };
  const floor = addDays(today, -days);
  const open = TOURS.map((tour) => ({ tour, to: state.back?.[tour] ?? addDays(today, -2) })).filter((x) => x.to >= floor).sort((x, y) => (x.to < y.to ? 1 : x.to > y.to ? -1 : 0));
  if (!open.length) return null;
  const { tour, to } = open[0];
  const from = addDays(to, -(RESEARCH_SPAN_DAYS - 1));
  return { kind: 'back', tour, from: from < floor ? floor : from, to, page: 1 };
}

/** The call for a span in one of the forms: a span of days in one call, or its latest day not yet read (`job.cur`). */
export function callUrl(job, form) {
  const path = form.span ? `results/${job.from}/${job.to}` : `results/${job.cur ?? job.to}`;
  const q = [`pageSize=${RESEARCH_PAGE}`, `pageNo=${job.page}`];
  if (form.include) q.push(`include=${encodeURIComponent(INCLUDE)}`);
  if (form.filter) q.push(`filter=${encodeURIComponent('PlayerGroup:singles')}`);
  return `https://${HOST}/tennis/v2/${job.tour}/${path}?${q.join('&')}`;
}

// Between calls the tick rests in memory, so a minute with nothing to do costs no storage read.
let restUntil = 0;

/**
 * One tick: at most one call to the source. Reads the next page of the
 * span in hand, writes its matches to the database, and when a span is
 * done makes the ratings again. Returns what it did. `deps.fetchPage(url,
 * job, form)` stands in for the source in tests and answers {status,
 * body}.
 */
export async function runResearchTick(env, now = Date.now(), { deps = {} } = {}) {
  if (!deps.noRest && now < restUntil) return { skipped: true, reason: 'resting' };
  const rest = (until, reason) => { restUntil = until; return { skipped: true, reason }; };
  if (!env.DB) return rest(now + 30 * 60e3, 'no database');
  const { daily, days } = researchBudget(env);
  let state = await readJson(env, RESEARCH_STATE_KEY);
  if (!state || state.v !== VERSION) state = { v: VERSION, day: state?.day ?? null, calls: state?.calls ?? 0, form: 0, formOk: false, fresh: {}, back: {}, job: null, counts: { calls: 0, rows: 0, raw: 0, doubles: 0 }, shape: null };
  if (state.halted) return rest(now + 30 * 60e3, `stopped: ${state.halted}`);
  if (state.retryAt > now) return rest(Math.min(state.retryAt, now + 10 * 60e3), 'waiting after a failed read');
  const day = etDay(now);
  const calls = state.day === day ? state.calls ?? 0 : 0;
  // A walk back left mid-span keeps its place, but never ahead of the day's own results and fixtures. Held in `state.job`, a span stopped
  // on its third page at the day's reserve stood in front of them until midnight Eastern (2026-11-30: the day's results unread for twenty-two
  // hours, so a ticket's straight-sets legs had no score to be graded from). It steps aside (`paused`) and is taken up again after them.
  const due = nextJob(state, now, days);
  if (state.job?.kind === 'back' && due && due.kind !== 'back') { state.paused = state.job; state.job = null; }
  else if (!state.job && state.paused && (!due || due.kind === 'back')) { state.job = state.paused; state.paused = null; }
  const job = state.job ?? due;
  if (!job) return rest(now + 10 * 60e3, 'everything is on file');
  if (calls >= daily) return rest(now + 10 * 60e3, 'the day\'s calls are spent');
  // The walk back stops short of the day's last calls: those are for the day's own results and fixtures (RESEARCH_RESERVE).
  if (job.kind === 'back' && calls >= daily - Math.min(RESEARCH_RESERVE, daily / 2)) return rest(now + 10 * 60e3, 'the rest of the day\'s calls are kept for today\'s results and fixtures');
  const key = (env.RAPIDAPI_TENNIS_KEY ?? '').trim();
  if (!key && !deps.fetchPage) return rest(now + 30 * 60e3, 'no key');
  if (job.kind === 'fixtures') return fixturesStep(env, state, job, { now, day, calls, key, deps, rest });
  const form = CALL_FORMS[state.form] ?? CALL_FORMS[0];
  if (!form.span && !job.cur) job.cur = job.to;
  const url = callUrl(job, form);
  let body = null; let status = 0; let error = null;
  try {
    if (deps.fetchPage) ({ status, body } = await deps.fetchPage(url, job, form));
    else { const res = await fetch(url, { headers: { 'x-rapidapi-host': HOST, 'x-rapidapi-key': key, Accept: 'application/json' } }); status = res.status; if (res.ok) body = await res.json(); }
    if (!body) error = `HTTP ${status}`;
  } catch (e) { error = String(e?.message ?? e).slice(0, 120); }
  state.day = day; state.calls = calls + 1; state.at = now; state.error = error; state.job = job;
  state.counts = { ...state.counts, calls: (state.counts?.calls ?? 0) + 1 };
  const save = () => env.POTD_KV.put(RESEARCH_STATE_KEY, JSON.stringify(state), { expirationTtl: STATE_TTL });
  if (!body) {
    // A form of the call the source will not take: the next form, from the span's first page. Out of forms, or the day's allowance gone: wait.
    if ([400, 404, 422].includes(status) && !state.formOk) {
      state.tried = [...(state.tried ?? []), `${state.form}: HTTP ${status}`];
      if (state.form + 1 < CALL_FORMS.length) { state.form += 1; state.job = { ...job, page: 1, cur: null }; } else state.halted = 'the source refused every form of the call';
    } else state.retryAt = now + (status === 429 ? 3 * 3600e3 : 15 * 60e3);
    await save();
    return rest(now + 60e3, `read failed: ${error}`);
  }
  const page = parseResults(body, job.tour);
  // An answer with nothing in it, before any form has sent a match: a week of tennis is never empty, so this form (a filter the source
  // does not know, say) is taken as refused and the next is tried.
  if (!page.raw && !state.formOk) {
    state.tried = [...(state.tried ?? []), `${state.form}: empty`];
    if (state.form + 1 < CALL_FORMS.length) { state.form += 1; state.job = { ...job, page: 1, cur: null }; } else state.halted = 'the source sent no results in any form of the call';
    await save();
    return rest(now + 60e3, 'an empty answer');
  }
  // What the source sent, cut short, for holding the reader to it: kept from the first answer, and again whenever a page reads differently.
  if (!state.shape || (page.raw > 0 && !page.rows.length)) {
    const raw = rowsOf(body);
    state.shape = { url: url.replace(/^https:\/\/[^/]+/, ''), top: Array.isArray(body) ? 'array' : Object.entries(body ?? {}).slice(0, 12).map(([k, v]) => `${k}:${Array.isArray(v) ? `list of ${v.length}` : v && typeof v === 'object' ? `{${Object.keys(v).slice(0, 12).join(',')}}` : JSON.stringify(v)?.slice(0, 60)}`), rows: page.raw, parsed: page.rows.length, doubles: page.doubles, first: raw.slice(0, 3).map((r) => JSON.stringify(r).slice(0, 1800)) };
  }
  // Rows came and none could be read as a singles match: the reader does not fit the source. Stop until it is looked at.
  if (page.raw >= 20 && !page.rows.length && page.doubles < page.raw * 0.9) { state.halted = 'rows came that the reader could not read'; await save(); return rest(now + 30 * 60e3, state.halted); }
  state.formOk = true;
  if (page.rows.length) await storeMatches(env, page.rows, now);
  const c = state.counts;
  state.counts = { ...c, rows: (c.rows ?? 0) + page.rows.length, raw: (c.raw ?? 0) + page.raw, doubles: (c.doubles ?? 0) + page.doubles, said: (c.said ?? 0) + page.rows.filter((r) => r.said).length, first: (c.first ?? 0) + page.rows.filter((r) => r.first).length, court: (c.court ?? 0) + page.rows.filter((r) => r.court != null || r.courtName).length, tier: (c.tier ?? 0) + page.rows.filter((r) => r.tier != null).length };
  let done = false;
  if (page.more && job.page < MAX_PAGES) state.job = { ...job, page: job.page + 1 };
  else if (!form.span && job.cur > job.from) state.job = { ...job, cur: addDays(job.cur, -1), page: 1 };
  else {
    done = true; state.job = null;
    if (job.kind === 'fresh') state.fresh = { ...state.fresh, [job.tour]: now };
    // A span's first day is read again as the next one's last: whether the source counts a span's ends in or out is not known.
    else state.back = { ...state.back, [job.tour]: form.span ? job.from : addDays(job.from, -1) };
  }
  let rated = null;
  if (done) {
    try { rated = await rebuildRatings(env, now, days); state.ratedAt = now; state.players = rated.players; state.matches = rated.matches; } catch (e) { state.error = `ratings: ${String(e?.message ?? e).slice(0, 100)}`; }
    // Once a day, what has aged past the window goes.
    if (state.prunedOn !== day) { state.prunedOn = day; await env.DB.prepare('DELETE FROM tennis_matches WHERE day < ?').bind(dayStr(now - (days + 14) * 864e5)).run().catch(() => {}); }
  }
  await save();
  restUntil = now + 50e3;
  return { skipped: false, tour: job.tour, kind: job.kind, from: job.from, to: job.to, page: job.page, rows: page.rows.length, raw: page.raw, done, rated, calls: state.calls, error: state.error ?? null };
}

/**
 * One read of a day's fixtures for a tour: which tournament each pair of
 * players meets in, kept by the pair (KV tennis:research:fixtures) for the
 * reads of the board's matches. A read that fails is not asked again: the
 * slot is spent, and the read of a match falls back to the event's name.
 */
async function fixturesStep(env, state, job, { now, day, calls, key, deps, rest }) {
  const url = `https://${HOST}/tennis/v2/${job.tour}/fixtures/${job.day}?pageSize=${RESEARCH_PAGE}&pageNo=${job.page}&include=${encodeURIComponent(INCLUDE)}&filter=${encodeURIComponent('PlayerGroup:singles')}`;
  let body = null; let status = 0; let error = null;
  try {
    if (deps.fetchPage) ({ status, body } = await deps.fetchPage(url, job, null));
    else { const res = await fetch(url, { headers: { 'x-rapidapi-host': HOST, 'x-rapidapi-key': key, Accept: 'application/json' } }); status = res.status; if (res.ok) body = await res.json(); }
    if (!body) error = `HTTP ${status}`;
  } catch (e) { error = String(e?.message ?? e).slice(0, 120); }
  state.day = day; state.calls = calls + 1; state.at = now;
  state.counts = { ...state.counts, calls: (state.counts?.calls ?? 0) + 1, fixtureCalls: (state.counts?.fixtureCalls ?? 0) + 1 };
  const slot = `${job.tour}:${job.day}:${job.slot}`;
  const raw = body ? rowsOf(body) : [];
  const rows = raw.map((r) => parseFixture(r, job.tour)).filter(Boolean);
  if (body && (!state.fxShape || (raw.length >= 5 && !rows.length))) state.fxShape = { url: url.replace(/^https:\/\/[^/]+/, ''), rows: raw.length, parsed: rows.length, first: raw.slice(0, 2).map((r) => JSON.stringify(r).slice(0, 1500)) };
  if (rows.length) {
    const kept = (await readJson(env, RESEARCH_FIXTURES_KEY)) ?? { rows: {} };
    const floor = addDays(dayStr(now), -1);
    const out = Object.fromEntries(Object.entries(kept.rows ?? {}).filter(([, f]) => !(f[6] < floor)));
    for (const f of rows) out[fixtureKey(f.tour, f.id1, f.id2)] = [f.tid, f.tname, f.court, f.courtName, f.country, f.tier, f.day ?? job.day];
    await env.POTD_KV.put(RESEARCH_FIXTURES_KEY, JSON.stringify({ at: now, rows: out }), { expirationTtl: 4 * 86400 });
    state.fixturesAt = now;
  }
  const more = body ? (typeof body.hasNextPage === 'boolean' ? body.hasNextPage : raw.length >= RESEARCH_PAGE) : false;
  if (more && job.page < 4) state.job = { ...job, page: job.page + 1 };
  else {
    state.job = null;
    const floor = addDays(dayStr(now), -2);
    state.fx = { ...Object.fromEntries(Object.entries(state.fx ?? {}).filter(([k]) => k.split(':')[1] >= floor)), [slot]: now };
    if (error) state.fxError = `${slot}: ${error}`;
  }
  await env.POTD_KV.put(RESEARCH_STATE_KEY, JSON.stringify(state), { expirationTtl: STATE_TTL });
  rest(now + 50e3, 'fixtures read');
  return { skipped: false, tour: job.tour, kind: 'fixtures', day: job.day, page: job.page, rows: rows.length, raw: raw.length, done: !state.job, calls: state.calls, error };
}
/** The fixtures on file: {at, rows: {`tour:lowId:highId`: [tid, name, court, court name, country, tier, day]}}, or null. */
export const getResearchFixtures = (env) => readJson(env, RESEARCH_FIXTURES_KEY);
/** A fixture row as the event a read takes. */
const eventOfFixture = (tour, f) => (f ? { tour, tid: f[0], tname: f[1], court: f[2], court_name: f[3], country: f[4], tier: f[5] } : null);

/** Where the research stands, for checking: the reader's state, what is on file by tour, and the ratings' size. */
export async function researchStatus(env, now = Date.now()) {
  const [state, ratings] = await Promise.all([readJson(env, RESEARCH_STATE_KEY), readJson(env, RESEARCH_RATINGS_KEY)]);
  let onFile = null;
  try { await ensureResearchTables(env); onFile = (await env.DB.prepare('SELECT tour, COUNT(*) AS matches, MIN(day) AS first, MAX(day) AS last, SUM(CASE WHEN court IS NOT NULL OR court_name IS NOT NULL THEN 1 ELSE 0 END) AS with_court, SUM(CASE WHEN tier IS NOT NULL THEN 1 ELSE 0 END) AS with_tier, SUM(CASE WHEN w_odd IS NOT NULL THEN 1 ELSE 0 END) AS with_odds FROM tennis_matches GROUP BY tour').all()).results ?? []; } catch (e) { onFile = `unread: ${String(e?.message ?? e).slice(0, 100)}`; }
  const { daily, days } = researchBudget(env);
  return {
    at: state?.at ?? null, budget: { daily, days, used: state?.day === etDay(now) ? state.calls ?? 0 : 0 }, form: state ? CALL_FORMS[state.form] : null, formOk: state?.formOk ?? false, tried: state?.tried ?? [],
    job: state?.job ?? null, fresh: state?.fresh ?? {}, back: state?.back ?? {}, halted: state?.halted ?? null, error: state?.error ?? null, counts: state?.counts ?? null,
    fixtures: { at: state?.fixturesAt ?? null, slots: Object.keys(state?.fx ?? {}), error: state?.fxError ?? null, shape: state?.fxShape ?? null },
    onFile, ratings: ratings ? { at: ratings.at, players: Object.keys(ratings.players ?? {}).length, matches: ratings.matches ?? null, from: ratings.from ?? null, to: ratings.to ?? null } : null, shape: state?.shape ?? null,
  };
}

/* ---------------------------------------------------------------- the deep dive */

export const RESEARCH_READS_KEY = LOWER_READS_KEY;
const READS_VERSION = 1;
const READS_TTL = 3 * 86400;
/** A player's latest matches read for a match. */
export const HISTORY_ROWS = 40;
/** The days back a player's matches count toward a read's depth. */
export const READ_WINDOW_DAYS = 120;
const STOP = new Set(['itf', 'atp', 'wta', 'men', 'mens', 'women', 'womens', 'challenger', 'ch', 'singles', 'open', 'de', 'the', 'tour', 'world', 'tennis', 'cup', 'trophy', 'international', '125', '125k']);
const eventWords = (name) => String(name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w));
const levelWord = (name) => /\b([mw])\s?(\d{2,3})\b/i.exec(String(name ?? ''))?.slice(1).join('').toLowerCase() ?? null;

/**
 * The source's tournament for a sportsbook's name of one ("ITF M15
 * Madrid" is the source's "M15 Madrid"): the one event of that tour, from
 * the last days' results, whose place is named in the book's name, the
 * one with the same level (M15, W75) where two share a place. Null when
 * none or more than one fits.
 */
export function eventFor(comp, tour, events) {
  const want = new Set(eventWords(comp)); const level = levelWord(comp);
  const place = (e) => eventWords(e.tname).filter((w) => !/^[mw]\d{2,3}$/.test(w));
  const fits = (events ?? []).filter((e) => e.tour === tour && place(e).length && place(e).every((w) => want.has(w)));
  if (fits.length <= 1) return fits[0] ?? null;
  const same = fits.filter((e) => levelWord(e.tname) === level);
  return same.length === 1 ? same[0] : null;
}

/** A player's rows as their own matches, the latest first: {day, won, opp, oppId, oppC, sets, dropped, surface, tid, tname, tier, round, ret}. */
export function historyOf(id, rows) {
  return [...(rows ?? [])].sort((x, y) => (x.day < y.day ? 1 : x.day > y.day ? -1 : (y.round ?? 0) - (x.round ?? 0))).map((m) => {
    const won = m.w_id === id;
    const sets = setsOf(m.score);
    return { id: m.id, day: m.day, won, opp: won ? m.l_name : m.w_name, oppId: won ? m.l_id : m.w_id, oppC: won ? m.l_c : m.w_c, score: m.score ?? '', sets: sets.length, dropped: sets.filter(([a, b]) => (won ? b > a : a > b)).length, surface: surfaceOf(m.court, m.court_name), tid: m.tid, tname: m.tname, tier: m.tier, round: m.round, ret: m.kind === 'ret' };
  });
}

/**
 * One player's side of a match from their history: the form, the surface,
 * who they beat and lost to, the week so far, the rest. `ctx` is {day (the
 * match's), surface, event, rankOfName(name), ratingOfId(id)}.
 */
export function dossier(player, history, ctx) {
  const { day, surface = null, event = null, rankOfName = () => null, ratingOfId = () => null } = ctx;
  const since = (n) => addDays(day, -n);
  const rec = (rows) => [rows.filter((m) => m.won).length, rows.filter((m) => !m.won).length];
  const past = history.filter((m) => m.day <= day);
  const tag = (m) => ({ n: m.opp, rk: rankOfName(m.opp)?.rank ?? null, day: m.day, sc: m.score });
  const strength = (m) => ratingOfId(m.oppId) ?? 0;
  // An opponent is named once however often they met, and a player the source has no name for is not named.
  const named = (rows, n) => { const seen = new Set(); const out = []; for (const m of rows) { if (!m.opp || /^unknown\b/i.test(m.opp) || seen.has(m.oppId)) continue; seen.add(m.oppId); out.push(tag(m)); if (out.length >= n) break; } return out; };
  const here = event?.tid != null ? past.filter((m) => m.tid === event.tid && m.day >= since(9)) : [];
  const last3 = past.filter((m) => m.day >= since(3));
  const latest = past[0] ?? null;
  const off = latest ? daysBetween(latest.day, day) : null;
  const flags = [];
  if (off != null && off > RUST_DAYS) flags.push('rust');
  if (latest && !latest.won && latest.ret && off <= RETIRED_DAYS) flags.push('retired');
  if (last3.length >= 3 && last3.reduce((n, m) => n + m.sets, 0) >= 7) flags.push('load');
  return {
    id: player.id, name: player.name, c: player.c ?? null, rank: rankOfName(player.name)?.rank ?? null,
    r: Math.round(ratingOn(player, surface)), base: Math.round(player.r), trend: Math.round(player.r - (player.r30 ?? player.r)),
    n: past.filter((m) => m.day >= since(READ_WINDOW_DAYS)).length,
    last10: rec(past.slice(0, 10)), l5: past.slice(0, 5).map((m) => (m.won ? 'W' : 'L')).join(''),
    month: rec(past.filter((m) => m.day >= since(30))),
    sv: surface ? rec(past.filter((m) => m.surface === surface)) : null,
    beat: named(past.filter((m) => m.won && m.day >= since(45)).sort((x, y) => strength(y) - strength(x)), 3),
    lost: named(past.filter((m) => !m.won), 2),
    here: here.length ? { w: here.filter((m) => m.won).length, n: here.length, dropped: here.reduce((n, m) => n + m.dropped, 0) } : null,
    week: past.filter((m) => m.day >= since(7)).length, off,
    level: event?.tier != null ? past.slice(0, 20).filter((m) => (m.tier ?? 0) >= event.tier).length : null,
    home: Boolean(event?.country && player.c && String(event.country).toUpperCase() === String(player.c).toUpperCase()),
    flags,
  };
}

/**
 * The read of one match from the two players' ratings and histories:
 * {v, at, depth: 'full'|'partial'|'thin', surface, indoor, event: {name,
 * country}, a, b (each a dossier), h2h, adjust: [{side, points, what}],
 * pModel (player A's share by the research alone)}. A 'thin' read has no
 * share: too little is on file for one of the two.
 */
export function matchRead(m, { playerA, playerB, rowsA, rowsB, event = null, now = Date.now(), rankOfName = () => null, ratingOfId = () => null } = {}) {
  const day = dayStr(Math.max(m.start ?? now, now));
  const surface = event ? surfaceOf(event.court, event.court_name) : null;
  const base = { v: READS_VERSION, at: now, surface, indoor: event ? isIndoor(event.court, event.court_name) : false, event: event ? { name: event.tname ?? null, country: event.country ?? null, tier: event.tier ?? null } : null };
  if (!playerA || !playerB) return { ...base, depth: 'thin', missing: [playerA ? null : m.a, playerB ? null : m.b].filter(Boolean), a: null, b: null, pModel: null };
  const ctx = { day, surface, event, rankOfName, ratingOfId };
  const hA = historyOf(playerA.id, rowsA); const hB = historyOf(playerB.id, rowsB);
  const a = dossier(playerA, hA, ctx); const b = dossier(playerB, hB, ctx);
  // The two players' meetings on file, from either one's rows, each once.
  const met = [...new Map([...hA.filter((x) => x.oppId === playerB.id).map((x) => [x.id, { day: x.day, won: x.won ? 'a' : 'b', sc: x.score, surface: x.surface }]), ...hB.filter((x) => x.oppId === playerA.id).map((x) => [x.id, { day: x.day, won: x.won ? 'b' : 'a', sc: x.score, surface: x.surface }])]).values()].sort((x, y) => (x.day < y.day ? 1 : -1));
  const h2h = met.length ? { a: met.filter((x) => x.won === 'a').length, b: met.filter((x) => x.won === 'b').length, last: met[0] } : null;
  const least = Math.min(a.n, b.n);
  const depth = least >= READ_FULL ? 'full' : least >= READ_PARTIAL ? 'partial' : 'thin';
  const adjust = [];
  for (const [side, p] of [['a', a], ['b', b]]) for (const what of ['home', 'rust', 'load', 'retired']) if (what === 'home' ? p.home : p.flags.includes(what)) adjust.push({ side, points: READ_ADJUST[what], what });
  if (h2h && h2h.a !== h2h.b) { const net = h2h.a - h2h.b; adjust.push({ side: net > 0 ? 'a' : 'b', points: Math.abs(h2hPoints(net)), what: 'h2h' }); }
  const plus = (side) => adjust.filter((x) => x.side === side).reduce((n, x) => n + x.points, 0);
  const pModel = depth === 'thin' ? null : Math.round(shareFromRatings(ratingOn(playerA, surface) + plus('a'), ratingOn(playerB, surface) + plus('b')) * 1000) / 1000;
  return { ...base, depth, ...(depth === 'thin' ? { missing: [a.n < READ_PARTIAL ? m.a : null, b.n < READ_PARTIAL ? m.b : null].filter(Boolean) } : {}), a, b, h2h, adjust, pModel };
}

const lowerTour = (comp) => { const n = String(comp ?? ''); return /\bitf\s+w\d|women|ladies|\bwta\b/i.test(n) || (/\b125k?\b/i.test(n) && !/challenger|\batp\b/i.test(n)) ? 'wta' : 'atp'; };

/**
 * The reads for the lower board's matches still to come, kept for the
 * board (KV tennis:research:reads, by the board's match id). A match is
 * read when it has no read, or its read is older than the ratings. One
 * query a player, a batch a few matches. Returns how many were read.
 * `log` is the lower board's log (KV tennis:lower).
 */
export async function buildResearchReads(env, log, now = Date.now(), { force = false } = {}) {
  const upcoming = Object.values(log?.matches ?? {}).filter((m) => !m.result && m.start > now - 4 * 3600e3 && m.a && m.b);
  const kept = (await readJson(env, RESEARCH_READS_KEY)) ?? { reads: {} };
  // When the ratings were last made is in the reader's state: the ratings themselves are read only when a match is due.
  const ratedAt = (await readJson(env, RESEARCH_STATE_KEY))?.ratedAt ?? 0;
  if (!ratedAt) return { read: 0, kept: 0, reason: 'no ratings yet' };
  const due = upcoming.filter((m) => force || !kept.reads?.[m.id] || kept.reads[m.id].v !== READS_VERSION || kept.reads[m.id].at < ratedAt);
  const reads = Object.fromEntries(upcoming.map((m) => [m.id, kept.reads?.[m.id]]).filter(([, r]) => r));
  if (!due.length) { if (Object.keys(reads).length !== Object.keys(kept.reads ?? {}).length) await env.POTD_KV.put(RESEARCH_READS_KEY, JSON.stringify({ at: kept.at ?? now, ratingsAt: ratedAt, reads }), { expirationTtl: READS_TTL }); return { read: 0, kept: Object.keys(reads).length }; }
  const ratings = await getResearchRatings(env);
  if (!ratings?.players) return { read: 0, kept: 0, reason: 'no ratings yet' };
  await ensureResearchTables(env);
  const ranks = await getLowerRanks(env).catch(() => null);
  const events = (await env.DB.prepare('SELECT tour, tid, tname, MAX(court) AS court, MAX(court_name) AS court_name, MAX(country) AS country, MAX(tier) AS tier, MAX(day) AS last FROM tennis_matches WHERE day >= ? AND tid IS NOT NULL GROUP BY tour, tid, tname').bind(dayStr(now - 9 * 864e5)).all()).results ?? [];
  const fixtures = (await getResearchFixtures(env))?.rows ?? {};
  // The tournaments the fixtures name are events too: one that starts this week has no result yet, and its name is all there is to find it by.
  const listed = new Map(events.map((e) => [`${e.tour}:${e.tid}`, e]));
  for (const [k, f] of Object.entries(fixtures)) { const tour = k.split(':')[0]; if (f[0] != null && !listed.has(`${tour}:${f[0]}`)) listed.set(`${tour}:${f[0]}`, eventOfFixture(tour, f)); }
  const known = [...listed.values()];
  const history = env.DB.prepare(`SELECT id, day, tid, tname, tier, court, court_name, round, w_id, w_name, w_c, l_id, l_name, l_c, score, kind FROM tennis_matches WHERE tour = ? AND (w_id = ? OR l_id = ?) ORDER BY day DESC LIMIT ${HISTORY_ROWS}`);
  for (let i = 0; i < due.length; i += 20) {
    const chunk = due.slice(i, i + 20).map((m) => { const tour = m.tour ?? lowerTour(m.comp); return { m, tour, a: findPlayer(ratings, tour, m.a), b: findPlayer(ratings, tour, m.b) }; });
    const asks = chunk.flatMap((x) => [x.a, x.b].filter(Boolean).map((p) => ({ x, p })));
    const got = asks.length ? await env.DB.batch(asks.map(({ x, p }) => history.bind(x.tour, p.id, p.id))) : [];
    const rowsFor = new Map(asks.map(({ p }, k) => [p.key, got[k]?.results ?? []]));
    for (const x of chunk) {
      const rowsA = x.a ? rowsFor.get(x.a.key) : []; const rowsB = x.b ? rowsFor.get(x.b.key) : [];
      // The event: the one the source's own fixture puts the two players in; else the one the book's name for it fits, among this week's
      // results and the fixtures' tournaments. Never the one both players have just been in: on a Sunday that is last week's, in another
      // country (2026-11-29: a Bogota qualifier read as "San Salvador Challenger (ESA), hard"). No event is said as none.
      const event = (x.a && x.b ? eventOfFixture(x.tour, fixtures[fixtureKey(x.tour, x.a.id, x.b.id)]) : null) ?? eventFor(x.m.comp, x.tour, known);
      reads[x.m.id] = matchRead(x.m, {
        playerA: x.a, playerB: x.b, rowsA, rowsB, event, now,
        rankOfName: (name) => rankOf(ranks?.[x.tour] ?? null, name),
        ratingOfId: (id) => ratings.players[`${x.tour}:${id}`]?.[2] ?? null,
      });
    }
  }
  await env.POTD_KV.put(RESEARCH_READS_KEY, JSON.stringify({ at: now, ratingsAt: ratings.at, reads }), { expirationTtl: READS_TTL });
  return { read: due.length, kept: Object.keys(reads).length };
}
/**
 * The scores of matches below the tours from the results on file, for the legs the draw cannot grade (straight
 * sets, a game spread). `asks` is [{id, tour, a, b, start}], the names a sportsbook's. Returns a Map of id to
 * {winner: 'a'|'b', sets: [[a's games, b's games]...], ret}: the one result of those two players from the day
 * before the start on. A match with no result on file yet, or a player the ratings cannot place, has no entry.
 */
export async function lowerScores(env, asks) {
  const out = new Map();
  if (!env?.DB || !asks?.length) return out;
  const ratings = await getResearchRatings(env);
  if (!ratings?.players) return out;
  await ensureResearchTables(env);
  const found = asks.map((x) => ({ x, a: findPlayer(ratings, x.tour, x.a), b: findPlayer(ratings, x.tour, x.b) })).filter((f) => f.a && f.b && Number.isFinite(f.x.start));
  if (!found.length) return out;
  const q = env.DB.prepare('SELECT w_id, l_id, score, kind FROM tennis_matches WHERE tour = ? AND day >= ? AND ((w_id = ? AND l_id = ?) OR (w_id = ? AND l_id = ?)) ORDER BY day DESC LIMIT 1');
  const got = await env.DB.batch(found.map(({ x, a, b }) => q.bind(x.tour, dayStr(x.start - 864e5), a.id, b.id, b.id, a.id)));
  found.forEach(({ x, a }, i) => {
    const row = got[i]?.results?.[0]; if (!row) return;
    // The score is kept the winner's games first: turned to player A's first.
    const aWon = row.w_id === a.id; const sets = setsOf(row.score).map(([w, l]) => (aWon ? [w, l] : [l, w]));
    if (sets.length) out.set(x.id, { winner: aWon ? 'a' : 'b', sets, ret: row.kind === 'ret' });
  });
  return out;
}

/** The reads on file: {at, ratingsAt, reads: {matchId: read}}, or null. */
export const getResearchReads = (env) => readJson(env, RESEARCH_READS_KEY);

// Between looks the reads' tick rests in memory.
let readsRestUntil = 0;
/** How often the board is looked over for matches with no read yet (the runner lists new matches three times an hour). */
export const READS_EVERY_MS = 5 * 60e3;
/** One tick of the reads: every READS_EVERY_MS, the board's matches with no read, or one older than the ratings, are read. */
export async function runResearchReadsTick(env, now = Date.now(), { deps = {} } = {}) {
  if (!deps.noRest && now < readsRestUntil) return { skipped: true, reason: 'resting' };
  readsRestUntil = now + READS_EVERY_MS;
  if (!env.DB) return { skipped: true, reason: 'no database' };
  const log = await readJson(env, TENNIS_LOWER_KEY);
  if (!log?.matches) return { skipped: true, reason: 'no board' };
  return { skipped: false, ...(await buildResearchReads(env, log, now)) };
}
