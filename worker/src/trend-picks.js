/**
 * Pixel's Picks, drawn from the Trends rows (2026-10-27 direction): a
 * prop that has landed in every one of the player's last 20 games, and
 * every time against today's opponent, qualifies — and then it is
 * researched before it posts. Is the player on limited minutes, hurt or
 * questionable, a starter, in a likely blowout, facing a lineup change?
 * Every answer has to come back favourable for the line, or the line
 * passes. Anything worth knowing before betting it goes on the card as a
 * note. The lines that pass become the day's bets (buildBets): a parlay
 * near +100 on one of the owner's books, or a straight between -200 and
 * +150, at most two a day, one unit each, graded as one ticket. None is
 * a fine answer.
 *
 * Spends no odds credits: the lines are the rows the Trends build already
 * stored, and the research reads ESPN (free) and, when a key is set, the
 * model. Each pick is graded off the player's game log the morning after
 * and kept for the history.
 */

import { getTrends, TREND_ENABLED_SPORTS } from './trends.js';
import { etParts, etDatePlusDays } from './potd.js';
import { fetchContext, hasContext } from './context.js';
import { fetchBasketballGamelog, basketballStatRows } from './basketball-props.js';
import { fetchNflGamelog, gamelogStatIndex, nflStatRows } from './football-props.js';
import { bundlePlayer, loadBundleTeams, loadInjuries, injuryFor, loadRoles, roleFor, loadContext } from './espn-bundle.js';
import { lineupFlags } from './line-check.js';
import { DEFENCE_STATS } from './matchup.js';
import { lineFlags, lineVerdict, looksTooGood } from '../../docs/line-check.js';
import { boxKey, boxLegKey } from './box-grading.js';
import { seasonColumnRows } from '../../docs/prop-legs.js';
import { overNeed, underNeed, attachSeries, legScore, hitFlags, isAltLine, winLikelihood } from '../../docs/trends.js';
import { bookIdFor, SPORTSBOOKS, americanToDecimal } from '../../docs/engine.js';
import { ticketAtBooks } from '../../docs/book-ways.js';
import { espnAbbr } from '../../docs/team-logos.js';
import { UPSTREAM } from './odds.js';

/** A line needs this many logged games at 100% before it is a pick: ten 100%s is a pattern, three is a start. */
export const PICK_MIN_GAMES = 10;
/** How many qualifying lines are researched a day (each is an ESPN read and a model call): enough to build a ticket from. */
export const PICK_MAX_RESEARCHED = 8;
/** Minutes: the last three games against the last twenty. Under this ratio the role has changed. */
export const PICK_MIN_MINUTES_RATIO = 0.8;
/** A win probability this lopsided (either side) is a blowout in the making: starters sit in the fourth. */
export const PICK_BLOWOUT_PROJECTION = 82;
export const PICK_NOTE_PROJECTION = 70;
/** A day with no qualifying line is checked again after this long, until the day's games have started. */
export const RETRY_MINUTES = 60;
const KV_TTL_SECONDS = 86400 * 90;
const MODEL = 'claude-haiku-4-5-20251001';

const key = (dateKey) => `trendpicks:${dateKey}`;
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * The books a Pixel's Pick may be priced at (2026-10-27 direction: the
 * owner's own books, and no other). Registry ids from docs/engine.js's
 * SPORTSBOOKS where the registry knows the book, the feed's own key
 * otherwise. A line no listed book offers is not a pick.
 */
export const PICK_BOOKS = ['fanduel', 'draftkings', 'caesars', 'hardrock', 'prizepicks', 'bet365', 'fanatics', 'betmgm', 'sleeper', 'underdog'];
const PICK_BOOK_NAMES = { prizepicks: 'PrizePicks', sleeper: 'Sleeper', underdog: 'Underdog' };
/** One unit, in dollars, for the card and the running total. */
/** Every ticket is one unit; the record is kept in units and the return on them, never a dollar figure. */
export const TICKET_UNITS = 1;
/** Bets a day, at most. */
export const PICK_MAX_BETS = 2;
/**
 * A straight bet's price, and a parlay's; the parlay aims at
 * PARLAY_TARGET. The parlay floor sits at -150: two lines that have
 * landed every game for twenty games priced -260 and -350 make a -128
 * ticket, and "I will take what I can get" (2026-10-27).
 */
export const STRAIGHT_RANGE = [-200, 150];
export const PARLAY_RANGE = [-150, 150];
export const PARLAY_TARGET = 100;
/** A parlay leg's own price: heavy favourites are what make a +100 ticket. */
export const LEG_RANGE = [-450, 150];
/**
 * The wider look (2026-11-25, the owner, of a day with 51 perfect lines and no ticket: "surely something has got to be
 * good enough, maybe adjusted and parlayed to have a tracked official play a day. If there really isn't anything worth
 * playing, say so"). That day 49 of the 51 were priced past -450, where no ticket can use them, and the two left were
 * one NHL line and one NBA line, which the builder would not put on one ticket. So:
 *
 *  - a parlay may mix leagues (a book takes it; legs from one league are still preferred);
 *  - when the perfect lines make no ticket, the day looks again at the strong ones: a number the player has cleared
 *    in PICK_STRONG_RATE of his last 20 and of his last 10 (so a higher number for a player whose perfect number is
 *    priced out), not beaten by this opponent (PICK_STRONG_H2H of two or more meetings), at a price the hit rate beats
 *    by PICK_STRONG_EDGE once it is shrunk toward the price (docs/trends.js winLikelihood). They are researched the
 *    same way, inside the same day's research calls, and make one ticket at most, marked as strong, not perfect.
 *
 * The wider look opens at PICK_WIDE_HOUR Eastern, or PICK_WIDE_LEAD_HOURS before the day's first game if that is
 * sooner: overnight the books have few lines up, and a perfect ticket that appears by morning is the better one.
 */
export const PICK_STRONG_RATE = 0.9;
export const PICK_STRONG_H2H = 0.75;
export const PICK_STRONG_EDGE = 0.07;
export const PICK_STRONG_MAX_BETS = 1;
export const PICK_WIDE_HOUR = 10;
export const PICK_WIDE_LEAD_HOURS = 3;
const impliedOf = (american) => (american > 0 ? 100 / (american + 100) : -american / (-american + 100));
/** How far the hit rate, shrunk toward the price, stands above what the price implies. */
export const strongEdge = (l20, american) => winLikelihood({ hits: l20.hits, games: l20.games, american }) - impliedOf(american);
/** Whether the wider look is open: late enough in the morning, or close enough to the day's first game. */
export function wideLookOpen(rows, dateKey, now) {
  if (etParts(now).hour >= PICK_WIDE_HOUR) return true;
  const first = (rows ?? []).reduce((m, r) => (r && r.commenceMs > now && etParts(r.commenceMs).date === dateKey && r.commenceMs < m ? r.commenceMs : m), Infinity);
  return first - now <= PICK_WIDE_LEAD_HOURS * 3.6e6;
}

/**
 * Current form (2026-11-29, the owner's reference profile for a Pixel's Pick: "low-sweat, high-floor parlay legs
 * around +100 for bankroll building ... strong 20-game hit rates (65% to 85%+) paired with near-100% current-season
 * consistency ... weight current-season tactical usage over prior-season outliers"). His two examples: a back at 50+
 * rushing yards, 17 of his last 20 and 10 of 10 this season, lowest 61; a wing-back at 1+ shots, 13 of 20 and 11 of
 * 11 this season, the misses all from the season before in another division and another role.
 *
 * A perfect last 20 asks a player to have been this player for two seasons. So a line also qualifies when he has
 * landed it in every game of this season (PICK_FORM_MIN_GAMES of them at least) and in PICK_FORM_L20 of his last 20,
 * with this opponent no problem (the wider look's test). The games before this season count for half as much as this
 * season's (PICK_FORM_STALE) when the record is set against a price, and the price has to leave PICK_FORM_EDGE of
 * room on that record. The player has to be playing now: his latest game inside PICK_FORM_ACTIVE_DAYS. Among them the
 * one with the most floor leads: the season's worst game furthest clear of the number (`cushion`).
 *
 * These are researched like any line and stand beside the perfect ones in the day's first look, a ticket made with
 * one marked "form", not "perfect".
 */
export const PICK_FORM_MIN_GAMES = 8;
export const PICK_FORM_L20 = 0.65;
export const PICK_FORM_STALE = 0.5;
export const PICK_FORM_EDGE = 0.03;
export const PICK_FORM_ACTIVE_DAYS = 45;
/** A ticket is aimed at this band: even money to +110. Inside it no price is better than another. */
export const PARLAY_BAND = [100, 110];

/**
 * A row's current season as the form test reads it: {year, hits, games, rate, avg, low, cushion}, or null when the
 * row does not pass (see PICK_FORM_MIN_GAMES). `low` is the season's worst game for the line's side (the fewest for
 * an over, the most for an under) and `cushion` how far that stands clear of the number, as a share of the number.
 */
/** Playing now: a season that ended months ago is not current form. A row with no dated games cannot be told, and is let through. */
function playingNow(r, now) {
  const when = (g) => (typeof g?.date === 'number' ? g.date : Date.parse(g?.date ?? ''));
  const latest = Math.max(...(r.series ?? []).map(when).filter(Number.isFinite), -Infinity);
  return !(Number.isFinite(latest) && now - latest > PICK_FORM_ACTIVE_DAYS * 864e5);
}
export function currentForm(r, now = Date.now()) {
  if (!r || r.noLog || Number.isFinite(r.prob) || r.injury?.level === 'out') return null;
  const l20 = r.periods?.l20; const h2h = r.periods?.h2h;
  const year = r.seasons?.[0]; const s = year ? r.periods?.[`s${year}`] : null;
  if (!l20 || l20.games < PICK_MIN_GAMES || !(l20.rate >= PICK_FORM_L20)) return null;
  if (!s || s.games < PICK_FORM_MIN_GAMES || s.rate !== 1) return null;
  if (h2h?.games >= 2 && h2h.rate < PICK_STRONG_H2H) return null;
  const season = (r.series ?? []).filter((g) => g.season === year);
  if (!playingNow(r, now)) return null;
  const values = season.map((g) => Number(g.value)).filter(Number.isFinite);
  const under = r.side === 'under';
  const low = values.length ? (under ? Math.max(...values) : Math.min(...values)) : null;
  const need = Number(r.point);
  const cushion = low == null || !Number.isFinite(need) ? null : Math.round(((under ? need - low : low - need) / Math.max(1, Math.abs(need))) * 100) / 100;
  return { year, hits: s.hits, games: s.games, rate: s.rate, avg: s.avg ?? null, low, cushion };
}
/** How far the form record stands above a price: this season's games in full, the games before it in the last 20 at PICK_FORM_STALE. */
export function formEdge(l20, form, american) {
  const now = Math.min(form.games, l20.games); const before = l20.games - now;
  const beforeHits = Math.max(0, l20.hits - now);
  return winLikelihood({ hits: now + PICK_FORM_STALE * beforeHits, games: now + PICK_FORM_STALE * before, american }) - impliedOf(american);
}

/**
 * The matchup edge (2026-12-01, the owner, of five plays a capper landed in a row, each with its write-up: "try to
 * replicate this for a pixel's picks"). The five: a guard at 15+ points averaging 18.5, eight of his last ten, the
 * opponent bottom two against his position, a teammate out and 27 points in the game without him; a guard at 10+
 * rebounds and assists averaging 10.5, four of five, the opponent bottom ten in both; the same guard at 4+ assists
 * averaging 4.2, seven straight, the opponent 29th in assists to his position; a forward at 20+ points averaging
 * 21.1 against a team he has scored on every time; two centres to a double-double, both every game against their
 * opponent. One line at -115 to -165, or a heavy one paired down to that.
 *
 * What they share, and what this test asks of a line:
 *
 *  - the number sits under what the player does: his season average clears it by PICK_EDGE_ROOM of the number;
 *  - he has been landing it: PICK_EDGE_L5 of his last five, PICK_EDGE_L10 of his last ten, PICK_EDGE_L20 of his last
 *    twenty, this opponent no problem, at a price that record beats by PICK_EDGE_PRICE;
 *  - and something about tonight is behind it (edgeCase): the opponent among the league's softest where he scores or
 *    against his position in this stat (worker/src/matchup.js), a comparable teammate out with the games without him
 *    still clearing the number, or every meeting with this opponent landed. With none of the three it is a hit rate
 *    and no more, which the other tests already cover, and it is left alone. A tough matchup takes it off.
 *
 * It is researched like any line, on the day's later look (wideLookOpen: the lineups are known by then), and makes
 * one ticket at most, its own, marked "edge": a straight inside EDGE_STRAIGHT, or two such lines paired when each is
 * priced past it (EDGE_PARLAY). The reasons go on the card and the post in the numbers they were found in. The NBA and
 * the NFL only: the matchup records are kept for those two.
 *
 * The first live look (2026-12-01) had 57 lines stand the test and 20 with something behind them, and spent its three
 * research calls on a rookie's 9.5 points, rebounds and assists with two teammates back, a reserve centre's 3.5
 * rebounds with his minutes down, and an under on steals: none the kind of play the five were. So the test is an over
 * on a stat a defence is read against (matchup.js DEFENCE_STATS: points, rebounds, assists, threes and their sums;
 * yards and catches), for a player in a real role (PICK_EDGE_MINUTES a game over his last ten, his last three not
 * down on it), and a line with a teammate back in the lineup is dropped before a research call is spent on it. Not read: a book's double-double market and a team's
 * moneyline (neither is a Trends row), and the tracking counts (potential assists, rebound chances) no free feed has.
 */
export const PICK_EDGE_SPORTS = ['basketball_nba', 'americanfootball_nfl'];
export const PICK_EDGE_ROOM = 0.05;
export const PICK_EDGE_L5 = 0.8;
export const PICK_EDGE_L10 = 0.7;
export const PICK_EDGE_L20 = 0.65;
export const PICK_EDGE_PRICE = 0.03;
export const EDGE_STRAIGHT = [-180, 120];
export const EDGE_LEG = [-350, 120];
export const EDGE_PARLAY = [-180, 100];
/** Players whose lineup and matchup are read for the edge (stored records, no model), the players then researched, and the looks a day gets. */
export const PICK_EDGE_SCREEN = 16;
export const PICK_EDGE_RESEARCHED = 3;
export const PICK_EDGE_TRIES = 6;
/** A teammate out is an edge while he has missed this many of the player's last ten at most; past it the record already has it. */
export const PICK_EDGE_ROLE_GAMES = 5;
/** A favourite under this win projection is a game expected to stay close (a 69% favourite is not). */
export const PICK_EDGE_CLOSE = 65;
/** Minutes a game over the last ten from which an NBA player is in a real role, not a bench one. */
export const PICK_EDGE_MINUTES = 24;
const round1 = (x) => Math.round(x * 10) / 10;

/**
 * The room under a line: {year, avg, need, spare, room, games}, or null when the line does not pass the edge test's
 * first two parts (the average clear of the number, the recent record). `need` is what the player has to post (15 for
 * an over of 14.5), `spare` his season average's distance past it, `room` that as a share of the number.
 */
export function edgeRoom(r, now = Date.now()) {
  if (!r || r.noLog || Number.isFinite(r.prob) || r.injury?.level === 'out' || !PICK_EDGE_SPORTS.includes(r.sportKey)) return null;
  // An over on a stat a defence is read against: the five were, and a matchup says nothing of a steals under.
  if (r.side === 'under' || !(r.statKey in (DEFENCE_STATS[r.sportKey] ?? {}))) return null;
  const p = r.periods ?? {}; const year = r.seasons?.[0]; const s = year ? p[`s${year}`] : null;
  const point = Number(r.point);
  if (!s || s.games < PICK_FORM_MIN_GAMES || !Number.isFinite(s.avg) || !Number.isFinite(point)) return null;
  const under = false;
  const need = under ? underNeed(point) : overNeed(point);
  const spare = under ? need - s.avg : s.avg - need;
  const room = spare / Math.max(1, Math.abs(need));
  if (!(room >= PICK_EDGE_ROOM - 1e-9)) return null;
  if (!(p.l20?.games >= PICK_MIN_GAMES) || !(p.l20.rate >= PICK_EDGE_L20)) return null;
  if (!(p.l10?.rate >= PICK_EDGE_L10) || !(p.l5?.games >= 4) || !(p.l5.rate >= PICK_EDGE_L5)) return null;
  if (p.h2h?.games >= 2 && p.h2h.rate < PICK_STRONG_H2H) return null;
  if (!playingNow(r, now)) return null;
  return { year, avg: round1(s.avg), need, spare: round1(spare), room: Math.round(room * 100) / 100, games: s.games };
}

