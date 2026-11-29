/**
 * Pre-game tennis leans to the owner's Discord (2026-11-28, the owner: "make channels for pre game tennis leans.
 * Posting as early as the night before ... only the strongest leans ... around 1-6 leans (depending on slate
 * volume) for around 1-5 units ... do it all in one post with each match narrative. the who what when where and
 * why in short bullet formats (use smart brevity)"). And: "The pregame results can be posted in the tennis results
 * channels too."
 *
 * How it works:
 *
 *   - The calls are the tab's own leans (worker/src/tennis-leans.js), read off the day's tennis record: tomorrow's
 *     matches, full reads only (a thin read is never a call here).
 *   - The owner's rules for this channel:
 *       - no straight at -200 or worse (a price of -200 or shorter goes to a parlay);
 *       - a parlay is built to pay over +100 at one book (two -250s pay +96, so a third leg is added);
 *       - a sound game or set spread that prices as a straight is taken over a moneyline with less room.
 *   - Once a day, from 9 PM ET, tomorrow's calls go up as one message through DISCORD_PREGAME_WEBHOOK, the members'
 *     role tagged. Posted once: the ledger is marked before the send, and an outcome Discord did not confirm is
 *     never sent again.
 *   - Each call is graded from the tennis results. A settled call posts its result to the tennis results channel
 *     (DISCORD_UPDATES_WEBHOOK) and is cleared there with the day's roll-up (worker/src/discord-purge.js).
 *   - Nothing posts while DISCORD_PREGAME_WEBHOOK is unset; grading still runs for what was posted.
 *
 * The webhook URL is a credential: read from the environment, never logged, never returned by a route.
 */
import { readJson, deliver, discordConfig, webhookOf } from './discord.js';
import { mayPing } from './discord-nba.js';
import { markForDayClear } from './discord-purge.js';
import { etParts } from './potd.js';
import { priceTogether } from './tennis-leans.js';
import { TENNIS_CARD_KEY, tennisPicksKey, gradePlay } from './tennis-picks.js';
import { suggestedUnits } from '../../docs/trends.js';
import { americanToDecimal } from '../../docs/engine.js';

export const PREGAME_LEDGER_KEY = 'discord:pregame:ledger';
export const PREGAME_SLATE_KEY = (date) => `discord:pregame:slate:${date}`;
/** Hourly, at five past: the posting window is 9 PM ET until midnight, and the grading runs each hour. */
export const PREGAME_CRON = '5 * * * *';
export const PREGAME_HOUR_ET = 21;
export const PREGAME_COLOR = 0x7c3aed;
const RESULT_COLOR = { win: 0x10b981, loss: 0xef4444, void: 0x9c98b8, push: 0x9c98b8 };
/** A straight is played only at a price longer than this: -200 or worse goes to a parlay. */
export const STRAIGHT_MIN = -200;
/** A parlay pays over this, at one book. */
export const PARLAY_TARGET = 100;
/** The bar a call clears: the read's chance and the room over the price. */
export const CALL_MIN_PROB = 0.6;
export const CALL_MIN_EDGE = 0.02;
/** About one call for every four matches on the day's card, between one and six. */
export const MATCHES_PER_CALL = 4;
export const MAX_CALLS = 6;
export const MAX_UNITS = 5;
const STRAIGHT_MAX_UNITS = 1.5;
const PIECE_MARKETS = ['ml', 'set_spread', 'set1_ml', 'set2_ml', 'games_spread'];
const LEDGER_TTL = 30 * 86400;
const SITE = 'https://perpetualpicks.com';
const RESULT = { win: ['✅', 'WON'], loss: ['❌', 'LOST'], void: ['⚪', 'VOID'], push: ['🅿️', 'PUSH'] };

