import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv } from './helpers/worker-env.mjs';
import {
  parseResult, parseResults, parseFixture, fixtureSlots, fixtureKey, getResearchFixtures, setsOf, surfaceOf, isIndoor, rateMatches, ratingFromPoints, ratingOn, shareFromRatings, packRatings, findPlayer, nextJob, callUrl, addDays,
  runResearchTick, researchStatus, forgetResearchTables, storeMatches, getResearchRatings, CALL_FORMS, RESEARCH_STATE_KEY, RESEARCH_DAILY, RESEARCH_FRESH_MS,
} from '../worker/src/tennis-research.js';

const NOW = Date.parse('2026-11-29T15:00:00Z');
/** A result the way the source may send one: the first player is the winner, the tournament's details under `tournament`. */
const sent = (id, day, p1, p2, score, t = {}) => ({
  id, date: `${day}T00:00:00.000Z`, roundId: t.round ?? 5, player1Id: p1[0], player2Id: p2[0], tournamentId: t.id ?? 900, result: score,
  player1: { id: p1[0], name: p1[1], countryAcr: p1[2] ?? 'ESP' }, player2: { id: p2[0], name: p2[1], countryAcr: p2[2] ?? 'FRA' },
  tournament: { id: t.id ?? 900, name: t.name ?? 'M15 Madrid', courtId: t.court ?? 2, rankId: t.tier ?? 0, countryAcr: t.country ?? 'ESP', court: { id: t.court ?? 2, name: t.courtName ?? 'Clay' } },
});

test('a score reads as its sets, a tiebreak\'s points left out', () => {
  assert.deepEqual(setsOf('6-4 3-6 7-6(5)'), [[6, 4], [3, 6], [7, 6]]);
  assert.deepEqual(setsOf('6-4,6-7,4-6'), [[6, 4], [6, 7], [4, 6]]);
  assert.deepEqual(setsOf(''), []);
});

test('a court is counted under its surface, by id or by name', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9, null].map((c) => surfaceOf(c)), ['hard', 'clay', 'hard', 'hard', 'grass', 'hard', null, null]);
  assert.equal(surfaceOf(null, 'I.hard'), 'hard');
  assert.equal(surfaceOf(null, 'Clay'), 'clay');
  assert.deepEqual([isIndoor(3), isIndoor(1), isIndoor(null, 'I.hard')], [true, false, true]);
});

test('a completed match is read whichever names the source uses; the winner is its word, else the sets, else the first player', () => {
  const m = parseResult({ ...sent(77, '2026-11-27', [1, 'Ana Uno'], [2, 'Bea Dos'], '6-4 3-6 6-2', { court: 3, courtName: 'I.hard', tier: 1, name: 'W35 Lousada', country: 'POR', round: 7 }), odd1: '1.51', odd2: '2.35' }, 'wta');
  assert.deepEqual([m.wOdd, m.lOdd], [1.51, 2.35]);
  assert.deepEqual({ id: m.id, day: m.day, w: [m.wId, m.wName, m.wC], l: [m.lId, m.lName], score: m.score, court: m.court, tier: m.tier, tname: m.tname, country: m.country, round: m.round, kind: m.kind },
    { id: 'wta:77', day: '2026-11-27', w: [1, 'Ana Uno', 'ESP'], l: [2, 'Bea Dos'], score: '6-4 3-6 6-2', court: 3, tier: 1, tname: 'W35 Lousada', country: 'POR', round: 7, kind: null });
  // The source says the second player won: the score is turned to the winner's.
  const said = parseResult({ ...sent(78, '2026-11-27', [1, 'Ana Uno'], [2, 'Bea Dos'], '4-6 6-7(3)'), match_winner: 2, odd1: '1.3', odd2: '3.4' }, 'wta');
  assert.deepEqual([said.wId, said.lId, said.score, said.said, said.wOdd, said.lOdd], [2, 1, '6-4 7-6', true, 3.4, 1.3], 'the winner\'s price with the winner');
  // The source's own row, as it came on 2026-11-29: the ids as strings, a retirement in the score and in its own field.
  const real = parseResult({ id: '67772634', matchId: '67772634', date: '2026-11-28T23:35:00.000Z', roundId: 10, player1Id: 78284, player2Id: 110769, tournamentId: 22322, match_winner: 78284, result: '7-6(4) 4-1 ret.', result_type: 'retired', odd1: '1.51', odd2: '2.35', player1: { id: 78284, name: 'Timo Legout', countryAcr: 'FRA' }, player2: { id: 110769, name: 'Luis Queiroz Miguel', countryAcr: 'BRA' }, tournament: { id: 22322, name: 'San Salvador Challenger', courtId: 1, rankId: 1, countryAcr: 'ESA', court: { id: 1, name: 'Hard' }, rank: { id: 1, name: 'Challengers/ITF tournaments > $10K' }, country: { name: 'El Salvador', acronym: 'ESA' } }, round: { id: 10, name: '1/2' }, matchKey: '78284-110769-22322-10' }, 'atp');
  assert.deepEqual([real.id, real.wId, real.kind, real.score, real.court, real.tier, real.country, real.roundName, real.wOdd], ['atp:67772634', 78284, 'ret', '7-6 4-1', 1, 1, 'ESA', '1/2', 1.51]);
  // No word on the winner: the sets say it.
  const bySets = parseResult(sent(79, '2026-11-27', [1, 'Ana Uno'], [2, 'Bea Dos'], '3-6 2-6'), 'wta');
  assert.deepEqual([bySets.wId, bySets.score], [2, '6-3 6-2']);
  // A retirement level on sets: the first player, as the source lists a completed match.
  const ret = parseResult({ ...sent(80, '2026-11-27', [1, 'Ana Uno'], [2, 'Bea Dos'], '6-4 2-6 1-0'), result_type: 'Retired' }, 'wta');
  assert.deepEqual([ret.wId, ret.kind], [1, 'ret']);
  // The live list's shape: the ids only in the match key, the names flat.
  const flat = parseResult({ id: 5, participant1: 'Ana Uno', participant2: 'Bea Dos', league: 'W15 Antalya', score: '6-1,6-1', matchKey: '11-12-340-9', dateOnly: '2026-11-26' }, 'wta');
  assert.deepEqual([flat.wId, flat.lId, flat.tid, flat.round, flat.tname, flat.day], [11, 12, 340, 9, 'W15 Antalya', '2026-11-26']);
});

