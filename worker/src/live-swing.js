/**
 * The swing (2026-12-10, the owner, of a video's NBA live method, then: "create what's needed to post and trigger on
 * the swing to buy"). The method: note a game's closing spread, and when the favourite falls behind early take that
 * same team live once its spread is about eight points better than it closed (a team that closed -4.5 and is offered
 * +3.5 after a bad first quarter).
 *
 * What the NBA's own results say (scripts/dip-backtest.mjs, 1,406 games from October 2025): a favourite that trailed
 * enough after one quarter (223 games, 6.2-point favourites down 11) won the rest of the game by 8.3 points against
 * the 4.6 its spread said, and won the game 48% of the time. Against a line with no opinion it covered 61%; at the
 * close plus eight, the number the method names and the least it would have got, 50.7%, short of the 52.4% a -110
 * price needs. Waiting for the half was worse. So whether it pays rests on the live number a book hangs, which no
 * record anywhere keeps. This keeps it: the alert goes out with the real price, at no units, and is graded, so its
 * own record can say what the back-test cannot.
 *
 * How it runs, every minute:
 *
 *   the close    scripts/live-watch.mjs writes each game's closing spread into its watch log (ESPN's line at tip-off).
 *   the window   from the end of the first quarter until three minutes into the second, a game whose favourite
 *                (SWING.minFav points or more at the close) trails by enough that a line with no opinion would
 *                have moved SWING.move points. Read from the watcher's score: free.
 *   the price    one read of the feed's live spreads for that game (one credit), again two minutes on if no book had
 *                the number, SWING.reads reads a game at most and SWING.dailyCredits a day.
 *   the trigger  a listed book offers the favourite at SWING.move points or more better than the close, at a price
 *                inside SWING.price. The most points wins, then the best price.
 *   the post     once a game, to the NBA live channel with the role tagged: the team and number, the book and price,
 *                every other book that has it, the close, the score, and why. Tracked at no units.
 *   the grade    at the final: the favourite's margin plus the points taken. The result goes to the NBA results
 *                channel and into the alert's own record, with what one unit an alert would have made.
 *
 * The webhook addresses are credentials (worker/src/discord.js): only in the worker's secrets, never logged or returned.
 */
import { readWatchIndex, liveWatchKey, liveGameTeams, LIVE_BOOKMAKERS, fetchFastProps } from './live-probe.js';
import { deliver, readJson } from './discord.js';
import { leagueConfig, mayPing } from './discord-nba.js';
import { markForPurge, markForDayClear } from './discord-purge.js';
import { bookIdFor, SPORTSBOOKS } from '../../docs/engine.js';
import { etParts } from './potd.js';

export const SWING = {
  league: 'nba',
  sportKey: 'basketball_nba',
  /** Points the live spread has to be better than the close. */
  move: 8,
  /** The least a team is favoured by at the close to be the favourite the method means. */
  minFav: 1.5,
  /** The price a spread is taken at: a number hung at -150 is a different bet. */
  price: [-135, 200],
  /** The game clock, in seconds played: from the end of the first quarter to three minutes into the second. */
  window: [720, 900],
  /** Reads of the live spreads a game, the gap between them, and the credits a day. */
  reads: 3,
  everyMs: 120e3,
  dailyCredits: 40,
  /** Tracked, not staked, until the record says otherwise. */
  units: 0,
};
export const SWING_STATE_KEY = 'live:swing:state';
export const SWING_PLAYS_KEY = 'live:swing:plays';
const PLAYS_KEPT = 300;
const TTL = 120 * 86400;
const BOARD = 'https://perpetualpicks.com/app.html';
const LOGO = 'https://perpetualpicks.com/assets/logo-icon-180.png';
const COLOR = { open: 0x00f0ff, win: 0x10b981, loss: 0xef4444, push: 0x9c98b8 };
/** A watcher's tick older than this says nothing of the score now. */
const TICK_FRESH_MS = 4 * 60e3;
/** A game is looked at only while its first quarter could be ending: this long after its listed start. */
const LOOK_MS = [15 * 60e3, 75 * 60e3];