const pct = (x) => `${Math.round(x * 100)}%`;
const fmt = (a) => (a > 0 ? `+${a}` : String(a).replace('-', '−'));
const signedUnits = (n) => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(2)}u`;
const unitsOf = (u) => `${Math.round(u * 100) / 100}u`;
const round2 = (n) => Math.round(n * 100) / 100;
const trim = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const md = (s) => String(s ?? '').replace(/([\\*_~`|>[\]()])/g, '\\$1').slice(0, 200);
const room = (o) => o.edge * o.prob;
const impliedOf = (a) => (a > 0 ? 100 / (a + 100) : -a / (-a + 100));
const etHour = (ms) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }).format(ms)) % 24;
const clampCalls = (matches) => Math.min(MAX_CALLS, Math.max(1, Math.round(matches / MATCHES_PER_CALL)));
const linkOk = (u) => typeof u === 'string' && /^https:\/\/[^\s{}()]+$/.test(u);
/** "Saturday, November 28" for a date key, read in ET. */
export const dayLabel = (dateKey) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' }).format(Date.parse(`${dateKey}T12:00:00-05:00`));
/** "Sun 1:00 PM ET" for a tip time. */
export const tipWords = (ms) => {
  const f = (o) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', ...o }).format(ms);
  return `${f({ weekday: 'short' })} ${f({ hour: 'numeric', minute: '2-digit' })} ET`;
};

/** A market in a few words: "Moneyline", "Straight sets", "Game spread -2.5". */
export function marketWords(leg) {
  switch (leg.market) {
    case 'ml': return 'Moneyline';
    case 'set_spread': return leg.point > 0 ? 'To win a set' : 'Straight sets';
    case 'set1_ml': return 'First set';
    case 'set2_ml': return 'Second set';
    case 'games_spread': return `Game spread ${leg.point > 0 ? '+' : ''}${leg.point}`;
    default: return leg.label ?? leg.market;
  }
}

const matchOf = (lean) => ({ matchId: lean.matchId, tour: lean.tour, event: lean.event ?? null, round: lean.round ?? null, commenceMs: lean.commenceMs, a: lean.a, b: lean.b });

