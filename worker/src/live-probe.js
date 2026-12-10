/**
 * The live-props probe. For every game the runner is watching
 * (scripts/live-watch.mjs writes live:watch:index), inside that game's
 * window (forty minutes before kick-off to five hours after), every cron
 * tick takes one snapshot of the feed's in-play player props for the game
 * and keeps it under KV, whole for the Live board's ladders and summarised
 * for the record of who posted what and when. At the half the tick also
 * builds the game's plays (worker/src/live-board.js's ensureLivePlays), so
 * a slip is ready whether or not anyone has the tab open.
 *
 * Credits: one call per game per tick with LIVE_MARKETS markets (one
 * credit a market), about eight ticks an hour across the two crons, out
 * of a monthly budget near 100,000 that November 2026 ran to about four
 * fifths of. Until 2026-11-29 every tick of the window was a paid read,
 * 45 of them a game, when a game is in play for half of the window: an
 * NFL game cost about 360 credits and 150 of them bought the odds of a
 * game not yet started or already over. Those reads are not made now
 * (probeIdle), and what they cost goes to the fast lane below, which
 * reads a game in play every two minutes.
 */
import { UPSTREAM } from './odds.js';
import { listLeagueGames } from './prop-legs.js';
import { ensureLivePlays, liveWeather, wantsBuild, livePlayKey } from './live-board.js';
import { SPORTSBOOKS, bookIdFor } from '../../docs/engine.js';

/** The alt ladders the live parlay would use, and the main lines beside them, per league. */
export const LIVE_MARKETS = {
  nfl: 'player_pass_yds_alternate,player_rush_yds_alternate,player_reception_yds_alternate,player_receptions_alternate,player_pass_yds,player_rush_yds,player_reception_yds,player_receptions',
  nba: 'player_points_alternate,player_rebounds_alternate,player_assists_alternate,player_points,player_rebounds,player_assists',
  // Hockey: shots, saves and points for the slips, and the game lines (moneyline, puck line, total, main and alternate) for the game read.
  nhl: 'player_shots_on_goal_alternate,player_total_saves_alternate,player_points_alternate,player_shots_on_goal,player_total_saves,player_points,h2h,spreads,totals,alternate_spreads,alternate_totals',
};
export { SOCCER_LIVE, LIVE_SPORT } from './live-leagues.js';
import { SOCCER_LIVE, LIVE_SPORT, LIVE_ON } from './live-leagues.js';
const SOCCER_GAME_MARKETS = 'h2h,totals,alternate_totals,btts,draw_no_bet';
for (const id of Object.keys(SOCCER_LIVE)) LIVE_MARKETS[id] = id === 'ucl' ? SOCCER_GAME_MARKETS : `${SOCCER_GAME_MARKETS},player_shots_on_target,player_shots`;
/**
 * Every book the site lists that posts player props (docs/engine.js's
 * SPORTSBOOKS, less Kalshi, which has none): ten names, the most the feed
 * prices as one region, so the live call costs what the pre-game one does.
 */
export const LIVE_BOOKMAKERS = 'draftkings,fanduel,williamhill_us,fanatics,betmgm,prizepicks,hardrockbet,bet365,betrivers,espnbet';
export const liveProbeKey = (eventId) => `live:probe:${eventId}`;
/** The latest raw props payload for the game, whole, for the Live board's ladders (worker/src/live-board.js). */
export const liveLatestKey = (eventId) => `live:probe:${eventId}:latest`;
export const liveWatchKey = (espnEventId) => `live:watch:${espnEventId}`;
export const LIVE_WATCH_INDEX = 'live:watch:index';
/** One index per league (2026-11-05): the leagues' watchers run side by side, and a shared key lost entries to each other's writes. */
export const liveWatchIndexKey = (league) => `live:watch:index:${league}`;

/** Every watched game: the per-league indexes merged with the old shared one, newest first, one entry per game. */
export async function readWatchIndex(env) {
  const keys = [LIVE_WATCH_INDEX, ...Object.keys(LIVE_SPORT).map(liveWatchIndexKey)];
  const lists = await Promise.all(keys.map(async (k) => { const raw = await env.POTD_KV.get(k).catch(() => null); try { return raw ? JSON.parse(raw).games ?? [] : []; } catch { return []; } }));
  const seen = new Set(); const games = [];
  for (const g of lists.flat().sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0))) { if (!g?.id || seen.has(g.id)) continue; seen.add(g.id); games.push(g); }
  return { games };
}
const MAX_SNAPSHOTS = 80;
const BEFORE_MS = 40 * 60e3;
const AFTER_MS = 5 * 3600e3;

