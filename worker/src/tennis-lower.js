/**
 * Tennis below the tours: the Challenger and ITF matches (2026-11-27, the
 * owner, with a sportsbook's live list of Challenger and ITF matches:
 * "does the watcher look out for these challengers and other games? I'd
 * like all the matches to have a lean unless it's a truly unpredictable
 * match. Not all matches are good matches to bet on but I feel there is
 * money to be had here").
 *
 * The Tennis tab's card is ESPN's two tour scoreboards, and ESPN lists
 * nothing below the tours; the odds feed prices none of it either. The
 * one source that has these matches is FanDuel's public tennis page,
 * which the runner already reads (scripts/tennis-fanduel.mjs): every
 * singles match with its moneyline. So that page is the match list and
 * the price here.
 *
 * What a lean is here (2026-11-29, the owner: "the picks for tennis are
 * just looking at the favorites, based off of odds ... find the edge on
 * each match and post those leans ... filter out those pick'em matches").
 * A lean was the price with the week's ranking set against it: the book's
 * own favourite, nearly every time. Now every match is researched
 * (worker/src/tennis-research.js: both players' results, who they beat,
 * the surface, the week so far, the head to head, a rating from all of
 * it), and a match gets a lean only where that finds an edge the price
 * leaves room on, or a price the facts do not bear out (edgeCall, below).
 * A pick'em gets none; nor does a match the price has right, one the
 * research cannot read, one where the money has gone against the side,
 * or one the book's cut is too wide on. Each says which. A lean is never
 * a tracked play and never counts in the day's units.
 *
 * Whether the leans are any good is kept as a tally of their own. FanDuel
 * shows no results, but a knockout draw does: the player who is listed
 * again later in the same tournament went through. A final has no later
 * match, so it is never graded.
 *
 * Pure and shared: the runner keeps the log (KV tennis:lower), the worker
 * reads it for the Tennis tab.
 */
import { nameKey } from './tennis-card-parse.js';
import { fanduelSlipLink, fanduelSlipId } from './ufc-fanduel.js';
import { fanduelPlayers, fanduelFeedEvent, samePlayer } from './tennis-fanduel.js';
import { rankOf, getLowerRanks } from './tennis-lower-ranks.js';

export const TENNIS_LOWER_KEY = 'tennis:lower';
/** A match stays in the log this long after its start: long enough for the next round to be listed. */
export const LOWER_KEEP_MS = 8 * 864e5;
/** A started match with no later match for either player by now is left ungraded (a final, or a draw the page stopped listing). */
export const LOWER_GIVE_UP_MS = 4 * 864e5;
/** The most matches kept in the log. */
export const LOWER_MAX = 600;
/** A price shorter than the first is a parlay piece, not a bet alone; shorter than the second has no bet in it (the Tennis tab's own floors). */
export const LOWER_STRAIGHT_FLOOR = -250;
export const LOWER_SHORT = -700;
/**
 * A parlay leg is never a price shorter than this (2026-11-30, the owner, of a favourites parlay that would have
 * carried a -600 moneyline: "we need to look at the players spread or to win 2-0 sets at a better price or not at
 * all. Losing a -600 ML is diabolical"). A side whose moneyline is shorter is taken another way in (altLegOf, below)
 * or left off the ticket.
 */
export const LOWER_LEG_FLOOR = -250;
/** The leg taken in a short moneyline's place is itself odds-on: no longer than this, no shorter than the floor. */
export const LOWER_ALT_LONGEST = -110;
/** A match's other markets are read again by the runner this often, and are no price to post on once this old. */
export const LOWER_ALT_EVERY_MS = 20 * 60e3;
export const LOWER_ALT_MAX_AGE = 3 * 3600e3;
/** The most matches whose own page is read for those markets in one run of the runner, the soonest first. */
export const LOWER_ALT_READS = 12;
/** Where a manual post of the day's pre-game slate is asked for (the runner writes it, worker/src/discord-pregame.js answers it once). */
export const PREGAME_ASK_KEY = 'discord:pregame:ask';

/** The favourite's share fallen this far since the price was first seen: the money is against it, no lean. */
export const LOWER_DRIFT = 0.05;
/** The favourite's share up this far since the price was first seen is said on the card. */
export const LOWER_STEAM = 0.03;
/** A book's cut wider than this on the two prices is no market to bet into. */
export const LOWER_CUT_MAX = 0.12;

