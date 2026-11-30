/**
 * Pull the ESPN half of the Trends build from a runner that ESPN answers,
 * and write it into the worker's KV (see worker/src/espn-bundle.js for
 * why: ESPN refuses every JSON path from a Cloudflare Worker).
 *
 * For each league in LEAGUES: every team's roster; each player's game log
 * this season and last, merged and trimmed to what the parsers read.
 * One KV record per team, plus an index per league.
 *
 *   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/espn-bundle.mjs
 *   node scripts/espn-bundle.mjs --dry-run      # fetch and report, write nothing
 *   node scripts/espn-bundle.mjs --league nba   # one league
 *
 * The token needs Workers KV Storage: Edit — the "Edit Cloudflare
 * Workers" template the deploy workflow's token was made from has it.
 */
import { readFileSync } from 'node:fs';
import { espnAbbr } from '../docs/team-logos.js';
import { priorSeasonKey } from '../docs/prop-legs.js';
import { bundleKey, bundleIndexKey, playersIndexKey, injuriesKey, rolesKey, startersFromSummary, startersFromRoster, contextKey, linesFromScoreboard, depthFromChart } from '../worker/src/espn-bundle.js';
import { boxKey, boxLegKey, findBoxEvent, eventFinal, boxLine, boxActual } from '../worker/src/box-grading.js';
import { basketballHeadshotUrl } from '../worker/src/basketball-props.js';
import { nflHeadshotUrl } from '../worker/src/football-props.js';
import { nhlHeadshotUrl } from '../worker/src/hockey-props.js';
import { soccerHeadshotUrl, soccerPriorSeason, SOCCER_LEAGUES } from '../worker/src/soccer-props.js';
import { soccerTeamId } from '../docs/team-logos.js';
import { zonesKey, defenceKey, defenceTable, gameZones, addGame, emptyZones, zoneRanks } from '../worker/src/matchup.js';

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const ONLY = args.includes('--league') ? args[args.indexOf('--league') + 1] : null;
/** Rosters only, for the injury report, plus the game logs behind any open ticket so it grades within the hour: every half hour, a few seconds. */
const INJURIES_ONLY = args.includes('--injuries');
const CONCURRENCY = 6;
const TTL_SECONDS = 3 * 86400;

export const LEAGUES = {
  nba: {
    sportKey: 'basketball_nba',
    site: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba',
    gamelog: 'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes',
    keep: () => true,
    prior: (log) => priorSeasonKey(log),
  },
  nfl: {
    sportKey: 'americanfootball_nfl',
    site: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl',
    gamelog: 'https://site.web.api.espn.com/apis/common/v3/sports/football/nfl/athletes',
    // The prop markets are passing, rushing, receiving and kicking.
    keep: (pos) => ['QB', 'RB', 'FB', 'WR', 'TE', 'K'].includes(String(pos ?? '').toUpperCase()),
    prior: () => new Date().getUTCFullYear() - 1,
    lineups: false, // the NFL box score carries no starter flag
  },
  nhl: {
    sportKey: 'icehockey_nhl',
    site: 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl',
    gamelog: 'https://site.web.api.espn.com/apis/common/v3/sports/hockey/nhl/athletes',
    // Skaters for shots, points, assists and goals; goalies for saves.
    keep: () => true,
    // ESPN keys a hockey season by the year it ends, as it does basketball.
    prior: (log) => priorSeasonKey(log),
    lineups: false, // the NHL box score carries no starter flag
  },
  // Soccer: the five leagues with player props; rosters by club id (worker/src/soccer-props.js), the season keyed by its first year.
  ...Object.fromEntries(Object.entries(SOCCER_LEAGUES).map(([sportKey, l]) => [l.short.toLowerCase().replace(/\s+/g, ''), {
    sportKey,
    site: `https://site.api.espn.com/apis/site/v2/sports/soccer/${l.slug}`,
    gamelog: `https://site.web.api.espn.com/apis/common/v3/sports/soccer/${l.slug}/athletes`,
    keep: () => true,
    prior: (log) => soccerPriorSeason(log),
    byId: true,
  }])),
};