/** The two teams in a watched game's name ("Chicago Bears at Seattle Seahawks"): away first, home second. */
export const liveGameTeams = (name) => String(name ?? '').split(/\s+at\s+|\s+vs\.?\s+/i).map((s) => s.trim()).filter(Boolean).slice(0, 2);

/** The feed event for the teams, either way round, or null. */
/** Words that name a kind of club, not the club: dropped before two names are compared by their words. */
const CLUB_WORDS = new Set(['fc', 'sk', 'ac', 'cf', 'sc', 'afc', 'cfc', 'club', 'de', 'the', 'fk', 'bk', 'if', 'as', 'ss', 'us', 'rc', 'ca', 'cd', 'sv', 'tsv', 'vfb', 'vfl', 'bsc', 'rb']);
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s) => fold(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !CLUB_WORDS.has(w));

/**
 * The feed event for the watched game: its two teams match the feed's
 * two, either way round. A name contains the other (Chicago Bears,
 * Bears) or, failing that, they share a word once the club words are
 * dropped (ESPN's "Slavia Prague" against the feed's "SK Slavia Praha",
 * 2026-11-04: the probe never found the Champions League game). The
 * best-scoring event wins, the closest kick-off to `date` breaking ties.
 */
export function pickLiveEvent(events, teams, { date = null } = {}) {
  const want = (teams ?? []).map((t) => String(t));
  if (want.length !== 2) return null;
  const contains = (a, b) => { const x = fold(a); const y = fold(b); return Boolean(x && y) && (x.includes(y) || y.includes(x)); };
  const shared = (a, b) => { const wb = new Set(words(b)); return words(a).filter((w) => wb.has(w)).length; };
  const score = (w, n) => (contains(w, n) ? 10 : shared(w, n));
  const at = date ? Date.parse(date) : NaN;
  let best = null;
  for (const e of events ?? []) {
    const names = [e.home_team, e.away_team];
    // Each watched team to a different feed team, both matched, the better pairing counted.
    const straight = Math.min(score(want[0], names[0]), score(want[1], names[1])) > 0 ? score(want[0], names[0]) + score(want[1], names[1]) : 0;
    const crossed = Math.min(score(want[0], names[1]), score(want[1], names[0])) > 0 ? score(want[0], names[1]) + score(want[1], names[0]) : 0;
    const total = Math.max(straight, crossed);
    if (!total) continue;
    const gap = Number.isFinite(at) && e.commence_time ? Math.abs(Date.parse(e.commence_time) - at) : Infinity;
    if (!best || total > best.total || (total === best.total && gap < best.gap)) best = { e, total, gap };
  }
  return best?.e ?? null;
}

/**
 * One snapshot of the feed's props for the game: per book, the markets it
 * posts with how many outcomes each, when the book last updated, and a
 * few sample lines per market, so the log says what was available
 * without keeping every ladder.
 */
export function summariseProps(payload, at) {
  const books = (payload?.bookmakers ?? []).map((b) => ({
    key: b.key,
    lastUpdate: b.last_update ?? null,
    markets: (b.markets ?? []).map((m) => ({
      key: m.key,
      outcomes: (m.outcomes ?? []).length,
      players: new Set((m.outcomes ?? []).map((o) => o.description).filter(Boolean)).size,
      lastUpdate: m.last_update ?? null,
      sample: (m.outcomes ?? []).slice(0, 4).map((o) => ({ player: o.description ?? null, side: o.name ?? null, point: o.point ?? null, price: o.price ?? null })),
    })),
  }));
  return { at, booksPosting: books.filter((b) => b.markets.length).length, books };
}

/** The watched games inside their windows now. */
export function liveGamesNow(index, now) {
  return (index?.games ?? []).filter((g) => { const t = Date.parse(g.date); return Number.isFinite(t) && now >= t - BEFORE_MS && now <= t + AFTER_MS; });
}