/** The tier of a competition by FanDuel's name for it; null for one this board does not read (the tours, the exhibitions, an outright). */
export function lowerTierOf(comp) {
  const n = String(comp ?? '');
  if (/\butr\b/i.test(n)) return null; // round-robin exhibitions: no draw to read a result from
  if (/challenger/i.test(n)) return 'challenger';
  if (/\bitf\b/i.test(n)) return 'itf';
  if (/\b125k?\b/i.test(n)) return '125';
  return null;
}
/** Which of the tab's two tour chips a competition sits under: the women's events with the WTA, the rest with the ATP. */
export const lowerTourOf = (comp) => { const n = String(comp ?? ''); return /\bitf\s+w\d|women|ladies|\bwta\b/i.test(n) || (/\b125k?\b/i.test(n) && !/challenger|\batp\b/i.test(n)) ? 'wta' : 'atp'; };
export const LOWER_TIER_LABEL = { challenger: 'Challenger', itf: 'ITF', 125: 'WTA 125' };

const decimalOf = (american) => (american > 0 ? 1 + american / 100 : 1 + 100 / -american);
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const pct = (x) => `${Math.round(x * 100)}%`;
const round3 = (x) => Math.round(x * 1000) / 1000;

/** The two players' shares from the two prices with the book's cut taken out: {a, b, cut}; null without both prices. */
export function lowerShares(ml) {
  if (!Number.isFinite(ml?.a) || !Number.isFinite(ml?.b) || !ml.a || !ml.b) return null;
  const ia = 1 / decimalOf(ml.a); const ib = 1 / decimalOf(ml.b);
  return { a: ia / (ia + ib), b: ib / (ia + ib), cut: ia + ib - 1 };
}

/**
 * The ranking's own share of a match, kept for what it started: a player's points count for this much against the
 * other's (the win share is each side's points to this power, over the two together). A rating in the research
 * starts from the same curve (worker/src/tennis-research.js ratingFromPoints).
 */
export const LOWER_RANK_POWER = 0.85;
/** Points added to both players before that: a handful of points apart says little, and a player with none is not nothing. */
export const LOWER_RANK_PRIOR = 10;
/**
 * The rule for a lean from the research (2026-11-29, the owner: "find the
 * edge on each match and post those leans. If there's no clear edge, it's
 * a 50/50 ... don't offer it as a lean. Filter out those pick'em matches
 * ... there might be a missed price, and that's what I want this to
 * find").
 *
 * The read of a match is the price's share moved toward the research's
 * (worker/src/tennis-research.js: the two players' ratings from their
 * results, on this surface) by `weight`, more where more matches are on
 * file. A side is a lean when the read gives it `edge` more than its
 * price asks and the research itself has that player clear of a coin flip
 * (`pickem`). A side the research has near even is a lean only as a
 * missed price: `edgeDog` of room. Past `apart` between the research and
 * the price there is no lean: a gap that wide is the price knowing what a
 * results table cannot (an injury, a player back from a long break).
 * The numbers are tested against the results on file and the prices the
 * source kept with them (tennis-research.js backtest).
 *
 * The missed price is off (`edgeDog: null`) since 2026-11-29. The first
 * test with weight behind it (1,855 matches, 22 October to 28 November)
 * had them losing however the rule was cut: 3 of 15 as the rule stood
 * (5.7 units down), 34 of 121 with the research weighted more (15.7
 * down), 28 of 177 with no limit on how far apart (36.8 down). The
 * edges in the same test went 19 of 35, 5.9 units up: too few to call,
 * and the right way round. A missed price by this research is the price
 * being right. The back-test still runs the rule with them
 * (`with missed prices`), so it can be seen if that changes with more
 * on file.
 */
export const LOWER_RULE = { weight: { full: 0.5, partial: 0.3 }, pickem: 0.57, edge: 0.03, edgeDog: null, dogFloor: 0.42, apart: 0.25 };

/**
 * The rule on one match: `pModel` is player A's share by the research,
 * `market` the two shares with the book's cut out, `implied` what each
 * price asks, `depth` 'full' or 'partial'. Returns {kind: 'lean', find:
 * 'edge'|'price', side, share, model, market, implied, edge} or {kind:
 * 'none', reason: 'unread'|'apart'|'pickem'|'priced', ...the research's
 * own side}.
 */
export function edgeCall({ pModel, market, implied, depth }, rule = LOWER_RULE) {
  const w = rule.weight[depth];
  if (!w || !Number.isFinite(pModel) || !market || !implied) return { kind: 'none', reason: 'unread' };
  const pA = market.a + w * (pModel - market.a);
  const view = (side) => { const of = (p) => (side === 'a' ? p : 1 - p); return { side, share: of(pA), model: of(pModel), market: of(market.a), implied: implied[side], edge: of(pA) - implied[side] }; };
  const a = view('a'); const b = view('b');
  const best = a.edge >= b.edge ? a : b;
  const fav = pModel >= 0.5 ? a : b;
  if (Math.abs(pModel - market.a) > rule.apart) return { kind: 'none', reason: 'apart', ...fav };
  if (best.model >= rule.pickem && best.edge >= rule.edge) return { kind: 'lean', find: 'edge', ...best };
  if (rule.edgeDog != null && best.model >= rule.dogFloor && best.model < rule.pickem && best.edge >= rule.edgeDog) return { kind: 'lean', find: 'price', ...best };
  return { kind: 'none', reason: fav.model < rule.pickem ? 'pickem' : 'priced', ...fav };
}

