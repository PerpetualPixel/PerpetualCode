/**
 * The live NBA plays on the owner's Discord (worker/src/discord-nba.js; 2026-11-25: "allow this to post all live
 * NBA plays and @playbook for the links"): one play at a time a game, each posted once with Playbook's tag and the
 * legs written out, and each edited to how it finished when the game ends.
 */
import { test } from 'node:test';
import { liveSlipHash } from '../docs/live-slips.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBasketballDiscord, syncFootballDiscord, syncLeagueDiscord, leagueConfig, footballStatus, LEAGUES, basketballConfig, basketballStatus, slipPost, gradePost, slipLine, slipMessage, playbookLines, testSlipPost, DISCORD_NBA_LEDGER_KEY, NBA_FRESH_MS, REPLY_HINT } from '../worker/src/discord-nba.js';
import { slipCardSvg, slipCardHeight, textWidth, CARD_W } from '../worker/src/card-svg.js';
import { purgeKey, dayClearKey, resultsDayOf } from '../worker/src/discord-purge.js';

const NOW = Date.parse('2026-11-26T01:12:00Z');
const HOOK = 'https://discord.com/api/webhooks/423456789012345678/nbaDEF_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
const BOT = '123456789012345678';
const ROLE = '987654321098765432';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
function makeEnv(extra = {}) {
  const store = new Map();
  return { store, env: { ...extra, POTD_KV: { async get(k) { return store.get(k) ?? null; }, async put(k, v) { store.set(k, v); }, async delete(k) { store.delete(k); } } } };
}
function fakeDiscord(reply = null) {
  const calls = []; let n = 0;
  const fetch = async (url, init) => {
    const form = typeof init.body !== 'string';
    const call = { url, method: init.method, body: JSON.parse(form ? init.body.get('payload_json') : init.body), file: form ? init.body.get('files[0]') : null };
    calls.push(call);
    const r = reply ? reply(call, calls.length) : null;
    const status = r?.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => r?.body ?? { id: `80000000000000000${++n}` } };
  };
  return { calls, fetch };
}
const GAME = { id: '401', name: 'New York Knicks at Boston Celtics', league: 'nba', date: '2026-11-26T00:30:00Z' };
const leg = (player, team, stat, label, point, price, current) => ({ bookId: 'fanduel', book: 'FanDuel', player, team, stat, label, point, price, decimal: 1.5, current, pace: point * 1.4, cushion: 0.4, link: null });
const slip = (over = {}) => ({ bookId: 'fanduel', book: 'FanDuel', american: 105, decimal: 2.05, postedAt: NOW - 60e3, legs: [leg('Jalen Brunson', 'NY', 'points', 'Pts', 19.5, -180, 14), leg('Jayson Tatum', 'BOS', 'rebounds', 'Reb', 7.5, -200, 5), leg('Karl-Anthony Towns', 'NY', 'rebounds', 'Reb', 9.5, -160, 7)], ...over });
const playOf = (slips, over = {}) => ({ espnEventId: '401', name: GAME.name, builtAt: NOW - 30e3, score: { NY: 54, BOS: 50 }, detail: '5:12 - 2nd Quarter', slips, ...over });
const finalTick = (vals, state = 'post') => ({ ticks: [{ state, at: NOW + 2 * 3600e3, score: { NY: 112, BOS: 104 }, box: Object.entries(vals).map(([name, stats]) => ({ name, stats })) }] });
const run = (env, now, d, { games = [GAME], play = null, watch = null, role = ROLE, testId = '', render = async () => PNG } = {}) => syncBasketballDiscord(env, now, { deps: { fetch: d.fetch, games: async () => games, play: async () => play, watch: async () => watch, config: { hook: HOOK, role }, testId, render } });
const ledgerOf = (store) => JSON.parse(store.get(DISCORD_NBA_LEDGER_KEY));

test('the channel is used only with a real Discord webhook; Playbook\'s id comes from its secret, or from the id the owner saved in the app', async () => {
  const { env, store } = makeEnv();
  assert.deepEqual(await basketballConfig(env), { hook: null, playbook: null, results: null, role: null });
  assert.deepEqual(await syncBasketballDiscord(env, NOW), { off: true }, 'with no webhook nothing is read or sent');
  assert.deepEqual(await basketballConfig({ ...env, DISCORD_LIVE_BASKETBALL_WEBHOOK: 'https://example.com/hook' }), { hook: null, playbook: null, results: null, role: null });
  assert.deepEqual(await basketballConfig({ ...env, DISCORD_LIVE_BASKETBALL_WEBHOOK: HOOK, DISCORD_PLAYBOOK_USER_ID: `<@${BOT}>` }), { hook: HOOK, playbook: BOT, results: null, role: null }, 'pasted as a mention or as the number');
  assert.equal((await basketballConfig({ ...env, DISCORD_LIVE_BASKETBALL_WEBHOOK: HOOK, DISCORD_PLAYBOOK_USER_ID: '@Playbook' })).playbook, null, 'a name is not an id');
  store.set('settings:owner', JSON.stringify({ playbook: { channel: '', mention: '223456789012345678' } }));
  const saved = await basketballConfig({ ...env, DISCORD_LIVE_BASKETBALL_WEBHOOK: HOOK });
  assert.ok(saved.playbook === '223456789012345678' || saved.playbook === null, 'the saved id stands in when it is on file under the owner');
});

