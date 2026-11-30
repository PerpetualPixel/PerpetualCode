/**
 * The matchup read (2026-11-30, the owner, of a site that sets a defence
 * against where a player scores: "Cooper Flagg ... gets most of his points
 * under the basket, and the opponent he's playing there, the number one
 * defense under the basket, so therefore Cooper Flagg might have a 20 out
 * of 20 line prop, but he's gonna have trouble in theory ... add this kind
 * of instance as a flag based off of research. This doesn't necessarily
 * have to be a red flag, but it can be an amber flag if the matchup is not
 * ideal for the player to hit their over ... also considered for pixel
 * pics ... mostly for NBA; however, this can still be considered for NFL's
 * matchups").
 *
 * Two reads, both from what a runner pulls from ESPN's free pages
 * (scripts/espn-bundle.mjs) and keeps in KV:
 *
 *   where he scores   NBA only. Every made basket of the season by where it
 *                     was taken (ESPN's play by play gives each shot its
 *                     spot on the floor): in the paint, the rest inside the
 *                     arc, from three, at the line. And for every team, the
 *                     points in the paint and the threes its opponents
 *                     make a game. A player who gets half his points from
 *                     the field in the paint, against one of the five teams
 *                     that allow the fewest there, has a tough matchup for
 *                     a points over.
 *
 *   against his kind  NBA and NFL. What a defence gives players of his
 *                     position in this stat, set against what those same
 *                     players usually get: "hold opposing guards to 86% of
 *                     their usual assists". From the game logs already on
 *                     file, so it costs nothing to keep.
 *
 * A tough matchup is amber on an over (`tone: 'warn'`), never a reason by
 * itself to stay off; on an under it is said as being in its favour. A
 * soft one is the mirror. Nothing is said in between: most games are
 * neither.
 *
 * Pure but for the two KV reads at the bottom.
 */
import { basketballStatRows } from './basketball-props.js';
import { nflStatRows } from './football-props.js';

export const zonesKey = (sportKey) => `espn:${sportKey}:zones`;
export const defenceKey = (sportKey) => `espn:${sportKey}:defence`;

export const MATCHUP = {
  /** A player's games on file before where he scores is read, and a team's before what it allows is ranked. */
  playerGames: 8,
  teamGames: 6,
  /** The share of his points from a zone that makes it "where he scores". */
  paintShare: 0.5,
  threeShare: 0.45,
  /** A defence is tough, or soft, when it is among this many at either end of the league. */
  ends: 5,
  /** Against his kind: the ratio that is worth a word, and the player games it must stand on. */
  tough: 0.92,
  soft: 1.08,
  sample: 12,
  /** The games of a season a player must have, and how much of the stat he must average, to count toward what a defence allows. */
  baseGames: 6,
};

/* ------------------------------------------------------------------ where a basket was taken */

const AT_RIM = /layup|dunk|tip shot|alley oop|finger roll|putback/i;
/** How far out from the basket the lane runs, in the play by play's feet. */
export const LANE_DEPTH = 14;

/** The zone of a shooting play from ESPN's play by play: 'paint', 'mid', 'three' or 'ft'; null for a play that is no shot. */
export function zoneOfShot(play) {
  if (!play?.shootingPlay) return null;
  const kind = String(play?.type?.text ?? '');
  if (/free throw/i.test(kind)) return 'ft';
  if (Number(play.pointsAttempted) === 3 || Number(play.scoreValue) === 3) return 'three';
  // The floor is fifty feet wide with the basket at 25, and a shot's depth is counted from the basket, not the baseline: the lane is
  // sixteen across and runs about fourteen feet out from the rim. (Drawn nineteen deep, the plays counted 56 paint points in a game
  // ESPN's own box score had at 50.)
  const x = Number(play?.coordinate?.x); const y = Number(play?.coordinate?.y);
  const placed = Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 50 && y >= -5 && y <= 94;
  if (placed) return Math.abs(x - 25) <= 8 && y <= LANE_DEPTH ? 'paint' : 'mid';
  return AT_RIM.test(kind) ? 'paint' : 'mid';
}