export const say = (...a) => console.log(...a);

export async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i === tries - 1) { say(`  ! ${url}: ${e.message}`); return null; }
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  return null;
}

export async function pool(items, worker, size = CONCURRENCY) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await worker(items[i], i); }
  }));
  return out;
}

/** The game log, trimmed to the fields the parsers read (docs/prop-legs.js's seasonColumnRows and the stat indexes). */
function trimLog(log) {
  if (!log || !Array.isArray(log.seasonTypes)) return null;
  const seasonTypes = log.seasonTypes.map((s) => ({
    displayName: s?.displayName ?? '',
    categories: (s?.categories ?? []).map((c) => ({ events: (c?.events ?? []).map((e) => ({ eventId: e?.eventId, stats: e?.stats })) })),
  }));
  const events = {};
  for (const [id, m] of Object.entries(log.events ?? {})) {
    events[id] = {
      gameDate: m?.gameDate, atVs: m?.atVs, gameResult: m?.gameResult, score: m?.score,
      opponent: m?.opponent ? { abbreviation: m.opponent.abbreviation, displayName: m.opponent.displayName } : undefined,
    };
  }
  return { names: log.names ?? [], labels: log.labels ?? [], displayNames: log.displayNames ?? [], seasonTypes, events };
}

/** This season's and last season's logs merged the way the Trends build merges them. */
function mergeLogs(current, prior) {
  if (!current) return null;
  if (!prior?.seasonTypes?.length) return current;
  return { ...current, seasonTypes: [...current.seasonTypes, ...prior.seasonTypes], events: { ...prior.events, ...current.events } };
}

/**
 * Every team in the league, keyed the way the worker keys them
 * (docs/team-logos.js). The whole league rather than the scoreboard's
 * teams: ESPN answered a day's scoreboard with a broken body on the first
 * run, which left four teams out, and the runner pulls thirty teams'
 * logs in seconds anyway. The worker reads only the teams it needs.
 */
export async function leagueTeams(league) {
  const list = await getJson(`${league.site}/teams?limit=40`);
  const teams = new Map();
  for (const entry of list?.sports?.[0]?.leagues?.[0]?.teams ?? []) {
    const name = entry?.team?.displayName;
    const abbr = (espnAbbr(league.sportKey, name) ?? entry?.team?.abbreviation ?? '').toLowerCase();
    if (abbr) teams.set(abbr.toUpperCase(), { abbr, name, id: entry?.team?.id ?? null });
  }
  return [...teams.values()];
}

/** The roster's athletes, every position. */
export async function rosterOf(league, team) {
  // Soccer clubs answer by id, not abbreviation.
  const roster = await getJson(`${league.site}/teams/${league.byId ? (soccerTeamId(league.sportKey, team.abbr) ?? team.id) : team.abbr}/roster`);
  const groups = Array.isArray(roster?.athletes) ? roster.athletes : [];
  return groups.flatMap((g) => (Array.isArray(g?.items) ? g.items : Array.isArray(g) ? g : [g])).filter((a) => a?.id && a?.displayName);
}

/** The injury report ESPN files on the roster: one entry per listed player, with the status, the detail and when it was filed. */
export function injuryEntries(league, team, items) {
  const out = {};
  for (const a of items) {
    const inj = (a?.injuries ?? [])[0];
    if (!inj?.status) continue;
    out[String(a.id)] = { name: a.displayName, team: team.abbr.toUpperCase(), position: a?.position?.abbreviation ?? null, status: inj.status, detail: inj?.details?.detail ?? inj?.details?.type ?? '', date: inj?.date ?? null };
  }
  return out;
}