/** Every side option on a lean that clears the call bar and is one of the priced markets, each with its match. */
const optionsOf = (lean) => {
  const seen = new Set();
  return [lean.main, ...(lean.sideOptions ?? []), ...(lean.setBetting ?? [])]
    .filter((o) => o && o.side === lean.side && PIECE_MARKETS.includes(o.market) && Number.isFinite(o.american) && Number.isFinite(o.prob) && Number.isFinite(o.edge) && o.prob >= CALL_MIN_PROB && o.edge >= CALL_MIN_EDGE)
    .filter((o) => { const k = `${o.market}|${o.point}|${o.side}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((o) => ({ ...o, match: matchOf(lean), why: lean.why ?? [] }));
};

/** A leg as the call keeps it: what the card says and what grading needs, nothing of the book's full quote list. */
const slim = (l, extra = {}) => ({
  matchId: l.match.matchId, match: l.match, market: l.market, side: l.side, point: l.point ?? null, sideWord: l.sideWord ?? null,
  short: l.short, label: l.label ?? null, prob: l.prob, american: extra.american ?? l.american, book: extra.book ?? l.book ?? null,
  link: linkOk(extra.link ?? l.link) ? (extra.link ?? l.link) : null, why: (l.why ?? []).slice(0, 1).map((w) => trim(w, 180)),
});

/** One lean's call: a straight the price allows (the most room), or else a parlay piece (the likeliest side). Null when no side is worth a call. */
export function callOf(lean) {
  const opts = optionsOf(lean);
  if (!opts.length) return null;
  const straight = opts.filter((o) => o.american > STRAIGHT_MIN).sort((x, y) => room(y) - room(x))[0];
  if (straight) {
    return { kind: 'straight', legs: [slim(straight)], prob: straight.prob, units: Math.min(STRAIGHT_MAX_UNITS, suggestedUnits({ prob: straight.prob })), american: straight.american, book: straight.book ?? null, link: linkOk(straight.link) ? straight.link : null };
  }
  const piece = [...opts].sort((x, y) => y.prob - x.prob)[0];
  return { kind: 'piece', leg: piece, prob: piece.prob };
}

/** Parlay pieces paired across matches until the parlay pays over PARLAY_TARGET (three legs at most). */
function parlaysOf(pieces) {
  const left = [...pieces].sort((x, y) => y.prob - x.prob);
  const out = [];
  while (left.length >= 2) {
    const group = [left.shift()];
    let priced = priceTogether(group.map((p) => p.leg));
    while ((!priced || priced.american <= PARLAY_TARGET) && group.length < 3) {
      const i = left.findIndex((c) => !group.some((g) => g.matchId === c.matchId) && priceTogether([...group.map((g) => g.leg), c.leg]));
      if (i < 0) break;
      group.push(left.splice(i, 1)[0]);
      priced = priceTogether(group.map((p) => p.leg));
    }
    if (group.length >= 2 && priced && priced.american > PARLAY_TARGET) {
      const prob = group.reduce((p, g) => p * g.prob, 1);
      const legs = group.map((g, i) => slim(g.leg, { american: priced.quotes[i].american, book: priced.book, link: priced.quotes[i].link ?? null }));
      out.push({ kind: 'parlay', legs, prob, units: prob >= 0.45 ? 1 : 0.5, american: priced.american, book: priced.book, bookId: priced.bookId });
    }
  }
  return out;
}

/**
 * The night's slate from the day's leans: tomorrow's full reads, one call each, the calls most likely to land first,
 * one call for every four matches (one to six) and five units in all.
 */
export function pregameSlate(leans, { tomorrow, matchesTomorrow = 0 } = {}) {
  const cands = (leans ?? []).filter((l) => !l.thin && l.side && Number.isFinite(l.commenceMs) && etParts(l.commenceMs).date === tomorrow);
  const straights = []; const pieces = [];
  for (const lean of cands) {
    const c = callOf(lean);
    if (!c) continue;
    if (c.kind === 'straight') straights.push(c);
    else pieces.push({ matchId: lean.matchId, prob: c.prob, leg: c.leg });
  }
  const all = [...straights, ...parlaysOf(pieces)].sort((x, y) => y.prob - x.prob);
  const count = clampCalls(matchesTomorrow || cands.length);
  const calls = []; let units = 0;
  for (const c of all) {
    if (calls.length >= count) break;
    if (units + c.units > MAX_UNITS) continue;
    calls.push({ ...c, n: calls.length + 1 });
    units += c.units;
  }
  return { date: tomorrow, matches: matchesTomorrow, calls, units: round2(units) };
}

function straightBlock(c) {
  const l = c.legs[0]; const m = l.match;
  return [
    `**${c.n}. ${md(l.short)} · ${fmt(l.american)} at ${md(l.book)} · ${unitsOf(c.units)}**`,
    `• **Who:** ${md(m.a)} vs ${md(m.b)}${m.event ? ` · ${md(m.event)}` : ''}`,
    `• **What:** ${marketWords(l)}`,
    `• **When:** ${tipWords(m.commenceMs)}`,
    `• **Where:** ${md(l.book)}${l.link ? ` · [Bet it](${l.link})` : ''}`,
    `• **Why:** ${pct(l.prob)} by the read vs ${pct(impliedOf(l.american))} asked${l.why[0] ? ` · ${md(l.why[0])}` : ''}`,
  ];
}

function parlayBlock(c) {
  return [
    `**${c.n}. Parlay · ${fmt(c.american)} at ${md(c.book)} · ${unitsOf(c.units)}**`,
    ...c.legs.map((l) => `• **Leg:** ${md(l.short)} · ${fmt(l.american)} at ${md(l.book)}`),
    `• **Who:** ${c.legs.map((l) => `${md(l.match.a)} vs ${md(l.match.b)}`).join(' · ')}`,
    `• **When:** ${c.legs.map((l) => tipWords(l.match.commenceMs)).join(' · ')}`,
    `• **Where:** ${md(c.book)}`,
    `• **Why:** together ${pct(c.prob)} to land vs ${pct(impliedOf(c.american))} asked; the legs are ${c.legs.map((l) => pct(l.prob)).join(' and ')} by the read`,
  ];
}

/** The slate as one message: the content tags the members' role, the embed carries each call's narrative. */
export function pregameMessage(slate, { role = null } = {}) {
  const day = dayLabel(slate.date);
  const description = [
    `Pre-game calls for **${day}**, posted tonight. Not live: each one is graded, and its result goes to the tennis results channel.`,
    '',
    ...slate.calls.flatMap((c) => [...(c.kind === 'parlay' ? parlayBlock(c) : straightBlock(c)), '']),
  ].join('\n').trim().slice(0, 4000);
  const n = slate.calls.length;
  const payload = {
    content: role ? `<@&${role}> tomorrow's tennis leans are up` : "Tomorrow's tennis leans are up",
    allowed_mentions: role ? mayPing(`&${role}`) : { parse: [] },
    embeds: [{
      color: PREGAME_COLOR, title: `🎾 Tomorrow's tennis leans · ${day}`, url: SITE, description,
      footer: { text: `${n} lean${n === 1 ? '' : 's'} · ${round2(slate.units)}u total · pre-game, not live · perpetualpicks.com` },
    }],
  };
  return { payload, file: null, plain: payload };
}

/** Grades one call's legs against the completed matches; a parlay is lost by any leg, won when every counting leg won, void when none counts. */
export function gradeEntry(call, results) {
  const legs = call.legs.map((l) => {
    if (l.result) return l;
    const r = results.get(l.matchId);
    const g = r ? gradePlay({ market: l.market, side: l.side, point: l.point, sideWord: l.sideWord, a: l.match.a, b: l.match.b, units: 1, american: l.american }, r) : null;
    return g ? { ...l, result: g.result, actual: g.actual } : l;
  });
  let result = null;
  if (call.kind === 'straight') result = legs[0].result ?? null;
  else if (legs.some((l) => l.result === 'loss')) result = 'loss';
  else if (legs.every((l) => l.result)) result = legs.some((l) => l.result === 'win') ? 'win' : 'void';
  const decimal = legs.filter((l) => l.result === 'win').reduce((d, l) => d * americanToDecimal(l.american), 1);
  const net = result === 'win' ? round2((decimal - 1) * call.units) : result === 'loss' ? -call.units : result ? 0 : null;
  return { ...call, legs, result, net };
}

/** A settled call's result for the tennis results channel. */
export function resultMessage(call, date) {
  const [mark, word] = RESULT[call.result];
  const head = call.kind === 'parlay' ? `Parlay · ${fmt(call.american)} at ${md(call.book)}` : `${md(call.legs[0].short)} · ${fmt(call.legs[0].american)} at ${md(call.legs[0].book)}`;
  const lines = call.legs.map((l) => `• ${l.result ? RESULT[l.result][0] : '⏳'} ${md(l.short)}${l.actual ? ` — ${md(l.actual)}` : ''}`);
  const money = call.result === 'win' || call.result === 'loss' ? ` · **${signedUnits(call.net)}**` : '';
  return {
    payload: {
      allowed_mentions: { parse: [] },
      embeds: [{
        color: RESULT_COLOR[call.result], title: `${mark} ${word} · Pre-game lean · ${dayLabel(date)}`,
        description: [head, ...lines, '', `Stake ${unitsOf(call.units)}${money}`].join('\n').slice(0, 4000),
        footer: { text: 'Pre-game lean · perpetualpicks.com' },
      }],
    },
    file: null,
    plain: null,
  };
}

/** What is configured: the pre-game channel's webhook, the results channel, the members' role. */
export function pregameConfig(env) {
  const d = discordConfig(env);
  return { hook: webhookOf(env?.DISCORD_PREGAME_WEBHOOK), updates: d.updates, role: d.role };
}

const write = (env, ledger) => env.POTD_KV.put(PREGAME_LEDGER_KEY, JSON.stringify(ledger), { expirationTtl: LEDGER_TTL }).catch(() => {});

/** The hourly run: tomorrow's slate once from 9 PM ET, then the grading and result posts of the slates already out. */
export async function runPregame(env, now = Date.now(), { deps = {} } = {}) {
  const cfg = deps.config ?? pregameConfig(env);
  const fetcher = deps.fetch ?? fetch;
  const ledger = (await readJson(env, PREGAME_LEDGER_KEY)) ?? { posted: {}, dates: [] };
  ledger.posted ??= {}; ledger.dates ??= [];
  const out = { posted: 0, graded: 0, resultsPosted: 0, failed: 0 };
  let dirty = false;
  const fail = (what, r) => { ledger.lastError = { at: now, what, status: r?.unknown ? 'no answer' : r?.status ?? null }; out.failed++; dirty = true; };

  const tomorrow = etParts(now + 864e5).date;
  const hour = etHour(now);
  if (cfg.hook && hour >= PREGAME_HOUR_ET && hour <= 23 && !ledger.posted[tomorrow]) {
    const record = deps.record !== undefined ? deps.record : await readJson(env, tennisPicksKey(etParts(now).date));
    const card = deps.card !== undefined ? deps.card : await readJson(env, TENNIS_CARD_KEY);
    const matchesTomorrow = (card?.slate ?? []).filter((m) => !m.qualifying && Number.isFinite(Date.parse(m.date)) && etParts(Date.parse(m.date)).date === tomorrow).length;
    const slate = pregameSlate(record?.leans ?? [], { tomorrow, matchesTomorrow });
    if (slate.calls.length) {
      // Marked before it is sent: a run that dies mid-send does not send it twice.
      ledger.posted[tomorrow] = { state: 'sending', at: now };
      await write(env, ledger);
      const r = await deliver(fetcher, cfg.hook, pregameMessage(slate, { role: cfg.role }));
      if (r.ok && r.id) {
        ledger.posted[tomorrow] = { state: 'open', at: now, messageId: String(r.id), calls: slate.calls.length, units: slate.units };
        ledger.dates = [tomorrow, ...ledger.dates.filter((d) => d !== tomorrow)].slice(0, 10);
        ledger.lastPostAt = now;
        out.posted = slate.calls.length;
        await env.POTD_KV.put(PREGAME_SLATE_KEY(tomorrow), JSON.stringify({ date: tomorrow, postedAt: now, messageId: String(r.id), calls: slate.calls }), { expirationTtl: LEDGER_TTL }).catch(() => {});
      } else if (r.unknown || r.ok) { ledger.posted[tomorrow] = { state: 'lost', at: now }; fail('post', r); }
      else { delete ledger.posted[tomorrow]; fail('post', r); }
      dirty = true;
    }
  }

  // The grading: every posted slate's calls against the completed matches; a settled call's result goes to the results channel once.
  const card = deps.card !== undefined ? deps.card : await readJson(env, TENNIS_CARD_KEY);
  const results = new Map([...(card?.results ?? []), ...(card?.slate ?? []).filter((s) => s.completed)].map((r) => [`${r.tour}:${r.id}`, r]));
  for (const date of ledger.dates) {
    const rec = await readJson(env, PREGAME_SLATE_KEY(date));
    if (!rec?.calls) continue;
    let touched = false;
    for (const call of rec.calls) {
      const before = JSON.stringify(call);
      const was = call.result;
      Object.assign(call, gradeEntry(call, results));
      if (!was && call.result) out.graded++;
      if (JSON.stringify(call) !== before) touched = true;
      if (call.result && !call.resultPostedAt && cfg.updates) {
        const r = await deliver(fetcher, cfg.updates, resultMessage(call, date));
        if (r.ok && r.id) {
          call.resultPostedAt = now; call.resultMessageId = String(r.id);
          await markForDayClear(env, 'tennis-results', String(r.id), now);
          out.resultsPosted++; touched = true;
        } else if (r.unknown || r.ok) { call.resultPostedAt = now; touched = true; fail('result', r); }
        else fail('result', r);
      }
    }
    if (touched) await env.POTD_KV.put(PREGAME_SLATE_KEY(date), JSON.stringify({ ...rec, calls: rec.calls }), { expirationTtl: LEDGER_TTL }).catch(() => {});
  }
  if (dirty) await write(env, ledger);
  return out;
}

/** For /discord/status: whether the channel and the results channel are set, and what went out last; never an address. */
export async function pregameStatus(env) {
  const cfg = pregameConfig(env);
  const ledger = (await readJson(env, PREGAME_LEDGER_KEY)) ?? {};
  const latest = ledger.dates?.[0] ?? null;
  const last = latest ? ledger.posted?.[latest] : null;
  return { channel: Boolean(cfg.hook), results: Boolean(cfg.updates), role: Boolean(cfg.role), latest, state: last?.state ?? null, calls: last?.calls ?? null, units: last?.units ?? null, lastPostAt: ledger.lastPostAt ?? null, lastError: ledger.lastError ?? null };
}
