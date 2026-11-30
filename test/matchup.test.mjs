/**
 * The matchup read (worker/src/matchup.js): where a basket was taken, the season's zones record, what a defence
 * allows by zone and against a position, and the amber flag when a line's side runs into the wrong one.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { zoneOfShot, gameZones, addGame, emptyZones, zoneRanks, scoringMix, zoneFlags, groupOf, defenceTable, defenceFlags, matchupFlags, MATCHUP, LANE_DEPTH } from '../worker/src/matchup.js';
import { lineupFlags } from '../worker/src/line-check.js';
import { lineVerdict } from '../docs/line-check.js';

const shot = (kind, value, x, y, over = {}) => ({ shootingPlay: true, scoringPlay: value > 0, scoreValue: value, pointsAttempted: over.attempted ?? (value === 3 ? 3 : 2), type: { text: kind }, coordinate: { x, y }, team: { id: over.team ?? '5' }, participants: [{ athlete: { id: over.by ?? '100' } }], ...over.extra });

test('a shot is placed by where it was taken: the lane, the rest inside the arc, a three, the line', () => {
  assert.equal(zoneOfShot(shot('Cutting Dunk Shot', 2, 25, 1)), 'paint');
  assert.equal(zoneOfShot(shot('Driving Floating Jump Shot', 2, 30, LANE_DEPTH)), 'paint', 'the edge of the lane');
  assert.equal(zoneOfShot(shot('Jump Shot', 2, 10, 5)), 'mid', 'a baseline jumper, outside the lane');
  assert.equal(zoneOfShot(shot('Pullup Jump Shot', 2, 25, 17)), 'mid', 'past the free throw line');
  assert.equal(zoneOfShot(shot('Jump Shot', 3, 25, 25)), 'three');
  assert.equal(zoneOfShot(shot('Jump Shot', 0, 3, 2, { attempted: 3 })), 'three', 'a missed three is still a three');
  assert.equal(zoneOfShot(shot('Free Throw - 1 of 2', 1, -214748340, -214748365)), 'ft');
  // No spot on the floor: the kind of shot says it.
  assert.equal(zoneOfShot({ shootingPlay: true, scoreValue: 2, type: { text: 'Layup Shot Putback' } }), 'paint');
  assert.equal(zoneOfShot({ shootingPlay: true, scoreValue: 2, type: { text: 'Turnaround Jump Shot' } }), 'mid');
  assert.equal(zoneOfShot({ type: { text: 'Defensive Rebound' } }), null);
});

const summary = () => ({
  boxscore: { teams: [
    { team: { id: '5', abbreviation: 'CLE' }, statistics: [{ name: 'pointsInPaint', displayValue: '6' }, { name: 'threePointFieldGoalsMade-threePointFieldGoalsAttempted', displayValue: '1-3' }] },
    { team: { id: '14', abbreviation: 'Mia' }, statistics: [{ name: 'pointsInPaint', displayValue: '2' }, { name: 'threePointFieldGoalsMade-threePointFieldGoalsAttempted', displayValue: '2-5' }] },
  ] },
  plays: [
    shot('Dunk Shot', 2, 25, 1, { by: '100' }), shot('Layup Shot', 2, 24, 2, { by: '100' }), shot('Hook Shot', 2, 27, 6, { by: '101' }),
    shot('Jump Shot', 2, 8, 12, { by: '100' }), shot('Jump Shot', 3, 25, 26, { by: '101' }), shot('Free Throw - 1 of 1', 1, 0, 0, { by: '100' }),
    shot('Jump Shot', 0, 20, 20, { by: '100' }), { type: { text: 'Timeout' } },
    shot('Layup Shot', 2, 25, 1, { by: '200', team: '14' }), shot('Jump Shot', 3, 40, 22, { by: '200', team: '14' }), shot('Jump Shot', 3, 10, 24, { by: '201', team: '14' }),
  ],
});

test('a game is read into each player\'s points by zone and each team\'s numbers; the season\'s record counts a game once', () => {
  const g = gameZones(summary());
  assert.deepEqual(g.players, { 100: [4, 2, 0, 1], 101: [2, 0, 3, 0], 200: [2, 0, 3, 0], 201: [0, 0, 3, 0] });
  assert.deepEqual(g.teams, { CLE: { paint: 6, threes: 1, pts: 12 }, MIA: { paint: 2, threes: 2, pts: 8 } });
  assert.equal(gameZones({ boxscore: { teams: [] }, plays: [] }), null);
  assert.equal(gameZones({ ...summary(), plays: [] }), null, 'no play by play: nothing to place');
  const rec = emptyZones('basketball_nba', 2027);
  assert.equal(addGame(rec, '900', g), true);
  assert.equal(addGame(rec, '900', g), false, 'the same game again is not counted twice');
  assert.equal(addGame(rec, '901', null), false);
  assert.deepEqual(rec.players['100'], [1, 4, 2, 0, 1]);
  // What a team allows is what the other one scored against it.
  assert.deepEqual([rec.allowed.CLE, rec.allowed.MIA], [[1, 2, 2, 8], [1, 6, 1, 12]]);
  assert.deepEqual(rec.seen, ['900']);
});

/** A zones record with thirty teams: paint points allowed a game from 36 (T01) up to 65 (T30), threes the other way round. */
function league({ players = {} } = {}) {
  const allowed = {};
  for (let i = 1; i <= 30; i++) allowed[`T${String(i).padStart(2, '0')}`] = [10, (35 + i) * 10, (16 - i * 0.2) * 10, 1100];
  return { ...emptyZones('basketball_nba', 2027), builtAt: Date.now(), allowed, players };
}
const row = (over = {}) => ({ sportKey: 'basketball_nba', athleteId: '7', playerName: 'Cooper Flagg', team: 'DAL', opponent: 'T01', statKey: 'points', statLabel: 'Pts', side: 'over', point: 17.5, ...over });
// 12 games, 240 points, 204 of them from the field: 71% of those in the paint, 6% mid, 24% from three; 15% of all his points at the line.
const flagg = { 7: [12, 144, 12, 48, 36] };