/** How long before kick-off the paid reads begin in earnest: the board has its ladders when the game starts. */
export const PREGAME_READ_MS = 10 * 60e3;
/**
 * Why a game's odds are not worth a paid read on this tick, or null when they are. A game that is over takes no
 * play and its card has left the tab. A game not yet started is read once when its window opens (so the tab shows
 * who is posting, and the fast lane knows the game's id on the feed) and then left until ten minutes before
 * kick-off. With no box score read at all the game is read as before: the watcher may be behind.
 */
export function probeIdle(g, tick, now, known) {
  if (tick?.state === 'post') return 'the game is over';
  const kick = Date.parse(g?.date);
  if (known && Number.isFinite(kick) && now < kick - PREGAME_READ_MS) return 'read once before kick-off; next ten minutes before';
  return null;
}

/** One tick: for each watched game in its window, one props call, appended to its log; in play, the plays rebuilt from it. Returns what it did. */
export async function runLiveProbe(env, ctx, now = Date.now(), { deps = {} } = {}) {
  const index = deps.index ?? await readWatchIndex(env);
  // A whole slate at once (2026-11-05, the Live tab unattended): the earliest games first, up to twelve a tick; each is one feed call.
  const games = liveGamesNow(index, now).filter((g) => LIVE_ON.includes(g.league ?? 'nfl')).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  if (!games.length) return { skipped: true, reason: 'no watched game in its window' };
  const done = [];
  for (const g of games.slice(0, 12)) {
    const league = g.league ?? 'nfl';
    const sportKey = LIVE_SPORT[league]; if (!sportKey) continue;
    const watchRaw = await env.POTD_KV.get(liveWatchKey(g.id)).catch(() => null);
    let tick = null; try { tick = watchRaw ? JSON.parse(watchRaw)?.ticks?.at(-1) ?? null : null; } catch { tick = null; }
    const idle = probeIdle(g, tick, now, await env.POTD_KV.get(`live:probe:for:${g.id}`).catch(() => null));
    if (idle) { done.push({ game: g.id, skipped: true, reason: idle }); continue; }
    const events = deps.events ? await deps.events(sportKey) : await listLeagueGames(sportKey, env, ctx).catch(() => []);
    const event = pickLiveEvent(events, liveGameTeams(g.name), { date: g.date });
    if (!event) {
      // The miss is written down with what the feed listed, so /live/probe?espn= can say why the game has no odds log.
      await env.POTD_KV.put(`live:probe:miss:${g.id}`, JSON.stringify({ at: now, name: g.name, sportKey, feed: (events ?? []).slice(0, 12).map((e) => `${e.away_team} at ${e.home_team} (${e.commence_time ?? '?'})`) }), { expirationTtl: 2 * 86400 }).catch(() => {});
      done.push({ game: g.id, skipped: true, reason: 'game not on the feed' }); continue;
    }
    const payload = deps.props ? await deps.props(event.id) : await fetchLiveProps(sportKey, event.id, env, LIVE_MARKETS[league]);
    const snap = summariseProps(payload, now);
    snap.commence = event.commence_time ?? null;
    snap.status = payload?.error ?? null;
    const key = liveProbeKey(event.id);
    const raw = await env.POTD_KV.get(key).catch(() => null);
    const log = raw ? JSON.parse(raw) : { eventId: event.id, espnEventId: g.id, sportKey, home: event.home_team, away: event.away_team, commence: event.commence_time ?? null, snapshots: [] };
    log.snapshots = [...log.snapshots, snap].slice(-MAX_SNAPSHOTS);
    log.updatedAt = now;
    await env.POTD_KV.put(key, JSON.stringify(log), { expirationTtl: 14 * 86400 });
    await env.POTD_KV.put(`live:probe:for:${g.id}`, event.id, { expirationTtl: 14 * 86400 }).catch(() => {});
    await env.POTD_KV.put('live:probe:latest', event.id, { expirationTtl: 14 * 86400 }).catch(() => {});
    if (payload?.bookmakers?.length) await env.POTD_KV.put(liveLatestKey(event.id), JSON.stringify({ at: now, fullAt: now, bookmakers: payload.bookmakers }), { expirationTtl: 2 * 86400 }).catch(() => {});
    // The slips are rebuilt here on every tick in play, so the tab opens on the current ones.
    // The weather the game is being played in goes into the build (an NFL game outdoors): rough weather takes passing yards off the slips
    // and fades a catch. This is the tick that makes the slips, and until 2026-11-29 it built them without it.
    const weather = tick ? await (deps.weather ? deps.weather(g) : liveWeather(g, league, ctx, now)) : null;
    const plays = tick ? await ensureLivePlays(env, g, payload?.bookmakers?.length ? payload : null, tick, { league, now, weather }).catch(() => null) : null;
    done.push({ game: g.id, eventId: event.id, booksPosting: snap.booksPosting, markets: snap.books.reduce((n, b) => n + b.markets.length, 0), plays: plays ? plays.slips.length : 0 });
  }
  return { skipped: false, games: done };
}