/**
 * The case for an edge line, from the flags around the player (worker/src/line-check.js lineupFlags) and the game's
 * win projection: {reasons: [{key, text}], edges, tough}. `edges` counts what is behind it tonight (a soft matchup,
 * a teammate out with the games without him clearing the number, every meeting with this opponent landed); the
 * average and the run are the ground it stands on, not an edge. `tough` is a matchup against the line's side.
 */
export function edgeCase(row, lineup = [], { top = null } = {}) {
  const e = row?.edge; const p = row?.periods ?? {};
  if (!e) return { reasons: [], edges: 0, tough: false };
  const under = row.side === 'under';
  const stat = String(row.statLabel ?? row.marketLabel ?? row.statKey ?? 'the stat').toLowerCase();
  const reasons = [
    { key: 'room', text: `Averages ${e.avg} ${stat} this season and the number asks for ${e.need}${under ? ' or fewer' : ''}: ${e.spare} to spare.` },
    { key: 'form', text: `Landed in ${p.l10.hits} of the last ${p.l10.games} and ${p.l5.hits} of the last ${p.l5.games}.` },
  ];
  let edges = 0;
  const matchups = (lineup ?? []).filter((f) => String(f.key).startsWith('matchup:'));
  for (const f of matchups.filter((x) => x.tone === 'info')) { reasons.push({ key: 'matchup', text: f.text }); edges += 1; }
  // A teammate out counts when the games without him say the number still lands: at least two of them, their average clear of it.
  // And when it is news: a teammate who has missed most of the last ten is already in the average and the run (the first edge
  // ticket, 2026-12-01, counted one who had missed all ten, as "in the 10 of the last ten played without" him).
  const out = (lineup ?? []).filter((f) => String(f.key).startsWith('out:') && f.without >= 2 && f.without <= PICK_EDGE_ROLE_GAMES && Number.isFinite(f.withoutAvg) && (under ? f.withoutAvg <= e.need : f.withoutAvg >= e.need))
    .sort((a, b) => (under ? a.withoutAvg - b.withoutAvg : b.withoutAvg - a.withoutAvg))[0];
  if (out) { reasons.push({ key: 'role', text: `${out.name} is out. In ${out.without} recent games without ${out.name}: ${out.withoutAvg} ${stat} a game.` }); edges += 1; }
  if (p.h2h?.games >= 2 && p.h2h.rate === 1) { reasons.push({ key: 'h2h', text: `Landed in all ${p.h2h.games} against ${row.opponent ?? 'this opponent'}${Number.isFinite(p.h2h.avg) ? `, ${round1(p.h2h.avg)} a game` : ''}.` }); edges += 1; }
  if (Number.isFinite(top) && top > 0 && top < PICK_EDGE_CLOSE) reasons.push({ key: 'minutes', text: `ESPN gives the favourite ${Math.round(top)}%: a game expected to stay close, so a full night of minutes.` });
  return { reasons, edges, tough: matchups.some((f) => f.tone === 'warn') };
}

/**
 * The high floor (2026-12-09, the owner, of a capper's two-leg tickets, thirteen landed in a row by his count: "there's
 * gotta be a method to his madness. Find that out, depict it, and we need to replicate this ... I want a high win rate.
 * I want to be winning more than I'm losing"). The ticket he showed: a team's moneyline as 9.5-point favourites with one
 * of its starters at 10+ points, a number he clears in 86% of his games this season, five of his last five, 18 of his
 * last 20 and seven straight against that opponent, the two at -170.
 *
 * The method, as far as it can be read: two legs that are each very likely on their own, a number a long way under what
 * the player usually does, priced so the pair lands near -170. Not a hit rate at a generous price. Our own record says
 * why that matters. By 2026-12-08 the tickets stood 11-20: the legs had landed 61% of the time against a price that
 * asked for 73%, the lines that had "landed 20 of 20" at -250 or better were the worst of them, and the edge tickets
 * (a number 5% under the average) were 0-5. A line with a perfect record at a price that says 70% is a line the book
 * knows something about.
 *
 * scripts/floor-backtest.mjs asked the NBA's game logs (two seasons, players at 24 minutes or more) how often each kind
 * of number lands the next game: 5% under the average with a good run, 77%; 90% of the last 20 and of the last 10, 89%;
 * his rule (85% of the season, five of five, 90% of the last 20), 92%; a number one standard deviation under the season
 * average with 90% of the last 20, 91%. Threes were the weakest stat under every rule.
 *
 * So a floor leg is an NBA over on points, rebounds, assists or their sums that passes his rule AND sits a standard
 * deviation or more under the season average (FLOOR_Z), for a player in a real role, at a price between FLOOR_LEG's
 * ends: -250 or shorter, so the book agrees it is likely, and no shorter than -700, so two of them still pay. The day's
 * ticket is two of them, different players, one book, inside FLOOR_PARLAY and as near FLOOR_BAND as the board allows;
 * one ticket a day, or none. It is researched like any line. Not built: a team's moneyline as a leg (a book prices a
 * same-game pair itself, and no feed gives that price); the favourite's spread is read instead, as a reason.
 *
 * And it is measured: every line that passes the test goes in the day's pool, ticket or not, and is graded with the
 * tickets (floorMeasure), so the hit rate can be set against the price over hundreds of lines, not a dozen tickets.
 * PICK_STYLE 'floor' makes this the one ticket the day draws; 'classic' is the perfect, form, strong and edge looks.
 */
export const PICK_STYLE = 'floor';
export const FLOOR_SPORTS = ['basketball_nba'];
export const FLOOR_STATS = ['points', 'pra', 'pr', 'pa', 'rebounds', 'ra', 'assists'];
export const FLOOR_SEASON_GAMES = 10;
export const FLOOR_SEASON_RATE = 0.85;
export const FLOOR_L20 = 0.9;
export const FLOOR_Z = 1;
export const FLOOR_LEG = [-700, -250];
export const FLOOR_PARLAY = [-200, 100];
export const FLOOR_BAND = [-185, -150];
/**
 * The profile (2026-12-21, the owner, of the record since the floor went in and of a ticket of his own, a guard at 5+
 * points and a shooter at 10+, each "missed only once this season": "find the flaws and correct them ... -200 to -150
 * or better ... low ceiling, high consistent props").
 *
 * The tickets were 6-1 by then, but the measure (179 graded floor lines, ticket or not) had landed 81% against a price
 * that asked for 85%. Cut by what each line stood on, the loss was in three places:
 *
 *   never missed      a number he had not missed this season, or in his last 20: 21 of 33 (64%). The highest number a
 *                     player has never missed sits at the edge of what he does, and a book that prices it at -600 and
 *                     not -2000 has a reason.
 *   85% to 90%        three misses or more this season: 23 of 33 (70%).
 *   boards and dimes  rebounds alone 23 of 33 (70%), assists alone 4 of 6, and points with both (26 of 38): small
 *                     numbers that one quiet night takes away.
 *
 * What was left, a points number (alone, or with rebounds, or with assists) he has missed once or twice (90% or more
 * of the season, 16 games or more, a miss in his last 20 too), landed 87 of 92 (95%) against the same 85% price, and
 * on every one of nine days. That is the owner's own rule, and it is the ticket's now: floorFit. The pool still keeps
 * every line that passes the wider test, marked fit or not, so the measure goes on saying whether the cut holds; nine
 * days chose it, and more days may unchoose it.
 *
 * With it: the ticket sits between -200 and +100 (it had gone to -222), a player at FLOOR_MINUTES a game is in a real
 * role (a bench scorer at 5+ was one of the owner's legs), and a day with four such players in four games may post two
 * tickets. A moneyline leg was weighed and left out: over 1,489 games (scripts/dip-backtest.mjs) favourites of 7 to
 * 12.5 points won 75.5% of the time, where a moneyline of that size asks for about 80%.
 */
export const FLOOR_FIT_STATS = ['points', 'pr', 'pa'];
export const FLOOR_FIT_SEASON = 0.9;
export const FLOOR_FIT_GAMES = 16;
export const FLOOR_MINUTES = 20;
/** Whether a floor line fits the profile: `floor` is floorLine's record, `l20` the last twenty's {hits, games}. */
export function floorFit({ statKey, floor, l20 } = {}) {
  if (!floor || !FLOOR_FIT_STATS.includes(statKey)) return false;
  if (!(floor.games >= FLOOR_FIT_GAMES) || !(floor.hits < floor.games) || !(floor.hits / floor.games >= FLOOR_FIT_SEASON)) return false;
  return Boolean(l20) && l20.hits < l20.games;
}
/** A team favoured by this much has the game going its way without the starters sitting the fourth. */
export const FLOOR_FAVOURED = [-11.5, -3];
/** Players screened a look (stored records only), players researched a look, looks a day, tickets a day, and the lines kept for the measure. */
export const FLOOR_SCREEN = 24;
export const FLOOR_RESEARCHED = 6;
export const FLOOR_TRIES = 8;
export const FLOOR_MAX_BETS = 2;
export const FLOOR_POOL = 60;
/** The floor test's numbers in one place, so the preview can set another setting beside the one in use. */
export const FLOOR_RULE = { season: FLOOR_SEASON_RATE, l20: FLOOR_L20, l5: 1, z: FLOOR_Z, leg: FLOOR_LEG, fit: true, parlay: FLOOR_PARLAY, band: FLOOR_BAND };
/**
 * The settings the preview sets side by side (floorPreview): the one in use, the same test with shorter legs let in,
 * and two looser tests at the same prices. For judging a change on a real board before it is made.
 */
export const FLOOR_VARIANTS = {
  'in use': FLOOR_RULE,
  'before the profile (to 2026-12-21)': { ...FLOOR_RULE, fit: false, parlay: [-220, 100], band: [-180, -130] },
  'legs to -1200': { ...FLOOR_RULE, leg: [-1200, -250] },
  'looser: 80% season, 4 of 5, 85% of 20, 0.75 sd': { ...FLOOR_RULE, season: 0.8, l20: 0.85, l5: 0.8, z: 0.75, fit: false },
};

/**
 * A line's floor: {year, games, hits, avg, sd, need, z, low}, or null when the line is not a floor leg. `z` is how
 * many standard deviations of his season the number sits under his season average, `low` his worst game this season.
 */
export function floorLine(r, now = Date.now(), rule = FLOOR_RULE) {
  if (!r || r.noLog || Number.isFinite(r.prob) || r.injury?.level === 'out' || r.side !== 'over') return null;
  if (!FLOOR_SPORTS.includes(r.sportKey) || !FLOOR_STATS.includes(r.statKey)) return null;
  const p = r.periods ?? {}; const year = r.seasons?.[0]; const s = year ? p[`s${year}`] : null;
  const point = Number(r.point);
  if (!s || s.games < FLOOR_SEASON_GAMES || !Number.isFinite(s.avg) || !Number.isFinite(point)) return null;
  if (!(s.rate >= rule.season) || !(p.l5?.games >= 5 && p.l5.rate >= rule.l5) || !(p.l20?.games >= 15 && p.l20.rate >= rule.l20)) return null;
  if (p.h2h?.games >= 2 && p.h2h.rate < PICK_STRONG_H2H) return null;
  if (!playingNow(r, now)) return null;
  const values = (r.series ?? []).filter((g) => g.season === year).map((g) => Number(g.value)).filter(Number.isFinite);
  if (values.length < 8) return null;
  const m = values.reduce((a, v) => a + v, 0) / values.length;
  const sd = Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / (values.length - 1));
  const need = overNeed(point);
  if (!(sd > 0) || !((s.avg - need) / sd >= rule.z)) return null;
  const base = { year, games: s.games, hits: s.hits, avg: round1(s.avg), sd: round1(sd), need, z: Math.round(((s.avg - need) / sd) * 100) / 100, low: Math.min(...values) };
  return { ...base, fit: floorFit({ statKey: r.statKey, floor: base, l20: p.l20 }) };
}

/**
 * Why a day has the floor lines it has (2026-12-09: the first full day's look found none on a five-game slate, and
 * said nothing of why). Over today's NBA overs on the floor's stats: how many pass the floor test and where their
 * best price at a listed book sits against FLOOR_LEG (`short` of it, `inBand`, `long`), and of the lines a book
 * prices inside the band, which part of the test each misses first. `nearest` are the passing lines priced closest
 * to the band, `closest` the band's lines that miss by the least depth: the numbers a setting would be judged on.
 */
export function floorWhy(rows, dateKey, now = Date.now()) {
  const out = { lines: 0, pass: 0, short: 0, inBand: 0, fit: 0, long: 0, unpriced: 0, band: 0, bandMiss: {}, nearest: [], closest: [] };
  const near = []; const close = [];
  for (const r of rows ?? []) {
    if (!r || r.commenceMs <= now || etParts(r.commenceMs).date !== dateKey || r.noLog || Number.isFinite(r.prob) || r.side !== 'over') continue;
    if (!FLOOR_SPORTS.includes(r.sportKey) || !FLOOR_STATS.includes(r.statKey)) continue;
    out.lines += 1;
    const quotes = pickQuotes(r).filter((q) => q.bookId !== PRIZEPICKS);
    const best = quotes[0]?.american ?? null;
    const base = floorLine(r, now);
    if (base) {
      out.pass += 1;
      if (best == null) out.unpriced += 1; else if (best < FLOOR_LEG[0]) { out.short += 1; near.push({ selection: r.selection, american: best, z: base.z }); } else if (best > FLOOR_LEG[1]) out.long += 1; else { out.inBand += 1; if (base.fit) out.fit += 1; }
    }
    if (!quotes.some((q) => inRange(q.american, FLOOR_LEG))) continue;
    out.band += 1;
    if (base) continue;
    const p = r.periods ?? {}; const year = r.seasons?.[0]; const s = year ? p[`s${year}`] : null;
    const values = (r.series ?? []).filter((g) => g.season === year).map((g) => Number(g.value)).filter(Number.isFinite);
    const m = values.length ? values.reduce((a, v) => a + v, 0) / values.length : 0;
    const sd = values.length > 1 ? Math.sqrt(values.reduce((a, v) => a + (v - m) ** 2, 0) / (values.length - 1)) : 0;
    const z = s && sd > 0 ? (s.avg - overNeed(Number(r.point))) / sd : null;
    const miss = !s || s.games < FLOOR_SEASON_GAMES || values.length < 8 ? 'games this season'
      : !(s.rate >= FLOOR_SEASON_RATE) ? 'season rate'
        : !(p.l5?.games >= 5 && p.l5.rate === 1) ? 'last five'
          : !(p.l20?.games >= 15 && p.l20.rate >= FLOOR_L20) ? 'last twenty'
            : p.h2h?.games >= 2 && p.h2h.rate < PICK_STRONG_H2H ? 'this opponent'
              : !(z >= FLOOR_Z) ? 'depth under the average' : 'other';
    out.bandMiss[miss] = (out.bandMiss[miss] ?? 0) + 1;
    if (s && z != null) close.push({ selection: r.selection, american: quotes.find((q) => inRange(q.american, FLOOR_LEG)).american, z: Math.round(z * 100) / 100, season: `${s.hits}/${s.games}`, l20: p.l20 ? `${p.l20.hits}/${p.l20.games}` : null, l5: p.l5 ? `${p.l5.hits}/${p.l5.games}` : null, miss });
  }
  out.nearest = near.sort((a, b) => b.american - a.american).slice(0, 8);
  out.closest = close.sort((a, b) => b.z - a.z).slice(0, 12);
  return out;
}

/**
 * The case for a floor leg: {reasons: [{key, text}], supports, tough}. The floor is the ground; `supports` counts what
 * stands with it tonight (a soft matchup, a clean record against this opponent, his team favoured without a blowout in
 * sight), which ranks the legs and never makes one. `spread` is his team's own (negative for a favourite), or null.
 */
