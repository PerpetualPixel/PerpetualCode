/**
 * The live channels' sweep (worker/src/discord-purge.js): a posted card is marked, and 15 minutes later the sweep
 * deletes it through its channel's webhook and drops the mark, against a fake KV that lists with metadata.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markForPurge, purgeLiveCards, purgeKey, SHOW_MS, PURGE_A_SWEEP, PURGE_PREFIX, PURGE_CHANNELS, markForDayClear, clearResultCards, dayClearKey, resultsDayOf, DAY_CLEAR_PREFIX } from '../worker/src/discord-purge.js';

const LIVE = 'https://discord.com/api/webhooks/123456789012345678/abcDEF_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
const LEANS = 'https://discord.com/api/webhooks/323456789012345678/yyyDEF_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
const NBA = 'https://discord.com/api/webhooks/423456789012345678/nbaDEF_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
const NOW = Date.parse('2026-11-28T20:00:00Z');

function makeEnv(extra = {}) {
  const store = new Map();
  const kv = {
    async get(k) { return store.get(k)?.value ?? null; },
    async put(k, value, opts = {}) { store.set(k, { value, metadata: opts.metadata ?? null }); },
    async delete(k) { store.delete(k); },
    async list({ prefix = '', limit = 1000 } = {}) { return { keys: [...store.entries()].filter(([k]) => k.startsWith(prefix)).slice(0, limit).map(([name, v]) => ({ name, metadata: v.metadata })), list_complete: true }; },
  };
  return { store, env: { DISCORD_LIVE_WEBHOOK: LIVE, DISCORD_LIVE_LEAN_WEBHOOK: LEANS, DISCORD_LIVE_BASKETBALL_WEBHOOK: NBA, ...extra, POTD_KV: kv } };
}
function fakeDiscord(reply = null) {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, method: init?.method }); const status = reply?.(url, calls.length) ?? 204; return { ok: status >= 200 && status < 300, status }; };
  return { calls, fetch };
}

test('a posted card is marked with its channel, id and time; nothing is marked without an id or for an unknown channel', async () => {
  const { env, store } = makeEnv();
  assert.equal(await markForPurge(env, 'tennis-live', '900000000000000001', NOW), true);
  assert.deepEqual(store.get(purgeKey('tennis-live', '900000000000000001')).metadata, { channel: 'tennis-live', messageId: '900000000000000001', at: NOW });
  assert.equal(await markForPurge(env, 'nba', 800000000000000001n.toString(), NOW), true);
  assert.equal(await markForPurge(env, 'tennis-live', null, NOW), false);
  assert.equal(await markForPurge(env, 'results', '1', NOW), false);
  assert.equal(store.size, 2);
  assert.ok(purgeKey('nfl', '5').startsWith(PURGE_PREFIX));
  assert.deepEqual(Object.keys(PURGE_CHANNELS), ['tennis-live', 'tennis-leans', 'nba', 'nfl', 'tennis-results', 'nba-results', 'nfl-results']);
  assert.equal(SHOW_MS, 15 * 60e3);
});

test('the sweep deletes each card 15 minutes after it went up, through its own channel, and drops the mark; one not yet due waits', async () => {
  const { env, store } = makeEnv();
  await markForPurge(env, 'tennis-live', '111', NOW - SHOW_MS);
  await markForPurge(env, 'tennis-leans', '222', NOW - SHOW_MS - 60e3);
  await markForPurge(env, 'nba', '333', NOW - 14 * 60e3);
  const d = fakeDiscord();
  assert.deepEqual(await purgeLiveCards(env, NOW, { deps: { fetch: d.fetch } }), { due: 2, deleted: 2, failed: 0, waiting: 1 });
  assert.deepEqual(d.calls.map((c) => [c.method, c.url]).sort(), [['DELETE', `${LEANS}/messages/222`], ['DELETE', `${LIVE}/messages/111`]].sort());
  assert.deepEqual([...store.keys()], [purgeKey('nba', '333')], 'the deleted ones are unmarked; the one still showing waits');
  // A minute on: the third is due and goes, to its own channel.
  assert.deepEqual(await purgeLiveCards(env, NOW + 60e3, { deps: { fetch: d.fetch } }), { due: 1, deleted: 1, failed: 0, waiting: 0 });
  assert.deepEqual(d.calls.at(-1), { method: 'DELETE', url: `${NBA}/messages/333` });
  assert.equal(store.size, 0);
  // Nothing marked: nothing asked of Discord.
  assert.deepEqual(await purgeLiveCards(env, NOW + 120e3, { deps: { fetch: d.fetch } }), { due: 0, deleted: 0, failed: 0, waiting: 0 });
  assert.equal(d.calls.length, 3);
});

test('a message already gone is let go; one Discord would not delete is tried again next minute; no answer is a try too', async () => {
  const { env, store } = makeEnv();
  await markForPurge(env, 'tennis-live', '111', NOW - SHOW_MS);
  await markForPurge(env, 'tennis-live', '222', NOW - SHOW_MS);
  const flaky = fakeDiscord((url, n) => (url.endsWith('/111') ? 404 : n <= 2 ? 500 : 204));
  assert.deepEqual(await purgeLiveCards(env, NOW, { deps: { fetch: flaky.fetch } }), { due: 2, deleted: 1, failed: 1, waiting: 0 });
  assert.deepEqual([...store.keys()], [purgeKey('tennis-live', '222')]);
  assert.deepEqual(await purgeLiveCards(env, NOW + 60e3, { deps: { fetch: flaky.fetch } }), { due: 1, deleted: 1, failed: 0, waiting: 0 });
  assert.equal(store.size, 0);
  const down = makeEnv();
  await markForPurge(down.env, 'nba', '333', NOW - SHOW_MS);
  assert.deepEqual(await purgeLiveCards(down.env, NOW, { deps: { fetch: async () => { throw new Error('timeout'); } } }), { due: 1, deleted: 0, failed: 1, waiting: 0 });
  assert.equal(down.store.size, 1, 'kept for the next minute');
});

test('a mark for a channel no longer set up is dropped, a broken mark too, and a sweep takes only so many; without a KV that lists it does nothing', async () => {
  const { env, store } = makeEnv({ DISCORD_LIVE_BASKETBALL_WEBHOOK: '' });
  await markForPurge(env, 'nba', '333', NOW - SHOW_MS);
  store.set(`${PURGE_PREFIX}junk`, { value: '1', metadata: null });
  const d = fakeDiscord();
  assert.deepEqual(await purgeLiveCards(env, NOW, { deps: { fetch: d.fetch } }), { due: 1, deleted: 0, failed: 0, waiting: 0 });
  assert.equal(d.calls.length, 0);
  assert.equal(store.size, 0, 'both marks are gone');

  const many = makeEnv();
  for (let i = 0; i < PURGE_A_SWEEP + 5; i++) await markForPurge(many.env, 'tennis-live', String(1000 + i), NOW - SHOW_MS);
  const d2 = fakeDiscord();
  const r = await purgeLiveCards(many.env, NOW, { deps: { fetch: d2.fetch } });
  assert.deepEqual([r.due, r.deleted, d2.calls.length, many.store.size], [PURGE_A_SWEEP + 5, PURGE_A_SWEEP, PURGE_A_SWEEP, 5]);
  assert.equal((await purgeLiveCards(many.env, NOW + 60e3, { deps: { fetch: d2.fetch } })).deleted, 5);

  const plain = { POTD_KV: { async get() { return null; }, async put() {}, async delete() {} } };
  assert.deepEqual(await purgeLiveCards(plain, NOW), { due: 0, deleted: 0, failed: 0, waiting: 0 });
  assert.equal(await markForPurge({}, 'nba', '1', NOW), false);
});

test('a result card is tagged with its day (6am to 6am ET), and when the day\'s roll-up has gone out the day\'s cards and earlier ones are handed to the sweep, due at once', async () => {
  assert.equal(resultsDayOf(Date.parse('2026-11-28T04:00:00Z')), '2026-11-27', '11pm ET on the 27th is the 27th');
  assert.equal(resultsDayOf(Date.parse('2026-11-28T10:59:00Z')), '2026-11-27', '5:59am ET on the 28th is still the 27th');
  assert.equal(resultsDayOf(Date.parse('2026-11-28T11:01:00Z')), '2026-11-28', '6:01am ET on the 28th is the 28th');
  const { env, store } = makeEnv({ DISCORD_UPDATES_WEBHOOK: LIVE, DISCORD_NBA_RESULTS_WEBHOOK: NBA });
  const night = Date.parse('2026-11-28T03:00:00Z');
  assert.equal(await markForDayClear(env, 'nba-results', '501', night), true);
  assert.equal(await markForDayClear(env, 'nba-results', '502', night + 3600e3), true);
  assert.equal(await markForDayClear(env, 'nba-results', '400', night - 86400e3), true, 'one from the day before, never cleared');
  assert.equal(await markForDayClear(env, 'nba-results', '600', night + 86400e3), true, 'one from the day after');
  assert.equal(await markForDayClear(env, 'tennis-results', '700', night), true, 'another channel\'s');
  assert.equal(await markForDayClear(env, 'wins', '1', night), false, 'not a results channel');
  assert.deepEqual(store.get(dayClearKey('nba-results', '2026-11-27', '501')).metadata, { channel: 'nba-results', messageId: '501', at: night, day: '2026-11-27' });
  store.set(`${DAY_CLEAR_PREFIX}nba-results:junk`, { value: '1', metadata: null });
  // The 27th's roll-up goes out: the 27th's two and the 26th's one are handed to the sweep; the 28th's and the other channel's wait.
  const morning = Date.parse('2026-11-28T11:07:00Z');
  assert.equal(await clearResultCards(env, 'nba-results', '2026-11-27', morning), 3);
  assert.deepEqual([...store.keys()].filter((k) => k.startsWith(DAY_CLEAR_PREFIX)).sort(), [dayClearKey('nba-results', '2026-11-28', '600'), dayClearKey('tennis-results', '2026-11-27', '700')]);
  const d = fakeDiscord();
  assert.deepEqual(await purgeLiveCards(env, morning, { deps: { fetch: d.fetch } }), { due: 3, deleted: 3, failed: 0, waiting: 0 }, 'due at once, not 15 minutes on');
  assert.deepEqual(d.calls.map((c) => c.url).sort(), [`${NBA}/messages/400`, `${NBA}/messages/501`, `${NBA}/messages/502`].sort());
  assert.equal(await clearResultCards(env, 'nba-results', '2026-11-27', morning), 0, 'nothing left for the day');
  assert.equal(await clearResultCards({ POTD_KV: { async get() { return null; }, async put() {}, async delete() {} } }, 'nba-results', '2026-11-27', morning), 0, 'a KV that cannot list clears nothing');
});
