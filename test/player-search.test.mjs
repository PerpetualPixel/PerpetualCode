/**
 * The Players tab's worker side (worker/src/player-search.js): the stat
 * list per league, the runner's player index, and one player's game log
 * at a stat from the ESPN bundle, with the season type on every row.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playerStats, getPlayerIndex, getPlayerLog } from '../worker/src/player-search.js';
import { bundleKey, playersIndexKey } from '../worker/src/espn-bundle.js';
import { nflWeek, nflWeekDates } from '../docs/trends.js';

const log = {
  names: ['minutes', 'points', 'totalRebounds'], labels: ['MIN', 'PTS', 'REB'], displayNames: ['Minutes', 'Points', 'Rebounds'],
  seasonTypes: [
    { displayName: '2026-27 Regular Season', categories: [{ events: [{ eventId: 'e1', stats: ['34', '22', '5'] }, { eventId: 'e2', stats: ['30', '18', '7'] }] }] },
    { displayName: '2025-26 Postseason', categories: [{ events: [{ eventId: 'e3', stats: ['38', '31', '9'] }] }] },
  ],
  events: { e1: { gameDate: '2026-10-25T00:00Z', opponent: { abbreviation: 'LAL' }, atVs: 'vs', gameResult: 'W', score: '110-100' }, e2: { gameDate: '2026-10-23T00:00Z', opponent: { abbreviation: 'DEN' }, atVs: '@', gameResult: 'L', score: '99-104' }, e3: { gameDate: '2026-05-01T00:00Z', opponent: { abbreviation: 'LAL' }, atVs: '@', gameResult: 'W', score: '120-110' } },
};
const store = new Map([
  [bundleKey('basketball_nba', 'POR'), JSON.stringify({ sportKey: 'basketball_nba', team: 'POR', builtAt: 1, players: [{ id: '3995', name: 'Jrue Holiday', position: 'G', injuries: [{ status: 'Day-To-Day', detail: 'Knee' }], log }] })],
  [playersIndexKey('basketball_nba'), JSON.stringify({ sportKey: 'basketball_nba', builtAt: 1, players: [{ id: '3995', name: 'Jrue Holiday', team: 'POR', position: 'G', headshot: 'x' }] })],
]);
const env = { POTD_KV: { async get(k) { return store.get(k) ?? null; } } };

test('each league lists its stats once, by the plain market name', () => {
  const nba = playerStats('basketball_nba');
  assert.deepEqual(nba.find((s) => s.key === 'points'), { key: 'points', label: 'Points', short: 'Pts' });
  assert.equal(nba.filter((s) => s.key === 'points').length, 1, 'the alternate market does not repeat the stat');
  assert.ok(playerStats('americanfootball_nfl').some((s) => s.key === 'recYds' && s.label === 'Receiving Yards'));
  assert.deepEqual(playerStats('icehockey_nhl').map((s) => s.key), ['shots', 'points', 'assists', 'goals', 'saves'], 'the NHL searches on shots, points, assists, goals and saves');
  assert.deepEqual(playerStats('soccer_epl').map((s) => s.key), ['shots', 'shotsOnTarget', 'assists', 'goals']);
  assert.deepEqual(playerStats('baseball_mlb'), []);
});

test('the index is the runner\'s, and a player\'s log at a stat carries every season with its type, most recent first', async () => {
  assert.equal((await getPlayerIndex(env, 'basketball_nba')).players[0].name, 'Jrue Holiday');
  assert.deepEqual((await getPlayerIndex(env, 'americanfootball_nfl')).players, []);
  const out = await getPlayerLog(env, 'basketball_nba', 'por', '3995', 'points');
  assert.deepEqual(out.player, { id: '3995', name: 'Jrue Holiday', team: 'POR', position: 'G', injuries: [{ status: 'Day-To-Day', detail: 'Knee' }], sportKey: 'basketball_nba' });
  assert.deepEqual(out.rows.map((r) => [r.value, r.season, r.seasonType, r.opponent, r.atVs]), [[22, 2026, '2026-27 Regular Season', 'LAL', 'vs'], [18, 2026, '2026-27 Regular Season', 'DEN', '@'], [31, 2025, '2025-26 Postseason', 'LAL', '@']]);
  assert.equal(await getPlayerLog(env, 'basketball_nba', 'POR', '1', 'points'), null);
});

test('the NBA can be searched on a double double and a triple double, yes or no from the game log', async () => {
  const nba = playerStats('basketball_nba');
  assert.deepEqual(nba.slice(-2), [{ key: 'dd', label: 'Double Double', short: 'double double', yesNo: true }, { key: 'td', label: 'Triple Double', short: 'triple double', yesNo: true }]);
  assert.ok(!playerStats('icehockey_nhl').some((s) => s.yesNo), 'the NBA alone');
  // Four games: 28-12-4 (a double double), 21-11-10 (a triple double), 9-14-3 with 10 blocks (a double double on blocks), 30-8-9 (neither).
  const full = {
    names: ['points', 'totalRebounds', 'assists', 'steals', 'blocks'], labels: ['PTS', 'REB', 'AST', 'STL', 'BLK'],
    seasonTypes: [{ displayName: '2026-27 Regular Season', categories: [{ events: [
      { eventId: 'g1', stats: ['28', '12', '4', '1', '2'] }, { eventId: 'g2', stats: ['21', '11', '10', '0', '1'] },
      { eventId: 'g3', stats: ['9', '14', '3', '2', '10'] }, { eventId: 'g4', stats: ['30', '8', '9', '3', '0'] },
    ] }] }],
    events: Object.fromEntries(['g1', 'g2', 'g3', 'g4'].map((id, i) => [id, { gameDate: `2026-12-${20 - i}T00:00Z`, opponent: { abbreviation: 'LAL' }, atVs: 'vs', gameResult: 'W', score: '110-100' }])),
  };
  const kv = new Map([[bundleKey('basketball_nba', 'DAL'), JSON.stringify({ sportKey: 'basketball_nba', team: 'DAL', builtAt: 1, players: [{ id: '6583', name: 'Anthony Davis', position: 'F', log: full }] })]]);
  const e = { POTD_KV: { async get(k) { return kv.get(k) ?? null; } } };
  const dd = await getPlayerLog(e, 'basketball_nba', 'DAL', '6583', 'dd');
  assert.equal(dd.yesNo, true);
  assert.deepEqual(dd.rows.map((r) => [r.value, r.detail]), [[1, '28 PTS · 12 REB · 4 AST'], [1, '21 PTS · 11 REB · 10 AST'], [1, '9 PTS · 14 REB · 3 AST · 10 BLK'], [0, '30 PTS · 8 REB · 9 AST']]);
  const td = await getPlayerLog(e, 'basketball_nba', 'DAL', '6583', 'td');
  assert.deepEqual(td.rows.map((r) => r.value), [0, 1, 0, 0], 'three categories in double figures');
  // A stat with a number carries no yes-or-no mark and no line.
  const pts = await getPlayerLog(e, 'basketball_nba', 'DAL', '6583', 'points');
  assert.equal(pts.yesNo, undefined); assert.equal(pts.rows[0].detail, undefined);
  // A log without assists has no double double to read: no rows, not a wrong answer.
  assert.deepEqual((await getPlayerLog(env, 'basketball_nba', 'POR', '3995', 'dd')).rows, []);
});

test('the NFL week runs Tuesday to Monday and is numbered from the Tuesday after Labor Day', () => {
  assert.deepEqual(nflWeekDates(Date.parse('2026-10-28T12:00:00Z')), ['2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
  assert.equal(nflWeekDates(Date.parse('2026-10-27T14:00:00Z')).length, 7, 'a Tuesday starts a fresh week');
  assert.deepEqual(nflWeekDates(Date.parse('2026-11-02T20:00:00Z')), ['2026-11-02'], 'Monday night is the week\'s last game');
  assert.equal(nflWeek(Date.parse('2026-10-28T12:00:00Z')), 8);
  assert.equal(nflWeek(Date.parse('2026-09-10T23:00:00Z')), 1);
  assert.equal(nflWeek(Date.parse('2025-10-30T23:00:00Z')), 9);
});