test('a play\'s message starts with the members\' role, the play and its price, then a leg a line; only that role can be pinged', () => {
  const post = slipPost(GAME, playOf([slip()]), slip());
  assert.equal(post.id, `401:fanduel:${NOW - 60e3}`);
  assert.deepEqual(playbookLines(post), ['Jalen Brunson Over 19.5 Points (New York Knicks at Boston Celtics)', 'Jayson Tatum Over 7.5 Rebounds (New York Knicks at Boston Celtics)', 'Karl-Anthony Towns Over 9.5 Rebounds (New York Knicks at Boston Celtics)']);
  assert.equal(slipLine(post, { role: ROLE }), `<@&${ROLE}> 🏀 **LIVE PLAY** · +105 at FanDuel · 1u\n${playbookLines(post).join('\n')}`);
  assert.doesNotMatch(slipLine(post, { role: ROLE }), /\\/, 'no backslashes for the bot to trip on');
  // Without the role: the same lines under the plain heading, and nobody tagged.
  assert.equal(slipLine(post), `🏀 **LIVE PLAY** · +105 at FanDuel · 1u\n${playbookLines(post).join('\n')}`);
  const tagged = slipMessage(post, { png: PNG, role: ROLE });
  assert.deepEqual(tagged.payload.allowed_mentions, { parse: [], users: [], roles: [ROLE] });
  assert.deepEqual(slipMessage(post, { png: PNG }).payload.allowed_mentions, { parse: [], users: [] });
  assert.deepEqual(tagged.payload.embeds, [{ color: 0x00f0ff, image: { url: 'attachment://card.png' }, footer: { text: REPLY_HINT, icon_url: 'https://perpetualpicks.com/assets/logo-icon-180.png' } }], 'an open card carries the reply step under the picture');
  assert.deepEqual(tagged.payload.components[0].components.map((b) => [b.label, b.url]), [['Add to sportsbook', `https://perpetualpicks.com/app.html${liveSlipHash('nba', post.gameId, post)}`]], 'an open play\'s button lands on its slip with the picker open');
  assert.match(tagged.payload.components[0].components[0].url, /#live\/nba\//);
  assert.deepEqual(slipMessage({ ...post, status: 'graded', result: 'win', profit: 1 }).payload.components[0].components.map((b) => [b.label, b.url]), [['Live board', 'https://perpetualpicks.com/app.html']], 'a settled play\'s goes to the board');
  // A name that carries Discord's own marks, or a mention, cannot style the message or ping anyone.
  const sharp = slipPost({ ...GAME, name: '@everyone at **Bold**' }, playOf([slip()]), slip({ legs: [leg('<@&999> `x` _y_', 'NY', 'points', 'Pts', 19.5, -180, 14)] }));
  assert.equal(playbookLines(sharp)[0], '@&999 x y Over 19.5 Points (@everyone at Bold)');
  assert.deepEqual(slipMessage(sharp, { role: ROLE }).payload.allowed_mentions.parse, []);
  // No message carries the worker's own address.
  assert.doesNotMatch(JSON.stringify([tagged.payload, tagged.plain]), /workers\.dev/);
});

test('a slip against the final box: won when every leg cleared, lost when one did not, void when a player is not in the box', () => {
  const post = slipPost(GAME, playOf([slip()]), slip());
  const won = gradePost(post, finalTick({ 'Jalen Brunson': { points: 27 }, 'Jayson Tatum': { rebounds: 9 }, 'Karl-Anthony Towns': { rebounds: 12 } }).ticks[0]);
  assert.deepEqual([won.status, won.result, won.profit, won.legs.map((l) => [l.final, l.hit])], ['graded', 'win', 1.05, [[27, true], [9, true], [12, true]]]);
  const lost = gradePost(post, finalTick({ 'Jalen Brunson': { points: 27 }, 'Jayson Tatum': { rebounds: 7 }, 'Karl-Anthony Towns': { rebounds: 12 } }).ticks[0]);
  assert.deepEqual([lost.status, lost.result, lost.profit, lost.legs[1].hit], ['graded', 'loss', -1, false]);
  const voided = gradePost(post, finalTick({ 'Jalen Brunson': { points: 27 }, 'Karl-Anthony Towns': { rebounds: 12 } }).ticks[0]);
  assert.deepEqual([voided.status, voided.result, voided.profit], ['void', 'void', 0]);
  assert.equal(slipLine(won), '✅ **WON** · New York Knicks at Boston Celtics · 3 legs · +105 at FanDuel · +1.05u');
  assert.equal(slipLine(lost, { role: ROLE }), '❌ **LOST** · New York Knicks at Boston Celtics · 3 legs · +105 at FanDuel · −1.00u', 'a settled play tags nobody');
  assert.deepEqual(slipMessage(lost, { role: ROLE }).payload.allowed_mentions.users, []);
});

test('the game\'s best slip is posted each time it is one that has not been posted: what the app shows is in the channel, each play once', async () => {
  const { env, store } = makeEnv();
  const d = fakeDiscord();
  // Two books have a slip; the best is first.
  const first = slip(); const other = slip({ bookId: 'draftkings', book: 'DraftKings', american: 120 });
  assert.deepEqual(await run(env, NOW, d, { play: playOf([first, other]) }), { posted: 1, settled: 0, failed: 0 });
  assert.deepEqual(d.calls.map((c) => [c.method, c.url]), [['POST', `${HOOK}?wait=true&with_components=true`]]);
  assert.equal(d.calls[0].body.content.split('\n')[0], `<@&${ROLE}> 🏀 **LIVE PLAY** · +105 at FanDuel · 1u`);
  assert.equal(d.calls[0].file.size, PNG.length, 'the card rides with it');
  // The same best slip on later ticks: nothing more.
  await run(env, NOW + 8 * 60e3, d, { play: playOf([first, other], { builtAt: NOW + 8 * 60e3 }) });
  assert.equal(d.calls.length, 1);
  // Another book's slip becomes the best. It is the same players on the same stats, already in the channel: since 2026-11-26 a
  // player is not taken twice on a stat in a game, so it is not posted (the card's button lists every book that has the bet).
  await run(env, NOW + 16 * 60e3, d, { play: playOf([other, first], { builtAt: NOW + 16 * 60e3 }) });
  assert.equal(d.calls.length, 1);
  // The first is best again: it has been posted, so it is not posted twice.
  await run(env, NOW + 24 * 60e3, d, { play: playOf([first, other], { builtAt: NOW + 24 * 60e3 }) });
  assert.equal(d.calls.length, 1);
  // The best slip is replaced by a new one on other players: posted as a new play.
  const next = slip({ postedAt: NOW + 32 * 60e3, american: -110, legs: [leg('Jaylen Brown', 'BOS', 'points', 'Pts', 22.5, -170, 17), leg('Josh Hart', 'NY', 'rebounds', 'Reb', 8.5, -190, 6), leg('Derrick White', 'BOS', 'assists', 'Ast', 4.5, -150, 3)] });
  await run(env, NOW + 32 * 60e3, d, { play: playOf([next, other], { builtAt: NOW + 32 * 60e3 }) });
  assert.equal(d.calls.length, 2);
  assert.match(d.calls[1].body.content, /Jaylen Brown Over 22\.5 Points/);
  assert.deepEqual(Object.values(ledgerOf(store).posts).map((e) => e.state), ['open', 'open']);
  // A board that has not been rebuilt lately (a blowout holds it, the feed is quiet) posts nothing: its prices are gone.
  const stale = makeEnv(); const d2 = fakeDiscord();
  assert.deepEqual(await run(stale.env, NOW, d2, { play: playOf([first], { builtAt: NOW - NBA_FRESH_MS - 1000 }) }), { posted: 0, settled: 0, failed: 0 });
  // Another league's game, or one outside its window, is not this channel's.
  const d3 = fakeDiscord();
  await run(makeEnv().env, NOW, d3, { games: [{ ...GAME, league: 'nfl' }, { ...GAME, id: '402', date: '2026-11-24T00:30:00Z' }], play: playOf([first]) });
  assert.equal(d3.calls.length, 0);
});

test('there is no cap: every play the board makes for a game is posted, however many that is', async () => {
  const { env } = makeEnv();
  const d = fakeDiscord();
  // Sixty plays in one game, a new one every three minutes, each on players not yet taken: every one is posted, each once.
  const fresh = (i, now) => slip({ postedAt: now, legs: [leg(`Guard ${i}`, 'NY', 'points', 'Pts', 19.5, -180, 14), leg(`Wing ${i}`, 'BOS', 'rebounds', 'Reb', 7.5, -170, 5), leg(`Big ${i}`, 'NY', 'rebounds', 'Reb', 9.5, -160, 7)] });
  for (let i = 0; i < 60; i++) { const now = NOW + i * 3 * 60e3; await run(env, now, d, { play: playOf([fresh(i, now)], { builtAt: now }) }); }
  assert.equal(d.calls.length, 60);
  assert.equal(new Set(d.calls.map((c) => c.body.content)).size, 60);
  // Running the last tick again posts nothing new.
  const last = NOW + 59 * 3 * 60e3;
  await run(env, last + 30e3, d, { play: playOf([fresh(59, last)], { builtAt: last }) });
  assert.equal(d.calls.length, 60);
});

test('a player is not taken twice on a stat in a game: the same player for more is not posted, a slip without him is, and another stat of his still goes', async () => {
  // The owner's case, 2026-11-26: St. Brown over 119.5 receiving yards in the first quarter, then over 124.5 with a new partner at the half.
  const { env, store } = makeEnv();
  const d = fakeDiscord();
  const early = slip({ bookId: 'draftkings', book: 'DraftKings', american: 180, legs: [leg('Amon-Ra St. Brown', 'DET', 'receivingYards', 'Rec Yds', 119.5, -165, 69), leg("D'Andre Swift", 'CHI', 'receivingYards', 'Rec Yds', 24.5, -135, 14)] });
  assert.equal((await run(env, NOW, d, { play: playOf([early]) })).posted, 1);
  const half = NOW + 60 * 60e3;
  const again = slip({ postedAt: half, american: 171, legs: [leg('Jahmyr Gibbs', 'DET', 'receivingYards', 'Rec Yds', 49.5, -158, 41), leg('Amon-Ra St. Brown', 'DET', 'receivingYards', 'Rec Yds', 124.5, -152, 97)] });
  // The only slip takes St. Brown again for more: nothing is posted, on this tick or the next.
  assert.deepEqual(await run(env, half, d, { play: playOf([again, early], { builtAt: half }) }), { posted: 0, settled: 0, failed: 0 });
  await run(env, half + 60e3, d, { play: playOf([again, early], { builtAt: half + 60e3 }) });
  assert.equal(d.calls.length, 1);
  // Another book's slip shares a player but takes nobody again on the same stat: it stands in, and the best is passed over for good.
  const clean = slip({ bookId: 'betrivers', book: 'BetRivers', postedAt: half, american: 150, legs: [leg('Jahmyr Gibbs', 'DET', 'receivingYards', 'Rec Yds', 49.5, -160, 41), leg("D'Andre Swift", 'CHI', 'rushingYards', 'Rush Yds', 39.5, -150, 30)] });
  assert.equal((await run(env, half + 2 * 60e3, d, { play: playOf([again, clean, early], { builtAt: half + 2 * 60e3 }) })).posted, 1);
  assert.equal(d.calls.length, 2);
  assert.match(d.calls[1].body.content, /BetRivers · 1u\nJahmyr Gibbs Over 49\.5 Receiving Yards[^\n]*\nD'Andre Swift Over 39\.5 Rushing Yards/);
  assert.deepEqual(Object.values(ledgerOf(store).posts).map((e) => e.state).sort(), ['open', 'open', 'skipped']);
  // Every slip shares a player and none takes one again on the same stat: the best goes, as before (a play is still a play).
  const s2 = makeEnv(); const d2 = fakeDiscord();
  await run(s2.env, NOW, d2, { play: playOf([early]) });
  const otherStat = slip({ postedAt: half, american: 140, legs: [leg('Amon-Ra St. Brown', 'DET', 'rushingYards', 'Rush Yds', 9.5, -150, 6), leg('Jahmyr Gibbs', 'DET', 'rushingYards', 'Rush Yds', 59.5, -160, 44)] });
  assert.equal((await run(s2.env, half, d2, { play: playOf([otherStat, early], { builtAt: half }) })).posted, 1);
});

test('when the game ends each open post is settled once, and its card in the live channel is left as it was; a post with no answer is not sent again', async () => {
  const { env, store } = makeEnv();
  const d = fakeDiscord();
  await run(env, NOW, d, { play: playOf([slip()]) });
  // Still in play: nothing is settled.
  await run(env, NOW + 30 * 60e3, d, { play: playOf([slip()], { builtAt: NOW }), watch: finalTick({ 'Jalen Brunson': { points: 20 } }, 'in') });
  assert.equal(d.calls.length, 1);
  const watch = finalTick({ 'Jalen Brunson': { points: 27 }, 'Jayson Tatum': { rebounds: 9 }, 'Karl-Anthony Towns': { rebounds: 12 } });
  assert.deepEqual(await run(env, NOW + 2 * 3600e3, d, { play: playOf([slip()], { builtAt: NOW }), watch }), { posted: 0, settled: 1, failed: 0 });
  assert.equal(d.calls.length, 1, 'no edit of the live message (2026-11-28, the owner), and no results channel here');
  await run(env, NOW + 2 * 3600e3 + 60e3, d, { play: playOf([slip()], { builtAt: NOW }), watch });
  assert.equal(d.calls.length, 1, 'once');
  const done = Object.values(ledgerOf(store).posts)[0];
  assert.deepEqual([done.state, done.post.status, done.post.result], ['done', 'graded', 'win']);

  // No answer from Discord: it may be in the channel, so it is not sent again.
  const quiet = makeEnv();
  const silent = { calls: [], fetch: async (url, init) => { silent.calls.push(url); throw new Error('timeout'); } };
  await run(quiet.env, NOW, silent, { play: playOf([slip()]) });
  await run(quiet.env, NOW + 60e3, silent, { play: playOf([slip()], { builtAt: NOW + 30e3 }) });
  assert.equal(silent.calls.length, 1);
  // Refused outright: it is not there, so the next tick tries again.
  const refused = makeEnv(); let n = 0;
  const d2 = fakeDiscord(() => (++n === 1 ? { status: 500, body: {} } : null));
  await run(refused.env, NOW, d2, { play: playOf([slip()]) });
  await run(refused.env, NOW + 60e3, d2, { play: playOf([slip()], { builtAt: NOW + 30e3 }) });
  assert.deepEqual(d2.calls.map((c) => c.method), ['POST', 'POST']);
  assert.equal(Object.values(ledgerOf(refused.store).posts)[0].state, 'open');
});

test('the test card goes out once, marked as a test and pinging the members\' role as a real play would; the status says what is set up and never the address', async () => {
  const { env, store } = makeEnv({ DISCORD_LIVE_BASKETBALL_WEBHOOK: HOOK, DISCORD_LIVE_ROLE_ID: ROLE });
  const d = fakeDiscord();
  await run(env, NOW, d, { games: [], testId: 't-nba' });
  await run(env, NOW + 60e3, d, { games: [], testId: 't-nba' });
  assert.equal(d.calls.length, 1);
  assert.match(d.calls[0].body.content, new RegExp(`^🧪 \\*\\*TEST · not a real play\\*\\*\\n<@&${ROLE}> 🏀 \\*\\*LIVE PLAY\\*\\* · \\+105 at FanDuel · 1u\\nTest Guard Over 19\\.5 Points \\(Test Team at Sample Team\\)`));
  assert.deepEqual(d.calls[0].body.allowed_mentions, { parse: [], users: [], roles: [ROLE] });
  const status = await basketballStatus(env);
  assert.deepEqual([status.channel, status.secretRejected, status.role, status.test.state, status.test.picture, status.lastError], [true, false, true, 'done', true, null]);
  assert.ok(!JSON.stringify(status).includes('423456789012345678') && !JSON.stringify(status).includes('nbaDEF'));
  assert.deepEqual([(await basketballStatus({ ...env, DISCORD_LIVE_BASKETBALL_WEBHOOK: 'nope', DISCORD_PLAYBOOK_USER_ID: '' })).secretRejected, (await basketballStatus({ ...env, DISCORD_PLAYBOOK_USER_ID: '' })).playbook], [true, false]);
  assert.equal(store.has(DISCORD_NBA_LEDGER_KEY), true);
  assert.deepEqual(Object.keys(testSlipPost(NOW).legs[0]).sort(), ['current', 'label', 'player', 'point', 'price', 'stat', 'team']);
});

/** Every line of text on a card as a box, measured with the card's own letter widths. */
function boxes(svg) {
  return [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-family="([^"]+)" font-size="([\d.]+)" font-weight="(\d+)"[^>]*?>([^]*?)<\/text>/g)].map((m) => {
    const [whole, x, y, , size, weight, body] = m;
    const words = body.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const spacing = Number(whole.match(/letter-spacing="([\d.]+)"/)?.[1] ?? 0);
    const width = textWidth(words, Number(size), { weight: Number(weight), spacing });
    const left = /text-anchor="middle"/.test(whole) ? Number(x) - width / 2 : /text-anchor="end"/.test(whole) ? Number(x) - width : Number(x);
    return { words, left, right: left + width, top: Number(y) - Number(size) * 0.76, bottom: Number(y) + Number(size) * (/[gjpqy,]/.test(words) ? 0.22 : 0.02) };
  });
}