export function floorCase(row, lineup = [], { spread = null } = {}) {
  const f = row?.floor; const p = row?.periods ?? {};
  if (!f) return { reasons: [], supports: 0, tough: false };
  const stat = String(row.statLabel ?? row.marketLabel ?? row.statKey ?? 'the stat').toLowerCase();
  const reasons = [
    { key: 'floor', text: `Averages ${f.avg} ${stat} this season and the number asks for ${f.need}. The fewest in a game this season: ${f.low}.` },
    { key: 'run', text: `Landed in ${f.hits} of ${f.games} this season${f.games - f.hits === 1 ? ' (one miss)' : f.games - f.hits === 2 ? ' (two misses)' : ''}, ${p.l20.hits} of the last ${p.l20.games} and all of the last ${p.l5.games}.` },
  ];
  let supports = 0;
  const matchups = (lineup ?? []).filter((x) => String(x.key).startsWith('matchup:'));
  for (const x of matchups.filter((y) => y.tone === 'info')) { reasons.push({ key: 'matchup', text: x.text }); supports += 1; }
  if (p.h2h?.games >= 2 && p.h2h.rate === 1) { reasons.push({ key: 'h2h', text: `Landed in all ${p.h2h.games} against ${row.opponent ?? 'this opponent'}${Number.isFinite(p.h2h.avg) ? `, ${round1(p.h2h.avg)} a game` : ''}.` }); supports += 1; }
  if (Number.isFinite(spread) && spread >= FLOOR_FAVOURED[0] && spread <= FLOOR_FAVOURED[1]) { reasons.push({ key: 'favoured', text: `${row.team ?? 'The team'} are favoured by ${Math.abs(spread)}: a game going their way, not one the starters sit out.` }); supports += 1; }
  return { reasons, supports, tough: matchups.some((x) => x.tone === 'warn') };
}

/** The stored record's shape; an older day is drawn again. */
export const RECORD_VERSION = 6;
/**
 * PrizePicks is a pick'em app, not a book: no single picks, two to six
 * projections a lineup, different players from at least two teams, paid
 * at a fixed multiplier whatever the feed writes per leg. Two shapes
 * here (2026-10-27 direction): the 2-pick Power Play, 3x with both in,
 * allowed past PARLAY_RANGE because that is simply what it pays; and
 * the 3-pick Flex Play, 2.25x with all three in and 1.25x with two. A
 * projection removed as a DNP or a tie drops the lineup a tier: a Flex
 * with two left pays as a Power Play, a Power Play with one left is a
 * refund.
 */
export const PRIZEPICKS = 'prizepicks';
export const PRIZEPICKS_PLAYS = {
  power2: { legs: 2, payouts: { 2: 3 }, label: '2-pick Power Play' },
  flex3: { legs: 3, payouts: { 3: 2.25, 2: 1.25 }, label: '3-pick Flex Play' },
};

/** The registry id of a quote's book when it is one the picks may use, else null. */
export function pickBookId(bookKey) {
  const id = bookIdFor(bookKey) ?? String(bookKey ?? '').toLowerCase();
  return PICK_BOOKS.includes(id) ? id : null;
}
export const pickBookName = (bookId) => SPORTSBOOKS[bookId]?.name ?? PICK_BOOK_NAMES[bookId] ?? bookId;
export const pickBookUrl = (bookId) => SPORTSBOOKS[bookId]?.url ?? null;

/**
 * The rules a day's record was drawn under; a posted record drawn under
 * older rules is drawn again while none of its games has started.
 *   2: no PrizePicks ticket on an alternate number (a goblin or demon
 *      pays its own multiplier, not the Power Play table).
 *   3: a parlay may mix leagues, and a day with no perfect ticket takes
 *      the wider look (see PICK_STRONG_RATE).
 */
export const PICK_RULES = 3;

/** A row's quotes at the listed books, best price first, each with its registry id. A PrizePicks quote on an alternate number is not one (see docs/trends.js's extractTrendLines). */
export function pickQuotes(row) {
  const alt = isAltLine(row);
  return (row?.quotes ?? [])
    .map((q) => ({ ...q, bookId: pickBookId(q.bookKey) }))
    .filter((q) => q.bookId && Number.isFinite(q.american) && !(alt && q.bookId === 'prizepicks'))
    .sort((a, b) => b.american - a.american);
}

export const toAmerican = (decimal) => (decimal >= 2 ? Math.round((decimal - 1) * 100) : Math.round(-100 / (decimal - 1)));
export const inRange = (american, [lo, hi]) => american >= lo && american <= hi;

/**
 * The Trends lines that qualify today, grouped per player, stat and side:
 * 100% over the last 20 (at least PICK_MIN_GAMES of them), 100% head to
 * head when there is any head to head, today's game, not started, and
 * priced at one of the listed books. Each group carries every qualifying
 * number for the player (the bet builder picks the one that makes the
 * price), best paying first, and `best` is the line the research reads.
 * Groups are ranked by sample, then season rate, then price. A line that
 * is not perfect over the last 20 still qualifies on current form (see
 * PICK_FORM_MIN_GAMES): every game this season, most of the last 20. Its
 * groups follow the perfect ones, the one with the most floor first.
 *
 * `strong` is the wider look's test instead (see PICK_STRONG_RATE): 90% of
 * the last 20 and of the last 10, the opponent not a problem, and only the
 * quotes a ticket can use (inside LEG_RANGE) that the hit rate beats by
 * PICK_STRONG_EDGE. Ranked by hit rate first.
 */
export function qualifyingRows(rows, dateKey, now, { strong = false, edge = false, floor = false, floorRule = FLOOR_RULE } = {}) {
  const groups = new Map();
  for (const r of rows ?? []) {
    if (!r || r.commenceMs <= now || etParts(r.commenceMs).date !== dateKey) continue;
    const l20 = r.periods?.l20;
    const h2h = r.periods?.h2h;
    let quotes; let tier = null; let form = null; let room = null; let base = null;
    if (floor) {
      // The high floor (see PICK_STYLE): his rule and a standard deviation under the average, at a price that agrees.
      base = floorLine(r, now, floorRule);
      if (!base) continue;
      quotes = pickQuotes(r).filter((q) => q.bookId !== PRIZEPICKS && inRange(q.american, floorRule.leg));
      tier = 'floor';
    } else if (edge) {
      // The matchup edge's first two parts (see PICK_EDGE_ROOM); what is behind it tonight is read after (edgeLook).
      room = edgeRoom(r, now);
      if (!room) continue;
      quotes = pickQuotes(r).filter((q) => q.bookId !== PRIZEPICKS && inRange(q.american, EDGE_LEG) && strongEdge(l20, q.american) >= PICK_EDGE_PRICE);
      tier = 'edge';
    } else if (strong) {
      // A chance row (first basket) has no log to speak of, and a player listed out is no leg.
      if (r.noLog || Number.isFinite(r.prob) || r.injury?.level === 'out') continue;
      if (!l20 || l20.games < PICK_MIN_GAMES || !(l20.rate >= PICK_STRONG_RATE)) continue;
      if (!((r.periods?.l10?.rate ?? 0) >= PICK_STRONG_RATE)) continue;
      if (h2h?.games >= 2 && h2h.rate < PICK_STRONG_H2H) continue;
      quotes = pickQuotes(r).filter((q) => q.bookId === PRIZEPICKS || (inRange(q.american, LEG_RANGE) && strongEdge(l20, q.american) >= PICK_STRONG_EDGE));
    } else if (l20 && l20.rate === 1 && l20.games >= PICK_MIN_GAMES && !(h2h?.games > 0 && h2h.rate !== 1)) {
      quotes = pickQuotes(r);
      tier = 'perfect';
    } else {
      form = currentForm(r, now);
      if (!form) continue;
      quotes = pickQuotes(r).filter((q) => q.bookId === PRIZEPICKS || (inRange(q.american, LEG_RANGE) && formEdge(l20, form, q.american) >= PICK_FORM_EDGE));
      tier = 'form';
    }
    if (!quotes.length) continue;
    const line = { ...r, ...(tier ? { tier } : {}), ...(form ? { form } : {}), ...(room ? { edge: room } : {}), ...(base ? { floor: base } : {}), quotes, american: quotes[0].american, decimal: quotes[0].decimal ?? americanToDecimal(quotes[0].american), book: pickBookName(quotes[0].bookId), bookId: quotes[0].bookId, bookKey: quotes[0].bookKey, link: quotes[0].link ?? null };
    const k = `${fold(r.playerName)}|${r.statKey}|${r.side}`;
    if (!groups.has(k)) groups.set(k, { key: k, playerName: r.playerName, statKey: r.statKey, side: r.side, sportKey: r.sportKey, eventId: r.eventId, lines: [] });
    groups.get(k).lines.push(line);
  }
  const seasonRate = (r) => { const s = r.seasons?.[0]; return s ? (r.periods?.[`s${s}`]?.rate ?? 0) : 0; };
  const out = [...groups.values()];
  for (const g of out) { g.lines.sort((a, b) => b.american - a.american); g.best = g.lines[0]; }
  if (floor) {
    // Every number of his that passes stays for the ticket builder; the deepest floor leads, and the groups with it.
    // A group with a number that fits the profile (floorFit) is led by it and stands ahead of the groups with none.
    for (const g of out) { g.tier = 'floor'; g.fit = g.lines.some((l) => l.floor.fit); g.best = [...g.lines].sort((a, b) => (Number(b.floor.fit) - Number(a.floor.fit)) || (b.floor.z - a.floor.z))[0]; }
    return out.sort((a, b) => (Number(b.fit) - Number(a.fit)) || (b.best.floor.z - a.best.floor.z) || (b.best.american - a.best.american));
  }
  if (edge) {
    // One number a player and stat: the safest one a straight can use (the lowest price inside EDGE_STRAIGHT), else the best paying.
    for (const g of out) {
      const straight = g.lines.filter((l) => inRange(l.american, EDGE_STRAIGHT)).sort((a, b) => a.american - b.american)[0];
      g.best = straight ?? g.lines[0]; g.lines = [g.best]; g.tier = 'edge';
    }
    return out.sort((a, b) => (b.best.periods.l10.rate - a.best.periods.l10.rate) || (b.best.edge.room - a.best.edge.room) || (b.best.american - a.best.american));
  }
  if (strong) return out.sort((a, b) => (b.best.periods.l20.rate - a.best.periods.l20.rate) || (b.best.periods.l20.games - a.best.periods.l20.games) || (seasonRate(b.best) - seasonRate(a.best)) || (b.best.american - a.best.american));
  // A group with a perfect number is a perfect group; one with form numbers alone follows them, the most floor first.
  for (const g of out) g.tier = g.lines.some((l) => l.tier === 'perfect') ? 'perfect' : 'form';
  const cushion = (g) => Math.max(...g.lines.map((l) => l.form?.cushion ?? -Infinity));
  const games = (g) => Math.max(...g.lines.map((l) => l.form?.games ?? 0));
  return out.sort((a, b) => (Number(b.tier === 'perfect') - Number(a.tier === 'perfect'))
    || (a.tier === 'perfect'
      ? (b.best.periods.l20.games - a.best.periods.l20.games) || (seasonRate(b.best) - seasonRate(a.best)) || (b.best.american - a.best.american)
      : (cushion(b) - cushion(a)) || (games(b) - games(a)) || (b.best.periods.l20.rate - a.best.periods.l20.rate) || (b.best.american - a.best.american)));
}

/**
 * The day's bets from the groups that passed research, in rank order:
 * at most PICK_MAX_BETS, one unit each. A parlay first when one lands in
 * PARLAY_RANGE: two legs (three when that is what fits), every leg on the
 * same book, different players, the price nearest PARLAY_TARGET, legs
 * from different games and from one league preferred (a book takes a
 * ticket across leagues; a PrizePicks lineup stays in one). Then a second
 * parlay from the groups left over, else the best straight in
 * STRAIGHT_RANGE. With no parlay, straights for the top groups. A group
 * with no line at a usable price is left alone.
 */
const offBand = (american) => (american < PARLAY_BAND[0] ? PARLAY_BAND[0] - american : american > PARLAY_BAND[1] ? american - PARLAY_BAND[1] : 0);
export function buildBets(groups, { maxBets = PICK_MAX_BETS } = {}) {
  const ranked = (groups ?? []).map((g, rank) => ({ ...g, rank }));
  const legOptions = (g, bookId, range) => g.lines.flatMap((line) => line.quotes
    .filter((q) => q.bookId === bookId && inRange(q.american, range))
    .map((q) => ({ group: g, line, bookId, american: q.american, decimal: q.decimal ?? americanToDecimal(q.american), link: q.link ?? null })));
  const books = [...new Set(ranked.flatMap((g) => g.lines.flatMap((l) => l.quotes.map((q) => q.bookId))))];

  const bestParlay = (pool) => {
    let best = null;
    const consider = (legs) => {
      if (legs.some((l, i) => legs.slice(i + 1).some((m) => fold(m.group.playerName) === fold(l.group.playerName)))) return;
      const decimal = legs.reduce((d, l) => d * l.decimal, 1);
      const american = toAmerican(decimal);
      if (!inRange(american, PARLAY_RANGE)) return;
      const games = new Set(legs.map((l) => l.group.eventId)).size;
      const leagues = new Set(legs.map((l) => l.group.sportKey)).size;
      // Aimed at even money to +110 (PARLAY_BAND), two legs: a third is taken only when two cannot get near it.
      const score = offBand(american) + (legs.length - games) * 15 + (legs.length - 2) * 25 + (leagues - 1) * 10 + legs.reduce((s, l) => s + l.group.rank, 0) * 2;
      if (!best || score < best.score) best = { legs, decimal, american, score };
    };
    // A PrizePicks lineup: two or three projections, different players
    // from at least two teams, paid at the play's own multiplier; the
    // feed's price per leg only says the projection exists.
    const considerLineup = (legs) => {
      if (new Set(legs.map((l) => fold(l.group.playerName))).size < legs.length) return;
      if (new Set(legs.map((l) => l.line.team ?? l.group.key)).size < 2) return;
      const shape = legs.length === 2 ? 'power2' : 'flex3';
      const play = PRIZEPICKS_PLAYS[shape];
      const decimal = play.payouts[legs.length];
      const american = toAmerican(decimal);
      const games = new Set(legs.map((l) => l.group.eventId)).size;
      const score = Math.abs(american - PARLAY_TARGET) + (legs.length - games) * 15 + (legs.length - 2) * 10 + legs.reduce((s, l) => s + l.group.rank, 0) * 2;
      if (!best || score < best.score) best = { legs, decimal, american, score, shape };
    };
    for (const bookId of books) {
      const lineup = bookId === PRIZEPICKS;
      const groupsOpts = [];
      for (const g of pool) {
        const opts = lineup ? legOptions(g, bookId, [-Infinity, Infinity]).slice(0, 1) : legOptions(g, bookId, LEG_RANGE);
        if (opts.length) groupsOpts.push(opts);
      }
      const weigh = lineup ? considerLineup : consider;
      // A PrizePicks lineup stays in one league; a book's parlay need not.
      const together = (...sets) => !lineup || sets.every((o) => o[0].group.sportKey === sets[0][0].group.sportKey);
      for (let i = 0; i < groupsOpts.length; i++) for (let j = i + 1; j < groupsOpts.length; j++) {
        if (!together(groupsOpts[i], groupsOpts[j])) continue;
        for (const a of groupsOpts[i]) for (const b of groupsOpts[j]) weigh([a, b]);
        for (let k = j + 1; k < groupsOpts.length; k++) {
          if (!together(groupsOpts[i], groupsOpts[j], groupsOpts[k])) continue;
          for (const a of groupsOpts[i]) for (const b of groupsOpts[j]) for (const c of groupsOpts[k]) weigh([a, b, c]);
        }
      }
    }
    return best;
  };
  const bestStraight = (pool) => {
    for (const g of pool) {
      // No single picks at PrizePicks.
      const opts = g.lines.flatMap((line) => line.quotes.filter((q) => q.bookId !== PRIZEPICKS && inRange(q.american, STRAIGHT_RANGE)).map((q) => ({ group: g, line, bookId: q.bookId, american: q.american, decimal: q.decimal ?? americanToDecimal(q.american), link: q.link ?? null })));
      if (!opts.length) continue;
      opts.sort((a, b) => b.american - a.american);
      return { legs: [opts[0]], decimal: opts[0].decimal, american: opts[0].american };
    }
    return null;
  };

  const bets = [];
  let pool = ranked;
  while (bets.length < maxBets && pool.length) {
    const parlay = pool.length >= 2 ? bestParlay(pool) : null;
    const bet = parlay ?? bestStraight(pool);
    if (!bet) break;
    bets.push({ type: bet.legs.length > 1 ? 'parlay' : 'straight', shape: bet.shape ?? null, legs: bet.legs, american: bet.american, decimal: bet.decimal });
    // A player is on one bet a day: the next bet draws from everyone else. (2026-11-12: two straights went up on one
    // player, his points and his points and rebounds; he scored three and both lost. One bad night is one unit.)
    const used = new Set(bet.legs.map((l) => fold(l.group.playerName)));
    pool = pool.filter((g) => !used.has(fold(g.playerName)));
  }
  return bets;
}