/**
 * The fast lane (2026-11-29, the owner, of a slip fourteen minutes old on the Live tab: "That's way too slow for
 * live betting. Live plays should be quick. Also, I need these posted ASAP on discord once they are premade. After
 * 1 min, a line could change really fast").
 *
 * The probe above reads a game's odds on the two main schedules, about every seven and a half minutes, so a line
 * out of place could sit that long before a slip was made of it, and a slip stood that long on prices nobody had
 * looked at again. This runs every minute beside it and reads a game again once its last read is LIVE_FAST_SECONDS
 * old, building its plays from the read at once; whoever calls it sends a new play to Discord in the same pass.
 *
 * What a read costs is the reason it is not every game every minute. So:
 *   - only a game in play that could take a play now (live-board.js wantsBuild): not before the build window, not
 *     in a blowout, not an NBA game that has had its two plays;
 *   - only the markets a slip is made from (FAST_MARKETS, the alt ladders: three credits a read where the full
 *     read is six or eight), folded into the last full read so the rest of the board keeps its other lines;
 *   - no call for the feed's list of games: the game's id is the one the probe found;
 *   - a cap on the day's credits (LIVE_FAST_DAILY_CREDITS), after which the main schedules carry on alone;
 *   - a floor under the month's (LIVE_FAST_FLOOR_CREDITS): the feed says with every answer how many credits the
 *     month has left, and under the floor this lane stops but for one read an hour to see whether the month has
 *     turned. The month's credits ran out once (2026-10-25) and took every board with them; this lane is never
 *     to be the reason they do again;
 *   - not on a minute a main schedule runs, nor the one after: that tick reads every game itself and may still be
 *     at work a minute on, and two syncs side by side would each post what the other had not yet marked. A game
 *     read on the main schedule is not due again for two minutes anyway, so this costs no freshness.
 * Both numbers are the worker's variables, so the pace is the owner's to set against the credits.
 */
export const FAST_MARKETS = {
  nfl: 'player_pass_yds_alternate,player_rush_yds_alternate,player_reception_yds_alternate',
  nba: 'player_points_alternate,player_rebounds_alternate,player_assists_alternate',
};
export const LIVE_FAST_SECONDS = 120;
export const LIVE_FAST_DAILY_CREDITS = 4000;
export const LIVE_FAST_FLOOR_CREDITS = 8000;
/** The most games read in one minute. */
export const LIVE_FAST_GAMES = 8;
export const LIVE_FAST_KEY = 'live:fast';
/** The minutes of the hour the main schedules run on (wrangler.toml's first two crons). */
const MAIN_MINUTES = new Set([0, 15, 30, 45, 7, 22, 37, 52]);
const positive = (v, fallback) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : fallback; };
export const liveFastBudget = (env) => ({ everyMs: Math.max(60, positive(env?.LIVE_FAST_SECONDS, LIVE_FAST_SECONDS)) * 1000, daily: positive(env?.LIVE_FAST_DAILY_CREDITS, LIVE_FAST_DAILY_CREDITS), floor: positive(env?.LIVE_FAST_FLOOR_CREDITS, LIVE_FAST_FLOOR_CREDITS) });
const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * A fast read folded into the last full one: the fast markets are taken from the new read alone (a line a book has
 * pulled is gone, not left standing at its old price), and every other market stays as the full read had it.
 */
export function mergeProps(oldBooks, freshBooks, marketKeys) {
  const fast = new Set(String(marketKeys ?? '').split(',').filter(Boolean));
  const out = new Map();
  for (const b of oldBooks ?? []) out.set(b.key, { ...b, markets: (b.markets ?? []).filter((m) => !fast.has(m.key)) });
  for (const b of freshBooks ?? []) {
    const cur = out.get(b.key) ?? { key: b.key, title: b.title, markets: [] };
    out.set(b.key, { ...cur, ...b, markets: [...(cur.markets ?? []), ...(b.markets ?? []).filter((m) => fast.has(m.key))] });
  }
  return [...out.values()];
}