test('what is not a singles match played is left out', () => {
  assert.equal(parseResult(sent(1, '2026-11-27', [1, 'Ana Uno/Cee Tres'], [2, 'Bea Dos/Dee Cuatro'], '6-4 6-4'), 'wta'), null, 'doubles');
  assert.equal(parseResult({ ...sent(2, '2026-11-27', [1, 'Ana Uno'], [2, 'Bea Dos'], 'w/o') }, 'wta'), null, 'a walkover');
  assert.equal(parseResult({ ...sent(3, '2026-11-27', [1, 'Ana Uno'], [2, 'Bea Dos'], '') }, 'wta'), null, 'not played yet');
  assert.equal(parseResult({ player1: { name: 'Ana Uno' }, player2: { name: 'Bea Dos' }, result: '6-1 6-1', date: '2026-11-27' }, 'wta'), null, 'no ids');
  const page = parseResults({ data: [sent(1, '2026-11-27', [1, 'A One'], [2, 'B Two'], '6-4 6-4'), sent(2, '2026-11-27', [3, 'A/B'], [4, 'C/D'], '6-4 6-4')], hasNextPage: true }, 'atp');
  assert.deepEqual([page.rows.length, page.raw, page.doubles, page.more], [1, 2, 1, true]);
});

const row = (day, w, l, extra = {}) => ({ tour: 'atp', day, tier: 0, court: 2, court_name: 'Clay', w_id: w, w_name: `Player ${w}`, w_c: 'ESP', l_id: l, l_name: `Player ${l}`, l_c: 'FRA', kind: null, ...extra });

test('a rating starts from the ranking and moves with each result, further for a player little is known of', () => {
  assert.equal(Math.round(ratingFromPoints(100)), 1500);
  assert.ok(ratingFromPoints(600) > 1700 && ratingFromPoints(0) < 1200);
  const ranks = { atp: { 'player 1': [300, 180] } };
  const before = ratingFromPoints(180);
  const players = rateMatches([row('2026-11-01', 2, 1), row('2026-11-02', 2, 1), row('2026-11-20', 1, 3)], ranks, { now: NOW });
  const p1 = players.get('atp:1'); const p2 = players.get('atp:2'); const p3 = players.get('atp:3');
  assert.ok(p1.ranked && !p2.ranked);
  assert.equal(p1.n, 3); assert.equal(p1.last, '2026-11-20');
  assert.ok(p1.r < before, 'two losses to an unranked player cost more than a win over another gives back');
  assert.ok(p2.r > 1150 + 100, 'an unranked player who beats a ranked one twice moves a long way');
  assert.ok(p3.r < 1150);
  // Thirty days back from the 29th is the 30th of October: every match here is inside it, so the rating then is the start.
  assert.equal(p1.r30, before);
  // A retirement moves both less than a match played out.
  const full = rateMatches([row('2026-11-01', 5, 6)], null, { now: NOW }); const ret = rateMatches([row('2026-11-01', 5, 6, { kind: 'ret' })], null, { now: NOW });
  assert.ok(ret.get('atp:5').r - 1150 < full.get('atp:5').r - 1150 && ret.get('atp:5').r > 1150);
});

test('a surface has a rating of its own, and the read on that surface leans toward it by how much is on file there', () => {
  // Player 1 wins on clay and loses on hard, the same opponents.
  const rows = [];
  for (let d = 1; d <= 9; d++) { rows.push(row(`2026-10-${String(d).padStart(2, '0')}`, 1, 10 + d)); rows.push(row(`2026-10-${String(d + 10).padStart(2, '0')}`, 20 + d, 1, { court: 1, court_name: 'Hard' })); }
  const p = rateMatches(rows, null, { now: NOW }).get('atp:1');
  assert.deepEqual([p.s.clay[1], p.s.hard[1]], [9, 9]);
  assert.ok(ratingOn(p, 'clay') > p.r && ratingOn(p, 'hard') < p.r);
  assert.equal(ratingOn(p, 'grass'), p.r, 'nothing on file on grass: the overall rating');
  assert.ok(shareFromRatings(ratingOn(p, 'clay'), 1200) > shareFromRatings(ratingOn(p, 'hard'), 1200));
});

test('a sportsbook\'s name finds its player: the same name, else the one player with the surname and initial', () => {
  const players = rateMatches([row('2026-11-01', 1, 2, { w_name: 'Sergi Pérez Contri', l_name: 'Alejandro Garcia' }), row('2026-11-02', 3, 4, { tour: 'wta', w_name: 'Alejandra Garcia', l_name: 'Adelina Lachinova' })], null, { now: NOW });
  const ratings = packRatings(players, NOW);
  assert.equal(findPlayer(ratings, 'atp', 'Sergi Perez Contri').id, 1, 'accents and case');
  assert.equal(findPlayer(ratings, 'atp', 'A. Garcia').id, 2);
  assert.equal(findPlayer(ratings, 'wta', 'Alejandra Garcia').id, 3, 'the other tour\'s Garcia is another player');
  assert.equal(findPlayer(ratings, 'atp', 'Nobody Here'), null);
  const p = findPlayer(ratings, 'atp', 'Alejandro Garcia');
  assert.deepEqual([p.n, p.last, p.tour, p.s.clay[1]], [1, '2026-11-01', 'atp', 1]);
});

test('the next span: the last two days when due, then a week back at a time, the tour less far back first', () => {
  assert.deepEqual(nextJob({}, NOW, 30), { kind: 'fresh', tour: 'atp', from: '2026-11-28', to: '2026-11-29', page: 1 });
  assert.deepEqual(nextJob({ fresh: { atp: NOW - 3600e3 } }, NOW, 30), { kind: 'fresh', tour: 'wta', from: '2026-11-28', to: '2026-11-29', page: 1 });
  const fresh = { atp: NOW - 3600e3, wta: NOW - 3600e3 };
  // Then the day's fixtures, each tour once: which tournament each pair of players meets in.
  assert.deepEqual(nextJob({ fresh }, NOW, 30), { kind: 'fixtures', tour: 'atp', day: '2026-11-29', slot: 'day', page: 1 });
  assert.deepEqual(nextJob({ fresh, fx: { 'atp:2026-11-29:day': 1 } }, NOW, 30).tour, 'wta');
  const fx = { 'atp:2026-11-29:day': 1, 'wta:2026-11-29:day': 1 };
  // From 18:00 UTC tomorrow's are read too; before 05:00 none are.
  assert.deepEqual(fixtureSlots(Date.parse('2026-11-29T18:30:00Z')), [['2026-11-29', 'day'], ['2026-11-30', 'eve']]);
  assert.deepEqual(fixtureSlots(Date.parse('2026-11-29T03:00:00Z')), []);
  assert.deepEqual(nextJob({ fresh, fx }, NOW, 30), { kind: 'back', tour: 'atp', from: '2026-11-21', to: '2026-11-27', page: 1 });
  assert.deepEqual(nextJob({ fresh, fx, back: { atp: '2026-11-21' } }, NOW, 30), { kind: 'back', tour: 'wta', from: '2026-11-21', to: '2026-11-27', page: 1 });
  assert.deepEqual(nextJob({ fresh, fx, back: { atp: '2026-11-03', wta: '2026-11-01' } }, NOW, 30).from, '2026-10-30', 'not past the window');
  assert.equal(nextJob({ fresh, fx, back: { atp: '2026-10-29', wta: '2026-10-29' } }, NOW, 30), null);
  assert.equal(nextJob({ fresh: { atp: NOW - RESEARCH_FRESH_MS - 1, wta: NOW } }, NOW, 30).kind, 'fresh');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.match(callUrl({ tour: 'wta', from: '2026-11-21', to: '2026-11-27', page: 2 }, CALL_FORMS[0]), /\/tennis\/v2\/wta\/results\/2026-11-21\/2026-11-27\?pageSize=500&pageNo=2&include=.*&filter=PlayerGroup%3Asingles$/);
  assert.match(callUrl({ tour: 'atp', from: '2026-11-21', to: '2026-11-27', cur: '2026-11-25', page: 1 }, CALL_FORMS[4]), /\/atp\/results\/2026-11-25\?pageSize=500&pageNo=1$/);
});

