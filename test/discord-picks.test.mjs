/**
 * The site's own picks to the picks channel (worker/src/discord-picks.js): the gold card and its words, the other
 * books' lines, posting once with the members' role, the bot's reply with the outcome when a pick settles (cash,
 * loss, hook, push, void), and the status — against a fake KV and a fake Discord.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { picksConfig, picksOf, pickWords, otherBooksLines, pickMessage, whyLines, hooked, outcomeOf, settleWords, syncPicksDiscord, picksStatus, botTokenOf, PICKS_LEDGER_KEY, POST_WINDOW_MS } from '../worker/src/discord-picks.js';
import { PURGE_CHANNELS, markForPurge, markForDayClear, purgeLiveCards } from '../worker/src/discord-purge.js';
import { readFileSync } from 'node:fs';
import { pickCardSvg, pickCardHeight, legWords, formWords, tierWords } from '../worker/src/pick-card.js';

const HOOK = 'https://discord.com/api/webhooks/823456789012345678/pickDEF_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
const ROLE = '987654321098765432';
// A token of the bot's shape, put together here so no token-shaped literal sits in the file (GitHub's push protection reads one as real).
const BOT = ['MTIzNDU2Nzg5MDEyMzQ1Njc4OTA', 'GfakeT', 'f'.repeat(38)].join('.');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const NOW = Date.parse('2026-11-28T18:00:00Z'); // 1pm ET on the 28th
const TIP = Date.parse('2026-11-29T00:30:00Z');

function makeEnv(extra = {}) {
  const store = new Map();
  return { store, env: { ...extra, POTD_KV: { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } } } };
}
function fakeDiscord(reply = null) {
  const calls = [];
  let n = 0;
  const fetch = async (url, init = {}) => {
    const form = init.body && typeof init.body !== 'string';
    const body = init.body ? JSON.parse(form ? init.body.get('payload_json') : init.body) : null;
    const call = { url, method: init.method ?? 'GET', headers: init.headers ?? {}, body, file: form ? init.body.get('files[0]') : null };
    calls.push(call);
    const r = reply ? reply(call, calls.length) : null;
    const status = r?.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => r?.body ?? (call.method === 'GET' ? { id: '823456789012345678', channel_id: '1548350580647530496' } : { id: `90000000000000000${++n}` }) };
  };
  return { calls, fetch };
}
const period = (rate, games) => ({ rate, hits: Math.round(rate * games), games });
const leg = (over = {}) => ({ id: 'l1', postedAt: NOW - 60e3, sportKey: 'basketball_nba', sportTitle: 'NBA', eventId: 'e1', commenceMs: TIP, home: 'Boston Celtics', away: 'New York Knicks', team: 'NY', opponent: 'BOS', playerName: 'Jalen Brunson', statKey: 'points', statLabel: 'Pts', marketLabel: 'Points', point: 19.5, side: 'over', selection: 'Jalen Brunson Over 19.5 Pts', american: -140, decimal: 1.7143, bookId: 'draftkings', book: 'DraftKings', link: 'https://sportsbook.draftkings.com/event/1?outcomes=a', quotes: [], periods: { l5: period(1, 5), l10: period(1, 10), l20: period(1, 20), h2h: period(1, 3) }, actual: null, result: null, ...over });
const bet = (over = {}) => ({ id: '2026-11-28:1', postedAt: NOW - 60e3, tier: 'perfect', type: 'straight', shape: null, play: null, sportKey: 'basketball_nba', sportTitle: 'NBA', bookId: 'draftkings', book: 'DraftKings', bookUrl: 'https://sportsbook.draftkings.com/', link: 'https://sportsbook.draftkings.com/event/1?outcomes=a', american: -140, decimal: 1.7143, units: 1, commenceMs: TIP,
  legs: [leg()],
  books: [
    { bookId: 'fanduel', book: 'FanDuel', legs: [{ bookId: 'fanduel', point: 19.5, selection: 'Jalen Brunson Over 19.5 Pts', american: -150, decimal: 1.6667, link: 'https://sportsbook.fanduel.com/addToBetslip?marketId=1&selectionId=2' }], dropped: [], complete: true, moved: 0, decimal: 1.6667, american: -150 },
    { bookId: 'betmgm', book: 'BetMGM', legs: [{ bookId: 'betmgm', point: 19.5, selection: 'Jalen Brunson Over 19.5 Pts', american: -145, decimal: 1.6897, link: 'https://sports.{state}.betmgm.com/en/sports?options=1' }], dropped: [], complete: true, moved: 0, decimal: 1.6897, american: -145 },
    { bookId: 'caesars', book: 'Caesars', legs: [], dropped: [{ selection: 'Jalen Brunson Over 19.5 Pts', playerName: 'Jalen Brunson', legId: 'l1' }], complete: false, moved: 0, decimal: 1, american: 100 },
  ],
  status: 'pending', result: null, net: null, settledAt: null, ...over });
const parlay = (over = {}) => bet({ id: '2026-11-28:2', type: 'parlay', link: null, american: 105, decimal: 2.05, legs: [leg(), leg({ id: 'l2', playerName: 'Jayson Tatum', team: 'BOS', opponent: 'NY', statLabel: 'Reb', point: 7.5, selection: 'Jayson Tatum Over 7.5 Reb', american: -120 })], books: [{ bookId: 'fanduel', book: 'FanDuel', legs: [{ bookId: 'fanduel', american: -150, decimal: 1.6667, link: 'https://sportsbook.fanduel.com/a' }, { bookId: 'fanduel', american: -125, decimal: 1.8, link: 'https://sportsbook.fanduel.com/b' }], dropped: [], complete: true, moved: 1, decimal: 3.0, american: 200 }], ...over });
const run = (env, now, d, { picks = async () => [], render = async () => PNG, config = { hook: HOOK, role: ROLE, bot: BOT } } = {}) => syncPicksDiscord(env, now, { deps: { fetch: d.fetch, picks, render, config } });
const ledgerOf = (store) => JSON.parse(store.get(PICKS_LEDGER_KEY));

test('the config: the channel\'s webhook, the live alerts\' role and the bot\'s token, each only when it is what it should be', () => {
  assert.deepEqual(picksConfig({}), { hook: null, role: null, bot: null });
  assert.deepEqual(picksConfig({ DISCORD_PICKS_WEBHOOK: HOOK, DISCORD_LIVE_ROLE_ID: ROLE, DISCORD_BOT_TOKEN: BOT }), { hook: HOOK, role: ROLE, bot: BOT });
  assert.equal(picksConfig({ DISCORD_PICKS_WEBHOOK: 'https://example.com/hook' }).hook, null);
  assert.equal(botTokenOf(`Bot ${BOT}`), BOT, 'pasted with its prefix');
  assert.equal(botTokenOf('not a token'), null);
});

test('the day\'s picks: the tickets of the day record and the tracked MVP picks, each as its stored bet', async () => {
  const { env, store } = makeEnv();
  store.set('trendpicks:2026-11-28', JSON.stringify({ version: 6, bets: [bet(), parlay()] }));
  store.set('mvp:picks:2026-11-28', JSON.stringify({ picks: [{ tracked: true, player: 'Luka Doncic', bet: bet({ id: 'mvp:2026-11-28:1' }) }, { tracked: false, bet: bet({ id: 'mvp:2026-11-28:2' }) }] }));
  const picks = await picksOf(env, '2026-11-28');
  assert.deepEqual(picks.map((b) => [b.id, Boolean(b.mvp)]), [['2026-11-28:1', false], ['2026-11-28:2', false], ['mvp:2026-11-28:1', true]], 'the untracked MVP pick is listed on the site, not posted');
  assert.deepEqual(await picksOf(env, '2026-11-27'), []);
  store.set('trendpicks:2026-11-27', JSON.stringify({ version: 5, bets: [bet()] }));
  assert.deepEqual(await picksOf(env, '2026-11-27'), [], 'an older build\'s record is not read');
});

test('the words: the pick in a line, the other books with the price there and a link the message can carry', () => {
  assert.equal(pickWords(bet()), 'Jalen Brunson Over 19.5 Pts');
  assert.equal(pickWords(parlay()), 'Jalen Brunson Over 19.5 Pts + Jayson Tatum Over 7.5 Reb');
  assert.deepEqual([legWords(leg()), legWords(leg({ side: 'under', statLabel: 'Reb', point: 7.5 })), formWords(leg()), tierWords(bet()), tierWords(bet({ tier: 'strong' })), tierWords(bet({ mvp: true, tier: 'strong' }))], ['Over 19.5 Pts', 'Under 7.5 Reb', '20/20 last 20', 'PERFECT 20/20', 'STRONG', 'MVP PICK']);
  assert.deepEqual(otherBooksLines(bet()), [
    '**FanDuel** −150 · [Open](https://sportsbook.fanduel.com/addToBetslip?marketId=1&selectionId=2)',
    '**BetMGM** −145 · [Open](https://sports.betmgm.com/)',
    '**Caesars** +100 · without Jalen Brunson · [Open](https://sportsbook.caesars.com/)',
  ], 'a link that needs the state filled in falls back to the book itself; a book without the leg says so');
  assert.deepEqual(otherBooksLines(parlay()), ['**FanDuel** +200 · a line moved · [Open](https://sportsbook.fanduel.com/)'], 'a parlay links the book, not one leg');
});

test('the message: the role tagged, the gold card as the picture, the book\'s button, the board under it, and a written form', () => {
  const m = pickMessage(bet(), { png: PNG, role: ROLE });
  assert.equal(m.payload.content, `<@&${ROLE}> 🏆 **PIXEL'S PICK** · Jalen Brunson Over 19.5 Pts · −140 at DraftKings · 1u`);
  assert.deepEqual(m.payload.allowed_mentions, { parse: [], users: [], roles: [ROLE] });
  assert.deepEqual(m.payload.embeds[0], { color: 0xf5c542, image: { url: 'attachment://pick.png' } });
  assert.equal(m.payload.embeds[1].title, 'Also on the board');
  assert.match(m.payload.embeds[1].description, /^\*\*FanDuel\*\* −150/);
  assert.deepEqual(m.payload.attachments, [{ id: 0, filename: 'pick.png' }]);
  assert.equal(m.file.bytes.length, PNG.length);
  assert.deepEqual(m.payload.components[0].components.map((b) => [b.label, b.url]), [['Add to slip · DraftKings −140', 'https://sportsbook.draftkings.com/event/1?outcomes=a'], ["Pixel's Picks", 'https://perpetualpicks.com/app.html']]);
  const plain = pickMessage(bet(), { role: null });
  assert.equal(plain.file, null);
  assert.equal(plain.payload.content, "🏆 **PIXEL'S PICK** · Jalen Brunson Over 19.5 Pts · −140 at DraftKings · 1u");
  assert.deepEqual(plain.payload.allowed_mentions, { parse: [], users: [] });
  assert.equal(plain.payload.embeds[0].title, "🏆 PIXEL'S PICK · −140 at DraftKings");
  assert.match(plain.payload.embeds[0].description, /• \*\*Jalen Brunson\*\* Over 19\.5 Pts · −140\nRecommended \*\*1u\*\*/);
  const p = pickMessage(parlay(), { png: PNG, role: ROLE });
  assert.equal(p.payload.components[0].components[0].url, 'https://sportsbook.draftkings.com/', 'a parlay\'s button opens the book');
  assert.doesNotMatch(JSON.stringify(m.payload), /workers\.dev|\{state\}/);
});