const madeOf = (v) => Number(String(v ?? '').split('-')[0]);
const statOf = (team, name) => (team?.statistics ?? []).find((s) => s?.name === name)?.displayValue ?? null;

/**
 * One finished game as the zones record takes it: {teams: {ABBR: {paint, threes, pts}}, players: {id: [paint, mid,
 * three, ft]}} (points, by where they were scored), or null when the summary has no play by play or not two teams.
 * A team's paint points are ESPN's own count where the box score has it, the plays' otherwise.
 */
export function gameZones(summary) {
  const box = summary?.boxscore?.teams ?? [];
  const plays = summary?.plays ?? [];
  if (box.length !== 2 || !plays.length) return null;
  const abbrOf = new Map(box.map((t) => [String(t?.team?.id), String(t?.team?.abbreviation ?? '').toUpperCase()]));
  if ([...abbrOf.values()].some((a) => !a)) return null;
  const players = {}; const fromPlays = new Map([...abbrOf.values()].map((a) => [a, { paint: 0, pts: 0 }]));
  const slot = { paint: 0, mid: 1, three: 2, ft: 3 };
  for (const p of plays) {
    if (!p?.scoringPlay) continue;
    const zone = zoneOfShot(p); const pts = Number(p.scoreValue);
    if (!zone || !(pts > 0)) continue;
    const abbr = abbrOf.get(String(p?.team?.id));
    if (abbr) { const t = fromPlays.get(abbr); t.pts += pts; if (zone === 'paint') t.paint += pts; }
    const id = p?.participants?.[0]?.athlete?.id;
    if (id == null) continue;
    (players[String(id)] ??= [0, 0, 0, 0])[slot[zone]] += pts;
  }
  const teams = {};
  for (const t of box) {
    const abbr = abbrOf.get(String(t?.team?.id));
    const paint = Number(statOf(t, 'pointsInPaint')); const threes = madeOf(statOf(t, 'threePointFieldGoalsMade-threePointFieldGoalsAttempted'));
    teams[abbr] = { paint: Number.isFinite(paint) && statOf(t, 'pointsInPaint') != null ? paint : fromPlays.get(abbr).paint, threes: Number.isFinite(threes) ? threes : 0, pts: fromPlays.get(abbr).pts };
  }
  return { teams, players };
}

/** An empty zones record for a season. */
export const emptyZones = (sportKey, season) => ({ v: 1, sportKey, season, builtAt: 0, through: null, seen: [], players: {}, allowed: {} });

/**
 * A game folded into the zones record (in place): each player's points by zone and his games, and for each team
 * what the other one scored against it: {players: {id: [games, paint, mid, three, ft]}, allowed: {ABBR: [games,
 * paint points, threes made, points]}}. A game already seen is left alone.
 */
export function addGame(record, eventId, game) {
  const id = String(eventId);
  if (!game || record.seen.includes(id)) return false;
  record.seen.push(id);
  for (const [pid, z] of Object.entries(game.players)) {
    const cur = (record.players[pid] ??= [0, 0, 0, 0, 0]);
    cur[0] += 1; for (let i = 0; i < 4; i++) cur[i + 1] += z[i];
  }
  const [a, b] = Object.keys(game.teams);
  for (const [mine, theirs] of [[a, b], [b, a]]) {
    const cur = (record.allowed[mine] ??= [0, 0, 0, 0]);
    const o = game.teams[theirs];
    cur[0] += 1; cur[1] += o.paint; cur[2] += o.threes; cur[3] += o.pts;
  }
  return true;
}

const round1 = (x) => Math.round(x * 10) / 10;
const pct = (x) => `${Math.round(x * 100)}%`;
/** "fewest", "2nd-fewest", "3rd-most". */
const nth = (n, word) => (n === 1 ? word : `${n}${n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}-${word}`);