/**
 * The edge ticket from the edge groups that passed research, in rank order (see PICK_EDGE_ROOM): the first group's
 * line as a straight when a book prices it inside EDGE_STRAIGHT, at the best of those prices; else that line paired
 * with a lower group's at one book, different players, the pair inside EDGE_PARLAY (different games preferred, then
 * the higher-ranked partner). A group that makes neither is passed over for the next. One ticket, or null.
 */
export function buildEdgeBet(groups) {
  const list = groups ?? [];
  const opts = (g, range) => g.best.quotes.filter((q) => q.bookId !== PRIZEPICKS && inRange(q.american, range))
    .map((q) => ({ group: g, line: g.best, bookId: q.bookId, american: q.american, decimal: q.decimal ?? americanToDecimal(q.american), link: q.link ?? null }));
  for (let i = 0; i < list.length; i++) {
    const straight = opts(list[i], EDGE_STRAIGHT).sort((a, b) => b.american - a.american)[0];
    if (straight) return { type: 'straight', shape: null, tier: 'edge', legs: [straight], american: straight.american, decimal: straight.decimal };
    let best = null;
    for (let j = i + 1; j < list.length; j++) {
      if (fold(list[j].playerName) === fold(list[i].playerName)) continue;
      for (const a of opts(list[i], EDGE_LEG)) for (const b of opts(list[j], EDGE_LEG)) {
        if (a.bookId !== b.bookId) continue;
        const decimal = a.decimal * b.decimal; const american = toAmerican(decimal);
        if (!inRange(american, EDGE_PARLAY)) continue;
        const score = (list[i].eventId === list[j].eventId ? 100 : 0) + (j - i) * 10 - american / 100;
        if (!best || score < best.score) best = { legs: [a, b], decimal, american, score };
      }
    }
    if (best) return { type: 'parlay', shape: null, tier: 'edge', legs: best.legs, american: best.american, decimal: best.decimal };
  }
  return null;
}

/**
 * The floor ticket from the floor groups that passed research, in rank order (see PICK_STYLE): two legs, different
 * players in different games, one book, each leg priced inside FLOOR_LEG and the pair inside FLOOR_PARLAY. Among the
 * pairs that fit, the one nearest FLOOR_BAND, from the better-ranked groups. One ticket, or null.
 */
const offFloorBand = (american, band) => (american < band[0] ? band[0] - american : american > band[1] ? american - band[1] : 0);
export function buildFloorBet(groups, rule = FLOOR_RULE) {
  const list = groups ?? [];
  const parlay = rule.parlay ?? FLOOR_PARLAY; const band = rule.band ?? FLOOR_BAND;
  // Only the numbers that fit the profile, where the rule asks for it (see floorFit).
  const opts = (g) => g.lines.filter((line) => !rule.fit || line.floor.fit).flatMap((line) => line.quotes.filter((q) => q.bookId !== PRIZEPICKS && inRange(q.american, rule.leg))
    .map((q) => ({ group: g, line, bookId: q.bookId, american: q.american, decimal: q.decimal ?? americanToDecimal(q.american), link: q.link ?? null })));
  let best = null;
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    if (fold(list[i].playerName) === fold(list[j].playerName)) continue;
    // Two games, always (2026-12-09: the first real board's only pair was two Rockets). A book takes two legs of one game
    // as a same-game parlay at a price of its own, which no feed gives: the legs multiplied is not a price anyone can get.
    if (list[i].eventId === list[j].eventId) continue;
    for (const a of opts(list[i])) for (const b of opts(list[j])) {
      if (a.bookId !== b.bookId) continue;
      const decimal = a.decimal * b.decimal; const american = toAmerican(decimal);
      if (!inRange(american, parlay)) continue;
      // The band first, then the better-ranked groups and the deeper floors.
      const score = offFloorBand(american, band) * 10 + (i + j) - (a.line.floor.z + b.line.floor.z) / 10;
      if (!best || score < best.score) best = { legs: [a, b], decimal, american, score };
    }
  }
  return best ? { type: 'parlay', shape: null, tier: 'floor', legs: best.legs, american: best.american, decimal: best.decimal } : null;
}

/** A floor line as the measure keeps it: what the grader needs and what the line stood on, as a one-leg entry graded like a ticket. */
function poolEntry(g, now) {
  const r = g.best; const q = r.quotes[0];
  return { status: 'pending', result: null, units: 1, commenceMs: r.commenceMs, american: q.american, legs: [{
    id: r.id, postedAt: now, sportKey: r.sportKey, eventId: r.eventId, commenceMs: r.commenceMs, gameDate: etParts(r.commenceMs).date, team: r.team, opponent: r.opponent,
    playerName: r.playerName, athleteId: r.athleteId, statKey: r.statKey, point: r.point, side: r.side, selection: r.selection,
    american: q.american, decimal: q.decimal ?? americanToDecimal(q.american), bookId: q.bookId, floor: r.floor, l20: { hits: r.periods.l20.hits, games: r.periods.l20.games }, actual: null, result: null,
  }] };
}

/**
 * The day's look for the floor ticket (see PICK_STYLE). The lines that pass the floor test are screened on stored
 * records alone (his minutes, the lineup around him, the matchup, his team's spread): a bench role, a role just cut, a
 * teammate back or a tough matchup drops a line. The rest are ranked by what stands with them tonight and then by how
 * deep the floor is; the builder takes the best pair off them, and that pair's legs are researched (FLOOR_RESEARCHED
 * research calls a look; `skip` are the players an earlier look passed on), a leg that fails making way for the next pair. Returns {bet, summary, pool}: `pool` is every screened
 * line, for the measure.
 */
async function floorLook(rows, dateKey, now, env, ctx, { deps = {}, taken = new Set(), skip = new Set(), byPlayer = new Map(), research = new Map(), want = FLOOR_MAX_BETS } = {}) {
  const groups = qualifyingRows(rows, dateKey, now, { floor: true }).filter((g) => !taken.has(fold(g.playerName)));
  const teams = new Map(); const reports = new Map(); const contexts = new Map();
  const teamOf = async (row) => {
    const k = `${row.sportKey}|${String(row.team ?? '').toUpperCase()}`;
    if (!teams.has(k)) teams.set(k, (await loadBundleTeams(env, row.sportKey, [row.team]).catch(() => new Map())).get(String(row.team ?? '').toUpperCase()) ?? null);
    return teams.get(k);
  };
  const reportOf = async (row) => {
    if (!reports.has(row.sportKey)) reports.set(row.sportKey, deps.injuriesReport ? await deps.injuriesReport(row.sportKey) : await loadInjuries(env, row.sportKey).catch(() => ({ players: {} })));
    return reports.get(row.sportKey) ?? { players: {} };
  };
  const spreadOf = async (row) => {
    if (deps.spread) return deps.spread(row);
    if (!contexts.has(row.sportKey)) contexts.set(row.sportKey, await loadContext(env, row.sportKey).catch(() => ({ lines: {} })));
    const line = contexts.get(row.sportKey)?.lines?.[String(row.team ?? '').toUpperCase()];
    return Number.isFinite(line?.spread) ? line.spread : null;
  };
  const minutesIn = async (row) => {
    if (deps.edgeMinutes) return deps.edgeMinutes(row);
    if (!row.athleteId) return [];
    const team = await teamOf(row).catch(() => null);
    const me = (team?.players ?? []).find((p) => String(p.id) === String(row.athleteId));
    return me?.log ? basketballStatRows(me.log, 'minutes', { allSeasons: false }).map((x) => x.value) : [];
  };
  const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;
  const roles = new Map(); const screened = new Set(); const cases = []; const pool = [];
  for (const g of groups) {
    const who = fold(g.playerName);
    if (!screened.has(who) && screened.size >= FLOOR_SCREEN) continue;
    if (!roles.has(who)) {
      const mins = (await minutesIn(g.best)).filter(Number.isFinite);
      roles.set(who, mins.length < 5 || (mean(mins.slice(0, 10)) >= FLOOR_MINUTES && mean(mins.slice(0, 3)) >= mean(mins.slice(0, 10)) * PICK_MIN_MINUTES_RATIO));
    }
    if (!roles.get(who)) continue;
    screened.add(who);
    pool.push(poolEntry(g, now));
    // Only a line that fits the profile can be a leg; the rest are kept for the measure and read no further.
    if (!g.fit) continue;
    const lineup = deps.lineup ? await deps.lineup(g.best) : await lineupFlags(env, g.best, ctx, { deps: { team: teamOf, report: reportOf, context: async () => null } }).catch(() => []);
    const spread = await spreadOf(g.best);
    const found = floorCase(g.best, lineup, { spread });
    if (found.tough || lineup.some((x) => x.tone === 'bad')) continue;
    cases.push({ g, lineup, spread, supports: found.supports });
  }
  cases.sort((a, b) => (b.supports - a.supports) || (b.g.best.floor.z - a.g.best.floor.z));
  // The pair first, then its two legs' research (2026-12-10: the first slate with every book up had 59 lines from 32 players
  // and no ticket. The look researched its four best-ranked players, found no two of them made a pair, and would have gone
  // to the same four every hour). The builder takes the best pair off every screened line; each leg not yet researched is
  // researched; a leg the research passes on is dropped and the pair is built again, until both legs stand or the look's
  // research calls are spent.
  const passed = []; let researched = 0; const bets = [];
  const caseBy = new Map(cases.map((c) => [c.g.key, c]));
  const out = new Set(skip);
  for (;;) {
    if (bets.length >= want) break;
    const pair = buildFloorBet(cases.map((c) => c.g).filter((g) => !out.has(fold(g.playerName))));
    if (!pair) break;
    const todo = pair.legs.map((l) => l.group).filter((g) => !byPlayer.has(fold(g.playerName)));
    // Both legs stand: the ticket is made, and its players are out of the next one.
    if (!todo.length) { bets.push(pair); for (const l of pair.legs) out.add(fold(l.group.playerName)); continue; }
    if (researched + todo.length > FLOOR_RESEARCHED) break;
    for (const g of todo) {
      const who = fold(g.playerName);
      researched += 1;
      const r = await researchPick(g.best, env, ctx, { now, deps: { ...deps, lineup: async () => caseBy.get(g.key).lineup } });
      byPlayer.set(who, r);
      if (r.verdict !== 'post') { out.add(who); passed.push({ player: g.playerName, selection: g.best.selection, reasons: r.flags.filter((x) => x.startsWith('pass:')).map((x) => x.slice(6)) }); }
    }
    // A player researched before this look (the day's shared research) who did not pass is out too.
    for (const l of pair.legs) { const who = fold(l.group.playerName); if (byPlayer.get(who)?.verdict !== 'post') out.add(who); }
  }
  for (const bet of bets) for (const l of bet.legs) {
    const c = caseBy.get(l.group.key);
    // The leg carries the case of the number the builder took.
    l.line.caseOf = floorCase(l.line, c.lineup, { spread: c.spread }).reasons.map((x) => x.text);
    research.set(l.group.key, byPlayer.get(fold(l.group.playerName)));
  }
  // With no ticket, what the board held: how the passing lines were priced and what the band's lines missed.
  return { bets, pool, summary: { at: now, considered: groups.length, fit: groups.filter((g) => g.fit).length, screened: cases.length, researched, passed, posted: bets.length > 0, ...(bets.length ? {} : { why: floorWhy(rows, dateKey, now) }) } };
}

/**
 * What a day's board would give the floor ticket under each setting (FLOOR_VARIANTS), from the stored lines alone: no
 * screen, no research, nothing posted or kept. {date, at, why, variants: {name: {players, lines, ticket}}}: `ticket`
 * is the pair the builder would take, each leg with its price, depth and season record, or null. `dateKey` is the
 * Eastern day (today's by default; tomorrow's lines are on the board from the morning before).
 */
export async function floorPreview(env, dateKey = null, now = Date.now(), { deps = {} } = {}) {
  const day = dateKey ?? etParts(now).date;
  const rows = [];
  for (const sportKey of FLOOR_SPORTS) rows.push(...((deps.rowsFor ? await deps.rowsFor(sportKey) : await getTrends(env, sportKey).then((t) => attachSeries(t?.rows, t?.logs))) ?? []));
  const variants = {};
  for (const [name, rule] of Object.entries(FLOOR_VARIANTS)) {
    const groups = qualifyingRows(rows, day, now, { floor: true, floorRule: rule });
    const bet = buildFloorBet(groups, rule);
    variants[name] = {
      players: new Set(groups.map((g) => fold(g.playerName))).size,
      lines: groups.reduce((n, g) => n + g.lines.length, 0),
      ticket: bet ? { american: bet.american, book: pickBookName(bet.legs[0].bookId), legs: bet.legs.map((l) => ({ selection: l.line.selection, american: l.american, z: l.line.floor.z, season: `${l.line.floor.hits}/${l.line.floor.games}`, l20: `${l.line.periods.l20.hits}/${l.line.periods.l20.games}`, avg: l.line.floor.avg, need: l.line.floor.need })) } : null,
    };
  }
  return { date: day, at: now, why: floorWhy(rows, day, now), variants };
}

/** The measure's pool with a look's lines added: one entry a line, the earliest kept, FLOOR_POOL at most. */
function mergePool(existing, added) {
  const out = [...(existing ?? [])];
  const have = new Set(out.map((e) => e.legs?.[0]?.id));
  for (const e of added ?? []) { if (out.length >= FLOOR_POOL) break; const id = e.legs[0].id; if (!have.has(id)) { have.add(id); out.push(e); } }
  return out;
}

/**
 * The day's look for an edge ticket (see PICK_EDGE_ROOM). The lines that pass the test's first two parts are read
 * for what is behind them tonight (lineupFlags: the stored team records, injury report and matchup records, no
 * model call), PICK_EDGE_SCREEN players at most; the ones with an edge and no tough matchup are researched best case
 * first (PICK_EDGE_RESEARCHED new players a look, the day's research shared through `byPlayer`), and the ones that
 * pass make the ticket. `taken` are the players already on a ticket today. Returns {bet, summary}; `research` is
 * filled for the groups that passed, with the case each stands on.
 */
