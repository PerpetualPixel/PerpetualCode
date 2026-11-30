import test from 'node:test';
import assert from 'node:assert/strict';
import { lowerTierOf, lowerTourOf, lowerShares, lowerCall, researchWhy, liveEdgeOf, rankShare, winnerFromDraw, mergeLower, lowerBoard, LOWER_RULE, LOWER_GIVE_UP_MS, LOWER_KEEP_MS } from '../worker/src/tennis-lower.js';
/** The rule with the missed price on: off in use since the first back-test (2026-11-29), kept for when the numbers say otherwise. */
const WITH_MISSED = { ...LOWER_RULE, edgeDog: 0.06 };

const H = 3600e3;
const NOW = Date.parse('2026-11-27T06:00:00Z');
/** One player's side of a read (worker/src/tennis-research.js dossier). */
const P = (name, over = {}) => ({ id: 1, name, c: 'ESP', rank: null, r: 1400, base: 1400, trend: 0, n: 12, last10: [7, 3], l5: 'WWLWW', month: [5, 2], sv: [6, 2], beat: [{ n: 'Good Win', rk: 250, day: '2026-11-20', sc: '6-3 6-4' }], lost: [{ n: 'Bad Loss', rk: null, day: '2026-11-10', sc: '6-4 6-4' }], here: { w: 2, n: 2, dropped: 0 }, week: 2, off: 1, level: 8, home: false, flags: [], ...over });
/** A match's read: player A's share by the research, on full depth unless said. */
const rd = (a, b, pModel, over = {}) => ({ v: 1, at: NOW, depth: 'full', surface: 'clay', indoor: false, event: { name: 'M15 Monastir', country: 'TUN', tier: 0 }, a: P(a, over.pa), b: P(b, { rank: 410, r: 1290, last10: [4, 6], l5: 'LWLLW', sv: [2, 5], here: null, off: 3, ...over.pb }), h2h: null, adjust: [], pModel, ...over });
const mm = (a, b, ml, open = null) => ({ tour: 'atp', a, b, ml: ml ? { a: ml[0], b: ml[1] } : null, open: open ? { a: open[0], b: open[1] } : null });
const ev = (id, comp, a, b, startH, ml, extra = {}) => ({ id, comp, compId: comp, a, b, start: NOW + startH * H, inPlay: false, ml: ml ? { a: ml[0], b: ml[1], market: `m${id}`, selA: `${id}a`, selB: `${id}b` } : null, ...extra });

test('a competition is read by its name: Challenger, ITF and the 125s, never a tour event or an exhibition', () => {
  assert.equal(lowerTierOf('Monastir Challenger 2026'), 'challenger');
  assert.equal(lowerTierOf('ITF W15 Antalya TUR'), 'itf');
  assert.equal(lowerTierOf('WTA Buenos Aires 125K'), '125');
  assert.equal(lowerTierOf('UTR Men Newport Beach USA'), null);
  assert.equal(lowerTierOf("Men's Australian Open 2027"), null);
  assert.equal(lowerTierOf('ATP Finals'), null);
  assert.equal(lowerTourOf('ITF W35 Heraklion GRE'), 'wta');
  assert.equal(lowerTourOf('ITF M15 Monastir TUN'), 'atp');
  assert.equal(lowerTourOf('Hersonissos Challenger 2026'), 'atp');
  assert.equal(lowerTourOf('WTA Buenos Aires 125K'), 'wta');
});

test('the shares are the two prices with the cut out', () => {
  const s = lowerShares({ a: -200, b: 150 });
  assert.ok(Math.abs(s.a + s.b - 1) < 1e-9);
  assert.ok(Math.abs(s.a - 0.625) < 0.001);
  assert.ok(Math.abs(s.cut - (2 / 3 + 0.4 - 1)) < 1e-9);
  assert.equal(lowerShares({ a: -200 }), null);
  assert.equal(lowerShares(null), null);
});

