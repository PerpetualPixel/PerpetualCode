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
 *   - A night that posted nothing is caught up the next morning (2026-11-29, the owner: "run a manual post as we
 *     missed the window for todays slate"): until noon ET the day's own slate goes up once, headed "Today's", with
 *     only the matches still to start. A night that did post is never posted again in the morning.
 *   - The Challenger and ITF leans are calls here too (2026-11-29, the owner: "find the edge on each match and post
 *     those leans ... there might be a missed price, and that's what I want this to find and post"): tomorrow's
 *     matches the research found an edge or a missed price on (worker/src/tennis-lower.js), each a moneyline at
 *     FanDuel for half a unit, under the same rules (no straight at -200 or worse). Its Why carries the research:
 *     the edge, the form, who the player beat, the week so far. It is graded from the draw, as the board grades it.
 *
 *   - The card (2026-11-29, the owner, on the first one: "you took me quite literal with the who, what, when, where,
 *     why. Condense the information ... easier to read ... I don't see any analysis about the play styles ... tighten
 *     it up and put some pertinent information in there"): each call is a three-line head (the play, the match, when
 *     and where to bet it) and a few short labelled lines under it (Edge, Styles or Matchup, Form, This week, Best
 *     wins, Watch, Line), made from the read's own facts (tourNotes, lowerNotes). The play styles are the tours'
 *     read (worker/src/tennis-form.js); the research below the tours has results only, so no style is claimed there.
 *
 * The webhook URL is a credential: read from the environment, never logged, never returned by a route.
 */
import { readJson, deliver, discordConfig, webhookOf } from './discord.js';
import { mayPing } from './discord-nba.js';
import { markForDayClear } from './discord-purge.js';
import { etParts } from './potd.js';
import { priceTogether } from './tennis-leans.js';
import { TENNIS_CARD_KEY, tennisPicksKey, gradePlay } from './tennis-picks.js';
import { TENNIS_LOWER_KEY, getTennisLower } from './tennis-lower.js';
import { suggestedUnits } from '../../docs/trends.js';
import { americanToDecimal } from '../../docs/engine.js';

export const PREGAME_LEDGER_KEY = 'discord:pregame:ledger';
export const PREGAME_SLATE_KEY = (date) => `discord:pregame:slate:${date}`;
/** Hourly, at five past: the posting window is 9 PM ET until midnight, and the grading runs each hour. */
export const PREGAME_CRON = '5 * * * *';
export const PREGAME_HOUR_ET = 21;
/** The morning catch-up for a night that posted nothing: the day's own slate, until this hour ET. */
export const CATCHUP_UNTIL_ET = 12;
/** A catch-up call's match starts at least this far ahead: a match about to start is no pre-game call. */
export const CATCHUP_LEAD_MS = 10 * 60e3;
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
/** A lean below the tours is half a unit: the board's own most for one. */
export const LOWER_UNITS = 0.5;
/** A leg on a match below the tours is named for the board's match: its result is read from the board's log, not the tours' card. */
export const lowerLegId = (id) => `lower:${id}`;
/** The research's lines a call's narrative carries, in this order, by how each begins. */
const LOWER_WHY = [/^The edge: |^A missed price: /, /^Form: /, null, /^This week: /, /^Head to head/];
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
const mdLong = (s) => String(s ?? '').replace(/([\\*_~`|>[\]()])/g, '\\$1').slice(0, 300);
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

/** "M. Matoula" for "Martha Matoula": the first name to its initial, everything after it kept (a double surname stays whole). */
export const shortName = (name) => { const p = String(name ?? '').trim().split(/\s+/); return p.length < 2 || p[0].length < 2 ? p.join(' ') : `${p[0][0]}. ${p.slice(1).join(' ')}`; };
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Both players' names shortened wherever a line has them. */
const shorten = (s, names) => names.reduce((x, n) => (n ? x.split(n).join(shortName(n)) : x), String(s));
const tidy = (s) => String(s).replace(/ in the last (\d+)\b/g, ' L$1').replace(/ \((?:[WL] ?)+, latest first\)/g, '').replace(/ games a match/g, ' games/match').replace(/ here\b/g, '').replace(/\s+/g, ' ').trim();

/**
 * A tour lean's short lines, from the read's own (worker/src/tennis-picks.js writes them): the edge, the two styles on
 * the surface, the form, and what the matchup read moved on. [[label, text], ...], the most telling first.
 */
export function tourNotes(lean, o) {
  const names = [lean.a, lean.b];
  const why = lean.why ?? [];
  const notes = [];
  const mine = (p) => (lean.side === 'a' ? p : 1 - p);
  const alone = o.market === 'ml' && Number.isFinite(lean.pModel) ? ` · the model alone ${pct(mine(lean.pModel))}` : '';
  notes.push(['Edge', `${pct(o.prob)} to land vs ${pct(impliedOf(o.american))} priced${alone}`]);
  const style = why.find((w) => /^Style on /.test(w));
  const s = style?.match(/^Style on ([^:]+): (.+?) an? ([^,;]+), (.+?) an? ([^,;]+?)(?:; surface Elo gives (.+?) (\d+%))?$/);
  if (s) notes.push(['Styles', `${shortName(s[2])} ${s[3]} vs ${shortName(s[4])} ${s[5]} · ${s[1]}${s[6] ? ` · surface Elo ${shortName(s[6])} ${s[7]}` : ''}`]);
  const form = why.find((w) => /^Form: /.test(w));
  if (form) notes.push(['Form', tidy(shorten(form.slice(6), names)).replace(/: /g, ' ').replace(/; /g, ' · ')]);
  // What the matchup read moved on: the lines between the style and the price.
  const from = why.findIndex((w) => /^Style on |^No serve numbers/.test(w));
  const to = why.findIndex((w) => / has it at .* which asks for /.test(w));
  const moved = from >= 0 && to > from ? why.slice(from + 1, to) : [];
  const flagged = (lean.opponentFlags ?? []).length ? [`${lean.opponent} flagged for ${lean.opponentFlags.join(' and ')}`] : [];
  if (moved.length || flagged.length) notes.push(['Matchup', [...moved.slice(0, 2), ...flagged].map((w) => tidy(shorten(w, names))).join(' · ')]);
  return notes;
}

/**
 * A researched lean's short lines, from the board's call and its research lines (worker/src/tennis-lower.js
 * researchWhy): the edge, the matchup (rankings, ratings on the surface, who is at home), the form, the week, who the
 * player beat, the head to head, what to watch, and where the price has gone. `m` is the board's match.
 */
export function lowerNotes(m, c) {
  const names = [m.a, m.b];
  const me = c.name; const opp = c.side === 'a' ? m.b : m.a;
  const why = c.why ?? [];
  const line = (re) => why.find((w) => re.test(w)) ?? null;
  const notes = [];
  notes.push(['Edge', `${pct(c.share)} to win vs ${pct(impliedOf(c.american))} priced${Number.isFinite(c.model) ? ` · the research alone ${pct(c.model)}` : ''}${c.find === 'price' ? ' · a missed price' : ''}`]);

  const surface = line(/^Where: /)?.match(/, ((?:indoor )?(?:hard|clay|grass))$/)?.[1] ?? null;
  const rk = (side) => (c.ranks?.[side]?.rank ? `#${c.ranks[side].rank}` : 'unranked');
  const other = c.side === 'a' ? 'b' : 'a';
  const matchup = [];
  if (c.ranks?.a?.rank || c.ranks?.b?.rank) matchup.push(`${rk(c.side)} vs ${rk(other)}`);
  const rated = line(/^Ratings from results/)?.match(new RegExp(`: ${esc(m.a)} (\\d+), ${esc(m.b)} (\\d+)`));
  if (rated) matchup.push(`${surface ? `${surface} ` : ''}rating ${c.side === 'a' ? rated[1] : rated[2]} v ${c.side === 'a' ? rated[2] : rated[1]}`);
  else if (surface) matchup.push(surface);
  if (why.some((w) => w.startsWith(`${me} is playing at home`))) matchup.push('at home');
  if (why.some((w) => w.startsWith(`${opp} is playing at home`))) matchup.push(`${shortName(opp)} at home`);
  if (matchup.length) notes.push(['Matchup', matchup.join(' · ')]);

  const form = line(/^Form: /);
  if (form) notes.push(['Form', tidy(shorten(form.slice(6), names)).replace(/ L\d+ there/g, '').replace(/, (\d+-\d+) on /g, ', $1 ').replace(/; /g, ' · ')]);
  const week = line(/^This week: /);
  if (week) notes.push(['This week', tidy(shorten(week.slice(11), names)).replace(/; /g, ' · ')]);
  const beat = line(new RegExp(`^${esc(me)}( \\(#\\d+\\))?: beat `))?.match(/: beat (.+?) in the last six weeks/)?.[1];
  if (beat) notes.push(['Best wins', beat.split(', ').slice(0, 3).map((x) => { const r = x.match(/^(.+?)( \(#\d+\))?$/); return `${shortName(r[1])}${r[2] ?? ''}`; }).join(', ')]);
  const h2h = line(/^Head to head on file: /)?.match(new RegExp(`: ${esc(m.a)} (\\d+), ${esc(m.b)} (\\d+)`));
  if (h2h) notes.push(['H2H', `${c.side === 'a' ? h2h[1] : h2h[2]}-${c.side === 'a' ? h2h[2] : h2h[1]} on file`]);

  // What to watch: a load, a layoff or a retirement on either player, a step up in level, a rating climbing fast across the net.
  const watch = [];
  for (const w of why) {
    const x = w.match(/^(.+?) (has not played in \d+ days|has played \d+ match(?:es)? in the last week|retired from the last match|has (?:one|no) match at this level)/);
    if (x && names.includes(x[1])) watch.push(`${shortName(x[1])} ${x[2].replace('has played ', '').replace(' in the last week', ' in a week').replace('has not played in ', 'off ').replace(/has (one|no) match at this level/, 'new to this level')}`);
  }
  const trend = line(/^Ratings from results/)?.match(new RegExp(`${esc(opp)} up (\\d+) in a month`));
  if (trend) watch.push(`${shortName(opp)} rating up ${trend[1]} in a month`);
  if (watch.length) notes.push(['Watch', watch.slice(0, 3).join(' · ')]);

  const opened = m.open?.[c.side];
  if (Number.isFinite(opened) && opened !== c.american) notes.push(['Line', `opened ${fmt(opened)}, now ${fmt(c.american)}`]);
  return notes;
}

const matchOf = (lean) => ({ matchId: lean.matchId, tour: lean.tour, event: lean.event ?? null, round: lean.round ?? null, commenceMs: lean.commenceMs, a: lean.a, b: lean.b });

/** Every side option on a lean that clears the call bar and is one of the priced markets, each with its match. */
const optionsOf = (lean) => {
  const seen = new Set();
  return [lean.main, ...(lean.sideOptions ?? []), ...(lean.setBetting ?? [])]
    .filter((o) => o && o.side === lean.side && PIECE_MARKETS.includes(o.market) && Number.isFinite(o.american) && Number.isFinite(o.prob) && Number.isFinite(o.edge) && o.prob >= CALL_MIN_PROB && o.edge >= CALL_MIN_EDGE)
    .filter((o) => { const k = `${o.market}|${o.point}|${o.side}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((o) => ({ ...o, match: matchOf(lean), why: lean.why ?? [], notes: tourNotes(lean, o) }));
};

/** A leg as the call keeps it: what the card says and what grading needs, nothing of the book's full quote list. */
const slim = (l, extra = {}) => ({
  matchId: l.match.matchId, match: l.match, market: l.market, side: l.side, point: l.point ?? null, sideWord: l.sideWord ?? null,
  short: l.short, label: l.label ?? null, prob: l.prob, american: extra.american ?? l.american, book: extra.book ?? l.book ?? null,
  link: linkOk(extra.link ?? l.link) ? (extra.link ?? l.link) : null, why: (l.why ?? []).slice(0, l.deep ? 5 : 1).map((w) => trim(w, l.deep ? 260 : 180)),
  ...(l.deep ? { deep: true, find: l.find ?? null } : {}),
  notes: (l.notes ?? []).slice(0, 8).map(([k, v]) => [trim(k, 20), trim(v, 280)]),
});

/**
 * The board's leans below the tours for `tomorrow` as this channel's calls: {straights, pieces}. `board` is the
 * Tennis tab's lower board (worker/src/tennis-lower.js lowerBoard). A lean at a price longer than -200 is a straight
 * for LOWER_UNITS; a shorter one is a parlay piece. The narrative is the research's own lines: what was found, the
 * form, who the leaned player beat, the week so far, the head to head.
 */
export function lowerCalls(board, { tomorrow, after = 0 } = {}) {
  const straights = []; const pieces = [];
  for (const m of board?.matches ?? []) {
    const c = m.call;
    if (c?.kind !== 'lean' || c.basis !== 'research' || !Number.isFinite(c.american) || !Number.isFinite(m.start) || m.start <= after || etParts(m.start).date !== tomorrow) continue;
    const mine = new RegExp(`^${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\(#\\d+\\))?: `);
    const why = LOWER_WHY.map((re) => (c.why ?? []).find((w) => (re ? re.test(w) : mine.test(w)))).filter(Boolean);
    const link = linkOk(c.link) ? c.link : null;
    const leg = {
      match: { matchId: lowerLegId(m.id), tour: m.tour, event: m.comp ?? null, round: null, commenceMs: m.start, a: m.a, b: m.b },
      market: 'ml', side: c.side, point: null, sideWord: null, short: `${c.name} ML`, label: null, prob: c.share, edge: c.edge, american: c.american, book: 'FanDuel', bookId: 'fanduel', link,
      quotes: [{ bookId: 'fanduel', book: 'FanDuel', american: c.american, link }], why, deep: true, find: c.find ?? null, notes: lowerNotes(m, c),
    };
    if (c.american > STRAIGHT_MIN) straights.push({ kind: 'straight', legs: [slim(leg)], prob: c.share, units: LOWER_UNITS, american: c.american, book: 'FanDuel', link });
    else pieces.push({ matchId: leg.match.matchId, prob: c.share, leg });
  }
  return { straights, pieces };
}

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
 * one call for every four matches (one to six) and five units in all. `lower` is the board below the tours: its
 * researched leans for tomorrow are calls beside the tours' (lowerCalls), and its matches count toward the slate's size.
 * `after` keeps only the matches starting later than it, and `sameDay` marks a morning catch-up (the slate is today's).
 */
export function pregameSlate(leans, { tomorrow, matchesTomorrow = 0, lower = null, after = 0, sameDay = false } = {}) {
  const cands = (leans ?? []).filter((l) => !l.thin && l.side && Number.isFinite(l.commenceMs) && l.commenceMs > after && etParts(l.commenceMs).date === tomorrow);
  const straights = []; const pieces = [];
  for (const lean of cands) {
    const c = callOf(lean);
    if (!c) continue;
    if (c.kind === 'straight') straights.push(c);
    else pieces.push({ matchId: lean.matchId, prob: c.prob, leg: c.leg });
  }
  const below = lowerCalls(lower, { tomorrow, after });
  const lowerMatches = (lower?.matches ?? []).filter((m) => Number.isFinite(m.start) && m.start > after && etParts(m.start).date === tomorrow).length;
  const all = [...straights, ...below.straights, ...parlaysOf([...pieces, ...below.pieces])].sort((x, y) => y.prob - x.prob);
  const count = clampCalls((matchesTomorrow || cands.length) + lowerMatches);
  const calls = []; let units = 0;
  for (const c of all) {
    if (calls.length >= count) break;
    if (units + c.units > MAX_UNITS) continue;
    calls.push({ ...c, n: calls.length + 1 });
    units += c.units;
  }
  return { date: tomorrow, matches: matchesTomorrow + lowerMatches, calls, units: round2(units), ...(sameDay ? { sameDay: true } : {}) };
}

/** A call's labelled lines, at most `max` of them: "**Edge** 53% to win vs 47% priced". A call kept from before the lines has its first reason. */
const noteLines = (l, max) => ((l.notes ?? []).length ? l.notes.slice(0, max).map(([k, v]) => `**${md(k)}** ${mdLong(v)}`) : l.why?.[0] ? [`**Why** ${mdLong(l.why[0])}`] : []);
const versus = (l) => (l.side === 'b' ? l.match.a : l.match.b);

/** A straight: the play, the match, when and where, then its lines. */
function straightBlock(c, max) {
  const l = c.legs[0]; const m = l.match;
  return [
    `**${c.n} · ${md(l.short)} · ${fmt(l.american)} · ${unitsOf(c.units)}**`,
    `vs ${md(versus(l))}${m.event ? ` · ${md(m.event)}` : ''}`,
    `${tipWords(m.commenceMs)} · ${md(l.book)}${l.link ? ` · [Bet it](${l.link})` : ''}`,
    ...noteLines(l, max),
  ];
}

/** A parlay: the price and the book, each leg on its own line with its match and time, the edge, then each leg's first telling line. */
function parlayBlock(c, max) {
  return [
    `**${c.n} · Parlay · ${fmt(c.american)} · ${unitsOf(c.units)}**`,
    `${c.legs.length} legs at ${md(c.book)}`,
    ...c.legs.map((l) => `▸ ${md(l.short)} ${fmt(l.american)} · vs ${md(versus(l))} · ${tipWords(l.match.commenceMs)}`),
    `**Edge** ${pct(c.prob)} to land vs ${pct(impliedOf(c.american))} priced · legs ${c.legs.map((l) => pct(l.prob)).join(', ')}`,
    ...(max > 1 ? c.legs.flatMap((l) => { const n = (l.notes ?? []).find(([k]) => k !== 'Edge'); return n ? [`**${md(shortName(l.side === 'b' ? l.match.b : l.match.a))}** ${mdLong(n[1])}`] : []; }) : []),
  ];
}

/** The slate as one message: the content tags the members' role, the embed carries each call's narrative. */
export function pregameMessage(slate, { role = null } = {}) {
  const day = dayLabel(slate.date);
  // A morning catch-up is today's slate, and says so.
  const when = slate.sameDay ? 'Today' : 'Tomorrow';
  const n = slate.calls.length;
  const head = `**${n} lean${n === 1 ? '' : 's'} · ${round2(slate.units)}u** for ${slate.sameDay ? 'today' : 'tomorrow'}. Pre-game, not live. Results post to tennis-results.`;
  // Every line that fits: a long slate drops each call's last lines before it is cut short.
  const body = (max) => [head, '', ...slate.calls.flatMap((c) => [...(c.kind === 'parlay' ? parlayBlock(c, max) : straightBlock(c, max)), ''])].join('\n').trim();
  const description = ([8, 6, 5, 4, 3, 2, 1].map(body).find((d) => d.length <= 3900) ?? body(1)).slice(0, 4000);
  const payload = {
    content: role ? `<@&${role}> ${when.toLowerCase()}'s tennis leans are up` : `${when}'s tennis leans are up`,
    allowed_mentions: role ? mayPing(`&${role}`) : { parse: [] },
    embeds: [{
      color: PREGAME_COLOR, title: `🎾 ${when}'s tennis leans · ${day}`, url: SITE, description,
      footer: { text: 'Pre-game, not live · perpetualpicks.com' },
    }],
  };
  return { payload, file: null, plain: payload };
}

/** Grades one call's legs against the completed matches; a parlay is lost by any leg, won when every counting leg won, void when none counts. */
export function gradeEntry(call, results) {
  const legs = call.legs.map((l) => {
    if (l.result) return l;
    const r = results.get(l.matchId);
    // A match below the tours has no score on the card: its winner is the board's (read from the draw), and a match the draw never settled is void.
    const g = !r ? null : r.lower ? (r.winner ? { result: r.winner === l.side ? 'win' : 'loss', actual: `${r.winner === 'a' ? l.match.a : l.match.b} won` } : { result: 'void', actual: 'no result read' })
      : gradePlay({ market: l.market, side: l.side, point: l.point, sideWord: l.sideWord, a: l.match.a, b: l.match.b, units: 1, american: l.american }, r);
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

/** The hourly run: tomorrow's slate once from 9 PM ET (or the day's own, caught up before noon), then the grading and result posts of the slates already out. */
export async function runPregame(env, now = Date.now(), { deps = {} } = {}) {
  const cfg = deps.config ?? pregameConfig(env);
  const fetcher = deps.fetch ?? fetch;
  const ledger = (await readJson(env, PREGAME_LEDGER_KEY)) ?? { posted: {}, dates: [] };
  ledger.posted ??= {}; ledger.dates ??= [];
  const out = { posted: 0, graded: 0, resultsPosted: 0, failed: 0 };
  let dirty = false;
  const fail = (what, r) => { ledger.lastError = { at: now, what, status: r?.unknown ? 'no answer' : r?.status ?? null }; out.failed++; dirty = true; };

  const hour = etHour(now);
  const today = etParts(now).date;
  // The night's post is for tomorrow. A morning whose day has no post catches up: the day's own slate, the matches still to start.
  const sameDay = hour < CATCHUP_UNTIL_ET;
  const tomorrow = sameDay ? today : etParts(now + 864e5).date;
  const after = sameDay ? now + CATCHUP_LEAD_MS : 0;
  if (cfg.hook && (sameDay || hour >= PREGAME_HOUR_ET) && !ledger.posted[tomorrow]) {
    let record = deps.record !== undefined ? deps.record : await readJson(env, tennisPicksKey(today));
    // Just past midnight the day's own record may not be written yet: last night's holds this day's leans.
    if (sameDay && deps.record === undefined && !(record?.leans ?? []).length) record = (await readJson(env, tennisPicksKey(etParts(now - 864e5).date))) ?? record;
    const card = deps.card !== undefined ? deps.card : await readJson(env, TENNIS_CARD_KEY);
    const matchesTomorrow = (card?.slate ?? []).filter((m) => !m.qualifying && Number.isFinite(Date.parse(m.date)) && Date.parse(m.date) > after && etParts(Date.parse(m.date)).date === tomorrow).length;
    // The board below the tours, with the research's calls: never stops the night's post.
    const lower = deps.lower !== undefined ? deps.lower : await getTennisLower(env, now).catch(() => null);
    const slate = pregameSlate(record?.leans ?? [], { tomorrow, matchesTomorrow, lower, after, sameDay });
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
  // The matches below the tours the board has settled (worker/src/tennis-lower.js: the player listed in the next round went through).
  const lowerLog = ledger.dates.length ? (deps.lowerLog !== undefined ? deps.lowerLog : await readJson(env, TENNIS_LOWER_KEY)) : null;
  for (const m of Object.values(lowerLog?.matches ?? {})) if (m.result) results.set(lowerLegId(m.id), { lower: true, winner: m.result === 'a' || m.result === 'b' ? m.result : null });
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
