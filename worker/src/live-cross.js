/**
 * The multi-game live parlay (2026-11-29, the owner: "I just noticed most if not all live plays are SGP or single
 * games. You may use players from different games. For example, SGA is hot and shooting 80%+ and Tyrese Maxey is
 * too but two different games. Maybe even a third person like Wemby rebounds. Find these high performers in their
 * respective games and put together a safer parlay and unit size accordingly. So maybe it's -150 but it's 3 guys to
 * get a couple more points or a couple rebounds and they are on pace to get them before the game ends and they
 * usually meet that line or near it. These parlays should be posted too").
 *
 * Every other live play is built inside one game. This one takes one player from each of two or three games in
 * play at the same time, each on a number he has nearly reached, and puts them on one ticket at one book.
 *
 * A leg (safeLegs) is an Over that is short-priced for a reason:
 *   - he needs only a little more: he already has `have` of the number (70%), needs at most CROSS_RULE.needShare
 *     of what his pace says he will still add, and never more than needMax for the stat (points 8, rebounds or
 *     assists 3). The first ticket made (2026-11-29) had a player on 4 points for 7.5: inside the pace test,
 *     and not "a couple more points";
 *   - he is having a good night: his pace is at least his average over those last games (`hot`). The owner's
 *     players were "high performers", "hot"; a man merely on course for a quiet line is not that;
 *   - he is on pace: his projection clears the number by `cushion`;
 *   - he usually gets there: in his last `history.games` logged games (the Trends tab's game logs) he reached the
 *     number in at least `history.rate` of them. A player with no log on file is not used: there is nothing to
 *     say he usually does;
 *   - there is game left and it is still a game: between `window` of the way through, not a blowout, his side not
 *     so far ahead that the starters sit (NBA_LEAD_SITS), and he is not in foul trouble;
 *   - the price is a real one: between `legPrice`, read in the last few minutes, on a number at least one other
 *     book prices too, and not far out of line with them (the same test the book lists use). A number only one
 *     book has cannot be checked against anything.
 *
 * The ticket (buildCross) is the combination, one leg a game and all at one book, whose price is nearest `target`
 * (-150) inside `band`; three legs are taken before two. Its stake is what wins about a unit at that price
 * (crossUnits: 1.5u at -150, never under 1u or over 2u), so a shorter, safer ticket carries more.
 *
 * At most `aDay` a league a day, `gapMs` apart, and never a player already on one of the day's. A league is on
 * only when it is listed in CROSS_ON: the NBA, whose live plays this was asked of and whose box score moves
 * steadily. The NFL's yardage comes in bursts and its live legs are held to another test; it is left off until
 * the owner asks for it.
 */
import { bookIdFor, SPORTSBOOKS, americanToDecimal } from '../../docs/engine.js';
import { LIVE_STAT, LIVE_LABEL, NBA_LEAD_SITS, PLAY_BOOKS, STALE_MS, OUT_OF_LINE, elapsedFraction, blowoutRisk, projectStat, foulTrouble, teamLead, boxValue, slipBooks } from './live-board.js';
import { readWatchIndex, liveGamesNow, liveWatchKey, liveLatestKey } from './live-probe.js';
import { LIVE_SPORT, liveDay } from './live-leagues.js';
import { getTrends } from './trends.js';

export const CROSS_ON = ['nba'];
export const CROSS_RULE = {
  legs: [2, 3],
  legPrice: [-800, -250],
  band: [1.45, 1.95],
  target: 1 + 100 / 150,
  window: [0.35, 0.88],
  have: 0.7,
  hot: 1,
  needShare: 0.6,
  needMax: { points: 8, rebounds: 3, assists: 3 },
  cushion: 0.12,
  history: { games: 10, min: 5, rate: 0.7 },
  freshMs: 4 * 60e3,
  aDay: 3,
  gapMs: 30 * 60e3,
};
export const crossKey = (league) => `live:cross:${league}`;
const KEEP_MS = 36 * 3600e3;