// With no game in play the minute tick rests in memory, so a quiet hour costs no storage reads.
let fastRestUntil = 0;

/**
 * One minute of the fast lane. Returns {skipped, reason} or {skipped: false, read: [...], built: [league...],
 * credits}: `built` names the leagues a new play was made in, for the caller to send. `deps` stands in for storage
 * and the feed in tests: index, props(eventId, markets) answering {payload, cost}, weather(game).
 */
export async function runLiveFast(env, ctx, now = Date.now(), { deps = {} } = {}) {
  if (!deps.noRest && now < fastRestUntil) return { skipped: true, reason: 'resting' };
  const minute = new Date(now).getUTCMinutes();
  if (MAIN_MINUTES.has(minute) || MAIN_MINUTES.has((minute + 59) % 60)) return { skipped: true, reason: 'the main schedule reads this minute' };
  const index = deps.index ?? await readWatchIndex(env);
  const games = liveGamesNow(index, now).filter((g) => LIVE_ON.includes(g.league ?? 'nfl') && FAST_MARKETS[g.league ?? 'nfl'] && Date.parse(g.date) <= now)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  if (!games.length) { fastRestUntil = now + 3 * 60e3; return { skipped: true, reason: 'no game in play' }; }
  const { everyMs, daily, floor } = liveFastBudget(env);
  const readJson = async (k) => { const raw = await env.POTD_KV.get(k).catch(() => null); try { return raw ? JSON.parse(raw) : null; } catch { return null; } };
  const state = (await readJson(LIVE_FAST_KEY)) ?? {};
  const day = utcDay(now);
  let credits = state.day === day ? state.credits ?? 0 : 0;
  let reads = state.day === day ? state.reads ?? 0 : 0;
  if (credits >= daily) { fastRestUntil = now + 10 * 60e3; return { skipped: true, reason: 'the day\'s credits for the fast lane are spent' }; }
  let remaining = Number.isFinite(state.remaining) ? state.remaining : null; let remainingAt = state.remainingAt ?? 0;
  const low = remaining != null && remaining < floor;
  if (low && now - remainingAt < 3600e3) { fastRestUntil = now + 10 * 60e3; return { skipped: true, reason: 'the month\'s credits are low: what is left is the main schedule\'s' }; }
  const read = []; const built = new Set();
  for (const g of games) {
    if (read.length >= (low ? 1 : LIVE_FAST_GAMES) || credits >= daily) break;
    const league = g.league ?? 'nfl';
    const tick = (await readJson(liveWatchKey(g.id)))?.ticks?.at(-1) ?? null;
    const stored = await readJson(livePlayKey(g.id));
    if (!wantsBuild(league, stored, tick)) continue;
    const eventId = await env.POTD_KV.get(`live:probe:for:${g.id}`).catch(() => null);
    if (!eventId) continue; // the probe has not found the game on the feed yet
    const latest = await readJson(liveLatestKey(eventId));
    // Grace of most of a minute. This runs on the minute, and the read before it may have been stamped late in its own (the main
    // schedule's tick has much else to do first): on the first day a read 97 seconds old was "not due" at two minutes and waited for
    // three. A read is due on the first minute it is within 45 seconds of the pace.
    if (latest?.at && now - latest.at < everyMs - Math.min(45e3, everyMs / 2)) continue;
    const markets = FAST_MARKETS[league];
    const got = deps.props ? await deps.props(eventId, markets) : await fetchFastProps(LIVE_SPORT[league], eventId, env, markets);
    const cost = Number.isFinite(got?.cost) ? got.cost : markets.split(',').length;
    credits += cost; reads += 1;
    if (Number.isFinite(got?.remaining)) { remaining = got.remaining; remainingAt = now; }
    if (!got?.payload?.bookmakers) { read.push({ game: g.id, error: got?.error ?? 'no answer', cost }); continue; }
    const merged = { at: now, fastAt: now, fullAt: latest?.fullAt ?? latest?.at ?? null, bookmakers: mergeProps(latest?.bookmakers, got.payload.bookmakers, markets) };
    await env.POTD_KV.put(liveLatestKey(eventId), JSON.stringify(merged), { expirationTtl: 2 * 86400 }).catch(() => {});
    const weather = await (deps.weather ? deps.weather(g) : liveWeather(g, league, ctx, now));
    const plays = await ensureLivePlays(env, g, merged, tick, { league, now, weather }).catch(() => null);
    const made = (plays?.slips ?? []).filter((s) => s.postedAt === now).length;
    if (made) built.add(league);
    read.push({ game: g.id, league, cost, plays: plays?.slips?.length ?? 0, made });
  }
  if (read.length) await env.POTD_KV.put(LIVE_FAST_KEY, JSON.stringify({ day, credits, reads, at: now, last: read, remaining, remainingAt }), { expirationTtl: 3 * 86400 }).catch(() => {});
  return { skipped: false, read, built: [...built], credits };
}