/** A source that answers a span with its matches, a page at a time. */
function source({ refuse = () => false, pages = () => [[]] } = {}) {
  const calls = [];
  return { calls, fetchPage: async (url, job, form) => { calls.push({ url, job: { ...job }, form }); if (refuse(form, job)) return { status: refuse(form, job), body: null }; const all = pages(job, form); const data = all[job.page - 1] ?? []; return { status: 200, body: { data, hasNextPage: job.page < all.length } }; } };
}

test('a tick makes one call, writes its matches, and makes the ratings when a span is done', async () => {
  forgetResearchTables();
  const env = makeEnv();
  const fixture = { id: 'f1', date: '2026-11-29T10:00:00.000Z', roundId: 6, player1Id: 7, player2Id: 3, tournamentId: 950, player1: { id: 7, name: 'Siete Zeta' }, player2: { id: 3, name: 'Tres Gama' }, tournament: { id: 950, name: 'Soma Bay Challenger', courtId: 1, rankId: 1, countryAcr: 'EGY', court: { id: 1, name: 'Hard' } }, matchKey: '7-3-950-6' };
  const src = source({ pages: (job) => (job.kind === 'fixtures' ? (job.tour === 'atp' ? [[fixture, { ...fixture, id: 'f2', player1: { id: 8, name: 'A/B' }, player1Id: 8 }]] : [[]]) : job.kind === 'fresh' && job.tour === 'atp' ? [[sent(1, '2026-11-28', [1, 'Uno Alfa'], [2, 'Dos Beta'], '6-4 6-4'), sent(2, '2026-11-28', [9, 'A/B'], [8, 'C/D'], '6-1 6-1')], [sent(3, '2026-11-29', [1, 'Uno Alfa'], [3, 'Tres Gama'], '7-5 6-3')]] : [[sent(10 + job.page, job.to, [5, 'Cinco Delta'], [6, 'Seis Eco'], '6-2 6-2')]]) });
  const first = await runResearchTick(env, NOW, { deps: { fetchPage: src.fetchPage, noRest: true } });
  assert.deepEqual([first.skipped, first.tour, first.kind, first.page, first.rows, first.raw, first.done], [false, 'atp', 'fresh', 1, 1, 2, false]);
  const second = await runResearchTick(env, NOW + 60e3, { deps: { fetchPage: src.fetchPage, noRest: true } });
  assert.deepEqual([second.page, second.rows, second.done, second.rated], [2, 1, true, { players: 3, matches: 2 }]);
  const ratings = await getResearchRatings(env);
  assert.equal(findPlayer(ratings, 'atp', 'Uno Alfa').n, 2);
  // The women's last two days next, then the first week back.
  const third = await runResearchTick(env, NOW + 120e3, { deps: { fetchPage: src.fetchPage, noRest: true } });
  assert.deepEqual([third.tour, third.kind, third.done], ['wta', 'fresh', true]);
  // The day's fixtures, each tour: kept by the pair of players, a doubles pair left out, an empty answer no trouble.
  const fa = await runResearchTick(env, NOW + 150e3, { deps: { fetchPage: src.fetchPage, noRest: true } });
  assert.deepEqual([fa.kind, fa.tour, fa.day, fa.rows, fa.raw, fa.done], ['fixtures', 'atp', '2026-11-29', 1, 2, true]);
  assert.match(src.calls.at(-1).url, /\/tennis\/v2\/atp\/fixtures\/2026-11-29\?pageSize=500&pageNo=1&include=.*&filter=PlayerGroup%3Asingles$/);
  const fw = await runResearchTick(env, NOW + 160e3, { deps: { fetchPage: src.fetchPage, noRest: true } });
  assert.deepEqual([fw.kind, fw.tour, fw.rows], ['fixtures', 'wta', 0]);
  assert.deepEqual((await getResearchFixtures(env)).rows, { [fixtureKey('atp', 7, 3)]: [950, 'Soma Bay Challenger', 1, 'Hard', 'EGY', 1, '2026-11-29'] });
  assert.equal(parseFixture({ player1Id: 1, player2Id: 2 }, 'atp'), null, 'no tournament: nothing to keep');
  const fourth = await runResearchTick(env, NOW + 180e3, { deps: { fetchPage: src.fetchPage, noRest: true } });
  assert.deepEqual([fourth.tour, fourth.kind, fourth.from, fourth.to], ['atp', 'back', '2026-11-21', '2026-11-27']);
  const status = await researchStatus(env, NOW + 180e3);
  assert.equal(status.budget.used, 6);
  assert.deepEqual(status.fixtures.slots, ['atp:2026-11-29:day', 'wta:2026-11-29:day']);
  assert.equal(status.back.atp, '2026-11-21', 'the span\'s first day is the next one\'s last');
  assert.deepEqual(status.onFile.map((t) => [t.tour, t.matches, t.with_court, t.with_odds]), [['atp', 3, 3, 0], ['wta', 1, 1, 0]]);
  assert.equal(status.shape.first.length, 2);
  assert.equal(status.ratings.players, 7);
  // A match read twice is on file once.
  await storeMatches(env, [{ id: 'atp:1', tour: 'atp', day: '2026-11-28', wId: 1, wName: 'Uno Alfa', lId: 2, lName: 'Dos Beta', score: '6-4 6-4' }]);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM tennis_matches').first()).n, 4);
});

