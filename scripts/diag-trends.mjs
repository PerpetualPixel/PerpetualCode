/**
 * Diagnose the Trends build's ESPN half from anywhere with internet (a
 * GitHub Actions runner, a laptop) — the worker's own logs are not readable
 * from the app, and the sandbox this is written from cannot reach ESPN.
 *
 * Prints, for one player per league: the roster lookup, the resolved id,
 * the game log's column names and seasons, the rows each Trends stat reads,
 * and the prior season's log. Also prints what ESPN's MMA schedule names
 * (the Full Slate's "Card - MM/DD" labels mean it named nothing).
 *
 *   node scripts/diag-trends.mjs
 */
import { resolveNflAthleteId, fetchNflGamelog, fetchNflRoster, gamelogStatIndex, NFL_TREND_MARKETS } from '../worker/src/football-props.js';
import { resolveAthleteId, fetchBasketballGamelog, basketballStatIndex } from '../worker/src/basketball-props.js';
import { resolveNhlAthleteId, fetchNhlGamelog, nhlStatIndex } from '../worker/src/hockey-props.js';
import { fetchMmaSchedule, discoverMmaLeagues } from '../worker/src/ufc-events.js';
import { seasonColumnRows, priorSeasonKey } from '../docs/prop-legs.js';
import { espnAbbr } from '../docs/team-logos.js';

const ctx = { waitUntil() {} };
const say = (...a) => console.log(...a);
const keys = (o) => (o && typeof o === 'object' ? Object.keys(o).slice(0, 14).join(',') : String(o));

async function league(title, { sportKey, team, player, resolve, gamelog, statIndex, stats, prior }) {
  say(`\n=== ${title} ===`);
  const abbr = espnAbbr(sportKey, team);
  say(`abbr for "${team}": ${abbr}`);
  const id = await resolve(player, [abbr]);
  say(`resolve "${player}" on ${abbr}: ${id}`);
  if (!id) return;
  const log = await gamelog(id);
  say(`gamelog keys: ${keys(log)}`);
  say(`names: [${(log?.names ?? []).join(',')}]`);
  say(`labels: [${(log?.labels ?? []).join(',')}]`);
  say(`seasons: [${(log?.seasonTypes ?? []).map((s) => `${s?.displayName} (${(s?.categories ?? []).reduce((n, c) => n + (c?.events?.length ?? 0), 0)} games)`).join(' / ')}]`);
  say(`events: ${Object.keys(log?.events ?? {}).length}; sample: ${JSON.stringify(Object.values(log?.events ?? {})[0] ?? null).slice(0, 300)}`);
  for (const statKey of stats) {
    const idx = statIndex(log, statKey);
    const rows = seasonColumnRows(log, idx, { allSeasons: true });
    say(`${statKey}: column ${idx}, ${rows.length} rows; first: ${JSON.stringify(rows.slice(0, 3))}`);
  }
  const priorLog = await prior(id, log);
  say(`prior season log: ${priorLog ? `seasons [${(priorLog.seasonTypes ?? []).map((s) => s?.displayName).join(' / ')}], events ${Object.keys(priorLog.events ?? {}).length}` : 'null'}`);
}