/**
 * A match's other ways in, from its own page at FanDuel (`e` is {name: "A v B", markets: the page's trimmed
 * markets}): {at, a: [...], b: [...]}, each side's options as {market: 'set_spread', point: -1.5} (to win 2-0:
 * the set betting's own 2-0, or the other player's "to win at least a set: no", whichever pays more),
 * {market: 'set_spread', point: 1.5} (to win at least a set) and {market: 'games_spread', point} (the game
 * spread, the side giving games), each with its price and the link that puts it on a slip. Null when the page
 * has none of them for either player.
 */
export function lowerAltOf(e, now = Date.now()) {
  const players = fanduelPlayers(e?.name); const feed = players ? fanduelFeedEvent(e) : null;
  if (!feed) return null;
  const sideOf = (name) => (samePlayer(name, players[0]) ? 'a' : samePlayer(name, players[1]) ? 'b' : null);
  const out = { at: now, a: [], b: [] };
  const add = (market, name, point, american, link) => {
    const side = sideOf(name);
    if (!side || !Number.isFinite(point) || !Number.isFinite(american) || !link) return;
    const had = out[side].find((o) => o.market === market && o.point === point);
    if (!had) out[side].push({ market, point, american, link });
    else if (american > had.american) Object.assign(had, { american, link });
  };
  for (const mk of feed.board.bookmakers[0].markets) if (mk.key === 'spreads') for (const o of mk.outcomes) if (o.point < 0) add('games_spread', o.name, o.point, o.price, o.link);
  for (const mk of feed.deep.bookmakers[0].markets) if (mk.key === 'alternate_set_spreads') for (const o of mk.outcomes) if (Math.abs(o.point) === 1.5) add('set_spread', o.name, o.point, o.price, o.link);
  for (const m of e.markets ?? []) {
    if (m.marketType !== 'SET_BETTING') continue;
    for (const r of m.runners ?? []) { const hit = /^(.*?)\s*\(?2\s*-\s*0\)?$/.exec(String(r.runnerName ?? '').trim()); if (hit) add('set_spread', hit[1], -1.5, r.american, fanduelSlipLink(fanduelSlipId(m), r.selectionId)); }
  }
  return out.a.length || out.b.length ? out : null;
}

/**
 * The leg taken in place of a side's short moneyline: of the match's other ways in, the ones priced between
 * LOWER_LEG_FLOOR and LOWER_ALT_LONGEST: straight sets where its price is in that band (one thing to follow, and
 * the set score settles it), else the game spread. {market, point, american, link}, or null when the page had
 * neither in the band (the heaviest favourites' pages carry only the moneyline and the set winners) or the read is old.
 */
export function altLegOf(m, side, now = Date.now()) {
  if (!m?.alt || !(now - (m.alt.at ?? 0) < LOWER_ALT_MAX_AGE)) return null;
  const fits = (m.alt[side] ?? []).filter((o) => o.point < 0 && Number.isFinite(o.american) && o.american >= LOWER_LEG_FLOOR && o.american <= LOWER_ALT_LONGEST);
  return fits.sort((x, y) => Number(y.market === 'set_spread') - Number(x.market === 'set_spread') || x.american - y.american)[0] ?? null;
}

/** A player's chance of a set from the chance of the match, in a best of three with every set alike: the share s with s²(3 − 2s) the match's. */
export function setShareOf(matchShare) {
  let lo = 0; let hi = 1;
  for (let i = 0; i < 40; i++) { const s = (lo + hi) / 2; if (s * s * (3 - 2 * s) < matchShare) lo = s; else hi = s; }
  return (lo + hi) / 2;
}
/** The least a lean's other way in is likely to land, by the read: the channel's own bar for a call. */
export const LOWER_WAY_PROB = 0.6;

/**
 * A lean's other ways in (2026-11-30, the owner: "don't forget there is a player to win a set ..."): the leaned
 * player to win at least a set, and to win 2-0, where the match's page prices them and the read still has
 * `rule.edge` of room at that price. The read is of the match; a set line's chance follows from it (setShareOf),
 * so each is the same lean taken another way, never a second opinion. [{market: 'set_spread', point, american,
 * link, prob, edge}], the likeliest first; empty without a fresh read of the page. No total is offered: with no
 * serve numbers on file at this level there is nothing to read one from.
 */