/**
 * The check before a custom parlay goes to its book (2026-11-29, the owner, of a 25-leg FanDuel ticket: "one or
 * more lines were unavailable but I didn't know which ones so I couldn't make the slip, can you have it check
 * which lines are unavailable before sending the user to the sportsbook? So it will drop the lines that aren't
 * available and make the slip").
 *
 * The board the ticket was ticked from is as old as the last read of the odds, and a book takes a live line
 * down in seconds: the player gets there, or the price is pulled. So when the user asks for the slip, the lines
 * on it are read again, at that one book: for each game on the ticket, the markets its ticked legs are in and
 * no others, one credit a market. What comes back replaces that book's copy of those markets in the game's
 * last read, and the board the app then draws has only what the book still has up; the app drops the rest
 * from the ticket and says which.
 *
 * It is a read someone asks for, so it is held: a signed-in user only (the route), a game read in the last
 * LIVE_CHECK_FRESH_MS is not read again, twelve games a check, a cap on the day's credits
 * (LIVE_CHECK_DAILY_CREDITS), and nothing at all while the month's credits are under the fast lane's floor.
 * A check that reads nothing is not an error: the ticket goes on with the board there is.
 *
 * The feed is behind the book too, by up to a minute in play, so a line can still be gone when the slip opens.
 * This catches the ones gone for longer, which were most of them on a board two to seven minutes old.
 */
export const LIVE_CHECK_FRESH_MS = 45e3;
export const LIVE_CHECK_DAILY_CREDITS = 600;
export const LIVE_CHECK_GAMES = 12;
export const LIVE_CHECK_KEY = 'live:check';
/** The feed's names for a registry book, among the ones the live call asks for. */
export const feedKeysOf = (bookId) => (SPORTSBOOKS[bookId]?.keys ?? []).filter((k) => LIVE_BOOKMAKERS.split(',').includes(k));
/**
 * One book's fresh markets folded into a game's last read: that book's copy of the asked markets is the new one
 * (a market it no longer posts is gone), its other markets and every other book are as they were.
 */
export function mergeBook(oldBooks, freshBooks, bookId, marketKeys) {
  const asked = new Set(marketKeys ?? []);
  const isBook = (b) => (bookIdFor(b.key) ?? b.key) === bookId;
  const fresh = new Map((freshBooks ?? []).filter(isBook).map((b) => [b.key, b]));
  const out = []; const seen = new Set();
  for (const b of oldBooks ?? []) {
    if (!isBook(b)) { out.push(b); continue; }
    seen.add(b.key);
    const f = fresh.get(b.key);
    out.push({ ...b, ...(f?.last_update ? { last_update: f.last_update } : {}), markets: [...(b.markets ?? []).filter((m) => !asked.has(m.key)), ...(f?.markets ?? []).filter((m) => asked.has(m.key))] });
  }
  for (const [k, f] of fresh) if (!seen.has(k)) out.push({ ...f, markets: (f.markets ?? []).filter((m) => asked.has(m.key)) });
  return out;
}
/**
 * `legs` is [{game: the watched game's id, market: the feed's market key}], one a ticked leg. Returns {ok, read:
 * [{game, markets, cost}], skipped: [{game, reason}], credits}. `deps`: index, props(eventId, markets, books)
 * answering {payload, cost}.
 */