async function buildTeam(league, team, now) {
  const items = await rosterOf(league, team);
  const athletes = items.filter((a) => league.keep(a?.position?.abbreviation));
  const players = await pool(athletes, async (a) => {
    const current = await getJson(`${league.gamelog}/${a.id}/gamelog`);
    const priorKey = current ? league.prior(current) : null;
    const prior = priorKey ? await getJson(`${league.gamelog}/${a.id}/gamelog?season=${priorKey}`) : null;
    const log = mergeLogs(trimLog(current), trimLog(prior));
    if (!log) return null;
    return {
      id: String(a.id),
      name: a.displayName,
      position: a?.position?.abbreviation ?? null,
      injuries: (a?.injuries ?? []).map((i) => ({ status: i?.status ?? '', detail: i?.details?.detail ?? i?.details?.type ?? '' })),
      log,
    };
  });
  const kept = players.filter(Boolean);
  const games = kept.reduce((n, p) => n + Object.keys(p.log.events).length, 0);
  say(`  ${team.abbr.toUpperCase()} ${team.name}: ${athletes.length} on roster, ${kept.length} logs, ${games} logged games`);
  return { sportKey: league.sportKey, team: team.abbr.toUpperCase(), builtAt: now, players: kept, injuries: injuryEntries(league, team, items) };
}