test('where a player scores, set against what the opponent allows there: amber on the side it works against', () => {
  const zones = league({ players: flagg });
  const { teams, count } = zoneRanks(zones);
  assert.deepEqual([count, teams.T01.paintRank, teams.T01.paint, teams.T30.paintRank, teams.T30.threesRank], [30, 1, 36, 30, 1]);
  const mix = scoringMix(zones, '7');
  assert.deepEqual([mix.games, mix.points, Math.round(mix.paint * 100), Math.round(mix.three * 100), Math.round(mix.ft * 100)], [12, 20, 71, 24, 15]);
  assert.equal(scoringMix(league({ players: { 7: [MATCHUP.playerGames - 1, 100, 0, 0, 0] } }), '7'), null, 'too few games to say where he scores');

  // The owner's case: most of his points at the basket, against the team that allows the fewest there.
  const [f] = zoneFlags(row(), zones);
  assert.deepEqual([f.key, f.tone, f.title], ['matchup:paint', 'warn', 'Tough matchup at the basket']);
  assert.equal(f.text, 'Cooper Flagg gets 71% of his points from the field in the paint, and T01 allow the fewest paint points in the league (36 a game). Weigh it before the over.');
  assert.match(zoneFlags(row({ opponent: 'T03' }), zones)[0].text, /T03 allow the 3rd-fewest paint points in the league \(38 a game\)/);
  // The same matchup on an under is in its favour, and said as that.
  const [u] = zoneFlags(row({ side: 'under' }), zones);
  assert.deepEqual([u.tone, /in the under's favour\.$/.test(u.text)], ['info', true]);
  // A soft interior: in an over's favour, against an under.
  const [s] = zoneFlags(row({ opponent: 'T30' }), zones);
  assert.deepEqual([s.key, s.tone, s.title], ['matchup:paint', 'info', 'Soft matchup at the basket']);
  assert.match(s.text, /T30 allow the most paint points in the league \(65 a game\)\. That is in the over's favour\.$/);
  assert.equal(zoneFlags(row({ opponent: 'T29', side: 'under' }), zones)[0].tone, 'warn');
  // Neither end of the league, a line that is not points, a player who lives outside, a player with nothing on file: nothing said.
  assert.deepEqual(zoneFlags(row({ opponent: 'T15' }), zones), []);
  assert.deepEqual(zoneFlags(row({ statKey: 'rebounds' }), zones), []);
  assert.deepEqual(zoneFlags(row({ athleteId: '8', opponent: 'T15' }), league({ players: { 8: [12, 40, 20, 140, 40] } })).map((x) => x.key), [], 'a shooter against a team mid-table from three');
  assert.deepEqual(zoneFlags(row({ athleteId: '9' }), zones), []);
  assert.deepEqual(zoneFlags(row(), null), []);
  assert.deepEqual(zoneFlags(row({ sportKey: 'americanfootball_nfl' }), zones), []);
  // A shooter against the team that allows the fewest threes; and a threes line needs no word on where he scores.
  const shooter = league({ players: { 8: [12, 40, 20, 140, 40] } });
  const [t] = zoneFlags(row({ athleteId: '8', playerName: 'Klay Thompson', opponent: 'T30' }), shooter);
  assert.deepEqual([t.key, t.tone], ['matchup:three', 'warn']);
  assert.match(t.text, /^Klay Thompson gets 70% of his points from the field on threes\. T30 allow the fewest made threes in the league \(10 a game\)\./);
  assert.equal(zoneFlags(row({ athleteId: '9', statKey: 'threes', opponent: 'T30' }), shooter)[0].text, 'T30 allow the fewest made threes in the league (10 a game). Weigh it before the over.');
  // Pra, pr and pa are points lines too.
  assert.equal(zoneFlags(row({ statKey: 'pra' }), zones).length, 1);
});

/** A basketball game log the way the bundle keeps one: minutes, points, rebounds, assists, by game, with the opponent. */
const log = (games) => ({
  names: ['minutes', 'points', 'totalRebounds', 'assists'], labels: ['MIN', 'PTS', 'REB', 'AST'],
  events: Object.fromEntries(games.map((g, i) => [`e${g.opp}${i}`, { gameDate: new Date(Date.UTC(2026, 10, 1 + i)).toISOString(), opponent: { abbreviation: g.opp }, atVs: 'vs' }])),
  seasonTypes: [{ displayName: '2026-27 Regular Season', categories: [{ events: games.map((g, i) => ({ eventId: `e${g.opp}${i}`, stats: ['30', String(g.pts), String(g.reb ?? 5), String(g.ast ?? 4)] })) }] }],
});

test('what a defence allows a position is its players\' numbers that day over their usual, and only real roles count', () => {
  assert.deepEqual(['PG', 'SG', 'SF', 'PF', 'C', 'G', 'F', null].map((p) => groupOf('basketball_nba', p)), ['G', 'G', 'F', 'F', 'C', 'G', 'F', null]);
  assert.deepEqual(['QB', 'RB', 'FB', 'WR', 'TE', 'K'].map((p) => groupOf('americanfootball_nfl', p)), ['QB', 'RB', 'RB', 'WR', 'TE', null]);
  // A guard who averages 20: 10 against AAA (twice), 25 against the rest. A forward the same way round. A bench guard is not counted.
  const guard = { id: '1', position: 'PG', log: log([{ opp: 'AAA', pts: 10 }, { opp: 'AAA', pts: 10 }, { opp: 'BBB', pts: 25 }, { opp: 'BBB', pts: 25 }, { opp: 'CCC', pts: 25 }, { opp: 'CCC', pts: 25 }]) };
  const bench = { id: '2', position: 'SG', log: log([{ opp: 'AAA', pts: 9 }, { opp: 'AAA', pts: 2 }, { opp: 'BBB', pts: 2 }, { opp: 'BBB', pts: 2 }, { opp: 'CCC', pts: 2 }, { opp: 'CCC', pts: 2 }]) };
  const few = { id: '3', position: 'PG', log: log([{ opp: 'AAA', pts: 40 }, { opp: 'BBB', pts: 40 }]) };
  const table = defenceTable([{ team: 'ZZZ', players: [guard, bench, few] }], 'basketball_nba', 1);
  assert.deepEqual(table.stats.points.G, { AAA: [0.5, 2], BBB: [1.25, 2], CCC: [1.25, 2] });
  assert.equal(table.stats.points.F, undefined);
  assert.ok('rebounds' in table.stats && 'pra' in table.stats);
  assert.equal(defenceTable([], 'icehockey_nhl'), null);
});

/** A table with thirty teams against guards in assists: T01 holds them to 80% of their usual, T30 gives them 120%. */
function table(stat = 'assists', group = 'G', n = 40) {
  const teams = {}; for (let i = 1; i <= 30; i++) teams[`T${String(i).padStart(2, '0')}`] = [Math.round((0.8 + (i - 1) * (0.4 / 29)) * 1000) / 1000, n];
  return { v: 1, sportKey: 'basketball_nba', builtAt: Date.now(), stats: { [stat]: { [group]: teams } } };
}

test('against his kind: a defence at one end of the league for his position in this stat is said, amber on the side it works against', () => {
  const r = row({ statKey: 'assists', statLabel: 'Ast', playerName: 'Jalen Brunson' });
  const [f] = defenceFlags(r, table(), 'PG');
  assert.deepEqual([f.key, f.tone, f.title], ['matchup:defence', 'warn', 'Tough matchup: T01 against guards']);
  assert.equal(f.text, 'T01 hold opposing guards to 80% of their usual ast, the toughest in the league (40 player games). Weigh it before the over.');
  assert.equal(defenceFlags({ ...r, side: 'under' }, table(), 'PG')[0].tone, 'info');
  const [s] = defenceFlags({ ...r, opponent: 'T29' }, table(), 'SG');
  assert.deepEqual([s.tone, s.title], ['info', 'Soft matchup: T29 against guards']);
  assert.match(s.text, /^T29 give opposing guards 119% of their usual ast, the 2nd-softest in the league/);
  assert.equal(defenceFlags({ ...r, opponent: 'T29', side: 'under' }, table(), 'SG')[0].tone, 'warn');
  // The middle of the league, another position, a stat not on file, too few player games, too few teams: nothing.
  assert.deepEqual(defenceFlags({ ...r, opponent: 'T12' }, table(), 'PG'), []);
  assert.deepEqual(defenceFlags(r, table(), 'C'), []);
  assert.deepEqual(defenceFlags({ ...r, statKey: 'blocks' }, table(), 'PG'), []);
  assert.deepEqual(defenceFlags(r, table('assists', 'G', MATCHUP.sample - 1), 'PG'), []);
  assert.deepEqual(defenceFlags(r, null, 'PG'), []);
  // The NFL the same way: a quarterback's passing yards against the stingiest pass defence.
  const nfl = { ...table('passYds', 'QB'), sportKey: 'americanfootball_nfl' };
  const [q] = defenceFlags({ sportKey: 'americanfootball_nfl', statKey: 'passYds', statLabel: 'Pass Yds', side: 'over', opponent: 'T02', playerName: 'A Quarterback' }, nfl, 'QB');
  assert.deepEqual([q.tone, q.title], ['warn', 'Tough matchup: T02 against quarterbacks']);
});

test('the two reads together, from what is on file: one word on the same points, nothing from an old record, and it reaches the line check as amber', async () => {
  const zones = league({ players: flagg });
  const defence = table('points', 'F');
  const both = await matchupFlags({}, row(), { position: 'SF', deps: { zones, defence } });
  assert.deepEqual(both.map((f) => f.key), ['matchup:paint'], 'where he scores stands for the position\'s average on a points line');
  const reb = await matchupFlags({}, row({ statKey: 'rebounds', statLabel: 'Reb' }), { position: 'SF', deps: { zones, defence: table('rebounds', 'F') } });
  assert.deepEqual(reb.map((f) => f.key), ['matchup:defence']);
  assert.deepEqual(await matchupFlags({}, row(), { position: 'SF', deps: { zones: { ...zones, builtAt: Date.now() - 6 * 86400e3 }, defence: null } }), [], 'a record days old says nothing of tonight');
  assert.deepEqual(await matchupFlags({}, row({ opponent: null }), { deps: { zones, defence } }), []);
  assert.deepEqual(await matchupFlags({}, row({ sportKey: 'icehockey_nhl' }), { deps: { zones, defence } }), []);
  // From KV, as the worker reads it.
  const store = new Map([['espn:basketball_nba:zones', JSON.stringify(zones)]]);
  const env = { POTD_KV: { get: async (k) => store.get(k) ?? null } };
  assert.deepEqual((await matchupFlags(env, row(), { position: 'SF' })).map((f) => f.key), ['matchup:paint']);
  // In the line check: the player's position comes from his team's record, and one amber flag is "look twice", never a trap.
  const flags = await lineupFlags(env, row(), {}, { deps: { team: async () => ({ players: [{ id: '7', name: 'Cooper Flagg', position: 'SF', log: null }] }), report: async () => ({ players: {} }), context: async () => null } });
  assert.deepEqual(flags.map((f) => [f.key, f.tone]), [['matchup:paint', 'warn']]);
  assert.equal(lineVerdict(flags, { tooGood: false }).key, 'careful');
});