const lower = (s) => String(s ?? '').toLowerCase();
const num = (v) => { const n = Number(String(v ?? '').split('/')[0].replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const implied = (american) => (american < 0 ? -american / (-american + 100) : 100 / (american + 100));
const median = (list) => { const v = [...list].sort((a, b) => a - b); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const toAmerican = (decimal) => (decimal >= 2 ? Math.round((decimal - 1) * 100) : Math.round(-100 / (decimal - 1)));

/** The stake for a ticket at a price: what wins about a unit, to the half unit, from one unit to two. */
export const crossUnits = (decimal) => Math.min(2, Math.max(1, Math.round((1 / (decimal - 1)) * 2) / 2));

/** How often he reached the number lately: {hits, games} over his last `n` logged games (newest first), or null with no log. */
export function historyAt(log, point, n = CROSS_RULE.history.games) {
  const values = (Array.isArray(log) ? log : []).map((g) => Number(g?.value)).filter(Number.isFinite).slice(0, n);
  if (!values.length) return null;
  return { hits: values.filter((v) => v > point).length, games: values.length };
}

/**
 * A game's safe legs: every Over that meets the test above, at every book. `game` is {id, name, league}; `logs`
 * the league's game logs by "<athlete id>:<stat>" (docs/trends.js logKeyFor). `taken` holds "player|stat" already
 * on one of the day's tickets.
 */
export function safeLegs(game, payload, tick, logs, { rule = CROSS_RULE, taken = null } = {}) {
  const league = game?.league ?? 'nba';
  const elapsed = elapsedFraction(tick, league);
  if (!tick || tick.state !== 'in' || !(elapsed >= rule.window[0] && elapsed <= rule.window[1])) return [];
  if (blowoutRisk(tick, league)?.blowout) return [];
  const stats = LIVE_STAT[league] ?? {};
  const box = new Map((tick.box ?? []).map((p) => [lower(p.name), p]));
  const readAt = Number(payload?.fullAt ?? payload?.at);
  // Every book's price on each player, stat and number: what one book's price is held against.
  const market = new Map();
  const lineKey = (player, stat, point) => `${lower(player)}|${stat}|${point}`;
  const fresh = (m) => { const t = Date.parse(m.last_update); return !(Number.isFinite(t) && Number.isFinite(readAt) && readAt - t > STALE_MS); };
  for (const b of payload?.bookmakers ?? []) {
    const id = bookIdFor(b.key) ?? b.key;
    if (!PLAY_BOOKS.includes(id) || id === 'prizepicks') continue;
    for (const m of b.markets ?? []) {
      const stat = stats[m.key]; if (!stat || !fresh(m)) continue;
      for (const o of m.outcomes ?? []) {
        if (o.name !== 'Over' || !Number.isFinite(o.point) || !Number.isFinite(o.price)) continue;
        const k = lineKey(o.description, stat, o.point);
        if (!market.has(k)) market.set(k, new Map());
        const at = market.get(k);
        if (!at.has(id) || o.price > at.get(id)) at.set(id, o.price);
      }
    }
  }
  const out = new Map();
  for (const b of payload?.bookmakers ?? []) {
    const bookId = bookIdFor(b.key) ?? b.key;
    // A pick'em app has no price to make a ticket's price from: it is offered beside the ticket, never built on.
    if (!PLAY_BOOKS.includes(bookId) || bookId === 'prizepicks') continue;
    for (const m of b.markets ?? []) {
      const stat = stats[m.key]; if (!stat || !fresh(m) || !(stat in rule.needMax)) continue;
      for (const o of m.outcomes ?? []) {
        if (o.name !== 'Over' || !Number.isFinite(o.point) || !Number.isFinite(o.price)) continue;
        if (o.price < rule.legPrice[0] || o.price > rule.legPrice[1]) continue;
        const p = box.get(lower(o.description)); if (!p) continue;
        if (taken?.has(`${lower(o.description)}|${stat}`)) continue;
        const cur = num(boxValue(p, stat)); if (cur == null || cur >= o.point) continue;
        if (foulTrouble(p, tick, league)) continue;
        if ((teamLead(tick, p.team) ?? 0) >= NBA_LEAD_SITS) continue;
        const proj = projectStat(cur, elapsed, stat, { team: p.team, league, prior: o.point });
        if (!Number.isFinite(proj)) continue;
        const need = Math.ceil(o.point - cur);
        const toCome = proj - cur;
        if (!(toCome > 0) || need > rule.needMax[stat] || need > rule.needShare * toCome) continue;
        if (cur < rule.have * o.point) continue;
        const cushion = (proj - o.point) / o.point;
        if (cushion < rule.cushion) continue;
        const played = logs?.[`${p.id}:${stat}`] ?? logs?.[`${o.description}:${stat}`];
        const hist = historyAt(played, o.point, rule.history.games);
        if (!hist || hist.games < rule.history.min || hist.hits / hist.games < rule.history.rate) continue;
        // A good night by his own measure: on pace for at least what he has averaged over those games.
        const usual = played.map((g) => Number(g?.value)).filter(Number.isFinite).slice(0, rule.history.games);
        const average = usual.reduce((a, v) => a + v, 0) / usual.length;
        if (proj < rule.hot * average) continue;
        // The number has to be priced somewhere else too, and this price not far out of line with those.
        const others = [...(market.get(lineKey(o.description, stat, o.point)) ?? new Map())].filter(([id]) => id !== bookId).map(([, price]) => implied(price));
        if (!others.length || median(others) - implied(o.price) > OUT_OF_LINE) continue;
        const safety = Math.round((0.6 * (1 - need / toCome) + 0.4 * (hist.hits / hist.games)) * 1000) / 1000;
        const leg = { gameId: String(game.id), game: game.name ?? '', league, bookId, book: SPORTSBOOKS[bookId]?.name ?? b.key, market: m.key, stat, label: LIVE_LABEL[stat] ?? stat, player: o.description, team: p.team ?? null, athleteId: p.id ?? null,
          point: o.point, price: o.price, decimal: americanToDecimal(o.price), current: cur, pace: proj, cushion: Math.round(cushion * 100) / 100, need, hist, average: Math.round(average * 10) / 10, safety, link: o.link ?? null, elapsed: Math.round(elapsed * 1000) / 1000, clock: tick.detail ?? null };
        const k = `${bookId}|${lineKey(o.description, stat, o.point)}`;
        const had = out.get(k);
        if (!had || leg.price > had.price) out.set(k, leg);
      }
    }
  }
  return [...out.values()].sort((a, b) => b.safety - a.safety || a.price - b.price);
}

/**
 * The ticket from the games' safe legs: {bookId, book, legs, decimal, american, units}, or null when no
 * combination is inside the band. `legsByGame` is a Map of game id to that game's safeLegs.
 */
export function buildCross(legsByGame, { rule = CROSS_RULE } = {}) {
  let best = null;
  // Three legs before two; then the price nearest the target; then the ticket whose weakest leg is safest; then the better price.
  const better = (a, b) => {
    if (!b) return true;
    if (a.legs.length !== b.legs.length) return a.legs.length > b.legs.length;
    if (Math.abs(a.off - b.off) > 1e-9) return a.off < b.off;
    if (a.floor !== b.floor) return a.floor > b.floor;
    return a.decimal > b.decimal;
  };
  for (const bookId of PLAY_BOOKS) {
    // Each game's legs at this book: the four safest, no player twice in a game's list beyond his best two numbers.
    const games = [];
    for (const [gameId, legs] of legsByGame) {
      const mine = (legs ?? []).filter((l) => l.bookId === bookId).slice(0, 4);
      if (mine.length) games.push({ gameId, legs: mine, top: mine[0].safety });
    }
    games.sort((a, b) => b.top - a.top);
    const pool = games.slice(0, 5);
    const consider = (picked) => {
      const decimal = picked.reduce((d, l) => d * l.decimal, 1);
      if (decimal < rule.band[0] || decimal > rule.band[1]) return;
      const cand = { bookId, book: picked[0].book, legs: picked, decimal: Math.round(decimal * 10000) / 10000, off: Math.abs(decimal - rule.target), floor: Math.min(...picked.map((l) => l.safety)) };
      if (better(cand, best)) best = cand;
    };
    const walk = (from, picked) => {
      if (picked.length >= rule.legs[0]) consider(picked);
      if (picked.length >= rule.legs[1]) return;
      for (let i = from; i < pool.length; i++) for (const leg of pool[i].legs) walk(i + 1, [...picked, leg]);
    };
    walk(0, []);
  }
  if (!best) return null;
  return { bookId: best.bookId, book: best.book, legs: best.legs, decimal: best.decimal, american: toAmerican(best.decimal), units: crossUnits(best.decimal) };
}

/** A league's tickets on file: {plays: [...]}, the settled ones kept a day and a half for the record. */
export async function readCross(env, league) {
  const raw = await env.POTD_KV.get(crossKey(league)).catch(() => null);
  try { const v = raw ? JSON.parse(raw) : null; return v && Array.isArray(v.plays) ? v : { plays: [] }; } catch { return { plays: [] }; }
}
/** The games of a league in play now, each with its last look at the box score and its last read of the odds. */
export async function crossGames(env, league, now, { deps = {} } = {}) {
  const index = deps.index ?? await readWatchIndex(env);
  const readJson = async (k) => { const raw = await env.POTD_KV.get(k).catch(() => null); try { return raw ? JSON.parse(raw) : null; } catch { return null; } };
  const out = [];
  for (const g of liveGamesNow(index, now).filter((x) => (x.league ?? 'nfl') === league && Date.parse(x.date) <= now)) {
    const tick = (await readJson(liveWatchKey(g.id)))?.ticks?.at(-1) ?? null;
    if (!tick || tick.state !== 'in') continue;
    const eventId = await env.POTD_KV.get(`live:probe:for:${g.id}`).catch(() => null);
    const payload = eventId ? await readJson(liveLatestKey(eventId)) : null;
    out.push({ game: { id: String(g.id), name: g.name, league }, tick, payload });
  }
  return out;
}

/**
 * One look for a league: when a ticket can be made and the day has room for it, it is made and kept. Returns
 * {made: the ticket or null, reason}. Run after the main schedule's read of the odds, so every game's prices are
 * minutes old at most; a game whose read is older than `freshMs` gives no leg.
 */
export async function runCross(env, league, now = Date.now(), { deps = {}, rule = CROSS_RULE } = {}) {
  if (!CROSS_ON.includes(league)) return { made: null, reason: 'league off' };
  const state = await readCross(env, league);
  const out = await lookForCross(env, league, now, state, { deps, rule });
  // Why the last look made nothing is kept for checking (crossStatus), written when it changes or every half hour.
  if (!out.made && (state.last?.reason !== out.reason || now - (state.last?.at ?? 0) > 30 * 60e3)) {
    await env.POTD_KV.put(crossKey(league), JSON.stringify({ ...state, last: { at: now, reason: out.reason, ...(out.seen ? { seen: out.seen } : {}) } }), { expirationTtl: 4 * 86400 }).catch(() => {});
  }
  return out;
}
async function lookForCross(env, league, now, state, { deps, rule }) {
  const plays = state.plays.filter((p) => now - (p.postedAt ?? 0) < KEEP_MS);
  const today = liveDay(now);
  const mine = plays.filter((p) => liveDay(p.postedAt) === today);
  if (mine.length >= rule.aDay) return { made: null, reason: 'the day has its tickets' };
  const last = Math.max(0, ...plays.map((p) => p.postedAt ?? 0));
  if (now - last < rule.gapMs) return { made: null, reason: 'one was made a short while ago' };
  const games = (await crossGames(env, league, now, { deps })).filter((g) => g.payload?.bookmakers && now - Number(g.payload.at ?? 0) <= rule.freshMs);
  if (games.length < rule.legs[0]) return { made: null, reason: 'fewer than two games in play with fresh odds' };
  const logs = deps.logs ?? (await getTrends(env, LIVE_SPORT[league]).catch(() => null))?.logs ?? null;
  if (!logs) return { made: null, reason: 'no game logs on file' };
  const taken = new Set(mine.flatMap((p) => p.legs.map((l) => `${lower(l.player)}|${l.stat}`)));
  const legsByGame = new Map(games.map((g) => [g.game.id, safeLegs(g.game, g.payload, g.tick, logs, { rule, taken })]));
  const ticket = buildCross(legsByGame, { rule });
  // How many games were in play and how many had a safe leg: what "no combination" came from.
  const seen = { games: games.length, withLegs: [...legsByGame.values()].filter((l) => l.length).length, legs: [...legsByGame.values()].reduce((n, l) => n + l.length, 0) };
  if (!ticket) return { made: null, reason: 'no combination inside the price band', seen };
  const play = { id: `cross:${league}:${now}`, league, postedAt: now, status: 'open', ...ticket };
  await env.POTD_KV.put(crossKey(league), JSON.stringify({ at: now, plays: [...plays, play], last: { at: now, reason: 'made', seen } }), { expirationTtl: 4 * 86400 });
  return { made: play, reason: null };
}
/** Where each league's multi-game parlays stand, for checking: the tickets on file and what the last look said. */
export async function crossStatus(env) {
  const out = {};
  for (const league of CROSS_ON) {
    const s = await readCross(env, league);
    out[league] = { tickets: s.plays.map((p) => ({ id: p.id, postedAt: p.postedAt, book: p.bookId, american: p.american, units: p.units, legs: p.legs.map((l) => `${l.player} ${l.point}+ ${l.label}`) })), last: s.last ?? null };
  }
  return out;
}

/**
 * The tickets for the board: each open one with where its players stand now and, while every leg is still to be
 * reached and its game in play, every book's price for it (live-board.js slipBooks, each leg from its own game).
 * A ticket leaves the board when all its games are over.
 */
export async function getCrossBoard(env, now = Date.now(), { deps = {} } = {}) {
  const out = [];
  for (const league of CROSS_ON) {
    const { plays } = await readCross(env, league);
    const open = plays.filter((p) => now - (p.postedAt ?? 0) < 8 * 3600e3);
    if (!open.length) continue;
    const games = await crossGames(env, league, now, { deps });
    const byId = new Map(games.map((g) => [g.game.id, g]));
    for (const p of open) {
      const live = p.legs.filter((l) => byId.has(String(l.gameId)));
      if (!live.length) continue; // every game is over: it is in the results, not on the board
      const legs = p.legs.map((l) => {
        const g = byId.get(String(l.gameId));
        const box = g ? (g.tick.box ?? []).find((x) => lower(x.name) === lower(l.player)) : null;
        const cur = box ? num(boxValue(box, l.stat)) : null;
        const elapsed = g ? elapsedFraction(g.tick, league) : 1;
        const current = cur ?? l.current;
        return { ...l, postedCurrent: l.current, postedPrice: l.price, current, cleared: current >= l.point, over: !g, elapsed, clock: g?.tick?.detail ?? 'Final',
          pace: g && cur != null ? projectStat(cur, elapsed, l.stat, { team: l.team, league, prior: l.point }) ?? l.pace : l.pace };
      });
      const sources = new Map(games.map((g) => [g.game.id, { payload: g.payload, tick: g.tick, league }]));
      const whole = legs.every((l) => !l.cleared && !l.over);
      out.push({ ...p, legs, postedAmerican: p.american, cross: true, ...(whole ? slipBooks(null, null, league, p.legs, { own: p.bookId, sources }) : {}) });
    }
  }
  return out;
}