const nflRoster = await fetchNflRoster('kc', ctx);
say(`NFL roster kc: keys ${keys(nflRoster)}; groups ${(nflRoster?.athletes ?? []).length}; sample [${(nflRoster?.athletes ?? []).flatMap((g) => g?.items ?? []).slice(0, 3).map((a) => `${a?.displayName}#${a?.id}`).join(' | ')}]`);

await league('NFL', {
  sportKey: 'americanfootball_nfl', team: 'Kansas City Chiefs', player: 'Patrick Mahomes',
  resolve: (n, a) => resolveNflAthleteId(n, a, ctx), gamelog: (id) => fetchNflGamelog(id, ctx),
  statIndex: gamelogStatIndex, stats: [...new Set(Object.values(NFL_TREND_MARKETS).map((m) => m.stat))],
  prior: (id) => fetchNflGamelog(id, ctx, new Date().getUTCFullYear() - 1),
});
await league('NBA', {
  sportKey: 'basketball_nba', team: 'New York Knicks', player: 'Jalen Brunson',
  resolve: (n, a) => resolveAthleteId('basketball_nba', n, a, ctx), gamelog: (id) => fetchBasketballGamelog('basketball_nba', id, ctx),
  statIndex: basketballStatIndex, stats: ['points', 'rebounds', 'assists'],
  prior: (id, log) => fetchBasketballGamelog('basketball_nba', id, ctx, priorSeasonKey(log)),
});
await league('NHL', {
  sportKey: 'icehockey_nhl', team: 'Edmonton Oilers', player: 'Connor McDavid',
  resolve: (n, a) => resolveNhlAthleteId(n, a, ctx), gamelog: (id) => fetchNhlGamelog(id, ctx),
  statIndex: nhlStatIndex, stats: ['shots', 'points', 'assists'],
  prior: (id, log) => fetchNhlGamelog(id, ctx, priorSeasonKey(log)),
});

say('\n=== MMA schedule (ESPN) ===');
try {
  say(`leagues: ${(await discoverMmaLeagues(ctx)).join(',')}`);
  const sched = await fetchMmaSchedule(ctx);
  say(`events: ${sched.length}`);
  for (const e of sched.slice(0, 10)) say(`  ${e.date ? new Date(e.date).toISOString() : 'no date'}  ${e.name}  (${e.fights.length} fights)`);
} catch (e) {
  say(`schedule failed: ${e?.message ?? e}`);
}

// Run 2: the MMA schedule check needs the Cache API guard in worker/src/ufc-events.js.

// The shape of an NBA game summary, for the matchup read (where a player's baskets come from, and what a defence allows there):
// the team statistics' names, a play's fields, the kinds of shot it names, and whether a shot carries where it was taken.
say('\n=== NBA game summary: team statistics and plays ===');
try {
  const SITE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
  const get = async (u) => { const r = await fetch(u, { headers: { Accept: 'application/json' } }); return r.ok ? r.json() : null; };
  const d = new Date(Date.now() - 36 * 3600e3); const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const board = await get(`${SITE}/scoreboard?dates=${ymd}`);
  const done = (board?.events ?? []).filter((e) => e?.status?.type?.completed);
  say(`scoreboard ${ymd}: ${(board?.events ?? []).length} events, ${done.length} final; an event's fields: ${keys(done[0])}`);
  const ev = done[0];
  if (ev) {
    const s = await get(`${SITE}/summary?event=${ev.id}`);
    say(`summary ${ev.id} ${ev.shortName}: ${JSON.stringify(s).length} bytes; fields: ${keys(s)}`);
    for (const t of s?.boxscore?.teams ?? []) say(`  team ${t?.team?.abbreviation} id ${t?.team?.id} homeAway ${t?.homeAway}: ${(t.statistics ?? []).map((x) => `${x.name}=${x.displayValue}`).join(' | ')}`);
    const plays = s?.plays ?? [];
    say(`  plays: ${plays.length}; a play's fields: ${keys(plays[0])}`);
    const shots = plays.filter((p) => p.shootingPlay);
    const made = shots.filter((p) => p.scoringPlay);
    say(`  shooting plays: ${shots.length}, made: ${made.length}`);
    const kinds = new Map(); for (const p of shots) { const k = `${p?.type?.text}|${p.scoreValue}`; kinds.set(k, (kinds.get(k) ?? 0) + 1); }
    say(`  shot kinds (type|scoreValue: count): ${[...kinds.entries()].sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k}: ${n}`).join(' ; ')}`);
    for (const p of made.slice(0, 4)) say(`  a made shot: ${JSON.stringify(p).slice(0, 700)}`);
    const missed = shots.find((p) => !p.scoringPlay); if (missed) say(`  a missed shot: ${JSON.stringify(missed).slice(0, 500)}`);
    const pl = s?.boxscore?.players?.[0]; say(`  box players: ${keys(pl)}; names ${JSON.stringify(pl?.statistics?.[0]?.names ?? pl?.statistics?.[0]?.keys ?? null)}; an athlete: ${JSON.stringify(pl?.statistics?.[0]?.athletes?.[0] ?? null).slice(0, 400)}`);
  }
} catch (e) {
  say(`summary check failed: ${e?.message ?? e}`);
}

// The zones record built from scratch, without writing it: what the matchup read would have on file tonight.
say('\n=== NBA zones: where players score, what teams allow ===');
try {
  const { LEAGUES, updateZones } = await import('./espn-bundle.mjs');
  const { zoneOfShot, zoneRanks, scoringMix } = await import('../worker/src/matchup.js');
  const SITE = LEAGUES.nba.site;
  const get = async (u) => { const r = await fetch(u, { headers: { Accept: 'application/json' } }); return r.ok ? r.json() : null; };
  // The plays' own paint points against ESPN's count, on a day's games: the test of where the lane is drawn.
  const d = new Date(Date.now() - 36 * 3600e3); const day = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const names = new Map();
  for (const ev of ((await get(`${SITE}/scoreboard?dates=${day}`))?.events ?? []).slice(0, 6)) {
    const s = await get(`${SITE}/summary?event=${ev.id}`);
    const mine = new Map();
    for (const p of s?.plays ?? []) if (p.scoringPlay && zoneOfShot(p) === 'paint') mine.set(String(p.team?.id), (mine.get(String(p.team?.id)) ?? 0) + Number(p.scoreValue));
    say(`  ${ev.shortName}: ${(s?.boxscore?.teams ?? []).map((t) => `${t.team.abbreviation} paint by the plays ${mine.get(String(t.team.id)) ?? 0}, by ESPN ${(t.statistics ?? []).find((x) => x.name === 'pointsInPaint')?.displayValue}`).join(' | ')}`);
    for (const t of s?.boxscore?.players ?? []) for (const a of t?.statistics?.[0]?.athletes ?? []) names.set(String(a?.athlete?.id), `${a?.athlete?.displayName} (${t?.team?.abbreviation})`);
  }
  const t0 = Date.now();
  const record = await updateZones(LEAGUES.nba, null, Date.now());
  say(`  built in ${Math.round((Date.now() - t0) / 1000)}s; ${JSON.stringify(record).length} bytes`);
  const { teams, count } = zoneRanks(record);
  say(`  paint points allowed a game, fewest first (${count} teams): ${Object.entries(teams).sort((x, y) => x[1].paintRank - y[1].paintRank).map(([a, t]) => `${a} ${t.paint}`).join(', ')}`);
  say(`  made threes allowed a game, fewest first: ${Object.entries(teams).sort((x, y) => x[1].threesRank - y[1].threesRank).map(([a, t]) => `${a} ${t.threes}`).join(', ')}`);
  const mixes = [...names.entries()].map(([id, name]) => ({ name, mix: scoringMix(record, id) })).filter((x) => x.mix && x.mix.points >= 12).sort((x, y) => y.mix.paint - x.mix.paint);
  const line = (x) => `${x.name} ${x.mix.points} ppg: paint ${Math.round(x.mix.paint * 100)}%, mid ${Math.round(x.mix.mid * 100)}%, three ${Math.round(x.mix.three * 100)}%, line ${Math.round(x.mix.ft * 100)}%`;
  say(`  most of their points in the paint:\n    ${mixes.slice(0, 8).map(line).join('\n    ')}`);
  say(`  least:\n    ${mixes.slice(-6).map(line).join('\n    ')}`);
} catch (e) {
  say(`zones check failed: ${e?.stack ?? e}`);
}