/** The most game summaries read in one run for the zones record: a season's backlog is caught up over a few runs, a day's games in one. */
const ZONE_GAMES_A_RUN = 400;
const ZONES_TTL = 45 * 86400;
const ymd = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`; };

/**
 * The NBA's zones record brought up to date (worker/src/matchup.js: where every player's points come from, and
 * what every team allows in the paint and from three): the finished regular-season games not yet counted, each
 * read once from its summary and folded in. `before` is the record on file, or null. Returns the new record.
 */
export async function updateZones(league, before, now) {
  const year = now - Date.UTC(new Date(now).getUTCFullYear(), 8, 1) >= 0 ? new Date(now).getUTCFullYear() + 1 : new Date(now).getUTCFullYear();
  const record = before && before.v === 1 && before.season === year ? before : emptyZones(league.sportKey, year);
  // From the start of October of the season, or a few days before the last day counted (a late final), to yesterday.
  const start = record.through ? Date.parse(`${record.through}T00:00:00Z`) - 3 * 864e5 : Date.UTC(year - 1, 9, 1);
  const days = []; for (let t = start; t < now - 6 * 3600e3; t += 864e5) days.push(t);
  const boards = await pool(days, (t) => getJson(`${league.site}/scoreboard?dates=${ymd(t)}`));
  const due = [];
  for (const b of boards) for (const e of b?.events ?? []) {
    // The regular season and what follows it; a preseason game is no measure of a defence.
    if (!e?.status?.type?.completed || ![2, 3, 5].includes(Number(e?.season?.type)) || record.seen.includes(String(e.id))) continue;
    due.push({ id: String(e.id), day: String(e.date ?? '').slice(0, 10) });
  }
  const todo = due.slice(0, ZONE_GAMES_A_RUN);
  let added = 0;
  await pool(todo, async (g) => { const s = await getJson(`${league.site}/summary?event=${g.id}`); if (addGame(record, g.id, gameZones(s))) { added += 1; if (!record.through || g.day > record.through) record.through = g.day; } });
  record.builtAt = now;
  const { teams, count } = zoneRanks(record);
  const top = Object.entries(teams).sort((x, y) => x[1].paintRank - y[1].paintRank).slice(0, 3).map(([a, t]) => `${a} ${t.paint}`).join(', ');
  say(`  zones: ${days.length} days looked at, ${due.length} games due, ${added} read; ${record.seen.length} games on file through ${record.through ?? 'none'}, ${Object.keys(record.players).length} players, ${count} teams ranked${top ? `; fewest paint points allowed: ${top}` : ''}${due.length > todo.length ? `; ${due.length - todo.length} left for the next run` : ''}`);
  return record;
}

/** One KV value by key, parsed, or null when it is not there. */
export async function readKv(key) {
  const { namespace, token, account } = kvConfig();
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/storage/kv/namespaces/${namespace}/values/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`KV read failed: HTTP ${res.status}`);
  return res.json();
}

export const etDate = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);

/**
 * The game logs behind the open Pixel's Picks tickets, refreshed so the
 * worker grades them on its next tick rather than after the morning
 * bundle: the pending legs from today's and yesterday's records
 * (worker/src/trend-picks.js keys them trendpicks:<date>), their
 * players' logs pulled fresh and written back into the team records.
 */
async function refreshTicketLogs(league, now) {
  const wanted = new Map();
  for (const date of [etDate(now), etDate(now - 864e5)]) {
    const record = await readKv(`trendpicks:${date}`).catch((e) => { say(`  ! ${e.message}`); return null; });
    for (const bet of record?.bets ?? []) {
      if (bet.status !== 'pending') continue;
      for (const leg of bet.legs ?? []) {
        if (leg.result != null || leg.sportKey !== league.sportKey || !leg.athleteId || !leg.team) continue;
        const team = String(leg.team).toUpperCase();
        if (!wanted.has(team)) wanted.set(team, new Set());
        wanted.get(team).add(String(leg.athleteId));
      }
    }
  }
  if (!wanted.size) { say('no open tickets to refresh'); return; }
  const entries = [];
  for (const [team, ids] of wanted) {
    const record = await readKv(bundleKey(league.sportKey, team)).catch(() => null);
    if (!Array.isArray(record?.players)) { say(`  ! ${team}: no team record to refresh`); continue; }
    let refreshed = 0;
    for (const id of ids) {
      const player = record.players.find((p) => String(p.id) === id);
      if (!player) continue;
      const current = await getJson(`${league.gamelog}/${id}/gamelog`);
      const priorKey = current ? league.prior(current) : null;
      const prior = priorKey ? await getJson(`${league.gamelog}/${id}/gamelog?season=${priorKey}`) : null;
      const log = mergeLogs(trimLog(current), trimLog(prior));
      if (!log) continue;
      player.log = log;
      refreshed++;
    }
    say(`  ${team}: ${refreshed} of ${ids.size} open-ticket logs refreshed`);
    if (refreshed) entries.push({ key: bundleKey(league.sportKey, team), value: { ...record, refreshedAt: now } });
  }
  if (!entries.length) return;
  if (DRY) { say(`  (dry run) would write ${entries.length} team records`); return; }
  await writeKv(entries);
}

/**
 * The open tickets' legs, graded off the box score (worker/src/boxscore.js):
 * each leg's game from the day's scoreboard once it is final, the
 * player's line from its summary, written under boxKey for the worker's
 * grader. A player missing from a final box, or listed did-not-play, is
 * written as a no-show so the leg voids now rather than 36 hours on.
 */
async function gradeTicketBoxes(league, now) {
  const legs = [];
  for (let i = 0; i < 3; i++) {
    const date = etDate(now - i * 864e5);
    const record = await readKv(`trendpicks:${date}`).catch((e) => { say(`  ! ${e.message}`); return null; });
    for (const bet of record?.bets ?? []) {
      if (bet.status !== 'pending') continue;
      for (const leg of bet.legs ?? []) {
        if (leg.result != null || leg.sportKey !== league.sportKey || !leg.athleteId || !leg.team || !leg.gameDate || !leg.statKey) continue;
        if (now < (leg.commenceMs ?? 0) + 2 * 3.6e6) continue;
        legs.push(leg);
      }
    }
  }
  if (!legs.length) { say('no open legs past tip-off to grade off the box'); return; }
  const byDate = new Map();
  for (const leg of legs) { if (!byDate.has(leg.gameDate)) byDate.set(leg.gameDate, []); byDate.get(leg.gameDate).push(leg); }
  const entries = [];
  for (const [gameDate, dayLegs] of byDate) {
    const scoreboard = await getJson(`${league.site}/scoreboard?dates=${gameDate.replaceAll('-', '')}`);
    if (!scoreboard) { say(`  ! ${gameDate}: no scoreboard`); continue; }
    const existing = (await readKv(boxKey(league.sportKey, gameDate)).catch(() => null)) ?? { sportKey: league.sportKey, gameDate, legs: {} };
    const summaries = new Map();
    let wrote = 0;
    for (const leg of dayLegs) {
      const k = boxLegKey(leg.athleteId, leg.statKey);
      if (existing.legs[k]) continue;
      const event = findBoxEvent(scoreboard, leg.team);
      if (!event) { say(`  ${leg.playerName}: ${leg.team} not on the ${gameDate} scoreboard`); continue; }
      if (!eventFinal(event)) { say(`  ${leg.playerName}: ${event.name ?? event.id} not final`); continue; }
      if (!summaries.has(event.id)) summaries.set(event.id, await getJson(`${league.site}/summary?event=${event.id}`));
      const summary = summaries.get(event.id);
      if (!summary?.boxscore) { say(`  ! ${event.id}: no box score`); continue; }
      const line = boxLine(summary, leg.athleteId);
      const value = boxActual(line, league.sportKey, leg.statKey);
      if (!line.dnp && value == null) { say(`  ${leg.playerName}: box has no ${leg.statKey}`); continue; }
      existing.legs[k] = { value: line.dnp ? null : value, dnp: line.dnp, reason: line.reason ?? null, eventId: String(event.id), at: now };
      wrote++;
      say(`  ${leg.playerName} ${leg.statKey}: ${line.dnp ? `no show (${line.reason})` : value}`);
    }
    if (wrote) entries.push({ key: boxKey(league.sportKey, gameDate), value: { ...existing, at: now } });
  }
  if (!entries.length) return;
  if (DRY) { say(`  (dry run) would write ${entries.length} box records`); return; }
  await writeKv(entries);
}

/** ESPN's core API for a league, from its site path: sports/basketball/nba becomes sports/basketball/leagues/nba. */
const coreBase = (league) => { const m = /\/sports\/([^/]+)\/([^/]+)$/.exec(league.site); return m ? `https://sports.core.api.espn.com/v2/sports/${m[1]}/leagues/${m[2]}` : null; };
/** How far out a posted lineup is looked for: the NBA posts starters about half an hour before tip, soccer an hour. */
const LINEUP_LEAD_MS = 2 * 3600e3;
/** The roles record outlives a quiet week (the All-Star break): two weeks, not the bundle's three days. */
const ROLES_TTL = 14 * 86400;