test('the winner is the player listed again later in the same tournament', () => {
  const m = { id: '1', compId: 'c', a: 'A One', b: 'B Two', start: 100 };
  assert.equal(winnerFromDraw(m, [m, { id: '2', compId: 'c', a: 'C Three', b: 'B Two', start: 200 }]), 'b');
  assert.equal(winnerFromDraw(m, [m, { id: '2', compId: 'c', a: 'A One', b: 'C Three', start: 200 }]), 'a');
  // Another tournament, an earlier match, and the same two listed again say nothing.
  assert.equal(winnerFromDraw(m, [m, { id: '2', compId: 'other', a: 'A One', b: 'C Three', start: 200 }]), null);
  assert.equal(winnerFromDraw(m, [m, { id: '2', compId: 'c', a: 'A One', b: 'C Three', start: 50 }]), null);
  assert.equal(winnerFromDraw(m, [m, { id: '2', compId: 'c', a: 'A One', b: 'B Two', start: 200 }]), null);
  // Both listed later (a lucky loser): not decided.
  assert.equal(winnerFromDraw(m, [m, { id: '2', compId: 'c', a: 'A One', b: 'C Three', start: 200 }, { id: '3', compId: 'c', a: 'B Two', b: 'D Four', start: 200 }]), null);
});

test('a price that moves before the start keeps the first one seen as the open', () => {
  let log = mergeLower(null, [ev('1', 'Monastir Challenger 2026', 'A One', 'B Two', 5, [-160, 125])], NOW);
  log = mergeLower(log, [ev('1', 'Monastir Challenger 2026', 'A One', 'B Two', 5, [-230, 175])], NOW + H);
  assert.deepEqual(log.matches['1'].open, { a: -160, b: 125 });
  assert.equal(log.matches['1'].ml.a, -230);
  assert.ok(lowerBoard(log, NOW + H).matches[0].call.moved > 0.03);
});

test('a match with no later round is given up on, and old matches fall off the log', () => {
  let log = mergeLower(null, [ev('1', 'Monastir Challenger 2026', 'A One', 'B Two', 1, [-150, 120])], NOW, null, { 1: rd('A One', 'B Two', 0.75) });
  assert.equal(log.matches['1'].call.kind, 'lean');
  log = mergeLower(log, [], NOW + H + LOWER_GIVE_UP_MS + H);
  assert.equal(log.matches['1'].result, 'unknown');
  assert.equal(log.tally.research.wins + log.tally.research.losses, 0);
  log = mergeLower(log, [], NOW + H + LOWER_KEEP_MS + H);
  assert.deepEqual(log.matches, {});
});


// --- the rule: a lean only where the research finds an edge or a missed price ---