test('an edge pick says why under the picture: the reasons a bullet each, headed by the player on a parlay', () => {
  const reasons = ['Averages 18.5 pts this season and the number asks for 15: 3.5 to spare.', 'Landed in 8 of the last 10 and 4 of the last 5.', "SAC give opposing guards 112% of their usual pts, the 2nd softest in the league (40 player games). That is in the over's favour."];
  const edge = bet({ tier: 'edge', legs: [leg({ tier: 'edge', case: reasons })] });
  assert.deepEqual(whyLines(edge), ['• Averages 18.5 pts this season and the number asks for 15: 3.5 to spare.', '• Landed in 8 of the last 10 and 4 of the last 5.', "• SAC give opposing guards 112% of their usual pts, the 2nd softest in the league \\(40 player games\\). That is in the over's favour."]);
  const m = pickMessage(edge, { png: PNG, role: ROLE });
  assert.deepEqual(m.payload.embeds.map((e) => e.title ?? 'picture'), ['picture', 'Why this one', 'Also on the board']);
  assert.deepEqual(pickMessage(edge, { role: null }).payload.embeds.map((e) => e.title), ["🏆 PIXEL'S PICK · −140 at DraftKings", 'Why this one', 'Also on the board']);
  const two = whyLines(parlay({ legs: [leg({ case: reasons.slice(0, 1) }), leg({ id: 'l2', playerName: 'Jayson Tatum', case: reasons.slice(1, 2) })] }));
  assert.deepEqual(two, ['**Jalen Brunson**', `• ${reasons[0]}`, '**Jayson Tatum**', `• ${reasons[1]}`]);
  assert.deepEqual(whyLines(bet()), [], 'a ticket with no case says nothing');
  assert.equal(whyLines(bet({ legs: [leg({ case: Array(9).fill('x') })] })).length, 5);
});