async function edgeLook(rows, dateKey, now, env, ctx, { deps = {}, taken = new Set(), byPlayer = new Map(), research = new Map() } = {}) {
  const groups = qualifyingRows(rows, dateKey, now, { edge: true }).filter((g) => !taken.has(fold(g.playerName)));
  const teams = new Map(); const reports = new Map();
  const teamOf = async (row) => {
    const k = `${row.sportKey}|${String(row.team ?? '').toUpperCase()}`;
    if (!teams.has(k)) teams.set(k, (await loadBundleTeams(env, row.sportKey, [row.team]).catch(() => new Map())).get(String(row.team ?? '').toUpperCase()) ?? null);
    return teams.get(k);
  };
  const reportOf = async (row) => {
    if (!reports.has(row.sportKey)) reports.set(row.sportKey, deps.injuriesReport ? await deps.injuriesReport(row.sportKey) : await loadInjuries(env, row.sportKey).catch(() => ({ players: {} })));
    return reports.get(row.sportKey) ?? { players: {} };
  };
  // His minutes, newest first, from his team's stored record: a bench role or a role just cut is no edge line. Unknown is let through to the research.
  const minutesIn = async (row) => {
    if (deps.edgeMinutes) return deps.edgeMinutes(row);
    if (row.sportKey !== 'basketball_nba' || !row.athleteId) return [];
    const team = await teamOf(row).catch(() => null);
    const me = (team?.players ?? []).find((p) => String(p.id) === String(row.athleteId));
    return me?.log ? basketballStatRows(me.log, 'minutes', { allSeasons: false }).map((x) => x.value) : [];
  };
  const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;
  const roles = new Map();
  const screened = new Set(); const cases = [];
  for (const g of groups) {
    const who = fold(g.playerName);
    if (!screened.has(who) && screened.size >= PICK_EDGE_SCREEN) continue;
    if (!roles.has(who)) {
      const mins = (await minutesIn(g.best)).filter(Number.isFinite);
      roles.set(who, mins.length < 5 || (mean(mins.slice(0, 10)) >= PICK_EDGE_MINUTES && mean(mins.slice(0, 3)) >= mean(mins.slice(0, 10)) * PICK_MIN_MINUTES_RATIO));
    }
    if (!roles.get(who)) continue;
    screened.add(who);
    // The game's projection is read by the research, once, for the ones that get that far.
    const lineup = deps.lineup ? await deps.lineup(g.best) : await lineupFlags(env, g.best, ctx, { deps: { team: teamOf, report: reportOf, context: async () => null } }).catch(() => []);
    const found = edgeCase(g.best, lineup);
    // A teammate back in the lineup is a reason to stay off (the research passes on it): not worth a research call.
    if (found.tough || !found.edges || lineup.some((f) => f.tone === 'bad')) continue;
    cases.push({ g, lineup, edges: found.edges });
  }
  cases.sort((a, b) => (b.edges - a.edges) || (b.g.best.periods.l10.rate - a.g.best.periods.l10.rate) || (b.g.best.edge.room - a.g.best.edge.room));
  const ok = []; const passed = []; let researched = 0;
  for (const { g, lineup } of cases) {
    const who = fold(g.playerName);
    let r = byPlayer.get(who);
    if (!r) {
      if (researched >= PICK_EDGE_RESEARCHED) continue;
      researched += 1;
      r = await researchPick(g.best, env, ctx, { now, deps: { ...deps, lineup: async () => lineup } });
      byPlayer.set(who, r);
      if (r.verdict !== 'post') passed.push({ selection: g.best.selection, reasons: r.flags.filter((f) => f.startsWith('pass:')).map((f) => f.slice(6)) });
    }
    if (r.verdict !== 'post') continue;
    research.set(g.key, { ...r, case: edgeCase(g.best, lineup, { top: r.top }).reasons.map((x) => x.text) });
    ok.push(g);
  }
  const bet = buildEdgeBet(ok);
  return { bet, summary: { at: now, considered: groups.length, withEdge: cases.length, researched, passed, posted: Boolean(bet) } };
}

/**
 * The player's game log: the runner's bundled record for the player's
 * team first (espn-bundle.js — ESPN refuses the worker directly), then
 * the league's own fetch.
 */
async function gamelogFor(env, sportKey, team, athleteId, ctx) {
  const bundled = await bundlePlayer(env, sportKey, team, athleteId).catch(() => null);
  if (bundled?.log) return bundled.log;
  if (sportKey === 'basketball_nba') return fetchBasketballGamelog(sportKey, athleteId, ctx).catch(() => null);
  if (sportKey === 'americanfootball_nfl') return fetchNflGamelog(athleteId, ctx).catch(() => null);
  return null;
}

/** The player's minutes per game, most recent first, from the league's game log; [] when the league has none. */
async function minutesFor(row, env, ctx) {
  if (!row.athleteId) return [];
  if (row.sportKey === 'basketball_nba') {
    const log = await gamelogFor(env, row.sportKey, row.team, row.athleteId, ctx);
    return basketballStatRows(log, 'minutes', { allSeasons: false }).map((r) => r.value);
  }
  return [];
}

/**
 * Both teams' injury reports from the bundled rosters, in the shape the
 * ESPN summary gives (context.js), for when the summary is out of reach.
 */
async function bundledInjuries(env, row) {
  // The half-hourly report first; the team records (three times a day) when it has not run.
  const report = await loadInjuries(env, row.sportKey).catch(() => ({ players: {} }));
  const listed = Object.values(report.players ?? {});
  const sides = [];
  for (const abbr of [row.team, row.opponent]) {
    if (!abbr) continue;
    const team = String(abbr).toUpperCase();
    if (listed.length) { sides.push({ name: abbr, injuries: listed.filter((p) => p.team === team).map((p) => ({ name: p.name, status: p.status ?? '', detail: p.detail ?? '' })) }); continue; }
    const teams = await loadBundleTeams(env, row.sportKey, [abbr]).catch(() => new Map());
    const record = teams.get(team);
    if (!record) continue;
    sides.push({
      name: abbr,
      injuries: record.players.flatMap((p) => (p.injuries ?? []).map((i) => ({ name: p.name, status: i.status ?? '', detail: i.detail ?? '' }))),
    });
  }
  return sides;
}

/**
 * The profile's risk checks (2026-11-29, the owner: "mandatory pre-pick risk checks ... injury and lineup status:
 * the target player and key supporting personnel ... possession and volume suppression: away underdogs facing heavy
 * home favorites ... defensive scheme and negative game script: steep road underdog spreads that could ... abandon
 * the run in the second half").
 *
 * Volume is what a side loses when it is pinned back or playing from behind: a wing-back's shots away to a heavy
 * favourite, a back's carries when his team trails by three scores. So an over on one of the stats below, for a
 * player whose team is away and whose opponent is the favourite by SCRIPT_PASS or more, is a pass; by SCRIPT_NOTE or
 * more (either venue for soccer, on the road for the NFL) it goes up with the warning on the card. The chances are
 * ESPN's projection where it has one (the NFL, the NBA), else the books' moneyline with the cut out (matchWinProb).
 */
export const SCRIPT_STATS = { soccer: ['shots', 'shotsOnTarget', 'goals', 'assists'], americanfootball_nfl: ['rushYds', 'rushAttempts', 'rushRecYds'] };
export const SCRIPT_PASS = { soccer: 0.72, americanfootball_nfl: 0.75 };
export const SCRIPT_NOTE = { soccer: 0.6, americanfootball_nfl: 0.62 };
/** "a 72%" and "an 81%": the article a number takes when it is read aloud (eight, eleven, eighteen, eighty). */
const aPct = (n) => `${/^(8|11|18)/.test(String(Math.round(n))) ? 'an' : 'a'} ${Math.round(n)}%`;
const leagueOf = (sportKey) => (String(sportKey ?? '').startsWith('soccer_') ? 'soccer' : sportKey);
/**
 * The game-script risk on a line: {level: 'pass'|'note', text}, or null. `theirs` is the opponent's chance to win
 * (0 to 1), `away` whether the player's team is the visitor (null when the row does not say).
 */
export function scriptRisk(row, { theirs = null, away = null } = {}) {
  const league = leagueOf(row?.sportKey);
  if (row?.side !== 'over' || !SCRIPT_STATS[league]?.includes(row.statKey) || !Number.isFinite(theirs)) return null;
  const pct = aPct(theirs * 100);
  const soccer = league === 'soccer';
  const why = soccer ? 'a side pinned back gets few touches in the final third' : 'a team playing from behind stops running the ball';
  if (away === true && theirs >= SCRIPT_PASS[league]) return { level: 'pass', text: `away to ${pct} favourite: ${why}` };
  if (theirs >= SCRIPT_NOTE[league] && (soccer || away === true)) return { level: 'note', text: `${away === true ? 'Away to' : 'Up against'} ${pct} favourite: ${why}, so this number needs the game to stay close.` };
  return null;
}
/** The points a team has allowed a game over its last five, from the context's results ("W 27-20"); null without three of them. */
export function allowedLastFive(lastFive) {
  const allowed = [];
  for (const g of lastFive ?? []) {
    const m = /(\d+)\s*-\s*(\d+)/.exec(String(g?.score ?? ''));
    if (!m) continue;
    const a = Number(m[1]); const b = Number(m[2]);
    allowed.push(/^w/i.test(String(g.result ?? '')) ? Math.min(a, b) : /^l/i.test(String(g.result ?? '')) ? Math.max(a, b) : a);
  }
  return allowed.length >= 3 ? Math.round((allowed.reduce((s, v) => s + v, 0) / allowed.length) * 10) / 10 : null;
}
/** A side's last five results in words ("W 27-13, L 17-20"); the list is objects, and read "[object Object]" in the matchup read's facts until 2026-11-29. */
const fiveText = (lastFive) => (Array.isArray(lastFive) && lastFive.length ? lastFive.map((g) => [g?.result, g?.score].filter(Boolean).join(' ')).filter(Boolean).join(', ') : typeof lastFive === 'string' && lastFive ? lastFive : 'unknown');
/** An NFL defence allowing this few points a game over its last five is said on the card. */
export const STINGY_NFL_POINTS = 17;

const H2H_KEY = (sportKey) => `trendpicks:h2h:${sportKey}`;
const H2H_TTL_MS = 8 * 3600e3;
/**
 * Each side's chance to win a match from the books' moneyline with the cut out: {home, away, draw}, or null. For the
 * leagues ESPN gives no projection for (soccer). One moneyline-only call for the league (one credit), kept eight
 * hours, so a day's research costs a league three credits at most; a failed read is kept too, and asks again later.
 */
export async function matchWinProb(env, row, { now = Date.now(), fetcher = fetch } = {}) {
  let board = null;
  try { const raw = await env.POTD_KV.get(H2H_KEY(row.sportKey)); board = raw ? JSON.parse(raw) : null; } catch { board = null; }
  if (!board || now - (board.at ?? 0) > H2H_TTL_MS) {
    const events = {};
    const apiKey = (env.ODDS_API_KEY ?? '').trim();
    if (apiKey) {
      try {
        const res = await fetcher(`${UPSTREAM}/sports/${row.sportKey}/odds?apiKey=${apiKey}&regions=us&markets=h2h&oddsFormat=american`);
        const list = res.ok ? await res.json() : [];
        for (const e of Array.isArray(list) ? list : []) {
          const sum = { home: 0, away: 0, draw: 0 }; let n = 0;
          for (const b of e.bookmakers ?? []) {
            const outs = (b.markets ?? []).find((m) => m.key === 'h2h')?.outcomes ?? [];
            const p = (name) => { const o = outs.find((x) => x.name === name); return o && Number.isFinite(o.price) && o.price !== 0 ? impliedOf(o.price) : null; };
            const h = p(e.home_team); const a = p(e.away_team); const d = p('Draw') ?? 0;
            if (h == null || a == null) continue;
            const t = h + a + d; sum.home += h / t; sum.away += a / t; sum.draw += d / t; n += 1;
          }
          if (n) events[e.id] = { home: Math.round((sum.home / n) * 1000) / 1000, away: Math.round((sum.away / n) * 1000) / 1000, draw: Math.round((sum.draw / n) * 1000) / 1000 };
        }
      } catch { /* the check is skipped, never the pick */ }
    }
    board = { at: now, events };
    await env.POTD_KV.put(H2H_KEY(row.sportKey), JSON.stringify(board), { expirationTtl: 86400 }).catch(() => {});
  }
  return board.events?.[row.eventId] ?? null;
}

/** Status words that say the player may not play, or may not play his usual minutes. */
const OUT_STATUS = /\b(out|doubtful|questionable|suspended|injured reserve|ir)\b/i;
const DAY_TO_DAY = /\b(day-to-day|day to day|probable|game time decision|gtd)\b/i;

/**
 * Research one qualifying line. Returns { verdict: 'post' | 'pass',
 * flags: [...], note } — `flags` are the facts found, `note` is what a
 * bettor should know before betting it (null when nothing). The checks:
 *
 *   minutes   the last three games' minutes against the last twenty: a
 *             drop past PICK_MIN_MINUTES_RATIO is a changed role — pass.
 *   health    the player on the injury report as out, doubtful or
 *             questionable — pass; day-to-day — a note.
 *   role      under 24 minutes a game is a bench role — a note, the line
 *             is still his.
 *   blowout   ESPN's win projection past PICK_BLOWOUT_PROJECTION either
 *             way — pass; past PICK_NOTE_PROJECTION — a note.
 *   lineup    a teammate on the report as out — a note (the usage shifts).
 *   script    the player's team away to a heavy favourite, on a stat
 *             that needs volume (a wing-back's shots, a back's rushing
 *             yards): a pass, or a note when it is less steep (scriptRisk).
 *   defence   an NFL opponent allowing STINGY_NFL_POINTS or fewer a game
 *             over its last five: a note.
 *   matchup   the model, given every fact above, the log and the
 *             opponent: a defender or scheme that hinders the line, a
 *             missing teammate the line leans on (a back's linemen, a
 *             receiver's quarterback), or a lineup change it knows of,
 *             is a pass; otherwise its line becomes the note.
 */