/**
 * Who starts (worker/src/espn-bundle.js's roles record), kept current
 * through the day (2026-11-08 direction: "ensure the starters are
 * accurate daily"): yesterday's and today's scoreboards; every game in
 * play or final read once from its box score (source box); every game
 * still to come inside two hours read from both sides' core-API rosters
 * on every pass, which carry the posted lineup before tip (source
 * lineup). Entries lie over the record by athlete, the newest game
 * winning, so today's lineup replaces last game's box and the box at tip
 * replaces the lineup. A team that has not played keeps its last entry;
 * games older than a month and players unseen for six weeks fall off. A
 * league whose box carries no flag writes nothing.
 */
export async function recordRoles(league, now) {
  const key = rolesKey(league.sportKey);
  const existing = (await readKv(key).catch(() => null)) ?? {};
  const games = { ...(existing.games ?? {}) };
  const players = { ...(existing.players ?? {}) };
  const events = new Map();
  for (const d of [etDate(now - 864e5), etDate(now)]) {
    const sb = await getJson(`${league.site}/scoreboard?dates=${d.replace(/-/g, '')}`);
    for (const e of sb?.events ?? []) if (e?.id) events.set(String(e.id), e);
  }
  const stateOf = (e) => { const st = e?.competitions?.[0]?.status?.type ?? e?.status?.type; return st?.completed ? 'post' : st?.state ?? 'pre'; };
  const lay = (p, e, source) => {
    const prev = players[p.id];
    if (prev?.date && e.date && Date.parse(prev.date) > Date.parse(e.date)) return false;
    players[p.id] = { name: p.name, team: p.team, starter: p.starter, eventId: String(e.id), date: e.date ?? null, source };
    return true;
  };
  // The box score, once per game in play or final.
  const fresh = [...events.values()].filter((e) => stateOf(e) !== 'pre' && !games[String(e.id)]);
  let read = 0; let tagged = 0;
  for (const e of fresh) {
    const summary = await getJson(`${league.site}/summary?event=${e.id}`);
    const entries = startersFromSummary(summary);
    if (!entries.length) { if (summary) games[String(e.id)] = { at: now, date: e.date ?? null, none: true }; continue; }
    read++;
    for (const p of entries) if (lay(p, e, 'box')) tagged++;
    games[String(e.id)] = { at: now, date: e.date ?? null };
  }
  // The posted lineup, every pass, for each game still to come inside the lead.
  const soon = [...events.values()].filter((e) => stateOf(e) === 'pre' && e.date && Date.parse(e.date) - now < LINEUP_LEAD_MS && Date.parse(e.date) > now - 3600e3);
  const core = coreBase(league);
  let lineups = 0; let posted = 0;
  for (const e of core && league.lineups !== false ? soon : []) {
    for (const c of e.competitions?.[0]?.competitors ?? []) {
      const teamId = c?.team?.id; const abbr = c?.team?.abbreviation ?? null;
      if (!teamId) continue;
      const roster = await getJson(`${core}/events/${e.id}/competitions/${e.id}/competitors/${teamId}/roster`);
      const entries = startersFromRoster(roster);
      if (!entries.length) continue;
      lineups++;
      for (const p of entries) if (lay({ ...p, team: abbr }, e, 'lineup')) posted++;
    }
  }
  for (const [id, g] of Object.entries(games)) if ((g?.at ?? 0) < now - 30 * 864e5) delete games[id];
  for (const [id, p] of Object.entries(players)) if (p?.date && Date.parse(p.date) < now - 45 * 864e5) delete players[id];
  const starters = Object.values(players).filter((p) => p.starter).length;
  const summary = { games: fresh.length, boxes: read, tagged, soon: soon.length, lineups, posted, players: Object.keys(players).length, starters };
  say(`roles: ${fresh.length} new game${fresh.length === 1 ? '' : 's'}, ${read} with starter flags, ${tagged} players tagged; ${soon.length} inside the lead, ${lineups} lineup${lineups === 1 ? '' : 's'} posted, ${posted} players; ${summary.players} on record, ${starters} starters`);
  if ((!fresh.length && !lineups) || DRY) return summary;
  await writeKv([{ key, value: { sportKey: league.sportKey, builtAt: now, games, players } }], ROLES_TTL);
  return summary;
}