export async function checkLiveLines(env, { book, legs } = {}, now = Date.now(), { deps = {} } = {}) {
  const books = feedKeysOf(book);
  if (!books.length) return { ok: false, reason: 'not a live book', read: [], skipped: [] };
  const want = new Map();
  for (const l of Array.isArray(legs) ? legs.slice(0, 60) : []) {
    const id = String(l?.game ?? ''); const market = String(l?.market ?? '');
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !/^[a-z0-9_]{3,60}$/.test(market)) continue;
    if (!want.has(id)) want.set(id, new Set());
    want.get(id).add(market);
  }
  if (!want.size) return { ok: true, read: [], skipped: [] };
  const readJson = async (k) => { const raw = await env.POTD_KV.get(k).catch(() => null); try { return raw ? JSON.parse(raw) : null; } catch { return null; } };
  const fast = await readJson(LIVE_FAST_KEY);
  const { floor } = liveFastBudget(env);
  if (Number.isFinite(fast?.remaining) && fast.remaining < floor) return { ok: true, read: [], skipped: [...want.keys()].map((game) => ({ game, reason: 'credits low' })) };
  const daily = positive(env?.LIVE_CHECK_DAILY_CREDITS, LIVE_CHECK_DAILY_CREDITS);
  const state = (await readJson(LIVE_CHECK_KEY)) ?? {};
  const day = utcDay(now);
  let credits = state.day === day ? state.credits ?? 0 : 0;
  let checks = state.day === day ? state.checks ?? 0 : 0;
  const index = deps.index ?? await readWatchIndex(env);
  const watched = new Map(liveGamesNow(index, now).map((g) => [g.id, g]));
  const read = []; const skipped = [];
  for (const [id, markets] of want) {
    const g = watched.get(id); const league = g?.league ?? 'nfl';
    if (!g || !LIVE_ON.includes(league)) { skipped.push({ game: id, reason: 'not a game in its window' }); continue; }
    if (read.length >= LIVE_CHECK_GAMES) { skipped.push({ game: id, reason: 'too many games' }); continue; }
    if (credits >= daily) { skipped.push({ game: id, reason: 'the day\'s checks are spent' }); continue; }
    // Only markets the league's live call knows: nothing else can be asked for through this route.
    const known = new Set(String(LIVE_MARKETS[league] ?? '').split(','));
    const asked = [...markets].filter((m) => known.has(m));
    if (!asked.length) { skipped.push({ game: id, reason: 'no market' }); continue; }
    const eventId = await env.POTD_KV.get(`live:probe:for:${id}`).catch(() => null);
    if (!eventId) { skipped.push({ game: id, reason: 'not on the feed' }); continue; }
    const latest = await readJson(liveLatestKey(eventId));
    if (now - Math.max(latest?.at ?? 0, latest?.checks?.[book] ?? 0) < LIVE_CHECK_FRESH_MS) { skipped.push({ game: id, reason: 'read moments ago' }); continue; }
    const got = deps.props ? await deps.props(eventId, asked.join(','), books.join(',')) : await fetchFastProps(LIVE_SPORT[league], eventId, env, asked.join(','), books.join(','));
    const cost = Number.isFinite(got?.cost) ? got.cost : asked.length;
    credits += cost;
    if (!got?.payload?.bookmakers) { skipped.push({ game: id, reason: got?.error ?? 'no answer' }); continue; }
    // The game's own read time stands (the fast lane paces itself by it, and it is all the books'); this book's check is kept beside it.
    const merged = { ...(latest ?? {}), at: latest?.at ?? now, bookmakers: mergeBook(latest?.bookmakers, got.payload.bookmakers, book, asked), checks: { ...(latest?.checks ?? {}), [book]: now } };
    await env.POTD_KV.put(liveLatestKey(eventId), JSON.stringify(merged), { expirationTtl: 2 * 86400 }).catch(() => {});
    read.push({ game: id, markets: asked.length, cost });
  }
  if (read.length || credits !== (state.day === day ? state.credits ?? 0 : 0)) await env.POTD_KV.put(LIVE_CHECK_KEY, JSON.stringify({ day, credits, checks: checks + 1, at: now }), { expirationTtl: 3 * 86400 }).catch(() => {});
  return { ok: true, read, skipped, credits };
}