test('the forms of the call are tried in turn: a refusal or an empty answer moves to the next, and the one that sends matches is kept', async () => {
  forgetResearchTables();
  const env = makeEnv({ TENNIS_RESEARCH_DAILY: '200' });
  // The source refuses a span of days, and sends nothing when asked for singles alone.
  const src = source({ refuse: (form) => (form.span ? 404 : false), pages: (job, form) => (form.filter ? [[]] : [[sent(1, job.cur, [1, 'Uno Alfa'], [2, 'Dos Beta'], '6-4 6-4')]]) });
  const tick = (i) => runResearchTick(env, NOW + i * 60e3, { deps: { fetchPage: src.fetchPage, noRest: true } });
  assert.match((await tick(0)).reason, /HTTP 404/);
  assert.match((await tick(1)).reason, /HTTP 404/);
  assert.match((await tick(2)).reason, /empty/);
  const got = await tick(3);
  assert.deepEqual([got.skipped, got.rows, got.done], [false, 1, false], 'a day at a time: the span\'s other day is still to read');
  assert.deepEqual(src.calls.map((c) => [c.form.span, c.form.filter]), [[true, true], [true, false], [false, true], [false, false]]);
  assert.match(src.calls[3].url, /\/results\/2026-11-29\?/);
  const done = await tick(4);
  assert.match(src.calls[4].url, /\/results\/2026-11-28\?/);
  assert.equal(done.done, true);
  const status = await researchStatus(env, NOW);
  assert.deepEqual([status.formOk, status.form, status.tried], [true, CALL_FORMS[3], ['0: HTTP 404', '1: HTTP 404', '2: empty']]);
  // In this form a week back is read a day at a time, and the next week starts the day before it.
  for (let i = 5; i < 5 + 2 + 14; i++) await tick(i);
  assert.equal((await researchStatus(env, NOW)).back.atp, '2026-11-20');
});

test('rows the reader cannot read stop it; the day\'s calls are a cap; a failed read waits', async () => {
  forgetResearchTables();
  const env = makeEnv();
  const odd = Array.from({ length: 30 }, (_, i) => ({ id: i, home: { title: 'X' }, away: { title: 'Y' }, outcome: '2:0' }));
  const stopped = await runResearchTick(env, NOW, { deps: { fetchPage: async () => ({ status: 200, body: { data: odd } }), noRest: true } });
  assert.match(stopped.reason, /could not read/);
  assert.match((await runResearchTick(env, NOW + 60e3, { deps: { fetchPage: async () => { throw new Error('no call is made'); }, noRest: true } })).reason, /stopped/);
  const status = await researchStatus(env, NOW);
  assert.equal(status.halted, 'rows came that the reader could not read');
  assert.equal(status.shape.rows, 30);

  forgetResearchTables();
  const env2 = makeEnv({ TENNIS_RESEARCH_DAILY: '3' });
  const src = source({ pages: (job) => [[sent(job.tour === 'atp' ? 1 : 2, job.to, [1, 'Uno Alfa'], [2, 'Dos Beta'], '6-4 6-4')]] });
  for (let i = 0; i < 5; i++) await runResearchTick(env2, NOW + i * 60e3, { deps: { fetchPage: src.fetchPage, noRest: true } });
  assert.equal(src.calls.length, 3);
  assert.match((await runResearchTick(env2, NOW + 6 * 60e3, { deps: { fetchPage: src.fetchPage, noRest: true } })).reason, /spent/);
  // The next day (Eastern) the count starts again.
  assert.equal((await runResearchTick(env2, NOW + 24 * 3600e3, { deps: { fetchPage: src.fetchPage, noRest: true } })).skipped, false);
  assert.equal(RESEARCH_DAILY, 24);

  forgetResearchTables();
  const env3 = makeEnv();
  let n = 0;
  const flaky = async () => { n += 1; return n === 1 ? { status: 500, body: null } : { status: 200, body: { data: [sent(1, '2026-11-28', [1, 'Uno Alfa'], [2, 'Dos Beta'], '6-4 6-4')] } }; };
  assert.match((await runResearchTick(env3, NOW, { deps: { fetchPage: flaky, noRest: true } })).reason, /HTTP 500/);
  assert.match((await runResearchTick(env3, NOW + 60e3, { deps: { fetchPage: flaky, noRest: true } })).reason, /waiting/);
  assert.equal((await runResearchTick(env3, NOW + 16 * 60e3, { deps: { fetchPage: flaky, noRest: true } })).skipped, false);
  assert.equal(JSON.parse(env3.POTD_KV.store.get(RESEARCH_STATE_KEY)).form, 0, 'a failed read is not a refused form');
});

test('the rule: a lean where the read beats the price for a player the research has clear, a missed price on a near-even one, nothing on a pick\'em or a price that already charges', async () => {
  const { edgeCall, LOWER_RULE } = await import('../worker/src/tennis-lower.js');
  const imp = (pa, cut = 0.06) => ({ a: pa * (1 + cut), b: (1 - pa) * (1 + cut) });
  // The research has A at 75%, the price at 60%: the read is 67.5%, the price asks 63.6%.
  const edge = edgeCall({ pModel: 0.75, market: { a: 0.6, b: 0.4 }, implied: imp(0.6), depth: 'full' });
  assert.deepEqual([edge.kind, edge.find, edge.side, Math.round(edge.share * 1000), Math.round(edge.edge * 1000)], ['lean', 'edge', 'a', 675, 39]);
  // The same on a partial read moves the price less: no room left.
  assert.deepEqual([edgeCall({ pModel: 0.75, market: { a: 0.6, b: 0.4 }, implied: imp(0.6), depth: 'partial' }).reason], ['priced']);
  // The research agrees with the price: the price already charges for it.
  const priced = edgeCall({ pModel: 0.66, market: { a: 0.65, b: 0.35 }, implied: imp(0.65), depth: 'full' });
  assert.deepEqual([priced.kind, priced.reason, priced.side], ['none', 'priced', 'a']);
  // Near even by the research and by the price: a pick'em.
  assert.equal(edgeCall({ pModel: 0.53, market: { a: 0.52, b: 0.48 }, implied: imp(0.52), depth: 'full' }).reason, 'pickem');
  // The price has B a clear favourite and the research has it near even: the missed price is on A, the underdog.
  // The missed price is off in use; with it on, this is one.
  assert.equal(edgeCall({ pModel: 0.5, market: { a: 0.3, b: 0.7 }, implied: imp(0.3), depth: 'full' }).reason, 'pickem');
  const dog = edgeCall({ pModel: 0.5, market: { a: 0.3, b: 0.7 }, implied: imp(0.3), depth: 'full' }, { ...LOWER_RULE, edgeDog: 0.06 });
  assert.deepEqual([dog.kind, dog.find, dog.side], ['lean', 'price', 'a']);
  // The research clear on the price's underdog.
  const flip = edgeCall({ pModel: 0.62, market: { a: 0.45, b: 0.55 }, implied: imp(0.45), depth: 'full' });
  assert.deepEqual([flip.kind, flip.find, flip.side], ['lean', 'edge', 'a']);
  // Too far apart: the price knows something.
  assert.equal(edgeCall({ pModel: 0.8, market: { a: 0.5, b: 0.5 }, implied: imp(0.5), depth: 'full' }).reason, 'apart');
  assert.equal(edgeCall({ pModel: null, market: { a: 0.5, b: 0.5 }, implied: imp(0.5), depth: 'full' }).reason, 'unread');
  assert.equal(edgeCall({ pModel: 0.75, market: { a: 0.6, b: 0.4 }, implied: imp(0.6), depth: 'thin' }).reason, 'unread');
  assert.equal(LOWER_RULE.pickem, 0.57);
});

