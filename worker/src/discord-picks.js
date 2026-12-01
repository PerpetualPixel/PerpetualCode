/**
 * The site's own picks to the picks channel (2026-11-28, the owner: "For pixel-picks post the actual pixel's
 * picks from the website in this channel with its own special card (gold). have the price (odds) at its best and
 * which sportbook and then have the odds on all other available books and links if possible in the channel. Do
 * not delete this card, once it resolves, have the bot reply to the original message with a cash ✅ or ❌ or hook
 * 🪝 or push 🅿️ if its a push or void.").
 *
 * How it works:
 *
 *   - The picks are the Pixel's Picks tickets (worker/src/trend-picks.js, the day's record `trendpicks:<date>`)
 *     and the tracked MVP picks (worker/src/mvp-picks.js, `mvp:picks:<date>`): each a straight or a parlay with
 *     the book it was taken at, its price, and the same legs at every other book (`bet.books`).
 *   - On each quarter-hour tick (worker/src/index.js, after the day's picks are drawn and graded) a pick not yet
 *     posted goes to the channel through its webhook (DISCORD_PICKS_WEBHOOK): the gold card as the picture, the
 *     members' role tagged, a button to the book it was taken at, and under it a line a book with the price there
 *     and a link. A pick that settled before it was ever posted, or whose game has long started, is not posted late.
 *   - When a posted pick settles, the bot replies to its message with the outcome: ✅ CASH, ❌ LOSS, 🪝 HOOK (lost
 *     by the half point), 🅿️ PUSH or VOID. A reply needs the bot itself (a webhook cannot reply): DISCORD_BOT_TOKEN.
 *     Without it the outcome goes as a plain message under the cards. The card is never edited or deleted.
 *   - A small ledger (`discord:picks:ledger`) says what was posted and answered, so nothing goes twice.
 *   - Nothing in this channel is ever taken down by the worker (2026-11-29, the owner again: "once that match is
 *     completed, have the bot reply to the original posting ... Do it in the pixel pics channel. and then those cards
 *     should not ever be deleted unless I ask for it"). This file sends and replies, and that is all: it never edits
 *     or deletes a message, never marks one for the sweep (worker/src/discord-purge.js has no entry for this
 *     channel, and its test holds it to that). A card or a reply comes down only by the owner's own word.
 *   - A pick whose game is held over is still answered: while its card is open the pick is read from its own
 *     day's record, however many days on (the ledger keeps an entry ten days).
 */
import { deliver, readJson, discordConfig, webhookOf } from './discord.js';
import { mayPing } from './discord-nba.js';
import { SPORTSBOOKS } from '../../docs/engine.js';
import { legWords } from './pick-card.js';

export const PICKS_LEDGER_KEY = 'discord:picks:ledger';
const LEDGER_TTL = 30 * 86400;
const KEEP_MS = 10 * 86400e3;
/** A pick is posted while it is this fresh, and while its first game has not been on this long. */
export const POST_WINDOW_MS = 8 * 3600e3;
const STARTED_MS = 3 * 3600e3;
const REPLY_TRIES = 6;
const SITE = 'https://perpetualpicks.com/app.html';
const LOGO = 'https://perpetualpicks.com/assets/logo-icon-180.png';
export const GOLD_COLOR = 0xf5c542;
const BOOKS_SHOWN = 8;
const UA = 'DiscordBot (https://perpetualpicks.com, 1.0)';

const fmt = (american) => (american > 0 ? `+${american}` : String(american).replace('-', '−'));
const signedUnits = (n) => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(2)}u`;
const md = (s) => String(s ?? '').replace(/([\\*_~`|>[\]()])/g, '\\$1').slice(0, 200);
const etDate = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
/** A bot token as Discord writes one, or null. */
export const botTokenOf = (v) => { const s = String(v ?? '').trim().replace(/^Bot\s+/i, ''); return /^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/.test(s) ? s : null; };

/** What is configured: the channel's webhook, the members' role (the one the live alerts ping) and the bot's token for replies. */
export function picksConfig(env) {
  return { hook: webhookOf(env?.DISCORD_PICKS_WEBHOOK), role: discordConfig(env).role, bot: botTokenOf(env?.DISCORD_BOT_TOKEN) };
}

/** The day's picks: the tickets and the tracked MVP picks, each as the stored bet (an MVP one marked `mvp`). `deps.picks(dateKey)` stands in. */
export async function picksOf(env, dateKey, deps = {}) {
  if (deps.picks) return (await deps.picks(dateKey)) ?? [];
  const day = await readJson(env, `trendpicks:${dateKey}`);
  const bets = (day?.version >= 6 ? day.bets ?? [] : []).filter((b) => b?.id && b.legs?.length);
  const mvp = await readJson(env, `mvp:picks:${dateKey}`);
  for (const p of mvp?.picks ?? []) if (p?.tracked && p.bet?.id && p.bet.legs?.length) bets.push({ ...p.bet, mvp: true });
  return bets;
}