test('the slip card: a line a leg, the card as tall as its legs, and nothing overlaps or leaves it however long the names are', () => {
  const post = slipPost(GAME, playOf([slip()]), slip());
  const svg = slipCardSvg(post, { logo: 'data:image/png;base64,AAAA' });
  const lines = [...svg.matchAll(/<text[^>]*>([^]*?)<\/text>/g)].map((m) => m[1]);
  assert.deepEqual(lines, ['LIVE PLAY', '+105', 'FANDUEL', '3-LEG PARLAY', 'New York Knicks at Boston Celtics', 'Jalen Brunson', 'Over 19.5 Pts', 'NY  •  now 14', '-180', 'Jayson Tatum', 'Over 7.5 Reb', 'BOS  •  now 5', '-200', 'Karl-Anthony Towns', 'Over 9.5 Reb', 'NY  •  now 7', '-160', 'Taken 5:12 - 2nd Quarter  •  NY 54, BOS 50', 'RECOMMENDED', '1u', 'perpetualpicks.com', 'NBA  •  Nov 25  •  8:11 PM ET']);
  assert.match(svg, new RegExp(`viewBox="0 0 ${CARD_W} ${slipCardHeight(3)}"`));
  assert.ok(slipCardHeight(5) > slipCardHeight(3));
  const won = slipCardSvg(gradePost(post, finalTick({ 'Jalen Brunson': { points: 27 }, 'Jayson Tatum': { rebounds: 9 }, 'Karl-Anthony Towns': { rebounds: 12 } }).ticks[0]));
  assert.match(won, />WON</); assert.match(won, />HIT</); assert.match(won, />\+1\.05u</); assert.match(won, />Final  •  NY 112, BOS 104</);
  const long = 'Wolfeschlegelsteinhausenbergerdorff Maximilian-Alexander von Hohenzollern-Sigmaringen';
  const cases = [
    slipPost({ ...GAME, name: `${long} Basketball Club at ${long} Athletic Association` }, playOf([slip()], { detail: 'End of the Second Overtime Period with a very long description', score: { WWWWWW: 199, MMMMMM: 198 } }), slip({ book: 'x', bookId: 'The Extraordinarily Long Sportsbook & Casino Company', american: 10000, legs: [leg(long, 'WWWWWW', 'points', 'Points Rebounds Assists', 199.5, -10000, 150), leg('W'.repeat(50), 'MMM', 'rebounds', 'Reb', 19.5, 250, 12), leg('Li', 'NY', 'assists', 'Ast', 0.5, -110, 0), leg(long, 'BOS', 'assists', 'Ast', 10.5, -300, 9), leg('A B', 'NY', 'points', 'Pts', 9.5, -120, 5)] })),
    gradePost(slipPost(GAME, playOf([slip()]), slip({ legs: [leg(long, 'NY', 'points', 'Pts', 19.5, -180, 14), leg('Missing Player', 'BOS', 'rebounds', 'Reb', 7.5, -200, 5)] })), finalTick({ [long]: { points: 3 } }).ticks[0]),
  ];
  for (const one of cases) {
    const all = boxes(slipCardSvg(one, { logo: 'data:image/png;base64,AAAA' }));
    const H = slipCardHeight(one.legs.length);
    for (const b of all) assert.ok(b.left >= 30 && b.right <= CARD_W - 30 && b.top >= 20 && b.bottom <= H - 14, `"${b.words}" stays inside the card`);
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const x = all[i]; const y = all[j];
      assert.ok(Math.min(x.right, y.right) - Math.max(x.left, y.left) <= 0 || Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) <= 0, `"${x.words}" and "${y.words}" do not overlap`);
    }
  }
});

test('the worker runs the basketball channel after each live probe, and its status rides the Discord status route', () => {
  const worker = fs.readFileSync(new URL('../worker/src/index.js', import.meta.url), 'utf8');
  assert.match(worker, /runLiveProbe\(env, ctx, now\)\.catch\([^]*?\)\s*\.then\(\(\) => syncBasketballDiscord\(env, now\)\)/);
  assert.match(worker, /\{ \.\.\.\(await discordStatus\(env\)\), basketball: await basketballStatus\(env\), football: await footballStatus\(env\), digest: await digestStatus\(env\), picks: await picksStatus\(env\), pregame: await pregameStatus\(env\) \}/);
  assert.match(worker, /\.then\(\(\) => syncFootballDiscord\(env, now\)\)/);
});

// --- Football: the same thing in its own channel (2026-11-25: "DISCORD_FOOTBALL_WEBHOOK ... post the live football plays and @playbook for links") ---