test('the back-test reads each match as it stood going in, never with its own result, and scores the rules at the prices kept', async () => {
  const { summariseBacktest, BACKTEST_RULES, getResearchBacktest, rebuildRatings, ensureResearchTables } = await import('../worker/src/tennis-research.js');
  // A strong player (1) and a weak one (2) with a field of others; the book prices every match of theirs at evens.
  const rows = [];
  for (let d = 1; d <= 28; d++) {
    const day = `2026-10-${String(d).padStart(2, '0')}`;
    rows.push({ ...row(day, 1, 100 + d), id: `atp:a${d}`, score: '6-2 6-2', w_odd: 2, l_odd: 1.8, country: 'ESP' });
    rows.push({ ...row(day, 200 + d, 2), id: `atp:b${d}`, score: '6-2 6-2', w_odd: 2, l_odd: 1.8, country: 'ESP' });
  }
  rows.push({ ...row('2026-10-29', 1, 2), id: 'atp:final', score: '6-1 6-1', w_odd: 2.1, l_odd: 1.74, country: 'ESP' });
  const seen = [];
  rateMatches(rows, null, { now: NOW, onMatch: (m, w, l, net) => { if (m.id === 'atp:final') seen.push([w.n, l.n, w.r > l.r, net]); } });
  assert.deepEqual(seen, [[28, 28, true, 0]], 'going into the last match: 28 each on file, and its own result not yet counted');
  forgetResearchTables();
  const env = makeEnv();
  await ensureResearchTables(env);
  await storeMatches(env, rows.map((m) => ({ id: m.id, tour: 'atp', day: m.day, tier: 0, court: 2, courtName: 'Clay', country: 'ESP', wId: m.w_id, wName: m.w_name, wC: 'ESP', lId: m.l_id, lName: m.l_name, lC: 'FRA', score: m.score, wOdd: m.w_odd, lOdd: m.l_odd })));
  await rebuildRatings(env, NOW, 180);
  const bt = await getResearchBacktest(env);
  // Only the last match has both players with enough on file: their opponents were each seen once.
  assert.equal(bt.samples, 1);
  assert.ok(bt.calls.research < bt.calls.price, 'the research called the winner better than a price that had the winner the underdog');
  assert.deepEqual(Object.keys(bt.rules), Object.keys(BACKTEST_RULES));
  // Research far from the price (a 28-0 player against an 0-28 one, priced as the underdog): past the limit, no lean; with no limit, a winning lean at 2.1.
  assert.deepEqual([bt.rules['in use'].leans, bt.rules['in use'].none.apart], [0, 1]);
  assert.deepEqual([bt.rules['no limit apart'].leans, bt.rules['no limit apart'].wins, bt.rules['no limit apart'].units, bt.rules['no limit apart'].dog.n], [1, 1, 1.1, 1]);
  assert.equal(summariseBacktest([]).samples, 0);
});

// --- the deep dive on a match ---

test('a sportsbook\'s name for a tournament finds the source\'s, by its place and its level', async () => {
  const { eventFor } = await import('../worker/src/tennis-research.js');
  const events = [
    { tour: 'atp', tid: 1, tname: 'M15 Madrid', court: 2, country: 'ESP', tier: 0 }, { tour: 'atp', tid: 2, tname: 'M25 Madrid', court: 2, country: 'ESP', tier: 1 },
    { tour: 'wta', tid: 3, tname: 'W15 Antalya', court: 2, country: 'TUR', tier: 0 }, { tour: 'atp', tid: 4, tname: 'San Salvador Challenger', court: 1, country: 'ESA', tier: 1 }, { tour: 'atp', tid: 5, tname: 'M15 Antalya', court: 2, country: 'TUR', tier: 0 },
  ];
  assert.equal(eventFor('ITF M15 Madrid ESP', 'atp', events).tid, 1, 'two events in one place: the level tells them apart');
  assert.equal(eventFor('ITF M25 Madrid', 'atp', events).tid, 2);
  assert.equal(eventFor('ITF W15 Antalya TUR', 'wta', events).tid, 3, 'the other tour\'s event in the same place is another event');
  assert.equal(eventFor('San Salvador Challenger 2026', 'atp', events).tid, 4);
  assert.equal(eventFor('Monastir Challenger 2026', 'atp', events), null);
  assert.equal(eventFor('ITF Madrid', 'atp', events), null, 'two fit and nothing tells them apart');
});

/** A database row: the winner first. */
const dbRow = (id, day, w, l, extra = {}) => ({ id: `atp:${id}`, tour: 'atp', day, tid: 900, tname: 'M15 Madrid', tier: 0, court: 2, court_name: 'Clay', country: 'ESP', round: 5, w_id: w[0], w_name: w[1], w_c: w[2] ?? 'ESP', l_id: l[0], l_name: l[1], l_c: l[2] ?? 'FRA', score: '6-4 6-4', kind: null, ...extra });