export async function researchPick(row, env, ctx, { now = Date.now(), deps = {} } = {}) {
  const flags = [];
  const notes = [];
  let verdict = 'post';
  const pass = (why) => { verdict = 'pass'; flags.push(`pass: ${why}`); };

  const minutes = await (deps.minutes ? deps.minutes(row) : minutesFor(row, env, ctx));
  let minutesLine = null;
  if (minutes.length >= 5) {
    const avg = (list) => list.reduce((s, v) => s + v, 0) / list.length;
    const l20 = avg(minutes.slice(0, 20));
    const l3 = avg(minutes.slice(0, 3));
    minutesLine = `${l3.toFixed(1)} minutes over the last three games, ${l20.toFixed(1)} over the last twenty`;
    if (l3 < l20 * PICK_MIN_MINUTES_RATIO) pass(`minutes are down: ${minutesLine}`);
    else if (minutes[0] < 15) pass(`played ${minutes[0]} minutes last game`);
    else if (l20 < 24) { flags.push('bench role'); notes.push(`Plays about ${Math.round(l20)} minutes a game, a bench role; the line is still his at that workload.`); }
  }

  const context = await (deps.context ? deps.context(row) : (hasContext(row.sportKey) ? fetchContext({ sportKey: row.sportKey, home: row.home, away: row.away }, ctx).catch(() => null) : null));
  // The player's own side of the context: his team is an ESPN
  // abbreviation (row.team), the context names the home team in full.
  const homeAbbr = String(espnAbbr(row.sportKey, row.home) ?? '').toUpperCase();
  const isHome = !row.team || !homeAbbr || String(row.team).toUpperCase() === homeAbbr;
  const mine = context ? (isHome ? context.home : context.away) : null;
  const theirs = context ? (isHome ? context.away : context.home) : null;
  const player = fold(row.playerName);
  const injurySides = context ? [context.home, context.away].filter(Boolean) : await (deps.injuries ? deps.injuries(row) : bundledInjuries(env, row));
  for (const side of injurySides) {
    for (const inj of side.injuries ?? []) {
      const name = fold(inj.name ?? inj.athlete ?? inj.player);
      const status = String(inj.status ?? inj.type ?? '');
      if (!name) continue;
      if (name === player) {
        if (OUT_STATUS.test(status)) pass(`listed ${status.toLowerCase()} on the injury report`);
        else if (DAY_TO_DAY.test(status)) { flags.push(`day to day: ${status}`); notes.push(`Listed ${status.toLowerCase()} on the injury report; confirm he is in the lineup before betting.`); }
      }
    }
  }
  if (mine && Array.isArray(mine.injuries)) {
    const teammatesOut = mine.injuries.filter((inj) => fold(inj.name ?? inj.athlete ?? inj.player) !== player && OUT_STATUS.test(String(inj.status ?? inj.type ?? '')));
    if (teammatesOut.length) {
      const names = teammatesOut.slice(0, 3).map((inj) => inj.name ?? inj.athlete ?? inj.player).join(', ');
      flags.push(`lineup change: ${names} out`);
      notes.push(`${names} ${teammatesOut.length === 1 ? 'is' : 'are'} out for his team, so the usage shifts; the last 20 games were with a different lineup.`);
    }
  }
  // The traps the "Good take or bad?" card names (docs/line-check.js, worker/src/line-check.js): a teammate who takes
  // the same numbers is back after missing a run of games, or most of the record was made on another team. Either one
  // means the last 20 were a different role, and a line the site would flag is not one it posts.
  const lineup = deps.lineup ? await deps.lineup(row) : LINEUP_SPORTS.includes(row.sportKey) ? await lineupFlags(env, row, ctx, { deps: { context: async () => context } }).catch(() => []) : [];
  for (const f of [...lineFlags(row).filter((x) => x.key === 'team'), ...lineup.filter((x) => String(x.key).startsWith('back:'))]) if (f.tone === 'bad') pass(`${f.title}: ${f.text}`);
  // The matchup (worker/src/matchup.js: where he scores against what the opponent allows there, and what it allows his position): against
  // the line's side it is amber, said on the card and put to the matchup read below; it never passes a line by itself.
  const tough = lineup.filter((x) => String(x.key).startsWith('matchup:') && x.tone === 'warn');
  for (const f of tough) { flags.push(`tough matchup: ${f.title.replace(/^Tough matchup:? ?/i, '').replace(/^Soft matchup:? ?/i, 'soft ')}`); notes.push(f.text); }

  let favourite = null;
  if (context?.projection) {
    const h = Number(context.projection.home); const a = Number(context.projection.away);
    const top = Math.max(h || 0, a || 0);
    favourite = top || null;
    if (top >= PICK_BLOWOUT_PROJECTION) pass(`ESPN projects ${aPct(top)} favourite, a likely blowout`);
    else if (top >= PICK_NOTE_PROJECTION) { flags.push(`blowout watch: ${Math.round(top)}%`); notes.push(`ESPN projects ${aPct(top)} favourite; a blowout would cut fourth-quarter minutes.`); }
  }

  // The game script: the opponent's chance to win, and which side is at home. ESPN's projection where it has one; for soccer the books' moneyline.
  const awayAbbr = String(espnAbbr(row.sportKey, row.away) ?? '').toUpperCase();
  const mineAbbr = String(row.team ?? '').toUpperCase();
  const away = mineAbbr && homeAbbr && awayAbbr ? (mineAbbr === awayAbbr ? true : mineAbbr === homeAbbr ? false : null) : null;
  let theirWin = null;
  if (context?.projection && away !== null) { const p = Number(away ? context.projection.home : context.projection.away); theirWin = Number.isFinite(p) && p > 0 ? p / 100 : null; }
  else if (away !== null && leagueOf(row.sportKey) === 'soccer' && SCRIPT_STATS.soccer.includes(row.statKey)) {
    const odds = await (deps.winProb ? deps.winProb(row) : matchWinProb(env, row, { now }).catch(() => null));
    theirWin = odds ? (away ? odds.home : odds.away) : null;
  }
  const script = scriptRisk(row, { theirs: theirWin, away });
  if (script?.level === 'pass') pass(script.text);
  else if (script) { flags.push(`game script: ${Math.round(theirWin * 100)}% favourite${away ? ', away' : ''}`); notes.push(script.text); }
  // A defence that gives little away: said on the card, and to the matchup read.
  const allowed = row.sportKey === 'americanfootball_nfl' ? allowedLastFive(theirs?.lastFive) : null;
  if (allowed != null && allowed <= STINGY_NFL_POINTS && row.side === 'over') { flags.push(`stingy defence: ${allowed} points a game allowed, last five`); notes.push(`${theirs.name ?? row.opponent} have allowed ${allowed} points a game over their last five.`); }

  if (verdict === 'post') {
    const form = row.form ?? null;
    const mineOut = (mine?.injuries ?? []).filter((inj) => fold(inj.name ?? inj.athlete ?? inj.player) !== player && OUT_STATUS.test(String(inj.status ?? inj.type ?? '')));
    // The game and the two teams by their full names. Without them the model went by an abbreviation and by what it remembered of the
    // player (2026-11-30: a Serie A leg passed on "Milwaukee's defensive scheme", the opponent being MIL, Milan; a Rockets guard's note
    // spoke of Toronto, a club he left). The facts say who plays for whom, and the prompt says to take it from them.
    const myTeam = away === true ? row.away : away === false ? row.home : null;
    const theirTeam = away === true ? row.home : away === false ? row.away : null;
    const versus = theirTeam ?? theirs?.name ?? row.opponent;
    const facts = [
      row.home && row.away ? `Game: ${row.away} at ${row.home}${row.sportTitle ? ` (${row.sportTitle})` : ''}.` : null,
      myTeam ? `${row.playerName} plays for ${myTeam}; the opponent is ${theirTeam}.` : null,
      `Line: ${row.selection} at ${row.american} (${row.book}).`,
      form ? `This season: landed ${form.hits} of ${form.games}${form.low != null ? `; his ${row.side === 'under' ? 'most' : 'fewest'} in a game ${form.low}` : ''}. The line qualified on this season, not on a perfect last 20.` : null,
      row.edge ? `This season: averages ${row.edge.avg} over ${row.edge.games} games; the number asks for ${row.edge.need}${row.side === 'under' ? ' or fewer' : ''}. The line qualified on that average, his recent games and tonight's matchup, not on a perfect record.` : null,
      row.floor ? `This season: averages ${row.floor.avg} over ${row.floor.games} games, landed ${row.floor.hits} of them; the number asks for ${row.floor.need}; his fewest in a game ${row.floor.low}. The line qualified as a number far under what he usually does.` : null,
      ...(row.edge ? lineup.filter((x) => String(x.key).startsWith('matchup:') && x.tone === 'info').map((f) => `Matchup: ${f.text}`) : []),
      away !== null ? `He is ${away ? 'away' : 'at home'}${theirWin != null ? `; the opponent is given ${Math.round(theirWin * 100)}% to win` : ''}.` : null,
      allowed != null ? `${theirs?.name ?? row.opponent} have allowed ${allowed} points a game over their last five.` : null,
      ...tough.map((f) => `Matchup: ${f.text}`),
      mineOut.length ? `Out or doubtful for his own team: ${mineOut.slice(0, 6).map((i) => `${i.name ?? i.athlete ?? i.player} (${i.status ?? i.type ?? ''})`).join('; ')}.` : null,
      `Last 20 games: landed ${row.periods.l20.hits} of ${row.periods.l20.games}; average ${row.periods.l20.avg}, median ${row.periods.l20.median}.`,
      row.periods.h2h?.games ? `Against ${versus}: landed ${row.periods.h2h.hits} of ${row.periods.h2h.games}.` : `No games against ${versus} in the log.`,
      minutesLine ? `Minutes: ${minutesLine}.` : null,
      mine ? `${mine.name}: ${mine.overallRecord ?? 'record unknown'}, last five ${fiveText(mine.lastFive)}.` : null,
      theirs ? `${theirs.name}: ${theirs.overallRecord ?? 'record unknown'}, last five ${fiveText(theirs.lastFive)}.` : null,
      theirs?.injuries?.length ? `${theirs.name} injury report: ${theirs.injuries.slice(0, 5).map((i) => `${i.name ?? i.athlete ?? i.player} (${i.status ?? i.type ?? ''})`).join('; ')}.` : null,
      flags.length ? `Flags so far: ${flags.join('; ')}.` : null,
    ].filter(Boolean).join('\n');
    const prompt = `You vet one player prop before it is posted as a Pixel's Pick. Use only the facts below and what you know of these teams' rotations and defensive matchups in general; do not invent news. The teams are the ones the facts name: go by them, not by a club the player used to be at, and name no other team. Answer the checklist and decide.

${facts}

Checklist, each one weighed: (1) Injury and lineup: is the player fit, and is anyone his line leans on out (a running back's offensive linemen, a receiver's quarterback, the teammates who give a wing-back his flank)? (2) Volume: could the opponent starve this stat, as a heavy home favourite does to an away side's attackers, or a team playing from behind does to its own running game? (3) Scheme and game script: a defender or scheme the opponent uses on this player, a defence that gives little away, a changed role, a back-to-back. Where the line qualified on this season, judge the player by his role this season, not by older games in another role. If a fact above makes the line unsafe, answer pass. Otherwise answer post, and write one plain sentence a bettor should read before betting it, or "none" if there is nothing worth saying.

Reply with JSON only: {"verdict":"post"|"pass","reason":"<one sentence>","note":"<one sentence or none>"}`;
    const text = await (deps.model ? deps.model(prompt) : callModel(prompt, env));
    const parsed = parseVerdict(text);
    if (parsed) {
      if (parsed.verdict === 'pass') pass(parsed.reason || 'the matchup read came back against the line');
      else if (parsed.note && !/^none\b/i.test(parsed.note)) notes.push(parsed.note);
      if (parsed.reason && parsed.verdict !== 'pass') flags.push(`matchup: ${parsed.reason}`);
    } else {
      flags.push('matchup read unavailable');
    }
  }

  return { verdict, flags, note: notes.length ? notes.join(' ') : null, top: favourite };
}

export async function callModel(prompt, env, { maxTokens = 300 } = {}) {
  if (!env?.ANTHROPIC_API_KEY) return null;
  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return data.content?.[0]?.text?.trim() || null;
  } catch {
    return null;
  }
}

/** The model's JSON, or null when it sent anything else. */
export function parseVerdict(text) {
  if (!text) return null;
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    if (o.verdict !== 'post' && o.verdict !== 'pass') return null;
    return { verdict: o.verdict, reason: typeof o.reason === 'string' ? o.reason.trim().slice(0, 240) : '', note: typeof o.note === 'string' ? o.note.trim().slice(0, 300) : '' };
  } catch {
    return null;
  }
}

/** The stored leg: what the card shows and what the grader needs. */
export function legRecord(leg, research, now) {
  const row = leg.line;
  return {
    id: row.id,
    postedAt: now,
    sportKey: row.sportKey,
    sportTitle: row.sportTitle,
    eventId: row.eventId,
    commenceMs: row.commenceMs,
    gameDate: etParts(row.commenceMs).date,
    home: row.home,
    away: row.away,
    team: row.team,
    opponent: row.opponent,
    playerName: row.playerName,
    athleteId: row.athleteId,
    headshot: row.headshot,
    statKey: row.statKey,
    statLabel: row.statLabel,
    marketLabel: row.marketLabel,
    point: row.point,
    side: row.side,
    selection: row.selection,
    american: leg.american,
    decimal: leg.decimal,
    bookId: leg.bookId,
    book: pickBookName(leg.bookId),
    link: leg.link,
    quotes: (row.quotes ?? []).slice(0, 8),
    rates: row.rates,
    periods: { l5: row.periods.l5, l10: row.periods.l10, l20: row.periods.l20, h2h: row.periods.h2h },
    // The test the line passed, and for a form line this season's record and its worst game.
    ...(row.tier ? { tier: row.tier } : {}),
    ...(row.form ? { form: row.form } : {}),
    // An edge line: the room under the number, and the reasons it went up, in the numbers they were found in.
    ...(row.edge ? { edge: row.edge } : {}),
    ...(row.floor ? { floor: row.floor } : {}),
    ...((row.caseOf ?? research.case)?.length ? { case: row.caseOf ?? research.case } : {}),
    series: (row.series ?? []).slice(0, 20),
    note: research.note,
    flags: research.flags,
    actual: null,
    result: null,
  };
}

/**
 * The best line on each league's board, ticket or not, so the tab always
 * shows one prop: the highest Pixel score among the lines a listed book
 * prices in range on a game not yet started, with why it is short of a
 * ticket. Chance rows (first basket, first touchdown) never stand here. Shown under an emblem and never tracked.
 * Today's games only (2026-11-24: "the best on the board need to be that
 * day. Not ... an NFL game on Friday"): a league with no game left today
 * (Eastern) has no line here, however good Friday's looks.
 */
/** A league's lines for the board, best first: a listed book prices them in range, the game is today's and not started, the player is not out. */
export function boardCandidates(rows, now, sportKey) {
  const today = etParts(now).date;
  const out = [];
  for (const row of rows ?? []) {
    if (row.sportKey !== sportKey || !(row.commenceMs > now) || etParts(row.commenceMs).date !== today || row.injury?.level === 'out') continue;
    // A chance row (first basket, first touchdown) scores 5 for being its field's favorite, not for being likely.
    if (row.noLog || Number.isFinite(row.prob)) continue;
    const quote = pickQuotes(row).find((q) => inRange(q.american, LEG_RANGE));
    if (!quote) continue;
    out.push({ row, quote, score: legScore(row) });
  }
  return out.sort((a, b) => b.score - a.score || b.quote.american - a.quote.american);
}
const boardLeg = ({ row, quote, score }, now) => ({ ...legRecord({ line: row, american: quote.american, decimal: quote.decimal ?? americanToDecimal(quote.american), bookId: quote.bookId, link: quote.link ?? null }, { note: '', flags: [] }, now), score, shortOf: showcaseShortOf(row) });

export function bestOnBoard(rows, now, enabled = TREND_ENABLED_SPORTS) {
  const out = {};
  for (const sportKey of enabled) {
    const best = boardCandidates(rows, now, sportKey)[0];
    if (best) out[sportKey] = boardLeg(best, now);
  }
  return out;
}

/**
 * The board, checked (2026-11-25, the owner, of a suggestion that opened to "Likely a trap: Marcus Smart is back":
 * "a suggested play shouldn't contain any bad flags"). Each league's lines are taken best first and run through the
 * same check the "Good take or bad?" card runs (docs/line-check.js off the line, worker/src/line-check.js for the
 * lineup around the player): a line with a reason to stay off is never the league's line, and one with nothing
 * against it is preferred to one with something to weigh. At most BOARD_CHECKS players are checked a league, so a
 * league whose best lines are all flagged has no line on the board that hour. Returns {board, skipped}: the legs,
 * each with its `check`, and the lines passed over with the flag that did it.
 */
export const BOARD_CHECKS = 4;
const LINEUP_SPORTS = ['basketball_nba', 'americanfootball_nfl'];
export async function vettedBoard(rows, now, env, ctx, { enabled = TREND_ENABLED_SPORTS, deps = {} } = {}) {
  const board = {};
  const skipped = [];
  for (const sportKey of enabled) {
    const candidates = boardCandidates(rows, now, sportKey);
    if (!candidates.length) continue;
    const report = deps.injuriesReport ? await deps.injuriesReport(sportKey) : await loadInjuries(env, sportKey).catch(() => null);
    const roles = deps.roles ? await deps.roles(sportKey) : await loadRoles(env, sportKey).catch(() => null);
    const seen = new Set();
    let fallback = null;
    for (const c of candidates) {
      // One check a player and stat: his other numbers ride the same lineup.
      const k = `${fold(c.row.playerName)}|${c.row.statKey}|${c.row.side}`;
      if (seen.has(k)) continue;
      if (seen.size >= BOARD_CHECKS) break;
      seen.add(k);
      const row = { ...c.row, injury: c.row.injury ?? (report ? injuryFor(report, c.row.athleteId) : null), role: c.row.role ?? (roles ? roleFor(roles, c.row.athleteId, now) : null) };
      const lineup = deps.lineup ? await deps.lineup(row) : LINEUP_SPORTS.includes(sportKey) ? await lineupFlags(env, row, ctx, { deps: deps.context ? { context: deps.context } : {} }).catch(() => []) : [];
      const flags = [...lineFlags(row, { american: c.quote.american }), ...lineup];
      const verdict = lineVerdict(flags, { tooGood: looksTooGood(row, c.quote.american) });
      const bad = flags.find((f) => f.tone === 'bad');
      if (bad) { skipped.push({ sportKey, selection: c.row.selection, flag: bad.title }); continue; }
      const leg = { ...boardLeg(c, now), check: { verdict: verdict.key, label: verdict.label, weigh: flags.filter((f) => f.tone === 'warn').map((f) => f.title).slice(0, 3) } };
      if (verdict.key === 'fair') { fallback = leg; break; }
      fallback ??= leg;
    }
    if (fallback) board[sportKey] = fallback;
  }
  return { board, skipped };
}