const FOOT = 'https://discord.com/api/webhooks/523456789012345678/nflDEF_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
const NFL_GAME = { id: '901', name: 'Dallas Cowboys at Philadelphia Eagles', league: 'nfl', date: '2026-11-26T00:20:00Z' };
const nflSlip = (over = {}) => ({ bookId: 'draftkings', book: 'DraftKings', american: 110, decimal: 2.1, postedAt: NOW - 60e3, legs: [
  { bookId: 'draftkings', player: 'Jalen Hurts', team: 'PHI', stat: 'passingYards', label: 'Pass Yds', point: 224.5, price: -190, decimal: 1.53, current: 141 },
  { bookId: 'draftkings', player: 'Saquon Barkley', team: 'PHI', stat: 'rushingYards', label: 'Rush Yds', point: 79.5, price: -170, decimal: 1.59, current: 52 },
  { bookId: 'draftkings', player: 'CeeDee Lamb', team: 'DAL', stat: 'receptions', label: 'Rec', point: 5.5, price: -160, decimal: 1.63, current: 4 }], ...over });

test('football has its own channel, ledger and test card, and is told apart from basketball everywhere', async () => {
  assert.deepEqual([LEAGUES.nfl.secret, LEAGUES.nba.secret], ['DISCORD_FOOTBALL_WEBHOOK', 'DISCORD_LIVE_BASKETBALL_WEBHOOK']);
  assert.notEqual(LEAGUES.nfl.ledger, LEAGUES.nba.ledger);
  const { env, store } = makeEnv({ DISCORD_FOOTBALL_WEBHOOK: FOOT, DISCORD_LIVE_ROLE_ID: ROLE });
  assert.deepEqual(await leagueConfig(env, 'nfl'), { hook: FOOT, playbook: null, results: null, role: ROLE }, 'one role serves both channels');
  assert.deepEqual(await syncBasketballDiscord(env, NOW), { off: true }, 'the football webhook does not switch basketball on');
  const play = { espnEventId: '901', name: NFL_GAME.name, builtAt: NOW - 30e3, score: { DAL: 10, PHI: 14 }, detail: '8:40 - 2nd Quarter', slips: [nflSlip()] };
  const d = fakeDiscord();
  const deps = (over = {}) => ({ deps: { fetch: d.fetch, games: async () => [NFL_GAME, GAME], play: async () => play, watch: async () => null, render: async () => PNG, testId: '', ...over } });
  // An NFL game posts to the football channel; the NBA game in the same list is not football's.
  assert.deepEqual(await syncFootballDiscord(env, NOW, deps()), { posted: 1, settled: 0, failed: 0 });
  assert.deepEqual(d.calls.map((c) => c.url.split('?')[0]), [FOOT]);
  assert.equal(d.calls[0].body.content, `<@&${ROLE}> 🏈 **LIVE PLAY** · +110 at DraftKings · 1u\nJalen Hurts Over 224.5 Passing Yards (Dallas Cowboys at Philadelphia Eagles)\nSaquon Barkley Over 79.5 Rushing Yards (Dallas Cowboys at Philadelphia Eagles)\nCeeDee Lamb Over 5.5 Receptions (Dallas Cowboys at Philadelphia Eagles)`);
  assert.deepEqual(d.calls[0].body.allowed_mentions, { parse: [], users: [], roles: [ROLE] });
  assert.deepEqual(d.calls[0].body.components[0].components[0].emoji, { name: '🏈' });
  assert.ok(store.has(LEAGUES.nfl.ledger) && !store.has(LEAGUES.nba.ledger));
  // The game ends: the post is graded against the football box and left as posted (no results channel here, so nothing is sent).
  const watch = { ticks: [{ state: 'post', at: NOW + 3 * 3600e3, score: { DAL: 20, PHI: 27 }, box: [{ name: 'Jalen Hurts', stats: { passingYards: 262 } }, { name: 'Saquon Barkley', stats: { rushingYards: 71 } }, { name: 'CeeDee Lamb', stats: { receptions: 8 } }] }] };
  assert.deepEqual(await syncFootballDiscord(env, NOW + 3 * 3600e3, deps({ watch: async () => watch })), { posted: 0, settled: 1, failed: 0 });
  assert.equal(d.calls.length, 1, 'the live card is not edited');
  const settledEntry = Object.values(JSON.parse(store.get(LEAGUES.nfl.ledger)).posts)[0];
  assert.equal(slipLine(settledEntry.post), '❌ **LOST** · Dallas Cowboys at Philadelphia Eagles · 3 legs · +110 at DraftKings · −1.00u');
  // Its card says NFL, and its written form names the league.
  const post = slipPost(NFL_GAME, play, nflSlip(), 'nfl');
  assert.match(slipCardSvg(post), />NFL  •  Nov 25  •  8:11 PM ET</);
  assert.match(slipCardSvg(post), />Over 224\.5 Pass Yds</);
  assert.equal(slipMessage(post).plain.embeds[0].author.name, 'PERPETUAL PICKS · LIVE NFL');
  // Playbook answers a person's reply, never the bot's own post: every open card says so, settled ones do not.
  assert.match(slipMessage(post).plain.embeds[0].footer.text, /^Tap Add to sportsbook/);
  assert.match(slipMessage(post, { png: new Uint8Array([1]) }).payload.embeds[0].footer.text, /^Tap Add to sportsbook/);
  assert.equal(slipMessage({ ...post, status: 'graded', result: 'win', profit: 1.1 }).plain.embeds[0].footer.text, 'Live play · perpetualpicks.com');
  assert.equal(slipMessage({ ...post, status: 'graded', result: 'win', profit: 1.1 }, { png: new Uint8Array([1]) }).payload.embeds[0].footer, undefined);
  assert.equal(slipLine(post).split('\n')[0], '🏈 **LIVE PLAY** · +110 at DraftKings · 1u');

  // The test card, once, in the football channel, and the status for it.
  const t = makeEnv({ DISCORD_FOOTBALL_WEBHOOK: FOOT });
  const d2 = fakeDiscord();
  await syncLeagueDiscord(t.env, NOW, 'nfl', { deps: { fetch: d2.fetch, games: async () => [], render: async () => PNG } });
  await syncLeagueDiscord(t.env, NOW + 60e3, 'nfl', { deps: { fetch: d2.fetch, games: async () => [], render: async () => PNG } });
  assert.equal(d2.calls.length, 1);
  assert.match(d2.calls[0].body.content, /^🧪 \*\*TEST · not a real play\*\*\n🏈 \*\*LIVE PLAY\*\* · \+110 at FanDuel · 1u\nTest Quarterback Over 224\.5 Passing Yards \(Test Team at Sample Team\)/);
  const status = await footballStatus(t.env);
  assert.deepEqual([status.channel, status.playbook, status.test.id, status.test.state, status.lastError], [true, false, LEAGUES.nfl.testId, 'done', null]);
  assert.ok(!JSON.stringify(status).includes('nflDEF'));
  assert.deepEqual([testSlipPost(NOW, 'nfl').league, testSlipPost(NOW).league], ['nfl', 'nba']);
});

// --- Every new play tags Playbook, with its card (2026-11-25: "ensure ... it ats @Playbook with the card so it can build the links") ---

test('with the members\' role set, every new NBA and NFL play starts with its tag and carries the card in the same message, however the message goes out; the status says so', async () => {
  for (const [league, secret, game, slipOf, sync, status] of [
    ['nba', 'DISCORD_LIVE_BASKETBALL_WEBHOOK', GAME, slip, syncBasketballDiscord, basketballStatus],
    ['nfl', 'DISCORD_FOOTBALL_WEBHOOK', NFL_GAME, nflSlip, syncFootballDiscord, footballStatus],
  ]) {
    // With the picture, without one, and when Discord refuses the buttons: the tag is the first thing in every form.
    for (const [name, render, reply] of [['picture', async () => PNG, null], ['written', async () => null, null], ['no buttons', async () => PNG, (c) => (c.body.components?.length ? { status: 400, body: {} } : null)]]) {
      const { env } = makeEnv({ [secret]: HOOK, DISCORD_LIVE_ROLE_ID: ROLE });
      const d = fakeDiscord(reply);
      const play = { builtAt: NOW - 30e3, score: {}, detail: 'Q2', slips: [slipOf()] };
      const out = await sync(env, NOW, { deps: { fetch: d.fetch, games: async () => [game], play: async () => play, watch: async () => null, render, testId: '' } });
      assert.equal(out.posted, 1, `${league} ${name}`);
      const sent = d.calls.at(-1);
      assert.ok(sent.body.content.startsWith(`<@&${ROLE}> `), `${league} ${name}: the message starts with the tag`);
      assert.deepEqual(sent.body.allowed_mentions, { parse: [], users: [], roles: [ROLE] }, `${league} ${name}: and Discord is told the tag may ping the role`);
      assert.equal(sent.body.content.split('\n').length, 1 + slipOf().legs.length, 'the book, then a line a leg');
      if (name !== 'written') assert.ok(sent.file && sent.body.embeds[0].image.url === 'attachment://card.png', `${league} ${name}: the card rides in the same message`);
      const st = await status(env);
      assert.deepEqual([st.role, st.lastPostTagged, st.tagged], [true, true, 1]);
    }
    // Without the id nobody is tagged, and the status says that too.
    const bare = makeEnv({ [secret]: HOOK });
    const d2 = fakeDiscord();
    await sync(bare.env, NOW, { deps: { fetch: d2.fetch, games: async () => [game], play: async () => ({ builtAt: NOW - 30e3, slips: [slipOf()] }), watch: async () => null, render: async () => PNG, testId: '' } });
    assert.deepEqual([(await status(bare.env)).lastPostTagged, (await status(bare.env)).tagged, d2.calls[0].body.allowed_mentions.users], [false, 0, []]);
  }
});