/** What each team allows a game, ranked (1 allows the fewest): {ABBR: {games, paint, paintRank, threes, threesRank}}, and how many teams are ranked. */
export function zoneRanks(record) {
  const teams = Object.entries(record?.allowed ?? {}).filter(([, v]) => v[0] >= MATCHUP.teamGames).map(([abbr, v]) => ({ abbr, games: v[0], paint: v[1] / v[0], threes: v[2] / v[0] }));
  const out = {};
  for (const key of ['paint', 'threes']) [...teams].sort((x, y) => x[key] - y[key]).forEach((t, i) => { (out[t.abbr] ??= { games: t.games })[key] = round1(t[key]); out[t.abbr][`${key}Rank`] = i + 1; });
  return { teams: out, count: teams.length };
}

/**
 * Where a player's points come from this season: {games, points, paint, mid, three, ft}, or null with too few
 * games. The three zones are shares of his points from the field (where he scores his baskets: free throws are
 * won all over the floor, so they are left out of it); `ft` is the line's share of all his points.
 */
export function scoringMix(record, athleteId) {
  const v = record?.players?.[String(athleteId)];
  if (!v || v[0] < MATCHUP.playerGames) return null;
  const field = v[1] + v[2] + v[3]; const points = field + v[4];
  if (!(field > 0)) return null;
  return { games: v[0], points: round1(points / v[0]), paint: v[1] / field, mid: v[2] / field, three: v[3] / field, ft: v[4] / points };
}

const POINTS_STATS = ['points', 'pra', 'pr', 'pa'];

/**
 * The flags from where a player scores, for an NBA points line or a threes line: [{key, tone, title, text}].
 * `zones` is the zones record. Nothing unless the defence is at one end of the league in the zone the player
 * lives in (for a threes line: in threes allowed, whoever he is).
 */
export function zoneFlags(row, zones) {
  if (row?.sportKey !== 'basketball_nba' || !zones) return [];
  const over = row.side !== 'under';
  const opp = String(row.opponent ?? '').toUpperCase();
  const { teams, count } = zoneRanks(zones);
  const d = teams[opp];
  if (!d || count < 20) return [];
  const mix = scoringMix(zones, row.athleteId);
  const name = row.playerName ?? 'This player';
  const flags = [];
  const say = (key, tough, title, text) => flags.push({ key: `matchup:${key}`, tone: tough === over ? 'warn' : 'info', title, text: `${text} ${tough === over ? (over ? 'Weigh it before the over.' : 'That is against an under.') : (over ? 'That is in the over\'s favour.' : 'That is in the under\'s favour.')}` });
  const end = (rank) => (rank <= MATCHUP.ends ? 'tough' : rank > count - MATCHUP.ends ? 'soft' : null);
  if (POINTS_STATS.includes(row.statKey) && mix && mix.paint >= MATCHUP.paintShare) {
    const e = end(d.paintRank);
    if (e) say('paint', e === 'tough', e === 'tough' ? 'Tough matchup at the basket' : 'Soft matchup at the basket',
      `${name} gets ${pct(mix.paint)} of his points from the field in the paint, and ${opp} allow the ${e === 'tough' ? nth(d.paintRank, 'fewest') : nth(count - d.paintRank + 1, 'most')} paint points in the league (${d.paint} a game).`);
  }
  const threesLine = row.statKey === 'threes';
  if (threesLine || (POINTS_STATS.includes(row.statKey) && mix && mix.three >= MATCHUP.threeShare)) {
    const e = end(d.threesRank);
    if (e) say('three', e === 'tough', e === 'tough' ? 'Tough matchup from three' : 'Soft matchup from three',
      `${threesLine || !mix ? '' : `${name} gets ${pct(mix.three)} of his points from the field on threes. `}${opp} allow the ${e === 'tough' ? nth(d.threesRank, 'fewest') : nth(count - d.threesRank + 1, 'most')} made threes in the league (${d.threes} a game).`);
  }
  return flags;
}

/* ------------------------------------------------------------------ against his kind */