const fmt = (american) => (american > 0 ? `+${american}` : String(american).replace('-', '−'));
const pts = (n) => (n > 0 ? `+${n}` : n === 0 ? 'PK' : String(n).replace('-', '−'));
const md = (s) => String(s ?? '').replace(/([\\*_~`|>[\]()])/g, '\\$1').slice(0, 120);
const decimalOf = (american) => (american > 0 ? 1 + american / 100 : 1 + 100 / -american);
const usable = (link) => (typeof link === 'string' && /^https:\/\//.test(link) && !link.includes('{') ? link : null);
const bookName = (id, fallback) => SPORTSBOOKS[id]?.name ?? fallback ?? id;

/** Seconds of the game played at a tick: the period and its clock ("7:41", "41.2", "0.0"). */
export function elapsedOf(tick) {
  const period = Number(tick?.period);
  if (!Number.isFinite(period) || period < 1) return null;
  const text = String(tick?.clock ?? '');
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(text);
  const left = m ? Number(m[1]) * 60 + Number(m[2]) : Number.isFinite(Number(text)) && text !== '' ? Number(text) : null;
  if (left == null) return null;
  return period <= 4 ? (period - 1) * 720 + (720 - Math.min(720, left)) : 2880 + (period - 5) * 300 + (300 - Math.min(300, left));
}

/**
 * A game's standing for the swing, from its watch log: null with no closing spread, no favourite or no fresh score;
 * else {fav, dog, favHome, close (the favourite's, negative), deficit, elapsed, period, clock, score, fairMove, due}.
 * `fairMove` is how far a line with no opinion stands from the close: what the favourite trails by, and the part of
 * its spread it has had the time to earn. `due` says the game is in the window and far enough behind to be read.
 */
export function swingRead(log, now = Date.now(), rule = SWING) {
  const tick = log?.ticks?.at(-1) ?? null;
  const home = Number(log?.close?.spread);
  if (!tick || tick.state !== 'in' || !Number.isFinite(home) || Math.abs(home) < rule.minFav) return null;
  if (now - (tick.at ?? 0) > TICK_FRESH_MS || !tick.home || !tick.away) return null;
  const favHome = home < 0;
  const fav = favHome ? tick.home : tick.away; const dog = favHome ? tick.away : tick.home;
  const fs = Number(tick.score?.[fav]); const ds = Number(tick.score?.[dog]);
  const elapsed = elapsedOf(tick);
  if (!Number.isFinite(fs) || !Number.isFinite(ds) || elapsed == null) return null;
  const x = Math.abs(home); const deficit = ds - fs;
  const fairMove = deficit + x * Math.min(1, elapsed / 2880);
  const inWindow = elapsed >= rule.window[0] && elapsed <= rule.window[1];
  return { fav, dog, favHome, close: -x, deficit, elapsed, period: tick.period, clock: tick.clock ?? null, score: { [fav]: fs, [dog]: ds }, fairMove: Math.round(fairMove * 10) / 10, due: inWindow && deficit > 0 && fairMove >= rule.move };
}

/** Each listed book's live spread for the favourite from a feed payload: [{bookId, book, point, american, link}]. */
export function favLines(payload, favHome) {
  const name = favHome ? payload?.home_team : payload?.away_team;
  const out = [];
  for (const b of payload?.bookmakers ?? []) {
    const market = (b.markets ?? []).find((m) => m.key === 'spreads');
    const o = (market?.outcomes ?? []).find((x) => x.name === name);
    if (!o || !Number.isFinite(o.point) || !Number.isFinite(o.price)) continue;
    const bookId = bookIdFor(b.key) ?? b.key;
    if (out.some((x) => x.bookId === bookId)) continue;
    out.push({ bookId, book: bookName(bookId, b.title), point: o.point, american: o.price, link: usable(o.link) ?? usable(market.link) ?? usable(b.link) ?? null });
  }
  return out;
}

/** The lines that meet the trigger, the most points first and then the best price: [] when no book has the number. */
export function swingLines(lines, close, rule = SWING) {
  return (lines ?? []).filter((l) => l.point - close >= rule.move && l.american >= rule.price[0] && l.american <= rule.price[1])
    .sort((a, b) => (b.point - a.point) || (b.american - a.american));
}

/** An alert's result at a final score: the favourite's margin and the points taken. {result, final, net} with `net` what one unit would have made. */
export function gradeSwing(play, tick) {
  const f = Number(tick?.score?.[play.fav]); const d = Number(tick?.score?.[play.dog]);
  if (tick?.state !== 'post' || !Number.isFinite(f) || !Number.isFinite(d)) return null;
  const edge = f - d + play.point;
  const result = edge > 0 ? 'win' : edge < 0 ? 'loss' : 'push';
  return { result, final: { [play.fav]: f, [play.dog]: d }, net: result === 'win' ? Math.round((decimalOf(play.american) - 1) * 100) / 100 : result === 'loss' ? -1 : 0 };
}

/** The alerts' record: how many, how they landed, and what one unit an alert would have made. */
export function swingRecord(plays) {
  const done = (plays ?? []).filter((p) => p.result);
  const count = (r) => done.filter((p) => p.result === r).length;
  const wins = count('win'); const losses = count('loss');
  return { alerts: (plays ?? []).length, wins, losses, pushes: count('push'), pending: (plays ?? []).length - done.length, rate: wins + losses ? Math.round((wins / (wins + losses)) * 1000) / 1000 : null, flat: Math.round(done.reduce((s, p) => s + (p.net ?? 0), 0) * 100) / 100 };
}

/* ---------- the words ---------- */

const scoreLine = (p, score = p.score) => `${p.fav} ${score?.[p.fav] ?? '?'}, ${p.dog} ${score?.[p.dog] ?? '?'}`;
const WHY = 'A favourite that trails after one quarter has won the rest of the game by more than its spread says: 8.3 points a game against 4.6, over 223 games since October 2025. At the close plus 8 it covered 50.7%, so this is tracked at no units until its own record says more.';

/** The message an alert goes as, or its result: {payload, file: null, plain}. */
export function swingMessage(play, { role = null, record = null } = {}) {
  const outcome = play.result ?? 'open';
  const line = `${play.favName ?? play.fav} ${pts(play.point)}`;
  const price = `${fmt(play.american)} at ${md(play.book)}`;
  const head = outcome === 'open'
    ? `${role ? `<@&${role}> ` : ''}🏀 **SWING ALERT** · ${md(line)} live · ${price} · closed ${pts(play.close)}, down ${play.deficit} after the 1st · tracked, no units`
    : `${outcome === 'win' ? '✅' : outcome === 'loss' ? '❌' : '➖'} **SWING ALERT ${outcome === 'win' ? 'COVERED' : outcome === 'loss' ? 'MISSED' : 'PUSHED'}** · ${md(line)} · final ${md(scoreLine(play, play.final))}`;
  const books = (play.books ?? []).slice(0, 8).map((b) => `**${md(b.book)}** ${pts(b.point)} ${fmt(b.american)}${b.link ? ` · [Open](${b.link})` : ''}`);
  const tally = record && (record.wins || record.losses) ? `Swing alerts so far: ${record.wins}-${record.losses}${record.pushes ? `-${record.pushes}` : ''}, ${record.flat >= 0 ? '+' : '−'}${Math.abs(record.flat).toFixed(2)} units at one unit each.` : null;
  const description = [
    `**${md(play.game)}**`,
    outcome === 'open' ? `${md(scoreLine(play))} · ${play.period === 1 ? 'end of the 1st' : `Q${play.period} ${play.clock ?? ''}`.trim()}` : `Taken at ${md(scoreLine(play))} after the 1st · final ${md(scoreLine(play, play.final))}`,
    `Closed **${md(play.fav)} ${pts(play.close)}**. Live **${pts(play.point)}** at ${md(play.book)}: ${Math.round((play.point - play.close) * 10) / 10} points better.`,
    outcome === 'open' ? WHY : null,
    outcome === 'open' && books.length ? `\n${books.join('\n')}` : null,
    tally,
  ].filter(Boolean).join('\n').slice(0, 3900);
  const embed = {
    color: COLOR[outcome], title: outcome === 'open' ? `🏀 SWING ALERT · ${line} · ${fmt(play.american)} ${play.book}`.slice(0, 250) : `Swing alert ${outcome === 'win' ? 'covered' : outcome === 'loss' ? 'missed' : 'pushed'} · ${line}`.slice(0, 250), url: BOARD,
    author: { name: 'PERPETUAL PICKS · NBA LIVE', url: BOARD, icon_url: LOGO }, description,
    footer: { text: outcome === 'open' ? 'Tracked, not staked · live prices move fast: take the number or better · perpetualpicks.com' : 'Swing alerts are tracked at no units · perpetualpicks.com', icon_url: LOGO },
    timestamp: new Date(play.result ? play.gradedAt ?? Date.now() : play.at ?? Date.now()).toISOString(),
  };
  const allowed_mentions = mayPing(outcome === 'open' && role ? `&${role}` : null);
  const buttons = outcome === 'open' ? [...(play.books ?? []).filter((b) => b.link).slice(0, 4).map((b) => ({ type: 2, style: 5, url: b.link, label: `${b.book} ${pts(b.point)} ${fmt(b.american)}`.slice(0, 80) })), { type: 2, style: 5, url: BOARD, label: 'Live board' }] : [];
  const plain = { content: head.slice(0, 1900), allowed_mentions, embeds: [embed] };
  return { payload: buttons.length ? { ...plain, components: [{ type: 1, components: buttons }] } : plain, file: null, plain };
}

/* ---------- the minute ---------- */

// The alerts this isolate has sent: the store can hand back a minute-old list, and an alert is never sent twice.
const sentHere = new Set();
const readPlays = async (env) => (await readJson(env, SWING_PLAYS_KEY))?.plays ?? [];
const writePlays = (env, plays) => env.POTD_KV.put(SWING_PLAYS_KEY, JSON.stringify({ plays: plays.slice(0, PLAYS_KEPT) }), { expirationTtl: TTL });

/**
 * One minute of the swing: each NBA game whose first quarter could be ending is read from its watch log; one in the
 * window and far enough behind has its live spreads read; a number that meets the trigger is posted, once a game.
 * Then the finished games' alerts are graded (every fifth minute). Returns what it did. `deps` stands in for the
 * index, the watch logs, the feed, Discord and the channel's settings in tests.
 */
export async function runLiveSwing(env, ctx, now = Date.now(), { deps = {} } = {}) {
  const out = { looked: 0, read: 0, posted: 0, graded: 0 };
  const index = deps.index ?? await readWatchIndex(env);
  const games = (index?.games ?? []).filter((g) => (g.league ?? 'nfl') === SWING.league && (() => { const t = Date.parse(g.date); return Number.isFinite(t) && now - t >= LOOK_MS[0] && now - t <= LOOK_MS[1]; })());
  const watchOf = deps.watch ?? ((id) => readJson(env, liveWatchKey(id)));
  const day = etParts(now).date;
  let state = null; let plays = null; let dirty = false;
  const fetcher = deps.fetch ?? fetch;
  for (const g of games) {
    const log = await watchOf(g.id);
    const read = swingRead(log, now);
    out.looked += 1;
    if (!read?.due) continue;
    state ??= await (async () => { const s = (await readJson(env, SWING_STATE_KEY)) ?? {}; return s.day === day ? s : { day, credits: 0, games: {} }; })();
    const gs = state.games[g.id] ?? { reads: 0, at: 0 };
    if (gs.posted || gs.reads >= SWING.reads || now - gs.at < SWING.everyMs || state.credits >= SWING.dailyCredits) continue;
    const eventId = deps.eventId ? await deps.eventId(g.id) : await env.POTD_KV.get(`live:probe:for:${g.id}`).catch(() => null);
    if (!eventId) continue;
    const res = deps.spreads ? await deps.spreads(eventId) : await fetchFastProps(SWING.sportKey, eventId, env, 'spreads', LIVE_BOOKMAKERS);
    state.games[g.id] = { ...gs, reads: gs.reads + 1, at: now };
    state.credits += Number.isFinite(res?.cost) && res.cost > 0 ? res.cost : 1;
    dirty = true; out.read += 1;
    const lines = favLines(res?.payload, read.favHome);
    const hit = swingLines(lines, read.close);
    state.games[g.id].last = { at: now, deficit: read.deficit, close: read.close, books: lines.length, best: lines.length ? Math.max(...lines.map((l) => l.point)) : null };
    if (!hit.length) continue;
    plays ??= await readPlays(env);
    const id = `${g.id}:swing`;
    if (plays.some((p) => p.id === id) || sentHere.has(`${env?.POTD_KV ? 'kv' : 'none'}:${id}:${day}`) && !deps.spreads) { state.games[g.id].posted = true; continue; }
    sentHere.add(`${env?.POTD_KV ? 'kv' : 'none'}:${id}:${day}`);
    const teams = liveGameTeams(g.name);
    const best = hit[0];
    const play = {
      id, at: now, league: SWING.league, gameId: g.id, game: g.name, date: g.date, fav: read.fav, dog: read.dog, favName: (read.favHome ? teams[1] : teams[0]) ?? read.fav,
      close: read.close, deficit: read.deficit, score: read.score, period: read.period, clock: read.clock,
      point: best.point, american: best.american, bookId: best.bookId, book: best.book, link: best.link, books: hit, units: SWING.units, status: 'pending', result: null,
    };
    // Kept before it is sent: a run that dies mid-send does not send it again.
    plays = [play, ...plays]; await writePlays(env, plays);
    state.games[g.id].posted = true;
    const cfg = deps.config ?? await leagueConfig(env, SWING.league);
    if (cfg?.hook) {
      const r = await deliver(fetcher, cfg.hook, swingMessage(play, { role: cfg.role, record: swingRecord(plays.slice(1)) }));
      if (r.ok && r.id) { play.messageId = String(r.id); await markForPurge(env, SWING.league, r.id, now).catch(() => {}); out.posted += 1; }
      else play.postError = r.unknown ? 'no answer' : r.status ?? 'failed';
      await writePlays(env, plays);
    }
  }
  if (dirty) await env.POTD_KV.put(SWING_STATE_KEY, JSON.stringify(state), { expirationTtl: 3 * 86400 }).catch(() => {});
  // The finished games, every fifth minute: a few reads when an alert is open, none when not.
  if (deps.grade ?? new Date(now).getUTCMinutes() % 5 === 0) out.graded = await gradeSwings(env, now, { deps, plays });
  return out;
}

/** Grade the open alerts whose games are over, and send each result to the results channel. Returns how many settled. */
export async function gradeSwings(env, now = Date.now(), { deps = {}, plays = null } = {}) {
  const list = plays ?? await readPlays(env);
  const open = list.filter((p) => p.status === 'pending' && now - (p.at ?? 0) > 60 * 60e3);
  if (!open.length) return 0;
  const watchOf = deps.watch ?? ((id) => readJson(env, liveWatchKey(id)));
  const fetcher = deps.fetch ?? fetch;
  let cfg = null; let n = 0;
  for (const p of open) {
    const log = await watchOf(p.gameId);
    const graded = gradeSwing(p, log?.ticks?.at(-1) ?? null);
    // A game the watcher never saw end is let go after a day and a half.
    if (!graded) { if (now - (p.at ?? 0) > 36 * 3600e3) { Object.assign(p, { status: 'void', result: null, gradedAt: now }); n += 1; } continue; }
    Object.assign(p, graded, { status: 'graded', gradedAt: now }); n += 1;
    cfg ??= deps.config ?? await leagueConfig(env, SWING.league);
    if (cfg?.results) {
      const r = await deliver(fetcher, cfg.results, swingMessage(p, { record: swingRecord(list) }));
      if (r.ok && r.id) await markForDayClear(env, `${SWING.league}-results`, r.id, now).catch(() => {});
    }
  }
  if (n) await writePlays(env, list);
  return n;
}

/** For the Live tab and a status read: today's alerts (and any still open), the record, and where the day's reads stand. Never a webhook. */
export async function getSwing(env, now = Date.now()) {
  const plays = await readPlays(env);
  const day = etParts(now).date;
  const state = (await readJson(env, SWING_STATE_KEY)) ?? null;
  const today = plays.filter((p) => p.status === 'pending' || etParts(p.at ?? 0).date === day).map(({ messageId, postError, ...p }) => p);
  return { rule: { move: SWING.move, units: SWING.units }, today, record: swingRecord(plays), state: state?.day === day ? { credits: state.credits, games: Object.fromEntries(Object.entries(state.games ?? {}).map(([id, g]) => [id, { reads: g.reads, posted: Boolean(g.posted), last: g.last ?? null }])) } : null };
}
