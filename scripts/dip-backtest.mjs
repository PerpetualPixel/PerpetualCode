/**
 * The favourite behind early (2026-12-10, the owner, of a video's NBA live method: note the closing spread, and when
 * the favourite falls behind in the first quarter take that team live once its spread is about eight points better
 * than the close; "426 wagers, 64.7%" by its maker's count). What the NBA's own results say of it.
 *
 * For every finished game of the seasons asked for: the closing spread (ESPN's line on the game), the score by
 * quarter and the final. No live prices are on file anywhere, so the live line is stood in for two ways:
 *
 *   close + 8   the number the method names: the favourite's closing spread moved eight points its way (-4.5 is +3.5),
 *               taken whenever the deficit says the line has moved at least that far. A real line gives more points
 *               the further behind the team is, so this is the least the method would have got.
 *   fair        the line a book with no opinion would hang: what the favourite still has to do over the rest of the
 *               game, its closing spread scaled to the time left, less what it trails by. Landing half the time here
 *               means the first quarter told the book everything and there is nothing to take.
 *
 *   node scripts/dip-backtest.mjs [--from 2025-10-21] [--to 2026-12-09]
 */
import { getJson, pool } from './espn-bundle.mjs';

const say = (...a) => console.log(...a);
const SITE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');

/** The home team's closing spread from an ESPN odds entry (negative when the home team is the favourite), or null. */
export function homeSpread(odds, home, away) {
  if (!odds) return null;
  const num = (v) => { const n = Number(String(v ?? '').replace('+', '')); return String(v ?? '').trim() !== '' && Number.isFinite(n) ? n : null; };
  const direct = num(odds.pointSpread?.home?.close?.line) ?? (num(odds.pointSpread?.away?.close?.line) != null ? -num(odds.pointSpread.away.close.line) : null);
  if (direct != null) return direct;
  if (Number.isFinite(odds.spread) && (odds.homeTeamOdds?.favorite != null || odds.awayTeamOdds?.favorite != null)) return odds.homeTeamOdds?.favorite ? -Math.abs(odds.spread) : Math.abs(odds.spread);
  const m = /^([A-Za-z]{2,4})\s+([+-]?\d+(?:\.\d+)?)/.exec(String(odds.details ?? ''));
  if (m) { const who = m[1].toUpperCase(); const n = Number(m[2]); return who === String(home).toUpperCase() ? n : who === String(away).toUpperCase() ? -n : null; }
  if (/^(even|pk|pick)/i.test(String(odds.details ?? ''))) return 0;
  return null;
}

/** A finished game as the back-test reads it: {id, date, spread (the favourite's, negative), q: [[fav, dog] by quarter], fav, dog, final: [fav, dog]}, or null. */
export function gameOf(event, odds = null) {
  const comp = event?.competitions?.[0];
  if (!comp || comp.status?.type?.state !== 'post' || !comp.status?.type?.completed) return null;
  if (event.season?.type && event.season.type !== 2 && event.season.type !== 3) return null; // the regular season and the playoffs
  const side = (ha) => (comp.competitors ?? []).find((c) => c.homeAway === ha);
  const h = side('home'); const a = side('away');
  const line = (c) => (c?.linescores ?? []).map((l) => Number(l.value ?? l.displayValue)).filter(Number.isFinite);
  const hq = line(h); const aq = line(a);
  if (hq.length < 4 || aq.length < 4) return null;
  const hs = homeSpread(odds ?? comp.odds?.[0], h.team?.abbreviation, a.team?.abbreviation);
  if (hs == null || hs === 0) return null;
  const favHome = hs < 0;
  const f = favHome ? hq : aq; const d = favHome ? aq : hq;
  return { id: String(event.id), date: event.date, spread: -Math.abs(hs), favHome, fav: (favHome ? h : a).team?.abbreviation, dog: (favHome ? a : h).team?.abbreviation, q: f.map((v, i) => [v, d[i]]), final: [Number((favHome ? h : a).score), Number((favHome ? a : h).score)] };
}

/**
 * The method over a list of games, at one moment of the game (`after` quarters played, 1 or 2) and one trigger: the
 * favourite trails by enough that the fair line has moved `move` points or more from the close. Returns the tallies.
 */