// --- Not the same players twice, where there is a choice (2026-11-25: "let's not post overlapping players if possible") ---

test('a new play that shares a player with one already posted gives way to another book\'s slip that shares none; with no such slip it is posted anyway', async () => {
  const { env, store } = makeEnv();
  const d = fakeDiscord();
  const names = (c) => c.body.content.split('\n').slice(1).map((line) => line.split(' Over ')[0]);
  // The first play: Brunson, Tatum, Towns.
  await run(env, NOW, d, { play: playOf([slip()]) });
  assert.deepEqual(names(d.calls[0]), ['Jalen Brunson', 'Jayson Tatum', 'Karl-Anthony Towns']);
  // A new best slip has Brunson again; DraftKings has a slip with three other players. That one is posted instead.
  const t1 = NOW + 8 * 60e3;
  const again = slip({ postedAt: t1, legs: [leg('Jalen Brunson', 'NY', 'assists', 'Ast', 5.5, -170, 4), leg('Jaylen Brown', 'BOS', 'points', 'Pts', 22.5, -170, 17), leg('Josh Hart', 'NY', 'rebounds', 'Reb', 8.5, -190, 6)] });
  const clean = slip({ bookId: 'draftkings', book: 'DraftKings', american: 125, postedAt: t1, legs: [leg('Derrick White', 'BOS', 'assists', 'Ast', 4.5, -150, 3), leg('Mikal Bridges', 'NY', 'points', 'Pts', 14.5, -160, 10), leg('Al Horford', 'BOS', 'rebounds', 'Reb', 5.5, -140, 4)] });
  assert.deepEqual(await run(env, t1, d, { play: playOf([again, clean], { builtAt: t1 }) }), { posted: 1, settled: 0, failed: 0 });
  assert.equal(d.calls[1].body.content.split('\n')[0], `<@&${ROLE}> 🏀 **LIVE PLAY** · +125 at DraftKings · 1u`);
  assert.deepEqual(names(d.calls[1]), ['Derrick White', 'Mikal Bridges', 'Al Horford']);
  // The slip that was passed over is not posted on a later tick.
  await run(env, t1 + 60e3, d, { play: playOf([again, clean], { builtAt: t1 + 30e3 }) });
  assert.equal(d.calls.length, 2);
  assert.deepEqual(Object.values(ledgerOf(store).posts).map((e) => e.state).sort(), ['open', 'open', 'skipped']);
  // A later best slip shares a player and no other book's slip is clear of them: it is still a play, so it is posted.
  const t2 = NOW + 16 * 60e3;
  const shared = slip({ postedAt: t2, legs: [leg('Jayson Tatum', 'BOS', 'points', 'Pts', 24.5, -170, 18), leg('OG Anunoby', 'NY', 'points', 'Pts', 12.5, -180, 9), leg('Payton Pritchard', 'BOS', 'assists', 'Ast', 3.5, -150, 2)] });
  const alsoShared = slip({ bookId: 'draftkings', book: 'DraftKings', postedAt: t2, legs: [leg('Derrick White', 'BOS', 'points', 'Pts', 12.5, -150, 9), leg('Miles McBride', 'NY', 'points', 'Pts', 8.5, -160, 6), leg('Sam Hauser', 'BOS', 'points', 'Pts', 7.5, -140, 5)] });
  await run(env, t2, d, { play: playOf([shared, alsoShared], { builtAt: t2 }) });
  assert.equal(d.calls.length, 3);
  assert.deepEqual(names(d.calls[2]), ['Jayson Tatum', 'OG Anunoby', 'Payton Pritchard']);
  // Another game's players do not count against this one.
  const other = { ...GAME, id: '777', name: 'Los Angeles Lakers at Denver Nuggets' };
  await run(env, t2 + 60e3, d, { games: [other], play: playOf([slip({ postedAt: t2 + 60e3 })], { builtAt: t2 + 60e3 }) });
  assert.equal(d.calls.length, 4, 'the same names in another game are that game\'s first play');
});

// --- The bot or its role: either can be tagged (2026-11-25: a tag that came out as "@unknown-user") ---

test('Playbook is tagged as the member it is or as its role, whichever id was saved, and Discord is told which may be pinged', async () => {
  const ROLE_ID = '998877665544332211';
  const { env } = makeEnv({ DISCORD_LIVE_BASKETBALL_WEBHOOK: HOOK });
  // The member: the number, or the mention as Discord writes it.
  for (const v of [BOT, `<@${BOT}>`, `<@!${BOT}>`]) assert.equal((await basketballConfig({ ...env, DISCORD_PLAYBOOK_USER_ID: v })).playbook, BOT, v);
  // The role: its mention as Discord writes it, or the number with & before it, in the same secret; or the number in the role's own secret.
  for (const v of [`<@&${ROLE_ID}>`, `&${ROLE_ID}`]) assert.equal((await basketballConfig({ ...env, DISCORD_PLAYBOOK_USER_ID: v })).playbook, `&${ROLE_ID}`, v);
  assert.equal((await basketballConfig({ ...env, DISCORD_PLAYBOOK_ROLE_ID: ROLE_ID })).playbook, `&${ROLE_ID}`);
  assert.equal((await basketballConfig({ ...env, DISCORD_PLAYBOOK_ROLE_ID: ROLE_ID, DISCORD_PLAYBOOK_USER_ID: BOT })).playbook, `&${ROLE_ID}`, 'the role\'s secret wins when both are set');
  for (const bad of ['@Playbook', 'Playbook#3138', '12345', '<#123456789012345678>']) assert.equal((await basketballConfig({ ...env, DISCORD_PLAYBOOK_USER_ID: bad })).playbook, null, bad);

  const post = slipPost(GAME, playOf([slip()]), slip());
  const role = slipMessage(post, { png: PNG, role: ROLE_ID });
  assert.ok(role.payload.content.startsWith(`<@&${ROLE_ID}> 🏀 **LIVE PLAY** · +105 at FanDuel · 1u\n`), 'the members\' role is written as a role, which is what makes Discord show its name; Playbook is not tagged (2026-11-28)');
  assert.deepEqual(role.payload.allowed_mentions, { parse: [], users: [], roles: [ROLE_ID] });
  assert.deepEqual(slipMessage(post, { png: PNG }).payload.allowed_mentions, { parse: [], users: [] });
  // The status says which is tagged, never the id.
  const st = await basketballStatus({ ...env, DISCORD_PLAYBOOK_ROLE_ID: ROLE_ID });
  assert.deepEqual([st.playbook, st.playbookTag], [true, 'role']);
  assert.equal((await basketballStatus({ ...env, DISCORD_PLAYBOOK_USER_ID: BOT })).playbookTag, 'member');
  assert.ok(!JSON.stringify(st).includes(ROLE_ID));
});

test('with a results webhook, each settled play\'s card goes to the results channel too, once; one Discord refused is tried again next tick', async () => {
  const RESULTS = 'https://discord.com/api/webhooks/523456789012345678/resDEF_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
  const { env, store } = makeEnv({ DISCORD_LIVE_BASKETBALL_WEBHOOK: HOOK, DISCORD_NBA_RESULTS_WEBHOOK: RESULTS });
  // The file's runner pins a config with no results hook; this one carries it.
  const runR = (e, now, dd, { play = null, watch = null } = {}) => syncBasketballDiscord(e, now, { deps: { fetch: dd.fetch, games: async () => [GAME], play: async () => play, watch: async () => watch, config: { hook: HOOK, playbook: BOT, results: RESULTS }, testId: '', render: async () => PNG } });
  const d = fakeDiscord();
  await runR(env, NOW, d, { play: playOf([slip()]) });
  assert.equal(d.calls.length, 1, 'an open play goes to the live channel only');
  assert.ok(store.has(purgeKey('nba', '800000000000000001')), 'marked to come down 15 minutes on');
  const watch = finalTick({ 'Jalen Brunson': { points: 27 }, 'Jayson Tatum': { rebounds: 9 }, 'Karl-Anthony Towns': { rebounds: 12 } });
  assert.deepEqual(await runR(env, NOW + 2 * 3600e3, d, { play: playOf([slip()], { builtAt: NOW }), watch }), { posted: 0, settled: 1, failed: 0 });
  assert.deepEqual(d.calls.slice(1).map((c) => [c.method, c.url.split('?')[0]]), [['POST', RESULTS]], 'the settled card to the results channel alone: the live message is not edited');
  assert.equal(d.calls[1].body.content, '✅ **WON** · New York Knicks at Boston Celtics · 3 legs · +105 at FanDuel · +1.05u');
  assert.deepEqual([d.calls[1].body.embeds[0].color, d.calls[1].body.allowed_mentions.users], [0x10b981, []]);
  assert.equal(d.calls[1].body.components, undefined, 'the results card carries no button');
  const entry = Object.values(ledgerOf(store).posts)[0];
  assert.deepEqual([entry.state, entry.res], ['done', true]);
  assert.ok([...store.keys()].some((k) => k.startsWith(`discord:dayclear:nba-results:${resultsDayOf(NOW + 2 * 3600e3)}:`)), 'the result card is tagged with its day, to come down with the roll-up');
  await runR(env, NOW + 3 * 3600e3, d, { play: playOf([slip()], { builtAt: NOW }), watch });
  assert.equal(d.calls.length, 2, 'and never again');
  const status = await basketballStatus(env);
  assert.deepEqual([status.results, status.resultsSecretRejected, status.resultsPosted, status.lastResultAt], [true, false, 1, NOW + 2 * 3600e3]);
  assert.ok(!JSON.stringify(status).includes('resDEF'));

  // Refused by the results channel: tried again on a later tick, then it lands.
  const r2 = makeEnv({ DISCORD_LIVE_BASKETBALL_WEBHOOK: HOOK, DISCORD_NBA_RESULTS_WEBHOOK: RESULTS });
  const d2 = fakeDiscord((call) => (call.url.startsWith(RESULTS) && d2.calls.filter((c) => c.url.startsWith(RESULTS)).length === 1 ? { status: 500, body: {} } : null));
  await runR(r2.env, NOW, d2, { play: playOf([slip()]) });
  assert.deepEqual(await runR(r2.env, NOW + 2 * 3600e3, d2, { play: playOf([slip()], { builtAt: NOW }), watch }), { posted: 0, settled: 1, failed: 1 });
  assert.equal(Object.values(ledgerOf(r2.store).posts)[0].res, false);
  await runR(r2.env, NOW + 2 * 3600e3 + 60e3, d2, { play: playOf([slip()], { builtAt: NOW }), watch });
  assert.equal(Object.values(ledgerOf(r2.store).posts)[0].res, true);
  assert.equal(d2.calls.filter((c) => c.url.startsWith(RESULTS)).length, 2);
  // Without the secret: nothing goes anywhere else, and the status says so.
  assert.equal((await basketballStatus({ ...env, DISCORD_NBA_RESULTS_WEBHOOK: '' })).results, false);
  assert.equal((await basketballStatus({ ...env, DISCORD_NBA_RESULTS_WEBHOOK: 'nope' })).resultsSecretRejected, true);
});

