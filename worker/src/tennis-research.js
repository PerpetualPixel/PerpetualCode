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

export const RESEARCH_STATE_KEY = 'tennis:research:state';
export const RESEARCH_RATINGS_KEY = 'tennis:research:ratings';
const HOST = 'tennis-api-atp-wta-itf.p.rapidapi.com';
/** The free plan's share of the source's 50 calls a day: the live scores take 10, the grading a handful, the rankings a few on a Monday. */
export const RESEARCH_DAILY = 20;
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
/** The reader's version: a state kept by an older reader is begun again by this one. */
const VERSION = 1;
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
 * round, roundName, wId, wName, wC, lId, lName, lC, score, kind}. `kind`
 * is 'ret' for a retirement and null for a match played out.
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
  return {
    id: `${tour}:${rid ?? `${day}:${Math.min(id1, id2)}:${Math.max(id1, id2)}`}`, tour, day,
    tid: numOf(r.tournamentId, t.id, keyed?.[2]), tname: textOf(t.name, r.tournamentName, r.league), tier: numOf(t.rankId, t.rank?.id, r.rankId), court, courtName,
    country: textOf(t.countryAcr, t.country?.acronym, t.country?.name, typeof t.country === 'string' ? t.country : null),
    round: numOf(r.roundId, r.round?.id, keyed?.[3]), roundName: textOf(r.round, r.roundName),
    wId: w.id, wName: w.name, wC: w.c, lId: l.id, lName: l.name, lC: l.c,
    // The score is kept the winner's games first, whoever the source listed first.
    score: (first ? sets : sets.map(([a, b]) => [b, a])).map(([a, b]) => `${a}-${b}`).join(' '),
    kind: /ret|aband|default|disq/i.test(type) ? 'ret' : null,
    said: said != null, first,
  };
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
  tablesReady = true;
}
/** For tests: make the table again. */
export const forgetResearchTables = () => { tablesReady = false; };

/** The rows written to the database, a row read twice written once. */
export async function storeMatches(env, rows, now = Date.now()) {
  await ensureResearchTables(env);
  const sql = `INSERT OR REPLACE INTO tennis_matches (id, tour, day, tid, tname, tier, court, court_name, country, round, round_name, w_id, w_name, w_c, l_id, l_name, l_c, score, kind, at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  for (let i = 0; i < rows.length; i += 50) {
    await env.DB.batch(rows.slice(i, i + 50).map((m) => env.DB.prepare(sql).bind(m.id, m.tour, m.day, m.tid ?? null, m.tname ?? null, m.tier ?? null, m.court ?? null, m.courtName ?? null, m.country ?? null,
      m.round ?? null, m.roundName ?? null, m.wId, m.wName ?? null, m.wC ?? null, m.lId, m.lName ?? null, m.lC ?? null, m.score ?? null, m.kind ?? null, now)));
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
 * the rating thirty days before `now`.
 */
export function rateMatches(rows, ranks = null, { now = Date.now() } = {}) {
  const players = new Map();
  const monthAgo = dayStr(now - 30 * 864e5);
  const get = (tour, id, name, c, tier) => {
    const key = `${tour}:${id}`;
    let p = players.get(key);
    if (!p) {
      const rk = rankOf(ranks?.[tour] ?? null, name);
      p = { name, c: c ?? null, r: rk ? ratingFromPoints(rk.points) : UNRANKED_START[tier] ?? UNRANKED_START.other, n: 0, last: null, r30: null, ranked: Boolean(rk), s: {} };
      players.set(key, p);
    }
    if (name) p.name = name;
    if (c) p.c = c;
    return p;
  };
  for (const m of rows) {
    const w = get(m.tour, m.w_id, m.w_name, m.w_c, m.tier); const l = get(m.tour, m.l_id, m.l_name, m.l_c, m.tier);
    if (m.day >= monthAgo) { if (w.r30 == null) w.r30 = w.r; if (l.r30 == null) l.r30 = l.r; }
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
    const { results } = await env.DB.prepare('SELECT tour, day, tier, court, court_name, w_id, w_name, w_c, l_id, l_name, l_c, kind FROM tennis_matches WHERE day >= ? ORDER BY day, id LIMIT 20000 OFFSET ?').bind(since, offset).all();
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
  const players = rateMatches(rows, ranks, { now });
  await env.POTD_KV.put(RESEARCH_RATINGS_KEY, JSON.stringify(packRatings(players, now, { matches: rows.length, from: rows[0]?.day ?? null, to: rows.at(-1)?.day ?? null })), { expirationTtl: STATE_TTL });
  return { players: players.size, matches: rows.length };
}
export const getResearchRatings = (env) => readJson(env, RESEARCH_RATINGS_KEY);

/* ---------------------------------------------------------------- the reader */

/** The next span to read: the last two days when they are due again, else the next week back of the tour that is less far back; null when all is on file. */
export function nextJob(state, now, days) {
  const today = dayStr(now);
  for (const tour of TOURS) if (!(now - (state.fresh?.[tour] ?? 0) < RESEARCH_FRESH_MS)) return { kind: 'fresh', tour, from: addDays(today, -1), to: today, page: 1 };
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
  const job = state.job ?? nextJob(state, now, days);
  if (!job) return rest(now + 10 * 60e3, 'everything is on file');
  if (calls >= daily) return rest(now + 10 * 60e3, 'the day\'s calls are spent');
  const key = (env.RAPIDAPI_TENNIS_KEY ?? '').trim();
  if (!key && !deps.fetchPage) return rest(now + 30 * 60e3, 'no key');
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

/** Where the research stands, for checking: the reader's state, what is on file by tour, and the ratings' size. */
export async function researchStatus(env, now = Date.now()) {
  const [state, ratings] = await Promise.all([readJson(env, RESEARCH_STATE_KEY), readJson(env, RESEARCH_RATINGS_KEY)]);
  let onFile = null;
  try { await ensureResearchTables(env); onFile = (await env.DB.prepare('SELECT tour, COUNT(*) AS matches, MIN(day) AS first, MAX(day) AS last, SUM(CASE WHEN court IS NOT NULL OR court_name IS NOT NULL THEN 1 ELSE 0 END) AS with_court, SUM(CASE WHEN tier IS NOT NULL THEN 1 ELSE 0 END) AS with_tier FROM tennis_matches GROUP BY tour').all()).results ?? []; } catch (e) { onFile = `unread: ${String(e?.message ?? e).slice(0, 100)}`; }
  const { daily, days } = researchBudget(env);
  return {
    at: state?.at ?? null, budget: { daily, days, used: state?.day === etDay(now) ? state.calls ?? 0 : 0 }, form: state ? CALL_FORMS[state.form] : null, formOk: state?.formOk ?? false, tried: state?.tried ?? [],
    job: state?.job ?? null, fresh: state?.fresh ?? {}, back: state?.back ?? {}, halted: state?.halted ?? null, error: state?.error ?? null, counts: state?.counts ?? null,
    onFile, ratings: ratings ? { at: ratings.at, players: Object.keys(ratings.players ?? {}).length, matches: ratings.matches ?? null, from: ratings.from ?? null, to: ratings.to ?? null } : null, shape: state?.shape ?? null,
  };
}