/* ---------- the words ---------- */

/** The pick in a line: "Jalen Brunson Over 19.5 Pts", or the legs joined for a parlay. */
export const pickWords = (bet) => (bet.legs ?? []).map((l) => `${l.playerName ? `${l.playerName} ` : ''}${legWords(l)}`).join(' + ');
/** A link a message may carry: plain https, with nothing left to fill in. */
const usable = (link) => (typeof link === 'string' && /^https:\/\//.test(link) && !link.includes('{') ? link : null);
const bookUrlOf = (bookId, fallback = null) => usable(fallback) ?? SPORTSBOOKS[bookId]?.url ?? null;

/** The other books: a line each with the price there and a link, the complete ones first, so a reader without the pick's book has theirs. */
export function otherBooksLines(bet) {
  const rows = (bet.books ?? []).slice(0, BOOKS_SHOWN);
  return rows.map((b) => {
    const link = bet.type === 'straight' ? bookUrlOf(b.bookId, b.legs?.[0]?.link) : bookUrlOf(b.bookId);
    const price = Number.isFinite(b.american) ? fmt(b.american) : '';
    const missing = b.dropped?.length ? ` · without ${b.dropped.map((d) => md(d.playerName ?? d.selection)).join(', ')}` : '';
    const moved = b.moved ? ` · ${b.moved === 1 ? 'a line moved' : `${b.moved} lines moved`}` : '';
    return `**${md(b.book)}** ${price}${missing}${moved}${link ? ` · [Open](${link})` : ''}`;
  });
}

/** The reasons an edge pick went up, a bullet each; a parlay's are headed by the player. At most WHY_SHOWN a leg. */
export const WHY_SHOWN = 5;
export function whyLines(bet) {
  const legs = (bet.legs ?? []).filter((l) => l.case?.length);
  return legs.flatMap((l) => [...(legs.length > 1 || (bet.legs ?? []).length > 1 ? [`**${md(l.playerName ?? '')}**`] : []), ...l.case.slice(0, WHY_SHOWN).map((t) => `• ${md(String(t).slice(0, 300))}`)]);
}

/** The message a pick goes as: {payload, file, plain}, the shape deliver sends. */
export function pickMessage(bet, { png = null, role = null } = {}) {
  const words = pickWords(bet);
  const price = `${fmt(bet.american)} at ${md(bet.book)}`;
  const content = `${role ? `<@&${role}> ` : ''}🏆 **PIXEL'S PICK** · ${md(words)} · ${price} · ${Math.round((bet.units ?? 1) * 100) / 100}u`.slice(0, 1900);
  const allowed_mentions = mayPing(role ? `&${role}` : null);
  const bookLink = bet.type === 'straight' ? bookUrlOf(bet.bookId, bet.link ?? bet.legs?.[0]?.link) : bookUrlOf(bet.bookId, bet.bookUrl);
  const buttons = [{ type: 2, style: 5, url: bookLink ?? SITE, label: `Add to slip · ${bet.book} ${fmt(bet.american)}`.slice(0, 80), emoji: { name: '🏆' } }, { type: 2, style: 5, url: SITE, label: "Pixel's Picks" }];
  const components = [{ type: 1, components: buttons }];
  const lines = otherBooksLines(bet);
  // An edge pick (worker/src/trend-picks.js PICK_EDGE_ROOM) says why, in the numbers it was found in: under the picture too, which carries none of it.
  const why = whyLines(bet);
  const board = [
    ...(why.length ? [{ color: GOLD_COLOR, title: 'Why this one', description: why.join('\n').slice(0, 3900) }] : []),
    ...(lines.length ? [{ color: GOLD_COLOR, title: 'Also on the board', description: lines.join('\n').slice(0, 3900) }] : []),
  ];
  const written = {
    color: GOLD_COLOR, title: `🏆 PIXEL'S PICK · ${price}`.slice(0, 250), url: SITE,
    author: { name: `PERPETUAL PICKS · ${String(bet.leagues?.join(' + ') ?? bet.sportTitle ?? '').toUpperCase()}`.trim(), url: SITE, icon_url: LOGO },
    description: [...(bet.legs ?? []).map((l) => `• **${md(l.playerName ?? '')}** ${md(legWords(l))}${Number.isFinite(l.american) ? ` · ${fmt(l.american)}` : ''}`), `Recommended **${Math.round((bet.units ?? 1) * 100) / 100}u**`].join('\n').slice(0, 3900),
    footer: { text: "Pixel's Picks · tracked on the site · perpetualpicks.com", icon_url: LOGO },
    timestamp: new Date(bet.postedAt ?? Date.now()).toISOString(),
  };
  const plain = { content, allowed_mentions, embeds: [written, ...board], components };
  if (!png) return { payload: plain, file: null, plain };
  const picture = { color: GOLD_COLOR, image: { url: 'attachment://pick.png' } };
  return { payload: { content, allowed_mentions, embeds: [picture, ...board], attachments: [{ id: 0, filename: 'pick.png' }], components }, file: { name: 'pick.png', bytes: png }, plain };
}

/* ---------- the outcome ---------- */

/** A losing leg that lost by the half point alone: the hook. */
export const hooked = (l) => l?.result === 'loss' && Number.isFinite(l.actual) && Number.isFinite(l.point) && !Number.isInteger(l.point) && (l.side === 'under' ? l.actual === l.point + 0.5 : l.actual === l.point - 0.5);

/** The outcome's mark and word: cash, loss, hook (every losing leg lost by the hook), push or void. */
export function outcomeOf(bet) {
  if (bet.status === 'void' || bet.result === 'void') return { mark: '🅿️', word: 'VOID' };
  if (bet.result === 'push') return { mark: '🅿️', word: 'PUSH' };
  if (bet.result === 'win') return { mark: '✅', word: 'CASH' };
  if (bet.result === 'loss') { const lost = (bet.legs ?? []).filter((l) => l.result === 'loss'); return lost.length && lost.every(hooked) ? { mark: '🪝', word: 'HOOK' } : { mark: '❌', word: 'LOSS' }; }
  return null;
}

/** The reply under a settled pick: the mark and the word, the pick, each leg's number, the units. */
export function settleWords(bet) {
  const o = outcomeOf(bet);
  if (!o) return null;
  const legs = (bet.legs ?? []).map((l) => {
    const m = l.result === 'win' ? '✓' : l.result === 'loss' ? (hooked(l) ? '🪝' : '✗') : l.result === 'push' ? '=' : '○';
    return `${md(l.playerName ?? '')} ${md(legWords(l))}${Number.isFinite(l.actual) ? ` (${l.actual})` : l.result === 'void' && l.voidReason ? ` (${md(l.voidReason)})` : ''} ${m}`.trim();
  });
  const net = Number.isFinite(bet.net) ? ` · **${signedUnits(bet.net)}**` : '';
  return `${o.mark} **${o.word}** · ${legs.join(', ')}${net}`.slice(0, 1900);
}

/* ---------- the run ---------- */

const write = (env, ledger) => env.POTD_KV.put(PICKS_LEDGER_KEY, JSON.stringify(ledger), { expirationTtl: LEDGER_TTL });

/** The channel behind a webhook, from the webhook itself (a reply needs the channel's id). */
async function channelOf(fetcher, hook) {
  try { const r = await fetcher(hook, { headers: { 'User-Agent': UA } }); if (!r.ok) return null; const j = await r.json(); return j?.channel_id ? String(j.channel_id) : null; } catch { return null; }
}

/** The bot's reply to a message: {ok, status, unknown}. */
async function reply(fetcher, bot, channelId, messageId, content) {
  try {
    const r = await fetcher(`https://discord.com/api/v10/channels/${channelId}/messages`, {
      method: 'POST', headers: { Authorization: `Bot ${bot}`, 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] }, message_reference: { message_id: messageId, fail_if_not_exists: false } }),
    });
    return { ok: r.ok, status: r.status };
  } catch { return { ok: false, unknown: true }; }
}