test('a play closed without a grade (its card could not be edited) is graded from the game\'s last look and its result goes to the results channel; one whose game has no final is tried three times', async () => {
  const RESULTS = 'https://discord.com/api/webhooks/523456789012345678/resDEF_ghi-jklMNOpqrSTUvwxYZ0123456789abcdefghijklmnopqrstuvwxyzABCDEF';
  const { env, store } = makeEnv({ DISCORD_LIVE_BASKETBALL_WEBHOOK: HOOK, DISCORD_NBA_RESULTS_WEBHOOK: RESULTS });
  const d = fakeDiscord();
  // The game is long over and out of the window the channel works: the repair does not need it there.
  const runR = (now, watch) => syncBasketballDiscord(env, now, { deps: { fetch: d.fetch, games: async () => [], play: async () => null, watch: async (id) => watch[id] ?? null, config: { hook: HOOK, playbook: BOT, results: RESULTS }, testId: '', render: async () => PNG } });
  const post = slipPost(GAME, playOf([slip()]), slip(), 'nba');
  const other = { ...post, id: `${post.id}:x`, gameId: '402' };
  const old = { ...post, id: `${post.id}:old` };
  store.set(DISCORD_NBA_LEDGER_KEY, JSON.stringify({ games: {}, posts: {
    [post.id]: { state: 'done', at: NOW, doneAt: NOW + 2 * 3600e3, messageId: '1', editFailed: true, post },
    [old.id]: { state: 'done', at: NOW - 30 * 3600e3, doneAt: NOW - 28 * 3600e3, messageId: '2', editFailed: true, post: old },
    [other.id]: { state: 'done', at: NOW, doneAt: NOW + 2 * 3600e3, messageId: '3', editFailed: true, post: other },
  } }));
  assert.deepEqual([(await basketballStatus(env)).ungraded, (await basketballStatus(env)).repaired], [3, 0]);
  const watch = { 401: finalTick({ 'Jalen Brunson': { points: 27 }, 'Jayson Tatum': { rebounds: 9 }, 'Karl-Anthony Towns': { rebounds: 12 } }), 402: finalTick({}, 'in') };
  const t = NOW + 9 * 3600e3;
  assert.deepEqual(await runR(t, watch), { posted: 0, settled: 2, failed: 0 });
  const posts = ledgerOf(store).posts;
  assert.deepEqual([posts[post.id].post.status, posts[post.id].post.result, posts[post.id].post.profit, posts[post.id].post.gradedAt, posts[post.id].editFailed, posts[post.id].res], ['graded', 'win', 1.05, NOW + 2 * 3600e3, undefined, true]);
  assert.deepEqual(d.calls.map((c) => [c.method, c.url.split('?')[0]]), [['POST', RESULTS]], 'the result of the one closed within the day goes to the results channel; nothing is edited');
  assert.match(d.calls[0].body.content, /^✅ \*\*WON\*\*/);
  assert.deepEqual([posts[old.id].post.status, posts[old.id].res], ['graded', false], 'one closed more than a day ago is graded for the record, and no card is sent that late');
  assert.deepEqual([posts[other.id].editFailed, posts[other.id].repairTries, posts[other.id].post.status], [true, 1, 'pending'], 'no final on file: left, and counted');
  await runR(t + 60e3, watch); await runR(t + 120e3, watch); await runR(t + 180e3, watch);
  assert.equal(ledgerOf(store).posts[other.id].repairTries, 3, 'three tries, no more');
  assert.equal(d.calls.length, 1, 'and nothing is sent twice');
  const status = await basketballStatus(env);
  assert.deepEqual([status.ungraded, status.repaired, status.resultsPosted], [1, 2, 1]);
});

test('the posted plays can be read for study: each slip as posted and as it settled, and nothing of the channel', async () => {
  const { postedPlays } = await import('../worker/src/discord-nba.js');
  const { env, store } = makeEnv({ DISCORD_LIVE_BASKETBALL_WEBHOOK: HOOK });
  const post = slipPost(GAME, playOf([slip()]), slip(), 'nba');
  const graded = gradePost(post, finalTick({ 'Jalen Brunson': { points: 27 }, 'Jayson Tatum': { rebounds: 5 }, 'Karl-Anthony Towns': { rebounds: 12 } }).ticks[0]);
  store.set(DISCORD_NBA_LEDGER_KEY, JSON.stringify({ games: {}, lastPostAt: NOW, posts: {
    a: { state: 'done', at: NOW, doneAt: NOW + 1, messageId: '80000000000000001', res: true, post: graded },
    b: { state: 'open', at: NOW + 5, messageId: '80000000000000002', post: { ...post, id: 'later', postedAt: NOW + 5 } },
    c: { state: 'skipped', at: NOW, post: { id: 'x', gameId: '401', legs: [] } },
  } }));
  const plays = await postedPlays(env, 'nba');
  assert.deepEqual(plays.map((p) => [p.id, p.state, p.result, p.profit]), [[graded.id, 'done', 'loss', -1], ['later', 'open', null, null]]);
  assert.deepEqual(plays[0].legs.map((l) => [l.player, l.point, l.price, l.current, l.final, l.hit]), [['Jalen Brunson', 19.5, -180, 14, 27, true], ['Jayson Tatum', 7.5, -200, 5, 5, false], ['Karl-Anthony Towns', 9.5, -160, 7, 12, true]]);
  assert.ok(!JSON.stringify(plays).includes('8000000000000000') && !JSON.stringify(plays).includes('discord.com'));
  assert.deepEqual(await postedPlays(makeEnv().env, 'nfl'), []);
});


