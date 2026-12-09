/**
 * How often a "floor" line lands the next game, from the NBA's own game logs (2026-12-09, the owner, of a capper's run
 * of two-leg tickets built on a number well under a player's usual: "there's gotta be a method ... find that out").
 *
 * For every player and game of the seasons on file, each rule below is asked, on what was known before that game,
 * for the highest number it would have let through in each stat (the best-paying line that qualifies), and the game
 * says whether it landed. No prices: this measures how often, not at what return. Run from a runner that can reach
 * ESPN (the diagnostics workflow):
 *
 *   node scripts/floor-backtest.mjs
 */
import { LEAGUES, leagueTeams, rosterOf, getJson, pool } from './espn-bundle.mjs';
import { basketballStatRows } from '../worker/src/basketball-props.js';

const say = (...a) => console.log(...a);
const STATS = ['points', 'rebounds', 'assists', 'threes', 'pra', 'pr', 'pa', 'ra'];
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const sd = (a) => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };
const rate = (a, n) => (a.length ? a.filter((v) => v >= n).length / a.length : 0);

/** The rules: (n, c) => whether the number n qualifies on the games before. c: {l5, l10, l20, season, avg, sd, min} for the stat. */
export const RULES = {
  'perfect: 20 of 20': (n, c) => rate(c.l20, n) === 1,
  'strong: 90% of L20 and L10': (n, c) => rate(c.l20, n) >= 0.9 && rate(c.l10, n) >= 0.9,
  'edge (5% room, 4 of 5, 7 of 10, 13 of 20)': (n, c) => c.avg >= n * 1.05 && rate(c.l5, n) >= 0.8 && rate(c.l10, n) >= 0.7 && rate(c.l20, n) >= 0.65,
  'capper: 85% season, 5 of 5, 90% of L20': (n, c) => rate(c.season, n) >= 0.85 && rate(c.l5, n) === 1 && rate(c.l20, n) >= 0.9,
  'capper + 20% room': (n, c) => RULES['capper: 85% season, 5 of 5, 90% of L20'](n, c) && c.avg >= n * 1.2,
  'capper + 35% room': (n, c) => RULES['capper: 85% season, 5 of 5, 90% of L20'](n, c) && c.avg >= n * 1.35,
  'capper + 50% room': (n, c) => RULES['capper: 85% season, 5 of 5, 90% of L20'](n, c) && c.avg >= n * 1.5,
  // The settings the preview sets side by side (worker/src/trend-picks.js FLOOR_VARIANTS).
  'floor in use: capper and 1 sd under': (n, c) => RULES['capper: 85% season, 5 of 5, 90% of L20'](n, c) && n <= c.avg - c.sd,
  'floor looser: 80% season, 4 of 5, 85% of L20, 0.75 sd': (n, c) => rate(c.season, n) >= 0.8 && rate(c.l5, n) >= 0.8 && rate(c.l20, n) >= 0.85 && n <= c.avg - 0.75 * c.sd,
  'floor loosest: 75% season, 4 of 5, 80% of L20, 0.5 sd': (n, c) => rate(c.season, n) >= 0.75 && rate(c.l5, n) >= 0.8 && rate(c.l20, n) >= 0.8 && n <= c.avg - 0.5 * c.sd,
  '1 sd under the average, 90% of L20': (n, c) => n <= c.avg - c.sd && rate(c.l20, n) >= 0.9,
  '1.25 sd under, 90% of L20': (n, c) => n <= c.avg - 1.25 * c.sd && rate(c.l20, n) >= 0.9,
  '1.5 sd under, 90% of L20': (n, c) => n <= c.avg - 1.5 * c.sd && rate(c.l20, n) >= 0.9,
  '2 sd under': (n, c) => n <= c.avg - 2 * c.sd,
  "the season's worst game or under": (n, c) => n <= c.min && rate(c.l20, n) === 1,
  'one under the worst of the last 20': (n, c) => n <= Math.min(...c.l20) - 1,
};
const GROUPS = { all: STATS, 'points and sums': ['points', 'pra', 'pr', 'pa'], 'points alone': ['points'], rebounds: ['rebounds'], assists: ['assists'], threes: ['threes'], 'rebounds + assists': ['ra'] };