test('a price alone is never a lean: with nothing set against it, it is the book\'s own favourite', () => {
  const c = lowerCall(mm('Kimmer Coppejans', 'Dali Blanch', [-190, 145]));
  assert.deepEqual([c.kind, c.reason, c.basis, c.side], ['none', 'unread', 'price', 'a']);
  assert.match(c.text, /Not researched yet/);
  assert.ok(c.share > 0.6 && c.share < 0.65 && c.model === null);
  assert.ok(c.why.some((w) => /only the book's own favourite: no lean/.test(w)));
  // Too little on file for one of the two: said by name.
  const thin = lowerCall(mm('A One', 'B Two', [-190, 145]), null, rd('A One', 'B Two', null, { depth: 'thin', missing: ['B Two'] }));
  assert.deepEqual([thin.kind, thin.reason], ['none', 'unread']);
  assert.match(thin.text, /Too little on file for B Two to find an edge/);
  // A player the results do not have at all.
  const none = lowerCall(mm('A One', 'B Two', [-190, 145]), null, { v: 1, at: NOW, depth: 'thin', missing: ['A One'], a: null, b: null, pModel: null });
  assert.equal(none.reason, 'unread');
  assert.ok(none.why.some((w) => /No results on file for A One/.test(w)));
});

test('an edge: the research has a player clear, the price leaves room, and the card carries the deep dive', () => {
  // The price has A One 57%; the research 75%. The read is half way, 66%; -150 asks 60%.
  const c = lowerCall(mm('A One', 'B Two', [-150, 120]), null, rd('A One', 'B Two', 0.75));
  assert.deepEqual([c.kind, c.find, c.side, c.name, c.opponent, c.how, c.american, c.basis, c.value, c.depth], ['lean', 'edge', 'a', 'A One', 'B Two', 'straight', -150, 'research', true, 'full']);
  assert.ok(Math.abs(c.share - (c.market + 0.75) / 2) < 0.002 && c.model === 0.75);
  assert.ok(c.edge > 0.05 && c.edge < 0.07);
  const has = (re) => c.why.some((w) => re.test(w));
  assert.match(c.why[0], /^The edge: A One is 75% on the facts, and the price has 57%/);
  assert.ok(has(/^Where: M15 Monastir \(TUN\), clay$/));
  assert.ok(has(/^Form: A One 7-3 in the last 10 \(W W L W W, latest first\), 6-2 on clay; B Two 4-6 in the last 10 \(L W L L W, latest first\), 2-5 on clay$/));
  assert.ok(has(/^A One: beat Good Win \(#250\) in the last six weeks; last lost to Bad Loss$/));
  assert.ok(has(/^B Two \(#410\): /));
  assert.ok(has(/^This week: A One 2 wins here, no set dropped; B Two last played 3 days ago$/));
  assert.ok(has(/^Ratings from results \(clay\): A One 1400, B Two 1290\. By the research alone: A One 75%$/));
  assert.ok(has(/^FanDuel: A One -150, B Two \+120\./));
  assert.ok(has(/^The read \(50% research, 50% price\): A One 66%\. -150 asks for 60%, 6 points of room$/));
  assert.ok(has(/Playable alone at -150 or better, half a unit at most/));
  // The research clear on the price's underdog: the lean is the underdog.
  const flip = lowerCall(mm('A One', 'B Two', [115, -145]), null, rd('A One', 'B Two', 0.64));
  assert.deepEqual([flip.kind, flip.find, flip.side, flip.american], ['lean', 'edge', 'a', 115]);
  // A partial read counts the research for less, and says so.
  const partial = lowerCall(mm('A One', 'B Two', [-150, 120]), null, rd('A One', 'B Two', 0.8, { depth: 'partial' }));
  assert.equal(partial.kind, 'lean');
  assert.ok(partial.why.some((w) => /30% research, 70% price: few matches on file/.test(w)));
});

test('a pick\'em gets no lean, nor does a price that already charges for the edge', () => {
  const even = lowerCall(mm('A One', 'B Two', [-125, -105]), null, rd('A One', 'B Two', 0.53));
  assert.deepEqual([even.kind, even.reason], ['none', 'pickem']);
  assert.match(even.text, /^A pick'em on the facts: A One 53%, B Two 47% by the research$/);
  assert.ok(even.why.some((w) => /^Form: /.test(w)), 'the deep dive is on the card all the same');
  // The price has a clear favourite and the research has it near even, not by enough to take the other side.
  assert.equal(lowerCall(mm('A One', 'B Two', [-170, 135]), null, rd('A One', 'B Two', 0.55)).reason, 'pickem');
  const priced = lowerCall(mm('A One', 'B Two', [-230, 175]), null, rd('A One', 'B Two', 0.68));
  assert.deepEqual([priced.kind, priced.reason, priced.side], ['none', 'priced', 'a']);
  assert.match(priced.text, /^A One has the edge on the facts \(68%\), and the price already charges for it: no value at -230$/);
  // A point or two of room is said as what it is: about right, not enough to take.
  const near = lowerCall(mm('A One', 'B Two', [-150, 120]), null, rd('A One', 'B Two', 0.66));
  assert.deepEqual([near.kind, near.reason], ['none', 'priced']);
  assert.match(near.text, /^A One has the edge on the facts \(66%\), and the price is about right: 1 point of room at -150, not enough to take$/);
  // The surface's record is over every match on file: when that is more than the last ten, the card says how many.
  assert.ok(lowerCall(mm('A One', 'B Two', [-150, 120]), null, rd('A One', 'B Two', 0.66, { pa: { sv: [10, 3] } })).why.some((w) => /A One 7-3 in the last 10 \(W W L W W, latest first\), 10-3 on clay in the last 13 there/.test(w)));
  assert.ok(priced.why.some((w) => /more than the read gives/.test(w)));
});

test('a missed price: the book has a clear favourite, the facts make it near even, and the lean is the other player at the long price', () => {
  // Off in use: the first back-test had these losing, so the same match is a pick'em on the facts.
  assert.deepEqual([LOWER_RULE.edgeDog, lowerCall(mm('A One', 'B Two', [240, -320]), null, rd('A One', 'B Two', 0.5)).reason], [null, 'pickem']);
  const c = lowerCall(mm('A One', 'B Two', [240, -320]), null, rd('A One', 'B Two', 0.5), WITH_MISSED);
  assert.deepEqual([c.kind, c.find, c.side, c.american, c.how], ['lean', 'price', 'a', 240, 'straight']);
  assert.match(c.why[0], /^A missed price: the book has A One at 28%, and the facts make this near even \(A One 50%\)$/);
  assert.ok(c.edge >= 0.06);
});

test('no lean where the research and the price are far apart, the money has gone against the side, the player retired last time out, or the cut is too wide', () => {
  const apart = lowerCall(mm('A One', 'B Two', [-110, -110]), null, rd('A One', 'B Two', 0.85));
  assert.deepEqual([apart.kind, apart.reason], ['none', 'apart']);
  assert.match(apart.text, /A One 85% by the research, 50% by the price/);
  const drift = lowerCall(mm('A One', 'B Two', [-150, 120], [-230, 180]), null, rd('A One', 'B Two', 0.78));
  assert.deepEqual([drift.kind, drift.reason], ['none', 'drift']);
  const steam = lowerCall(mm('A One', 'B Two', [-150, 120], [-115, -105]), null, rd('A One', 'B Two', 0.75));
  assert.equal(steam.kind, 'lean');
  assert.ok(steam.why.some((w) => /the money agrees/.test(w)));
  const doubt = lowerCall(mm('A One', 'B Two', [-150, 120]), null, rd('A One', 'B Two', 0.75, { pa: { flags: ['retired'], off: 2 }, adjust: [{ side: 'a', points: -40, what: 'retired' }] }));
  assert.deepEqual([doubt.kind, doubt.reason], ['none', 'doubt']);
  assert.ok(doubt.why.some((w) => /^A One retired from the last match, 2 days ago \(against: 40 rating points\)$/.test(w)));
  assert.equal(lowerCall(mm('A One', 'B Two', [-300, 140]), null, rd('A One', 'B Two', 0.9)).reason, 'cut');
  assert.equal(lowerCall(mm('A One', 'B Two', [-300, 140])).reason, 'cut');
  // No price yet: the research's own favourite is named.
  const unpriced = lowerCall(mm('A One', 'B Two', null), null, rd('A One', 'B Two', 0.72));
  assert.equal(unpriced.reason, 'unpriced');
  assert.match(unpriced.text, /^No price up yet\. The research has A One 72%$/);
  assert.equal(lowerCall(mm('A One', 'B Two', null)).text, 'No price up yet');
});

test('a short price with room is a parlay piece', () => {
  const c = lowerCall(mm('A One', 'B Two', [-400, 280]), null, rd('A One', 'B Two', 0.93));
  assert.deepEqual([c.kind, c.how], ['lean', 'parlay']);
  assert.ok(c.why.some((w) => /Too short to take alone at -400: a parlay piece/.test(w)));
});

test('the card says what counts for or against a player on the day, the head to head and a step up in level', () => {
  const read = rd('A One', 'B Two', 0.7, {
    indoor: true, surface: 'hard', event: { name: 'Playford Challenger', country: 'AUS', tier: 1 },
    pa: { home: true, level: 0, trend: 62 }, pb: { flags: ['rust', 'load'], off: 41, week: 4, trend: -10 },
    h2h: { a: 2, b: 0, last: { day: '2026-10-02', won: 'a', sc: '6-3 6-4', surface: 'hard' } },
    adjust: [{ side: 'a', points: 20, what: 'home' }, { side: 'b', points: -30, what: 'rust' }, { side: 'b', points: -15, what: 'load' }, { side: 'a', points: 30, what: 'h2h' }],
  });
  const why = researchWhy({ a: 'A One', b: 'B Two' }, read);
  const has = (re) => why.some((w) => re.test(w));
  assert.ok(has(/^Where: Playford Challenger \(AUS\), indoor hard$/));
  assert.ok(has(/^Head to head on file: A One 2, B Two 0\. The last went to A One, 6-3 6-4$/));
  assert.ok(has(/^A One is playing at home \(for: 20 rating points\)$/));
  assert.ok(has(/^B Two has not played in 41 days \(against: 30 rating points\)$/));
  assert.ok(has(/^B Two has played 4 matches in the last week, three of them in three days \(against: 15 rating points\)$/));
  assert.ok(has(/^A One has no match at this level in the last twenty: a step up$/));
  assert.ok(has(/\(A One up 62 in a month\)/));
  assert.deepEqual(researchWhy({ a: 'A One', b: 'B Two' }, null), []);
});

test('the ranking\'s share is the points set against each other, a handful of points saying little', () => {
  assert.equal(rankShare(100, 100), 0.5);
  assert.ok(rankShare(280, 120) > 0.64 && rankShare(280, 120) < 0.7);
  assert.ok(rankShare(12, 3) < 0.63);
  assert.ok(Math.abs(rankShare(280, 120) + rankShare(120, 280) - 1) < 1e-9);
});

test('a read of the page is folded into the log with the research, and the board lists what is still to come', () => {
  const reads = { 1: rd('Kimmer Coppejans', 'Dali Blanch', 0.76), 2: rd('Selina Dal', 'Seo Choi', 0.52) };
  const log = mergeLower(null, [
    ev('1', 'Monastir Challenger 2026', 'Kimmer Coppejans', 'Dali Blanch', 4, [-150, 120]),
    ev('2', 'ITF W15 Antalya TUR', 'Selina Dal', 'Seo Choi', 3, [-115, -115]),
    ev('3', 'UTR Men Newport Beach USA', 'X Ray', 'Y Zed', 3, [-200, 150]),
    ev('4', 'ITF M15 Monastir TUN', 'Kael Shah', 'Kris van Wyk', 5, null),
    ev('5', 'ITF M15 Monastir TUN', 'No Read', 'At All', 6, [-190, 145]),
  ], NOW, null, reads);
  assert.deepEqual(Object.keys(log.matches).sort(), ['1', '2', '4', '5']);
  assert.deepEqual(log.matches['1'].call, { kind: 'lean', side: 'a', how: 'straight', american: -150, basis: 'research', find: 'edge', value: true });
  assert.deepEqual(log.matches['2'].call, { kind: 'none', reason: 'pickem' });
  assert.deepEqual(log.matches['5'].call, { kind: 'none', reason: 'unread' });
  assert.equal(log.matches['1'].tour, 'atp');
  assert.equal(log.matches['2'].tour, 'wta');
  const board = lowerBoard(log, NOW, null, reads);
  assert.deepEqual(board.matches.map((m) => m.id), ['2', '1', '4', '5']);
  assert.equal(board.matches[1].call.kind, 'lean');
  assert.match(board.matches[1].call.link, /marketId=m1&selectionId=1a/);
  assert.equal(board.matches[0].call.link, null);
  assert.equal(board.matches[2].call.reason, 'unpriced');
  assert.equal(board.researchAt, NOW);
  // With no reads at all nothing is a lean.
  assert.equal(lowerBoard(log, NOW).matches.filter((m) => m.call.kind === 'lean').length, 0);
});

test('a started match keeps its last price and its call from before the start, and leaves the board', () => {
  const reads = { 1: rd('A One', 'B Two', 0.75) };
  let log = mergeLower(null, [ev('1', 'Monastir Challenger 2026', 'A One', 'B Two', 1, [-150, 120])], NOW, null, reads);
  // In play an hour on, the page's price is the live one: the pre-match price stands.
  log = mergeLower(log, [ev('1', 'Monastir Challenger 2026', 'A One', 'B Two', 1, [450, -700], { inPlay: true })], NOW + 1.2 * H, null, reads);
  assert.equal(log.matches['1'].ml.a, -150);
  assert.equal(log.matches['1'].call.american, -150);
  assert.equal(log.matches['1'].live, true);
  assert.equal(lowerBoard(log, NOW + 1.2 * H, null, reads).matches.length, 0);
});

test('a lean from the research is graded from the draw and goes on the research\'s own tally, a missed price on its own again', () => {
  const reads = { 1: rd('A One', 'B Two', 0.75), 2: rd('C Three', 'D Four', 0.5), 3: rd('E Five', 'F Six', 0.52) };
  let log = mergeLower({ tally: { straight: { wins: 9, losses: 4, units: 1.2 }, value: { wins: 3, losses: 1, units: 0.9 } } }, [
    ev('1', 'Monastir Challenger 2026', 'A One', 'B Two', 1, [-150, 120]),
    ev('2', 'Monastir Challenger 2026', 'C Three', 'D Four', 1, [240, -320]),
    ev('3', 'Monastir Challenger 2026', 'E Five', 'F Six', 1, [-115, -115]),
  ], NOW, null, reads, WITH_MISSED);
  assert.deepEqual([log.matches['2'].call.find, log.matches['2'].call.side], ['price', 'a']);
  // The next day: A plays D, and E plays on.
  const next = [ev('5', 'Monastir Challenger 2026', 'A One', 'D Four', 26, [-190, 145]), ev('6', 'Monastir Challenger 2026', 'G Seven', 'E Five', 26, [-150, 115])];
  log = mergeLower(log, next, NOW + 6 * H, null, reads, WITH_MISSED);
  assert.deepEqual([log.matches['1'].result, log.matches['1'].call.result], ['a', 'win']);
  assert.deepEqual([log.matches['2'].result, log.matches['2'].call.result], ['b', 'loss']);
  assert.deepEqual([log.matches['3'].result, log.matches['3'].call.result], ['a', undefined]);
  assert.deepEqual(log.tally.research, { wins: 1, losses: 1, units: -0.33 });
  assert.deepEqual(log.tally.missed, { wins: 0, losses: 1, units: -1 });
  // The older tallies are the leans off the price: left as they were.
  assert.deepEqual(log.tally.straight, { wins: 9, losses: 4, units: 1.2 });
  assert.deepEqual(log.tally.value, { wins: 3, losses: 1, units: 0.9 });
  // Read again: nothing is counted twice.
  log = mergeLower(log, next, NOW + 7 * H, null, reads, WITH_MISSED);
  assert.deepEqual(log.tally.research, { wins: 1, losses: 1, units: -0.33 });
  const board = lowerBoard(log, NOW + 7 * H, null, reads);
  assert.deepEqual(board.recent.map((r) => [r.name, r.result, r.basis]).sort(), [['A One', 'win', 'research'], ['C Three', 'loss', 'research']]);
  // A match with no read still says the week so far from the draw.
  assert.ok(board.matches.find((m) => m.id === '5').call.why.some((w) => /Here this week: A One 1 win, D Four 1/.test(w)));
});

test('in play, the research names the one player a lean may be made on, or none', () => {
  const m = mm('A One', 'B Two', [-150, 120]);
  const e = liveEdgeOf(m, rd('A One', 'B Two', 0.75));
  assert.deepEqual([e.side, e.model], ['a', 0.75]);
  assert.ok(Math.abs(e.shareA - 0.66) < 0.005);
  assert.match(e.line, /^Before the match the research had A One 75%, the price 57%$/);
  assert.equal(liveEdgeOf(m, rd('A One', 'B Two', 0.35)).side, 'b');
  assert.equal(liveEdgeOf(m, rd('A One', 'B Two', 0.54)), null, 'a pick\'em on the facts');
  assert.equal(liveEdgeOf(m, null), null);
  assert.equal(liveEdgeOf(m, rd('A One', 'B Two', null, { depth: 'thin' })), null);
  assert.equal(liveEdgeOf(m, rd('A One', 'B Two', 0.75, { pa: { flags: ['retired'] } })), null);
  assert.equal(liveEdgeOf(mm('A One', 'B Two', [-110, -110]), rd('A One', 'B Two', 0.85)), null, 'far from the price');
  // No price was up: the research's share is the read.
  assert.equal(liveEdgeOf(mm('A One', 'B Two', null), rd('A One', 'B Two', 0.7)).shareA, 0.7);
});

test('a short favourite\'s other ways in are read from the match\'s own page: straight sets and the game spread, each side its own', async () => {
  const { lowerAltOf, altLegOf, LOWER_LEG_FLOOR, LOWER_ALT_MAX_AGE } = await import('../worker/src/tennis-lower.js');
  const run = (id, name, american, handicap = 0) => ({ selectionId: id, runnerName: name, american, handicap });
  // The page as it came on 2026-11-30 for a -550 favourite.
  const page = { name: 'Yanaki Milev v Aaron Funk', markets: [
    { marketId: '1', slipId: 'e1', marketType: 'MATCH_BETTING', marketName: 'Moneyline', runners: [run(11, 'Yanaki Milev', -550), run(12, 'Aaron Funk', 350)] },
    { marketId: '2', slipId: 'e2', marketType: 'PLAYER_B_TO_WIN_AT_LEAST_1_SET', marketName: 'Aaron Funk To Win At Least 1 Set', runners: [run(21, 'Aaron Funk Yes', 118), run(22, 'Aaron Funk No', -158)] },
    { marketId: '3', slipId: 'e3', marketType: 'SET_BETTING', marketName: 'Set Betting', runners: [run(31, 'Yanaki Milev 2-0', -170), run(32, 'Yanaki Milev 2-1', 300), run(33, 'Aaron Funk 2-0', 700), run(34, 'Aaron Funk 2-1', 700)] },
    { marketId: '4', slipId: 'e4', marketType: 'MAIN_MATCH_GAME_HANDICAP', marketName: 'Game Spread', runners: [run(41, 'Yanaki Milev -4.5', -145), run(42, 'Aaron Funk +4.5', -110)] },
  ] };
  const alt = lowerAltOf(page, NOW);
  assert.equal(alt.at, NOW);
  // 2-0 at the better of its two prices (the other player's "at least a set: no" pays more than the set betting's 2-0), and the spread only for the side giving games.
  assert.deepEqual(alt.a.map((o) => [o.market, o.point, o.american]).sort(), [['games_spread', -4.5, -145], ['set_spread', -1.5, -158]]);
  assert.match(alt.a.find((o) => o.market === 'set_spread').link, /marketId=e2&selectionId=22/);
  // The other player's lines: 2-0 at its price, and to win at least a set.
  assert.deepEqual(alt.b.map((o) => [o.market, o.point, o.american]).sort((x, y) => x[1] - y[1]), [['set_spread', -1.5, 700], ['set_spread', 1.5, 118]]);
  // The heaviest favourites' pages carry the moneyline and the set winners alone: nothing to take.
  assert.equal(lowerAltOf({ name: 'Jack Loge v Mathys Braun', markets: [{ marketId: '1', marketType: 'MATCH_BETTING', runners: [run(1, 'Jack Loge', -7000), run(2, 'Mathys Braun', 1280)] }, { marketId: '2', marketType: 'SET_1_WINNER', runners: [run(3, 'Jack Loge', -4000), run(4, 'Mathys Braun', 1000)] }] }, NOW), null);
  assert.equal(lowerAltOf({ name: 'A / B v C / D', markets: [] }, NOW), null);

  // The leg: straight sets where it is priced between the floor and -110, else the game spread, else none.
  const m = (a) => ({ alt: { at: NOW, a, b: [] } });
  const sets = (american) => ({ market: 'set_spread', point: -1.5, american, link: 'https://x/s' }); const games = (american, point = -4.5) => ({ market: 'games_spread', point, american, link: 'https://x/g' });
  assert.deepEqual([altLegOf(m([games(-145), sets(-158)]), 'a', NOW).market, altLegOf(m([games(-125), sets(-120)]), 'a', NOW).market], ['set_spread', 'set_spread']);
  assert.deepEqual([altLegOf(m([games(-125), sets(-400)]), 'a', NOW).market, altLegOf(m([games(-125), sets(105)]), 'a', NOW).market], ['games_spread', 'games_spread'], 'straight sets too short, or no longer odds-on: the spread');
  assert.equal(altLegOf(m([sets(LOWER_LEG_FLOOR - 10), games(100)]), 'a', NOW), null);
  assert.equal(altLegOf(m([sets(-150)]), 'b', NOW), null);
  assert.equal(altLegOf(m([sets(-150)]), 'a', NOW + LOWER_ALT_MAX_AGE + 1), null, 'an old read is no price to post on');
  assert.equal(altLegOf({}, 'a', NOW), null);
});

test('the other markets stay with a match from one read of the page to the next, and the board offers the leg only for a side shorter than the floor', async () => {
  const { altLegOf } = await import('../worker/src/tennis-lower.js');
  const reads = { 1: rd('A One', 'B Two', 0.8), 2: rd('C Three', 'D Four', 0.75) };
  const page = [ev('1', 'Monastir Challenger 2026', 'A One', 'B Two', 5, [-600, 400]), ev('2', 'Monastir Challenger 2026', 'C Three', 'D Four', 5, [-240, 190])];
  let log = mergeLower(null, page, NOW, null, reads);
  const alt = { at: NOW, a: [{ market: 'set_spread', point: -1.5, american: -165, link: 'https://sportsbook.fanduel.com/addToBetslip?marketId=s1&selectionId=1' }], b: [] };
  log.matches['1'].alt = alt; log.matches['2'].alt = alt;
  log = mergeLower(log, page, NOW + 20 * 60e3, null, reads);
  assert.deepEqual(log.matches['1'].alt, alt, 'kept across the next merge');
  const board = lowerBoard(log, NOW + 20 * 60e3, null, reads).matches;
  const one = board.find((x) => x.id === '1'); const two = board.find((x) => x.id === '2');
  assert.deepEqual([one.call.reason, one.call.fav.american, one.call.alt.market, one.call.alt.american], ['priced', -600, 'set_spread', -165]);
  assert.equal('alt' in two.call, false, 'a moneyline at -240 is a leg as it is');
  assert.equal(altLegOf(log.matches['1'], 'a', NOW + 20 * 60e3).american, -165);
});

test('a lean\'s other ways in: the same player to win a set, or to win 2-0, where the page prices it and the read still has room', async () => {
  const { lowerWays, setShareOf, altLegOf } = await import('../worker/src/tennis-lower.js');
  // A set's share from the match's: even is even, and 70% of matches is about 63.7% of sets.
  assert.ok(Math.abs(setShareOf(0.5) - 0.5) < 1e-6);
  const s = setShareOf(0.7);
  assert.ok(Math.abs(s * s * (3 - 2 * s) - 0.7) < 1e-6 && s > 0.63 && s < 0.645, String(s));
  const sets = (point, american) => ({ market: 'set_spread', point, american, link: `https://sportsbook.fanduel.com/addToBetslip?marketId=s&selectionId=${point}` });
  const c = { kind: 'lean', side: 'a', share: 0.7 };
  // To win a set is 1 - (1 - s)^2, about 87%; at -500 the price asks 83%: room. 2-0 is s^2, about 41%: under the bar however it is priced.
  const m = { alt: { at: NOW, a: [sets(1.5, -500), sets(-1.5, 170), { market: 'games_spread', point: -3.5, american: -120, link: 'x' }], b: [sets(1.5, 110)] } };
  const ways = lowerWays(m, c, NOW);
  assert.deepEqual(ways.map((o) => [o.market, o.point, o.american]), [['set_spread', 1.5, -500]]);
  assert.ok(ways[0].prob > 0.86 && ways[0].prob < 0.88 && ways[0].edge > 0.03, JSON.stringify(ways[0]));
  // Priced at -900 the same line asks 90%: no room, no way in. Shorter than the board's shortest price is never one.
  assert.deepEqual(lowerWays({ alt: { at: NOW, a: [sets(1.5, -900)], b: [] } }, c, NOW), []);
  // A heavier lean's 2-0 clears the bar: 90% of matches is about 80% of sets, 65% to win 2-0; at -130 the price asks 57%.
  const heavy = lowerWays({ alt: { at: NOW, a: [sets(-1.5, -130)], b: [] } }, { kind: 'lean', side: 'a', share: 0.9 }, NOW);
  assert.deepEqual(heavy.map((o) => [o.point, o.american]), [[-1.5, -130]]);
  // No lean, no read of the page, or an old one: nothing.
  assert.deepEqual(lowerWays(m, { kind: 'none', side: 'a', share: 0.7 }, NOW), []);
  assert.deepEqual(lowerWays({}, c, NOW), []);
  assert.deepEqual(lowerWays(m, c, NOW + 4 * 3600e3), []);
  // The leg taken in a short favourite's place is still the one giving something up: to win a set is never it.
  assert.equal(altLegOf({ alt: { at: NOW, a: [sets(1.5, -200)], b: [] } }, 'a', NOW), null);
  // On the board a lean carries its ways.
  const reads = { 1: rd('A One', 'B Two', 0.9) };
  const log = mergeLower(null, [ev('1', 'Monastir Challenger 2026', 'A One', 'B Two', 5, [-300, 230])], NOW, null, reads);
  log.matches['1'].alt = { at: NOW, a: [sets(1.5, -700)], b: [] };
  const call = lowerBoard(log, NOW, null, reads).matches[0].call;
  assert.equal(call.kind, 'lean');
  assert.deepEqual((call.ways ?? []).map((o) => [o.point, o.american]), [[1.5, -700]]);
});