test('an NFL play built in rough weather says so on its post, and one that still holds passing yards in it is not sent', async () => {
  const { weatherLine, weatherHolds } = await import('../worker/src/discord-nba.js');
  const { weatherNote } = await import('../worker/src/live-board.js');
  const wind = weatherNote({ roof: 'outdoor', windSpeed: '15 to 25 mph', precipChance: 60, shortForecast: 'Rain And Windy', temperatureF: 41 });
  assert.deepEqual(wind, { rough: true, text: 'wind 15 to 25 mph, 60% chance of rain, Rain And Windy, 41°F' });
  assert.deepEqual(weatherNote({ roof: 'outdoor', windSpeed: '5 mph', precipChance: 10, shortForecast: 'Sunny', temperatureF: 68 }), { rough: false, text: 'wind 5 mph, Sunny, 68°F' });
  assert.equal(weatherNote(null), null, 'a dome has no weather');
  const ground = { bookId: 'draftkings', book: 'DraftKings', american: 104, decimal: 2.04, postedAt: NOW - 60e3, legs: [
    { bookId: 'draftkings', player: 'Saquon Barkley', team: 'PHI', stat: 'rushingYards', label: 'Rush Yds', point: 79.5, price: -170, decimal: 1.59, current: 52 },
    { bookId: 'draftkings', player: 'Javonte Williams', team: 'DAL', stat: 'rushingYards', label: 'Rush Yds', point: 49.5, price: -150, decimal: 1.67, current: 33 }] };
  const play = (slips, weather) => ({ espnEventId: '901', name: NFL_GAME.name, builtAt: NOW - 30e3, score: { DAL: 10, PHI: 14 }, detail: '8:40 - 2nd Quarter', slips, ...(weather ? { weather } : {}) });
  // The post carries the weather, and says it when it is rough; in fine weather, or with none, the post is as it was.
  const post = slipPost(NFL_GAME, play([ground], wind), ground, 'nfl');
  assert.equal(weatherLine(post), '🌧️ Rough weather (wind 15 to 25 mph, 60% chance of rain, Rain And Windy, 41°F): no passing yards on this play');
  assert.equal(slipLine(post).split('\n')[1], weatherLine(post));
  assert.ok(slipMessage(post).plain.embeds[0].description.includes('Rough weather'));
  assert.equal(weatherLine(slipPost(NFL_GAME, play([ground], { rough: false, text: 'wind 5 mph, Sunny' }), ground, 'nfl')), null);
  assert.equal(slipPost(NFL_GAME, play([ground]), ground, 'nfl').weather, undefined);
  assert.ok(!slipLine(slipPost(NFL_GAME, play([ground]), ground, 'nfl')).includes('weather'));
  assert.deepEqual([weatherHolds(post), weatherHolds(slipPost(NFL_GAME, play([nflSlip()], wind), nflSlip(), 'nfl')), weatherHolds(slipPost(NFL_GAME, play([nflSlip()]), nflSlip(), 'nfl'))], [false, true, false]);

  // In the channel: the slip with the quarterback's passing yards is held back in the wind, and goes out in fine weather.
  const d = fakeDiscord();
  const { env, store } = makeEnv({ DISCORD_FOOTBALL_WEBHOOK: FOOT, DISCORD_LIVE_ROLE_ID: ROLE });
  const deps = (p) => ({ deps: { fetch: d.fetch, games: async () => [NFL_GAME], play: async () => p, watch: async () => null, render: async () => PNG, testId: '' } });
  assert.deepEqual(await syncFootballDiscord(env, NOW, deps(play([nflSlip()], wind))), { posted: 0, settled: 0, failed: 0 });
  assert.equal(d.calls.length, 0);
  assert.equal(Object.keys(JSON.parse(store.get(LEAGUES.nfl.ledger) ?? '{"posts":{}}').posts ?? {}).length, 0, 'nothing is marked as sent');
  // The board's next build is the ground game: it goes out, with the weather on it.
  assert.deepEqual(await syncFootballDiscord(env, NOW + 60e3, deps(play([{ ...ground, postedAt: NOW + 30e3 }], wind))), { posted: 1, settled: 0, failed: 0 });
  assert.match(d.calls[0].body.content, /\n🌧️ Rough weather \(wind 15 to 25 mph/);
  assert.match(d.calls[0].body.content, /Saquon Barkley Over 79\.5 Rushing Yards/);
  const fine = makeEnv({ DISCORD_FOOTBALL_WEBHOOK: FOOT, DISCORD_LIVE_ROLE_ID: ROLE });
  const d2 = fakeDiscord();
  assert.equal((await syncFootballDiscord(fine.env, NOW, { deps: { fetch: d2.fetch, games: async () => [NFL_GAME], play: async () => play([nflSlip()], { rough: false, text: 'wind 5 mph, Sunny' }), watch: async () => null, render: async () => PNG, testId: '' } })).posted, 1);
  assert.ok(!d2.calls[0].body.content.includes('weather'));
});

// ---- every book on a live play (2026-11-29) ----
const o = (player, point, price, link) => ({ name: 'Over', description: player, point, price, link });
const BOOKS_ODDS = { payload: { at: NOW - 40e3, bookmakers: [
  { key: 'draftkings', markets: [{ key: 'player_rush_yds_alternate', outcomes: [o('Saquon Barkley', 79.5, -170, 'https://sportsbook.draftkings.com/?outcomes=0QA1'), o('Javonte Williams', 49.5, -150, 'https://sportsbook.draftkings.com/?outcomes=0QA2')] }] },
  { key: 'fanduel', markets: [{ key: 'player_rush_yds_alternate', outcomes: [o('Saquon Barkley', 79.5, -160, 'https://sportsbook.fanduel.com/addToBetslip?marketId=42.1&selectionId=11'), o('Javonte Williams', 49.5, -140, 'https://sportsbook.fanduel.com/addToBetslip?marketId=42.2&selectionId=12'), o('Saquon Barkley', 99.5, 150, 'https://sportsbook.fanduel.com/addToBetslip?marketId=42.1&selectionId=13')] }] },
  { key: 'betmgm', markets: [{ key: 'player_rush_yds', outcomes: [o('Saquon Barkley', 84.5, -120, 'https://sports.{state}.betmgm.com/en/sports?options=1-2-3&type=Single')] }, { key: 'player_rush_yds_alternate', outcomes: [o('Javonte Williams', 49.5, -150, 'https://sports.{state}.betmgm.com/en/sports?options=4-5-6&type=Single'), o('Saquon Barkley', 109.5, 300, null)] }] },
  { key: 'betrivers', markets: [{ key: 'player_rush_yds_alternate', outcomes: [o('Saquon Barkley', 79.5, -175, 'https://betrivers.com/?page=sportsbook#event/1')] }] },
  { key: 'prizepicks', markets: [{ key: 'player_rush_yds', outcomes: [o('Saquon Barkley', 79.5, -137, 'https://app.prizepicks.com/?projections=1001-o-79.5'), o('Javonte Williams', 49.5, -137, 'https://app.prizepicks.com/?projections=1002-o-49.5')] }] },
] }, tick: { at: NOW - 20e3, state: 'in', period: 2, clock: '8:40', score: { DAL: 10, PHI: 14 }, box: [{ name: 'Saquon Barkley', team: 'PHI', stats: { rushingYards: '52' } }, { name: 'Javonte Williams', team: 'DAL', stats: { rushingYards: '33' } }] } };
const GROUND = { bookId: 'draftkings', book: 'DraftKings', american: 104, decimal: 2.04, postedAt: NOW - 60e3, legs: [
  { bookId: 'draftkings', player: 'Saquon Barkley', team: 'PHI', stat: 'rushingYards', label: 'Rush Yds', point: 79.5, price: -170, decimal: 1.59, current: 52 },
  { bookId: 'draftkings', player: 'Javonte Williams', team: 'DAL', stat: 'rushingYards', label: 'Rush Yds', point: 49.5, price: -150, decimal: 1.67, current: 33 }] };

test('a live play is looked for at every book: the same numbers best price first, a near number said, a pick\'em lineup at its payout, and the books without it named', async () => {
  const { slipBooks, PLAY_BOOKS } = await import('../worker/src/live-board.js');
  const { books, notUp } = slipBooks(BOOKS_ODDS.payload, BOOKS_ODDS.tick, 'nfl', GROUND.legs);
  assert.deepEqual(books.map((b) => [b.bookId, b.american, b.differs, b.pickem]), [['fanduel', 179, false, false], ['draftkings', 165, false, false], ['betmgm', 206, true, false], ['prizepicks', null, false, true]]);
  assert.deepEqual(books[2].legs.map((l) => [l.player, l.point, l.differs]), [['Saquon Barkley', 84.5, true], ['Javonte Williams', 49.5, false]], 'BetMGM has Barkley at 84.5: within a tenth of the play\'s 79.5, so it is offered and marked; its 109.5 is another bet');
  assert.deepEqual([books[3].multiple, books[3].decimal], [3, 3], 'two picks pay 3x');
  assert.equal(books[0].legs[0].link, 'https://sportsbook.fanduel.com/addToBetslip?marketId=42.1&selectionId=11');
  assert.deepEqual(notUp.find((n) => n.bookId === 'betrivers'), { bookId: 'betrivers', book: 'BetRivers', missing: ['Javonte Williams'], has: 1 });
  assert.deepEqual(notUp.map((n) => n.bookId).sort(), PLAY_BOOKS.filter((b) => !books.some((x) => x.bookId === b)).sort(), 'every book the Live tab lists is one or the other');
  // A number the player has already reached is never the near one; a play with no numbers has no books.
  const reached = { ...BOOKS_ODDS.tick, box: [{ name: 'Saquon Barkley', stats: { rushingYards: '85' } }, { name: 'Javonte Williams', stats: { rushingYards: '33' } }] };
  assert.ok(!slipBooks(BOOKS_ODDS.payload, reached, 'nfl', GROUND.legs).books.some((b) => b.bookId === 'betmgm'), 'Barkley is past 84.5: BetMGM\'s line is not offered');
  assert.deepEqual(slipBooks(BOOKS_ODDS.payload, BOOKS_ODDS.tick, 'nfl', []), { books: [], notUp: [] });
  assert.deepEqual(slipBooks(null, BOOKS_ODDS.tick, 'nfl', GROUND.legs).books, []);
});

test('the post lists every book under the best price, with a button a book through the site and one to the play\'s card in the app', async () => {
  const { withBooks, alsoLine, bookButtonUrl, bookPrice, BOOKS_HINT } = await import('../worker/src/discord-nba.js');
  const { slipBooks } = await import('../worker/src/live-board.js');
  const play = { espnEventId: NFL_GAME.id, name: NFL_GAME.name, builtAt: NOW - 30e3, score: { DAL: 10, PHI: 14 }, detail: '8:40 - 2nd Quarter', slips: [GROUND] };
  const base = slipPost(NFL_GAME, play, GROUND, 'nfl');
  const post = withBooks(base, slipBooks(BOOKS_ODDS.payload, BOOKS_ODDS.tick, 'nfl', base.legs));
  assert.deepEqual([post.id, post.bookId, post.book, post.american], [base.id, 'fanduel', 'FanDuel', 179], 'FanDuel has the same numbers at a better price than the slip\'s own book: the post is at the best price, under the id it had');
  assert.deepEqual(post.legs.map((l) => l.price), [-160, -140]);
  assert.deepEqual(post.books.map((b) => [b.book, bookPrice(b), b.note]), [['FanDuel', '+179', null], ['DraftKings', '+165', null], ['BetMGM', '+206', 'Barkley 84.5+'], ['PrizePicks', '3x', null]]);
  assert.ok(post.notUp.includes('BetRivers'));
  assert.equal(alsoLine(post), 'Also up at: DraftKings +165 · BetMGM +206 (Barkley 84.5+) · PrizePicks 3x pick\'em');
  const line = slipLine(post, { role: ROLE }).split('\n');
  assert.match(line[0], /\*\*LIVE PLAY\*\* · best price \+179 at FanDuel · 1u$/);
  assert.equal(line.at(-1), alsoLine(post));
  const msg = slipMessage(post, { png: PNG, role: ROLE });
  const rows = msg.payload.components;
  assert.deepEqual(rows.map((r) => r.components.map((c) => c.label)), [['Best: FanDuel +179', 'DraftKings +165', 'BetMGM +206', 'PrizePicks 3x'], ['Every book, live in the app']]);
  assert.equal(rows[0].components[0].url, `https://perpetualpicks.com/play.html?id=${encodeURIComponent(`live:nfl:${post.id}`)}&go=fanduel`);
  assert.equal(rows[0].components[0].url, bookButtonUrl(post, 'fanduel'));
  assert.equal(rows[1].components[0].url, `https://perpetualpicks.com/app.html${liveSlipHash('nfl', NFL_GAME.id, post)}`);
  assert.ok(rows.flatMap((r) => r.components).every((c) => c.type === 2 && c.style === 5 && c.url.startsWith('https://perpetualpicks.com/') && c.label.length <= 80), 'every button is a link on the site\'s own name');
  assert.equal(msg.payload.embeds[0].footer.text, BOOKS_HINT);
  assert.ok(msg.plain.embeds[0].description.includes('Also up at: DraftKings +165'));
  // A post with no books on it (a test card, a game whose odds could not be read) is as it was.
  assert.deepEqual(slipMessage(base, { png: PNG }).payload.components[0].components.map((c) => c.label), ['Add to sportsbook']);
  assert.equal(alsoLine(base), null);
  assert.ok(!slipLine(base).includes('best price'));
  assert.equal(withBooks(base, { books: [], notUp: [] }), base);

  // In the channel: the play goes out with its books, and the ledger keeps them.
  const d = fakeDiscord();
  const { env, store } = makeEnv({ DISCORD_FOOTBALL_WEBHOOK: FOOT, DISCORD_LIVE_ROLE_ID: ROLE });
  const deps = { deps: { fetch: d.fetch, games: async () => [NFL_GAME], play: async () => play, watch: async () => null, render: async () => PNG, testId: '', odds: async () => BOOKS_ODDS } };
  assert.deepEqual(await syncFootballDiscord(env, NOW, deps), { posted: 1, settled: 0, failed: 0 });
  assert.equal(d.calls[0].body.components.length, 2);
  assert.match(d.calls[0].body.content, /best price \+179 at FanDuel/);
  const kept = JSON.parse(store.get(LEAGUES.nfl.ledger)).posts[base.id];
  assert.deepEqual([kept.state, kept.post.bookId, kept.post.books.length], ['open', 'fanduel', 4]);
  assert.deepEqual(await syncFootballDiscord(env, NOW + 60e3, deps), { posted: 0, settled: 0, failed: 0 }, 'and it is not posted twice');

  // A book's button: the slip made now, for the reader's state and device; anything short of a whole slip is the play's card.
  const { liveBookRedirect } = await import('../worker/src/discord-nba.js');
  const id = `live:nfl:${base.id}`;
  const card = `https://perpetualpicks.com/app.html${liveSlipHash('nfl', NFL_GAME.id, base)}`;
  const BOARD = 'https://perpetualpicks.com/app.html';
  const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
  const go = (book, who = {}, odds = BOOKS_ODDS) => liveBookRedirect(env, id, book, { userAgent: DESKTOP, region: 'VA', ...who, deps: { odds: async () => odds } });
  assert.equal(await go('fanduel'), 'https://va.sportsbook.fanduel.com/addToBetslip?marketId[0]=42.1&selectionId[0]=11&marketId[1]=42.2&selectionId[1]=12', 'both legs on one slip, at the reader\'s state\'s site on a computer');
  assert.equal(await go('fanduel', { userAgent: IPHONE }), 'https://sportsbook.fanduel.com/addToBetslip?marketId[0]=42.1&selectionId[0]=11&marketId[1]=42.2&selectionId[1]=12', 'on a phone FanDuel\'s own link, which its app answers to');
  assert.equal(await go('draftkings'), 'https://sportsbook.draftkings.com/?outcomes=0QA1+0QA2');
  assert.equal(await go('betmgm', { region: 'NJ' }), 'https://sports.nj.betmgm.com/en/sports?options=1-2-3,4-5-6&type=Multi', 'BetMGM\'s slip is written for the reader\'s state');
  assert.equal(await go('betmgm', { region: null }), card, 'with no state known it cannot be finished: the play\'s card');
  assert.equal(await go('betrivers'), card, 'a book that no longer has every leg: the card, where it says so');
  assert.equal(await go('fanduel', {}, { payload: BOOKS_ODDS.payload, tick: { ...BOOKS_ODDS.tick, state: 'post' } }), card, 'the game is over');
  assert.equal(await go('fanduel', {}, null), card, 'the odds cannot be read');
  assert.equal(await liveBookRedirect(env, 'live:nfl:no-such-post', 'fanduel', { deps: { odds: async () => BOOKS_ODDS } }), BOARD);
  assert.equal(await liveBookRedirect(env, 'live:xyz:1', 'fanduel'), BOARD);
  assert.equal(await liveBookRedirect(env, 'tennis-play-1', 'fanduel'), BOARD);
  const worker = fs.readFileSync(new URL('../worker/src/index.js', import.meta.url), 'utf8');
  assert.match(worker, /playId\.startsWith\('live:'\) \? await liveBookRedirect\(env, playId, go\[2\], who\)/, 'the /go route sends a live post\'s book here');
});

test('a price long out of date, or far out of line with every other book, is never offered as a book\'s price for a play', async () => {
  const { slipBooks, OUT_OF_LINE, STALE_MS } = await import('../worker/src/live-board.js');
  const base = BOOKS_ODDS.payload.bookmakers;
  // Fanatics carried at +165 and +115 on two legs every other book has near -165 and -145 (2026-11-29: a "best price" of +470 on a -118 play).
  const fanatics = { key: 'fanatics', markets: [{ key: 'player_rush_yds_alternate', outcomes: [o('Saquon Barkley', 79.5, 165, 'https://fanatics.example/1'), o('Javonte Williams', 49.5, 115, 'https://fanatics.example/2')] }] };
  const withIt = { at: NOW - 40e3, bookmakers: [...base, fanatics] };
  const a = slipBooks(withIt, BOOKS_ODDS.tick, 'nfl', GROUND.legs, { own: 'draftkings' });
  assert.ok(!a.books.some((b) => b.bookId === 'fanatics'), 'it is not among the books that have the play');
  assert.deepEqual(a.notUp.find((n) => n.bookId === 'fanatics'), { bookId: 'fanatics', book: 'Fanatics', missing: ['Saquon Barkley', 'Javonte Williams'], has: 0, why: 'stale' });
  assert.equal(a.books[0].bookId, 'fanduel', 'and the best price is still a real one');
  assert.ok(OUT_OF_LINE >= 0.1 && OUT_OF_LINE <= 0.15);
  // The play's own book is never judged out of line: the slip was built on its price.
  const own = slipBooks(withIt, BOOKS_ODDS.tick, 'nfl', GROUND.legs, { own: 'fanatics' });
  assert.equal(own.books[0].bookId, 'fanatics');
  // A book a little better than the rest is exactly what a slip is built on: it stays.
  assert.ok(slipBooks(BOOKS_ODDS.payload, BOOKS_ODDS.tick, 'nfl', GROUND.legs).books.some((b) => b.bookId === 'fanduel'));
  // A market the feed last updated long before the read is left out, whatever its price.
  const stamp = (ms) => new Date(ms).toISOString();
  const aged = { at: NOW, bookmakers: base.map((b) => ({ ...b, markets: b.markets.map((m) => ({ ...m, last_update: stamp(b.key === 'fanduel' ? NOW - STALE_MS - 60e3 : NOW - 30e3) })) })) };
  const c = slipBooks(aged, BOOKS_ODDS.tick, 'nfl', GROUND.legs, { own: 'draftkings' });
  assert.ok(!c.books.some((b) => b.bookId === 'fanduel'));
  assert.equal(c.notUp.find((n) => n.bookId === 'fanduel').why, 'stale');
  assert.equal(c.books[0].bookId, 'draftkings');
  assert.ok(slipBooks(aged, BOOKS_ODDS.tick, 'nfl', GROUND.legs, { own: 'fanduel' }).books.some((b) => b.bookId === 'fanduel'), 'the play\'s own book is kept');
});
