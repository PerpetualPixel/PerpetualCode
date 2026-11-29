/**
 * The Live tab's board (2026-11-01 direction: "a live tab with an
 * indicator on what games it is probing, update times, and the props to
 * play; once a play is ready, the current lines to take and where the
 * player is"; 2026-11-02: "the last updated players' yardage and stats,
 * who to watch for players performing well and the projected output for
 * the game, then any slips ready below it, with links").
 *
 * For each game the runner is watching (scripts/live-watch.mjs) the
 * board pairs the last box-score read with the worker's last odds
 * snapshot (worker/src/live-probe.js) and gives:
 *   players  every skill player's line as of the last read;
 *   watch    who to watch: the projected final per stat from pace, game
 *            script and weather, and the best clearing line, if any;
 *   slips    from a fifth of the game in until a tenth is left, a
 *            three-to-five-leg play at every book that prices one,
 *            nearest +100, with where each player sits; rebuilt on every
 *            tick that has ladders (live:play:<game>), so the slip shown
 *            is the one the lines on the board make now.
 * A deterministic first cut: no model read yet, and the plays are
 * shown, not tracked.
 */
import { liveWatchKey, readWatchIndex, liveProbeKey, liveLatestKey, liveGameTeams } from './live-probe.js';
import { bookIdFor, SPORTSBOOKS, americanToDecimal } from '../../docs/engine.js';
import { fetchWeather } from './weather.js';
import { gameReads } from './live-game.js';
import { SOCCER_LIVE, LIVE_SPORT, isSoccer, LIVE_ON, liveDay } from './live-leagues.js';
import { espnAbbr } from '../../docs/team-logos.js';
import { BUILDER_GAME_LEGS } from '../../docs/live-builder.js';
import { PICKEM_POWER } from '../../docs/trends.js';

/** The box-score key each market settles on, per league. */
export const LIVE_STAT = {
  nfl: { player_pass_yds: 'passingYards', player_pass_yds_alternate: 'passingYards', player_rush_yds: 'rushingYards', player_rush_yds_alternate: 'rushingYards', player_reception_yds: 'receivingYards', player_reception_yds_alternate: 'receivingYards', player_receptions: 'receptions', player_receptions_alternate: 'receptions' },
  nba: { player_points: 'points', player_points_alternate: 'points', player_rebounds: 'rebounds', player_rebounds_alternate: 'rebounds', player_assists: 'assists', player_assists_alternate: 'assists' },
  // Shots on goal are the box's shotsTotal (the "SOG"-labelled column is shootout goals); points are goals + assists, which the box does not carry as one column.
  nhl: { player_shots_on_goal: 'shotsTotal', player_shots_on_goal_alternate: 'shotsTotal', player_total_saves: 'saves', player_total_saves_alternate: 'saves', player_points: 'points', player_points_alternate: 'points' },
};
/** Soccer leagues on the tab (worker/src/live-leagues.js's SOCCER_LIVE): the same clock, box and stats for each. */
export { isSoccer };
const SOCCER_STAT = { player_shots: 'totalShots', player_shots_alternate: 'totalShots', player_shots_on_target: 'shotsOnTarget', player_shots_on_target_alternate: 'shotsOnTarget' };
for (const id of Object.keys(SOCCER_LIVE)) LIVE_STAT[id] = SOCCER_STAT;
export const LIVE_LABEL = { passingYards: 'Pass Yds', rushingYards: 'Rush Yds', receivingYards: 'Rec Yds', receptions: 'Rec', points: 'Pts', rebounds: 'Reb', assists: 'Ast', shotsTotal: 'SOG', saves: 'Saves', goals: 'G', totalShots: 'Shots', shotsOnTarget: 'SOT', totalGoals: 'G', goalAssists: 'A' };
const WATCH_STATS = { nfl: ['passingYards', 'rushingYards', 'receivingYards', 'receptions'], nba: ['points', 'rebounds', 'assists'], nhl: ['shotsTotal', 'saves', 'points', 'goals', 'assists'] };
const GAME_MINUTES = { nfl: 60, nba: 48, nhl: 60 };
const PERIODS = { nfl: 4, nba: 4, nhl: 3 };
/** The lead that sets the script: a football or basketball blowout, a two-goal hockey or soccer lead (the side behind pushes, the side ahead sits back). */
const BLOWOUT_BY_LEAGUE = { nfl: 17, nba: 17, nhl: 2 };
for (const id of Object.keys(SOCCER_LIVE)) { WATCH_STATS[id] = ['totalShots', 'shotsOnTarget', 'totalGoals', 'goalAssists', 'saves']; GAME_MINUTES[id] = 90; PERIODS[id] = 2; BLOWOUT_BY_LEAGUE[id] = 2; }
/** The sports where goals come one at a time and the score sets the script the same way. */
const goalSport = (league) => league === 'nhl' || isSoccer(league);

/** A box value by stat, with hockey points as goals + assists when the box has no points column. */
export function boxValue(p, stat) {
  const v = p?.stats?.[stat] == null ? null : num(p.stats[stat]);
  if (v != null) return v;
  if (stat === 'points') { const g = num(p?.stats?.goals); const a = num(p?.stats?.assists); return g != null && a != null ? g + a : null; }
  return null;
}
/** The intermission a hockey tick sits in (1 or 2), or null. */
export const intermissionOf = (tick, league = 'nfl') => (league === 'nhl' && tick?.state === 'in' && /end of (1st|2nd)/i.test(String(tick.detail ?? '')) ? (/1st/i.test(tick.detail) ? 1 : 2) : null);
export const LEG_PRICE = [-300, 150];
/**
 * A leg's price in the NBA and the NFL: no shorter than -300, no longer
 * than -130. (Hockey and soccer keep the wide range: their shot lines are
 * priced near even as a matter of course, and the review had none of them.)
 *
 * The long end was +150 for every league. The slips of 2026-11-15 to 11-18, reviewed
 * 2026-11-18 (89 settled, 27 won, 0.98 units down; 182 distinct legs):
 * the 14 legs priced longer than -130 hit 5 times (36%) where their
 * prices said 51%, and the 168 at -130 or shorter hit 70%, as priced. A
 * book that prices an over near even while the player's pace clears it is
 * not offering a gift; it knows something the pace does not (his minutes,
 * the matchup, a lead that sits him).
 */
export const LEG_PRICE_TIGHT = [-300, -130];
export const legPriceFor = (league) => (league === 'nba' || league === 'nfl' ? LEG_PRICE_TIGHT : LEG_PRICE);
export const PLAY_PRICE = [-160, 300]; // wide enough at the top for a book whose rungs are priced near even (FanDuel), where three legs land past +200; the score still pulls the play to PLAY_TARGET
export const PLAY_TARGET = 100;
const MARGIN = 1.25;
/**
 * The cushion an NBA rebound or assist leg needs: more than a points leg,
 * and more again above 5.5.
 *
 * The same review: points legs hit 44 of 56 (79%, priced as 70%), while
 * rebounds hit 28 of 46 (61%, priced as 69%) and assists 24 of 37 (65%,
 * priced as 69%). The ones on a line above 5.5 hit 11 of 21 (52%, priced
 * as 70%), and of the 59 missed legs 34 missed by a tenth of the line or
 * less: one rebound, one assist. Scoring runs at the pace it has run at;
 * rebounds and assists come in ones, off minutes and a role that change
 * late, and a pace that says "six by the end" off four in three quarters
 * is not a number to lay -250 on. Slips with no rebound or assist leg
 * built in the third quarter went 18 of 51 (35%), up 7.32 units.
 */
export const COUNT_MARGIN = 1.45;
export const COUNT_MARGIN_HIGH = 1.6;
export const COUNT_HIGH_LINE = 5.5;
/**
 * The chance a receiver makes the catches a line still needs, at the rate
 * caught so far over the time left (a Poisson count).
 *
 * A catch comes whole, and the pace hides that: one catch after 64% of a
 * game is "on pace for 2", which read as 33% of cushion over a 1.5 line.
 * What the leg needs is one more catch in the last third from a player
 * who has made one all day, and that is about 42%.
 *
 * The NFL slips of 2026-11-22, reviewed 2026-11-23 (55 distinct legs, 56%
 * where their prices said 66%): reception legs hit 10 of 22 (45%, priced
 * as 66%), and the seven on a player with one catch hit once. Receiving
 * yards hit 13 of 23, and seven of the ten misses were players who needed
 * a few yards and did not catch another ball. Rushing yards (7 of 9) and
 * the NBA's legs (72%, priced as 69%) were fine. So a reception leg needs
 * RECEPTION_MIN_CHANCE of the catches still to come, and a receiving-yards
 * leg needs YARDS_MIN_CATCH_CHANCE of at least one more catch.
 *
 * Both bars were replaced on 2026-11-26 (the four changes further down):
 * a reception leg is no longer taken at all, and a yardage leg is judged
 * by yardsChance against its price. They are kept here with the review
 * they came from.
 */
export const RECEPTION_MIN_CHANCE = 0.85;
export const YARDS_MIN_CATCH_CHANCE = 0.8;
export function catchChance(catches, point, elapsed) {
  if (!(elapsed > 0) || elapsed >= 1) return 0;
  const need = Math.max(1, Math.floor(point) + 1 - catches);
  const rate = (catches * (1 - elapsed)) / elapsed;
  let below = 0; let term = Math.exp(-rate);
  for (let i = 0; i < need; i++) { below += term; term *= rate / (i + 1); }
  return Math.max(0, 1 - below);
}
/** The cushion a leg needs: the pace must clear the line by this multiple. */
export const marginFor = (stat, point, league = 'nfl') => (
  league === 'nba' && (stat === 'rebounds' || stat === 'assists') ? (point > COUNT_HIGH_LINE ? COUNT_MARGIN_HIGH : COUNT_MARGIN) : MARGIN
);

/**
 * The NFL's live slips, rebuilt (2026-11-26, the owner, of the four
 * changes put to him after the review of the same day: "do the four
 * changes for NFL live").
 *
 * The record: twelve games, two won, 4.89 units down (35 slips across the
 * books: 5 won, 17.42 down), while the NBA on the same build was up. The
 * 58 distinct legs hit 55% where their prices said 67%: receptions 10 of
 * 23, receiving yards 13 of 23, rushing yards 8 of 11. Every one was a
 * "one more" line, hung by the book just over where the player stood late
 * in the game (a 4.5 on four catches, a 59.5 on 58 yards), and the test
 * they passed could not fail them: full-game pace against the line reads
 * any number within about a seventh of the current one as cleared by a
 * quarter once 70% of the game is played. So the legs were the book's own
 * coin at the book's price, and three of them multiplied its cut.
 *
 * 1. Two legs, not three (NFL_SLIP_LEGS): the cut is multiplied twice.
 * 2. No reception-count legs: one catch, yes or no, at -130 to -300.
 * 3. A yardage leg is judged on what is left, against its price
 *    (yardsChance): the touches still to come at the rate so far, slowed
 *    by NFL_LATE, each worth what his have been worth, must make the
 *    yards he needs more often than the price implies.
 * 4. A slip takes a leg only at a book pricing it out of line with the
 *    others (NFL_MARKET_EDGE): the one edge there is on a line every book
 *    hangs is a book that hangs it cheaper.
 */