test('the gold card: the pick, the price and the book, a line a leg with its form, the tier; sized to its legs', () => {
  const svg = pickCardSvg(bet(), { logo: 'data:image/png;base64,AAAA' });
  assert.match(svg, new RegExp(`width="720" height="${pickCardHeight(1)}"`));
  for (const s of ["PIXEL'S PICK", 'PERFECT 20/20', '-140', 'DRAFTKINGS', 'STRAIGHT', 'Jalen Brunson', 'Over 19.5 Pts', '20/20 last 20', 'New York Knicks at Boston Celtics', 'RECOMMENDED', '1u', 'perpetualpicks.com', 'NBA', '#F5C542']) assert.ok(svg.includes(s), s);
  const p = pickCardSvg(parlay({ tier: 'strong', leagues: ['NBA', 'NHL'] }));
  assert.match(p, new RegExp(`height="${pickCardHeight(2)}"`));
  for (const s of ['2-LEG PARLAY', 'Jayson Tatum', 'Over 7.5 Reb', '+105', 'STRONG', 'NBA + NHL']) assert.ok(p.includes(s), s);
  assert.doesNotMatch(p, /<image /, 'no logo given, none drawn');
});

test('the outcome: cash, loss, the hook when every losing leg lost by the half point, push and void; the reply says each leg\'s number', () => {
  const won = bet({ status: 'graded', result: 'win', net: 0.71, legs: [leg({ actual: 27, result: 'win' })] });
  assert.deepEqual(outcomeOf(won), { mark: '✅', word: 'CASH' });
  assert.equal(settleWords(won), '✅ **CASH** · Jalen Brunson Over 19.5 Pts (27) ✓ · **+0.71u**');
  const lost = bet({ status: 'graded', result: 'loss', net: -1, legs: [leg({ actual: 12, result: 'loss' })] });
  assert.deepEqual(outcomeOf(lost), { mark: '❌', word: 'LOSS' });
  assert.equal(settleWords(lost), '❌ **LOSS** · Jalen Brunson Over 19.5 Pts (12) ✗ · **−1.00u**');
  const hook = bet({ status: 'graded', result: 'loss', net: -1, legs: [leg({ actual: 19, result: 'loss' })] });
  assert.equal(hooked(hook.legs[0]), true);
  assert.deepEqual(outcomeOf(hook), { mark: '🪝', word: 'HOOK' });
  assert.equal(settleWords(hook), '🪝 **HOOK** · Jalen Brunson Over 19.5 Pts (19) 🪝 · **−1.00u**');
  assert.equal(hooked(leg({ actual: 8, result: 'loss', side: 'under', point: 7.5 })), true, 'an under hooked from above');
  assert.equal(hooked(leg({ actual: 20, result: 'loss', point: 20 })), false, 'a whole number has no hook');
  const mixed = parlay({ status: 'graded', result: 'loss', net: -1, legs: [leg({ actual: 19, result: 'loss' }), leg({ id: 'l2', playerName: 'Jayson Tatum', statLabel: 'Reb', point: 7.5, actual: 3, result: 'loss' })] });
  assert.deepEqual(outcomeOf(mixed), { mark: '❌', word: 'LOSS' }, 'one leg hooked and one plainly lost is a loss');
  const push = bet({ status: 'graded', result: 'push', net: 0, legs: [leg({ point: 20, actual: 20, result: 'push' })] });
  assert.deepEqual(outcomeOf(push), { mark: '🅿️', word: 'PUSH' });
  assert.equal(settleWords(push), '🅿️ **PUSH** · Jalen Brunson Over 20 Pts (20) = · **+0.00u**');
  const voided = bet({ status: 'void', result: 'void', net: 0, legs: [leg({ result: 'void', voidReason: 'did not play' })] });
  assert.deepEqual(outcomeOf(voided), { mark: '🅿️', word: 'VOID' });
  assert.equal(settleWords(voided), '🅿️ **VOID** · Jalen Brunson Over 19.5 Pts (did not play) ○ · **+0.00u**');
  assert.equal(outcomeOf(bet()), null);
  assert.equal(settleWords(bet()), null);
});