/** Why the board's best line is not a ticket: which part of the fixed test it misses, in plain words. */
function showcaseShortOf(row) {
  const p = row.periods ?? {};
  const out = [];
  if ((p.l20?.games ?? 0) < PICK_MIN_GAMES) out.push(`only ${p.l20?.games ?? 0} games in the log; the test needs ${PICK_MIN_GAMES}`);
  else if (p.l20?.rate !== 1) out.push(`landed ${p.l20?.hits ?? 0} of the last ${p.l20?.games ?? 20}; the test is every one, or every game this season`);
  if (p.h2h?.games > 0 && p.h2h.rate !== 1) out.push(`${p.h2h.hits} of ${p.h2h.games} against ${row.opponent ?? 'this opponent'}; the test is every one`);
  if (!out.length) out.push('it qualified, but the research or the price kept it off a ticket');
  return out;
}

/** The stored bet: one ticket, one unit, graded as a whole. `rows` is the board, for the ticket's versions at every other book (docs/book-ways.js). */
function betRecord(bet, index, dateKey, research, now, rows = []) {
  const legs = bet.legs.map((leg) => legRecord(leg, research.get(leg.group.key), now));
  const bookId = bet.legs[0].bookId;
  // The same legs at every other book that prices them (2026-11-25: a reader without this book): the same number
  // where the book has it, else the nearest easier number on the board, a leg the book lacks dropped and named.
  const books = ticketAtBooks(legs, rows, { exclude: bookId });
  // Perfect: every leg has landed in every one of the last 20. Form: every other leg has landed in every game this season (see
  // PICK_FORM_MIN_GAMES). Strong: the wider look put it up (see PICK_STRONG_RATE).
  const perfectLeg = (l) => l.periods?.l20?.rate === 1;
  const tier = bet.tier ?? (legs.every(perfectLeg) ? 'perfect' : legs.every((l) => perfectLeg(l) || l.tier === 'form') ? 'form' : 'strong');
  // A ticket across leagues is filed under its first leg's league and says which leagues it holds.
  const leagues = [...new Set(legs.map((l) => l.sportTitle ?? l.sportKey))];
  return {
    id: `${dateKey}:${index + 1}`,
    postedAt: now,
    tier,
    ...(leagues.length > 1 ? { leagues } : {}),
    type: bet.type,
    shape: bet.shape ?? null,
    play: bet.shape && PRIZEPICKS_PLAYS[bet.shape] ? `PrizePicks ${PRIZEPICKS_PLAYS[bet.shape].label}` : null,
    sportKey: legs[0].sportKey,
    sportTitle: legs[0].sportTitle,
    bookId,
    book: pickBookName(bookId),
    bookUrl: pickBookUrl(bookId),
    link: bet.type === 'straight' ? legs[0].link : null,
    american: bet.american,
    decimal: Math.round(bet.decimal * 10000) / 10000,
    units: TICKET_UNITS,
    commenceMs: Math.min(...legs.map((l) => l.commenceMs)),
    legs,
    books,
    status: 'pending',
    result: null,
    net: null,
    settledAt: null,
  };
}

/** The hit-rate periods for a number, from the leg's own series: the last 5, 10 and 20 and the games against the opponent in them. */
export function periodsFromSeries(series, point, side, opponent) {
  const flags = hitFlags(series ?? [], point, side);
  const tally = (idx) => { const f = idx.map((i) => flags[i]).filter((x) => x !== null); const hits = f.filter(Boolean).length; return { hits, games: f.length, rate: f.length ? hits / f.length : null }; };
  const first = (n) => flags.slice(0, n).map((_, i) => i);
  return { l5: tally(first(5)), l10: tally(first(10)), l20: tally(first(20)), h2h: tally(flags.map((_, i) => i).filter((i) => series[i].opponent === opponent)) };
}

/**
 * A leg the earlier refresh moved onto the book's new number (it
 * replaced the point, the record and the chart) is put back on the
 * number it was drawn on, from the board's row at that number if a book
 * still posts it, else from the leg's own series.
 */
function restoreDrawnLine(leg, rows) {
  const drawn = leg.moves[0].from;
  const original = (rows ?? []).find((r) => r.eventId === leg.eventId && r.statKey === leg.statKey && r.side === leg.side && r.point === drawn && fold(r.playerName) === fold(leg.playerName));
  if (original) {
    Object.assign(leg, { id: original.id, selection: original.selection, rates: original.rates, periods: { l5: original.periods.l5, l10: original.periods.l10, l20: original.periods.l20, h2h: original.periods.h2h }, series: (original.series ?? []).slice(0, 20) });
  } else {
    const flags = hitFlags(leg.series ?? [], drawn, leg.side);
    leg.series = (leg.series ?? []).map((g, i) => ({ ...g, hit: flags[i] }));
    leg.periods = periodsFromSeries(leg.series, drawn, leg.side, leg.opponent);
    leg.selection = String(leg.selection ?? '').replace(String(leg.point), String(drawn));
  }
  leg.point = drawn;
  leg.current = null;
  leg.warning = null;
}

/**
 * Keep a pending ticket current until tip-off without ever moving what
 * is tracked: a leg is graded on the number it was drawn on, whatever
 * the book does after. While the book posts that number, the leg
 * follows its price. When the book moves the number, the leg keeps its
 * point, record, chart and posted price; the new number goes in
 * `current` with its own record, `moves` writes the move down, and the
 * card's warning says the ticket tracks the drawn number and, when the
 * new one has not landed every game, that it is not to be added unless
 * the drawn number was had. A sportsbook ticket's price is recomputed
 * from its legs; a PrizePicks lineup pays its fixed multiplier
 * regardless. Returns how many tickets changed.
 */
export function refreshLegs(record, rows, now = Date.now(), reports = {}) {
  let changed = 0;
  for (const bet of record?.bets ?? []) {
    if (bet.status !== 'pending' || bet.commenceMs <= now) continue;
    let betChanged = false;
    for (const leg of bet.legs) {
      if (leg.commenceMs <= now) continue;
      // Written before the tracked number was pinned: the leg followed the book's number; put it back.
      if (leg.moves?.length && leg.current === undefined) { restoreDrawnLine(leg, rows); betChanged = true; }
      // The injury report as of the last half hour: a leg whose player is
      // now listed out or doubtful says so on the card.
      const injury = injuryFor(reports[leg.sportKey], leg.athleteId);
      const before = leg.injury?.status ?? null;
      if ((injury?.status ?? null) !== before) {
        leg.injury = injury;
        leg.injuryWarning = injury?.level === 'out' ? `Listed ${injury.status.toLowerCase()}${injury.detail ? ` (${injury.detail})` : ''} on the injury report since the ticket posted.` : null;
        betChanged = true;
      }
      const atBook = (rows ?? [])
        .filter((r) => r.eventId === leg.eventId && r.statKey === leg.statKey && r.side === leg.side && fold(r.playerName) === fold(leg.playerName))
        .map((r) => ({ r, q: pickQuotes(r).find((x) => x.bookId === leg.bookId) }))
        .filter((x) => x.q);
      if (!atBook.length) continue; // the book pulled the line; the ticket stands as posted
      const pick = atBook.find((x) => x.r.point === leg.point) ?? atBook.sort((a, b) => Math.abs(a.r.point - leg.point) - Math.abs(b.r.point - leg.point))[0];
      const { r, q } = pick;
      if (r.point !== leg.point) {
        // The book moved the number: the drawn number, record, chart and posted price stand; the new number is noted, not tracked.
        const l20 = r.periods?.l20; const h2h = r.periods?.h2h;
        const still = l20?.rate === 1 && (!h2h?.games || h2h.rate === 1);
        const shown = leg.current?.point ?? leg.point;
        const last = leg.moves?.at(-1);
        if (r.point !== shown && !(last && last.from === shown && last.to === r.point)) (leg.moves ??= []).push({ at: now, from: shown, to: r.point });
        const current = { point: r.point, selection: r.selection, american: q.american, decimal: q.decimal ?? americanToDecimal(q.american), link: q.link ?? null, l20: { hits: l20?.hits ?? 0, games: l20?.games ?? 0 }, h2h: h2h?.games ? { hits: h2h.hits, games: h2h.games } : null, still, at: leg.current?.point === r.point ? leg.current.at : now };
        const same = (a, b) => JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 });
        if (leg.current && same(leg.current, current)) continue;
        leg.current = current;
        const book = pickBookName(leg.bookId);
        leg.warning = still
          ? `${book} moved the line to ${r.point}, which has landed every game too. The ticket tracks the ${leg.point} it was drawn on.`
          : `${book} moved the line to ${r.point}, which has landed ${current.l20.hits} of the last ${current.l20.games}${current.h2h && h2h.rate !== 1 ? ` and ${current.h2h.hits} of ${current.h2h.games} against them` : ''}. Not used for tracking: the ticket stays on the ${leg.point}. Do not add the ${r.point} to your slip unless you got the ${leg.point}.`;
        betChanged = true;
        continue;
      }
      if (leg.current) {
        // The book posts the drawn number again: back to following its price, the note cleared.
        (leg.moves ??= []).push({ at: now, from: leg.current.point, to: r.point });
        leg.current = null;
        leg.warning = null;
        betChanged = true;
      }
      const priceMoved = q.american !== leg.american;
      if (!priceMoved && !betChanged) continue;
      leg.american = q.american;
      leg.decimal = q.decimal ?? americanToDecimal(q.american);
      leg.link = q.link ?? leg.link;
      betChanged = true;
    }
    if (!betChanged) continue;
    if (!bet.shape) {
      const decimal = bet.legs.reduce((d, l) => d * l.decimal, 1);
      bet.decimal = Math.round(decimal * 10000) / 10000;
      bet.american = toAmerican(decimal);
    }
    bet.updatedAt = now;
    changed++;
  }
  return changed;
}

/**
 * Draw today's bets from the Trends rows. The groups that qualify are
 * researched in rank order (up to PICK_MAX_RESEARCHED), the ones that
 * pass become the day's bets (buildBets), and the day is final once any
 * bet posts. A day with nothing to post is checked again every
 * RETRY_MINUTES until its games start, since the rows fill in over the
 * morning. A day stored by an older build is drawn again.
 */