/** The leagues whose spread says something about a prop (a hockey puck line and a soccer handicap do not), and the one with a depth chart. */
const CONTEXT_LINES = new Set(['basketball_nba', 'americanfootball_nfl']);
const CONTEXT_DEPTH = new Set(['americanfootball_nfl']);
const DEPTH_EVERY_MS = 3 * 3600e3;
const CONTEXT_TTL = 3 * 86400;

/**
 * The game context for the Slip Check's viability read (2026-11-12
 * direction: "is there blowout potential for the game ... are they not
 * the primary player for that position"): each coming game's spread and
 * total by team from the scoreboard, and the NFL's depth charts, in one
 * record per league (worker/src/espn-bundle.js contextKey). The lines are
 * read every call; the depth charts every few hours, a team at a time.
 */
export async function recordContext(league, now, { teams = null } = {}) {
  const wantsLines = CONTEXT_LINES.has(league.sportKey);
  const wantsDepth = CONTEXT_DEPTH.has(league.sportKey);
  if (!wantsLines && !wantsDepth) return null;
  const key = contextKey(league.sportKey);
  const existing = (await readKv(key).catch(() => null)) ?? {};
  let lines = {};
  if (wantsLines) {
    // The NFL's scoreboard is the week's; the others are read by the day, today and tomorrow in the East.
    const boards = wantsDepth ? [await getJson(`${league.site}/scoreboard`)] : await Promise.all([etDate(now), etDate(now + 864e5)].map((d) => getJson(`${league.site}/scoreboard?dates=${d.replace(/-/g, '')}`)));
    // The nearer game wins when a team shows on both days.
    const abbrOf = (team) => espnAbbr(league.sportKey, team?.displayName) ?? team?.abbreviation ?? null;
    for (const sb of boards.reverse()) Object.assign(lines, linesFromScoreboard(sb, { abbrOf }));
  }
  let depth = existing.depth ?? {};
  let depthAt = existing.depthAt ?? null;
  if (wantsDepth && (!depthAt || now - depthAt >= DEPTH_EVERY_MS)) {
    const list = teams ?? await leagueTeams(league);
    const next = {};
    await pool(list.filter((t) => t.id), async (team) => {
      const chart = await getJson(`${league.site}/teams/${team.id}/depthcharts`);
      for (const p of depthFromChart(chart, team.abbr)) next[p.id] = { name: p.name, team: p.team, pos: p.pos, rank: p.rank };
    });
    // A pass ESPN refused keeps the chart it had.
    if (Object.keys(next).length) { depth = next; depthAt = now; }
  }
  const big = Object.values(lines).filter((l) => Number.isFinite(l.spread) && l.spread <= -10).length;
  say(`context: ${Object.keys(lines).length / 2} game${Object.keys(lines).length === 2 ? '' : 's'} with a line, ${big} favored by ten or more${wantsDepth ? `; depth chart ${Object.keys(depth).length} players${depthAt === now ? ' (read now)' : ''}` : ''}`);
  if (DRY) return { lines, depth };
  await writeKv([{ key, value: { sportKey: league.sportKey, builtAt: now, lines, depth, depthAt } }], CONTEXT_TTL);
  return { lines, depth };
}