test('a pick is posted once, with its picture and the role, when it is fresh; one that settled unposted or whose game has long started is not posted late', async () => {
  const { env, store } = makeEnv();
  const d = fakeDiscord();
  const picks = async (dateKey) => (dateKey === '2026-11-28' ? [bet(), parlay()] : [bet({ id: '2026-11-27:1', postedAt: NOW - 20 * 3600e3, commenceMs: NOW - 10 * 3600e3 })]);
  assert.deepEqual(await run(env, NOW, d, { picks }), { posted: 2, replied: 0, failed: 0 });
  assert.deepEqual(d.calls.map((c) => [c.method, c.url]), Array(2).fill(['POST', `${HOOK}?wait=true&with_components=true`]));
  assert.equal(d.calls[0].body.content, `<@&${ROLE}> 🏆 **PIXEL'S PICK** · Jalen Brunson Over 19.5 Pts · −140 at DraftKings · 1u`);
  assert.equal(d.calls[0].file.size, PNG.length);
  assert.deepEqual(Object.entries(ledgerOf(store).posts).map(([id, e]) => [id, e.state, e.messageId, e.source]), [['2026-11-28:1', 'open', '900000000000000001', 'picks'], ['2026-11-28:2', 'open', '900000000000000002', 'picks']], 'yesterday\'s, long started, is not posted');
  // The same tick again: nothing more.
  assert.deepEqual(await run(env, NOW + 15 * 60e3, d, { picks }), { posted: 0, replied: 0, failed: 0 });
  assert.equal(d.calls.length, 2);
  // Settled before it was ever posted, or posted hours ago: not posted.
  const late = makeEnv();
  assert.deepEqual(await run(late.env, NOW, d, { picks: async () => [bet({ status: 'graded', result: 'win' }), bet({ id: 'old', postedAt: NOW - POST_WINDOW_MS - 1 })] }), { posted: 0, replied: 0, failed: 0 });
  assert.equal(d.calls.length, 2);
  // No webhook: nothing read or sent.
  assert.deepEqual(await syncPicksDiscord(makeEnv().env, NOW, { deps: { fetch: d.fetch, picks } }), { off: true });
  // An MVP pick is posted like a ticket and filed as one.
  const m = makeEnv();
  await run(m.env, NOW, d, { picks: async () => [bet({ id: 'mvp:2026-11-28:1', mvp: true, tier: 'strong' })] });
  assert.equal(Object.values(ledgerOf(m.store).posts)[0].source, 'mvp');
  // Without a picture the written card goes, and nobody is pinged without a role.
  const w = makeEnv(); const d2 = fakeDiscord();
  await run(w.env, NOW, d2, { picks: async () => [bet()], render: async () => null, config: { hook: HOOK, role: null, bot: null } });
  assert.equal(d2.calls[0].file, null);
  assert.deepEqual(d2.calls[0].body.allowed_mentions, { parse: [], users: [] });
});