test('a player\'s side of a match: the form, the surface, who they beat, the week so far, and what counts against them on the day', async () => {
  const { dossier, historyOf } = await import('../worker/src/tennis-research.js');
  const me = [1, 'Uno Alfa', 'ESP'];
  const rows = [
    dbRow(1, '2026-11-28', me, [11, 'Opp Eleven'], { score: '6-4 3-6 6-2' }), dbRow(2, '2026-11-27', me, [12, 'Opp Twelve'], { score: '7-6 4-6 6-3' }), dbRow(3, '2026-11-26', me, [13, 'Opp Thirteen'], { score: '6-1 6-1' }),
    dbRow(4, '2026-11-18', [14, 'Opp Fourteen'], me, { tid: 800, tname: 'M15 Antalya', court: 1, court_name: 'Hard', country: 'TUR', score: '6-3 6-3' }),
    dbRow(5, '2026-10-01', me, [15, 'Opp Fifteen'], { tid: 700, tname: 'Sevilla Challenger', tier: 1 }),
  ];
  const h = historyOf(1, rows);
  assert.deepEqual(h.map((m) => [m.day, m.won, m.opp, m.sets, m.dropped, m.surface]), [['2026-11-28', true, 'Opp Eleven', 3, 1, 'clay'], ['2026-11-27', true, 'Opp Twelve', 3, 1, 'clay'], ['2026-11-26', true, 'Opp Thirteen', 2, 0, 'clay'], ['2026-11-18', false, 'Opp Fourteen', 2, 2, 'hard'], ['2026-10-01', true, 'Opp Fifteen', 2, 0, 'clay']]);
  const player = { id: 1, name: 'Uno Alfa', c: 'ESP', r: 1400, r30: 1350, s: { clay: [1460, 16] } };
  const d = dossier(player, h, { day: '2026-11-29', surface: 'clay', event: { tid: 900, country: 'ESP', tier: 0 }, rankOfName: (n) => (n === 'Opp Twelve' ? { rank: 300, points: 150 } : null), ratingOfId: (id) => ({ 11: 1300, 12: 1500, 13: 1200 }[id] ?? null) });
  assert.deepEqual([d.last10, d.l5, d.sv, d.month, d.n], [[4, 1], 'WWWLW', [4, 0], [3, 1], 5]);
  assert.equal(d.r, 1430, 'the rating on clay: half way to the surface\'s own with sixteen matches on it');
  assert.equal(d.trend, 50);
  assert.deepEqual(d.beat.map((x) => [x.n, x.rk]), [['Opp Twelve', 300], ['Opp Eleven', null], ['Opp Thirteen', null]], 'the best win first');
  assert.deepEqual(d.lost.map((x) => x.n), ['Opp Fourteen']);
  assert.deepEqual(d.here, { w: 3, n: 3, dropped: 2 });
  assert.deepEqual([d.week, d.off, d.home, d.flags], [3, 1, true, ['load']], 'three matches and eight sets in three days');
  // An opponent beaten twice is named once, and a player the source has no name for is not named.
  const twice = historyOf(1, [dbRow(21, '2026-11-28', me, [11, 'Opp Eleven']), dbRow(22, '2026-11-25', me, [11, 'Opp Eleven']), dbRow(23, '2026-11-24', me, [30, 'Unknown Player']), dbRow(24, '2026-11-23', me, [12, 'Opp Twelve'])]);
  assert.deepEqual(dossier(player, twice, { day: '2026-11-29', surface: 'clay' }).beat.map((x) => x.n), ['Opp Eleven', 'Opp Twelve']);
  // Out for six weeks; and a retirement in the last match.
  assert.deepEqual(dossier(player, h.slice(4), { day: '2026-11-29', surface: 'clay' }).flags, ['rust']);
  const ret = historyOf(1, [dbRow(9, '2026-11-25', [14, 'Opp Fourteen'], me, { kind: 'ret', score: '6-3 2-0' })]);
  assert.deepEqual(dossier(player, ret, { day: '2026-11-29', surface: 'clay' }).flags, ['retired']);
});

test('the read of a match: the two ratings on the surface, the head to head, and thin where too little is on file', async () => {
  const { matchRead, shareFromRatings: share } = await import('../worker/src/tennis-research.js');
  const A = [1, 'Uno Alfa', 'ESP']; const B = [2, 'Dos Beta', 'FRA'];
  const many = (me, from, n, win) => Array.from({ length: n }, (_, i) => (win(i) ? dbRow(`${me[0]}-${i}`, addDays(from, -i * 3), me, [50 + i, `Opp ${i}`]) : dbRow(`${me[0]}-${i}`, addDays(from, -i * 3), [50 + i, `Opp ${i}`], me)));
  const rowsA = [...many(A, '2026-11-27', 9, () => true), dbRow('h1', '2026-10-05', A, B)];
  const rowsB = [...many(B, '2026-11-26', 9, (i) => i % 2 === 0), dbRow('h1', '2026-10-05', A, B)];
  const m = { id: 'x', a: 'Uno Alfa', b: 'Dos Beta', start: Date.parse('2026-11-29T12:00:00Z') };
  const event = { tour: 'atp', tid: 900, tname: 'M15 Madrid', court: 2, court_name: 'Clay', country: 'ESP', tier: 0 };
  const playerA = { id: 1, name: 'Uno Alfa', c: 'ESP', r: 1450, r30: 1400, s: {} }; const playerB = { id: 2, name: 'Dos Beta', c: 'FRA', r: 1350, r30: 1350, s: {} };
  const read = matchRead(m, { playerA, playerB, rowsA, rowsB, event, now: NOW });
  assert.deepEqual([read.depth, read.surface, read.indoor, read.event], ['full', 'clay', false, { name: 'M15 Madrid', country: 'ESP', tier: 0 }]);
  assert.deepEqual(read.h2h, { a: 1, b: 0, last: { day: '2026-10-05', won: 'a', sc: '6-4 6-4', surface: 'clay' } }, 'the one meeting, found in both players\' rows, counted once');
  assert.deepEqual(read.adjust, [{ side: 'a', points: 20, what: 'home' }, { side: 'a', points: 15, what: 'h2h' }]);
  assert.equal(read.pModel, Math.round(share(1450 + 35, 1350) * 1000) / 1000);
  assert.deepEqual([read.a.last10, read.b.last10], [[10, 0], [5, 5]]);
  // Too little on file for one player, and a player the results do not have.
  const thin = matchRead(m, { playerA, playerB, rowsA, rowsB: rowsB.slice(0, 2), event, now: NOW });
  assert.deepEqual([thin.depth, thin.pModel, thin.missing], ['thin', null, ['Dos Beta']]);
  assert.equal(matchRead(m, { playerA, playerB, rowsA, rowsB: rowsB.slice(0, 5), event, now: NOW }).depth, 'partial');
  const gone = matchRead(m, { playerA, playerB: null, rowsA, rowsB: [], event, now: NOW });
  assert.deepEqual([gone.depth, gone.missing, gone.a], ['thin', ['Dos Beta'], null]);
});