export function lowerWays(m, c, now = Date.now(), rule = LOWER_RULE) {
  if (c?.kind !== 'lean' || !m?.alt || !(now - (m.alt.at ?? 0) < LOWER_ALT_MAX_AGE)) return [];
  const s = setShareOf(c.share);
  const chance = (o) => (o.point > 0 ? 1 - (1 - s) ** 2 : s * s);
  return (m.alt[c.side] ?? []).filter((o) => o.market === 'set_spread' && Number.isFinite(o.american) && o.american >= LOWER_SHORT)
    .map((o) => { const prob = chance(o); return { market: o.market, point: o.point, american: o.american, link: o.link, prob: round3(prob), edge: round3(prob - 1 / decimalOf(o.american)) }; })
    .filter((o) => o.prob >= LOWER_WAY_PROB && o.edge >= rule.edge)
    .sort((x, y) => y.prob - x.prob);
}

/** Player A's share of a match on ranking points alone. */
export function rankShare(pointsA, pointsB) {
  const a = (Math.max(0, pointsA) + LOWER_RANK_PRIOR) ** LOWER_RANK_POWER; const b = (Math.max(0, pointsB) + LOWER_RANK_PRIOR) ** LOWER_RANK_POWER;
  return a / (a + b);
}

/** Where the research's reads of the board's matches are kept (worker/src/tennis-research.js writes them): {at, reads: {matchId: read}}. */
export const LOWER_READS_KEY = 'tennis:research:reads';

const rec = (r) => `${r[0]}-${r[1]}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : /(ch|s|x)$/.test(word) ? 'es' : 's'}`;
/**
 * The deep dive on a match as the card's lines: where it is played, each
 * player's form and record on the surface, who they beat and lost to, the
 * week so far, the head to head, what counts for or against a player on
 * the day, and the two ratings. Empty when the match has no read.
 */