export function tallyDip(games, { after = 1, move = 8 } = {}) {
  const left = (4 - after) / 4;
  const t = { games: 0, bets: 0, won: 0, coverPlus: 0, pushPlus: 0, coverFair: 0, rest: 0, restFair: 0, deficit: 0, spread: 0 };
  for (const g of games) {
    t.games += 1;
    const x = Math.abs(g.spread);
    const so = g.q.slice(0, after).reduce((s, [f, d]) => s + (f - d), 0); // the favourite's margin so far
    const deficit = -so;
    const fairMove = deficit + x * (1 - left); // how far the fair line stands from the close
    if (!(deficit > 0) || !(fairMove >= move)) continue;
    const finalMargin = g.final[0] - g.final[1];
    const rest = finalMargin - so; // the favourite's margin over the rest of the game, overtime with it
    t.bets += 1; t.deficit += deficit; t.spread += x; t.rest += rest; t.restFair += x * left;
    if (finalMargin > 0) t.won += 1;
    const plus = finalMargin + (move - x); // the closing spread moved `move` points the favourite's way
    if (plus > 0) t.coverPlus += 1; else if (plus === 0) t.pushPlus += 1;
    if (rest > x * left) t.coverFair += 1;
  }
  return t;
}

export async function run({ from = '2025-10-21', to = new Date().toISOString().slice(0, 10) } = {}) {
  const days = [];
  for (let ms = Date.parse(`${from}T12:00:00Z`); ms <= Date.parse(`${to}T12:00:00Z`); ms += 864e5) days.push(ymd(ms));
  say(`dip back-test: ${days.length} days, ${from} to ${to}`);
  const boards = await pool(days, (d) => getJson(`${SITE}/scoreboard?dates=${d}`));
  const events = new Map();
  for (const b of boards) for (const e of b?.events ?? []) events.set(String(e.id), e);
  const finished = [...events.values()].filter((e) => e?.competitions?.[0]?.status?.type?.completed);
  const withOdds = finished.filter((e) => e.competitions[0].odds?.[0]);
  say(`${finished.length} finished games on the scoreboards, ${withOdds.length} carrying a line there`);
  let games = finished.map((e) => gameOf(e)).filter(Boolean);
  // A finished game's line is on its summary (pickcenter) when the scoreboard has dropped it.
  const need = finished.filter((e) => !gameOf(e) && (e.competitions[0].competitors ?? []).every((c) => (c.linescores ?? []).length >= 4));
  if (need.length) {
    say(`reading ${need.length} game summaries for the line`);
    const sums = await pool(need, async (e) => { const s = await getJson(`${SITE}/summary?event=${e.id}`); return gameOf(e, (s?.pickcenter ?? []).find((p) => p?.details || Number.isFinite(p?.spread)) ?? null); });
    games = games.concat(sums.filter(Boolean));
  }
  const sample = games[0];
  say(`${games.length} games with a closing spread and quarter scores; e.g. ${sample ? `${sample.fav} ${sample.spread} v ${sample.dog}, by quarter ${sample.q.map((p) => p.join('-')).join(' ')}, final ${sample.final.join('-')}` : 'none'}`);
  const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : 'n/a');
  const favWins = games.filter((g) => g.final[0] > g.final[1]).length; const favCovers = games.filter((g) => g.final[0] - g.final[1] + g.spread > 0).length;
  say(`all games: the favourite won ${pct(favWins, games.length)} and covered the close ${pct(favCovers, games.length)}`);
  for (const after of [1, 2]) for (const move of [6, 8, 10, 12]) {
    const t = tallyDip(games, { after, move });
    if (!t.bets) continue;
    say(`after ${after === 1 ? 'the first quarter' : 'the half'}, line moved ${String(move).padStart(2)}+: ${String(t.bets).padStart(4)} bets of ${t.games} games | trailed by ${(t.deficit / t.bets).toFixed(1)} as ${(t.spread / t.bets).toFixed(1)}-point favourites | won the game ${pct(t.won, t.bets)} | covered close+${move} ${pct(t.coverPlus, t.bets - t.pushPlus)} | covered the fair line ${pct(t.coverFair, t.bets)} | rest of game ${(t.rest / t.bets).toFixed(1)} a game against ${(t.restFair / t.bets).toFixed(1)} expected`);
  }
  // The favourites by size, at the method's own trigger.
  for (const [lo, hi] of [[0.5, 3.5], [4, 6.5], [7, 9.5], [10, 30]]) {
    const t = tallyDip(games.filter((g) => Math.abs(g.spread) >= lo && Math.abs(g.spread) <= hi), { after: 1, move: 8 });
    if (t.bets) say(`  favourites by ${lo} to ${hi}, first quarter, 8+: ${t.bets} bets | covered close+8 ${pct(t.coverPlus, t.bets - t.pushPlus)} | covered the fair line ${pct(t.coverFair, t.bets)} | rest of game ${(t.rest / t.bets).toFixed(1)} against ${(t.restFair / t.bets).toFixed(1)}`);
  }
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) { const a = process.argv; const opt = (n) => (a.includes(n) ? a[a.indexOf(n) + 1] : undefined); run({ from: opt('--from'), to: opt('--to') }).catch((e) => { console.error(e?.stack ?? e); process.exit(1); }); }
