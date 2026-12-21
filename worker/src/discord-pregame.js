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
 *   - The card is the owner's template (2026-11-29, after the first card: "you took me quite literal with the who,
 *     what, when, where, why. Condense the information ... I don't see any analysis about the play styles", then the
 *     template itself):
 *         🎾 [Player A] vs. [Player B] | [Surface]
 *         📊 Lines: ML [Price] | Spread: [Line] | Total: [O/U]
 *         • Edge: [1-sentence surface/style mismatch + key hold/break delta]
 *         • Angle: [1-sentence exploit]
 *         ✅ Play: [Primary Pick + Odds]
 *         🔒 Parlay Leg: [Low-Sweat Prop/Set ML + Odds]
 *     Each sentence is made from the read's own facts (tourBrief, lowerBrief), and says only what is on file: the
 *     styles and the projected holds are the tours' read (worker/src/tennis-form.js, the serve model); the research
 *     below the tours has results, rankings and ratings, so its Edge is those and it claims no style. A line with
 *     nothing behind it (no spread on the board, no second piece on the match) is left out, never filled in.
 *
 *   - No parlay leg is a price shorter than -250 (2026-11-30, the owner: "legs over -250, so a -600 ML, we need to
 *     look at the players spread or to win 2-0 sets at a better price or not at all. Losing a -600 ML is
 *     diabolical"). A side whose moneyline is shorter goes on a ticket to win 2-0 or on the game spread, at a price
 *     between -250 and -110 (worker/src/tennis-lower.js altLegOf, from the match's own page), or not at all. On the
 *     tours the same floor picks among the read's own pieces. Such a leg is graded from the score on file
 *     (worker/src/tennis-research.js lowerScores), which the draw alone cannot give.
 *   - The other lines (2026-11-30, the owner: "most tennis plays and leans are MLs, 2-0 set betting. Don't forget
 *     there is a player to win a set, over under games, over under games in sets ... if there are alternative
 *     lines that are very likely to hit, include them as straights or parlays"). The tours' read already prices
 *     them (worker/src/tennis-picks.js builderLegs: the match's games, each set's games, the sets played, the set
 *     spread both ways); what reached this channel was a side's lines only. Now a total that clears the tab's own
 *     bar for one (66% by the read, five points over the price) is a call like any other: a straight where its
 *     price allows, a parlay piece where it is shorter. The -250 floor is the moneyline's: another line with an
 *     edge found may be a piece down to the tab's own shortest price, and a parlay whose every leg the read has at
 *     SAFE_LEG_PROB or better is taken down to SAFE_TARGET, under the +100 the other parlays pay over (the owner,
 *     of the same kind of ticket in the NBA: "So maybe it's -150 but it's 3 guys"). Below the tours a lean too
 *     short to take alone may go on a ticket as its player to win a set, or to win 2-0, where the read still has
 *     room on that price (worker/src/tennis-lower.js lowerWays). No total is called there: no serve numbers are on
 *     file at that level, so there is nothing to read one from.
 *   - A manual post (the same day, the owner: "push a manual post of leans for today's slate ASAP"): asked for
 *     through the runner (scripts/tennis-fanduel.mjs --post-leans writes PREGAME_ASK_KEY), answered once by
 *     runPregameAsk: today's calls on the matches still to start that are on no call already out, added to the
 *     day's slate under the same five units.
 *
 * The webhook URL is a credential: read from the environment, never logged, never returned by a route.
 */
import { readJson, deliver, discordConfig, webhookOf } from './discord.js';
import { mayPing } from './discord-nba.js';
import { markForDayClear } from './discord-purge.js';
import { etParts } from './potd.js';
import { priceTogether } from './tennis-leans.js';
import { combinedSlipLink } from '../../docs/book-links.js';
import { TENNIS_CARD_KEY, tennisPicksKey, gradePlay } from './tennis-picks.js';
import { TENNIS_LOWER_KEY, getTennisLower, LOWER_LEG_FLOOR, PREGAME_ASK_KEY } from './tennis-lower.js';
import { lowerScores } from './tennis-research.js';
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
/** A straight's second piece, shown as the match's parlay leg, lands at least this often by the read. */
export const ALT_MIN_PROB = 0.7;
/** A lean below the tours is half a unit: the board's own most for one. */
export const LOWER_UNITS = 0.5;
/**
 * Whether the researched leans below the tours go on the night's slate as staked calls. Not since 2026-12-21. The
 * back-test of 2026-12-05 (12,366 priced matches) had the price calling winners better than the research at every
 * blend, and no rule variant ahead of the book's cut; the leans themselves stood 4-6 then and 7-16, 8.8 units down,
 * by 2026-12-20. The owner, of the pre-game calls: "find the flaws and correct them". The leans stay on the Tennis
 * tab as what the research reads, said to be a read and not a play, and the board goes on counting them, so the
 * record can say if that changes. The favourites parlays (17-1 as pieces by then) are untouched.
 */
export const LOWER_LEANS_STAKED = false;
/**
 * The favourites parlays (2026-11-30). The owner, of fourteen matches the research agreed with the favourite on and
 * the price already charged for: "could we not make 2-3 leg parlays for a better price?" The answer given was that
 * a parlay of legs with no edge has no edge, only a bigger price and the book's cut three times over, and two honest
 * ways to do it were offered: test it on the history first, or post them labelled and tallied apart. "Post them."
 *
 * So each night's slate may carry up to FAV_PARLAYS of them, a quarter unit each, beside the leans and never among
 * them: two or three favourites from different matches the research has at FAV_MIN_MODEL or more and the board
 * called "priced" (no lean), each at a price inside FAV_LEG, paired until the ticket pays over PARLAY_TARGET. They
 * say what they are on the card ("no edge found"), their results say it too, and the ledger keeps their own count
 * (`tally.favourites`), so in a few weeks the record answers the question the arithmetic already has.
 */
export const FAV_UNITS = 0.25;
export const FAV_PARLAYS = 2;
/** A favourite at this price or shorter is a candidate; one shorter than LEG_FLOOR goes on the ticket another way or not at all. */
export const FAV_LEG = [LOWER_LEG_FLOOR, -130];
export const FAV_MIN_MODEL = 0.6;
export const FAV_TAG = 'favourites';
/** No parlay leg at a price shorter than this, whatever the ticket. */
export const LEG_FLOOR = LOWER_LEG_FLOOR;
/** The totals a call may be: the match's games, a set's games, the sets played. (Aces are the tab's own prop, graded apart.) */
export const TOTAL_CALLS = ['games_total', 'set1_total', 'set2_total', 'sets_total'];
/** A parlay whose every leg the read has this likely may pay under PARLAY_TARGET, down to SAFE_TARGET. */
export const SAFE_LEG_PROB = 0.75;
export const SAFE_TARGET = -150;
/** A leg graded from the score waits this long for one after the match's start; then it is void. */
export const SCORE_WAIT_MS = 48 * 3600e3;
/** A manual post is answered only this fresh, and never inside this long of the last one. */
export const ASK_MAX_AGE_MS = 30 * 60e3;
export const ASK_GAP_MS = 10 * 60e3;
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

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const titled = (s) => String(s ?? '').replace(/\b[a-z]/g, (c) => c.toUpperCase());
const spreadWords = (p) => (p > 0 ? `+${p}` : String(p).replace('-', '−'));
/** "A, B and C" */
/** A style as the game it is: "big-serve game" for the read's "big server". */
const GAME = { 'big server': 'big-serve game', returner: 'return game', 'complete player': 'all-court game', baseliner: 'baseline game' };
const listed = (xs) => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/**
 * A tour lean in the template's words, from the read's own lines (worker/src/tennis-picks.js writes them) and the
 * lean's numbers: {surface, lines, edge, angle}. Edge is the style on the surface and the projected holds; Angle is
 * the form, a flag on the opponent, the surface Elo. A fact not on file is left out of its sentence.
 */
export function tourBrief(lean, o) {
  const me = lean.side === 'a' ? lean.a : lean.b; const opp = lean.side === 'a' ? lean.b : lean.a;
  const sm = shortName(me); const so = shortName(opp);
  const why = lean.why ?? [];
  const style = why.find((w) => /^Style on /.test(w))?.match(/^Style on ([^:]+): (.+?) an? ([^,;]+), (.+?) an? ([^,;]+?)(?:; surface Elo gives (.+?) (\d+)%)?$/);
  const surface = lean.surface ?? style?.[1] ?? null;
  const L = lean.lines ?? {};
  const lines = [Number.isFinite(L.ml) ? `ML ${fmt(L.ml)}` : null, L.spread ? `Spread: ${spreadWords(L.spread.point)} (${fmt(L.spread.american)})` : null, Number.isFinite(L.total) ? `Total: ${L.total}` : null].filter(Boolean).join(' | ');

  // Edge: whose game the surface suits, and the two projected hold rates.
  const mine = style ? (style[2] === me ? style[3] : style[5]) : null; const theirs = style ? (style[2] === me ? style[5] : style[3]) : null;
  const fits = why.some((w) => w.startsWith(`${me}'s game (`) && / fits /.test(w));
  const court = surface === 'hard' ? 'a hard court' : surface;
  const parts = [];
  if (mine && theirs) parts.push(fits ? `${sm}'s ${GAME[mine] ?? `${mine} game`} fits ${court} better than ${so}'s ${GAME[theirs] ?? `${theirs} game`}` : `${cap(surface)}: ${sm} (${mine}) against ${so} (${theirs})`);
  const hold = lean.hold ? { me: lean.hold[lean.side], opp: lean.hold[lean.side === 'a' ? 'b' : 'a'] } : null;
  if (hold && Number.isFinite(hold.me) && Number.isFinite(hold.opp)) parts.push(`${sm} projects to hold ${(hold.me * 100).toFixed(1)}% of service games to ${so}'s ${(hold.opp * 100).toFixed(1)}%`);
  const landing = `The read makes ${o.short} ${pct(o.prob)} to land against a price asking ${pct(impliedOf(o.american))}.`;
  // A total is no player's side: what speaks to it is how well the two hold serve, then the read's share at the number.
  if (TOTAL_CALLS.includes(o.market)) {
    const h = lean.hold;
    const holds = h && Number.isFinite(h.a) && Number.isFinite(h.b) ? `${shortName(lean.a)} projects to hold ${(h.a * 100).toFixed(1)}% of service games and ${shortName(lean.b)} ${(h.b * 100).toFixed(1)}%. ` : '';
    return { surface, lines, edge: `${holds}${landing}`, angle: null };
  }
  const edge = parts.length ? `${parts.join(parts.length > 1 && fits ? ', and ' : '; ')}.` : landing;

  // Angle: the two players' form, a flag on the opponent, the surface Elo.
  const formOf = (name) => why.find((w) => /^Form: /.test(w))?.slice(6).split('; ').find((s) => s.startsWith(`${name}: `))?.match(/: (\d+-\d+) in the last (\d+)(?:, ([+-][\d.]+) games a match)?/);
  const fm = formOf(me); const fo = formOf(opp);
  const said = [];
  if (fm) said.push(`${sm} is ${fm[1]} in the last ${fm[2]}${fm[3] ? ` (${fm[3].replace('-', '−')} games a match)` : ''}`);
  if (fo || (lean.opponentFlags ?? []).length) said.push(`${so} is ${[fo ? `${fo[1]}${fo[3] ? ` (${fo[3].replace('-', '−')})` : ''}` : null, (lean.opponentFlags ?? []).length ? `flagged for ${lean.opponentFlags.join(' and ')}` : null].filter(Boolean).join(' and ')}`);
  const elo = style?.[6] ? `surface Elo makes it ${shortName(style[6])} ${style[7]}%` : null;
  const angle = [said.join('; '), elo].filter(Boolean).join('; ');
  return { surface, lines, edge, angle: angle ? `${cap(angle)}.` : `${pct(o.prob)} by the read, ${pct(impliedOf(o.american))} asked by the price.` };
}

/**
 * A researched lean in the template's words, from the board's call and its research lines (worker/src/tennis-lower.js
 * researchWhy): Edge is the ratings on the surface, the rankings, who is at home, and what the research makes it
 * against the price; Angle is the form, the week at the event, the best win, the head to head, a load on the opponent.
 * No style is claimed: the research below the tours is results only. `m` is the board's match.
 */
export function lowerBrief(m, c) {
  const me = c.name; const opp = c.side === 'a' ? m.b : m.a;
  const sm = shortName(me); const so = shortName(opp);
  const why = c.why ?? [];
  const line = (re) => why.find((w) => re.test(w)) ?? null;
  const surface = line(/^Where: /)?.match(/, ((?:indoor )?(?:hard|clay|grass))$/)?.[1] ?? null;
  const opened = m.open?.[c.side];
  const lines = `ML ${fmt(c.american)}${Number.isFinite(opened) && opened !== c.american ? ` (opened ${fmt(opened)})` : ''}`;

  const other = c.side === 'a' ? 'b' : 'a';
  const facts = [];
  const rated = line(/^Ratings from results/)?.match(new RegExp(`: ${esc(m.a)} (\\d+), ${esc(m.b)} (\\d+)`));
  if (rated) facts.push(`${surface ? `${surface.replace('indoor ', '')} ` : ''}rating ${c.side === 'a' ? rated[1] : rated[2]} to ${c.side === 'a' ? rated[2] : rated[1]}`);
  const rk = (side) => c.ranks?.[side]?.rank ?? null;
  if (rk(c.side) && rk(other)) facts.push(`ranked #${rk(c.side)} to #${rk(other)}`);
  else if (rk(c.side)) facts.push(`ranked #${rk(c.side)}, ${so} unranked`);
  if (why.some((w) => w.startsWith(`${me} is playing at home`))) facts.push('at home');
  const edge = c.find === 'price'
    ? `A missed price: ${facts.length ? `${facts.join(', ')}, and ` : ''}the research has ${sm} at ${pct(c.model)} where the price asks ${pct(impliedOf(c.american))}.`
    : `${cap(`${facts.length ? `${facts.join(', ')}: ` : ''}the research makes ${sm} ${pct(c.model)}, and the price asks ${pct(impliedOf(c.american))}`)}.`;

  const said = [];
  const form = line(/^Form: /)?.slice(6).split('; ').find((s) => s.startsWith(`${me} `))?.match(/ (\d+-\d+) in the last (\d+)(?:.*?, (\d+-\d+) on (\w+))?/);
  if (form) said.push(`is ${form[1]} in the last ${form[2]}${form[3] ? ` (${form[3]} on ${form[4]})` : ''}`);
  const week = line(/^This week: /)?.slice(11).split('; ').find((s) => s.startsWith(`${me} `))?.match(/ (\d+) wins? here(?:, (no set dropped|\d+ sets? dropped))?/);
  if (week && Number(week[1]) > 0) said.push(`has ${week[1]} win${week[1] === '1' ? '' : 's'} here this week${week[2] === 'no set dropped' ? ' without dropping a set' : week[2] ? ` (${week[2]})` : ''}`);
  const beat = line(new RegExp(`^${esc(me)}( \\(#\\d+\\))?: beat `))?.match(/: beat (.+?) in the last six weeks/)?.[1]?.split(', ')[0]?.match(/^(.+?)( \(#\d+\))?$/);
  if (beat) said.push(`beat ${shortName(beat[1])}${beat[2] ?? ''} inside six weeks`);
  const h2h = line(/^Head to head on file: /)?.match(new RegExp(`: ${esc(m.a)} (\\d+), ${esc(m.b)} (\\d+)`));
  const mineH = h2h ? Number(c.side === 'a' ? h2h[1] : h2h[2]) : 0; const theirH = h2h ? Number(c.side === 'a' ? h2h[2] : h2h[1]) : 0;
  if (h2h && mineH > theirH) said.push(`leads the head to head ${mineH}-${theirH}`);
  // What weighs on the opponent on the day: a heavy week, a layoff, a retirement.
  const drag = why.map((w) => w.match(new RegExp(`^${esc(opp)} (has played \\d+ match(?:es)? in the last week|has not played in \\d+ days|retired from the last match)`))?.[1]).find(Boolean);
  const angle = `${said.length ? `${sm} ${listed(said.slice(0, 3))}` : `${sm} is the research's side at ${pct(c.share)} with the price blended in`}${drag ? `; ${so} ${drag}` : ''}.`;
  return { surface, lines, edge, angle };
}

const matchOf = (lean) => ({ matchId: lean.matchId, tour: lean.tour, event: lean.event ?? null, round: lean.round ?? null, commenceMs: lean.commenceMs, a: lean.a, b: lean.b });

/** Every option on a lean that clears the call bar, each with its match: the lean side's lines, and the totals the read has room on (they have no side). */
const optionsOf = (lean) => {
  const seen = new Set();
  const clears = (o) => o && Number.isFinite(o.american) && Number.isFinite(o.prob) && Number.isFinite(o.edge) && o.prob >= CALL_MIN_PROB && o.edge >= CALL_MIN_EDGE;
  const sides = lean.side ? [lean.main, ...(lean.sideOptions ?? []), ...(lean.setBetting ?? [])].filter((o) => clears(o) && o.side === lean.side && PIECE_MARKETS.includes(o.market)) : [];
  const totals = [lean.main, ...(lean.also ?? [])].filter((o) => clears(o) && TOTAL_CALLS.includes(o.market));
  return [...sides, ...totals]
    .filter((o) => { const k = `${o.market}|${o.point}|${o.side}|${o.sideWord}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((o) => ({ ...o, match: matchOf(lean), why: lean.why ?? [], brief: tourBrief(lean, o) }));
};

/** A leg as the call keeps it: what the card says and what grading needs, nothing of the book's full quote list. */
const slim = (l, extra = {}) => ({
  matchId: l.match.matchId, match: l.match, market: l.market, side: l.side, point: l.point ?? null, sideWord: l.sideWord ?? null,
  short: l.short, label: l.label ?? null, prob: l.prob, american: extra.american ?? l.american, book: extra.book ?? l.book ?? null,
  link: linkOk(extra.link ?? l.link) ? (extra.link ?? l.link) : null, why: (l.why ?? []).slice(0, l.deep ? 5 : 1).map((w) => trim(w, l.deep ? 260 : 180)),
  ...(l.deep ? { deep: true, find: l.find ?? null } : {}),
  ...(Number.isFinite(l.ml) ? { ml: l.ml } : {}),
  brief: l.brief ? { surface: l.brief.surface ?? null, lines: trim(l.brief.lines, 120), edge: trim(l.brief.edge, 320), angle: trim(l.brief.angle, 320) } : null,
});

/**
 * A leg on a match below the tours with the side's short moneyline swapped for the way in the board kept for it
 * (`call.alt`: straight sets or the game spread, priced inside the band); null when the board kept none. Its chance
 * is the side's own, scaled by the two prices: the read is of the match, not of the set score.
 */
function altPiece(leg, c, ml) {
  const o = c.alt;
  if (!o || !Number.isFinite(o.american) || o.american < LEG_FLOOR) return null;
  const link = linkOk(o.link) ? o.link : null;
  const short = o.market === 'set_spread' ? `${c.name} 2-0` : `${c.name} ${o.point} games`;
  const prob = Math.round(Math.min(0.95, c.share * (impliedOf(o.american) / impliedOf(ml))) * 1000) / 1000;
  return { ...leg, market: o.market, point: o.point, short, prob, american: o.american, link, quotes: [{ bookId: 'fanduel', book: 'FanDuel', american: o.american, link }], ml };
}

/** A lean's leg taken one of the read's other ways (worker/src/tennis-lower.js lowerWays): the same player to win a set, or to win 2-0, at its own chance and room. */
function wayPiece(leg, c, o) {
  const link = linkOk(o.link) ? o.link : null;
  return { ...leg, market: o.market, point: o.point, short: o.point > 0 ? `${c.name} to win a set` : `${c.name} 2-0`, prob: o.prob, edge: o.edge, american: o.american, link, quotes: [{ bookId: 'fanduel', book: 'FanDuel', american: o.american, link }], ml: c.american };
}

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
      quotes: [{ bookId: 'fanduel', book: 'FanDuel', american: c.american, link }], why, deep: true, find: c.find ?? null, brief: lowerBrief(m, c),
    };
    if (c.american > STRAIGHT_MIN) { straights.push({ kind: 'straight', legs: [slim(leg)], prob: c.share, units: LOWER_UNITS, american: c.american, book: 'FanDuel', link }); continue; }
    // Too short to take alone. The read's other ways in on the same player (to win a set, to win 2-0), where the price still leaves it room:
    // one priced as a straight is the call; else the likeliest of them is the parlay piece, ahead of a moneyline at the floor or longer.
    const ways = (c.ways ?? []).map((o) => wayPiece(leg, c, o));
    const alone = ways.filter((w) => w.american > STRAIGHT_MIN).sort((x, y) => room(y) - room(x))[0];
    if (alone) { straights.push({ kind: 'straight', legs: [slim(alone)], prob: alone.prob, units: LOWER_UNITS, american: alone.american, book: 'FanDuel', link: alone.link }); continue; }
    // A parlay piece: the moneyline down to the floor (the read is of the match, so that is its own line). Shorter than that, the likeliest
    // way in the read has room on; failing one, straight sets or the game spread in the band; else no piece.
    const piece = c.american >= LEG_FLOOR ? leg : ways[0] ?? altPiece(leg, c, c.american);
    if (piece) pieces.push({ matchId: leg.match.matchId, prob: piece.prob, leg: piece });
  }
  return { straights, pieces };
}

/**
 * The night's favourites parlays from the board below the tours: [{kind: 'parlay', tag: FAV_TAG, legs, prob, units,
 * american, book}]. `taken` holds the match ids already on one of the night's calls. A leg is the favourite on the
 * research and on the price both; the likeliest by the read go first, one match once. A favourite shorter than
 * LEG_FLOOR is on the ticket to win 2-0 or on the game spread (altPiece), never on the moneyline, or not at all.
 */
export function favouriteParlays(board, { tomorrow, after = 0, taken = null } = {}) {
  const pieces = [];
  for (const m of board?.matches ?? []) {
    const c = m.call;
    if (c?.kind !== 'none' || c.reason !== 'priced' || !c.fav || !Number.isFinite(m.start) || m.start <= after || etParts(m.start).date !== tomorrow) continue;
    const american = c.fav.american;
    if (!(american <= FAV_LEG[1]) || !(c.model >= FAV_MIN_MODEL)) continue;
    const matchId = lowerLegId(m.id);
    if (taken?.has(matchId)) continue;
    const link = linkOk(c.fav.link) ? c.fav.link : null;
    const leg = {
      match: { matchId, tour: m.tour, event: m.comp ?? null, round: null, commenceMs: m.start, a: m.a, b: m.b },
      market: 'ml', side: c.side, point: null, sideWord: null, short: `${c.name} ML`, label: null, prob: c.share, edge: c.edge, american, book: 'FanDuel', bookId: 'fanduel', link,
      quotes: [{ bookId: 'fanduel', book: 'FanDuel', american, link }], why: [], deep: true, find: null, brief: null,
    };
    const piece = american >= FAV_LEG[0] ? leg : altPiece(leg, c, american);
    if (piece) pieces.push({ matchId, prob: piece.prob, leg: piece });
  }
  return parlaysOf(pieces).slice(0, FAV_PARLAYS).map((p) => ({ ...p, tag: FAV_TAG, units: FAV_UNITS }));
}

/** One lean's call: a straight the price allows (the most room), or else a parlay piece (the likeliest side). Null when no side is worth a call. */
export function callOf(lean) {
  const opts = optionsOf(lean);
  if (!opts.length) return null;
  const straight = opts.filter((o) => o.american > STRAIGHT_MIN).sort((x, y) => room(y) - room(x))[0];
  if (straight) {
    // The template's parlay leg: the likeliest other piece on the same side, likelier than the play itself.
    const second = opts.filter((o) => o !== straight && o.prob > straight.prob && o.prob >= ALT_MIN_PROB).sort((x, y) => y.prob - x.prob)[0];
    return { kind: 'straight', ...(second ? { alt: { short: second.short, american: second.american, book: second.book ?? null } } : {}), legs: [slim(straight)], prob: straight.prob, units: Math.min(STRAIGHT_MAX_UNITS, suggestedUnits({ prob: straight.prob })), american: straight.american, book: straight.book ?? null, link: linkOk(straight.link) ? straight.link : null };
  }
  // A parlay piece: the likeliest of the read's pieces. A moneyline is never one shorter than the floor; another line may be (the tab
  // takes nothing shorter than its own shortest price, so that is as short as one comes).
  const piece = opts.filter((o) => o.market !== 'ml' || o.american >= LEG_FLOOR).sort((x, y) => y.prob - x.prob)[0];
  return piece ? { kind: 'piece', leg: piece, prob: piece.prob } : null;
}

/**
 * Parlay pieces paired across matches until the parlay pays over PARLAY_TARGET (three legs at most). With `safe`, a
 * group that pays less is still a ticket when no leg is a moneyline, the read has every leg at SAFE_LEG_PROB or
 * better and it pays SAFE_TARGET or more: likely lines together, at a price under even. Moneylines keep the
 * owner's rule as it was (two -250s pay +96, so a third leg is added or there is no ticket).
 */
function parlaysOf(pieces, { safe = false } = {}) {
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
    const under = safe && group.length >= 2 && priced && priced.american <= PARLAY_TARGET && priced.american >= SAFE_TARGET && group.every((g) => g.prob >= SAFE_LEG_PROB && g.leg.market !== 'ml');
    if (group.length >= 2 && priced && (priced.american > PARLAY_TARGET || under)) {
      const prob = group.reduce((p, g) => p * g.prob, 1);
      const legs = group.map((g, i) => slim(g.leg, { american: priced.quotes[i].american, book: priced.book, link: priced.quotes[i].link ?? null }));
      out.push({ kind: 'parlay', legs, prob, units: prob >= 0.45 ? 1 : 0.5, american: priced.american, book: priced.book, bookId: priced.bookId, ...(under ? { safe: true } : {}) });
    }
  }
  return out;
}

/**
 * The night's slate from the day's leans: tomorrow's full reads, one call each, the calls most likely to land first,
 * one call for every four matches (one to six) and five units in all. `lower` is the board below the tours: its
 * researched leans for tomorrow are calls beside the tours' (lowerCalls), and its matches count toward the slate's size.
 * `after` keeps only the matches starting later than it, and `sameDay` marks a morning catch-up (the slate is today's).
 * `posted` is the calls already out for the date (a manual post adds to them): no match on one of them is called
 * again, their units count toward the five, their favourites parlays toward the night's two, and the slate returned
 * holds only what is new (`added: true`).
 */
export function pregameSlate(leans, { tomorrow, matchesTomorrow = 0, lower = null, after = 0, sameDay = false, posted = null, lowerLeans = LOWER_LEANS_STAKED } = {}) {
  const out = posted ?? [];
  const idOf = (l) => l.match?.matchId ?? l.matchId;
  const already = new Set(out.flatMap((c) => c.legs.map(idOf)).filter(Boolean));
  const cands = (leans ?? []).filter((l) => !l.thin && (l.side || TOTAL_CALLS.includes(l.main?.market)) && Number.isFinite(l.commenceMs) && l.commenceMs > after && etParts(l.commenceMs).date === tomorrow && !already.has(l.matchId));
  const straights = []; const pieces = [];
  for (const lean of cands) {
    const c = callOf(lean);
    if (!c) continue;
    if (c.kind === 'straight') straights.push(c);
    else pieces.push({ matchId: lean.matchId, prob: c.prob, leg: c.leg });
  }
  // The researched leans below the tours are staked only where the setting says so (see LOWER_LEANS_STAKED).
  const found = lowerLeans ? lowerCalls(lower, { tomorrow, after }) : { straights: [], pieces: [] };
  const below = { straights: found.straights.filter((c) => !already.has(idOf(c.legs[0]))), pieces: found.pieces.filter((p) => !already.has(p.matchId)) };
  const lowerMatches = (lower?.matches ?? []).filter((m) => Number.isFinite(m.start) && m.start > after && etParts(m.start).date === tomorrow).length;
  const all = [...straights, ...below.straights, ...parlaysOf([...pieces, ...below.pieces], { safe: true })].sort((x, y) => y.prob - x.prob);
  const count = clampCalls((matchesTomorrow || cands.length) + lowerMatches);
  const calls = []; let units = out.reduce((u, c) => u + (c.units ?? 0), 0);
  const before = units;
  for (const c of all) {
    if (calls.length >= count) break;
    if (units + c.units > MAX_UNITS) continue;
    calls.push({ ...c, n: out.length + calls.length + 1 });
    units += c.units;
  }
  // The favourites parlays ride beside the leans, never in their place: their own cap, the same five units in all, and no match
  // one of the night's leans is on.
  const taken = new Set([...already, ...calls.flatMap((c) => c.legs.map(idOf)).filter(Boolean)]);
  const favLeft = FAV_PARLAYS - out.filter((c) => c.tag === FAV_TAG).length;
  for (const f of favouriteParlays(lower, { tomorrow, after, taken }).slice(0, Math.max(0, favLeft))) {
    if (units + f.units > MAX_UNITS) break;
    calls.push({ ...f, n: out.length + calls.length + 1 });
    units += f.units;
  }
  return { date: tomorrow, matches: matchesTomorrow + lowerMatches, calls, units: round2(units - before), ...(sameDay ? { sameDay: true } : {}), ...(posted ? { added: true } : {}) };
}

const versus = (l) => (l.side === 'b' ? l.match.a : l.match.b);
const picked = (l) => (l.side === 'b' ? l.match.b : l.match.a);
const priceOf = (a) => `(${fmt(a)})`;
const lastOf = (name) => String(name ?? '').trim().split(/\s+/).at(-1) ?? '';
/** A leg in a ticket's one line: "T. Fritz ML" for a player's line, "Fritz/Rune Over 21.5 games" for one that is the match's. */
const legWords = (l) => (l.short.startsWith(picked(l)) ? shortName(picked(l)) + l.short.slice(picked(l).length) : `${lastOf(l.match.a)}/${lastOf(l.match.b)} ${l.short}`);
/** The template's head for a leg: "🎾 Jannik Sinner vs. Alex de Minaur | Indoor Hard | Mon 1:00 PM ET", the leaned player first. */
const headOf = (l, mark = '🎾') => `**${mark} ${md(picked(l))} vs. ${md(versus(l))}${l.brief?.surface ? ` | ${titled(l.brief.surface)}` : ''} | ${tipWords(l.match.commenceMs)}**`;
/** The Edge and Angle sentences (the Angle goes first when a long slate has room for one); a call kept from before them has its first reason. */
const sentences = (l, full) => (l.brief
  ? [`• **Edge:** ${mdLong(l.brief.edge)}`, ...(full && l.brief.angle ? [`• **Angle:** ${mdLong(l.brief.angle)}`] : [])]
  : l.why?.[0] ? [`• **Edge:** ${mdLong(l.why[0])}`] : []);

/** A straight, as the owner's template: the match, the lines, the edge, the angle, the play, and the match's parlay leg when it has one. */
function straightBlock(c, full) {
  const l = c.legs[0];
  return [
    headOf(l),
    ...(l.brief?.lines ? [`📊 **Lines:** ${md(l.brief.lines)}`] : []),
    ...sentences(l, full),
    `✅ **Play:** ${md(l.short)} ${priceOf(l.american)} · ${unitsOf(c.units)} · ${l.link ? `[${md(l.book)}](${l.link})` : md(l.book)}`,
    ...(c.alt ? [`🔒 **Parlay Leg:** ${md(c.alt.short)} ${priceOf(c.alt.american)}`] : []),
  ];
}

/** A parlay: each leg as its own match with its edge, then the play: the legs together at the one book. */
function parlayBlock(c, full) {
  // A favourites parlay says what it is before anything else: no edge was found on any leg of it.
  if (c.tag === FAV_TAG) return [
    `**🎲 Favourites parlay · no edge found**`,
    'The research agrees with each favourite, and the price already charges for it. A bigger price, not a better bet. Counted on its own tally.',
    ...(c.legs.some((l) => l.market !== 'ml') ? [`A favourite shorter than ${fmt(LEG_FLOOR)} is on the ticket to win 2-0 or on the game spread, never on the moneyline.`] : []),
    ...c.legs.map((l) => `• ${md(picked(l))}${l.market === 'set_spread' ? ' to win 2-0' : l.market === 'games_spread' ? ` ${fmt(l.point)} games` : ''} over ${md(versus(l))} ${priceOf(l.american)}${Number.isFinite(l.ml) ? ` · moneyline ${fmt(l.ml)}` : ''} · ${tipWords(l.match.commenceMs)}`),
    `✅ **Play:** Parlay · ${c.legs.map((l) => md(legWords(l))).join(' + ')} ${priceOf(c.american)} · ${unitsOf(c.units)} · ${md(c.book)}`,
  ];
  return [
    ...c.legs.flatMap((l) => [headOf(l), ...sentences(l, false).slice(0, full ? 1 : 0), `🔒 **Parlay Leg:** ${md(l.short)} ${priceOf(l.american)}`, '']),
    ...(c.safe ? [`Every leg is ${pct(SAFE_LEG_PROB)} or better by the read, so this one is taken under even money.`] : []),
    `✅ **Play:** Parlay · ${c.legs.map((l) => md(legWords(l))).join(' + ')} ${priceOf(c.american)} · ${unitsOf(c.units)} · ${md(c.book)}`,
  ];
}

/** The slate as one message: the content tags the members' role, the embed carries each call's narrative. */
export function pregameMessage(slate, { role = null } = {}) {
  const day = dayLabel(slate.date);
  // A morning catch-up is today's slate, and says so.
  const when = slate.sameDay ? 'Today' : 'Tomorrow';
  const favs = slate.calls.filter((c) => c.tag === FAV_TAG);
  const n = slate.calls.length - favs.length;
  const leanUnits = round2(slate.calls.filter((c) => c.tag !== FAV_TAG).reduce((u, c) => u + c.units, 0));
  const favWords = favs.length ? `${favs.length} favourites parlay${favs.length === 1 ? '' : 's'} (no edge found) · ${round2(favs.reduce((u, c) => u + c.units, 0))}u` : '';
  const head = `**${n ? `${n} lean${n === 1 ? '' : 's'} · ${leanUnits}u` : favWords}**${n && favs.length ? ` and ${favWords}` : ''} for ${slate.sameDay ? 'today' : 'tomorrow'}.${slate.added ? ' Added to the slate already posted.' : ''} Pre-game, not live. Results post to tennis-results.`;
  // Every line that fits: a slate too long for one message drops each call's Angle before it is cut short.
  const body = (full) => [head, '', ...slate.calls.flatMap((c) => [...(c.kind === 'parlay' ? parlayBlock(c, full) : straightBlock(c, full)), ''])].join('\n').trim();
  const description = ([true, false].map(body).find((d) => d.length <= 3900) ?? body(false)).slice(0, 4000);
  const payload = {
    content: slate.added ? `${role ? `<@&${role}> ` : ''}more of ${when.toLowerCase()}'s tennis leans are up` : role ? `<@&${role}> ${when.toLowerCase()}'s tennis leans are up` : `${when}'s tennis leans are up`,
    allowed_mentions: role ? mayPing(`&${role}`) : { parse: [] },
    embeds: [{
      color: PREGAME_COLOR, title: `🎾 ${when}'s tennis leans${slate.added ? ', added' : ''} · ${day}`, url: SITE, description,
      footer: { text: 'Pre-game, not live · perpetualpicks.com' },
    }],
  };
  return { payload, file: null, plain: payload };
}

/** Grades one call's legs against the completed matches; a parlay is lost by any leg, won when every counting leg won, void when none counts. */
export function gradeEntry(call, results, now = Date.now()) {
  const legs = call.legs.map((l) => {
    if (l.result) return l;
    const r = results.get(l.matchId);
    const asPlay = { market: l.market, side: l.side, point: l.point, sideWord: l.sideWord, a: l.match.a, b: l.match.b, units: 1, american: l.american };
    const wonBy = (side) => `${side === 'a' ? l.match.a : l.match.b} won`;
    // A leg below the tours that is not a moneyline (straight sets, a game spread) is graded from the score on file. Until one is, straight
    // sets is lost the moment the draw puts the other player through; a leg still without a score two days on is void.
    const fromScore = () => (r.sets?.length ? gradePlay(asPlay, { sets: r.sets, completed: true, statusName: r.ret ? 'retired' : 'STATUS_FINAL', note: r.ret ? 'ret.' : '', winner: r.winner })
      : l.market === 'set_spread' && l.point < 0 && r.winner && r.winner !== l.side ? { result: 'loss', actual: wonBy(r.winner) }
        : l.market === 'set_spread' && l.point > 0 && r.winner === l.side ? { result: 'win', actual: wonBy(r.winner) }
        : now - (l.match.commenceMs ?? now) > SCORE_WAIT_MS ? { result: 'void', actual: 'no score read' } : null);
    // A match below the tours has no score on the card: its winner is the board's (read from the draw), and a match the draw never settled is void.
    const g = !r ? null : r.lower ? (l.market && l.market !== 'ml' ? fromScore() : r.winner ? { result: r.winner === l.side ? 'win' : 'loss', actual: wonBy(r.winner) } : r.settled ? { result: 'void', actual: 'no result read' } : null)
      : gradePlay(asPlay, r);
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
export function resultMessage(call, date, { tally = null } = {}) {
  const [mark, word] = RESULT[call.result];
  const fav = call.tag === FAV_TAG;
  const kind = fav ? 'Favourites parlay (no edge found)' : 'Pre-game lean';
  // A favourites parlay's result carries the count of all of them so far: the record the owner asked to see.
  const count = fav && tally ? `Favourites parlays so far: ${tally.wins}-${tally.losses}${tally.voids ? `-${tally.voids}` : ''}, ${signedUnits(tally.units)}` : null;
  const first = call.legs[0];
  const head = call.kind === 'parlay' ? `Parlay · ${fmt(call.american)} at ${md(call.book)}` : `${md(first.match && !first.short.startsWith(picked(first)) ? legWords(first) : first.short)} · ${fmt(first.american)} at ${md(first.book)}`;
  const lines = call.legs.map((l) => `• ${l.result ? RESULT[l.result][0] : '⏳'} ${md(l.match && !l.short.startsWith(picked(l)) ? legWords(l) : l.short)}${l.actual ? ` — ${md(l.actual)}` : ''}`);
  const money = call.result === 'win' || call.result === 'loss' ? ` · **${signedUnits(call.net)}**` : '';
  return {
    payload: {
      allowed_mentions: { parse: [] },
      embeds: [{
        color: RESULT_COLOR[call.result], title: `${mark} ${word} · ${kind} · ${dayLabel(date)}`,
        description: [head, ...lines, '', `Stake ${unitsOf(call.units)}${money}`, ...(count ? [count] : [])].join('\n').slice(0, 4000),
        footer: { text: `${kind} · perpetualpicks.com` },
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
    const slate = pregameSlate(record?.leans ?? [], { tomorrow, matchesTomorrow, lower, after, sameDay, lowerLeans: deps.lowerLeans ?? LOWER_LEANS_STAKED });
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
  for (const m of Object.values(lowerLog?.matches ?? {})) if (m.result) results.set(lowerLegId(m.id), { lower: true, settled: true, winner: m.result === 'a' || m.result === 'b' ? m.result : null });
  const recs = [];
  for (const date of ledger.dates) { const rec = await readJson(env, PREGAME_SLATE_KEY(date)); if (rec?.calls) recs.push({ date, rec }); }
  // The legs below the tours that need a score (straight sets, a game spread), once their match has started: the score on file, where there is one.
  const scored = recs.flatMap(({ rec }) => rec.calls.flatMap((c) => c.legs)).filter((l) => !l.result && String(l.matchId).startsWith('lower:') && l.market && l.market !== 'ml' && l.match?.commenceMs < now);
  if (scored.length) {
    const asks = scored.map((l) => ({ id: l.matchId, tour: l.match.tour, a: l.match.a, b: l.match.b, start: l.match.commenceMs }));
    const scores = deps.scores !== undefined ? deps.scores : await lowerScores(env, asks).catch(() => new Map());
    for (const l of scored) results.set(l.matchId, { lower: true, ...(results.get(l.matchId) ?? {}), ...(scores.get(l.matchId) ?? {}) });
  }
  for (const { date, rec } of recs) {
    let touched = false;
    for (const call of rec.calls) {
      const before = JSON.stringify(call);
      const was = call.result;
      Object.assign(call, gradeEntry(call, results, now));
      if (!was && call.result) {
        out.graded++;
        // Each kind keeps its own count: the leans', and the favourites parlays' apart from them.
        const key = call.tag === FAV_TAG ? 'favourites' : 'leans';
        ledger.tally ??= {};
        const t = ledger.tally[key] ?? { wins: 0, losses: 0, voids: 0, units: 0, since: now };
        if (call.result === 'win') t.wins += 1; else if (call.result === 'loss') t.losses += 1; else t.voids += 1;
        t.units = round2(t.units + (call.net ?? 0));
        ledger.tally[key] = t; dirty = true;
      }
      if (JSON.stringify(call) !== before) touched = true;
      if (call.result && !call.resultPostedAt && cfg.updates) {
        const r = await deliver(fetcher, cfg.updates, resultMessage(call, date, { tally: ledger.tally?.favourites ?? null }));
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

/**
 * A manual post of today's slate, when one is asked for (PREGAME_ASK_KEY, written by the runner right after its read
 * of the board): the calls on today's matches still to start that are on no call already out, sent once and added to
 * the day's slate, so they are graded and counted like the rest. The ask is taken down before anything is sent, an
 * old ask is dropped, and two posts are never made inside ASK_GAP_MS of each other. Nothing is sent when nothing new
 * clears the rules; what happened is kept for the status (`lastAsk`).
 */
export async function runPregameAsk(env, now = Date.now(), { deps = {} } = {}) {
  const ask = deps.ask !== undefined ? deps.ask : await readJson(env, PREGAME_ASK_KEY);
  if (!ask) return { asked: false };
  await env.POTD_KV.delete(PREGAME_ASK_KEY).catch(() => {});
  const cfg = deps.config ?? pregameConfig(env);
  const fetcher = deps.fetch ?? fetch;
  const ledger = (await readJson(env, PREGAME_LEDGER_KEY)) ?? { posted: {}, dates: [] };
  ledger.posted ??= {}; ledger.dates ??= [];
  const done = async (what) => { ledger.lastAsk = { at: now, askedAt: ask.at ?? null, ...what }; await write(env, ledger); return { asked: true, ...what }; };
  // An ask already answered (a read of the store that had not caught up with its removal) or too old to act on.
  if (ledger.lastAsk?.askedAt === ask.at || now - (ledger.lastAsk?.at ?? 0) < ASK_GAP_MS) return { asked: true, posted: 0, reason: 'answered' };
  if (!(now - (ask.at ?? 0) < ASK_MAX_AGE_MS)) return done({ posted: 0, reason: 'stale' });
  if (!cfg.hook) return done({ posted: 0, reason: 'no channel' });
  const date = etParts(now).date;
  const after = now + CATCHUP_LEAD_MS;
  let record = deps.record !== undefined ? deps.record : await readJson(env, tennisPicksKey(date));
  if (deps.record === undefined && !(record?.leans ?? []).length) record = (await readJson(env, tennisPicksKey(etParts(now - 864e5).date))) ?? record;
  const card = deps.card !== undefined ? deps.card : await readJson(env, TENNIS_CARD_KEY);
  const matchesToday = (card?.slate ?? []).filter((m) => !m.qualifying && Number.isFinite(Date.parse(m.date)) && Date.parse(m.date) > after && etParts(Date.parse(m.date)).date === date).length;
  const lower = deps.lower !== undefined ? deps.lower : await getTennisLower(env, now).catch(() => null);
  const rec = await readJson(env, PREGAME_SLATE_KEY(date));
  const slate = pregameSlate(record?.leans ?? [], { tomorrow: date, matchesTomorrow: matchesToday, lower, after, sameDay: true, posted: rec?.calls ?? [], lowerLeans: deps.lowerLeans ?? LOWER_LEANS_STAKED });
  if (!slate.calls.length) return done({ date, posted: 0, reason: 'nothing new clears the rules' });
  // Marked before it is sent, as the night's post is: a run that dies mid-send does not send it twice.
  ledger.lastAsk = { at: now, askedAt: ask.at ?? null, date, posted: 0, reason: 'sending' };
  await write(env, ledger);
  const r = await deliver(fetcher, cfg.hook, pregameMessage(slate, { role: cfg.role }));
  if (!(r.ok && r.id)) { ledger.lastError = { at: now, what: 'manual post', status: r?.unknown ? 'no answer' : r?.status ?? null }; return done({ date, posted: 0, reason: 'not sent' }); }
  const calls = [...(rec?.calls ?? []), ...slate.calls.map((c) => ({ ...c, postedAt: now, messageId: String(r.id) }))];
  await env.POTD_KV.put(PREGAME_SLATE_KEY(date), JSON.stringify({ date, postedAt: rec?.postedAt ?? now, messageId: rec?.messageId ?? String(r.id), calls }), { expirationTtl: LEDGER_TTL }).catch(() => {});
  const was = ledger.posted[date];
  ledger.posted[date] = { ...(was ?? { state: 'open', at: now, messageId: String(r.id) }), calls: calls.length, units: round2(calls.reduce((u, c) => u + (c.units ?? 0), 0)), added: [...(was?.added ?? []), { at: now, messageId: String(r.id), calls: slate.calls.length }] };
  ledger.dates = [date, ...ledger.dates.filter((d) => d !== date)].sort().reverse().slice(0, 10);
  ledger.lastPostAt = now;
  return done({ date, posted: slate.calls.length, units: slate.units });
}

/**
 * The favourites parlays for the Tennis tab (2026-11-30, the owner: "I want them in the app too"): the ones the
 * channel was sent, as they were sent, each with how its legs have gone, and their own count. What is shown is what
 * was posted, so the site and the channel cannot differ. The slates still in play and the last few days' are kept
 * in view; nothing of the channel itself is said.
 */
export async function favouritesBoard(env, now = Date.now()) {
  const ledger = (await readJson(env, PREGAME_LEDGER_KEY)) ?? {};
  const from = etParts(now - 2 * 864e5).date;
  const parlays = [];
  for (const date of (ledger.dates ?? []).filter((d) => d >= from).slice(0, 4)) {
    const rec = await readJson(env, PREGAME_SLATE_KEY(date));
    for (const c of rec?.calls ?? []) {
      if (c.tag !== FAV_TAG) continue;
      // `how` is the way in when it is not the moneyline ("to win 2-0", "-4.5 games"), with the moneyline it was taken in place of.
      const legs = c.legs.map((l) => ({ name: l.side === 'b' ? l.match.b : l.match.a, opponent: l.side === 'b' ? l.match.a : l.match.b, event: l.match.event ?? null, start: l.match.commenceMs ?? null, american: l.american, ...(l.market === 'set_spread' ? { how: 'to win 2-0' } : l.market === 'games_spread' ? { how: `${l.point} games` } : {}), ...(Number.isFinite(l.ml) ? { ml: l.ml } : {}), result: l.result ?? null, actual: l.actual ?? null, link: linkOk(l.link) ? l.link : null }));
      const link = legs.every((l) => l.link) ? combinedSlipLink('fanduel', legs.map((l) => l.link)) : null;
      parlays.push({ date, postedAt: c.postedAt ?? rec.postedAt ?? null, american: c.american, units: c.units, book: c.book ?? 'FanDuel', result: c.result ?? null, net: c.net ?? null, link: c.result ? null : link, legs });
    }
  }
  return { parlays, tally: ledger.tally?.favourites ?? null };
}

export async function pregameStatus(env) {
  const cfg = pregameConfig(env);
  const ledger = (await readJson(env, PREGAME_LEDGER_KEY)) ?? {};
  const latest = ledger.dates?.[0] ?? null;
  const last = latest ? ledger.posted?.[latest] : null;
  return { channel: Boolean(cfg.hook), results: Boolean(cfg.updates), role: Boolean(cfg.role), latest, state: last?.state ?? null, calls: last?.calls ?? null, units: last?.units ?? null, lastPostAt: ledger.lastPostAt ?? null, lastError: ledger.lastError ?? null, tally: ledger.tally ?? null, lastAsk: ledger.lastAsk ?? null };
}