/**
 * Bring the picks channel level with the site's picks. Returns {off} with no webhook, else {posted, replied,
 * failed}. `deps.fetch`, `deps.picks(dateKey)`, `deps.config` and `deps.render` stand in for Discord, the stored
 * picks, the secrets and the card renderer in tests.
 */
export async function syncPicksDiscord(env, now = Date.now(), { deps = {} } = {}) {
  const cfg = deps.config ?? picksConfig(env);
  if (!cfg.hook) return { off: true };
  const fetcher = deps.fetch ?? fetch;
  const ledger = (await readJson(env, PICKS_LEDGER_KEY)) ?? { posts: {} };
  ledger.posts ??= {};
  const out = { posted: 0, replied: 0, failed: 0 };
  let dirty = false;
  const fail = (what, r) => { ledger.lastError = { at: now, what, status: r?.unknown ? 'no answer' : r?.status ?? null }; out.failed++; dirty = true; };
  const render = deps.render ?? (async (bet) => (await import('./card-render.js')).renderPickPng(bet));
  const picture = async (bet) => { try { return (await render(bet)) ?? null; } catch (e) { ledger.cardError = { at: now, message: String(e?.message ?? e).slice(0, 120) }; dirty = true; return null; } };
  // Today's picks and yesterday's, and the day of any card still open: a game held over is answered when it ends.
  const dates = new Set([etDate(now), etDate(now - 86400e3)]);
  for (const [id, e] of Object.entries(ledger.posts)) if (e.state === 'open') { const day = e.date ?? id.match(/^(\d{4}-\d{2}-\d{2}):/)?.[1]; if (day) dates.add(day); }
  const bets = []; const seen = new Set();
  for (const dateKey of dates) for (const b of await picksOf(env, dateKey, deps)) if (!seen.has(b.id)) { seen.add(b.id); bets.push({ ...b, dateKey }); }
  for (const bet of bets) {
    const e = ledger.posts[bet.id];
    if (!e) {
      // New: posted while it is fresh and its first game has not long started, and never one already settled.
      if (bet.status !== 'pending') continue;
      if (Number.isFinite(bet.postedAt) && now - bet.postedAt > POST_WINDOW_MS) continue;
      if (Number.isFinite(bet.commenceMs) && now > bet.commenceMs + STARTED_MS) continue;
      const card = pickMessage(bet, { png: await picture(bet), role: cfg.role });
      // Marked before it is sent: a run that dies mid-send does not send it again.
      ledger.posts[bet.id] = { state: 'sending', at: now };
      await write(env, ledger);
      const r = await deliver(fetcher, cfg.hook, card);
      if (r.ok && r.id) { ledger.posts[bet.id] = { state: 'open', at: now, date: bet.dateKey, messageId: String(r.id), source: bet.mvp ? 'mvp' : 'picks', words: pickWords(bet).slice(0, 120) }; ledger.lastPostAt = now; out.posted++; }
      else if (r.unknown || r.ok) { ledger.posts[bet.id] = { state: 'lost', at: now }; fail('post', r); }
      else { delete ledger.posts[bet.id]; fail('post', r); }
      dirty = true;
      continue;
    }
    // Posted and now settled: the outcome under it, as the bot's reply when the bot can, else as a line of its own.
    if (e.state === 'open' && e.messageId && bet.status !== 'pending') {
      const words = settleWords(bet);
      if (!words) continue;
      let r;
      if (cfg.bot) {
        ledger.channelId ??= await channelOf(fetcher, cfg.hook);
        r = ledger.channelId ? await reply(fetcher, cfg.bot, ledger.channelId, e.messageId, words) : { ok: false, status: 'no channel' };
      } else {
        const payload = { content: `↩️ ${words}`, allowed_mentions: { parse: [] } };
        r = await deliver(fetcher, cfg.hook, { payload, file: null, plain: payload });
      }
      const tries = (e.replyTries ?? 0) + 1;
      if (r.ok) { ledger.posts[bet.id] = { ...e, state: 'done', doneAt: now, result: bet.result, net: bet.net ?? null, replied: cfg.bot ? 'reply' : 'plain' }; ledger.lastReplyAt = now; out.replied++; }
      else if (r.unknown) { ledger.posts[bet.id] = { ...e, state: 'done', doneAt: now, result: bet.result, replied: 'unknown' }; fail('reply', r); }
      else { ledger.posts[bet.id] = tries >= REPLY_TRIES ? { ...e, state: 'done', doneAt: now, result: bet.result, replied: 'failed' } : { ...e, replyTries: tries }; fail('reply', r); }
      dirty = true;
    }
  }
  // A marker left by a run that never finished is closed, not repeated; old entries go.
  for (const [id, e] of Object.entries(ledger.posts)) {
    if (e.state === 'sending' && now - (e.at ?? 0) > 2 * 60e3) { ledger.posts[id] = { state: 'lost', at: e.at }; dirty = true; }
    else if (now - (e.at ?? 0) > KEEP_MS) { delete ledger.posts[id]; dirty = true; }
  }
  if (dirty) await write(env, ledger);
  return out;
}

/** For /discord/status: whether the picks channel, the role and the bot are set up, and what went out; never an address. */
export async function picksStatus(env) {
  const cfg = picksConfig(env);
  const ledger = (await readJson(env, PICKS_LEDGER_KEY)) ?? {};
  const posts = Object.values(ledger.posts ?? {});
  return {
    channel: Boolean(cfg.hook), secretRejected: Boolean(String(env?.DISCORD_PICKS_WEBHOOK ?? '').trim()) && !cfg.hook,
    role: Boolean(cfg.role), bot: Boolean(cfg.bot), botRejected: Boolean(String(env?.DISCORD_BOT_TOKEN ?? '').trim()) && !cfg.bot,
    posted: posts.filter((e) => e.state === 'open' || e.state === 'done').length, open: posts.filter((e) => e.state === 'open').length,
    replied: posts.filter((e) => e.replied === 'reply' || e.replied === 'plain').length,
    lastPostAt: ledger.lastPostAt ?? null, lastReplyAt: ledger.lastReplyAt ?? null, lastError: ledger.lastError ?? null, cardError: ledger.cardError ?? null,
  };
}