test('the board\'s matches are read from the database: once, again when the ratings are newer, and a match gone from the board is dropped', async () => {
  const { buildResearchReads, getResearchReads, rebuildRatings, runResearchReadsTick, RESEARCH_STATE_KEY: STATE } = await import('../worker/src/tennis-research.js');
  const { TENNIS_LOWER_KEY } = await import('../worker/src/tennis-lower.js');
  forgetResearchTables();
  const env = makeEnv();
  const A = [1, 'Uno Alfa', 'ESP']; const B = [2, 'Dos Beta', 'FRA'];
  const rows = [];
  for (let i = 0; i < 9; i++) { const day = addDays('2026-11-27', -i * 2); rows.push({ id: `atp:a${i}`, tour: 'atp', day, tid: i < 2 ? 900 : 800 + i, tname: i < 2 ? 'M15 Madrid' : `M15 Town ${i}`, tier: 0, court: 2, courtName: 'Clay', country: 'ESP', round: 5, wId: 1, wName: A[1], wC: 'ESP', lId: 60 + i, lName: `Opp ${i}`, lC: 'ITA', score: '6-3 6-3' }); rows.push({ id: `atp:b${i}`, tour: 'atp', day, tid: i < 2 ? 900 : 700 + i, tname: i < 2 ? 'M15 Madrid' : `M15 City ${i}`, tier: 0, court: 2, courtName: 'Clay', country: 'ESP', round: 5, wId: i % 3 ? 80 + i : 2, wName: i % 3 ? `Other ${i}` : B[1], wC: 'FRA', lId: i % 3 ? 2 : 80 + i, lName: i % 3 ? B[1] : `Other ${i}`, lC: 'FRA', score: '6-4 7-5' }); }
  await storeMatches(env, rows);
  const start = NOW + 6 * 3600e3;
  const log = { matches: { m1: { id: 'm1', comp: 'ITF M15 Madrid ESP', tour: 'atp', a: 'Uno Alfa', b: 'Dos Beta', start }, m2: { id: 'm2', comp: 'ITF M15 Madrid ESP', tour: 'atp', a: 'Uno Alfa', b: 'Nobody Known', start }, old: { id: 'old', comp: 'ITF M15 Madrid ESP', tour: 'atp', a: 'Uno Alfa', b: 'Dos Beta', start: NOW - 86400e3, result: 'a' } } };
  assert.deepEqual(await buildResearchReads(env, log, NOW), { read: 0, kept: 0, reason: 'no ratings yet' });
  await rebuildRatings(env, NOW - 60e3, 180);
  await env.POTD_KV.put(STATE, JSON.stringify({ v: 2, ratedAt: NOW - 60e3 }));
  assert.deepEqual(await buildResearchReads(env, log, NOW), { read: 2, kept: 2 });
  // The source's own fixture for the two players says which tournament it is, whatever the book calls it and wherever both have just been.
  const { RESEARCH_FIXTURES_KEY: FX } = await import('../worker/src/tennis-research.js');
  await env.POTD_KV.put(FX, JSON.stringify({ at: NOW, rows: { [fixtureKey('atp', 1, 2)]: [960, 'Hersonissos 4 Challenger', 3, 'I.hard', 'GRE', 1, '2026-11-29'] } }));
  await buildResearchReads(env, log, NOW, { force: true });
  const fixed = (await getResearchReads(env)).reads.m1;
  assert.deepEqual([fixed.event, fixed.surface, fixed.indoor, fixed.a.home], [{ name: 'Hersonissos 4 Challenger', country: 'GRE', tier: 1 }, 'hard', true, false]);
  await env.POTD_KV.delete(FX);
  await buildResearchReads(env, log, NOW, { force: true });
  const { reads } = await getResearchReads(env);
  assert.deepEqual(Object.keys(reads).sort(), ['m1', 'm2'], 'a match with a result is not read');
  assert.deepEqual([reads.m1.depth, reads.m1.surface, reads.m1.event.name, reads.m1.a.last10, reads.m1.b.last10, reads.m1.a.here, reads.m1.a.home], ['full', 'clay', 'M15 Madrid', [9, 0], [3, 6], { w: 2, n: 2, dropped: 0 }, true]);
  assert.ok(reads.m1.pModel > 0.6, 'nine wins from nine against three from nine');
  assert.deepEqual([reads.m2.depth, reads.m2.missing], ['thin', ['Nobody Known']]);
  // Nothing new: nothing is read again.
  assert.deepEqual(await buildResearchReads(env, log, NOW + 60e3), { read: 0, kept: 2 });
  // The ratings made again: every match is read again. A match gone from the board is dropped.
  await env.POTD_KV.put(STATE, JSON.stringify({ v: 2, ratedAt: NOW + 120e3 }));
  delete log.matches.m2;
  assert.deepEqual(await buildResearchReads(env, log, NOW + 180e3), { read: 1, kept: 1 });
  assert.deepEqual(Object.keys((await getResearchReads(env)).reads), ['m1']);
  // The tick reads the board from storage, and rests between looks.
  await env.POTD_KV.put(TENNIS_LOWER_KEY, JSON.stringify(log));
  assert.deepEqual(await runResearchReadsTick(env, NOW + 240e3, { deps: { noRest: true } }), { skipped: false, read: 0, kept: 1 });
  assert.equal((await runResearchReadsTick(env, NOW + 241e3)).reason, 'resting');
});