/** The position group a defence is read against: guards, forwards and centres; quarterbacks, backs, receivers and tight ends. */
export function groupOf(sportKey, position) {
  const p = String(position ?? '').toUpperCase();
  if (sportKey === 'basketball_nba') return /^(PG|SG|G)$/.test(p) ? 'G' : /^(SF|PF|F)$/.test(p) ? 'F' : p === 'C' ? 'C' : null;
  if (sportKey === 'americanfootball_nfl') return ['QB', 'RB', 'WR', 'TE'].includes(p) ? p : p === 'FB' ? 'RB' : null;
  return null;
}
export const GROUP_WORD = { G: 'guards', F: 'forwards', C: 'centres', QB: 'quarterbacks', RB: 'running backs', WR: 'wide receivers', TE: 'tight ends' };
/** The stats read, and the least a player must average in one for his games to count (a bench player's nights say little of a defence). */
export const DEFENCE_STATS = {
  basketball_nba: { points: 8, rebounds: 4, assists: 2.5, threes: 1, pra: 14, pr: 11, pa: 10, ra: 6 },
  americanfootball_nfl: { passYds: 150, rushYds: 30, recYds: 25, receptions: 2.5 },
};
/** The stats that are a position's own: a defence is not read on a quarterback's rushing or a centre's threes. */
const STAT_GROUPS = { passYds: ['QB'], rushYds: ['RB', 'QB'], recYds: ['WR', 'TE', 'RB'], receptions: ['WR', 'TE', 'RB'] };
const rowsOf = (sportKey, log, statKey) => (sportKey === 'basketball_nba' ? basketballStatRows(log, statKey, { allSeasons: false }) : nflStatRows(log, statKey, { allSeasons: false })) ?? [];

/**
 * What every defence allows each position group in each stat, against what the same players usually get:
 * {v, sportKey, builtAt, stats: {statKey: {group: {ABBR: [ratio, player games]}}}}. `records` is every team's
 * bundled record ({team, players: [{id, position, log}]}). A player's game against a team counts as his number
 * that day over his season's average; a team's figure is the mean of those. Below 1 it holds them under their usual.
 */
export function defenceTable(records, sportKey, now = Date.now()) {
  const wanted = DEFENCE_STATS[sportKey];
  if (!wanted) return null;
  const stats = {};
  for (const [statKey, floor] of Object.entries(wanted)) {
    const sums = {};
    for (const rec of records ?? []) for (const p of rec?.players ?? []) {
      const group = groupOf(sportKey, p.position);
      if (!group || (STAT_GROUPS[statKey] && !STAT_GROUPS[statKey].includes(group))) continue;
      const games = rowsOf(sportKey, p.log, statKey).filter((r) => r.opponent && Number.isFinite(Number(r.value)));
      if (games.length < MATCHUP.baseGames) continue;
      const avg = games.reduce((s, r) => s + Number(r.value), 0) / games.length;
      if (!(avg >= floor)) continue;
      for (const r of games) {
        const t = ((sums[group] ??= {})[String(r.opponent).toUpperCase()] ??= [0, 0]);
        t[0] += Number(r.value) / avg; t[1] += 1;
      }
    }
    stats[statKey] = Object.fromEntries(Object.entries(sums).map(([g, teams]) => [g, Object.fromEntries(Object.entries(teams).map(([abbr, [sum, n]]) => [abbr, [Math.round((sum / n) * 1000) / 1000, n]]))]));
  }
  return { v: 1, sportKey, builtAt: now, stats };
}

/**
 * The flag from what the opponent allows the player's position in the line's stat, or none: [{key, tone, title,
 * text}]. `position` is the player's own (the team record's). Said only when the defence is at one end of the
 * league there, by enough to matter, on enough player games.
 */
export function defenceFlags(row, table, position) {
  const group = groupOf(row?.sportKey, position);
  const teams = group ? table?.stats?.[row.statKey]?.[group] : null;
  if (!teams) return [];
  const ranked = Object.entries(teams).filter(([, v]) => v[1] >= MATCHUP.sample).sort((x, y) => x[1][0] - y[1][0]);
  const opp = String(row.opponent ?? '').toUpperCase();
  const at = ranked.findIndex(([abbr]) => abbr === opp);
  if (at < 0 || ranked.length < 20) return [];
  const [ratio, n] = ranked[at][1];
  const tough = at < MATCHUP.ends && ratio <= MATCHUP.tough; const soft = at >= ranked.length - MATCHUP.ends && ratio >= MATCHUP.soft;
  if (!tough && !soft) return [];
  const over = row.side !== 'under';
  const stat = String(row.statLabel ?? row.marketLabel ?? row.statKey).toLowerCase();
  const who = GROUP_WORD[group];
  const title = tough ? `Tough matchup: ${opp} against ${who}` : `Soft matchup: ${opp} against ${who}`;
  const tail = tough === over ? (over ? 'Weigh it before the over.' : 'That is against an under.') : (over ? 'That is in the over\'s favour.' : 'That is in the under\'s favour.');
  return [{ key: 'matchup:defence', tone: tough === over ? 'warn' : 'info', title, text: `${opp} ${tough ? 'hold' : 'give'} opposing ${who} ${tough ? 'to ' : ''}${pct(ratio)} of their usual ${stat}, the ${tough ? nth(at + 1, 'toughest') : nth(ranked.length - at, 'softest')} in the league (${n} player games). ${tail}` }];
}