export async function runTrendPicksDaily(env, ctx, now = Date.now(), { deps = {}, enabled = TREND_ENABLED_SPORTS, style = PICK_STYLE } = {}) {
  const classic = style !== 'floor';
  const dateKey = etParts(now).date;
  const raw = await env.POTD_KV.get(key(dateKey));
  const stored = raw ? JSON.parse(raw) : null;
  let existing = stored?.version === RECORD_VERSION ? stored : null;
  // Drawn under older rules and nothing has tipped off: drawn again, as if not posted.
  if (existing?.final && (existing.rules ?? 1) < PICK_RULES && (existing.bets ?? []).every((b) => b.status === 'pending' && b.commenceMs > now)) {
    existing = { ...existing, final: false, bets: [], checkedAt: 0, redrawnFrom: existing.rules ?? 1 };
  }
  let loaded = null;
  const loadRows = async () => {
    if (loaded) return loaded;
    const rows = [];
    for (const sportKey of enabled) {
      const stored = deps.rowsFor ? await deps.rowsFor(sportKey) : await getTrends(env, sportKey).then((t) => attachSeries(t?.rows, t?.logs));
      rows.push(...(stored ?? []));
    }
    loaded = rows;
    return rows;
  };
  if (existing?.final) {
    // The edge ticket (see PICK_EDGE_ROOM) is looked for beside tickets already up: they may have posted before its
    // look opened. Hourly, PICK_EDGE_TRIES looks a day, until it posts; a player on a ticket is not put on another.
    // The floor ticket (see PICK_STYLE) beside tickets an earlier build's rules put up: one a day, looked for hourly.
    if (!classic && (existing.bets ?? []).filter((b) => b.tier === 'floor').length < FLOOR_MAX_BETS && (existing.floor?.tries ?? 0) < FLOOR_TRIES && now - (existing.floor?.at ?? 0) >= RETRY_MINUTES * 60e3) {
      const rows = await loadRows();
      if (wideLookOpen(rows, dateKey, now)) {
        const research = new Map();
        const taken = new Set((existing.bets ?? []).flatMap((b) => b.legs.map((l) => fold(l.playerName))));
        const skip = new Set(existing.floor?.skip ?? []);
        const have = (existing.bets ?? []).filter((b) => b.tier === 'floor').length;
        const look = await floorLook(rows, dateKey, now, env, ctx, { deps, taken, skip, research, want: FLOOR_MAX_BETS - have });
        existing = { ...existing, floor: { ...look.summary, tries: (existing.floor?.tries ?? 0) + 1, skip: [...new Set([...skip, ...look.summary.passed.map((x) => fold(x.player))])] }, floorPool: mergePool(existing.floorPool, look.pool) };
        for (const bet of look.bets) existing.bets = [...(existing.bets ?? []), betRecord(bet, existing.bets?.length ?? 0, dateKey, research, now, rows)];
        await env.POTD_KV.put(key(dateKey), JSON.stringify(existing), { expirationTtl: KV_TTL_SECONDS });
        if (look.bets.length) return { skipped: false, dateKey, posted: look.bets.length, floor: true };
      }
    }
    if (classic && !(existing.bets ?? []).some((b) => b.tier === 'edge') && (existing.edge?.tries ?? 0) < PICK_EDGE_TRIES && now - (existing.edge?.at ?? 0) >= RETRY_MINUTES * 60e3) {
      const rows = await loadRows();
      if (wideLookOpen(rows, dateKey, now)) {
        const research = new Map();
        const taken = new Set((existing.bets ?? []).flatMap((b) => b.legs.map((l) => fold(l.playerName))));
        const look = await edgeLook(rows, dateKey, now, env, ctx, { deps, taken, research });
        existing = { ...existing, edge: { ...look.summary, tries: (existing.edge?.tries ?? 0) + 1 } };
        if (look.bet) existing.bets = [...(existing.bets ?? []), betRecord(look.bet, existing.bets?.length ?? 0, dateKey, research, now, rows)];
        await env.POTD_KV.put(key(dateKey), JSON.stringify(existing), { expirationTtl: KV_TTL_SECONDS });
        if (look.bet) return { skipped: false, dateKey, posted: 1, edge: true };
      }
    }
    // Posted: the tickets stand. The board under them is read again each hour, so a flag that appears after the draw takes its line off.
    if (now - (existing.showcaseAt ?? existing.checkedAt ?? 0) >= RETRY_MINUTES * 60e3) {
      const { board, skipped } = await vettedBoard(await loadRows(), now, env, ctx, { enabled, deps });
      existing = { ...existing, showcase: board, boardSkipped: skipped, showcaseAt: now };
      await env.POTD_KV.put(key(dateKey), JSON.stringify(existing), { expirationTtl: KV_TTL_SECONDS });
    }
    // Each leg follows its book's number until tip-off.
    if ((existing.bets ?? []).some((b) => b.status === 'pending' && b.commenceMs > now)) {
      const reports = Object.fromEntries(await Promise.all(enabled.map(async (k) => [k, deps.injuriesReport ? await deps.injuriesReport(k) : await loadInjuries(env, k).catch(() => ({ players: {} }))])));
      const refreshed = refreshLegs(existing, await loadRows(), now, reports);
      if (refreshed) await env.POTD_KV.put(key(dateKey), JSON.stringify({ ...existing, refreshedAt: now }), { expirationTtl: KV_TTL_SECONDS });
      return { skipped: true, reason: 'posted', dateKey, refreshed };
    }
    return { skipped: true, reason: 'posted', dateKey };
  }
  if (existing && now - (existing.checkedAt ?? 0) < RETRY_MINUTES * 60e3) return { skipped: true, reason: 'checked recently', dateKey };

  const rows = await loadRows();
  const groups = classic ? qualifyingRows(rows, dateKey, now) : qualifyingRows(rows, dateKey, now, { floor: true });
  // Nothing left to draw from and an earlier look found something: the day's games have started. The record keeps
  // what that look found (how many lines qualified, who was researched and why nothing posted), where a late empty
  // look used to write over it and leave a day that read "considered 0".
  if (!groups.length && existing && (existing.considered ?? 0) > 0) {
    await env.POTD_KV.put(key(dateKey), JSON.stringify({ ...existing, checkedAt: now, closedAt: existing.closedAt ?? now }), { expirationTtl: KV_TTL_SECONDS });
    return { skipped: true, reason: 'nothing left to draw', dateKey };
  }
  // Only a line some listed book prices inside LEG_RANGE can sit on a
  // ticket, so a line priced -1100 everywhere is not worth a research
  // call: the day's calls go to the lines that could post.
  const usable = classic ? groups.filter((g) => g.lines.some((l) => l.quotes.some((q) => inRange(q.american, LEG_RANGE)))) : [];
  // The research is the player's (minutes, health, role, blowout,
  // matchup), so it runs once per player and every one of his
  // qualifying lines rides on it: his points line at one book and his
  // points-and-rebounds line at another are both there for the ticket
  // builder, which never puts the same player on a ticket twice.
  const research = new Map();
  const byPlayer = new Map();
  const passed = [];
  // The day's research calls, PICK_MAX_RESEARCHED players in all, are shared by the perfect lines and the wider look.
  const vet = async (list) => {
    const ok = [];
    for (const g of list) {
      const who = fold(g.playerName);
      let r = byPlayer.get(who);
      if (!r) {
        if (byPlayer.size >= PICK_MAX_RESEARCHED) continue;
        r = await researchPick(g.best, env, ctx, { now, deps });
        byPlayer.set(who, r);
        if (r.verdict !== 'post') passed.push({ selection: g.best.selection, reasons: r.flags.filter((f) => f.startsWith('pass:')).map((f) => f.slice(6)) });
      }
      if (r.verdict === 'post') { research.set(g.key, r); ok.push(g); }
    }
    return ok;
  };
  let posted = await vet(usable);
  let built = buildBets(posted);
  // The edge ticket (see PICK_EDGE_ROOM), once the later look is open: its own ticket, from players on no other.
  const open = wideLookOpen(rows, dateKey, now);
  let edge = existing?.edge ?? null;
  let edgeBet = null;
  // The floor tickets (see PICK_STYLE): the day's tickets, looked for once the later look is open, FLOOR_TRIES looks at most.
  let floor = existing?.floor ?? null;
  let floorPool = existing?.floorPool ?? [];
  if (!classic && open && (floor?.tries ?? 0) < FLOOR_TRIES) {
    const skip = new Set(floor?.skip ?? []);
    const look = await floorLook(rows, dateKey, now, env, ctx, { deps, skip, byPlayer, research });
    if (look.bets.length) built = look.bets;
    for (const x of look.summary.passed) passed.push({ selection: x.selection, reasons: x.reasons });
    floor = { ...look.summary, tries: (floor?.tries ?? 0) + 1, skip: [...new Set([...skip, ...look.summary.passed.map((x) => fold(x.player))])] };
    floorPool = mergePool(floorPool, look.pool);
  }
  if (classic && open && (edge?.tries ?? 0) < PICK_EDGE_TRIES) {
    const taken = new Set(built.flatMap((b) => b.legs.map((l) => fold(l.group.playerName))));
    const look = await edgeLook(rows, dateKey, now, env, ctx, { deps, taken, byPlayer, research });
    edgeBet = look.bet;
    edge = { ...look.summary, tries: (edge?.tries ?? 0) + 1 };
  }
  // No perfect ticket and no edge ticket: the wider look (see PICK_STRONG_RATE), once it is open. The perfect lines that
  // passed research stay in the pool, a player's strong numbers beside his perfect one, and it makes one ticket at most.
  const wide = classic && !built.length && !edgeBet && open;
  let strong = null;
  if (wide) {
    const strongGroups = qualifyingRows(rows, dateKey, now, { strong: true });
    strong = strongGroups.length;
    const keys = new Set(strongGroups.map((g) => g.key));
    posted = [...posted.filter((g) => !keys.has(g.key)), ...await vet(strongGroups)];
    built = buildBets(posted, { maxBets: PICK_STRONG_MAX_BETS });
  }
  const bets = [...built, ...(edgeBet ? [edgeBet] : [])].map((b, i) => betRecord(b, i, dateKey, research, now, rows));
  // A player who passed research but is on no ticket: the day's
  // bets were already full, or no listed book priced him in range.
  const betLegs = new Set(bets.flatMap((b) => b.legs.map((l) => fold(l.playerName))));
  const full = built.length >= (wide ? PICK_STRONG_MAX_BETS : PICK_MAX_BETS);
  const unused = [];
  for (const g of posted) {
    if (betLegs.has(fold(g.playerName)) || unused.some((u) => fold(u.player) === fold(g.playerName))) continue;
    unused.push({ player: g.playerName, selection: g.best.selection, reason: full ? (wide ? 'one ticket from the wider look' : 'two bets a day') : 'no ticket at a usable price' });
  }
  const checkedBoard = await vettedBoard(rows, now, env, ctx, { enabled, deps });
  const record = {
    version: RECORD_VERSION,
    rules: PICK_RULES,
    ...(existing?.redrawnFrom ? { redrawnFrom: existing.redrawnFrom } : {}),
    date: dateKey,
    generatedAt: existing?.generatedAt ?? now,
    checkedAt: now,
    final: bets.length > 0,
    considered: groups.length,
    usable: usable.length,
    // Whether the wider look ran on this check, and how many strong lines it had to work with.
    wide,
    strong,
    // The edge look: when it last ran, how many lines stood the test, how many had something behind them tonight, who passed research.
    ...(edge ? { edge } : {}),
    // The floor look: when it last ran, how many lines passed the test and the screen, who the research passed on; and the day's lines for the measure.
    ...(floor ? { floor } : {}),
    ...(floorPool.length ? { floorPool } : {}),
    bets,
    passed,
    unused,
    boardSkipped: checkedBoard.skipped,
    showcaseAt: now,
    showcase: checkedBoard.board,
  };
  await env.POTD_KV.put(key(dateKey), JSON.stringify(record), { expirationTtl: KV_TTL_SECONDS });
  return { skipped: false, dateKey, posted: bets.length, considered: groups.length, passed: passed.length };
}

/** The player's value for the leg's stat on the leg's game date, from the game log, or null when the log has no such game yet. */
/** The runner's box-score line for a leg (worker/src/boxscore.js): a number, 'dnp' for a no-show, or null when it has not written one. */
async function boxActualFor(pick, env) {
  if (!pick.gameDate || !pick.athleteId || !pick.statKey) return null;
  const raw = await env.POTD_KV.get(boxKey(pick.sportKey, pick.gameDate)).catch(() => null);
  if (!raw) return null;
  try {
    const entry = JSON.parse(raw)?.legs?.[boxLegKey(pick.athleteId, pick.statKey)];
    if (!entry) return null;
    if (entry.dnp) return 'dnp';
    return Number.isFinite(entry.value) ? entry.value : null;
  } catch { return null; }
}

/** The leg's actual: the box score first, then the game log (which leaves out the games a player sat); 'dnp' for a no-show the box confirms. */
async function actualFor(pick, env, ctx, deps = {}) {
  if (deps.actual) return deps.actual(pick);
  if (!pick.athleteId) return null;
  const box = await boxActualFor(pick, env);
  if (box != null) return box;
  let rows = [];
  const log = await gamelogFor(env, pick.sportKey, pick.team, pick.athleteId, ctx);
  if (pick.sportKey === 'basketball_nba') rows = basketballStatRows(log, pick.statKey, { allSeasons: false });
  else if (pick.sportKey === 'americanfootball_nfl') rows = nflStatRows(log, pick.statKey, { allSeasons: false });
  const row = rows.find((r) => r.date && etParts(r.date).date === pick.gameDate);
  return row ? row.value : null;
}

/** Settle a leg against the actual: push on the number for an integer line, else over or under the line. */
export function settle(pick, actual) {
  if (!Number.isFinite(actual)) return null;
  if (Number.isInteger(pick.point) && actual === pick.point) return 'push';
  const won = pick.side === 'over' ? actual >= overNeed(pick.point) : actual <= underNeed(pick.point);
  return won ? 'win' : 'loss';
}

/**
 * Settle a bet from its legs' results, the way a book does: any lost leg
 * loses the ticket; a pushed or voided leg drops out and the ticket pays
 * at the legs left; a ticket with no legs left is a push. Returns
 * { result, net } in units, or null while a leg is still unsettled.
 */
export function settleBet(bet) {
  const legs = bet.legs ?? [];
  if (legs.some((l) => l.result == null)) return null;
  const units = bet.units ?? 1;
  if (bet.shape && PRIZEPICKS_PLAYS[bet.shape]) {
    // PrizePicks: a DNP or a tie removes the projection and the lineup
    // drops a tier; three left pays the Flex table, two left pays as a
    // 2-pick Power Play, fewer is a refund.
    const live = legs.filter((l) => l.result === 'win' || l.result === 'loss');
    const wins = live.filter((l) => l.result === 'win').length;
    if (live.length < 2) return { result: legs.every((l) => l.result === 'void') ? 'void' : 'push', net: 0 };
    const multiplier = live.length === 3 ? (PRIZEPICKS_PLAYS.flex3.payouts[wins] ?? 0) : (wins === 2 ? PRIZEPICKS_PLAYS.power2.payouts[2] : 0);
    if (!multiplier) return { result: 'loss', net: -units };
    return { result: 'win', net: Math.round(units * (multiplier - 1) * 100) / 100 };
  }
  if (legs.some((l) => l.result === 'loss')) return { result: 'loss', net: -units };
  const live = legs.filter((l) => l.result === 'win');
  if (!live.length) return { result: legs.every((l) => l.result === 'void') ? 'void' : 'push', net: 0 };
  const decimal = live.reduce((d, l) => d * (l.decimal ?? americanToDecimal(l.american)), 1);
  return { result: 'win', net: Math.round(units * (decimal - 1) * 100) / 100 };
}

/** Grade pending bets from the last three days once their games are over; a player with no game in the log a day and a half on did not play, and his leg voids. */
export async function runTrendPicksGrading(env, ctx, now = Date.now(), { deps = {} } = {}) {
  let graded = 0;
  for (let i = 0; i < 3; i++) {
    const dateKey = etDatePlusDays(now, -i);
    const raw = await env.POTD_KV.get(key(dateKey));
    if (!raw) continue;
    const record = JSON.parse(raw);
    if (record.version !== RECORD_VERSION) continue;
    const { changed: betsChanged, graded: n } = await gradeBets(record.bets ?? [], env, ctx, now, deps);
    graded += n;
    // The measure's lines are graded with the tickets, and count for nothing but the measure.
    const { changed: poolChanged } = await gradeBets(record.floorPool ?? [], env, ctx, now, deps);
    const changed = betsChanged || poolChanged;
    if (changed) await env.POTD_KV.put(key(dateKey), JSON.stringify(record), { expirationTtl: KV_TTL_SECONDS });
  }
  return { graded };
}

/**
 * Grade a list of pending bets in place, leg by leg: three hours after
 * tip-off a leg is read off the box score (the runner's record) or the
 * game log, a confirmed no-show voids at once, a leg with no line a day
 * and a half on voids too. The ticket settles once every leg has.
 * Returns how many tickets settled and whether anything changed.
 */
export async function gradeBets(bets, env, ctx, now, deps = {}) {
  let changed = false;
  let graded = 0;
  for (const bet of bets ?? []) {
    if (bet.status !== 'pending') continue;
    for (const leg of bet.legs) {
      if (leg.result != null || now < leg.commenceMs + 3 * 3600e3) continue;
      const actual = await actualFor(leg, env, ctx, deps);
      if (actual === 'dnp') { leg.result = 'void'; leg.voidReason = 'did not play'; changed = true; continue; }
      if (actual === null) {
        if (now > leg.commenceMs + 36 * 3600e3) { leg.result = 'void'; leg.voidReason = 'no box score in 36 hours'; changed = true; }
        continue;
      }
      leg.actual = actual;
      leg.result = settle(leg, actual);
      changed = true;
    }
    const settled = settleBet(bet);
    if (!settled) continue;
    bet.result = settled.result;
    bet.net = settled.net;
    bet.status = settled.result === 'void' ? 'void' : 'graded';
    bet.settledAt = now;
    changed = true;
    graded++;
  }
  return { changed, graded };
}

/** Wins, losses, pushes, voids, net units, the units risked (every settled ticket that was not voided) and the return on them, over a list of bets. */
export function betRecordOf(bets) {
  const done = (bets ?? []).filter((b) => b.status === 'graded' || b.status === 'void');
  const count = (result) => done.filter((b) => b.result === result).length;
  const units = Math.round(done.reduce((u, b) => u + (b.net ?? 0), 0) * 100) / 100;
  // An unpriced ticket (a UFC method the feed does not quote) counts in the wins and losses, not in the units.
  const risked = done.filter((b) => b.result !== 'void' && Number.isFinite(b.net)).reduce((u, b) => u + (b.units ?? 1), 0);
  const roi = risked ? Math.round((units / risked) * 10000) / 10000 : null;
  return { wins: count('win'), losses: count('loss'), pushes: count('push'), voids: count('void'), units, risked, roi };
}

/**
 * The measure (see PICK_STYLE): over the days' pools, how often a floor line landed against what its price asked, in
 * all, by how deep the floor was, and for the lines that fit the profile against the rest.
 * {lines, hits, rate, priced, byDepth: {'1 to 1.25': {...}, ...}, fit, rest}; null with no line graded.
 */
export function floorMeasure(history) {
  const legs = (history ?? []).flatMap((d) => (d.floorPool ?? []).map((e) => e.legs?.[0])).filter((l) => l && (l.result === 'win' || l.result === 'loss'));
  if (!legs.length) return null;
  const sum = (list) => { const hits = list.filter((l) => l.result === 'win').length; const priced = list.reduce((s, l) => s + impliedOf(l.american), 0) / list.length; return { lines: list.length, hits, rate: Math.round((hits / list.length) * 1000) / 1000, priced: Math.round(priced * 1000) / 1000 }; };
  const depth = (l) => (l.floor?.z >= 1.5 ? '1.5 and deeper' : l.floor?.z >= 1.25 ? '1.25 to 1.5' : '1 to 1.25');
  const byDepth = {};
  for (const k of ['1 to 1.25', '1.25 to 1.5', '1.5 and deeper']) { const list = legs.filter((l) => depth(l) === k); if (list.length) byDepth[k] = sum(list); }
  // The profile against the rest (floorFit, read off what each line stood on, so the lines kept before it count too).
  const fits = legs.filter((l) => floorFit({ statKey: l.statKey, floor: l.floor, l20: l.l20 })); const rest = legs.filter((l) => !fits.includes(l));
  return { ...sum(legs), byDepth, ...(fits.length ? { fit: sum(fits) } : {}), ...(rest.length ? { rest: sum(rest) } : {}) };
}

/** Today's record and the last `days` days of bets, newest first, with the running record overall and per league. */
export async function getTrendPicks(env, now = Date.now(), { days = 60 } = {}) {
  const today = etParts(now).date;
  const history = [];
  for (let i = 0; i < days; i++) {
    const dateKey = etDatePlusDays(now, -i);
    const raw = await env.POTD_KV.get(key(dateKey));
    if (!raw) continue;
    const record = JSON.parse(raw);
    if (record.version === RECORD_VERSION) history.push(record);
  }
  const bets = history.flatMap((d) => d.bets ?? []);
  const bySport = {};
  for (const sportKey of TREND_ENABLED_SPORTS) bySport[sportKey] = betRecordOf(bets.filter((b) => b.sportKey === sportKey));
  // How each kind of ticket has done: the perfect test, current form, the wider look, the matchup edge and the high floor.
  const byTier = {};
  for (const tier of ['perfect', 'form', 'strong', 'edge', 'floor']) byTier[tier] = betRecordOf(bets.filter((b) => b.tier === tier));
  return {
    today: history.find((d) => d.date === today) ?? null,
    history,
    record: betRecordOf(bets),
    bySport,
    byTier,
    floorMeasure: floorMeasure(history),
    books: PICK_BOOKS,
  };
}