test('when a posted pick settles the bot replies to its message with the outcome, once; without the bot the outcome goes as a line of its own', async () => {
  const { env, store } = makeEnv();
  const d = fakeDiscord();
  await run(env, NOW, d, { picks: async () => [bet()] });
  const settled = bet({ status: 'graded', result: 'win', net: 0.71, settledAt: NOW + 5 * 3600e3, legs: [leg({ actual: 27, result: 'win' })] });
  assert.deepEqual(await run(env, NOW + 5 * 3600e3, d, { picks: async () => [settled] }), { posted: 0, replied: 1, failed: 0 });
  assert.equal(d.calls[1].method, 'GET', 'the channel behind the webhook, read once');
  assert.equal(d.calls[1].url, HOOK);
  const r = d.calls[2];
  assert.deepEqual([r.method, r.url, r.headers.Authorization], ['POST', 'https://discord.com/api/v10/channels/1548350580647530496/messages', `Bot ${BOT}`]);
  assert.deepEqual(r.body, { content: '✅ **CASH** · Jalen Brunson Over 19.5 Pts (27) ✓ · **+0.71u**', allowed_mentions: { parse: [] }, message_reference: { message_id: '900000000000000001', fail_if_not_exists: false } });
  const e = ledgerOf(store).posts['2026-11-28:1'];
  assert.deepEqual([e.state, e.result, e.net, e.replied], ['done', 'win', 0.71, 'reply']);
  assert.equal(ledgerOf(store).channelId, '1548350580647530496');
  // Once.
  await run(env, NOW + 6 * 3600e3, d, { picks: async () => [settled] });
  assert.equal(d.calls.length, 3);
  assert.ok(!JSON.stringify(ledgerOf(store)).includes(BOT) && !JSON.stringify(ledgerOf(store)).includes('pickDEF'), 'the ledger holds no secret');
  // Discord refuses the reply: tried again on later ticks, then let go.
  const flaky = makeEnv(); const d3 = fakeDiscord((c) => (c.url.includes('/channels/') ? { status: 500, body: {} } : null));
  await run(flaky.env, NOW, d3, { picks: async () => [bet()] });
  for (let i = 1; i <= 7; i++) await run(flaky.env, NOW + i * 60e3, d3, { picks: async () => [settled] });
  assert.equal(d3.calls.filter((c) => c.url.includes('/channels/')).length, 6, 'six tries');
  assert.deepEqual([ledgerOf(flaky.store).posts['2026-11-28:1'].state, ledgerOf(flaky.store).posts['2026-11-28:1'].replied], ['done', 'failed']);
  // Without the bot: a line under the cards through the webhook, said as an answer.
  const plain = makeEnv(); const d4 = fakeDiscord();
  await run(plain.env, NOW, d4, { picks: async () => [bet()], config: { hook: HOOK, role: ROLE, bot: null } });
  assert.deepEqual(await run(plain.env, NOW + 3600e3, d4, { picks: async () => [settled], config: { hook: HOOK, role: ROLE, bot: null } }), { posted: 0, replied: 1, failed: 0 });
  assert.equal(d4.calls[1].url, `${HOOK}?wait=true`);
  assert.equal(d4.calls[1].body.content, '↩️ ✅ **CASH** · Jalen Brunson Over 19.5 Pts (27) ✓ · **+0.71u**');
  assert.equal(ledgerOf(plain.store).posts['2026-11-28:1'].replied, 'plain');
});