test('the walk back leaves the day\'s last calls for the day\'s own results and fixtures', async () => {
  const { RESEARCH_RESERVE } = await import('../worker/src/tennis-research.js');
  forgetResearchTables();
  const env = makeEnv();
  const src = source({ pages: (job) => (job.kind === 'fixtures' ? [[]] : [[sent(job.tour === 'atp' ? 1 : 2, job.to, [1, 'Uno Alfa'], [2, 'Dos Beta'], '6-4 6-4')]]) });
  const tick = (ms) => runResearchTick(env, NOW + ms, { deps: { fetchPage: src.fetchPage, noRest: true } });
  // The morning: the day's results and fixtures, then the walk back until twelve calls are left.
  let last = null;
  for (let i = 0; i < 40; i++) last = await tick(i * 60e3);
  assert.equal(src.calls.length, RESEARCH_DAILY - RESEARCH_RESERVE, 'four for the day itself, eight weeks back, and it stops');
  assert.match(last.reason, /kept for today's results and fixtures/);
  assert.deepEqual(src.calls.map((c) => c.job.kind).slice(0, 5), ['fresh', 'fresh', 'fixtures', 'fixtures', 'back']);
  // Eight hours on the day's results are due again, and there are calls for them; at 18:00 UTC tomorrow's fixtures too.
  const later = await tick(8.5 * 3600e3);
  assert.deepEqual([later.skipped, later.kind], [false, 'fresh']);
  await tick(8.5 * 3600e3 + 60e3);
  const eve = await tick(Date.parse('2026-11-29T18:05:00Z') - NOW);
  assert.deepEqual([eve.kind, eve.day], ['fixtures', '2026-11-30']);
  // The walk back still waits.
  await tick(Date.parse('2026-11-29T18:06:00Z') - NOW);
  assert.match((await tick(Date.parse('2026-11-29T18:07:00Z') - NOW)).reason, /kept for today/);
});

test('a match takes its tournament from the fixtures or the book\'s name for it, never from where both players have just been', async () => {
  const { buildResearchReads, getResearchReads, rebuildRatings, RESEARCH_STATE_KEY: STATE, RESEARCH_FIXTURES_KEY: FX } = await import('../worker/src/tennis-research.js');
  forgetResearchTables();
  const env = makeEnv();
  // Both players were at San Salvador until yesterday; today they meet in qualifying at Bogota, which has no result yet.
  const rows = [];
  for (let i = 0; i < 9; i++) for (const [id, name] of [[1, 'Blaise Bicknell'], [2, 'Samuel Heredia']]) rows.push({ id: `atp:${id}-${i}`, tour: 'atp', day: addDays('2026-11-28', -i), tid: 22322, tname: 'San Salvador Challenger', tier: 1, court: 1, courtName: 'Hard', country: 'ESA', round: 5, wId: id, wName: name, wC: 'CAN', lId: 100 * id + i, lName: `Opp ${id}${i}`, lC: 'USA', score: '6-3 6-3' });
  await storeMatches(env, rows);
  await rebuildRatings(env, NOW - 60e3, 180);
  await env.POTD_KV.put(STATE, JSON.stringify({ v: 2, ratedAt: NOW - 60e3 }));
  const log = { matches: { m1: { id: 'm1', comp: 'Bogota Challenger 2026', tour: 'atp', a: 'Blaise Bicknell', b: 'Samuel Heredia', start: NOW + 3 * 3600e3 } } };
  await buildResearchReads(env, log, NOW);
  let read = (await getResearchReads(env)).reads.m1;
  assert.deepEqual([read.depth, read.event, read.surface], ['full', null, null], 'no tournament is said rather than last week\'s');
  // Another pair's fixture names the Bogota event: the book's name finds it, with its court and country.
  await env.POTD_KV.put(FX, JSON.stringify({ at: NOW, rows: { [fixtureKey('atp', 50, 51)]: [22400, 'Bogota Challenger', 2, 'Clay', 'COL', 1, '2026-11-29'] } }));
  await buildResearchReads(env, log, NOW, { force: true });
  read = (await getResearchReads(env)).reads.m1;
  assert.deepEqual([read.event, read.surface], [{ name: 'Bogota Challenger', country: 'COL', tier: 1 }, 'clay']);
});

test('a match below the tours has its score read from the results on file, turned to the board\'s player A first', async () => {
  const { lowerScores, rebuildRatings } = await import('../worker/src/tennis-research.js');
  forgetResearchTables();
  const env = makeEnv();
  const start = Date.parse('2026-11-28T10:00:00Z');
  await storeMatches(env, [
    { id: 'atp:1', tour: 'atp', day: '2026-11-28', wId: 2, wName: 'Dos Beta', lId: 1, lName: 'Uno Alfa', score: '6-4 3-6 7-5' },
    { id: 'atp:0', tour: 'atp', day: '2026-10-02', wId: 1, wName: 'Uno Alfa', lId: 2, lName: 'Dos Beta', score: '6-1 6-1' }, // an older meeting is not this match
    { id: 'atp:2', tour: 'atp', day: '2026-11-28', wId: 3, wName: 'Tres Gama', lId: 4, lName: 'Cuatro Delta', score: '6-2 2-0', kind: 'ret' },
  ]);
  assert.equal((await lowerScores(env, [{ id: 'lower:9', tour: 'atp', a: 'Uno Alfa', b: 'Dos Beta', start }])).size, 0, 'no ratings yet: no player to place');
  await rebuildRatings(env, NOW, 180);
  const got = await lowerScores(env, [
    { id: 'lower:9', tour: 'atp', a: 'Uno Alfa', b: 'Dos Beta', start },
    { id: 'lower:8', tour: 'atp', a: 'Tres Gama', b: 'Cuatro Delta', start },
    { id: 'lower:7', tour: 'atp', a: 'Uno Alfa', b: 'Tres Gama', start }, // never played
    { id: 'lower:6', tour: 'atp', a: 'Uno Alfa', b: 'Nobody Known', start },
  ]);
  assert.deepEqual(got.get('lower:9'), { winner: 'b', sets: [[4, 6], [6, 3], [5, 7]], ret: false });
  assert.deepEqual(got.get('lower:8'), { winner: 'a', sets: [[6, 2], [2, 0]], ret: true });
  assert.deepEqual([got.has('lower:7'), got.has('lower:6')], [false, false]);
  assert.equal((await lowerScores({ POTD_KV: env.POTD_KV }, [{ id: 'x', tour: 'atp', a: 'Uno Alfa', b: 'Dos Beta', start }])).size, 0, 'no database: nothing');
});

test('a walk back stopped mid-span at the day\'s reserve steps aside for the day\'s own results, and keeps its place', async () => {
  const { RESEARCH_RESERVE, RESEARCH_STATE_KEY: STATE } = await import('../worker/src/tennis-research.js');
  forgetResearchTables();
  const env = makeEnv();
  // Every week back runs to three pages, so the reserve is reached with a span part read.
  const row = (job, n) => sent(`${job.tour}${job.to}${n}`, job.to, [1, 'Uno Alfa'], [2, 'Dos Beta'], '6-4 6-4');
  const src = source({ pages: (job) => (job.kind === 'fixtures' ? [[]] : job.kind === 'back' ? [[row(job, 1)], [row(job, 2)], [row(job, 3)]] : [[row(job, 0)]]) });
  const tick = (ms) => runResearchTick(env, NOW + ms, { deps: { fetchPage: src.fetchPage, noRest: true } });
  let last = null;
  for (let i = 0; i < 40; i++) last = await tick(i * 60e3);
  assert.equal(src.calls.length, RESEARCH_DAILY - RESEARCH_RESERVE);
  assert.match(last.reason, /kept for today's results and fixtures/);
  const stopped = JSON.parse(await env.POTD_KV.get(STATE)).job;
  assert.deepEqual([stopped.kind, stopped.page > 1], ['back', true], 'stopped part way through a week');
  // Eight hours on: the day's results are read, both tours, ahead of the span that was in hand.
  const a = await tick(8.5 * 3600e3); const b = await tick(8.5 * 3600e3 + 60e3);
  assert.deepEqual([a.kind, a.tour, b.kind, b.tour], ['fresh', 'atp', 'fresh', 'wta']);
  // By then tomorrow's fixtures are open too: they are read, and then the span, still where it was, waits again for tomorrow's calls.
  let after = null; const between = [];
  for (let i = 2; i < 8; i++) { after = await tick(8.5 * 3600e3 + i * 60e3); if (after.skipped) break; between.push(after.kind); }
  assert.ok(between.every((k) => k === 'fixtures'), between.join(','));
  assert.match(after.reason, /kept for today/);
  const st = JSON.parse(await env.POTD_KV.get(STATE));
  assert.deepEqual([st.job, st.paused?.kind, st.paused?.page, st.paused?.from], [null, 'back', stopped.page, stopped.from]);
  // The next day it is taken up at the page it had reached, not from the first.
  const calls = src.calls.length;
  let next = null;
  for (let i = 0; i < 8 && !(next?.kind === 'back'); i++) next = await tick(24 * 3600e3 + i * 60e3);
  assert.deepEqual([next.kind, next.from, next.page], ['back', stopped.from, stopped.page]);
  assert.ok(src.calls.length > calls);
});