export const NFL_SLIP_LEGS = [2];
/**
 * How much of his game-long rate a player keeps for the rest of the game.
 * The reception legs of the record (a catch still needed, 23 of them) hit
 * 10 times; the game-long rate said 15, and half of it says 10. The fit
 * is flat from 0.4 to 0.6 on a sample this small, so the top of that.
 */
export const NFL_LATE = 0.6;
/**
 * How far below the middle of the other books a leg's implied chance must
 * sit for a slip to take it: four points, about a book's cut on one side
 * of a line like these, so the price is the others' fair number or better.
 */
export const NFL_MARKET_EDGE = 0.04;
/** The touches a yardage stat is gained on: catches, carries, completions. */
const NFL_TOUCHES = {
  receivingYards: (p) => boxValue(p, 'receptions'),
  rushingYards: (p) => (p?.stats?.rushingAttempts == null ? null : num(p.stats.rushingAttempts)),
  passingYards: (p) => { const m = String(p?.stats?.['completions/passingAttempts'] ?? '').match(/^(\d+)\s*\//); return m ? Number(m[1]) : null; },
};
export const nflTouches = (p, stat) => NFL_TOUCHES[stat]?.(p) ?? null;
const impliedOf = (american) => (american < 0 ? -american / (-american + 100) : 100 / (american + 100));
const median = (list) => { const v = [...list].sort((a, b) => a - b); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };

/**
 * The chance a player gains `need` more yards in what is left of the game.
 *
 * His touches so far, over the time left, slowed by NFL_LATE and turned by
 * `factor` (the game script, the weather), are how many more he can expect
 * (a Poisson count); each is worth what his have averaged, spread the way
 * a single catch or carry is (most short, a few long: an exponential). No
 * touches so far is no chance: there is no rate to read.
 */
export function yardsChance(touches, yards, need, elapsed, { factor = 1 } = {}) {
  if (!(need > 0)) return 1;
  if (!(touches > 0) || !(yards > 0) || !(elapsed > 0) || elapsed >= 1) return 0;
  const rate = touchesLeft(touches, elapsed, factor);
  const x = need / (yards / touches);
  // Over k more touches: the chance of exactly k, times the chance k of them add up to the yards (an Erlang tail). The sum runs
  // well past the expected count, so a busy player early in a game is not cut short.
  const last = Math.ceil(rate + 10 * Math.sqrt(rate) + 20);
  let count = Math.exp(-rate); let tail = 0; let term = Math.exp(-x); let total = 0;
  for (let k = 1; k <= last; k++) { count *= rate / k; tail += term; term *= x / k; total += count * Math.min(1, tail); }
  return Math.min(1, Math.max(0, total));
}
/**
 * The touches a player can expect in what is left: his so far over the time left, at NFL_LATE of the rate. In the first quarter
 * the rate is read as if a quarter had been played (EARLY_BLEND): three catches on the opening drive are not thirty by the end.
 */
const touchesLeft = (touches, elapsed, factor = 1) => ((touches * (1 - elapsed)) / Math.max(elapsed, EARLY_BLEND)) * NFL_LATE * factor;
/** What is expected of him by the end at that rate: where he is, plus the touches still to come at his average. */
const yardsExpected = (touches, yards, elapsed, factor = 1) => yards + touchesLeft(touches, elapsed, factor) * (yards / touches);
const BLOWOUT = 17;
export const livePlayKey = (espnEventId) => `live:play:${espnEventId}`;

/** How much of the game is played, 0 to 1, from the period and the clock still on it; the half reads 0.5. */
export function elapsedFraction(tick, league = 'nfl') {
  if (!tick || tick.state === 'pre') return 0;
  if (tick.state === 'post') return 1;
  if (isSoccer(league)) {
    // The soccer clock counts up: "67'" or "45'+3'" in stoppage; half-time reads 0.5; a half with no clock reads its middle.
    if (/^ht$|half/i.test(String(tick.detail ?? ''))) return 0.5;
    const m = String(tick.clock ?? '').match(/(\d+)'/);
    const p = Number(tick.period) || 1;
    if (!m) return p >= 2 ? 0.75 : 0.25;
    const minutes = Math.min(Number(m[1]), p >= 2 ? 90 : 45);
    return Math.min(1, Math.max(0.02, minutes / 90));
  }
  const periods = PERIODS[league] ?? 4;
  const perPeriod = (GAME_MINUTES[league] ?? 60) / periods;
  if (/half/i.test(String(tick.detail ?? ''))) return 0.5;
  const p = Number(tick.period) || 1;
  return Math.min(1, Math.max(0.02, ((p - 1) * perPeriod + (perPeriod - minutesLeft(tick, perPeriod))) / (GAME_MINUTES[league] ?? 60)));
}
/** Minutes left in the period: "7:30", a sub-minute clock ("31.1" or ":31"), or none at the end of a period; otherwise the whole period. */
function minutesLeft(tick, perPeriod) {
  const c = String(tick.clock ?? '').trim();
  const m = c.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  if (m) return Math.min(perPeriod, Number(m[1]) + Number(m[2]) / 60);
  if (/^:?\d+(?:\.\d+)?$/.test(c)) return Math.min(perPeriod, Number(c.replace(':', '')) / 60);
  if (/^end of/i.test(String(tick.detail ?? ''))) return 0;
  return perPeriod;
}
export const isHalftime = (tick, league = 'nfl') => Boolean(tick) && tick.state === 'in' && (/^ht$|half/i.test(String(tick.detail ?? '')) || (!isSoccer(league) && Number(tick.period) === (PERIODS[league] ?? 4) / 2 && /^0:00/.test(String(tick.clock ?? ''))));

const num = (v) => { const n = Number(String(v ?? '').split('/')[0].replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const toAmerican = (decimal) => (decimal >= 2 ? Math.round((decimal - 1) * 100) : Math.round(-100 / (decimal - 1)));
const inRange = (x, [lo, hi]) => x >= lo && x <= hi;

/**
 * Blowout risk (2026-11-05: "every Knicks slip died on the 30-point
 * blowout, which sat the starters; flag blowout potential on the Live
 * tab and do not make live bets for those games"). The lead against the
 * time left: a comeback needs points in proportion to the square root
 * of the minutes left, so the level is the margin over that reach; at
 * BLOWOUT_LEVEL and a floor on the margin the starters may sit and the
 * pace no longer holds. Null before the game and once it is over.
 */
export const BLOWOUT_LEVEL = 1.25;
const BLOWOUT_SHAPE = { nba: { base: 6, k: 1.6, floor: 12 }, nfl: { base: 8, k: 2, floor: 14 }, nhl: { base: 1.2, k: 0.4, floor: 3 }, soccer: { base: 1, k: 0.25, floor: 2 } };
export function blowoutRisk(tick, league = 'nfl') {
  if (!tick || tick.state !== 'in') return null;
  const teams = Object.entries(tick.score ?? {});
  if (teams.length !== 2) return null;
  const lead = (Number(teams[0][1]) || 0) - (Number(teams[1][1]) || 0);
  const margin = Math.abs(lead);
  if (!margin) return null;
  const shape = BLOWOUT_SHAPE[isSoccer(league) ? 'soccer' : league] ?? BLOWOUT_SHAPE.nfl;
  const total = isSoccer(league) ? 90 : GAME_MINUTES[league] ?? 60;
  const minutesLeft = Math.max(0, total * (1 - elapsedFraction(tick, league)));
  const level = Math.round((margin / (shape.base + shape.k * Math.sqrt(minutesLeft))) * 100) / 100;
  return { leader: lead > 0 ? teams[0][0] : teams[1][0], trailer: lead > 0 ? teams[1][0] : teams[0][0], margin, minutesLeft: Math.round(minutesLeft), level, blowout: margin >= shape.floor && level >= BLOWOUT_LEVEL };
}

/** The game script from the score: who is up big, who is down big. */
export function gameScript(tick, league = 'nfl') {
  const teams = Object.entries(tick?.score ?? {});
  if (teams.length !== 2) return { leader: null, trailer: null, margin: 0 };
  const lead = teams[0][1] - teams[1][1];
  if (Math.abs(lead) < (BLOWOUT_BY_LEAGUE[league] ?? BLOWOUT)) return { leader: null, trailer: null, margin: Math.abs(lead) };
  return { leader: lead > 0 ? teams[0][0] : teams[1][0], trailer: lead > 0 ? teams[1][0] : teams[0][0], margin: Math.abs(lead) };
}

/**
 * Rough weather fades the passing game: wind of 15 mph or more (the top of a range, "10 to 20 mph" is 20), a
 * coin-flip chance of rain, or a forecast that says snow, sleet, freezing rain or thunder. Never under a roof that
 * can close: it is closed in weather like that.
 *
 * (2026-11-29, the owner: "I'm sure that NFL lives are taking into account of weather". The rule was here and the
 * Live tab showed its tag, but the tick that builds the slips was never handed the weather, so no slip was ever
 * built with it. It is now: liveWeather below, read by worker/src/live-probe.js.)
 */
const windOf = (w) => Math.max(0, ...(String(w?.windSpeed ?? '').match(/\d+/g) ?? []).map(Number));
const WET_WORDS = /snow|sleet|freezing|blizzard|thunder|wintry|heavy rain/i;
export const roughWeather = (w) => Boolean(w) && w.roof !== 'retractable' && (windOf(w) >= 15 || (Number(w.precipChance) || 0) >= 50 || WET_WORDS.test(String(w.shortForecast ?? '')));
/**
 * The weather a play was built in, as its record keeps it and its post says it: {rough, text}, or null with no
 * forecast (a dome, another league). `text` is the forecast in a few words ("wind 15 to 25 mph, Light Snow, 28°F").
 */
export function weatherNote(w) {
  if (!w) return null;
  const rain = Number(w.precipChance);
  const parts = [w.windSpeed ? `wind ${w.windSpeed}` : null, Number.isFinite(rain) && rain >= 30 ? `${rain}% chance of rain` : null, w.shortForecast || null, Number.isFinite(Number(w.temperatureF)) && w.temperatureF != null ? `${w.temperatureF}°F` : null].filter(Boolean);
  return { rough: roughWeather(w), text: parts.join(', ') };
}
/**
 * The conditions an NFL game is being played in, for its plays: the forecast for the hour it is now (the hour of
 * kick-off before then), at the home team's stadium. Null for another league, a dome, or no forecast. The forecast
 * is the weather service's, free and kept an hour (worker/src/weather.js).
 */
export async function liveWeather(g, league, ctx, now = Date.now()) {
  if (league !== 'nfl' || !ctx) return null;
  const kickoff = Date.parse(g?.date);
  return fetchWeather({ sportKey: 'americanfootball_nfl', homeTeam: liveGameTeams(g?.name)[1] ?? null, commenceMs: Math.max(Number.isFinite(kickoff) ? kickoff : now, now) }, ctx).catch(() => null);
}

/**
 * A player's projected final for one stat: his pace to the whistle, then
 * the script. A side up big leans on the run (rushing up a sixth,
 * passing and catching down a fifth); a side down big throws (the
 * reverse); rough weather takes a sixth off passing and catching.
 */
/** Until this much of the game is in, a player's pace is blended with the book's number. */
export const EARLY_BLEND = 0.25;
export function projectStat(current, elapsed, stat, { team, script, weather, league = 'nfl', prior = null } = {}) {
  if (!Number.isFinite(current) || !elapsed) return null;
  let proj = current / elapsed;
  // Early on the pace is a few minutes of noise: it is weighed against a prior (the book's own number for the player) until a
  // quarter of the game is in, so a slip can build from the first minutes (2026-11-05: "they don't have to be by the quarter")
  // without a hot start reading as a hundred-point night.
  if (Number.isFinite(prior) && elapsed < EARLY_BLEND) { const w = elapsed / EARLY_BLEND; proj = w * proj + (1 - w) * prior; }
  if (goalSport(league)) {
    // Score effects: the side behind by two shoots more and its goalie faces less; the side ahead sits back and its goalie faces more.
    const shooting = /shots|points|goals|assists/i.test(stat);
    if (script?.trailer && team === script.trailer) proj *= shooting ? 1.1 : 0.9;
    if (script?.leader && team === script.leader) proj *= shooting ? 0.9 : 1.1;
    return Math.round(proj);
  }
  const passing = /passing|receiving|receptions/.test(stat);
  if (script?.leader && team === script.leader) proj *= passing ? 0.8 : 1.15;
  if (script?.trailer && team === script.trailer) proj *= passing ? 1.15 : 0.8;
  if (passing && roughWeather(weather)) proj *= 0.85;
  return Math.round(proj);
}

/** Every skill player's line as of the tick, for the table. */
export function playerLines(tick, league = 'nfl') {
  const stats = WATCH_STATS[league] ?? [];
  return (tick?.box ?? []).map((p) => {
    const line = { id: p.id, name: p.name, team: p.team };
    for (const s of stats) { const v = boxValue(p, s); if (v != null) line[s] = v; }
    if (league === 'nba') { const f = foulTrouble(p, tick, league); if (p.stats?.fouls != null) line.fouls = num(p.stats.fouls); if (f) line.foul = f; }
    if (league === 'nfl') {
      const ca = String(p.stats?.['completions/passingAttempts'] ?? ''); if (ca.includes('/')) line.passing = ca;
      if (p.stats?.rushingAttempts != null) line.carries = num(p.stats.rushingAttempts);
      if (p.stats?.receivingTargets != null) line.targets = num(p.stats.receivingTargets);
    }
    // The table sorts on this: in hockey a goalie's saves would drown every skater, so shots and points carry the weight.
    line.total = league === 'nhl' ? (line.shotsTotal ?? 0) + 2 * (line.points ?? 0) + (line.saves ?? 0) / 4
      : isSoccer(league) ? (line.totalShots ?? 0) + (line.shotsOnTarget ?? 0) + 3 * (line.totalGoals ?? 0) + 2 * (line.goalAssists ?? 0) + (line.saves ?? 0) / 3
      : stats.reduce((n, s) => n + (line[s] ?? 0), 0);
    return line;
  }).filter((l) => stats.some((s) => l[s] != null)).sort((a, b) => b.total - a.total);
}

/**
 * Foul trouble in the NBA (2026-11-12 direction: "for live plays, add
 * logic to not take players that have potential for foul trouble"). A
 * coach sits a player at two fouls in the first quarter, three before
 * the half, four in the third and five in the fourth, so a player at
 * the limit for the quarter is in trouble, and one with three or more
 * who is a single foul from it is close enough that his minutes are no
 * longer his own. Either keeps him off a live play, and says so on a
 * play he was already on. Returns {fouls, level: 'trouble' | 'watch',
 * text}, or null (other leagues, no foul count in the box, or clear).
 */
export const FOUL_LIMIT = [2, 3, 4, 5];
export function foulTrouble(p, tick, league = 'nba') {
  if (league !== 'nba') return null;
  const fouls = p?.stats?.fouls == null ? null : num(p.stats.fouls);
  if (fouls == null) return null;
  const period = Math.max(1, Number(tick?.period) || 1);
  // At the half the next quarter's limit is the one that matters.
  const quarter = Math.min(4, isHalftime(tick, league) ? Math.max(period, 3) : period);
  const limit = FOUL_LIMIT[quarter - 1];
  const when = ['the first quarter', 'the first half', 'the third quarter', 'the fourth quarter'][quarter - 1];
  if (fouls >= limit) return { fouls, level: 'trouble', text: `${fouls} fouls in ${when}: in foul trouble` };
  if (fouls >= 3 && fouls >= limit - 1) return { fouls, level: 'watch', text: `${fouls} fouls: one from foul trouble` };
  return null;
}

/**
 * Every Over on the board the box score says is reachable: the player's
 * current number, his projected final, and the margin by which it clears
 * the line. The script and the weather go through projectStat. An NBA
 * player in or near foul trouble is left out (foulTrouble).
 */
export function liveCandidates(payload, tick, league = 'nfl', { weather = null } = {}) {
  const stats = LIVE_STAT[league] ?? {};
  const box = new Map((tick?.box ?? []).map((p) => [String(p.name ?? '').toLowerCase(), p]));
  const elapsed = elapsedFraction(tick, league);
  if (!elapsed || elapsed >= 1) return [];
  const script = gameScript(tick, league);
  const nfl = league === 'nfl';
  // The NFL's market: every book's best price on each player, stat and number, whatever the price, to hold a leg's own price against.
  const market = new Map();
  const lineKey = (player, stat, point) => `${String(player ?? '').toLowerCase()}|${stat}|${point}`;
  if (nfl) for (const b of payload?.bookmakers ?? []) {
    const bookId = bookIdFor(b.key) ?? b.key;
    for (const m of b.markets ?? []) {
      const stat = stats[m.key]; if (!stat) continue;
      for (const o of m.outcomes ?? []) {
        if (o.name !== 'Over' || !Number.isFinite(o.point) || !Number.isFinite(o.price)) continue;
        const k = lineKey(o.description, stat, o.point);
        if (!market.has(k)) market.set(k, new Map());
        const at = market.get(k);
        if (!at.has(bookId) || o.price > at.get(bookId)) at.set(bookId, o.price);
      }
    }
  }
  const out = [];
  for (const b of payload?.bookmakers ?? []) {
    const bookId = bookIdFor(b.key) ?? b.key;
    for (const m of b.markets ?? []) {
      const stat = stats[m.key]; if (!stat) continue;
      for (const o of m.outcomes ?? []) {
        if (o.name !== 'Over' || !Number.isFinite(o.point) || !Number.isFinite(o.price)) continue;
        const p = box.get(String(o.description ?? '').toLowerCase()); if (!p) continue;
        const cur = boxValue(p, stat); if (cur == null) continue;
        if (cur >= o.point) continue; // already there; a book would not let it through anyway
        if (foulTrouble(p, tick, league)) continue; // his minutes are no longer his own
        if (!inRange(o.price, legPriceFor(league))) continue;
        if (script.leader && p.team === script.leader && /passing|receiving|receptions/.test(stat)) continue;
        if (script.trailer && p.team === script.trailer && stat === 'rushingYards') continue;
        if (stat === 'passingYards' && roughWeather(weather)) continue;
        const base = { bookId, book: SPORTSBOOKS[bookId]?.name ?? b.key, market: m.key, stat, label: LIVE_LABEL[stat] ?? stat, player: o.description, team: p.team ?? null, athleteId: p.id ?? null, point: o.point, price: o.price, decimal: americanToDecimal(o.price), current: cur, link: o.link ?? null };
        if (nfl) {
          // The NFL (the four changes above): no reception counts, and a yardage leg on what is left against its price.
          if (stat === 'receptions') continue;
          const touches = nflTouches(p, stat);
          if (!(touches > 0) || !(cur > 0)) continue;
          const passing = /passing|receiving/.test(stat);
          const factor = (script.leader && p.team === script.leader ? (passing ? 0.8 : 1.15) : script.trailer && p.team === script.trailer ? (passing ? 1.15 : 0.8) : 1) * (passing && roughWeather(weather) ? 0.85 : 1);
          const chance = yardsChance(touches, cur, o.point - cur, elapsed, { factor });
          const implied = impliedOf(o.price);
          if (!(chance > implied)) continue;
          const pace = Math.round(yardsExpected(touches, cur, elapsed, factor));
          // The other books on this same number: the middle of their implied chances against this one's.
          const others = [...(market.get(lineKey(o.description, stat, o.point)) ?? new Map())].filter(([id]) => id !== bookId).map(([, price]) => impliedOf(price));
          const marketEdge = others.length ? Math.round((median(others) - implied) * 1000) / 1000 : null;
          out.push({ ...base, pace, cushion: Math.round(((pace - o.point) / o.point) * 100) / 100, chance: Math.round(chance * 1000) / 1000, edge: Math.round((chance - implied) * 1000) / 1000, marketEdge, marketBooks: others.length });
          continue;
        }
        const proj = projectStat(cur, elapsed, stat, { team: p.team, script, weather, league, prior: o.point });
        if (proj < o.point * marginFor(stat, o.point, league)) continue;
        out.push({ ...base, pace: proj, cushion: Math.round(((proj - o.point) / o.point) * 100) / 100 });
      }
    }
  }
  return out.sort((x, y) => y.cushion - x.cushion || y.price - x.price);
}
/** The candidates a slip may be built from: all of them, but in the NFL only a leg priced out of line with the other books (NFL_MARKET_EDGE). */
export function slipCandidates(candidates, league = 'nfl', tick = null) {
  if (league === 'nfl') return (candidates ?? []).filter((c) => Number.isFinite(c.marketEdge) && c.marketEdge >= NFL_MARKET_EDGE - 1e-9);
  if (league === 'nba') return (candidates ?? []).filter((c) => nbaNeed(c) <= NBA_MAX_NEED && !((teamLead(tick, c.team) ?? 0) >= NBA_LEAD_SITS));
  return candidates ?? [];
}

/**
 * The NBA's live plays, rebuilt (2026-11-29, the owner, of a 14-30 night:
 * "it seems like it's taking almost a high risk approach instead of like a
 * bank roll building approach ... use your research and results feedback
 * to reevaluate when and how the live parlays are made. return more
 * winnable and profitable live parlays").
 *
 * The record: every play posted to the NBA channel from 11-25 to 11-28,
 * 128 three-leg slips, 43 won (34%, where their prices asked for 37%),
 * 10.1 units down, six plays a game, 81 units staked in one night. The
 * 341 distinct legs hit 70% where their prices said 72%: with no edge in
 * the legs, each leg added multiplied the book's cut (the same legs lost
 * 2% alone, 5% in pairs, 8% in threes). What told the legs apart:
 *
 *   When     Slips posted in the first quarter went 18 of 55, 7.3 units
 *            down, and from the second quarter on 24 of 68, under a unit
 *            down. They were built from 3% of the game on: a pace read off
 *            ninety seconds is one early basket.
 *   Reach    A leg needing five to nine more hit 50% from the second
 *            quarter on (24 legs, priced as 73%); one needing four or
 *            fewer hit 75% (137, priced as 71%).
 *   The lead A leg on a player whose team led by eleven or more hit 45%
 *            (22, priced as 71%): a side that far up rests him.
 *
 * From the second quarter on, legs within four of their number on a side
 * not up eleven hit 78% (121, priced as 71%), and as two-leg slips went 29
 * of 51. Four days is a small record, and these rules are drawn from it:
 * what they do next is the thing to watch.
 *
 * 1. Nothing before the second quarter (NBA_BUILD_FROM).
 * 2. Two legs, not three (SLIP_LEGS): the cut is multiplied twice.
 * 3. A leg within reach: he needs four or fewer more (NBA_MAX_NEED).
 * 4. No leg on a player whose team leads by eleven or more (NBA_LEAD_SITS).
 * 5. One play a game at a time, the same play at every book that has it,
 *    two a game at most and a fifth of the game apart (NBA_PLAYS_A_GAME,
 *    NBA_PLAY_GAP). A play once made stays to the end of the game: it is
 *    somebody's bet. The books' slips were six different bets a game, each
 *    replaced with another whenever a leg left the board.
 */
export const SLIP_LEGS = { nfl: [2], nba: [2] };
export const NBA_BUILD_FROM = 0.25;
export const NBA_MAX_NEED = 4;
export const NBA_LEAD_SITS = 11;
export const NBA_PLAYS_A_GAME = 2;
export const NBA_PLAY_GAP = 0.2;
/** What a two-leg NBA play is aimed at: about -110, two legs from the short, steady end of the range. Measured in decimal odds, where -110 and +100 are neighbours. */
export const NBA_PLAY_TARGET = 1.91;
/** How many more the player needs to clear the number: 3.5 on one is three more. */
export const nbaNeed = (c) => Math.ceil(Number(c.point) - (Number(c.current) || 0));
/** A team's lead on the scoreboard (negative when behind), or null when the score does not name it. */
export function teamLead(tick, team) {
  const score = tick?.score ?? {};
  const mine = Number(score[team]);
  const others = Object.entries(score).filter(([k]) => k !== team).map(([, v]) => Number(v));
  return Number.isFinite(mine) && others.length === 1 && Number.isFinite(others[0]) ? mine - others[0] : null;
}

/**
 * Who to watch: the players with the most projected output per stat,
 * each with where he is now, the projection, and his best clearing line
 * on the board (the highest number that clears, at its best price).
 */
export function whoToWatch(tick, candidates, league = 'nfl', { weather = null, limit = 8 } = {}) {
  const elapsed = elapsedFraction(tick, league);
  if (!elapsed || elapsed >= 1) return [];
  const script = gameScript(tick, league);
  const rows = [];
  for (const p of tick?.box ?? []) {
    for (const stat of WATCH_STATS[league] ?? []) {
      const cur = boxValue(p, stat); if (cur == null || cur <= 0) continue;
      const proj = projectStat(cur, elapsed, stat, { team: p.team, script, weather, league });
      const lines = candidates.filter((c) => c.player === p.name && c.stat === stat);
      const pick = (a, c) => (c.point > a.point || (c.point === a.point && c.price > a.price) ? c : a);
      const best = lines.length ? lines.reduce(pick) : null;
      // The best clearing line at each book, so a user who plays at one book sees that book's line and link.
      const perBook = [...new Set(lines.map((c) => c.bookId))].map((b) => lines.filter((c) => c.bookId === b).reduce(pick)).sort((a, c) => c.point - a.point || c.price - a.price).map((c) => ({ bookId: c.bookId, book: c.book, point: c.point, price: c.price, link: c.link }));
      const why = goalSport(league)
        ? (script.leader === p.team ? (stat === 'saves' ? 'up two: the lead sits back, the keeper sees more' : 'up two: the lead sits back') : script.trailer === p.team ? (stat === 'saves' ? 'down two: pressing, the keeper sees less' : 'down two: the side behind shoots more') : null)
        : script.leader === p.team ? (stat === 'rushingYards' ? 'up big: the run game carries the second half' : 'up big: the passing game sits') : script.trailer === p.team ? (stat === 'rushingYards' ? 'down big: the run game goes away' : 'down big: throwing to catch up') : null;
      rows.push({ player: p.name, team: p.team, athleteId: p.id ?? null, stat, label: LIVE_LABEL[stat] ?? stat, current: cur, projected: proj, why, line: best ? { bookId: best.bookId, book: best.book, point: best.point, price: best.price, link: best.link } : null, lines: perBook });
    }
  }
  // Yards first by projection; receptions and the like ride along with their player.
  const weight = (r) => (league === 'nhl' ? (r.stat === 'saves' ? r.projected : r.stat === 'shotsTotal' ? r.projected * 5 : r.projected * 8)
    : isSoccer(league) ? (r.stat === 'saves' ? r.projected : r.stat === 'totalShots' ? r.projected * 3 : r.stat === 'shotsOnTarget' ? r.projected * 5 : r.projected * 10)
    : r.stat === 'receptions' ? r.projected * 10 : r.stat === 'assists' || r.stat === 'rebounds' ? r.projected * 2.5 : r.projected);
  return rows.sort((a, b) => weight(b) - weight(a)).slice(0, limit);
}

/**
 * The play at one book: one line per player, three to five legs whose
 * combined price lands nearest PLAY_TARGET inside PLAY_PRICE. Each
 * player offers every number of his that clears; the search picks the
 * numbers that make the price, with a nod to cushion.
 */
export function buildLivePlay(candidates, { legs = [3, 4, 5], books = null, targetDecimal = null } = {}) {
  const byBook = new Map();
  for (const c of candidates) {
    if (books && !books.includes(c.bookId)) continue;
    if (!byBook.has(c.bookId)) byBook.set(c.bookId, new Map());
    const players = byBook.get(c.bookId);
    if (!players.has(c.player)) players.set(c.player, []);
    players.get(c.player).push(c);
  }
  let best = null;
  for (const [bookId, players] of byBook) {
    // The six players with the most cushion, each with five rungs: his three lowest clearing numbers (the cheap,
    // safe end that makes a +100 three-leg) and his two best-priced (the long end), so a deep ladder is not
    // read from the plus-money end alone, which no three legs can bring down to the target.
    const rungs = (opts) => { const low = [...opts].sort((x, y) => x.point - y.point).slice(0, 3); const high = [...opts].sort((x, y) => y.price - x.price).filter((o) => !low.includes(o)).slice(0, 2); return [...low, ...high]; };
    const list = [...players.values()].map(rungs).sort((x, y) => Math.max(...y.map((o) => o.cushion)) - Math.max(...x.map((o) => o.cushion))).slice(0, 6);
    for (const n of legs) {
      if (list.length < n) continue;
      const pick = (start, chosen) => {
        if (chosen.length === n) {
          const dec = chosen.reduce((d, l) => d * l.decimal, 1); const am = toAmerican(dec);
          if (!inRange(am, PLAY_PRICE)) return;
          // How far the price is from the target, less the cushion. With a decimal target the distance is in decimal odds (a hundredth a point).
          const score = (targetDecimal ? Math.abs(dec - targetDecimal) * 100 : Math.abs(am - PLAY_TARGET)) - chosen.reduce((s, l) => s + l.cushion, 0) * 10;
          if (!best || score < best.score) best = { bookId, book: chosen[0].book, legs: chosen, decimal: Math.round(dec * 10000) / 10000, american: am, score };
          return;
        }
        for (let i = start; i < list.length; i++) for (const o of list[i]) pick(i + 1, [...chosen, o]);
      };
      pick(0, []);
    }
  }
  return best;
}

/**
 * A play at every book that can make one, best first, with no single
 * point of failure: each later slip is built again without the best
 * slip's players when the book's ladders allow it, so one player's bad
 * half does not sink every slip. A player still on more than one slip
 * is counted on each leg (onSlips) so the card can say so.
 */
export function buildLiveSlips(candidates, { league = null } = {}) {
  // An NFL or NBA slip is two legs (SLIP_LEGS); every other league's is three to five.
  const legs = SLIP_LEGS[league] ?? undefined;
  const books = [...new Set(candidates.map((c) => c.bookId))];
  if (league === 'nba') {
    // The NBA: one play, the best any book makes, and the same play at every other book that has both its players
    // (the same number, else the book's nearest easier one; never a harder number than the play's).
    const best = buildLivePlay(candidates, { legs, targetDecimal: NBA_PLAY_TARGET });
    if (!best) return [];
    const out = [{ ...best, lead: true }];
    for (const bookId of books) {
      if (bookId === best.bookId) continue;
      const mine = best.legs.map((w) => {
        const at = candidates.filter((c) => c.bookId === bookId && c.player === w.player && c.stat === w.stat);
        return at.find((c) => c.point === w.point) ?? at.filter((c) => c.point < w.point).sort((x, y) => y.point - x.point)[0] ?? null;
      });
      if (mine.some((l) => !l)) continue;
      const dec = mine.reduce((d, l) => d * l.decimal, 1); const am = toAmerican(dec);
      if (!inRange(am, PLAY_PRICE)) continue;
      out.push({ bookId, book: mine[0].book, legs: mine, decimal: Math.round(dec * 10000) / 10000, american: am, score: best.score, lead: false });
    }
    return out.map((s) => ({ ...s, legs: s.legs.map((l) => ({ ...l, onSlips: 1 })), shared: [] }));
  }
  const slips = books.map((b) => buildLivePlay(candidates, { books: [b], legs })).filter(Boolean).sort((x, y) => x.score - y.score);
  if (!slips.length) return [];
  const core = new Set(slips[0].legs.map((l) => l.player));
  const out = [slips[0]];
  for (const s of slips.slice(1)) {
    const shares = s.legs.some((l) => core.has(l.player));
    const alt = shares ? buildLivePlay(candidates.filter((c) => !core.has(c.player)), { books: [s.bookId], legs }) : null;
    out.push(alt ? { ...alt, diversified: true } : s);
  }
  const counts = new Map();
  for (const s of out) for (const l of s.legs) counts.set(l.player, (counts.get(l.player) ?? 0) + 1);
  return out.map((s) => ({ ...s, legs: s.legs.map((l) => ({ ...l, onSlips: counts.get(l.player) ?? 1 })), shared: s.legs.filter((l) => (counts.get(l.player) ?? 1) > 1).map((l) => l.player) }));
}

/** The stored plays' legs with the players' current numbers brought up to the tick. */
function refreshSlips(slips, tick, league = 'nfl') {
  const box = new Map((tick?.box ?? []).map((p) => [String(p.name ?? '').toLowerCase(), p]));
  return (slips ?? []).map((s) => ({ ...s, legs: s.legs.map((l) => {
    const p = box.get(String(l.player).toLowerCase()); const cur = p ? num(p.stats?.[l.stat]) : null;
    if (cur == null) return l;
    const cleared = cur >= l.point;
    // A player who has picked up fouls since the play was posted: said on the leg, unless it is already home.
    const foul = cleared ? null : foulTrouble(p, tick, league);
    return { ...l, current: cur, cleared, foul };
  }) }));
}

const legKey = (l) => `${l.bookId}|${String(l.player).toLowerCase()}|${l.stat}|${l.point}`;

/**
 * The plays carried from one build to the next (2026-11-12 direction: "a
 * timer on how long ago they were posted ... show the change from 8 to
 * 10"). A play that still stands keeps its legs, the time it was posted
 * and each leg's number at that time; only its prices and paces follow
 * the board. It stands while every leg has either cleared or is still a
 * line the pace clears with margin, and no player on it is in foul
 * trouble. A play that no longer stands is replaced by the new build,
 * posted now; a leg the two share keeps its own first stamp.
 *
 *   prev        the stored slips
 *   next        the slips just built from the board
 *   candidates  the board's reachable lines (liveCandidates)
 */
export function carrySlips(prev, next, candidates, tick, { now = Date.now(), league = 'nfl' } = {}) {
  const box = new Map((tick?.box ?? []).map((p) => [String(p.name ?? '').toLowerCase(), p]));
  const board = new Map((candidates ?? []).map((c) => [legKey(c), c]));
  const prevByBook = new Map((prev ?? []).map((s) => [s.bookId, s]));
  const stands = (slip) => slip.legs.every((l) => {
    const p = box.get(String(l.player).toLowerCase());
    const cur = p ? boxValue(p, l.stat) : null;
    if (cur != null && cur >= l.point) return true;
    if (p && foulTrouble(p, tick, league)) return false;
    return board.has(legKey(l));
  });
  const keep = (slip) => {
    const legs = slip.legs.map((l) => {
      const c = board.get(legKey(l));
      const stamped = { ...l, postedAt: l.postedAt ?? slip.postedAt ?? now, postedCurrent: l.postedCurrent ?? l.current, postedPrice: l.postedPrice ?? l.price };
      return c ? { ...stamped, price: c.price, decimal: c.decimal, pace: c.pace, cushion: c.cushion, current: c.current, link: c.link ?? l.link ?? null } : stamped;
    });
    const dec = legs.reduce((d, l) => d * l.decimal, 1);
    return { ...slip, legs, decimal: Math.round(dec * 10000) / 10000, american: toAmerican(dec), postedAt: slip.postedAt ?? now, postedAmerican: slip.postedAmerican ?? slip.american };
  };
  const fresh = (slip, old) => {
    const stamps = new Map((old?.legs ?? []).map((l) => [legKey(l), l]));
    return { ...slip, postedAt: now, postedAmerican: slip.american, replaced: old ? true : undefined, legs: slip.legs.map((l) => { const o = stamps.get(legKey(l)); return { ...l, postedAt: o?.postedAt ?? now, postedCurrent: o?.postedCurrent ?? l.current, postedPrice: o?.postedPrice ?? l.price }; }) };
  };
  const out = (next ?? []).map((s) => { const old = prevByBook.get(s.bookId); return old && stands(old) ? keep(old) : fresh(s, old); });
  // A book with no new build this tick keeps the play it has while that play stands.
  const built = new Set(out.map((s) => s.bookId));
  for (const old of prev ?? []) if (!built.has(old.bookId) && stands(old)) out.push(keep(old));
  return out;
}

/**
 * A player on a stat is taken once a game (2026-11-26, the owner, of a
 * second card posted at the half with Amon-Ra St. Brown over 124.5
 * receiving yards an hour after the first had him over 119.5: "there
 * should be some type of logic to not retake a player for more yards if
 * it's already posted for previous yards earlier in the game ... I
 * wouldn't repost the same card for the same amount of unit for more
 * yardage after you caught the line at an earlier state for less yards").
 *
 * A book moves a player's number up as he gains, so a slip that no longer
 * stands used to be rebuilt on the same player at the next number: the
 * same call again, at a worse number, for the same unit. Now every
 * player-and-stat a game's slips have carried is remembered with the
 * game's plays (`taken`), and a new slip is built only from the legs on
 * players not yet taken on that stat. The same player on another stat is
 * a different bet and is not held back.
 */
export const takenKey = (l) => `${String(l?.player ?? '').toLowerCase()}|${l?.stat ?? ''}`;
/** The player-and-stats a game's plays have taken: what the record remembers, and every leg of the slips it holds. Each with the lowest number taken and when. */
export function takenLegs(stored) {
  const out = new Map();
  const add = (l, at) => {
    if (!l?.player || !l.stat) return;
    const k = takenKey(l); const had = out.get(k);
    if (!had) out.set(k, { player: l.player, stat: l.stat, point: l.point ?? null, at: at ?? null });
    else if (Number.isFinite(l.point) && (!Number.isFinite(had.point) || l.point < had.point)) out.set(k, { ...had, point: l.point });
  };
  for (const t of stored?.taken ?? []) add(t, t.at);
  for (const s of stored?.slips ?? []) for (const l of s.legs ?? []) add(l, l.postedAt ?? s.postedAt);
  return out;
}

/** Slips build once this much of the game is played (a quarter and a bit, enough pace to project from) and stop this far in (books pull ladders late). */
export const BUILD_FROM = 0.03;
export const BUILD_UNTIL = 0.9;


/**
 * The plays for a game: built from the ladders on every tick while the
 * game is in play between BUILD_FROM and BUILD_UNTIL, and kept under
 * live:play. A play that still stands is carried, with the time it was
 * posted and each leg's number then (carrySlips); one that does not is
 * replaced. A tick with no ladders (a book pulling props at a timeout,
 * a feed miss) leaves the last build standing, as does any tick outside
 * the window. Null when nothing has been built.
 */
export async function ensureLivePlays(env, game, payload, tick, { league = 'nfl', now = Date.now(), weather = null } = {}) {
  const key = livePlayKey(game.id);
  const raw = await env.POTD_KV.get(key).catch(() => null);
  const stored = raw ? JSON.parse(raw) : null;
  const elapsed = elapsedFraction(tick, league);
  if (!tick || tick.state !== 'in' || elapsed < (league === 'nba' ? NBA_BUILD_FROM : BUILD_FROM) || elapsed > BUILD_UNTIL || !payload) return stored;
  if (blowoutRisk(tick, league)?.blowout) return stored; // no live bets on a blowout: the starters may sit (the board withholds what stands)
  const candidates = liveCandidates(payload, tick, league, { weather });
  if (league === 'nba') return ensureNbaPlays(env, game, stored, candidates, tick, { now, elapsed });
  // A slip is built from the legs it may take (in the NFL, the ones priced out of line with the other books); one already posted
  // stands while its legs are still reachable, whatever the other books have done to the price since.
  // And only from players not already taken on that stat in this game (takenLegs): no second call on the same player for more.
  const taken = takenLegs(stored);
  const open = candidates.filter((c) => !taken.has(takenKey(c)));
  const built = buildLiveSlips(slipCandidates(open, league), { league });
  let slips = carrySlips(stored?.slips, built, candidates, tick, { now, league });
  if (!slips.length) {
    // Nothing built and nothing carried: the last build stands. Unless the weather has turned on it: a slip from before, with a
    // quarterback's passing yards on it, comes down in the wind or the rain, whether or not there is another to put in its place.
    const passes = (s) => (s.legs ?? []).some((l) => l.stat === 'passingYards');
    if (!(roughWeather(weather) && (stored?.slips ?? []).some(passes))) return stored;
    slips = stored.slips.filter((s) => !passes(s));
  }
  const record = {
    espnEventId: game.id, name: game.name, builtAt: now, firstBuiltAt: stored?.firstBuiltAt ?? now, builds: (stored?.builds ?? 0) + 1,
    score: tick.score ?? null, detail: tick.detail ?? null, period: tick.period ?? null, clock: tick.clock ?? null, elapsed, slips,
    // Everything taken so far in the game, the slips just kept or built included: a slip that is replaced later leaves its players here.
    taken: [...takenLegs({ taken: [...taken.values()], slips }).values()],
    // The weather this build was made in (the NFL, outdoors): what is posted of it says so when it is rough.
    ...(weather ? { weather: weatherNote(weather) } : {}),
  };
  await env.POTD_KV.put(key, JSON.stringify(record), { expirationTtl: 3 * 86400 }).catch(() => {});
  return record;
}

/**
 * Whether a game could take a play on this look: in play, inside the build window, not a blowout, and for the NBA
 * with a play still to make (fewer than NBA_PLAYS_A_GAME, and the last one NBA_PLAY_GAP of the game ago). The fast
 * lane (worker/src/live-probe.js runLiveFast) spends a read of the odds only on a game that could.
 */
export function wantsBuild(league, stored, tick) {
  const elapsed = elapsedFraction(tick, league);
  if (!tick || tick.state !== 'in' || elapsed < (league === 'nba' ? NBA_BUILD_FROM : BUILD_FROM) || elapsed > BUILD_UNTIL) return false;
  if (blowoutRisk(tick, league)?.blowout) return false;
  if (league !== 'nba') return true;
  const made = new Set((stored?.slips ?? []).map((s) => s.playId ?? `${s.bookId}:${s.postedAt}`)).size;
  const since = Number.isFinite(stored?.lastPlayElapsed) ? elapsed - stored.lastPlayElapsed : Infinity;
  return made < NBA_PLAYS_A_GAME && (made === 0 || since >= NBA_PLAY_GAP - 1e-9);
}

/**
 * The NBA's plays for a game (the five rules above slipCandidates' NBA note). Every play made stays in the record to
 * the end of the game, each book's version of it with its prices and paces following the board while the line is
 * still up. A new play is made when the game has had fewer than NBA_PLAYS_A_GAME and the last was made at least
 * NBA_PLAY_GAP of the game ago, from players not yet taken on that stat, and is stamped with the moment (`playId`),
 * its best book's version marked `lead`: that one is the play the channel is sent.
 */
async function ensureNbaPlays(env, game, stored, candidates, tick, { now, elapsed }) {
  const board = new Map((candidates ?? []).map((c) => [legKey(c), c]));
  const kept = (stored?.slips ?? []).map((slip) => {
    const legs = slip.legs.map((l) => {
      const c = board.get(legKey(l));
      const stamped = { ...l, postedAt: l.postedAt ?? slip.postedAt ?? now, postedCurrent: l.postedCurrent ?? l.current, postedPrice: l.postedPrice ?? l.price };
      return c ? { ...stamped, price: c.price, decimal: c.decimal, pace: c.pace, cushion: c.cushion, current: c.current, link: c.link ?? l.link ?? null } : stamped;
    });
    const dec = legs.reduce((d, l) => d * (Number(l.decimal) || 1), 1);
    return { ...slip, legs, decimal: Math.round(dec * 10000) / 10000, american: toAmerican(dec), postedAt: slip.postedAt ?? now, postedAmerican: slip.postedAmerican ?? slip.american };
  });
  // The plays so far: one per stamp. A game's slips from before this rule (a slip a book, each with its own stamp) count one each, so no more are added to them.
  const made = new Set(kept.map((s) => s.playId ?? `${s.bookId}:${s.postedAt}`)).size;
  const since = Number.isFinite(stored?.lastPlayElapsed) ? elapsed - stored.lastPlayElapsed : Infinity;
  const taken = takenLegs(stored);
  let fresh = [];
  if (made < NBA_PLAYS_A_GAME && (made === 0 || since >= NBA_PLAY_GAP - 1e-9)) {
    const open = candidates.filter((c) => !taken.has(takenKey(c)));
    fresh = buildLiveSlips(slipCandidates(open, 'nba', tick), { league: 'nba' }).map((s) => ({
      ...s, playId: String(now), postedAt: now, postedAmerican: s.american,
      legs: s.legs.map((l) => ({ ...l, postedAt: now, postedCurrent: l.current, postedPrice: l.price })),
    }));
  }
  const slips = [...kept, ...fresh];
  if (!slips.length) return stored;
  const record = {
    espnEventId: game.id, name: game.name, builtAt: now, firstBuiltAt: stored?.firstBuiltAt ?? now, builds: (stored?.builds ?? 0) + 1,
    score: tick.score ?? null, detail: tick.detail ?? null, period: tick.period ?? null, clock: tick.clock ?? null, elapsed, slips,
    lastPlayElapsed: fresh.length ? elapsed : stored?.lastPlayElapsed ?? null,
    taken: [...takenLegs({ taken: [...taken.values()], slips }).values()],
  };
  await env.POTD_KV.put(livePlayKey(game.id), JSON.stringify(record), { expirationTtl: 3 * 86400 }).catch(() => {});
  return record;
}

/**
 * One watched game against its final box: {id, name, league, date, state, score, detail, built, slips}, each slip
 * settled at one unit. The slips are the game's last build, or with `plays` (a list, even an empty one) the plays
 * that were posted for it, each as it was posted.
 */
async function recapGame(env, g, { plays = null } = {}) {
  const watch = JSON.parse((await env.POTD_KV.get(liveWatchKey(g.id)).catch(() => null)) ?? 'null');
  const play = JSON.parse((await env.POTD_KV.get(livePlayKey(g.id)).catch(() => null)) ?? 'null');
  const fin = watch?.ticks?.[watch.ticks.length - 1] ?? null;
  const box = new Map((fin?.box ?? []).map((p) => [String(p.name ?? '').toLowerCase(), p]));
  const source = plays ? [...plays].sort((a, b) => (a.postedAt ?? 0) - (b.postedAt ?? 0)) : (play?.slips ?? []);
  const slips = source.map((s) => {
    const legs = s.legs.map((l) => {
      const p = box.get(String(l.player).toLowerCase()); const final = p ? num(p.stats?.[l.stat]) : null;
      // Where the player stood and what the pace said when the slip was built, kept with the result: the next review can ask what cushion the misses had.
      return { player: l.player, team: l.team ?? null, stat: l.stat, label: l.label ?? l.stat, point: l.point, price: l.price, current: l.current ?? null, pace: l.pace ?? null, cushion: l.cushion ?? null, final, hit: final == null ? null : final >= l.point };
    });
    const result = legs.every((l) => l.hit === true) ? 'win' : legs.some((l) => l.hit === false) ? 'loss' : 'open';
    const decimal = Number(s.decimal) || americanToDecimal(s.american);
    return { bookId: s.bookId, book: s.book, american: s.american, decimal, diversified: Boolean(s.diversified), postedAt: plays ? s.postedAt ?? null : null, result, units: result === 'win' ? Math.round((decimal - 1) * 100) / 100 : result === 'loss' ? -1 : 0, legs };
  });
  return { id: g.id, name: g.name, league: g.league ?? null, date: g.date ?? null, state: fin?.state ?? null, score: fin?.score ?? null, detail: fin?.detail ?? null,
    built: play ? { at: play.builtAt, firstAt: play.firstBuiltAt ?? null, builds: play.builds ?? null, period: play.period ?? null, clock: play.clock ?? null, elapsed: play.elapsed ?? null, score: play.score ?? null } : null, slips };
}

/**
 * Last night's slips, graded (2026-11-05: "look over all the lives you
 * called out last night ... how the performance was if I tailed all of
 * the live plays for 1U"). For every game in the watch index: the last
 * stored build under live:play (the slips rebuild on every tick, so this
 * is the final call, not the first) against the final box score in the
 * watch log, each leg hit or missed and each slip settled at one unit.
 * A leg whose player is missing from the box stays open.
 */
export async function getLiveRecap(env, now = Date.now()) {
  const { games } = await readWatchIndex(env);
  const out = [];
  for (const g of games) out.push(await recapGame(env, g));
  const settled = out.flatMap((g) => g.slips).filter((s) => s.result !== 'open');
  return { at: now, games: out, totals: { slips: settled.length, wins: settled.filter((s) => s.result === 'win').length, units: Math.round(settled.reduce((a, s) => a + s.units, 0) * 100) / 100 } };
}

/**
 * The live slips' results, kept (2026-11-23: the Results tab shows them by
 * week, month and year, and a game's slips are only stored for three days
 * and its place in the watch index for about sixty games). Each finished
 * game is written once into its month's ledger with every book's slip as
 * it settled: {id, name, league, date, slips: [{bookId, book, american,
 * result, units, legs: [{player, label, point}]}]}. A game with no slip is
 * kept too, bare, so it is not looked at again.
 */
export const liveResultsKey = (month) => `live:results:${month}`;
export const LIVE_RESULTS_INDEX = 'live:results:index';
const LEDGER_TTL = 3 * 365 * 86400;
const monthOf = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t - 5 * 3600e3).toISOString().slice(0, 7) : null; };

/**
 * Write the finished games not yet in the ledger. A game is taken once its
 * last read says final, or twelve hours after it started whatever its last
 * read says (a game the watcher lost). Returns how many were written.
 * A few KV reads when there is nothing new: the watch index and the
 * month's ledger.
 *
 * What is kept for a game is every play that was POSTED for it (2026-11-29,
 * the owner: "just ensure the website and the discord have the same
 * plays"). `posted(league)` answers the plays a league's channel was sent
 * (worker/src/discord-nba.js postedPlays), or null for a league with no
 * channel. Until now the record kept the last build of each game's slips,
 * and a slip is replaced mid-game exactly when one of its legs falls
 * behind: what was kept was the survivors (the NBA read 40-58 and 22 units
 * up over a week in which the plays actually posted lost). A league with
 * no channel keeps the last build, as before; an entry says which it holds
 * (`basis`).
 */
export async function archiveLiveResults(env, now = Date.now(), { posted = null } = {}) {
  const { games } = await readWatchIndex(env);
  const due = (games ?? []).filter((g) => g?.id && Number.isFinite(Date.parse(g.date)) && Date.parse(g.date) < now - 2 * 3600e3);
  const months = new Map(); let written = 0; const touched = new Set();
  const ledger = async (m) => { if (!months.has(m)) months.set(m, JSON.parse((await env.POTD_KV.get(liveResultsKey(m)).catch(() => null)) ?? 'null') ?? { month: m, games: [] }); return months.get(m); };
  // Each league's posted plays, read once a run and grouped by game; null for a league with no channel.
  const byLeague = new Map();
  const postsOf = async (g) => {
    if (!posted) return null;
    const lg = g.league ?? 'nfl';
    if (!byLeague.has(lg)) {
      const list = await Promise.resolve(posted(lg)).catch(() => null);
      const map = list ? new Map() : null;
      for (const p of list ?? []) { const k = String(p.gameId); if (!map.has(k)) map.set(k, []); map.get(k).push(p); }
      byLeague.set(lg, map);
    }
    const map = byLeague.get(lg);
    return map ? (map.get(String(g.id)) ?? []) : null;
  };
  for (const g of due) {
    const m = monthOf(g.date); if (!m) continue;
    const book = await ledger(m);
    const at = book.games.findIndex((x) => String(x.id) === String(g.id));
    const plays = await postsOf(g);
    // Kept already. A slip kept while a leg's player was still missing from the box is looked at again for a day and a half, in case the box filled in.
    const reopen = at >= 0 && book.games[at].slips.some((s) => s.result === 'open') && Date.parse(g.date) > now - 36 * 3600e3;
    // Kept as its last build while its posted plays are still on file: written again from those, once.
    const rebase = at >= 0 && book.games[at].basis !== 'posted' && Boolean(plays?.length);
    if (at >= 0 && !reopen && !rebase) continue;
    const r = await recapGame(env, g, { plays });
    if (r.state !== 'post' && Date.parse(g.date) > now - 12 * 3600e3) continue;
    const entry = { id: r.id, name: r.name, league: r.league, date: r.date, ...(plays ? { basis: 'posted' } : {}), slips: r.slips.map((s) => ({ bookId: s.bookId, book: s.book, american: s.american, result: s.result, units: s.units, ...(s.postedAt ? { postedAt: s.postedAt } : {}), legs: s.legs.map((l) => ({ player: l.player, label: l.label, point: l.point, hit: l.hit })) })) };
    if (at >= 0) {
      const same = JSON.stringify(entry.slips.map((s) => s.result)) === JSON.stringify(book.games[at].slips.map((s) => s.result));
      // A game re-read with nothing new to say is left; one being put on its posted plays is written whatever they say.
      if (!rebase && (!entry.slips.length || same)) continue;
      book.games[at] = entry;
    }
    else book.games.push(entry);
    written++; touched.add(m);
  }
  // The multi-game parlays a channel was sent (worker/src/live-cross.js) belong to no watched game: each settled one is kept as
  // an entry of its own, under its own id, so the site's record has every play the channel had.
  if (posted) for (const lg of LIVE_ON) {
    const list = await Promise.resolve(posted(lg)).catch(() => null);
    for (const p of list ?? []) {
      if (!p.cross || !['graded', 'void'].includes(p.status) || !Number.isFinite(p.postedAt)) continue;
      const date = new Date(p.postedAt).toISOString();
      const m = monthOf(date); if (!m) continue;
      const book = await ledger(m);
      if (book.games.some((x) => String(x.id) === String(p.id))) continue;
      book.games.push({ id: p.id, name: p.game, league: lg, date, basis: 'posted', cross: true, slips: [{ bookId: p.bookId, book: p.book, american: p.american, result: p.result === 'void' ? 'open' : p.result, units: p.profit ?? 0, stake: Number(p.units) || 1, postedAt: p.postedAt, legs: p.legs.map((l) => ({ player: l.player, label: l.label, point: l.point, hit: l.hit ?? null })) }] });
      written++; touched.add(m);
    }
  }
  for (const m of touched) await env.POTD_KV.put(liveResultsKey(m), JSON.stringify({ ...months.get(m), at: now }), { expirationTtl: LEDGER_TTL });
  if (touched.size) {
    const index = JSON.parse((await env.POTD_KV.get(LIVE_RESULTS_INDEX).catch(() => null)) ?? 'null') ?? { months: [] };
    const all = [...new Set([...index.months, ...touched])].sort();
    if (all.length !== index.months.length) await env.POTD_KV.put(LIVE_RESULTS_INDEX, JSON.stringify({ months: all }), { expirationTtl: LEDGER_TTL });
  }
  return written;
}

/** The kept results, newest month first: {at, games}. Only games that had a slip are returned. */
export async function getLiveResults(env, now = Date.now(), { months = 36 } = {}) {
  const index = JSON.parse((await env.POTD_KV.get(LIVE_RESULTS_INDEX).catch(() => null)) ?? 'null') ?? { months: [] };
  const games = [];
  for (const m of [...index.months].sort().reverse().slice(0, months)) {
    const book = JSON.parse((await env.POTD_KV.get(liveResultsKey(m)).catch(() => null)) ?? 'null');
    for (const g of book?.games ?? []) if (g.slips?.length) games.push(g);
  }
  return { at: now, games };
}

/** The board: every watched game with its last reads, the books posting, the players, who to watch, and the slips. */
/** A watched game the board no longer shows: its last tick says final, or kick-off is six hours gone with nothing to say otherwise. */
export const liveGameOver = (g, tick, now) => tick ? tick.state === 'post' : now > Date.parse(g.date) + 6 * 3600e3;

/**
 * How playable a game is right now, for the order of the board (2026-11-05:
 * "playable lives at the very top in order of confidence"): the best slip's
 * mean cushion (how far the pace clears its numbers) against the best game
 * line's edge, as one score and as stars.
 */
export function playSummary(slips, reads) {
  const slipScore = Math.max(0, ...(slips ?? []).map((s) => (s.legs?.length ? s.legs.reduce((a, l) => a + (Number(l.cushion) || 0), 0) / s.legs.length : 0)));
  const readScore = Math.max(0, ...(reads ?? []).map((r) => Number(r.best?.edge) || 0)) * 2.5;
  const score = Math.min(1, Math.max(slipScore, readScore));
  const playable = (slips?.length ?? 0) > 0 || (reads?.length ?? 0) > 0;
  const stars = !playable ? 0 : score >= 0.5 ? 5 : score >= 0.35 ? 4 : score >= 0.22 ? 3 : score >= 0.12 ? 2 : 1;
  return { playable, score: Math.round(score * 100) / 100, stars, slips: slips?.length ?? 0, reads: reads?.length ?? 0 };
}

/**
 * Every book's version of a play (2026-11-29, the owner: "Show the best line but ensure you check and highlight all
 * other sportsbooks we offer, to include Hard Rock, PrizePicks etc. The user should be able to easily see the other
 * book links on the app and the Discord posting").
 *
 * A slip is built at one book, and until now only a book that built one of its own was offered beside it: an NFL slip,
 * which takes a leg only where a book is priced out of line, was offered at that one book. Here the play's legs are
 * looked for at every book the Live tab lists, in the game's last read of the odds:
 *
 *   - the same number on every leg: the book has the play, at its own price (the legs multiplied; a pick'em lineup
 *     pays its table);
 *   - a leg at a number near the play's (within NEAR_NUMBER of it, and one the player has not reached): the book has
 *     it with that leg marked `differs`, so the reader is told which number is the book's. A number further off is
 *     another bet, and is not offered as this one;
 *   - a leg it has no such line for: the book is `notUp`, with the players it lacks.
 *
 * Returns {books, notUp}. `books` is in the order to show them: the same numbers first, the best price leading;
 * then a near number; then a pick'em lineup, whose payout is not a price to rank against odds. Each is {bookId,
 * book, american, decimal, pickem, multiple, differs, legs: [{player, stat, label, point, price, link, differs}]}.
 * Nothing is read from the feed for this: the reads already ask every one of these books.
 *
 * A price that is not a price (2026-11-29): a book's line can sit in the feed after the book has moved it, and
 * the best price is the one place a stale number does harm, since it leads the card and a Discord post takes it
 * as its own. (What prompted this was Fanatics at +470 on a play shown at -118. That -118 turned out to be the
 * play's own price from forty minutes earlier, and the other books were by then at +350 and more, so Fanatics
 * may well have been right; the guard is kept because the harm is real when a book is not.) So a book's price
 * for a leg is not taken when:
 *   - its market was last updated more than STALE_MS before the read (the feed stamps each market); or
 *   - it is out of line with the other books by more than OUT_OF_LINE of implied chance, on that same number
 *     (the middle of the others' prices; a pick'em app's flat price is no part of it).
 * Such a book is `notUp` with `why: 'stale'`. The play's own book (`own`) is never judged this way: the slip was
 * built on its price, and the NFL builds a slip precisely where a book is out of line by a little.
 */
export const PLAY_BOOKS = ['draftkings', 'fanduel', 'caesars', 'betmgm', 'hardrock', 'fanatics', 'bet365', 'betrivers', 'espnbet', 'prizepicks'];
export const NEAR_NUMBER = 0.1;
export const STALE_MS = 20 * 60e3;
export const OUT_OF_LINE = 0.12;
export function slipBooks(payload, tick, league, legs, { own = null, sources = null } = {}) {
  const lower = (s) => String(s ?? '').toLowerCase();
  // A play across games (worker/src/live-cross.js): `sources` is each game's {payload, tick, league} by its id, and every leg
  // names its game (`gameId`). A leg is then looked for in its own game's odds and box score; one whose game has no source
  // leaves the play with no books.
  const srcOf = (l) => (sources ? sources.get(String(l?.gameId)) ?? null : { payload, tick, league });
  const gameOf = (l) => (sources ? String(l?.gameId) : '');
  const want = (legs ?? []).map((l) => ({ player: l.player, stat: l.stat, label: l.label ?? LIVE_LABEL[l.stat] ?? l.stat, point: Number(l.point), game: gameOf(l), src: srcOf(l), key: `${gameOf(l)}|${lower(l.player)}|${l.stat}` }));
  if (!want.length || want.some((w) => !Number.isFinite(w.point) || !w.stat || !w.src)) return { books: [], notUp: [] };
  const wanted = new Set(want.map((w) => w.key));
  const boxes = new Map();
  const boxOf = (w) => { if (!boxes.has(w.game)) boxes.set(w.game, new Map((w.src.tick?.box ?? []).map((p) => [lower(p.name), p]))); return boxes.get(w.game); };
  // book -> leg -> number -> the book's best price for it (a number can be in the main market and on the ladder).
  const have = new Map();
  const old = new Set();
  for (const [game, src] of new Map(want.map((w) => [w.game, w.src]))) {
    const stats = LIVE_STAT[src.league] ?? {};
    const readAt = Number(src.payload?.fullAt ?? src.payload?.at);
    for (const b of src.payload?.bookmakers ?? []) {
      const id = bookIdFor(b.key) ?? b.key;
      if (!PLAY_BOOKS.includes(id)) continue;
      for (const m of b.markets ?? []) {
        const stat = stats[m.key]; if (!stat) continue;
        // A market the feed last updated long before the read is not the book's price now.
        const updated = Date.parse(m.last_update);
        if (id !== own && Number.isFinite(updated) && Number.isFinite(readAt) && readAt - updated > STALE_MS) { old.add(id); continue; }
        for (const o of m.outcomes ?? []) {
          if (o.name !== 'Over' || !Number.isFinite(o.point) || !Number.isFinite(o.price)) continue;
          const key = `${game}|${lower(o.description)}|${stat}`;
          if (!wanted.has(key)) continue;
          if (!have.has(id)) have.set(id, new Map());
          const lines = have.get(id);
          if (!lines.has(key)) lines.set(key, new Map());
          const had = lines.get(key).get(o.point);
          if (!had || o.price > had.price) lines.get(key).set(o.point, { price: o.price, link: o.link ?? null });
        }
      }
    }
  }
  // The middle of the other books' implied chance for a leg at a number: what a price is out of line against.
  const others = (key, point, except) => {
    const xs = [];
    for (const [id, lines] of have) { if (id === except || id === 'prizepicks') continue; const q = lines.get(key)?.get(point); if (q) xs.push(impliedOf(q.price)); }
    return xs.length ? median(xs) : null;
  };
  const books = []; const notUp = [];
  for (const id of PLAY_BOOKS) {
    const lines = have.get(id);
    const name = SPORTSBOOKS[id]?.name ?? id;
    let suspect = false;
    const inLine = (w, leg) => {
      if (!leg || id === own || id === 'prizepicks') return leg;
      const mid = others(w.key, leg.point, id);
      if (mid != null && mid - impliedOf(leg.price) > OUT_OF_LINE) { suspect = true; return null; }
      return leg;
    };
    const picked = want.map((w) => inLine(w, (() => {
      const byPoint = lines?.get(w.key);
      if (!byPoint) return null;
      const exact = byPoint.get(w.point);
      if (exact) return { player: w.player, stat: w.stat, label: w.label, point: w.point, price: exact.price, link: exact.link, differs: false };
      const current = num(boxValue(boxOf(w).get(lower(w.player)), w.stat)) ?? 0;
      const near = [...byPoint.entries()].filter(([pt]) => pt > current && Math.abs(pt - w.point) <= Math.abs(w.point) * NEAR_NUMBER)
        .sort((a, c) => Math.abs(a[0] - w.point) - Math.abs(c[0] - w.point) || a[0] - c[0])[0];
      return near ? { player: w.player, stat: w.stat, label: w.label, point: near[0], price: near[1].price, link: near[1].link, differs: true } : null;
    })()));
    const pickem = id === 'prizepicks';
    const decimal = picked.every(Boolean) ? (pickem ? PICKEM_POWER[picked.length] ?? null : picked.reduce((d, l) => d * americanToDecimal(l.price), 1)) : null;
    if (!Number.isFinite(decimal) || decimal <= 1) { notUp.push({ bookId: id, book: name, missing: want.filter((w, i) => !picked[i]).map((w) => w.player), has: picked.filter(Boolean).length, ...(suspect || (old.has(id) && !picked.every(Boolean)) ? { why: 'stale' } : {}) }); continue; }
    books.push({ bookId: id, book: name, pickem, decimal: Math.round(decimal * 10000) / 10000, american: pickem ? null : toAmerican(decimal), multiple: pickem ? decimal : null, differs: picked.some((l) => l.differs), legs: picked });
  }
  const rank = (b) => (b.pickem ? 2 : b.differs ? 1 : 0);
  books.sort((a, c) => rank(a) - rank(c) || c.decimal - a.decimal);
  return { books, notUp };
}

/**
 * Every live line one book has up for a game, for the custom parlay
 * (docs/live-builder.js; 2026-11-26, the owner: "show all legs. Not just
 * good pacing legs"): each Over on a player in the box that he has not
 * already cleared, at any price, one row a player, stat and number at the
 * book's best price for it. A player with nothing in a stat yet stands at
 * zero. `candidates` are the legs that clear the slips' bar: a line among
 * them at this book is marked `pick`. The list is cut at BUILDER_GAME_LEGS,
 * the picks kept first and then the lines nearest their number.
 */
export function bookLegs(payload, tick, league, bookId, candidates = []) {
  if (!bookId) return [];
  const stats = LIVE_STAT[league] ?? {};
  const box = new Map((tick?.box ?? []).map((p) => [String(p.name ?? '').toLowerCase(), p]));
  const keyOf = (player, stat, point) => `${String(player ?? '').toLowerCase()}|${stat}|${point}`;
  const picks = new Set((candidates ?? []).filter((c) => c.bookId === bookId).map((c) => keyOf(c.player, c.stat, c.point)));
  const best = new Map();
  for (const b of payload?.bookmakers ?? []) {
    if ((bookIdFor(b.key) ?? b.key) !== bookId) continue;
    for (const m of b.markets ?? []) {
      const stat = stats[m.key]; if (!stat) continue;
      for (const o of m.outcomes ?? []) {
        if (o.name !== 'Over' || !Number.isFinite(o.point) || !Number.isFinite(o.price)) continue;
        const p = box.get(String(o.description ?? '').toLowerCase()); if (!p) continue;
        const current = boxValue(p, stat) ?? 0;
        if (current >= o.point) continue; // already there
        const key = keyOf(o.description, stat, o.point);
        const had = best.get(key);
        if (had && had.price >= o.price) continue;
        best.set(key, { bookId, book: SPORTSBOOKS[bookId]?.name ?? b.key, player: o.description, team: p.team ?? null, stat, label: LIVE_LABEL[stat] ?? stat, point: o.point, price: o.price, current, link: o.link ?? null, pick: picks.has(key), market: m.key });
      }
    }
  }
  const left = (l) => (l.point > 0 ? (l.point - l.current) / l.point : 1);
  return [...best.values()].sort((a, b) => Number(b.pick) - Number(a.pick) || left(a) - left(b) || a.price - b.price).slice(0, BUILDER_GAME_LEGS);
}

/**
 * The board. `legsBook` (a registry book id) adds each game's lines at that one book, for the Live tab's custom parlay
 * (bookLegs): read off the same stored board the slips are built from, so nothing more is read for them.
 */
export async function getLiveBoard(env, now = Date.now(), { ctx = null, legsBook = null } = {}) {
  const { games } = await readWatchIndex(env);
  const out = [];
  const today = liveDay(now);
  // The whole slate (2026-11-05: "I only see two games, should be way more"), today only (2026-11-06: "only show the games on
  // the current day"): the current Eastern day's games in the leagues on that are still to start or in play, a game in play
  // past midnight with them; up to forty.
  let seen = 0;
  for (const g of games) {
    if (seen >= 40) break;
    const league = g.league ?? 'nfl';
    if (!LIVE_ON.includes(league)) continue;
    const watch = JSON.parse((await env.POTD_KV.get(liveWatchKey(g.id)).catch(() => null)) ?? 'null');
    const tick = watch?.ticks?.at(-1) ?? null;
    const onToday = liveDay(Date.parse(g.date) || 0) === today;
    if (!onToday && tick?.state !== 'in') continue;
    if (!tick && liveGameOver(g, null, now)) continue; // listed, never read, long past its start
    // A game that has ended comes off the board (2026-11-23: "when the games are over, remove the game cards from the
    // live section. It just cluttered the section up"). Its slips and how they landed stay in the recap (getLiveRecap).
    if (tick?.state === 'post') continue;
    seen++;
    const probeId = await env.POTD_KV.get(`live:probe:for:${g.id}`).catch(() => null);
    const probe = probeId ? JSON.parse((await env.POTD_KV.get(liveProbeKey(probeId)).catch(() => null)) ?? 'null') : null;
    const payload = probeId ? JSON.parse((await env.POTD_KV.get(liveLatestKey(probeId)).catch(() => null)) ?? 'null') : null;
    const snap = probe?.snapshots?.at(-1) ?? null;
    const teams = liveGameTeams(g.name);
    // The hour it is now, not the hour of kick-off: the forecast drops the hours gone by, so a game an hour old read no weather at all.
    const weather = await liveWeather(g, league, ctx, now);
    const candidates = payload && tick ? liveCandidates(payload, tick, league, { weather }) : [];
    // Hockey: the game lines (moneyline, puck line, total) read against the score and the clock (worker/src/live-game.js).
    const homeName = probe?.home ?? teams[1] ?? null; const awayName = probe?.away ?? teams[0] ?? null;
    const game = goalSport(league) && payload && tick?.state === 'in'
      ? gameReads(payload, { home: homeName, away: awayName, homeAbbr: tick.home ?? espnAbbr(LIVE_SPORT[league], homeName), awayAbbr: tick.away ?? espnAbbr(LIVE_SPORT[league], awayName), score: tick.score ?? {}, elapsed: elapsedFraction(tick, league), sport: isSoccer(league) ? 'soccer' : 'nhl', minutes: GAME_MINUTES[league] ?? 60 })
      : [];
    // A read shows the slips the last tick built (worker/src/live-probe.js rebuilds them every tick); it does not rebuild them itself.
    const plays = tick ? await ensureLivePlays(env, g, null, tick, { league, now, weather }) : null;
    // A blowout withholds the game's plays: no slips and no game reads while the lead is past the time left.
    const blowout = blowoutRisk(tick, league);
    const withheld = Boolean(blowout?.blowout);
    // Each slip with every book's version of it (slipBooks), from this read of the odds: the card lists them under the best price.
    // Not a play with a leg already reached: no book has that line any more, and on the first night every book was listed as
    // "not up" under such a play, the one shown as its best among them. It is shown as it was posted.
    const slipList = plays && !withheld ? refreshSlips(plays.slips, tick, league).map((sl) => (tick?.state === 'in' && payload?.bookmakers && !sl.legs.some((l) => l.cleared) ? { ...sl, ...slipBooks(payload, tick, league, sl.legs, { own: sl.bookId }) } : sl)) : [];
    const reads = withheld ? [] : game;
    out.push({
      play: playSummary(slipList, reads),
      blowout,
      espnEventId: g.id, name: g.name, date: g.date, league,
      tick: tick ? { at: tick.at, state: tick.state, detail: tick.detail, period: tick.period, clock: tick.clock, score: tick.score } : null,
      elapsed: elapsedFraction(tick, league), halftime: isHalftime(tick, league), intermission: intermissionOf(tick, league), script: gameScript(tick, league),
      game: reads,
      weather: weather ? { ...weather, rough: roughWeather(weather) } : null,
      probe: snap ? { at: Math.max(snap.at ?? 0, payload?.at ?? 0), booksPosting: snap.booksPosting, books: snap.books.map((b) => ({ key: b.key, bookId: bookIdFor(b.key) ?? b.key, markets: b.markets.map((m) => ({ key: m.key, outcomes: m.outcomes, players: m.players })) })), snapshots: probe.snapshots.length } : null,
      players: playerLines(tick, league),
      watch: whoToWatch(tick, candidates, league, { weather }),
      candidates: candidates.slice(0, 12),
      // One book's lines for the custom parlay: every one it has up while the game is in play. In a blowout the slips are withheld,
      // so no line is marked as one of theirs.
      ...(legsBook ? { legs: tick?.state === 'in' ? bookLegs(payload, tick, league, legsBook, withheld ? [] : candidates) : [] } : {}),
      slips: plays && !withheld ? { builtAt: plays.builtAt, firstBuiltAt: plays.firstBuiltAt ?? plays.builtAt, builds: plays.builds ?? 1, score: plays.score, detail: plays.detail ?? null, period: plays.period ?? null, clock: plays.clock ?? null, list: slipList } : null,
    });
  }
  // The watchers' heartbeats (scripts/live-watch.mjs): when each league's runner last looked at the scoreboard.
  const watcher = {};
  for (const league of LIVE_ON) { const raw = await env.POTD_KV.get(`live:watch:beat:${league}`).catch(() => null); if (raw) { try { watcher[league] = JSON.parse(raw); } catch { /* a bad beat is no beat */ } } }
  return { at: now, day: today, leagues: LIVE_ON, watcher, ...(legsBook ? { legsBook } : {}), games: out };
}
