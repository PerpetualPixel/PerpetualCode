/**
 * The live channels' cards come down 15 minutes after they go up (2026-11-28, the owner: "each item posted should
 * be shown for 15 minutes", and "if you can do it without autopurger, go ahead. and remove it and do it yourself").
 *
 * How it works:
 *
 *   - Each sync (worker/src/discord.js, worker/src/discord-nba.js) marks every message it posts to a live channel
 *     for purging: one small KV key a message, its channel, id and time in the key's metadata. The syncs never
 *     read these keys again, and the sweep never touches a ledger, so the two never write over each other.
 *   - Every minute (worker/src/index.js's minute schedule) the sweep lists the marks, and for each one older than
 *     SHOW_MS deletes the message through the channel's own webhook (a webhook may delete what it posted) and
 *     drops the mark. A message already gone (404) is dropped too; one Discord would not delete is tried again
 *     next minute. A few dozen a sweep at most.
 *   - A mark whose channel is no longer set up is dropped: there is nothing to delete it with. Marks expire on
 *     their own after a few days, so a sweep that never runs leaves nothing behind.
 *
 * The picks channel is not here and is never to be (2026-11-29, the owner: "those cards should not ever be deleted
 * unless I ask for it"): PURGE_CHANNELS has no entry for it, so no mark can name it and the sweep has no webhook to
 * delete there with (test/discord-picks.test.mjs holds this). The same goes for the pre-game leans channel.
 *
 * Nobody else's messages are touched: the channels are read-only for members, so a live channel holds the
 * worker's cards and the owner's own posts, and the owner's stay.
 */
import { discordConfig, webhookOf } from './discord.js';

/** How long a live card is shown. */
export const SHOW_MS = 15 * 60e3;
export const PURGE_PREFIX = 'discord:purge:';
/** Marks are deleted this many at most a sweep: a minute later the rest. */
export const PURGE_A_SWEEP = 40;
const MARK_TTL = 3 * 86400;

/** The channels' webhooks by the name a mark carries: the live channels, and the results channels (see the day's clear). */
export const PURGE_CHANNELS = {
  'tennis-live': (env) => discordConfig(env).live,
  'tennis-leans': (env) => discordConfig(env).leans,
  nba: (env) => webhookOf(env?.DISCORD_LIVE_BASKETBALL_WEBHOOK),
  nfl: (env) => webhookOf(env?.DISCORD_FOOTBALL_WEBHOOK),
  'tennis-results': (env) => discordConfig(env).updates,
  'nba-results': (env) => webhookOf(env?.DISCORD_NBA_RESULTS_WEBHOOK),
  'nfl-results': (env) => webhookOf(env?.DISCORD_NFL_RESULTS_WEBHOOK),
};
export const purgeKey = (channel, messageId) => `${PURGE_PREFIX}${channel}:${messageId}`;

/*
 * The results channels' day (2026-11-28, the owner: "at the end of the day ... the results channel should just
 * have the daily, if not the daily and the weekly wrap up"): each play's result card is tagged with the day it
 * belongs to (the 6am-to-6am ET window, worker/src/discord-results-digest.js) when it is posted, and when that
 * day's roll-up lands the tagged cards of that day and any earlier are handed to the sweep, due at once. The
 * roll-ups themselves are never tagged, so they stay.
 */
export const DAY_CLEAR_PREFIX = 'discord:dayclear:';
export const dayClearKey = (channel, dateKey, messageId) => `${DAY_CLEAR_PREFIX}${channel}:${dateKey}:${messageId}`;
/** The ET date of the results day `now` falls in: a day runs 6am to 6am ET. */
export const resultsDayOf = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now - 6 * 3600e3);

/** A result card just posted: tagged with its day, to come down when that day's roll-up has gone out. */
export async function markForDayClear(env, channel, messageId, at, dateKey = resultsDayOf(at)) {
  if (!messageId || !PURGE_CHANNELS[channel] || !env?.POTD_KV) return false;
  await env.POTD_KV.put(dayClearKey(channel, dateKey, messageId), '1', { metadata: { channel, messageId: String(messageId), at, day: dateKey }, expirationTtl: 10 * 86400 });
  return true;
}

/**
 * The day's roll-up has gone out for a results channel: every result card tagged with that day or an earlier one
 * is handed to the sweep, due at once. Returns how many.
 */
export async function clearResultCards(env, channel, dateKey, now = Date.now()) {
  if (!env?.POTD_KV?.list) return 0;
  const listed = await env.POTD_KV.list({ prefix: `${DAY_CLEAR_PREFIX}${channel}:`, limit: 1000 });
  let n = 0;
  for (const key of listed?.keys ?? []) {
    const m = key.metadata ?? {};
    if (!m.messageId || !m.day) { await env.POTD_KV.delete(key.name); continue; }
    if (m.day > dateKey) continue;
    await markForPurge(env, channel, m.messageId, now - SHOW_MS);
    await env.POTD_KV.delete(key.name);
    n++;
  }
  return n;
}

/** A message just posted to a live channel: marked to come down SHOW_MS after `at`. Nothing without an id. */
export async function markForPurge(env, channel, messageId, at) {
  if (!messageId || !PURGE_CHANNELS[channel] || !env?.POTD_KV) return false;
  await env.POTD_KV.put(purgeKey(channel, messageId), '1', { metadata: { channel, messageId: String(messageId), at }, expirationTtl: MARK_TTL });
  return true;
}

/**
 * The sweep: every marked message past its time is deleted and its mark dropped. Returns {due, deleted, failed,
 * waiting}. `deps.fetch` stands in for Discord in tests.
 */
export async function purgeLiveCards(env, now = Date.now(), { deps = {} } = {}) {
  const fetcher = deps.fetch ?? fetch;
  const out = { due: 0, deleted: 0, failed: 0, waiting: 0 };
  if (!env?.POTD_KV?.list) return out;
  const listed = await env.POTD_KV.list({ prefix: PURGE_PREFIX, limit: 500 });
  let tried = 0;
  for (const key of listed?.keys ?? []) {
    const m = key.metadata ?? {};
    if (!m.messageId || !m.channel) { await env.POTD_KV.delete(key.name); continue; }
    if (now - Number(m.at ?? 0) < SHOW_MS) { out.waiting++; continue; }
    out.due++;
    if (tried >= PURGE_A_SWEEP) continue;
    const hook = PURGE_CHANNELS[m.channel]?.(env);
    if (!hook) { await env.POTD_KV.delete(key.name); continue; }
    tried++;
    let r = null;
    try { r = await fetcher(`${hook}/messages/${m.messageId}`, { method: 'DELETE' }); } catch { r = null; }
    if (r && (r.ok || r.status === 404)) { await env.POTD_KV.delete(key.name); out.deleted++; }
    else out.failed++;
  }
  return out;
}