async function playerGames(league, a) {
  const current = await getJson(`${league.gamelog}/${a.id}/gamelog`);
  const priorKey = current ? league.prior(current) : null;
  const prior = priorKey ? await getJson(`${league.gamelog}/${a.id}/gamelog?season=${priorKey}`) : null;
  const games = new Map();
  for (const log of [current, prior]) {
    if (!log) continue;
    for (const statKey of [...STATS, 'minutes']) for (const r of basketballStatRows(log, statKey, { allSeasons: true })) {
      if (!r.eventId || !r.date) continue;
      const g = games.get(r.eventId) ?? { date: r.date, season: r.season, v: {} };
      g.v[statKey] = r.value; games.set(r.eventId, g);
    }
  }
  return [...games.values()].filter((g) => Number.isFinite(g.v.minutes) && g.v.minutes > 0).sort((x, y) => x.date - y.date);
}

export function tally(players) {
  // rule -> group -> minutes band -> [hits, n, need sum, avg sum]
  const out = {};
  const add = (rule, group, band, hit, need, avg) => { const t = (((out[rule] ??= {})[group] ??= {})[band] ??= [0, 0, 0, 0]); t[0] += hit ? 1 : 0; t[1] += 1; t[2] += need; t[3] += avg; };
  for (const games of players) {
    for (let i = 20; i < games.length; i++) {
      const g = games[i]; const before = games.slice(0, i);
      const season = before.filter((x) => x.season === g.season);
      if (season.length < 10) continue;
      const mins = mean(before.slice(-10).map((x) => x.v.minutes));
      const recent = mean(before.slice(-3).map((x) => x.v.minutes));
      if (recent < mins * 0.8) continue; // a role just cut is passed over by the research
      const bands = ['any minutes', ...(mins >= 24 ? ['24+ minutes'] : []), ...(mins >= 30 ? ['30+ minutes'] : [])];
      for (const statKey of STATS) {
        const vals = (list) => list.map((x) => x.v[statKey]).filter(Number.isFinite);
        const sv = vals(season); const all = vals(before);
        if (sv.length < 10 || all.length < 20 || !Number.isFinite(g.v[statKey])) continue;
        const c = { l5: all.slice(-5), l10: all.slice(-10), l20: all.slice(-20), season: sv, avg: mean(sv), sd: sd(sv), min: Math.min(...sv) };
        for (const [rule, ok] of Object.entries(RULES)) {
          let need = 0;
          for (let n = Math.floor(Math.max(...sv)); n >= 1; n--) if (ok(n, c)) { need = n; break; }
          if (!need) continue;
          const hit = g.v[statKey] >= need;
          for (const [group, stats] of Object.entries(GROUPS)) if (stats.includes(statKey)) for (const band of bands) add(rule, group, band, hit, need, c.avg);
        }
      }
    }
  }
  return out;
}

export async function run() {
  const league = LEAGUES.nba;
  const teams = await leagueTeams(league);
  say(`floor back-test: ${teams.length} NBA teams`);
  const rosters = (await pool(teams, async (t) => (await rosterOf(league, t)).map((a) => ({ id: a.id, name: a.displayName })))).flat().filter(Boolean);
  const players = (await pool(rosters, (a) => playerGames(league, a).catch(() => []))).filter((g) => g.length > 20);
  const total = players.reduce((n, g) => n + g.length, 0);
  say(`${rosters.length} players on rosters, ${players.length} with more than 20 games, ${total} player games`);
  const t = tally(players);
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  const fair = (p) => (p >= 1 || p <= 0 ? 'n/a' : p >= 0.5 ? `-${Math.round((p / (1 - p)) * 100)}` : `+${Math.round(((1 - p) / p) * 100)}`);
  for (const [rule, groups] of Object.entries(t)) {
    say(`\nRULE ${rule}`);
    for (const [group, bands] of Object.entries(groups)) for (const [band, [hits, n, needs, avgs]] of Object.entries(bands)) {
      if (n < 40) continue;
      say(`  ${group.padEnd(20)} ${band.padEnd(12)} ${String(hits).padStart(6)}/${String(n).padEnd(6)} ${pct(hits / n).padStart(6)}  fair ${fair(hits / n).padStart(6)}  two legs ${pct((hits / n) ** 2)}  number ${(needs / n).toFixed(1)} against an average of ${(avgs / n).toFixed(1)}`);
    }
  }
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) run().catch((e) => { console.error(e?.stack ?? e); process.exit(1); });