export function researchWhy(m, read) {
  if (!read) return [];
  const { a, b } = read;
  const out = [];
  if (!a || !b) return read.missing?.length ? [`No results on file for ${read.missing.join(' or ')}: nothing to read this match from`] : [];
  const where = [read.event?.name, read.event?.country ? `(${read.event.country})` : null].filter(Boolean).join(' ');
  if (read.surface || where) out.push(`Where: ${[where || null, read.surface ? `${read.indoor ? 'indoor ' : ''}${read.surface}` : null].filter(Boolean).join(', ')}`);
  // The record on the surface is over every match on file (up to forty), so it can be more matches than the last ten: it says so when it is.
  const form = (p, name) => { const n = p.last10[0] + p.last10[1]; if (!n) return `${name} has no match on file`; const on = p.sv ? p.sv[0] + p.sv[1] : 0; const onIt = on ? `, ${rec(p.sv)} on ${read.surface}${on > n ? ` in the last ${on} there` : ''}` : ''; return `${name} ${rec(p.last10)} in the last ${n}${p.l5 ? ` (${p.l5.split('').join(' ')}, latest first)` : ''}${onIt}`; };
  out.push(`Form: ${form(a, m.a)}; ${form(b, m.b)}`);
  const opp = (x) => `${x.n}${x.rk ? ` (#${x.rk})` : ''}`;
  for (const [p, name] of [[a, m.a], [b, m.b]]) {
    if (!p.beat.length && !p.lost.length) continue;
    out.push(`${name}${p.rank ? ` (#${p.rank})` : ''}: ${p.beat.length ? `beat ${p.beat.map(opp).join(', ')} in the last six weeks` : 'no win in the last six weeks'}${p.lost.length ? `; last lost to ${p.lost.map(opp).join(' and ')}` : ''}`);
  }
  const week = (p, name) => (p.here ? `${name} ${plural(p.here.w, 'win')} here${p.here.w ? (p.here.dropped ? `, ${plural(p.here.dropped, 'set')} dropped` : ', no set dropped') : ''}` : p.off != null ? `${name} last played ${p.off === 0 ? 'today' : p.off === 1 ? 'yesterday' : `${p.off} days ago`}` : null);
  const weeks = [week(a, m.a), week(b, m.b)].filter(Boolean);
  if (weeks.length) out.push(`This week: ${weeks.join('; ')}`);
  if (read.h2h) out.push(`Head to head on file: ${m.a} ${read.h2h.a}, ${m.b} ${read.h2h.b}${read.h2h.last ? `. The last went to ${read.h2h.last.won === 'a' ? m.a : m.b}, ${read.h2h.last.sc}` : ''}`);
  const said = { home: (p, name) => `${name} is playing at home`, rust: (p, name) => `${name} has not played in ${p.off} days`, load: (p, name) => `${name} has played ${plural(p.week, 'match')} in the last week, three of them in three days`, retired: (p, name) => `${name} retired from the last match, ${p.off === 0 ? 'today' : `${plural(p.off, 'day')} ago`}` };
  for (const x of read.adjust ?? []) if (said[x.what]) out.push(`${said[x.what](x.side === 'a' ? a : b, x.side === 'a' ? m.a : m.b)} (${x.points > 0 ? 'for' : 'against'}: ${Math.abs(x.points)} rating points)`);
  // A step up in level: the event is above the lowest tier and the player has hardly played there.
  for (const [p, name] of [[a, m.a], [b, m.b]]) if ((read.event?.tier ?? 0) >= 1 && p.level != null && p.level <= 1 && p.last10[0] + p.last10[1] >= 6) out.push(`${name} has ${p.level ? 'one match' : 'no match'} at this level in the last twenty: a step up`);
  if (Number.isFinite(read.pModel)) {
    const trend = [[a, m.a], [b, m.b]].filter(([p]) => Math.abs(p.trend) >= 40).map(([p, name]) => `${name} ${p.trend > 0 ? 'up' : 'down'} ${Math.abs(p.trend)} in a month`).join(', ');
    const fav = read.pModel >= 0.5 ? m.a : m.b;
    out.push(`Ratings from results${read.surface ? ` (${read.surface})` : ''}: ${m.a} ${a.r}, ${m.b} ${b.r}${trend ? ` (${trend})` : ''}. By the research alone: ${fav} ${pct(Math.max(read.pModel, 1 - read.pModel))}`);
  } else if (read.missing?.length) out.push(`Too few recent matches on file for ${read.missing.join(' and ')} to rate this match`);
  return out;
}

/**
 * The call on one match: {kind: 'lean', find: 'edge'|'price', side, name,
 * opponent, american, share, model, market, implied, edge, how:
 * 'straight'|'parlay', basis: 'research', value: true, moved, ranks, why}
 * or {kind: 'none', reason, text, why}. `m` is a logged match: {tour, a,
 * b, ml: {a, b}, open: {a, b}}, the prices American. `ranks` is the
 * week's rankings, `read` the research's read of the match
 * (worker/src/tennis-research.js matchRead), or null.
 *
 * A lean is the rule's (edgeCall, above): the research finds a player
 * clear of a coin flip and the price leaves room, or the research has it
 * near even and the price does not. Everything else is no lean, and says
 * which it is: a pick'em on the facts, a price that already charges for
 * the edge, the research and the price too far apart, a match with too
 * little on file to read, the money gone against the side, a player who
 * retired from the last match, a book's cut too wide. A price alone is
 * never a lean: with nothing set against it, it is the book's own
 * favourite.
 */
export function lowerCall(m, ranks = null, read = null, rule = LOWER_RULE) {
  const list = ranks?.[m?.tour] ?? null;
  const ranked = { a: rankOf(list, m?.a), b: rankOf(list, m?.b) };
  const researched = Boolean(read && (read.depth === 'full' || read.depth === 'partial') && Number.isFinite(read.pModel));
  const basis = researched ? 'research' : 'price';
  const dive = researchWhy(m, read);
  const now = lowerShares(m?.ml);
  if (!now) {
    const fav = researched ? (read.pModel >= 0.5 ? 'a' : 'b') : null;
    return { kind: 'none', reason: 'unpriced', text: fav ? `No price up yet. The research has ${m[fav]} ${pct(Math.max(read.pModel, 1 - read.pModel))}` : 'No price up yet', basis, depth: read?.depth ?? null, ranks: ranked, why: dive };
  }
  const priceLine = `FanDuel: ${m.a} ${signed(m.ml.a)}, ${m.b} ${signed(m.ml.b)}. With the book's cut out that is ${m.a} ${pct(now.a)}, ${m.b} ${pct(now.b)}`;
  const open = lowerShares(m.open);
  const movedFor = (side) => (open ? round3(now[side] - open[side]) : null);
  if (!researched) {
    const side = now.a >= now.b ? 'a' : 'b'; const other = side === 'a' ? 'b' : 'a';
    const facts = { side, name: m[side], opponent: m[other], share: round3(now[side]), market: round3(now[side]), model: null, basis, depth: read?.depth ?? null, moved: movedFor(side), ranks: ranked };
    if (now.cut > LOWER_CUT_MAX) return { kind: 'none', reason: 'cut', text: `Poorly priced: the book keeps ${pct(now.cut)} on this match`, ...facts, why: [...dive, priceLine] };
    const text = read?.depth === 'thin' ? `Too little on file for ${read.missing?.length ? read.missing.join(' and ') : 'these players'} to find an edge` : 'Not researched yet: the results for this match are still being read';
    return { kind: 'none', reason: 'unread', text, ...facts, why: [...dive, priceLine, 'With nothing to set against it a price is only the book\'s own favourite: no lean'] };
  }
  const implied = { a: 1 / decimalOf(m.ml.a), b: 1 / decimalOf(m.ml.b) };
  const c = edgeCall({ pModel: read.pModel, market: { a: now.a, b: now.b }, implied, depth: read.depth }, rule);
  const side = c.side; const other = side === 'a' ? 'b' : 'a';
  const name = m[side]; const opponent = m[other]; const american = m.ml[side];
  const moved = movedFor(side);
  const facts = { side, name, opponent, share: round3(c.share), market: round3(c.market), model: round3(c.model), implied: round3(c.implied), edge: round3(c.edge), basis, depth: read.depth, moved, ranks: ranked };
  const weight = Math.round((rule.weight[read.depth] ?? 0) * 100);
  const room = Math.round(Math.abs(c.edge) * 100);
  const readLine = `The read (${weight}% research, ${100 - weight}% price${read.depth === 'partial' ? ': few matches on file, so the research counts for less' : ''}): ${name} ${pct(c.share)}. ${signed(american)} asks for ${pct(c.implied)}, ${c.edge >= 0 ? `${plural(room, 'point')} of room` : `${plural(room, 'point')} more than the read gives`}`;
  const none = (reason, text, extra = []) => ({ kind: 'none', reason, text, ...facts, why: [...dive, priceLine, readLine, ...extra] });
  if (now.cut > LOWER_CUT_MAX) return none('cut', `Poorly priced: the book keeps ${pct(now.cut)} on this match`);
  if (c.kind !== 'lean') {
    if (c.reason === 'apart') return none('apart', `The research and the price are far apart: ${name} ${pct(c.model)} by the research, ${pct(c.market)} by the price`, ['A gap this wide is usually the price knowing what results cannot show: an injury, a player back from a long break, a junior on the way up. No lean']);
    if (c.reason === 'pickem') return none('pickem', `A pick'em on the facts: ${name} ${pct(c.model)}, ${opponent} ${pct(1 - c.model)} by the research`, ['No clear edge either way, and no price missed by enough to take: no lean']);
    // The price asks for more than the read gives, or leaves a point or two: either way not enough to take.
    return c.edge < 0
      ? none('priced', `${name} has the edge on the facts (${pct(c.model)}), and the price already charges for it: no value at ${signed(american)}`)
      : none('priced', `${name} has the edge on the facts (${pct(c.model)}), and the price is about right: ${plural(room, 'point')} of room at ${signed(american)}, not enough to take`);
  }
  const dossier = read[side];
  if (dossier?.flags?.includes('retired')) return none('doubt', `${name} has the numbers but retired from the last match: no lean`);
  if (moved != null && moved <= -LOWER_DRIFT) return none('drift', `The money is against ${name}: ${signed(m.open[side])} when first seen, ${signed(american)} now`, ['A side whose price lengthens this far before the start is one to leave alone']);
  if (american < LOWER_SHORT) return none('short', `Priced as all but won at ${signed(american)}: no bet in it`);
  const how = american >= LOWER_STRAIGHT_FLOOR ? 'straight' : 'parlay';
  const lead = c.find === 'edge'
    ? `The edge: ${name} is ${pct(c.model)} on the facts, and the price has ${pct(c.market)}`
    : `A missed price: the book has ${name} at ${pct(c.market)}, and the facts make this near even (${name} ${pct(c.model)})`;
  const why = [lead, ...dive, priceLine, readLine];
  if (moved != null && moved >= LOWER_STEAM) why.push(`The price has shortened since it was first seen, ${signed(m.open[side])} to ${signed(american)}: the money agrees`);
  why.push(how === 'straight' ? `Playable alone at ${signed(american)} or better, half a unit at most: a lean, not a tracked play` : `Too short to take alone at ${signed(american)}: a parlay piece`);
  return { kind: 'lean', find: c.find, ...facts, american, how, value: true, why };
}

/**
 * The player the research has clear of a coin flip going into a match,
 * for the leans made while it is in play: {side, model, shareA, line}, or
 * null where there is none (no read, a pick'em on the facts, a player who
 * retired from the last match, the research and the price far apart).
 * `shareA` is player A's share by the read, for the live model's serve
 * numbers; `line` says it on a card.
 */
export function liveEdgeOf(m, read) {
  if (!read || !(read.depth === 'full' || read.depth === 'partial') || !Number.isFinite(read.pModel)) return null;
  const side = read.pModel >= 0.5 ? 'a' : 'b'; const model = Math.max(read.pModel, 1 - read.pModel);
  if (model < LOWER_RULE.pickem || read[side]?.flags?.includes('retired')) return null;
  const mk = lowerShares(m?.ml)?.a ?? null;
  if (mk != null && Math.abs(read.pModel - mk) > LOWER_RULE.apart) return null;
  const shareA = mk == null ? read.pModel : mk + LOWER_RULE.weight[read.depth] * (read.pModel - mk);
  return { side, model: round3(model), shareA: round3(shareA), line: `Before the match the research had ${m[side]} ${pct(model)}${mk != null ? `, the price ${pct(side === 'a' ? mk : 1 - mk)}` : ''}` };
}

const compKey = (m) => String(m.compId ?? m.comp ?? '');
const hasPlayer = (m, key) => nameKey(m.a) === key || nameKey(m.b) === key;

/**
 * The winner of a started match, read from the draw: 'a' or 'b' when
 * exactly one of its players is listed in a later match of the same
 * tournament, null otherwise (neither yet, or both: a match listed again).
 */
export function winnerFromDraw(m, all) {
  const ka = nameKey(m.a); const kb = nameKey(m.b);
  let a = false; let b = false;
  for (const n of all) {
    if (n.id === m.id || compKey(n) !== compKey(m) || !(n.start > m.start)) continue;
    const na = hasPlayer(n, ka); const nb = hasPlayer(n, kb);
    if (na && nb) continue;
    if (na) a = true;
    if (nb) b = true;
  }
  return a === b ? null : a ? 'a' : 'b';
}

const emptyTally = () => ({ straight: { wins: 0, losses: 0, units: 0 }, parlay: { wins: 0, losses: 0 }, short: { wins: 0, losses: 0 }, value: { wins: 0, losses: 0, units: 0 }, research: { wins: 0, losses: 0, units: 0 }, missed: { wins: 0, losses: 0, units: 0 }, since: null });

/**
 * The log with one read of the page folded in.
 *
 * `board` is the page's lower-tier singles: [{id, comp, compId, a, b,
 * start, inPlay, ml: {a, b, market, selA, selB}|null}]. A match not yet
 * started takes the price read and its call; one in play, or past its
 * start, keeps the last price it had before (that is the price a lean is
 * graded at). Then every started match without a result is read against
 * the draw, a graded lean goes on the tally, and old matches fall off.
 * `reads` is the research's reads by match id. Returns the new log: {at,
 * matches: {id: match}, tally}. The leans made from the research are
 * tallied on their own (`research`, and the missed prices among them
 * again under `missed`): the older tallies are the leans off the price.
 */
export function mergeLower(log, board, now = Date.now(), ranks = null, reads = null, rule = LOWER_RULE) {
  const matches = { ...(log?.matches ?? {}) };
  const tally = { ...emptyTally(), ...(log?.tally ?? {}) };
  for (const k of ['straight', 'parlay', 'short', 'value', 'research', 'missed']) tally[k] = { ...emptyTally()[k], ...tally[k] };
  for (const e of board ?? []) {
    if (!e?.id || !e.a || !e.b || !Number.isFinite(e.start)) continue;
    const tier = lowerTierOf(e.comp); if (!tier) continue;
    const prev = matches[e.id];
    if (prev?.result) continue;
    const started = e.inPlay === true || e.start <= now;
    const base = { id: String(e.id), comp: e.comp ?? null, compId: e.compId ?? null, tour: lowerTourOf(e.comp), tier, a: e.a, b: e.b, start: e.start, firstAt: prev?.firstAt ?? now, seenAt: now };
    // The match's other markets (the runner reads them after this merge) stay with it from one read of the page to the next.
    const alt = prev?.alt ? { alt: prev.alt } : {};
    if (started) { matches[e.id] = { ...base, ml: prev?.ml ?? null, open: prev?.open ?? null, call: prev?.call ?? null, ...alt, live: true }; continue; }
    const ml = e.ml && Number.isFinite(e.ml.a) && Number.isFinite(e.ml.b) ? e.ml : prev?.ml ?? null;
    const open = prev?.open ?? (ml ? { a: ml.a, b: ml.b } : null);
    const m = { ...base, ml, open, ...alt };
    const call = lowerCall(m, ranks, reads?.[e.id] ?? null, rule);
    m.call = call.kind === 'lean' ? { kind: 'lean', side: call.side, how: call.how, american: call.american, basis: call.basis, find: call.find ?? null, ...(call.value ? { value: true } : {}) } : { kind: 'none', reason: call.reason };
    matches[e.id] = m;
  }
  const all = Object.values(matches);
  for (const m of all) {
    if (m.result || !(m.start <= now)) continue;
    const winner = winnerFromDraw(m, all);
    if (!winner) { if (now - m.start > LOWER_GIVE_UP_MS) { m.result = 'unknown'; m.gradedAt = now; } continue; }
    m.result = winner; m.gradedAt = now;
    if (m.call?.kind !== 'lean') continue;
    const won = m.call.side === winner;
    m.call = { ...m.call, result: won ? 'win' : 'loss' };
    tally.since = tally.since ?? now;
    const count = (t) => { if (won) { t.wins += 1; t.units = Math.round((t.units + decimalOf(m.call.american) - 1) * 100) / 100; } else { t.losses += 1; t.units = Math.round((t.units - 1) * 100) / 100; } };
    // A lean from the research goes on the research's own tally, at a unit each whatever its price; a missed price among them again on its own.
    if (m.call.basis === 'research') { count(tally.research); if (m.call.find === 'price') count(tally.missed); continue; }
    // The older leans, off the price and the ranking: the ones the rankings gave room on counted apart.
    if (m.call.value) count(tally.value);
    if (m.call.how === 'straight') count(tally.straight); else { const t = m.call.how === 'short' ? tally.short : tally.parlay; if (won) t.wins += 1; else t.losses += 1; }
  }
  const kept = all.filter((m) => m.start > now - LOWER_KEEP_MS).sort((x, y) => y.start - x.start).slice(0, LOWER_MAX);
  return { at: now, matches: Object.fromEntries(kept.map((m) => [m.id, m])), tally };
}

/** A player's wins in this tournament so far, by the draw. */
const winsHere = (name, m, all) => { const k = nameKey(name); return all.filter((n) => n.id !== m.id && compKey(n) === compKey(m) && n.start < m.start && ((n.result === 'a' && nameKey(n.a) === k) || (n.result === 'b' && nameKey(n.b) === k))).length; };

/**
 * The Tennis tab's read of the log: the matches still to come, each with
 * its call, the soonest first; the leans' tally; and the leans graded in
 * the last few days. {at, matches, tally, recent}.
 */
export function lowerBoard(log, now = Date.now(), ranks = null, reads = null, rule = LOWER_RULE) {
  const all = Object.values(log?.matches ?? {});
  const matches = all.filter((m) => !m.live && !m.result && m.start > now).sort((x, y) => x.start - y.start || String(x.comp).localeCompare(String(y.comp)) || String(x.a).localeCompare(String(y.a))).map((m) => {
    const read = reads?.[m.id] ?? null;
    const call = lowerCall(m, ranks, read, rule);
    // The week so far is in the research's own lines; a match with no read still says it from the draw.
    const run = { a: winsHere(m.a, m, all), b: winsHere(m.b, m, all) };
    if (!read?.a && (run.a || run.b)) call.why.unshift(`Here this week: ${m.a} ${run.a} win${run.a === 1 ? '' : 's'}, ${m.b} ${run.b}`);
    const slip = (call.kind === 'lean' || call.reason === 'priced') && m.ml?.market && m.ml[call.side === 'a' ? 'selA' : 'selB'] != null ? fanduelSlipLink(m.ml.market, m.ml[call.side === 'a' ? 'selA' : 'selB']) : null;
    const link = call.kind === 'lean' ? slip : null;
    // A match the research agrees with the favourite on, and the price already charges for (no lean): the side's price and slip
    // link are kept beside the call, for the favourites parlays (worker/src/discord-pregame.js favouriteParlays).
    const fav = call.kind === 'none' && call.reason === 'priced' && Number.isFinite(m.ml?.[call.side]) ? { american: m.ml[call.side], link: slip } : null;
    // A side whose moneyline is shorter than a parlay leg may be: the way in a ticket takes instead (straight sets, the game spread), where the page has one.
    const alt = (call.kind === 'lean' || fav) && m.ml[call.side] < LOWER_LEG_FLOOR ? altLegOf(m, call.side, now) : null;
    // A lean's other ways in, where the page prices one the read still has room on: the player to win a set, or to win 2-0.
    const ways = lowerWays(m, call, now, rule);
    return { id: m.id, tour: m.tour, tier: m.tier, comp: m.comp, a: m.a, b: m.b, start: m.start, ml: m.ml ? { a: m.ml.a, b: m.ml.b } : null, open: m.open ?? null, pricedAt: m.seenAt ?? null, call: { ...call, link, ...(fav ? { fav } : {}), ...(alt ? { alt } : {}), ...(ways.length ? { ways } : {}) } };
  });
  const recent = all.filter((m) => m.call?.result).sort((x, y) => (y.gradedAt ?? 0) - (x.gradedAt ?? 0)).slice(0, 12).map((m) => ({ id: m.id, comp: m.comp, tour: m.tour, a: m.a, b: m.b, start: m.start, name: m[m.call.side], american: m.call.american, how: m.call.how, basis: m.call.basis ?? null, result: m.call.result }));
  return { at: log?.at ?? null, ranksAt: ranks?.at ?? null, researchAt: reads ? Math.max(0, ...Object.values(reads).map((r) => r?.at ?? 0)) || null : null, matches, tally: { ...emptyTally(), ...(log?.tally ?? {}) }, recent };
}

/** The Tennis tab's lower-tier board from KV; an empty one when the runner has not written it. */
export async function getTennisLower(env, now = Date.now()) {
  const raw = await env.POTD_KV.get(TENNIS_LOWER_KEY).catch(() => null);
  let log = null;
  try { log = raw ? JSON.parse(raw) : null; } catch { log = null; }
  const reads = await env.POTD_KV.get(LOWER_READS_KEY).then((v) => (v ? JSON.parse(v).reads ?? null : null)).catch(() => null);
  return lowerBoard(log, now, await getLowerRanks(env).catch(() => null), reads);
}