test('the status says what is set up and what went out, never an address or the token', async () => {
  const { env } = makeEnv({ DISCORD_PICKS_WEBHOOK: HOOK, DISCORD_LIVE_ROLE_ID: ROLE, DISCORD_BOT_TOKEN: BOT });
  const d = fakeDiscord();
  await syncPicksDiscord(env, NOW, { deps: { fetch: d.fetch, picks: async () => [bet()], render: async () => PNG } });
  const s = await picksStatus(env);
  assert.deepEqual([s.channel, s.secretRejected, s.role, s.bot, s.botRejected, s.posted, s.open, s.replied, s.lastPostAt, s.lastError], [true, false, true, true, false, 1, 1, 0, NOW, null]);
  assert.ok(!JSON.stringify(s).includes('pickDEF') && !JSON.stringify(s).includes(BOT.slice(0, 12)));
  assert.deepEqual([(await picksStatus({ DISCORD_PICKS_WEBHOOK: 'nope', POTD_KV: env.POTD_KV })).secretRejected, (await picksStatus({ DISCORD_BOT_TOKEN: 'nope', POTD_KV: env.POTD_KV })).botRejected, (await picksStatus({ POTD_KV: env.POTD_KV })).channel], [true, true, false]);
});

test('a pick whose game is held over is still answered, from its own day\'s record', async () => {
  const { env, store } = makeEnv();
  const d = fakeDiscord();
  const asked = [];
  const day = (list) => async (dateKey) => { asked.push(dateKey); return dateKey === '2026-11-28' ? list : []; };
  await run(env, NOW, d, { picks: day([bet()]) });
  assert.equal(ledgerOf(store).posts['2026-11-28:1'].date, '2026-11-28');
  // Three days on the day's record is neither today's nor yesterday's: it is read because the card is still open.
  const later = NOW + 3 * 86400e3;
  const settled = bet({ status: 'graded', result: 'loss', net: -1, settledAt: later, legs: [leg({ actual: 19, result: 'loss' })] });
  asked.length = 0;
  assert.deepEqual(await run(env, later, d, { picks: day([settled]) }), { posted: 0, replied: 1, failed: 0 });
  assert.ok(asked.includes('2026-11-28'), `read ${asked.join(', ')}`);
  assert.equal(d.calls.at(-1).body.content, '🪝 **HOOK** · Jalen Brunson Over 19.5 Pts (19) 🪝 · **−1.00u**');
  assert.equal(d.calls.at(-1).body.message_reference.message_id, '900000000000000001');
  // Answered, the day is no longer read for it.
  asked.length = 0;
  await run(env, later + 3600e3, d, { picks: day([settled]) });
  assert.ok(!asked.includes('2026-11-28'));
});