/** The day's checks before a slip, for the owner: how many and what they cost. */
export async function liveCheckStatus(env) {
  const raw = await env.POTD_KV.get(LIVE_CHECK_KEY).catch(() => null);
  let s = null; try { s = raw ? JSON.parse(raw) : null; } catch { s = null; }
  return { dailyCredits: positive(env?.LIVE_CHECK_DAILY_CREDITS, LIVE_CHECK_DAILY_CREDITS), day: s?.day ?? null, credits: s?.credits ?? 0, checks: s?.checks ?? 0, at: s?.at ?? null };
}

/** The fast lane's own read of a game: the slips' markets alone, with what the feed says it cost. */
export async function fetchFastProps(sportKey, eventId, env, markets, bookmakers = LIVE_BOOKMAKERS) {
  const url = new URL(`${UPSTREAM}/sports/${sportKey}/events/${eventId}/odds`);
  url.searchParams.set('apiKey', (env.ODDS_API_KEY ?? '').trim());
  url.searchParams.set('bookmakers', bookmakers);
  url.searchParams.set('markets', markets);
  url.searchParams.set('oddsFormat', 'american');
  url.searchParams.set('includeLinks', 'true');
  try {
    const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
    const cost = Number(res.headers.get('x-requests-last'));
    const left = res.headers.get('x-requests-remaining'); const remaining = left == null || left === '' ? null : Number(left);
    if (!res.ok) return { payload: null, error: `HTTP ${res.status}`, cost: Number.isFinite(cost) ? cost : 0, remaining };
    return { payload: await res.json(), cost: Number.isFinite(cost) && cost > 0 ? cost : null, remaining };
  } catch (e) { return { payload: null, error: String(e?.message ?? e).slice(0, 80), cost: 0 }; }
}
/** Where the fast lane stands, for checking: the day's reads and credits and its last minute. Never the key, and never the account's balance: only whether it is under the floor. */
export async function liveFastStatus(env) {
  const raw = await env.POTD_KV.get(LIVE_FAST_KEY).catch(() => null);
  let s = null; try { s = raw ? JSON.parse(raw) : null; } catch { s = null; }
  const { everyMs, daily, floor } = liveFastBudget(env);
  return { everySeconds: everyMs / 1000, dailyCredits: daily, day: s?.day ?? null, credits: s?.credits ?? 0, reads: s?.reads ?? 0, at: s?.at ?? null, last: s?.last ?? [], low: Number.isFinite(s?.remaining) && s.remaining < floor };
}

async function fetchLiveProps(sportKey, eventId, env, markets) {
  const url = new URL(`${UPSTREAM}/sports/${sportKey}/events/${eventId}/odds`);
  url.searchParams.set('apiKey', (env.ODDS_API_KEY ?? '').trim());
  url.searchParams.set('bookmakers', LIVE_BOOKMAKERS);
  url.searchParams.set('markets', markets);
  url.searchParams.set('oddsFormat', 'american');
  // The book's deep link for each line, so a leg imports to the slip (a request flag, not a credit).
  url.searchParams.set('includeLinks', 'true');
  const res = await fetch(url.toString(), { headers: { Accept: 'application/json' } });
  if (!res.ok) return { error: `HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 160)}`, bookmakers: [] };
  return res.json();
}

/** What /live/probe answers: the latest (or named) game's props log and the runner's watch log. */
export async function getLiveProbe(env, { eventId = null, espnEventId = null } = {}) {
  // A named ESPN game reads its own odds log (not the latest game's), and the miss note when the feed never matched it.
  const forEspn = espnEventId ? await env.POTD_KV.get(`live:probe:for:${espnEventId}`).catch(() => null) : null;
  const id = eventId ?? forEspn ?? (espnEventId ? null : await env.POTD_KV.get('live:probe:latest').catch(() => null));
  const probe = id ? JSON.parse((await env.POTD_KV.get(liveProbeKey(id)).catch(() => null)) ?? 'null') : null;
  const miss = espnEventId && !probe ? JSON.parse((await env.POTD_KV.get(`live:probe:miss:${espnEventId}`).catch(() => null)) ?? 'null') : null;
  const index = await readWatchIndex(env);
  const espnId = espnEventId ?? index.games?.[0]?.id ?? null;
  const watch = espnId ? JSON.parse((await env.POTD_KV.get(liveWatchKey(espnId)).catch(() => null)) ?? 'null') : null;
  return { probe, miss, watch, watched: index.games ?? [] };
}