function kvConfig() {
  const toml = readFileSync(new URL('../worker/wrangler.toml', import.meta.url), 'utf8');
  const block = /\[\[kv_namespaces\]\][\s\S]*?binding\s*=\s*"POTD_KV"[\s\S]*?id\s*=\s*"([0-9a-f]+)"/.exec(toml);
  if (!block) throw new Error('POTD_KV namespace id not found in worker/wrangler.toml');
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) throw new Error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are required (or pass --dry-run)');
  return { namespace: block[1], token, account };
}

export async function writeKv(entries, ttl = TTL_SECONDS) {
  const { namespace, token, account } = kvConfig();
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/storage/kv/namespaces/${namespace}/bulk`;
  for (let i = 0; i < entries.length; i += 20) {
    const batch = entries.slice(i, i + 20).map((e) => ({ key: e.key, value: JSON.stringify(e.value), expiration_ttl: ttl }));
    const res = await fetch(url, { method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(batch) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body?.success === false) throw new Error(`KV write failed: HTTP ${res.status} ${JSON.stringify(body?.errors ?? body).slice(0, 300)}`);
    say(`  wrote ${batch.length} keys (${(batch.reduce((n, b) => n + b.value.length, 0) / 1e6).toFixed(2)} MB)`);
  }
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
const now = Date.now();
let failed = false;
for (const [name, league] of Object.entries(LEAGUES)) {
  if (ONLY && ONLY !== name) continue;
  say(`\n=== ${name.toUpperCase()} (${league.sportKey}) ===`);
  const teams = await leagueTeams(league);
  say(`teams: [${teams.map((t) => t.abbr.toUpperCase()).join(',')}]`);
  if (!teams.length) { failed = true; say('  ! no teams: the league list did not load'); continue; }
  if (INJURIES_ONLY) {
    const players = {};
    await pool(teams, async (team) => Object.assign(players, injuryEntries(league, team, await rosterOf(league, team))));
    say(`${Object.keys(players).length} players on the injury report`);
    if (!DRY) { try { await writeKv([{ key: injuriesKey(league.sportKey), value: { sportKey: league.sportKey, builtAt: now, players } }]); } catch (e) { failed = true; say(`  ! ${e.message}`); } }
    try { await refreshTicketLogs(league, now); } catch (e) { say(`  ! ticket logs: ${e.message}`); }
    try { await gradeTicketBoxes(league, now); } catch (e) { say(`  ! box scores: ${e.message}`); }
    try { await recordRoles(league, now); } catch (e) { say(`  ! roles: ${e.message}`); }
    try { await recordContext(league, now, { teams }); } catch (e) { say(`  ! context: ${e.message}`); }
    continue;
  }
  const records = [];
  for (const team of teams) records.push(await buildTeam(league, team, now));
  const entries = records.map(({ injuries, ...r }) => ({ key: bundleKey(league.sportKey, r.team), value: r }));
  entries.push({ key: injuriesKey(league.sportKey), value: { sportKey: league.sportKey, builtAt: now, players: Object.assign({}, ...records.map((r) => r.injuries)) } });
  entries.push({ key: bundleIndexKey(league.sportKey), value: { sportKey: league.sportKey, builtAt: now, teams: records.map((r) => r.team), players: records.reduce((n, r) => n + r.players.length, 0) } });
  // Every player in the league, light enough for the Players tab to search as the user types (worker/src/player-search.js).
  const headshot = league.sportKey === 'americanfootball_nfl' ? nflHeadshotUrl : league.sportKey === 'icehockey_nhl' ? nhlHeadshotUrl : league.byId ? soccerHeadshotUrl : (id) => basketballHeadshotUrl(league.sportKey, id);
  entries.push({ key: playersIndexKey(league.sportKey), value: { sportKey: league.sportKey, builtAt: now, players: records.flatMap((r) => r.players.map((p) => ({ id: p.id, name: p.name, team: r.team, position: p.position ?? null, headshot: headshot(p.id) }))) } });
  // The matchup read (worker/src/matchup.js): what each defence allows each position against those players' usual, from the logs just
  // pulled; and for the NBA where every player's points come from and what each team allows there, from the games' own summaries.
  const table = defenceTable(records, league.sportKey, now);
  if (table) { entries.push({ key: defenceKey(league.sportKey), value: table }); say(`  defence by position: ${Object.entries(table.stats).map(([k, g]) => `${k} ${Object.values(g).reduce((n, t) => n + Object.keys(t).length, 0)}`).join(', ')}`); }
  const size = entries.reduce((n, e) => n + JSON.stringify(e.value).length, 0);
  say(`${records.length} team records, ${(size / 1e6).toFixed(2)} MB`);
  if (DRY) continue;
  try { await writeKv(entries); } catch (e) { failed = true; say(`  ! ${e.message}`); }
  // The zones record is the season so far, added to a day at a time: kept far longer than the daily records, so a few missed runs cost nothing.
  if (league.sportKey === 'basketball_nba') {
    try { await writeKv([{ key: zonesKey(league.sportKey), value: await updateZones(league, await readKv(zonesKey(league.sportKey)).catch(() => null), now) }], ZONES_TTL); } catch (e) { say(`  ! zones: ${e.message}`); }
  }
  try { await recordRoles(league, now); } catch (e) { say(`  ! roles: ${e.message}`); }
  try { await recordContext(league, now, { teams }); } catch (e) { say(`  ! context: ${e.message}`); }
}
if (failed) process.exit(1);
}