/* ------------------------------------------------------------------ the two together */

// The two records are read once a minute at most: a check of forty lines asks for them forty times.
const kept = new Map();
const KEEP_MS = 60e3;
const readJson = async (env, key) => {
  const hit = kept.get(key);
  if (hit && hit.env === env?.POTD_KV && Date.now() - hit.at < KEEP_MS) return hit.value;
  let value = null;
  const raw = env?.POTD_KV ? await env.POTD_KV.get(key).catch(() => null) : null;
  if (raw) { try { value = JSON.parse(raw); } catch { value = null; } }
  kept.set(key, { at: Date.now(), env: env?.POTD_KV, value });
  return value;
};
/** A record older than this says nothing of tonight (the runner writes both a few times a day). */
export const MATCHUP_STALE_MS = 4 * 86400e3;

/**
 * The matchup flags for a stored line: where he scores against what the opponent allows there (NBA), and what
 * the opponent allows his position in the stat. `position` is the player's, from his team's record. Never throws:
 * a record that is missing or old gives no flag.
 */
export async function matchupFlags(env, row, { position = null, now = Date.now(), deps = {} } = {}) {
  if (!row?.opponent || !['basketball_nba', 'americanfootball_nfl'].includes(row.sportKey)) return [];
  const fresh = (r) => (r && now - (r.builtAt ?? 0) < MATCHUP_STALE_MS ? r : null);
  const zones = row.sportKey === 'basketball_nba' ? fresh(deps.zones !== undefined ? deps.zones : await readJson(env, zonesKey(row.sportKey))) : null;
  const table = fresh(deps.defence !== undefined ? deps.defence : await readJson(env, defenceKey(row.sportKey)));
  const flags = [...zoneFlags(row, zones), ...defenceFlags(row, table, position)];
  // One line of a kind: where he scores says more than the position's average when both speak of the same points.
  return flags.some((f) => f.key === 'matchup:paint' || f.key === 'matchup:three') && POINTS_STATS.includes(row.statKey) ? flags.filter((f) => f.key !== 'matchup:defence') : flags;
}

/** For a status route: one player's scoring mix and one team's ranks, as the flags read them. */
export async function matchupLook(env, { athleteId = null, team = null } = {}) {
  const zones = await readJson(env, zonesKey('basketball_nba'));
  const { teams, count } = zoneRanks(zones);
  const mix = athleteId ? scoringMix(zones, athleteId) : null;
  const r2 = (x) => Math.round(x * 100) / 100;
  return { player: mix ? { games: mix.games, points: mix.points, paint: r2(mix.paint), mid: r2(mix.mid), three: r2(mix.three), ft: r2(mix.ft) } : null, team: team ? teams[String(team).toUpperCase()] ?? null : null, teams: count };
}

/** For a status route: how much is on file. */
export async function matchupStatus(env, sportKey) {
  const zones = await readJson(env, zonesKey(sportKey)); const table = await readJson(env, defenceKey(sportKey));
  return { zones: zones ? { builtAt: zones.builtAt, through: zones.through, games: zones.seen?.length ?? 0, players: Object.keys(zones.players ?? {}).length, teams: Object.keys(zones.allowed ?? {}).length } : null, defence: table ? { builtAt: table.builtAt, stats: Object.keys(table.stats ?? {}) } : null };
}