test('the picks channel\'s cards and replies are never taken down: no delete, no edit, no mark for the sweep, no entry in it', async () => {
  const hooks = Object.fromEntries(['DISCORD_LIVE_WEBHOOK', 'DISCORD_LIVE_LEAN_WEBHOOK', 'DISCORD_UPDATES_WEBHOOK', 'DISCORD_LIVE_BASKETBALL_WEBHOOK', 'DISCORD_NBA_RESULTS_WEBHOOK', 'DISCORD_FOOTBALL_WEBHOOK', 'DISCORD_NFL_RESULTS_WEBHOOK', 'DISCORD_WINS_WEBHOOK', 'DISCORD_PREGAME_WEBHOOK']
    .map((k, i) => [k, `https://discord.com/api/webhooks/82345678901234568${i}/other${i}_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEFG`]));
  const { env, store } = makeEnv({ ...hooks, DISCORD_PICKS_WEBHOOK: HOOK });
  // The sweep knows no channel whose webhook is the picks channel's, under any name.
  assert.ok(!('picks' in PURGE_CHANNELS) && !('pixel-picks' in PURGE_CHANNELS));
  for (const [name, hookOf] of Object.entries(PURGE_CHANNELS)) assert.notEqual(hookOf(env), HOOK, `${name} is not the picks channel`);
  assert.equal(await markForPurge(env, 'picks', '900000000000000001', NOW), false);
  assert.equal(await markForDayClear(env, 'picks', '900000000000000001', NOW), false);

  env.POTD_KV.list = async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name, metadata: null })) });
  // A pick posted, settled and answered, then weeks of sweeps: Discord is only ever sent to, and nothing is marked.
  const d = fakeDiscord();
  await run(env, NOW, d, { picks: async () => [bet()] });
  await run(env, NOW + 5 * 3600e3, d, { picks: async () => [bet({ status: 'graded', result: 'win', net: 0.71, legs: [leg({ actual: 27, result: 'win' })] })] });
  for (const days of [0, 1, 15, 40]) await purgeLiveCards(env, NOW + days * 86400e3, { deps: { fetch: d.fetch } });
  assert.deepEqual([...new Set(d.calls.map((c) => c.method))].sort(), ['GET', 'POST']);
  assert.ok(![...store.keys()].some((k) => k.startsWith('discord:purge:') || k.startsWith('discord:dayclear:')), [...store.keys()].join(', '));
  assert.equal(ledgerOf(store).posts['2026-11-28:1'].state, 'done');

  // The file itself: it sends and replies, and has nothing that deletes, edits or hands a message to the sweep.
  const src = readFileSync(new URL('../worker/src/discord-picks.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(src, /DELETE|PATCH|discord-purge|markFor/);
});
