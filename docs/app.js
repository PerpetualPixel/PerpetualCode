/**
 * Pixel Pick — UI layer.
 *
 * Responsibilities kept deliberately thin: fetch the odds pool, hand it to the
 * engine, render what comes back, and persist history. All betting logic lives
 * in engine.js so it can be tested without a browser.
 */

// Redirect the OLD GitHub Pages URL of this repo (perpetualpixel.github.io/
// PerpetualCode/) to perpetualpicks.com. Only that one path: the same site is
// also served as a read-only mirror at perpetualpixel.github.io/PixelPicks/
// (the PixelPicks repo's Pages workflow copies docs/ there), and localhost
// development must not bounce either. Every page link in docs/ is relative
// for the same reason — the site has to work from a sub-path as well as from
// the root of its own domain.
if (window.location.hostname === 'perpetualpixel.github.io'
    && window.location.pathname.startsWith('/PerpetualCode/')) {
  window.location.href = 'https://perpetualpicks.com'
    + window.location.pathname.slice('/PerpetualCode'.length) + window.location.search;
}

import { CONFIG } from './config.js';
import { DEMO_EVENTS } from './demo.js';
import { teamLogoUrl, espnAbbr, soccerTeamId } from './team-logos.js';
import { leagueIconSvg } from './league-icons.js';
import { sortTrends, sortQuotes, bestQuote, attachSeries, hitFlags, nflWeek, legScore, parlayDecimal, isAltLine, suggestedUnits, winLikelihood, livePace, PICKEM_WORDS, pickemOf } from './trends.js';
import { enhanceSelect } from './custom-select.js';
import { BUILD_INFO } from './version.js';
import { safeUrl } from './safe-url.js';
import { hardRockCombined, prizePicksCombined, combinedSlipLink, phoneSlipLink, isPhone, pickText, withState, needsState, cleanState, US_STATES, opensInBrowser, stateSite, isFanduelBare } from './book-links.js';
import { groupLiveSlips, slipNumbers, slipKey, parseLiveHash } from './live-slips.js';
import { boardLegs, builderView, toggleLeg, sortBoard, BOARD_SORTS, BUILDER_MAX_LEGS } from './live-builder.js';
import { checkable as flagCheckable, nextFlagBatch, pickTicket, leftOutText, flaggedText, FLAG_ROUNDS, FLAG_TTL_MS } from './parlay-flags.js';
import { summarizePicks, gradePick } from './learning.js';
import { liveSetsLabel } from './tennis-results.js';
import {
  RULES,
  SPORTSBOOKS,
  pricedBooks,
  analyze,
  topPicks,
  explain,
  explainExtensive,
  formatAmerican,
  confidenceColor,
  bookOffers,
  bookIdFor,
  impliedProb,
  americanToDecimal,
  decimalToAmerican,
  suggestedStake,
  scoreCandidate,
  isNflPreseasonKey,
  QUALITATIVE,
} from './engine.js';
import {
  tennisQualitativeSignal,
  teamQualitativeSignal,
  supportsQualitativeSignal,
  tennisUnderdogBlocked,
} from './qualitative.js';
import { parseLeg as parseSlipLeg, parseSlipText, parseAmerican as parseSlipAmerican, checkSlip, CATEGORY_LABEL as SLIP_CATEGORY_LABEL, TICKET_TYPES as SLIP_TICKET_TYPES } from './slip-check.js';
import { VIABILITY_LABEL } from './slip-viability.js';
import { parlaySnapshot, applyParlaySnapshot, cleanParlayStore, withParlaySlot, PARLAY_SLOTS, passesHitBars, l20Floor, hitBarText, nextMinScore } from './parlay-presets.js';
import { playbookText, playbookKey, playbookUserId, discordChannelUrl, cleanPlaybookLink, PLAYBOOK_SITE } from './playbook.js';
import { ticketAtBooks, ticketBookRows, bookWayNote } from './book-ways.js';
import { hitFlags as slipHitFlags } from './trends.js';
import { lineFlags, lineVerdict, looksTooGood } from './line-check.js';
import { RESULT_SIDES, RESULT_SPORTS, RESULT_BUCKETS, resultEntries, countedResults, summarize, bucketize, unitTicks } from './results.js';
import {
  auditLegs,
  MODE_SLATE,
  MODE_PARLAY,
  NO_READ,
  isTakeSide,
  isFadeSide,
} from './tail-fade.js';
import {
  fetchCapperConsensus,
  capperConsensusSignal,
  surnamesMatch,
  consensusRecord,
  consensusRescore,
  fightConsensusRecord,
  fightConsensusComments,
  fightCancelled,
  bestValueStraight,
  upgradeToValueStraight,
  cachedConsensusFeed,
  MMA_CONSENSUS_SWING,
} from './capper-consensus.js';
import {
  fetchGridironFeed,
  cachedGridironFeed,
  findGridironGame,
  gridironSignal,
  gridironRecord,
  gameGridironRecord,
  blendGridironSignal,
  isFootball,
} from './gridiron.js';
import {
  buildInsights,
  insightTexts,
  insightsByTier,
  isTennis,
  isMma,
  resolveMmaFighters,
  isUfcDebut,
  finishSummary,
  vulnerabilitySummary,
  fighterActivityByYear,
  fighterRoundsEnded,
  dataReliability,
  commonOpponents,
  tennisSurfaceFilters,
  tennisRecentForm,
  tennisHeadToHead,
} from './insights.js';

/* Handle for the Sport filter's themed dropdown, so
   renderTrackerSportFilterOptions can tell it the option list changed.
   Declared here rather than at its assignment further down: that sits
   below the function that reads it, and a `const` there would leave the
   reference in the temporal dead zone if anything ever rendered the
   tracker during module evaluation. */
let enhancedSportFilter = null;

/* The tracked-data reset: everything the app tracked before this ET date is
   the previous era, shown only behind the dashboard's Archive toggle; the
   live record starts here. A display boundary, not a data change — nothing
   is deleted, the worker's history endpoints still return both eras and this
   is where they're split.

   Moved from 2026-08-21 to 2026-09-01 (2026-09-02 direction), to
   2026-09-25 (2026-09-24 direction), and to 2026-10-20 (2026-10-20
   direction: "a tracking archive starting today"): the boards narrowed to
   NFL, NHL, NBA and MMA, two-leg tickets of low-level lines ranked locks
   first, a Play of the Day every day, and NBA and NHL props from opening
   week all landed on 2026-10-20, so the live record starts with the first
   plays made entirely under them. Everything before — three earlier eras —
   is archived. The old boundaries are why this is a constant rather than
   a hardcoded date in each filter — moving the era is meant to be one
   edit. */
const TRACKING_EPOCH = '2026-10-20';
// The same boundary as an instant: midnight ET on the reset date (EDT,
// UTC-4) — for records keyed by timestamp (ladder runs) rather than by ET
// dateKey.
const TRACKING_EPOCH_MS = Date.parse('2026-10-20T04:00:00Z');
/** Which side of the reset a dateKey-carrying record falls on. */
function inTrackingEra(record, era) {
  const key = record?.dateKey ?? record?.date ?? '';
  return era === 'archive' ? key < TRACKING_EPOCH : key >= TRACKING_EPOCH;
}

const BANKROLL_KEY = 'pixelpick.bankroll.v1';
const SLATE_LEAGUE_KEY = 'pixelpick.slateLeague.v2';
const PIXEL_SORT_KEY = 'pixelpick.sort.v1';
const DAY_FILTER_KEY = 'pixelpick.dayFilter.v1';
// The Tracking Dashboard's user-dragged width in px, or null for its default
// (fills the viewport). Only ever set by actually dragging the resize
// handle — there's no other UI that writes to this.
const LEARNING_PANEL_WIDTH_KEY = 'pixelpick.learningPanelWidth.v1';
const LEARNING_PANEL_MIN_WIDTH = 320;
// 1-2% of bankroll per unit is the standard range a flat-staking bettor
// works from; 2% is the more conservative, more commonly cited end of it —
// used here as the default recommendation when the user hasn't set their own.
const RECOMMENDED_UNIT_PCT = 0.02;

/**
 * The leagues the app always keeps loaded. Tennis has no single sport
 * key — the Odds API keys it per tournament (tennis_atp_canadian_open this
 * week, something else next) — so ATP/WTA start with an empty key list and
 * get populated from the catalogue once it loads (see
 * populateDynamicGroups). NFL preseason is the same shape for a different
 * reason: its key only exists while preseason is actually running, so it's
 * discovered rather than hardcoded, and the group simply stays empty (and
 * renders nothing) the rest of the year.
 * Everything else already has one stable key.
 */
/* The site covers four leagues (2026-10-19 direction: "hone down to just
   MMA, hockey, NFL and upcoming NBA games"): every other group below is
   `hidden` — kept so saved preferences, key discovery and the tennis
   clustering still resolve, never fetched and never shown. Bringing one
   back is one flag. Order here is the chip order. */
const LEAGUE_GROUPS = [
  { id: 'nfl', label: 'NFL', keys: ['americanfootball_nfl'] },
  { id: 'nba', label: 'NBA', keys: ['basketball_nba'] },
  { id: 'nhl', label: 'NHL', keys: ['icehockey_nhl'] },
  { id: 'mma', label: 'MMA', keys: ['mma_mixed_martial_arts'] },
  { id: 'mlb', label: 'MLB', keys: ['baseball_mlb'], hidden: true },
  // Full Slate only — never Pixel's Picks or Play of the Day (see
  // isNflPreseason in docs/engine.js). seasonal:true hides the group
  // entirely whenever its discovered key list is empty, which is most of
  // the year: unlike ATP/WTA (also key-discovered, but live nearly
  // year-round), preseason runs about four weeks, and a permanent
  // "NFL Pre: 0 games" token would read as broken rather than out of season.
  { id: 'nflpre', label: 'NFL Pre', keys: [], seasonal: true, hidden: true },
  // Labelled NCAAF, not "NCAA": it sits in the same picker as NCAAB, and
  // the bare "NCAA" read as ambiguous next to it. Id stays `ncaa` — that's
  // what saved league preferences are keyed on.
  { id: 'ncaa', label: 'NCAAF', keys: ['americanfootball_ncaaf'], hidden: true },
  { id: 'atp', label: 'ATP', keys: [], hidden: true },
  { id: 'wta', label: 'WTA', keys: [], hidden: true },
  { id: 'wnba', label: 'WNBA', keys: ['basketball_wnba'], hidden: true },
  { id: 'mls', label: 'MLS', keys: ['soccer_usa_mls'], hidden: true },
  // offSeason:true only affects this client-side tab: refreshAllLeagues()
  // skips the key and renderFullSlate() shows "coming soon" instead of
  // fetching. NHL and NBA are in season (2026-10-21 direction: "NBA should
  // be lit up and have the games pulled. NHL as well") and tracked
  // server-side (FIXED_SPORT_KEYS in worker/src/tracking.js). NCAAB has
  // never been wired into tracking; it stays a hidden placeholder.
  { id: 'ncaab', label: 'NCAAB', keys: ['basketball_ncaab'], offSeason: true, hidden: true },
];
const LEAGUE_GROUP_BY_ID = new Map(LEAGUE_GROUPS.map((g) => [g.id, g]));

/* Sport glyphs for the league chip row now live in ./league-icons.js — see
   leagueIconSvg's import above. The chips pair that glyph with the group's
   own text label, which is what actually distinguishes leagues sharing a
   sport (ATP/WTA, NBA/WNBA/NCAAB, NFL/NCAAF). The underlying select is
   still the source of truth for the selection itself. */

/**
 * Fill the key lists of every league group whose sport keys aren't stable
 * year-round, from whatever the catalogue currently says is live: ATP/WTA
 * (keyed per tournament, so they change weekly) and NFL preseason (keyed
 * separately from the regular season, and only present while preseason is
 * running). A group with nothing matching is left with an empty key list;
 * whether that hides it is a separate question the `seasonal` flag answers
 * (see visibleLeagueGroups).
 */
function populateDynamicGroups() {
  const atp = LEAGUE_GROUP_BY_ID.get('atp');
  const wta = LEAGUE_GROUP_BY_ID.get('wta');
  const nflPre = LEAGUE_GROUP_BY_ID.get('nflpre');
  atp.keys = state.catalogue.filter((s) => s.key.startsWith('tennis_atp_')).map((s) => s.key);
  wta.keys = state.catalogue.filter((s) => s.key.startsWith('tennis_wta_')).map((s) => s.key);
  nflPre.keys = state.catalogue.filter((s) => isNflPreseasonKey(s.key)).map((s) => s.key);
}

/**
 * The league groups worth rendering right now. Only `seasonal` groups are
 * ever hidden, and only when key discovery found nothing for them — every
 * other group (including off-season NBA/NCAAB, which say so explicitly)
 * stays put, so the row doesn't reshuffle as game counts move.
 */
function visibleLeagueGroups() {
  return LEAGUE_GROUPS.filter((g) => !g.hidden && (!g.seasonal || g.keys.length > 0));
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function isMmaSportKey(sportKey) {
  return LEAGUE_GROUP_BY_ID.get('mma').keys.includes(sportKey);
}

/** YYYY-MM-DD in America/New_York for a given instant — string comparison
 * sidesteps DST-offset math entirely (the same convention this app's own
 * worker-side etDate() already uses server-side), the only reliable way to
 * determine "which ET calendar day" without a full timezone-aware date
 * library. */
function etDateString(ms) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const parts = Object.fromEntries(fmt.formatToParts(ms).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** A plain Date for the ET calendar day 'yesterday'/'today'/'tomorrow'
 * falls on — used only to render the toggle labels ("Tomorrow (Aug 9)") in
 * the viewer's own locale. The actual day filtering (withinDayFilter) never
 * uses this; it compares ET calendar-date strings directly. */
function etDayLabelDate(which) {
  const targetMs = Date.now() + (which === 'tomorrow' ? ONE_DAY_MS : which === 'yesterday' ? -ONE_DAY_MS : 0);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const parts = Object.fromEntries(fmt.formatToParts(targetMs).map((p) => [p.type, p.value]));
  return new Date(+parts.year, +parts.month - 1, +parts.day);
}

/**
 * Whether a game belongs on the board under the current Today/Tomorrow
 * toggle, compared by real ET calendar date — not the viewer's own local
 * timezone, and not a millisecond range that would need DST-offset math to
 * get right. "Today" means the same thing for every user regardless of
 * where they're browsing from, matching every other ET-day boundary this
 * app already uses server-side.
 *
 * MMA is the one exception: cards are announced and sell tickets weeks out,
 * so it keeps its own longer horizon rather than being scoped to a single
 * day like every other league — but only for a fight that hasn't happened
 * yet. `isFinished` narrows that: a finished fight has no ambiguity about
 * which day it belongs to, so it still respects Today/Tomorrow once it's
 * over (otherwise a many-day-old completed fight, still returned by
 * /scores' several-day lookback, would leak into "today's" Finished tab
 * indefinitely).
 *
 * Tennis used to get this same exemption, unconditionally — a single round
 * routinely spans two calendar days, and the reasoning was that hiding
 * "tomorrow's" half of a round that's really one contiguous slate was worse
 * than showing it under the wrong toggle. In practice that meant Today and
 * Tomorrow showed the exact same full set of tennis matches regardless of
 * which was selected, defeating the point of the toggle entirely. Removed
 * per explicit request: Today now genuinely means today's matches, Tomorrow
 * means tomorrow's. A next-round matchup not yet drawn simply isn't in the
 * odds feed yet — there's no "TBD" placeholder to manufacture for it, the
 * same honest "no data yet" this app already prefers everywhere else over
 * guessing.
 */
/**
 * Sports that play about one day a week, so a strict calendar-day match
 * hides the entire sport for most of the week.
 *
 * College football is overwhelmingly a Saturday sport: browsing the slate on
 * a Thursday, Saturday's games are two days out, past even "Tomorrow", so
 * the Full Slate showed no college football at all for four or five days out
 * of every seven (confirmed live, 2026-08-27). MMA already carries exactly
 * this exemption below and for exactly this reason — a card is a weekly
 * event, not a daily fixture — so this is that same precedent applied to the
 * other sport with the same cadence, not a new idea.
 *
 * NFL is here for the same reason: it plays Sunday plus a Thursday and a
 * Monday game, so five days out of seven a strict day match showed an empty
 * NFL slate. Preseason is matched by pattern rather than listed, because The
 * Odds API keys it separately and only while preseason is live (see
 * populateDynamicGroups) — a fixed Set could never catch it.
 */
const WEEKLY_SPORT_KEYS = new Set(['americanfootball_ncaaf', 'americanfootball_nfl']);

/** A sport that plays about one day a week, so an exact-day match hides it most of the time. */
function isWeeklySportKey(sportKey) {
  return WEEKLY_SPORT_KEYS.has(sportKey) || isNflPreseasonKey(sportKey);
}

function withinDayFilter(commenceMs, sportKey, isFinished = false) {
  // Upcoming games in a weekly sport ignore the day toggle entirely so the
  // whole slate is browsable; FINISHED ones still respect it, so "Yesterday"
  // keeps meaning yesterday's results rather than every result on file.
  if (!isFinished && (isMmaSportKey(sportKey) || isWeeklySportKey(sportKey))) return true;
  const targetMs = Date.now()
    + (state.dayFilter === 'tomorrow' ? ONE_DAY_MS : state.dayFilter === 'yesterday' ? -ONE_DAY_MS : 0);
  return etDateString(commenceMs) === etDateString(targetMs);
}

/**
 * A tracked pick's raw sport key (e.g. 'tennis_wta_canadian_open',
 * 'baseball_mlb') mapped to its League Group label ('WTA', 'MLB') for the
 * tracker's sport filter. Pattern-matches tennis and NFL preseason rather
 * than checking the live ATP/WTA/nflpre group's keys — those are only
 * populated while their tournament/season is actually live in the current
 * catalogue (see populateDynamicGroups), so a historical pick's key, or one
 * viewed in a session that hasn't fetched the catalogue yet, is often not
 * in the current group at all. Without this, the filter fell through to
 * showing the raw sport key itself ("americanfootball_nfl_preseason")
 * instead of a real label.
 */
function sportGroupLabel(sportKey) {
  if (sportKey.startsWith('tennis_atp_')) return 'ATP';
  if (sportKey.startsWith('tennis_wta_')) return 'WTA';
  if (isNflPreseasonKey(sportKey)) return 'NFL Pre';
  const group = LEAGUE_GROUPS.find((g) => g.keys.includes(sportKey));
  return group ? group.label : sportKey;
}

function renderDayToggle() {
  const dateChip = (d) => `(${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })})`;
  el.tomorrowDateLabel.textContent = dateChip(etDayLabelDate('tomorrow'));
  el.yesterdayDateLabel.textContent = dateChip(etDayLabelDate('yesterday'));
  el.dayFilterYesterday.classList.toggle('is-active', state.dayFilter === 'yesterday');
  el.dayFilterYesterday.setAttribute('aria-pressed', String(state.dayFilter === 'yesterday'));
  el.dayFilterToday.classList.toggle('is-active', state.dayFilter === 'today');
  el.dayFilterToday.setAttribute('aria-pressed', String(state.dayFilter === 'today'));
  el.dayFilterTomorrow.classList.toggle('is-active', state.dayFilter === 'tomorrow');
  el.dayFilterTomorrow.setAttribute('aria-pressed', String(state.dayFilter === 'tomorrow'));
}

function setDayFilter(which) {
  if (state.dayFilter === which) return;
  state.dayFilter = which;
  saveJSON(DAY_FILTER_KEY, which);
  // Yesterday's games are all finished by definition, so landing there with
  // the Upcoming filter would always show an empty board — auto-switch the
  // state toggle to match (and back to Upcoming when returning to a live
  // day, the setting almost everyone means there).
  if (which === 'yesterday' && state.slateGameFilter !== 'finished') {
    state.slateGameFilter = 'finished';
    renderSlateStateToggle();
  } else if (which !== 'yesterday' && state.slateGameFilter !== 'upcoming') {
    state.slateGameFilter = 'upcoming';
    renderSlateStateToggle();
  }
  renderDayToggle();
  renderSlateLeagueOptions();
  if (state.candidates.length || state.rawEvents.length) {
    renderFullSlate();
    // Pixel's Picks is a fixed daily set locked server-side (see
    // loadPixelPicks()) — it doesn't have a Today/Tomorrow of its own to
    // re-rank into, so switching the toggle doesn't touch it.
    refreshQualitativeSignals(); // fire-and-forget — re-enriches the newly-visible day
  }
}

function renderSlateStateToggle() {
  el.slateStateUpcoming.classList.toggle('is-active', state.slateGameFilter === 'upcoming');
  el.slateStateUpcoming.setAttribute('aria-pressed', String(state.slateGameFilter === 'upcoming'));
  el.slateStateFinished.classList.toggle('is-active', state.slateGameFilter === 'finished');
  el.slateStateFinished.setAttribute('aria-pressed', String(state.slateGameFilter === 'finished'));
}

function setSlateGameFilter(which) {
  if (state.slateGameFilter === which) return;
  state.slateGameFilter = which;
  renderSlateStateToggle();
  if (state.candidates.length || state.rawEvents.length) renderFullSlate();
}

// MLB team name to abbreviation mapping
const MLB_ABBR_MAP = {
  'Los Angeles Angels': 'LAA',
  'Baltimore Orioles': 'BAL',
  'Boston Red Sox': 'BOS',
  'New York Yankees': 'NYY',
  'Tampa Bay Rays': 'TB',
  'Toronto Blue Jays': 'TOR',
  'Chicago White Sox': 'CHW', // ESPN's own slug, not the common "CWS" abbreviation — confirmed live (cws -> 400, chw -> 200)
  'Cleveland Guardians': 'CLE',
  'Detroit Tigers': 'DET',
  'Kansas City Royals': 'KC',
  'Minnesota Twins': 'MIN',
  'Houston Astros': 'HOU',
  'Texas Rangers': 'TEX',
  'Los Angeles Dodgers': 'LAD',
  'Oakland Athletics': 'ATH', // relocated for the 2026 season; ESPN's own slug moved from "oak" to "ath" (confirmed live: oak -> 400, ath -> 200)
  'Athletics': 'ATH', // some odds feeds already dropped the city name post-relocation
  'Seattle Mariners': 'SEA',
  'Arizona Diamondbacks': 'ARI',
  'Colorado Rockies': 'COL',
  'San Diego Padres': 'SD',
  'San Francisco Giants': 'SF',
  'Atlanta Braves': 'ATL',
  'Miami Marlins': 'MIA',
  'New York Mets': 'NYM',
  'Philadelphia Phillies': 'PHI',
  'Washington Nationals': 'WSH',
  'Chicago Cubs': 'CHC',
  'Cincinnati Reds': 'CIN',
  'Milwaukee Brewers': 'MIL',
  'Pittsburgh Pirates': 'PIT',
  'St. Louis Cardinals': 'STL',
};

function getTeamAbbr(teamName) {
  if (!teamName) return 'UNKNOWN';
  // Try direct map first
  if (MLB_ABBR_MAP[teamName]) return MLB_ABBR_MAP[teamName];
  // If already an abbreviation (2-3 chars), return as is
  if (teamName.length <= 3) return teamName.toUpperCase();
  // Extract from team name (last 3 chars or last word)
  return teamName.split(' ').pop().slice(0, 3).toUpperCase();
}

// MLB Stats display — labels shown for each stat key, in display order.
// Direction (higher/lower is better) is decided server-side (see
// worker/src/mlb-stats.js's HIGHER_IS_BETTER); the client just renders
// whatever rank the server already computed against the real league.
const MLB_OFFENSE_LABELS = {
  battingAvg: 'Batting Avg', obpSlugging: 'OBP+SLG%', rbi: 'RBI', strikeouts: 'Strikeouts',
  runs: 'Runs', stolenBases: 'Stolen Bases', doubles: 'Doubles', hits: 'Hits',
  triples: 'Triples', walks: 'Walks', homeRuns: 'Home Runs',
};
const MLB_DEFENSE_LABELS = {
  era: 'ERA', whip: 'WHIP', strikeoutsPitching: 'Strikeouts', fieldingPercentage: 'Fielding %', errors: 'Errors',
};
const MLB_THREE_DECIMAL_STATS = new Set(['battingAvg', 'obpSlugging', 'fieldingPercentage']);
const MLB_TWO_DECIMAL_STATS = new Set(['era', 'whip']);

function formatMlbStatValue(key, value) {
  if (value == null) return '—';
  if (MLB_THREE_DECIMAL_STATS.has(key)) return value.toFixed(3);
  if (MLB_TWO_DECIMAL_STATS.has(key)) return value.toFixed(2);
  return Math.round(value).toLocaleString();
}

function ordinal(n) {
  if (n == null) return '—';
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const suffix = ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
}

/** The panel's currently-loaded data, so the Offense/Defense and schedule tabs can re-render without re-fetching. Reset each time showTeamStats() opens a new matchup. */
let currentMlbStats = null;

// MLB Stats display — fetches both teams' real ESPN-backed stats via the
// worker, opens the panel with a loading state, and shows a clear error
// rather than doing nothing if the fetch fails (the original bug report).
async function showTeamStats(awayTeam, homeTeam, awayAbbr, homeAbbr) {
  const awayAbbrev = awayAbbr ? getTeamAbbr(awayAbbr) : getTeamAbbr(awayTeam);
  const homeAbbrev = homeAbbr ? getTeamAbbr(homeAbbr) : getTeamAbbr(homeTeam);

  el.statsTitle.textContent = `${awayTeam} @ ${homeTeam}`;
  el.statsBody.innerHTML = `<p class="empty">Loading stats…</p>`;
  el.statsPanel.hidden = false;
  el.scrim.hidden = false;

  if (!CONFIG.WORKER_URL) {
    el.statsBody.innerHTML = `<p class="empty">Team stats aren't available in demo mode.</p>`;
    return;
  }

  try {
    // Each call also sends the opponent so the worker can resolve the
    // specific upcoming matchup and return both teams' starting pitcher —
    // cheap either way (same schedule fetch h2h would need), so it's sent
    // on this initial load rather than gated behind another tab click.
    const fetchTeam = (abbr, opponentAbbr) => {
      const url = new URL('/mlb-stats', CONFIG.WORKER_URL);
      url.searchParams.set('team', abbr);
      url.searchParams.set('opponent', opponentAbbr);
      return fetch(url, { headers: { Accept: 'application/json' } }).then((r) => {
        if (!r.ok) throw new Error(`mlb-stats returned ${r.status}`);
        return r.json();
      });
    };
    const [awayData, homeData] = await Promise.all([
      fetchTeam(awayAbbrev, homeAbbrev),
      fetchTeam(homeAbbrev, awayAbbrev),
    ]);

    currentMlbStats = {
      awayTeam, homeTeam, awayAbbrev, homeAbbrev, awayData, homeData,
      category: 'offense', scheduleTab: 'away', headToHead: undefined,
      startingPitchers: awayData.startingPitchers ?? homeData.startingPitchers ?? null,
      pitcherOutings: {},
    };
    renderMlbStatsPanel();
  } catch {
    el.statsBody.innerHTML = `<p class="empty">Couldn't load stats for this matchup right now.</p>`;
  }
}

function renderMlbStatsPanel() {
  const d = currentMlbStats;
  if (!d) return;
  el.statsBody.innerHTML = `
    <div class="stats-matchup"><h3>${esc(d.awayTeam)} @ ${esc(d.homeTeam)}</h3></div>
    ${d.startingPitchers && (d.startingPitchers.away || d.startingPitchers.home) ? `
    <div class="stats-section">
      <h4>Starting Pitchers</h4>
      ${renderMlbStartingPitchers(d)}
    </div>` : ''}
    <div class="stats-section">
      <h4>Situational Results</h4>
      ${renderMlbSituational(d)}
    </div>
    <div class="stats-section">
      <h4>Team Stats</h4>
      ${renderMlbTeamStats(d)}
    </div>
    <div class="stats-section">
      <h4>Recent Schedule</h4>
      ${renderMlbScheduleSection(d)}
    </div>
  `;
}

const MLB_PITCHER_STAT_LABELS = { era: 'ERA', whip: 'WHIP', ip: 'IP', hits: 'H', strikeouts: 'K', walks: 'BB' };
const MLB_PITCHER_TWO_DECIMAL_STATS = new Set(['era', 'whip']);

function formatPitcherStat(key, value) {
  if (value == null) return '—';
  if (MLB_PITCHER_TWO_DECIMAL_STATS.has(key)) return value.toFixed(2);
  return String(value);
}

/**
 * Both teams' confirmed/probable starter, side by side — a side with nothing
 * announced yet ("TBD") is simply omitted rather than showing an empty card,
 * same convention as every other data gap in this panel.
 */
function renderMlbStartingPitchers(d) {
  const pitchers = [
    { side: 'away', pitcher: d.startingPitchers.away },
    { side: 'home', pitcher: d.startingPitchers.home },
  ];

  const pitcherCard = (side, pitcher) => {
    if (!pitcher) return `<div class="pitcher-card"><p class="empty">TBD</p></div>`;
    const record = pitcher.wins != null && pitcher.losses != null ? `${pitcher.wins}-${pitcher.losses}` : '—';
    const expanded = d.pitcherOutings[pitcher.playerId] !== undefined;
    // Label-over-value cells in two 3-across rows (ERA/WHIP/IP, H/K/BB) —
    // the reference layout's compact grid, which two cards fit side by side
    // even on a phone, unlike the old one-stat-per-row list.
    const cells = Object.entries(MLB_PITCHER_STAT_LABELS).map(([key, label]) => `
      <div class="pitcher-cell">
        <span class="pitcher-cell-label">${label}</span>
        <span class="pitcher-cell-value">${esc(formatPitcherStat(key, pitcher[key]))}</span>
      </div>`).join('');
    return `
      <div class="pitcher-card">
        <div class="pitcher-head">
          <span class="pitcher-name">${esc(pitcher.name)}</span>
          <span class="pitcher-meta">${record}${pitcher.jersey ? `, #${esc(pitcher.jersey)}` : ''}${pitcher.throws ? ` <span class="pitcher-hand">${esc(pitcher.throws)}HP</span>` : ''}</span>
        </div>
        <div class="pitcher-cells">${cells}</div>
        <button type="button" class="pitcher-outings-toggle" data-pitcher-outings="${side}" data-player-id="${esc(pitcher.playerId)}">
          ${expanded ? 'Hide' : 'Past 5 Outings ›'}
        </button>
      </div>`;
  };

  // Outings render full-width below both cards, not nested in the half-width
  // side-by-side grid — a 7-column per-outing line needs the room, and the
  // reference layout shows it as its own drop-down panel too.
  const expandedOutings = pitchers
    .filter(({ pitcher }) => pitcher && d.pitcherOutings[pitcher.playerId] !== undefined)
    .map(({ pitcher }) => `
      <div class="pitcher-outings-block">
        <h5>${esc(pitcher.name)}: Past 5 Outings</h5>
        ${renderMlbPitcherOutings(d.pitcherOutings[pitcher.playerId])}
      </div>`)
    .join('');

  return `
    <div class="pitcher-grid">
      ${pitcherCard('away', d.startingPitchers.away)}
      ${pitcherCard('home', d.startingPitchers.home)}
    </div>
    ${expandedOutings}`;
}

function renderMlbPitcherOutings(outings) {
  if (outings === null) return `<p class="empty">Loading…</p>`;
  if (!outings.length) return `<p class="empty">No recent outings found.</p>`;
  return `<div class="schedule-table pitcher-outings">
    ${outings.map((o) => `
      <div class="schedule-row">
        <span class="schedule-game">${esc(o.atVs)} ${esc(o.opponent)}</span>
        <span class="schedule-result ${o.result === 'W' ? 'win' : 'loss'}">${o.result ? esc(o.result) : ''} ${o.score ? esc(o.score) : ''}</span>
        <span class="stat-value">${o.ip != null ? `${esc(String(o.ip))} IP` : '—'}</span>
        <span class="stat-value">${o.earnedRuns != null ? `${esc(String(o.earnedRuns))} ER` : '—'}</span>
        <span class="stat-value">${o.strikeouts != null ? `${esc(String(o.strikeouts))} K` : '—'}</span>
      </div>
    `).join('')}
  </div>`;
}

/** "64-54" -> winning/losing/neutral tone class for a situational bar. */
function recordTone(value) {
  const m = /^(\d+)\s*-\s*(\d+)/.exec(value ?? '');
  if (!m) return '';
  const wins = Number(m[1]);
  const losses = Number(m[2]);
  if (wins > losses) return 'is-winning';
  if (wins < losses) return 'is-losing';
  return '';
}

/**
 * Season/Last 10/venue-split rows as a mirrored side-by-side comparison —
 * away team's bar on the left, home's on the right, each bar tinted by
 * whether that record is winning or losing, per the reference layout. Built
 * mobile-first: two bars per row always fit, unlike the old two-column
 * stack that pushed the home team below the fold on a phone. No
 * Underdog/Favorite split, since no data source tracks a team's record by
 * whether it was favored.
 */
function renderMlbSituational(d) {
  const away = d.awayData.situational;
  const home = d.homeData.situational;
  if (!away && !home) return `<p class="empty">Situational data unavailable.</p>`;

  const bar = (value) => `<div class="sit-bar ${recordTone(value)}">${value ? esc(value) : '—'}</div>`;
  const row = (awayLabel, homeLabel, awayValue, homeValue) => `
    <div class="sit-row">
      <div class="sit-labels"><span>${esc(awayLabel)}</span><span>${esc(homeLabel)}</span></div>
      <div class="sit-bars">${bar(awayValue)}${bar(homeValue)}</div>
    </div>`;

  return `
    <div class="vs-head">
      <span class="vs-team">${esc(d.awayAbbrev)}</span>
      <span class="vs-team">${esc(d.homeAbbrev)}</span>
    </div>
    ${row('Season', 'Season', away?.season, home?.season)}
    ${row('Last 10', 'Last 10', away?.lastTen, home?.lastTen)}
    ${row('Away', 'Home', away?.away, home?.home)}`;
}

/** League rank -> chip tone: top third green, bottom third red, middle neutral — the reference layout's three-tone chips, not the old binary good/bad split at 15th. */
function rankTone(rank) {
  if (rank == null) return '';
  if (rank <= 10) return 'good';
  if (rank >= 21) return 'bad';
  return '';
}

/**
 * Both teams' season stats as ONE shared row per stat — away's rank chip
 * and value on the left, the stat name centered, home's value and rank chip
 * mirrored on the right, per the reference layout. This is the direct
 * side-by-side read the old two-independent-columns version never gave
 * (and, on a phone, those columns stacked so "comparison" meant scrolling
 * a full screen between the two teams' Batting Avg).
 */
function renderMlbTeamStats(d) {
  const category = d.category;
  const labels = category === 'offense' ? MLB_OFFENSE_LABELS : MLB_DEFENSE_LABELS;
  const awayStats = d.awayData.teamStats?.[category];
  const homeStats = d.homeData.teamStats?.[category];

  const rows = (!awayStats && !homeStats)
    ? `<p class="empty">Stats unavailable</p>`
    : Object.entries(labels).map(([key, label]) => {
        const a = awayStats?.[key];
        const h = homeStats?.[key];
        return `
          <div class="ts-row">
            <span class="ts-rank ${rankTone(a?.rank)}">${ordinal(a?.rank)}</span>
            <span class="ts-value">${formatMlbStatValue(key, a?.value)}</span>
            <span class="ts-label">${esc(label)}</span>
            <span class="ts-value">${formatMlbStatValue(key, h?.value)}</span>
            <span class="ts-rank ${rankTone(h?.rank)}">${ordinal(h?.rank)}</span>
          </div>`;
      }).join('');

  return `
    <div class="vs-head">
      <span class="vs-team">${esc(d.awayAbbrev)}</span>
      <span class="vs-team">${esc(d.homeAbbrev)}</span>
    </div>
    <div class="stats-tabs stats-tabs--pills">
      <button type="button" class="stats-tab ${category === 'offense' ? 'is-active' : ''}" data-mlb-category="offense">Offense</button>
      <button type="button" class="stats-tab ${category === 'defense' ? 'is-active' : ''}" data-mlb-category="defense">Defense</button>
    </div>
    <div class="ts-rows">${rows}</div>`;
}

function renderMlbScheduleSection(d) {
  const tab = d.scheduleTab;
  let body;
  if (tab === 'h2h') {
    body = d.headToHead === undefined
      ? `<p class="empty">Loading head-to-head…</p>`
      : renderMlbSchedule(d.headToHead);
  } else if (tab === 'home') {
    body = renderMlbSchedule(d.homeData.recentSchedule);
  } else {
    body = renderMlbSchedule(d.awayData.recentSchedule);
  }

  return `
    <div class="stats-tabs">
      <button type="button" class="stats-tab ${tab === 'away' ? 'is-active' : ''}" data-mlb-schedule-tab="away">${esc(d.awayTeam)}</button>
      <button type="button" class="stats-tab ${tab === 'h2h' ? 'is-active' : ''}" data-mlb-schedule-tab="h2h">Head-to-Head</button>
      <button type="button" class="stats-tab ${tab === 'home' ? 'is-active' : ''}" data-mlb-schedule-tab="home">${esc(d.homeTeam)}</button>
    </div>
    <div class="schedule-content">${body}</div>`;
}

function renderMlbSchedule(games) {
  if (!games || games.length === 0) return '<p class="empty">No games found.</p>';

  const resultClass = (text, winPrefix, lossPrefix) =>
    text?.startsWith(winPrefix) ? 'win' : text?.startsWith(lossPrefix) ? 'loss' : '';

  return `<div class="schedule-table">
    ${games.map((g) => `
      <div class="schedule-row">
        <span class="schedule-game">${esc(g.opponent)}</span>
        <span class="schedule-result ${g.result === 'W' ? 'win' : 'loss'}">${esc(g.result)} ${esc(g.score)}</span>
        <span class="schedule-ats ${resultClass(g.ats, 'W', 'L')}">${g.ats ? esc(g.ats) : '—'}</span>
        <span class="schedule-ou ${resultClass(g.ou, 'O', 'U')}">${g.ou ? esc(g.ou) : '—'}</span>
      </div>
    `).join('')}
  </div>`;
}

const el = {
  status: document.getElementById('status'),
  picks: document.getElementById('picks'),
  pixelSortRow: document.getElementById('pixelSortRow'),
  pixelSort: document.getElementById('pixelSort'),
  scrim: document.getElementById('scrim'),
  tailFadeToggle: document.getElementById('tailFadeToggle'),
  tailFadePanel: document.getElementById('tailFadePanel'),
  tailFadeClose: document.getElementById('tailFadeClose'),
  tailFadeText: document.getElementById('tailFadeText'),
  tailFadeDrop: document.getElementById('tailFadeDrop'),
  tailFadeFile: document.getElementById('tailFadeFile'),
  tailFadePreview: document.getElementById('tailFadePreview'),
  tailFadeSlatePick: document.getElementById('tailFadeSlatePick'),
  tailFadeLegs: document.getElementById('tailFadeLegs'),
  tailFadeAudit: document.getElementById('tailFadeAudit'),
  tailFadeResult: document.getElementById('tailFadeResult'),
  accountLink: document.getElementById('accountLink'),
  welcomeToast: document.getElementById('welcomeToast'),
  updateBanner: document.getElementById('updateBanner'),
  updateBannerRefresh: document.getElementById('updateBannerRefresh'),
  updateBannerDismiss: document.getElementById('updateBannerDismiss'),
  whatsNewHint: document.getElementById('whatsNewHint'),
  booksScrim: document.getElementById('booksScrim'),
  booksOnboard: document.getElementById('booksOnboard'),
  booksOnboardGrid: document.getElementById('booksOnboardGrid'),
  booksOnboardSave: document.getElementById('booksOnboardSave'),
  booksOnboardAll: document.getElementById('booksOnboardAll'),
  booksOnboardNote: document.getElementById('booksOnboardNote'),
  whatsNewHintClose: document.getElementById('whatsNewHintClose'),
  bankrollToggle: document.getElementById('bankrollToggle'),
  bankrollPanel: document.getElementById('bankrollPanel'),
  bankrollClose: document.getElementById('bankrollClose'),
  bankrollAmount: document.getElementById('bankrollAmount'),
  bankrollUnit: document.getElementById('bankrollUnit'),
  bankrollUnitHint: document.getElementById('bankrollUnitHint'),
  bankrollShowDollars: document.getElementById('bankrollShowDollars'),
  bankrollShowUnits: document.getElementById('bankrollShowUnits'),
  bankrollSubmit: document.getElementById('bankrollSubmit'),
  bankrollSubmitHint: document.getElementById('bankrollSubmitHint'),
  bankrollSyncStatus: document.getElementById('bankrollSyncStatus'),
  guideToggle: document.getElementById('guideToggle'),
  guidePanel: document.getElementById('guidePanel'),
  guideClose: document.getElementById('guideClose'),
  aboutToggle: document.getElementById('aboutToggle'),
  aboutPanel: document.getElementById('aboutPanel'),
  aboutClose: document.getElementById('aboutClose'),
  aboutVersion: document.getElementById('aboutVersion'),
  reportBugToggle: document.getElementById('reportBugToggle'),
  reportBugForm: document.getElementById('reportBugForm'),
  reportBugMessage: document.getElementById('reportBugMessage'),
  reportBugSubmit: document.getElementById('reportBugSubmit'),
  reportBugStatus: document.getElementById('reportBugStatus'),
  statsDrawer: document.getElementById('statsDrawer'),
  statsDrawerTitle: document.getElementById('statsDrawerTitle'),
  statsDrawerClose: document.getElementById('statsDrawerClose'),
  statsDrawerBody: document.getElementById('statsDrawerBody'),
  dayFilterBar: document.getElementById('dayFilterBar'),
  dayFilterYesterday: document.getElementById('dayFilterYesterday'),
  yesterdayDateLabel: document.getElementById('yesterdayDateLabel'),
  dayFilterToday: document.getElementById('dayFilterToday'),
  dayFilterTomorrow: document.getElementById('dayFilterTomorrow'),
  tomorrowDateLabel: document.getElementById('tomorrowDateLabel'),
  tabSlate: document.getElementById('tabSlate'),
  slateView: document.getElementById('slateView'),
  slateStatus: document.getElementById('slateStatus'),
  slateLeagueSelect: document.getElementById('slateLeagueSelect'),
  slateLeagueTokens: document.getElementById('slateLeagueTokens'),
  slateLoad: document.getElementById('slateLoad'),
  slateStateUpcoming: document.getElementById('slateStateUpcoming'),
  slateStateFinished: document.getElementById('slateStateFinished'),
  slateEventRow: document.getElementById('slateEventRow'),
  slateEventLabel: document.getElementById('slateEventLabel'),
  slateEventSelect: document.getElementById('slateEventSelect'),
  slateEventCustom: document.getElementById('slateEventCustom'),
  slateEventTrigger: document.getElementById('slateEventTrigger'),
  slateEventTriggerText: document.getElementById('slateEventTriggerText'),
  slateEventMenu: document.getElementById('slateEventMenu'),
  slateSortSelect: document.getElementById('slateSortSelect'),
  slateBody: document.getElementById('slateBody'),
  statsPanel: document.getElementById('statsPanel'),
  statsClose: document.getElementById('statsClose'),
  statsTitle: document.getElementById('statsTitle'),
  statsBody: document.getElementById('statsBody'),
  tabBoard: document.getElementById('tabBoard'),
  tabPotd: document.getElementById('tabPotd'),
  tabTrends: document.getElementById('tabTrends'),
  trendsView: document.getElementById('trendsView'),
  tabTrendPicks: document.getElementById('tabTrendPicks'),
  trendPicksView: document.getElementById('trendPicksView'),
  trendPicksStatus: document.getElementById('trendPicksStatus'),
  trendPicksBody: document.getElementById('trendPicksBody'),
  trendPicksHistory: document.getElementById('trendPicksHistory'),
  trendPicksFilters: document.getElementById('trendPicksFilters'),
  tabPlayers: document.getElementById('tabPlayers'),
  tabParlay: document.getElementById('tabParlay'),
  tabUfc: document.getElementById('tabUfc'),
  tabLive: document.getElementById('tabLive'),
  liveView: document.getElementById('liveView'),
  liveStatus: document.getElementById('liveStatus'),
  liveBody: document.getElementById('liveBody'),
  liveDot: document.getElementById('liveDot'),
  ufcView: document.getElementById('ufcView'),
  ufcSub: document.getElementById('ufcSub'),
  ufcEvents: document.getElementById('ufcEvents'),
  ufcHeader: document.getElementById('ufcHeader'),
  ufcStatus: document.getElementById('ufcStatus'),
  ufcCard: document.getElementById('ufcCard'),
  ufcCardView: document.getElementById('ufcCardView'),
  ufcFightersView: document.getElementById('ufcFightersView'),
  ufcQuery: document.getElementById('ufcQuery'),
  ufcList: document.getElementById('ufcList'),
  ufcFightersStatus: document.getElementById('ufcFightersStatus'),
  trendPicksUfc: document.getElementById('trendPicksUfc'),
  tabTennis: document.getElementById('tabTennis'),
  tabResults: document.getElementById('tabResults'),
  resultsView: document.getElementById('resultsView'),
  resultsStatus: document.getElementById('resultsStatus'),
  resultsBody: document.getElementById('resultsBody'),
  tabSlipCheck: document.getElementById('tabSlipCheck'),
  slipCheckView: document.getElementById('slipCheckView'),
  slipDrop: document.getElementById('slipDrop'),
  slipFile: document.getElementById('slipFile'),
  slipQuota: document.getElementById('slipQuota'),
  slipPreview: document.getElementById('slipPreview'),
  slipText: document.getElementById('slipText'),
  slipPasteBtn: document.getElementById('slipPasteBtn'),
  slipCheckBtn: document.getElementById('slipCheckBtn'),
  slipClearBtn: document.getElementById('slipClearBtn'),
  slipStatus: document.getElementById('slipStatus'),
  slipResult: document.getElementById('slipResult'),
  tennisView: document.getElementById('tennisView'),
  tennisStatus: document.getElementById('tennisStatus'),
  tennisBody: document.getElementById('tennisBody'),
  trendPicksTennis: document.getElementById('trendPicksTennis'),
  parlayView: document.getElementById('parlayView'),
  parlayLeagues: document.getElementById('parlayLeagues'),
  parlayPresets: document.getElementById('parlayPresets'),
  parlayBook: document.getElementById('parlayBook'),
  parlayLegs: document.getElementById('parlayLegs'),
  parlayL5: document.getElementById('parlayL5'),
  parlayL5Label: document.getElementById('parlayL5Label'),
  parlayL10: document.getElementById('parlayL10'),
  parlayL10Label: document.getElementById('parlayL10Label'),
  parlayL20: document.getElementById('parlayL20'),
  parlaySeason: document.getElementById('parlaySeason'),
  parlaySeasonNote: document.getElementById('parlaySeasonNote'),
  parlayH2H: document.getElementById('parlayH2H'),
  parlayH2HLabel: document.getElementById('parlayH2HLabel'),
  parlayScore: document.getElementById('parlayScore'),
  parlayStats: document.getElementById('parlayStats'),
  parlayUfcProps: document.getElementById('parlayUfcProps'),
  parlaySprinkle: document.getElementById('parlaySprinkle'),
  parlayUfcNote: document.getElementById('parlayUfcNote'),
  parlayOddsMin: document.getElementById('parlayOddsMin'),
  parlayOddsMax: document.getElementById('parlayOddsMax'),
  parlayGames: document.getElementById('parlayGames'),
  parlayGamesLabel: document.getElementById('parlayGamesLabel'),
  parlaySide: document.getElementById('parlaySide'),
  parlayStarters: document.getElementById('parlayStarters'),
  parlayStartersNote: document.getElementById('parlayStartersNote'),
  parlayNoRed: document.getElementById('parlayNoRed'),
  parlayNoRedNote: document.getElementById('parlayNoRedNote'),
  parlayTeam: document.getElementById('parlayTeam'),
  parlayBuild: document.getElementById('parlayBuild'),
  parlayStatus: document.getElementById('parlayStatus'),
  parlayRecommended: document.getElementById('parlayRecommended'),
  parlayResult: document.getElementById('parlayResult'),
  playersView: document.getElementById('playersView'),
  playersLeagues: document.getElementById('playersLeagues'),
  playersQuery: document.getElementById('playersQuery'),
  playersList: document.getElementById('playersList'),
  playersPicked: document.getElementById('playersPicked'),
  playersForm: document.getElementById('playersForm'),
  playersStat: document.getElementById('playersStat'),
  playersSide: document.getElementById('playersSide'),
  playersPoint: document.getElementById('playersPoint'),
  playersSearchBtn: document.getElementById('playersSearchBtn'),
  playersStatus: document.getElementById('playersStatus'),
  playersResult: document.getElementById('playersResult'),
  trendPicksRecord: document.getElementById('trendPicksRecord'),
  trendPicksGraph: document.getElementById('trendPicksGraph'),
  trendsLeagues: document.getElementById('trendsLeagues'),
  trendsSearch: document.getElementById('trendsSearch'),
  trendsPeriodBtn: document.getElementById('trendsPeriodBtn'),
  trendsPeriodLabel: document.getElementById('trendsPeriodLabel'),
  trendsFilterBtn: document.getElementById('trendsFilterBtn'),
  trendsFilterCount: document.getElementById('trendsFilterCount'),
  trendsSortBtn: document.getElementById('trendsSortBtn'),
  trendsSortLabel: document.getElementById('trendsSortLabel'),
  trendsScrim: document.getElementById('trendsScrim'),
  trendsSheet: document.getElementById('trendsSheet'),
  trendsStatus: document.getElementById('trendsStatus'),
  trendsBody: document.getElementById('trendsBody'),
  boardView: document.getElementById('boardView'),
  potdView: document.getElementById('potdView'),
  potdBody: document.getElementById('potdBody'),
  ladderBody: document.getElementById('ladderBody'),
  ladderTracker: document.getElementById('ladderTracker'),
  learningPanel: document.getElementById('learningPanel'),
  trackerLoading: document.getElementById('trackerLoading'),
  learningContent: document.querySelector('.learning-content'),
  learningPanelResize: document.getElementById('learningPanelResize'),
  learningPanelClose: document.getElementById('learningPanelClose'),
  trackerRefreshBtn: document.getElementById('trackerRefreshBtn'),
  trackerTabs: document.getElementById('trackerTabs'),
  trackerEraToggle: document.getElementById('trackerEraToggle'),
  trackerEraNote: document.getElementById('trackerEraNote'),
  top5TotalPicks: document.getElementById('top5TotalPicks'),
  top5GradedPicks: document.getElementById('top5GradedPicks'),
  top5WinRate: document.getElementById('top5WinRate'),
  top5Roi: document.getElementById('top5Roi'),
  top5NetProfit: document.getElementById('top5NetProfit'),
  top5AvgClv: document.getElementById('top5AvgClv'),
  top5DailyHistory: document.getElementById('top5DailyHistory'),
  trackerSportFilter: document.getElementById('trackerSportFilter'),
  trackerViewTabs: document.getElementById('trackerViewTabs'),
  trackerCalendarView: document.getElementById('trackerCalendarView'),
  trackerCalPrev: document.getElementById('trackerCalPrev'),
  trackerCalNext: document.getElementById('trackerCalNext'),
  trackerCalMonthLabel: document.getElementById('trackerCalMonthLabel'),
  trackerCalendarWeekdays: document.getElementById('trackerCalendarWeekdays'),
  trackerCalendarGrid: document.getElementById('trackerCalendarGrid'),
  trackerCalendarDayDetail: document.getElementById('trackerCalendarDayDetail'),
  trackerGraphView: document.getElementById('trackerGraphView'),
  trackerGraphBucketTabs: document.getElementById('trackerGraphBucketTabs'),
  trackerGraphSvgWrap: document.getElementById('trackerGraphSvgWrap'),
  calibrationReport: document.getElementById('calibrationReport'),
  dailyLearnWeights: document.getElementById('dailyLearnWeights'),
  dailyLearnLog: document.getElementById('dailyLearnLog'),
  dailyLearnSummary: document.getElementById('dailyLearnSummary'),
  mlbPropsSummary: document.getElementById('mlbPropsSummary'),
  mlbPropsList: document.getElementById('mlbPropsList'),
  nflPropsSummary: document.getElementById('nflPropsSummary'),
  nflPropsList: document.getElementById('nflPropsList'),
  wnbaPropsSummary: document.getElementById('wnbaPropsSummary'),
  wnbaPropsList: document.getElementById('wnbaPropsList'),
  nhlPropsSummary: document.getElementById('nhlPropsSummary'),
  nhlPropsList: document.getElementById('nhlPropsList'),
  algoHealthConfig: document.getElementById('algoHealthConfig'),
  algoHealthPaused: document.getElementById('algoHealthPaused'),
  algoHealthLog: document.getElementById('algoHealthLog'),
};

const state = {
  candidates: [],
  // Raw, un-graded events straight from the odds feed — every game the
  // selected leagues returned, including ones where no market ever cleared
  // MIN_BOOKS and so never became a candidate. The Full Slate tab reads from
  // this (plus state.candidates for pricing) specifically so a thin market
  // still shows the game with a "—", rather than the game silently vanishing
  // because analyze() had nothing gradeable to say about it.
  rawEvents: [],
  fetchedAt: 0,
  isDemo: false,
  // The requestable catalogue, from the worker's free /sports endpoint.
  catalogue: [],
  // Which calendar day Full Slate and Pixel Picks both pull from — 'today'
  // or 'tomorrow'. Shared globally rather than per-tab: it's one "which day
  // am I looking at" question, not two. MMA ignores this
  // entirely (see withinDayFilter/isMmaSportKey) since cards are announced
  // and worth showing weeks ahead of a single day toggle.
  dayFilter: ['yesterday', 'today', 'tomorrow'].includes(loadJSON(DAY_FILTER_KEY, 'today'))
    ? loadJSON(DAY_FILTER_KEY, 'today')
    : 'today',
  // Which of the three server-side trackers the Tracking Dashboard's
  // Full Slate / Pixel's Picks / Play of the Day toggle currently shows —
  // Calibration & Audit and Algorithm Health stay Pixel's-Picks-scoped
  // regardless of this (see renderTrackerSection's own comment).
  activeTracker: 'top5',
  // 'live' (the record since the 2026-10-20 reset) or 'archive' (before it).
  trackerEra: 'live',
  // The /ladder-history payload, kept so the era toggle can re-render the
  // ladder panel without refetching.
  ladderHistory: null,
  // All three trackers' full history, fetched once per dashboard open and
  // re-rendered from on toggle — not re-fetched per click.
  trackerPicks: { top5: [], potd: [], propplay: [], fullslate: [] },
  // List/Calendar/Graph — which of the three views renders the currently
  // active tracker's picks below the metric cards.
  trackerView: 'list',
  // 'all' or a raw sportKey (the exact key stored on each pick record) — a
  // raw key rather than a League Group id since a pick's own sportKey is
  // what's actually on the record; sportGroupLabel() maps it to a display
  // label for the filter's own option text.
  trackerSportFilter: 'all',
  // First-of-month timestamp for whichever month the calendar view is
  // currently showing — defaults to the current month, navigable independent
  // of which tracker/sport is selected (switching tracker doesn't reset it).
  trackerCalendarMonth: (() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  })(),
  // Which day (YYYY-MM-DD) is expanded in the calendar view's detail panel,
  // if any — cleared whenever it clicks a day with no data left to show.
  trackerCalendarSelectedDate: null,
  // 'day' | 'week' | 'month' — the graph view's own time-bucket granularity.
  trackerGraphBucket: 'day',
  // Today's server-side tracked Top 5 pick ids (see worker/src/tracking.js),
  // Full Slate's live/final game state — eventId -> the raw /scores event
  // for it (has `completed` and `scores`). Refreshed at most once a minute
  // per sport-group (see refreshSlateScores) rather than on every render.
  slateScores: new Map(),
  // Live and finished box scores from the worker's /boxscore (per-inning/
  // quarter linescores — MLB/NFL/NCAAF/WNBA), keyed by eventId. `null`
  // means "asked, nothing available" so a fixture ESPN can't match isn't
  // re-fetched on every render; absent means not asked yet.
  boxScores: new Map(),
  // eventId -> last /boxscore fetch time. A finished box is fetched once and
  // kept; a live one is re-asked on the same cadence the slate polls scores.
  boxScoresFetchedAt: new Map(),
  slateScoresFetchedAt: new Map(), // group.id -> last fetch time, so switching leagues never gets throttled by an unrelated sport's recent fetch
  // The server's own Full Slate tracked pick per game (see
  // worker/src/full-slate-tracking.js) — eventId -> pick record. This is
  // the authoritative record of "what did the algorithm actually pick and
  // did it win," the same data the Tracking Dashboard's Full Slate tab
  // shows, so a finished game's card and its tracked history entry are
  // never two different answers. It also covers the gap live re-derivation
  // can't: the odds feed drops a game's prices the moment it's decided, so
  // a just-finished game often has no live candidate left to compute a pick
  // from at all — the tracked record survives that.
  slateTrackedPicks: new Map(),
  slateTrackedPicksFetchedAt: 0,
  // Finished MMA fights from ESPN's own scoreboard (worker's /mma-results,
  // backed by worker/src/ufc-events.js's fetchMmaResults) — the same source
  // full-slate-tracking.js's grading pass already trusts over the Odds
  // API's own /scores for this sport, since books simply stop pricing a
  // fight once it starts rather than ever reporting a result through that
  // feed. Without this, an MMA card's Live/Finished state had only
  // slateScores (rarely populated for MMA) and slateTrackedPicks (lags
  // until grading runs, and never fires for a void grade at all) to go on,
  // so a card sat labelled "Live" long after every fight on it had ended.
  // A flat array, not a Map — matched by fighter name (see
  // findMmaResultFor), not by eventId, since ESPN's scoreboard has no Odds
  // API event id to key on.
  mmaResults: [],
  mmaResultsFetchedAt: 0,
  // Full Slate's Upcoming/Live/Finished toggle — defaults to Upcoming each
  // fresh load rather than persisting, since "what's live right now" isn't
  // something you'd want stuck from a prior session.
  // Everything on Yesterday's board is finished by definition, so a page
  // restored onto that day starts on the Finished filter rather than an
  // always-empty Upcoming view (setDayFilter keeps the two in sync from
  // then on).
  slateGameFilter: loadJSON(DAY_FILTER_KEY, 'today') === 'yesterday' ? 'finished' : 'upcoming',
  // Last-known UFC/PFL card name per MMA eventId, captured while the fight
  // still has live odds (see buildSlateGames). A fight's market disappears
  // from the odds feed the instant it starts — not just once it's finished
  // — so without this, an in-progress fight that hasn't been graded yet
  // would forget which card it belongs to the moment it goes live. Never
  // cleared: a card name never changes once known, and this is keyed by
  // eventId so it can't collide across fights.
  mmaEventCache: new Map(),
  // Research caches. Both are free to fetch — ESPN and a static archive — so
  // they never touch the odds credit budget.
  tennis: new Map(),   // 'atp' | 'wta' -> parsed archive
  context: new Map(),  // eventId -> normalised ESPN bundle, or null when unmatched
  tennisAltSpreads: new Map(), // eventId -> raw alternate-spread event, or null when unfetched/unmatched
  // Pixel Picks' sharp standard: fixed, not user-adjustable. A pick outside
  // this range or below this grade can still appear (topPicks always hands
  // back 8), but flagged as outside the standard rather than silently shown
  // as a lock.
  oddsMin: CONFIG.ODDS_MIN_DEFAULT,
  oddsMax: CONFIG.ODDS_MAX_DEFAULT,
  minScore: CONFIG.MIN_SCORE_DEFAULT,
  // Bankroll and unit size. Persisted server-side (see loadSettings/
  // saveSettings) with this localStorage copy as the offline/unauthenticated
  // fallback, so it survives a cleared browser or a switch to another device.
  // Only used to turn a stake's %-of-bankroll figure into a dollar amount or
  // unit count. amount/unit of 0 means "unset"; unset amount falls back to
  // showing the plain percentage everywhere a stake is displayed. `confirmed`
  // gates that conversion on having actually pressed Submit — typing a number
  // into the field alone shouldn't start changing what every "why" panel
  // recommends.
  bankroll: loadJSON(BANKROLL_KEY, { amount: 0, unit: 0, displayMode: 'dollars', confirmed: false }),
  // Which league group the Full Slate tab is currently showing — one of
  // LEAGUE_GROUPS' ids, not a raw sport key. Re-validated on boot since a
  // saved value could predate this grouping scheme.
  slateLeague: (() => {
    const saved = loadJSON(SLATE_LEAGUE_KEY, null);
    return LEAGUE_GROUP_BY_ID.has(saved) ? saved : null;
  })(),
  // Which tournament/card within the current group is filtered to, or 'all'.
  // Not persisted — a saved event id is only meaningful for one specific
  // night's slate, not future sessions. Shared by MMA cards and tennis
  // tournaments, whichever group is active.
  slateEvent: 'all',
  // The last slate Pixel Picks generated, kept around so changing the sort
  // order just re-renders the same picks instead of re-rolling the board.
  lastPixelSlate: null,
  pixelSort: loadJSON(PIXEL_SORT_KEY, 'confidence'),
  // Track when odds were last refreshed (timestamp ms) to rate-limit refreshes
  slateRefreshTime: 0,
};

// A bankroll saved before `confirmed` existed had no opinion on it — treat an
// already-set amount from a returning user as already confirmed, rather than
// silently withholding dollar figures they'd already configured.
if (state.bankroll.confirmed === undefined) {
  state.bankroll.confirmed = state.bankroll.amount > 0;
}

/* ---------------------------------------------------------------- */
/* Storage                                                           */
/* ---------------------------------------------------------------- */

function loadJSON(key, fallback) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null');
    return raw ?? fallback;
  } catch {
    // Corrupt or unavailable storage shouldn't take the app down.
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Private browsing / quota — preferences just won't persist. */
  }
}

/* ---------------------------------------------------------------- */
/* Auth                                                              */
/* ---------------------------------------------------------------- */

function getToken() {
  return localStorage.getItem('pp_auth_token');
}

/** The sign-in header when there is a session, for the routes that count a signed-in visitor differently. */
function authHeader() {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function signOut() {
  if (!confirm('Are you sure you want to sign out?')) return;
  // The server is told, so the session is dead there too and not only
  // forgotten here (keepalive: the request outlives this page). Signing
  // out goes ahead whether or not it gets through.
  const token = getToken();
  if (token && CONFIG.WORKER_URL) {
    try {
      fetch(new URL('/api/auth/logout', CONFIG.WORKER_URL), { method: 'POST', headers: { Authorization: `Bearer ${token}` }, keepalive: true }).catch(() => {});
    } catch { /* signing out never waits on this */ }
  }
  localStorage.removeItem('pp_auth_token');
  localStorage.removeItem('pp_auth_user');
  window.location.href = 'login.html';
}

/** Returns false when the page is being redirected to sign-in. Page access
 * always requires a token, independent of CONFIG.REQUIRE_AUTH (which only
 * gates the /odds worker endpoint, a separate concern). */
function checkAuth() {
  if (getToken()) return true;
  window.location.href = 'login.html';
  return false;
}

/* ---------------------------------------------------------------- */
/* Formatting                                                        */
/* ---------------------------------------------------------------- */

const dateFmt = new Intl.DateTimeFormat(undefined, {
  weekday: 'short', month: 'short', day: 'numeric',
  hour: 'numeric', minute: '2-digit',
});

const timeFmt = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric', minute: '2-digit',
});

function relativeTime(ms) {
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  return `${Math.round(mins / 60)}h ago`;
}

/** Escape anything that came from the API before it touches innerHTML. */
/**
 * A link that came from data, for an href: held to https or a path on this
 * site (docs/safe-url.js says why), then escaped like any other value.
 */
const escUrl = (value) => esc(safeUrl(value));

// The state Caesars' and BetMGM's links are written for (docs/book-links.js withState): the one the user chose, else
// the one their connection is in. A link with the placeholder still in it is completed as it is touched; with no state
// known the tap asks for one first and opens nothing half-made.
const BOOK_STATE_KEY = 'pixelpick.bookState.v1';
const BOOK_STATE_AUTO_KEY = 'pixelpick.bookStateAuto.v1';
// Where the connection is, asked once a visit unless the user has said: the worker reads it off the request and keeps nothing.
setTimeout(() => {
  try {
    if (storedState(BOOK_STATE_KEY) || typeof CONFIG === 'undefined' || !CONFIG.WORKER_URL) return;
    fetch(new URL('/region', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).then((d) => { const st = d?.country === 'US' ? cleanState(d.region) : null; if (st) localStorage.setItem(BOOK_STATE_AUTO_KEY, JSON.stringify(st)); }).catch(() => {});
  } catch { /* storage or the network is off: the user can choose a state by hand */ }
}, 1500);
document.addEventListener('change', (event) => { if (event.target?.id !== 'booksOnboardState') return; const st = cleanState(event.target.value); try { if (st) localStorage.setItem(BOOK_STATE_KEY, JSON.stringify(st)); else localStorage.removeItem(BOOK_STATE_KEY); } catch { /* not kept */ } pushBookState(st); });
/** The state kept on the account too (worker/src/settings.js's state), so it follows the user to their other devices. */
function pushBookState(st) {
  const headers = typeof settingsHeaders === 'function' ? settingsHeaders() : null;
  if (!headers || typeof CONFIG === 'undefined' || !CONFIG.WORKER_URL) return;
  fetch(new URL('/settings', CONFIG.WORKER_URL), { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ state: st ?? null }) }).catch(() => {});
}
const storedState = (k) => { try { return cleanState(JSON.parse(localStorage.getItem(k) ?? 'null')); } catch { return null; } };
const bookState = () => storedState(BOOK_STATE_KEY) ?? storedState(BOOK_STATE_AUTO_KEY);
{
  const forState = (event) => {
    const a = event.target?.closest?.('a[href*="{state}"], a[href*="%7Bstate%7D"], a[href*="%7bstate%7d"], a[href^="https://sportsbook.fanduel.com"]');
    if (!a) return;
    // FanDuel's link has no placeholder: on a computer it is written for the user's state's site, so FanDuel does not ask where they are.
    if (isFanduelBare(a.getAttribute('href'))) { a.setAttribute('href', stateSite(a.getAttribute('href'), bookState(), { phone: isPhone(navigator.userAgent, navigator.maxTouchPoints) })); return; }
    const next = withState(a.getAttribute('href'), bookState());
    if (next) { a.setAttribute('href', next); return; }
    if (event.type !== 'click') return;
    event.preventDefault(); event.stopPropagation();
    if (typeof openBooksOnboard === 'function') { openBooksOnboard(); const note = document.getElementById('booksOnboardNote'); if (note) note.textContent = 'Choose your state below, then tap the link again: Caesars and BetMGM open your slip only for the state you bet in.'; }
  };
  for (const type of ['touchstart', 'pointerdown']) document.addEventListener(type, forState, { capture: true, passive: true });
  document.addEventListener('click', forState, true);
}

/**
 * Onyx, for a user who has it among their books: one button that puts the pick on the clipboard and opens Onyx
 * (docs/book-links.js pickText; the feed carries no Onyx prices or slip links, so this is the quick way in).
 * `legs` is [{selection, game}]; nothing for a user without Onyx, or with nothing to copy.
 */
function onyxQuick(legs, { cls = '' } = {}) {
  let mine = []; try { const v = JSON.parse(localStorage.getItem('pixelpick.myBooks.v1') ?? 'null'); if (Array.isArray(v)) mine = v; } catch { /* no list */ }
  const text = mine.includes('onyx') ? pickText(legs) : '';
  if (!text) return '';
  const n = text.split('\n').length;
  return `<a class="onyx-quick ${cls}" href="${escUrl(SPORTSBOOKS.onyx.url)}" target="_blank" rel="noopener" data-copy-pick="${esc(text)}" title="Copies ${n === 1 ? 'this pick' : `these ${n} legs`}, then opens Onyx">${bookBadge('onyx', 'Onyx')}<span data-copy-label>Copy ${n === 1 ? 'pick' : `${n} legs`} &amp; open Onyx</span> <span aria-hidden="true">↗</span></a>`;
}
document.addEventListener('click', (event) => {
  const a = event.target?.closest?.('[data-copy-pick]');
  if (!a) return;
  // The link opens by itself; the copy rides the same tap.
  const label = a.querySelector('[data-copy-label]'); const was = label?.textContent;
  const done = (ok) => { if (!label) return; label.textContent = ok ? 'Copied. Paste it into Onyx' : 'Opened Onyx (copy was blocked)'; setTimeout(() => { if (label.isConnected) label.textContent = was; }, 6000); };
  try { navigator.clipboard.writeText(a.dataset.copyPick).then(() => done(true), () => done(false)); } catch { done(false); }
}, true);

// Hard Rock on a phone (docs/book-links.js): its website sends every phone to a "download our app" page, so a slip link
// is turned, as it is touched, into the one Hard Rock's own slip shares, which the app opens with the pick on the slip.
// Done here once, for every Hard Rock link the app draws, whichever tab drew it.
if (isPhone(navigator.userAgent, navigator.maxTouchPoints)) {
  const forPhone = (event) => {
    const a = event.target?.closest?.('a[href^="https://app.hardrock.bet/"]');
    if (!a) return;
    const href = a.getAttribute('href'); const next = phoneSlipLink(href);
    if (next !== href) { a.setAttribute('href', next); a.title = 'Open this on your Hard Rock Bet app slip'; }
  };
  for (const type of ['touchstart', 'pointerdown', 'click']) document.addEventListener(type, forPhone, { capture: true, passive: true });
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/* ---------------------------------------------------------------- */
/* Filters                                                           */
/* ---------------------------------------------------------------- */

/**
 * The league catalogue, from the worker's /sports proxy. The Odds API bills
 * nothing for this, so populating the picker on page load is free — unlike the
 * odds themselves, which is the whole reason the picker exists.
 */
async function loadCatalogue() {
  if (!CONFIG.WORKER_URL) {
    // Demo mode: offer whatever leagues the bundled fixtures contain.
    state.catalogue = [...new Set(DEMO_EVENTS.map((e) => e.sport_key))].map((key) => ({
      key,
      title: DEMO_EVENTS.find((e) => e.sport_key === key)?.sport_title ?? key,
    }));
    populateDynamicGroups();
    renderSlateLeagueOptions();
    return;
  }

  try {
    const response = await fetch(new URL('/sports', CONFIG.WORKER_URL), {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`sports catalogue returned ${response.status}`);
    const data = await response.json();
    state.catalogue = data.sports ?? [];
  } catch {
    // A missing catalogue shouldn't block the app — the fixed league groups
    // still render, just without tennis's dynamic tournament keys until the
    // catalogue comes back.
    state.catalogue = [];
  }
  populateDynamicGroups();
  renderSlateLeagueOptions();
}

/* ---------------------------------------------------------------- */
/* Data                                                              */
/* ---------------------------------------------------------------- */

/**
 * Fetch every key in every league group and merge the results into
 * state.rawEvents/state.candidates (fetchSingleLeague dedupes by event id).
 * This is the app's one and only fetch orchestration now — Full Slate and
 * Pixel Picks both read from the same always-loaded pool rather
 * than each pulling their own subset, which is what used to make Pixel
 * Picks' Generate silently blow away whatever Full Slate had loaded.
 */
async function refreshAllLeagues() {
  if (!CONFIG.WORKER_URL) {
    state.rawEvents = DEMO_EVENTS;
    state.candidates = analyze(DEMO_EVENTS);
    state.isDemo = true;
    state.fetchedAt = Date.now();
    return;
  }

  populateDynamicGroups();
  // offSeason groups (NBA/NCAAB placeholders — see LEAGUE_GROUPS) are
  // deliberately excluded here: no live fetch for either until someone
  // flips that flag off once the season actually starts.
  const allKeys = [...new Set(LEAGUE_GROUPS.filter((g) => !g.offSeason && !g.hidden).flatMap((g) => g.keys))];
  const results = await Promise.allSettled(allKeys.map((key) => fetchSingleLeague(key)));
  const failed = results.filter((r) => r.status === 'rejected').length;

  state.isDemo = false;
  state.fetchedAt = Date.now();

  if (failed) {
    setStatus(`Loaded ${allKeys.length - failed}/${allKeys.length} leagues, some odds may be missing`, 'error');
  } else {
    setStatus(`${state.rawEvents.length} games loaded across ${allKeys.length} leagues`);
  }
}

function setStatus(text, kind = '') {
  el.status.textContent = text;
  el.status.className = `status ${kind}`;
}

/* ---------------------------------------------------------------- */
/* Rendering                                                         */
/* ---------------------------------------------------------------- */

/* ---------------------------------------------------------------- */
/* Research                                                          */
/* ---------------------------------------------------------------- */

// Legs in render order, so each rendered "why" list can be found again once its
// research resolves. Reset on every full render.
const renderedLegs = [];

/* ---------------------------------------------------------------- */
/* Optional-data fetches                                             */
/* ---------------------------------------------------------------- */

/**
 * The enrichment fetches below (context, weather, MMA/tennis extras, the
 * tennis archive) all treat "nothing to say" as a normal answer: they
 * resolve to null and every caller renders fine without them. That contract
 * is deliberate and unchanged here.
 *
 * What it lost was any way to tell a legitimately empty answer from a
 * worker that's 500ing or a request that never left the browser — both
 * arrived as a silent null, so a broken endpoint looked exactly like a quiet
 * one and there was nothing in the console to say otherwise. These two say
 * why, and still return null.
 */
function okOrNull(label) {
  return (response) => {
    if (response.ok) return response.json();
    console.warn(`[${label}] HTTP ${response.status} ${response.statusText} — treating as no data`);
    return null;
  };
}

function softFail(label) {
  return (error) => {
    console.warn(`[${label}] request failed — treating as no data:`, error?.message ?? error);
    return null;
  };
}

/**
 * Tennis history archive for a tour. Static asset, built by
 * scripts/build-tennis-data.mjs — ESPN carries nothing usable for tennis.
 * The in-flight promise is cached so two tennis picks don't fetch it twice.
 */
function tennisArchive(sportKey) {
  const tour = /wta/i.test(sportKey) ? 'wta' : 'atp';
  if (!state.tennis.has(tour)) {
    state.tennis.set(
      tour,
      fetch(`data/tennis-${tour}.json`)
        .then(okOrNull('tennis-archive'))
        .catch(softFail('tennis-archive')),
    );
  }
  return state.tennis.get(tour);
}

/** ESPN-derived context for one fixture, via the worker. Free — no credits. */
function eventContext(leg) {
  if (!state.context.has(leg.eventId)) {
    if (!CONFIG.WORKER_URL) {
      state.context.set(leg.eventId, Promise.resolve(null));
    } else {
      const url = new URL('/context', CONFIG.WORKER_URL);
      url.searchParams.set('sport', leg.sportKey);
      url.searchParams.set('home', leg.home);
      url.searchParams.set('away', leg.away);
      state.context.set(
        leg.eventId,
        fetch(url, { headers: { Accept: 'application/json' } })
          .then(okOrNull('context'))
          .then((d) => d?.context ?? null)
          .catch(softFail('context')),
      );
    }
  }
  return state.context.get(leg.eventId);
}

/**
 * The Gridiron Engine's entry for one football game, or null.
 *
 * One shared feed for the whole board rather than a lookup per game (see
 * docs/gridiron.js): it is a single static JSON file on GitHub Pages carrying
 * both leagues' current and next week, so fetching it once and matching
 * locally costs one request for the entire slate. Null for every non-football
 * leg, for a game outside the weeks the engine has published, and whenever
 * the feed can't be reached — the same "nothing to say, not an error"
 * contract as eventContext.
 */
async function gridironFor(leg) {
  if (!isFootball(leg.sportKey)) return null;
  const feed = await fetchGridironFeed();
  return findGridironGame(feed, leg);
}

/**
 * National Weather Service forecast for one NFL/MLB venue at game time, via
 * the worker. Free — no odds credits — and null for every other sport, a
 * domed venue, an unlisted venue, or a game further out than NWS forecasts
 * reach, same "nothing to say, not an error" contract as eventContext.
 */
function weatherFor(leg) {
  const key = `weather:${leg.eventId}`;
  if (!state.context.has(key)) {
    if (!CONFIG.WORKER_URL) {
      state.context.set(key, Promise.resolve(null));
    } else {
      const url = new URL('/weather', CONFIG.WORKER_URL);
      url.searchParams.set('sport', leg.sportKey);
      url.searchParams.set('home', leg.home);
      url.searchParams.set('commenceMs', String(leg.commenceMs));
      state.context.set(
        key,
        fetch(url, { headers: { Accept: 'application/json' } })
          .then(okOrNull('weather'))
          .then((d) => d?.weather ?? null)
          .catch(softFail('weather')),
      );
    }
  }
  return state.context.get(key);
}

/**
 * ESPN/Sherdog-derived fighter research for one MMA matchup, via the
 * worker. Free — no odds credits — and cached by event id in
 * state.context, so calling this again for a game already fetched (or
 * still in flight) is a no-op that just returns the same promise —
 * exactly what lets prefetchMmaContext below kick these off ahead of any
 * click with no risk of double-fetching once the user actually opens one.
 */
function mmaContextFor(leg) {
  const key = `mma:${leg.eventId}`;
  if (!state.context.has(key)) {
    if (!CONFIG.WORKER_URL) {
      state.context.set(key, Promise.resolve(null));
    } else {
      const url = new URL('/mma-context', CONFIG.WORKER_URL);
      url.searchParams.set('a', leg.home);
      url.searchParams.set('b', leg.away);
      state.context.set(
        key,
        fetch(url, { headers: { Accept: 'application/json' } })
          .then(okOrNull('mma-context'))
          .then((d) => d?.context ?? null)
          .catch(softFail('mma-context')),
      );
    }
  }
  return state.context.get(key);
}

/**
 * Wikipedia-derived head-to-head player photos for one tennis matchup, via
 * the worker (see worker/src/tennis-photo.js). Free, cached by event id in
 * state.context — same shape and same "call again for a game already
 * fetched or in flight is a no-op" behavior as mmaContextFor above.
 */
function tennisPhotosFor(leg) {
  const key = `tennis-photo:${leg.eventId}`;
  if (!state.context.has(key)) {
    if (!CONFIG.WORKER_URL) {
      state.context.set(key, Promise.resolve(null));
    } else {
      const url = new URL('/tennis-photo', CONFIG.WORKER_URL);
      url.searchParams.set('a', leg.home);
      url.searchParams.set('b', leg.away);
      state.context.set(
        key,
        fetch(url, { headers: { Accept: 'application/json' } })
          .then(okOrNull('tennis-photo'))
          .then((d) => d?.context ?? null)
          .catch(softFail('tennis-photo')),
      );
    }
  }
  return state.context.get(key);
}

/**
 * Kicks off mmaContextFor AND matchupAnalysisFor for every MMA game
 * currently on the board, in the background, well before any user clicks
 * "More Info" — the whole point is that by the time they do, both fetches
 * (or their now-cached results) are already sitting in state.context, so
 * the drawer opens instantly instead of waiting on a multi-second live
 * Sherdog/ESPN research fetch plus a separate AI-written analysis call.
 * The analysis call is the slower of the two in practice (confirmed live:
 * a cold open-to-painted-content time over 6 seconds, dominated by this,
 * not the research fetch alone) — prefetching only mmaContextFor and
 * leaving this one out would have missed most of the actual wait. Uses
 * bestCandidateForGame, the exact same candidate a real "More Info" click
 * resolves to (see slateGameHtml's click handler), so the prefetched
 * analysis cache key always matches what gets requested for real. Called
 * from renderFullSlate whenever the MMA tab is showing.
 *
 * Deliberately throttled rather than firing all of them at once — a card
 * can have 50+ fights, and a burst of 100+ simultaneous requests (two per
 * fight) hits the worker (and Sherdog/ESPN/Anthropic behind it) all in the
 * same instant for no real benefit over spreading them out a little;
 * nobody clicks "More Info" faster than a small pool of requests can
 * drain. Both target functions' own state.context cache means calling this
 * again after a filter/sort change or a periodic re-render (see
 * renderFullSlate's own refreshSlateScores callback) never re-fetches a
 * game already fetched or in flight.
 */
const MMA_PREFETCH_CONCURRENCY = 4;
function prefetchMmaContext(games) {
  const queue = [...games];
  const worker = async () => {
    while (queue.length) {
      const game = queue.shift();
      const best = bestCandidateForGame(game);
      await Promise.all([
        mmaContextFor(game),
        best ? matchupAnalysisFor(best) : Promise.resolve(),
      ]);
    }
  };
  for (let i = 0; i < MMA_PREFETCH_CONCURRENCY; i++) worker();
}

/**
 * The AI-written matchup analysis for one game, via the worker — one per
 * game per ET calendar day, cached there, shared across every market/leg on
 * that event (see worker/src/analysis.js). Null whenever the feature isn't
 * available for any reason (no ANTHROPIC_API_KEY configured, no research
 * context for this event, or the model call itself failed) — the caller
 * falls back to the existing quantitative price case in that case, never
 * shows a broken section.
 *
 * `audit: true` requests the Tail or Fade per-leg "why" variant instead of
 * the regular Full Slate one (see worker/src/analysis.js's isAudit) — same
 * underlying facts, but 5-to-8 quickTake reasons instead of 3, and framed as
 * the user's own bet rather than this app's pick. Kept in its own
 * state.context slot so it never collides with (or overwrites) the regular
 * 3-bullet write-up cached for the same event/pick elsewhere in the app.
 */
function matchupAnalysisFor(leg, { audit = false } = {}) {
  // Keyed per pick (eventId + outcomeName), not just per game — the model
  // now writes its case around a specific given pick (see
  // worker/src/analysis.js), so a game's h2h favorite and its underdog
  // can't share one cached write-up written for the other side.
  const key = `analysis:${audit ? 'audit:' : ''}${leg.eventId}:${leg.outcomeName}`;
  if (!state.context.has(key)) {
    if (!CONFIG.WORKER_URL) {
      state.context.set(key, Promise.resolve(null));
    } else {
      const url = new URL('/analysis', CONFIG.WORKER_URL);
      url.searchParams.set('eventId', leg.eventId);
      url.searchParams.set('sportKey', leg.sportKey);
      url.searchParams.set('sportTitle', leg.sportTitle ?? leg.sportKey);
      url.searchParams.set('home', leg.home);
      url.searchParams.set('away', leg.away);
      url.searchParams.set('outcomeName', leg.outcomeName);
      if (audit) url.searchParams.set('isAudit', 'true');
      state.context.set(
        key,
        fetch(url, { headers: { Accept: 'application/json' } })
          .then(okOrNull('analysis'))
          .then((d) => d?.analysis ?? null)
          .catch(softFail('analysis')),
      );
    }
  }
  return state.context.get(key);
}

// buildInsights() returns bullets tagged { tier, text } for callers that want
// to group them (Play of the Day's tiered write-up); the compact card just
// wants the flat text list it's always shown, tier stripped.
async function insightsFor(leg) {
  if (isTennis(leg.sportKey)) {
    return insightTexts(buildInsights(leg, { tennisData: await tennisArchive(leg.sportKey) }));
  }
  if (isMma(leg.sportKey)) {
    return insightTexts(buildInsights(leg, { mmaContext: await mmaContextFor(leg) }));
  }
  const [context, weather, gridiron] = await Promise.all([
    eventContext(leg), weatherFor(leg), gridironFor(leg),
  ]);
  return insightTexts(buildInsights(leg, { context, weather, gridiron }));
}

/**
 * Fill in the research bullets once they arrive. Runs after the cards are
 * already on screen: the price bullet is available immediately and the rest
 * appears when the lookups land, so a slow ESPN call never delays a pick.
 */
async function hydrateInsights(container = el.picks) {
  await Promise.all(
    renderedLegs.map(async (leg, slot) => {
      const list = container.querySelector(`[data-insights="${slot}"]`);
      if (!list) return;

      let lines = [];
      try {
        lines = await insightsFor(leg);
      } catch {
        /* Research is a bonus; the price bullet stands on its own. */
      }

      list.querySelector('.why-pending')?.remove();
      if (lines.length) {
        list.insertAdjacentHTML(
          'beforeend',
          lines.map((line) => `<li>${esc(line)}</li>`).join(''),
        );
      }
    }),
  );
}

/**
 * Suggested stake as a %-of-bankroll string, or null when there's no real
 * edge to size — quarter-Kelly against the pick's own no-vig consensus,
 * capped (see engine.js's KELLY.MAX_STAKE) against one bet ever eating too
 * much of a bankroll regardless of what the raw formula says.
 */
/** The recommended unit size — 2% of bankroll — used whenever the user
 * hasn't set their own. Returns 0 when there's no bankroll to base it on. */
function recommendedUnit() {
  return state.bankroll.amount > 0 ? state.bankroll.amount * RECOMMENDED_UNIT_PCT : 0;
}

/** The unit size actually in effect: the user's own if they've set one,
 * otherwise the recommendation. */
function effectiveUnit() {
  return state.bankroll.unit > 0 ? state.bankroll.unit : recommendedUnit();
}

/**
 * A stake fraction (0–1) as display text, or a { needsBankroll: true }
 * marker when there's no bankroll to size against. A raw "X% of bankroll"
 * figure with no bankroll amount behind it is nearly meaningless (it read
 * as a flat "0.0%" for most real edges, since the underlying dollar/percent
 * split only makes sense once there's an actual number to split) — the
 * marker lets callers render a direct path to fixing that (see
 * stakeLineHtml) instead of a confusing near-zero percentage. Once a
 * bankroll is set and confirmed, this converts to a real dollar amount or,
 * if a unit size is also available (set or recommended), a unit count in
 * the user's chosen display mode.
 */
function formatStakeLine(stake) {
  if (stake <= 0) return null;

  // A dollar/unit figure only appears once the user has actually pressed
  // Submit on the Bankroll panel — typing a number into the field shouldn't,
  // by itself, start changing what every "why" panel recommends betting.
  if (!(state.bankroll.amount > 0) || !state.bankroll.confirmed) {
    return { needsBankroll: true };
  }

  const pct = `${(stake * 100).toFixed(1)}%`;
  const dollars = state.bankroll.amount * stake;
  const unit = effectiveUnit();
  const dollarsText = `$${dollars.toFixed(2)}`;
  const unitsText = unit > 0 ? `${(dollars / unit).toFixed(2)}u` : null;

  const primary = state.bankroll.displayMode === 'units' && unitsText ? unitsText : dollarsText;
  return { needsBankroll: false, text: `Suggested stake: ${primary} (${pct} · ¼-Kelly)` };
}

/**
 * The one place every "why"/pick card turns a stake fraction into markup —
 * a plain escaped stake line once a bankroll is set, or a clickable
 * "Bankroll not set" button before that (opens the Bankroll panel directly
 * via setBankrollOpen — see the delegated click listener on document.body)
 * instead of a bare, confusing percentage with nothing to be a percent of.
 */
function stakeLineHtml(stake, className = 'stake-line') {
  const result = formatStakeLine(stake);
  if (!result) return '';
  if (result.needsBankroll) {
    return `<div class="${className}"><button type="button" class="stake-bankroll-cta" data-bankroll-cta>Bankroll not set</button></div>`;
  }
  return `<div class="${className}">${esc(result.text)}</div>`;
}

/**
 * The algorithm's own sizing for a tracked play, in units — rendered on
 * the card itself, per explicit product direction ("post the unit size
 * recommendations on the card itself. Keep it units as every user has
 * different dollar amount units"). Confidence decides the number (see
 * engine.js's stakeUnitsForScore); this only says it.
 */
/**
 * A fallback-tier pick's marker, sitting inline with the sport chip.
 *
 * This used to be a full-width amber banner under the header, from when a
 * flagged pick was the rare exception. A thin slate can flag most of the
 * board (worker/src/tracking.js's guaranteeCount fallback — edge bar
 * intact, band and floor relaxed), so several identical alarm blocks would
 * stack down the page, each louder than the pick it labelled. When the
 * exception becomes common it stops
 * reading as a warning, so it's shaped as a category instead: same
 * disclosure, same reason (on the chip's tooltip), a great deal quieter.
 */
function flagChipHtml(flagged, reason) {
  if (!flagged) return '';
  const why = reason
    ? `Outside standard criteria: ${reason}`
    : 'Outside standard criteria';
  return `<span class="pick-flag-chip" title="${esc(why)}">Fallback</span>`;
}

function unitsLineHtml(units, className = 'units-line') {
  const n = Number(units);
  if (!Number.isFinite(n) || n <= 0) return '';
  const label = n === 1 ? '1 unit' : `${n} units`;
  return `<div class="${className}"><span class="units-value">${esc(label)}</span> — algorithm's suggested size</div>`;
}

/** Same stake line, for a single raw candidate rather than an assembled pick. */
function singleStakeLine(candidate) {
  return stakeLineHtml(suggestedStake(candidate));
}

/**
 * Whether a Pixel's Picks/Play of the Day pick is the app's locked, final
 * call for the day or still just a live lean — see worker/src/tracking.js's
 * PICK_LEAD_HOURS: a game's slot doesn't lock until it's close enough to
 * its own start, so a slot can show the current best candidate well before
 * that, clearly marked as subject to change. Shared between
 * renderPick (Pixel's Picks) and renderPotdCard (Play of the Day) so the
 * two surfaces read the same way.
 */
function renderLeanBadge(isLean) {
  return isLean
    ? `<div class="lean-badge is-lean"><span class="lean-dot"></span>LEAN &mdash; not locked in yet</div>`
    : `<div class="lean-badge is-final"><span class="lean-dot"></span>PICK LOCKED IN</div>`;
}

function renderConfidence(pick) {
  const color = confidenceColor(pick.score, state.minScore);
  // No ¼-Kelly stake line here: the algorithm sizes its own plays now, and
  // unitsLineHtml prints that directly beneath this bar. Two different
  // recommended stakes stacked on one card ("1 unit" over "Suggested stake:
  // 0.24u") just argue with each other — the units line is the answer.
  // percentile is only meaningful against the live pool topPicks() itself
  // ranked against — Pixel's Picks is a locked, server-
  // picked set with no "board" of its own left to compare against by the
  // time it's rendered, so this line is omitted rather than showing a
  // meaningless "beats 0%".
  const beatsLine = pick.percentile != null
    ? `<span>Beats ${Math.round(pick.percentile)}% of the board</span>`
    : '';

  return `
    <div class="confidence" style="--conf:${color}">
      <div class="conf-track">
        <span class="conf-fill" style="width:${Math.round(pick.score)}%"></span>
      </div>
      <div class="conf-label">
        <span>Confidence <span class="conf-score">${Math.round(pick.score)}</span>/100</span>
        ${beatsLine}
      </div>
      ${unitsLineHtml(pick.stakeUnits)}
    </div>`;
}

/**
 * One button per registered sportsbook. A book with no quote on this exact
 * line is rendered but disabled — knowing FanDuel isn't offering it is
 * information.
 */
function renderBooks(leg) {
  const offers = bookOffers(leg);

  const buttons = pricedBooks(Object.keys(SPORTSBOOKS))
    .map((id) => {
      const meta = SPORTSBOOKS[id];
      const offer = offers.get(id);

      if (!offer) {
        return `
          <span class="book-btn is-off" aria-disabled="true"
                title="${esc(meta.name)} isn't pricing this line">
            <span>${esc(meta.name)}</span>
            <span class="book-price">—</span>
          </span>`;
      }

      // Deep links only exist on The Odds API's paid tiers; otherwise this is
      // the book's front door and the user finds the line themselves.
      const href = offer.link ?? meta.url;
      const best = offer.american === leg.american;

      return `
        <a class="book-btn" style="--book:${esc(meta.color)}"
           href="${escUrl(href)}" target="_blank" rel="noopener">
          <span>${esc(meta.name)}</span>
          <span class="book-price">${esc(formatAmerican(offer.american))}</span>
          ${best ? '<span class="book-best">best</span>' : ''}
        </a>`;
    })
    .join('');

  return `<div class="books">${buttons}</div>`;
}

function renderLeg(leg, index, isCombo) {
  const whyId = `why-${leg.id.replace(/[^a-z0-9]/gi, '')}-${index}`;
  const detailId = `detail-${leg.id.replace(/[^a-z0-9]/gi, '')}-${index}`;
  const items = explain(leg).map((line) => `<li>${esc(line)}</li>`).join('');
  // Legs are numbered as they render so hydrateInsights can find each list
  // without having to escape bet ids into a CSS selector.
  const slot = renderedLegs.push(leg) - 1;

  const cancelled = isMma(leg.sportKey) && fightCancelled(cachedConsensusFeed(), { home: leg.home, away: leg.away });

  return `
    <div class="leg">
      ${isCombo ? `<p class="chip">Leg ${index + 1}</p>` : ''}

      <button type="button" class="leg-banner" aria-expanded="false" aria-controls="${detailId}">
        <span class="leg-banner-text">
          <p class="leg-selection">${esc(leg.selection)}</p>
          <p class="leg-matchup">${esc(leg.away)} @ ${esc(leg.home)} · ${esc(leg.marketLabel)}</p>
        </span>
        <span class="leg-banner-chevron" aria-hidden="true"></span>
      </button>

      <div class="leg-detail" id="${detailId}" hidden>
        ${cancelled ? `<p class="leg-cancelled">✕ This fight has been cancelled — it is no longer on the card.</p>` : ''}
        <dl class="meta">
          <div>
            <dt>When</dt>
            <dd>${esc(dateFmt.format(new Date(leg.commenceMs)))}</dd>
          </div>
          <div>
            <dt>Where</dt>
            <dd>Home: ${esc(leg.home)}</dd>
          </div>
          <div>
            <dt>Odds</dt>
            <dd><span class="book">${esc(formatAmerican(leg.american))}</span>
                at ${esc(leg.book)}</dd>
          </div>
          <div>
            <dt>Line seen</dt>
            <dd>${esc(relativeTime(leg.updatedMs))}</dd>
          </div>
        </dl>

        <div class="leg-foot">
          <button class="why-btn" aria-expanded="false" aria-controls="${whyId}"
                  aria-label="Why this pick is sharp">?</button>
          <span class="grade">fair ${esc(formatAmerican(leg.fairAmerican))} ·
            ${leg.bookCount} books</span>
          <button class="stats-btn" data-more-stats="${slot}" type="button">More Stats</button>
        </div>

        <div class="why" id="${whyId}" hidden>
          <h4>Why this is sharp</h4>
          <ul data-insights="${slot}">
            ${items}
            <li class="why-pending">Pulling form, head-to-head and injuries…</li>
          </ul>
        </div>

        ${renderBooks(leg)}
      </div>
    </div>`;
}

function renderPick(pick) {
  if (pick.degraded) return renderDegradedPick(pick);

  const isCombo = pick.type === 'combo';
  const lead = pick.legs[0];
  const sport = lead.sportTitle ?? lead.sportKey;
  const flagged = pick.meetsStandard === false;

  return `
    <article class="pick ${flagged ? 'is-outside-standard' : ''}">
      <div class="pick-head">
        <span class="pick-head-left">
          <span class="chip"><strong>${esc(sport)}</strong> ·
            ${isCombo ? (pick.sameGame ? 'Same game parlay' : '2-leg ticket') : 'Straight bet'}</span>
          ${flagChipHtml(flagged, pick.flagReason)}
        </span>
        <span class="price">${esc(formatAmerican(pick.american))}</span>
      </div>

      ${renderConfidence(pick)}

      ${isCombo ? `<p class="pair-note">${esc(pick.pairReason)}</p>` : ''}

      ${pick.legs.map((leg, i) => renderLeg(leg, i, isCombo)).join('')}
    </article>`;
}

/**
 * A locked Pixel's Picks pick whose game has already started or finished
 * (or whose market otherwise fell off the live board) — no live candidate
 * left to match by id, so there's no fresh book table or "why" panel to
 * show. Renders from the stored tracked record alone: selection, price at
 * lock time, and result status. Mirrors Full Slate's own finished-game
 * treatment (score/result shown, no live market grid) rather than inventing
 * a new visual language.
 */
function renderDegradedPick(pick) {
  const record = pick.record;
  const flagged = pick.meetsStandard === false;
  const resultClass = record.status === 'won' ? 'win' : record.status === 'lost' ? 'loss' : '';
  const statusLabel = record.status === 'won' ? 'Won'
    : record.status === 'lost' ? 'Lost'
    : record.commenceMs <= Date.now() ? 'Live / Final' : 'Locked';

  return `
    <article class="pick ${flagged ? 'is-outside-standard' : ''}">
      <div class="pick-head">
        <span class="pick-head-left">
          <span class="chip"><strong>${playKindLabel(record)}</strong></span>
          ${flagChipHtml(flagged, record.flagReason)}
        </span>
        <span class="price">${esc(formatAmerican(pick.american))}</span>
      </div>

      <div class="confidence" style="--conf:${confidenceColor(pick.score, state.minScore)}">
        <div class="conf-track"><span class="conf-fill" style="width:${Math.round(pick.score)}%"></span></div>
        <div class="conf-label"><span>Confidence <span class="conf-score">${Math.round(pick.score)}</span>/100</span></div>
        ${unitsLineHtml(pick.stakeUnits)}
      </div>

      ${record.type === 'combo' && record.pairReason ? `<p class="pair-note">${esc(record.pairReason)}</p>` : ''}
      ${record.type !== 'combo' && record.singleReason ? `<p class="pair-note">${esc(record.singleReason)}</p>` : ''}

      <!-- Wrapped in .leg for the same 14px inset the live card's legs carry.
           Bare here, these two sat flush against the card's edge while the
           confidence block above them was inset — the same misalignment the
           units line had, on the surface that renders a started or finished
           pick. -->
      ${record.type === 'combo' && Array.isArray(record.legs)
        ? record.legs.map((leg, i) => renderTicketLegRow(leg, i, record)).join('')
        : `<div class="leg">
        <p class="leg-selection">${esc(record.selection)}</p>
        <p class="leg-matchup">${esc(record.away)} @ ${esc(record.home)} ·
          <span class="schedule-result ${resultClass}">${esc(statusLabel)}</span></p>
        ${propProfileHtml(record)}
      </div>`}
    </article>`;
}

/** What a stored play is called on its card: the ticket's shape, or the straight play's kind. */
function playKindLabel(record) {
  if (record.type === 'combo') return record.sameGame ? 'Same game parlay' : '2-leg ticket';
  return record.kind === 'prop' ? 'Player prop' : 'Straight bet';
}

/**
 * The game-log case a player-prop leg or play was chosen on, as the chip
 * row every prop research tool shows: hit rate over the last five, the
 * last ten and the season, the season average beside the line, and the
 * final number once the game is in. One row, scannable, the same on every
 * card.
 */
function propProfileHtml(leg) {
  if (leg?.kind !== 'prop' || !leg.profile) return '';
  const p = leg.profile;
  const pct = (v) => `${Math.round(v * 100)}%`;
  const tone = (v) => (v >= 0.8 ? 'is-hot' : v >= 0.6 ? 'is-warm' : 'is-cold');
  const chips = [
    Number.isFinite(p.l5) ? `<span class="hit-chip ${tone(p.l5)}"><span class="hit-chip-k">L5</span>${pct(p.l5)}</span>` : '',
    Number.isFinite(p.l10) ? `<span class="hit-chip ${tone(p.l10)}"><span class="hit-chip-k">L10</span>${pct(p.l10)}</span>` : '',
    Number.isFinite(p.season) ? `<span class="hit-chip ${tone(p.season)}"><span class="hit-chip-k">Season</span>${pct(p.season)} <small>(${p.games})</small></span>` : '',
    Number.isFinite(p.avgSeason) ? `<span class="hit-chip is-avg"><span class="hit-chip-k">Avg</span>${esc(String(p.avgSeason))}</span>` : '',
    leg.actual != null ? `<span class="hit-chip is-final"><span class="hit-chip-k">Final</span>${esc(String(leg.actual))}</span>` : '',
  ].filter(Boolean).join('');
  return `<div class="hit-chips" aria-label="${esc(leg.playerName)} hit rates at ${esc(String(leg.need))}+">${chips}</div>`;
}

/**
 * One leg of a stored ticket (docs/tickets.js), from the record alone: the
 * selection, its game and price, and its own graded status once in — a
 * ticket settles leg by leg, and which leg missed is the part worth
 * seeing. A prop leg also quotes the game-log numbers it was chosen on.
 */
function renderTicketLegRow(leg, index, record) {
  const status = leg.status && leg.status !== 'pending' ? leg.status
    : record.status === 'pending' && leg.commenceMs > Date.now() ? 'locked'
    : 'live';
  const label = { won: 'Won', lost: 'Lost', void: 'Void', locked: 'Locked', live: 'Live / Final' }[status];
  const cls = status === 'won' ? 'win' : status === 'lost' ? 'loss' : '';
  const role = index === 0 ? 'Anchor' : 'Partner';
  const profile = propProfileHtml(leg);
  return `<div class="leg">
      <p class="chip">${role}${leg.sportTitle ? ` · ${esc(leg.sportTitle)}` : ''}</p>
      <p class="leg-selection">${esc(leg.selection)} <span class="book">${esc(formatAmerican(leg.american))}</span></p>
      <p class="leg-matchup">${esc(leg.away)} @ ${esc(leg.home)} · ${esc(leg.marketLabel ?? leg.marketKey ?? '')}${leg.book ? ` · ${esc(leg.book)}` : ''} ·
        <span class="schedule-result ${cls}">${esc(label)}</span></p>
      ${profile}
    </div>`;
}

function renderSlate(slate) {
  renderedLegs.length = 0;

  if (!slate.picks.length) {
    el.picks.innerHTML = `<p class="empty">No locks clear the sharp standard right
      now, check back closer to game time, or see everything on Full Slate.</p>`;
    return;
  }
  el.picks.innerHTML = slate.picks.map(renderPick).join('');
  hydrateInsights();
}

/**
 * Shared side-panel open/close for Bankroll and Guide — they slide from the
 * same edge and share one scrim, so only one can be open at a time. Opening
 * one closes whichever else was open rather than stacking.
 */
let openAside = null; // { panel, toggle } or null

function setAsideOpen(panel, toggle, open, { onOpen, focusEl, scrim = true } = {}) {
  if (open && openAside && openAside.panel !== panel) {
    openAside.panel.hidden = true;
    openAside.toggle.setAttribute('aria-expanded', 'false');
  }
  panel.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  // The scrim is a full-viewport overlay (position: fixed, inset: 0), not
  // just a backdrop behind the panel's own width — with it shown, it sits
  // above the rest of the page at a higher z-index than everything except
  // the panel itself, silently swallowing clicks anywhere on screen. Fine
  // for a true modal (Bankroll/Guide/About/Tracking), wrong for the More
  // Stats drawer: clicking a different Full Slate market cell while the
  // drawer is already open is the expected way to browse it, not a mistake
  // to block. scrim: false (passed by setStatsDrawerOpen) keeps the rest of
  // the page fully clickable while that drawer is open.
  el.scrim.hidden = !(open && scrim);
  openAside = open ? { panel, toggle } : null;
  if (open) {
    onOpen?.();
    focusEl?.focus();
  }
}

function setBankrollOpen(open) {
  setAsideOpen(el.bankrollPanel, el.bankrollToggle, open, {
    onOpen: renderBankrollPanel,
    focusEl: el.bankrollClose,
  });
}

function setGuideOpen(open) {
  setAsideOpen(el.guidePanel, el.guideToggle, open, { focusEl: el.guideClose });
}

const aboutBuildFmt = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

function renderAboutPanel() {
  let when = 'unknown';
  if (BUILD_INFO.builtAt) {
    const built = new Date(BUILD_INFO.builtAt);
    if (!Number.isNaN(built.getTime())) {
      // Format in America/New_York timezone (EDT in summer, EST in winter)
      const estTime = new Date(built.toLocaleString('en-US', { timeZone: 'America/New_York' }));
      const parts = new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'America/New_York',
      }).formatToParts(built);

      const formatted = parts.map(p => p.value).join('');
      const tz = built.toLocaleString('en-US', { timeZone: 'America/New_York', timeZoneName: 'short' }).split(' ').pop();
      when = `${formatted} ${tz}`;
    }
  }
  el.aboutVersion.textContent = `Version ${BUILD_INFO.version} · ${when}`;
  el.aboutVersion.title = `commit ${BUILD_INFO.commit}`;
}

function setAboutOpen(open) {
  setAsideOpen(el.aboutPanel, el.aboutToggle, open, { onOpen: renderAboutPanel, focusEl: el.aboutClose });
}

/* ---------------------------------------------------------------- */
/* More Stats drawer                                                 */
/* ---------------------------------------------------------------- */

// setAsideOpen expects one fixed toggle button to sync aria-expanded with;
// the stats drawer is opened from a different button on every leg rendered,
// so there's no single element that relationship applies to. A no-op stand-in
// keeps this drawer in the same "one aside open at a time, shared scrim"
// system as History/Bankroll/Guide without touching any real button's ARIA
// state incorrectly.
const statsDrawerToggleStub = { setAttribute() {} };

function setStatsDrawerOpen(open) {
  setAsideOpen(el.statsDrawer, statsDrawerToggleStub, open, { focusEl: el.statsDrawerClose, scrim: false });
}

/** Every book's price on this exact line, sorted best to worst, with the
 * implied probability that price carries — the same quotes already backing
 * the book buttons on the compact card, just as a full table instead of a
 * greyed-out/highlighted row of pills. */
function renderPriceTable(leg) {
  if (!leg.quotes?.length) return '';
  const sorted = [...leg.quotes].sort((a, b) => b.decimal - a.decimal);
  const rows = sorted.map((q, i) => {
    // Only books in the SPORTSBOOKS registry get a homepage link — an
    // unlisted book (one The Odds API prices but this app doesn't have a
    // registry entry for) still shows its price, just as plain text.
    const registryUrl = SPORTSBOOKS[bookIdFor(q.bookKey)]?.url;
    const bookCell = registryUrl
      ? `<a href="${escUrl(registryUrl)}" target="_blank" rel="noopener noreferrer">${esc(q.book)}</a>`
      : esc(q.book);
    return `
    <tr class="${i === 0 ? 'is-best' : ''}">
      <td>${bookCell}</td>
      <td>${esc(formatAmerican(q.american))}</td>
      <td>${(impliedProb(q.american) * 100).toFixed(1)}%</td>
    </tr>`;
  }).join('');

  return `
    <div class="stats-section">
      <h3>Every Book on This Line</h3>
      <div class="stats-table-scroll">
        <table class="stats-table">
          <thead><tr><th>Book</th><th>Price</th><th>Implied</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
}

/** Small stat pills for whatever weather fields are actually present — never
 * a fabricated placeholder for the fields that aren't (see weatherFor()). */
function renderWeatherPills(weather) {
  if (!weather) return '';
  const pills = [];
  if (weather.temperatureF != null) pills.push(`${weather.temperatureF}°F`);
  if (weather.shortForecast) pills.push(weather.shortForecast);
  if (weather.windSpeed) {
    pills.push(`Wind ${weather.windSpeed}${weather.windDirection ? ` ${weather.windDirection}` : ''}`);
  }
  if (weather.precipChance != null) pills.push(`${weather.precipChance}% precip`);
  if (!pills.length && weather.roof !== 'retractable') return '';

  const chips = pills.map((p) => `<span class="stat-pill">${esc(p)}</span>`).join('');
  const roofPill = weather.roof === 'retractable'
    ? `<span class="stat-pill is-warn">Retractable roof, status unknown</span>`
    : '';
  return `<div class="stats-pills">${chips}${roofPill}</div>`;
}

/** The tiered research bullets (same tags Play of the Day groups by),
 * presented as separate labelled sections instead of one flat list. */
function renderStatsResearch(bullets) {
  const personnel = insightsByTier(bullets, 'personnel');
  const supporting = insightsByTier(bullets, 'supporting');
  const environmental = [
    ...insightsByTier(bullets, 'environmental'),
    ...insightsByTier(bullets, 'situational'),
  ];

  const section = (title, items) => (items.length ? `
    <div class="stats-section">
      <h3>${esc(title)}</h3>
      <ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </div>` : '');

  return [
    section('Primary Personnel & Direct Matchup', personnel),
    section('Supporting Cast & Availability', supporting),
    section('Environmental & Situational Notes', environmental),
  ].join('');
}

/** Physical-attribute pills for one fighter, from Sherdog's bio box — only
 * the fields that actually parsed; reach and stance are frequently absent
 * on Sherdog and are simply not shown rather than guessed at. */
function renderMmaBio(fighter) {
  const b = fighter?.bio;
  const ufcB = fighter?.ufc?.bio;
  if (!b && !ufcB) return '';
  const parts = [];
  if (b?.age != null) parts.push(`${b.age} yrs`);
  else if (ufcB?.age) parts.push(`${ufcB.age} yrs`);
  if (b?.height) parts.push(b.height);
  if (b?.weight) parts.push(b.weight);
  if (b?.reach) parts.push(`${b.reach} reach`);
  if (b?.stance) parts.push(b.stance);
  if (b?.weightClass) parts.push(b.weightClass);
  // ufc.com fields only fill gaps Sherdog's own bio left — never override a
  // Sherdog value that's already there, just cover what's missing.
  if (!b?.reach && ufcB?.reach) parts.push(`${ufcB.reach}" reach (UFC.com)`);
  if (ufcB?.trainsAt && !b?.association) parts.push(ufcB.trainsAt);
  return parts.length ? `<div class="stats-pills">${parts.map((p) => `<span class="stat-pill">${esc(p)}</span>`).join('')}</div>` : '';
}

const MMA_STREAK_LABEL = { win: 'Win', loss: 'Loss', draw: 'Draw', nc: 'NC' };

function mmaDetailRow(label, value) {
  return `<div class="learning-table-row mma-detail-row"><div class="label">${esc(label)}</div><div class="stat">${esc(value)}</div></div>`;
}

/**
 * Nickname, current streak, nationality, and location, from Sherdog's own
 * profile header (worker/src/mma.js). Sherdog carries exactly one location
 * field per fighter, not a separate birthplace-vs-training-camp split, so
 * it's labeled "Based In" here rather than asserting a distinction the
 * source data doesn't actually make.
 */
function renderMmaFighterDetails(fighter) {
  if (!fighter) return '';
  const rows = [];
  if (fighter.nickname) rows.push(mmaDetailRow('Nickname', `"${fighter.nickname}"`));
  if (fighter.record) {
    const r = fighter.record;
    rows.push(mmaDetailRow('Pro MMA Record', `${r.wins}-${r.losses}${r.draws ? `-${r.draws}` : ''}`));
  }
  if (fighter.streak) {
    const label = MMA_STREAK_LABEL[fighter.streak.result] ?? fighter.streak.result;
    rows.push(mmaDetailRow('Current Streak', `${fighter.streak.count} ${label}${fighter.streak.count === 1 ? '' : 's'}`));
  }
  if (fighter.nationality) rows.push(mmaDetailRow('Nationality', fighter.nationality));
  if (fighter.location) rows.push(mmaDetailRow('Based In', fighter.location));
  if (!rows.length) return '';
  return `<p class="stats-fighter-label">${esc(fighter.name)}</p><div class="learning-table">${rows.join('')}</div>`;
}

// How many of a fighter's most recent fights get an opponent's
// record-at-the-time shown — matches worker/src/mma.js's own
// OPPONENT_RECORD_LOOKBACK; fights beyond this still show in the table,
// just without that one column filled in, since fetching a whole career's
// worth of opponent profiles isn't worth the extra cost for older fights.
const MMA_OPPONENT_RECORD_LOOKBACK = 10;

/**
 * Full professional bout history — every completed fight Sherdog has on
 * file, opponent, opponent's OWN record as of that specific fight (not
 * their current record, which would misrepresent an old win over a then-green
 * prospect who's since built a long career), method, event, and date.
 */
function renderMmaProfessionalBouts(fighter) {
  if (!fighter?.history?.length) return '';
  const rows = fighter.history.map((f) => {
    const badge = { win: 'W', loss: 'L', draw: 'D', nc: 'NC' }[f.result] ?? '?';
    const badgeClass = f.result === 'win' ? 'is-win' : f.result === 'loss' ? 'is-loss' : '';
    const oppRecord = f.opponentRecordAtTime
      ? `${f.opponentRecordAtTime.wins}-${f.opponentRecordAtTime.losses}${f.opponentRecordAtTime.draws ? `-${f.opponentRecordAtTime.draws}` : ''}`
      : '—';
    return `
      <tr>
        <td><span class="form-badge ${badgeClass}">${esc(badge)}</span></td>
        <td>${esc(f.opponent ?? '—')}</td>
        <td>${esc(oppRecord)}</td>
        <td>${esc(f.method ?? '—')}</td>
        <td>${esc(f.event ?? '—')}</td>
        <td>${esc(f.date ?? '—')}</td>
      </tr>`;
  }).join('');

  return `
    <p class="stats-fighter-label">${esc(fighter.name)}</p>
    <div class="stats-table-scroll">
      <table class="stats-table">
        <thead><tr><th></th><th>Opponent</th><th>Opp. Record*</th><th>Method</th><th>Event</th><th>Date</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="stats-source-note">*Opponent's record as of that fight, shown for the most recent ${MMA_OPPONENT_RECORD_LOOKBACK} bouts.</p>`;
}

/* ------------------------------------------------------------------ */
/* Tennis breakdown                                                     */
/* ------------------------------------------------------------------ */

// The archive plus both player names for whichever tennis drawer is
// currently open — read by the surface-filter click handler below, since
// clicking a filter re-renders just the filter body, not the whole drawer.
let tennisBreakdownState = null;

function tennisFormTable(form) {
  if (!form.length) return `<p class="empty-inline">No matches for this filter.</p>`;
  const rows = form.map((m) => `
    <tr>
      <td>${esc(m.dateLabel)}</td>
      <td>${esc(m.opponent ?? '—')}</td>
      <td>${esc(m.round ?? '—')}</td>
      <td>${esc(m.surface ?? '—')}${m.retired ? ' <span class="stat-pill is-warn">ret.</span>' : ''}</td>
      <td><span class="form-badge ${m.result === 'W' ? 'is-win' : 'is-loss'}">${m.result}</span></td>
    </tr>`).join('');
  return `
    <div class="stats-table-scroll">
      <table class="stats-table">
        <thead><tr><th>Date</th><th>Opponent</th><th>Round</th><th>Surface</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function tennisH2hTable(h2h) {
  if (!h2h) return '';
  if (!h2h.meetings.length) return `<p class="empty-inline">No meetings between these two on this filter.</p>`;
  const rows = h2h.meetings.map((m) => `
    <tr>
      <td>${esc(m.dateLabel)}</td>
      <td>${esc(m.round ?? '—')}</td>
      <td>${esc(m.surface ?? '—')}</td>
      <td>${esc(m.winner)}</td>
    </tr>`).join('');
  return `
    <p class="stats-fighter-label">${esc(h2h.aName)} ${h2h.aWins} – ${h2h.bWins} ${esc(h2h.bName)}</p>
    <div class="stats-table-scroll">
      <table class="stats-table">
        <thead><tr><th>Date</th><th>Round</th><th>Surface</th><th>Winner</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function renderTennisFilterBody(filter) {
  const { data, away, home } = tennisBreakdownState;
  const formAway = tennisRecentForm(data, away, { filter, limit: 8 });
  const formHome = tennisRecentForm(data, home, { filter, limit: 8 });
  const h2h = tennisHeadToHead(data, away, home, { filter });

  const formHtml = [
    formAway.length ? `<p class="stats-fighter-label">${esc(away)}: Recent Form</p>${tennisFormTable(formAway)}` : '',
    formHome.length ? `<p class="stats-fighter-label">${esc(home)}: Recent Form</p>${tennisFormTable(formHome)}` : '',
  ].filter(Boolean).join('');

  if (!formHtml && !h2h?.meetings.length) {
    return `<p class="empty-inline">No archived matches for either player on this filter.</p>`;
  }

  return `
    ${formHtml}
    <p class="stats-fighter-label">Head-to-Head</p>
    ${tennisH2hTable(h2h)}`;
}

/**
 * Recent form and head-to-head, filterable by surface — built entirely from
 * the tennis-data.co.uk archive already bundled with this app (no live
 * fetch, no new source). Surface filter options are generated from what this
 * specific archive actually contains (see tennisSurfaceFilters), so a tour
 * with no indoor hard-court events simply doesn't offer that button rather
 * than offering one that always comes back empty.
 */
function renderTennisBreakdown(data, away, home) {
  if (!data?.matches?.length) return '';
  tennisBreakdownState = { data, away, home };

  const filters = tennisSurfaceFilters(data);
  const filterButtons = filters.map((f, i) => `
    <button type="button" class="surface-btn ${i === 0 ? 'is-active' : ''}" data-surface-key="${esc(f.key)}">${esc(f.label)}</button>`).join('');

  return `
    <div class="stats-section tennis-breakdown">
      <h3>Recent Form &amp; Head-to-Head <span class="stats-source">via tennis-data.co.uk</span></h3>
      <div class="surface-filters">${filterButtons}</div>
      <div id="tennisFilterBody">${renderTennisFilterBody(filters[0])}</div>
    </div>`;
}

/**
 * Head-to-head fighter photos — ufc.com's official photo first (sharper,
 * more current) when the fighter has a UFC.com profile, Sherdog's own photo
 * otherwise. A fighter with neither just gets an initial in a plain circle —
 * never a stock/placeholder image standing in for a real one.
 */
function renderMmaPhotos(me, opponent) {
  const initials = (name) => esc((name ?? '?').trim().charAt(0).toUpperCase());
  const photoOf = (fighter) => fighter?.ufc?.photo ?? fighter?.photo ?? null;
  // mma-photo-a/-b carry the same red/blue fighter-A/fighter-B convention
  // every compareRow-based section below uses, so the photo border and name
  // color are the one visual key the whole drawer's color-coding hangs off.
  const side = (fighter, sideClass) => fighter ? `
    <div class="mma-photo-side ${sideClass}">
      <div class="mma-badge-slot">${isUfcDebut(fighter) ? `<span class="mma-ufc-debut-badge">UFC Debut</span>` : ''}</div>
      ${photoOf(fighter)
        ? `<img class="mma-photo" src="${esc(photoOf(fighter))}" alt="${esc(fighter.name)}" loading="lazy"
             data-photo-fallback="${initials(fighter.name)}">`
        : `<span class="mma-photo mma-photo-fallback">${initials(fighter.name)}</span>`}
      <p class="mma-photo-name">${esc(fighter.name)}</p>
    </div>` : '';

  if (!photoOf(me) && !photoOf(opponent)) return '';
  return `
    <div class="mma-photo-row">
      ${side(me, 'mma-photo-a')}
      ${opponent ? '<span class="mma-photo-vs">VS</span>' : ''}
      ${side(opponent, 'mma-photo-b')}
    </div>`;
}

/**
 * Head-to-head player photos for tennis "More Info" — Wikipedia-sourced
 * (see worker/src/tennis-photo.js), reusing the same photo-row markup/CSS
 * as renderMmaPhotos above rather than duplicating it under a new name.
 * Renders nothing when neither player has a confidently-matched photo,
 * same as renderMmaPhotos — a pair of bare initials circles on every
 * single tennis match (Wikipedia's coverage is real but not total) would
 * read as noise, not as the feature working.
 */
function renderTennisPhotos(photos, away, home) {
  const initials = (name) => esc((name ?? '?').trim().charAt(0).toUpperCase());
  const side = (name, photo, sideClass) => `
    <div class="mma-photo-side ${sideClass}">
      ${photo
        ? `<img class="mma-photo" src="${esc(photo)}" alt="${esc(name)}" loading="lazy"
             data-photo-fallback="${initials(name)}">`
        : `<span class="mma-photo mma-photo-fallback">${initials(name)}</span>`}
      <p class="mma-photo-name">${esc(name)}</p>
    </div>`;

  const homePhoto = photos?.a?.photo ?? null;
  const awayPhoto = photos?.b?.photo ?? null;
  if (!homePhoto && !awayPhoto) return '';

  return `
    <div class="mma-photo-row">
      ${side(home, homePhoto, 'mma-photo-a')}
      <span class="mma-photo-vs">VS</span>
      ${side(away, awayPhoto, 'mma-photo-b')}
    </div>`;
}

/**
 * Overall record plus a last-five-fights strip — five small circles, newest
 * first, green "W" for a win and red "L" for a loss (amber for a draw/no
 * contest, since those aren't "W or L" either). Renders under the fighter
 * photos whether or not a photo actually loaded for either side, since the
 * record itself comes from Sherdog (worker/src/mma.js) independently of
 * whether either fighter has a photo on file.
 */
function lastFiveCircles(history) {
  const RESULT = {
    win: { label: 'W', cls: 'is-win' },
    loss: { label: 'L', cls: 'is-loss' },
    draw: { label: 'D', cls: 'is-draw' },
    nc: { label: 'NC', cls: 'is-draw' },
  };
  const recent = (history ?? []).slice(0, 5);
  if (!recent.length) return '';
  return recent
    .map((f) => {
      const r = RESULT[f.result] ?? { label: '?', cls: 'is-draw' };
      return `<span class="mma-form-circle ${r.cls}" title="${esc(f.opponent ? `vs ${f.opponent}` : '')}">${r.label}</span>`;
    })
    .join('');
}

function renderMmaRecordStrip(fighter) {
  if (!fighter) return '';
  const r = fighter.record;
  const recordStr = r ? `${r.wins}-${r.losses}${r.draws ? `-${r.draws}` : ''}` : null;
  const circles = lastFiveCircles(fighter.history);
  if (!recordStr && !circles) return '';
  return `
    <div class="mma-record-strip">
      <p class="mma-record-name">${esc(fighter.name)}</p>
      ${recordStr ? `<p class="mma-record-overall">${esc(recordStr)} <span class="mma-record-caption">overall</span></p>` : ''}
      ${circles ? `<div class="mma-form-circles">${circles}<span class="mma-record-caption">last 5</span></div>` : ''}
    </div>`;
}

/**
 * The UFC.com-style tabbed matchup comparison — Matchup Stats / Win By /
 * Significant Strikes / Grappling, each fighter's number on its own side of
 * a shared label, matching the layout of ufc.com's own pre-fight comparison
 * widget. Needs both fighters resolved (a comparison against nobody isn't
 * one); a side missing a given stat shows "—" rather than a guessed value,
 * same honesty policy as the rest of this drawer.
 */
function compareSplit(aVal, bVal) {
  const a = typeof aVal === 'number' ? aVal : 0;
  const b = typeof bVal === 'number' ? bVal : 0;
  const total = a + b;
  if (total <= 0) return [0, 0];
  return [Math.round((a / total) * 100), Math.round((b / total) * 100)];
}

function compareRow(label, aVal, bVal, unit = '') {
  const fmt = (v) => (v == null ? '—' : `${v}${unit}`);
  const [aPct, bPct] = compareSplit(aVal, bVal);
  return `
    <div class="compare-row">
      <div class="compare-values">
        <span class="compare-val compare-val-a">${esc(fmt(aVal))}</span>
        <span class="compare-label">${esc(label)}</span>
        <span class="compare-val compare-val-b">${esc(fmt(bVal))}</span>
      </div>
      <div class="compare-bar">
        <span class="compare-bar-a" style="width:${aPct}%"></span>
        <span class="compare-bar-b" style="width:${bPct}%"></span>
      </div>
    </div>`;
}

function textCompareRow(label, aVal, bVal) {
  return `
    <div class="compare-row compare-row-text">
      <span class="compare-val compare-val-a">${esc(aVal ?? '—')}</span>
      <span class="compare-label">${esc(label)}</span>
      <span class="compare-val compare-val-b">${esc(bVal ?? '—')}</span>
    </div>`;
}

/** Red/blue name header (fighter A / fighter B, the same pairing every
 * compareRow below uses) — shared by every dual-fighter section in the MMA
 * breakdown so "which color is whose" only has to be learned once per
 * drawer. Omitted when there's no resolved opponent to pair against. */
function mmaCompareHeader(me, opponent) {
  if (!opponent) return '';
  return `
    <div class="compare-header">
      <span class="compare-fighter-a">${esc(me.name)}</span>
      <span class="compare-fighter-b">${esc(opponent.name)}</span>
    </div>`;
}

/**
 * A titled group of compareRow()s — the condensed, color-coded replacement
 * for what used to be two separate stacked per-fighter bar lists (one green
 * block for `me`, a second green block for `opponent`, each repeating the
 * fighter's name). One row per metric instead, `me` always red (fighter A)
 * and `opponent` always blue (fighter B), matching the same pairing
 * renderUfcStatComparison's Matchup Comparison tabs already use — so the
 * whole drawer reads by one consistent color convention rather than each
 * section inventing its own. `pairs` is `[label, meVal, oppVal, unit?]`;
 * a still-real fighter with no opponent resolved just shows red bars with
 * the b-side reading "—" (compareRow's own existing missing-data handling),
 * rather than this needing a separate single-fighter layout to maintain.
 */
function mmaCompareSection(title, me, opponent, pairs, sourceLabel = null) {
  if (!pairs.length) return '';
  const rows = pairs.map(([label, a, b, unit]) => compareRow(label, a, b, unit)).join('');
  const heading = sourceLabel
    ? `${esc(title)} <span class="stats-source">${esc(sourceLabel)}</span>`
    : esc(title);
  return `<div class="stats-section mma-compare"><h3>${heading}</h3>${mmaCompareHeader(me, opponent)}${rows}</div>`;
}

const LAST_FIGHT_LABEL = { win: 'Win', loss: 'Loss', draw: 'Draw', nc: 'NC' };

function fighterCountry(fighter) {
  const pob = fighter?.ufc?.bio?.placeOfBirth;
  if (!pob) return null;
  const parts = pob.split(',').map((s) => s.trim()).filter(Boolean);
  return parts[parts.length - 1] ?? null;
}

function mmaMatchupStatsTab(me, opponent) {
  const recordOf = (f) => (f?.record ? `${f.record.wins}-${f.record.losses}${f.record.draws ? `-${f.record.draws}` : ''}` : null);
  const lastFightOf = (f) => LAST_FIGHT_LABEL[f?.history?.[0]?.result] ?? null;
  return [
    textCompareRow('Record', recordOf(me), recordOf(opponent)),
    textCompareRow('Last Fight', lastFightOf(me), lastFightOf(opponent)),
    textCompareRow('Country', fighterCountry(me), fighterCountry(opponent)),
  ].join('');
}

function mmaWinByTab(me, opponent) {
  const pctFor = (f, label) => f?.ufc?.winMethod?.find((w) => w.label === label)?.pct ?? null;
  return [
    compareRow('KO/TKO', pctFor(me, 'KO/TKO'), pctFor(opponent, 'KO/TKO'), '%'),
    compareRow('Submission', pctFor(me, 'SUB'), pctFor(opponent, 'SUB'), '%'),
    compareRow('Decision', pctFor(me, 'DEC'), pctFor(opponent, 'DEC'), '%'),
  ].join('');
}

function mmaStrikesTab(me, opponent) {
  return [
    compareRow('Landed Per Min', me?.ufc?.sigStrikeLandedPerMin, opponent?.ufc?.sigStrikeLandedPerMin),
    compareRow('Significant Strikes', me?.ufc?.strikingAccuracy, opponent?.ufc?.strikingAccuracy, '%'),
    compareRow('Absorbed Per Min', me?.ufc?.sigStrikeAbsorbedPerMin, opponent?.ufc?.sigStrikeAbsorbedPerMin),
  ].join('');
}

function mmaGrapplingTab(me, opponent) {
  return [
    compareRow('Takedown Avg', me?.ufc?.takedownAvgPer15Min, opponent?.ufc?.takedownAvgPer15Min),
    compareRow('Takedown Accuracy', me?.ufc?.takedownAccuracy, opponent?.ufc?.takedownAccuracy, '%'),
    compareRow('Takedown Defense', me?.ufc?.takedownDefense, opponent?.ufc?.takedownDefense, '%'),
  ].join('');
}

const MMA_COMPARE_TABS = [
  { key: 'matchup', label: 'Matchup Stats', build: mmaMatchupStatsTab },
  { key: 'winby', label: 'Win By', build: mmaWinByTab },
  { key: 'strikes', label: 'Significant Strikes', build: mmaStrikesTab },
  { key: 'grappling', label: 'Grappling', build: mmaGrapplingTab },
];

// The two fighters for whichever MMA drawer is currently open — read by the
// tab-switch click handler below, since clicking a tab re-renders just the
// tab body, not the whole drawer. Same pattern as tennisBreakdownState.
let mmaCompareState = null;

function renderUfcStatComparison(me, opponent) {
  if (!me || !opponent) return '';
  const hasSherdog = me.record || opponent.record || me.history?.length || opponent.history?.length;
  const hasUfc = me.ufc || opponent.ufc;
  if (!hasSherdog && !hasUfc) return '';

  mmaCompareState = { me, opponent };
  const tabButtons = MMA_COMPARE_TABS
    .map((t, i) => `<button type="button" class="compare-tab-btn ${i === 0 ? 'is-active' : ''}" data-mma-compare-tab="${esc(t.key)}">${esc(t.label)}</button>`)
    .join('');

  return `
    <div class="stats-section mma-compare">
      <h3>Matchup Comparison <span class="stats-source">via UFC.com</span></h3>
      ${mmaCompareHeader(me, opponent)}
      <div class="compare-tabs">${tabButtons}</div>
      <div id="mmaCompareBody">${MMA_COMPARE_TABS[0].build(me, opponent)}</div>
    </div>`;
}

/**
 * The MMA Fantasy-style breakdown: photos, physical attributes, career rate
 * stats, data reliability, method-of-victory/defeat bars, round-ended
 * distribution, activity by year, and common opponents. Sherdog
 * (worker/src/mma.js) supplies cross-promotion history and bio; ufc.com
 * (worker/src/ufc.js) supplies career rate stats — striking/takedown
 * accuracy and significant-strike-by-position — for whichever fighters have
 * actually competed in the UFC. UFCStats.com would have been the more
 * obvious source for those exact numbers, but serves a JS anti-bot
 * "checking your browser" challenge to every request this app's Cloudflare
 * Worker makes to it (confirmed live, and confirmed it isn't Worker-
 * specific — a plain curl from an ordinary machine gets the identical
 * challenge). ufc.com's own athlete pages carry the same core numbers with
 * no such wall.
 */
function renderMmaMoneylines(leg) {
  if (!leg || !leg.quotes?.length) return '';
  // Show the best moneyline price available across all books
  const sorted = [...leg.quotes].sort((a, b) => b.decimal - a.decimal);
  const bestQuote = sorted[0];
  if (!bestQuote) return '';

  const bestBooks = {};
  for (const q of leg.quotes) {
    if (!bestBooks[q.american] || q.decimal > bestBooks[q.american].decimal) {
      bestBooks[q.american] = q;
    }
  }
  const uniquePrices = Object.values(bestBooks).sort((a, b) => b.decimal - a.decimal).slice(0, 3);

  return `
    <div class="stats-section">
      <h3>Moneyline (${esc(leg.away)} vs ${esc(leg.home)})</h3>
      <div class="stats-pills">
        ${uniquePrices.map((q) => `<span class="stat-pill">${esc(q.book)}: ${esc(formatAmerican(q.american))} (${(impliedProb(q.american) * 100).toFixed(1)}%)</span>`).join('')}
      </div>
    </div>`;
}

function renderMmaBreakdown(mmaContext, subjectName, leg = null) {
  const { me, opponent } = resolveMmaFighters(mmaContext, subjectName);
  if (!me) return '';

  const sections = [];

  const photos = renderMmaPhotos(me, opponent);
  if (photos) sections.push(photos);

  // Moneylines section — always shown when odds are available
  const moneylineHtml = leg ? renderMmaMoneylines(leg) : '';
  if (moneylineHtml) sections.push(moneylineHtml);

  // Record + last-five-fights strip — always shown when the data's there,
  // regardless of whether a photo actually rendered above for either side.
  const recordStrip = [renderMmaRecordStrip(me), opponent ? renderMmaRecordStrip(opponent) : '']
    .filter(Boolean)
    .join('');
  if (recordStrip) sections.push(`<div class="stats-section mma-record-section">${recordStrip}</div>`);

  const compareHtml = opponent ? renderUfcStatComparison(me, opponent) : '';
  if (compareHtml) sections.push(compareHtml);

  const bioMe = renderMmaBio(me);
  const bioOpp = opponent ? renderMmaBio(opponent) : '';
  if (bioMe || bioOpp) {
    sections.push(`
      <div class="stats-section">
        <h3>Physical Attributes</h3>
        ${bioMe ? `<p class="stats-fighter-label">${esc(me.name)}</p>${bioMe}` : ''}
        ${bioOpp ? `<p class="stats-fighter-label">${esc(opponent.name)}</p>${bioOpp}` : ''}
      </div>`);
  }

  const detailsMe = renderMmaFighterDetails(me);
  const detailsOpp = opponent ? renderMmaFighterDetails(opponent) : '';
  if (detailsMe || detailsOpp) {
    sections.push(`
      <div class="stats-section">
        <h3>Fighter Details</h3>
        ${detailsMe}${detailsOpp}
      </div>`);
  }

  // Career rate stats (striking/takedown accuracy, significant-strike-by-
  // position), from ufc.com's own athlete page — only ever populated for a
  // fighter who's actually competed in the UFC. Matched by position label
  // across both fighters (a PFL-only fighter's positions may not line up
  // one-to-one with a UFC veteran's), same union approach Rounds/Activity
  // below use for their own fighter-specific category lists.
  const posLabels = [...new Set([
    ...(me.ufc?.strikePosition ?? []).map((p) => p.label),
    ...(opponent?.ufc?.strikePosition ?? []).map((p) => p.label),
  ])];
  const careerPairs = [];
  if (me.ufc?.strikingAccuracy != null || opponent?.ufc?.strikingAccuracy != null) {
    careerPairs.push(['Striking Acc.', me.ufc?.strikingAccuracy ?? 0, opponent?.ufc?.strikingAccuracy ?? 0, '%']);
  }
  if (me.ufc?.takedownAccuracy != null || opponent?.ufc?.takedownAccuracy != null) {
    careerPairs.push(['Takedown Acc.', me.ufc?.takedownAccuracy ?? 0, opponent?.ufc?.takedownAccuracy ?? 0, '%']);
  }
  for (const label of posLabels) {
    careerPairs.push([
      `Str. ${label}`,
      (me.ufc?.strikePosition ?? []).find((p) => p.label === label)?.pct ?? 0,
      (opponent?.ufc?.strikePosition ?? []).find((p) => p.label === label)?.pct ?? 0,
      '%',
    ]);
  }
  const careerHtml = mmaCompareSection('Career Stats', me, opponent, careerPairs, 'via UFC.com');
  if (careerHtml) sections.push(careerHtml);

  const relPills = [`<span class="stat-pill">${esc(me.name)}: ${dataReliability(me.history)} (${me.history?.length ?? 0} fights on file)</span>`];
  if (opponent) {
    relPills.push(`<span class="stat-pill">${esc(opponent.name)}: ${dataReliability(opponent.history)} (${opponent.history?.length ?? 0} fights on file)</span>`);
  }
  sections.push(`<div class="stats-section"><h3>Data Reliability</h3><div class="stats-pills">${relPills.join('')}</div></div>`);

  const boutsMe = renderMmaProfessionalBouts(me);
  const boutsOpp = opponent ? renderMmaProfessionalBouts(opponent) : '';
  if (boutsMe || boutsOpp) {
    sections.push(`
      <div class="stats-section">
        <h3>Professional Bouts</h3>
        ${boutsMe}${boutsOpp}
      </div>`);
  }

  // Method of Victory/Defeat, Fights End By Round, and Activity by Year all
  // used to render as two separate stacked green blocks (one per fighter,
  // each repeating "Fighter Name: Section Title"). Condensed to one row per
  // metric via mmaCompareSection instead — same red/blue fighter-A/B
  // convention as the photos and Matchup Comparison above, half the vertical
  // space, and "whose bar is whose" no longer requires re-reading a label.
  const finMe = finishSummary(me);
  const finOpp = opponent ? finishSummary(opponent) : null;
  const victoryHtml = mmaCompareSection('Method of Victory', me, opponent, (finMe || finOpp) ? [
    ['KO/TKO', finMe?.knockout ?? 0, finOpp?.knockout ?? 0],
    ['Submission', finMe?.submission ?? 0, finOpp?.submission ?? 0],
    ['Decision', finMe?.decision ?? 0, finOpp?.decision ?? 0],
  ] : []);
  if (victoryHtml) sections.push(victoryHtml);

  const vulnMe = vulnerabilitySummary(me);
  const vulnOpp = opponent ? vulnerabilitySummary(opponent) : null;
  const defeatHtml = mmaCompareSection('Method of Defeat', me, opponent, (vulnMe || vulnOpp) ? [
    ['KO/TKO', vulnMe?.koLosses ?? 0, vulnOpp?.koLosses ?? 0],
    ['Submission', vulnMe?.subLosses ?? 0, vulnOpp?.subLosses ?? 0],
    ['Decision/Other', vulnMe ? vulnMe.losses - vulnMe.koLosses - vulnMe.subLosses : 0, vulnOpp ? vulnOpp.losses - vulnOpp.koLosses - vulnOpp.subLosses : 0],
  ] : []);
  if (defeatHtml) sections.push(defeatHtml);

  // Rounds/years are fighter-specific category lists that don't necessarily
  // line up (a 5-round main event fighter vs. a prelim fighter who's never
  // seen round 4) — unioned and sorted so every round/year either fighter
  // ever hit gets one shared row, rather than each fighter listing only its
  // own categories the way the old stacked-block layout did.
  const roundsMe = fighterRoundsEnded(me.history).rounds;
  const roundsOpp = opponent ? fighterRoundsEnded(opponent.history).rounds : [];
  const roundNumbers = [...new Set([...roundsMe.map((r) => r.round), ...roundsOpp.map((r) => r.round)])].sort((a, b) => a - b);
  const roundsHtml = mmaCompareSection('Fights End By Round', me, opponent, roundNumbers.map((rnd) => [
    `Round ${rnd}`,
    roundsMe.find((r) => r.round === rnd)?.count ?? 0,
    roundsOpp.find((r) => r.round === rnd)?.count ?? 0,
  ]));
  if (roundsHtml) sections.push(roundsHtml);

  const yearsMe = fighterActivityByYear(me.history);
  const yearsOpp = opponent ? fighterActivityByYear(opponent.history) : [];
  const years = [...new Set([...yearsMe.map((y) => y.year), ...yearsOpp.map((y) => y.year)])].sort((a, b) => a - b);
  const activityHtml = mmaCompareSection('Activity by Year', me, opponent, years.map((yr) => [
    String(yr),
    yearsMe.find((y) => y.year === yr)?.count ?? 0,
    yearsOpp.find((y) => y.year === yr)?.count ?? 0,
  ]));
  if (activityHtml) sections.push(activityHtml);

  if (opponent) {
    const shared = commonOpponents(me, opponent);
    if (shared.length) {
      const rows = shared.map((s) => `
        <tr>
          <td>${esc(s.opponent)}</td>
          <td>${esc(s.a.result)}${s.a.method ? ` · ${esc(s.a.method)}` : ''}</td>
          <td>${esc(s.b.result)}${s.b.method ? ` · ${esc(s.b.method)}` : ''}</td>
        </tr>`).join('');
      sections.push(`
        <div class="stats-section">
          <h3>Common Opponents</h3>
          <div class="stats-table-scroll">
            <table class="stats-table">
              <thead><tr><th>Opponent</th><th>${esc(me.name)}</th><th>${esc(opponent.name)}</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>`);
    }
  }

  return sections.join('');
}

/**
 * Open the More Stats drawer for one leg: paint the bet itself (selection,
 * price, suggested stake) and the full book-by-book price table immediately,
 * then — unless oddsOnly is set — fill in the slower research sections once
 * they resolve. Reuses the exact same cached fetches (tennisArchive/
 * mmaContextFor/eventContext/weatherFor) the compact card's "why" panel
 * already triggers — opening this for a leg whose "why" panel is already
 * open costs no extra network call.
 *
 * oddsOnly (used by Full Slate's market cells — see the data-slate-cell
 * click handler below) skips all of that entirely: no analysis, no research,
 * no network calls beyond what's already in `leg`. Just the bet and the
 * book table for that exact selection, nothing else. "More Info" (fullscreen)
 * and Pixel's Picks' own "why" drawer (data-more-stats) don't pass this —
 * they're the deliberate deep-dive entry points and keep full research.
 */
/**
 * The Capper Consensus section for an MMA leg — pinned directly under the
 * Main Play callout (per explicit product direction: the cappers' read is
 * the first thing to see about a fight, before even the book table), with
 * the backing cappers' own reasoning as bullets underneath. Renders
 * synchronously from the leg's own attached record or the cached feed —
 * same first-paint-or-not-at-all posture as cachedConsensusFeed() itself —
 * and returns '' for non-MMA legs and fights the feed doesn't cover.
 *
 * The swing only ever attaches to a market the feed can grade (moneyline/
 * totals), but Full Slate's "More info" can open on any market — falling
 * back to the fight's own moneyline entry means the consensus shows on
 * whichever market you happened to open, and `scored` keeps the wording
 * honest about whether it moved THIS pick's grade.
 */
function capperConsensusSectionHtml(leg) {
  if (!isMma(leg.sportKey)) return '';
  const feed = cachedConsensusFeed();
  const cc = leg.capperConsensus ?? fightConsensusRecord(feed, leg);
  if (!cc) return '';

  const comments = feed ? fightConsensusComments(feed, leg) : (cc.comments ?? []);
  const commentsHtml = comments.length
    ? `<h4 class="capper-comments-title">What the cappers said</h4>
      <ul class="capper-comments">${comments.map((c) =>
        `<li><strong>${esc(c.capper)}</strong>` +
        `${c.marketLabel ? ` <span class="capper-comment-market">(${esc(c.marketLabel)} — ${esc(c.selection)})</span>` : ''}` +
        `: ${esc(c.comment)}</li>`).join('')}</ul>`
    : '';

  // MMA_Engine's ESPN card annotation says the bout is off: banner it, and
  // explain that the consensus below is history, not a live read.
  const cancelledBanner = cc.cancelled
    ? `<p class="consensus-cancelled">✕ This fight has been cancelled — it is no longer on the card. ` +
      `The consensus below is kept for reference and doesn't move any grades.</p>`
    : '';

  return `
    <div class="stats-section capper-consensus">
      <h3>Capper Consensus</h3>
      ${cancelledBanner}
      <p>${esc(String(cc.pickCount))} capper${cc.pickCount === 1 ? '' : 's'} back <strong>${esc(cc.selection)}</strong> — ` +
    `${esc(String(cc.consensusPct))}% of the trust-weighted picks on this fight, consensus strength ${esc(String(cc.strength))}/10 (${esc(cc.tier)}). ` +
    `${cc.cancelled
      ? ''
      : !cc.scored
        ? `That's a read the feed can't grade a ${esc(leg.marketLabel)} bet against, so it doesn't move this pick's number — it's here as context for the fight.`
        : cc.aligned
          ? `This pick agrees with the consensus, which raised its grade by up to ${MMA_CONSENSUS_SWING} points.`
          : `This pick goes against the consensus, which lowered its grade by up to ${MMA_CONSENSUS_SWING} points.`}</p>` +
    commentsHtml +
    (cc.generatedAt
      ? `<p class="consensus-meta">Consensus last updated ${esc(dateFmt.format(new Date(cc.generatedAt)))} — powered by the <a href="https://perpetualpixel.github.io/MMA_Engine/" target="_blank" rel="noopener">MMA Consensus Engine</a>.</p>`
      : '') +
    `</div>`;
}

/**
 * The Gridiron Engine's read on a football game, in the drawer — its pick,
 * the tier, the calibrated win probability, and a link to the week page the
 * whole breakdown lives on.
 *
 * Renders synchronously from the leg's own attached record or the cached feed
 * (same first-paint-or-not-at-all posture as capperConsensusSectionHtml), and
 * returns '' for non-football legs and games the engine's published weeks
 * don't cover.
 *
 * `scored` keeps the wording honest. The signal only attaches to markets the
 * feed can speak to — moneylines and spreads — so a total on a covered game
 * shows the engine's projected scoreline as context and says plainly that it
 * did not move this pick's number. And where the engine's pick is the OTHER
 * side, the section says that too: a contradicting model read is exactly what
 * someone about to place this bet should see.
 */
function gridironSectionHtml(leg) {
  if (!isFootball(leg.sportKey)) return '';
  const gr = leg.gridiron ?? gameGridironRecord(cachedGridironFeed(), leg);
  if (!gr) return '';

  const pct = (v) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : null);
  const prob = pct(gr.prob);
  const implied = pct(gr.impliedProb);
  const score = gr.projectedScore;

  const readLine = gr.selection
    ? `<p>The engine's pick is <strong>${esc(gr.selection)}</strong>` +
      `${gr.tier ? ` — a ${esc(String(gr.tier))}` : ''}${prob ? ` at ${esc(prob)} to win` : ''}.` +
      `${implied ? ` The price implies ${esc(implied)}.` : ''}</p>`
    : '';

  const scoreLine = score && Number.isFinite(score.home)
    ? `<p class="gridiron-score">Projected score: <strong>${esc(leg.home)} ${esc(String(score.home))}, ` +
      `${esc(leg.away)} ${esc(String(score.away))}</strong>` +
      `${Number.isFinite(score.total) ? ` against a market total of ${esc(String(score.total))}.` : '.'}</p>`
    : '';

  const gradeLine = gr.scored
    ? (gr.aligned
      ? `<p>This pick is the engine's side, which raised its grade.</p>`
      : `<p>This pick is the <strong>opposite</strong> side to the engine's, which lowered its grade.</p>`)
    : `<p>The engine has no view on a ${esc(leg.marketLabel)} bet here, so it hasn't moved this pick's
       number — it's context for the game.</p>`;

  const stageLine = gr.locked
    ? `<p class="gridiron-meta">Locked${gr.lockReason ? ` — ${esc(gr.lockReason)}` : ''}: this is the pick its own tracker grades.</p>`
    : gr.stage === 'lean'
      ? `<p class="gridiron-meta">This is a lean, not final — it locks once the
         ${esc(gr.waitingOn ?? 'final injury report and kickoff forecast')} is in.</p>`
      : '';

  // The engine's own disclosure, verbatim from the feed. It is emphatic that
  // this model has not been shown to beat the closing line, and a site
  // borrowing its picks has no business quietly dropping that.
  const disclosure = gr.disclosure
    ? `<p class="gridiron-disclosure">${esc(gr.disclosure)}</p>`
    : '';

  const link = gr.url
    ? `<p class="gridiron-meta"><a href="${escUrl(gr.url)}" target="_blank" rel="noopener">Full breakdown on the
       Gridiron Engine${gr.weekLabel ? ` — ${esc(gr.weekLabel)}` : ''}</a>` +
      `${gr.generatedAt ? ` · built ${esc(dateFmt.format(new Date(gr.generatedAt)))}` : ''}</p>`
    : '';

  return `
    <div class="stats-section gridiron-read">
      <h3>Gridiron Engine</h3>
      ${readLine}${scoreLine}${gradeLine}${stageLine}${disclosure}${link}
    </div>`;
}

/**
 * When MMA_Engine's picks.json was last built, shown under a fight card's
 * event header.
 *
 * Every MMA number on these cards — the consensus winner call, the capper
 * reads, the card-status annotations — comes from that one feed
 * (capper-consensus.js), pushed by the engine's weekly run. So "how current
 * is this card" really means "when did that run", and until now the only
 * place that said so was inside an individual fight's drawer, three taps
 * from the board it describes. Empty on a feed that predates the field, or
 * before the first fetch lands: an invented timestamp on stale data is the
 * one genuinely harmful answer here.
 */
function mmaFeedStampHtml() {
  const raw = cachedConsensusFeed()?.generated_at;
  const ms = typeof raw === 'number' ? raw : Date.parse(raw ?? '');
  if (!Number.isFinite(ms)) return '';
  const at = new Date(ms);
  return `<p class="slate-event-stamp">Picks &amp; capper data imported from the
    <a href="https://perpetualpixel.github.io/MMA_Engine/" target="_blank" rel="noopener">MMA Consensus Engine</a>
    · <time datetime="${esc(at.toISOString())}">${esc(dateFmt.format(at))}</time></p>`;
}

async function openStatsDrawer(leg, opposite = null, { fullscreen = false, oddsOnly = false } = {}) {
  el.statsDrawer.classList.toggle('is-fullscreen', fullscreen);
  el.statsDrawerTitle.textContent = leg.selection;
  setStatsDrawerOpen(true);

  const awayLogo = teamLogoUrl(leg.sportKey, leg.away);
  const homeLogo = teamLogoUrl(leg.sportKey, leg.home);
  const metaHtml = `<p class="stats-meta">` +
    `<strong>` +
    `${awayLogo ? `<img class="stats-meta-logo" src="${esc(awayLogo)}" alt="" loading="lazy">` : ''}${esc(leg.away)} @ ` +
    `${homeLogo ? `<img class="stats-meta-logo" src="${esc(homeLogo)}" alt="" loading="lazy">` : ''}${esc(leg.home)}` +
    `</strong> · ${esc(leg.marketLabel)} · ` +
    `${esc(dateFmt.format(new Date(leg.commenceMs)))}</p>`;
  // MMA drawers name BOTH plays (explicit product direction): the Main Play
  // (what's tracked) and the fight's best value straight from the cappers'
  // own priced entries, when one exists and isn't already the main play.
  const mmaValueStraight = isMma(leg.sportKey) ? bestValueStraight(cachedConsensusFeed(), leg) : null;
  const valuePlayHtml = mmaValueStraight && mmaValueStraight.selection !== leg.selection
    ? `<div class="main-play-value">Value play: <strong>${esc(mmaValueStraight.selection)}</strong>
        <span class="main-play-price">${esc(formatAmerican(mmaValueStraight.quoted_odds.american))}</span>
        <span class="main-play-value-note">cappers' price · strength ${esc(String(mmaValueStraight.strength))}/10</span></div>`
    : '';
  const mainPlayHtml = `
    <div class="main-play-callout">
      <div class="main-play-label">Main Play</div>
      <div class="main-play-selection">${esc(leg.selection)} <span class="main-play-price">${esc(formatAmerican(leg.american))}</span></div>
      ${stakeLineHtml(suggestedStake(leg), 'main-play-stake')}
      ${valuePlayHtml}
    </div>`;

  // Fast initial paint: the bet itself (selection, price, suggested stake),
  // the capper consensus for an MMA fight (synchronous from the cached
  // feed — see capperConsensusSectionHtml), and every book's price on this
  // exact line render immediately, with no wait on the network calls below —
  // a market-cell click is "what can I bet, and where," and that shouldn't
  // sit behind an AI writeup or a weather lookup. For oddsOnly this is the
  // entire drawer; otherwise the slower research sections stream in on top
  // of it once they resolve — see the final innerHTML replace below.
  const consensusHtml = capperConsensusSectionHtml(leg);
  // Empty on the very first football drawer of a session, when no feed has
  // been fetched yet — the research pass below awaits one, so the final
  // render recomputes this rather than leaving the section missing.
  let gridironHtml = gridironSectionHtml(leg);
  el.statsDrawerBody.innerHTML = metaHtml + mainPlayHtml + consensusHtml + gridironHtml + renderPriceTable(leg);
  if (oddsOnly) return;

  // The research below (AI writeup, form bullets, weather) is the slow
  // part — a few seconds, not instant — and used to just leave a silent gap
  // under the price table until it resolved. This placeholder fills that gap
  // so "still loading" reads as loading rather than as the section being
  // missing; the final innerHTML replace below (once everything resolves)
  // overwrites it same as it overwrites this whole body already.
  el.statsDrawerBody.insertAdjacentHTML('beforeend', `
    <div class="stats-loading">
      <img src="assets/logo-icon-64.png" alt="" class="stats-loading-spinner">
      <p class="stats-loading-text">Loading<span class="stats-loading-dots"><span>.</span><span>.</span><span>.</span></span></p>
    </div>`);

  const stake = singleStakeLine(leg);

  let bullets = [];
  let weather = null;
  let mmaBreakdownHtml = '';
  let mmaSubjectName = null;
  let tennisBreakdownHtml = '';
  let analysisText = null;
  let victoryMethods = null;
  let quickTake = null;
  let devilsAdvocate = null;
  try {
    const analysisPromise = matchupAnalysisFor(leg);
    if (isTennis(leg.sportKey)) {
      const [tennisData, tennisPhotos] = await Promise.all([tennisArchive(leg.sportKey), tennisPhotosFor(leg)]);
      bullets = buildInsights(leg, { tennisData });
      tennisBreakdownHtml = renderTennisPhotos(tennisPhotos, leg.away, leg.home) + renderTennisBreakdown(tennisData, leg.away, leg.home);
    } else if (isMma(leg.sportKey)) {
      const mmaContext = await mmaContextFor(leg);
      bullets = buildInsights(leg, { mmaContext });
      mmaSubjectName = leg.selection.replace(/ to win$/i, '').trim();
      mmaBreakdownHtml = renderMmaBreakdown(mmaContext, mmaSubjectName, leg);
    } else {
      const [context, w, gridiron] = await Promise.all([
        eventContext(leg), weatherFor(leg), gridironFor(leg),
      ]);
      weather = w;
      bullets = buildInsights(leg, { context, weather, gridiron });
    }
    const analysis = await analysisPromise;
    // The worker always returns a JSON envelope now — {analysis, quickTake,
    // devilsAdvocate, victoryMethods?} — the model is told which side this
    // app already picked (see worker/src/analysis.js) and asked to build
    // the case for it, so there's no independent "favoredSide" left to
    // disagree with the pick shown here.
    if (analysis) {
      try {
        const parsed = JSON.parse(analysis);
        analysisText = parsed.analysis ?? analysis;
        quickTake = Array.isArray(parsed.quickTake) ? parsed.quickTake : null;
        devilsAdvocate = Array.isArray(parsed.devilsAdvocate) ? parsed.devilsAdvocate : null;
        if (isMma(leg.sportKey) && parsed.victoryMethods) victoryMethods = parsed.victoryMethods;
      } catch {
        analysisText = analysis;
      }
    }
  } catch {
    /* Research is a bonus; the price case and book table still stand alone. */
  }

  const methodLabel = { SUB: 'Submission', TKO: 'TKO/KO', DEC: 'Decision' };
  const victoryList = (entries) =>
    (entries ?? [])
      .map((v) => `<li><strong>${esc(methodLabel[v.method] ?? v.method)}</strong>${v.percentage != null ? ` (${v.percentage}%)` : ''}: ${esc(v.reasoning)}</li>`)
      .join('');
  // The model keys victoryMethods by fighter name in ITS spelling, which
  // can disagree with the odds feed's ("Gillian"/"Jillian", accents) — an
  // exact lookup then silently empties a column. Surname matching bridges
  // it, the same tolerance every other MMA name join here uses.
  const methodsFor = (name) => victoryMethods?.[name]
    ?? victoryMethods?.[Object.keys(victoryMethods ?? {}).find((k) => surnamesMatch(k, name)) ?? '']
    ?? null;
  const victoryMethodsHtml = victoryMethods
    ? `
      <div class="stats-section victory-methods">
        <h4>Expected Methods of Victory</h4>
        <div class="victory-fighters">
          <div class="victory-fighter">
            <div class="fighter-name">${esc(leg.away)}</div>
            <ul class="victory-list">${victoryList(methodsFor(leg.away))}</ul>
          </div>
          <div class="victory-fighter">
            <div class="fighter-name">${esc(leg.home)}</div>
            <ul class="victory-list">${victoryList(methodsFor(leg.home))}</ul>
          </div>
        </div>
      </div>`
    : '';

  // TL;DR bullets above the prose — the scannable "why this pick" summary
  // for whichever side favoredSide names, before the deep-dive underneath.
  const quickTakeHtml = quickTake?.length
    ? `<ul class="quick-take-list">${quickTake.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
    : '';

  // MMA has no form/Sherdog scoring, but moneylines can carry a capper-
  // consensus swing (see refreshQualitativeSignals() and docs/
  // capper-consensus.js) — the note below says which of the two actually
  // applies to THIS pick rather than claiming price-only across the board.
  // The AI analysis is barred from ever mentioning price (worker/src/
  // analysis.js's prompt rules), so if it replaced the price case the way it
  // does for other sports, an MMA underdog pick would show a thin
  // fighter-facts paragraph with no visible link to the actual reason it was
  // picked. So for MMA specifically, both sections always render — the AI's
  // fighter-facts read (when available) plus the real "why," never one
  // instead of the other.
  const stakeHtml = stake;
  const isUnderdogPick = typeof leg.american === 'number' && leg.american > 0;
  const mmaMarketNote = isMma(leg.sportKey) && isUnderdogPick
    ? (leg.capperConsensus
        ? `MMA picks are graded on the price math below, plus a capped swing from the capper consensus (see the Capper Consensus section). An underdog pick like this one means the market itself disagrees with the favorite's price; it isn't a projection that this fighter is actually better.`
        : `MMA picks are chosen on this price math alone. This app applies no fighter-quality or form scoring to MMA (the research below is for context, not scoring). An underdog pick like this one means the market itself disagrees with the favorite's price; it isn't a projection that this fighter is actually better.`)
    : null;

  const analysisSectionHtml = analysisText
    ? `
      <div class="stats-section">
        <h3>Matchup Analysis</h3>
        ${quickTakeHtml}
        <p class="analysis-text">${esc(analysisText)}</p>
        ${victoryMethodsHtml}
        ${isMma(leg.sportKey) ? '' : stakeHtml}
      </div>`
    : '';

  const marketCaseSectionHtml = `
    <div class="stats-section">
      <h3>The Market &amp; Price Case</h3>
      ${mmaMarketNote ? `<p class="market-note">${esc(mmaMarketNote)}</p>` : ''}
      <ul>${explainExtensive(leg).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      ${stakeHtml}
    </div>`;

  // The AI-written matchup analysis replaces the quantitative price case
  // entirely when it's available (see worker/src/analysis.js) — falls back
  // to the existing no-vig/EV read whenever it isn't. MMA is the one
  // exception: both always render, per the note above. (The capper
  // consensus no longer sits between them — it's pinned at the top of the
  // drawer under the Main Play, see capperConsensusSectionHtml.)
  const priceHtml = isMma(leg.sportKey)
    ? analysisSectionHtml + marketCaseSectionHtml
    : (analysisText ? analysisSectionHtml : marketCaseSectionHtml);

  // Genuine risk to THIS pick, not a case for the other side — the model is
  // told which side the app already picked (worker/src/analysis.js) and
  // asked to be honest about how it could still lose. AI-only: no
  // deterministic fallback, same as quickTake/analysisText above, since
  // there's no quantitative "weakness in our own pick" bullet list to fall
  // back to (explainExtensive only argues a side's own case, never against it).
  const devilQuickTakeHtml = devilsAdvocate?.length
    ? `<ul class="quick-take-list">${devilsAdvocate.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`
    : '';
  const devilHtml = devilQuickTakeHtml
    ? `
      <div class="stats-section devil-advocate">
        <h3>Devil's Advocate</h3>
        ${devilQuickTakeHtml}
      </div>`
    : '';

  // The drawer may have been closed (or reopened for a different leg) while
  // these fetches were in flight — never paint a stale result over whatever
  // the user is looking at now.
  if (el.statsDrawer.hidden || el.statsDrawerTitle.textContent !== leg.selection) return;

  // MMA is the one sport where the fighter-research panel can legitimately
  // come back completely empty (renderMmaBreakdown returns '' when Sherdog
  // has no confidently-matched profile for this fighter) — every other
  // section on the card (price, book table, market case) still renders
  // regardless, so a silent gap here reads as broken rather than as the
  // genuine "no data on file yet" case it usually is (a UFC debut/new
  // signee, or a name-variant Sherdog's own search never surfaced). Say so
  // explicitly instead of leaving the space blank with no explanation.
  const mmaNoDataHtml = isMma(leg.sportKey) && !mmaBreakdownHtml
    ? `<div class="stats-section mma-no-data">` +
      `<p>No fighter research on file for ${esc(mmaSubjectName ?? leg.selection)} yet — either they're new enough ` +
      `that Sherdog has nothing indexed, or their name didn't match between sources. The price case above still stands on its own.</p>` +
      `</div>`
    : '';

  // The Main Play and the consensus stay pinned at the top; the book-by-book
  // price table goes at the VERY BOTTOM, below all research — explicit
  // product direction: the table is reference data for line-shopping after
  // the read is made, and having it above the analysis pushed everything the
  // drawer is actually for below the fold. (It still renders instantly in
  // the fast first paint above, where it IS the bottom until the slower
  // research sections resolve and take its place.)
  gridironHtml = gridironSectionHtml(leg);   // the feed has landed by now
  el.statsDrawerBody.innerHTML =
    metaHtml +
    mainPlayHtml +
    consensusHtml +
    gridironHtml +
    renderWeatherPills(weather) +
    priceHtml +
    devilHtml +
    mmaBreakdownHtml +
    mmaNoDataHtml +
    tennisBreakdownHtml +
    renderStatsResearch(bullets) +
    renderPriceTable(leg);
}

/**
 * The other side of this exact market (same game, same market key, different
 * outcome) from whatever's currently in the candidate pool — the same
 * matching Full Slate's devil's-advocate cells use, generalized so any pick
 * card's own "More Stats" gets the opposing case too, not just Full Slate.
 * Null when the market only ever had one side qualify (or a 3+-way market —
 * picking a single "opposite" out of several isn't well-defined, so this
 * deliberately says nothing rather than arbitrarily naming one).
 */
function findOpposite(leg) {
  const sameMarket = state.candidates.filter(
    (c) => c.eventId === leg.eventId && c.marketKey === leg.marketKey && c.id !== leg.id,
  );
  return sameMarket.length === 1 ? sameMarket[0] : null;
}

document.body.addEventListener('click', (event) => {
  const button = event.target.closest('[data-more-stats]');
  if (!button) return;
  const leg = renderedLegs[Number(button.dataset.moreStats)];
  if (leg) openStatsDrawer(leg, findOpposite(leg));
});

// A "Bankroll not set" stake line (see stakeLineHtml) can appear inside any
// pick card or the stats drawer — one delegated
// listener on the body, same pattern as the other data-attribute buttons
// here, covers all of them without needing a handler wired per container.
// Jumps straight to the real Bankroll panel rather than just explaining
// where it is, since setBankrollOpen already puts the user exactly where
// they'd need to go next anyway.
document.body.addEventListener('click', (event) => {
  const button = event.target.closest('[data-bankroll-cta]');
  if (!button) return;
  setBankrollOpen(true);
});

document.body.addEventListener('click', (event) => {
  const button = event.target.closest('[data-surface-key]');
  if (!button || !tennisBreakdownState) return;
  const filters = tennisSurfaceFilters(tennisBreakdownState.data);
  const filter = filters.find((f) => f.key === button.dataset.surfaceKey);
  if (!filter) return;

  button.parentElement.querySelectorAll('.surface-btn').forEach((b) => b.classList.toggle('is-active', b === button));
  const body = document.getElementById('tennisFilterBody');
  if (body) body.innerHTML = renderTennisFilterBody(filter);
});

document.body.addEventListener('click', (event) => {
  const button = event.target.closest('[data-mma-compare-tab]');
  if (!button || !mmaCompareState) return;
  const tab = MMA_COMPARE_TABS.find((t) => t.key === button.dataset.mmaCompareTab);
  if (!tab) return;

  button.parentElement.querySelectorAll('.compare-tab-btn').forEach((b) => b.classList.toggle('is-active', b === button));
  const body = document.getElementById('mmaCompareBody');
  if (body) body.innerHTML = tab.build(mmaCompareState.me, mmaCompareState.opponent);
});

el.statsDrawerClose.addEventListener('click', () => setStatsDrawerOpen(false));

/* ---------------------------------------------------------------- */
/* Durable settings sync                                             */
/* ---------------------------------------------------------------- */

/**
 * Bankroll/unit size used to live only in localStorage, so they died with a
 * cleared cache and never followed the user to another device. They're
 * mirrored to the worker (see worker/src/settings.js), one record per
 * account, keyed by the same JWT every other authenticated request already
 * uses — no separate connect step, since the app requires login to reach
 * this panel at all. localStorage stays as the offline fallback: the local
 * copy is always written first, so a transient network error never loses a
 * real bankroll, it just doesn't sync that one change until the next.
 */
function settingsHeaders() {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : null;
}

/**
 * Pull settings from the server and adopt them. Server wins over the local
 * copy: it's the record that survived whatever cleared this browser, and
 * it's what another device already agreed on. Any failure leaves the local
 * copy untouched rather than blanking a real bankroll over a transient
 * network error.
 */
async function loadSettings() {
  const headers = settingsHeaders();
  if (!headers || !CONFIG.WORKER_URL) return { ok: false, reason: 'not-connected' };
  try {
    const res = await fetch(new URL('/settings', CONFIG.WORKER_URL), { headers });
    if (!res.ok) return { ok: false, reason: res.status === 401 ? 'bad-key' : 'unavailable' };
    const { settings } = await res.json();
    if (settings?.bankroll) {
      state.bankroll = { ...state.bankroll, ...settings.bankroll };
      saveJSON(BANKROLL_KEY, state.bankroll); // keep the offline copy in step
    }
    // The user's sportsbooks (see openBooksOnboard): the account's answer wins over this device's.
    if (Array.isArray(settings?.myBooks)) saveJSON(MY_BOOKS_KEY, settings.myBooks);
    // The user's state (see bookState): the account's wins over this device's; one chosen here before the account had any is sent up.
    { const acct = cleanState(settings?.state); const mine = storedState(BOOK_STATE_KEY); if (acct) saveJSON(BOOK_STATE_KEY, acct); else if (mine) pushBookState(mine); }
    // The Parlay Builder's last settings and saved slots (see parlayStore): the account's win, unless this visit has already changed them.
    if (settings?.parlay && typeof settings.parlay === 'object') adoptParlayStore(settings.parlay);
    // The Playbook setup (see playbookBlock): the account's wins over this device's.
    if (settings?.playbook && typeof settings.playbook === 'object') saveJSON(PLAYBOOK_KEY, { channel: settings.playbook.channel ?? '', mention: settings.playbook.mention ?? '' });
    // The user's sportsbooks (see persistTrendBooks): the account's list
    // wins over this device's, same as the bankroll.
    if (Array.isArray(settings?.trendBooks)) {
      trendsState.books = new Set(pricedBooks(settings.trendBooks));
      saveJSON(TREND_BOOKS_KEY, pricedBooks(settings.trendBooks));
    }
    // The books the Live tab shows slips for (see persistLiveBooks): the account's list wins too.
    if (Array.isArray(settings?.liveBooks)) {
      liveState.books = new Set(settings.liveBooks);
      saveJSON(LIVE_BOOKS_KEY, settings.liveBooks);
      if (liveState.data) renderLive();
    }
    return { ok: true, hadRecord: Boolean(settings), chosenBooks: Array.isArray(settings?.myBooks) };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

/* ---------------------------------------------------------------- */
/* Your sportsbooks (2026-11-06): asked once, kept per user, applied to every tab */
/* ---------------------------------------------------------------- */
/* One list under pixelpick.myBooks.v1 and, signed in, the account's
   myBooks (worker/src/settings.js). Null means never asked; an empty list
   means every book. On save the Trends books, the Live books and the
   Parlay Builder's book follow it here, and the worker makes the
   personal ticket's book follow it too. */
const MY_BOOKS_KEY = 'pixelpick.myBooks.v1';
/* The Playbook setup (worker/src/settings.js's playbook) and the slip links brought back per ticket. */
const PLAYBOOK_KEY = 'pixelpick.playbook.v1';
const PLAYBOOK_LINKS_KEY = 'pixelpick.playbookLinks.v1';
const ONBOARD_BOOKS = ['draftkings', 'fanduel', 'betmgm', 'caesars', 'fanatics', 'hardrock', 'bet365', 'betrivers', 'espnbet', 'prizepicks', 'kalshi', 'onyx'];
const myBooksState = { chosen: new Set(), open: false };
const myBooks = () => { const v = loadJSON(MY_BOOKS_KEY, null); return Array.isArray(v) ? v : null; };

/** The list applied to every tab and saved: this device at once, the account when signed in. */
function applyMyBooks(list, { push = true } = {}) {
  const books = [...new Set((list ?? []).filter((b) => SPORTSBOOKS[b]))];
  saveJSON(MY_BOOKS_KEY, books);
  // A book with no prices (Onyx) is kept in the list and out of the price filter: with it there no line would be left.
  if (typeof trendsState !== 'undefined') { trendsState.books = new Set(pricedBooks(books)); saveJSON(TREND_BOOKS_KEY, pricedBooks(books)); if (trendsState.data) renderTrends(); }
  if (typeof liveState !== 'undefined') { liveState.books = new Set(books.filter((b) => LIVE_BOOKS.includes(b))); saveJSON(LIVE_BOOKS_KEY, [...liveState.books]); if (liveState.data) renderLive(); }
  if (typeof parlayState !== 'undefined') { const first = books.find((b) => PARLAY_BOOKS.includes(b)); if (first) { parlayState.book = first; parlayState.built = null; parlayState.locked.clear(); if (el.parlayView && !el.parlayView.hidden) renderParlay(); } }
  const headers = settingsHeaders();
  if (push && headers && CONFIG.WORKER_URL) {
    fetch(new URL('/settings', CONFIG.WORKER_URL), { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ myBooks: books }) }).catch(() => {});
  }
}
function renderBooksOnboard() {
  if (!el.booksOnboardGrid) return;
  const stateSel = document.getElementById('booksOnboardState');
  if (stateSel) { const cur = bookState(); stateSel.innerHTML = `<option value="">Choose…</option>${US_STATES.map((st) => `<option value="${st}" ${st === cur ? 'selected' : ''}>${st}</option>`).join('')}`; }
  el.booksOnboardGrid.innerHTML = ONBOARD_BOOKS.map((id) => { const on = myBooksState.chosen.has(id); return `<button type="button" class="books-chip ${on ? 'is-active' : ''}" data-onboard-book="${esc(id)}" aria-pressed="${on}">${bookBadge(id, SPORTSBOOKS[id]?.name)}<span>${esc(SPORTSBOOKS[id]?.name ?? id)}</span>${on ? '<span class="league-chip-on" aria-hidden="true">✓</span>' : ''}</button>`; }).join('');
  if (el.booksOnboardSave) el.booksOnboardSave.textContent = myBooksState.chosen.size ? `Save ${myBooksState.chosen.size} book${myBooksState.chosen.size === 1 ? '' : 's'}` : 'Save my books';
  if (el.booksOnboardNote) el.booksOnboardNote.textContent = settingsHeaders() ? 'Saved to your account, the same on every device.' : 'Saved on this device; sign in to keep it on every device.';
}
function openBooksOnboard(preset = null) {
  if (!el.booksOnboard) return;
  myBooksState.chosen = new Set((preset ?? myBooks() ?? []).filter((b) => SPORTSBOOKS[b]));
  myBooksState.open = true;
  renderBooksOnboard();
  el.booksScrim.hidden = false; el.booksOnboard.hidden = false;
  document.body.style.overflow = 'hidden';
  el.booksOnboardSave?.focus();
}
function closeBooksOnboard() {
  myBooksState.open = false;
  if (el.booksScrim) el.booksScrim.hidden = true; if (el.booksOnboard) el.booksOnboard.hidden = true;
  document.body.style.overflow = '';
}
/** New here: never asked on this device and, signed in, never on the account. */
function maybeAskBooks(loaded) {
  if (myBooks() !== null) return;
  if (loaded?.chosenBooks) return;
  openBooksOnboard([]);
}
el.booksOnboard?.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-onboard-book]');
  if (chip) { const id = chip.dataset.onboardBook; if (myBooksState.chosen.has(id)) myBooksState.chosen.delete(id); else myBooksState.chosen.add(id); renderBooksOnboard(); return; }
  if (event.target.closest('#booksOnboardSave')) { if (!myBooksState.chosen.size) { if (el.booksOnboardNote) el.booksOnboardNote.textContent = 'Tap the books you use, or choose "Show every book".'; return; } applyMyBooks([...myBooksState.chosen]); closeBooksOnboard(); return; }
  if (event.target.closest('#booksOnboardAll')) { applyMyBooks([]); closeBooksOnboard(); }
});
el.booksScrim?.addEventListener('click', () => { if (myBooks() !== null) closeBooksOnboard(); });

// Coalesces the burst of persistBankroll() calls a single Submit produces
// (amount, unit, confirmed, and displayMode can all change at once) into one
// PUT, and keeps a fast typist from firing a request per keystroke.
let settingsPushTimer = null;
let lastPushFailed = false;

function pushSettingsSoon() {
  const headers = settingsHeaders();
  if (!headers || !CONFIG.WORKER_URL) return;
  clearTimeout(settingsPushTimer);
  settingsPushTimer = setTimeout(async () => {
    try {
      const res = await fetch(new URL('/settings', CONFIG.WORKER_URL), {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ bankroll: state.bankroll }),
      });
      lastPushFailed = !res.ok;
    } catch {
      lastPushFailed = true; // local copy already saved; surfaced in the panel
    }
    renderSyncStatus();
  }, 600);
}

function renderSyncStatus(override) {
  if (!el.bankrollSyncStatus) return;
  if (override) {
    el.bankrollSyncStatus.textContent = override;
    return;
  }
  el.bankrollSyncStatus.textContent = lastPushFailed
    ? 'Saved on this device — the last sync to your account didn\'t go through. Will retry on the next change.'
    : 'Synced to your account.';
}

function persistBankroll() {
  saveJSON(BANKROLL_KEY, state.bankroll); // always, so sync is never load-bearing
  pushSettingsSoon();
}

function renderBankrollPanel() {
  el.bankrollAmount.value = state.bankroll.amount > 0 ? state.bankroll.amount : '';
  el.bankrollUnit.value = state.bankroll.unit > 0 ? state.bankroll.unit : '';

  const rec = recommendedUnit();
  el.bankrollUnitHint.textContent = rec > 0
    ? `Recommended: $${rec.toFixed(2)} (2% of bankroll)`
    : 'Set a bankroll above to see a recommended unit size.';

  el.bankrollShowDollars.classList.toggle('is-active', state.bankroll.displayMode !== 'units');
  el.bankrollShowUnits.classList.toggle('is-active', state.bankroll.displayMode === 'units');

  el.bankrollSubmitHint.textContent = state.bankroll.confirmed && state.bankroll.amount > 0
    ? 'Applied. Every "why" panel now shows a real $ or unit amount.'
    : 'Tap Submit to start seeing suggested stakes in real $ or units, not just %.';

  renderSyncStatus();
}

/* ---------------------------------------------------------------- */
/* Events                                                            */
/* ---------------------------------------------------------------- */

/**
 * Lazily add tennis alternate-spread candidates to the pool — a wider ladder
 * of game-handicap points than the featured board carries, NOT a sets-won
 * market (The Odds API doesn't have one for tennis; see the worker's
 * fetchTennisAltSpread for how that was confirmed).
 *
 * The Odds API doesn't carry this market on the featured board pull at all —
 * confirmed by direct probe, it only exists on a per-event endpoint billed a
 * real credit per match. Fetching it for every tennis match on the tour would
 * be dozens of credits per Generate tap; instead this ranks the tennis
 * matches already on the board by their best existing score and only fetches
 * the top CONFIG.TENNIS_ALT_SPREAD_LIMIT of them — the ones already
 * interesting enough that a better-priced alternate line on the same match is
 * worth the credit.
 *
 * Cached client-side by eventId so repeat taps within a session, and repeat
 * appearances of the same match across taps, never re-fetch — the worker
 * itself caches each event for an hour on top of that.
 */
async function enrichTennisAltSpreads() {
  if (!CONFIG.WORKER_URL) return; // demo mode has no live event ids to query

  const bestScoreByEvent = new Map(); // eventId -> { sportKey, score }
  for (const c of state.candidates) {
    if (!isTennis(c.sportKey)) continue;
    const prev = bestScoreByEvent.get(c.eventId);
    if (!prev || c.score > prev.score) {
      bestScoreByEvent.set(c.eventId, { sportKey: c.sportKey, score: c.score });
    }
  }
  if (!bestScoreByEvent.size) return;

  const ranked = [...bestScoreByEvent.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, CONFIG.TENNIS_ALT_SPREAD_LIMIT);

  const events = await Promise.all(
    ranked.map(async ([eventId, { sportKey }]) => {
      if (state.tennisAltSpreads.has(eventId)) return state.tennisAltSpreads.get(eventId);

      const url = new URL('/tennis-alt-spread', CONFIG.WORKER_URL);
      url.searchParams.set('sport', sportKey);
      url.searchParams.set('eventId', eventId);

      const event = await fetch(url, { headers: { Accept: 'application/json' } })
        .then(okOrNull('tennis-alt-spread'))
        .then((d) => d?.event ?? null)
        .catch(softFail('tennis-alt-spread'));

      state.tennisAltSpreads.set(eventId, event);
      return event;
    }),
  );

  const fresh = events.filter(Boolean);
  if (!fresh.length) return;

  const extra = analyze(fresh);
  const existingIds = new Set(state.candidates.map((c) => c.id));
  for (const c of extra) {
    if (!existingIds.has(c.id)) state.candidates.push(c);
  }
}

/**
 * Attach the capper-consensus swing to MMA moneyline candidates in place and
 * rescore them. A candidate the feed no longer covers is reset to its
 * price-only score rather than left holding a stale swing — MMA_Engine drops
 * a fight from picks.json when the cappers stop agreeing on it, and that
 * withdrawal is information too.
 */
function applyConsensusToCandidates(candidates, feed) {
  const now = Date.now();
  for (const c of candidates) {
    const match = capperConsensusSignal(feed, c);
    if (!match) {
      if (!c.capperConsensus) continue;
      delete c.capperConsensus;
      Object.assign(c, scoreCandidate(c, { now, qualitative: 0 }));
      continue;
    }
    c.capperConsensus = consensusRecord(match.pick, feed, {
      aligned: match.aligned,
      signal: match.signal,
      scored: true,
    });
    // The dedicated MMA swing (±MMA_CONSENSUS_SWING, outside the generic ±8
    // qualitative clamp) — same shared math the worker's locked picks use,
    // see consensusRescore in docs/capper-consensus.js.
    Object.assign(c, consensusRescore(c, match.signal, { now }));
  }
}

// Bumped on every refreshQualitativeSignals() call — lets a slow run started
// before the user switched days/leagues detect it's been superseded and
// discard its own results rather than overwriting a newer run's.
let qualitativeRunToken = 0;

/**
 * Deterministic, rule-based enrichment: recomputes .score for every eligible
 * candidate using recent form / head-to-head / injuries already fetched for
 * the research bullets (tennisArchive/eventContext) — see docs/qualitative.js.
 * Never a new LLM call, never blocks first paint — fire-and-forget, re-renders
 * itself once done. Totals are skipped (no team/player side to attach a
 * signal to). MMA moneylines get their signal from the MMA_Engine capper
 * consensus feed (docs/capper-consensus.js) rather than Sherdog form data;
 * an MMA candidate with no consensus entry keeps its price-only score
 * exactly as before.
 */
async function refreshQualitativeSignals() {
  const token = ++qualitativeRunToken;
  const pool = dayFilteredCandidates();
  const targets = pool.filter(
    (c) => !isMmaSportKey(c.sportKey) && supportsQualitativeSignal(c.marketKey),
  );
  // MMA deliberately bypasses supportsQualitativeSignal's no-totals rule:
  // the capper feed genuinely covers rounds totals ("doesn't go the
  // distance" is an Under call with a fighter-agnostic side), unlike the
  // team/tennis form signals that rule exists for. capperConsensusSignal
  // itself returns null for any market the feed can't speak to.
  const mmaTargets = pool.filter(
    (c) => isMmaSportKey(c.sportKey) && (c.marketKey === 'h2h' || c.marketKey === 'totals'),
  );
  if (!targets.length && !mmaTargets.length) return;

  const mmaWork = (async () => {
    if (!mmaTargets.length) return;
    const feed = await fetchCapperConsensus();
    if (!feed) return;
    if (token !== qualitativeRunToken) return;
    appliedConsensusAt = feed.generated_at ?? null;
    applyConsensusToCandidates(mmaTargets, feed);
  })();

  await Promise.allSettled([mmaWork, ...targets.map(async (c) => {
    let signal = null;
    try {
      if (isTennis(c.sportKey)) {
        const data = await tennisArchive(c.sportKey);
        const opponent = c.outcomeName === c.home ? c.away : c.home;
        signal = data ? tennisQualitativeSignal(data, c.outcomeName, opponent) : null;
        // Stored so bestCandidateForGame's underdog gate can consult it —
        // the score alone can't distinguish "form-backed dog" from "dog the
        // archive has never heard of".
        c.formSignal = signal;
      } else {
        const context = await eventContext(c);
        signal = teamQualitativeSignal(context, c.outcomeName);
        // Football candidates also get the Gridiron Engine's read on the game
        // (docs/gridiron.js), blended with the ESPN form/injury/EPA signal
        // above rather than replacing it — the two read different data, and
        // dropping either would throw away real evidence. The engine's own
        // measurements say it does not beat the market, so its say stays
        // inside the generic ±QUALITATIVE.MAX_SWING clamp like any other
        // qualitative signal, and is damped where it strays above the price.
        if (isFootball(c.sportKey)) {
          const feed = await fetchGridironFeed();
          const match = gridironSignal(feed, c);
          const game = match?.game ?? findGridironGame(feed, c);
          if (game) {
            c.gridiron = gridironRecord(game, feed, {
              market: match?.market ?? null,
              aligned: match?.aligned ?? null,
              signal: match?.signal ?? null,
              scored: Boolean(match),
            });
          }
          if (match) signal = blendGridironSignal(signal, match.signal);
        }
      }
    } catch {
      /* enrichment is a bonus; the price score stands on its own */
    }
    if (token !== qualitativeRunToken) return; // a newer run has already started
    Object.assign(c, scoreCandidate(c, { now: Date.now(), qualitative: signal ?? 0 }));
  })]);

  if (token !== qualitativeRunToken) return; // superseded while awaiting — skip the render too
  renderFullSlate();
  // Pixel's Picks itself is locked server-side now (see loadPixelPicks()) —
  // this enrichment can't change which picks those are or their score, only
  // re-render in case a live-matched leg's other displayed fields shifted.
  renderPixelPicksBoard();
}

/* ---------------------------------------------------------------- */
/* Full Slate                                                        */
/* ---------------------------------------------------------------- */

// One entry per rendered slate cell that has a real candidate behind it, so a
// click can look up both that candidate and its market-mate (the "other
// side", for devil's advocate) without re-deriving either from the DOM.
// Reset on every full render — same pattern as renderedLegs above.
const renderedSlateCells = [];

// One entry per rendered game, for the full-screen "More Info" button — reset
// alongside renderedSlateCells on every full render.
const renderedSlateGames = [];

/**
 * These sports' candidates, grouped by event and split into the two sides of
 * each market. Built from state.rawEvents rather than state.candidates alone,
 * so a game where every market stayed too thin to grade (fewer than
 * RULES.MIN_BOOKS quoting it) still shows up on the slate — just with a dash
 * instead of a price — rather than silently vanishing.
 *
 * Takes an array of raw sport keys (a league group can cover several — every
 * ATP tournament currently running, say) rather than one. Nothing filters on
 * commence time itself: the odds feed stops returning an event the moment no
 * book is pricing it any more (typically immediately once it's finished), so
 * those are backfilled below from whatever /scores data is already cached —
 * that's the only reason a finished game still shows up here at all.
 */
function buildSlateGames(sportKeys) {
  const keys = new Set(Array.isArray(sportKeys) ? sportKeys : [sportKeys]);
  const byEvent = new Map();
  for (const c of state.candidates) {
    if (!keys.has(c.sportKey)) continue;
    if (!byEvent.has(c.eventId)) byEvent.set(c.eventId, []);
    byEvent.get(c.eventId).push(c);
  }

  const pairFor = (cands, marketKey, event) => {
    const inMarket = cands.filter((c) => c.marketKey === marketKey);
    if (marketKey === 'totals') {
      return {
        away: inMarket.find((c) => /^over$/i.test(c.outcomeName)) ?? null,
        home: inMarket.find((c) => /^under$/i.test(c.outcomeName)) ?? null,
      };
    }
    return {
      away: inMarket.find((c) => c.outcomeName === event.away_team) ?? null,
      home: inMarket.find((c) => c.outcomeName === event.home_team) ?? null,
    };
  };

  const oddsGames = (state.rawEvents ?? [])
    .filter((e) => keys.has(e.sport_key))
    .map((event) => {
      const commenceMs = new Date(event.commence_time).getTime();
      const cands = byEvent.get(event.id) ?? [];
      // Remember this fight's card while it's still priced — its market
      // (and this enrichment along with it) disappears from the odds feed
      // the moment it starts, well before /scores can confirm it's
      // finished, so this is the only chance to capture it.
      if (event.ufc_event) state.mmaEventCache.set(event.id, event.ufc_event);
      return {
        eventId: event.id,
        sportKey: event.sport_key,
        home: event.home_team,
        away: event.away_team,
        commenceMs,
        h2h: pairFor(cands, 'h2h', event),
        spreads: pairFor(cands, 'spreads', event),
        totals: pairFor(cands, 'totals', event),
        ufc_event: event.ufc_event,
      };
    });

  // The odds feed drops an event the instant no book is pricing it any
  // more — for MMA that's typically right when the fight starts, long
  // before it's finished, so it's often gone from state.rawEvents while
  // still live. Backfill those from whatever scores are already cached
  // (state.slateScores, populated by refreshSlateScores) as market-less
  // games — no spread/total/ML, since the book pulled them — so a live or
  // finished game still shows up with its score instead of vanishing.
  // The session cache (populated moments ago from a still-priced fight) is
  // preferred when both exist, but the tracked pick's own ufc_event — set
  // at 2am ET generation time and persisted server-side (see
  // worker/src/tracking.js's pickRecordFrom) — is what makes a fight's
  // real card recoverable even in a session that never saw it priced at
  // all, e.g. a fresh page load mid-event.
  const mmaCardFor = (eventId) => state.mmaEventCache.get(eventId) ?? state.slateTrackedPicks.get(eventId)?.ufc_event;

  const oddsEventIds = new Set(oddsGames.map((g) => g.eventId));
  const orphanGames = [];
  for (const scoreEvent of state.slateScores.values()) {
    if (!keys.has(scoreEvent.sport_key) || oddsEventIds.has(scoreEvent.id)) continue;
    orphanGames.push({
      eventId: scoreEvent.id,
      sportKey: scoreEvent.sport_key,
      home: scoreEvent.home_team,
      away: scoreEvent.away_team,
      commenceMs: new Date(scoreEvent.commence_time).getTime(),
      h2h: { away: null, home: null },
      spreads: { away: null, home: null },
      totals: { away: null, home: null },
      // Recover the card name from the cache above rather than hardcoding
      // it lost — this is what keeps a fight grouped under its real UFC
      // card once it goes live, instead of falling to UNKNOWN_MMA_CARD.
      ufc_event: mmaCardFor(scoreEvent.id),
    });
  }

  // The Odds API's /scores has no coverage at all for some MMA bouts —
  // confirmed live: several early-prelim fights on a currently-airing card
  // never appeared in /scores in any form, not even as "not completed," so
  // the orphan backfill above had nothing to recover them from. The
  // server's own Full Slate tracker grades every fight it ever tracked
  // using ESPN as a fallback (see worker/src/ufc-events.js's
  // fetchMmaResults/gradeMmaPickWithFallback), independent of whatever the
  // Odds API's /scores does or doesn't carry — so state.slateTrackedPicks
  // (from /full-slate-history) already has the true result for these fights
  // well before /scores ever would. This tier only fires for an event
  // neither of the above already covered.
  const coveredEventIds = new Set([...oddsEventIds, ...orphanGames.map((g) => g.eventId)]);
  const trackedOnlyGames = [];
  for (const pick of state.slateTrackedPicks.values()) {
    if (!keys.has(pick.sportKey) || coveredEventIds.has(pick.eventId)) continue;
    trackedOnlyGames.push({
      eventId: pick.eventId,
      sportKey: pick.sportKey,
      home: pick.home,
      away: pick.away,
      commenceMs: pick.commenceMs,
      h2h: { away: null, home: null },
      spreads: { away: null, home: null },
      totals: { away: null, home: null },
      ufc_event: mmaCardFor(pick.eventId),
    });
  }

  return oddsGames.concat(orphanGames, trackedOnlyGames)
    .filter((g) => {
      if (!Number.isFinite(g.commenceMs)) return false;
      const isFinished = isGameFinished(g.eventId);
      return withinDayFilter(g.commenceMs, g.sportKey, isFinished);
    })
    .sort((a, b) => a.commenceMs - b.commenceMs);
}

/** Raw per-team score lookup from a /scores event, same pattern as worker/src/tracking.js's own gradePick() uses. */
function slateScoreFor(scoreEvent, teamName) {
  if (!scoreEvent?.scores) return null;
  const entry = scoreEvent.scores.find((s) => s.name === teamName);
  const value = entry ? Number(entry.score) : NaN;
  return Number.isFinite(value) ? value : null;
}

/**
 * Whether an eventId is finished, from either data source that can say so:
 * the Odds API's /scores (completed:true) or the server's own tracked Full
 * Slate pick once graded (won/lost — see worker/src/full-slate-tracking.js).
 * A pick can only ever reach won/lost once the fight has actually
 * concluded, so treating that as authoritative here can't misclassify a
 * still-live fight — but for MMA specifically it's a lagging signal, not a
 * timely one: it needs a pick to have been tracked at all (odds vanish the
 * moment a fight starts, so a late-tracked card can miss the window
 * entirely), the grading cron to have already run, AND the outcome to have
 * graded won/lost rather than void (a void tracked pick never satisfies
 * this check, even though the fight itself is long over). See
 * mmaFightConcluded below for the direct ESPN-backed check that closes
 * that gap.
 */
function isGameFinished(eventId) {
  if (state.slateScores.get(eventId)?.completed === true) return true;
  const status = state.slateTrackedPicks.get(eventId)?.status;
  return status === 'won' || status === 'lost';
}

/**
 * Whether an MMA fight has concluded, per ESPN's own scoreboard
 * (state.mmaResults, from the worker's /mma-results — the same source
 * worker/src/full-slate-tracking.js's grading pass already trusts over the
 * Odds API's own /scores for this sport, since sportsbooks simply stop
 * pricing a fight once it starts rather than ever reporting a result
 * through that feed). Matched by fighter name, both orderings, the same
 * rule worker/src/ufc-events.js's findMmaFight uses server-side — ESPN's
 * scoreboard carries no Odds API event id to key on directly.
 *
 * Presence in the array alone is the signal — worker/src/ufc-events.js's
 * fetchMmaResults only ever includes a fight once ESPN marks its own
 * competition `completed`, regardless of outcome. An earlier version also
 * required aWon/bWon, which meant a draw or no-contest (a genuinely
 * finished fight where ESPN correctly marks neither side the winner) could
 * never be recognized as concluded and stayed stuck on "Live" forever.
 */
function mmaFightConcluded(game) {
  return state.mmaResults.some((f) => (
    (surnamesMatch(f.a, game.home) && surnamesMatch(f.b, game.away))
    || (surnamesMatch(f.a, game.away) && surnamesMatch(f.b, game.home))
  ));
}

/** 'upcoming' | 'live' | 'finished' for a game, from whatever /scores, tracked-pick, and (for MMA) ESPN result data is currently cached. */
function slateGameState(game) {
  if (isGameFinished(game.eventId)) return 'finished';
  if (isMmaSportKey(game.sportKey) && mmaFightConcluded(game)) return 'finished';
  if (game.commenceMs <= Date.now()) return 'live';
  return 'upcoming';
}

/**
 * Whether the game's own recommended side (bestCandidateForGame — the same
 * one More Info opens on) won, once the game is finished — reuses the exact
 * same gradePick() the tracker itself grades picks with, so "did the pick
 * win" here and "did a tracked pick win" elsewhere are never two different
 * answers to the same question. Returns null for an upcoming/live game, a
 * game with no recommended side, or a push (a push isn't a win or a loss).
 */
function slateGameOutcome(game, rec) {
  if (!rec || slateGameState(game) !== 'finished') return null;
  const scoreEvent = state.slateScores.get(game.eventId);
  const outcome = gradePick(
    { home: game.home, away: game.away, outcomeName: rec.outcomeName, point: rec.point, marketKey: rec.marketKey, decimal: rec.decimal, suggested_stake: 1 },
    scoreEvent,
  );
  return outcome ? (outcome.void ? 'void' : outcome.won ? 'won' : 'lost') : null;
}

/**
 * Scores for whatever's on the currently-viewed league's board — cached
 * client-side for a minute (the server itself caches these 5 minutes) so
 * paging through sort/event filters on the same league doesn't refetch.
 * Fire-and-forget from renderFullSlate; a stale/empty cache just means
 * every game still renders as 'upcoming' until this resolves.
 */
async function refreshSlateScores(group) {
  if (!CONFIG.WORKER_URL || !group.keys.length) return false;
  const lastFetch = state.slateScoresFetchedAt.get(group.id) ?? 0;
  if (Date.now() - lastFetch < 60000) return false;
  // Scores only exist once something has started: a sport whose board is
  // all future games (outside 30 minutes) and nothing from the last 36
  // hours has no score to fetch, and the /scores call costs real Odds API
  // credits per sport per fetch. Sports with no rendered games yet pass
  // through (first paint), so a cold load behaves exactly as before.
  const now = Date.now();
  const active = group.keys.filter((key) => {
    const games = renderedSlateGames.filter((g) => g.sportKey === key);
    if (!games.length) return true;
    return games.some((g) => g.commenceMs <= now + 30 * 60000 && g.commenceMs >= now - 36 * 3.6e6);
  });
  if (!active.length) return false;
  state.slateScoresFetchedAt.set(group.id, Date.now());
  try {
    const url = new URL('/scores', CONFIG.WORKER_URL);
    url.searchParams.set('sports', active.join(','));
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return false;
    const data = await res.json();
    for (const scoreEvent of data.events ?? []) {
      state.slateScores.set(scoreEvent.id, scoreEvent);
    }
    return true;
  } catch {
    return false; // scores are an enhancement; the price grid still works without them
  }
}

/**
 * The server's own tracked Full Slate pick per game (worker/src/
 * full-slate-tracking.js), keyed by eventId — global rather than
 * per-league since it's one small request either way. Refreshed at most
 * once a minute, same throttle as refreshSlateScores. Only the last two
 * ET days are requested: a game shown on the board is always today's (or,
 * for MMA, within the next week and not yet tracked anyway), so this only
 * ever needs to cover "finished a few minutes ago, might straddle
 * midnight ET."
 */
async function refreshSlateTrackedPicks() {
  if (!CONFIG.WORKER_URL) return false;
  if (Date.now() - state.slateTrackedPicksFetchedAt < 60000) return false;
  state.slateTrackedPicksFetchedAt = Date.now();
  try {
    const url = new URL('/full-slate-history', CONFIG.WORKER_URL);
    url.searchParams.set('days', '2');
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return false;
    const data = await res.json();
    for (const pick of data.picks ?? []) {
      state.slateTrackedPicks.set(pick.eventId, pick);
    }
    return true;
  } catch {
    return false; // tracked picks are an enhancement; live re-derivation still covers most games
  }
}

/**
 * Finished MMA fights, from ESPN's own scoreboard via the worker's
 * /mma-results — see mmaFightConcluded's own comment for why this exists
 * separately from refreshSlateScores/refreshSlateTrackedPicks. Same once-
 * a-minute throttle, scoped to MMA only: there's no reason to ask for fight
 * results while looking at any other league's board.
 */
async function refreshMmaResults(group) {
  if (!CONFIG.WORKER_URL || group.id !== 'mma') return false;
  if (Date.now() - state.mmaResultsFetchedAt < 60000) return false;
  state.mmaResultsFetchedAt = Date.now();
  try {
    const res = await fetch(new URL('/mma-results', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    if (!res.ok) return false;
    const data = await res.json();
    state.mmaResults = data.results ?? [];
    return true;
  } catch {
    return false; // results are an enhancement; the odds-based live/finished read still covers most cards
  }
}

/**
 * One market cell. A real candidate renders as a clickable price, ringed
 * with a highlight when it grades higher than its market-mate (or when it's
 * the only side priced at all — nothing to compare against, but still the
 * only actionable side). A market with no qualifying price on this side
 * renders a plain dash rather than making the whole game disappear.
 */
function slateCell(cand, opposite, { totalLabel, suppressRec = false, isRec = false } = {}) {
  if (!cand) return `<span class="slate-cell is-empty">—</span>`;

  // Once a game is live or finished, the recommended-side glow stops
  // meaning anything — it was a pregame read, not a live one — so it's
  // suppressed rather than left pointing at a bet that's already decided.
  const recommended = !suppressRec && isRec;
  const idx = renderedSlateCells.push({ cand, opposite }) - 1;
  const label = totalLabel ? `${totalLabel}${formatAmerican(cand.american)}` : formatAmerican(cand.american);

  return `
    <button type="button" class="slate-cell ${recommended ? 'is-rec' : ''}"
            data-slate-cell="${idx}" title="${esc(cand.selection)}">${esc(label)}</button>`;
}

function slateTeamRow(game, side, { gameState, scoreEvent, recommendedId, hideMarkets = false, mlOnly = false }) {
  const isAway = side === 'away';
  const team = isAway ? game.away : game.home;
  const spread = isAway ? game.spreads.away : game.spreads.home;
  const oppSpread = isAway ? game.spreads.home : game.spreads.away;
  const total = isAway ? game.totals.away : game.totals.home;
  const oppTotal = isAway ? game.totals.home : game.totals.away;
  const h2h = isAway ? game.h2h.away : game.h2h.home;
  const oppH2h = isAway ? game.h2h.home : game.h2h.away;
  // Convention: Over renders on the away row, Under on the home row — a
  // total isn't really "owned" by either team, this just keeps one row per
  // team without a third, teamless row for it.
  const totalLabel = total ? `${isAway ? 'o' : 'u'}${total.point ?? ''} ` : null;
  // The moneyline candidate's own no-vig consensus probability doubles as a
  // plain "chance to win" — the same number the algorithm's edge grading is
  // already built from, just read as a probability instead of a price —
  // only useful pregame, so it's swapped for the actual score once the game
  // has started.
  // Number.isFinite, not just a truthiness check on h2h: a candidate whose
  // consensus probability couldn't be computed used to render the words
  // "NaN%" beside the fighter's name. No number at all is the honest answer
  // there — the row still shows the price, which is what's actually known.
  const winPct = h2h && gameState === 'upcoming' && Number.isFinite(h2h.consensusProb)
    ? `${Math.round(h2h.consensusProb * 100)}%`
    : null;
  const logo = teamLogoUrl(game.sportKey, team);
  const suppressRec = gameState !== 'upcoming';
  const score = gameState === 'upcoming' ? null : slateScoreFor(scoreEvent, team);

  // Once a game is FINISHED, the losing side's row dims so the result reads
  // at a glance — matching how tennis scoreboards gray the loser. Only on a
  // real final with both scores known: a live trailing team isn't a loser
  // yet, and a tie (soccer draws) dims nobody.
  const oppTeam = isAway ? game.home : game.away;
  const oppScore = gameState === 'finished' ? slateScoreFor(scoreEvent, oppTeam) : null;
  const isLoser = gameState === 'finished'
    && score != null && oppScore != null && Number(score) < Number(oppScore);

  return `
    <div class="slate-team-row ${hideMarkets ? 'no-markets' : ''} ${isLoser ? 'is-loser' : ''}">
      <span class="slate-team">
        ${logo ? `<img class="slate-logo" src="${esc(logo)}" alt="" loading="lazy">` : ''}
        ${esc(team)}${winPct ? ` <span class="slate-team-pct">${winPct}</span>` : ''}
        ${score != null ? ` <span class="slate-team-score">${score}</span>` : ''}
      </span>
      ${hideMarkets ? '' : mlOnly ? `
      ${slateCell(h2h, oppH2h, { suppressRec, isRec: h2h && h2h.id === recommendedId })}
      ` : `
      ${slateCell(spread, oppSpread, { suppressRec, isRec: spread && spread.id === recommendedId })}
      ${slateCell(total, oppTotal, { totalLabel, suppressRec, isRec: total && total.id === recommendedId })}
      ${slateCell(h2h, oppH2h, { suppressRec, isRec: h2h && h2h.id === recommendedId })}
      `}
    </div>`;
}

/**
 * The single highest-graded side across every market on this game — the
 * subject of the game's "More Info" analysis card. Prefers a candidate
 * inside Pixel Picks' own sharp band (-250/+250): raw score alone can let
 * an extreme long shot win this comparison (a thin "consensus" built from
 * as few as 2 other books, per RULES.MIN_BOOKS, is noisy, and a single
 * soft/stale outlier price can make a real 9%-to-win moneyline look like
 * value that isn't there) — and however defensible the EV math, a 9%
 * shot is never what a reasonable person would call "the pick" for a
 * whole game. Falls back to whatever's least extreme if nothing on this
 * game actually clears the band, so More Info still has something to show.
 */
/**
 * Every candidate id this card can actually draw a market cell for — the
 * same six slots bestCandidateForGame ranks. Used to tell whether the
 * server's tracked pick is something this grid can highlight at all: an MMA
 * capper straight (method/round/distance) is a real tracked bet with no cell
 * of its own, and pointing the glow at an id no cell carries would just
 * silently turn the highlight off.
 */
function slateCellIds(game) {
  return new Set([
    game.h2h?.away, game.h2h?.home,
    game.spreads?.away, game.spreads?.home,
    game.totals?.away, game.totals?.home,
  ].filter(Boolean).map((c) => c.id));
}

function bestCandidateForGame(game) {
  let all = [
    game.h2h.away, game.h2h.home,
    game.spreads.away, game.spreads.home,
    game.totals.away, game.totals.home,
  ].filter(Boolean);
  if (!all.length) return null;

  // Tennis: an unsupported straight-moneyline underdog is never the card's
  // recommendation (docs/qualitative.js's tennisUnderdogBlocked — the same
  // gate the server's tracked boards apply, so card and record agree).
  // Before the form enrichment has run, formSignal is undefined and every
  // dog is treated as unsupported — conservative by design; the re-render
  // after refreshQualitativeSignals() unblocks a genuinely form-backed one.
  // The guard on gated.length is a can't-happen fallback (a game's favorite
  // moneyline side always passes), kept so a pathological board still
  // renders something rather than nothing.
  if (isTennis(game.sportKey)) {
    const gated = all.filter((c) => !tennisUnderdogBlocked(c, c.formSignal));
    if (gated.length) all = gated;
  }

  const inBand = all.filter((c) => c.american >= CONFIG.ODDS_MIN_DEFAULT && c.american <= CONFIG.ODDS_MAX_DEFAULT);

  // MMA only (capperConsensus is never set on any other sport): when the
  // MMA_Engine cappers have a graded read on this fight, THEIR side is the
  // fight's pick — the engine's job shifts to pricing it across the books,
  // not out-voting it with a market whose only virtue is cleaner liquidity.
  // In-band aligned candidates still win first (value matters when there's a
  // choice of consensus-backed markets), but a consensus favorite priced
  // outside the band beats falling back to a non-consensus market: "Under
  // 4.5 because the moneyline is -450" is exactly the swap this exists to
  // stop. The ±MMA_CONSENSUS_SWING score adjustment usually gets the same
  // answer on its own; this makes the preference structural rather than
  // hoping the arithmetic clears every gap.
  const aligned = (list) => list.filter((c) => c.capperConsensus?.scored && c.capperConsensus.aligned);
  // The card's highlighted pick is the WINNER CALL (explicit product
  // direction: the ML picks chase a near-perfect fight card, per the
  // engine's most-correct cappers) — so the consensus-aligned MONEYLINE
  // side wins the highlight outright whenever the cappers called the
  // fight, price band or not. Other aligned markets only lead when the
  // consensus never named a winner.
  const alignedMl = aligned(all).filter((c) => c.marketKey === 'h2h');
  if (alignedMl.length) return alignedMl.reduce((best, c) => (c.score > best.score ? c : best));
  const alignedPool = aligned(inBand).length ? aligned(inBand) : aligned(all);
  if (alignedPool.length) return alignedPool.reduce((best, c) => (c.score > best.score ? c : best));

  const pool = inBand.length ? inBand : all;
  return pool.reduce((best, c) => (c.score > best.score ? c : best));
}

/** The market-mate of a candidate already known to belong to this game. */
function opponentOf(game, cand) {
  for (const market of [game.h2h, game.spreads, game.totals]) {
    if (market.away === cand) return market.home;
    if (market.home === cand) return market.away;
  }
  return null;
}

// Sports the worker's /boxscore can serve a per-period linescore for —
// mirrors worker/src/boxscore.js's BOX_LEAGUES.
const BOX_SPORTS = new Set([
  'baseball_mlb', 'americanfootball_nfl', 'americanfootball_ncaaf', 'basketball_wnba', 'basketball_nba',
]);

// How often a not-yet-final game's box score is re-asked. Matches the slate's
// own score-poll cadence (SLATE_AUTO_REFRESH_MS) so a live card's inning and
// its score number move together instead of disagreeing for a minute at a time.
const BOX_LIVE_REFRESH_MS = 60000;

// One-time flag for the deploy-drift warning below — the mismatch is global
// (it's the worker that's old, not one fixture), so one console line, not one
// per card per minute.
let warnedStaleBoxWorker = false;

/**
 * Fetch the box score for a game and re-render the slate when it changes.
 * A box is settled once ESPN marks it completed — fetched once and kept, with
 * `null` cached too so a fixture ESPN can't match stays a plain card without
 * re-asking on every render. Until then the answer can still change, so it's
 * re-asked every BOX_LIVE_REFRESH_MS:
 *   - a live box, obviously — its whole value is that it changes;
 *   - a `null` on a card whose clock already says live (`live: true` callers):
 *     ESPN often serves nothing until first pitch, minutes after commence;
 *   - a box still marked in-progress on a card that has since finished —
 *     without this, a game watched live kept its mid-game grid frozen forever,
 *     because the finished path never re-asked once anything was cached.
 * Pre-status payloads (an old worker) were only ever served for finished
 * games, so they count as settled rather than being re-polled forever.
 */
function ensureBoxScore(game, { live = false } = {}) {
  if (!CONFIG.WORKER_URL) return;
  const asked = state.boxScores.has(game.eventId);
  const cached = state.boxScores.get(game.eventId);
  const settled = cached != null && (!cached.status || cached.status.completed);
  const canStillChange = !settled && (cached != null || live);
  const since = Date.now() - (state.boxScoresFetchedAt.get(game.eventId) ?? 0);
  if (asked && (!canStillChange || since < BOX_LIVE_REFRESH_MS)) return;

  state.boxScoresFetchedAt.set(game.eventId, Date.now());
  if (!asked) state.boxScores.set(game.eventId, null); // in-flight/none marker
  const url = new URL('/boxscore', CONFIG.WORKER_URL);
  url.searchParams.set('sport', game.sportKey);
  url.searchParams.set('home', game.home);
  url.searchParams.set('away', game.away);
  // The game's own ET date, so the worker asks ESPN for THAT day's
  // scoreboard. Without it every finished game silently lost its grid at
  // the next ET midnight — yesterday's fixtures aren't on today's page.
  url.searchParams.set('date', etDateString(game.commenceMs).replaceAll('-', ''));
  // no-store: the poll cadence (60s) and the worker's own short TTLs make a
  // browser HTTP cache worthless here, and it has real teeth — a cached
  // {box:null} from an older worker keeps being served back, no network
  // request made, for its whole max-age, which reads as "still no grid"
  // minutes after the worker was actually fixed.
  // Captured on the way past so the not-ok branch below can name the status
  // rather than just "not ok" — a 404 (wrong route) and a 500 (worker threw)
  // want completely different fixes, and the diagnostic is the only place
  // that distinction ever surfaces.
  let httpStatus = 0;
  fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' })
    .then((r) => {
      httpStatus = r.status;
      return r.ok ? r.json() : null;
    })
    .then((data) => {
      // The deployed worker stamps every /boxscore answer with supportsLive
      // (see worker/src/index.js). Its absence means the worker running in
      // production predates live box scores — the exact silent state where
      // the site looks fine and live cards just never grow a grid — so say
      // so once, with the fix, instead of leaving it to be inferred.
      if (data && !('supportsLive' in data) && !warnedStaleBoxWorker) {
        warnedStaleBoxWorker = true;
        console.warn(
          'The deployed worker predates live box scores — live cards will not show innings until it is redeployed (git pull, then wrangler deploy from worker/).',
        );
      }
      if (!data?.box) {
        // A boxless answer is normal (pregame, unmatched fixture) but must
        // not be invisible: the reason names which gate refused, per fixture,
        // right in the console — the difference between diagnosing this in
        // one screenshot and guessing at it for three rounds.
        boxScoreDiagnostic(game, data ? `no box (reason: ${data.reason ?? 'not reported'})` : `response not ok (HTTP ${httpStatus})`);
        return;
      }
      const previous = state.boxScores.get(game.eventId);
      state.boxScores.set(game.eventId, data.box);
      // The success case logs too (once per game-state change, so roughly
      // once a half-inning): without it, "the box arrived but didn't render"
      // and "the box never arrived" are the same blank card.
      boxScoreDiagnostic(game, `box ok (${data.box.status?.detail ?? (data.box.status?.completed ? 'final' : 'in progress')})`);
      // Re-render only on an actual change. A live game is re-asked every
      // minute but only turns a half-inning every few, and renderFullSlate()
      // re-enters this function — so re-rendering unconditionally would churn
      // the whole slate (and drop any open drawer) for identical data.
      if (JSON.stringify(previous) !== JSON.stringify(data.box)) renderFullSlate();
    })
    // A failed fetch must say so: a fully silent catch is how a blocked or
    // CORS-refused request stays indistinguishable from "no data" forever.
    // The card itself still degrades to the plain score line either way.
    .catch((err) => boxScoreDiagnostic(game, `fetch failed: ${err?.message ?? err}`));
}

// One console line per fixture+outcome for the /boxscore path — repeated
// polls of an unchanged outcome stay quiet, a changed outcome logs again.
const boxScoreDiagnosticsSeen = new Set();
function boxScoreDiagnostic(game, message) {
  const key = `${game.eventId}:${message}`;
  if (boxScoreDiagnosticsSeen.has(key)) return;
  boxScoreDiagnosticsSeen.add(key);
  console.info(`[boxscore] ${game.away} @ ${game.home}: ${message}`);
}

/**
 * The in-progress linescore for a live card, or null — and, as a side effect,
 * what keeps it refreshing (mirroring how finishedDetailHtml drives the
 * finished grid). The worker only serves a box once the game has visibly
 * started (see boxFromScoreboard's gate), so any not-completed box here IS
 * in progress — requiring ESPN's 'in' state on top of that was the bug that
 * left every live card grid-less while finished ones rendered fine, since
 * ESPN doesn't reliably carry that field where it was being read.
 */
function liveBoxFor(game) {
  if (!BOX_SPORTS.has(game.sportKey)) return null;
  ensureBoxScore(game, { live: true });
  const box = state.boxScores.get(game.eventId);
  return box?.status && !box.status.completed ? box : null;
}

/**
 * The text next to a live card's ● Live badge: ESPN's own words ("Top 5th",
 * "End of 3rd") when present, else a plain period fallback ("Inning 5",
 * "Q3") built from the number alone — labeled without a top/bottom guess,
 * because only ESPN knows which half it is.
 */
function liveBoxDetailText(box) {
  if (box?.status?.detail) return box.status.detail;
  const period = box?.status?.period;
  if (!period) return null;
  return box.kind === 'innings' ? `Inning ${period}` : `Q${period}`;
}

/** The per-period linescore grid — innings + R/H/E for MLB, quarters + T for football/basketball. */
function boxScoreGridHtml(box) {
  const isInnings = box.kind === 'innings';
  const periods = Math.max(box.periods, box.home.linescores.length, box.away.linescores.length);
  // The period in play, so a live grid says which inning is current rather
  // than leaving you to infer it from where the numbers stop. Absent on a
  // finished box (and on the pre-status payloads older callers may hold).
  // Keyed on not-completed, same as liveBoxFor — never on ESPN's state
  // field, which isn't reliably present.
  const current = box.status && !box.status.completed ? box.status.period : null;
  const headers = Array.from({ length: periods }, (_, i) =>
    `<span${current === i + 1 ? ' class="box-now"' : ''}>${i + 1}</span>`).join('');
  const totalsHead = isInnings ? '<span class="box-tot">R</span><span class="box-tot">H</span><span class="box-tot">E</span>' : '<span class="box-tot">T</span>';

  // The loser's whole line dims (matching the tennis-scoreboard convention
  // and the finished card's own team rows) — but only when ESPN actually
  // marked a winner, so a tie/no-flag payload dims nobody. Suppressed outright
  // mid-game: should a live payload ever carry the flag, dimming a team that's
  // a run down in the 4th would read as a result that hasn't happened.
  const decided = box.status ? box.status.completed : true;
  const winnerKnown = decided && box.home.winner !== box.away.winner;
  const teamRow = (side) => {
    const cells = Array.from({ length: periods }, (_, i) => {
      const v = side.linescores[i];
      return `<span>${v == null ? '—' : v}</span>`;
    }).join('');
    const totals = isInnings
      ? `<span class="box-tot">${side.total ?? '—'}</span><span class="box-tot">${side.hits ?? '—'}</span><span class="box-tot">${side.errors ?? '—'}</span>`
      : `<span class="box-tot">${side.total ?? '—'}</span>`;
    const tone = !winnerKnown ? '' : side.winner ? 'is-winner' : 'is-loser';
    return `<div class="box-row ${tone}">
      <span class="box-team">${esc(side.abbr ?? side.name ?? '')}</span>${cells}${totals}
    </div>`;
  };

  return `
    <div class="box-score" style="--box-periods:${periods}; --box-totals:${isInnings ? 3 : 1};">
      ${box.venue ? `<div class="box-venue">${esc(box.venue)}</div>` : ''}
      <div class="box-row box-head"><span class="box-team"></span>${headers}${totalsHead}</div>
      ${teamRow(box.away)}
      ${teamRow(box.home)}
    </div>`;
}

/** Winner name for a completed scoreEvent from the raw /scores feed, else null on a tie/absent data. */
function scoreEventWinner(scoreEvent) {
  const scores = scoreEvent?.scores ?? [];
  if (scores.length < 2) return null;
  const a = Number(scores[0]?.score);
  const b = Number(scores[1]?.score);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return null;
  return a > b ? scores[0] : scores[1];
}

/**
 * The finished card's per-sport result detail, rendered above the main-play
 * line. Every fact traces to a payload value (docs/insights.js's rule):
 * - Box sports: the ESPN linescore grid, once /boxscore has it.
 * - Tennis: the settlement record's set-by-set score when the metered
 *   source graded it ("(7-5, 6-3) Rybakina"); otherwise the free feed's
 *   sets-won ("2-0 sets · Rybakina") — never a fabricated game score.
 * - MMA: "Winner by Method" from the graded pick's detail; method omitted
 *   when ESPN didn't carry one; winner-only from /scores as last resort.
 * - Everything else (soccer, NHL): winner + final from the scores feed.
 * Nothing available -> empty string, the card is exactly what it was.
 */
function finishedDetailHtml(game, scoreEvent, trackedPick) {
  const detail = trackedPick?.result?.detail ?? null;

  if (BOX_SPORTS.has(game.sportKey)) {
    // ensureBoxScore runs even when a box is already cached: a game that was
    // watched live has its in-progress grid here, and this is what upgrades
    // it to the real final (last innings, winner dimming) within a minute.
    ensureBoxScore(game);
    const box = state.boxScores.get(game.eventId);
    if (box) return boxScoreGridHtml(box);
    return '';
  }

  if (game.sportKey.startsWith('tennis_')) {
    if (detail?.setScore && detail?.winner) {
      return `<div class="finished-result-line"><strong>(${esc(detail.setScore)})</strong> ${esc(detail.winner)}</div>`;
    }
    const winner = scoreEventWinner(scoreEvent);
    if (winner) {
      const other = (scoreEvent.scores ?? []).find((s) => s !== winner);
      return `<div class="finished-result-line"><strong>${esc(String(winner.score))}-${esc(String(other?.score ?? ''))} sets</strong> · ${esc(winner.name)}</div>`;
    }
    return '';
  }

  if (isMmaSportKey(game.sportKey)) {
    if (detail?.winner) {
      return `<div class="finished-result-line"><strong>${esc(detail.winner)}</strong>${detail.method ? ` by ${esc(detail.method)}` : ' wins'}</div>`;
    }
    const winner = scoreEventWinner(scoreEvent);
    return winner ? `<div class="finished-result-line"><strong>${esc(winner.name)}</strong> wins</div>` : '';
  }

  // Soccer, NHL, and anything else with a plain final: winner + score
  // (or a draw, which soccer genuinely has).
  const scores = scoreEvent?.scores ?? [];
  if (scores.length >= 2) {
    const a = Number(scores[0]?.score);
    const b = Number(scores[1]?.score);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      if (a === b) return `<div class="finished-result-line"><strong>Draw</strong> ${a}–${b}</div>`;
      const winner = a > b ? scores[0] : scores[1];
      return `<div class="finished-result-line"><strong>${esc(winner.name)}</strong> win ${Math.max(a, b)}–${Math.min(a, b)}</div>`;
    }
  }
  return '';
}

function slateGameHtml(game) {
  const idx = renderedSlateGames.push(game) - 1;
  const rec = bestCandidateForGame(game);
  const hasAnyPrice = rec != null;
  const isMlb = game.sportKey === 'baseball_mlb';

  const gameState = slateGameState(game);
  const scoreEvent = state.slateScores.get(game.eventId);
  // The odds feed drops a game's prices the moment it's decided, so a
  // just-finished game is often "orphaned" (see buildSlateGames) with no
  // live candidate left to name a pick from at all. The server's own
  // tracked Full Slate pick (worker/src/full-slate-tracking.js) survives
  // that — and once it's graded, it's the same record the Tracking
  // Dashboard shows, so it's preferred over a live recompute even when one
  // is still available, so this card and that history entry never disagree.
  const trackedPick = state.slateTrackedPicks.get(game.eventId) ?? null;
  const trackedOutcome = trackedPick?.status === 'won' ? 'won' : trackedPick?.status === 'lost' ? 'lost' : null;
  const outcome = trackedOutcome ?? slateGameOutcome(game, rec); // 'won' | 'lost' | null — only set once finished
  // MMA fights run their best VALUE play: the priced candidate earns the
  // slot, but a capper-priced straight (method/round/distance) replaces it
  // as the named pick when it carries more value — the same swap the
  // server's lock applies (see upgradeToValueStraight), so card and record
  // never name different bets.
  const playCandidate = rec && isMmaSportKey(game.sportKey)
    ? upgradeToValueStraight(rec, cachedConsensusFeed())
    : rec;
  const mainPlaySelection = trackedPick?.selection ?? playCandidate?.selection ?? null;
  const isFinished = gameState === 'finished';
  // The market grid only means anything pregame — once a game is live the
  // prices are stale and the algorithm's read was a pregame one, so it's
  // dropped for live games exactly like it already was for finished ones.
  const hideMarkets = gameState !== 'upcoming';
  // MMA cards are pure fight-prediction cards (explicit product direction):
  // moneyline only — the spread/total columns come off, and the highlighted
  // ML side is the consensus winner call for every fight, chasing a perfect
  // card. The rounds total still exists as data (the drawer and value play
  // use it) — it just no longer competes for space or attention on the card.
  const mlOnly = isMmaSportKey(game.sportKey);
  // The highlighted cell has to name the same bet this card names. The Main
  // Play line above already prefers the server's locked pick over a live
  // recompute, but the glow always followed `rec` — so one card could ring
  // Arizona's moneyline while naming the Cubs as its own Main Play, and
  // contradict Pixel's Picks on the same game (confirmed live, MLB, 2026-08-26).
  //
  // The two genuinely aren't the same read: the tracked pick is locked
  // server-side with the team-form and injury gate applied (see
  // worker/src/full-slate-tracking.js's applyTeamFormSignal), while
  // bestCandidateForGame re-ranks live prices in the browser and gates only
  // tennis. On a near-pickem game a trivial price move flips the live read,
  // which is exactly how the glow ends up on the side the server's own
  // gating rejected.
  //
  // So the tracked pick wins the glow whenever this grid has a cell for it.
  // The live read still stands in when there's no tracked pick yet (the
  // common pregame case) or when the tracked bet has no cell of its own (an
  // MMA straight), which keeps every existing highlight behaviour intact.
  const trackedCellId = trackedPick?.pickId && slateCellIds(game).has(trackedPick.pickId)
    ? trackedPick.pickId
    : null;
  const rowProps = { gameState, scoreEvent, recommendedId: trackedCellId ?? rec?.id ?? null, hideMarkets, mlOnly };

  // MMA_Engine's ESPN card annotation (carried on every picks.json entry as
  // card_status) can know a bout is off before the odds feed drops its
  // prices. Banner the card rather than let it read as a live betting
  // opportunity — mirrors the engine dashboard's own cancelled treatment.
  const mmaCancelled = !isFinished && isMmaSportKey(game.sportKey)
    && fightCancelled(cachedConsensusFeed(), { home: game.home, away: game.away });

  const cardClass = [
    'slate-game',
    mlOnly ? 'ml-only' : '',
    gameState === 'live' ? 'is-live' : '',
    mmaCancelled ? 'is-cancelled' : '',
    outcome ? `pick-${outcome}` : '', // pick-won -> green border, pick-lost -> red border
  ].filter(Boolean).join(' ');

  // "More Info"/"View Stats" only makes sense pregame or live — once a game
  // is finished, the game state itself (score + Final) is the whole story,
  // and the button that would open it is dropped rather than left pointing
  // at a decision that's already made.
  const showInfoButton = hasAnyPrice && gameState !== 'finished';
  const infoButtonHtml = !showInfoButton ? '' : isMlb
    ? `<button type="button" class="more-info-btn" data-show-mlb-stats="${idx}">View Stats</button>`
    : `<button type="button" class="more-info-btn" data-more-info="${idx}">More Info</button>`;

  // The live linescore, once ESPN confirms the game is actually underway.
  // Drives both the inning next to the Live badge and the grid below it, and
  // keeps itself refreshed — see liveBoxFor.
  const liveBox = gameState === 'live' ? liveBoxFor(game) : null;

  // What sits next to the Live badge: the box sports get ESPN's own "Top 5th"
  // (or a plain "Inning 5" when ESPN's wording is absent — see
  // liveBoxDetailText); tennis gets a sets chip from the free /scores feed
  // when it's actually posting live numbers (frequently it doesn't — then no
  // chip, never a guess).
  const liveDetailText = (liveBox ? liveBoxDetailText(liveBox) : null)
    ?? (gameState === 'live' && game.sportKey.startsWith('tennis_') ? liveSetsLabel(scoreEvent) : null);

  const timeHtml = isFinished
    ? `<span class="slate-final">Final</span>`
    : gameState === 'live'
      ? `<span class="slate-live-badge">● Live</span>${
          liveDetailText ? `<span class="slate-live-detail">${esc(liveDetailText)}</span>` : ''}`
      : `<span>${esc(dateFmt.format(new Date(game.commenceMs)))}</span>${
          mmaCancelled ? `<span class="slate-cancelled-badge">✕ Cancelled</span>` : ''}`;

  // Once a game is live or finished, the per-market price grid no longer
  // means anything — replaced by a single line naming the algorithm's Main
  // play (the same candidate the card's green/red border is graded from
  // once finished). Only a finished game ever has an outcome to tag —
  // slateGameOutcome() returns null for a live game, so the Won/Lost badge
  // simply never appears until there's an actual result to show.
  // When a player prop won the game's Main Play slot (see full-slate-
  // tracking.js's prop upgrade), the displaced team side still shows as the
  // matchup lean — the reader gets both: the prop to bet and the side we'd
  // take in the game itself.
  const teamLean = trackedPick?.teamLean ?? null;
  const mainPlayHtml = hideMarkets && mainPlaySelection
    ? `<div class="slate-main-play">
        <span class="slate-main-play-label">Main play</span>
        <span class="slate-main-play-selection">${esc(mainPlaySelection)}</span>
        ${outcome ? `<span class="slate-main-play-outcome is-${outcome}">${outcome === 'won' ? '✅ Won' : '❌ Lost'}</span>` : ''}
        ${teamLean ? `<span class="slate-main-play-lean">Game lean: ${esc(teamLean.selection)} ${esc(formatAmerican(teamLean.american))}</span>` : ''}
      </div>`
    : '';

  // Whether the server's own Full Slate tracker (worker/src/
  // full-slate-tracking.js) has locked this game's pick in yet — see
  // tracking.js's isPickWindowOpen: a game locks once IT is close enough
  // to its own start, not all at once. Until then, the recommended-side
  // glow above is just this session's live read of the current odds — a
  // lean, not the final record. Skipped once finished: the Won/Lost badge
  // already tells that story, and lean-vs-final stopped mattering the
  // moment the game ended.
  const leanBadgeHtml = hasAnyPrice && !isFinished ? renderLeanBadge(trackedPick == null) : '';

  // Finished games lead with their real result — the box score grid for
  // sports that have one, otherwise a one-line winner/score/method summary
  // (see finishedDetailHtml) — with the main play + Won/Lost line kept
  // below it exactly as before.
  const finishedDetail = isFinished ? finishedDetailHtml(game, scoreEvent, trackedPick) : '';

  // A live game gets the same grid, which is what makes the runs legible as
  // innings rather than a single total: the score line says 4-1, the grid says
  // which innings those came in and which one is being played now.
  const liveDetail = liveBox ? boxScoreGridHtml(liveBox) : '';

  return `
    <article class="${cardClass}" ${isMlb ? `data-game-index="${idx}"` : ''}>
      <div class="slate-game-time">
        ${timeHtml}
        ${infoButtonHtml}
      </div>
      ${leanBadgeHtml}
      ${finishedDetail}
      ${liveDetail}
      ${hideMarkets ? '' : mlOnly ? `
      <div class="slate-header-row ml-only">
        <span></span><span>ML</span>
      </div>` : `
      <div class="slate-header-row">
        <span></span><span>Spread</span><span>O/U</span><span>ML</span>
      </div>`}
      ${slateTeamRow(game, 'away', rowProps)}
      ${slateTeamRow(game, 'home', rowProps)}
      ${!hideMarkets && playCandidate?.straight ? `
      <div class="slate-straight-play">
        <span class="slate-straight-label">★ Value play</span>
        <span class="slate-straight-selection">${esc(playCandidate.selection)}</span>
        <span class="slate-straight-odds">${esc(formatAmerican(playCandidate.american))}</span>
        <span class="slate-straight-note">cappers' price · replaces ${esc(formatAmerican(playCandidate.straight.replaced.american))} ML as the tracked pick</span>
      </div>` : ''}
      ${mainPlayHtml}
    </article>`;
}

/** Every real sport key currently loaded into state.rawEvents. */
function loadedSportKeys() {
  return new Set((state.rawEvents ?? []).map((e) => e.sport_key));
}

/** Games within the current day filter (today/tomorrow, MMA exempt) across a league group's raw keys. */
function groupGameCount(group) {
  const keys = new Set(group.keys);
  return (state.rawEvents ?? []).filter((e) => {
    if (!keys.has(e.sport_key)) return false;
    const commenceMs = new Date(e.commence_time).getTime();
    return Number.isFinite(commenceMs) && withinDayFilter(commenceMs, e.sport_key);
  }).length;
}

/**
 * The fixed league groups, each with its live game count — except NBA/
 * NCAAB, which show "off-season" instead (see LEAGUE_GROUPS' offSeason
 * flag): those two are never fetched at all, so a live count would always
 * read 0 regardless of the real season state. Every other group is always
 * "loaded" in the sense that refreshAllLeagues() already asked for it on
 * boot — a count of 0 for one of those just means nothing's on the board
 * right now (MMA between fight weeks, say), not that it needs fetching.
 */
function renderSlateLeagueOptions() {
  el.slateLeagueSelect.disabled = false;
  const groups = visibleLeagueGroups();
  // A seasonal group can vanish underneath a user parked on it (preseason
  // ends while the tab is open), so the selection is re-validated against
  // what's actually visible, not just against "is anything selected."
  if (!state.slateLeague || !groups.some((g) => g.id === state.slateLeague)) {
    state.slateLeague = groups[0].id;
  }

  el.slateLeagueSelect.innerHTML = groups
    .map((group) => {
      let label;
      if (group.offSeason) {
        label = `${group.label}: off-season`;
      } else {
        const count = groupGameCount(group);
        label = `${group.label}: ${count} game${count === 1 ? '' : 's'}`;
      }
      return `<option value="${esc(group.id)}" ${group.id === state.slateLeague ? 'selected' : ''}>${esc(label)}</option>`;
    })
    .join('');

  if (el.slateLeagueTokens) {
    /* The label is real text in the chip now rather than a hover tooltip:
       a glyph alone can't tell ATP from WTA (same sport, same ball), and a
       tooltip is no help on touch, where most of this gets used. */
    el.slateLeagueTokens.innerHTML = groups
      .map((group) => `
        <button type="button" class="league-chip is-sport ${group.id === state.slateLeague ? 'is-active' : ''} ${group.offSeason ? 'is-off-season' : ''}"
                data-league-token="${esc(group.id)}"
                aria-pressed="${group.id === state.slateLeague ? 'true' : 'false'}">
          ${leagueIconSvg(group.id)}<span class="league-chip-label">${esc(group.label)}</span>${chipTick(group.id === state.slateLeague)}
        </button>`)
      .join('');
  }
}

/**
 * Mirrors the accessible #slateEventSelect (the actual source of truth for
 * state.slateEvent) into a dark, site-styled dropdown — same "select stays
 * the source of truth, a click just sets its value and fires 'change'"
 * pattern the league tokens already use, because a native option-list popup
 * can't be reached by this page's theme (see the color-scheme comment on
 * `select` in styles.css).
 */
function syncEventCustomDropdown(items) {
  if (!el.slateEventMenu) return;
  el.slateEventMenu.innerHTML = items
    .map(({ value, label }) => `
      <li role="option" class="custom-select-option ${value === state.slateEvent ? 'is-selected' : ''}"
          data-event-option="${esc(value)}" aria-selected="${value === state.slateEvent}">${esc(label)}</li>`)
    .join('');
  const active = items.find((i) => i.value === state.slateEvent) ?? items[0];
  if (el.slateEventTriggerText) el.slateEventTriggerText.textContent = active?.label ?? '';
}

/**
 * Filter MMA games to only those with known event metadata and upcoming
 * dates. Deliberately does NOT require a graded moneyline candidate — a
 * fight with fewer than RULES.MIN_BOOKS quoting it (a real, common state
 * for a card early in the week, or a thin promotion like PFL) still has a
 * real event and belongs on the card list, same as how buildSlateGames
 * already shows a thin market with a dash instead of hiding the game
 * everywhere else in the app. Confirmed live: this silently dropped every
 * PFL Charlotte fight from the event dropdown (only 2 books were quoting
 * it, below the 3-book candidate floor) even though the fights themselves
 * were real and upcoming.
 */
/** Fallback card name for a live or finished fight whose odds-feed
 * enrichment (see buildSlateGames' orphan backfill) is gone along with its
 * markets and wasn't recovered from state.mmaEventCache either (typically
 * because the app never saw it while it was still pregame and priced, e.g.
 * a fresh page load mid-event) — still worth showing, just not attached to
 * a named card. */
const UNKNOWN_MMA_CARD = 'Other Fights';

function filterMmaGames(games) {
  const now = Date.now();
  // Two weeks: the next UFC card is what the tab shows (see mmaClusters),
  // and a card can be more than a week out between fight weeks.
  const oneWeekMs = 14 * 24 * 60 * 60 * 1000;

  return games.filter((game) => {
    // A fight that has already started — live or finished — is real
    // regardless of whether its card enrichment survived losing its
    // market. Gating this on 'finished' alone (the old behavior) meant an
    // in-progress fight that hadn't been graded yet, or one /scores never
    // reliably reports on (early prelims are the common case), vanished
    // from the board entirely: not upcoming, not live, not finished.
    // Confirmed live: two prelim fights on a currently-airing card were
    // simply gone from every filter once their markets dropped.
    if (game.commenceMs <= now) return true;

    // Must have event enrichment (live ESPN lookup or fallback date-based)
    if (!game.ufc_event?.event) return false;

    // Should be within about a week out — no lower bound, so a card that's
    // started stays visible instead of vanishing mid-event.
    if (game.commenceMs > now + oneWeekMs) return false;

    return true;
  });
}

/** A card the worker could only label by date (ESPN's schedule named nothing) — see worker/src/ufc-events.js. */
const isDateOnlyCard = (name) => /^Card - \d\d\/\d\d$/.test(String(name ?? ''));
const mmaCardDayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/**
 * The next UFC card, as one cluster — every fight on it, nothing from any
 * other card (2026-10-21 direction: "MMA should have the next UFC event on
 * there only, and all the fights"). Fights are grouped by the worker's
 * event name; the card shown is the soonest one ESPN named as UFC, or,
 * when the schedule named nothing (date-only labels), the biggest card in
 * the window — a UFC card is a dozen fights, a stray bout from another
 * promotion is one. A date-only card is labelled as the next UFC card by
 * its day. Finished and live fights on that card stay on it.
 */
function mmaClusters(games) {
  const filtered = filterMmaGames(games);
  if (!filtered.length) return [];

  const byEvent = new Map();
  for (const game of filtered) {
    const eventKey = game.ufc_event?.event ?? UNKNOWN_MMA_CARD;
    if (!byEvent.has(eventKey)) byEvent.set(eventKey, []);
    byEvent.get(eventKey).push(game);
  }
  const cards = [...byEvent.entries()]
    .map(([eventKey, cardGames]) => ({ eventKey, games: cardGames.sort((a, b) => a.commenceMs - b.commenceMs) }))
    .sort((a, b) => (a.games[0]?.commenceMs ?? 0) - (b.games[0]?.commenceMs ?? 0));

  const named = cards.filter((c) => /\bUFC\b/i.test(c.eventKey));
  const next = named[0]
    ?? cards.reduce((best, c) => (!best || c.games.length > best.games.length ? c : best), null);
  if (!next) return [];
  const first = next.games[0]?.commenceMs;
  const name = isDateOnlyCard(next.eventKey) && Number.isFinite(first)
    ? `Next UFC card · ${mmaCardDayFmt.format(new Date(first))}`
    : next.eventKey;
  return [{ eventKey: next.eventKey, games: next.games, name, label: `${name}: ${next.games.length} fight${next.games.length === 1 ? '' : 's'}` }];
}

/**
 * Group tennis matches by tournament — each ATP/WTA sport key from the Odds
 * API already is one tournament (this week's Canadian Open, say), so the
 * "event" here is just that key, labelled from the catalogue's own title.
 */
function tennisClusters(games) {
  const byKey = new Map();
  for (const game of games) {
    if (!byKey.has(game.sportKey)) byKey.set(game.sportKey, []);
    byKey.get(game.sportKey).push(game);
  }

  return [...byKey.entries()]
    .map(([eventKey, matches]) => {
      const title = state.catalogue.find((s) => s.key === eventKey)?.title ?? eventKey;
      const label = `${title}: ${matches.length} match${matches.length === 1 ? '' : 'es'}`;
      return { eventKey, games: matches, label, title };
    })
    .sort((a, b) => {
      const aTime = a.games[0]?.commenceMs ?? 0;
      const bTime = b.games[0]?.commenceMs ?? 0;
      return aTime - bTime;
    });
}

/** MMA clusters by UFC card, tennis clusters by tournament, everyone else has no sub-event. */
function eventClustersFor(groupId, games) {
  if (groupId === 'mma') return mmaClusters(games);
  if (groupId === 'atp' || groupId === 'wta') return tennisClusters(games);
  return [];
}

function renderFullSlate() {
  renderedSlateCells.length = 0;
  renderedSlateGames.length = 0;

  const group = LEAGUE_GROUP_BY_ID.get(state.slateLeague) ?? visibleLeagueGroups()[0];

  // NBA/NCAAB are onboarded as placeholders only (see LEAGUE_GROUPS) — no
  // live fetch happens for either, in-season or not, until someone
  // explicitly wires them into refreshAllLeagues()'s fetch list. Short-
  // circuit before any of the refresh calls below so selecting the tab
  // never triggers a request for a league that isn't actually tracked yet.
  if (group.offSeason) {
    el.slateBody.innerHTML = `<p class="empty">${esc(group.label)} is coming soon — tracking starts once the season is underway.</p>`;
    el.slateEventRow.hidden = true;
    return;
  }

  // Fire-and-forget: renders now with whatever's already cached (nothing on
  // first load), then repaints once fresh scores land — but only if the
  // user is still looking at this same league by the time they do, so a
  // slow response can't overwrite a board they've since navigated away from.
  refreshSlateScores(group).then((updated) => {
    if (updated && (LEAGUE_GROUP_BY_ID.get(state.slateLeague) ?? LEAGUE_GROUPS[0]) === group) {
      renderFullSlate();
    }
  });
  refreshSlateTrackedPicks().then((updated) => {
    if (updated && (LEAGUE_GROUP_BY_ID.get(state.slateLeague) ?? LEAGUE_GROUPS[0]) === group) {
      renderFullSlate();
    }
  });
  refreshMmaResults(group).then((updated) => {
    if (updated && (LEAGUE_GROUP_BY_ID.get(state.slateLeague) ?? LEAGUE_GROUPS[0]) === group) {
      renderFullSlate();
    }
  });

  const allGames = buildSlateGames(group.keys);

  if (!allGames.length) {
    el.slateBody.innerHTML = `<p class="empty">Nothing on the board for ${esc(group.label)} right now. Check back closer to game time.</p>`;
    el.slateEventRow.hidden = true;
    return;
  }

  let games = allGames;
  const clusters = eventClustersFor(group.id, allGames);
  const eventLabel = group.id === 'mma' ? 'Card' : 'Event';
  el.slateEventLabel && (el.slateEventLabel.textContent = eventLabel);

  if (clusters.length >= 2) {
    const totalGames = clusters.reduce((sum, c) => sum + c.games.length, 0);
    const allLabel = group.id === 'mma' ? `All cards: ${totalGames} fights` : `All of ${group.label}: ${totalGames} matches`;
    const options = [`<option value="all">${esc(allLabel)}</option>`]
      .concat(clusters.map((c) => {
        const value = c.eventKey;
        return `<option value="${esc(value)}" ${value === state.slateEvent ? 'selected' : ''}>${esc(c.label)}</option>`;
      }));
    el.slateEventSelect.innerHTML = options.join('');
    el.slateEventRow.hidden = false;
    syncEventCustomDropdown([{ value: 'all', label: allLabel }, ...clusters.map((c) => ({ value: c.eventKey, label: c.label }))]);

    if (state.slateEvent !== 'all') {
      const match = clusters.find((c) => c.eventKey === state.slateEvent);
      games = match ? match.games : [];
    } else {
      games = clusters.flatMap((c) => c.games);
    }
  } else if (clusters.length === 1) {
    games = clusters[0].games;
    el.slateEventRow.hidden = true;
  } else {
    // No sub-event grouping for this league (or nothing clustered) — show everything.
    el.slateEventRow.hidden = true;
  }

  // Upcoming/Finished toggle — applied after event/card selection so
  // switching it never reshuffles the tournament/card dropdown itself. A
  // live game stays under "Upcoming" (its card already swaps in a Live
  // badge + score in place of the pregame time/markets) rather than needing
  // its own tab — only a truly finished game moves out.
  games = games.filter((g) => (state.slateGameFilter === 'finished') === (slateGameState(g) === 'finished'));

  // Pre-fetch fighter research for every MMA game now on the board, ahead
  // of any "More Info" click — see prefetchMmaContext's own comment. No-op
  // for every other league (mmaContextFor is MMA-specific).
  if (group.id === 'mma' && games.length) {
    prefetchMmaContext(games);
  }

  // Get sort preference (default to chronological)
  const sortMode = el.slateSortSelect?.value || 'time';

  // Sort games based on selected mode
  if (sortMode === 'confidence') {
    // Sort by home team moneyline odds (as confidence proxy)
    games = games.sort((a, b) => {
      const aConfidence = a.h2h?.home?.score ?? 50;
      const bConfidence = b.h2h?.home?.score ?? 50;
      return bConfidence - aConfidence; // High to low
    });
  } else if (sortMode === 'both') {
    // Sort by event time first, then by confidence within each event
    games = games.sort((a, b) => {
      if (a.ufc_event?.event !== b.ufc_event?.event) {
        return a.commenceMs - b.commenceMs;
      }
      const aConfidence = a.h2h?.home?.score ?? 50;
      const bConfidence = b.h2h?.home?.score ?? 50;
      return bConfidence - aConfidence;
    });
  } else {
    // Chronological (default)
    games = games.sort((a, b) => a.commenceMs - b.commenceMs);
  }

  // Render chronological slate view
  if (games.length) {
    let currentEvent = null;
    let html = '';

    for (const game of games) {
      let eventName;
      if (group.id === 'mma') {
        // The cluster's display name (a date-only card reads as the next
        // UFC card by its day), never the raw worker label.
        eventName = clusters.find((c) => c.eventKey === (game.ufc_event?.event ?? UNKNOWN_MMA_CARD))?.name ?? game.ufc_event?.event ?? UNKNOWN_MMA_CARD;
      } else if (group.id === 'atp' || group.id === 'wta') {
        eventName = state.catalogue.find((s) => s.key === game.sportKey)?.title ?? group.label;
      } else {
        eventName = group.label;
      }

      // Add event header when event changes
      if (eventName !== currentEvent) {
        if (currentEvent !== null) {
          html += '</div>'; // Close previous event section
        }
        html += `<div class="slate-event-section"><h3 class="slate-event-header">${esc(eventName)}</h3>${
          group.id === 'mma' ? mmaFeedStampHtml() : ''
        }`;
        currentEvent = eventName;
      }

      html += slateGameHtml(game);
    }

    if (currentEvent !== null) {
      html += '</div>'; // Close last event section
    }

    // The MMA Consensus Engine credit shows ONLY under the MMA slate — the
    // one league it powers — never on other leagues' boards.
    if (group.id === 'mma') {
      html += `<a class="mma-engine-ad" href="https://perpetualpixel.github.io/MMA_Engine/" target="_blank" rel="noopener">
        <span class="mma-engine-ad-icon">🥊</span>
        <span class="mma-engine-ad-text"><strong>MMA picks powered by the MMA Consensus Engine</strong> —
        the trust-weighted consensus of the sport's most accurate cappers. See every fight's full breakdown &rarr;</span>
      </a>`;
    }

    el.slateBody.innerHTML = html;
  } else {
    const emptyMsg = state.slateGameFilter !== 'upcoming'
      ? `No ${state.slateGameFilter} games for ${group.label} right now.`
      : group.id === 'mma'
        ? 'No UFC card with moneyline markets in the next two weeks. Check back closer to fight week.'
        : `Nothing on the board for ${group.label} right now.`;
    el.slateBody.innerHTML = `<p class="empty">${esc(emptyMsg)}</p>`;
  }
}

/**
 * One league's odds, merged into state.rawEvents/state.candidates (dedup by
 * id — safe to call repeatedly, including for a key already loaded). The
 * building block refreshAllLeagues() uses to load everything on boot, and
 * that Full Slate's manual refresh re-runs for just the currently viewed
 * group.
 */
async function fetchSingleLeague(sportKey) {
  if (!CONFIG.WORKER_URL) return; // demo mode ships every demo league already loaded

  const url = new URL('/odds', CONFIG.WORKER_URL);
  url.searchParams.set('sports', sportKey);
  const headers = { Accept: 'application/json' };
  const token = getToken();
  if (CONFIG.REQUIRE_AUTH && token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(url, { headers });
  if (CONFIG.REQUIRE_AUTH && response.status === 401) {
    signOut();
    return;
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.error ?? `Odds proxy returned ${response.status}`);
  }

  const data = await response.json();
  const existingEventIds = new Set(state.rawEvents.map((e) => e.id));
  for (const event of data.events) {
    if (!existingEventIds.has(event.id)) state.rawEvents.push(event);
  }
  const existingCandidateIds = new Set(state.candidates.map((c) => c.id));
  for (const c of analyze(data.events)) {
    if (!existingCandidateIds.has(c.id)) state.candidates.push(c);
  }
}

/**
 * Full Slate's own refresh — re-fetches every raw key behind the currently
 * viewed league group (the worker's 15-minute cache means this is free if
 * nothing's changed upstream since the last pull, so there's no separate
 * client-side throttle beyond disabling the button mid-fetch).
 */
async function loadSlate() {
  const group = LEAGUE_GROUP_BY_ID.get(state.slateLeague) ?? visibleLeagueGroups()[0];
  el.slateLoad.disabled = true;
  el.slateBody.innerHTML = `<p class="empty">Refreshing ${esc(group.label)}…</p>`;
  try {
    populateDynamicGroups();
    await Promise.all(group.keys.map((key) => fetchSingleLeague(key)));
    state.slateRefreshTime = Date.now();
    renderSlateLeagueOptions();
    renderFullSlate();
    refreshQualitativeSignals(); // fire-and-forget — enriches any newly-arrived games
  } catch (error) {
    el.slateBody.innerHTML = `<p class="empty">Couldn't reach the odds feed. ${esc(error.message)}</p>`;
  } finally {
    el.slateLoad.disabled = false;
  }
}

/**
 * Re-order an already-generated slate for display. topPicks() itself always
 * returns confidence-descending — everything else here is a pure display
 * re-sort of that same set, never a re-roll of which picks qualified.
 */
function sortPicks(picks, mode) {
  const sorted = [...picks];
  const earliest = (pick) => Math.min(...pick.legs.map((leg) => leg.commenceMs));
  if (mode === 'odds-asc') sorted.sort((a, b) => a.american - b.american);
  else if (mode === 'odds-desc') sorted.sort((a, b) => b.american - a.american);
  else if (mode === 'chrono') sorted.sort((a, b) => earliest(a) - earliest(b));
  else sorted.sort((a, b) => b.score - a.score); // 'confidence', the default
  return sorted;
}

/** state.candidates narrowed to the current Today/Tomorrow window (MMA exempt — see withinDayFilter). */
function dayFilteredCandidates() {
  return state.candidates.filter((c) => withinDayFilter(c.commenceMs, c.sportKey));
}

/**
 * Turn one stored, locked Pixel's Picks record into a displayable pick.
 * Looks for a live candidate still in state.candidates matching the same id
 * (the same eventId+market+outcome+point scheme both the client and the
 * worker's own topPicks() call produce) — when found, the pick renders with
 * the full live price/book table/why panel exactly like any other card;
 * when not (the game's started, or the market's fallen off the board), it
 * degrades to a simpler card built from the stored record alone (see
 * renderDegradedPick). Either way the SELECTION and RANK are exactly what
 * the server locked in at 2am ET — only supplementary display data (current
 * price, book comparison) can ever differ from that.
 */
function pixelPickFromRecord(record) {
  // A two-leg moneyline combo (worker/src/tracking.js's PIXEL_COMBO_SLOTS).
  // Its pickId is a composite ("A+P") that matches no live candidate, so
  // without this it would always fall to the degraded branch below and read
  // as a straight bet at a price no single leg was ever offered at.
  //
  // The full combo card needs real candidates for both legs — renderLeg runs
  // explain() over them and hydrates research per leg — so it's only used
  // when BOTH resolve live. Once either game has started its price leaves the
  // feed, and the ticket falls back to the degraded card, which now knows to
  // call itself a combo rather than a straight bet.
  if (record.type === 'combo' && Array.isArray(record.legs)) {
    const legs = record.legs.map((l) => state.candidates.find((c) => c.id === l.legId));
    const common = {
      american: record.american,
      score: record.score,
      meetsStandard: record.meetsStandard,
      flagReason: record.flagReason,
      stakeUnits: record.stakeUnits ?? null,
      isLean: record.isLean === true,
      pairReason: record.pairReason ?? null,
      sameGame: record.sameGame === true,
    };
    if (legs.every(Boolean)) return { type: 'combo', legs, percentile: null, ...common };
    return { type: 'combo', degraded: true, record, legs: [{ commenceMs: record.commenceMs }], ...common };
  }

  const live = state.candidates.find((c) => c.id === record.pickId);
  if (live) {
    return {
      type: 'single',
      legs: [live],
      american: live.american,
      score: record.score,
      percentile: null,
      meetsStandard: record.meetsStandard,
      flagReason: record.flagReason,
      stakeUnits: record.stakeUnits ?? null,
      isLean: record.isLean === true,
    };
  }
  return {
    type: 'single',
    degraded: true,
    record,
    legs: [{ commenceMs: record.commenceMs }],
    american: record.american,
    score: record.score,
    meetsStandard: record.meetsStandard,
    flagReason: record.flagReason,
    stakeUnits: record.stakeUnits ?? null,
    isLean: record.isLean === true,
  };
}

/** Re-render the board from whatever's currently in pixelPicksRecords — no re-fetch, so the Sort control and a bankroll change can both call this directly. */
function renderPixelPicksBoard() {
  const picks = pixelPicksRecords.map(pixelPickFromRecord);
  state.lastPixelSlate = { picks, poolSize: picks.length };
  el.pixelSortRow.hidden = !picks.length;
  renderSlate({ picks: sortPicks(picks, state.pixelSort), poolSize: picks.length });
}

let pixelPicksRecords = [];

/**
 * Pixel's Picks: the worker's own locked, server-generated set for today
 * (2am ET — see worker/src/tracking.js's runTop5Batch), fetched once and
 * rendered here rather than recomputed client-side against a drifting
 * board. The same 5 (or more, on a day the sharp standard pads out with
 * flagged picks) show no matter how many times the page is reloaded or how
 * the market has moved since 2am. The manual Sort control still re-orders
 * for display — it never changes which picks these are.
 */
async function loadPixelPicks() {
  if (!CONFIG.WORKER_URL) {
    el.picks.innerHTML = `<p class="empty">Pixel's Picks needs the odds worker. Set WORKER_URL in config.js.</p>`;
    el.pixelSortRow.hidden = true;
    return;
  }

  try {
    await enrichTennisAltSpreads();
    const url = new URL('/top5', CONFIG.WORKER_URL);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const data = await res.json();
    // Locked picks first, then whichever remaining slots are still just a
    // lean (see worker/src/tracking.js's getTop5Leaning) — tagged so
    // pixelPickFromRecord/renderPick can show the LEAN badge instead of
    // treating them as final. A lean re-fetch always replaces the array
    // wholesale rather than patching in place, since which candidate is
    // currently leading can change entirely between loads.
    pixelPicksRecords = [
      ...(data.picks ?? []),
      ...(data.leaning ?? []).map((r) => ({ ...r, isLean: true })),
    ];
    updateNewIndicator(el.tabBoard, 'pp_picks_seen_date', pixelPicksRecords[0]?.dateKey ?? null);
    // Leans are excluded: a lean is explicitly the algorithm's current best
    // guess that can still change (see the LEAN badge), so vouching for one
    // as a settled recommendation would be claiming more than the board
    // itself does.
    // A ticket registers leg by leg: someone pasting one of its legs is
    // asking about that leg, and the audit should recognise it as ours.
    registerPostedPicks('top5', (data.picks ?? []).flatMap((r) => (Array.isArray(r.legs) ? r.legs : [r]).map((leg) => ({
      surfaceLabel: "one of Pixel's Picks",
      selection: leg.selection,
      marketKey: leg.marketKey,
      american: leg.american ?? null,
      score: r.score ?? null,
      home: leg.home ?? null,
      away: leg.away ?? null,
    }))));
  } catch (error) {
    el.picks.innerHTML = `<p class="empty">Couldn't reach the odds feed.
      ${esc(error.message)}</p>`;
    el.pixelSortRow.hidden = true;
    return;
  }

  renderPixelPicksBoard();
}

// A delegated listener per container covers every "?" button inside it,
// including re-rendered ones.
function toggleWhyPanel(event) {
  const button = event.target.closest('.why-btn');
  if (!button) return;
  const panel = document.getElementById(button.getAttribute('aria-controls'));
  const open = button.getAttribute('aria-expanded') === 'true';
  button.setAttribute('aria-expanded', String(!open));
  panel.hidden = open;
}

/**
 * A leg renders collapsed to its banner (selection + matchup) by default —
 * the full price/why/books breakdown was pushing a whole Pixel
 * Picks board past a single screen. Tapping the banner reveals it.
 */
function toggleLegBanner(event) {
  const button = event.target.closest('.leg-banner');
  if (!button) return;
  const detail = document.getElementById(button.getAttribute('aria-controls'));
  const open = button.getAttribute('aria-expanded') === 'true';
  button.setAttribute('aria-expanded', String(!open));
  detail.hidden = open;
}

// Delegated listener on the Board's picks list, the one container that
// renders a "?" why-button via renderLeg.
el.picks.addEventListener('click', toggleWhyPanel);
el.picks.addEventListener('click', toggleLegBanner);
el.potdBody.addEventListener('click', togglePotdDetail);

el.dayFilterYesterday.addEventListener('click', () => setDayFilter('yesterday'));
el.dayFilterToday.addEventListener('click', () => setDayFilter('today'));
el.dayFilterTomorrow.addEventListener('click', () => setDayFilter('tomorrow'));

el.slateStateUpcoming.addEventListener('click', () => setSlateGameFilter('upcoming'));
el.slateStateFinished.addEventListener('click', () => setSlateGameFilter('finished'));

el.slateLoad.addEventListener('click', loadSlate);
el.slateLeagueSelect.addEventListener('change', () => {
  state.slateLeague = el.slateLeagueSelect.value || null;
  state.slateEvent = 'all'; // a card filter from the old league means nothing for a new one
  saveJSON(SLATE_LEAGUE_KEY, state.slateLeague);
  // Re-render the token row too, so its active-glow token switches in step
  // with the select — found live: without this, the just-clicked token kept
  // showing whichever league was active before, until some later unrelated
  // refresh happened to redraw the row.
  renderSlateLeagueOptions();
  renderFullSlate();
});
// The glowing icon tokens are a second way to trigger the exact same
// selection — set the select's value and dispatch a real 'change' so the
// listener above is the only place that ever runs the actual state update,
// rather than duplicating it here.
el.slateLeagueTokens?.addEventListener('click', (event) => {
  const token = event.target.closest('[data-league-token]');
  if (!token) return;
  el.slateLeagueSelect.value = token.dataset.leagueToken;
  el.slateLeagueSelect.dispatchEvent(new Event('change'));
});
el.slateEventSelect.addEventListener('change', () => {
  state.slateEvent = el.slateEventSelect.value;
  renderFullSlate();
});
// The styled dropdown beside it is a second way to trigger the exact same
// selection — same set-the-select's-value-and-dispatch-'change' pattern as
// the league tokens, so the listener above stays the only place state
// actually updates.
function closeEventMenu() {
  if (!el.slateEventMenu || el.slateEventMenu.hidden) return;
  el.slateEventMenu.hidden = true;
  el.slateEventTrigger?.setAttribute('aria-expanded', 'false');
}
el.slateEventTrigger?.addEventListener('click', () => {
  const willOpen = el.slateEventMenu.hidden;
  el.slateEventMenu.hidden = !willOpen;
  el.slateEventTrigger.setAttribute('aria-expanded', String(willOpen));
});
el.slateEventMenu?.addEventListener('click', (event) => {
  const opt = event.target.closest('[data-event-option]');
  if (!opt) return;
  el.slateEventSelect.value = opt.dataset.eventOption;
  el.slateEventSelect.dispatchEvent(new Event('change'));
  closeEventMenu();
});
document.addEventListener('click', (event) => {
  if (el.slateEventCustom && !el.slateEventCustom.contains(event.target)) closeEventMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeEventMenu();
});
/* Fighter/player photos that 404 fall back to the initials tile. This was
   an onerror="" attribute written into each <img> — an inline handler, which
   a Content-Security-Policy without 'unsafe-inline' refuses to run just as
   it refuses an inline <script>, so the broken image would have stayed
   broken. Capture phase because `error` doesn't bubble; one listener covers
   every photo the drawer ever renders, including ones added later. */
document.addEventListener(
  'error',
  (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.dataset.photoFallback) return;
    const fallback = document.createElement('span');
    fallback.className = 'mma-photo mma-photo-fallback';
    fallback.textContent = img.dataset.photoFallback;
    img.replaceWith(fallback);
  },
  true,
);

el.slateSortSelect?.addEventListener('change', () => {
  renderFullSlate();
});

/* Themed dropdowns for the two selects that sit on surfaces the user looks
   at directly. A native <select> opens an OS-drawn option list that this
   page's theme can't reach, so on a near-black page it flashes a bright
   system menu — the same reason #slateEventSelect was hand-wrapped in
   app.html. Both keep the <select> as their source of truth, so the
   listeners above and in renderTrackerSportFilterOptions are untouched. */
enhanceSelect(el.slateSortSelect, { label: 'Sort' });
enhancedSportFilter = enhanceSelect(el.trackerSportFilter, { label: 'Sport' });
el.slateBody.addEventListener('click', (event) => {
  const mlbStats = event.target.closest('[data-show-mlb-stats]');
  if (mlbStats) {
    const game = renderedSlateGames[Number(mlbStats.dataset.showMlbStats)];
    if (game) {
      showTeamStats(game.away, game.home);
    }
    return;
  }

  const moreInfo = event.target.closest('[data-more-info]');
  if (moreInfo) {
    const game = renderedSlateGames[Number(moreInfo.dataset.moreInfo)];
    const best = game ? bestCandidateForGame(game) : null;
    if (best) openStatsDrawer(best, opponentOf(game, best), { fullscreen: true });
    return;
  }

  const button = event.target.closest('[data-slate-cell]');
  if (!button) return;
  const entry = renderedSlateCells[Number(button.dataset.slateCell)];
  if (entry) openStatsDrawer(entry.cand, entry.opposite, { oddsOnly: true });
});

el.statsBody.addEventListener('click', async (event) => {
  const categoryBtn = event.target.closest('[data-mlb-category]');
  if (categoryBtn && currentMlbStats) {
    currentMlbStats.category = categoryBtn.dataset.mlbCategory;
    renderMlbStatsPanel();
    return;
  }

  const scheduleTabBtn = event.target.closest('[data-mlb-schedule-tab]');
  if (scheduleTabBtn && currentMlbStats) {
    const tab = scheduleTabBtn.dataset.mlbScheduleTab;
    currentMlbStats.scheduleTab = tab;
    if (tab === 'h2h' && currentMlbStats.headToHead === undefined) {
      renderMlbStatsPanel(); // shows the "Loading head-to-head…" state immediately
      const d = currentMlbStats;
      try {
        const url = new URL('/mlb-stats', CONFIG.WORKER_URL);
        url.searchParams.set('team', d.awayAbbrev);
        url.searchParams.set('opponent', d.homeAbbrev);
        url.searchParams.set('h2h', '1');
        const data = await fetch(url, { headers: { Accept: 'application/json' } }).then((r) => r.json());
        d.headToHead = data.headToHead ?? [];
      } catch {
        d.headToHead = [];
      }
      // Only re-render if the panel is still open on this same matchup —
      // the user could have closed it or opened a different game while this awaited.
      if (currentMlbStats === d) renderMlbStatsPanel();
      return;
    }
    renderMlbStatsPanel();
    return;
  }

  const outingsBtn = event.target.closest('[data-pitcher-outings]');
  if (outingsBtn && currentMlbStats) {
    const d = currentMlbStats;
    const playerId = outingsBtn.dataset.playerId;
    if (d.pitcherOutings[playerId] !== undefined) {
      // Already loaded (or currently loading) — toggling again just hides it.
      delete d.pitcherOutings[playerId];
      renderMlbStatsPanel();
      return;
    }
    d.pitcherOutings[playerId] = null; // marks "loading" so a second click can't double-fetch
    renderMlbStatsPanel();
    try {
      const url = new URL('/mlb-pitcher-outings', CONFIG.WORKER_URL);
      url.searchParams.set('player', playerId);
      const data = await fetch(url, { headers: { Accept: 'application/json' } }).then((r) => r.json());
      d.pitcherOutings[playerId] = data.outings ?? [];
    } catch {
      d.pitcherOutings[playerId] = [];
    }
    if (currentMlbStats === d) renderMlbStatsPanel();
  }
});

el.bankrollToggle.addEventListener('click', () => setBankrollOpen(el.bankrollPanel.hidden));
el.bankrollClose.addEventListener('click', () => setBankrollOpen(false));

el.guideToggle.addEventListener('click', () => setGuideOpen(el.guidePanel.hidden));
el.guideClose.addEventListener('click', () => setGuideOpen(false));

el.aboutToggle.addEventListener('click', () => setAboutOpen(el.aboutPanel.hidden));
el.aboutClose.addEventListener('click', () => setAboutOpen(false));

el.reportBugToggle.addEventListener('click', () => {
  const open = el.reportBugForm.hidden;
  el.reportBugForm.hidden = !open;
  el.reportBugToggle.setAttribute('aria-expanded', String(open));
  if (open) el.reportBugMessage.focus();
});

el.reportBugSubmit.addEventListener('click', async () => {
  const message = el.reportBugMessage.value.trim();
  if (!message) {
    el.reportBugStatus.textContent = 'Enter a description first.';
    return;
  }
  const type = document.querySelector('input[name="reportBugType"]:checked')?.value ?? 'bug';
  const token = getToken();
  if (!token || !CONFIG.WORKER_URL) {
    el.reportBugStatus.textContent = 'Couldn\'t submit — try reloading the page.';
    return;
  }

  el.reportBugSubmit.disabled = true;
  el.reportBugStatus.textContent = 'Submitting…';
  try {
    const res = await fetch(new URL('/api/report-bug', CONFIG.WORKER_URL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message, type }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      el.reportBugStatus.textContent = data.error ?? 'Something went wrong — try again in a moment.';
      return;
    }
    el.reportBugStatus.textContent = `Thanks — submitted as Ticket #${data.ticketId}.`;
    el.reportBugMessage.value = '';
  } catch {
    el.reportBugStatus.textContent = 'Couldn\'t reach the server — try again in a moment.';
  } finally {
    el.reportBugSubmit.disabled = false;
  }
});

el.learningPanelClose.addEventListener('click', () => {
  el.learningPanel.hidden = true;
  el.scrim.hidden = true;
});

el.trackerRefreshBtn?.addEventListener('click', async () => {
  el.trackerRefreshBtn.disabled = true;
  el.trackerRefreshBtn.style.opacity = '0.5';
  setTrackerLoading(true);
  try {
    await loadTrackerHistories();
  } finally {
    setTrackerLoading(false);
    el.trackerRefreshBtn.disabled = false;
    el.trackerRefreshBtn.style.opacity = '1';
  }
});

const learningToggle = document.getElementById('learningToggle');
if (learningToggle) {
  learningToggle.addEventListener('click', () => openLearningDashboard());
}

el.trackerEraToggle?.addEventListener('click', () => {
  state.trackerEra = state.trackerEra === 'archive' ? 'live' : 'archive';
  const archived = state.trackerEra === 'archive';
  el.trackerEraToggle.classList.toggle('is-active', archived);
  el.trackerEraToggle.setAttribute('aria-pressed', String(archived));
  el.trackerEraToggle.textContent = archived ? 'Back to the live record' : 'Archive — before Oct 20';
  if (el.trackerEraNote) el.trackerEraNote.hidden = !archived;
  renderTrackerSection();
  renderLadderDashboard(state.ladderHistory ?? null);
});

el.trackerTabs?.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-tracker]');
  if (!btn) return;
  // All three trackers' history is already fetched (loadTrackerHistories,
  // called once per dashboard open) — switching tabs re-renders from that
  // cache, no re-fetch needed.
  state.activeTracker = btn.dataset.tracker;
  renderTrackerSection();
});

el.trackerSportFilter?.addEventListener('change', () => {
  state.trackerSportFilter = el.trackerSportFilter.value;
  // A day selected under one sport filter almost never has data under
  // another — clearing avoids the detail panel silently showing a stale
  // day's picks the filter no longer agrees are there.
  state.trackerCalendarSelectedDate = null;
  renderTrackerSection();
});

el.trackerViewTabs?.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-tracker-view]');
  if (!btn) return;
  state.trackerView = btn.dataset.trackerView;
  renderTrackerSection();
});

el.trackerGraphBucketTabs?.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-graph-bucket]');
  if (!btn) return;
  state.trackerGraphBucket = btn.dataset.graphBucket;
  renderTrackerSection();
});

el.trackerCalPrev?.addEventListener('click', () => {
  const d = new Date(state.trackerCalendarMonth);
  state.trackerCalendarMonth = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime();
  renderTrackerSection();
});

el.trackerCalNext?.addEventListener('click', () => {
  const d = new Date(state.trackerCalendarMonth);
  state.trackerCalendarMonth = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
  renderTrackerSection();
});

el.trackerCalendarGrid?.addEventListener('click', (event) => {
  const cell = event.target.closest('[data-cal-date]');
  if (!cell) return;
  const clicked = cell.dataset.calDate;
  state.trackerCalendarSelectedDate = state.trackerCalendarSelectedDate === clicked ? null : clicked;
  renderTrackerSection();
});

el.scrim.addEventListener('click', () => {
  if (openAside) setAsideOpen(openAside.panel, openAside.toggle, false);
  el.statsPanel.hidden = true;
  el.scrim.hidden = true;
});

el.statsClose?.addEventListener('click', () => {
  el.statsPanel.hidden = true;
  el.scrim.hidden = true;
});

el.pixelSort.addEventListener('change', () => {
  state.pixelSort = el.pixelSort.value;
  saveJSON(PIXEL_SORT_KEY, state.pixelSort);
  if (state.lastPixelSlate) {
    renderSlate({ ...state.lastPixelSlate, picks: sortPicks(state.lastPixelSlate.picks, state.pixelSort) });
  }
});


document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (openAside) setAsideOpen(openAside.panel, openAside.toggle, false);
});


/**
 * Re-renders whatever's already on screen with fresh "Suggested stake"
 * text — cheap (no re-fetch, no re-rank, just reflects the current
 * state.bankroll into already-rendered cards) — needed because Pixel's
 * Picks generates once automatically rather than on a Generate click the
 * user would naturally press again after setting their bankroll.
 */
function refreshStakeDisplays() {
  if (state.lastPixelSlate) {
    renderSlate({ ...state.lastPixelSlate, picks: sortPicks(state.lastPixelSlate.picks, state.pixelSort) });
  }
}

el.bankrollAmount.addEventListener('change', () => {
  state.bankroll.amount = Math.max(0, Number(el.bankrollAmount.value) || 0);
  persistBankroll();
  renderBankrollPanel();
});

el.bankrollUnit.addEventListener('change', () => {
  state.bankroll.unit = Math.max(0, Number(el.bankrollUnit.value) || 0);
  persistBankroll();
  renderBankrollPanel();
});

el.bankrollSubmit.addEventListener('click', () => {
  // Read the fields directly rather than relying on their 'change' events
  // having already fired — a value typed and then Submit clicked without
  // ever blurring the field should still be picked up.
  state.bankroll.amount = Math.max(0, Number(el.bankrollAmount.value) || 0);
  state.bankroll.unit = Math.max(0, Number(el.bankrollUnit.value) || 0);
  state.bankroll.confirmed = true;
  // Setting a unit size is a clear signal the user thinks in units — show
  // every "Suggested stake" as a recommended unit count by default rather
  // than making them separately discover the Units toggle.
  if (state.bankroll.unit > 0) state.bankroll.displayMode = 'units';
  persistBankroll();
  renderBankrollPanel();
  refreshStakeDisplays();
});

el.bankrollShowDollars.addEventListener('click', () => {
  state.bankroll.displayMode = 'dollars';
  persistBankroll();
  renderBankrollPanel();
  refreshStakeDisplays();
});

el.bankrollShowUnits.addEventListener('click', () => {
  state.bankroll.displayMode = 'units';
  persistBankroll();
  renderBankrollPanel();
  refreshStakeDisplays();
});

/* ---------------------------------------------------------------- */
/* Play of the Day                                                   */
/* ---------------------------------------------------------------- */

const potdDateTimeFmt = new Intl.DateTimeFormat(undefined, {
  weekday: 'short', month: 'short', day: 'numeric',
  hour: 'numeric', minute: '2-digit',
});

/**
 * A PoTD-specific confidence bar rather than reusing renderConfidence — that
 * one's "Beats N% of the board" claim is relative to whatever pool a regular
 * Generate tap pulled, which has no meaning for a single daily editorial
 * pick with no board of its own to compare against.
 */
function renderPotdConfidence(score, stakeUnits = null) {
  const color = confidenceColor(score, RULES.MIN_SCORE);
  return `
    <div class="confidence" style="--conf:${color}">
      <div class="conf-track">
        <span class="conf-fill" style="width:${Math.round(score)}%"></span>
      </div>
      <div class="conf-label">
        <span>Confidence <span class="conf-score">${Math.round(score)}</span>/100</span>
      </div>
      ${unitsLineHtml(stakeUnits)}
    </div>`;
}

function renderPotdSection(section) {
  return `
    <div class="potd-section">
      <h3>${esc(section.title)}</h3>
      <ul>${section.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
    </div>`;
}

/**
 * The sharp-bettor-voiced write-up (worker/src/analysis.js's
 * getOrGenerateAnalysis, { isPotd: true }) — at least 5 reason bullets plus
 * flowing prose, on why this is today's single featured pick, not just the
 * price/market case the quantitative sections below already cover. Absent
 * entirely (not an empty section) whenever the feature isn't available (no
 * ANTHROPIC_API_KEY, a failed model call) — Play of the Day still has its
 * full quantitative write-up either way.
 */
function renderPotdSharpTake(writeup) {
  if (!writeup.analysis && !writeup.reasons?.length) return '';
  const reasonsHtml = writeup.reasons?.length
    ? `<ul class="quick-take-list">${writeup.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`
    : '';
  return `
    <div class="potd-section potd-sharp-take">
      <h3>Why This Is Today's Play <span class="stats-source">Sharp analysis</span></h3>
      ${reasonsHtml}
      ${writeup.analysis ? `<p class="analysis-text">${esc(writeup.analysis)}</p>` : ''}
    </div>`;
}

/** Genuine risk to the pick itself, from the same sharp write-up — see renderPotdSharpTake. Same absent-when-unavailable behavior. */
function renderPotdDevilsAdvocate(writeup) {
  if (!writeup.devilsAdvocate?.length) return '';
  return `
    <div class="potd-section devil-advocate">
      <h3>Devil's Advocate</h3>
      <ul class="quick-take-list">${writeup.devilsAdvocate.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </div>`;
}

/**
 * Every registered sportsbook's own price on this exact line — reuses
 * renderBooks/bookOffers (docs/app.js's own MMA/Full Slate pick cards
 * already render this identical table from the same candidate.quotes
 * shape) rather than a POTD-specific rebuild, so "where's the best price"
 * looks and behaves the same everywhere in the app.
 */
function renderPotdBooks(writeup) {
  if (!writeup.quotes?.length) return '';
  return `
    <div class="potd-section">
      <h3>Best Price Across Sportsbooks</h3>
      ${renderBooks(writeup)}
    </div>`;
}

/**
 * The single Play of the Day card, collapsed to its pick by default.
 *
 * Everything that makes the case — the book table, the sharp take, the
 * quantitative sections, the devil's advocate — sits behind "More info".
 * The full write-up is several screens tall on a phone, and the Prop Play of
 * the Day renders directly below this card on the same tab: expanded by
 * default, the day's second play was pushed so far down it read as missing.
 * Same collapse-by-default pattern (and the same aria-expanded/aria-controls
 * wiring) Pixel's Picks already uses for its own legs.
 */
/** The ET calendar date (YYYY-MM-DD) a moment falls on — the key every play is filed under. */
function etDateKey(ms = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}
const potdDayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' });

/** "Tuesday, Oct 20 · Today's Play of the Day" — every card is dated, so two plays up at once read as one per day. */
function potdDateLabel(dateKey) {
  if (!dateKey) return '';
  const today = etDateKey();
  const which = dateKey === today ? "Today's" : dateKey === etDateKey(Date.now() + 864e5) ? "Tomorrow's" : dateKey < today ? "Yesterday's" : '';
  return `<strong>${esc(potdDayFmt.format(new Date(`${dateKey}T12:00:00`)))}</strong> · ${which} Play of the Day`;
}

function renderPotdCard(writeup, generatedAt, stale, { date = null, tier = null } = {}) {
  const staleNote = stale
    ? `<p class="potd-stale">Today's pick hasn't posted yet. Showing yesterday's.</p>`
    : '';
  // A fallback tier (worker/src/potd.js's POTD_TIERS): the play posted on a
  // thin slate, flagged so the reader sizes it at the minimum.
  const tierNote = tier?.note ? `<p class="potd-tier">${esc(tier.note)}</p>` : '';
  const detailId = `potdDetail-${esc(date ?? 'x')}`;
  return `
    <article class="potd-card">
      ${date ? `<p class="potd-date">${potdDateLabel(date)}</p>` : ''}
      <div class="potd-head">
        <span class="chip"><strong>${esc(writeup.sportTitle)}</strong> · ${esc(writeup.marketLabel)}</span>
        <span class="price">${esc(writeup.price)}</span>
      </div>
      ${staleNote}${tierNote}
      ${Array.isArray(writeup.legs) && writeup.legs.length
        ? renderPotdTicketLegs(writeup)
        : `<h2 class="potd-headline">${esc(writeup.headline)}</h2>
      <p class="potd-matchup">
        ${esc(writeup.matchup)} · ${esc(potdDateTimeFmt.format(new Date(writeup.commenceMs)))}
        · best price at ${esc(writeup.book)}
      </p>`}
      ${renderPotdConfidence(writeup.score, writeup.stakeUnits)}
      <button type="button" class="potd-more-btn" aria-expanded="false" aria-controls="${detailId}">
        More info
      </button>
      <div class="potd-detail" id="${detailId}" hidden>
        ${renderPotdBooks(writeup)}
        ${renderPotdSharpTake(writeup)}
        ${writeup.sections.map(renderPotdSection).join('')}
        ${renderPotdDevilsAdvocate(writeup)}
        <p class="potd-meta">
          Best price at ${esc(writeup.book)} · posted ${esc(potdDateTimeFmt.format(new Date(generatedAt)))}
        </p>
      </div>
    </article>`;
}

/**
 * A ticket Play of the Day (docs/tickets.js): the combined price leads, then
 * each leg with its game, its own price and the measured reason it's there.
 */
function renderPotdTicketLegs(writeup) {
  const ticket = writeup.legs.length > 1;
  return `
      <h2 class="potd-headline">${esc(writeup.marketLabel ?? (ticket ? '2-leg ticket' : 'Straight play'))} · ${esc(writeup.price)}</h2>
      <ol class="potd-legs">
        ${writeup.legs.map((leg, i) => `<li class="potd-leg">
          <p class="chip">${ticket ? (i === 0 ? 'Anchor' : 'Partner') : 'The play'} · ${esc(leg.sportTitle)}</p>
          <p class="leg-selection">${esc(leg.selection)} <span class="book">${esc(leg.price)}</span></p>
          <p class="leg-matchup">${esc(leg.matchup)} · ${esc(potdDateTimeFmt.format(new Date(leg.commenceMs)))}${leg.book ? ` · ${esc(leg.book)}` : ''}</p>
          ${leg.note ? `<p class="potd-leg-note">${esc(leg.note)}</p>` : ''}
        </li>`).join('')}
      </ol>
      ${writeup.pairReason ? `<p class="pair-note">${esc(writeup.pairReason)}</p>` : ''}`;
}

/**
 * Expands/collapses a Play of the Day card's write-up. Delegated on the tab
 * body so it survives every re-render, same as the Board's own why/leg
 * toggles. The label flips with the state — a button that says "More info"
 * while the info is already showing is the kind of thing you only notice by
 * clicking it twice.
 */
function togglePotdDetail(event) {
  const button = event.target.closest('.potd-more-btn');
  if (!button) return;
  const detail = document.getElementById(button.getAttribute('aria-controls'));
  if (!detail) return;
  const open = button.getAttribute('aria-expanded') === 'true';
  button.setAttribute('aria-expanded', String(!open));
  button.textContent = open ? 'More info' : 'Hide info';
  detail.hidden = open;
}

/**
 * A lighter preview card for when today's Play of the Day hasn't locked
 * yet — the current pool leader (worker/src/potd.js's getPotdLeaning),
 * shown so a visitor can see which way the app is leaning at any time, not
 * just after it locks. No AI write-up, sections, or full book table: those
 * are real cost (a model call, ESPN/context fetches) worth spending once on
 * the actual final pick, not on a preview that might still change before
 * this game's own lock time arrives.
 */
function renderPotdLeanCard(lean) {
  return `
    <article class="potd-card potd-card-lean">
      <div class="potd-head">
        <span class="chip"><strong>${esc(lean.sportTitle ?? lean.sportKey)}</strong></span>
        <span class="price">${esc(formatAmerican(lean.american))}</span>
      </div>
      ${renderLeanBadge(true)}
      <h2 class="potd-headline">${esc(lean.selection)}</h2>
      <p class="potd-matchup">
        ${esc(lean.away)} @ ${esc(lean.home)} · ${esc(potdDateTimeFmt.format(new Date(lean.commenceMs)))}
      </p>
      ${renderPotdConfidence(lean.score)}
      <p class="potd-meta">
        Best price at ${esc(lean.book)} — the algorithm's current leader; not locked in until closer to game time.
      </p>
    </article>`;
}

/**
 * Pulses a top-tab (see .top-tab.has-new in styles.css) when the board it
 * links to has content the user hasn't looked at yet — a new day's Play of
 * the Day or Pixel's Picks, generated server-side, that they haven't opened
 * this tab to see. `currentValue` is whatever uniquely identifies "today's"
 * content (POTD's own `date`, or the first Pixel's Pick's `dateKey`); null
 * means there's nothing to flag. Cleared by markTabSeen() below, called from
 * setActiveTab the moment the user actually switches to that tab.
 */
function updateNewIndicator(tabEl, storageKey, currentValue) {
  if (!currentValue) {
    tabEl.classList.remove('has-new');
    return;
  }
  const seen = loadJSON(storageKey, null);
  tabEl.classList.toggle('has-new', seen !== currentValue);
}

function markTabSeen(storageKey, currentValue) {
  if (!currentValue) return;
  saveJSON(storageKey, currentValue);
}

let potdCurrentDate = null;

/**
 * The tab: today's play, and from 8pm ET tomorrow's beneath it (worker/
 * src/potd.js's runPotdDaily posts the next day's by 10pm). Each card is
 * dated, so two cards read as one play per day, never two for one day.
 */
function renderPotd(potd, leaning, hold = null, next = null) {
  // A stale fallback (yesterday's pick, shown because today's hasn't
  // posted yet — see worker/src/potd.js's getPotd) isn't new content, so it
  // never lights up the tab; only a genuine, freshly-posted day does.
  const today = potd && !potd.stale ? potd : null;
  potdCurrentDate = next?.date ?? today?.date ?? null;
  updateNewIndicator(el.tabPotd, 'pp_potd_seen_date', potdCurrentDate);

  const cards = [];
  // Live recommendations for the audit: today's and tomorrow's. A stale
  // pick (yesterday's) is deliberately NOT registered: it isn't a live
  // recommendation, and treating it as one would have Tail or Fade vouch
  // for a bet whose game has already been played.
  const posted = [];
  if (today) {
    posted.push(...postedPicksFromPotdWriteup(today.writeup, 'Play of the Day'));
    cards.push(renderPotdCard(today.writeup, today.generatedAt, false, { date: today.date, tier: today.tier }));
  } else if (hold) {
    // The draw ran today and found no gradeable game (worker/src/potd.js
    // writes the reason): that is the day's answer, and it beats showing
    // yesterday's already-played pick as though it were live.
    cards.push(`<p class="empty"><span class="potd-date">${potdDateLabel(hold.dateKey ?? etDateKey())}</span><br>
      <strong>No Play of the Day today.</strong> ${esc(hold.reason ?? 'No gradeable game on the slate.')}</p>`);
  } else if (potd) {
    cards.push(renderPotdCard(potd.writeup, potd.generatedAt, true, { date: potd.date }));
  } else if (leaning) {
    cards.push(renderPotdLeanCard(leaning));
  } else {
    cards.push(`<p class="empty">
      Today's Play of the Day posts as soon as the slate has a gradeable game; tomorrow's goes up by 10pm ET the night before.</p>`);
  }
  if (next) {
    posted.push(...postedPicksFromPotdWriteup(next.writeup, 'Play of the Day'));
    cards.push(renderPotdCard(next.writeup, next.generatedAt, false, { date: next.date, tier: next.tier }));
  }
  registerPostedPicks('potd', posted);
  el.potdBody.innerHTML = cards.join('');
}

let potdLoaded = false;
async function loadPotd({ force = false } = {}) {
  if (potdLoaded && !force) return;
  potdLoaded = true;

  if (!CONFIG.WORKER_URL) {
    el.potdBody.innerHTML = `<p class="empty">
      Play of the Day needs the odds worker. Set WORKER_URL in config.js.</p>`;
    return;
  }

  el.potdBody.innerHTML = `<p class="empty">Loading…</p>`;
  try {
    const res = await fetch(new URL('/potd', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    const data = await res.json();
    renderPotd(data.potd ?? null, data.leaning ?? null, data.hold ?? null, data.next ?? null);
  } catch {
    potdLoaded = false; // a network hiccup shouldn't permanently give up
    el.potdBody.innerHTML = `<p class="empty">Couldn't reach the odds feed.</p>`;
    return;
  }

  // The Prop Play of the Day rides on the same tab, below the main card —
  // additive: any failure here leaves the PoTD exactly as rendered above.
  //
  // While CONFIG.PROP_PLAY_IS_LADDER is on, this slot names the Ladder
  // Challenge rung instead of a prop ticket. Display only: the worker keeps
  // selecting, posting, tracking and grading a real prop play every day, so
  // its record stays continuous and flipping the flag back needs no deploy.
  // The rung is NOT re-registered with registerPostedPicks here — loadLadder
  // already registers this exact pick under its own surface, and posting it
  // twice would have Tail or Fade count one bet as two of ours.
  if (CONFIG.PROP_PLAY_IS_LADDER) {
    try {
      const card = renderLadderAsPropPlayCard(await fetchLadderData());
      if (card) el.potdBody.insertAdjacentHTML('beforeend', card);
    } catch { /* same as below: this slot is a bonus, never a blocker */ }
    return;
  }

  try {
    const res = await fetch(new URL('/prop-play', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    const { propPlay, hold } = await res.json();
    if (!propPlay && hold) {
      // Nothing cleared the Prop Play's gates: the slot stays empty rather
      // than announcing it — the Ladder rung below is the day's props play,
      // and a daily "no play" line above it was clutter, not information.
      registerPostedPicks('propplay', []);
    }
    if (propPlay) {
      // Registered leg by leg rather than as one combined ticket: someone
      // pasting "A'ja Wilson 24+ points" is asking about that leg, and the
      // audit should recognise it as ours even though we posted it inside a
      // parlay. Only a pending play counts — a settled one is history, not
      // a recommendation.
      registerPostedPicks('propplay', propPlay.status === 'pending'
        ? (propPlay.legs ?? []).map((leg) => ({
            surfaceLabel: 'Prop Play of the Day',
            selection: leg.label,
            marketKey: 'prop',
            american: leg.american ?? null,
            score: null,
            home: leg.home ?? null,
            away: leg.away ?? null,
          }))
        : []);
      el.potdBody.insertAdjacentHTML('beforeend', renderPropPlayCard(propPlay));
    }
  } catch { /* prop play is a bonus, never a blocker */ }
}

/* ------------------------------------------------------------------ */
/* Ladder Challenge                                                    */
/* ------------------------------------------------------------------ */

/** Whole dollars where the number is whole, cents only when the real
 * bankroll actually has them — a rung filled off -200 lands on $31.43, and
 * rounding that to $31 on screen would stop the displayed climb adding up. */
function ladderMoney(n) {
  const value = Number(n ?? 0);
  return Number.isInteger(value) ? `$${value}` : `$${value.toFixed(2)}`;
}

/**
 * The sharp write-up section, for the cards that render their analysis
 * inline rather than behind the stats drawer (the Ladder rung and Prop Play
 * of the Day, neither of which has a "More Stats" affordance of its own).
 *
 * Takes the raw JSON envelope the worker returns — {analysis, quickTake,
 * devilsAdvocate} — and returns '' for anything it can't render, so a board
 * whose write-up isn't available (no ANTHROPIC_API_KEY, a failed model call,
 * a play from before this existed) simply shows what it always showed rather
 * than an empty heading. Mirrors renderPotdSharpTake/renderPotdDevilsAdvocate,
 * which do the same job inside Play of the Day's own section layout.
 */
function renderInlineSharpTake(raw, { title = 'Why This Pick' } = {}) {
  if (!raw) return '';
  let parsed;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    // A bare non-JSON string is still prose worth showing.
    return typeof raw === 'string' && raw.trim()
      ? `<div class="inline-sharp-take"><h4>${esc(title)}</h4><p class="analysis-text">${esc(raw)}</p></div>`
      : '';
  }
  const reasons = Array.isArray(parsed.quickTake) ? parsed.quickTake : [];
  const risks = Array.isArray(parsed.devilsAdvocate) ? parsed.devilsAdvocate : [];
  if (!parsed.analysis && !reasons.length && !risks.length) return '';
  return `<div class="inline-sharp-take">
    <h4>${esc(title)} <span class="stats-source">Sharp analysis</span></h4>
    ${reasons.length ? `<ul class="quick-take-list">${reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
    ${parsed.analysis ? `<p class="analysis-text">${esc(parsed.analysis)}</p>` : ''}
    ${risks.length ? `<div class="inline-devil"><h5>Devil's Advocate</h5>
      <ul class="quick-take-list">${risks.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
  </div>`;
}

/**
 * The rung track: one pip per step of the ideal climb, each labelled with
 * what that rung bets. Steps already won are filled, the current one is
 * marked, and the rungs that bank profit carry a skim marker — the take-outs
 * are the part of the ladder that makes a run worth something even when it
 * eventually breaks, so they're on the map rather than buried in the copy.
 */
function renderLadderTrack(plan, state) {
  const done = state.wins ?? 0;
  return `<ol class="ladder-track">
    ${plan.rungs.map((rung) => {
      const status = rung.step <= done ? 'is-done' : rung.step === state.step ? 'is-current' : '';
      return `<li class="ladder-rung ${status}">
        <span class="ladder-rung-step">${rung.step}</span>
        <span class="ladder-rung-stake">${ladderMoney(rung.stake)}</span>
        ${rung.takeOut ? `<span class="ladder-rung-skim" title="Bank ${ladderMoney(rung.takeOut)} here">+${ladderMoney(rung.takeOut)}</span>` : ''}
      </li>`;
    }).join('')}
  </ol>`;
}

/** One leg of a parlay rung, with its own graded chip once the game is in. */
function renderLadderLeg(leg) {
  const chip = leg.status && leg.status !== 'pending'
    ? ` <span class="ladder-status is-${esc(leg.status)}">${leg.status === 'won' ? '✅' : leg.status === 'lost' ? '❌' : 'void'}</span>`
    : '';
  return `<li class="ladder-leg">
    <span class="ladder-leg-line"><strong>${esc(leg.selection)}</strong> ${esc(formatAmerican(leg.american))}${chip}</span>
    <span class="ladder-leg-sub">${leg.sportTitle ? `${esc(leg.sportTitle)} · ` : ''}${esc(leg.away)} @ ${esc(leg.home)} · ${esc(potdDateTimeFmt.format(new Date(leg.commenceMs)))} · ${esc(leg.book)}</span>
    ${propProfileHtml(leg)}
  </li>`;
}

/** The rung riding now (or the last one), what it risks, and what it returns. */
function renderLadderPlay(ladder) {
  const { play } = ladder;
  if (!play) {
    // Nothing riding and nothing posted yet: the worker records why (a
    // window not yet due, no NFL on the slate, or a window with no parlay
    // that clears the bar) — see worker/src/ladder.js's runLadderDaily.
    const status = ladder.todayStatus;
    const reason = status?.reason;
    return `<div class="ladder-play is-holding">
      <p class="ladder-play-title">${status?.waiting ? 'Waiting for the next rung' : 'Holding'}</p>
      <p class="ladder-play-note">
        ${reason ? esc(reason.charAt(0).toUpperCase() + reason.slice(1)) : 'No rung has posted yet today.'}
        The climb keeps its place — a rung is only played when the day offers one.
      </p>
    </div>`;
  }

  const { pick } = play;
  const settled = pick.status && pick.status !== 'pending';
  const statusChip = settled
    ? `<span class="ladder-status is-${esc(pick.status)}">${pick.status === 'won' ? '✅ Won' : pick.status === 'lost' ? '❌ Lost' : 'Void'}</span>`
    : '';
  const staleNote = play.stale
    ? `<p class="ladder-play-note">No rung is riding — this is the last one played.</p>`
    : '';
  const legs = Array.isArray(pick.legs) ? pick.legs : null;
  const windowLabel = play.slot?.label && play.slot.key !== 'PROPS' ? ` · ${esc(play.slot.label)}` : '';
  const body = legs
    ? `<ul class="ladder-legs">${legs.map(renderLadderLeg).join('')}</ul>`
    : `<p class="ladder-play-pick">${esc(pick.selection)}</p>
    <p class="ladder-play-sub">
      ${esc(pick.away)} @ ${esc(pick.home)} · ${esc(potdDateTimeFmt.format(new Date(pick.commenceMs)))}
      · ${esc(pick.book)}
    </p>`;
  const paid = play.paidDecimal && legs && pick.status === 'won' && Math.abs(play.paidDecimal - pick.decimal) > 1e-6
    ? `<p class="ladder-play-note">A pushed leg dropped out; the ticket paid ${esc(formatAmerican(Math.round(play.paidDecimal >= 2 ? (play.paidDecimal - 1) * 100 : -100 / (play.paidDecimal - 1))))}.</p>`
    : '';
  return `<div class="ladder-play">
    <div class="ladder-play-head">
      <span class="ladder-play-title">Rung ${play.step}${windowLabel} · ${legs ? `${legs.length}-leg ${legs.some((l) => l.kind === 'prop') ? 'props ' : ''}parlay ` : ''}${esc(formatAmerican(pick.american))}</span>
      ${statusChip}
    </div>
    ${staleNote}
    ${body}
    ${paid}
    <p class="ladder-play-stake">
      Risking <strong>${ladderMoney(play.stake)}</strong> to return
      <strong>${ladderMoney(play.toReturn)}</strong>
    </p>
    ${renderInlineSharpTake(play.analysis, { title: 'Why This Rung' })}
  </div>`;
}

/**
 * The Ladder Challenge section: where the current climb stands, the map of
 * the whole climb, and today's rung.
 */
function renderLadder(ladder) {
  if (!ladder) {
    el.ladderBody.innerHTML = '';
    return;
  }
  const { state, plan } = ladder;
  const progress = Math.min(100, Math.round((state.bankroll / ladder.target) * 100));

  el.ladderBody.innerHTML = `
    <section class="ladder-card">
      <div class="ladder-head">
        <h2 class="ladder-title">Ladder Challenge</h2>
        <span class="ladder-day">Rung ${state.step}</span>
      </div>
      <p class="ladder-intro">
        One rung a day: ${esc(String(ladder.legs?.min ?? 2))} to ${esc(String(ladder.legs?.max ?? 3))} low-level player props —
        lines at ${Math.round((ladder.comfortRatio ?? 0.6) * 100)}% of the player's season average or lower, cleared in
        ${Math.round((ladder.rates?.season ?? 0.85) * 100)}% of games this season — from NFL, NBA and NHL,
        priced ${esc(formatAmerican(ladder.band.min))} to ${esc(formatAmerican(ladder.band.max))} combined, one rung riding at a time.
        Every win rides straight into the next rung — ${ladderMoney(ladder.base)} to ${ladderMoney(ladder.target)}
        in ${plan.rungs.length} steps, banking ${ladderMoney(plan.banked)} along the way.
        One loss and the ladder starts over at ${ladderMoney(ladder.base)}, rung 1.
      </p>

      <div class="ladder-stats">
        <div class="ladder-stat">
          <span class="ladder-stat-label">Riding now</span>
          <span class="ladder-stat-value">${ladderMoney(state.bankroll)}</span>
        </div>
        <div class="ladder-stat">
          <span class="ladder-stat-label">Banked</span>
          <span class="ladder-stat-value is-banked">${ladderMoney(state.banked)}</span>
        </div>
        <div class="ladder-stat">
          <span class="ladder-stat-label">Target</span>
          <span class="ladder-stat-value">${ladderMoney(ladder.target)}</span>
        </div>
      </div>

      <div class="ladder-progress" role="img"
           aria-label="Climb ${progress}% of the way to ${ladderMoney(ladder.target)}">
        <div class="ladder-progress-fill" style="width: ${progress}%"></div>
      </div>

      ${renderLadderTrack(plan, state)}
      ${renderLadderPlay(ladder)}
    </section>`;
}

/**
 * One /ladder fetch shared by both readers of it — the Ladder section and,
 * while CONFIG.PROP_PLAY_IS_LADDER is on, the Prop Play slot above it. Both
 * render on the same tab in the same pass, so without this the tab would ask
 * the worker for the identical payload twice.
 */
let ladderPromise = null;
function fetchLadderData({ force = false } = {}) {
  if (!CONFIG.WORKER_URL) return Promise.resolve(null);
  if (force) ladderPromise = null;
  if (!ladderPromise) {
    ladderPromise = fetch(new URL('/ladder', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } })
      .then((res) => res.json())
      .then((d) => d?.ladder ?? null)
      .catch((e) => { ladderPromise = null; throw e; }); // a hiccup isn't permanent
  }
  return ladderPromise;
}

let ladderLoaded = false;
async function loadLadder({ force = false } = {}) {
  if (!el.ladderBody || (ladderLoaded && !force)) return;
  if (!CONFIG.WORKER_URL) return;
  ladderLoaded = true;
  try {
    const ladder = await fetchLadderData({ force });
    // Same two exclusions as the other surfaces: a stale rung is the last
    // one played rather than today's recommendation, and a settled pick is
    // history. Only a live, pending rung is something to vouch for.
    const pick = ladder?.play?.stale ? null : ladder?.play?.pick;
    const live = pick && (!pick.status || pick.status === 'pending');
    // A parlay rung registers leg by leg — someone pasting one of its legs
    // is asking about that leg — and a pre-redesign rung as itself.
    registerPostedPicks('ladder', !live ? [] : (Array.isArray(pick.legs) ? pick.legs : [pick]).map((leg) => ({
      surfaceLabel: "the Ladder Challenge rung riding now",
      selection: leg.selection,
      marketKey: leg.marketKey,
      american: leg.american ?? null,
      score: leg.score ?? null,
      home: leg.home ?? null,
      away: leg.away ?? null,
    })));
    renderLadder(ladder ?? null);
  } catch {
    ladderLoaded = false; // same as the other loaders: a hiccup isn't permanent
  }
}

/**
 * The Ladder rung shown in the Prop Play of the Day slot, while
 * CONFIG.PROP_PLAY_IS_LADDER is on — for picking purposes the day's prop
 * play IS the ladder rung.
 *
 * Deliberately says so on the card rather than quietly dressing a game
 * moneyline up as a prop ticket: the two are staked and graded completely
 * differently (the ladder rides its whole compounding bankroll, a prop play
 * risks a fixed unit band), and a reader who isn't told would reasonably
 * assume the usual prop-play sizing applies.
 *
 * Returns '' for a hold day, a stale rung (the last one played, not today's
 * call) or a settled one, matching the exclusions every other surface
 * applies to this same pick — a slot with nothing live to show renders
 * nothing rather than an empty card.
 */
function renderLadderAsPropPlayCard(ladder) {
  const play = ladder?.play;
  const pick = play?.pick;
  if (!pick || play.stale) return '';
  const settled = pick.status && pick.status !== 'pending';
  const statusChip = settled
    ? `<span class="prop-play-status is-${esc(pick.status)}">${pick.status === 'won' ? '✅ Won' : pick.status === 'lost' ? '❌ Lost' : 'Voided'}</span>`
    : '';
  return `<div class="prop-play-card">
    <div class="prop-play-header">
      <span class="prop-play-title">Prop Play of the Day</span>
      <span class="prop-play-kind">Ladder rung ${esc(String(play.step))} · ${esc(formatAmerican(pick.american))}</span>
      ${statusChip}
    </div>
    <p class="prop-play-note">Today's prop play is the Ladder Challenge rung.</p>
    ${(Array.isArray(pick.legs) ? pick.legs : [pick]).map((leg) => `<div class="prop-play-leg">
      <div class="prop-play-leg-line"><strong>${esc(leg.selection)}</strong>
        <span class="prop-play-price">${esc(formatAmerican(leg.american))}</span></div>
      <div class="prop-play-leg-sub">${esc(leg.away)} @ ${esc(leg.home)} · ${esc(leg.book)}</div>
    </div>`).join('')}
    <p class="prop-play-stake-note">
      Staked as a ladder rung, not a unit play: risking
      <strong>${ladderMoney(play.stake)}</strong> to return
      <strong>${ladderMoney(play.toReturn)}</strong>.
    </p>
    ${renderInlineSharpTake(play.analysis, { title: 'Why This Pick' })}
  </div>`;
}

/** The Prop Play of the Day card: safe-line legs, each with its measured
 * hit-rate case (the same numbers the worker's writeup quotes — see
 * worker/src/prop-play.js), and a Won/Lost/Void chip once graded. */
function renderPropPlayCard(record) {
  const statusChip = record.status !== 'pending'
    ? `<span class="prop-play-status is-${esc(record.status)}">${record.status === 'won' ? '✅ Won' : record.status === 'lost' ? '❌ Lost' : 'Voided'}</span>`
    : '';
  const legs = (record.legs ?? []).map((leg) => {
    const p = leg.profile ?? {};
    const chips = [
      Number.isFinite(p.season) ? `${Math.round(p.season * 100)}% season` : null,
      Number.isFinite(p.l10) ? `${Math.round(p.l10 * 100)}% L10` : null,
      p.streak >= 3 ? `${p.streak}-game streak` : null,
    ].filter(Boolean).map((c) => `<span class="prop-play-chip">${esc(c)}</span>`).join('');
    const outcome = leg.status && leg.status !== 'pending'
      ? ` <span class="prop-play-status is-${esc(leg.status)}">${leg.status === 'won' ? '✅' : leg.status === 'lost' ? '❌' : 'void'}${leg.actual != null ? ` (${esc(String(leg.actual))})` : ''}</span>`
      : '';
    return `<div class="prop-play-leg">
      <div class="prop-play-leg-line"><strong>${esc(leg.label)}</strong>
        <span class="prop-play-price">${esc(formatAmerican(leg.american))}</span>${outcome}</div>
      <div class="prop-play-leg-sub">${esc(leg.away)} @ ${esc(leg.home)} · ${esc(leg.book)}</div>
      <div class="prop-play-chips">${chips}</div>
    </div>`;
  }).join('');
  const paragraphs = String(record.writeup ?? '').split('\n\n')
    .map((p) => `<p>${esc(p)}</p>`).join('');
  return `<div class="prop-play-card">
    <div class="prop-play-header">
      <span class="prop-play-title">Prop Play of the Day</span>
      <span class="prop-play-kind">${record.kind === 'parlay' ? '2-leg parlay' : 'Straight'} · ${esc(formatAmerican(record.combinedAmerican))}</span>
      ${statusChip}
    </div>
    ${unitsLineHtml(record.units)}
    ${legs}
    <div class="prop-play-writeup">${paragraphs}</div>
    ${renderInlineSharpTake(record.analysis, { title: 'Why This Ticket' })}
  </div>`;
}

/**
 * The loader, everywhere something is being read (2026-11-25: "use this for my loading symbol on all loading symbol
 * locations"; later that day, of the film it first was: "the loading animation shows the whole area outline ... more
 * of an orb ... a seamless loop"). An orb of light laps an infinity in the logo's colours, drawn on a clear canvas by
 * docs/loader-fx.js, so the page shows through around it and one lap runs into the next with no seam. Under the
 * canvas sits the plain drawn emblem (the track, a pixel lapping it, dust behind): it is there before the script
 * has run, and it is what a reduced-motion user sees, still.
 * `size`: 'full' fills a tab that has nothing to show yet, 'line' sits in a status line beside its words.
 */
let loaderSeq = 0;
function loaderHtml(text, { size = 'line' } = {}) {
  const id = `ppInf${++loaderSeq}`;
  const DUR = 1.9;
  const lap = (lag) => `<animateMotion dur="${DUR}s" begin="${(-(DUR - lag)).toFixed(3)}s" repeatCount="indefinite" calcMode="linear"><mpath href="#${id}t"/></animateMotion>`;
  // The dust: each speck a little later round the track, smaller and fainter, and knocked a pixel or two off the line.
  const dust = [[0.05, 4.4, 0.85, 0, 0], [0.1, 3.8, 0.7, 1.6, -1.2], [0.15, 3.4, 0.58, -1.4, 1.6], [0.21, 3, 0.46, 2, 1.2], [0.27, 2.6, 0.36, -2.2, -1.6], [0.34, 2.2, 0.27, 1.2, 2.4], [0.42, 1.9, 0.19, -1.8, 0.6], [0.51, 1.6, 0.12, 2.4, -2]];
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The canvas the animation is drawn on; docs/loader-fx.js finds it once it is on the page.
  const fx = still ? '' : '<canvas class="pp-loader-fx"></canvas>';
  globalThis.ppLoaderFx?.start();
  return `<span class="pp-loader is-${size === 'full' ? 'full' : 'line'}">
    <span class="pp-loader-art" aria-hidden="true">
      <svg viewBox="0 3.5 120 60" focusable="false">
        <defs><linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff2bd6"/><stop offset="0.5" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22e3ff"/></linearGradient></defs>
        <path id="${id}t" class="pp-inf-track" stroke="url(#${id}g)" d="M60 32 C46 8 12 8 12 32 C12 56 46 56 60 32 C74 8 108 8 108 32 C108 56 74 56 60 32 Z"/>
        ${dust.map(([lag, sz, alpha, dx, dy]) => `<rect class="pp-inf-dust" x="${(-sz / 2 + dx).toFixed(1)}" y="${(-sz / 2 + dy).toFixed(1)}" width="${sz}" height="${sz}" opacity="${alpha}">${lap(lag)}</rect>`).join('')}
        <rect class="pp-inf-pixel" x="-3.5" y="-3.5" width="7" height="7" rx="1">${lap(0)}</rect>
      </svg>${fx}
    </span>
    <span class="pp-loader-text">${esc(text)}</span>
  </span>`;
}
/** The loader in a status line; plain text again once the status is set. */
const loadingHtml = (text) => loaderHtml(text);
const showLoading = (node, text) => { if (node) node.innerHTML = loadingHtml(text); };

function setActiveTab(tab) {
  const views = { slate: el.slateView, board: el.boardView, potd: el.potdView, trends: el.trendsView, trendPicks: el.trendPicksView, players: el.playersView, parlay: el.parlayView, ufc: el.ufcView, live: el.liveView, tennis: el.tennisView, slipCheck: el.slipCheckView, results: el.resultsView };
  const tabs = { slate: el.tabSlate, board: el.tabBoard, potd: el.tabPotd, trends: el.tabTrends, trendPicks: el.tabTrendPicks, players: el.tabPlayers, parlay: el.tabParlay, ufc: el.tabUfc, live: el.tabLive, tennis: el.tabTennis, slipCheck: el.tabSlipCheck, results: el.tabResults };

  for (const [name, view] of Object.entries(views)) {
    const active = name === tab;
    view.hidden = !active;
    tabs[name].classList.toggle('is-active', active);
    tabs[name].setAttribute('aria-selected', String(active));
  }

  // The day toggle applies to Full Slate only — Play of the Day and
  // Pixel's Picks are both fixed daily sets locked server-side, with no
  // Today/Tomorrow of their own to choose.
  el.dayFilterBar.hidden = tab === 'potd' || tab === 'board' || tab === 'trends' || tab === 'trendPicks' || tab === 'players' || tab === 'parlay' || tab === 'ufc' || tab === 'live' || tab === 'tennis' || tab === 'slipCheck' || tab === 'results';
  // The highlight paints on this frame; the board's render (hundreds of
  // cards on Trends) runs on the next, so a tap answers at once.
  requestAnimationFrame(() => loadTabContent(tab));
}

function loadTabContent(tab) {
  if (tab === 'trendPicks') loadTrendPicks();

  // Viewing a tab is what "seen" means — clear its pulse the moment the
  // user actually switches to it, using whatever date/dateKey that board's
  // own loader last recorded (both load eagerly at boot, so this is already
  // populated well before a click is possible in the common case). Only the
  // tab actually being switched to clears — switching to Full Slate, say,
  // must never silently mark Play of the Day as "seen" without it.
  if (tab === 'potd') {
    markTabSeen('pp_potd_seen_date', potdCurrentDate);
    el.tabPotd.classList.remove('has-new');
  }
  if (tab === 'board') {
    markTabSeen('pp_picks_seen_date', pixelPicksRecords[0]?.dateKey ?? null);
    el.tabBoard.classList.remove('has-new');
  }

  if (tab === 'potd') { loadPotd(); loadLadder(); }
  if (tab === 'trends') loadTrends();
  if (tab === 'players') loadPlayers();
  if (tab === 'parlay') loadParlay();
  if (tab === 'ufc') { if (ufcState.event) renderUfc(); else loadUfc(); }
  if (tab === 'live') loadLive({ force: true, announce: true });
  if (tab === 'tennis') loadTennis({ force: true });
  if (tab === 'slipCheck') loadSlipQuota();
  if (tab === 'results') loadResults();
  if (tab === 'trendPicks' && !ufcState.picks) loadUfcPicks();
  if (tab === 'trendPicks' && !tennisState.data) loadTennis();
  // Re-render from whatever's already loaded rather than re-fetching —
  // everything loads once at boot (refreshAllLeagues), so switching tabs is
  // never itself a billed call.
  if (tab === 'slate') {
    renderSlateLeagueOptions();
    if (state.candidates.length) renderFullSlate();
  }
}

el.tabSlate.addEventListener('click', () => setActiveTab('slate'));
el.tabBoard.addEventListener('click', () => setActiveTab('board'));
el.tabPotd.addEventListener('click', () => setActiveTab('potd'));
el.tabTrends?.addEventListener('click', () => setActiveTab('trends'));
el.tabTrendPicks?.addEventListener('click', () => setActiveTab('trendPicks'));
el.tabPlayers?.addEventListener('click', () => setActiveTab('players'));
el.tabParlay?.addEventListener('click', () => setActiveTab('parlay'));
el.tabUfc?.addEventListener('click', () => setActiveTab('ufc'));
el.tabLive?.addEventListener('click', () => setActiveTab('live'));
el.tabTennis?.addEventListener('click', () => setActiveTab('tennis'));
el.tabSlipCheck?.addEventListener('click', () => setActiveTab('slipCheck'));
el.tabResults?.addEventListener('click', () => setActiveTab('results'));
document.getElementById('trendPicksResults')?.addEventListener('click', () => setActiveTab('results'));

/* ---------------------------------------------------------------- */
/* Tracking Dashboard                                                */
/* ---------------------------------------------------------------- */

/**
 * Both of these are handed values straight off a stored pick's result, and a
 * settled pick CAN carry a missing or non-numeric one: a grader that returned
 * no payout writes a record whose `payout` key JSON.stringify drops entirely,
 * and whose roiPercent (NaN) serialises to null. That shipped, and rendered
 * as a literal "$NaN" on a real winning pick.
 *
 * The stored records get repaired server-side (worker/src/repair-payouts.js),
 * but the display must never be the thing that surfaces arithmetic that went
 * wrong upstream. An em-dash reads as "not available", which is the truth;
 * "$NaN" reads as the app being broken, and is impossible for a user to act
 * on. Guarding here rather than at each call site because every caller of
 * these two has the same problem.
 */
function formatSignedMoney(amount) {
  if (!Number.isFinite(amount)) return '—';
  const sign = amount > 0 ? '+' : amount < 0 ? '−' : '';
  return `${sign}$${Math.abs(amount).toFixed(2)}`;
}

function formatSignedPct(pct) {
  if (!Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : '';
  return `${sign}${Math.abs(pct).toFixed(1)}%`;
}

/** Every pick the worker's own 2am batch has ever tracked, across every day still in KV (up to 90). */
async function fetchTop5History() {
  if (!CONFIG.WORKER_URL) return [];
  try {
    const url = new URL('/top5-history', CONFIG.WORKER_URL);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const data = await res.json();
    return data.picks ?? [];
  } catch {
    return [];
  }
}

/** CLV%, positive means the price beat the close. */
function top5ClvPct(pick) {
  if (!pick.clv) return null;
  return (impliedProb(pick.clv.closeAmerican) - impliedProb(pick.clv.openAmerican)) * 100;
}

/**
 * A pick actually cleared the sharp standard, vs. a guaranteeCount()
 * fallback padding out a thin day's board (see docs/engine.js's topPicks()
 * and worker/src/tracking.js's runTop5Batch). Flagged picks are tracked
 * (win/loss still recorded) but must never count toward the performance
 * metrics — undefined counts as true (Play of the Day has no padding
 * concept at all, so its records simply never carry this field).
 */
function meetsTrackingStandard(pick) {
  return pick.meetsStandard !== false;
}

/** Groups server-tracked picks by their own stored dateKey (not a pickId prefix — these ids are raw candidate ids, not date-prefixed like the client's). Every pick counts toward its day's own record/ROI/net, flagged or not — flagged ones still show the "⚠ flagged" badge in the row for transparency, they just aren't excluded from the math (see renderTrackerSection's own comment on why). */
function groupTop5ByDay(picks) {
  const byDay = new Map();
  for (const p of picks) {
    if (!byDay.has(p.dateKey)) byDay.set(p.dateKey, []);
    byDay.get(p.dateKey).push(p);
  }
  return [...byDay.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, dayPicks]) => ({
      date,
      picks: dayPicks,
      ...summarizePicks(dayPicks),
    }));
}

/** Sets a metric card's text and colors it via the same .positive/.negative
 * convention renderTop5DayBlock's own day-roi/day-net already use — null
 * (nothing graded yet) stays the neutral em-dash with no color. */
function setTrendMetric(node, value, formatFn) {
  node.textContent = value != null ? formatFn(value) : '—';
  node.classList.toggle('positive', value != null && value > 0);
  node.classList.toggle('negative', value != null && value < 0);
}

function renderTop5DayBlock(day, open = false) {
  const dateLabel = new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric',
  });
  // Voids are surfaced on the day line too, not just per-row: a day with
  // retracted picks otherwise shows a W-L that silently covers fewer picks
  // than the day actually holds, which looks like picks went missing.
  const record = `${day.wins}-${day.losses}`
    + (day.voided ? ` · ${day.voided} void` : '')
    + (day.pending ? ` · ${day.pending} pending` : '');
  const trendClass = day.net > 0 ? 'positive' : day.net < 0 ? 'negative' : '';

  const rows = day.picks.map((p) => {
    // A void is settled, not still-to-come — it used to fall through to
    // PENDING here, which read as "we're still waiting on this" for a pick
    // that had already been pushed, walked over, or (see worker/src/
    // retraction.js) pulled by hand. RETRACTED is called out separately
    // from an ordinary void because only a retraction is a human decision
    // the user is owed an explanation for; the reason rides along as the
    // row's tooltip.
    const retracted = Boolean(p.retracted);
    const statusClass = p.status === 'won' ? 'status-won'
      : p.status === 'lost' ? 'status-lost'
      : p.status === 'void' ? 'status-void'
      : 'status-pending';
    const statusLabel = p.status === 'won' ? 'WIN'
      : p.status === 'lost' ? 'LOSS'
      : p.status === 'void' ? (retracted ? 'RETRACTED' : 'VOID')
      : 'PENDING';
    const voidTitle = p.status === 'void'
      ? ` title="${esc(`Void — stake returned, counts as neither a win nor a loss${p.result?.voidReason ? `: ${p.result.voidReason}` : ''}`)}"`
      : '';
    const payoutLabel = p.result ? formatSignedMoney(p.result.payout) : '—';
    const flagged = !meetsTrackingStandard(p);
    return `
      <div class="day-pick-row ${statusClass}"${voidTitle}>
        <span class="pick-matchup">${esc(p.away)} @ ${esc(p.home)}${flagged ? ' <span class="pick-flag-inline" title="Outside standard criteria: a thin-day fallback pick, still counted in every total">⚠ flagged</span>' : ''}</span>
        <span class="pick-side">${esc(p.selection)}</span>
        <span class="pick-status">${statusLabel}</span>
        <span class="pick-payout">${esc(payoutLabel)}</span>
      </div>`;
  }).join('');

  return `
    <details class="day-block" ${open ? 'open' : ''}>
      <summary>
        <span class="day-date">${esc(dateLabel)}</span>
        <span class="day-record">${esc(record)}</span>
        <span class="day-roi ${trendClass}">${day.graded ? esc(formatSignedPct(day.roi)) : '—'}</span>
        <span class="day-net ${trendClass}">${day.graded ? esc(formatSignedMoney(day.net)) : '—'}</span>
      </summary>
      <div class="day-picks">${rows}</div>
    </details>`;
}

/** Every Play of the Day pick the worker has ever tracked (see worker/src/potd.js's getPotdHistory), up to 90 days. */
/** Prop Play of the Day history — one record per PLAY (a 2-leg parlay is
 * one 5U bet: any missed leg loses the whole play). Same record shape as
 * the other trackers, so every renderer works unchanged. */
async function fetchPropPlayHistory() {
  if (!CONFIG.WORKER_URL) return [];
  try {
    const url = new URL('/prop-play-history', CONFIG.WORKER_URL);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const data = await res.json();
    return data.picks ?? [];
  } catch {
    return [];
  }
}

async function fetchPotdHistory() {
  if (!CONFIG.WORKER_URL) return [];
  try {
    const url = new URL('/potd-history', CONFIG.WORKER_URL);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const data = await res.json();
    return data.picks ?? [];
  } catch {
    return [];
  }
}

/** Every Full Slate pick the worker has ever tracked (see worker/src/full-slate-tracking.js's getAllFullSlateTracked) — one pick per game, every sport, no filtering — up to 90 days. */
async function fetchFullSlateHistory() {
  if (!CONFIG.WORKER_URL) return [];
  try {
    const url = new URL('/full-slate-history', CONFIG.WORKER_URL);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const data = await res.json();
    return data.picks ?? [];
  } catch {
    return [];
  }
}

const TRACKER_EMPTY_MESSAGES = {
  top5: "Nothing tracked in this record yet. Pixel's Picks post daily at 2am ET.",
  potd: 'Nothing tracked in this record yet. The Play of the Day posts daily at 2am ET.',
  propplay: 'Nothing tracked in this record yet. The Prop Play posts daily at 2am ET.',
  // Full Slate locks each game as its own pick window opens (see
  // worker/src/tracking.js's PICK_LEAD_HOURS), rather than in one 2am batch
  // like the curated boards — so "nothing yet" here means no game has
  // reached its lock time today, not that a daily draw is still pending.
  fullslate: 'Nothing tracked in this record yet. Full Slate locks each game a few hours before it starts.',
};
const TRACKER_EMPTY_ARCHIVE = 'Nothing in the archive for this tracker — it started after the Oct 20, 2026 reset.';

/**
 * Fetches all four server-side trackers' full history once — Full Slate
 * (worker/src/full-slate-tracking.js, one pick per game, every sport, no
 * filtering), Pixel's Picks (worker/src/tracking.js, 5 locked picks/day),
 * and Play of the Day (worker/src/potd.js, 1 pick/day). All three return the
 * exact same record shape (dateKey/away/home/selection/status/result/
 * suggested_stake/clv/meetsStandard), so the same groupTop5ByDay/
 * renderTop5DayBlock/summarizePicks/top5ClvPct helpers work unchanged
 * against any of them. Returns the Top5 array specifically, since
 * Calibration & Audit stays Pixel's-Picks-scoped regardless of which
 * tracker tab is active (see renderTrackerSection's own comment).
 */
/**
 * Swaps the dashboard for the loading state, and back.
 *
 * Swap rather than overlay: the metric cards render "0" and "—" before any
 * data arrives, which is exactly what a real account with no picks yet looks
 * like. A spinner floating over that still leaves the panel reading as
 * empty-but-loaded — reported from the live app as "it just sits there and
 * loads but there is no indicator it's loading."
 *
 * Never leaves the panel stuck on the loader: every caller wraps its fetch
 * in try/finally, so a failed request lands the user on the dashboard's own
 * empty/error states instead of an animation that never ends.
 */
function setTrackerLoading(isLoading) {
  if (el.trackerLoading) el.trackerLoading.hidden = !isLoading;
  if (el.learningContent) el.learningContent.hidden = isLoading;
}

async function loadTrackerHistories() {
  const [top5, potd, propplay, fullslate, ladder] = await Promise.all([
    fetchTop5History(), fetchPotdHistory(), fetchPropPlayHistory(),
    fetchFullSlateHistory(), fetchLadderHistory(),
  ]);
  state.trackerPicks = { top5, potd, propplay, fullslate };
  state.ladderHistory = ladder;
  renderTrackerSection();
  renderLadderDashboard(ladder);
  return top5;
}

async function fetchLadderHistory() {
  if (!CONFIG.WORKER_URL) return null;
  try {
    const res = await fetch(new URL('/ladder-history', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * One finished climb, start to finish: where it began, how far up it got,
 * and what ended it. The rung pips are the same map the Play of the Day
 * tab's ladder draws, filled to however far this run actually climbed —
 * "made it to 6 of 8 before it broke" is the fact worth seeing at a glance,
 * and a number alone doesn't carry it.
 */
function renderLadderRun(run, plan) {
  const busted = run.status === 'busted';
  const climbed = run.wins ?? 0;
  const pips = plan.rungs.map((rung) => {
    const filled = rung.step <= climbed;
    const broke = busted && rung.step === climbed + 1;
    return `<span class="ladder-pip ${filled ? 'is-filled' : ''} ${broke ? 'is-broke' : ''}"></span>`;
  }).join('');

  const dates = [run.startedAt, run.endedAt]
    .filter(Boolean)
    .map((ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));

  return `<div class="ladder-run ${busted ? 'is-busted' : 'is-complete'}">
    <div class="ladder-run-head">
      <span class="ladder-run-verdict">
        ${busted ? '💥 Broke at rung ' + (climbed + 1) : '🏁 Completed the climb'}
      </span>
      <span class="ladder-run-dates">${esc(dates.join(' → '))}</span>
    </div>
    <div class="ladder-run-pips" role="img" aria-label="Climbed ${climbed} of ${plan.rungs.length} rungs">${pips}</div>
    <div class="ladder-run-figures">
      <span><span class="ladder-run-label">Climbed</span> ${climbed}/${plan.rungs.length}</span>
      <span><span class="ladder-run-label">Banked</span> <strong class="is-banked">${ladderMoney(run.banked ?? 0)}</strong></span>
      <span><span class="ladder-run-label">Ended with</span> <strong>${ladderMoney(run.totalValue ?? 0)}</strong></span>
    </div>
    ${busted && run.lostAt ? `<p class="ladder-run-note">
      Lost ${ladderMoney(run.lostAt.stake)} on ${esc(run.lostAt.selection ?? 'the next rung')}.
    </p>` : ''}
  </div>`;
}

/**
 * The dashboard's ladder panel: the climb currently in progress, then every
 * finished one, newest first.
 */
function renderLadderDashboard(data) {
  if (!el.ladderTracker) return;
  if (!data || !data.state) {
    el.ladderTracker.innerHTML = `<p class="empty">
      No ladder data yet — the first climb starts with the next qualifying play.</p>`;
    return;
  }
  const { state: current, plan } = data;
  // The dashboard's Archive toggle splits the ladder the same way it splits
  // the pick trackers: finished climbs that ended before the reset instant
  // belong to the archive; the climb in progress always belongs to the live
  // record (a run is one indivisible unit — it can't be split across eras).
  const archived = state.trackerEra === 'archive';
  const runs = (data.runs ?? []).filter((r) =>
    archived ? (r.endedAt ?? 0) < TRACKING_EPOCH_MS : (r.endedAt ?? 0) >= TRACKING_EPOCH_MS);
  const showCurrent = !archived;
  const settledRungs = (data.plays ?? []).filter((p) => p.pick?.status && p.pick.status !== 'pending')
    .filter((p) => inTrackingEra(p, state.trackerEra));
  const bankedAllTime = runs.reduce((sum, r) => sum + (r.banked ?? 0), 0)
    + (showCurrent ? (current.banked ?? 0) : 0);
  const bestClimb = Math.max(0, ...runs.map((r) => r.wins ?? 0), showCurrent ? (current.wins ?? 0) : 0);
  // The one number the whole challenge rolls up to: what every climb in
  // this record has produced, minus the fresh base each climb started
  // with. A finished run's totalValue is banked + whatever it ended
  // holding (0 for a bust); the live climb counts what it's riding plus
  // what it's banked, since that money exists even mid-climb.
  const base = plan?.base ?? 20;
  const netBalance = Math.round((
    runs.reduce((sum, r) => sum + ((r.totalValue ?? 0) - base), 0)
    + (showCurrent ? (current.bankroll ?? 0) + (current.banked ?? 0) - base : 0)
  ) * 100) / 100;

  el.ladderTracker.innerHTML = `
    <div class="ladder-net-row">
      <span class="ladder-net-label">Overall net balance${archived ? ' (archive)' : ''}</span>
      <strong class="ladder-net-value ${netBalance > 0 ? 'positive' : netBalance < 0 ? 'negative' : ''}">
        ${netBalance >= 0 ? '+' : '−'}${ladderMoney(Math.abs(netBalance))}
      </strong>
      <span class="ladder-net-hint">every climb's outcome, minus the ${ladderMoney(base)} each one started with</span>
    </div>
    ${showCurrent ? `
    <div class="ladder-tracker-current">
      <div class="ladder-run-head">
        <span class="ladder-run-verdict is-live">Climbing now · Day ${current.step}</span>
        <span class="ladder-run-dates">
          started ${esc(new Date(current.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}
        </span>
      </div>
      <div class="ladder-run-pips" role="img" aria-label="Climbed ${current.wins ?? 0} of ${plan.rungs.length} rungs">
        ${plan.rungs.map((r) => `<span class="ladder-pip ${r.step <= (current.wins ?? 0) ? 'is-filled' : ''} ${r.step === current.step ? 'is-current' : ''}"></span>`).join('')}
      </div>
      <div class="ladder-run-figures">
        <span><span class="ladder-run-label">Riding</span> <strong>${ladderMoney(current.bankroll)}</strong></span>
        <span><span class="ladder-run-label">Banked</span> <strong class="is-banked">${ladderMoney(current.banked ?? 0)}</strong></span>
        <span><span class="ladder-run-label">Rungs won</span> ${current.wins ?? 0}/${plan.rungs.length}</span>
      </div>
    </div>` : ''}

    <div class="learning-grid ladder-tracker-grid">
      <div class="metric-card">
        <div class="metric-label">Climbs Finished</div>
        <div class="metric-value">${runs.length}</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Best Climb</div>
        <div class="metric-value">${bestClimb}/${plan.rungs.length}</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Banked All Time</div>
        <div class="metric-value">${ladderMoney(Math.round(bankedAllTime * 100) / 100)}</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Rungs Settled</div>
        <div class="metric-value">${settledRungs.length}</div>
      </div>
    </div>

    ${runs.length
      ? `<div class="ladder-runs">${runs.map((run) => renderLadderRun(run, plan)).join('')}</div>`
      : `<p class="empty">${archived
        ? 'No climbs finished before the Oct 20, 2026 reset.'
        : 'No finished climbs in this record yet — the one above is the first.'}</p>`}`;
}

/**
 * Populates the sport filter <select> from whichever sports the active
 * tracker's own picks actually cover — never a fixed list, so a tracker with
 * no NHL picks yet simply doesn't offer an NHL option to filter into an
 * empty view. Grouped by sportGroupLabel() rather than raw sportKey so every
 * ATP/WTA tournament week collapses into one "ATP"/"WTA" option instead of a
 * new option per tournament. Falls back to "All Sports" if the previously-
 * selected filter's sport isn't present in this tracker's picks at all
 * (e.g. switching from Full Slate, which has NHL, to Play of the Day, which
 * that day didn't).
 */
function renderTrackerSportFilterOptions(allPicks) {
  const labels = [...new Set(allPicks.map((p) => sportGroupLabel(p.sportKey)))].sort((a, b) => a.localeCompare(b));

  if (state.trackerSportFilter !== 'all' && !labels.includes(state.trackerSportFilter)) {
    state.trackerSportFilter = 'all';
  }

  el.trackerSportFilter.innerHTML = [
    '<option value="all">All Sports</option>',
    ...labels.map((label) => `<option value="${esc(label)}">${esc(label)}</option>`),
  ].join('');
  el.trackerSportFilter.value = state.trackerSportFilter;
  // The options above are rebuilt from whatever sports today's data
  // actually contains, so the themed button standing in for this select
  // has to re-read them — setting .value directly fires no 'change'.
  enhancedSportFilter?.refresh();
}

/** `sportFilter` is a sportGroupLabel() string ("MLB", "ATP") or "all" — see renderTrackerSportFilterOptions. */
function filterPicksBySport(picks, sportFilter) {
  if (sportFilter === 'all') return picks;
  return picks.filter((p) => sportGroupLabel(p.sportKey) === sportFilter);
}

/** Shows whichever of List/Calendar/Graph is active, hides the other two — and reflects it on the tab buttons themselves. */
function renderTrackerViewTabs() {
  el.trackerViewTabs?.querySelectorAll('[data-tracker-view]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.trackerView === state.trackerView);
  });
  el.top5DailyHistory.hidden = state.trackerView !== 'list';
  el.trackerCalendarView.hidden = state.trackerView !== 'calendar';
  el.trackerGraphView.hidden = state.trackerView !== 'graph';
}

/**
 * Month-grid calendar — one cell per calendar day, colored green (net
 * profit that day), red (net loss), or neutral (nothing graded yet / no
 * picks at all that day). Clicking a day with data toggles an expanded
 * detail panel below the grid showing that day's actual picks, reusing
 * renderTop5DayBlock (pre-opened, since the click itself is the "expand"
 * action — a second collapsed <details> the user has to click again would
 * be redundant).
 */
function renderTrackerCalendar(days) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const monthStart = new Date(state.trackerCalendarMonth);
  const year = monthStart.getFullYear();
  const month = monthStart.getMonth();
  // Local date, not ET — this is purely a "which cell gets a highlight
  // ring" visual, not a data-correctness boundary the way a pick's own
  // dateKey (always ET) has to be.
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  el.trackerCalMonthLabel.textContent = monthStart.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  el.trackerCalendarWeekdays.innerHTML = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
    .map((d) => `<span>${d}</span>`).join('');

  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);

  el.trackerCalendarGrid.innerHTML = cells.map((day) => {
    if (day == null) return '<div class="calendar-cell is-empty"></div>';
    const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const entry = byDate.get(dateKey);
    const trendCls = !entry || !entry.graded ? 'is-neutral' : entry.net > 0 ? 'is-positive' : entry.net < 0 ? 'is-negative' : 'is-neutral';
    const todayCls = dateKey === todayKey ? ' is-today' : '';
    const selectedCls = state.trackerCalendarSelectedDate === dateKey ? ' is-selected' : '';
    const summary = !entry
      ? ''
      : entry.graded
        ? esc(formatSignedMoney(entry.net))
        : `${entry.pending} pend.`;
    return `
      <button type="button" class="calendar-cell ${trendCls}${todayCls}${selectedCls}" data-cal-date="${dateKey}" ${entry ? '' : 'disabled'}>
        <span class="calendar-daynum">${day}</span>
        ${summary ? `<span class="calendar-value">${summary}</span>` : ''}
      </button>`;
  }).join('');

  const selectedEntry = state.trackerCalendarSelectedDate ? byDate.get(state.trackerCalendarSelectedDate) : null;
  el.trackerCalendarDayDetail.innerHTML = selectedEntry ? renderTop5DayBlock(selectedEntry, true) : '';
}

/** YYYY-MM-DD -> the Monday of that ISO week, also YYYY-MM-DD — the bucket key renderTrackerGraph groups a "week" view by. */
function isoWeekStart(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  const isoDay = (d.getDay() + 6) % 7; // 0=Monday..6=Sunday
  d.setDate(d.getDate() - isoDay);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Collapses day-level entries into day/week/month buckets, summing net $ and graded count per bucket — chronological (oldest first), the order a graph reads left-to-right. */
function bucketTrackerDays(days, bucket) {
  const chronological = [...days].sort((a, b) => a.date.localeCompare(b.date));
  if (bucket === 'day') {
    return chronological.map((d) => ({ label: d.date, net: d.net, graded: d.graded }));
  }
  const keyFor = bucket === 'week' ? isoWeekStart : (dateStr) => dateStr.slice(0, 7);
  const byBucket = new Map();
  for (const d of chronological) {
    const key = keyFor(d.date);
    if (!byBucket.has(key)) byBucket.set(key, { label: key, net: 0, graded: 0 });
    const b = byBucket.get(key);
    b.net += d.net;
    b.graded += d.graded;
  }
  return [...byBucket.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** A bucket's label (a date or year-month string) formatted for the graph's x-axis. */
function formatGraphLabel(label, bucket) {
  if (bucket === 'month') {
    const [y, m] = label.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
  }
  return new Date(`${label}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * A hand-rolled SVG line chart of cumulative net $ over time — no charting
 * library, same "plain div/SVG math" approach the rest of this app already
 * uses for bars (statBar, compareRow) rather than pulling in a dependency
 * for something this size. Each point's dot is colored by that bucket's OWN
 * net (green/red), while the line itself is colored by where the running
 * total ends up — the two read together as "which single day/week/month
 * moved it" (the dots) vs. "how's the whole thing trending" (the line).
 * Buckets with nothing graded yet are excluded entirely — a pending day
 * plotted at $0 would misread as a wash instead of "no data yet."
 */
function renderTrackerGraph(days) {
  el.trackerGraphBucketTabs?.querySelectorAll('[data-graph-bucket]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.graphBucket === state.trackerGraphBucket);
  });

  const buckets = bucketTrackerDays(days.filter((d) => d.graded > 0), state.trackerGraphBucket);
  if (!buckets.length) {
    el.trackerGraphSvgWrap.innerHTML = '<p class="empty">Nothing graded yet — check back once today’s picks settle.</p>';
    return;
  }

  let running = 0;
  const series = buckets.map((b) => {
    running += b.net;
    return { ...b, cumulative: running };
  });

  const W = 920;
  const H = 300;
  const PAD_L = 60;
  const PAD_R = 20;
  const PAD_T = 20;
  const PAD_B = 40;
  const values = series.map((p) => p.cumulative);
  const minV = Math.min(0, ...values);
  const maxV = Math.max(0, ...values);
  const range = maxV - minV || 1;

  const xAt = (i) => PAD_L + (series.length === 1 ? (W - PAD_L - PAD_R) / 2 : (i / (series.length - 1)) * (W - PAD_L - PAD_R));
  const yAt = (v) => PAD_T + (1 - (v - minV) / range) * (H - PAD_T - PAD_B);

  const points = series.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.cumulative).toFixed(1)}`).join(' ');
  const lineColor = series[series.length - 1].cumulative >= 0 ? '#4ade80' : '#ef4444';
  const dotRadius = 4;
  const dots = series.map((p, i) => {
    const x = xAt(i).toFixed(1);
    const y = yAt(p.cumulative).toFixed(1);
    const dotColor = p.net >= 0 ? '#4ade80' : '#ef4444';
    return `<circle cx="${x}" cy="${y}" r="${dotRadius}" fill="${dotColor}" /><text x="${x}" y="${(y - 12).toFixed(1)}" font-size="9" fill="var(--muted)" text-anchor="middle" opacity="0.8">${esc(formatSignedMoney(p.cumulative))}</text>`;
  }).join('');

  const labelEvery = Math.max(1, Math.ceil(series.length / 12));
  const xLabels = series.map((p, i) => (i % labelEvery === 0 || i === series.length - 1)
    ? `<text x="${xAt(i).toFixed(1)}" y="${H - 10}" font-size="9" fill="var(--muted)" text-anchor="middle">${esc(formatGraphLabel(p.label, state.trackerGraphBucket))}</text>`
    : '').join('');

  const smartTick = (min, max, targetCount = 5) => {
    if (min === max) return [0];
    const range = max - min;
    const magnitude = Math.pow(10, Math.floor(Math.log10(range)));
    const scaled = range / magnitude;
    let step = magnitude;
    if (scaled < 1.5) step = magnitude * 0.5;
    else if (scaled < 3) step = magnitude;
    else if (scaled < 7) step = magnitude * 2;
    else step = magnitude * 5;
    const ticks = [];
    const start = Math.ceil(min / step) * step;
    for (let t = start; t <= max; t += step) ticks.push(t);
    if (!ticks.includes(0)) ticks.push(0);
    return [...new Set(ticks)].sort((a, b) => a - b);
  };

  const yTicks = smartTick(minV, maxV);
  const yGrid = yTicks.map((v) => `<line x1="${PAD_L}" y1="${yAt(v).toFixed(1)}" x2="${W - PAD_R}" y2="${yAt(v).toFixed(1)}" stroke="var(--line)" stroke-width="${v === 0 ? '1.5' : '0.5'}" ${v !== 0 ? 'stroke-dasharray="2,2"' : ''} />`).join('');
  const yLabels = yTicks.map((v) => `<text x="${PAD_L - 10}" y="${(yAt(v) + 3).toFixed(1)}" font-size="9" fill="var(--muted)" text-anchor="end">${esc(formatSignedMoney(v))}</text>`).join('');

  el.trackerGraphSvgWrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" class="tracker-graph-svg" preserveAspectRatio="xMidYMid meet">
      ${yGrid}
      <polyline points="${points}" fill="none" stroke="${lineColor}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      ${dots}
      ${xLabels}
      ${yLabels}
    </svg>`;
}

/**
 * Renders whichever of the four trackers state.activeTracker names into
 * the dashboard's one shared set of metric cards + history container —
 * parallel DOM sections per tracker were considered and rejected in favor
 * of this, which is why adding Full Slate back as its own tab needed no
 * change here: every number below is computed from whichever tracker's
 * picks the active tab names.
 *
 * Every pick counts toward its tracker's own totals, flagged or not — this
 * used to exclude Pixel's Picks' flagged (guaranteeCount() fallback)
 * picks, but that's a deliberate reversal: all 5 daily picks are tracked
 * "regardless of criteria." Full Slate and Play of the Day never flag
 * picks in the first place (no padding concept for either), so this only
 * actually changes Pixel's Picks' own numbers.
 *
 * Calibration & Audit (renderCalibrationReport) and Algorithm Health both
 * stay scoped to Pixel's Picks specifically, regardless of which tab is
 * active — both are about auditing/tuning Pixel's Picks' own selection
 * criteria, which Full Slate deliberately has none of and Play of the Day
 * has its own separate (untuned) −200/+150 band.
 */
function renderTrackerSection() {
  // The era split (see TRACKING_EPOCH) comes first: every number and every
  // day block below describes only the record being viewed — live by
  // default, the pre-reset archive behind the toggle.
  const allPicks = (state.trackerPicks[state.activeTracker] ?? [])
    .filter((p) => inTrackingEra(p, state.trackerEra));
  renderTrackerSportFilterOptions(allPicks);
  const picks = filterPicksBySport(allPicks, state.trackerSportFilter);

  const overall = summarizePicks(picks);
  const winRate = overall.graded ? (overall.wins / overall.graded) * 100 : 0;
  const clvValues = picks.map(top5ClvPct).filter((v) => v != null);
  const avgClv = clvValues.length ? clvValues.reduce((a, b) => a + b, 0) / clvValues.length : null;

  el.top5TotalPicks.textContent = overall.total;
  el.top5GradedPicks.textContent = overall.graded;
  el.top5WinRate.textContent = overall.graded ? winRate.toFixed(1) + '%' : '—';
  setTrendMetric(el.top5Roi, overall.graded ? overall.roi : null, formatSignedPct);
  setTrendMetric(el.top5NetProfit, overall.graded ? overall.net : null, formatSignedMoney);
  setTrendMetric(el.top5AvgClv, avgClv, formatSignedPct);

  const days = groupTop5ByDay(picks);

  el.trackerTabs?.querySelectorAll('[data-tracker]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.tracker === state.activeTracker);
  });

  renderTrackerViewTabs();
  if (state.trackerView === 'list') {
    el.top5DailyHistory.innerHTML = days.length
      ? days.map((d) => renderTop5DayBlock(d)).join('')
      : `<p class="empty">${esc(state.trackerEra === 'archive' ? TRACKER_EMPTY_ARCHIVE : TRACKER_EMPTY_MESSAGES[state.activeTracker])}</p>`;
  } else if (state.trackerView === 'calendar') {
    renderTrackerCalendar(days);
  } else if (state.trackerView === 'graph') {
    renderTrackerGraph(days);
  }
}

/**
 * Reporting only, per the brief this was scoped to — never adjusts any
 * threshold or weight itself. Computes a real Brier score (using each
 * pick's stored consensusProb, the model's own probability estimate, not
 * the 0-100 composite score) against actual outcome frequency, average CLV
 * segmented by sport (a sport consistently losing the close is flagged),
 * and win rate segmented by confidence tier and market type.
 */
function renderCalibrationReport(picks) {
  // Flagged (non-standard) picks were never real sharp locks — mixing them
  // in would skew the read on how well confidence/CLV track reality for
  // the picks that actually clear the standard.
  const graded = picks.filter(meetsTrackingStandard).filter((p) => p.status === 'won' || p.status === 'lost');
  if (graded.length < 5) {
    el.calibrationReport.innerHTML = `<div class="rec-item">Not enough graded picks yet (${graded.length}) for a meaningful read. Check back after a couple of weeks of tracking.</div>`;
    return;
  }

  const items = [];

  // Brier score: mean squared error between the model's own consensusProb
  // and the actual 0/1 outcome. 0 is perfect, 0.25 is what always-guess-50%
  // scores, higher is worse. Only picks with a stored consensusProb count —
  // older records predating that field are skipped rather than guessed.
  const withProb = graded.filter((p) => typeof p.consensusProb === 'number');
  if (withProb.length) {
    const brier = withProb.reduce((sum, p) => {
      const outcome = p.status === 'won' ? 1 : 0;
      return sum + (p.consensusProb - outcome) ** 2;
    }, 0) / withProb.length;
    const avgPredicted = withProb.reduce((s, p) => s + p.consensusProb, 0) / withProb.length * 100;
    const actualWinRate = (withProb.filter((p) => p.status === 'won').length / withProb.length) * 100;
    const gap = actualWinRate - avgPredicted;
    const severity = Math.abs(gap) > 10 ? 'high' : Math.abs(gap) > 5 ? '' : 'low';
    items.push(`<div class="rec-item ${severity}">Brier score ${brier.toFixed(3)} across ${withProb.length} graded picks. The model's own average predicted win probability is ${avgPredicted.toFixed(1)}%; actual win rate is ${actualWinRate.toFixed(1)}%, a ${Math.abs(gap).toFixed(1)}pp gap${gap < -5 ? ' (overconfident: real results are coming in below what the model expected)' : gap > 5 ? ' (underconfident: real results are beating what the model expected)' : ' (reasonably well calibrated)'}.</div>`);
  }

  // CLV by sport — a sport consistently losing the close is worth flagging.
  const bySport = new Map();
  for (const p of graded) {
    const label = sportGroupLabel(p.sportKey);
    const clv = top5ClvPct(p);
    if (clv == null) continue;
    if (!bySport.has(label)) bySport.set(label, []);
    bySport.get(label).push(clv);
  }
  for (const [label, values] of bySport) {
    if (values.length < 3) continue;
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    if (avg < -1) {
      items.push(`<div class="rec-item high">${esc(label)} is losing the closing line on average (${formatSignedPct(avg)} CLV across ${values.length} picks). The price we're taking is consistently worse than where the market settles, which is a red flag independent of win rate.</div>`);
    } else if (avg > 1) {
      items.push(`<div class="rec-item low">${esc(label)} is consistently beating the closing line (${formatSignedPct(avg)} CLV across ${values.length} picks), a real, structural edge in this market.</div>`);
    }
  }

  // Win rate by confidence tier.
  const tiers = [
    { label: 'Very High (80+)', test: (s) => s >= 80 },
    { label: 'High (70-79)', test: (s) => s >= 70 && s < 80 },
    { label: 'Medium (60-69)', test: (s) => s >= 60 && s < 70 },
    { label: 'Low (50-59)', test: (s) => s >= 50 && s < 60 },
  ];
  const tierRows = tiers.map(({ label, test }) => {
    const bucket = graded.filter((p) => test(p.score));
    if (!bucket.length) return null;
    const wins = bucket.filter((p) => p.status === 'won').length;
    const rate = (wins / bucket.length) * 100;
    return `<div class="learning-table-row"><div class="label">${esc(label)}</div><div class="stat">${bucket.length}</div><div class="stat win-rate">${rate.toFixed(1)}%</div></div>`;
  }).filter(Boolean);

  el.calibrationReport.innerHTML = [
    items.length ? items.join('') : `<div class="rec-item">Nothing flagged yet. CLV and calibration look reasonable across every segment with enough sample size.</div>`,
    tierRows.length ? `<div class="learning-table" style="margin-top:12px">${tierRows.join('')}</div>` : '',
  ].join('');
}

const ALGO_HEALTH_MARKET_LABELS = { h2h: 'Moneyline', spreads: 'Spread', totals: 'Total', alternate_spreads: 'Alt Spread' };

/** "sportKey|marketKey" (worker/src/algo-health.js's segment key, sport half already
 * normalized, one virtual ATP/WTA segment regardless of which tournament) into a
 * readable label, e.g. "MMA: Moneyline". */
function algoSegmentLabel(key) {
  const [sportKey, marketKey] = String(key ?? '').split('|');
  const sportLabel = sportKey === 'tennis_atp' ? 'ATP' : sportKey === 'tennis_wta' ? 'WTA' : sportGroupLabel(sportKey ?? '');
  return `${sportLabel}: ${ALGO_HEALTH_MARKET_LABELS[marketKey] ?? marketKey}`;
}

const ODDS_BAND_LABELS = {
  heavyfav: 'Heavy favorites (−180 and shorter)',
  fav: 'Favorites (−179 to −120)',
  close: 'Near-pickem (−119 to +119)',
  dog: 'Underdogs (+120 and longer)',
};

/** "seg:sport|market" or "odds:band" (worker/src/daily-learning.js's feature keys) into a readable label. */
function learnFeatureLabel(key) {
  const k = String(key ?? '');
  if (k.startsWith('odds:')) return ODDS_BAND_LABELS[k.slice(5)] ?? k;
  if (k.startsWith('seg:')) return algoSegmentLabel(k.slice(4));
  return k;
}

/**
 * Full-transparency banner at the top of the Tracking Dashboard: users see
 * at a glance whenever the algorithm has been adjusted, without digging
 * into the Daily Learning section. Two states:
 *  - "adjusted this morning" (strong) when today's review entry carries
 *    actual changes (changeCount > 0 — see worker/src/daily-learning.js's
 *    log entry comment on why weightCount alone can't answer this);
 *  - "N active adjustments" (subtle) when adjustments are in effect but
 *    today's review changed nothing.
 * Hidden entirely when the algorithm is running unadjusted. Clicking
 * scrolls to the Daily Learning section, where every adjustment is shown
 * with the evidence behind it.
 */
function renderAlgoChangeBanner(data) {
  const banner = document.getElementById('algoChangeBanner');
  if (!banner) return;

  const latest = data?.log?.[0] ?? null;
  const activeCount = Object.keys(data?.profile?.weights ?? {}).length;
  const todayKey = etDateString(Date.now());
  const changedToday = latest?.dateKey === todayKey && (latest.changeCount ?? 0) > 0;

  if (changedToday) {
    const n = latest.changeCount;
    banner.className = 'algo-change-banner is-today';
    banner.innerHTML = `<span class="algo-change-dot"></span><strong>Algorithm adjusted this morning</strong> — ${n} change${n === 1 ? '' : 's'} from the daily self-review. Tap for what changed and why.`;
    banner.hidden = false;
  } else if (activeCount > 0) {
    banner.className = 'algo-change-banner';
    banner.innerHTML = `<span class="algo-change-dot"></span>${activeCount} algorithm adjustment${activeCount === 1 ? '' : 's'} currently active — tap for details and evidence.`;
    banner.hidden = false;
  } else {
    banner.hidden = true;
    return;
  }

  banner.onclick = () => {
    el.dailyLearnWeights?.closest('.learning-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
}

/** Current daily-learning weight profile + report log (see worker/src/daily-learning.js). */
async function fetchDailyLearning() {
  if (!CONFIG.WORKER_URL) return null;
  try {
    const res = await fetch(new URL('/learning', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Renders the Daily Learning section: the active reliability weights (what
 * today's selection is being adjusted by, with the evidence behind each),
 * and the day-by-day report log — the plain-English account of what the
 * review saw each morning and what it changed.
 */
async function renderDailyLearningSection() {
  const data = await fetchDailyLearning();
  if (!data) {
    el.dailyLearnWeights.innerHTML = `<p class="empty">Couldn't load daily learning data.</p>`;
    el.dailyLearnLog.innerHTML = '';
    if (el.dailyLearnSummary) el.dailyLearnSummary.textContent = 'Daily learning — data unavailable';
    renderAlgoChangeBanner(null);
    return;
  }
  renderAlgoChangeBanner(data);

  const weights = data.profile?.weights ?? {};
  const evidence = data.profile?.evidence ?? {};
  const entries = Object.entries(weights).sort(([, a], [, b]) => a - b);

  el.dailyLearnWeights.innerHTML = entries.length
    ? entries.map(([key, w]) => {
        const stats = evidence[key];
        const why = stats
          ? ` — ${stats.wins}/${stats.n} vs ${stats.expectedWins.toFixed(1)} expected${typeof stats.avgClvPts === 'number' ? `, CLV ${stats.avgClvPts >= 0 ? '+' : ''}${stats.avgClvPts.toFixed(2)}pts` : ''}`
          : '';
        return `<div class="rec-item ${w < 1 ? 'high' : 'low'}"><strong>x${w.toFixed(3)}</strong> ${esc(learnFeatureLabel(key))}${esc(why)}</div>`;
      }).join('')
    : `<div class="rec-item low">No active adjustments — either every segment is performing within its expected range, or there isn't enough graded evidence yet (15 graded picks per segment before anything moves).</div>`;

  const allEntries = data.log ?? [];
  if (!allEntries.length) {
    el.dailyLearnLog.innerHTML = `<div class="rec-item">No reviews yet — the first one runs at the next 2am ET batch and reports here every morning after.</div>`;
    setDailyLearnSummary(entries.length, []);
    return;
  }

  const now = Date.now();
  const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
  const ARCHIVE_THRESHOLD = 8 * WEEK_MS; // archive entries older than 8 weeks

  const getWeekKey = (dateStr) => {
    const d = new Date(`${dateStr}T00:00:00`);
    const isoDay = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - isoDay);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const parseDate = (dateStr) => new Date(`${dateStr}T00:00:00`).getTime();
  const recentCutoff = now - (4 * WEEK_MS);
  const archiveCutoff = now - ARCHIVE_THRESHOLD;

  const recent = [];
  const archived = [];

  for (const e of allEntries) {
    const entryTime = parseDate(e.dateKey);
    if (entryTime >= recentCutoff) {
      recent.push(e);
    } else if (entryTime >= archiveCutoff) {
      archived.push(e);
    }
  }

  const weeksByKey = new Map();
  for (const e of archived) {
    const weekKey = getWeekKey(e.dateKey);
    if (!weeksByKey.has(weekKey)) weeksByKey.set(weekKey, []);
    weeksByKey.get(weekKey).push(e);
  }

  const recentHtml = recent.map((e) => `
    <div class="rec-item">
      <strong>${esc(e.dateKey)}</strong>
      ${(e.report ?? []).map((line) => `<div>${esc(line)}</div>`).join('')}
    </div>`).join('');

  const archivedHtml = Array.from(weeksByKey.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([weekKey, entries]) => {
      const startDate = weekKey;
      const endDate = new Date(parseDate(weekKey) + 6 * 24 * 60 * 60 * 1000);
      const endStr = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}`;
      const adjustments = new Map();
      const avgStats = {};

      for (const e of entries) {
        (e.report ?? []).forEach((line) => {
          const match = line.match(/^([a-z_]+\s+\w+\s+\w+): x([\d.]+) → x([\d.]+)/);
          if (match) {
            const [, key, from, to] = match;
            if (!adjustments.has(key)) adjustments.set(key, { from: parseFloat(from), to: parseFloat(to), count: 0 });
            adjustments.get(key).count += 1;
          }
          const statsMatch = line.match(/(\d+)\/(\d+) vs ([\d.]+) expected/);
          if (statsMatch) {
            const [, wins, n, expected] = statsMatch;
            if (!avgStats[key]) avgStats[key] = { wins: 0, n: 0, expected: 0 };
            avgStats[key].wins += parseInt(wins);
            avgStats[key].n += parseInt(n);
            avgStats[key].expected += parseFloat(expected);
          }
        });
      }

      const summary = adjustments.size > 0
        ? `${adjustments.size} adjustment${adjustments.size !== 1 ? 's' : ''}`
        : `${entries.length} day${entries.length !== 1 ? 's' : ''} reviewed`;

      return `<div class="rec-item is-archived" style="opacity:0.85">
        <strong>${esc(startDate)} to ${esc(endStr)}</strong> — ${esc(summary)}
      </div>`;
    }).join('');

  el.dailyLearnLog.innerHTML = `
    ${recentHtml}
    ${archived.length > 0
      ? `<div class="log-archived"><p class="log-archived-head">Archived weeks (${Math.ceil(archived.length / 7)})</p>${archivedHtml}</div>`
      : ''}`;

  // Label the disclosure both halves sit inside (see app.html) with the span
  // the log actually covers, so what's behind it is legible while it's shut.
  setDailyLearnSummary(entries.length, [...recent, ...archived]);
}

/**
 * The Daily Learning disclosure's summary line: how many adjustments are
 * live right now, and which days the report log below them covers.
 *
 * Written here rather than in the markup because the range is whatever the
 * feed turned out to hold — a fresh install has one day, a long-running one
 * has the full retention window.
 */
function setDailyLearnSummary(weightCount, entries) {
  if (!el.dailyLearnSummary) return;

  const dates = entries.map((e) => e.dateKey).filter(Boolean).sort();
  const range = dates.length && dates[0] !== dates[dates.length - 1]
    ? `${dates[0]} – ${dates[dates.length - 1]}`
    : (dates[0] ?? '');

  const adjustments = weightCount === 0
    ? 'No active adjustments'
    : `${weightCount} active adjustment${weightCount === 1 ? '' : 's'}`;

  el.dailyLearnSummary.innerHTML = `Daily learning — ${esc(adjustments)}${
    range ? `, reviews covering <strong>${esc(range)}</strong>` : ''
  }${dates.length ? `<span class="log-day-count">${dates.length} day${dates.length === 1 ? '' : 's'}</span>` : ''}`;
}

/** Current state of the weekly algorithm health review (see worker/src/algo-health.js). */
async function fetchAlgoHealth() {
  if (!CONFIG.WORKER_URL) return null;
  try {
    const url = new URL('/algo-health', CONFIG.WORKER_URL);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const ALGO_HEALTH_PARAM_LABELS = {
  MIN_EV_PCT: { label: 'EV floor', fmt: (v) => `${(v * 100).toFixed(2)}%` },
  MIN_KELLY_FRACTION: { label: 'Kelly floor', fmt: (v) => `${(v * 100).toFixed(2)}%` },
  MIN_SCORE: { label: 'Score floor', fmt: (v) => v.toFixed(0) },
};

const ALGO_HEALTH_ACTION_LABELS = {
  pause: { label: 'Paused', cls: 'high' },
  resume: { label: 'Resumed', cls: 'low' },
  tighten: { label: 'Tightened', cls: '' },
  proposal: { label: 'Proposal', cls: '' },
  reset: { label: 'Reset', cls: '' },
  reviewed: { label: 'Reviewed', cls: '' },
};

/**
 * Plain-English record/ROI line for a segmentStats() object, or '' when the
 * entry carries none (the two manual actions — a human resuming a segment
 * early, or resetting tuning — have no sample behind them to report).
 */
function algoHealthStatsLine(stats) {
  if (!stats || !Number.isFinite(stats.n) || stats.n <= 0) return '';
  const roi = `${stats.roi >= 0 ? '+' : ''}${stats.roi.toFixed(1)}%`;
  return `${stats.wins}-${stats.losses} (${stats.n} picks), ${roi} ROI`;
}

/**
 * Short, human headline for one health-log entry — what changed, not why.
 * The "why" is the bullets from algoHealthBullets() below it.
 */
function algoHealthHeadline(e) {
  const seg = e.segment ? algoSegmentLabel(e.segment) : null;
  if (e.action === 'tighten') {
    const meta = ALGO_HEALTH_PARAM_LABELS[e.param];
    const fmt = meta?.fmt ?? ((v) => v);
    return `${meta?.label ?? e.param} raised: ${fmt(e.before)} → ${fmt(e.after)}`;
  }
  if (e.action === 'reset') return 'Settings reset to defaults';
  if (e.action === 'proposal') return `${seg} flagged for review`;
  if (e.action === 'pause') return `${seg} paused`;
  if (e.action === 'resume') return `${seg} resumed`;
  return seg ? `${seg}: ${e.action}` : e.action;
}

/**
 * The z-scores and ROI that actually drive every decision here stay exactly
 * as computed (worker/src/algo-health.js) — this only translates them into
 * short, jargon-free bullets for the dashboard. Nothing here is a second
 * source of truth: it reads the same `stats`/`before`/`after` fields the raw
 * `reason` string was built from, just phrased for someone who isn't going
 * to parse "z=-2.65, ROI=-12.3%" at a glance.
 */
function algoHealthBullets(e) {
  const statsLine = algoHealthStatsLine(e.stats);

  if (e.action === 'pause') {
    return [
      statsLine
        ? `Its last ${statsLine} — worse than the fair-odds math expected.`
        : 'Underperforming its own fair-odds expectation.',
      'No new picks from this segment until it recovers.',
    ];
  }
  if (e.action === 'resume') {
    return statsLine
      ? [`Its last ${statsLine} — back within the normal range.`, 'New picks from this segment are active again.']
      : ['Manually resumed by a human before the automatic recovery bar was met.'];
  }
  if (e.action === 'proposal') {
    return [
      statsLine
        ? `Its last ${statsLine} — underperforming, but not badly enough to pause automatically.`
        : 'Underperforming, but not badly enough to pause automatically.',
      'Worth a manual look — is this the right market for this segment?',
    ];
  }
  if (e.action === 'tighten') {
    return [
      statsLine
        ? `Across all active picks, the last ${statsLine} — below what the math expected overall.`
        : 'Overall picks underperformed their fair-odds expectation.',
      'The app now needs a bigger edge before it will take a bet.',
    ];
  }
  if (e.action === 'reset') {
    return ['A human manually reset every auto-tuned threshold back to its shipped default.'];
  }
  return [e.reason ?? ''];
}

/**
 * Renders the Algorithm Health panel: current tuned config vs. shipped
 * defaults (with a "tightened" indicator when they differ), the paused-
 * segment list with a manual "Resume now" per segment, and a scrollable log
 * of past actions/proposals — everything the weekly review
 * (worker/src/algo-health.js's runAlgoHealthReview) has done or flagged.
 * Unlike Calibration & Audit above, this section documents automatic
 * behavior, so it says so plainly rather than implying it's just reporting.
 */
async function renderAlgoHealthSection() {
  const data = await fetchAlgoHealth();
  if (!data) {
    el.algoHealthConfig.innerHTML = `<p class="empty">Couldn't load algorithm health data.</p>`;
    el.algoHealthPaused.innerHTML = '';
    el.algoHealthLog.innerHTML = '';
    return;
  }

  const { config, defaults, bounds, paused, log } = data;

  el.algoHealthConfig.innerHTML = Object.entries(ALGO_HEALTH_PARAM_LABELS)
    .map(([param, { label, fmt }]) => {
      const current = config[param];
      const isTightened = current !== defaults[param];
      return `
        <div class="learning-table-row">
          <div class="label">${esc(label)}${isTightened ? ' <span class="stat-pill is-warn">tightened</span>' : ''}</div>
          <div class="stat">${esc(fmt(current))}</div>
          <div class="stat" style="opacity:.6">default ${esc(fmt(defaults[param]))} · max ${esc(fmt(bounds[param].max))}</div>
        </div>`;
    })
    .join('');

  el.algoHealthPaused.innerHTML = paused.length
    ? paused.map((p) => `
      <div class="rec-item high">
        <strong>${esc(algoSegmentLabel(p.key))}</strong> paused since ${esc(new Date(p.pausedAt).toLocaleDateString())} — ${esc(p.reason ?? '')}
      </div>`).join('')
    : `<div class="rec-item low">No segments currently paused.</div>`;

  const logEntries = (log ?? []).filter((e) => e.action !== 'reviewed').slice(0, 30);
  el.algoHealthLog.innerHTML = logEntries.length
    ? logEntries.map((e) => {
        const meta = ALGO_HEALTH_ACTION_LABELS[e.action] ?? { label: e.action, cls: '' };
        const bullets = algoHealthBullets(e).filter(Boolean);
        return `<div class="rec-item ${meta.cls}">
          <div class="algo-health-entry-head"><strong>${esc(algoHealthHeadline(e))}</strong><span class="algo-health-week">${esc(e.week)}</span></div>
          <ul class="algo-health-entry-bullets">${bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
        </div>`;
      }).join('')
    : `<div class="rec-item">No actions or proposals yet. The first weekly review runs the next Monday 7am ET after enough graded history accumulates.</div>`;
}


/**
 * Everything the Tracking Dashboard shows: the three server-tracked
 * trackers (Full Slate / Pixel's Picks / Play of the Day), Calibration &
 * Audit, and Algorithm Health. There used to also be a first, client-side
 * IndexedDB-backed "Overall Performance" section here (Calendar, a Week/
 * Month/Year graph, Confidence/Sport breakdowns) that mirrored a subset of
 * Pixel's Picks into local storage with its own $20/$1000-bankroll
 * accounting, a second, independent set of numbers for the same concept,
 * built before Pixel's Picks moved fully server-side. It was removed: it
 * disagreed with the server-tracked numbers below (it excluded flagged
 * picks; the server tracker counts them, per the sharp-standard rule) and
 * its data reset on every cleared browser/new device while the server
 * data didn't. The server-tracked section is now the single source of
 * truth for pick performance.
 */
async function renderLearningDashboard() {
  // Only the tracked-pick histories are covered by the loading state. The
  // sections below have their own empty/error copy and fill in behind it —
  // holding the whole panel back until the slowest of six requests lands
  // would make the wait longer than it needs to be for no added clarity.
  setTrackerLoading(true);
  let top5Picks;
  try {
    top5Picks = await loadTrackerHistories();
  } finally {
    setTrackerLoading(false);
  }
  renderCalibrationReport(top5Picks);
  // The four per-sport prop research sections (MLB/NFL/WNBA/NHL) are off
  // the dashboard as of the 2026-08-21 reset — the tracked surfaces are
  // Pixel's Picks, Play of the Day and Prop Play only. Their worker
  // pipelines still run (the daily learning review reads them as
  // evidence); their render functions remain below, unreferenced, in case
  // the sections come back.
  await Promise.all([renderDailyLearningSection(), renderAlgoHealthSection()]);
}

/** worker/src/mlb-props.js's own tracked-pick history — pitcher outs/strikeouts, each game scanned once 2-3 hours before its own first pitch. */
async function fetchMlbProps() {
  if (!CONFIG.WORKER_URL) return null;
  try {
    const url = new URL('/mlb-props-history', CONFIG.WORKER_URL);
    url.searchParams.set('days', '30');
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Renders the MLB Pitcher Props section: the same W-L/ROI summary math
 * every other tracked board uses (summarizePicks, from docs/learning.js),
 * plus a day-by-day list of what was picked and how it graded.
 */
async function renderMlbPropsSection() {
  if (!el.mlbPropsSummary || !el.mlbPropsList) return;
  const data = await fetchMlbProps();
  if (!data) {
    el.mlbPropsSummary.innerHTML = `<p class="empty">Couldn't load MLB props data.</p>`;
    el.mlbPropsList.innerHTML = '';
    return;
  }

  const picks = data.picks ?? [];
  const summary = summarizePicks(picks);
  el.mlbPropsSummary.innerHTML = picks.length
    ? `<div class="rec-item">
        <strong>${summary.wins}-${summary.losses}</strong> (${summary.voided} void, ${summary.pending} pending) &middot;
        ROI ${summary.roi >= 0 ? '+' : ''}${summary.roi.toFixed(1)}% &middot;
        staked $${summary.staked.toFixed(0)}, net ${summary.net >= 0 ? '+' : ''}$${summary.net.toFixed(0)}
      </div>`
    : `<div class="rec-item">No pitcher props tracked yet — each game is scanned once it's 2-3 hours from its own first pitch.</div>`;

  const byDate = [...picks].sort((a, b) => (b.dateKey ?? '').localeCompare(a.dateKey ?? '') || b.generatedAt - a.generatedAt);
  el.mlbPropsList.innerHTML = byDate.length
    ? byDate.slice(0, 40).map((p) => {
        const statusCls = p.status === 'won' ? 'low' : p.status === 'lost' ? 'high' : '';
        const resultText = p.status === 'pending' ? 'pending'
          : p.status === 'void' ? `void (${p.result?.voidReason ?? 'no action'})`
          : `${p.status}${typeof p.result?.actual === 'number' ? ` — actual ${p.result.actual}` : ''}`;
        return `<div class="rec-item ${statusCls}">
          <strong>${esc(p.dateKey)}</strong> ${esc(p.selection)} (${formatAmerican(p.american)} at ${esc(p.book)}) — ${esc(resultText)}
        </div>`;
      }).join('')
    : '';
}

/** worker/src/nfl-props.js's own tracked-pick history — QB pass completions/attempts, each game scanned once 2-3 hours before its own kickoff. */
async function fetchNflProps() {
  if (!CONFIG.WORKER_URL) return null;
  try {
    const url = new URL('/nfl-props-history', CONFIG.WORKER_URL);
    url.searchParams.set('days', '30');
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Renders the NFL QB Props section — same shape as renderMlbPropsSection. */
async function renderNflPropsSection() {
  if (!el.nflPropsSummary || !el.nflPropsList) return;
  const data = await fetchNflProps();
  if (!data) {
    el.nflPropsSummary.innerHTML = `<p class="empty">Couldn't load NFL props data.</p>`;
    el.nflPropsList.innerHTML = '';
    return;
  }

  const picks = data.picks ?? [];
  const summary = summarizePicks(picks);
  el.nflPropsSummary.innerHTML = picks.length
    ? `<div class="rec-item">
        <strong>${summary.wins}-${summary.losses}</strong> (${summary.voided} void, ${summary.pending} pending) &middot;
        ROI ${summary.roi >= 0 ? '+' : ''}${summary.roi.toFixed(1)}% &middot;
        staked $${summary.staked.toFixed(0)}, net ${summary.net >= 0 ? '+' : ''}$${summary.net.toFixed(0)}
      </div>`
    : `<div class="rec-item">No QB props tracked yet — each game is scanned once it's 2-3 hours from its own kickoff.</div>`;

  const byDate = [...picks].sort((a, b) => (b.dateKey ?? '').localeCompare(a.dateKey ?? '') || b.generatedAt - a.generatedAt);
  el.nflPropsList.innerHTML = byDate.length
    ? byDate.slice(0, 40).map((p) => {
        const statusCls = p.status === 'won' ? 'low' : p.status === 'lost' ? 'high' : '';
        const resultText = p.status === 'pending' ? 'pending'
          : p.status === 'void' ? `void (${p.result?.voidReason ?? 'no action'})`
          : `${p.status}${typeof p.result?.actual === 'number' ? ` — actual ${p.result.actual}` : ''}`;
        return `<div class="rec-item ${statusCls}">
          <strong>${esc(p.dateKey)}</strong> ${esc(p.selection)} (${formatAmerican(p.american)} at ${esc(p.book)}) — ${esc(resultText)}
        </div>`;
      }).join('')
    : '';
}

/** worker/src/wnba-props.js's own tracked-pick history — PRA/Reb+Ast, each game scanned once 2-3 hours before its own tip-off. */
async function fetchWnbaProps() {
  if (!CONFIG.WORKER_URL) return null;
  try {
    const url = new URL('/wnba-props-history', CONFIG.WORKER_URL);
    url.searchParams.set('days', '30');
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Renders the WNBA Player Props section — same shape as renderMlbPropsSection/renderNflPropsSection. */
async function renderWnbaPropsSection() {
  if (!el.wnbaPropsSummary || !el.wnbaPropsList) return;
  const data = await fetchWnbaProps();
  if (!data) {
    el.wnbaPropsSummary.innerHTML = `<p class="empty">Couldn't load WNBA props data.</p>`;
    el.wnbaPropsList.innerHTML = '';
    return;
  }

  const picks = data.picks ?? [];
  const summary = summarizePicks(picks);
  el.wnbaPropsSummary.innerHTML = picks.length
    ? `<div class="rec-item">
        <strong>${summary.wins}-${summary.losses}</strong> (${summary.voided} void, ${summary.pending} pending) &middot;
        ROI ${summary.roi >= 0 ? '+' : ''}${summary.roi.toFixed(1)}% &middot;
        staked $${summary.staked.toFixed(0)}, net ${summary.net >= 0 ? '+' : ''}$${summary.net.toFixed(0)}
      </div>`
    : `<div class="rec-item">No player props tracked yet — each game is scanned once it's 2-3 hours from its own tip-off.</div>`;

  const byDate = [...picks].sort((a, b) => (b.dateKey ?? '').localeCompare(a.dateKey ?? '') || b.generatedAt - a.generatedAt);
  el.wnbaPropsList.innerHTML = byDate.length
    ? byDate.slice(0, 40).map((p) => {
        const statusCls = p.status === 'won' ? 'low' : p.status === 'lost' ? 'high' : '';
        const resultText = p.status === 'pending' ? 'pending'
          : p.status === 'void' ? `void (${p.result?.voidReason ?? 'no action'})`
          : `${p.status}${typeof p.result?.actual === 'number' ? ` — actual ${p.result.actual}` : ''}`;
        return `<div class="rec-item ${statusCls}">
          <strong>${esc(p.dateKey)}</strong> ${esc(p.selection)} (${formatAmerican(p.american)} at ${esc(p.book)}) — ${esc(resultText)}
        </div>`;
      }).join('')
    : '';
}

/** worker/src/nhl-props.js's own tracked-pick history — Shots on Goal, each game scanned once 2-3 hours before its own puck drop. */
async function fetchNhlProps() {
  if (!CONFIG.WORKER_URL) return null;
  try {
    const url = new URL('/nhl-props-history', CONFIG.WORKER_URL);
    url.searchParams.set('days', '30');
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Renders the NHL Player Props section — same shape as the other prop sections above. */
async function renderNhlPropsSection() {
  if (!el.nhlPropsSummary || !el.nhlPropsList) return;
  const data = await fetchNhlProps();
  if (!data) {
    el.nhlPropsSummary.innerHTML = `<p class="empty">Couldn't load NHL props data.</p>`;
    el.nhlPropsList.innerHTML = '';
    return;
  }

  const picks = data.picks ?? [];
  const summary = summarizePicks(picks);
  el.nhlPropsSummary.innerHTML = picks.length
    ? `<div class="rec-item">
        <strong>${summary.wins}-${summary.losses}</strong> (${summary.voided} void, ${summary.pending} pending) &middot;
        ROI ${summary.roi >= 0 ? '+' : ''}${summary.roi.toFixed(1)}% &middot;
        staked $${summary.staked.toFixed(0)}, net ${summary.net >= 0 ? '+' : ''}$${summary.net.toFixed(0)}
      </div>`
    : `<div class="rec-item">No shots-on-goal props tracked yet — each game is scanned once it's 2-3 hours from its own puck drop.</div>`;

  const byDate = [...picks].sort((a, b) => (b.dateKey ?? '').localeCompare(a.dateKey ?? '') || b.generatedAt - a.generatedAt);
  el.nhlPropsList.innerHTML = byDate.length
    ? byDate.slice(0, 40).map((p) => {
        const statusCls = p.status === 'won' ? 'low' : p.status === 'lost' ? 'high' : '';
        const resultText = p.status === 'pending' ? 'pending'
          : p.status === 'void' ? `void (${p.result?.voidReason ?? 'no action'})`
          : `${p.status}${typeof p.result?.actual === 'number' ? ` — actual ${p.result.actual}` : ''}`;
        return `<div class="rec-item ${statusCls}">
          <strong>${esc(p.dateKey)}</strong> ${esc(p.selection)} (${formatAmerican(p.american)} at ${esc(p.book)}) — ${esc(resultText)}
        </div>`;
      }).join('')
    : '';
}

/** Applies the user's last-dragged width, if any — otherwise the panel keeps its CSS default (fills the viewport). */
function applyLearningPanelWidth() {
  const saved = loadJSON(LEARNING_PANEL_WIDTH_KEY, null);
  if (!Number.isFinite(saved)) {
    el.learningPanel.style.width = '';
    return;
  }
  const clamped = Math.min(Math.max(saved, LEARNING_PANEL_MIN_WIDTH), window.innerWidth);
  el.learningPanel.style.width = `${clamped}px`;
}

/** Drag-to-resize on the panel's left edge — pointer events cover mouse and touch alike, so this works the same on mobile and desktop. */
function initLearningPanelResize() {
  const handle = el.learningPanelResize;
  let dragging = false;
  let startX = 0;
  let moved = false;
  let lastTapAt = 0;

  function onPointerMove(event) {
    if (!dragging) return;
    if (Math.abs(event.clientX - startX) > 3) moved = true;
    const width = Math.min(Math.max(window.innerWidth - event.clientX, LEARNING_PANEL_MIN_WIDTH), window.innerWidth);
    el.learningPanel.style.width = `${width}px`;
  }

  function onPointerUp() {
    if (!dragging) return;
    dragging = false;
    handle.classList.remove('is-dragging');
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerUp);

    if (!moved) {
      // A plain tap/click, not a drag. The handle's pointerdown below calls
      // preventDefault() (needed to stop text selection mid-drag), which
      // also suppresses the browser's own synthesized dblclick — so two
      // quick taps are detected by hand instead, as "reset to fullscreen".
      const now = Date.now();
      if (now - lastTapAt < 400) {
        el.learningPanel.style.width = '';
        saveJSON(LEARNING_PANEL_WIDTH_KEY, null);
        lastTapAt = 0;
      } else {
        lastTapAt = now;
      }
      return;
    }

    const width = Math.round(el.learningPanel.getBoundingClientRect().width);
    // Full-width (or near enough) counts as "still at the default" — no
    // point pinning a literal pixel figure that just happens to match.
    saveJSON(LEARNING_PANEL_WIDTH_KEY, width >= window.innerWidth - 4 ? null : width);
  }

  handle.addEventListener('pointerdown', (event) => {
    dragging = true;
    moved = false;
    startX = event.clientX;
    handle.classList.add('is-dragging');
    event.preventDefault();
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
  });

  // A saved custom width can outlive the window it was dragged in (rotating
  // a phone, shrinking a desktop window) — reclamp so it never sticks out
  // past the new viewport while the panel's open.
  window.addEventListener('resize', () => {
    if (el.learningPanel.hidden) return;
    const current = parseFloat(el.learningPanel.style.width);
    if (Number.isFinite(current) && current > window.innerWidth) {
      el.learningPanel.style.width = `${window.innerWidth}px`;
    }
  });
}

async function openLearningDashboard() {
  el.scrim.hidden = false;
  el.learningPanel.hidden = false;
  applyLearningPanelWidth();
  await renderLearningDashboard();
}

/* ---------------------------------------------------------------- */
/* Boot                                                              */
/* ---------------------------------------------------------------- */

/** Shows "Welcome, {username}" once, immediately after a fresh login —
 * login.html sets this sessionStorage flag right before redirecting here,
 * never on a plain page refresh/revisit (sessionStorage, not localStorage,
 * and removed the instant it's read so it can't reappear even within the
 * same tab/session). CSS handles the fade in/out entirely (see .welcome-
 * toast.is-visible in styles.css) — this just triggers it and clears the
 * flag. */
function showWelcomeToastIfFresh() {
  const username = sessionStorage.getItem('pp_show_welcome');
  if (!username) return;
  sessionStorage.removeItem('pp_show_welcome');

  el.welcomeToast.textContent = `Welcome, ${username}`;
  el.welcomeToast.hidden = false;
  // Reflow before adding the class so the CSS animation reliably restarts
  // even if this somehow ran twice in one page life.
  void el.welcomeToast.offsetWidth;
  el.welcomeToast.classList.add('is-visible');

  // animationend is the normal path, but a backgrounded tab pauses CSS
  // animations entirely (confirmed directly: document.visibilityState
  // stayed 'hidden' and the event never fired) — a plain timer as a
  // fallback means the toast can't get stuck showing indefinitely even in
  // that edge case, just slightly outlasting the animation's own 3.6s.
  const hide = () => {
    el.welcomeToast.hidden = true;
    el.welcomeToast.classList.remove('is-visible');
  };
  el.welcomeToast.addEventListener('animationend', hide, { once: true });
  setTimeout(hide, 4200);
}

// Versioned so a future, meaningfully different change can show its own
// hint again even to someone who already dismissed this one — bump the
// suffix, don't reuse the key.
const WHATS_NEW_LEAN_FINAL_KEY = 'pp_seen_hint_2026_11_24'; // bumped for the 2026-11-23 notes (UFC Recommended, tennis set betting, the Live tab) so the notice shows once more

/** One-time explainer for the 2026-08-21 fresh-slate reset (tracking
 * archived, boards drawn once daily at 2am ET) — localStorage, not
 * sessionStorage, since this should show once ever per browser, not once
 * per session the way the welcome toast does. Persists until dismissed. */
function showWhatsNewHintIfFresh() {
  if (localStorage.getItem(WHATS_NEW_LEAN_FINAL_KEY)) return;
  el.whatsNewHint.hidden = false;
}

// The button sits beside the <details>, not in its <summary> (2026-12-28: a button inside a summary is one control
// inside another, which a screen reader cannot tell apart), so a press on it never toggles the disclosure.
el.whatsNewHintClose.addEventListener('click', (event) => {
  event.preventDefault();
  event.stopPropagation();
  localStorage.setItem(WHATS_NEW_LEAN_FINAL_KEY, '1');
  el.whatsNewHint.hidden = true;
});


/**
 * Trends only (2026-10-27 direction: "revamp the website to just be the
 * Trends tab, that is all"). The boards, the slate, the ladder and their
 * polling stay in this file but never run: every one of them spent Odds
 * API credits, and the month's 100,000 ran out on 2026-10-25. The Trends
 * tab reads rows the worker built (one KV read, no credits), so any
 * number of visitors cost nothing.
 */
const TRENDS_ONLY = true;

(async function init() {
  if (!checkAuth()) return;

  showWelcomeToastIfFresh();
  showWhatsNewHintIfFresh();

  el.accountLink.hidden = !getToken();
  el.pixelSort.value = state.pixelSort;

  if (TRENDS_ONLY) {
    // This boot runs before the rest of the module (the Trends state is
    // declared further down); one turn of the microtask queue lets the
    // module finish evaluating before the tab is opened.
    await null;
    // A link to one live slip (docs/live-slips.js's liveSlipHash, the button on a Discord post) opened the Live tab
    // at the module's end (openLiveFromHash); this boot runs after that, and must not put Trends over it.
    if (!parseLiveHash(location.hash)) setActiveTab('trends');
    // The account's sportsbooks first, so the first render is already
    // filtered to the books the user plays at.
    const loaded = await loadSettings();
    maybeAskBooks(loaded);
    await loadTrends();
    startUpdateChecks();
    return;
  }

  renderDayToggle();
  renderSlateStateToggle();
  initLearningPanelResize();

  // Adopt server-side bankroll/unit settings before anything renders a stake,
  // so a synced device doesn't briefly show figures from a stale local copy.
  // Fire-and-forget on failure — the localStorage values already loaded into
  // state.bankroll stand in, exactly as before sync existed.
  loadSettings().then((result) => {
    if (!result.ok) return;
    renderBankrollPanel();
    refreshStakeDisplays();
  });

  showLoading(el.slateStatus, 'Loading all leagues…');
  // Catalogue first — ATP/WTA can't resolve their tournament keys without it.
  await loadCatalogue();
  await refreshAllLeagues();
  el.slateStatus.textContent = state.rawEvents.length
    ? `${state.rawEvents.length} games loaded across every league, pick one below.`
    : 'Odds feed unavailable right now, try Refresh slate in a moment.';

  renderSlateLeagueOptions();
  renderFullSlate();
  await loadPixelPicks(); // Pixel's Picks is the worker's own 2am ET locked set, never re-picked client-side
  await loadPotd(); // eager, not lazy-on-tab-click, so the "new pick" tab indicator can show before the user ever opens this tab
  loadLadder(); // fire-and-forget: a KV-only read that fills the ladder section under the same tab
  refreshQualitativeSignals(); // fire-and-forget — enriches scores with form/H2H/injuries once loaded

  setStatus(
    CONFIG.WORKER_URL
      ? 'Ready — today\'s locks below'
      : 'Demo data — set WORKER_URL in config.js for live odds',
    CONFIG.WORKER_URL ? '' : 'demo',
  );

  startSlateAutoRefresh();
  startUpdateChecks();
  startConsensusPolling();
})();

/**
 * Keeps Full Slate's game states current without requiring the viewer to
 * touch anything. Before this, refreshSlateScores/refreshSlateTrackedPicks
 * only ran as a side effect of renderFullSlate, which itself only ran on a
 * user action (switching league/day/tab) — so a board left open just sat
 * there. A fight or game that finished minutes ago kept showing "● Live"
 * forever (slateGameState falls back to 'live' once commence time has
 * passed and no completed score has arrived) and never migrated to the
 * Finished tab, since nothing ever re-fetched /scores to learn it had ended.
 *
 * 60s matches refreshSlateScores'/refreshSlateTrackedPicks' own per-group
 * throttle (see their comments) — polling faster wouldn't get fresher data,
 * since that throttle no-ops in between anyway. Only fires while the Full
 * Slate tab is the one showing and the browser tab itself is in the
 * foreground, so a backgrounded or unused tab isn't silently spending odds
 * API credits.
 */
const SLATE_AUTO_REFRESH_MS = 60000;
function startSlateAutoRefresh() {
  const tick = () => {
    if (document.visibilityState !== 'visible') return;
    if (el.slateView.hidden) return;
    if (!state.candidates.length && !state.rawEvents.length) return;
    renderFullSlate();
  };
  setInterval(tick, SLATE_AUTO_REFRESH_MS);
  // Catches the common "left it open in a background tab" case immediately
  // on return, rather than waiting up to 60s for the next tick.
  document.addEventListener('visibilitychange', tick);
}

/**
 * Polls the MMA_Engine picks feed so a weekly run's new consensus lands on an
 * already-open board within a minute, instead of whenever the page next
 * happens to reload. MMA_Engine's weekly.bat pushes picks.json and a person
 * watching the site expects the grades to move — this is what makes that
 * true without a manual refresh.
 *
 * Only re-scores when `generated_at` actually differs from the applied feed,
 * so the common case (same feed, nothing pushed) is one small conditional
 * fetch and no re-render at all. The fetch itself is cache-busted in
 * docs/capper-consensus.js; without that the CDN would keep handing back the
 * pre-push body and this poll would learn nothing.
 */
const CONSENSUS_POLL_MS = 60000;
let appliedConsensusAt = null;

async function refreshCapperConsensus() {
  const mmaTargets = dayFilteredCandidates().filter(
    (c) => isMmaSportKey(c.sportKey) && c.marketKey === 'h2h',
  );
  if (!mmaTargets.length) return;
  const feed = await fetchCapperConsensus(undefined, { force: true });
  if (!feed) return;
  const stamp = feed.generated_at ?? null;
  if (stamp && stamp === appliedConsensusAt) return;
  appliedConsensusAt = stamp;
  applyConsensusToCandidates(mmaTargets, feed);
  renderFullSlate();
  renderPixelPicksBoard();
}

function startConsensusPolling() {
  const tick = () => {
    if (document.visibilityState !== 'visible') return;
    refreshCapperConsensus();
  };
  setInterval(tick, CONSENSUS_POLL_MS);
  // A tab left open in the background across a weekly run catches up the
  // moment it's looked at, rather than waiting out the rest of the interval.
  document.addEventListener('visibilitychange', tick);
}

/**
 * Polls the deployed build's own version.js for a version newer than the
 * one this page loaded with, and shows a persistent "refresh to update"
 * banner (see #updateBanner in app.html) the moment it finds one. This is
 * a static site with no service worker, so a tab left open across a
 * deploy would otherwise keep running the old app.js/engine.js
 * indefinitely with nothing telling the person anything changed.
 *
 * Fetched via a cache-busted dynamic import — a fresh query string each
 * check bypasses both the HTTP cache and the JS module cache (which
 * otherwise only ever loads a given specifier once per page load) — rather
 * than a plain fetch()+regex, so this reuses the exact same BUILD_INFO
 * shape already imported statically above, no separate parsing needed.
 */
const UPDATE_CHECK_MS = 10 * 60 * 1000; // 10 minutes
let updateAvailable = false;
let dismissedVersion = null;
let pendingUpdateVersion = null;

async function checkForAppUpdate() {
  if (updateAvailable) return; // already showing; nothing new to look for until refreshed or dismissed
  try {
    const fresh = await import(`./version.js?check=${Date.now()}`);
    const latestVersion = fresh.BUILD_INFO?.version;
    if (!latestVersion || latestVersion === BUILD_INFO.version) return;
    if (latestVersion === dismissedVersion) return;
    pendingUpdateVersion = latestVersion;
    updateAvailable = true;
    el.updateBanner.hidden = false;
  } catch {
    // Network hiccup or offline — try again on the next tick.
  }
}

function startUpdateChecks() {
  const tick = () => {
    if (document.visibilityState !== 'visible') return;
    checkForAppUpdate();
  };
  setInterval(tick, UPDATE_CHECK_MS);
  // Catches "tab was left open across a deploy" immediately on return,
  // rather than waiting up to UPDATE_CHECK_MS for the next tick.
  document.addEventListener('visibilitychange', tick);
}

el.updateBannerRefresh.addEventListener('click', () => location.reload());
el.updateBannerDismiss.addEventListener('click', () => {
  // Remembered so this same version doesn't immediately re-trigger the
  // banner on the next poll — a genuinely newer version still will.
  dismissedVersion = pendingUpdateVersion;
  updateAvailable = false;
  el.updateBanner.hidden = true;
});

/* ------------------------------------------------------------------ */
/* Tail or Fade — bet audit                                            */
/* ------------------------------------------------------------------ */

/**
 * A second opinion on a bet the user is already looking at, from anywhere
 * on the Full Slate: paste the text, drop a screenshot of a sportsbook
 * slip, or pull a leg straight off the board.
 *
 * Every path is real now. The ANALYSIS reads this app's own engine and its
 * own posted picks (docs/tail-fade.js); the IMAGE route reads the actual
 * uploaded screenshot through the worker's vision endpoint
 * (worker/src/slip-vision.js), having previously returned three fixed sample
 * legs regardless of what was dropped.
 *
 * The image route also chains straight into the audit rather than stopping
 * at a populated leg list. Dropping a slip is already the user's whole
 * input; making them press Audit afterwards adds a step to the one path
 * that was meant to have none.
 */

/** Which input mode the drawer is on, and whatever legs are currently loaded. */
const tailFade = {
  mode: 'text',
  // How a multi-leg entry is meant: MODE_SLATE grades each leg as its own
  // bet, MODE_PARLAY grades them as one ticket that needs all of them.
  // Every leg is graded individually under both — the shape changes what the
  // headline verdict means and which recommendations are worth making.
  shape: MODE_SLATE,
  legs: [],
  imageName: null,
  // The reader's own explanation when a slip could not be parsed — shown
  // instead of a generic failure, because it says what was actually wrong.
  extractionNote: '',
  busy: false,
  // The most recent audit's per-leg graded reads, keyed by index — set by
  // renderTailFadeResult, read back by the leg-card expand handler (see
  // toggleTailFadeLegCard) so expanding a card can reach its matched
  // candidate without re-deriving it from the DOM.
  reads: [],
};

/** American odds out of free text: "-115", "+105", "115" (bare = plus money by convention). */
function parseAmericanFromText(text) {
  const m = String(text).match(/([+-]\d{3,4})(?!\d)/) ?? String(text).match(/(?:^|\s)(\d{3,4})(?:\s|$)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n !== 0 ? n : null;
}

/**
 * One typed/pasted line into a leg. Deliberately forgiving — this is free
 * text a human typed, so anything that isn't clearly a price is kept as the
 * selection rather than dropped. A line with no readable price gets
 * american: null, and enrichment fills it from the live market later.
 */
function parseLegFromLine(line) {
  const raw = line.trim();
  if (!raw) return null;
  const american = parseAmericanFromText(raw);
  const selection = american == null
    ? raw
    : raw.replace(/([+-]?\d{3,4})(?!\d)\s*$/, '').replace(/[@,]\s*$/, '').trim() || raw;
  return { selection, american, source: 'text' };
}

/** Every leg the user has typed, one per non-empty line. */
function parseLegsFromText(text) {
  return String(text).split('\n').map(parseLegFromLine).filter(Boolean);
}

/** A File into the bare base64 the worker's extractor expects. */
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Read a real bet slip screenshot, via the worker's vision endpoint
 * (worker/src/slip-vision.js).
 *
 * Server-side because the API key cannot go to the browser, and because the
 * alternative — shipping a multi-megabyte WASM OCR bundle to every visitor
 * for a feature most will never open — is a far worse trade.
 *
 * Throws with a message written to be shown to the user as-is. A slip the
 * reader genuinely could not parse comes back as zero legs plus a `note`
 * rather than an exception, because "I could not read this" is an answer the
 * UI has to render, not an error it has to interpret.
 */
async function extractLegsFromImage(file) {
  if (!file || !String(file.type ?? '').startsWith('image/')) {
    throw new Error('That file does not look like an image.');
  }
  if (!CONFIG.WORKER_URL) {
    throw new Error('Bet slip reading needs the odds worker. Set WORKER_URL in config.js.');
  }

  const image = await fileToBase64(file);
  const response = await fetch(new URL('/tail-fade/extract', CONFIG.WORKER_URL), {
    method: 'POST',
    // The sign-in goes with it: the reader allows a signed-in account more reads a day than an address (it never used to be sent, so everyone was counted as a stranger).
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeader() },
    body: JSON.stringify({ image, mediaType: file.type }),
  });

  let payload = null;
  try { payload = await response.json(); } catch { /* handled below */ }
  if (payload?.quota) renderTailFadeQuota(payload.quota);
  if (!response.ok) {
    throw new Error(payload?.error || `The slip reader returned ${response.status}.`);
  }
  if (!payload) {
    throw new Error('The slip reader returned something unreadable.');
  }
  return payload;
}

/**
 * How many slip reads are left today.
 *
 * Shown on the drop zone BEFORE an upload rather than only in the refusal,
 * because a user who has budgeted their last read for a bet that matters
 * should not discover the ceiling by hitting it. Silent for the owner, who
 * has none, and silent when it can't be determined — an unknown allowance
 * displayed as a number would be a worse lie than no number.
 */
function renderTailFadeQuota(quota) {
  const el_ = document.getElementById('tailFadeQuota');
  if (!el_) return;
  if (!quota || quota.exempt || !Number.isFinite(Number(quota.limit))) {
    el_.hidden = true;
    return;
  }
  const remaining = Math.max(0, Number(quota.remaining ?? 0));
  el_.hidden = false;
  el_.textContent = remaining > 0
    ? `${remaining} of ${quota.limit} slip reads left today`
    : `No slip reads left today — typing the bet in still works, with no limit.`;
  el_.classList.toggle('is-spent', remaining === 0);
}

/** Ask what's left, without spending one. Best-effort: never blocks the drawer. */
async function loadTailFadeQuota() {
  if (!CONFIG.WORKER_URL) return;
  try {
    const res = await fetch(new URL('/tail-fade/quota', CONFIG.WORKER_URL), {
      headers: { Accept: 'application/json', ...authHeader() },
    });
    if (res.ok) renderTailFadeQuota(await res.json());
  } catch { /* the allowance is a courtesy, never a blocker */ }
}

/**
 * Every pick this app has itself published today, in one place, so the
 * audit can recognise its own board.
 *
 * This registry is the mechanism that makes "the app says take it, the tool
 * says fade it" impossible rather than merely unlikely: auditLegs matches a
 * leg against these first, and a leg that IS one of our posted picks cannot
 * grade below TAKE. Each surface registers as it loads; re-registering the
 * same surface replaces its entry rather than stacking, so a re-fetch can't
 * leave a stale pick behind to be matched against.
 */
const postedPicks = [];

function registerPostedPicks(surface, picks) {
  for (let i = postedPicks.length - 1; i >= 0; i--) {
    if (postedPicks[i].surface === surface) postedPicks.splice(i, 1);
  }
  for (const pick of picks ?? []) {
    if (!pick?.selection) continue;
    postedPicks.push({ ...pick, surface });
  }
}

/**
 * A Play of the Day write-up into the shape the audit matches on. The
 * write-up's headline is `${selection} (${price})` (worker/src/potd.js's
 * buildWriteup), and its matchup is `${away} @ ${home}` — parsed back out
 * here rather than changing the stored shape, which several other surfaces
 * already render from.
 */
function postedPicksFromPotdWriteup(writeup, surfaceLabel) {
  if (Array.isArray(writeup?.legs) && writeup.legs.length) {
    return writeup.legs.map((leg) => ({
      surfaceLabel,
      selection: leg.selection,
      marketKey: leg.marketKey ?? 'h2h',
      american: leg.american ?? null,
      score: writeup.score ?? null,
      home: leg.home ?? null,
      away: leg.away ?? null,
      reasons: writeup.reasons ?? null,
      sections: writeup.sections ?? null,
    }));
  }
  const single = postedPickFromPotdWriteup(writeup, surfaceLabel);
  return single ? [single] : [];
}

function postedPickFromPotdWriteup(writeup, surfaceLabel) {
  if (!writeup?.headline) return null;
  const selection = String(writeup.headline).replace(/\s*\([^)]*\)\s*$/, '').trim();
  const [away, home] = String(writeup.matchup ?? '').split('@').map((s) => s.trim());
  return {
    surfaceLabel,
    selection,
    marketKey: writeup.marketKey ?? 'h2h',
    american: writeup.american ?? null,
    score: writeup.score ?? null,
    home: home ?? null,
    away: away ?? null,
    reasons: writeup.reasons ?? null,
    sections: writeup.sections ?? null,
  };
}

/** Whether the Audit Bet button should be live: something real is loaded and nothing is in flight. */
function refreshTailFadeAuditState() {
  el.tailFadeAudit.disabled = tailFade.busy || tailFade.legs.length === 0;
}

function renderTailFadeLegs() {
  if (!tailFade.legs.length) {
    el.tailFadeLegs.hidden = true;
    el.tailFadeLegs.innerHTML = '';
    refreshTailFadeAuditState();
    return;
  }
  el.tailFadeLegs.hidden = false;
  // A slip is a photograph of numbers that decide money, so a leg the reader
  // was unsure about has to say so at the LEG LIST — this is the moment a
  // misread would be believed, and it is also the moment it is cheapest to
  // correct by hand. Only genuinely low-confidence reads are flagged;
  // warning on every image would train the user to ignore the warning.
  const shaky = tailFade.legs.filter((l) => l.source === 'image' && Number(l.confidence) < 0.7);
  el.tailFadeLegs.innerHTML = `
    <p class="tail-fade-legs-title">${tailFade.legs.length} leg${tailFade.legs.length === 1 ? '' : 's'} loaded</p>
    ${shaky.length ? `<p class="tail-fade-mock-note">
      ${shaky.length === 1 ? 'One leg was' : `${shaky.length} legs were`} hard to read off that
      image — check ${shaky.length === 1 ? 'it' : 'them'} against your slip before trusting the verdict.
    </p>` : ''}
    ${tailFade.extractionNote ? `<p class="tail-fade-mock-note">${esc(tailFade.extractionNote)}</p>` : ''}
    ${tailFade.legs.map((leg) => `
      <div class="tail-fade-leg">
        <span>${esc(leg.selection)}</span>
        <span class="tail-fade-leg-price">${
          leg.american == null
            ? '<span class="tail-fade-leg-sourced">price pending lookup</span>'
            : esc(formatAmerican(leg.american)) + (leg.priceSourced
              ? '<span class="tail-fade-leg-sourced">from live market</span>'
              : '')
        }</span>
      </div>`).join('')}`;
  refreshTailFadeAuditState();
}

/**
 * Fills in any leg the user didn't give a price for, from whatever the
 * board already has loaded. Live market data the app has already paid for —
 * no extra odds call, and no invented number: a leg that can't be matched
 * keeps american: null and is analysed without a price rather than given a
 * plausible-looking one.
 */
function enrichTailFadeLegPrices() {
  const pool = state.candidates ?? [];
  if (!pool.length) return;
  for (const leg of tailFade.legs) {
    if (leg.american != null) continue;
    const needle = leg.selection.toLowerCase();
    const hit = pool.find((c) => {
      const sel = String(c.selection ?? '').toLowerCase();
      return sel && (needle.includes(sel) || sel.includes(needle));
    });
    if (hit) {
      leg.american = hit.american;
      leg.priceSourced = true;
    }
  }
}

function setTailFadeMode(mode) {
  tailFade.mode = mode;
  el.tailFadePanel.querySelectorAll('[data-tf-mode]').forEach((b) => {
    const active = b.dataset.tfMode === mode;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-selected', String(active));
  });
  el.tailFadePanel.querySelectorAll('[data-tf-pane]').forEach((pane) => {
    pane.hidden = pane.dataset.tfPane !== mode;
  });
  if (mode === 'slate') populateTailFadeSlateOptions();
  if (mode === 'image') loadTailFadeQuota();
}

/**
 * Slate vs parlay. Re-audits immediately when a result is already on
 * screen, because the toggle's whole purpose is comparing the two readings
 * of the same legs — making the user re-click Audit to see the other one
 * would hide the comparison behind a step.
 */
function setTailFadeShape(shape) {
  if (shape !== MODE_SLATE && shape !== MODE_PARLAY) return;
  tailFade.shape = shape;
  el.tailFadePanel.querySelectorAll('[data-tf-shape]').forEach((b) => {
    const active = b.dataset.tfShape === shape;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-checked', String(active));
  });
  const hint = document.getElementById('tailFadeShapeHint');
  if (hint) {
    hint.textContent = shape === MODE_PARLAY
      ? 'One ticket — it needs every leg, so one bad leg fades the whole thing. Each leg is still graded on its own below.'
      : 'Separate bets — each leg graded on its own, with what to bet straight and what can be parlayed.';
  }
  if (tailFade.legs.length && el.tailFadeResult?.querySelector('.tail-fade-verdict')) {
    renderTailFadeResult(auditLegs(tailFade.legs, {
      postedPicks,
      candidates: state.candidates ?? [],
      mode: tailFade.shape,
    }));
  }
}

/** Every market currently rendered on the Full Slate, as pickable options. */
function populateTailFadeSlateOptions() {
  const opts = [];
  for (const game of renderedSlateGames) {
    for (const key of ['h2h', 'spreads', 'totals']) {
      for (const side of ['away', 'home']) {
        const cand = game[key]?.[side];
        if (!cand) continue;
        opts.push({
          label: `${cand.selection} (${formatAmerican(cand.american)}) — ${game.away} @ ${game.home}`,
          selection: cand.selection,
          american: cand.american,
        });
      }
    }
  }
  el.tailFadeSlatePick.innerHTML = opts.length
    ? ['<option value="">Choose a leg…</option>', ...opts.map((o, i) => `<option value="${i}">${esc(o.label)}</option>`)].join('')
    : '<option value="">Nothing on the board right now</option>';
  el.tailFadeSlatePick._opts = opts;
}

function showTailFadeLoading(message) {
  el.tailFadeResult.innerHTML = `
    <div class="tail-fade-loading">
      <span class="tail-fade-spinner" aria-hidden="true"></span>
      <span>${esc(message)}</span>
    </div>`;
}

function showTailFadeError(message) {
  el.tailFadeResult.innerHTML = `<div class="tail-fade-error">${esc(message)}</div>`;
}

/** Tone class for a verdict — the five tiers collapse to three colours. */
function tailFadeTone(verdict) {
  if (isTakeSide(verdict)) return 'is-tail';
  if (isFadeSide(verdict)) return 'is-fade';
  return verdict === NO_READ ? 'is-noread' : 'is-lean';
}

/**
 * One leg's own grade card. Rendered in BOTH modes: the whole reason the
 * slate/parlay toggle exists rather than two separate tools is that a
 * ticket's overall verdict and its individual legs are different questions,
 * and a user who pastes ten legs needs the answer to both.
 */
function renderTailFadeLegCard(read) {
  const badge = `<span class="tf-leg-verdict ${tailFadeTone(read.verdict)}">${esc(read.verdict)}</span>`;
  const price = read.leg.american != null ? esc(formatAmerican(read.leg.american)) : '—';
  const numbers = read.verdict === NO_READ ? '' : `
    <div class="tf-leg-numbers">
      <span title="Take/Fade Score — the weighted composite">TPS <strong>${Math.round(read.tps)}</strong></span>
      ${Number.isFinite(read.ev) ? `<span title="Expected value per unit staked">EV <strong>${(read.ev * 100).toFixed(2)}%</strong></span>` : ''}
      ${Number.isFinite(read.kelly) ? `<span title="Quarter-Kelly stake as a fraction of bankroll">Kelly <strong>${(read.kelly * 100).toFixed(2)}%</strong></span>` : ''}
      ${Number.isFinite(read.pFair) ? `<span title="De-vigged fair win probability">Fair <strong>${(read.pFair * 100).toFixed(1)}%</strong></span>` : ''}
    </div>`;

  // Coverage is shown because a 78 built on 55% of the model's weight and a
  // 78 built on all of it are not the same claim, and only one of them
  // should be acted on with confidence.
  const coverage = read.verdict === NO_READ || !Number.isFinite(read.coverage) ? '' : `
    <p class="tf-leg-coverage">Graded on ${Math.round(read.coverage * 100)}% of the model's weight${
      read.unavailable.length ? ` — no data for ${esc(read.unavailable.slice(0, 3).join(', '))}${read.unavailable.length > 3 ? `, +${read.unavailable.length - 3} more` : ''}` : ''
    }.</p>`;

  const signals = (read.signals ?? []).map((sg) =>
    `<li class="tf-sig is-${esc(sg.tone)}">${esc(sg.text)}</li>`).join('');

  // Collapsed to a single scannable row by default — a slip can run to 25
  // legs, and showing every card's full price breakdown and qualitative
  // "why" write-up open at once would bury the one thing a reader actually
  // needs first: which legs are which verdict. Expanding is what triggers
  // the qualitative fetch below (see loadTailFadeLegWhy) rather than firing
  // it for every leg on render.
  return `<div class="tf-leg-card ${tailFadeTone(read.verdict)}">
    <button type="button" class="tf-leg-toggle" aria-expanded="false" aria-controls="tf-leg-body-${read.index}">
      <span class="tf-leg-toggle-info">
        <strong class="tf-leg-name">${esc(read.leg.selection)}</strong>
        <span class="tf-leg-price">${price}</span>
      </span>
      <span class="tf-leg-toggle-right">
        ${badge}
        <span class="tf-leg-chevron" aria-hidden="true"></span>
      </span>
    </button>
    <div class="tf-leg-body" id="tf-leg-body-${read.index}" hidden>
      ${numbers}
      ${coverage}
      ${signals ? `<ul class="tf-leg-signals">${signals}</ul>` : ''}
      <div class="tf-why" data-tf-why="${read.index}"></div>
    </div>
  </div>`;
}

/**
 * Expands/collapses one leg card and, on first expansion, kicks off its
 * qualitative "why" fetch (see loadTailFadeLegWhy) — delegated to the result
 * container rather than bound per-card, since renderTailFadeResult replaces
 * the whole container's innerHTML on every audit.
 */
function toggleTailFadeLegCard(event) {
  const button = event.target.closest('.tf-leg-toggle');
  if (!button) return;
  const body = document.getElementById(button.getAttribute('aria-controls'));
  if (!body) return;
  const open = button.getAttribute('aria-expanded') === 'true';
  button.setAttribute('aria-expanded', String(!open));
  body.hidden = open;
  if (!open) loadTailFadeLegWhy(body);
}

/**
 * Fetches and renders the qualitative "why" for one leg, once, the first
 * time its card is expanded. Reads the graded leg back out of
 * tailFade.reads (set by renderTailFadeResult) by the same index the card
 * was rendered with, rather than re-deriving it from the DOM.
 */
async function loadTailFadeLegWhy(body) {
  const container = body.querySelector('.tf-why');
  if (!container || container.dataset.loaded) return;
  container.dataset.loaded = 'pending';

  const index = Number(container.dataset.tfWhy);
  const candidate = tailFade.reads?.[index]?.candidate;
  if (!candidate?.eventId || !candidate?.outcomeName) {
    container.innerHTML = `<p class="tf-why-empty">This leg didn't match a live market, so there's no matchup data to check it against.</p>`;
    container.dataset.loaded = 'done';
    return;
  }

  container.innerHTML = `<p class="tf-why-loading"><span class="tail-fade-spinner" aria-hidden="true"></span> Pulling recent form, head-to-head, and matchup context…</p>`;
  let parsed = null;
  try {
    const raw = await matchupAnalysisFor(candidate, { audit: true });
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  container.innerHTML = renderTailFadeWhy(parsed);
  container.dataset.loaded = 'done';
}

/**
 * quickTake (the case for this leg) and devilsAdvocate (the real risks to
 * it) rendered as one flat bullet list, tail-toned and fade-toned exactly
 * like the price-based signals above them — together they're the 5-to-8 +
 * 2 grounded reasons worker/src/analysis.js's isAudit variant asks for.
 * Never fabricated: a leg with no research context (no ANTHROPIC_API_KEY,
 * no archive match, or the model call failed) says so plainly instead of
 * showing nothing or inventing a take.
 */
function renderTailFadeWhy(parsed) {
  const tail = Array.isArray(parsed?.quickTake) ? parsed.quickTake : [];
  const fade = Array.isArray(parsed?.devilsAdvocate) ? parsed.devilsAdvocate : [];
  if (!tail.length && !fade.length) {
    return `<p class="tf-why-empty">No qualitative matchup analysis available for this leg — the price-based read above is all this app has for it.</p>`;
  }
  const items = [
    ...tail.map((t) => `<li class="tf-sig is-good">${esc(t)}</li>`),
    ...fade.map((t) => `<li class="tf-sig is-bad">${esc(t)}</li>`),
  ].join('');
  return `<p class="tf-why-label">Why, beyond the price</p><ul class="tf-leg-signals tf-why-list">${items}</ul>`;
}

/** A named group of legs in the slate recommendation. */
function renderTailFadeGroup(title, reads, note) {
  if (!reads?.length) return '';
  return `<div class="tail-fade-section">
    <h3>${esc(title)} <span class="tf-count">${reads.length}</span></h3>
    ${note ? `<p class="tf-group-note">${esc(note)}</p>` : ''}
    <ul class="tf-group-list">${reads.map((r) =>
      `<li><strong>${esc(r.leg.selection)}</strong> <span class="tf-leg-verdict ${tailFadeTone(r.verdict)}">${esc(r.verdict)}</span></li>`).join('')}</ul>
  </div>`;
}

function renderTailFadeResult(audit) {
  // Looked up by index from the delegated leg-card click handler (see
  // toggleTailFadeLegCard/loadTailFadeLegWhy) — set here rather than passed
  // through the DOM so expanding a card can get back its full graded read,
  // including the matched candidate the qualitative fetch needs.
  tailFade.reads = audit.reads;
  const tone = tailFadeTone(audit.verdict);

  // NO READ carries no confidence number at all rather than a low one: a
  // "2/10" would still read as a judgement about the bet, when the actual
  // state is that there was nothing to judge it against.
  const confidenceBlock = audit.verdict === NO_READ
    ? `<p class="tail-fade-confidence">Nothing on the<br>board to check</p>`
    : `<p class="tail-fade-confidence">Confidence<br><strong>${esc(String(audit.confidence))}/10</strong></p>`;

  const legCards = `<div class="tail-fade-section">
    <h3>${audit.reads.length === 1 ? 'The leg' : `Every leg, graded on its own`} <span class="tf-count">${audit.reads.length}</span></h3>
    ${audit.reads.map(renderTailFadeLegCard).join('')}
  </div>`;

  // When nothing clears the bar, every verdict-filtered group above is empty
  // and the entire answer is a wall of fades — which is what a thirteen-leg
  // slip taken at one book's posted prices always produces, since no leg can
  // beat a consensus the prices came from. The legs still differ by twenty
  // points of TPS, so ranking them is the only actionable thing left to say.
  const nothingClears = !(audit.solidLegs?.length || audit.straights?.length);
  const strongest = nothingClears && (audit.bestLegs?.length ?? 0) > 1
    ? `<div class="tail-fade-section">
      <h3>Strongest legs here <span class="tf-count">${audit.bestLegs.length}</span></h3>
      <p class="tf-group-note">Ranked against each other on the same five pillars. This is an ordering, not an
      endorsement — ${audit.bestLegs.every((r) => isFadeSide(r.verdict))
        ? 'all of these still grade as fades'
        : 'they still grade below the bar'}, so the honest reading is
      &ldquo;least bad first&rdquo;. If you are betting this ticket regardless, ${audit.mode === 'parlay'
        ? 'these are the legs carrying it, and cutting to the top two or three is the version of it worth the smallest stake'
        : 'these are the ones to keep'}.</p>
      <ol class="tf-group-list tf-ranked">${audit.bestLegs.map((r) =>
        `<li><strong>${esc(r.leg.selection)}</strong>
          <span class="tf-leg-verdict ${tailFadeTone(r.verdict)}">${esc(r.verdict)}</span>
          <span class="tf-rank-score">${r.tps.toFixed(0)}/100</span></li>`).join('')}</ol>
    </div>`
    : '';

  // Why there are no takes, when the answer is the prices rather than the
  // picks. Those two causes look identical in the output above and call for
  // opposite responses — shop, or handicap differently.
  const noTake = audit.noTakeReason
    ? `<p class="tf-group-note tf-no-take">${esc(audit.noTakeReason)}</p>`
    : '';

  // Correlation findings are the one thing that is genuinely about the
  // ticket rather than any single leg, so they get their own block in both
  // modes — a slate needs them to know what NOT to combine.
  const findings = audit.findings?.length ? `<div class="tail-fade-section is-risk">
    <h3>Correlation</h3>
    <ul>${audit.findings.map((f) =>
      `<li class="tf-sig is-${f.kind === 'synergy' ? 'good' : 'bad'}">${esc(f.text)}</li>`).join('')}</ul>
  </div>` : '';

  let modeBlocks = '';
  if (audit.mode === 'parlay') {
    const t = Number.isFinite(audit.jointProb) ? `<div class="tail-fade-section">
      <h3>The ticket</h3>
      <div class="tf-ticket">
        <span>Combined <strong>${esc(formatAmerican(audit.combinedAmerican))}</strong></span>
        <span>Lands <strong>${(audit.jointProb * 100).toFixed(1)}%</strong></span>
        <span>EV <strong>${(audit.ev * 100).toFixed(1)}%</strong></span>
        <span>Kelly <strong>${(audit.kelly * 100).toFixed(2)}%</strong></span>
      </div>
      <p class="tf-group-note">Joint probability assumes the legs are independent. Any correlation flagged above moves the real number off it — synergy upward, cannibalization downward.</p>
    </div>` : '';
    // The question a bettor holding a built slip is actually asking: not
    // "is this good" but "what should I play out of it". Every rung is
    // priced, because the cost of each extra leg is the invisible part —
    // a ten-leg is worse than the same handicapping in three not because
    // the picks got worse but because ten prices' worth of hold compounds.
    const s = audit.suggestion;
    const cut = s && s.ladder.length ? `<div class="tail-fade-section is-suggestion">
      <h3>Cut it down to</h3>
      <p class="tf-group-note">Your ${audit.reads.length} legs pay
        ${esc(formatAmerican(audit.combinedAmerican))} and land ${(audit.jointProb * 100).toFixed(1)}% of the time.
        Each leg you drop takes a price&rsquo;s worth of the book&rsquo;s hold out of the ticket:</p>
      <table class="tf-ladder">
        <thead><tr><th>Ticket</th><th>Pays</th><th>Lands</th><th>EV</th></tr></thead>
        <tbody>${s.ladder.map((r) => `<tr class="${r.size === s.size ? 'is-pick' : ''}">
          <td>${r.size} leg${r.size === 1 ? '' : 's'}${r.size === s.size ? ' <span class="tf-ladder-flag">best cut</span>' : ''}</td>
          <td>${esc(formatAmerican(r.combinedAmerican))}</td>
          <td>${(r.jointProb * 100).toFixed(1)}%</td>
          <td class="${r.ev >= 0 ? 'is-good' : 'is-bad'}">${(r.ev * 100).toFixed(1)}%</td>
        </tr>`).join('')}
        <tr class="is-posted"><td>${audit.reads.length} legs <span class="tf-ladder-flag">as posted</span></td>
          <td>${esc(formatAmerican(audit.combinedAmerican))}</td>
          <td>${(audit.jointProb * 100).toFixed(1)}%</td>
          <td class="is-bad">${(audit.ev * 100).toFixed(1)}%</td></tr>
        </tbody>
      </table>
      <p class="tf-keep"><strong>Keep:</strong> ${s.keep.map((r) => esc(r.leg.selection)).join(', ')}</p>
      ${s.drop.length ? `<p class="tf-drop"><strong>Drop:</strong> ${s.drop.map((r) => esc(r.leg.selection)).join(', ')}</p>` : ''}
      ${s.keep.every((r) => isFadeSide(r.verdict)) ? `<p class="tf-group-note tf-honest">
        This is the least bad version of your ticket, not a good one. Every leg here is priced at
        the hold, so every combination of them is negative too — the cut bleeds
        ${Number.isFinite(s.evGain) ? `${(s.evGain * 100).toFixed(1)} points` : 'less'}, it does not turn a
        fade into a take. Betting the top leg straight bleeds least of all.</p>` : ''}
    </div>` : '';

    // Anchors answer "what is most likely to land", which is NOT the same
    // question as "what should I keep" and does not always give the same
    // legs. Parlay expectation depends only on each leg's own expectation,
    // so the cut above maximises it by taking the best-priced legs;
    // probability drives how often the ticket actually hits. Where the two
    // lists disagree, that disagreement is the useful part, so it is named
    // rather than smoothed over.
    const anchorsNotKept = (audit.anchors ?? []).filter((r) => !s?.keep?.includes(r));
    const anchorBlock = audit.anchors?.length ? `<div class="tail-fade-section">
      <h3>Anchors <span class="tf-count">${audit.anchors.length}</span></h3>
      <p class="tf-group-note">The legs most likely to actually land, filtered to ones not priced badly enough to be
      why the ticket is bad. ${anchorsNotKept.length ? `Note these are not all in the cut above — expectation depends
      on each leg&rsquo;s price, hit rate depends on its probability, and the two do not pick the same legs. Swap
      ${anchorsNotKept.map((r) => esc(r.leg.selection)).join(' or ')} in if you would rather the ticket landed more
      often than paid more.` : 'All of them are in the cut above.'}</p>
      <ul class="tf-group-list">${audit.anchors.map((r) =>
        `<li><strong>${esc(r.leg.selection)}</strong>
          <span class="tf-rank-score">${(r.pFair * 100).toFixed(0)}% to land</span>
          <span class="tf-leg-verdict ${tailFadeTone(r.verdict)}">${esc(r.verdict)}</span></li>`).join('')}</ul>
    </div>` : `<div class="tail-fade-section">
      <h3>Anchors</h3>
      <p class="tf-group-note">No leg here is both likely enough to land and priced well enough to build around —
      nothing on this slip is a lock. A ticket with no anchor is one where every leg is a coin you are paying to flip.</p>
    </div>`;

    modeBlocks = t + cut + anchorBlock
      + renderTailFadeGroup('Legs dragging the ticket down', audit.badLegs,
        'A parlay needs every leg, so these are what make it a fade. Drop them or bet the rest straight.')
      + renderTailFadeGroup('Legs worth keeping', audit.solidLegs,
        'These clear the bar on their own — worth betting straight even if the ticket as built is not.')
      + renderTailFadeGroup('Marginal legs', audit.marginalLegs,
        'Neither a take nor a fade on their own; inside a parlay they are dead weight.');
  } else {
    modeBlocks = renderTailFadeGroup('Bet these straight', audit.straights,
      'Each clears the bar this app takes its own picks at.')
      + (audit.suggestedTicket ? `<div class="tail-fade-section">
        <h3>Safe to parlay together</h3>
        <p class="tf-group-note">Different games, so no correlation between them — roughly ${(audit.suggestedTicket.jointProb * 100).toFixed(1)}% to land as a ${audit.suggestedTicket.legCount}-leg ticket at ${esc(formatAmerican(audit.suggestedTicket.combinedAmerican))}.</p>
        <ul class="tf-group-list">${audit.parlayable.slice(0, 4).map((r) =>
          `<li><strong>${esc(r.leg.selection)}</strong></li>`).join('')}</ul>
      </div>` : '')
      + renderTailFadeGroup('Marginal', audit.marginal, 'Playable but not recommended — no real edge either way.')
      + renderTailFadeGroup('Avoid', audit.avoid, 'These grade below the bar. Leave them off.');
  }

  el.tailFadeResult.innerHTML = `
    <div class="tail-fade-verdict ${tone}">
      <span class="tail-fade-badge">${esc(audit.verdict)}</span>
      ${confidenceBlock}
    </div>
    <p class="tf-mode-note">Graded as ${audit.mode === 'parlay' ? 'one parlay ticket — it needs every leg' : 'a slate of separate bets — each leg stands alone'}.</p>
    <div class="tail-fade-section">
      <h3>Executive summary</h3>
      <p class="tail-fade-summary">${esc(audit.summary)}</p>
      ${noTake}
    </div>
    ${modeBlocks}
    ${strongest}
    ${findings}
    ${legCards}
    ${audit.unmatchedCount > 0 && audit.verdict !== NO_READ ? `<p class="tail-fade-mock-note">
      ${audit.unmatchedCount} leg${audit.unmatchedCount === 1 ? '' : 's'} couldn't be matched to a market on the
      current board and ${audit.unmatchedCount === 1 ? 'is' : 'are'} not covered by this verdict.
    </p>` : ''}`;
}

async function handleTailFadeImage(file) {
  if (!file) return;
  tailFade.busy = true;
  refreshTailFadeAuditState();
  tailFade.imageName = file.name || 'pasted image';

  const url = URL.createObjectURL(file);
  el.tailFadePreview.hidden = false;
  el.tailFadePreview.innerHTML = `
    <img src="${url}" alt="Uploaded bet slip">
    <p class="tail-fade-preview-name">${esc(tailFade.imageName)}</p>`;

  showTailFadeLoading('Reading the bet slip…');
  try {
    const extraction = await extractLegsFromImage(file);
    tailFade.legs = extraction.legs ?? [];
    tailFade.extractionNote = extraction.note || '';

    if (!tailFade.legs.length) {
      renderTailFadeLegs();
      // A slip the reader genuinely could not parse is not an error state —
      // it is an answer, and the reader's own reason for it is more useful
      // than any message this function could invent.
      showTailFadeError(tailFade.extractionNote || 'No bet legs were readable in that image.');
      return;
    }

    // A parlay screenshot usually names a combined price rather than each
    // leg's own. Treating a multi-leg slip as one ticket matches what the
    // user is actually holding.
    if (tailFade.legs.length > 1 && extraction.slipType !== 'SINGLE') {
      setTailFadeShape(MODE_PARLAY);
    }

    enrichTailFadeLegPrices();
    renderTailFadeLegs();

    // Drop a parlay in and it analyses — no second click. The whole point of
    // the image route is that the user has already done their input by
    // taking the screenshot; making them press Audit afterwards adds a step
    // to the one path that was supposed to have none.
    await runTailFadeAudit();
  } catch (error) {
    tailFade.legs = [];
    tailFade.extractionNote = '';
    renderTailFadeLegs();
    showTailFadeError(error.message || 'Could not read that image.');
  } finally {
    tailFade.busy = false;
    refreshTailFadeAuditState();
  }
}

/**
 * Run the audit over whatever legs are currently loaded.
 *
 * Extracted from the Audit button's own handler so the image route can chain
 * straight into it: two callers running the same analysis through two code
 * paths is how they drift apart.
 */
async function runTailFadeAudit() {
  if (!tailFade.legs.length) return;
  showTailFadeLoading('Auditing the bet…');
  enrichTailFadeLegPrices();
  renderTailFadeLegs();
  // Synchronous and local — it reads the board and our own posted picks,
  // both already in memory. The brief delay is only so the loading state is
  // visible rather than flashing; there is no service being called.
  await new Promise((r) => setTimeout(r, 250));
  renderTailFadeResult(auditLegs(tailFade.legs, {
    postedPicks,
    candidates: state.candidates ?? [],
    mode: tailFade.shape,
  }));
}

function setTailFadeOpen(open) {
  setAsideOpen(el.tailFadePanel, el.tailFadeToggle, open, {
    focusEl: el.tailFadeClose,
    onOpen: () => {
      if (tailFade.mode === 'slate') populateTailFadeSlateOptions();
    },
  });
}

el.tailFadeToggle?.addEventListener('click', () => {
  setTailFadeOpen(el.tailFadePanel.hidden);
});
el.tailFadeClose?.addEventListener('click', () => setTailFadeOpen(false));

el.tailFadePanel?.addEventListener('click', (event) => {
  const modeBtn = event.target.closest('[data-tf-mode]');
  if (modeBtn) setTailFadeMode(modeBtn.dataset.tfMode);
  const shapeBtn = event.target.closest('[data-tf-shape]');
  if (shapeBtn) setTailFadeShape(shapeBtn.dataset.tfShape);
});

el.tailFadeText?.addEventListener('input', () => {
  tailFade.legs = parseLegsFromText(el.tailFadeText.value);
  enrichTailFadeLegPrices();
  renderTailFadeLegs();
});

el.tailFadeSlatePick?.addEventListener('change', () => {
  const opts = el.tailFadeSlatePick._opts ?? [];
  const chosen = opts[Number(el.tailFadeSlatePick.value)];
  tailFade.legs = chosen
    ? [{ selection: chosen.selection, american: chosen.american, source: 'slate' }]
    : [];
  renderTailFadeLegs();
});

el.tailFadeDrop?.addEventListener('click', () => el.tailFadeFile.click());
el.tailFadeDrop?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    el.tailFadeFile.click();
  }
});
el.tailFadeFile?.addEventListener('change', () => handleTailFadeImage(el.tailFadeFile.files?.[0]));

['dragenter', 'dragover'].forEach((evt) => {
  el.tailFadeDrop?.addEventListener(evt, (e) => {
    e.preventDefault();
    el.tailFadeDrop.classList.add('is-dragging');
  });
});
['dragleave', 'drop'].forEach((evt) => {
  el.tailFadeDrop?.addEventListener(evt, (e) => {
    e.preventDefault();
    el.tailFadeDrop.classList.remove('is-dragging');
  });
});
el.tailFadeDrop?.addEventListener('drop', (e) => {
  handleTailFadeImage(e.dataTransfer?.files?.[0]);
});

// Paste anywhere while the drawer is open — a screenshot is almost always
// on the clipboard rather than saved to disk, so requiring a file picker
// would be the slower path for the common case. Scoped to the drawer being
// open so it never hijacks a paste into some other field on the page.
document.addEventListener('paste', (event) => {
  if (el.tailFadePanel?.hidden) return;
  const item = [...(event.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
  if (!item) return;
  event.preventDefault();
  setTailFadeMode('image');
  handleTailFadeImage(item.getAsFile());
});

el.tailFadeAudit?.addEventListener('click', async () => {
  if (!tailFade.legs.length || tailFade.busy) return;
  tailFade.busy = true;
  refreshTailFadeAuditState();
  try {
    await runTailFadeAudit();
  } catch (error) {
    showTailFadeError(error.message || 'Could not audit that bet.');
  } finally {
    tailFade.busy = false;
    refreshTailFadeAuditState();
  }
});

// Delegated rather than bound per-card: renderTailFadeResult replaces
// el.tailFadeResult's whole innerHTML on every audit, which would orphan
// any listener attached directly to a leg card.
el.tailFadeResult?.addEventListener('click', toggleTailFadeLegCard);

/* ---------------------------------------------------------------- */
/* Trends                                                            */
/* ---------------------------------------------------------------- */

/**
 * The Trends tab (docs/trends.js, worker/src/trends.js): every player-prop
 * line on the week's games with the player's real hit rate at that
 * number, laid out the way the prop research apps do it. The worker
 * builds the rows per league; this tab filters and sorts them — period,
 * side, markets, games, odds, sportsbooks, a minimum hit rate, a search —
 * and draws each row as the player, the game, the line, the best price,
 * the hit rate and the last-N bars. A tap opens the detail sheet: every
 * period with its rate, the chart with values and opponents, the game log
 * with finals, and every book's price on the line.
 */
/** This device's copy of the user's sportsbooks (the account's list wins when signed in). */
const TREND_BOOKS_KEY = 'pixelpick.trendBooks.v1';

const trendsState = {
  // No league chosen until the first load: the worker answers with the
  // first league that has rows, so the tab opens on whatever is on today.
  sport: null,
  // Last 20 by default (2026-10-27 direction): the hit rate the research
  // apps lead with, and the span the chart draws.
  period: 'l20',
  sort: { by: 'hitRate', dir: 'desc' },
  // Filters. An empty set means "everything", as the research apps read an
  // unchecked list.
  markets: new Set(),
  games: new Set(),
  // The user's sportsbooks, by registry id (docs/engine.js's SPORTSBOOKS)
  // or a feed key the registry doesn't list. Saved to the account
  // (persistTrendBooks) and to this device; the account's list wins.
  books: new Set((() => { try { const v = loadJSON(TREND_BOOKS_KEY, []); return Array.isArray(v) ? pricedBooks(v) : []; } catch { return []; } })()),
  odds: { min: null, max: null },
  minRate: 0,
  // The head-to-head floor, 0 to 1 in tenths: a line must have landed this often against today's opponent, whatever period is shown. 0 is off.
  h2hMin: 0,
  // Where the "last N" slider sits (5 to 20); kept while head to head or a season is shown, so the tile comes back where it was.
  lastN: 20,
  side: 'all',
  search: '',
  data: null,
  available: [],
  feed: null,       // the odds feed's last call (worker/src/odds.js's recordOddsDiag)
  sheet: null,     // { type, rowId? }
  detailPeriod: null,
  betMore: false,
};
/**
 * Every sport toggle reads the same way (2026-11-12 direction: "add this
 * selection highlighting to all tabs that have sport toggles"): the
 * league's icon, its name, and when it is on a filled chip with a tick.
 * sportIcon finds the icon whatever key a tab uses for the league; a
 * chip takes the class is-sport and chipTick when it is on.
 */
const SOCCER_LIVE_IDS = new Set(['ucl', 'epl', 'laliga', 'seriea', 'bundesliga', 'ligue1']);
const sportIcon = (key) => { const k = String(key ?? ''); return leagueIconSvg(k === 'tennis' || k === 'atp' || k === 'wta' ? 'atp' : k.startsWith('mma') || k === 'ufc' ? 'mma' : k.startsWith('soccer') || SOCCER_LIVE_IDS.has(k) ? 'soccer' : TREND_LEAGUE_ICON[k] ?? k); };
const chipTick = (on) => (on ? '<span class="league-chip-on" aria-hidden="true">✓</span>' : '');
const TREND_LEAGUE_ICON = { americanfootball_nfl: 'nfl', basketball_nba: 'nba', icehockey_nhl: 'nhl', soccer: 'soccer', soccer_epl: 'soccer', soccer_spain_la_liga: 'soccer', soccer_italy_serie_a: 'soccer', soccer_germany_bundesliga: 'soccer', soccer_france_ligue_one: 'soccer', soccer_uefa_champs_league: 'soccer' };
const SOCCER_TREND_KEYS = ['soccer_epl', 'soccer_spain_la_liga', 'soccer_italy_serie_a', 'soccer_germany_bundesliga', 'soccer_france_ligue_one'];
const TREND_LOGO_PATH = { americanfootball_nfl: 'nfl', basketball_nba: 'nba', icehockey_nhl: 'nhl' };
const trendTimeFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const trendDateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const PERIOD_LABEL = { h2h: 'H2H', l5: 'L5', l10: 'L10', l20: 'L20' };
const PERIOD_LONG = { h2h: 'Head to head', l5: 'Last 5', l10: 'Last 10', l20: 'Last 20' };
// The default: hit rate, highest first, so the 100% lines lead the tab.
const SORT_LABEL = { hitRate: 'By Hit Rate', odds: 'By Odds', date: 'By Event Date' };

/**
 * A season's name the way its league says it (2026-10-27 direction:
 * "season 26-27 and 25-26"): the NBA and NHL span two years and are keyed
 * by the first, so 2026 reads "2026-27"; an NFL season is one year.
 */
const TWO_YEAR_SEASON = new Set(['basketball_nba', 'icehockey_nhl', 'soccer', 'soccer_epl', 'soccer_spain_la_liga', 'soccer_italy_serie_a', 'soccer_germany_bundesliga', 'soccer_france_ligue_one']);
function seasonName(year, sportKey = trendsState.sport) {
  const y = Number(year);
  return TWO_YEAR_SEASON.has(sportKey) ? `${y}-${String(y + 1).slice(-2)}` : String(y);
}
/** The season under way and the one before it, by the calendar: a league's year starts in September. */
function defaultSeasons() {
  const d = new Date();
  const y = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
  return [y, y - 1];
}
/** Every season the rows carry, newest first — both default seasons when the rows carry none yet. */
function trendSeasons() {
  const rows = trendsState.data?.rows ?? [];
  const seen = new Set(rows.flatMap((r) => r.seasons ?? []));
  const seasons = [...seen].filter((y) => y > 0).sort((a, b) => b - a);
  return seasons.length ? seasons : defaultSeasons();
}
/** A "last N" period key's N (5 to 20), or null for any other key. */
const lastN = (key) => { const m = /^l(\d+)$/.exec(String(key ?? '')); return m ? Number(m[1]) : null; };
const periodLabel = (key) => PERIOD_LABEL[key] ?? (lastN(key) ? `L${lastN(key)}` : key.startsWith('s') ? seasonName(key.slice(1)) : key);
const periodLong = (key) => PERIOD_LONG[key] ?? (lastN(key) ? `Last ${lastN(key)}` : key.startsWith('s') ? `${seasonName(key.slice(1))} season` : key);
/** The dock's Period label: the period, and the head-to-head floor when one is set. */
const periodDockLabel = () => `${periodLong(trendsState.period)}${trendsState.h2hMin > 0 ? ` · H2H ${Math.round(trendsState.h2hMin * 100)}%+` : ''}`;
/**
 * The dock's Period button, drawn to fit a phone (2026-11-24, the owner, of "2026-27 season · H2H 100%+" on one line:
 * "the UI messed up": the bar ran off both sides of the screen). The period is the first line, a season by its years
 * alone; the head-to-head floor, when one is set, is a second, smaller line under it. The whole label is the button's title.
 */
function paintPeriodDock() {
  if (!el.trendsPeriodLabel) return;
  const key = trendsState.period;
  const main = key.startsWith('s') && !PERIOD_LONG[key] ? periodLabel(key) : periodLong(key);
  const floor = trendsState.h2hMin > 0 ? `H2H ${Math.round(trendsState.h2hMin * 100)}%+` : '';
  el.trendsPeriodLabel.innerHTML = `<span class="dock-main">${esc(main)}</span>${floor ? `<small class="dock-sub">${esc(floor)}</small>` : ''}`;
  el.trendsPeriodLabel.closest('button')?.setAttribute('title', `Period: ${periodDockLabel()}`);
}

/**
 * A row with stats for `period`. The worker stores L5, L10, L20, the
 * seasons and head to head; any other "last N" (the Period slider) is
 * read here from the row's series, the same way: pushes count for
 * neither side. Returns the row itself when it already has the period.
 */
function withPeriod(row, period) {
  if (row.periods?.[period]) return row;
  const n = lastN(period);
  if (!n) return row;
  const games = (row.series ?? []).slice(0, n);
  const flags = games.map((g) => g.hit).filter((f) => f !== null);
  const values = games.map((g) => g.value);
  const rate = flags.length ? Math.round((flags.reduce((a, f) => a + f, 0) / flags.length) * 1000) / 1000 : null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const stats = {
    rate, hits: flags.reduce((a, f) => a + f, 0), games: flags.length,
    avg: values.length ? Math.round((values.reduce((a, v) => a + v, 0) / values.length) * 10) / 10 : null,
    median: sorted.length ? Math.round((sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10 : null,
  };
  return { ...row, periods: { ...(row.periods ?? {}), [period]: stats }, rates: { ...(row.rates ?? {}), [period]: rate } };
}
const trendLogo = (sportKey, abbr) => {
  if (!abbr) return null;
  // Soccer logos sit under the club id (docs/team-logos.js's SOCCER_IDS), not the abbreviation.
  if (String(sportKey).startsWith('soccer_')) { const id = soccerTeamId(sportKey, abbr); return id ? `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png` : null; }
  return `https://a.espncdn.com/i/teamlogos/${TREND_LOGO_PATH[sportKey] ?? 'nfl'}/500/${String(abbr).toLowerCase()}.png`;
};
const rateTone = (v) => (v >= 0.7 ? 'is-hot' : v >= 0.5 ? 'is-warm' : 'is-cold');
const pct = (v) => `${Math.round(v * 100)}%`;
const teamAbbr = (name) => { const a = espnAbbr(trendsState.sport, name); return a ? a.toUpperCase() : String(name ?? '').split(' ').pop(); };
const sideWord = (side) => (side === 'over' ? 'Over' : 'Under');
/** A line as the cards print it: "Points Over 24.5", or for a yes-or-no prop the market alone ("Anytime Touchdown", "No First Basket"). */
const lineText = (r) => (r.yesNo ? `${r.side === 'over' ? '' : 'No '}${r.marketLabel ?? r.statLabel}` : `${r.marketLabel ?? r.statLabel} ${sideWord(r.side)} ${r.point}`);

/**
 * A sportsbook's mark for a price pill (2026-10-27 direction: the book's
 * logo in the pill): the book's favicon through Google's favicon service,
 * which the page's image policy allows, with the book's two-letter
 * monogram in its brand colour behind it when the image fails to load
 * (see trendImageFallback). An unlisted book gets the monogram only.
 */
/**
 * The price pill is a link: to the book's slip with this exact line on it
 * when the feed carried a deep link for the book (2026-10-27 direction:
 * "when I click the odds, import the slip to my book"), else to the
 * book's front door. Opens in a new tab; a tap on it never opens the
 * card's detail sheet.
 */
/**
 * A PrizePicks goblin or demon in the price's place (2026-11-28, the owner: "PrizePicks goblins are not on the
 * website. Can we fix this"). It has no price of its own, it changes what the whole lineup pays, so the pill says
 * what it is and opens the pick at PrizePicks.
 */
function pickemPill(kind, link) {
  const w = PICKEM_WORDS[kind] ?? PICKEM_WORDS.alt;
  const href = link ?? SPORTSBOOKS.prizepicks?.url ?? 'https://app.prizepicks.com/';
  return `<a class="trend-price is-pickem is-${esc(kind)} ${link ? 'is-slip' : ''}" href="${escUrl(href)}" target="_blank" rel="noopener" title="${esc(w.note)}" data-price-link>${bookBadge('prizepicks', 'PrizePicks')}${esc(w.label)}</a>`;
}
/** Whether PrizePicks is among the books the Trends tab is showing (every book, when none is chosen). */
const pickemWanted = () => !trendsState.books.size || trendsState.books.has('prizepicks');
/** The same, as a small tag under a line that shows a sportsbook's price. */
function pickemTag(row) {
  if (!row.pickem || row.pickemShown || !pickemWanted()) return '';
  const kind = pickemOf(row).kind;
  const w = PICKEM_WORDS[kind] ?? PICKEM_WORDS.alt;
  return `<span class="pickem-tag is-${esc(kind)}" title="${esc(w.note)}">PrizePicks ${esc(w.label)}</span>`;
}

function pricePill(bookKey, bookName, american, link) {
  const id = bookIdFor(bookKey);
  const href = link ?? (id ? SPORTSBOOKS[id]?.url : null);
  const inner = `${bookBadge(bookKey, bookName)}${esc(formatAmerican(american))}`;
  if (!href) return `<span class="trend-price" title="${esc(bookName ?? '')}">${inner}</span>`;
  return `<a class="trend-price ${link ? 'is-slip' : ''}" href="${escUrl(href)}" target="_blank" rel="noopener" title="${esc(link ? `Open this line on your ${bookName} slip` : `Open ${bookName}`)}" data-price-link>${inner}</a>`;
}

function bookBadge(bookKey, bookName, cls = 'book-badge') {
  const id = bookIdFor(bookKey);
  const meta = id ? SPORTSBOOKS[id] : null;
  const name = meta?.name ?? bookName ?? bookKey ?? '';
  const mono = String(name).replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
  const color = meta?.color ?? '#8892a6';
  let logo = '';
  try {
    if (meta?.url) logo = `<img class="book-logo" src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(new URL(meta.url).hostname)}&amp;sz=64" alt="" width="18" height="18" loading="lazy" data-mono="${esc(mono)}">`;
  } catch { logo = ''; }
  return `<span class="${cls}" style="--book:${esc(color)};color:${onColour(color)}" title="${esc(name)}">${logo || esc(mono)}</span>`;
}
/** The text colour that reads on a solid colour: near-black or white, whichever has the higher contrast (WCAG's formula). */
function onColour(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return '#fff';
  const lin = (i) => { const v = parseInt(m[1].slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const l = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
  return (1.05) / (l + 0.05) >= (l + 0.05) / 0.05 ? '#fff' : '#06120a';
}

async function loadTrends({ force = false } = {}) {
  if (!el.trendsBody || !CONFIG.WORKER_URL) return;
  if (trendsState.sport === 'tennis') { renderTrendLeagues(); await loadTennisTrends({ force }); return; }
  if (trendsState.data && !force && trendsState.data.sportKey === trendsState.sport) { renderTrends(); return; }
  // One read at a time per league: the boot opens the tab and then, with the account's settings in, asks again, and
  // the second ask rides the first rather than fetching and drawing the whole board twice.
  const wanted = trendsState.sport ?? '';
  if (trendsInflight && trendsInflight.sport === wanted && !force) return trendsInflight.promise;
  const promise = readTrends({ force }).finally(() => { if (trendsInflight?.promise === promise) trendsInflight = null; });
  trendsInflight = { sport: wanted, promise };
  return promise;
}
let trendsInflight = null;
async function readTrends({ force }) {
  showLoading(el.trendsStatus, 'Loading trends…');
  try {
    // The first board was asked for in the head, before this file had loaded (docs/early.js); that answer is taken once.
    const early = !force && !trendsState.sport ? globalThis.ppEarly?.trends : null;
    if (globalThis.ppEarly) globalThis.ppEarly.trends = null;
    let body = early ? await early.catch(() => null) : null;
    if (!body?.trends) {
      const url = new URL('/trends', CONFIG.WORKER_URL);
      if (trendsState.sport) url.searchParams.set('sport', trendsState.sport);
      // This tab alone is sent PrizePicks' goblins and demons on numbers no sportsbook prices (worker/src/trends.js getTrends).
      url.searchParams.set('pickem', '1');
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      body = await res.json();
    }
    trendsState.data = body.trends ?? null;
    // The worker shares one game series per player and stat; each line
    // gets its own copy back here, hit flags for its number and side.
    if (trendsState.data?.rows) trendsState.data.rows = attachSeries(trendsState.data.rows, trendsState.data.logs);
    trendsState.available = body.available ?? [];
    trendsState.feed = body.feed ?? null;
    trendsState.sport = trendsState.data?.sportKey ?? trendsState.sport;
    renderTrendLeagues();
    renderTrends();
  } catch {
    el.trendsStatus.textContent = "Couldn't reach the odds feed.";
  }
}

/** The league chips when the worker has not answered yet (a first open on tennis). */
const TREND_DEFAULT_LEAGUES = [['basketball_nba', 'NBA'], ['americanfootball_nfl', 'NFL'], ['icehockey_nhl', 'NHL'], ['soccer', 'Soccer']].map(([sportKey, title]) => ({ sportKey, title, rows: null }));
function renderTrendLeagues() {
  if (!el.trendsLeagues) return;
  // Tennis (2026-11-06: "under trends, I'd like to be able to find lines for aces, games won etc.") sits with the leagues; its lines come from /tennis/trends.
  const leagues = [...(trendsState.available.length ? trendsState.available : TREND_DEFAULT_LEAGUES), { sportKey: 'tennis', title: 'Tennis', rows: tennisTrendsState.data?.players?.length ?? null }];
  el.trendsLeagues.innerHTML = leagues.map((a) => `
    <button type="button" class="league-chip is-sport ${a.sportKey === trendsState.sport ? 'is-active' : ''} ${a.rows ? '' : 'is-off-season'}"
            data-trends-league="${esc(a.sportKey)}" aria-pressed="${a.sportKey === trendsState.sport ? 'true' : 'false'}"
            title="${a.rows ? `${a.rows} ${a.sportKey === 'tennis' ? 'players' : 'lines'}` : a.sportKey === 'tennis' ? 'Every player on both tours' : 'No lines yet'}">
      ${sportIcon(a.sportKey)}<span class="league-chip-label">${esc(a.title)}</span>${chipTick(a.sportKey === trendsState.sport)}
    </button>`).join('');
}

/** The price a row shows under the current sportsbook filter: the best among the chosen books. */
/** Whether a quote's book is one the user chose — by registry id, or by the feed's own key for an unlisted book. */
const bookChosen = (bookKey) => trendsState.books.has(bookIdFor(bookKey) ?? bookKey) || trendsState.books.has(bookKey);

/** The price a row shows: the best on offer among the user's books (every book when none is chosen), whatever order the quotes arrived in. */
function trendQuote(row) {
  const quotes = row.quotes ?? [{ american: row.american, decimal: row.decimal, book: row.book, bookKey: row.bookKey, link: row.link ?? null }];
  const pool = trendsState.books.size ? quotes.filter((q) => bookChosen(q.bookKey)) : quotes;
  const best = bestQuote(pool.filter((q) => Number.isFinite(q?.american) || Number.isFinite(q?.decimal)));
  if (best) return best;
  // None of the chosen books prices this number, and PrizePicks has it as a goblin or demon: the line shows by its kind, with no price.
  if (row.pickem && pickemWanted()) return { american: null, decimal: null, book: 'PrizePicks', bookKey: 'prizepicks', link: row.pickem.link ?? null, pickem: pickemOf(row).kind };
  return null;
}

/**
 * Save the user's sportsbooks: to this device at once, and to the account
 * (one PUT, coalesced) when signed in — so the same books apply on every
 * device, and the tab opens already filtered to them.
 */
let trendBooksPushTimer = null;
function persistTrendBooks() {
  const list = [...trendsState.books];
  saveJSON(TREND_BOOKS_KEY, list);
  const headers = settingsHeaders();
  if (!headers || !CONFIG.WORKER_URL) return;
  clearTimeout(trendBooksPushTimer);
  trendBooksPushTimer = setTimeout(() => {
    fetch(new URL('/settings', CONFIG.WORKER_URL), {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ trendBooks: list }),
    }).catch(() => { /* the device copy stands; the next change retries */ });
  }, 600);
}

/** The rows the controls leave standing, in the chosen order. */
function visibleTrendRows() {
  const rows = trendsState.data?.rows ?? [];
  const p = trendsState.period;
  const q = trendsState.search.trim().toLowerCase();
  const { min, max } = trendsState.odds;
  const kept = [];
  const now = Date.now();
  for (const r of rows) {
    // A game stays through play and leaves once it is over (four hours
    // after tip-off), whatever the stored rows still carry.
    if (Number.isFinite(r.commenceMs) && r.commenceMs + 4 * 3.6e6 < now) continue;
    if (trendsState.side !== 'all' && r.side !== trendsState.side) continue;
    if (trendsState.markets.size && !trendsState.markets.has(r.statKey)) continue;
    if (trendsState.games.size && !trendsState.games.has(r.eventId)) continue;
    const quote = trendQuote(r);
    if (!quote) continue;
    // A goblin or demon has no price to hold against an odds range.
    if ((Number.isFinite(min) || Number.isFinite(max)) && !Number.isFinite(quote.american)) continue;
    if (Number.isFinite(min) && quote.american < min) continue;
    if (Number.isFinite(max) && quote.american > max) continue;
    const rr = withPeriod(r, p);
    const rate = rr.rates?.[p];
    if (!Number.isFinite(rate)) continue;
    if (rate < trendsState.minRate - 1e-9) continue;
    if (trendsState.h2hMin > 0) {
      const h2h = r.periods?.h2h;
      if (!h2h || !h2h.games || !(h2h.rate >= trendsState.h2hMin - 1e-9)) continue;
    }
    if (q && !`${r.playerName} ${r.team ?? ''} ${r.home} ${r.away} ${r.marketLabel}`.toLowerCase().includes(q)) continue;
    kept.push({ ...rr, american: quote.american, decimal: quote.decimal, book: quote.book, bookKey: quote.bookKey, link: quote.link ?? null, pickemShown: quote.pickem ?? null });
  }
  return sortTrends(kept, { window: p, by: trendsState.sort.by, dir: trendsState.sort.dir });
}

function activeFilterCount() {
  return (trendsState.markets.size ? 1 : 0) + (trendsState.games.size ? 1 : 0) + (trendsState.books.size ? 1 : 0)
    + (Number.isFinite(trendsState.odds.min) || Number.isFinite(trendsState.odds.max) ? 1 : 0) + (trendsState.minRate > 0 ? 1 : 0) + (trendsState.h2hMin > 0 ? 1 : 0) + (trendsState.side !== 'all' ? 1 : 0);
}

function avatarHtml(row, cls = 'trend-avatar') {
  const badge = row.team ? `<img class="trend-team-badge" src="${esc(trendLogo(row.sportKey, row.team))}" alt="" loading="lazy">` : '';
  const initials = row.playerName.split(' ').map((w) => w[0]).join('').slice(0, 2);
  const img = row.headshot
    ? `<img class="trend-headshot" src="${esc(row.headshot)}" alt="" loading="lazy" data-initials="${esc(initials)}">`
    : `<span class="trend-initials">${esc(initials)}</span>`;
  return `<span class="${cls}">${img}${badge}</span>`;
}

function periodCount(period) {
  return lastN(period) ?? 20;
}

/** The games a period draws: the last N, this opponent only, or one season. */
function periodSeries(row, period) {
  const s = row.series ?? [];
  if (period === 'h2h') return s.filter((g) => g.opponent && row.opponent && g.opponent.toUpperCase() === row.opponent.toUpperCase());
  if (period.startsWith('s')) return s.filter((g) => String(g.season) === period.slice(1));
  return s.slice(0, periodCount(period));
}

function renderTrendBars(row, period, { height = 44, cls = 'trend-bars' } = {}) {
  const series = periodSeries(row, period).slice().reverse(); // oldest left, most recent right
  if (!series.length) return `<div class="${cls}"></div>`;
  const max = Math.max(row.point, ...series.map((s) => s.value), 1);
  const lineTop = 100 - Math.min(100, (row.point / max) * 100);
  return `<div class="${cls}" style="height:${height}px" role="img" aria-label="${esc(series.map((s) => s.value).join(', '))}">
    <span class="trend-line-mark" style="top:${lineTop.toFixed(1)}%"></span>
    ${series.map((s) => `<span class="trend-bar ${s.hit === 1 ? 'is-hit' : s.hit === null ? 'is-push' : 'is-miss'}" style="height:${Math.max(6, (s.value / max) * 100).toFixed(1)}%" title="${esc(`${s.value} ${s.atVs ?? ''} ${s.opponent ?? ''}`.trim())}"></span>`).join('')}
  </div>`;
}

/** A small tag when the player is on the injury report: orange for questionable or day to day, red for out or doubtful. */
function injuryTag(injury) {
  if (!injury?.level) return '';
  return `<span class="injury-tag is-${esc(injury.level)}" title="${esc(injury.detail ? `${injury.status}: ${injury.detail}` : injury.status)}">${esc(injury.status)}${injury.detail ? ` · ${esc(injury.detail)}` : ''}</span>`;
}
/** The detail sheet's banner for the same: the player, his status and the detail. */
function injuryBanner(name, injury) {
  if (!injury?.level) return '';
  return `<div class="injury-banner is-${esc(injury.level)}"><span class="injury-banner-icon" aria-hidden="true">⚠</span><div><strong>${esc(name)}</strong> <span class="injury-status">${esc(injury.status)}</span>${injury.detail ? `<div class="injury-detail">${esc(injury.detail)}</div>` : ''}</div></div>`;
}

function renderTrendCard(row) {
  const rate = row.rates[trendsState.period];
  // The card opens on a press anywhere; for a keyboard and a screen reader the way in is the button on the player and line
  // (2026-12-28, the accessibility pass: a card that is itself a button cannot hold the price link inside it).
  return `<article class="trend-card" data-trend-id="${esc(row.id)}">
    <div class="trend-head">
      ${avatarHtml(row)}
      <span class="trend-game"><strong>${esc(teamAbbr(row.away))} @ ${esc(teamAbbr(row.home))}</strong><span class="trend-dot"></span>${row.commenceMs <= Date.now() ? '<span class="trend-live">Live</span>' : esc(trendTimeFmt.format(new Date(row.commenceMs)))}</span>
    </div>
    <div class="trend-main">
      <div>
        <button type="button" class="card-open" title="See the game log and every book's price"><span class="trend-player">${esc(row.playerName)}${row.team ? `<small>${esc(row.team)}</small>` : ''}${String(row.sportKey).startsWith('soccer_') ? `<span class="trend-league">${esc(SPORT_SHORT[row.sportKey] ?? row.sportTitle ?? '')}</span>` : ''}</span>
        <span class="trend-line">${esc(lineText(row))}</span></button>
        ${injuryTag(row.injury)}${pickemTag(row)}
      </div>
      ${row.pickemShown ? pickemPill(row.pickemShown, row.link) : pricePill(row.bookKey, row.book, row.american, row.link)}
    </div>
    <div class="trend-rate-row">
      <span class="trend-rate ${rateTone(rate)}">${pct(rate)}<small>${esc(periodLabel(trendsState.period))}</small></span>
      ${renderTrendBars(row, trendsState.period)}
      <span class="trend-expand" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
    </div>
  </article>`;
}

function renderTrends() {
  if (!el.trendsBody) return;
  const dock = document.querySelector('.trends-dock');
  if (dock) dock.hidden = trendsState.sport === 'tennis';
  if (trendsState.sport === 'tennis') return renderTennisTrends();
  const data = trendsState.data;
  paintPeriodDock();
  el.trendsSortLabel.textContent = SORT_LABEL[trendsState.sort.by];
  const n = activeFilterCount();
  el.trendsFilterCount.hidden = n === 0;
  el.trendsFilterCount.textContent = String(n);
  // The odds feed refusing calls (a spent monthly quota, a bad key) is
  // the one reason this tab can go dark with the build itself healthy —
  // it says so, in the feed's own words, rather than "no lines yet".
  const feed = trendsState.feed;
  const feedDown = feed && feed.ok === false
    ? `The odds feed refused its last call at ${esc(trendTimeFmt.format(new Date(feed.at ?? Date.now())))} (HTTP ${esc(String(feed.status))}${feed.detail ? `: ${esc(String(feed.detail).replace(/[{}"]/g, ' ').slice(0, 120))}` : ''}). The build tries again every 15 minutes; a new key is picked up on the next try.`
    : null;
  if (!data || !data.builtAt || (feedDown && !data.rows?.length)) {
    el.trendsStatus.textContent = feedDown
      ?? (data?.lastError
        ? `The last Trends build failed — ${data.lastError}`
        : 'No lines for this league yet. They show up once the books post them.');
    el.trendsBody.innerHTML = '';
    return;
  }
  const rows = visibleTrendRows();
  const built = new Date(data.builtAt);
  // The worker builds a few games per 15-minute tick, so a big slate
  // fills in over an hour or so: say how many games are still coming.
  const pending = data.pending ? ` · ${data.pending} more game${data.pending === 1 ? '' : 's'} building` : '';
  const week = data.sportKey === 'americanfootball_nfl' ? ` · Week ${nflWeek()}` : '';
  el.trendsStatus.innerHTML = `${rows.length} of ${data.rows.length} lines · ${data.games} ${esc(data.title)} game${data.games === 1 ? '' : 's'}${esc(week)}${pending} · lines as of ${esc(trendTimeFmt.format(built))}`;
  el.trendsBody.innerHTML = rows.length
    ? rows.slice(0, 150).map(renderTrendCard).join('')
    : `<p class="empty">Nothing clears those filters. Open Filters and loosen one, or change the period.</p>`;
}

/* ---- Sheets ---------------------------------------------------- */

const SHEET_ICON = {
  ufc: '',
  filters: '<svg viewBox="0 0 24 24"><path d="M4 8h10M18 8h2M4 16h2M10 16h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="8" r="2.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="16" r="2.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  markets: '<svg viewBox="0 0 24 24"><path d="M4 9l1.5-4h13L20 9M4 9v10h16V9M4 9h16M9 19v-5h6v5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  games: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  odds: '<svg viewBox="0 0 24 24"><path d="M12 3l3 6 6 3-6 3-3 6-3-6-6-3 6-3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  books: '<svg viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 8V5h6v3M3 13h18" stroke="currentColor" stroke-width="2"/></svg>',
  minrate: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8v4l3 2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  period: '<svg viewBox="0 0 24 24"><path d="M3 17l5-6 4 3 5-8 4 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  sort: '<svg viewBox="0 0 24 24"><path d="M4 7h16M7 12h10M10 17h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  side: '<svg viewBox="0 0 24 24"><path d="M12 4v16M6 9l6-5 6 5M6 15l6 5 6-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const sheetHead = (type, title) => `<div class="sheet-grip"></div><div class="sheet-bar">${(trendsState.sheetStack ?? []).length ? '<button type="button" class="sheet-back" data-sheet-back aria-label="Back">‹ Back</button>' : '<span></span>'}<button type="button" class="sheet-x" data-sheet-close aria-label="Close">×</button></div><h2 class="sheet-title" id="trendsSheetTitle">${SHEET_ICON[type] ?? ''}${esc(title)}</h2>`;
const sheetClose = () => `<button type="button" class="sheet-close" data-sheet-close>Close</button>`;
const checkRow = (name, value, checked, main, right = '') => `<label class="sheet-row"><input type="checkbox" name="${name}" value="${esc(value)}" ${checked ? 'checked' : ''}><span class="row-main">${main}</span>${right ? `<span class="row-right">${right}</span>` : ''}</label>`;

function openTrendsSheet(type, extra = {}) {
  trendsState.sheet = { type, ...extra };
  renderTrendsSheet();
}
function closeTrendsSheet() {
  trendsState.sheet = null;
  trendsState.sheetStack = [];
  el.trendsSheet.hidden = true;
  el.trendsScrim.hidden = true;
  el.trendsSheet.classList.remove('is-full');
  document.body.style.overflow = '';
}

function renderTrendsSheet() {
  const sheet = trendsState.sheet;
  if (!sheet) return closeTrendsSheet();
  const rows = trendsState.data?.rows ?? [];
  let html = '';
  let full = false;
  if (sheet.type === 'filters') {
    const tile = (type, label, state) => `<button type="button" class="sheet-tile ${state ? 'is-set' : ''}" data-sheet-open="${type}"><span class="tile-icon">${SHEET_ICON[type]}</span><span class="tile-label">${label}</span><span class="tile-state">${esc(state || 'All')}</span></button>`;
    const oddsState = Number.isFinite(trendsState.odds.min) || Number.isFinite(trendsState.odds.max)
      ? `${Number.isFinite(trendsState.odds.min) ? formatAmerican(trendsState.odds.min) : 'any'} to ${Number.isFinite(trendsState.odds.max) ? formatAmerican(trendsState.odds.max) : 'any'}` : '';
    html = `${sheetHead('filters', 'Filters')}
      <div class="sheet-tiles">
        ${tile('markets', 'Markets', trendsState.markets.size ? `${trendsState.markets.size} chosen` : '')}
        ${tile('games', 'Games', trendsState.games.size ? `${trendsState.games.size} chosen` : '')}
        ${tile('odds', 'Odds', oddsState)}
        ${tile('books', 'Sportsbooks', trendsState.books.size ? `${trendsState.books.size} chosen` : '')}
        ${tile('minrate', 'Period Hit Rate', trendsState.minRate ? `${Math.round(trendsState.minRate * 100)}%+` : '')}
        ${tile('side', 'Side', trendsState.side === 'all' ? '' : sideWord(trendsState.side))}
      </div>
      <div class="sheet-actions"><button type="button" class="sheet-pill" data-filters-reset>Reset all</button></div>
      ${sheetClose()}`;
  } else if (sheet.type === 'markets') {
    const stats = new Map();
    for (const r of rows) stats.set(r.statKey, r.marketLabel ?? r.statLabel);
    html = `${sheetHead('markets', 'Markets')}<div class="sheet-list">${[...stats.entries()].map(([k, label]) => checkRow('market', k, trendsState.markets.has(k), esc(label))).join('')}</div>
      <div class="sheet-actions"><button type="button" class="sheet-pill" data-select-all="market">${trendsState.markets.size ? 'Clear' : 'Select all'}</button></div>${sheetClose()}`;
  } else if (sheet.type === 'games') {
    const games = new Map();
    for (const r of rows) if (!games.has(r.eventId)) games.set(r.eventId, r);
    const list = [...games.values()].sort((a, b) => a.commenceMs - b.commenceMs);
    html = `${sheetHead('games', 'Games')}<div class="sheet-list">${list.map((g) => checkRow('game', g.eventId, trendsState.games.has(g.eventId),
      `<span class="row-logos"><img src="${esc(trendLogo(g.sportKey, teamAbbr(g.away)))}" alt=""><img src="${esc(trendLogo(g.sportKey, teamAbbr(g.home)))}" alt=""></span><b>${esc(teamAbbr(g.away))} @ ${esc(teamAbbr(g.home))}</b>`,
      esc(trendTimeFmt.format(new Date(g.commenceMs))))).join('')}</div>
      <div class="sheet-actions"><button type="button" class="sheet-pill" data-select-all="game">${trendsState.games.size ? 'Clear' : 'Select all'}</button></div>${sheetClose()}`;
  } else if (sheet.type === 'odds') {
    const prices = rows.map((r) => r.american).filter(Number.isFinite).sort((a, b) => a - b);
    // The histogram and the two handles share one scale: the log of the
    // decimal price between the 1st and 99th percentile prices, so the
    // crowd between -400 and +300 is spread out and a lone -10000 or
    // +10000 alternate line sits in the end bin instead of pushing
    // everything else into a corner. The ends still mean "any".
    const pct = (q) => prices[Math.min(prices.length - 1, Math.floor(q * prices.length))];
    const lo = Math.min(-410, prices.length ? pct(0.01) : -410); const hi = Math.max(400, prices.length ? pct(0.99) : 400);
    const scale = oddsScale(lo, hi);
    const bins = 24; const step = 1 / bins;
    const counts = Array.from({ length: bins }, () => 0);
    for (const p of prices) counts[Math.min(bins - 1, Math.floor(scale.pos(p) / step))]++;
    const top = Math.max(1, ...counts);
    const { min, max } = trendsState.odds;
    const loPos = Number.isFinite(min) ? scale.pos(min) : 0;
    const hiPos = Number.isFinite(max) ? scale.pos(max) : 1;
    html = `${sheetHead('odds', 'Odds')}
      <div class="odds-fields">
        <label class="odds-field"><span>Minimum odds</span><input id="trendsOddsMin" type="number" step="5" placeholder="${esc(formatAmerican(lo))}" value="${Number.isFinite(min) ? min : ''}"></label>
        <label class="odds-field"><span>Maximum odds</span><input id="trendsOddsMax" type="number" step="5" placeholder="${esc(formatAmerican(hi))}" value="${Number.isFinite(max) ? max : ''}"></label>
      </div>
      <div class="odds-hist">${counts.map((c, i) => { const a = i * step; const b = a + step; const inRange = b >= loPos && a <= hiPos; return `<span class="${inRange ? 'is-in' : ''}" style="height:${Math.max(2, (c / top) * 100)}%"></span>`; }).join('')}</div>
      <div class="odds-range" data-odds-lo="${lo}" data-odds-hi="${hi}" style="--lo:${(loPos * 100).toFixed(2)}%;--hi:${(hiPos * 100).toFixed(2)}%">
        <div class="odds-range-track"><div class="odds-range-fill"></div></div>
        <input id="trendsOddsLo" type="range" min="0" max="1000" step="1" value="${Math.round(loPos * 1000)}" aria-label="Minimum odds">
        <input id="trendsOddsHi" type="range" min="0" max="1000" step="1" value="${Math.round(hiPos * 1000)}" aria-label="Maximum odds">
      </div>
      <div class="odds-axis"><span>${esc(formatAmerican(lo))}</span><span>${esc(formatAmerican(hi))}</span></div>
      <div class="sheet-actions"><button type="button" class="sheet-pill" data-odds-reset>Reset</button></div>${sheetClose()}`;
  } else if (sheet.type === 'books') {
    // Every book the registry knows, so the user can pick theirs before the
    // first build lands, plus any book the rows price that it doesn't.
    const list = Object.entries(SPORTSBOOKS).filter(([, meta]) => !meta.noPrices).map(([id, meta]) => [id, meta.name, meta.color]);
    const seen = new Set(list.map(([id]) => id));
    for (const r of rows) for (const q of r.quotes ?? []) {
      if (bookIdFor(q.bookKey) || seen.has(q.bookKey)) continue;
      seen.add(q.bookKey); list.push([q.bookKey, q.book, '#8892a6']);
    }
    list.sort((a, b) => a[1].localeCompare(b[1]));
    const saved = settingsHeaders() ? 'Saved to your account — the same books on every device.' : 'Saved on this device. Sign in to keep them on every device.';
    html = `${sheetHead('books', 'Sportsbooks')}
      <p class="row-sub" style="text-align:center;margin:0 0 12px">Only lines these books price, at their best price. ${esc(saved)}</p>
      <div class="sheet-list">${list.map(([id, name]) => checkRow('book', id, trendsState.books.has(id), esc(name), bookBadge(SPORTSBOOKS[id]?.keys?.[0] ?? id, name, 'book-badge is-large'))).join('')}</div>
      <div class="sheet-actions"><button type="button" class="sheet-pill" data-select-all="book">${trendsState.books.size ? 'Clear' : 'Select all'}</button></div>${sheetClose()}`;
  } else if (sheet.type === 'minrate') {
    html = `${sheetHead('minrate', 'Period Hit Rate')}
      <p class="row-sub" style="text-align:center;margin:0 0 12px">Only lines at or above this hit rate in the chosen period.</p>
      <div class="rate-chips">${[0, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((v) => `<button type="button" class="rate-chip ${Math.abs(trendsState.minRate - v) < 1e-9 ? 'is-active' : ''}" data-min-rate="${v}">${v ? `${Math.round(v * 100)}%+` : 'Any'}</button>`).join('')}</div>${sheetClose()}`;
  } else if (sheet.type === 'side') {
    html = `${sheetHead('filters', 'Side')}
      <div class="rate-chips">${[['all', 'Both'], ['over', 'Over'], ['under', 'Under']].map(([v, label]) => `<button type="button" class="rate-chip ${trendsState.side === v ? 'is-active' : ''}" data-side-pick="${v}">${label}</button>`).join('')}</div>${sheetClose()}`;
  } else if (sheet.type === 'period') {
    const sample = visibleTrendRows()[0] ?? rows[0] ?? null;
    // Head to head, the three recent windows, then every season the rows
    // carry (this one and last, always) — the order the research apps use.
    // Head to head, one "last N" tile with a slider from 5 to 20, then
    // every season the rows carry (this one and last, always). Under
    // them, the head-to-head floor: a slider from any to 100% in tenths
    // that filters whichever period is shown.
    const n = lastN(trendsState.period) ?? trendsState.lastN ?? 20;
    const lastKey = `l${n}`;
    const keys = ['h2h', lastKey, ...trendSeasons().map((y) => `s${y}`)];
    const mini = (key, count = 10) => {
      if (!sample) return '';
      const series = periodSeries(sample, key).slice(0, count).reverse();
      if (!series.length) return '<div class="tile-mini"></div>';
      const max = Math.max(sample.point, ...series.map((s) => s.value), 1);
      return `<div class="tile-mini"><span class="mini-line" style="top:${(100 - (sample.point / max) * 100).toFixed(1)}%"></span>${series.map((s) => `<span class="${s.hit === 1 ? 'is-hit' : s.hit === null ? '' : 'is-miss'}" style="height:${Math.max(8, (s.value / max) * 100).toFixed(1)}%"></span>`).join('')}</div>`;
    };
    const tile = (k) => (lastN(k)
      ? `<div class="sheet-tile sheet-tile-slider ${trendsState.period === k ? 'is-on' : ''}" data-period-last>
          <button type="button" class="tile-pick" data-period="${k}" aria-label="Last ${n}"><span class="tile-label">Last <span id="trendsLastNLabel">${n}</span></span><span class="tile-radio"></span></button>
          <input id="trendsLastN" type="range" min="5" max="20" step="1" value="${n}" aria-label="Last how many games">
          <div id="trendsLastNMini">${mini(k, n)}</div>
        </div>`
      : `<button type="button" class="sheet-tile ${trendsState.period === k ? 'is-on' : ''}" data-period="${k}"><span class="tile-label">${esc(periodLong(k))}</span><span class="tile-radio"></span>${mini(k)}</button>`);
    const h2hPct = Math.round(trendsState.h2hMin * 100);
    html = `${sheetHead('period', 'Period')}
      <div class="sheet-tiles">${keys.map(tile).join('')}</div>
      <div class="h2h-floor">
        <div class="h2h-floor-head"><span>Head to head at least</span><strong id="trendsH2hMinLabel">${h2hPct ? `${h2hPct}%` : 'Any'}</strong></div>
        <input id="trendsH2hMin" type="range" min="0" max="100" step="10" value="${h2hPct}" aria-label="Head to head hit rate at least">
        <p class="row-sub">Lines that have landed this often against today's opponent, in whichever period is shown. A player with no games against them drops out while this is set.</p>
      </div>${sheetClose()}`;
  } else if (sheet.type === 'sort') {
    const { by, dir } = trendsState.sort;
    html = `${sheetHead('sort', 'Sorting')}
      <div class="sheet-seg"><button type="button" class="${dir === 'asc' ? 'is-active' : ''}" data-sort-dir="asc">Ascending</button><button type="button" class="${dir === 'desc' ? 'is-active' : ''}" data-sort-dir="desc">Descending</button></div>
      <div class="sheet-tiles">${[['hitRate', 'Hit Rate', 'period'], ['odds', 'Odds', 'odds'], ['date', 'Event Date', 'games']].map(([k, label, icon]) => `<button type="button" class="sheet-tile ${by === k ? 'is-on' : ''}" data-sort-by="${k}"><span class="tile-icon">${SHEET_ICON[icon]}</span><span class="tile-label">${label}</span><span class="tile-radio"></span></button>`).join('')}</div>${sheetClose()}`;
  } else if (sheet.type === 'ufcBout') {
    full = true;
    html = renderUfcBoutSheet(sheet);
  } else if (sheet.type === 'ufcFighter') {
    full = true;
    html = renderUfcFighterSheet(sheet);
  } else if (sheet.type === 'ufcRecommended') {
    full = true;
    html = renderUfcRecommendedSheet(sheet);
  } else if (sheet.type === 'detail') {
    // A Trends row by id, or the row the opener handed over (a Pixel's
    // Picks leg carries its own copy, since the Trends rows may be
    // another league's or not loaded yet).
    const row = rows.find((r) => r.id === sheet.rowId) ?? sheet.row ?? null;
    if (!row) return closeTrendsSheet();
    full = true;
    html = renderTrendDetail(row);
  }
  el.trendsSheet.innerHTML = html;
  el.trendsSheet.classList.toggle('is-full', full);
  el.trendsSheet.hidden = false;
  el.trendsScrim.hidden = false;
  document.body.style.overflow = 'hidden';
  el.trendsSheet.scrollTop = 0;
}

/* ---- Detail ---------------------------------------------------- */

/*
 * "Too good to be true?" on a line's sheet (2026-11-24; docs/line-check.js has the rules, worker/src/line-check.js the lineup).
 * The flags read off the line show at once; the lineup around the player (a teammate back or out, a blowout) comes from the worker,
 * asked for when the box is opened, or straight away for a line that looks too good so the warning is there without a tap.
 */
const lineCheckState = { rowId: null, open: false, server: null, loading: false };
async function loadLineCheck(row) {
  if (lineCheckState.loading || lineCheckState.server) return;
  lineCheckState.loading = true;
  const id = row.id;
  try {
    const url = new URL('/trends/check', CONFIG.WORKER_URL); url.searchParams.set('sport', row.sportKey); url.searchParams.set('id', id);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const body = res.ok ? await res.json() : null;
    if (lineCheckState.rowId === id) lineCheckState.server = body?.flags ? body : { flags: [], failed: true };
  } catch { if (lineCheckState.rowId === id) lineCheckState.server = { flags: [], failed: true }; }
  lineCheckState.loading = false;
  if (lineCheckState.rowId === id && trendsState.sheet?.type === 'detail') renderTrendsSheet();
}
function lineCheckBlock(row, quote) {
  if (row.yesNo || !row.periods) return '';
  if (lineCheckState.rowId !== row.id) Object.assign(lineCheckState, { rowId: row.id, open: false, server: null, loading: false });
  const american = quote?.american ?? row.american;
  const tooGood = looksTooGood(row, american);
  const own = lineFlags(row, { american });
  // The worker's flags that the line itself cannot show: the lineup and the game.
  const lineup = (lineCheckState.server?.flags ?? []).filter((f) => !own.some((o) => o.key === f.key) && /^(back|due|out):|^blowout$/.test(f.key));
  const flags = [...own, ...lineup].sort((x, y) => ['bad', 'warn', 'info', 'good'].indexOf(x.tone) - ['bad', 'warn', 'info', 'good'].indexOf(y.tone));
  const verdict = lineVerdict(flags, { tooGood });
  if (tooGood && !lineCheckState.server && !lineCheckState.loading) setTimeout(() => loadLineCheck(row), 0);
  const open = lineCheckState.open;
  const pending = !lineCheckState.server;
  const count = flags.filter((f) => f.tone === 'bad' || f.tone === 'warn').length;
  return `<div class="line-check is-${esc(verdict.key)} ${open ? 'is-open' : ''}">
    <button type="button" class="line-check-head" data-line-check aria-expanded="${open}">
      <span class="line-check-q">${tooGood ? 'Too good to be true?' : 'Good take or bad?'}</span>
      <span class="line-check-verdict">${esc(verdict.label)}${count ? ` · ${count} flag${count === 1 ? '' : 's'}` : ''}</span>
      <span class="line-check-chev" aria-hidden="true">${open ? '▴' : '▾'}</span>
    </button>
    ${open ? `<div class="line-check-body">
      <p class="line-check-sum">${esc(verdict.text)}</p>
      ${flags.length ? `<ul class="line-check-list">${flags.map((f) => `<li class="is-${esc(f.tone)}"><strong>${esc(f.title)}</strong><span>${esc(f.text)}</span></li>`).join('')}</ul>` : ''}
      <p class="line-check-foot">${pending ? 'Checking the lineup around him…' : lineCheckState.server.failed ? 'The lineup check could not be loaded just now; the flags above are from the line itself.' : lineup.length ? '' : 'Lineup checked: no teammate back or out who changes this line, no blowout projected. '}${pending ? '' : 'Read from the game logs, the injury report and the price. It cannot see news that is not in them yet.'}</p>
    </div>` : ''}
  </div>`;
}

function renderTrendDetail(row) {
  row = { ...row };
  const period = trendsState.detailPeriod && (row.periods[trendsState.detailPeriod] || lastN(trendsState.detailPeriod)) ? trendsState.detailPeriod : trendsState.period;
  row = withPeriod(withPeriod(row, period), trendsState.period);
  const lastKeys = [...new Set([5, 10, 20, lastN(period), lastN(trendsState.period), trendsState.lastN].filter(Boolean))].sort((a, b) => a - b).map((k) => `l${k}`);
  const keys = ['h2h', ...lastKeys, ...(row.seasons ?? []).map((y) => `s${y}`)];
  const stats = row.periods[period] ?? { rate: null, hits: 0, games: 0, avg: null, median: null };
  const series = periodSeries(row, period).slice().reverse();
  const max = Math.max(row.point, ...series.map((s) => s.value), 1);
  const lineTop = 100 - Math.min(100, (row.point / max) * 100);
  const hitShare = stats.games ? stats.hits / stats.games : 0;
  const quote = trendQuote(row) ?? bestQuote(row.quotes);
  // The rest of the books under "more", best price first; PrizePicks' goblin or demon among them when the price shown is a sportsbook's.
  const quotes = sortQuotes(row.quotes ?? []);
  const others = quotes.filter((q) => q !== quote);
  if (row.pickem && !quote?.pickem) others.push({ book: 'PrizePicks', bookKey: 'prizepicks', link: row.pickem.link ?? null, pickem: pickemOf(row).kind });
  const priceWord = (q) => (q.pickem ? (PICKEM_WORDS[q.pickem] ?? PICKEM_WORDS.alt).label : formatAmerican(q.american));
  const bookMeta = (key) => (bookIdFor(key) ? SPORTSBOOKS[bookIdFor(key)] : null);
  const bookPill = (q) => bookBadge(q.bookKey, q.book, 'book-badge is-large');
  const log = (row.series ?? []).filter((g) => period === 'h2h' || period.startsWith('s') ? periodSeries(row, period).includes(g) : true).slice(0, 20);
  return `<button type="button" class="sheet-close-x" data-sheet-close aria-label="Close"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button>
    <div class="sheet-grip"></div>
    <div class="detail-top">
      <div>
        <div class="detail-game">${leagueIconSvg(TREND_LEAGUE_ICON[row.sportKey] ?? row.sportKey)}<strong>${esc(teamAbbr(row.away))} @ ${esc(teamAbbr(row.home))}</strong><span>▪</span>${esc(trendTimeFmt.format(new Date(row.commenceMs)))}</div>
        <h2 class="detail-name" id="trendsSheetTitle">${esc(row.playerName)}${row.team ? `<small>${esc(row.team)}</small>` : ''}</h2>
        <p class="detail-market">${esc(lineText(row))}</p>
        ${row.athleteId ? `<button type="button" class="detail-stats" data-view-stats>View stats <span aria-hidden="true">↗</span></button>` : ''}
      </div>
      ${avatarHtml(row, 'detail-avatar')}
    </div>
    ${injuryBanner(row.playerName, row.injury)}
    <div class="detail-periods">${keys.map((k) => { const p = withPeriod(row, k).periods[k]; const has = p && p.games > 0; return `<button type="button" class="period-tab ${k === period ? 'is-active' : ''}" data-detail-period="${k}" ${has ? '' : 'disabled'}>${k !== period && has ? `<span class="tab-pct">${pct(p.rate)}</span>` : ''}${esc(periodLabel(k))}</button>`; }).join('')}</div>
    <div class="detail-split"><span class="is-hit" style="flex:${hitShare || 0.001}"></span><span class="is-miss" style="flex:${1 - hitShare || 0.001}"></span></div>
    <div class="detail-summary">
      <span class="big">${stats.rate === null ? '—' : pct(stats.rate)}<small>${stats.hits}/${stats.games} events</small></span>
      <span class="stats">Avg <b>${stats.avg ?? '—'}</b> ▪ Median <b>${stats.median ?? '—'}</b></span>
    </div>
    ${lineCheckBlock(row, quote)}
    ${series.length ? `<div class="detail-chart ${series.length > 12 ? 'is-dense' : ''}">
      <span class="chart-line" style="top:${lineTop.toFixed(1)}%"></span><span class="chart-line-label" style="top:${lineTop.toFixed(1)}%">${esc(String(row.point))}</span>
      ${series.map((s) => `<div class="chart-col"><div class="chart-bar ${s.hit === 1 ? 'is-hit' : s.hit === null ? 'is-push' : 'is-miss'}" style="height:${Math.max(2, (s.value / max) * 100).toFixed(1)}%"></div><span class="chart-val ${s.hit === 1 ? 'is-hit' : s.hit === null ? '' : 'is-miss'}">${esc(String(s.value))}</span><span class="chart-opp">${esc(s.atVs ?? '')}${s.opponent ? `<img src="${esc(trendLogo(row.sportKey, s.opponent))}" alt="${esc(s.opponent)}" loading="lazy">` : ''}</span></div>`).join('')}
    </div>` : '<p class="empty">No games in this period.</p>'}
    <div class="detail-log">
      <div class="log-head">Final</div>
      ${log.map((g) => `<div class="log-row ${g.hit === 1 ? 'is-hit' : g.hit === null ? '' : 'is-miss'}">
        <span class="log-date">${g.date ? esc(trendDateFmt.format(new Date(g.date))) : ''}</span>
        <span class="row-logos">${row.team ? `<img src="${esc(trendLogo(row.sportKey, row.team))}" alt="" loading="lazy">` : ''}${g.opponent ? `<img src="${esc(trendLogo(row.sportKey, g.opponent))}" alt="" loading="lazy">` : ''}</span>
        <span class="log-opp"><small>${esc((g.atVs ?? 'vs').toUpperCase())}</small>${esc(g.opponent ?? '')}</span>
        <span class="log-score">${g.score ? esc(String(g.score).replace(/^[WLT]\s*/, '')) : ''} <span class="log-val">${esc(String(g.value))}</span></span>
      </div>`).join('')}
    </div>
    ${quote ? `<div class="detail-bet">
      <div class="bet-row">
        <span class="bet-book">${bookPill(quote)}${esc(priceWord(quote))}</span>
        <a class="bet-btn" href="${escUrl(quote.link ?? bookMeta(quote.bookKey)?.url ?? '#')}" target="_blank" rel="noopener" title="${esc(quote.link ? `Open this line on your ${quote.book} slip` : `Open ${quote.book}`)}">${quote.link ? 'Add to slip' : 'Bet'} <span aria-hidden="true">↗</span></a>
        ${others.length ? `<button type="button" class="bet-more" data-bet-more>${trendsState.betMore ? 'Less' : `+${others.length} more`} ${trendsState.betMore ? '▴' : '▾'}</button>` : ''}
      </div>
      ${quote.pickem ? `<p class="row-sub pickem-note">${esc((PICKEM_WORDS[quote.pickem] ?? PICKEM_WORDS.alt).note)} PrizePicks shows what it pays when you add it to a lineup.</p>` : ''}
      ${onyxQuick([{ selection: row.selection, game: row.away && row.home ? `${row.away} @ ${row.home}` : '' }], { cls: 'bet-extra' })}
      ${trendsState.betMore ? `<div class="bet-list">${others.map((q) => `<a href="${escUrl(q.link ?? bookMeta(q.bookKey)?.url ?? '#')}" target="_blank" rel="noopener"><span>${bookPill(q)} ${esc(q.book)}</span><b>${esc(priceWord(q))}</b></a>`).join('')}</div>` : ''}
    </div>` : ''}`;
}

/* ---- Events ---------------------------------------------------- */

el.trendsLeagues?.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-trends-league]');
  if (!chip) return;
  trendsState.sport = chip.dataset.trendsLeague;
  trendsState.games.clear();
  loadTrends({ force: true });
});
el.trendsSearch?.addEventListener('input', () => { trendsState.search = el.trendsSearch.value; renderTrends(); });

/* ---- Tennis in Trends (worker/src/tennis-trends.js) ------------------------------------------------ */
/* 2026-11-06: "under trends, I'd like to be able to find lines for aces, games won etc. There should be some props
   that tennis players are consistent in, like Elena Rybakina for 3 aces." Every player on both tours with matches
   on the card: a line per prop at the number they clear most often in their last ten (games won, total games, first-set
   games, the game spread, the set spread), aces modeled from their ace rate this year, and today's lines from the feed. */
const tennisTrendsState = { data: null, loading: false, tour: 'all', today: false, market: 'all', open: {} };
const TENNIS_TREND_MARKET_ORDER = ['aces', 'games_won', 'games_total', 'set1_total', 'games_spread', 'set_spread'];
async function loadTennisTrends({ force = false } = {}) {
  if (!CONFIG.WORKER_URL) return;
  if (tennisTrendsState.data && !force) { renderTrends(); return; }
  if (tennisTrendsState.loading) return;
  tennisTrendsState.loading = true;
  if (!tennisTrendsState.data) showLoading(el.trendsStatus, 'Reading the tennis lines…');
  try {
    const res = await fetch(new URL('/tennis/trends', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    if (res.ok) tennisTrendsState.data = await res.json();
  } catch { el.trendsStatus.textContent = "Couldn't load this right now. Try again in a moment."; }
  tennisTrendsState.loading = false;
  renderTrendLeagues();
  renderTrends();
}
/** A prop's number as the books write it: "over 3.5" for a count, "+4.5" for a spread. */
const tennisPropLine = (p) => (p.line == null ? 'no line clears' : p.plus ? `+${p.line}${p.market === 'set_spread' ? ' sets' : ' games'}` : `over ${p.line}`);
const tennisPropHit = (p) => (p.modeled ? `${Math.round(p.rate * 100)}% modeled · ${p.mean} expected` : `${Math.round(p.rate * 100)}% · ${p.hits} of ${p.n}`);
/** The last-ten bars for a match-based prop: a hit past the line in green, a miss in red, the match on the title. */
function tennisPropBars(player, p) {
  if (p.modeled || !p.values?.length) return '';
  const max = Math.max(...p.values.map((v) => Math.abs(v)), p.line ?? 1, 1);
  return `<div class="trend-bars tt-bars">${p.values.map((v, i) => { const hit = p.plus ? v + (p.line ?? 0) > 0 : p.line != null && v > p.line; const m = player.last?.[i]; const h = p.plus ? Math.max(12, Math.round(((v + max) / (2 * max)) * 100)) : Math.max(12, Math.round((v / max) * 100)); return `<span class="trend-bar ${p.line == null ? '' : hit ? 'is-hit' : 'is-miss'}" style="height:${h}%" title="${esc(m ? `${m.won ? 'W' : 'L'} ${m.sets} vs ${m.opponent ?? ''}` : '')}: ${esc(String(v))}"></span>`; }).join('')}</div>`;
}
function renderTennisTrendProp(player, p) {
  const key = `${player.tour}:${player.key}:${p.market}`;
  const open = Boolean(tennisTrendsState.open[key]);
  const ladder = open ? `<div class="tt-ladder">${p.ladder.map((l) => `<span class="tt-rung ${l.rate >= (p.modeled ? 0.85 : 0.8) ? 'is-good' : ''} ${l.line === p.line ? 'is-pick' : ''}">${p.plus ? `+${l.line}` : `${l.line}+`} <b>${Math.round(l.rate * 100)}%</b></span>`).join('')}</div>${p.modeled ? `<p class="row-sub">Modeled: ${esc(String(p.perGame))} aces a service game over ${esc(String(p.n))} matches this year, about ${esc(String(p.serviceGames))} service games a match, so ${esc(String(p.mean))} aces expected. ESPN posts no per-match aces, so this is the rate, not a match-by-match count.</p>` : `<p class="row-sub">Last ${p.n} matches, newest first: ${esc(p.values.join(', '))}.</p>`}` : '';
  return `<div class="tt-prop ${p.line == null ? 'is-off' : ''}" data-tt-prop="${esc(key)}">
    <div class="tt-prop-row"><span class="tt-prop-name">${esc(p.label)} <b>${esc(tennisPropLine(p))}</b>${p.modeled ? '<small class="tt-tag">modeled</small>' : ''}</span><span class="trend-rate ${rateTone(p.rate)}">${Math.round(p.rate * 100)}%</span></div>
    <div class="tt-prop-sub"><small>${esc(tennisPropHit(p))}</small>${tennisPropBars(player, p)}</div>
    ${ladder}
  </div>`;
}
function renderTennisTrendPlayer(player) {
  const key = `${player.tour}:${player.key}`;
  const open = Boolean(tennisTrendsState.open[key]);
  const t = player.today;
  const lines = t?.lines ? [t.lines.h2h ? `ML ${formatAmerican(t.lines.h2h.american)}` : null, t.lines.spread ? `${t.lines.spread.point > 0 ? '+' : ''}${t.lines.spread.point} games ${formatAmerican(t.lines.spread.american)}` : null, t.lines.total ? `O ${t.lines.total.point} ${formatAmerican(t.lines.total.american)}` : null].filter(Boolean).join(' · ') : '';
  const book = t?.lines?.h2h ?? t?.lines?.spread ?? t?.lines?.total;
  const props = tennisTrendsState.market === 'all' ? player.props : player.props.filter((p) => p.market === tennisTrendsState.market);
  const shown = open ? props : props.filter((p) => p.line != null).slice(0, 3);
  return `<article class="trend-card tt-card ${t ? 'is-today' : ''}">
    <button type="button" class="tt-head" data-tt-player="${esc(key)}" aria-expanded="${open}">
      <span class="tt-name"><strong>${esc(player.name)}</strong><span class="trend-league">${esc(TENNIS_TOUR_LABEL[player.tour] ?? player.tour)}</span>${player.flags.map((f) => `<span class="tennis-flag is-${esc(f)}">${esc(TENNIS_FLAG_LABEL[f] ?? f)}</span>`).join('')}</span>
      <span class="tt-form" title="Last ${player.form.length}">${player.record} <small>${player.form.split('').map((c) => `<i class="tt-dot ${c === 'W' ? 'is-w' : 'is-l'}"></i>`).join('')}</small></span>
      <span class="live-caret" aria-hidden="true">${open ? '▴' : '▾'}</span>
    </button>
    ${t ? `<p class="tt-today"><strong>${t.state === 'in' ? 'In play' : esc(tennisTimeFmt.format(new Date(t.date)))}</strong> vs ${esc(t.opponent)} · ${esc(t.event ?? '')}${t.round ? ` · ${esc(t.round)}` : ''}${lines ? `<br><span class="tt-lines">${book?.bookId ? bookBadge(book.bookId, book.book) : ''}${esc(lines)}</span>` : '<br><span class="tt-lines row-sub">No board price yet</span>'}</p>` : ''}
    <div class="tt-props">${shown.map((p) => renderTennisTrendProp(player, p)).join('') || '<p class="row-sub">No line clears the bar for this player yet.</p>'}</div>
    ${!open && props.length > shown.length ? `<button type="button" class="link-button tt-more" data-tt-player="${esc(key)}">${props.length - shown.length} more line${props.length - shown.length === 1 ? '' : 's'}</button>` : ''}
  </article>`;
}
function renderTennisTrends() {
  const d = tennisTrendsState.data;
  if (!d) { if (!tennisTrendsState.loading) { el.trendsStatus.textContent = 'The tennis lines have not been built yet.'; el.trendsBody.innerHTML = ''; } return; }
  if (!d.players?.length) { el.trendsStatus.textContent = 'No tennis lines yet. They show up once the day\'s matches are read.'; el.trendsBody.innerHTML = ''; return; }
  const q = trendsState.search.trim().toLowerCase();
  let players = d.players.filter((p) => (tennisTrendsState.tour === 'all' || p.tour === tennisTrendsState.tour) && (!tennisTrendsState.today || p.today) && (!q || p.name.toLowerCase().includes(q)));
  if (tennisTrendsState.market !== 'all') players = players.filter((p) => p.props.some((x) => x.market === tennisTrendsState.market && x.line != null)).sort((a, b) => (b.today ? 1 : 0) - (a.today ? 1 : 0) || (b.props.find((x) => x.market === tennisTrendsState.market)?.rate ?? 0) - (a.props.find((x) => x.market === tennisTrendsState.market)?.rate ?? 0));
  const chip = (attr, value, label, on, n = null) => { const sport = attr === 'tt-tour'; return `<button type="button" class="league-chip ${sport ? 'is-sport' : ''} ${on ? 'is-active' : ''}" data-${attr}="${esc(value)}" aria-pressed="${on}">${sport ? sportIcon('tennis') : ''}<span class="league-chip-label">${esc(label)}</span>${n != null ? `<small class="live-league-n">${n}</small>` : ''}${sport ? chipTick(on) : ''}</button>`; };
  const tours = `<div class="live-books-pick live-leagues-pick" role="group" aria-label="Tour">${chip('tt-tour', 'all', 'Both', tennisTrendsState.tour === 'all')}${chip('tt-tour', 'atp', 'ATP', tennisTrendsState.tour === 'atp', d.counts?.atp)}${chip('tt-tour', 'wta', 'WTA', tennisTrendsState.tour === 'wta', d.counts?.wta)}${chip('tt-today', '1', 'Playing today', tennisTrendsState.today, d.counts?.today)}</div>`;
  const markets = `<div class="live-books-pick" role="group" aria-label="Prop">${chip('tt-market', 'all', 'All props', tennisTrendsState.market === 'all')}${TENNIS_TREND_MARKET_ORDER.map((k) => chip('tt-market', k, d.markets?.[k] ?? k, tennisTrendsState.market === k)).join('')}</div>`;
  el.trendsStatus.innerHTML = `${players.length} of ${d.players.length} players · ${d.counts?.today ?? 0} playing today · lines as of ${esc(trendTimeFmt.format(new Date(d.at)))}`;
  el.trendsBody.innerHTML = `${tours}${markets}<p class="row-sub tt-note">A line is the highest number the player cleared in at least ${Math.round((d.bar?.consistent ?? 0.8) * 100)}% of their last ${d.window ?? 10} matches on the card; aces are modeled from the player's ace rate this year (${Math.round((d.bar?.aces ?? 0.85) * 100)}%+), since no feed posts per-match aces. Players on today's card come first with the feed's prices.</p>${players.slice(0, 120).map(renderTennisTrendPlayer).join('') || '<p class="empty">No player fits those filters.</p>'}`;
}
el.trendsBody?.addEventListener('click', (event) => {
  if (trendsState.sport !== 'tennis') return;
  const tour = event.target.closest('[data-tt-tour]'); if (tour) { tennisTrendsState.tour = tour.dataset.ttTour; renderTrends(); return; }
  if (event.target.closest('[data-tt-today]')) { tennisTrendsState.today = !tennisTrendsState.today; renderTrends(); return; }
  const market = event.target.closest('[data-tt-market]'); if (market) { tennisTrendsState.market = market.dataset.ttMarket; renderTrends(); return; }
  const prop = event.target.closest('[data-tt-prop]'); if (prop) { const k = prop.dataset.ttProp; tennisTrendsState.open[k] = !tennisTrendsState.open[k]; renderTrends(); return; }
  const player = event.target.closest('[data-tt-player]'); if (player) { const k = player.dataset.ttPlayer; tennisTrendsState.open[k] = !tennisTrendsState.open[k]; renderTrends(); }
});
// A headshot or crest ESPN doesn't have falls back to initials or nothing —
// handled here, not inline, because the page's CSP forbids inline handlers.
function trendImageFallback(event) {
  const img = event.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.classList.contains('trend-headshot') && img.dataset.initials) {
    const span = document.createElement('span'); span.className = 'trend-initials'; span.textContent = img.dataset.initials; img.replaceWith(span);
  } else if (img.classList.contains('book-logo')) {
    img.replaceWith(document.createTextNode(img.dataset.mono ?? ''));
  } else if (img.closest('.chart-opp') && img.alt) {
    img.replaceWith(document.createTextNode(img.alt));
  } else {
    img.remove();
  }
}
el.trendsBody?.addEventListener('error', trendImageFallback, true);
el.trendsSheet?.addEventListener('error', trendImageFallback, true);
document.querySelector('.top-tabs')?.addEventListener('keydown', (event) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || !event.target.closest('[role="tab"]')) return;
  const tabs = [...event.currentTarget.querySelectorAll('[role="tab"]')].filter((t) => !t.hidden && t.offsetParent !== null);
  const i = tabs.indexOf(event.target.closest('[role="tab"]'));
  if (i < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (i + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].focus();
});
el.trendsPeriodBtn?.addEventListener('click', () => openTrendsSheet('period'));
el.trendsFilterBtn?.addEventListener('click', () => openTrendsSheet('filters'));
el.trendsSortBtn?.addEventListener('click', () => openTrendsSheet('sort'));
el.trendsScrim?.addEventListener('click', closeTrendsSheet);
el.trendsBody?.addEventListener('click', (event) => {
  if (event.target.closest('[data-price-link]')) return; // the price pill is the book's link, not the card
  const card = event.target.closest('[data-trend-id]');
  if (!card) return;
  trendsState.detailPeriod = null;
  trendsState.betMore = false;
  openTrendsSheet('detail', { rowId: card.dataset.trendId });
});
el.trendsBody?.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  // A control inside the card (its own button, the price link) acts for itself.
  if (event.target.closest('a, button, input, select, textarea, summary')) return;
  const card = event.target.closest('[data-trend-id]');
  if (!card) return;
  event.preventDefault();
  trendsState.detailPeriod = null;
  trendsState.betMore = false;
  openTrendsSheet('detail', { rowId: card.dataset.trendId });
});
document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && trendsState.sheet) closeTrendsSheet(); });

el.trendsSheet?.addEventListener('click', (event) => {
  const t = event.target;
  const hit = (sel) => t.closest(sel);
  let node;
  if (hit('[data-sheet-close]')) return closeTrendsSheet();
  if (hit('[data-sheet-back]')) { const prev = (trendsState.sheetStack ?? []).pop(); if (prev) { trendsState.sheet = prev; renderTrendsSheet(); } else closeTrendsSheet(); return; }
  if (trendsState.sheet?.type === 'ufcRecommended' && handleUfcRecClick(t)) return;
  if (hit('[data-line-check]')) {
    const sheet = trendsState.sheet;
    const row = (trendsState.data?.rows ?? []).find((r) => r.id === sheet?.rowId) ?? sheet?.row;
    lineCheckState.open = !lineCheckState.open;
    if (row && lineCheckState.open) loadLineCheck(row);
    renderTrendsSheet();
    return;
  }
  if (hit('[data-view-stats]')) {
    const sheet = trendsState.sheet;
    const row = (trendsState.data?.rows ?? []).find((r) => r.id === sheet?.rowId) ?? sheet?.row;
    if (row) openPlayerSearch({ sportKey: row.sportKey, id: row.athleteId, name: row.playerName, team: row.team, headshot: row.headshot, stat: row.statKey, point: row.point, side: row.side });
    return;
  }
  if ((node = hit('[data-sheet-open]'))) return openTrendsSheet(node.dataset.sheetOpen);
  if (hit('[data-filters-reset]')) {
    trendsState.markets.clear(); trendsState.games.clear(); trendsState.books.clear(); persistTrendBooks();
    trendsState.odds = { min: null, max: null }; trendsState.minRate = 0; trendsState.h2hMin = 0; trendsState.side = 'all';
    renderTrends(); return renderTrendsSheet();
  }
  if ((node = hit('[data-select-all]'))) {
    const kind = node.dataset.selectAll;
    const set = { market: trendsState.markets, game: trendsState.games, book: trendsState.books }[kind];
    if (set.size) set.clear();
    else for (const input of el.trendsSheet.querySelectorAll(`input[name="${kind}"]`)) set.add(input.value);
    if (kind === 'book') persistTrendBooks();
    renderTrends(); return renderTrendsSheet();
  }
  if (hit('[data-odds-reset]')) { trendsState.odds = { min: null, max: null }; renderTrends(); return renderTrendsSheet(); }
  if ((node = hit('[data-min-rate]'))) { trendsState.minRate = Number(node.dataset.minRate); renderTrends(); return renderTrendsSheet(); }
  if ((node = hit('[data-side-pick]'))) { trendsState.side = node.dataset.sidePick; renderTrends(); return renderTrendsSheet(); }
  // Close first, re-render the list on the next frame: the sheet leaves
  // the screen at once instead of waiting on 150 cards.
  if ((node = hit('[data-period]'))) { trendsState.period = node.dataset.period; closeTrendsSheet(); return requestAnimationFrame(renderTrends); }
  if ((node = hit('[data-sort-dir]'))) { trendsState.sort.dir = node.dataset.sortDir; renderTrends(); return renderTrendsSheet(); }
  if ((node = hit('[data-sort-by]'))) { trendsState.sort.by = node.dataset.sortBy; closeTrendsSheet(); return requestAnimationFrame(renderTrends); }
  if ((node = hit('[data-detail-period]'))) { trendsState.detailPeriod = node.dataset.detailPeriod; return renderTrendsSheet(); }
  if (hit('[data-bet-more]')) { trendsState.betMore = !trendsState.betMore; return renderTrendsSheet(); }
});
el.trendsSheet?.addEventListener('change', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  const set = { market: trendsState.markets, game: trendsState.games, book: trendsState.books }[input.name];
  if (set) { if (input.checked) set.add(input.value); else set.delete(input.value); if (input.name === 'book') persistTrendBooks(); renderTrends(); }
});
/**
 * The Odds sheet's scale: a price's position on the slider and histogram,
 * 0 at `lo` and 1 at `hi`, by the log of its decimal odds, and the price
 * at a position, to the nearest 5. Either end of the slider means "any".
 */
function oddsScale(lo, hi) {
  const t = (a) => Math.log(americanToDecimal(a));
  const t0 = t(lo); const t1 = t(hi);
  return {
    pos: (a) => Math.min(1, Math.max(0, (t(a) - t0) / (t1 - t0 || 1))),
    price: (pos) => {
      if (pos <= 0) return lo;
      if (pos >= 1) return hi;
      const a = decimalToAmerican(Math.exp(t0 + pos * (t1 - t0)));
      const rounded = Math.round(a / 5) * 5;
      return Math.abs(rounded) < 100 ? (a >= 0 ? 100 : -100) : rounded;
    },
  };
}

/** Repaint the Odds sheet's handles, fill, bars and numbers from trendsState.odds, without rebuilding it; `source` is the control being edited and keeps its own value. */
function syncOddsSheet(source = null) {
  const range = el.trendsSheet?.querySelector('.odds-range');
  if (!range) return;
  const scale = oddsScale(Number(range.dataset.oddsLo), Number(range.dataset.oddsHi));
  const { min, max } = trendsState.odds;
  const loPos = Number.isFinite(min) ? scale.pos(min) : 0;
  const hiPos = Number.isFinite(max) ? scale.pos(max) : 1;
  range.style.setProperty('--lo', `${(loPos * 100).toFixed(2)}%`);
  range.style.setProperty('--hi', `${(hiPos * 100).toFixed(2)}%`);
  const loInput = range.querySelector('#trendsOddsLo'); const hiInput = range.querySelector('#trendsOddsHi');
  if (source !== loInput) loInput.value = Math.round(loPos * 1000);
  if (source !== hiInput) hiInput.value = Math.round(hiPos * 1000);
  const minField = el.trendsSheet.querySelector('#trendsOddsMin'); const maxField = el.trendsSheet.querySelector('#trendsOddsMax');
  if (source !== minField) minField.value = Number.isFinite(min) ? min : '';
  if (source !== maxField) maxField.value = Number.isFinite(max) ? max : '';
  const bars = [...el.trendsSheet.querySelectorAll('.odds-hist span')];
  bars.forEach((bar, i) => { const a = i / bars.length; const b = (i + 1) / bars.length; bar.classList.toggle('is-in', b >= loPos && a <= hiPos); });
}

let oddsRenderQueued = false;
el.trendsSheet?.addEventListener('input', (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;
  if (input.id === 'trendsOddsMin' || input.id === 'trendsOddsMax') {
    const v = input.value.trim() === '' ? null : Number(input.value);
    trendsState.odds[input.id === 'trendsOddsMin' ? 'min' : 'max'] = Number.isFinite(v) ? v : null;
  } else if (input.id === 'trendsLastN') {
    const n = Math.min(20, Math.max(5, Number(input.value) || 20));
    trendsState.period = `l${n}`;
    trendsState.lastN = n;
    trendsState.detailPeriod = null;
    const label = el.trendsSheet.querySelector('#trendsLastNLabel'); if (label) label.textContent = String(n);
    const tile = input.closest('[data-period-last]'); if (tile) { tile.classList.add('is-on'); tile.querySelector('[data-period]')?.setAttribute('data-period', `l${n}`); }
    for (const other of el.trendsSheet.querySelectorAll('.sheet-tile:not([data-period-last])')) other.classList.remove('is-on');
    const mini = el.trendsSheet.querySelector('#trendsLastNMini');
    const sample = visibleTrendRows()[0] ?? null;
    if (mini && sample) {
      const series = periodSeries(sample, `l${n}`).slice(0, n).reverse();
      const max = Math.max(sample.point, ...series.map((s) => s.value), 1);
      mini.innerHTML = series.length ? `<div class="tile-mini"><span class="mini-line" style="top:${(100 - (sample.point / max) * 100).toFixed(1)}%"></span>${series.map((s) => `<span class="${s.hit === 1 ? 'is-hit' : s.hit === null ? '' : 'is-miss'}" style="height:${Math.max(8, (s.value / max) * 100).toFixed(1)}%"></span>`).join('')}</div>` : '<div class="tile-mini"></div>';
    }
    paintPeriodDock();
  } else if (input.id === 'trendsH2hMin') {
    trendsState.h2hMin = Math.round(Number(input.value) / 10) / 10;
    const label = el.trendsSheet.querySelector('#trendsH2hMinLabel'); if (label) label.textContent = trendsState.h2hMin ? `${Math.round(trendsState.h2hMin * 100)}%` : 'Any';
    paintPeriodDock();
  } else if (input.id === 'trendsOddsLo' || input.id === 'trendsOddsHi') {
    const range = input.closest('.odds-range');
    const scale = oddsScale(Number(range.dataset.oddsLo), Number(range.dataset.oddsHi));
    let lo = Number(range.querySelector('#trendsOddsLo').value) / 1000;
    let hi = Number(range.querySelector('#trendsOddsHi').value) / 1000;
    // The handles never cross: the one being dragged pushes the other.
    if (lo > hi) { if (input.id === 'trendsOddsLo') hi = lo; else lo = hi; }
    trendsState.odds = { min: lo <= 0 ? null : scale.price(lo), max: hi >= 1 ? null : scale.price(hi) };
  } else return;
  if (input.closest('.odds-range') || input.id === 'trendsOddsMin' || input.id === 'trendsOddsMax') syncOddsSheet(input);
  // One repaint of the board per frame while a handle is dragged.
  if (!oddsRenderQueued) { oddsRenderQueued = true; requestAnimationFrame(() => { oddsRenderQueued = false; renderTrends(); }); }
});

/* ================================================================ */
/* Pixel's Picks: the day's tickets from the Trends rows (worker/src/trend-picks.js) */
/* ================================================================ */

const trendPicksState = { data: null, loaded: false, loading: null, failed: false, filter: 'all', hover: null, emblemOpen: null, tennisRows: null };
const pickDayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const pickShortFmt = new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric' });
const PICK_FILTERS = [['all', 'All'], ['basketball_nba', 'NBA'], ['americanfootball_nfl', 'NFL'], ['icehockey_nhl', 'NHL'], ['soccer', 'Soccer'], ['tennis', 'Tennis']];

/** The tennis legs for the board card (the Parlay Builder's /tennis/parlay), read once per visit. */
async function loadPickBoardTennis() {
  if (trendPicksState.tennisRows || !CONFIG.WORKER_URL) return;
  try {
    const res = await fetch(new URL('/tennis/parlay', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    trendPicksState.tennisRows = res.ok ? tennisParlayRows(await res.json()) : [];
  } catch { trendPicksState.tennisRows = []; }
  if (el.trendPicksView && !el.trendPicksView.hidden) renderTrendPicks();
}

async function loadTrendPicks({ force = false } = {}) {
  if (!el.trendPicksBody || !CONFIG.WORKER_URL) return;
  loadPickBoardTennis();
  if (trendPicksState.loaded && !force) { renderTrendPicks(); return; }
  if (trendPicksState.loading) return trendPicksState.loading;
  trendPicksState.failed = false;
  // Nothing read yet: the loader fills the tab (renderTrendPicks draws it). A tab already on screen keeps its place, with the loader in its status line.
  if (trendPicksState.loaded) showLoading(el.trendPicksStatus, 'Loading picks…');
  else renderTrendPicks();
  trendPicksState.loading = (async () => {
    try {
      const res = await fetch(new URL('/trend-picks', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
      trendPicksState.data = await res.json();
      trendPicksState.loaded = true;
    } catch {
      trendPicksState.failed = true;
    }
    trendPicksState.loading = null;
    renderTrendPicks();
  })();
  return trendPicksState.loading;
}

const RESULT_LABEL = { win: 'Won', loss: 'Lost', push: 'Push', void: 'Void' };
/** A leg's result in words: a void says why, a push says the number it landed on. */
function legResultText(leg) {
  if (!leg.result) return '';
  if (leg.result === 'void') return `Void · ${leg.voidReason ?? 'did not play'}`;
  if (leg.result === 'push') return `Push · landed on ${leg.point}`;
  return `${RESULT_LABEL[leg.result]}${Number.isFinite(leg.actual) ? ` ${leg.actual}` : ''}`;
}
/** A void reason as a verb phrase after the player's name. */
const voidPhrase = (reason) => ({ 'did not play': 'did not play', 'no box score in 36 hours': 'had no box score a day and a half on' }[reason] ?? (reason ? `voided (${reason})` : 'did not play'));
/** Why a settled ticket returned its stake, in a sentence: every leg voided (and why), or a push (a leg on the number, or the voids left too little to pay). Empty for a win or a loss. */
function betOutcomeWhy(bet) {
  if (bet.result !== 'void' && bet.result !== 'push') return '';
  const voids = bet.legs.filter((l) => l.result === 'void');
  const pushes = bet.legs.filter((l) => l.result === 'push');
  const reasons = [...new Set(voids.map((l) => l.voidReason ?? 'did not play'))];
  const who = (legs) => legs.map((l) => l.playerName ?? l.selection).join(' and ');
  if (bet.result === 'void') return `Stake returned: ${reasons.length === 1 ? `${who(voids)} ${voidPhrase(reasons[0])}` : voids.map((l) => `${l.playerName ?? l.selection} ${voidPhrase(l.voidReason)}`).join(', ')}.`;
  const parts = [];
  if (pushes.length) parts.push(`${who(pushes)} landed on the number`);
  if (voids.length) parts.push(`${who(voids)} ${reasons.length === 1 ? voidPhrase(reasons[0]) : 'voided'}`);
  const won = bet.legs.filter((l) => l.result === 'win').length;
  return `Stake returned: ${parts.join('; ')}${won ? `, so the ${won === 1 ? 'one leg' : `${won} legs`} that won ${won === 1 ? 'does' : 'do'} not pay on ${won === 1 ? 'its' : 'their'} own` : ''}.`;
}
/** The pill's text for a settled ticket: the result, the units it moved, and for a void the one reason when every leg shares it. */
function betResultText(bet) {
  const reasons = [...new Set(bet.legs.filter((l) => l.result === 'void').map((l) => l.voidReason ?? 'did not play'))];
  return `${RESULT_LABEL[bet.result] ?? bet.result}${Number.isFinite(bet.net) && bet.result !== 'void' && bet.result !== 'push' ? ` · ${unitsText(bet.net)}` : bet.result === 'void' && reasons.length === 1 ? ` · ${reasons[0]}` : ''}`;
}
/** Every ticket is one unit; the record is units and the return on the units risked, never dollars. */
const unitsText = (u) => `${u < 0 ? '-' : '+'}${Math.abs(u).toFixed(2)}u`;
const roiText = (roi) => (roi == null ? 'ROI n/a' : `ROI ${roi < 0 ? '' : '+'}${(roi * 100).toFixed(1)}%`);
const signedUnits = (units) => `${units < 0 ? '' : '+'}${units.toFixed(2)}`;
const betMatches = (bet) => trendPicksState.filter === 'all' || bet.sportKey === trendPicksState.filter || (trendPicksState.filter === 'soccer' && String(bet.sportKey).startsWith('soccer_'));
const betTypeLabel = (bet) => `${bet.play ? bet.play.replace(/^PrizePicks /, '') : bet.type === 'parlay' ? `${bet.legs.length}-leg parlay` : 'Straight'}${bet.leagues?.length > 1 ? ` · ${bet.leagues.join(' + ')}` : ''}`;
/**
 * How a ticket qualified, when it is not the perfect test (worker/src/trend-picks.js): on current form (every game this
 * season, most of the last 20: PICK_FORM_MIN_GAMES), or from the wider look (strong, not perfect: PICK_STRONG_RATE).
 */
/** The floor tickets' own record, once one has settled: "; 3-1 so far (+0.42 units)". */
function floorRecordText() {
  const r = trendPicksState.data?.byTier?.floor;
  return r && (r.wins || r.losses) ? `; ${r.wins}-${r.losses} so far (${signedUnits(r.units)} units)` : '';
}
/** The edge tickets' own record, once one has settled: ", 3-1 so far (+1.42 units)". */
function edgeRecordText() {
  const r = trendPicksState.data?.byTier?.edge;
  return r && (r.wins || r.losses) ? `, ${r.wins}-${r.losses} so far (${signedUnits(r.units)} units)` : '';
}
const betTierNote = (bet) => (bet.tier === 'form'
  ? `<p class="pick-note pick-tier"><strong>Current form.</strong> A leg here has landed in every game this season and in most of the last 20, where the perfect test asks for all 20. The misses are from before this season. Tracked like any ticket.</p>`
  : bet.tier === 'floor' ? `<p class="pick-note pick-tier"><strong>High floor.</strong> Two legs, each a points number far under what the player usually scores: missed only once or twice this season, landed in all of the last five, at a price that agrees it is likely. Built to win often, at a short price: it has to land about ${esc(pct(impliedProb(bet.american)))} of the time to break even${floorRecordText()}.</p>`
  : bet.tier === 'edge' ? `<p class="pick-note pick-tier"><strong>Matchup edge.</strong> The number sits under what the player averages this season, he has been landing it, and something about tonight is behind it: a soft matchup, a teammate out, or a clean record against this opponent. The reasons are under each leg. Tracked like any ticket${edgeRecordText()}.</p>`
  : bet.tier === 'strong' ? `<p class="pick-note pick-tier"><strong>Strong, not perfect.</strong> No perfect line made a ticket today, so this is the best of the strong ones: each leg has landed in 90% or more of the last 20 and of the last 10, at a price that rate beats. Tracked like any ticket.</p>` : '');

function betResultBadge(bet) {
  if (bet.status === 'graded' || bet.status === 'void') {
    return `<span class="pick-result is-${esc(bet.result)}">${esc(betResultText(bet))}</span>`;
  }
  return bet.commenceMs <= Date.now() ? '<span class="pick-result is-live">In play</span>' : '<span class="pick-result">Pending</span>';
}

function renderPickLeg(leg, bet) {
  const row = { ...leg, rates: leg.rates ?? {}, periods: leg.periods ?? {}, series: leg.series ?? [] };
  const h2h = leg.periods?.h2h;
  // The leg's own rate over the last 20: every one for a perfect ticket, less for a strong one or the board's suggestion (this read "100%" on every card).
  const l20Rate = leg.periods?.l20?.games ? leg.periods.l20.hits / leg.periods.l20.games : null;
  const legResult = leg.result
    ? `<span class="pick-leg-result is-${esc(leg.result)}">${esc(leg.result === 'void' ? legResultText(leg) : `${RESULT_LABEL[leg.result] ?? leg.result}${Number.isFinite(leg.actual) ? ` · ${leg.actual} ${leg.statLabel}` : ''}`)}</span>`
    : '';
  const moved = (leg.moves ?? []).at(-1);
  return `<div class="pick-leg" data-pick-leg="${esc(bet.id)}|${esc(String(bet.legs.indexOf(leg)))}">
    <div class="trend-head">
      ${avatarHtml(row)}
      <span class="trend-game"><strong>${esc(teamAbbr(leg.away))} @ ${esc(teamAbbr(leg.home))}</strong><span class="trend-dot"></span>${esc(trendTimeFmt.format(new Date(leg.commenceMs)))}</span>
      ${legResult}
    </div>
    <div class="trend-main">
      <div>
        <button type="button" class="card-open" title="See the player's numbers"><span class="trend-player">${esc(leg.playerName)}${leg.team ? `<small>${esc(leg.team)}</small>` : ''}</span>
        <span class="trend-line">${esc(lineText(leg))}</span></button>
        ${leg.form ? `<p class="row-sub pick-form">This season ${esc(String(leg.form.hits))} of ${esc(String(leg.form.games))}${leg.form.low != null ? ` · ${leg.side === 'under' ? 'most' : 'fewest'} in a game ${esc(String(leg.form.low))}` : ''}${leg.periods?.l20?.games ? ` · last 20: ${esc(String(leg.periods.l20.hits))} of ${esc(String(leg.periods.l20.games))}` : ''}</p>` : ''}
        ${leg.floor ? `<p class="row-sub pick-form">${esc(String(leg.floor.avg))} a game this season · the number asks for ${esc(String(leg.floor.need))} · fewest this season ${esc(String(leg.floor.low))}</p>` : ''}
        ${leg.edge ? `<p class="row-sub pick-form">${esc(String(leg.edge.avg))} a game this season · the number asks for ${esc(String(leg.edge.need))}${leg.side === 'under' ? ' or fewer' : ''}</p>` : ''}
        ${injuryTag(leg.injury)}
      </div>
      ${bet.type === 'parlay' && !leg.link ? `<span class="pick-leg-price">${esc(formatAmerican(leg.american))}</span>` : pricePill(bet.bookId, bet.book, leg.american, leg.link)}
    </div>
    <div class="trend-rate-row">
      <span class="trend-rate ${rateTone(l20Rate ?? 1)}">${l20Rate == null ? '100%' : pct(l20Rate)}<small>L20</small></span>
      ${renderTrendBars(row, 'l20')}
      <span class="pick-h2h">${h2h?.games ? `${esc(String(h2h.hits))} of ${esc(String(h2h.games))} vs ${esc(leg.opponent ?? '')}` : 'no games vs ' + esc(leg.opponent ?? 'them')}</span>
    </div>
    ${leg.current ? `<p class="pick-move ${leg.current.still ? '' : 'is-out'}"><span class="pick-move-tag">${leg.current.still ? 'Line moved' : 'Line moved · not tracked'}</span> ${esc(leg.warning ?? '')}</p>` : moved ? `<p class="pick-move">Line moved from ${esc(String(moved.from))} to ${esc(String(moved.to))} at ${esc(trendTimeFmt.format(new Date(moved.at)))}${leg.warning ? `. ${esc(leg.warning)}` : ''}</p>` : ''}
    ${leg.injuryWarning ? `<p class="pick-move is-out">${esc(leg.injuryWarning)}</p>` : ''}
    ${leg.note ? `<p class="pick-note">${esc(leg.note)}</p>` : ''}
    ${renderLegWhy(leg, bet)}
  </div>`;
}

/**
 * Why a leg is on the ticket, in the numbers it posted on (2026-11-12:
 * "the pixel picks legs should have a full breakdown on why it's picked
 * along with the buttons to see the stats"): the run at the line, the
 * average against it and the closest call, the meetings with this
 * opponent, the price and what it asks for, and what the research found.
 */
function legWhyLines(leg) {
  const p = leg.periods ?? {}; const out = [];
  const under = leg.side === 'under';
  const stat = String(leg.statLabel ?? 'the stat').toLowerCase();
  // An edge leg leads with the case it went up on (worker/src/trend-picks.js edgeCase): the average against the number, the run, and what is behind it tonight.
  for (const reason of leg.case ?? []) out.push(String(reason).replace(/\.$/, ''));
  if (p.l20?.games) out.push(`Hit in ${p.l20.hits} of the last ${p.l20.games}${p.l10?.games ? `, ${p.l10.hits} of the last ${p.l10.games}` : ''}${p.l5?.games ? ` and ${p.l5.hits} of the last ${p.l5.games}` : ''}`);
  const values = (leg.series ?? []).map((g) => g.value).filter(Number.isFinite);
  if (Number.isFinite(p.l20?.avg) && Number.isFinite(leg.point)) {
    const close = values.length ? (under ? Math.max(...values) : Math.min(...values)) : null;
    out.push(`Averages ${Math.round(p.l20.avg * 10) / 10} ${stat} over that run against a line of ${leg.point}${close != null ? `; the closest call was ${close}` : ''}`);
  }
  if (leg.opponent) out.push(p.h2h?.games ? `Against ${leg.opponent}: ${p.h2h.hits} of ${p.h2h.games}${Number.isFinite(p.h2h.avg) ? `, ${Math.round(p.h2h.avg * 10) / 10} a game` : ''}` : `No game against ${leg.opponent} on file: the run alone carries it`);
  if (Number.isFinite(leg.american)) {
    const likely = legLikelihood(leg);
    out.push(`${formatAmerican(leg.american)}${leg.book ? ` at ${leg.book}` : ''} asks for ${pct(impliedProb(leg.american))}${Number.isFinite(likely) ? `; the run pulled toward that price makes it about ${pct(likely)} to land` : ''}`);
  }
  // What was looked at before it went up. A board line is not researched like a ticket: it is run through the flag
  // check (worker/src/trend-picks.js vettedBoard), and says what that found, never "minutes steady" it did not read.
  if (leg.check) out.push(leg.check.verdict === 'fair' ? 'Checked for flags before it went up: nothing against it' : `Checked for flags before it went up: no reason to stay off${leg.check.weigh?.length ? `, but weigh this: ${leg.check.weigh.join(', ').toLowerCase()}` : ''}`);
  else if (!leg.shortOf) out.push(leg.note ? `Research before it posted: ${leg.note}` : 'Research before it posted: minutes steady, no injury listing, no blowout projected');
  return out;
}
function renderLegWhy(leg, bet) {
  const lines = legWhyLines(leg);
  return `<div class="pick-leg-why"><span class="pick-leg-why-h">Why it's picked</span><ul>${lines.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
    <div class="pick-leg-actions">
      <button type="button" class="parlay-btn" data-pick-leg-stats title="The game log, the splits and every book's price">Game log and splits</button>
      ${leg.playerName ? `<button type="button" class="parlay-btn" data-open-player="${esc(leg.playerName)}" title="Every line for this player in Player search">${esc(leg.playerName.split(' ').at(-1))} in Player search</button>` : ''}
      ${leg.link && bet.type === 'parlay' ? `<a class="parlay-btn is-slip" href="${escUrl(leg.link)}" target="_blank" rel="noopener" data-price-link>Add this leg ↗</a>` : ''}
    </div></div>`;
}

/** The tennis Pixel's Picks of the day (2026-11-12: "high conviction ones to be a pixel pick ... there can be more than one"): every tracked tennis play the read marked high conviction, as its lean card with the breakdown open while the match is to come, as its play card after. */
function tennisPixelPicks() {
  const cur = tennisState.data?.current; if (!cur) return [];
  const leans = new Map((cur.leans ?? []).filter((l) => l.posted?.id).map((l) => [l.posted.id, l]));
  return (cur.plays ?? []).filter((p) => p.conviction === 'high').map((p) => ({ play: p, lean: leans.get(p.id) ?? null }));
}
const renderTennisPixelPick = ({ play, lean }) => (lean && lean.commenceMs > Date.now() ? renderTennisLean(lean, 0, { full: true }) : renderTennisPlay(play, { full: true }));

/** A leg as a Trends row, for the Detail sheet. */
function legAsRow(leg, bet) {
  return { ...leg, seasons: leg.seasons ?? [], rates: leg.rates ?? {}, periods: leg.periods ?? {}, series: leg.series ?? [], quotes: leg.quotes ?? [], bookKey: leg.bookId, book: bet.book, link: leg.link ?? null };
}

/** The board's best line as a one-leg pseudo ticket, so the leg renders and opens like any other. */
const showcaseBet = (leg) => ({ id: `showcase:${leg.sportKey}`, type: 'straight', bookId: leg.bookId, book: leg.book, legs: [leg] });
const SPORT_SHORT = { basketball_nba: 'NBA', americanfootball_nfl: 'NFL', icehockey_nhl: 'NHL', soccer: 'Soccer', soccer_epl: 'EPL', soccer_spain_la_liga: 'La Liga', soccer_italy_serie_a: 'Serie A', soccer_germany_bundesliga: 'Bundesliga', soccer_france_ligue_one: 'Ligue 1' };

const unitsLabel = (u) => `${u}u`;
/** How likely a board line is to land: its last-20 rate pulled toward its price. */
const legLikelihood = (leg) => winLikelihood({ hits: leg.periods?.l20?.hits ?? 0, games: leg.periods?.l20?.games ?? 0, american: leg.american });
/**
 * The day's suggestion (2026-11-12 direction: no forced Pixel's Pick, but
 * "have one non-tracked play at the least if there is not one; a
 * suggestion"): the best line on the board when no ticket posted, with a
 * stake sized by confidence. Never on a ticket, never in the record.
 */
function renderShowcaseCard(leg) {
  const open = trendPicksState.emblemOpen === leg.sportKey;
  const league = SPORT_SHORT[leg.sportKey] ?? leg.sportTitle ?? '';
  const likely = legLikelihood(leg);
  const units = suggestedUnits({ prob: likely, score: leg.score });
  return `<article class="trend-card pick-bet-card is-showcase" aria-label="Today's suggestion, not tracked">
    <div class="pick-bet-head">
      <button type="button" class="pick-emblem" data-pick-emblem="${esc(leg.sportKey)}" aria-expanded="${open ? 'true' : 'false'}" title="What this card is"><span class="pick-emblem-star">★</span> Today's suggestion <small>${esc(league)} · not tracked</small></button>
      <span class="pick-bet-book">${bookBadge(leg.bookId, leg.book)}${esc(leg.book)}</span>
      <span class="pick-bet-price">${esc(formatAmerican(leg.american))}</span>
      <span class="pick-bet-stake" title="Sized by confidence: half a unit to two">${esc(unitsLabel(units))} suggested</span>
    </div>
    ${open ? `<div class="pick-emblem-note" role="note">
      <p><strong>No Pixel's Pick cleared the bar today, so this is the likeliest play on the board</strong>${Number.isFinite(likely) ? ` (about ${esc(pct(likely))} to land, from its last 20 games and its price)` : ''}, offered as a suggestion.</p>
      <p>It is not a Pixel's Pick: ${esc((leg.shortOf ?? []).join('; '))}. It is not on a ticket and does not count toward the record, the units or the ROI.</p>
      <p>The stake is sized by confidence: ${esc(unitsLabel(units))} here, from half a unit to two; the likelier the play, the more units. Tap the player for the full numbers, or the price to open it at ${esc(leg.book)}.</p>
    </div>` : ''}
    <div class="pick-legs">${renderPickLeg(leg, showcaseBet(leg))}</div>
  </article>`;
}

/** The suggestion when the board's best is a tennis leg or a fight prop: the same emblem over a plain line. */
function renderBoardSuggestion(row) {
  return `<article class="trend-card pick-bet-card is-showcase" aria-label="Today's suggestion, not tracked">
    <div class="pick-bet-head">
      <span class="pick-emblem is-static"><span class="pick-emblem-star">★</span> Today's suggestion <small>${esc(row.league)} · not tracked</small></span>
      <span class="pick-bet-stake">${esc(unitsLabel(row.units))} suggested</span>
    </div>
    <div class="pick-board-row is-solo" ${row.go ? `data-board-go="${esc(row.go)}"` : ''}>${row.go ? `<button type="button" class="card-open pick-board-main"><strong>${esc(row.title)}</strong><small>${esc(row.sub)}</small></button>` : `<span class="pick-board-main"><strong>${esc(row.title)}</strong><small>${esc(row.sub)}</small></span>`}${row.price}</div>
  </article>`;
}

/**
 * The best play on the board per sport, in one card (2026-11-12
 * direction): the league boards' best lines, the best tennis leg and the
 * card's best fight prop, each with its stake by confidence. Not tracked.
 */
/**
 * On today's board: a game still to start, on today's Eastern date (2026-11-24, the owner, of a Friday NFL line shown
 * on a Tuesday as "Today's suggestion": "I don't want today's suggestions to be something on another day ... the best
 * on the board need to be that day. Not a ufc event a week from now or an NFL game on Friday").
 */
const onTodaysBoard = (ms, now = Date.now()) => Number.isFinite(ms) && ms > now && etDateString(ms) === etDateString(now);
function pickBoardRows() {
  const today = trendPicksState.data?.today ?? null;
  const now = Date.now();
  const rows = [];
  const legs = Object.values(today?.showcase ?? {}).filter((leg) => onTodaysBoard(leg.commenceMs, now));
  // The soccer leagues share one line: the best of them.
  const bySport = new Map();
  for (const leg of legs) { const k = String(leg.sportKey).startsWith('soccer_') ? 'soccer' : leg.sportKey; const cur = bySport.get(k); if (!cur || (leg.score ?? 0) > (cur.score ?? 0)) bySport.set(k, leg); }
  for (const [k, leg] of bySport) {
    const l20 = leg.periods?.l20;
    const likely = legLikelihood(leg);
    rows.push({ key: k, sportKey: leg.sportKey, league: k === 'soccer' ? 'Soccer' : (SPORT_SHORT[leg.sportKey] ?? leg.sportTitle ?? ''), confidence: likely ?? 0, american: leg.american, units: suggestedUnits({ prob: likely, score: leg.score }), leg,
      title: leg.playerName, sub: `${lineText(leg)}${l20?.games ? ` · L20 ${l20.hits}/${l20.games}` : ''} · ${teamAbbr(leg.away)} @ ${teamAbbr(leg.home)}`,
      price: pricePill(leg.bookId, leg.book, leg.american, leg.link) });
  }
  const tennis = (trendPicksState.tennisRows ?? []).filter((r) => onTodaysBoard(r.commenceMs, now) && Number.isFinite(r.american) && !(r.tennis?.flags ?? []).length)
    .sort((a, b) => (b.tennis?.score ?? 0) - (a.tennis?.score ?? 0) || (b.tennis?.prob ?? 0) - (a.tennis?.prob ?? 0))[0];
  const lean = (tennisState.data?.current?.leans ?? []).find((l) => onTodaysBoard(l.commenceMs, now) && Number.isFinite(l.main?.american));
  if (lean) rows.push({ key: 'tennis', sportKey: 'tennis', league: 'Tennis', confidence: lean.confidence, american: lean.main.american, units: lean.units ?? suggestedUnits({ prob: lean.confidence }), go: 'tennis',
    title: lean.main.short, sub: `${pct(lean.confidence)} to land · ${lean.how === 'straight' ? 'straight' : 'a parlay leg'} · ${lean.a} vs ${lean.b}`, price: pricePill(lean.main.bookId, lean.main.book, lean.main.american, lean.main.link) });
  else if (tennis) rows.push({ key: 'tennis', sportKey: 'tennis', league: 'Tennis', confidence: tennis.tennis?.prob ?? 0, american: tennis.american, units: suggestedUnits({ prob: tennis.tennis?.prob }), go: 'tennis',
    title: tennis.selection, sub: `${Number.isFinite(tennis.tennis?.prob) ? `${pct(tennis.tennis.prob)} by the model · ` : ''}${tennis.away} vs ${tennis.home}`, price: pricePill(tennis.bookKey, tennis.book, tennis.american, tennis.quotes?.[0]?.link ?? null) });
  const ufc = (ufcState.picks?.current ? ufcParlayRows(ufcState.picks) : []).filter((r) => onTodaysBoard(r.commenceMs, now) && Number.isFinite(r.american) && r.bookKey !== 'engine' && Number.isFinite(r.ufc?.chance))
    .sort((a, b) => (b.ufc?.score ?? 0) - (a.ufc?.score ?? 0) || (b.ufc?.chance ?? 0) - (a.ufc?.chance ?? 0))[0];
  if (ufc) rows.push({ key: 'ufc', sportKey: UFC_SPORT_KEY, league: 'UFC', confidence: ufc.ufc?.chance ?? 0, american: ufc.american, units: suggestedUnits({ prob: ufc.ufc?.chance }), go: 'ufc',
    title: ufc.selection, sub: `${pct(ufc.ufc.chance)} chance · ${ufc.away} vs ${ufc.home}`, price: pricePill(ufc.bookKey, ufc.book, ufc.american, ufc.quotes?.find((q) => q.bookKey === ufc.bookKey)?.link ?? null) });
  const order = ['basketball_nba', 'americanfootball_nfl', 'icehockey_nhl', 'soccer', 'tennis', 'ufc'];
  return rows.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
}
function renderPickBoard(rows) {
  if (!rows.length) return '';
  return `<section class="pick-board" aria-label="Best on the board by sport, not tracked">
    <div class="pick-board-head"><h2>Best on the board</h2><small>today's games · one per sport · not tracked · stake by confidence</small></div>
    ${rows.map((r) => `<div class="pick-board-row" ${r.leg ? `data-pick-leg="showcase:${esc(r.sportKey)}|0"` : r.go ? `data-board-go="${esc(r.go)}"` : ''}>
      <span class="pick-board-league">${esc(r.league)}</span>
      ${r.leg || r.go ? `<button type="button" class="card-open pick-board-main"><strong>${esc(r.title)}</strong><small>${esc(r.sub)}</small></button>` : `<span class="pick-board-main"><strong>${esc(r.title)}</strong><small>${esc(r.sub)}</small></span>`}
      <span class="pick-board-units" title="Suggested stake, sized by confidence">${esc(unitsLabel(r.units))}</span>
      ${r.price}
    </div>`).join('')}
  </section>`;
}

function openPickLeg(target) {
  const [betId, index] = String(target.dataset.pickLeg).split('|');
  const showcase = betId.startsWith('showcase:') ? trendPicksState.data?.today?.showcase?.[betId.slice('showcase:'.length)] : null;
  const bet = showcase ? showcaseBet(showcase) : [...(trendPicksState.data?.today?.bets ?? []), ...(trendPicksState.data?.history ?? []).flatMap((d) => d.bets ?? []), ...(trendPicksState.data?.mvp?.history ?? []).flatMap((d) => (d.picks ?? []).map((p) => p.bet))].find((b) => b.id === betId);
  const leg = bet?.legs?.[Number(index)];
  if (!leg) return;
  trendsState.detailPeriod = null;
  trendsState.betMore = false;
  openTrendsSheet('detail', { rowId: leg.id, row: legAsRow(leg, bet) });
}

/* ---- MVP Picks (worker/src/mvp-picks.js) ------------------------------------------------
   One player's same-game parlay: his team's usage leader, a number in each of points, rebounds
   and assists he has cleared in 90% of his games this season, against a bottom-five defense at
   his position. Listed most confident first; the tracked ones count, the rest are shown. */
const MVP_GROUP = { G: 'guards', F: 'forwards', C: 'centers' };
const ordinalOf = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const MVP_STAT = { points: 'Points', rebounds: 'Rebounds', assists: 'Assists' };
/** The whole MVP ticket on the book's slip: one link where the book takes a list, else its legs one at a time; and Onyx's copy for a user who has it. */
function mvpSlipFoot(bet) {
  const legs = bet.legs ?? [];
  const all = combinedSlipLink(bet.bookId, legs.map((l) => l.link));
  const onyx = onyxQuick(legs.map((l) => ({ selection: l.selection, game: l.away && l.home ? `${l.away} @ ${l.home}` : '' })));
  const one = legs.filter((l) => l.link);
  const main = all ? `<a class="pick-bet-link" href="${escUrl(all)}" target="_blank" rel="noopener">Add all ${legs.length} legs to your ${esc(bet.book)} slip ↗</a>`
    : one.length ? `<p class="row-sub mvp-onebyone">${esc(bet.book)} takes legs one at a time: ${one.map((l) => `<a href="${escUrl(l.link)}" target="_blank" rel="noopener">${esc(l.statLabel)} ${esc(String(Math.ceil(l.point)))}+ ↗</a>`).join(' ')}</p>`
    : bet.bookUrl ? `<a class="pick-bet-link" href="${escUrl(bet.bookUrl)}" target="_blank" rel="noopener">Open ${esc(bet.book)}</a>` : '';
  return main || onyx ? `<div class="pick-bet-foot">${main}${onyx}</div>` : '';
}
const mvpLinesText = (lines, withNames = false) => (lines ?? []).map((l) => `${withNames ? `${String(l.player).split(' ').at(-1)} ` : ''}${Math.ceil(l.point)}+ ${String(l.label ?? '').toLowerCase()}`).join(' · ');
/**
 * One MVP pick, condensed (2026-11-24: "way too long, condense it and show all 3 stats in one spot and still allow the
 * user to expand into each stat individually, also allow them to add all 3 legs and import them as a parlay"): a line
 * of facts, the legs as three short rows (a tap on one opens that stat in full), one button for the whole slip, and
 * the other ways to play it folded under.
 */
function renderMvpCard(pick) {
  const bet = pick.bet;
  const t = pick.together;
  const options = pick.options ?? [];
  const chosen = options.find((o) => o.kind === pick.play) ?? null;
  const lines = chosen?.lines ?? [];
  const pair = pick.play === 'pair';
  const worst = pick.dvp ? (pick.dvp.rank === 1 ? 'the worst' : `${ordinalOf(pick.dvp.rank)} worst`) : '';
  const flags = (pick.flags ?? []).filter((f) => f.tone !== 'good');
  const settled = bet.status === 'graded' || bet.status === 'void';
  const safe = options.find((o) => o.kind === 'safe');
  const title = pick.play === 'step' ? 'Stepped up for a better price' : pair ? `Paired with ${pick.partner?.player ?? 'a second player'}` : 'The 90% numbers';
  const note = pick.play === 'step' && safe ? `His 90% numbers (${mvpLinesText(safe.lines)}) come to about ${formatAmerican(safe.est.american)}, too short to play. These are the same three stats a step up.`
    : pair ? `Each player's 90% numbers on one slip, two different games. ${pick.partner?.mvp ? `${pick.partner.player} is an MVP pick too.` : `${pick.partner?.player ?? 'The second player'} is not an MVP pick (${pick.partner?.why ?? 'the matchup rule'}), but leads his team in usage and has the numbers.`}`
    : chosen && !chosen.playable ? `About ${formatAmerican(pick.est.american)} for all three: too short to play, and today there are no higher numbers or second player that clear the price.` : '';
  const mark = (leg) => (leg.result === 'win' ? '<span class="ufc-leg-mark is-win" aria-label="Won">✓</span>' : leg.result === 'loss' ? '<span class="ufc-leg-mark is-loss" aria-label="Lost">✕</span>' : leg.result === 'void' ? '<span class="ufc-leg-mark" aria-label="Void">–</span>' : '');
  const legRow = (leg, i) => {
    const l = lines[i] ?? {};
    return `<details class="mvp-leg"><summary>
        <span class="mvp-leg-stat">${pair ? `<small>${esc(String(leg.playerName).split(' ').at(-1))}</small>` : ''}<span class="mvp-leg-what">${esc(MVP_STAT[leg.statKey] ?? leg.statLabel)} <b>${esc(String(Math.ceil(leg.point)))}+</b></span></span>
        <span class="mvp-leg-rate">${l.games ? `${esc(String(l.hits))}/${esc(String(l.games))} <small>${Math.round((l.rate ?? 0) * 100)}%</small>` : ''}</span>
        <span class="mvp-leg-price">${esc(formatAmerican(leg.american))}</span>${mark(leg)}<span class="mvp-leg-caret" aria-hidden="true"></span>
      </summary>${renderPickLeg(leg, bet)}</details>`;
  };
  const wayTitle = (o) => (o.kind === 'safe' ? 'The 90% numbers' : o.kind === 'step' ? 'Stepped up' : `With ${o.partner?.player ?? 'a second player'}`);
  const ways = options.filter((o) => o.kind !== pick.play && (o.playable || o.kind === 'safe'));
  const wayRow = (o) => {
    const link = !settled && o.bet ? combinedSlipLink(o.bookId, o.bet.legs.map((l) => l.link)) : null;
    return `<div class="mvp-way"><div><strong>${esc(wayTitle(o))}</strong><small>${esc(mvpLinesText(o.lines, o.kind === 'pair'))}</small><small>${Math.round(o.chance * 100)}% chance · about ${esc(formatAmerican(o.est.american))} at ${esc(o.book)}${o.playable ? ` · take ${esc(formatAmerican(o.take.american))} or better` : ' · too short to play'}</small></div>${link ? `<a class="parlay-btn is-slip" href="${escUrl(link)}" target="_blank" rel="noopener">Add ↗</a>` : ''}</div>`;
  };
  return `<article class="trend-card pick-bet-card mvp-card ${pick.tracked ? 'is-tracked' : ''}" aria-label="MVP pick: ${esc(pick.player)}">
    <div class="pick-bet-head">
      <span class="mvp-rank" title="Confidence order">#${esc(String(pick.rank))}</span>
      <span class="pick-bet-type">${esc(pick.player)} <small>${esc(pick.team)} vs ${esc(pick.opponent)}</small></span>
      <span class="mvp-tag ${pick.tracked ? 'is-on' : ''}">${pick.tracked ? `Tracked · ${esc(String(bet.units))} unit` : 'Listed · not tracked'}</span>
      ${betResultBadge(bet)}
    </div>
    <p class="mvp-facts"><span><b>${esc(String(pick.usage))}%</b> usage, highest on ${esc(pick.team)}</span>${pick.dvp ? `<span>${esc(pick.opponent)} is <b>${esc(worst)}</b> of ${esc(String(pick.dvp.of))} vs ${esc(MVP_GROUP[pick.dvp.group] ?? 'his position')}</span>` : ''}<span><b>${Math.round((pick.chance ?? 0) * 100)}%</b> chance${t?.games ? `, all together ${esc(String(t.hits))}/${esc(String(t.games))}` : ''}</span></p>
    <div class="mvp-play">
      <div class="mvp-play-head"><strong>${esc(title)}</strong><span class="pick-bet-book">${bookBadge(bet.bookId, bet.book)}${esc(bet.book)}</span></div>
      ${bet.legs.map(legRow).join('')}
      <p class="mvp-take"><strong>Take it at ${esc(formatAmerican(pick.take.american))} or better</strong> <small>as one parlay. ${esc(bet.book)} should show about ${esc(formatAmerican(pick.est.american))}.</small></p>
      ${note ? `<p class="row-sub mvp-note">${esc(note)}</p>` : ''}
    </div>
    ${settled ? '' : mvpSlipFoot(bet)}
    ${settled ? '' : otherBooksFold(bet)}
    ${flags.length ? `<details class="mvp-fold"><summary>${flags.length} thing${flags.length === 1 ? '' : 's'} to weigh: ${esc(flags.map((f) => f.title).join(', '))}</summary><ul class="mvp-flags">${flags.map((f) => `<li class="is-${esc(f.tone)}"><strong>${esc(f.title)}.</strong> ${esc(f.text)}</li>`).join('')}</ul></details>` : '<p class="row-sub mvp-clear" title="Minutes, the injury report, his role, lineup changes and blowout risk">Vetted: nothing against it.</p>'}
    ${!pick.tracked && pick.why ? `<p class="row-sub mvp-why">Not tracked: ${esc(pick.why)}.</p>` : ''}
    ${ways.length ? `<details class="mvp-fold"><summary>Other ways to play it (${ways.length})</summary>${ways.map(wayRow).join('')}</details>` : ''}
  </article>`;
}
/**
 * The ticket at every other book (docs/book-ways.js; 2026-11-25, the owner, of a reader with neither of the books
 * the tickets named): a row a book, with the price of its legs multiplied, what moved to a lower number and what it
 * drops, one link for the slip where the book takes one, and Playbook's copy for every book, FanDuel included.
 * Stored on the ticket when it posted; a ticket from before that is read off its legs' own quotes.
 */
function otherBooksFold(bet, { open = false } = {}) {
  if (!bet || bet.status === 'graded' || bet.status === 'void') return '';
  const legs = (bet.legs ?? []).filter((l) => l.selection);
  const ways = Array.isArray(bet.books) ? bet.books : ticketAtBooks(legs, [], { exclude: bet.bookId });
  // Every sportsbook, not only the ones the odds feed prices the whole ticket at (2026-11-26: a ticket the feed had at Hard Rock
  // alone was whole at DraftKings and Fanatics): a book the feed has part of it at, or none, still gets the whole ticket for Playbook.
  const rows = ticketBookRows(legs, ways, { exclude: bookIdFor(bet.bookId) ?? bet.bookId });
  if (!rows.length) return '';
  const sameGame = Boolean(bet.mvp);
  const n = legs.length;
  const row = (w) => {
    const k = w.legs.length;
    const all = k > 1 ? combinedSlipLink(w.bookId, w.legs.map((l) => l.link)) : (w.legs[0]?.link ?? null);
    const moved = bookWayNote({ legs: w.legs, dropped: [] });
    const text = playbookText({ legs: w.ask, book: w.bookId, mention: playbookSettings().mention });
    const key = playbookKey(w.bookId, w.ask.map((l) => l.selection));
    const count = w.unpriced ? 'not in our odds feed' : w.complete ? `all ${k} leg${k === 1 ? '' : 's'} · about ${formatAmerican(w.american)}${sameGame ? ' with the legs multiplied' : ''}` : `${k} of ${n} legs in our odds feed · ${formatAmerican(w.american)} for ${k === 1 ? 'that one' : 'those'}`;
    // A book the feed has only part of the ticket at may still have all of it: Playbook reads the book itself.
    const note = w.unpriced ? `Playbook checks ${w.book} itself for the ticket.`
      : w.complete ? (moved || 'the ticket as drawn')
        : `${moved ? `${moved} · ` : ''}No ${w.dropped.map((d) => d.selection).join(' or ')} in our feed here. Playbook checks ${w.book} itself.`;
    const add = all ? `<a class="parlay-btn is-slip" href="${escUrl(all)}" target="_blank" rel="noopener" title="${esc(w.complete ? `Open ${w.book} with the ticket on your slip` : `Open ${w.book} with the ${k === 1 ? 'leg' : `${k} legs`} our feed has there`)}">${w.complete ? 'Add ↗' : `Add ${k} of ${n} ↗`}</a>` : '';
    return `<div class="mvp-way book-way ${w.complete ? 'is-whole' : ''}"><div><strong>${bookBadge(w.bookId, w.book)}${esc(w.book)} <small>${esc(count)}</small></strong><small>${esc(note)}</small></div><span class="book-way-acts">${add}${text ? `<span class="pb-block is-compact" data-pb-key="${esc(key)}" data-pb-text="${esc(text)}" data-pb-book="${esc(w.book)}"><button type="button" class="pb-btn" data-pb-copy title="Copy the whole ticket for Playbook, the Discord bot that makes a ${esc(w.book)} slip">Playbook</button><span class="pb-status" data-pb-status hidden></span></span>` : ''}</span></div>`;
  };
  const whole = rows.filter((w) => w.complete).length;
  // The books the feed has none of the ticket at share one row: a Playbook button each.
  const priced = rows.filter((w) => !w.unpriced);
  const rest = rows.filter((w) => w.unpriced);
  const restRow = rest.length ? `<div class="mvp-way book-way is-rest"><div><strong>Not in our odds feed</strong><small>Playbook checks each of these itself for the ticket.</small></div><span class="book-way-acts">${rest.map((w) => { const text = playbookText({ legs: w.ask, book: w.bookId, mention: playbookSettings().mention }); return text ? `<span class="pb-block is-compact" data-pb-key="${esc(playbookKey(w.bookId, w.ask.map((l) => l.selection)))}" data-pb-text="${esc(text)}" data-pb-book="${esc(w.book)}"><button type="button" class="pb-btn" data-pb-copy title="Copy the whole ticket for Playbook, the Discord bot that makes a ${esc(w.book)} slip">${esc(w.book)}</button><span class="pb-status" data-pb-status hidden></span></span>` : ''; }).join('')}</span></div>` : '';
  return `<details class="mvp-fold book-ways" ${open ? 'open' : ''}><summary>Other sportsbooks (${rows.length})${whole ? ` · ${whole} with the whole ticket` : ''}</summary><p class="row-sub book-ways-how">Add opens the book with the legs our odds feed has there: its number where it has one, else the nearest lower one. The feed does not carry every number a book posts, so a book can have the whole ticket when we show part of it or none. Playbook copies the whole ticket for its Discord bot, which checks the book itself and replies with a slip.</p>${priced.map(row).join('')}${restRow}</details>`;
}

/** The day's MVP Picks for the Pixel's Picks tab: every player who met the system, then who fell short and why. */
function renderMvpSection() {
  const mvp = trendPicksState.data?.mvp;
  const today = mvp?.today;
  if (!today) return '';
  const picks = today.picks ?? [];
  const near = today.near ?? [];
  if (!picks.length && !near.length) return '';
  const rec = mvp.record;
  const record = rec && (rec.wins || rec.losses) ? ` · record ${rec.wins}-${rec.losses}, ${signedUnits(rec.units)} units` : '';
  const head = `<h3 class="tennis-h3 mvp-h3">MVP Picks <small>one player, one same-game parlay${esc(record)}</small></h3>`;
  const how = `<p class="row-sub mvp-how">His team's top usage · points, rebounds and assists numbers he clears ${Math.round((mvp.rules?.rate ?? 0.9) * 100)}% of the time · a bottom-${mvp.rules?.bottom ?? 5} defense at his position. Most confident first.</p>`;
  const nearHtml = near.length ? `<details class="mvp-near"><summary>${picks.length ? 'Who fell short' : `No MVP pick yet today: ${near.length} usage leader${near.length === 1 ? '' : 's'} checked`}</summary><ul>${near.map((n) => `<li><strong>${esc(n.player)}</strong> <small>${esc(n.team)} · ${esc(String(n.usage))}% usage</small>: ${esc(n.why)}</li>`).join('')}</ul></details>` : '';
  return `${head}${how}${picks.map(renderMvpCard).join('')}${nearHtml}`;
}

/**
 * A ticket as one small card (2026-12-02, the owner, of a tab that ran a ticket down the page: "small cards with the
 * play presented first, condensed and easy to see all the legs in one spot, kind of like the discord posts ... click on
 * the card to expand each leg's info and the breakdown ... the links for all sportsbooks available"). The face is the
 * Discord card: the price and the book, every leg on a row with its record, when it tips and the stake. Under it, every
 * book that prices the ticket, each a link that puts the legs on that book's slip where the book takes one. A tap on
 * the face opens the legs in full (the breakdown, the chart, the research) with Playbook and the rest of the books.
 */
const pickOpen = new Set(); // the tickets opened to their legs, kept across a redraw of the tab
const PICK_TIER_CHIP = { perfect: 'Perfect', form: 'Form', strong: 'Strong', edge: 'Matchup edge', floor: 'High floor' };
function pickFaceLeg(leg) {
  const l20 = leg.periods?.l20;
  const home = String(espnAbbr(leg.sportKey, leg.home) ?? '').toUpperCase();
  const at = leg.team && home ? (String(leg.team).toUpperCase() === home ? 'vs' : '@') : 'vs';
  const sub = [leg.team, leg.opponent ? `${at} ${leg.opponent}` : null, l20?.games ? `${l20.hits}/${l20.games} last ${l20.games}` : null].filter(Boolean).join(' · ');
  const outcome = leg.result ? `<small class="pick-face-out is-${esc(leg.result)}">${esc(legResultText(leg))}</small>` : Number.isFinite(leg.american) ? `<small>${esc(formatAmerican(leg.american))}</small>` : '';
  return `<span class="pick-face-leg"><span class="pick-face-who"><b>${esc(leg.playerName ?? leg.selection ?? '')}</b><small>${esc(sub)}</small></span><span class="pick-face-sel"><b>${esc(leg.yesNo || !Number.isFinite(leg.point) ? lineText(leg) : `${sideWord(leg.side)} ${leg.point} ${leg.statLabel ?? leg.marketLabel ?? ''}`.trim())}</b>${outcome}</span></span>`;
}
/** Every book that prices the ticket, the ticket's own first: a link that fills the slip where the book takes one, else the book itself. */
function pickBooksStrip(bet) {
  if (bet.status === 'graded' || bet.status === 'void') return '';
  const legs = (bet.legs ?? []).filter((l) => l.selection);
  const n = legs.length;
  const ownId = bookIdFor(bet.bookId) ?? bet.bookId;
  const urlOf = (bookId) => SPORTSBOOKS[bookIdFor(bookId) ?? bookId]?.url ?? null;
  const ownSlip = (bet.type === 'parlay' && n > 1 ? combinedSlipLink(bet.bookId, bet.legs.map((l) => l.link)) : null) ?? bet.link ?? null;
  const chip = ({ bookId, book, american, slip, href, note = '', main = false }) => {
    // Two short lines, so two books sit side by side on a phone: the book, then its price and what it has of the ticket.
    const to = slip ?? href;
    const inner = `<span class="pick-book-name">${bookBadge(bookId, book)}<span>${esc(book)}</span></span><span class="pick-book-price">${Number.isFinite(american) ? `<b>${esc(formatAmerican(american))}</b>` : ''}${note ? `<small>${esc(note)}</small>` : ''}${slip ? '<span class="pick-book-go" aria-hidden="true">↗</span>' : ''}</span>`;
    if (!to) return `<span class="pick-book ${main ? 'is-main' : ''}">${inner}</span>`;
    const title = slip ? `Open ${book} with ${n === 1 ? 'the bet' : 'the legs'} on your slip` : `Open ${book} and add ${n === 1 ? 'the bet' : 'the legs'} there`;
    return `<a class="pick-book ${main ? 'is-main' : ''} ${slip ? 'is-slip' : ''}" href="${escUrl(to)}" target="_blank" rel="noopener" title="${esc(title)}" data-price-link>${inner}</a>`;
  };
  const ways = Array.isArray(bet.books) ? bet.books : ticketAtBooks(legs, [], { exclude: bet.bookId });
  const rows = ticketBookRows(legs, ways, { exclude: ownId });
  const priced = rows.filter((w) => !w.unpriced);
  const rest = rows.filter((w) => w.unpriced);
  const chips = [chip({ bookId: bet.bookId, book: bet.book, american: bet.american, slip: ownSlip, href: bet.bookUrl ?? urlOf(bet.bookId), main: true }), ...priced.map((w) => {
    const k = w.legs.length;
    const slip = k > 1 ? combinedSlipLink(w.bookId, w.legs.map((l) => l.link)) : (w.legs[0]?.link ?? null);
    const note = [w.complete ? '' : `${k} of ${n} legs`, w.moved ? 'line moved' : ''].filter(Boolean).join(' · ');
    return chip({ bookId: w.bookId, book: w.book, american: w.american, slip, href: urlOf(w.bookId), note });
  })];
  // The books our odds feed has none of the ticket at: Playbook writes their slip, in the breakdown.
  const more = rest.length ? `<button type="button" class="pick-book is-more" data-pick-toggle="${esc(bet.id)}" data-pick-books title="${esc(`${rest.map((w) => w.book).join(', ')}: not in our odds feed. Playbook writes the slip for each.`)}">+${rest.length} more</button>` : '';
  return `<div class="pick-books" role="group" aria-label="Add this ticket at a sportsbook"><span class="pick-books-h">Add to slip</span>${chips.join('')}${more}</div>`;
}
function renderBetCard(bet) {
  const open = pickOpen.has(bet.id);
  const games = new Set(bet.legs.map((l) => l.eventId ?? `${l.away}@${l.home}`)).size;
  const started = bet.commenceMs <= Date.now();
  const tier = PICK_TIER_CHIP[bet.tier];
  const bodyId = `pickBody-${String(bet.id).replace(/[^A-Za-z0-9_-]/g, '-')}`;
  return `<article class="trend-card pick-bet-card pick-card ${open ? 'is-open' : ''}" data-pick-card="${esc(bet.id)}" aria-label="${esc(betTypeLabel(bet))} at ${esc(bet.book)}">
    <button type="button" class="pick-face" data-pick-toggle="${esc(bet.id)}" aria-expanded="${open ? 'true' : 'false'}" aria-controls="${esc(bodyId)}">
      <span class="pick-face-top">
        <span class="pick-face-tag">Pixel's Pick</span>${tier ? `<span class="pick-face-tier">${esc(tier)}</span>` : ''}
        <span class="pick-face-price"><b>${esc(formatAmerican(bet.american))}</b><small>${esc(bet.book)}</small></span>
      </span>
      <span class="pick-face-panel">
        <span class="pick-face-kind"><b>${esc(betTypeLabel(bet))}</b><small>${games} game${games === 1 ? '' : 's'}</small></span>
        ${bet.legs.map(pickFaceLeg).join('')}
        <span class="pick-face-foot"><small>${started ? 'Started' : 'Tips'} ${esc(trendTimeFmt.format(new Date(bet.commenceMs)))}</small><span class="pick-face-stake">Recommended <b>${esc(String(bet.units))}u</b></span>${bet.status === 'pending' && !started ? '' : betResultBadge(bet)}</span>
      </span>
      <span class="pick-face-more"><span data-pick-more-label>${open ? 'Hide the breakdown' : 'Legs and breakdown'}</span><span class="pick-face-caret" aria-hidden="true"></span></span>
    </button>
    ${pickBooksStrip(bet)}
    <div class="pick-card-body" id="${esc(bodyId)}" ${open ? '' : 'hidden'}>
      ${betTierNote(bet)}
      <div class="pick-legs">${bet.legs.map((leg) => renderPickLeg(leg, bet)).join('')}</div>
      ${betOutcomeWhy(bet) ? `<p class="pick-note pick-why">${esc(betOutcomeWhy(bet))}</p>` : ''}
      ${ticketSlipFoot(bet)}
      ${otherBooksFold(bet, { open: true })}
    </div>
  </article>`;
}
/** Open or close a ticket's breakdown where it stands; `books` opens it and brings the rest of the sportsbooks into view. */
function togglePickCard(id, { books = false } = {}) {
  const card = [...(el.trendPicksBody?.querySelectorAll('[data-pick-card]') ?? [])].find((c) => c.dataset.pickCard === id);
  if (!card) return;
  const open = books ? true : !pickOpen.has(id);
  if (open) pickOpen.add(id); else pickOpen.delete(id);
  card.classList.toggle('is-open', open);
  const body = card.querySelector('.pick-card-body');
  if (body) body.hidden = !open;
  card.querySelector('.pick-face')?.setAttribute('aria-expanded', open ? 'true' : 'false');
  const label = card.querySelector('[data-pick-more-label]');
  if (label) label.textContent = open ? 'Hide the breakdown' : 'Legs and breakdown';
  if (books) { const fold = card.querySelector('.book-ways'); if (fold) { fold.open = true; fold.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }
}

/** The days with a settled bet in the filter, oldest first, each with its net and the running total in units. */
function pickGraphDays() {
  const days = [...(trendPicksState.data?.history ?? [])].reverse();
  const out = [];
  let running = 0;
  for (const day of days) {
    const bets = (day.bets ?? []).filter((b) => betMatches(b) && (b.status === 'graded' || b.status === 'void'));
    if (!bets.length) continue;
    const net = bets.reduce((s, b) => s + (b.net ?? 0), 0);
    running += net;
    out.push({ date: day.date, bets, net, cumulative: running });
  }
  return out;
}

function renderPickGraph() {
  if (!el.trendPicksGraph) return;
  const days = pickGraphDays();
  if (!days.length) {
    el.trendPicksGraph.innerHTML = '<p class="empty">The graph starts once the first ticket settles.</p>';
    return;
  }
  const W = 920; const H = 260; const PAD_L = 54; const PAD_R = 20; const PAD_T = 24; const PAD_B = 34;
  const values = days.map((d) => d.cumulative);
  const minV = Math.min(0, ...values); const maxV = Math.max(0, ...values);
  const range = maxV - minV || 1;
  const xAt = (i) => PAD_L + (days.length === 1 ? (W - PAD_L - PAD_R) / 2 : (i / (days.length - 1)) * (W - PAD_L - PAD_R));
  const yAt = (v) => PAD_T + (1 - (v - minV) / range) * (H - PAD_T - PAD_B);
  const last = days[days.length - 1].cumulative;
  const lineColor = last >= 0 ? '#4ade80' : '#ef4444';
  const points = days.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.cumulative).toFixed(1)}`).join(' ');
  const area = `${xAt(0).toFixed(1)},${yAt(0).toFixed(1)} ${points} ${xAt(days.length - 1).toFixed(1)},${yAt(0).toFixed(1)}`;
  const ticks = [minV, 0, maxV].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
  const grid = ticks.map((v) => `<line x1="${PAD_L}" y1="${yAt(v).toFixed(1)}" x2="${W - PAD_R}" y2="${yAt(v).toFixed(1)}" stroke="var(--line)" stroke-width="${v === 0 ? 1.5 : 0.6}" ${v === 0 ? '' : 'stroke-dasharray="3,3"'}/><text x="${PAD_L - 8}" y="${(yAt(v) + 3).toFixed(1)}" font-size="10" fill="var(--muted)" text-anchor="end">${esc(unitsText(v))}</text>`).join('');
  const labelEvery = Math.max(1, Math.ceil(days.length / 8));
  const labels = days.map((d, i) => (i % labelEvery === 0 || i === days.length - 1) ? `<text x="${xAt(i).toFixed(1)}" y="${H - 10}" font-size="10" fill="var(--muted)" text-anchor="middle">${esc(pickShortFmt.format(new Date(`${d.date}T12:00:00`)))}</text>` : '').join('');
  const dots = days.map((d, i) => `<g class="pick-dot ${trendPicksState.hover === i ? 'is-on' : ''}" data-pick-day="${i}" tabindex="0" role="button" aria-label="${esc(pickDayFmt.format(new Date(`${d.date}T12:00:00`)))}: ${esc(unitsText(d.net))}">
      <circle cx="${xAt(i).toFixed(1)}" cy="${yAt(d.cumulative).toFixed(1)}" r="16" fill="transparent"/>
      <circle cx="${xAt(i).toFixed(1)}" cy="${yAt(d.cumulative).toFixed(1)}" r="5" fill="${d.net >= 0 ? '#4ade80' : '#ef4444'}" stroke="#0b0b14" stroke-width="2"/>
    </g>`).join('');
  const hover = trendPicksState.hover != null ? days[trendPicksState.hover] : null;
  const tip = hover ? `<div class="pick-tip" style="left:${(xAt(trendPicksState.hover) / W * 100).toFixed(2)}%">
      <p class="pick-tip-head"><strong>${esc(pickDayFmt.format(new Date(`${hover.date}T12:00:00`)))}</strong> <span class="${hover.net >= 0 ? 'is-win' : 'is-loss'}">${esc(unitsText(hover.net))}</span> <small>${esc(unitsText(hover.cumulative))} to date</small></p>
      ${hover.bets.map((b) => `<p class="pick-tip-bet"><span class="pick-result is-${esc(b.result)}">${esc(RESULT_LABEL[b.result] ?? b.result)}</span> ${esc(betTypeLabel(b))} at ${esc(b.book)} ${esc(formatAmerican(b.american))}: ${esc(b.legs.map((l) => l.selection).join(' + '))}</p>`).join('')}
    </div>` : '';
  el.trendPicksGraph.innerHTML = `<div class="pick-graph-wrap">
    <svg class="pick-graph-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Running total in units by day">
      ${grid}
      <polygon points="${area}" fill="${lineColor}" opacity="0.08"/>
      <polyline points="${points}" fill="none" stroke="${lineColor}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}${labels}
    </svg>${tip}</div>
    <p class="pick-graph-foot">Each dot is a day; hover or tap it for the day's tickets. ${esc(unitsText(last))} over ${days.length} day${days.length === 1 ? '' : 's'}, one unit a ticket.</p>`;
}

/**
 * Why a day has no ticket, in the day's own numbers (2026-11-25, of "51 lines qualified and 0 passed on research, the
 * rest had no usable price": "51 lines qualifying but nothing researched or making the pick?"). How many lines are
 * perfect, how many of them a ticket could use at their price, what the research dropped, and whether the wider look
 * (the strong lines) has run. When it has and still found nothing, it says there is nothing worth a tracked play.
 */
function noTicketText(today) {
  const n = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const perfect = today.considered ?? 0;
  const dropped = today.passed?.length ?? 0;
  const closed = Boolean(today.closedAt);
  const parts = [];
  if (perfect) parts.push(`${n(perfect, 'perfect line')} (every one of the last 20)${Number.isFinite(today.usable) ? `, ${today.usable} priced where a ticket can use ${today.usable === 1 ? 'it' : 'them'}` : ''}${dropped ? `, ${dropped} dropped on research` : ''}.`);
  else parts.push('No perfect line (every one of the last 20) on the board.');
  if (today.wide) parts.push(today.strong ? `The wider look had ${n(today.strong, 'strong line')} and none made a ticket at a fair price: nothing worth a tracked play.` : 'The wider look found no strong line at a fair price either: nothing worth a tracked play.');
  else if (!closed) parts.push('The wider look (90%+ lines at a fair price) opens at 10 AM ET.');
  if (today.checkedAt && !closed) parts.push(`Checked ${trendTimeFmt.format(new Date(today.checkedAt))}; it looks again every hour.`);
  return `No ticket ${today.wide || closed ? 'today' : 'yet'}: ${parts.join(' ')}`;
}

function renderTrendPicks() {
  if (!el.trendPicksBody) return;
  const d = trendPicksState.data;
  if (el.trendPicksFilters) {
    el.trendPicksFilters.innerHTML = PICK_FILTERS.map(([key, label]) => `<button type="button" class="league-chip is-sport ${trendPicksState.filter === key ? 'is-active' : ''}" data-pick-filter="${esc(key)}" aria-pressed="${trendPicksState.filter === key ? 'true' : 'false'}">${key === 'all' ? '' : sportIcon(key)}<span class="league-chip-label">${esc(label)}</span>${chipTick(trendPicksState.filter === key)}</button>`).join('');
  }
  // Tennis (2026-11-06: "I don't see tennis tabs in Pixel's Picks"): its own plays, record and days under the Tennis chip.
  if (el.trendPicksUfc) el.trendPicksUfc.hidden = trendPicksState.filter === 'tennis';
  if (el.trendPicksTennis) el.trendPicksTennis.hidden = trendPicksState.filter !== 'all';
  if (trendPicksState.filter === 'tennis') return renderTennisPicksTab();
  // The day's picks are not in yet (2026-11-25: "it just sits there ... with no indication of loading"): the loader, never
  // "no tickets today", which is only true once the answer is here. A read that failed says so.
  if (!trendPicksState.loaded) {
    el.trendPicksStatus.textContent = trendPicksState.failed ? "Couldn't load this right now. Try again in a moment." : '';
    el.trendPicksBody.innerHTML = trendPicksState.failed ? '' : loaderHtml("Pixel's Picks are loading", { size: 'full' });
    return;
  }
  const today = d?.today ?? null;
  const bets = (today?.bets ?? []).filter(betMatches);
  // The board card sits under the pick (or the suggestion) every day: the best play per sport in one place.
  const board = pickBoardRows().filter((r) => trendPicksState.filter === 'all' || betMatches({ sportKey: r.sportKey }));
  // The tennis picks stand beside the tickets: every tennis play the read marked high conviction, however many there are.
  const tennisPicks = trendPicksState.filter === 'all' ? tennisPixelPicks() : [];
  const tennisHtml = tennisPicks.length ? `<h3 class="tennis-h3">Tennis Pixel's Picks <small>high conviction · tracked in the tennis record · stake by confidence</small></h3>${tennisPicks.map(renderTennisPixelPick).join('')}` : '';
  const tennisWord = tennisPicks.length ? `${tennisPicks.length} tennis pick${tennisPicks.length === 1 ? '' : 's'}` : '';
  // The UFC card's tickets (2026-11-14: "add these to the pixel picks ... have them on the ufc tab as well"): the same cards the UFC tab shows, while the card is the next one up.
  const ufcPicks = trendPicksState.filter === 'all' ? ((ufcState.picks?.current?.bets ?? []).filter((p) => p.status !== 'void')) : [];
  const ufcHtml = ufcPicks.length ? `<h3 class="tennis-h3">UFC Pixel's Picks <small>${esc(ufcState.picks.current.eventName ?? '')} · tracked in the UFC record</small></h3>${ufcPicks.map(renderUfcPickCard).join('')}` : '';
  const ufcWord = ufcPicks.length ? `${ufcPicks.length} UFC pick${ufcPicks.length === 1 ? '' : 's'}` : '';
  const extraWord = [ufcWord, tennisWord].filter(Boolean).join(' and ');
  // What is today's, and what is a later day's (a UFC card stays on the tab all week; a tennis pick can be tomorrow's match).
  const todayEt = etDateString(Date.now());
  const isToday = (ms) => Number.isFinite(ms) && etDateString(ms) === todayEt;
  const ufcToday = ufcPicks.length > 0 && (isToday(ufcState.picks?.current?.lockMs) || ufcPicks.some((p) => isToday(p.commenceMs)));
  const tennisToday = tennisPicks.some(({ play, lean }) => isToday(play?.commenceMs ?? lean?.commenceMs));
  // The MVP Picks, under All and under the NBA: the picks lead the tab; with none, the list of who fell short closes it.
  const mvpOn = trendPicksState.filter === 'all' || trendPicksState.filter === 'basketball_nba';
  const mvpHtml = mvpOn ? renderMvpSection() : '';
  const mvpPicks = mvpOn ? (d?.mvp?.today?.picks ?? []).length : 0;
  const picksToday = bets.length > 0 || mvpPicks > 0 || ufcToday || tennisToday;
  const boardHtml = renderPickBoard(board);
  const todayHtml = (mvpPicks ? mvpHtml : '') + (bets.length ? `<div class="pick-cards">${bets.map(renderBetCard).join('')}</div>` : '') + (ufcToday ? ufcHtml : '') + (tennisToday ? tennisHtml : '');
  const laterHtml = (ufcToday ? '' : ufcHtml) + (tennisToday ? '' : tennisHtml);
  const mvpTail = mvpPicks ? '' : mvpHtml;
  if (bets.length) {
    el.trendPicksStatus.textContent = `${bets.length} ticket${bets.length === 1 ? '' : 's'} today${extraWord ? ` and ${extraWord}` : ''} · posted ${trendTimeFmt.format(new Date(bets[0].postedAt))} · one unit a ticket`;
    el.trendPicksBody.innerHTML = todayHtml + boardHtml + laterHtml + mvpTail;
  } else {
    const noTicket = today ? (today.bets?.length ? 'No ticket in this league today.' : noTicketText(today)) : 'No tickets drawn yet today. The draw runs after each Trends build.';
    const extras = extraWord ? ` ${extraWord[0].toUpperCase()}${extraWord.slice(1)} ${ufcToday || tennisToday ? 'today' : 'coming up'}.` : '';
    const notes = [...(today?.passed ?? []).map((x) => `<li><strong>${esc(x.selection)}</strong>: ${esc((x.reasons ?? []).join('; ') || 'the research came back against it')}</li>`), ...(today?.unused ?? []).map((x) => `<li><strong>${esc(x.selection)}</strong>: passed research, ${esc(x.reason)}</li>`)];
    const notesHtml = notes.length ? `<div class="pick-passed"><p class="row-sub">Qualified today:</p><ul>${notes.join('')}</ul></div>` : '';
    if (picksToday) {
      el.trendPicksStatus.textContent = `${noTicket}${extras}`;
      el.trendPicksBody.innerHTML = todayHtml + boardHtml + laterHtml + notesHtml + mvpTail;
    } else {
      // No pick today: the board leads (2026-11-24: "I want the best on the board to be the first thing if there are no
      // pixel picks"), then its likeliest play opened up as the day's suggestion, untracked. Never one priced so short it
      // pays nothing: -300 is the floor while anything else is on the board.
      const fair = board.filter((r) => !(r.american < -300));
      const top = [...(fair.length ? fair : board)].sort((a, b) => b.confidence - a.confidence || b.units - a.units)[0] ?? null;
      el.trendPicksStatus.textContent = `${noTicket}${extras}${top ? ' Today\'s suggestion, under the board, is the likeliest play on it at a fair price, and is not tracked.' : board.length ? '' : ' Nothing is left on today\'s board.'}`;
      el.trendPicksBody.innerHTML = boardHtml + (top ? (top.leg ? renderShowcaseCard(top.leg) : renderBoardSuggestion(top)) : '') + laterHtml + notesHtml + mvpTail;
    }
  }
  const rec = trendPicksState.filter === 'all' ? d?.record : d?.bySport?.[trendPicksState.filter];
  if (el.trendPicksRecord) {
    el.trendPicksRecord.innerHTML = rec
      ? `<p class="pick-record">${rec.wins}-${rec.losses}${rec.pushes ? `-${rec.pushes}` : ''} <small>${esc(signedUnits(rec.units))} units · ${esc(roiText(rec.roi))} on ${rec.risked ?? 0} risked, one unit a ticket</small></p>`
      : '<p class="pick-record">0-0</p>';
  }
  renderPickGraph();
  const history = (d?.history ?? []).map((day) => ({ ...day, bets: (day.bets ?? []).filter(betMatches) })).filter((day) => day.bets.length);
  if (el.trendPicksHistory) el.trendPicksHistory.innerHTML = history.length ? history.map((day) => `
      <div class="pick-day">
        <h3>${esc(pickDayFmt.format(new Date(`${day.date}T12:00:00`)))}</h3>
        ${day.bets.map((b) => `<div class="pick-row">
          <span class="pick-row-sel"><b>${esc(betTypeLabel(b))}</b> at ${esc(b.book)} <small>${esc(formatAmerican(b.american))}</small><br><span class="pick-row-legs">${esc(b.legs.map((l) => `${l.selection}${l.result ? ` (${legResultText(l)})` : ''}`).join(' + '))}</span>${betOutcomeWhy(b) ? `<br><span class="pick-row-why">${esc(betOutcomeWhy(b))}</span>` : ''}</span>
          <span class="pick-result is-${esc(b.result ?? 'pending')}">${esc(b.status === 'pending' ? (b.commenceMs <= Date.now() ? 'In play' : 'Pending') : betResultText(b))}</span>
        </div>`).join('')}
      </div>`).join('') : '<p class="empty">No tickets in the last 60 days yet.</p>';
}

el.trendPicksView?.addEventListener('click', (event) => {
  if (event.target.closest('[data-price-link], .pick-bet-link')) return; // the book's link, not the card
  const toggle = event.target.closest('[data-pick-toggle]');
  if (toggle) { togglePickCard(toggle.dataset.pickToggle, { books: toggle.hasAttribute('data-pick-books') }); return; }
  const player = event.target.closest('[data-open-player]');
  if (player) { openPlayerByName(player.dataset.openPlayer, 'team'); return; }
  // A UFC ticket here opens the UFC tab, where its bouts and their breakdowns are.
  if (event.target.closest('.ufc-pick[data-bout-link]') && !event.target.closest('a, button, .pb-block')) { setActiveTab('ufc'); return; }
  const tennisPlayer = event.target.closest('[data-tennis-player]');
  if (tennisPlayer) { openPlayerByName(tennisPlayer.dataset.tennisPlayer, 'tennis'); return; }
  const leg = event.target.closest('[data-pick-leg]');
  if (leg) return openPickLeg(leg);
  const emblem = event.target.closest('[data-pick-emblem]');
  if (emblem) { const k = emblem.dataset.pickEmblem; trendPicksState.emblemOpen = trendPicksState.emblemOpen === k ? null : k; renderTrendPicks(); return; }
  const chip = event.target.closest('[data-pick-filter]');
  if (chip) { trendPicksState.filter = chip.dataset.pickFilter; trendPicksState.hover = null; renderTrendPicks(); return; }
  const tennisWhy = event.target.closest('[data-tennis-why]');
  if (tennisWhy) { toggleTennisWhy(tennisWhy); renderTrendPicks(); return; }
  const boardRow = event.target.closest('[data-board-go]');
  if (boardRow && !event.target.closest('[data-price-link]')) { const go = boardRow.dataset.boardGo; if (go === 'tennis') { trendPicksState.filter = 'tennis'; renderTrendPicks(); } else if (go === 'ufc') setActiveTab('ufc'); return; }
  const dot = event.target.closest('[data-pick-day]');
  if (dot) { const i = Number(dot.dataset.pickDay); trendPicksState.hover = trendPicksState.hover === i ? null : i; renderPickGraph(); return; }
  const ufcDot = event.target.closest('[data-ufc-dot]');
  if (ufcDot) { const i = Number(ufcDot.dataset.ufcDot); ufcState.graphHover = ufcState.graphHover === i ? null : i; renderUfcLedger(); }
});
el.trendPicksView?.addEventListener('pointerover', (event) => {
  const dot = event.target.closest('[data-pick-day]');
  if (!dot || event.pointerType === 'touch') return;
  const i = Number(dot.dataset.pickDay);
  if (trendPicksState.hover !== i) { trendPicksState.hover = i; renderPickGraph(); }
});
el.trendPicksView?.addEventListener('keydown', (event) => {
  if (event.target.closest('a, button, input, select, textarea, summary')) return; // a control acts for itself: its click opens the leg
  const leg = event.target.closest('[data-pick-leg]');
  if (leg && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); return openPickLeg(leg); }
  const dot = event.target.closest('[data-pick-day]');
  if (dot && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); const i = Number(dot.dataset.pickDay); trendPicksState.hover = trendPicksState.hover === i ? null : i; renderPickGraph(); }
});

/* ================================================================ */
/* Players: any player's game log at a number (worker/src/player-search.js). One search over every  */
/* sport (2026-11-12: "have it search all sports, remove the sports to toggle"): the NBA, NFL, NHL   */
/* and soccer indexes, the tennis players and the UFC fighters, each result tagged with its league.  */
/* ================================================================ */

const playersState = {
  sport: 'basketball_nba', index: {}, stats: {}, all: null, matches: [], player: null, stat: '', side: 'over', point: '',
  log: null, loading: false, window: 'all', filters: { opponent: '', venue: 'both', seasons: null, playoffs: 'include' }, focus: -1,
};
const PLAYER_LEAGUES = [['basketball_nba', 'NBA'], ['americanfootball_nfl', 'NFL'], ['icehockey_nhl', 'NHL'], ['soccer', 'Soccer']];
/** The tab a league's rows sit under: the five soccer leagues share the one Soccer tab. */
const playerTabOf = (sportKey) => (String(sportKey ?? '').startsWith('soccer_') ? 'soccer' : sportKey);
/** The league a player's log, logos and season names live under: his own on the Soccer tab, the tab's elsewhere. */
const playerSportOf = (p) => p?.sportKey ?? p?.tab ?? playersState.sport;
const foldName = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** One league's index, read once; a read that fails is tried again the next time the tab opens. */
async function loadPlayerIndex(sport) {
  if (playersState.index[sport]) return;
  try {
    const url = new URL('/players', CONFIG.WORKER_URL); url.searchParams.set('sport', sport);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const body = await res.json();
    playersState.index[sport] = body.players ?? [];
    playersState.stats[sport] = body.stats ?? [];
    playersState.all = null;
  } catch { /* left unread */ }
}
/** The tennis players (the Trends tab's tennis read) and the UFC fighters (the UFC tab's index), read here when their own tabs have not. */
async function loadPlayerExtras() {
  const jobs = [];
  if (!tennisTrendsState.data) jobs.push(fetch(new URL('/tennis/trends', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d && !tennisTrendsState.data) tennisTrendsState.data = d; }).catch(() => {}));
  if (!ufcState.fighters) jobs.push(fetch(new URL('/ufc/fighters', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } }).then((r) => r.json()).then((d) => { if (!ufcState.fighters) ufcState.fighters = d.fighters ?? []; }).catch(() => {}));
  await Promise.all(jobs);
  playersState.all = null;
}
/** Every sport's players, loaded together; with a league named, that one is waited for and the rest follow. */
async function loadPlayers(sport = null) {
  if (!el.playersView || !CONFIG.WORKER_URL) return;
  const have = () => PLAYER_LEAGUES.every(([k]) => playersState.index[k]) && tennisTrendsState.data && ufcState.fighters;
  if (have()) { renderPlayers(); return; }
  if (!playersState.player) showLoading(el.playersStatus, 'Loading players…');
  const landed = () => { renderPlayers(); if (document.activeElement === el.playersQuery) renderPlayerList(); };
  const everything = Promise.all([...PLAYER_LEAGUES.map(([k]) => loadPlayerIndex(k).then(landed)), loadPlayerExtras().then(landed)]).then(() => {
    if (playersState.player || playersState.log) return;
    const n = allPlayers().length;
    el.playersStatus.textContent = n ? `${n.toLocaleString()} players and fighters across the NBA, NFL, NHL, soccer, tennis and the UFC. Type a name.` : "Couldn't load this right now. Try again in a moment.";
  });
  await (sport ? loadPlayerIndex(sport) : everything);
  renderPlayers();
}

/** Every searchable name in one list, each tagged with where it came from: a league's index (kind team, with its tab), a tennis player, a UFC fighter. */
function allPlayers() {
  if (playersState.all) return playersState.all;
  const out = [];
  for (const [tab] of PLAYER_LEAGUES) for (const p of playersState.index[tab] ?? []) out.push({ ...p, kind: 'team', tab, tag: SPORT_SHORT[p.sportKey ?? tab] ?? tab });
  for (const p of tennisTrendsState.data?.players ?? []) out.push({ kind: 'tennis', id: `${p.tour}:${p.key}`, name: p.name, team: '', tag: TENNIS_TOUR_LABEL[p.tour] ?? 'Tennis', meta: p.record ?? '', tennis: p });
  for (const f of ufcState.fighters ?? []) out.push({ kind: 'ufc', id: f.id, name: f.name, team: '', tag: 'UFC', meta: [f.weightClass, f.record ? recordText(f.record) : null].filter(Boolean).join(' · '), nickname: f.nickname ?? null, fighter: f });
  for (const p of out) p.folded = foldName(p.nickname ? `${p.name} ${p.nickname}` : p.name);
  playersState.all = out;
  return out;
}

/** Players whose name contains the typed words, as the user types, across every sport; up to twelve. */
function playerMatches(query) {
  const words = foldName(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const list = allPlayers();
  const scored = [];
  for (const p of list) {
    const name = p.folded;
    if (!words.every((w) => name.includes(w))) continue;
    scored.push({ p, rank: name.startsWith(words[0]) ? 0 : name.split(' ').some((part) => part.startsWith(words[0])) ? 1 : 2 });
  }
  return scored.sort((a, b) => a.rank - b.rank || a.p.name.localeCompare(b.p.name)).slice(0, 12).map((x) => x.p);
}

function renderPlayerList() {
  const matches = playerMatches(el.playersQuery.value);
  playersState.matches = matches;
  el.playersList.hidden = !matches.length;
  el.playersList.innerHTML = matches.map((p, i) => `<li role="option" class="${i === playersState.focus ? 'is-focus' : ''}" data-player-id="${esc(p.id)}" data-player-i="${i}" aria-selected="${i === playersState.focus}">
      ${p.kind === 'ufc' ? ufcAvatar(p.fighter, 34) : p.headshot ? `<img src="${esc(p.headshot)}" alt="" loading="lazy">` : '<span class="players-initials"></span>'}
      <span class="players-name">${esc(p.name)}${p.nickname ? ` <small>"${esc(p.nickname)}"</small>` : ''}</span><span class="players-meta"><span class="trend-league">${esc(p.tag)}</span>${p.kind === 'team' ? `${esc(p.team)}${p.position ? ` · ${esc(p.position)}` : ''}` : esc(p.meta ?? '')}</span>
    </li>`).join('');
}

function pickPlayer(player) {
  // A fighter has no game log at a number: his sheet (the record, the last five, the methods) opens over the tab.
  if (player.kind === 'ufc') { el.playersList.hidden = true; el.playersQuery.value = player.name; openUfcFighter(player.id, player.name); return; }
  playersState.player = player;
  // The league follows the player, so the prop types offered are his league's.
  if (player.kind !== 'tennis' && player.tab) playersState.sport = player.tab;
  playersState.log = null;
  playersState.filters = { opponent: '', venue: 'both', seasons: null, playoffs: 'include' };
  el.playersQuery.value = player.name;
  el.playersList.hidden = true;
  renderPlayers();
}

function renderPlayers() {
  if (!el.playersView) return;
  const picked = playersState.player;
  const tennis = picked?.kind === 'tennis';
  // The prop types are the picked player's league's; none until a player is picked.
  const stats = picked && !tennis ? playersState.stats[playersState.sport] ?? [] : [];
  if (picked && !tennis && !stats.some((s) => s.key === playersState.stat)) playersState.stat = stats[0]?.key ?? '';
  el.playersStat.innerHTML = stats.length ? stats.map((s) => `<option value="${esc(s.key)}" ${s.key === playersState.stat ? 'selected' : ''}>${esc(s.label)}</option>`).join('') : '<option value="">Pick a player first</option>';
  el.playersStat.disabled = !stats.length;
  if (el.playersForm) el.playersForm.hidden = tennis;
  // A yes-or-no stat asks yes or no, and no amount (2027-01-02: "there's no double double stat to pick").
  const yesNo = playerYesNo();
  const sideKind = yesNo ? 'yesno' : 'number';
  if (el.playersSide.dataset.kind !== sideKind) {
    el.playersSide.dataset.kind = sideKind;
    el.playersSide.innerHTML = yesNo ? '<option value="over">Yes</option><option value="under">No</option>' : '<option value="over">Over</option><option value="record">To record</option><option value="under">Under</option>';
    const sideLabel = el.playersSide.closest('label')?.querySelector('span'); if (sideLabel) sideLabel.textContent = yesNo ? 'Yes or no' : 'Over, record, under';
  }
  el.playersSide.value = playerSide();
  const pointField = el.playersPoint.closest('label'); if (pointField) pointField.hidden = yesNo;
  el.playersForm?.classList.toggle('is-yesno', yesNo);
  if (document.activeElement !== el.playersPoint) el.playersPoint.value = playersState.point;
  const p = playersState.player;
  const injury = playersState.log?.player?.injury ?? null;
  el.playersPicked.innerHTML = tennis ? `<div class="players-card"><div><p class="trend-player">${esc(p.name)}<span class="trend-league">${esc(p.tag)}</span></p><p class="trend-line">${esc(p.meta ?? '')}</p></div><button type="button" class="players-clear" data-players-clear aria-label="Clear player">×</button></div>` : p ? `<div class="players-card">${avatarHtml({ playerName: p.name, team: p.team, sportKey: playerSportOf(p), headshot: p.headshot }, 'trend-avatar')}<div><p class="trend-player">${esc(p.name)}<small>${esc(p.team)}</small><span class="trend-league">${esc(p.tag ?? SPORT_SHORT[playerSportOf(p)] ?? '')}</span></p><p class="trend-line">${esc(p.position ?? '')}</p>${injuryTag(injury)}</div><button type="button" class="players-clear" data-players-clear aria-label="Clear player">✕</button></div>` : '';
  el.playersSearchBtn.disabled = tennis || !playerReady();
  // A tennis player has no game log at a number here: his card from the Trends tab, every line open.
  if (tennis) { tennisTrendsState.open[`${p.tennis.tour}:${p.tennis.key}`] = true; el.playersResult.innerHTML = renderTennisTrendPlayer(p.tennis); el.playersStatus.textContent = 'Tennis lines are the highest number the player cleared in most of his recent matches; the full tour is on the Trends tab.'; return; }
  renderPlayerResult();
}

/** The stat picked, as the league lists it; a yes-or-no one (a double double, a triple double) has no number to set. */
const playerStatMeta = () => (playersState.stats[playersState.sport] ?? []).find((s) => s.key === playersState.stat) ?? null;
const playerYesNo = () => Boolean(playerStatMeta()?.yesNo);
/** The number and the side a search runs on: a yes-or-no stat is "over a half" for yes and "under a half" for no. */
const playerPoint = () => (playerYesNo() ? 0.5 : Number(playersState.point));
const playerSide = () => (playerYesNo() ? (playersState.side === 'under' ? 'under' : 'over') : playersState.side);
const playerReady = () => Boolean(playersState.player && playersState.stat && (playerYesNo() || (playersState.point !== '' && Number.isFinite(Number(playersState.point)))));

/** The rows the filters leave, most recent first. */
function filteredPlayerRows() {
  const f = playersState.filters;
  return (playersState.log?.rows ?? []).filter((r) => {
    if (f.opponent && String(r.opponent ?? '').toUpperCase() !== f.opponent) return false;
    if (f.venue === 'home' && r.atVs === '@') return false;
    if (f.venue === 'away' && r.atVs !== '@') return false;
    if (f.seasons && !f.seasons.has(r.season)) return false;
    const playoff = /post|playoff/i.test(String(r.seasonType ?? ''));
    if (f.playoffs === 'exclude' && playoff) return false;
    if (f.playoffs === 'only' && !playoff) return false;
    return true;
  });
}

function renderPlayerResult() {
  const log = playersState.log;
  if (!log) { el.playersResult.innerHTML = ''; return; }
  const point = playerPoint(); const side = playerSide();
  // A yes-or-no log (a double double): each game is a yes or a no, with its line beside it.
  const yesNo = Boolean(log.yesNo);
  const shown = (v) => (yesNo ? (v >= 1 ? 'Yes' : 'No') : String(v));
  const all = filteredPlayerRows();
  const n = playersState.window === 'all' ? all.length : Number(playersState.window.slice(1));
  const rows = all.slice(0, n);
  const flags = hitFlags(rows, point, side);
  const counted = flags.filter((f) => f !== null);
  const hits = counted.reduce((s, f) => s + f, 0);
  const rate = counted.length ? hits / counted.length : null;
  const values = rows.map((r) => r.value);
  const avg = values.length ? (values.reduce((s, v) => s + v, 0) / values.length) : null;
  const sorted = [...values].sort((a, b) => a - b); const mid = sorted.length >> 1;
  const median = sorted.length ? (sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) : null;
  const statLabel = (playersState.stats[playersState.sport] ?? []).find((s) => s.key === log.stat);
  const opponents = [...new Set((log.rows ?? []).map((r) => String(r.opponent ?? '').toUpperCase()).filter(Boolean))].sort();
  const seasons = [...new Set((log.rows ?? []).map((r) => r.season).filter((y) => y > 0))].sort((a, b) => b - a);
  const f = playersState.filters;
  const chart = rows.slice(0, 20).map((r, i) => ({ ...r, hit: flags[i] })).reverse();
  const max = Math.max(point, ...chart.map((s) => s.value), 1);
  const lineTop = 100 - Math.min(100, (point / max) * 100);
  const seg = (name, options, value) => `<div class="sheet-seg players-seg">${options.map(([v, label]) => `<button type="button" class="${value === v ? 'is-active' : ''}" data-players-filter="${name}" data-value="${esc(v)}">${esc(label)}</button>`).join('')}</div>`;
  el.playersResult.innerHTML = `
    <div class="players-filters">
      <label class="players-select"><span>Opponent</span><select data-players-opponent><option value="">Any</option>${opponents.map((o) => `<option value="${esc(o)}" ${f.opponent === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>
      <div class="players-filter"><span>Home or away</span>${seg('venue', [['both', 'Both'], ['home', 'Home'], ['away', 'Away']], f.venue)}</div>
      <div class="players-filter"><span>Seasons</span><div class="rate-chips">${seasons.map((y) => `<button type="button" class="rate-chip ${!f.seasons || f.seasons.has(y) ? 'is-active' : ''}" data-players-season="${y}">${esc(seasonName(y, playerSportOf(playersState.player)))}</button>`).join('')}</div></div>
      <div class="players-filter"><span>Playoffs</span>${seg('playoffs', [['include', 'Include'], ['exclude', 'Exclude'], ['only', 'Only']], f.playoffs)}</div>
      <div class="players-filter"><span>Games</span><div class="rate-chips">${[['all', `All ${all.length}`], ['l5', 'Last 5'], ['l10', 'Last 10'], ['l20', 'Last 20']].map(([k, label]) => `<button type="button" class="rate-chip ${playersState.window === k ? 'is-active' : ''}" data-players-window="${k}">${esc(label)}</button>`).join('')}</div></div>
    </div>
    <div class="detail-summary players-summary">
      <span class="big ${rate === null ? '' : rateTone(rate)}">${rate === null ? '—' : pct(rate)}<small>${hits}/${counted.length} games ${yesNo ? `${side === 'under' ? 'without' : 'with'} a` : side === 'record' ? `with ${esc(String(point))}+` : `${sideWord(side).toLowerCase()} ${esc(String(point))}`} ${esc(statLabel?.short ?? log.stat)}</small></span>
      ${yesNo ? '' : `<span class="stats">Avg <b>${avg === null ? '—' : esc(String(Math.round(avg * 10) / 10))}</b> ▪ Median <b>${median === null ? '—' : esc(String(median))}</b></span>`}
    </div>
    ${chart.length ? `<div class="detail-chart ${chart.length > 12 ? 'is-dense' : ''}">
      ${yesNo ? '' : `<span class="chart-line" style="top:${lineTop.toFixed(1)}%"></span><span class="chart-line-label" style="top:${lineTop.toFixed(1)}%">${esc(String(point))}</span>`}
      ${chart.map((s) => `<div class="chart-col"><div class="chart-bar ${s.hit === 1 ? 'is-hit' : s.hit === null ? 'is-push' : 'is-miss'}" style="height:${Math.max(2, (s.value / max) * 100).toFixed(1)}%"${yesNo && s.detail ? ` title="${esc(s.detail)}"` : ''}></div><span class="chart-val ${s.hit === 1 ? 'is-hit' : s.hit === null ? '' : 'is-miss'}">${esc(shown(s.value))}</span><span class="chart-opp">${esc(s.atVs ?? '')}${s.opponent ? `<img src="${esc(trendLogo(playerSportOf(log.player), s.opponent))}" alt="${esc(s.opponent)}" loading="lazy">` : ''}</span></div>`).join('')}
    </div>` : '<p class="empty">No games match those filters.</p>'}
    <div class="detail-log">
      <div class="log-head">Final</div>
      ${rows.map((g, i) => `<div class="log-row ${flags[i] === 1 ? 'is-hit' : flags[i] === null ? '' : 'is-miss'}">
        <span class="log-date">${g.date ? esc(trendDateFmt.format(new Date(g.date))) : ''}</span>
        <span class="row-logos"><img src="${esc(trendLogo(playerSportOf(log.player), log.player.team))}" alt="" loading="lazy">${g.opponent ? `<img src="${esc(trendLogo(playerSportOf(log.player), g.opponent))}" alt="" loading="lazy">` : ''}</span>
        <span class="log-opp"><small>${esc((g.atVs ?? 'vs').toUpperCase())}</small>${esc(g.opponent ?? '')}</span>
        <span class="log-score">${yesNo && g.detail ? `<span class="log-detail">${esc(g.detail)}</span>` : g.score ? esc(String(g.score).replace(/^[WLT]\s*/, '')) : ''} <span class="log-val">${esc(shown(g.value))}</span></span>
      </div>`).join('')}
    </div>`;
}

async function runPlayerSearch() {
  const p = playersState.player;
  if (!p || !playerReady()) return;
  playersState.loading = true;
  el.playersStatus.textContent = `Loading ${p.name}'s game log…`;
  try {
    const url = new URL('/player', CONFIG.WORKER_URL);
    // A soccer player's log lives under his own league, which the Soccer index carries on him.
    url.searchParams.set('sport', p.sportKey ?? playersState.sport); url.searchParams.set('team', p.team); url.searchParams.set('id', p.id); url.searchParams.set('stat', playersState.stat);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const body = await res.json();
    if (!res.ok || !body.rows) { el.playersStatus.textContent = body.error ? `No luck: ${body.error}.` : "Couldn't load that game log."; playersState.log = null; }
    else { playersState.log = body; el.playersStatus.textContent = `${body.rows.length} games logged across ${new Set(body.rows.map((r) => r.season)).size} season${new Set(body.rows.map((r) => r.season)).size === 1 ? '' : 's'}.`; }
  } catch {
    el.playersStatus.textContent = "Couldn't load this right now. Try again in a moment.";
  }
  playersState.loading = false;
  renderPlayers();
}

/** From a Trends or Pixel's Picks detail sheet: the same player, stat and number on the Players tab. */
async function openPlayerSearch({ sportKey, id, name, team, headshot, stat, point, side }) {
  playersState.sport = PLAYER_LEAGUES.some(([k]) => k === playerTabOf(sportKey)) ? playerTabOf(sportKey) : playersState.sport;
  playersState.stat = stat ?? '';
  playersState.side = side === 'under' ? 'under' : 'over';
  playersState.point = Number.isFinite(point) ? String(point) : '';
  playersState.window = 'all';
  closeTrendsSheet();
  setActiveTab('players');
  await loadPlayers(playersState.sport);
  const known = (playersState.index[playersState.sport] ?? []).find((x) => String(x.id) === String(id));
  pickPlayer(known ? { ...known, kind: 'team', tab: playersState.sport, tag: SPORT_SHORT[known.sportKey ?? playersState.sport] } : { id, name, team, headshot: headshot ?? null, position: null, kind: 'team', tab: playersState.sport, tag: SPORT_SHORT[sportKey] ?? SPORT_SHORT[playersState.sport] });
  if (playersState.player.id && playersState.player.team) await runPlayerSearch();
  else el.playersStatus.textContent = 'No stats on file for this player yet.';
}

el.playersView?.addEventListener('click', (event) => {
  const item = event.target.closest('[data-player-i]');
  if (item) { const p = playersState.matches[Number(item.dataset.playerI)]; if (p) pickPlayer(p); return; }
  if (event.target.closest('[data-players-clear]')) { playersState.player = null; playersState.log = null; el.playersQuery.value = ''; renderPlayers(); el.playersQuery.focus(); return; }
  const filter = event.target.closest('[data-players-filter]');
  if (filter) { playersState.filters[filter.dataset.playersFilter] = filter.dataset.value; renderPlayerResult(); return; }
  const season = event.target.closest('[data-players-season]');
  if (season) {
    const y = Number(season.dataset.playersSeason);
    const seasons = [...new Set((playersState.log?.rows ?? []).map((r) => r.season))];
    const set = new Set(playersState.filters.seasons ?? seasons);
    if (set.has(y)) { if (set.size > 1) set.delete(y); } else set.add(y);
    playersState.filters.seasons = set.size === seasons.length ? null : set;
    renderPlayerResult(); return;
  }
  const win = event.target.closest('[data-players-window]');
  if (win) { playersState.window = win.dataset.playersWindow; renderPlayerResult(); }
});
el.playersView?.addEventListener('change', (event) => {
  const sel = event.target.closest('[data-players-opponent]');
  if (sel) { playersState.filters.opponent = sel.value; renderPlayerResult(); return; }
  if (event.target === el.playersStat) { playersState.stat = el.playersStat.value; playersState.log = null; renderPlayers(); }
  if (event.target === el.playersSide) { playersState.side = ['over', 'record', 'under'].includes(el.playersSide.value) ? el.playersSide.value : 'over'; renderPlayers(); }
});
el.playersPoint?.addEventListener('input', () => { playersState.point = el.playersPoint.value.trim(); el.playersSearchBtn.disabled = !playerReady(); if (playersState.log) renderPlayerResult(); });
el.playersQuery?.addEventListener('input', () => { playersState.focus = -1; if (playersState.player && el.playersQuery.value !== playersState.player.name) { playersState.player = null; playersState.log = null; renderPlayers(); } renderPlayerList(); });
el.playersQuery?.addEventListener('focus', renderPlayerList);
el.playersQuery?.addEventListener('keydown', (event) => {
  const items = el.playersList.hidden ? [] : [...el.playersList.querySelectorAll('[data-player-id]')];
  if (!items.length) return;
  if (event.key === 'ArrowDown') { event.preventDefault(); playersState.focus = Math.min(items.length - 1, playersState.focus + 1); renderPlayerList(); }
  else if (event.key === 'ArrowUp') { event.preventDefault(); playersState.focus = Math.max(0, playersState.focus - 1); renderPlayerList(); }
  else if (event.key === 'Enter') { event.preventDefault(); items[Math.max(0, playersState.focus)]?.click(); }
  else if (event.key === 'Escape') { el.playersList.hidden = true; }
});
document.addEventListener('click', (event) => { if (el.playersList && !event.target.closest('.players-search')) el.playersList.hidden = true; });
el.playersForm?.addEventListener('submit', (event) => { event.preventDefault(); playersState.point = el.playersPoint.value.trim(); runPlayerSearch(); });

/* ================================================================ */
/* Parlay Builder: legs from the Trends rows at one book, scored, locked and regenerated (worker/src/parlay-builder.js for the breakdowns) */
/* ================================================================ */

const parlayState = {
  // The leagues toggled on; a ticket can mix legs from all of them.
  sports: new Set(['basketball_nba']), rows: {}, loading: false,
  book: (() => { try { const v = JSON.parse(localStorage.getItem('pixelpick.myBooks.v1') ?? 'null'); const first = Array.isArray(v) ? v.find((b) => ['draftkings', 'fanduel', 'caesars', 'fanatics', 'betmgm', 'prizepicks', 'hardrock', 'bet365', 'betrivers'].includes(b)) : null; return first ?? 'draftkings'; } catch { return 'draftkings'; } })(), legs: 4, minL5: 0, minL10: 0, l20: false, season: false, minH2H: 0, minScore: 2, stats: new Set(), odds: [-800, 800], games: new Set(), side: 'both', team: '', starters: false,
  // Leave out the players with a red flag (docs/parlay-flags.js); off, they stay in and are marked. `flagInfo` is what the last build found.
  noRed: false, flagInfo: null,
  // UFC only: the prop types the pieces come from (none chosen = every type).
  ufcProps: new Set(),
  built: null, locked: new Set(), seen: new Set(), breakdowns: {}, open: null, amount: 10, note: '', sprinkle: false,
};
/* The saved settings (docs/parlay-presets.js; 2026-11-12): the last settings used come back on open, and three slots save and load in a tap.
   One store, { last, presets }, under PARLAY_STORE_KEY and on the account (worker/src/settings.js's parlay). */
const PARLAY_STORE_KEY = 'pixelpick.parlay.v1';
let parlayStore = cleanParlayStore(loadJSON(PARLAY_STORE_KEY, null));
let parlayTouched = false;
let parlaySaveTimer = null;
if (parlayStore.last) applyParlaySnapshot(parlayState, parlayStore.last);
function pushParlayStore() {
  saveJSON(PARLAY_STORE_KEY, parlayStore);
  const headers = settingsHeaders();
  if (!headers || !CONFIG.WORKER_URL) return;
  fetch(new URL('/settings', CONFIG.WORKER_URL), { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ parlay: parlayStore }) }).catch(() => {});
}
/** The settings as they stand become "last", a moment after the user stops changing them. */
function queueParlaySave() {
  parlayTouched = true;
  clearTimeout(parlaySaveTimer);
  parlaySaveTimer = setTimeout(() => { parlayStore = { ...parlayStore, last: parlaySnapshot(parlayState) }; pushParlayStore(); }, 900);
}
/** The account's store, taken when it arrives; the builder follows it unless this visit has already changed a setting. */
function adoptParlayStore(remote) {
  parlayStore = cleanParlayStore(remote);
  saveJSON(PARLAY_STORE_KEY, parlayStore);
  if (!parlayTouched && parlayStore.last) { applyParlaySnapshot(parlayState, parlayStore.last); if (el.parlayView && !el.parlayView.hidden) { renderParlayLeagues(); loadParlay(); } }
  else if (el.parlayView && !el.parlayView.hidden) renderParlayPresets();
}
function renderParlayPresets(status = '') {
  if (!el.parlayPresets) return;
  const now = JSON.stringify(parlaySnapshot(parlayState));
  el.parlayPresets.innerHTML = `<div class="parlay-presets-head"><span>Saved settings</span>${status ? `<small class="parlay-presets-status">${esc(status)}</small>` : '<small>Tap to load · 💾 saves what is set now</small>'}</div>
    <div class="parlay-presets-row">${Array.from({ length: PARLAY_SLOTS }, (_, i) => { const slot = parlayStore.presets[i]; const on = slot && JSON.stringify(slot.settings) === now; return `<div class="parlay-preset ${slot ? '' : 'is-empty'} ${on ? 'is-active' : ''}">
      <button type="button" class="parlay-preset-load" data-parlay-preset-load="${i}" ${slot ? '' : 'disabled'} title="${slot ? `Load: ${esc(slot.name)}` : 'Empty slot'}"><b>${i + 1}</b><span>${slot ? esc(slot.name) : 'Empty'}</span></button>
      <button type="button" class="parlay-preset-save" data-parlay-preset-save="${i}" aria-label="Save the current settings to slot ${i + 1}" title="Save the current settings here">💾</button>
      ${slot ? `<button type="button" class="parlay-preset-clear" data-parlay-preset-clear="${i}" aria-label="Clear slot ${i + 1}" title="Clear this slot">×</button>` : ''}
    </div>`; }).join('')}</div>`;
}
/** Which slot matches the settings as they stand, marked in place: a field losing focus must not replace the buttons under a tap. */
function markParlayPresets() {
  const now = JSON.stringify(parlaySnapshot(parlayState));
  el.parlayPresets?.querySelectorAll('.parlay-preset').forEach((node, i) => { const slot = parlayStore.presets[i]; node.classList.toggle('is-active', Boolean(slot) && JSON.stringify(slot.settings) === now); });
}
/** The UFC prop types in the order the chips show (worker/src/ufc-props.js's UFC_PROPS; the record carries the labels too). */
const UFC_PROP_ORDER = ['ml', 'method', 'double', 'rounds', 'end_round', 'method_round', 'method_rounds', 'win_round', 'distance', 'round_start', 'end_method', 'method_either', 'win_round_start', 'special', 'spread', 'strikes', 'takedowns', 'knockdowns'];
const UFC_PROP_LABELS = { ml: 'Moneyline', method: 'Method of victory', double: 'Double chance', rounds: 'Total rounds', end_round: 'Ends in round', method_round: 'Method & round combo', method_rounds: 'Method round combos', win_round: 'Round betting', distance: 'Go the distance?', round_start: 'Fight to start round', end_method: 'How fight will end', method_either: 'Either-fighter specials', win_round_start: 'Win & round to start', special: 'Specials', spread: 'Spread', strikes: 'Strikes', takedowns: 'Takedowns', knockdowns: 'Knockdowns' };
/** A leg with no line at any book yet: it rides the ticket unpriced, with a note, and the price covers the priced legs. */
const UNPRICED_QUOTE = { american: null, decimal: null, link: null, book: null, bookKey: null, unpriced: true };
const PARLAY_BOOKS = ['draftkings', 'fanduel', 'caesars', 'fanatics', 'betmgm', 'prizepicks', 'hardrock', 'bet365', 'betrivers'];
/** The most legs each book takes on one ticket; the legs list runs up to it. PrizePicks lineups stop at six. */
const PARLAY_MAX_LEGS = { draftkings: 20, fanduel: 25, caesars: 20, fanatics: 20, betmgm: 20, prizepicks: 6, hardrock: 20, bet365: 20, betrivers: 20 };
const parlayMaxLegs = (book) => PARLAY_MAX_LEGS[book] ?? 20;
const parlayBookId = (bookKey) => bookIdFor(bookKey) ?? String(bookKey ?? '').toLowerCase();
const parlayBookName = (id) => SPORTSBOOKS[id]?.name ?? (id === 'prizepicks' ? 'PrizePicks' : id);
const parlayRows = () => [...parlayState.sports].flatMap((k) => parlayState.rows[k] ?? []);
// A PrizePicks goblin or demon is a pick like any other, with no price: it pays its own multiplier, not the Power Play
// table, so the leg says what it is and a lineup that holds one shows no payout (2026-11-28, the owner, of a lineup
// built on 5 of 5: "only 1 SoG card came up. There's definitely more"). Until then these numbers were left out.
const parlayQuote = (row) => {
  if (parlayState.book === 'prizepicks' && row.pickem) return { american: null, decimal: null, link: row.pickem.link ?? null, book: 'PrizePicks', bookKey: 'prizepicks', pickem: pickemOf(row).kind };
  if (parlayState.book === 'prizepicks' && isAltLine(row)) return null;
  const at = (row.quotes ?? []).find((q) => parlayBookId(q.bookKey) === parlayState.book) ?? null;
  if (at || !row.ufc) return at;
  // A UFC piece with no line at this book: unpriced, carrying the cappers' quote as a reference when there is one.
  const ref = (row.quotes ?? []).find((q) => q.bookKey === 'engine') ?? null;
  return { ...UNPRICED_QUOTE, reference: ref ? ref.american : null };
};

const UFC_SPORT_KEY = 'mma_mixed_martial_arts';
/** Only UFC toggled on: the hit-rate, prop and side fields have nothing to apply to. */
const isUfcParlay = () => parlayState.sports.size > 0 && [...parlayState.sports].every((k) => k === UFC_SPORT_KEY);
/** Tennis in the builder (2026-11-06: "add tennis to the parlay builder too"): a league a ticket can mix with the others; its legs come from worker/src/tennis-picks.js builderLegs. */
const TENNIS_SPORT_KEY = 'tennis';
/** No player-prop league toggled on (UFC or tennis alone): the last-20, head-to-head and over/under fields have nothing to apply to. */
const isPropFreeParlay = () => parlayState.sports.size > 0 && [...parlayState.sports].every((k) => k === UFC_SPORT_KEY || k === TENNIS_SPORT_KEY);
/** The leagues on the board whose rows carry a role (who started his team's last game): the Starters only toggle filters those only. */
const parlayRoleLeagues = () => new Set(parlayRows().filter((r) => r.role).map((r) => r.sportKey));
/** The teams whose lineup for today is in (a posted lineup before tip, or the box score once it tips), as sport:team. */
const parlayLineupTeams = () => new Set(parlayRows().filter((r) => r.role?.today).map((r) => `${r.sportKey}:${r.team}`));
/** The role tag on a leg: starting (or on the bench) today once the lineup is in, else who started his team's last game. */
function roleTag(role) {
  if (!role || typeof role.starter !== 'boolean') return '';
  const when = role.date ? ` (${pickDayFmt.format(new Date(role.date))})` : '';
  const team = role.team ? `${role.team}'s` : 'his team\'s';
  if (role.today) return `<span class="role-tag is-today ${role.starter ? 'is-starter' : 'is-bench'}" title="${esc(role.source === 'lineup' ? `${team} posted lineup today: ${role.starter ? 'starting' : 'on the bench'}` : `${team} game today: ${role.starter ? 'started' : 'came off the bench'}`)}">${role.starter ? 'Starting today' : 'Bench today'}</span>`;
  return `<span class="role-tag ${role.starter ? 'is-starter' : 'is-bench'}" title="${esc(`${role.starter ? 'Started' : 'Came off the bench in'} ${team} last game${when}`)}">${role.starter ? 'Starter' : 'Bench'}</span>`;
}
const isTennisOnlyParlay = () => parlayState.sports.size > 0 && [...parlayState.sports].every((k) => k === TENNIS_SPORT_KEY);
/** The day's tennis legs as builder rows: one row per priced number, the match as the game, the tour as the team. */
function tennisParlayRows(body) {
  return (body?.legs ?? []).map((l) => {
    const quotes = (l.quotes ?? []).map((q) => ({ ...q, bookKey: q.bookId }));
    const best = [...quotes].sort((x, y) => y.american - x.american)[0] ?? null;
    return { id: l.id, eventId: l.matchId, sportKey: TENNIS_SPORT_KEY, sportTitle: 'Tennis', commenceMs: l.commenceMs, home: l.b, away: l.a, playerName: l.name ?? `${l.a} vs ${l.b}`, team: (l.tour ?? '').toUpperCase(), opponent: l.opponent ?? null, athleteId: null, headshot: null, statKey: l.market, statLabel: l.label, marketLabel: l.label, point: l.point, side: l.sideWord ?? 'over', selection: l.selection, american: best?.american ?? null, decimal: best?.decimal ?? null, book: best?.book ?? null, bookKey: best?.bookKey ?? null, quotes, periods: {}, series: [],
      tennis: { prob: l.prob, implied: l.implied, edge: l.edge, score: l.score, flags: l.flags ?? [], opponentFlags: l.opponentFlags ?? [], consistency: l.consistency ?? null, why: l.why ?? [], tour: l.tour, event: l.event, round: l.round, matchLevel: !l.side } };
  });
}
/** The next card's pieces as builder rows: every leg the worker graded by prop (worker/src/ufc-props.js), or the moneylines alone from a record built before the pieces existed. */
function ufcParlayRows(picks) {
  const rec = picks?.current; if (!rec) return [];
  if (Array.isArray(rec.props?.legs)) {
    parlayState.ufcNotes = rec.props.notes ?? {};
    parlayState.ufcCappers = rec.props.cappers ?? null;
    parlayState.ufcBoard = rec.props.board ?? null;
    parlayState.ufcRecommended = rec.recommended?.tickets?.length ? { ...rec.recommended, eventName: rec.eventName ?? '', lockMs: rec.lockMs ?? null } : null;
    return rec.props.legs.map((l) => {
      const bd = rec.breakdowns?.[l.boutId] ?? {};
      const quotes = (l.quotes ?? []).map((q) => ({ ...q, bookKey: q.bookId }));
      const best = quotes.find((q) => q.bookKey !== 'engine') ?? quotes[0] ?? null;
      return { id: l.id, eventId: l.boutId, sportKey: UFC_SPORT_KEY, sportTitle: 'UFC', commenceMs: l.boutDate ?? bd.boutDate ?? rec.lockMs, home: bd.b ?? l.fight?.split(' vs ')[1], away: bd.a ?? l.fight?.split(' vs ')[0], playerName: l.name ?? l.fight, team: '', opponent: l.opponent ?? null, athleteId: l.fighterId ?? null, headshot: null, statKey: l.prop, statLabel: l.label, marketLabel: l.label, point: l.point ?? null, side: l.sideWord ?? 'over', selection: l.selection, american: best?.american ?? null, decimal: best?.decimal ?? null, book: best?.book ?? null, bookKey: best?.bookKey ?? null, quotes, periods: {}, series: [],
        ufc: { prop: l.prop, score: l.score, chance: l.chance, fair: l.fairAmerican ?? null, sprinkle: Boolean(l.sprinkle), sprinkleRank: l.sprinkleRank ?? null, priced: l.priced, note: l.note, books: l.books ?? [], why: l.why ?? [], fightLevel: !l.side, order: l.order ?? bd.order ?? null, lean: l.side ? bd.lean === l.side : null, confidence: bd.confidence ?? 0, summary: bd.summary, reasons: bd.reasons, parlayPiece: l.side ? bd.lean === l.side && bd.parlayPiece : false, weightClass: l.weightClass ?? bd.weightClass } };
    });
  }
  const rows = [];
  for (const [boutId, bd] of Object.entries(rec.breakdowns ?? {})) {
    if (!bd.a || !bd.b) continue;
    for (const side of ['a', 'b']) {
      const quotes = (side === 'a' ? bd.quotesA : bd.quotesB) ?? [];
      if (!quotes.length) continue;
      const name = side === 'a' ? bd.a : bd.b; const other = side === 'a' ? bd.b : bd.a;
      const score = bd.lean === side ? bd.confidence : Math.max(0, 5 - (bd.confidence ?? 0));
      // A moneyline piece in the pieces' shape (prop 'ml'), so the Moneyline chip and the leg card read it the same way.
      rows.push({ id: `${boutId}:${side}`, eventId: boutId, sportKey: UFC_SPORT_KEY, sportTitle: 'UFC', commenceMs: bd.boutDate ?? rec.lockMs, home: bd.b, away: bd.a, playerName: name, team: '', opponent: other, athleteId: side === 'a' ? bd.aId : bd.bId, headshot: null, statKey: 'ml', statLabel: 'Moneyline', marketLabel: 'Moneyline', point: null, side: 'over', selection: `${name} to win`, american: quotes[0].american, decimal: quotes[0].decimal, book: quotes[0].book, bookKey: quotes[0].bookId, quotes: quotes.map((q) => ({ ...q, bookKey: q.bookId })), periods: {}, series: [], ufc: { prop: 'ml', score, chance: null, priced: true, note: null, why: [], fightLevel: false, lean: bd.lean === side, confidence: bd.confidence, summary: bd.summary, reasons: bd.reasons, parlayPiece: bd.lean === side && bd.parlayPiece, weightClass: bd.weightClass, order: bd.order ?? null } });
    }
  }
  return rows;
}

/** One league's rows into the pool: the Trends board, the UFC card's pieces, or the day's tennis legs. */
async function loadParlaySport(sport) {
  if (sport === TENNIS_SPORT_KEY) {
    const res = await fetch(new URL('/tennis/parlay', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    const body = await res.json();
    parlayState.rows[sport] = res.ok ? tennisParlayRows(body) : [];
    parlayState.tennisAt = body?.at ?? null;
    return;
  }
  if (sport === UFC_SPORT_KEY) {
    const res = await fetch(new URL('/ufc/picks', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    const body = await res.json();
    parlayState.rows[sport] = res.ok ? ufcParlayRows(body) : [];
    return;
  }
  const url = new URL('/trends', CONFIG.WORKER_URL); url.searchParams.set('sport', sport);
  // PrizePicks' goblins and demons on numbers no sportsbook prices come too: a PrizePicks lineup can take them (parlayQuote), and no other book is offered a row it has no price on.
  url.searchParams.set('pickem', '1');
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  const body = await res.json();
  const t = body.trends;
  parlayState.rows[sport] = t?.sportKey === sport ? attachSeries(t.rows ?? [], t.logs) : [];
}

/** Every toggled league's rows, loaded once each. */
async function loadParlay() {
  if (!el.parlayView || !CONFIG.WORKER_URL) return;
  const missing = [...parlayState.sports].filter((k) => !parlayState.rows[k]);
  if (!missing.length) { renderParlay(); return; }
  parlayState.loading = true;
  showLoading(el.parlayStatus, 'Loading the board…');
  try {
    await Promise.all(missing.map(loadParlaySport));
    el.parlayStatus.textContent = parlayRows().length ? '' : (isUfcParlay() ? 'No odds on the next card yet.' : isTennisOnlyParlay() ? 'No tennis legs yet. They show up once the day\'s matches are read.' : 'No lines on this board yet.');
  } catch {
    el.parlayStatus.textContent = "Couldn't load this right now. Try again in a moment.";
  }
  parlayState.loading = false;
  renderParlay();
}

/** The legs the configuration allows, best first: one per player, at the chosen book, inside the odds range, over the hit rate floors and the score. */
/** The season under way across the parlay rows (the newest season they carry), else the calendar's. */
function parlaySeasonYear() {
  let y = 0;
  for (const r of parlayRows()) { const s = Number(r.seasons?.[0]); if (s > y) y = s; }
  return y || defaultSeasons()[0];
}
/**
 * The window a hit bar judges a row on (docs/parlay-presets.js
 * passesHitBars): the stored last 5, 10 or 20 (which reach into last
 * season early in the year), or, with the season toggle on, only the
 * season under way: its last `n` games, fewer when the season is young,
 * and the bar's floor then reads as a rate (4+ of 5 is 80%, so 3 of 3
 * this season passes).
 */
function parlayWindow(row, n, seasonOnly) {
  if (!seasonOnly) { const p = row.periods?.[`l${n}`]; return { hits: p?.hits ?? 0, games: p?.games ?? 0 }; }
  const y = parlaySeasonYear();
  const flags = (row.series ?? []).filter((g) => Number(g.season) === y).slice(0, n).map((g) => g.hit).filter((f) => f !== null && f !== undefined);
  return { hits: flags.filter(Boolean).length, games: flags.length };
}
/** What the two buttons under the bars are doing, in a line: the Last 20 floor when it is on, and which games count. */
function parlayBarsNote(s, sy) {
  const need = Math.ceil(l20Floor(s) * 20 - 1e-9);
  const l20 = s.l20 ? `Last 20 on: ${need}+ of the last 20 too (${Math.round(l20Floor(s) * 100)}%)` : 'Last 20 off';
  return `${l20} · ${s.season ? `only ${sy}/${sy + 1} games count` : 'last season\'s games count too'}`;
}
function parlayCandidates() {
  const now = Date.now();
  const s = parlayState;
  const roleLeagues = parlayRoleLeagues();
  const lineupTeams = parlayLineupTeams();
  const rate = (r, k) => (Number.isFinite(r.periods?.[k]?.rate) ? r.periods[k].rate : null);
  const best = new Map();
  for (const r of parlayRows()) {
    if (!(r.commenceMs > now)) continue;
    if (r.injury?.level === 'out') continue;
    if (s.stats.size && !s.stats.has(r.statKey)) continue;
    if (s.games.size && !s.games.has(r.eventId)) continue;
    if (s.side !== 'both' && r.side !== s.side && !r.tennis) continue;
    if (s.team && r.team !== s.team) continue;
    // Starters only: once a team's lineup for today is in, only its starters pass; until then, who started the team's last game. A league with no starter flags (the NFL) is not filtered.
    if (s.starters && roleLeagues.has(r.sportKey) && !(lineupTeams.has(`${r.sportKey}:${r.team}`) ? r.role?.today && r.role.starter : r.role?.starter)) continue;
    // A first basket goes to the first five: a player the record lists as bench is out of those legs whatever the toggle.
    if (r.yesNo && Number.isFinite(r.prob) && r.role && !r.role.starter) continue;
    if (r.ufc && s.ufcProps.size && !s.ufcProps.has(r.ufc.prop)) continue;
    const q = parlayQuote(r);
    if (!q) continue;
    // A leg with no price (no line yet, or a PrizePicks goblin or demon) has nothing to hold against the odds range.
    if (!q.unpriced && !q.pickem && (q.american < s.odds[0] || q.american > s.odds[1])) continue;
    if (!r.ufc && !r.tennis) {
      if (!passesHitBars(s, (n) => parlayWindow(r, n, s.season))) continue;
      if (s.minH2H > 0 && !((r.periods?.h2h?.games ?? 0) > 0 && rate(r, 'h2h') >= s.minH2H - 1e-9)) continue;
    }
    const score = r.ufc ? r.ufc.score : r.tennis ? r.tennis.score : legScore(r);
    if (score < s.minScore - 1e-9) continue;
    // One leg per player or bout; one per tennis match too, since a book takes no two numbers off the same match.
    const key = r.ufc ? `bout:${r.eventId}` : r.tennis ? `match:${r.eventId}` : foldName(r.playerName);
    const leg = { row: r, quote: q, score, key };
    const prev = best.get(key);
    // One leg per player or bout: the best score, then a priced leg over an unpriced one, then the longer price.
    const better = (x, y) => x.score - y.score || Number(!x.quote.unpriced) - Number(!y.quote.unpriced) || (x.quote.american ?? -9999) - (y.quote.american ?? -9999);
    if (!prev || better(leg, prev) > 0) best.set(key, leg);
  }
  const better = (x, y) => x.score - y.score || Number(!x.quote.unpriced) - Number(!y.quote.unpriced) || (x.quote.american ?? -9999) - (y.quote.american ?? -9999);
  return [...best.values()].sort((a, b) => better(b, a));
}

/* Red flags (docs/parlay-flags.js; 2026-11-26): the reasons to stay off a line that the "Too good to be true?" card reads, asked of the
   worker for a list of lines at a time and kept for ten minutes. A line the check does not cover (a fight, a tennis match) has none. */
const parlayFlagCache = new Map();
/** A line's red flags: a list, or undefined while the answer is not in. */
function parlayFlagsOf(row) {
  if (!flagCheckable(row)) return [];
  const hit = parlayFlagCache.get(row.id);
  return hit && Date.now() - hit.at < FLAG_TTL_MS ? hit.flags : undefined;
}
/** Ask the worker for one list of lines' red flags; true when the answer came. */
async function fetchParlayFlags({ sportKey, ids }) {
  try {
    const url = new URL('/trends/flags', CONFIG.WORKER_URL); url.searchParams.set('sport', sportKey);
    for (const id of ids) url.searchParams.append('id', id);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    // A league the check does not run for: its lines have no flags to show.
    if (res.status === 400) { for (const id of ids) parlayFlagCache.set(id, { at: Date.now(), flags: [] }); return true; }
    if (!res.ok) return false;
    const body = await res.json();
    for (const id of ids) parlayFlagCache.set(id, { at: Date.now(), flags: Array.isArray(body.flags?.[id]) ? body.flags[id] : [] });
    return true;
  } catch { return false; }
}
/** Every line in `rows` answered, a list at a time; false when the worker could not be reached. */
async function ensureParlayFlags(rows) {
  for (let n = 0; n < 12; n++) {
    const batch = nextFlagBatch(rows, (r) => parlayFlagsOf(r) !== undefined);
    if (!batch) return true;
    if (!(await fetchParlayFlags(batch))) return false;
  }
  return true;
}

/**
 * Build, or regenerate around the locked legs: the locked stay, the open slots take the best legs not shown before (the pool rotates).
 * With "Leave out red flags" on, a flagged player is passed over for the next clean one and counted; off, the ticket is built at once
 * and its legs are checked after, so the flagged ones can be marked.
 */
let parlayBuildSeq = 0;
async function buildParlay({ regenerate = false } = {}) {
  const s = parlayState;
  const seq = ++parlayBuildSeq;
  const locked = (s.built ?? []).filter((l) => s.locked.has(l.row.id));
  if (!regenerate) { s.seen = new Set(); }
  const pool = parlayCandidates().filter((c) => !locked.some((l) => l.key === c.key || l.row.id === c.row.id));
  const want = Math.max(0, s.legs - locked.length);
  const pickem = s.book === 'prizepicks';
  // A PrizePicks lineup needs two teams: the last slot does not go to a player who would leave it with one.
  const fits = (c, picked) => !(pickem && locked.length + picked.length === s.legs - 1 && new Set([...locked, ...picked, c].map((x) => x.row.team)).size < 2);
  const pick = (opts = {}) => pickTicket(pool, want, s.seen, { flagsOf: (c) => parlayFlagsOf(c.row), fits, ...opts });
  let result;
  let unchecked = false;
  if (s.noRed && want > 0) {
    s.flagInfo = { mode: 'out', checking: true };
    renderParlay();
    for (let round = 0; ; round++) {
      result = pick({ noRed: true });
      if (!result.pending) break;
      // Enough rounds of asking: what is still unanswered is passed over, and the ticket is what the answered lines make.
      if (round >= FLAG_ROUNDS) { result = pick({ noRed: true, skipUnknown: true }); break; }
      // The answers still out: asked for from the candidate the walk stopped on, in the order it would take them.
      const reached = await ensureParlayFlags(pool.slice(Math.max(0, pool.indexOf(result.pending)), undefined).slice(0, 30).map((c) => c.row));
      if (seq !== parlayBuildSeq) return; // a newer build is under way
      // The worker could not be reached: the ticket is built as it would be with the toggle off, and says nothing was left out.
      if (!reached) { unchecked = true; result = pick(); break; }
    }
  } else result = pick();
  const chosen = result.chosen;
  if (result.rotated) s.seen = new Set(locked.map((l) => l.row.id));
  for (const c of chosen) s.seen.add(c.row.id);
  s.built = [...locked, ...chosen];
  s.open = null;
  s.flagInfo = s.noRed ? { mode: 'out', leftOut: unchecked ? 0 : result.leftOut.length, unchecked } : { mode: 'mark', checking: s.built.some((l) => parlayFlagsOf(l.row) === undefined) };
  const short = chosen.length < want;
  s.note = short ? `Only ${locked.length + chosen.length} line${locked.length + chosen.length === 1 ? '' : 's'} clear these filters at ${parlayBookName(s.book)}${s.noRed && result.leftOut.length && !unchecked ? ' with the red-flagged players left out' : ''}; loosen one for a ${s.legs}-leg ticket.` : '';
  renderParlay();
  // On a phone the ticket sits below the whole configuration column.
  if (window.innerWidth <= 820) el.parlayResult?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  // Flags off: the ticket is up; its legs are checked now, and the flagged ones marked when the answer lands.
  if (!s.noRed && s.flagInfo.checking) {
    const reached = await ensureParlayFlags(s.built.map((l) => l.row));
    if (seq !== parlayBuildSeq) return;
    s.flagInfo = { mode: 'mark', checking: false, unchecked: !reached };
    renderParlay();
  }
}

/** The ticket's line about red flags: how many players were left out (the toggle on), or how many of the results carry one (off). */
function parlayFlagNote(legs) {
  const s = parlayState; const info = s.flagInfo;
  if (!info || !legs.length) return '';
  if (info.checking) return '<p class="parlay-flag-note is-checking" role="status">Checking for red flags…</p>';
  if (info.unchecked) return `<p class="parlay-flag-note is-checking" role="status">Red flags could not be checked right now${info.mode === 'out' ? ', so no player was left out' : ''}.</p>`;
  const flagged = legs.filter((l) => (parlayFlagsOf(l.row) ?? []).length).length;
  if (info.mode === 'out') {
    const kept = flagged ? ` ${flagged} locked leg${flagged === 1 ? ' has' : 's have'} one and stay${flagged === 1 ? 's' : ''}.` : '';
    return info.leftOut ? `<p class="parlay-flag-note is-out" role="status"><span aria-hidden="true">🚩</span> ${esc(leftOutText(info.leftOut))}${esc(kept)}</p>` : `<p class="parlay-flag-note is-clear" role="status">Red flags are left out: none came up in these results.${esc(kept)}</p>`;
  }
  return flagged ? `<p class="parlay-flag-note is-warn" role="status"><span aria-hidden="true">🚩</span> <strong>${esc(flaggedText(flagged, legs.length))}</strong> A red flag is a reason to stay off a line: open View stats for why. <button type="button" class="link-button" data-parlay-nored="on">Leave them out</button></p>` : '';
}
/** A leg's red flag on its card: what it is, with the reason on hover and in View stats. */
function parlayLegFlag(row) {
  const flags = parlayFlagsOf(row) ?? [];
  if (!flags.length) return '';
  return `<p class="parlay-leg-red" title="${esc(flags.map((f) => `${f.title}: ${f.text}`).join(' '))}"><span aria-hidden="true">🚩</span> <strong>Red flag:</strong> ${esc(flags.map((f) => f.title).join(' · '))}</p>`;
}

/** The ticket's price: {decimal, american, priced, unpriced, pickem}. With a PrizePicks goblin or demon on it there is no price to show (decimal null): PrizePicks sets that lineup's payout itself. */
function parlayPriceOf(legs) {
  const priced = legs.filter((l) => !l.quote?.unpriced && (Number.isFinite(l.quote?.decimal) || Number.isFinite(l.quote?.american)));
  const pickem = legs.filter((l) => l.quote?.pickem).length;
  if (pickem) return { decimal: null, american: null, priced: priced.length, unpriced: legs.length - priced.length - pickem, pickem };
  if (!priced.length) return null;
  const dec = parlayDecimal(priced.map((l) => l.quote.decimal ?? americanToDecimal(l.quote.american)), { pickem: parlayState.book === 'prizepicks' });
  return dec ? { decimal: dec, american: decimalToAmerican(dec), priced: priced.length, unpriced: legs.length - priced.length } : null;
}

const parlayAllLink = (legs) => combinedSlipLink(parlayState.book, legs.map((l) => l.quote.link));
/** The card's slip line when no one link fills the slip: per-leg links where the book posts them, else the book itself to add the legs by hand. */
function parlaySlipNote(book, legs) {
  const name = parlayBookName(book);
  if (legs.some((l) => l.quote?.link)) return `<p class="row-sub">${esc(name)} takes legs one at a time: use each leg's Add to slip.</p>`;
  // Every leg still waiting on a line: nothing to add yet, at this book or any other.
  if (legs.length && legs.every((l) => l.quote?.unpriced)) return `<p class="row-sub">No line at ${esc(name)} for ${legs.length === 1 ? 'this leg' : 'these legs'} yet; add ${legs.length === 1 ? 'it' : 'them'} by hand once ${esc(name)} posts.</p>`;
  const url = SPORTSBOOKS[book]?.url ?? (book === 'prizepicks' ? 'https://app.prizepicks.com/' : null);
  const priced = legs.filter((l) => !l.quote?.unpriced).length;
  return `<p class="row-sub">${esc(name)} gives out no slip links: ${url ? `<a href="${escUrl(url)}" target="_blank" rel="noopener">open ${esc(name)} ↗</a>` : `open ${esc(name)}`} and add ${priced === 1 ? 'the leg' : `the ${priced} legs`} by hand${priced < legs.length ? `; ${legs.length - priced} more wait on a line` : ''}.</p>`;
}

/** The footer of a posted ticket: one link that fills the whole slip where the book takes a list, else the single line's link, else the book; then Playbook for the books that take no slip at all. */
function ticketSlipFoot(bet) {
  const all = bet.type === 'parlay' && bet.legs.length > 1 ? combinedSlipLink(bet.bookId, bet.legs.map((l) => l.link)) : null;
  const href = all ?? bet.link ?? bet.bookUrl ?? (bookIdFor(bet.bookId) ? SPORTSBOOKS[bookIdFor(bet.bookId)]?.url : null);
  const legs = (bet.legs ?? []).filter((l) => l.selection);
  const pb = legs.length ? playbookBlock({ key: playbookKey(bet.bookId ?? bet.book, legs.map((l) => l.id ?? l.selection)), legs: legs.map((l) => ({ selection: l.selection, game: l.away && l.home ? `${l.away} @ ${l.home}` : '' })), book: bookIdFor(bet.bookId) ?? bet.bookId ?? bet.book, bookName: bet.book }) : '';
  const onyx = onyxQuick(legs.map((l) => ({ selection: l.selection, game: l.away && l.home ? `${l.away} @ ${l.home}` : '' })));
  if (!href) return pb || onyx ? `<div class="pick-bet-foot">${onyx}${pb}</div>` : '';
  // On an iPhone a book whose app takes no link (BetMGM) opens its slip in the browser: the button says so.
  const web = opensInBrowser(bookIdFor(bet.bookId) ?? bet.bookId);
  const label = all ? `Add all ${bet.legs.length} legs to your ${esc(bet.book)} slip${web ? ' in the browser' : ''} ↗` : bet.link ? `Open on your ${esc(bet.book)} slip${web ? ' in the browser' : ''} ↗` : `Open ${esc(bet.book)}`;
  const webNote = web && (all || bet.link) ? `<p class="row-sub">${esc(bet.book)}'s iPhone app cannot be opened by a link, so this opens ${esc(bet.book)}'s website with the bet on the slip.</p>` : '';
  const perLeg = !all && bet.type === 'parlay' ? (bet.legs.some((l) => l.link) ? `<p class="row-sub">${esc(bet.book)} takes legs one at a time: tap each leg's price to add it.</p>` : `<p class="row-sub">${esc(bet.book)} gives out no slip links: add the legs by hand.</p>`) : '';
  return `<div class="pick-bet-foot">${perLeg}${webNote}<a class="pick-bet-link" href="${escUrl(href)}" target="_blank" rel="noopener">${label}</a>${onyx}${pb}</div>`;
}

/* ---------------------------------------------------------------- */
/* Playbook (docs/playbook.js; 2026-11-07): the Discord bot's slip for any book */
/* ---------------------------------------------------------------- */
/* Playbook has no API: the user tags the bot in Discord with the legs
   written out and it replies with a playbookbot.com slip for the book
   named, Fanatics and the rest included. Each ticket carries a block that
   writes that message (share sheet on a phone, clipboard on a PC), and a
   field for the link Playbook replies with, which then becomes the
   ticket's Bet now button. Links are kept per ticket under
   PLAYBOOK_LINKS_KEY (the book and the legs: a rebuilt ticket starts
   clean); the channel link and the bot's user id under PLAYBOOK_KEY. */
const playbookSettings = () => { const v = loadJSON(PLAYBOOK_KEY, null); return v && typeof v === 'object' ? v : {}; };
const playbookLinks = () => { const v = loadJSON(PLAYBOOK_LINKS_KEY, {}); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
function savePlaybookLink(key, url) {
  const links = playbookLinks();
  if (url) links[key] = { url, at: Date.now() }; else delete links[key];
  const keep = Object.keys(links).sort((a, b) => (links[b]?.at ?? 0) - (links[a]?.at ?? 0)).slice(0, 60);
  saveJSON(PLAYBOOK_LINKS_KEY, Object.fromEntries(keep.map((k) => [k, links[k]])));
}
/** A phone shares the message straight to Discord; a PC copies it and opens the channel. */
const playbookCanShare = () => typeof navigator.share === 'function' && window.matchMedia?.('(pointer: coarse)').matches;
function playbookBlock({ key, legs, book, bookName }) {
  const text = playbookText({ legs, book, mention: playbookSettings().mention });
  return text ? playbookBlockHtml({ key, text, bookName: bookName ?? book }) : '';
}
function playbookBlockHtml({ key, text, bookName, status = '' }) {
  const link = playbookLinks()[key]?.url ?? null;
  const prefs = playbookSettings();
  const channel = discordChannelUrl(prefs.channel);
  const tagged = Boolean(playbookUserId(prefs.mention));
  const setup = `<a href="account.html#playbook">Settings</a>`;
  const note = link
    ? `Playbook's slip for ${esc(bookName)}. A rebuilt ticket asks for a new one.`
    : `${playbookCanShare() ? 'Send the message to your Discord' : 'Paste the message in your Discord'} and tag Playbook; it replies with a ${esc(bookName)} slip. Paste that link here and it becomes the Bet now button.${tagged ? '' : ` Pasted text does not ping the bot: pick @Playbook from Discord's autocomplete, or save its user id in ${setup} for a real tag.`}${channel ? '' : ` Keep your channel link in ${setup} to open it in one tap.`}`;
  return `<div class="pb-block" data-pb-key="${esc(key)}" data-pb-text="${esc(text)}" data-pb-book="${esc(bookName)}">
    <div class="pb-head"><span class="pb-mark" aria-hidden="true">P</span><strong>Playbook</strong><small>${link ? 'slip attached' : `a ${esc(bookName)} slip from the Discord bot`}</small><a class="pb-site" href="${escUrl(PLAYBOOK_SITE)}" target="_blank" rel="noopener">playbookbot.com ↗</a></div>
    ${link ? `<a class="pb-open" href="${escUrl(link)}" target="_blank" rel="noopener">Bet now on Playbook · ${esc(bookName)} ↗</a>
    <div class="pb-row"><button type="button" class="pb-btn" data-pb-send>${playbookCanShare() ? 'Send again' : 'Copy again'}</button><button type="button" class="pb-btn" data-pb-clear>Remove link</button></div>`
    : `<div class="pb-row"><button type="button" class="pb-btn is-main" data-pb-send>${playbookCanShare() ? 'Send to Discord' : 'Copy for Discord'}</button><button type="button" class="pb-btn" data-pb-copy>Copy text</button>${channel ? `<a class="pb-btn" href="${escUrl(channel)}" target="_blank" rel="noopener">Open channel ↗</a>` : ''}</div>
    <form class="pb-form" data-pb-form><input type="url" inputmode="url" autocomplete="off" placeholder="Paste the playbookbot.com link Playbook replies with" aria-label="Playbook slip link" required><button type="submit" class="pb-btn">Attach</button></form>`}
    <p class="row-sub pb-status" data-pb-status ${status ? '' : 'hidden'}>${esc(status)}</p>
    <p class="row-sub pb-note">${note}</p>
  </div>`;
}
function playbookStatus(block, text) { const node = block.querySelector('[data-pb-status]'); if (node) { node.textContent = text; node.hidden = !text; } }
async function playbookCopy(block, text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* no clipboard: show the text to copy by hand */ }
  if (!block.querySelector('.pb-text')) block.insertAdjacentHTML('beforeend', `<textarea class="pb-text" readonly rows="4" aria-label="Message for Playbook">${esc(text)}</textarea>`);
  return false;
}
document.addEventListener('click', async (event) => {
  const block = event.target.closest('.pb-block');
  if (!block) return;
  const t = event.target;
  const text = block.dataset.pbText ?? '';
  const key = block.dataset.pbKey ?? '';
  if (t.closest('[data-pb-send]')) {
    event.preventDefault();
    if (playbookCanShare()) {
      try { await navigator.share({ text }); playbookStatus(block, 'Sent. When Playbook replies, paste its link below.'); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    const ok = await playbookCopy(block, text);
    const channel = discordChannelUrl(playbookSettings().channel);
    if (ok && channel) window.open(channel, '_blank', 'noopener');
    playbookStatus(block, ok ? `Copied. Paste it in ${channel ? 'your channel' : 'Discord'} to tag Playbook, then bring its link back here.` : 'Clipboard blocked: copy the text below by hand.');
    return;
  }
  if (t.closest('[data-pb-copy]')) { event.preventDefault(); const ok = await playbookCopy(block, text); playbookStatus(block, ok ? 'Copied.' : 'Clipboard blocked: copy the text below by hand.'); return; }
  if (t.closest('[data-pb-clear]')) { event.preventDefault(); savePlaybookLink(key, null); block.outerHTML = playbookBlockHtml({ key, text, bookName: block.dataset.pbBook ?? '' }); }
});
document.addEventListener('submit', (event) => {
  const form = event.target.closest?.('[data-pb-form]');
  if (!form) return;
  event.preventDefault();
  const block = form.closest('.pb-block');
  const url = cleanPlaybookLink(form.querySelector('input')?.value);
  if (!url) { playbookStatus(block, 'That is not a playbookbot.com link: paste the one Playbook replied with.'); return; }
  savePlaybookLink(block.dataset.pbKey, url);
  block.outerHTML = playbookBlockHtml({ key: block.dataset.pbKey, text: block.dataset.pbText, bookName: block.dataset.pbBook ?? '', status: 'Attached: Bet now opens your Playbook slip.' });
});

const stars = (score) => `<span class="parlay-stars" aria-label="${esc(String(score))} of 5">${'★'.repeat(Math.round(score))}${'☆'.repeat(5 - Math.round(score))}<small>${esc(score.toFixed(1))}</small></span>`;

function renderParlayLeg(leg) {
  const r = leg.row; const q = leg.quote;
  const locked = parlayState.locked.has(r.id);
  const open = parlayState.open === r.id;
  const b = parlayState.breakdowns[r.id];
  const p = r.periods ?? {};
  const chip = (label, x) => `<span class="parlay-chip">${esc(label)}: ${x && Number.isFinite(x.rate) ? esc(pct(x.rate)) : 'N/A'}</span>`;
  if (r.tennis) {
    const t = r.tennis;
    const who = t.matchLevel ? `<strong>${esc(r.away ?? '')} vs ${esc(r.home ?? '')}</strong>` : `<strong>${esc(r.playerName)}</strong> <small>vs ${esc(r.opponent ?? '')}</small>`;
    const cons = t.consistency;
    return `<div class="parlay-leg ${locked ? 'is-locked' : ''}" data-parlay-leg="${esc(r.id)}">
    <div class="parlay-leg-bar" style="--tone:${t.score >= 4 ? 'var(--success)' : t.score >= 3 ? '#eab308' : '#60a5fa'}"></div>
    <div class="parlay-leg-body">
      <div class="parlay-leg-head">
        <div class="parlay-leg-who">${who} ${stars(leg.score)}${t.flags.map((f) => `<span class="tennis-flag is-${esc(f)}">${esc(TENNIS_FLAG_LABEL[f] ?? f)}</span>`).join('')}</div>
        <span class="parlay-leg-price">${esc(formatAmerican(q.american))}</span>
        <button type="button" class="parlay-lock ${locked ? 'is-on' : ''}" data-parlay-lock="${esc(r.id)}" aria-pressed="${locked}" title="${locked ? 'Unlock' : 'Lock this leg'}">${locked ? '🔒' : '🔓'}</button>
      </div>
      <p class="parlay-leg-line">${esc(r.selection)} <small>${esc(r.team)} · ${esc(t.event ?? '')}${t.round ? ` · ${esc(t.round)}` : ''} · ${esc(trendTimeFmt.format(new Date(r.commenceMs)))}</small></p>
      <div class="parlay-chips"><span class="parlay-chip">${esc(r.marketLabel)}</span><span class="parlay-chip">${esc(pct(t.prob))} by the model</span>${Number.isFinite(t.edge) ? `<span class="parlay-chip">${t.edge >= 0 ? '+' : ''}${esc(String(Math.round(t.edge * 100)))} pts vs the price</span>` : ''}${cons ? `<span class="parlay-chip">L${esc(String(cons.window ?? cons.n))} at ${esc(String(cons.line))}: ${esc(pct(cons.rate))}</span>` : ''}${t.opponentFlags.length ? `<span class="parlay-chip">opponent: ${esc(t.opponentFlags.map((f) => TENNIS_FLAG_LABEL[f] ?? f).join(', '))}</span>` : ''}</div>
      <div class="parlay-leg-actions">
        <button type="button" class="parlay-btn" data-parlay-view="${esc(r.id)}">${open ? 'Hide breakdown' : 'Why this leg'}</button>
        ${!t.matchLevel ? `<button type="button" class="parlay-btn" data-parlay-tennis-lines="${esc(r.playerName)}">Player lines</button>` : ''}
        ${q.link ? `<a class="parlay-btn is-slip" href="${escUrl(q.link)}" target="_blank" rel="noopener">Add to slip ↗</a>` : ''}
      </div>
      ${open ? `<div class="parlay-breakdown ${leg.score >= 3.5 ? 'is-good' : 'is-risky'}"><ul>${t.why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    </div>
  </div>`;
  }
  if (r.ufc) {
    const u = r.ufc;
    const who = u.fightLevel ? `<strong>${esc(r.away ?? '')} vs ${esc(r.home ?? '')}</strong>` : `<strong>${esc(r.playerName)}</strong> <small>vs ${esc(r.opponent ?? '')}</small>`;
    const price = q.unpriced ? `<span class="parlay-leg-price is-none" title="${esc(u.note ?? 'No line yet')}">no line yet${Number.isFinite(q.reference) ? `<small>cappers ${esc(formatAmerican(q.reference))}</small>` : ''}</span>` : `<span class="parlay-leg-price">${esc(formatAmerican(q.american))}</span>`;
    const leanChip = u.lean === null ? '' : u.lean ? `<span class="parlay-chip">Pixel's lean · ${esc(String(u.confidence))} of 5</span>` : `<span class="parlay-chip">Against the lean (${esc(String(u.confidence))} of 5 the other way)</span>`;
    return `<div class="parlay-leg ${locked ? 'is-locked' : ''} ${q.unpriced ? 'is-unpriced' : ''}" data-parlay-leg="${esc(r.id)}">
    <div class="parlay-leg-bar" style="--tone:${q.unpriced ? '#fbbf24' : 'var(--success)'}"></div>
    <div class="parlay-leg-body">
      <div class="parlay-leg-head">
        <div class="parlay-leg-who">${who} ${stars(leg.score)}</div>
        ${price}
        <button type="button" class="parlay-lock ${locked ? 'is-on' : ''}" data-parlay-lock="${esc(r.id)}" aria-pressed="${locked}" title="${locked ? 'Unlock' : 'Lock this leg'}">${locked ? '🔒' : '🔓'}</button>
      </div>
      <p class="parlay-leg-line">${esc(r.selection)} <small>${esc(u.weightClass ?? '')} · ${esc(trendTimeFmt.format(new Date(r.commenceMs)))}</small></p>
      <div class="parlay-chips"><span class="parlay-chip">${esc(UFC_PROP_LABELS[u.prop] ?? r.marketLabel ?? '')}</span>${Number.isFinite(u.chance) ? `<span class="parlay-chip">${esc(pct(u.chance))} chance</span>` : ''}${leanChip}${u.parlayPiece ? '<span class="parlay-chip">Parlay piece</span>' : ''}</div>
      ${q.unpriced ? `<p class="parlay-leg-note">${esc(u.note ?? 'Lines for this prop are not out yet; the leg rides unpriced.')}${(() => { const at = (u.books ?? []).find((b) => b.bookId === parlayState.book) ?? (u.books ?? [])[0]; return at ? ` <a href="${escUrl(at.link)}" target="_blank" rel="noopener">Open the fight at ${esc(at.book)} ↗</a>` : ''; })()}</p>` : ''}
      <div class="parlay-leg-actions">
        <button type="button" class="parlay-btn" data-parlay-view="${esc(r.id)}">${open ? 'Hide breakdown' : 'Why this leg'}</button>
        ${r.athleteId ? `<button type="button" class="parlay-btn" data-parlay-stats="${esc(r.id)}">Fighter info</button>` : ''}
        ${q.link ? `<a class="parlay-btn is-slip" href="${escUrl(q.link)}" target="_blank" rel="noopener">${q.source === 'bestfightodds' ? 'See the board ↗' : 'Add to slip ↗'}</a>` : ''}
      </div>
      ${open ? `<div class="parlay-breakdown ${leg.score >= 4 ? 'is-good' : 'is-risky'}">${(u.why ?? []).length ? `<ul>${u.why.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${u.summary ? `<p><strong>${u.lean === null ? "Pixel's read of the fight." : u.lean ? 'With the lean.' : 'Against the lean.'}</strong> ${esc(u.summary)}</p>` : ''}${(u.reasons ?? []).length ? `<ul>${u.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>` : ''}
    </div>
  </div>`;
  }
  const red = (parlayFlagsOf(r) ?? []).length > 0;
  return `<div class="parlay-leg ${locked ? 'is-locked' : ''} ${red ? 'has-red' : ''}" data-parlay-leg="${esc(r.id)}">
    <div class="parlay-leg-bar" style="--tone:${red ? 'var(--danger)' : r.side === 'over' ? 'var(--success)' : '#60a5fa'}"></div>
    <div class="parlay-leg-body">
      <div class="parlay-leg-head">
        ${avatarHtml(r)}
        <div class="parlay-leg-who"><strong>${esc(r.playerName)}</strong> <small>${esc(r.team ?? '')}</small> ${stars(leg.score)}${roleTag(r.role)}${injuryTag(r.injury)}</div>
        ${q.pickem ? `<span class="parlay-leg-price is-pickem is-${esc(q.pickem)}" title="${esc((PICKEM_WORDS[q.pickem] ?? PICKEM_WORDS.alt).note)}">${esc((PICKEM_WORDS[q.pickem] ?? PICKEM_WORDS.alt).label)}</span>` : `<span class="parlay-leg-price">${esc(formatAmerican(q.american))}</span>`}
        <button type="button" class="parlay-lock ${locked ? 'is-on' : ''}" data-parlay-lock="${esc(r.id)}" aria-pressed="${locked}" title="${locked ? 'Unlock' : 'Lock this leg'}">${locked ? '🔒' : '🔓'}</button>
      </div>
      <p class="parlay-leg-line">${esc(lineText(r))} <small>${esc(teamAbbr(r.away))} @ ${esc(teamAbbr(r.home))} · ${esc(trendTimeFmt.format(new Date(r.commenceMs)))}</small></p>
      ${parlayLegFlag(r)}
      <div class="parlay-chips">${r.yesNo && Number.isFinite(r.prob) ? `<span class="parlay-chip">${esc(pct(r.prob))} chance</span><span class="parlay-chip">#${esc(String(r.fieldRank))} of ${esc(String(r.fieldSize))} ${r.statKey === 'firstTeamBasket' ? 'on the team' : 'in the game'}</span>` : `${chip('L5', p.l5)}${chip('L10', p.l10)}${chip(`vs ${r.opponent ?? ''}`, p.h2h?.games ? p.h2h : null)}${r.yesNo && Number.isFinite(q.decimal) && q.decimal > 1 ? `<span class="parlay-chip">priced at ${esc(pct(1 / q.decimal))}</span>` : ''}`}</div>
      <div class="parlay-leg-actions">
        <button type="button" class="parlay-btn" data-parlay-view="${esc(r.id)}">${open ? 'Hide breakdown' : 'Why this leg'}</button>
        <button type="button" class="parlay-btn" data-parlay-stats="${esc(r.id)}">View stats</button>
        ${q.link ? `<a class="parlay-btn is-slip" href="${escUrl(q.link)}" target="_blank" rel="noopener">${q.source === 'bestfightodds' ? 'See the board ↗' : 'Add to slip ↗'}</a>` : ''}
      </div>
      ${open ? `<div class="parlay-breakdown ${b?.verdict === 'risky' ? 'is-risky' : 'is-good'}">${b ? `<p><strong>${b.verdict === 'good' ? 'Good leg' : 'Risky leg'}.</strong> ${esc(b.summary)}</p><ul>${(b.reasons ?? []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${b.model ? '' : b.capped ? '<p class="row-sub">Today\'s model reads are used up (a free service keeps a daily budget); this is the record alone. The reads come back tomorrow.</p>' : '<p class="row-sub">The model read was unavailable; this is the record alone.</p>'}` : '<p class="row-sub">Reading the leg…</p>'}</div>` : ''}
    </div>
  </div>`;
}

/** The league chips: on reads as filled, off as outlined. A ticket mixes NBA, NFL, NHL and soccer; UFC is its own ticket (2026-11-04: "it will be ONLY ufc"). */
function renderParlayLeagues() {
  const s = parlayState;
  el.parlayLeagues.innerHTML = [...PLAYER_LEAGUES, [TENNIS_SPORT_KEY, 'Tennis'], [UFC_SPORT_KEY, 'UFC']].map(([key, label]) => `<button type="button" class="league-chip is-sport ${s.sports.has(key) ? 'is-active' : ''}" data-parlay-league="${esc(key)}" aria-pressed="${s.sports.has(key)}" title="${key === UFC_SPORT_KEY ? 'UFC tickets stand alone' : 'Toggle; a ticket can mix leagues'}">${sportIcon(key)}<span class="league-chip-label">${esc(label)}</span>${chipTick(s.sports.has(key))}</button>`).join('');
}

/**
 * The sprinkles (2026-11-05: "super high odds props worth sprinkling a couple dollars on for high payout"): the card's
 * long shots the records back best, likeliest first, each with Pixel's fair price and the book's fight page, since the
 * odds feed carries no fight props for MMA. Singles to sprinkle, not a parlay.
 */
function renderSprinkles(live) {
  const s = parlayState;
  const legs = live.filter((r) => r.ufc?.sprinkle).sort((x, y) => (x.ufc.sprinkleRank ?? 99) - (y.ufc.sprinkleRank ?? 99));
  const bookOf = (r) => (r.ufc.books ?? []).find((b) => b.bookId === s.book) ?? (r.ufc.books ?? [])[0] ?? null;
  const stake = 2;
  const legHtml = (r) => {
    const u = r.ufc; const at = bookOf(r); const fair = Number.isFinite(u.fair) ? u.fair : null;
    return `<div class="parlay-leg is-unpriced" data-parlay-leg="${esc(r.id)}">
        <div class="parlay-leg-bar" style="--tone:#f5c542"></div>
        <div class="parlay-leg-body">
          <div class="parlay-leg-head"><div class="parlay-leg-who"><strong>${esc(r.away ?? '')} vs ${esc(r.home ?? '')}</strong> <small>${esc(u.weightClass ?? '')} · ${esc(trendTimeFmt.format(new Date(r.commenceMs)))}</small></div>${fair != null ? `<span class="parlay-leg-price is-fair" title="Pixel's fair price, no vig">fair ${esc(formatAmerican(fair))}</span>` : ''}</div>
          <p class="parlay-leg-line">${esc(r.selection)}</p>
          <div class="parlay-chips"><span class="parlay-chip">${esc(UFC_PROP_LABELS[u.prop] ?? '')}</span>${Number.isFinite(u.chance) ? `<span class="parlay-chip">${esc(pct(u.chance))} chance</span>` : ''}${fair != null ? `<span class="parlay-chip">$${stake} pays about $${esc((stake * (1 + fair / 100)).toFixed(0))} at fair</span>` : ''}</div>
          ${u.why?.length ? `<ul class="parlay-why">${u.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
          <div class="parlay-leg-actions">${at ? `<a class="parlay-btn is-slip" href="${escUrl(at.link)}" target="_blank" rel="noopener">Open the fight at ${esc(at.book)} ↗</a>` : ''}${r.athleteId ? `<button type="button" class="parlay-btn" data-parlay-stats="${esc(r.id)}">Fighter info</button>` : ''}</div>
        </div>
      </div>`;
  };
  return `<div class="parlay-config"><span class="parlay-tag">✨ Sprinkles</span><span class="parlay-tag">${esc(String(legs.length))} long shot${legs.length === 1 ? '' : 's'}</span><span class="parlay-tag">$${stake} each</span></div>
    <div class="parlay-card is-sprinkle">
      <div class="parlay-card-head"><strong>✨ Sprinkles</strong><span class="parlay-card-book">a couple of dollars each</span></div>
      <p class="parlay-note">The card's long shots the records back best, likeliest first. Our odds feed carries no fight props for MMA, so each shows Pixel's fair price; the book's own number is on the fight page. Singles, not a parlay: sprinkle what you would not miss.</p>
      <div class="parlay-legs">${legs.map(legHtml).join('') || '<p class="empty">No long shots the records back on this card yet; they come once the fighter profiles are on file.</p>'}</div>
    </div>`;
}

function renderParlay() {
  if (!el.parlayView) return;
  const s = parlayState;
  renderParlayPresets();
  const rows = parlayRows();
  const now = Date.now();
  const live = rows.filter((r) => r.commenceMs > now);
  renderParlayLeagues();
  // Every book, always, with how many of the upcoming lines it has posted: early in the day only a book or two has tomorrow's props up.
  const linesAt = new Map(PARLAY_BOOKS.map((b) => [b, 0]));
  for (const r of live) for (const q of r.quotes ?? []) { const b = parlayBookId(q.bookKey); if (linesAt.has(b)) linesAt.set(b, linesAt.get(b) + 1); }
  // PrizePicks' goblins and demons are lines it has up too.
  for (const r of live) if (r.pickem) linesAt.set('prizepicks', linesAt.get('prizepicks') + 1);
  if (!PARLAY_BOOKS.includes(s.book)) s.book = PARLAY_BOOKS[0];
  el.parlayBook.innerHTML = PARLAY_BOOKS.map((b) => `<option value="${esc(b)}" ${s.book === b ? 'selected' : ''}>${esc(parlayBookName(b))} (${linesAt.get(b) ? `${linesAt.get(b)} lines` : 'no lines yet'})</option>`).join('');
  const maxLegs = parlayMaxLegs(s.book);
  if (s.legs > maxLegs) s.legs = maxLegs;
  el.parlayLegs.innerHTML = Array.from({ length: maxLegs - 1 }, (_, i) => i + 2).map((n) => `<option value="${n}" ${s.legs === n ? 'selected' : ''}>${n}${n === maxLegs ? ` (${esc(parlayBookName(s.book))} max)` : ''}</option>`).join('');
  el.parlayLegs.value = String(s.legs);
  el.parlayL5.value = String(s.minL5); el.parlayL5Label.textContent = hitBarText(s.minL5, 5);
  el.parlayL10.value = String(s.minL10); el.parlayL10Label.textContent = hitBarText(s.minL10, 10);
  el.parlayL20.classList.toggle('is-active', s.l20); el.parlayL20.setAttribute('aria-pressed', String(s.l20));
  const sy = parlaySeasonYear();
  el.parlaySeason.textContent = `${sy}/${sy + 1}`; el.parlaySeason.classList.toggle('is-active', s.season); el.parlaySeason.setAttribute('aria-pressed', String(s.season));
  el.parlaySeasonNote.textContent = parlayBarsNote(s, sy);
  el.parlayH2H.value = String(Math.round(s.minH2H * 100)); el.parlayH2HLabel.textContent = s.minH2H ? `${Math.round(s.minH2H * 100)}%+` : 'Any';
  // Whole stars lit up to the floor, and the next one half lit when the floor carries a half (a second tap on a star adds it).
  el.parlayScore.innerHTML = [1, 2, 3, 4, 5].map((n) => `<button type="button" class="parlay-star ${n <= s.minScore ? 'is-on' : n - 0.5 === s.minScore ? 'is-half' : ''}" data-parlay-score="${n}" aria-label="${n} star${n === 1 ? '' : 's'} and up${n < 5 ? `; tap again for ${n}.5` : ''}" aria-pressed="${n === Math.floor(s.minScore)}">★</button>`).join('') + `<small>${esc(String(s.minScore))}+ stars</small>`;
  const statsHere = new Map();
  for (const r of live) if (!statsHere.has(r.statKey)) statsHere.set(r.statKey, (r.marketLabel ?? r.statLabel).replace(/\s*\(alt\)$/i, ''));
  el.parlayStats.innerHTML = [...statsHere.entries()].sort((a, b) => a[1].localeCompare(b[1])).map(([k, label]) => `<button type="button" class="rate-chip ${s.stats.has(k) ? 'is-active' : ''}" data-parlay-stat="${esc(k)}">${esc(label)}</button>`).join('') || '<span class="row-sub">No lines yet.</span>';
  el.parlayOddsMin.value = String(s.odds[0]); el.parlayOddsMax.value = String(s.odds[1]);
  const gamesHere = new Map();
  for (const r of live) if (!gamesHere.has(r.eventId)) gamesHere.set(r.eventId, r);
  // Fights in the order of the night (the card's order runs main event first, so a later number is an earlier fight), games by tip-off.
  const ufcList = isUfcParlay();
  el.parlayGames.classList.toggle('is-fights', ufcList);
  if (el.parlayGamesLabel) el.parlayGamesLabel.textContent = ufcList ? 'Fights' : isTennisOnlyParlay() ? 'Matches' : 'Games';
  el.parlayGames.innerHTML = [...gamesHere.values()].sort((a, b) => a.commenceMs - b.commenceMs || (b.ufc?.order ?? 0) - (a.ufc?.order ?? 0)).map((g) => `<button type="button" class="rate-chip ${s.games.has(g.eventId) ? 'is-active' : ''}" data-parlay-game="${esc(g.eventId)}"><span>${g.ufc || g.tennis ? `${esc(g.away)} vs ${esc(g.home)}` : `${esc(teamAbbr(g.away))} @ ${esc(teamAbbr(g.home))}`}</span> <small>${esc(trendTimeFmt.format(new Date(g.commenceMs)))}</small></button>`).join('') || `<span class="row-sub">No ${ufcList ? 'fights' : 'games'} yet.</span>`;
  el.parlaySide.value = s.side;
  if (el.parlayStarters) {
    const known = live.filter((r) => r.role).length; const starters = live.filter((r) => r.role?.starter).length;
    const lineupTeams = parlayLineupTeams();
    const teamsToday = new Set(live.filter((r) => r.role && !r.ufc && !r.tennis).map((r) => `${r.sportKey}:${r.team}`));
    const inToday = [...teamsToday].filter((t) => lineupTeams.has(t)).length;
    const none = [...s.sports].filter((k) => k !== UFC_SPORT_KEY && k !== TENNIS_SPORT_KEY && (s.rows[k] ?? []).length && !(s.rows[k] ?? []).some((r) => r.role)).map((k) => PLAYER_LEAGUES.find(([key]) => key === k)?.[1] ?? k);
    el.parlayStarters.classList.toggle('is-active', s.starters); el.parlayStarters.setAttribute('aria-pressed', String(s.starters));
    el.parlayStartersNote.textContent = s.starters
      ? `On: today's lineup where it is posted (${inToday} of ${teamsToday.size} teams), else who started the team's last game${known ? ` (${starters} of ${known} lines)` : ''}${none.length ? `; no starter data for ${none.join(', ')} yet, so those lines all stay` : ''}`
      : `Off: every player with a line${known ? ` (${starters} starters, ${known - starters} bench; lineups in for ${inToday} of ${teamsToday.size} teams today)` : ''}`;
  }
  if (el.parlayNoRed) {
    el.parlayNoRed.classList.toggle('is-active', s.noRed); el.parlayNoRed.setAttribute('aria-pressed', String(s.noRed));
    el.parlayNoRedNote.textContent = s.noRed ? 'On: a player with a reason to stay off (a teammate back, minutes down, a change of team) is left out, and the ticket says how many' : 'Off: flagged players stay in, marked with a red flag';
  }
  const teams = [...new Set(live.map((r) => r.team).filter(Boolean))].sort();
  el.parlayTeam.innerHTML = `<option value="">${isTennisOnlyParlay() ? 'Both tours' : 'Any team'}</option>${teams.map((t) => `<option value="${esc(t)}" ${s.team === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}`;
  const teamLabel = el.parlayTeam.closest('.parlay-field')?.querySelector('span'); if (teamLabel) teamLabel.textContent = isTennisOnlyParlay() ? 'Tour' : 'Team';
  el.parlayBuild.disabled = !live.length;
  el.parlayBuild.textContent = s.built ? 'Regenerate' : 'Build';
  // A UFC ticket has its own prop types; the hit rates, stat chips and sides belong to the player props. A tennis-only ticket keeps the prop chips and the tour, loses the hit-rate bars and the over/under.
  el.parlayView.querySelectorAll('[data-ufc-hide]').forEach((node) => { node.hidden = isUfcParlay() || (isTennisOnlyParlay() && !node.contains(el.parlayStats) && !node.contains(el.parlayTeam)); });
  el.parlayView.querySelectorAll('[data-ufc-only]').forEach((node) => { node.hidden = !isUfcParlay(); });
  if (el.parlayRecommended) { const recHtml = s.sports.has(UFC_SPORT_KEY) ? ufcRecEntryHtml(ufcRecommendedFor('parlay'), 'parlay') : ''; el.parlayRecommended.innerHTML = recHtml; el.parlayRecommended.hidden = !recHtml; }
  if (isTennisOnlyParlay() && s.tennisAt) el.parlayStatus.textContent = parlayRows().length ? `Tennis legs read ${ago(s.tennisAt)}; every priced number on the matches the model has read today, scored by its share and the player's consistency at the line.` : el.parlayStatus.textContent;
  if (el.parlayUfcProps) {
    const have = new Map();
    for (const r of live) if (r.ufc) have.set(r.ufc.prop, (have.get(r.ufc.prop) ?? 0) + 1);
    const notes = s.ufcNotes ?? {};
    el.parlayUfcProps.innerHTML = UFC_PROP_ORDER.map((k) => `<button type="button" class="rate-chip ${s.ufcProps.has(k) ? 'is-active' : ''} ${!have.get(k) ? 'is-empty' : ''}" data-parlay-ufc-prop="${esc(k)}" aria-pressed="${s.ufcProps.has(k)}" title="${esc(notes[k] ?? (have.get(k) ? `${have.get(k)} legs` : 'No legs of this type on this card yet'))}">${esc(UFC_PROP_LABELS[k])}${have.get(k) ? ` <small>${esc(String(have.get(k)))}</small>` : ''}</button>`).join('');
    const chosenNotes = [...s.ufcProps].map((k) => notes[k]).filter(Boolean);
    const unpriced = live.filter((r) => r.ufc && !r.ufc.priced && (!s.ufcProps.size || s.ufcProps.has(r.ufc.prop))).length;
    // The MMA Engine's consensus moves the grades: say whether its run has read this card, so a ticket that changes when it lands is explained.
    const cap = s.ufcCappers;
    const board = s.ufcBoard;
    const boardNote = board?.at ? `Fight prop prices come from the BestFightOdds board (read ${ufcDayFmt.format(new Date(board.at))}, ${board.bouts} bout${board.bouts === 1 ? '' : 's'} listed); a leg links to the board, and the bet itself is placed at your book.` : '';
    const capNote = cap ? (cap.read ? `Capper consensus is in for ${cap.bouts} bout${cap.bouts === 1 ? '' : 's'}${cap.generatedAt ? ` (run ${ufcDayFmt.format(new Date(cap.generatedAt))})` : ''} and shapes these grades; the ticket re-grades when the engine updates.` : 'The MMA Engine has not read this card yet; the grades move once its run lands, so the ticket can change then.') : '';
    el.parlayUfcNote.textContent = [[...new Set(chosenNotes)].join(' ') || (unpriced && isUfcParlay() ? `${unpriced} of these legs have no line at any book yet; they ride the ticket unpriced with a note, and the price covers the rest.` : ''), isUfcParlay() ? boardNote : '', isUfcParlay() ? capNote : ''].filter(Boolean).join(' ');
  }

  if (el.parlaySprinkle) { el.parlaySprinkle.hidden = !isUfcParlay(); el.parlaySprinkle.disabled = !live.some((r) => r.ufc?.sprinkle); el.parlaySprinkle.setAttribute('aria-pressed', s.sprinkle ? 'true' : 'false'); }
  if (s.sprinkle && isUfcParlay()) { el.parlayResult.innerHTML = renderSprinkles(live); return; }
  const legs = s.built ?? [];
  const price = parlayPriceOf(legs);
  const all = parlayAllLink(legs);
  // Some legs with a slip link and some without (a fight prop the book does not list): one link for the ones that have it.
  const slipLegs = all ? [] : legs.filter((l) => l.quote?.link && l.quote.source !== 'bestfightodds');
  const some = slipLegs.length >= 2 && slipLegs.length < legs.length ? combinedSlipLink(s.book, slipLegs.map((l) => l.quote.link)) : null;
  const summary = `<div class="parlay-config"><span class="parlay-tag">Score: ${esc(String(s.minScore))}+ stars</span><span class="parlay-tag">Legs: ${esc(String(s.legs))}</span><span class="parlay-tag">Odds: ${esc(formatAmerican(s.odds[0]))} to ${esc(formatAmerican(s.odds[1]))}</span><span class="parlay-tag">${esc(parlayBookName(s.book))}</span>${s.built ? '<button type="button" class="parlay-regen" data-parlay-build>Regenerate</button>' : ''}</div>`;
  const bookLines = linesAt.get(s.book) ?? 0;
  el.parlayResult.innerHTML = `${summary}${legs.length ? `
    <div class="parlay-card">
      <div class="parlay-card-head"><strong>${legs.length}-leg ${s.book === 'prizepicks' ? (price?.pickem ? 'lineup' : 'Power Play') : 'parlay'}</strong> ${price && Number.isFinite(price.decimal) ? `<span class="parlay-price">${esc(formatAmerican(price.american))}</span>` : ''}<span class="parlay-card-book">${bookBadge(s.book, parlayBookName(s.book))}${esc(parlayBookName(s.book))}</span></div>
      ${s.note ? `<p class="parlay-note">${esc(s.note)}</p>` : ''}
      ${parlayFlagNote(legs)}
      ${price?.pickem ? `<p class="parlay-note">${price.pickem === legs.length ? (legs.length === 1 ? 'This pick is' : `All ${legs.length} picks are`) : `${esc(String(price.pickem))} of these ${esc(String(legs.length))} picks ${price.pickem === 1 ? 'is' : 'are'}`} a goblin or demon. PrizePicks pays less for a goblin and more for a demon than a standard pick, so no payout is shown here: PrizePicks shows it once the picks are in your lineup.</p>` : ''}
      ${price?.unpriced && !price.pickem ? `<p class="parlay-note">${esc(String(price.unpriced))} leg${price.unpriced === 1 ? ' has' : 's have'} no line yet; the price covers the ${esc(String(price.priced))} priced leg${price.priced === 1 ? '' : 's'}.</p>` : legs.length && !price ? '<p class="parlay-note">No line on any of these legs yet; the price comes once a book posts them.</p>' : ''}
      <div class="parlay-card-top">${all ? `<a class="parlay-all" href="${escUrl(all)}" target="_blank" rel="noopener">Add all ${legs.length} legs to your ${esc(parlayBookName(s.book))} slip ↗</a>` : some ? `<a class="parlay-all" href="${escUrl(some)}" target="_blank" rel="noopener">Add ${slipLegs.length} of ${legs.length} legs to your ${esc(parlayBookName(s.book))} slip ↗</a><p class="row-sub">${esc(parlayBookName(s.book))} has no slip link for the other ${legs.length - slipLegs.length}: add ${legs.length - slipLegs.length === 1 ? 'it' : 'them'} by hand (${legs.filter((l) => !slipLegs.includes(l)).map((l) => esc(l.row?.selection ?? l.selection ?? '')).filter(Boolean).join('; ')}).</p>` : parlaySlipNote(s.book, legs)}</div>
      <div class="parlay-legs">${legs.map(renderParlayLeg).join('')}</div>
      <div class="parlay-card-foot">${all ? `<a class="parlay-all" href="${escUrl(all)}" target="_blank" rel="noopener">Add all ${legs.length} legs to your ${esc(parlayBookName(s.book))} slip ↗</a>` : parlaySlipNote(s.book, legs)}${onyxQuick(legs.map((l) => ({ selection: l.row.selection, game: l.row.away && l.row.home ? `${l.row.away} @ ${l.row.home}` : '' })))}${playbookBlock({ key: playbookKey(s.book, legs.map((l) => l.row.id)), legs: legs.map((l) => ({ selection: l.row.selection ?? `${l.row.playerName} ${l.row.side} ${l.row.point} ${l.row.marketLabel ?? l.row.statLabel}`, game: l.row.ufc || l.row.tennis ? `${l.row.away} vs ${l.row.home}` : `${l.row.away} @ ${l.row.home}` })), book: s.book, bookName: parlayBookName(s.book) })}</div>
    </div>
    <div class="parlay-payout">
      <h3>Potential payout</h3>
      <label>Enter amount <span class="parlay-amount"><span>$</span><input id="parlayAmount" type="number" min="1" step="1" inputmode="decimal" value="${esc(String(s.amount))}"></span></label>
      <div class="parlay-payout-value"><span>Payout</span><strong>${price && Number.isFinite(price.decimal) ? `$${(s.amount * price.decimal).toFixed(2)}` : price?.pickem ? 'Set by PrizePicks' : '—'}</strong></div>
    </div>` : `<p class="empty">${s.note || (!live.length ? 'No lines on this board yet.' : !bookLines ? `${esc(parlayBookName(s.book))} has not posted lines for the upcoming games yet; pick a book with lines, or check back after it posts.` : 'Set the filters and hit Build.')}</p>`}`;
}

async function loadParlayBreakdown(rowId) {
  if (parlayState.breakdowns[rowId]) return;
  try {
    const sport = parlayRows().find((r) => r.id === rowId)?.sportKey ?? 'basketball_nba';
    const url = new URL('/parlay/leg', CONFIG.WORKER_URL); url.searchParams.set('sport', sport); url.searchParams.set('id', rowId);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const body = await res.json();
    if (res.ok && body.verdict) parlayState.breakdowns[rowId] = body;
    else parlayState.breakdowns[rowId] = { verdict: 'risky', summary: body.error ? `No read: ${body.error}.` : 'No read available.', reasons: [], model: false };
  } catch {
    parlayState.breakdowns[rowId] = { verdict: 'risky', summary: "Couldn't load this right now. Try again in a moment.", reasons: [], model: false };
  }
  if (parlayState.open === rowId) renderParlay();
}

el.parlayView?.addEventListener('click', (event) => {
  const s = parlayState;
  const t = event.target;
  // The saved slots: load one, save the current settings into one, or clear one.
  const slotLoad = t.closest('[data-parlay-preset-load]');
  if (slotLoad) {
    const slot = parlayStore.presets[Number(slotLoad.dataset.parlayPresetLoad)];
    if (!slot) return;
    applyParlaySnapshot(s, slot.settings); s.sprinkle = false;
    renderParlayLeagues(); loadParlay(); queueParlaySave(); return;
  }
  const slotSave = t.closest('[data-parlay-preset-save]');
  if (slotSave) { const i = Number(slotSave.dataset.parlayPresetSave); parlayStore = withParlaySlot({ ...parlayStore, last: parlaySnapshot(s) }, i, parlaySnapshot(s)); parlayTouched = true; pushParlayStore(); renderParlayPresets(`Saved to slot ${i + 1}.`); return; }
  const slotClear = t.closest('[data-parlay-preset-clear]');
  if (slotClear) { const i = Number(slotClear.dataset.parlayPresetClear); parlayStore = withParlaySlot(parlayStore, i, null); pushParlayStore(); renderParlayPresets(`Slot ${i + 1} cleared.`); return; }
  const league = t.closest('[data-parlay-league]');
  if (league) {
    // A toggle, never down to none: the last league on stays on. UFC is its own ticket: on, it clears the others; another league on clears it.
    const k = league.dataset.parlayLeague;
    if (s.sports.has(k)) { if (s.sports.size > 1) s.sports.delete(k); }
    else if (k === UFC_SPORT_KEY) { s.sports.clear(); s.sports.add(k); }
    else { s.sports.delete(UFC_SPORT_KEY); s.sports.add(k); }
    s.built = null; s.locked.clear(); s.seen.clear(); s.stats.clear(); s.games.clear(); s.team = ''; s.ufcProps.clear();
    renderParlayLeagues();
    loadParlay(); return;
  }
  const star = t.closest('[data-parlay-score]');
  if (star) { s.minScore = nextMinScore(s.minScore, star.dataset.parlayScore); renderParlay(); return; }
  if (t.closest('[data-parlay-season]')) { s.season = !s.season; renderParlay(); return; }
  if (t.closest('[data-parlay-l20]')) { s.l20 = !s.l20; renderParlay(); return; }
  if (t.closest('[data-parlay-starters]')) { s.starters = !s.starters; renderParlay(); return; }
  // Red flags in or out: a ticket on screen is built again under the new choice (the locked legs stay).
  const noRed = t.closest('[data-parlay-nored]');
  if (noRed) { s.noRed = noRed.dataset.parlayNored === 'on' ? true : !s.noRed; s.flagInfo = null; queueParlaySave(); markParlayPresets(); if (s.built) buildParlay(); else renderParlay(); return; }
  const stat = t.closest('[data-parlay-stat]');
  if (stat) { const k = stat.dataset.parlayStat; if (s.stats.has(k)) s.stats.delete(k); else s.stats.add(k); renderParlay(); return; }
  const ufcProp = t.closest('[data-parlay-ufc-prop]');
  if (ufcProp) { const k = ufcProp.dataset.parlayUfcProp; if (s.ufcProps.has(k)) s.ufcProps.delete(k); else s.ufcProps.add(k); renderParlay(); return; }
  const game = t.closest('[data-parlay-game]');
  if (game) { const k = game.dataset.parlayGame; if (s.games.has(k)) s.games.delete(k); else s.games.add(k); renderParlay(); return; }
  if (t.closest('[data-parlay-build]')) { s.sprinkle = false; buildParlay({ regenerate: Boolean(s.built) }); return; }
  if (t.closest('[data-parlay-sprinkle]')) { s.sprinkle = !s.sprinkle; renderParlay(); if (s.sprinkle && window.innerWidth <= 820) el.parlayResult?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  if (t.closest('[data-parlay-reset]')) { Object.assign(s, { legs: 4, minL5: 0, minL10: 0, l20: false, season: false, minH2H: 0, minScore: 2, stats: new Set(), odds: [-800, 800], games: new Set(), side: 'both', team: '', starters: false, noRed: false, flagInfo: null, ufcProps: new Set(), built: null, locked: new Set(), seen: new Set(), open: null, note: '' }); renderParlay(); return; }
  const lock = t.closest('[data-parlay-lock]');
  if (lock) { const id = lock.dataset.parlayLock; if (s.locked.has(id)) s.locked.delete(id); else s.locked.add(id); renderParlay(); return; }
  const view = t.closest('[data-parlay-view]');
  if (view) { const id = view.dataset.parlayView; s.open = s.open === id ? null : id; renderParlay(); const row = parlayRows().find((r) => r.id === id); if (s.open && !row?.ufc && !row?.tennis) loadParlayBreakdown(id); return; }
  const tennisLines = t.closest('[data-parlay-tennis-lines]');
  if (tennisLines) { trendsState.sport = TENNIS_SPORT_KEY; trendsState.search = tennisLines.dataset.parlayTennisLines; if (el.trendsSearch) el.trendsSearch.value = trendsState.search; setActiveTab('trends'); loadTrends({ force: false }); return; }
  const statsBtn = t.closest('[data-parlay-stats]');
  if (statsBtn && (s.built ?? []).find((l) => l.row.id === statsBtn.dataset.parlayStats)?.row.ufc) { const leg = (s.built ?? []).find((l) => l.row.id === statsBtn.dataset.parlayStats); if (leg?.row.athleteId) openUfcFighter(leg.row.athleteId, leg.row.playerName); return; }
  if (statsBtn) { const leg = (s.built ?? []).find((l) => l.row.id === statsBtn.dataset.parlayStats); if (leg) { trendsState.detailPeriod = null; trendsState.betMore = false; openTrendsSheet('detail', { rowId: leg.row.id, row: { ...leg.row, american: leg.quote.american, decimal: leg.quote.decimal, book: leg.quote.book, bookKey: leg.quote.bookKey, link: leg.quote.link ?? null } }); } }
});
el.parlayView?.addEventListener('input', (event) => {
  const s = parlayState; const t = event.target;
  if (t === el.parlayL5) { s.minL5 = Math.max(0, Math.min(5, Math.round(Number(t.value) || 0))); el.parlayL5Label.textContent = hitBarText(s.minL5, 5); }
  else if (t === el.parlayL10) { s.minL10 = Math.max(0, Math.min(10, Math.round(Number(t.value) || 0))); el.parlayL10Label.textContent = hitBarText(s.minL10, 10); el.parlaySeasonNote.textContent = parlayBarsNote(s, parlaySeasonYear()); }
  else if (t === el.parlayH2H) { s.minH2H = Math.round(Number(t.value) / 10) / 10; el.parlayH2HLabel.textContent = s.minH2H ? `${Math.round(s.minH2H * 100)}%+` : 'Any'; }
  else if (t.id === 'parlayAmount') { s.amount = Math.max(0, Number(t.value) || 0); const strong = el.parlayResult.querySelector('.parlay-payout-value strong'); const price = parlayPriceOf(s.built ?? []); if (strong) strong.textContent = price && Number.isFinite(price.decimal) ? `$${(s.amount * price.decimal).toFixed(2)}` : price?.pickem ? 'Set by PrizePicks' : '—'; }
});
el.parlayView?.addEventListener('change', (event) => {
  const s = parlayState; const t = event.target;
  if (t === el.parlayBook) { s.book = t.value; s.built = null; s.locked.clear(); s.seen.clear(); renderParlay(); }
  else if (t === el.parlayLegs) { s.legs = Math.min(parlayMaxLegs(s.book), Math.max(2, Number(t.value) || 4)); renderParlay(); }
  else if (t === el.parlayOddsMin || t === el.parlayOddsMax) { const lo = Number(el.parlayOddsMin.value); const hi = Number(el.parlayOddsMax.value); s.odds = [Number.isFinite(lo) ? lo : -800, Number.isFinite(hi) ? hi : 800]; }
  else if (t === el.parlaySide) { s.side = t.value; }
  else if (t === el.parlayTeam) { s.team = t.value; }
});

// Any change to a setting is remembered as the last settings (the slot buttons save themselves); the handlers above have already updated the state.
// Where the tap landed is read off the event's own path: a star or a chip is drawn again by the handler above, so by
// now the button that was tapped is out of the page and has no ancestors to ask (which left a change of stars, of a
// prop type or of a league unsaved until some other setting was touched).
for (const type of ['click', 'change', 'input']) el.parlayView?.addEventListener(type, (event) => {
  const path = event.composedPath();
  const within = (selector) => path.some((node) => node instanceof Element && node.matches(selector));
  if (within('#parlayResult') || within('[data-parlay-preset-save]') || within('[data-parlay-preset-clear]')) return;
  if (within('.parlay-config-col') || within('#parlayLeagues')) { queueParlaySave(); markParlayPresets(); }
});

/* ================================================================ */
/* UFC: the next card and every fighter on it, from the runner's KV records (worker/src/ufc-card.js) */
/* ================================================================ */

const ufcState = { sub: 'card', events: [], eventId: null, event: null, builtAt: null, loading: false, fighters: null, fightersById: {}, query: '', focus: 0, picks: null, why: null, graphHover: null, dogHow: false, sprinkleOpen: null };
const UFC_SEGMENT_LABEL = { main: 'Main card', prelims: 'Prelims', early: 'Early prelims' };
const ufcDateFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
const ufcDayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' });
const recordText = (r) => (!r ? '' : typeof r === 'string' ? r : `${r.wins}-${r.losses}${r.draws ? `-${r.draws}` : ''}${r.nc ? ` (${r.nc} NC)` : ''}`);
const ufcAvatar = (f, size = 56) => (f?.headshot ? `<img class="ufc-headshot" src="${esc(f.headshot)}" alt="" width="${size}" height="${size}" loading="lazy">` : `<span class="ufc-headshot is-blank" style="width:${size}px;height:${size}px"></span>`);

async function loadUfc(eventId = ufcState.eventId) {
  if (!el.ufcView || !CONFIG.WORKER_URL || ufcState.loading) return;
  ufcState.loading = true;
  showLoading(el.ufcStatus, 'Loading the card…');
  try {
    const url = new URL('/ufc/event', CONFIG.WORKER_URL); if (eventId) url.searchParams.set('id', eventId);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const body = await res.json();
    if (!res.ok) { ufcState.event = null; el.ufcStatus.textContent = body.error === 'no card yet' ? 'No card on the board yet; the runner fills it within the quarter hour.' : `Couldn't load the card: ${body.error ?? res.status}.`; }
    else { ufcState.event = body.event; ufcState.eventId = body.event.id; ufcState.events = body.events ?? []; ufcState.builtAt = body.builtAt ?? null; el.ufcStatus.textContent = ''; }
  } catch { el.ufcStatus.textContent = "Couldn't load this right now. Try again in a moment."; }
  ufcState.loading = false;
  renderUfc();
  loadUfcPicks();
}

/** The card's picks and breakdowns, and the ledger across cards (worker/src/ufc-picks.js). */
async function loadUfcPicks() {
  if (!CONFIG.WORKER_URL) return;
  try {
    const res = await fetch(new URL('/ufc/picks', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    ufcState.picks = res.ok ? await res.json() : null;
  } catch { ufcState.picks = null; }
  renderUfc();
  renderUfcLedger();
  // The Pixel's Picks board card carries the card's best prop.
  if (el.trendPicksView && !el.trendPicksView.hidden && trendPicksState.loaded) renderTrendPicks();
}

const ufcRecordFor = (eventId) => (ufcState.picks?.history ?? []).find((r) => r.eventId === eventId) ?? null;
const confStars = (n) => `<span class="parlay-stars" role="img" aria-label="confidence ${esc(String(n))} of 5">${'★'.repeat(Math.max(0, Math.min(5, n)))}${'☆'.repeat(Math.max(0, 5 - Math.min(5, n)))}</span>`;
const ufcPickBadge = (pick) => {
  if (pick.status === 'graded' || pick.status === 'void') return `<span class="pick-result is-${esc(pick.result)}">${esc(RESULT_LABEL[pick.result] ?? pick.result)}${Number.isFinite(pick.net) && pick.result !== 'void' ? ` · ${esc(unitsText(pick.net))}` : ''}${pick.voidReason ? ` · ${esc(pick.voidReason)}` : ''}</span>`;
  return pick.commenceMs <= Date.now() ? '<span class="pick-result is-live">In play</span>' : '<span class="pick-result">Pending</span>';
};

const UFC_MARKET_LABEL = { h2h: 'Moneyline', totals: 'Rounds total', method: 'Method of victory', double: 'Double chance', method_round: 'Method and round', round_start: 'Round to start', spread: 'Fight spread' };
const unitsWord = (u) => `${u} unit${Number(u) === 1 ? '' : 's'}`;
/**
 * A UFC ticket, condensed (2026-11-14: "too much clutter and text ... make
 * it simple to see the plays and in a condensed format. Number them and
 * the units placed ... just have the link to copy to Playbook"): its
 * number, the book, the price and the units on one line; one line a leg
 * with its price; and one button that copies the Playbook message. A slip
 * link shows only where the book gives a real one.
 */
function renderUfcPickCard(pick, index = null) {
  const parlay = pick.type === 'parlay' && pick.legs.length > 1;
  const first = pick.legs[0];
  const n = Number.isInteger(index) ? index + 1 : null;
  const mark = (leg) => (leg.result === 'win' ? '<span class="ufc-leg-mark is-win" aria-label="Won">✓</span>' : leg.result === 'loss' ? '<span class="ufc-leg-mark is-loss" aria-label="Lost">✕</span>' : leg.result === 'void' ? '<span class="ufc-leg-mark" aria-label="Void">–</span>' : '');
  // The opponent's surname, for a leg on one fighter; a leg on the bout already names both.
  const versus = (leg) => { if (!leg.fighterId || !leg.a || !leg.b) return ''; const opp = String(leg.selection ?? '').startsWith(leg.a) ? leg.b : leg.a; return String(opp).split(' ').at(-1); };
  const legRow = (leg) => `<li class="ufc-leg ${leg.result ? `is-${esc(leg.result)}` : ''}">
      <span class="ufc-leg-sel">${mark(leg)}<strong>${esc(leg.selection)}</strong>${versus(leg) ? ` <small>vs ${esc(versus(leg))}</small>` : ''}${Number.isFinite(leg.confidence) ? ` ${confStars(leg.confidence)}` : ''}</span>
      ${!parlay ? '' : leg.link ? pricePill(pick.bookId, pick.book, leg.american, leg.link) : Number.isFinite(leg.american) ? `<span class="pick-leg-price">${esc(formatAmerican(leg.american))}</span>` : ''}
      ${leg.warning ? `<small class="ufc-leg-note is-warn">Line moved: ${esc(leg.warning)}</small>` : ''}${leg.actual ? `<small class="ufc-leg-note">${esc(leg.actual)}</small>` : ''}
    </li>`;
  const slip = parlay ? combinedSlipLink(pick.bookId, pick.legs.map((l) => l.link)) : pick.link ?? first.link ?? null;
  const bookKey = bookIdFor(pick.bookId) ?? pick.bookId ?? pick.book;
  const text = playbookText({ legs: pick.legs.filter((l) => l.selection).map((l) => ({ selection: l.selection, game: l.a && l.b ? `${l.a} vs ${l.b}` : '' })), book: bookKey, mention: playbookSettings().mention });
  const done = pick.status === 'graded' || pick.status === 'void';
  return `<article class="trend-card pick-bet-card ufc-pick" data-bout-link="${esc(pick.boutId)}">
    <div class="pick-bet-head">
      ${n ? `<span class="tennis-rank" aria-label="Pick ${n}">${n}</span>` : ''}
      <span class="pick-bet-type">${parlay ? `${pick.legs.length}-leg parlay` : UFC_MARKET_LABEL[first.market] ?? 'Moneyline'}</span>
      <span class="pick-bet-book">${pick.bookId ? `${bookBadge(pick.bookId, pick.book)}${esc(pick.book)}` : 'Any book'}</span>
      <span class="pick-bet-price">${Number.isFinite(pick.american) ? esc(formatAmerican(pick.american)) : '<small>your price</small>'}</span>
      <span class="pick-bet-stake ufc-pick-units" title="${esc(unitsWord(pick.units))}${pick.priceLocked ? ', placed at this price' : ''}">${esc(unitsLabel(pick.units))}</span>
      ${ufcPickBadge(pick)}
    </div>
    <div class="ufc-pick-body">
      <ol class="ufc-legs">${pick.legs.map(legRow).join('')}</ol>
      ${pick.note ? `<p class="ufc-pick-note">${esc(pick.note)}</p>` : ''}
      ${pick.warning && !pick.legs.some((l) => l.warning) ? `<p class="ufc-pick-note is-warn">Line moved: ${esc(pick.warning)}</p>` : ''}
    </div>
    ${done ? '' : `<div class="ufc-pick-foot">
      ${text ? `<div class="pb-block is-compact" data-pb-key="${esc(playbookKey(pick.bookId ?? pick.book, pick.legs.map((l) => l.id ?? l.selection)))}" data-pb-text="${esc(text)}" data-pb-book="${esc(pick.book ?? '')}"><button type="button" class="pb-btn is-main" data-pb-copy>Copy for Playbook</button><span class="pb-status" data-pb-status hidden></span></div>` : ''}
      ${slip ? `<a class="pb-btn" href="${escUrl(slip)}" target="_blank" rel="noopener">Add to ${esc(pick.book)} slip ↗</a>` : ''}
    </div>`}
  </article>`;
}

/** The UFC growth graph: one dot per card with settled picks, the running total in units; a tap on a dot shows the card's picks. */
function renderUfcGraph(cards) {
  const points = [];
  let running = 0;
  for (const r of [...cards].sort((a, b) => (a.eventDate ?? 0) - (b.eventDate ?? 0))) {
    const done = (r.bets ?? []).filter((b) => b.status === 'graded' || b.status === 'void');
    if (!done.length) continue;
    const net = done.reduce((s, b) => s + (b.net ?? 0), 0);
    running += net;
    points.push({ r, net, cumulative: running, bets: done });
  }
  if (!points.length) return '<p class="empty">The graph starts once the first card settles.</p>';
  const W = 920; const H = 220; const PAD_L = 54; const PAD_R = 20; const PAD_T = 24; const PAD_B = 34;
  const values = points.map((p) => p.cumulative);
  const minV = Math.min(0, ...values); const maxV = Math.max(0, ...values); const range = maxV - minV || 1;
  const xAt = (i) => PAD_L + (points.length === 1 ? (W - PAD_L - PAD_R) / 2 : (i / (points.length - 1)) * (W - PAD_L - PAD_R));
  const yAt = (v) => PAD_T + (1 - (v - minV) / range) * (H - PAD_T - PAD_B);
  const last = points[points.length - 1].cumulative;
  const color = last >= 0 ? '#4ade80' : '#ef4444';
  const line = points.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.cumulative).toFixed(1)}`).join(' ');
  const ticks = [minV, 0, maxV].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
  const grid = ticks.map((v) => `<line x1="${PAD_L}" y1="${yAt(v).toFixed(1)}" x2="${W - PAD_R}" y2="${yAt(v).toFixed(1)}" stroke="var(--line)" stroke-width="${v === 0 ? 1.5 : 0.6}" ${v === 0 ? '' : 'stroke-dasharray="3,3"'}/><text x="${PAD_L - 8}" y="${(yAt(v) + 3).toFixed(1)}" font-size="10" fill="var(--muted)" text-anchor="end">${esc(unitsText(v))}</text>`).join('');
  const labels = points.map((p, i) => `<text x="${xAt(i).toFixed(1)}" y="${H - 10}" font-size="10" fill="var(--muted)" text-anchor="middle">${esc((p.r.eventName ?? '').replace(/^UFC Fight Night: /, 'FN: ').slice(0, 18))}</text>`).join('');
  const dots = points.map((p, i) => `<g class="pick-dot ${ufcState.graphHover === i ? 'is-on' : ''}" data-ufc-dot="${i}" tabindex="0" role="button" aria-label="${esc(p.r.eventName)}: ${esc(unitsText(p.net))}"><circle cx="${xAt(i).toFixed(1)}" cy="${yAt(p.cumulative).toFixed(1)}" r="16" fill="transparent"/><circle cx="${xAt(i).toFixed(1)}" cy="${yAt(p.cumulative).toFixed(1)}" r="5" fill="${p.net >= 0 ? '#4ade80' : '#ef4444'}" stroke="#0b0b14" stroke-width="2"/></g>`).join('');
  const hover = ufcState.graphHover != null ? points[ufcState.graphHover] : null;
  const tip = hover ? `<div class="pick-tip" style="left:${(xAt(ufcState.graphHover) / W * 100).toFixed(2)}%"><p class="pick-tip-head"><strong>${esc(hover.r.eventName)}</strong> <span class="${hover.net >= 0 ? 'is-win' : 'is-loss'}">${esc(unitsText(hover.net))}</span> <small>${esc(unitsText(hover.cumulative))} to date</small></p>${hover.bets.map((b) => `<p class="pick-tip-bet"><span class="pick-result is-${esc(b.result)}">${esc(RESULT_LABEL[b.result] ?? b.result)}</span> ${esc(b.legs[0].selection)} at ${esc(b.book)} ${esc(formatAmerican(b.american))}</p>`).join('')}</div>` : '';
  return `<div class="pick-graph-wrap"><svg class="pick-graph-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="UFC running total in units by card">${grid}<polyline points="${line}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${dots}${labels}</svg>${tip}</div><p class="pick-graph-foot">Each dot is a card; tap it for the card's picks. ${esc(unitsText(last))} over ${points.length} card${points.length === 1 ? '' : 's'}, one unit a pick.</p>`;
}

/** The Pixel's Picks tab's UFC section: its own record, apart from NBA and NFL, and the picks by card. */
function renderUfcLedger() {
  if (!el.trendPicksUfc) return;
  const d = ufcState.picks;
  if (!d) { el.trendPicksUfc.innerHTML = ''; return; }
  const rec = d.record;
  const cards = (d.history ?? []).filter((r) => (r.bets ?? []).length);
  el.trendPicksUfc.innerHTML = `<h2 class="pick-h2">UFC <small>tracked apart from NBA and NFL</small></h2>
    <p class="pick-record">${rec.wins}-${rec.losses}${rec.pushes ? `-${rec.pushes}` : ''} <small>${esc(signedUnits(rec.units))} units · ${esc(roiText(rec.roi))} on ${rec.risked ?? 0} risked, each pick at its own stake</small></p>
    <div class="pick-graph">${renderUfcGraph(cards)}</div>
    ${cards.length ? cards.map((r) => `<div class="pick-day"><h3>${esc(r.eventName)} <small>${esc(ufcDayFmt.format(new Date(r.eventDate ?? 0)))}</small></h3>${r.bets.map((b) => `<div class="pick-hist-row"><span><strong>${esc(b.legs.map((l) => l.selection).join(' + '))}</strong>${Number.isFinite(b.american) ? ` at ${esc(b.book)} ${esc(formatAmerican(b.american))}` : ` · ${esc(UFC_MARKET_LABEL[b.legs[0].market] ?? b.legs[0].market)}`}<br><small>${b.legs.length > 1 ? `${b.legs.length}-leg parlay` : `${esc(b.legs[0].a)} vs ${esc(b.legs[0].b)}`} · ${esc(unitsWord(b.units ?? 1))}</small></span>${ufcPickBadge(b)}</div>`).join('')}</div>`).join('') : '<p class="empty">No UFC picks yet. They post once the next card has odds and a read.</p>'}`;
}

async function loadUfcFighters() {
  if (ufcState.fighters || !CONFIG.WORKER_URL) return;
  try {
    const res = await fetch(new URL('/ufc/fighters', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    const body = await res.json();
    ufcState.fighters = body.fighters ?? [];
  } catch { ufcState.fighters = []; }
  renderUfc();
}

/** One fighter's full record, fetched once and kept; the sheet re-renders when it lands. */
async function ufcFighter(id) {
  if (ufcState.fightersById[id]) return ufcState.fightersById[id];
  try {
    const url = new URL('/ufc/fighter', CONFIG.WORKER_URL); url.searchParams.set('id', id);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const body = await res.json();
    ufcState.fightersById[id] = res.ok ? body : { id, missing: true, error: body.error };
  } catch { ufcState.fightersById[id] = { id, missing: true, error: "Couldn't load this right now. Try again in a moment." }; }
  return ufcState.fightersById[id];
}

/** A sheet opened from another sheet remembers it, so Back returns there. */
function pushSheet() {
  if (trendsState.sheet) (trendsState.sheetStack ??= []).push(trendsState.sheet);
}

function openUfcFighter(id, name = '') {
  if (trendsState.sheet?.type === 'ufcFighter' && trendsState.sheet.fighterId === id) return;
  pushSheet();
  trendsState.sheet = { type: 'ufcFighter', fighterId: id, name };
  renderTrendsSheet();
  ufcFighter(id).then(() => { if (trendsState.sheet?.type === 'ufcFighter' && trendsState.sheet.fighterId === id) renderTrendsSheet(); });
}

const untilText = (ms) => {
  const d = ms - Date.now(); if (d <= 0) return null;
  const days = Math.floor(d / 864e5); const hours = Math.floor((d % 864e5) / 36e5);
  return days ? `in ${days} day${days === 1 ? '' : 's'}${hours ? ` ${hours} h` : ''}` : hours ? `in ${hours} h ${Math.floor((d % 36e5) / 6e4)} min` : `in ${Math.max(1, Math.floor(d / 6e4))} min`;
};
const resultWord = { win: 'W', loss: 'L', draw: 'D', nc: 'NC' };

/** How the underdog wins: the record lines the worker wrote, and the cappers' method call when there is one. */
/** A bout's sprinkles: each long shot with its chance, Pixel's fair price, what two dollars pays at it, and the fight page at the book. */
function ufcSprinkleHtml(legs) {
  const stake = 2;
  return `<div class="ufc-sprinkle"><strong>Sprinkle · a couple of dollars each</strong>${legs.map((l) => {
    const fair = Number.isFinite(l.fairAmerican) ? l.fairAmerican : null;
    const at = (l.books ?? []).find((x) => x.bookId === 'fanduel') ?? (l.books ?? [])[0] ?? null;
    return `<div class="ufc-sprinkle-leg"><b>${esc(l.selection)}</b><small>${esc(pct(l.chance))} chance${fair != null ? ` · take it at ${esc(formatAmerican(fair))} or better · $${stake} pays about $${esc((stake * (1 + fair / 100)).toFixed(0))} there` : ''}</small>${at ? `<a href="${escUrl(at.link)}" target="_blank" rel="noopener">Open the fight at ${esc(at.book)} ↗</a>` : ''}</div>`;
  }).join('')}<p class="row-sub">The price to take is Pixel's fair price, no vig: shorter than that at the book and it is not worth it. The book's own number is on the fight page; our odds feed carries no fight props for MMA.</p></div>`;
}

function ufcDogHowHtml(dog) {
  const lines = [...(dog.path?.lines ?? [])];
  if (dog.capperMethod) lines.push(`Cappers' method call: ${dog.capperMethod.selection} (${Math.round(dog.capperMethod.consensusPct)}%${Number.isFinite(dog.capperMethod.quotedOdds) ? `, quoted ${formatAmerican(dog.capperMethod.quotedOdds)}` : ''}).`);
  return `<div class="ufc-dog-how"><strong>How ${esc(dog.name)} wins</strong>${lines.length ? `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '<p class="row-sub">No record on file yet; the runner fills the profiles within the quarter hour.</p>'}</div>`;
}

function renderUfcBout(b, ev) {
  const rec = ufcRecordFor(ev.id);
  const bd = rec?.breakdowns?.[b.id] ?? null;
  const pick = (rec?.bets ?? []).find((p) => (p.boutIds ?? [p.boutId]).includes(b.id) && p.status !== 'void') ?? null;
  // On a phone the fighters stack, so each one's price rides at the right of his own row (2026-11-12: "on mobile the odds aren't to the right of the fighter"); on a wide screen the two prices sit in the foot, under each corner.
  const side = (f, who) => (f ? `<div class="ufc-side ufc-side-${who} ${b.result?.winnerId && b.result.winnerId === f.id ? 'is-winner' : b.result && b.result.winnerId && b.result.winnerId !== f.id ? 'is-loser' : ''}">
      ${ufcAvatar(f, 48)}
      <div class="ufc-side-text"><span class="ufc-name">${esc(f.name)}</span><span class="ufc-record">${esc(recordText(f.record))}${f.country ? ` · ${esc(f.country)}` : ''}</span></div>
      ${bd ? `<span class="ufc-side-price">${price(who === 'a' ? bd.bestA : bd.bestB)}</span>` : ''}
    </div>` : '<div class="ufc-side"><span class="row-sub">TBA</span></div>');
  // The pick itself sits at the foot of the card (2026-11-05: "leave the updates off the cards, I'd rather see the pick
  // at the bottom"); card changes stay in the matchup sheet and the card-changes panel, and an off bout says so in its head.
  const pickLine = pick ? `<div class="ufc-bout-pick"><strong>${esc(pick.type === 'parlay' ? pick.legs.map((l) => l.selection).join(' + ') : pick.legs[0].selection)}</strong>${Number.isFinite(pick.american) ? ` · ${esc(pick.book)} ${esc(formatAmerican(pick.american))}` : ' · at your book'}${pick.type === 'parlay' ? ' · parlay' : ''} ${ufcPickBadge(pick)}</div>` : '';
  const status = b.status === 'final' && b.result
    ? `<span class="ufc-result">${b.result.draw ? 'Draw' : `${esc((b.result.winnerId === b.a?.id ? b.a : b.b)?.name ?? '')} wins`}${b.result.method ? ` · ${esc(b.result.method)}` : ''}${b.result.round ? ` · R${esc(String(b.result.round))}` : ''}</span>`
    : b.status === 'live' ? '<span class="ufc-result is-live">Live</span>' : b.status === 'cancelled' ? '<span class="ufc-result is-off">Off the card</span>' : '';
  const price = (q) => (q ? `<span class="ufc-price">${bookBadge(q.bookId, q.book)}${esc(formatAmerican(q.american))}</span>` : '<span class="ufc-price is-none">no line</span>');
  // The surname alone, unless both fighters share it (Santos vs Santos): then the whole name.
  const sameSurname = b.a?.name && b.b?.name && b.a.name.split(' ').at(-1).toLowerCase() === b.b.name.split(' ').at(-1).toLowerCase();
  const short = (name) => (sameSurname ? String(name ?? '') : String(name ?? '').split(' ').at(-1));
  const cap = bd?.engine?.moneyline && bd.engine.moneyline.tier !== 'pass' ? `<span class="ufc-cap">Cappers ${esc(String(Math.round(bd.engine.moneyline.consensusPct)))}% ${esc(short(bd.engine.moneyline.selection))}</span>` : '';
  const dog = rec?.underdog?.boutId === b.id ? rec.underdog : null;
  // The bout's sprinkles (2026-11-05: "a Sprinkle button on fight cards for super high odds props worth a couple of dollars").
  const sprinkles = (rec?.props?.legs ?? []).filter((l) => l.boutId === b.id && l.sprinkle).sort((x, y) => (x.sprinkleRank ?? 99) - (y.sprinkleRank ?? 99));
  const sprinkleOpen = ufcState.sprinkleOpen === b.id;
  const sprinkleTag = sprinkles.length && b.status === 'scheduled' ? `<button type="button" class="ufc-sprinkle-tag" data-sprinkle="${esc(b.id)}" aria-expanded="${sprinkleOpen ? 'true' : 'false'}" title="Long shots worth a couple of dollars">Sprinkle ${sprinkleOpen ? '▴' : '▾'}</button>` : '';
  const foot = bd ? `<div class="ufc-bout-foot">${price(bd.bestA)}<span class="ufc-foot-mid">${pick ? `<span class="ufc-pick-tag">Pixel's Pick</span>` : bd.confidence ? `<span class="ufc-lean">Lean ${esc(short(bd.leanName))} ${confStars(bd.confidence)}</span>` : ''}${dog ? `<button type="button" class="ufc-dog-tag" data-dog-how="${esc(b.id)}" aria-expanded="${ufcState.dogHow ? 'true' : 'false'}" title="How ${esc(dog.name)} wins">Underdog of the week · ${esc(short(dog.name))} ${ufcState.dogHow ? '▴' : '▾'}</button>` : ''}${cap}${sprinkleTag}</span>${price(bd.bestB)}</div>${dog && ufcState.dogHow ? ufcDogHowHtml(dog) : ''}${sprinkleOpen ? ufcSprinkleHtml(sprinkles) : ''}` : '';
  return `<article class="ufc-bout ${b.status === 'cancelled' ? 'is-cancelled' : ''} ${pick ? 'is-picked' : ''}" data-bout="${esc(b.id)}" data-ufc-bout="${esc(b.id)}">
    <div class="ufc-bout-head"><span class="ufc-weight">${esc(b.weightClass ?? '')}${b.title ? ' · <b>Title fight</b>' : ''}${b.rounds ? ` · ${esc(String(b.rounds))} rounds` : ''}</span>${status}<button type="button" class="card-open ufc-open" aria-label="Matchup: ${esc(b.a?.name ?? 'TBA')} vs ${esc(b.b?.name ?? 'TBA')}">Matchup <span aria-hidden="true">›</span></button></div>
    <div class="ufc-bout-body">${side(b.a, 'a')}<span class="ufc-vs">vs</span>${side(b.b, 'b')}</div>
    ${foot}
    ${pickLine}
  </article>`;
}

/** The head-to-head sheet for one bout: both fighters side by side, the odds at every listed book, the breakdown and the pick, and a way into each fighter. */
function openUfcBout(boutId) {
  const b = ufcState.event?.bouts.find((x) => x.id === boutId);
  if (!b) return;
  pushSheet();
  trendsState.sheet = { type: 'ufcBout', boutId };
  renderTrendsSheet();
  Promise.all([b.a?.id ? ufcFighter(b.a.id) : null, b.b?.id ? ufcFighter(b.b.id) : null]).then(() => { if (trendsState.sheet?.type === 'ufcBout' && trendsState.sheet.boutId === boutId) renderTrendsSheet(); });
}

/* ---------------------------------------------------------------- */
/* UFC recommended parlays (worker/src/ufc-recommended.js; 2026-11-18) */
/* ---------------------------------------------------------------- */
/* "Have a section on top that allows the user to click the recommended
   button and that opens a whole other page on top with builders, lottos,
   or regular parlays. Display odds of each leg ... sort and filter
   parlays by confidence, payout, favorites, underdogs, type ... a leg
   breakdown, at least one bullet point per leg and why it was picked."
   The worker puts the tickets together each tick; this is the page: the
   entry card on the Parlay tab (UFC on) and the UFC card, and the sheet
   with the types, the filters, the sort and each ticket leg by leg. */
const REC_TYPE_LABEL = { builder: 'Builders', parlay: 'Parlays', lotto: 'Lottos', stat: 'Stat plays' };
const REC_TYPE_ONE = { builder: 'Builder', parlay: 'Parlay', lotto: 'Lotto', stat: 'Stat plays' };
const REC_TYPE_NOTE = {
  all: 'Every ready-made ticket for the card, one leg a fight.',
  builder: 'Builders pay under about +160: a few likely legs, the bankroll builder.',
  parlay: 'Parlays pay +160 to +800: the regular ticket.',
  lotto: 'Lottos pay past +800: long shots, sprinkle size only.',
  stat: 'Stat plays come from the Sharp analysis (strikes, takedowns, knockdowns). Most books price them in fight week only, so a price shows once one book has every leg.',
};
const REC_STYLE_LABEL = { ml: 'Moneyline', method: 'Method', props: 'Fight props', mixed: 'Mixed', stat: 'Stats' };
const REC_SORTS = [['confidence', 'Confidence'], ['chance', 'Chance to hit'], ['payout', 'Payout'], ['value', 'Value'], ['legs', 'Fewest legs']];
const ufcRecState = { type: 'all', style: 'all', sides: 'all', legs: 'all', sort: 'confidence' };
/** The card's recommended tickets by where the page was opened from: the Parlay tab's copy of the next card, or the card on the UFC tab. */
function ufcRecommendedFor(source) {
  if (source === 'parlay') return parlayState.ufcRecommended ?? null;
  const rec = ufcRecordFor(source);
  return rec?.recommended?.tickets?.length ? { ...rec.recommended, eventName: rec.eventName ?? ufcState.event?.name ?? '', lockMs: rec.lockMs ?? null } : null;
}
/** The entry card: what is ready, and the button that opens the page. */
function ufcRecEntryHtml(data, source) {
  if (!data?.tickets?.length) return '';
  const c = data.counts ?? {};
  const parts = ['builder', 'parlay', 'lotto', 'stat'].filter((k) => c[k]).map((k) => `${c[k]} ${(c[k] === 1 ? REC_TYPE_ONE[k] : REC_TYPE_LABEL[k]).toLowerCase()}`);
  return `<section class="rec-entry"><div class="rec-entry-text"><h3>Recommended parlays</h3><p class="row-sub">${data.tickets.length} ready-made tickets${data.eventName ? ` for ${esc(data.eventName)}` : ''}: ${esc(parts.join(', '))}. Every leg with its price and why it is there.${data.results ? ` <strong>${data.results.wins} of ${data.results.graded} landed.</strong>` : ''}</p></div><button type="button" class="rec-open" data-ufc-rec-open="${esc(source)}">Recommended <span aria-hidden="true">›</span></button></section>`;
}
function openUfcRecommended(source) {
  if (!ufcRecommendedFor(source)) return;
  trendsState.sheetStack = [];
  trendsState.sheet = { type: 'ufcRecommended', source };
  renderTrendsSheet();
}
/** Stars in halves: the gold row laid over the grey one, as wide as the grade. */
const recStars = (n) => `<span class="rec-stars" role="img" aria-label="${esc(`confidence ${n} of 5`)}"><span style="width:${Math.max(0, Math.min(5, n)) * 20}%">★★★★★</span>★★★★★</span>`;
/** A link worth following from a leg: a slip link, not the odds board's page or a link with a blank left in it. */
const recLink = (u) => (u && !/bestfightodds\.com/i.test(u) && !/[{}]/.test(u) ? u : null);
const recMatches = (t, s = ufcRecState) => (s.type === 'all' || t.type === s.type) && (s.style === 'all' || t.style === s.style) && (s.sides === 'all' || t.sides === s.sides) && (s.legs === 'all' || (s.legs === '4' ? t.n >= 4 : t.n === Number(s.legs)));
const REC_SORT_FN = {
  confidence: (x, y) => y.confidence - x.confidence || (y.chance ?? -1) - (x.chance ?? -1) || (x.decimal ?? 1e9) - (y.decimal ?? 1e9),
  chance: (x, y) => (y.chance ?? -1) - (x.chance ?? -1) || y.confidence - x.confidence,
  payout: (x, y) => (y.decimal ?? -1) - (x.decimal ?? -1) || y.confidence - x.confidence,
  value: (x, y) => (y.edge ?? -9) - (x.edge ?? -9) || y.confidence - x.confidence,
  legs: (x, y) => x.n - y.n || y.confidence - x.confidence || (y.chance ?? -1) - (x.chance ?? -1),
};
function renderUfcRecTicket(t, rank) {
  const priced = Number.isFinite(t.american);
  const legHtml = (l) => {
    const tag = l.role === 'fav' ? '<span class="rec-role is-fav">Favourite</span>' : l.role === 'dog' ? '<span class="rec-role is-dog">Underdog</span>' : '';
    const price = Number.isFinite(l.american) ? pricePill(l.bookId, l.book, l.american, recLink(l.link)) : '<span class="trend-price rec-noprice" title="No book in the feed prices this yet">at your book</span>';
    const mark = l.hit === true ? '<span class="pick-result is-win">Hit</span>' : l.hit === false ? '<span class="pick-result is-loss">Missed</span>' : '';
    return `<li class="rec-leg ${l.hit === true ? 'is-hit' : l.hit === false ? 'is-miss' : ''}"><div class="rec-leg-top"><span class="rec-leg-main"><strong>${esc(l.selection)}</strong><small>${esc(l.fight ?? '')}${l.label ? ` · ${esc(l.label)}` : ''}</small></span>${tag}${mark}${price}</div><ul class="rec-why">${(l.why ?? []).map((w) => `<li>${esc(w)}</li>`).join('')}</ul></li>`;
  };
  const facts = [
    t.chance != null ? `<span><b>${esc(pct(t.chance))}</b> to hit</span>` : '',
    priced ? `<span><b>$10</b> wins <b>$${esc(((t.decimal - 1) * 10).toFixed(2))}</b></span>` : '',
    `<span>${t.n} legs</span>`,
    t.edge != null ? `<span title="The chance to hit less what the price asks for">${t.edge >= 0 ? '+' : ''}${Math.round(t.edge * 100)} pts of room</span>` : '',
  ].filter(Boolean).join('');
  const where = t.oneBook ? '' : priced ? '<p class="row-sub rec-note">No one book in the feed has every leg: priced leg by leg at each leg\'s best price. Check the legs at your book before you build it.</p>' : '<p class="row-sub rec-note">Not priced yet: look for these on the fight pages at your book.</p>';
  return `<article class="rec-ticket is-${esc(t.type)}" aria-label="${esc(`${rank}: ${t.title}`)}">
    <header class="rec-head"><span class="rec-type is-${esc(t.type)}">${esc(REC_TYPE_ONE[t.type] ?? t.type)}</span><span class="rec-style">${esc(REC_STYLE_LABEL[t.style] ?? t.style)}</span>${t.result ? `<span class="pick-result ${t.result === 'win' ? 'is-win' : 'is-loss'}">${t.result === 'win' ? 'Landed' : 'Lost'}</span>` : ''}<span class="rec-price">${priced ? esc(formatAmerican(t.american)) : '<small>price at your book</small>'}</span></header>
    <h3 class="rec-title">${esc(t.title)} ${t.book ? `<small>${bookBadge(t.bookId, t.book)}${esc(t.book)}</small>` : ''}</h3>
    <p class="rec-meta">${recStars(t.confidence)}<span class="rec-facts">${facts}</span></p>
    <p class="row-sub">${esc(t.blurb ?? '')}</p>
    <ol class="rec-legs">${t.legs.map(legHtml).join('')}</ol>
    ${t.books?.length > 1 ? tennisBookPrices(t.books, 'The ticket at every book with all of its legs') : ''}
    ${where}
    ${t.oneBook ? ticketSlipFoot({ type: 'parlay', bookId: t.bookId, book: t.book, link: null, legs: t.legs.map((l) => ({ id: l.id, selection: l.selection, link: recLink(l.link) })) }) : ''}
  </article>`;
}
function renderUfcRecommendedSheet(sheet) {
  const data = ufcRecommendedFor(sheet.source);
  if (!data) return `${sheetHead('ufcRecommended', 'Recommended parlays')}<p class="empty">No recommended parlays for this card yet; they are built once the books price it.</p>${sheetClose()}`;
  const s = ufcRecState; const all = data.tickets;
  const chip = (attr, value, label, on, n = null) => `<button type="button" class="rate-chip ${on ? 'is-active' : ''}" ${attr}="${esc(value)}" aria-pressed="${on}">${esc(label)}${n != null ? ` <small>${n}</small>` : ''}</button>`;
  const count = (over) => all.filter((t) => recMatches(t, { ...s, ...over })).length;
  const types = ['all', 'builder', 'parlay', 'lotto', 'stat'].filter((k) => k === 'all' || all.some((t) => t.type === k));
  const styles = ['all', 'ml', 'method', 'props', 'mixed', 'stat'].filter((k) => k === 'all' || all.some((t) => t.style === k));
  const shown = all.filter((t) => recMatches(t)).sort(REC_SORT_FN[s.sort] ?? REC_SORT_FN.confidence);
  const quick = [['ml-confidence', 'Highest-confidence ML parlay'], ['builder-chance', 'Safest builder'], ['lotto-payout', 'Biggest lotto'], ['dog-payout', 'Best underdog ticket']];
  return `${sheetHead('ufcRecommended', 'Recommended parlays')}
    <p class="row-sub">${esc(data.eventName ?? '')}${data.at ? ` · built ${esc(trendTimeFmt.format(new Date(data.at)))}` : ''} · rebuilt as the odds move</p>
    ${data.results ? `<p class="rec-results"><strong>${data.results.wins} of ${data.results.graded} tickets landed</strong>${Object.entries(data.results.byType ?? {}).map(([k, v]) => ` · ${esc((REC_TYPE_LABEL[k] ?? k).toLowerCase())} ${v.wins} of ${v.graded}`).join('')}${all.length > data.results.graded ? ` · ${all.length - data.results.graded} not settled by the result alone` : ''}</p>` : ''}
    <div class="rec-quick" role="group" aria-label="Jump to">${quick.map(([k, label]) => `<button type="button" class="parlay-btn" data-rec-quick="${k}">${esc(label)}</button>`).join('')}</div>
    <div class="rec-filter"><span>Type</span><div class="rate-chips rec-chips">${types.map((k) => chip('data-rec-type', k, k === 'all' ? 'All' : REC_TYPE_LABEL[k], s.type === k, count({ type: k }))).join('')}</div></div>
    <p class="row-sub rec-type-note">${esc(REC_TYPE_NOTE[s.type] ?? '')}</p>
    <div class="rec-filter"><span>Market</span><div class="rate-chips rec-chips">${styles.map((k) => chip('data-rec-style', k, k === 'all' ? 'All' : REC_STYLE_LABEL[k], s.style === k)).join('')}</div></div>
    <div class="rec-filter"><span>Sides</span><div class="rate-chips rec-chips">${[['all', 'Any'], ['favorites', 'Favourites only'], ['underdogs', 'With an underdog']].map(([k, label]) => chip('data-rec-sides', k, label, s.sides === k)).join('')}</div></div>
    <div class="rec-filter"><span>Legs</span><div class="rate-chips rec-chips">${[['all', 'Any'], ['2', '2'], ['3', '3'], ['4', '4 or more']].map(([k, label]) => chip('data-rec-legs', k, label, s.legs === k)).join('')}</div></div>
    <div class="rec-filter"><span>Sort by</span><div class="rate-chips rec-chips">${REC_SORTS.map(([k, label]) => chip('data-rec-sort', k, label, s.sort === k)).join('')}</div></div>
    <p class="rec-count" role="status">${shown.length} of ${all.length} tickets${shown.length ? `, ${esc((REC_SORTS.find(([k]) => k === s.sort)?.[1] ?? '').toLowerCase())} first` : ''}${s.type !== 'all' || s.style !== 'all' || s.sides !== 'all' || s.legs !== 'all' ? ' · <button type="button" class="link-button" data-rec-reset>Clear filters</button>' : ''}</p>
    ${shown.length ? shown.map((t, i) => renderUfcRecTicket(t, i + 1)).join('') : '<p class="empty">No ticket matches those filters. Clear one to see more.</p>'}
    <p class="row-sub rec-foot">A ticket's chance to hit is its legs' chances multiplied (one leg a fight). A moneyline's chance is the market's price blended with Pixel's lean; a prop's sits halfway between the two fighters' records and the book's price. Confidence is the legs' stars, less a quarter star for each leg past the second. These are ideas for the card, not tracked picks.</p>
    ${sheetClose()}`;
}
/** A tap on the Recommended page: a filter, the sort, a quick jump, or clearing the filters. True when it was one of those. */
function handleUfcRecClick(target) {
  const s = ufcRecState; let node;
  if ((node = target.closest('[data-rec-type]'))) s.type = node.dataset.recType;
  else if ((node = target.closest('[data-rec-style]'))) s.style = node.dataset.recStyle;
  else if ((node = target.closest('[data-rec-sides]'))) s.sides = node.dataset.recSides;
  else if ((node = target.closest('[data-rec-legs]'))) s.legs = node.dataset.recLegs;
  else if ((node = target.closest('[data-rec-sort]'))) s.sort = node.dataset.recSort;
  else if (target.closest('[data-rec-reset]')) Object.assign(s, { type: 'all', style: 'all', sides: 'all', legs: 'all' });
  else if ((node = target.closest('[data-rec-quick]'))) {
    const q = node.dataset.recQuick;
    Object.assign(s, { type: 'all', style: 'all', sides: 'all', legs: 'all' },
      q === 'ml-confidence' ? { style: 'ml', sort: 'confidence' } : q === 'builder-chance' ? { type: 'builder', sort: 'chance' } : q === 'lotto-payout' ? { type: 'lotto', sort: 'payout' } : { sides: 'underdogs', sort: 'payout' });
  } else return false;
  renderTrendsSheet();
  return true;
}
document.addEventListener('click', (event) => { const b = event.target.closest?.('[data-ufc-rec-open]'); if (b) openUfcRecommended(b.dataset.ufcRecOpen); });

/**
 * The Sharp analysis that ends a fight's write-up (worker/src/ufc-sharp.js):
 * the stat and prop angles beyond the moneyline, each with the numbers it
 * rests on and FanDuel's price where it lists the bet; or, when nothing
 * stands out, saying so and naming an alternate to the main pick.
 */
function renderUfcSharp(sharp) {
  if (!sharp) return '';
  const plays = sharp.plays ?? [];
  const grade = (n) => (n >= 80 ? ['Strong', 'is-strong'] : n >= 70 ? ['Solid', 'is-solid'] : ['Lean', 'is-lean']);
  const price = (p) => (p.quote && Number.isFinite(p.quote.american)
    ? `<a class="ufc-sharp-price" href="${escUrl(p.quote.link)}" target="_blank" rel="noopener">${esc(p.quote.book)} ${esc(formatAmerican(p.quote.american))} ↗</a>`
    : '<span class="ufc-sharp-price is-none">look for it at your book</span>');
  const body = plays.length
    ? `<ol class="ufc-sharp-plays">${plays.map((p) => { const [word, cls] = grade(p.strength); return `<li>
        <p class="ufc-sharp-sel"><span class="ufc-sharp-grade ${cls}">${word}</span> <strong>${esc(p.selection)}</strong> ${price(p)}</p>
        <ul>${(p.why ?? []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        ${p.note ? `<p class="row-sub">${esc(p.note)}</p>` : ''}
      </li>`; }).join('')}</ol>`
    : `<p><strong>Nothing stands out on this fight beyond the main pick.</strong> ${sharp.near ? `The nearest thing is ${esc(sharp.near.selection)} (${esc(sharp.near.why)}), and it falls short of an edge worth naming.` : 'Neither the stat lines nor the two records point at a prop.'}</p>
       ${sharp.alternate ? `<p class="ufc-sharp-alt"><strong>Alternate play:</strong> ${esc(sharp.alternate.selection)}. ${esc(sharp.alternate.why)}</p>` : ''}`;
  const missing = (sharp.missing ?? []).length
    ? `<p class="row-sub">No UFC stat line on file for ${esc(sharp.missing.join(' or '))}, so the strikes and takedown reads could not be made for this fight; what is here comes from the two records.</p>`
    : '';
  return `<h3 class="ufc-h4">Sharp analysis <small>beyond the moneyline</small></h3><div class="ufc-sharp ${plays.length ? '' : 'is-none'}">${body}${missing}</div>`;
}

function renderUfcBoutSheet(sheet) {
  const ev = ufcState.event;
  const b = ev?.bouts.find((x) => x.id === sheet.boutId);
  if (!b) return `${sheetHead('ufc', 'Matchup')}<p class="row-sub ufc-sheet-wait">That bout is no longer on the card.</p>${sheetClose()}`;
  const rec = ufcRecordFor(ev.id);
  const bd = rec?.breakdowns?.[b.id] ?? null;
  const pick = (rec?.bets ?? []).find((p) => (p.boutIds ?? [p.boutId]).includes(b.id) && p.status !== 'void') ?? null;
  const fa = b.a?.id ? ufcState.fightersById[b.a.id] : null; const fb = b.b?.id ? ufcState.fightersById[b.b.id] : null;
  const col = (f, prof, who) => {
    const bio = prof?.bio ?? {};
    const m = prof?.methods?.wins ?? {}; const wins = (m.ko ?? 0) + (m.sub ?? 0) + (m.dec ?? 0);
    const finish = wins ? Math.round((((m.ko ?? 0) + (m.sub ?? 0)) / wins) * 100) : null;
    return `<div class="ufc-h2h-col ufc-h2h-${who} ${b.result?.winnerId === f?.id ? 'is-winner' : ''}">
      ${ufcAvatar(prof?.headshot ? prof : f, 72)}
      <strong class="ufc-h2h-name">${esc(f?.name ?? 'TBA')}</strong>
      ${prof?.nickname ? `<small class="ufc-h2h-nick">"${esc(prof.nickname)}"</small>` : ''}
      <span class="ufc-record">${esc(recordText(prof?.record ?? f?.record))}</span>
      <div class="ufc-five-row is-small">${(prof?.lastFive ?? []).map((r) => `<span class="ufc-five is-${esc(r)}">${resultWord[r] ?? r}</span>`).join('') || '<span class="row-sub">—</span>'}</div>
      <dl class="ufc-h2h-stats">
        <div><dt>Age</dt><dd>${esc(String(bio.age ?? '—'))}</dd></div>
        <div><dt>Height</dt><dd>${esc(bio.height ?? '—')}</dd></div>
        <div><dt>Reach</dt><dd>${esc(bio.reach ?? '—')}</dd></div>
        <div><dt>Stance</dt><dd>${esc(bio.stance ?? '—')}</dd></div>
        <div><dt>Finish rate</dt><dd>${finish == null ? '—' : `${finish}%`}</dd></div>
        <div><dt>Country</dt><dd>${esc(bio.country ?? f?.country ?? '—')}</dd></div>
      </dl>
      ${f?.id ? `<button type="button" class="parlay-btn ufc-h2h-more" data-ufc-fighter="${esc(f.id)}" data-ufc-name="${esc(f.name)}">More on ${esc((f.name ?? '').split(' ').at(-1))} ›</button>` : ''}
    </div>`;
  };
  const books = new Map();
  for (const q of bd?.quotesA ?? []) books.set(q.bookId, { ...books.get(q.bookId), a: q });
  for (const q of bd?.quotesB ?? []) books.set(q.bookId, { ...books.get(q.bookId), b: q });
  const oddsRows = [...books.entries()].map(([id, x]) => `<tr><td>${bookBadge(id, x.a?.book ?? x.b?.book ?? id)}${esc(x.a?.book ?? x.b?.book ?? id)}</td><td>${x.a ? `<a href="${escUrl(x.a.link ?? '')}" ${x.a.link ? 'target="_blank" rel="noopener"' : ''}>${esc(formatAmerican(x.a.american))}</a>` : '—'}</td><td>${x.b ? `<a href="${escUrl(x.b.link ?? '')}" ${x.b.link ? 'target="_blank" rel="noopener"' : ''}>${esc(formatAmerican(x.b.american))}</a>` : '—'}</td></tr>`).join('');
  const totals = (bd?.totals ?? []).map((t) => `<li>Over ${esc(String(t.point))} ${t.over ? esc(formatAmerican(t.over.american)) : '—'} · Under ${esc(String(t.point))} ${t.under ? esc(formatAmerican(t.under.american)) : '—'}</li>`).join('');
  const changes = (ev.changes ?? []).filter((c) => c.boutId === b.id).map((c) => `<li><span class="ufc-tag is-${esc(c.type)}">${esc(c.type)}</span> ${esc(c.detail)} <small>${esc(ufcDateFmt.format(new Date(c.at)))}</small></li>`).join('');
  return `${sheetHead('ufc', `${b.a?.name ?? 'TBA'} vs ${b.b?.name ?? 'TBA'}`)}
    <p class="ufc-h2h-meta">${esc(b.weightClass ?? '')}${b.title ? ' · <b>Title fight</b>' : ''}${b.rounds ? ` · ${esc(String(b.rounds))} rounds` : ''} · ${esc(UFC_SEGMENT_LABEL[b.segment] ?? '')}${b.date ? ` · ${esc(ufcDateFmt.format(new Date(b.date)))} ET` : ''}</p>
    ${b.status === 'final' && b.result ? `<p class="ufc-result">${b.result.draw ? 'Draw' : `${esc((b.result.winnerId === b.a?.id ? b.a : b.b)?.name ?? '')} wins`}${b.result.method ? ` · ${esc(b.result.method)}` : ''}${b.result.round ? ` · R${esc(String(b.result.round))}${b.result.time ? ` ${esc(b.result.time)}` : ''}` : ''}</p>` : b.status === 'cancelled' ? '<p class="ufc-result is-off">Off the card</p>' : ''}
    <div class="ufc-h2h">${col(b.a, fa, 'a')}<span class="ufc-h2h-vs">vs</span>${col(b.b, fb, 'b')}</div>
    ${pick ? `<div class="ufc-h2h-pick"><span class="ufc-pick-tag">Pixel's Pick</span> <strong>${esc(pick.type === 'parlay' ? pick.legs.map((l) => l.selection).join(' + ') : pick.legs[0].selection)}</strong>${Number.isFinite(pick.american) ? ` at ${esc(pick.book)} ${esc(formatAmerican(pick.american))}` : ' at your book'}${pick.type === 'parlay' ? ' (parlay)' : ''} ${ufcPickBadge(pick)}${pick.warning ? `<p class="pick-move is-out"><span class="pick-move-tag">Line moved · not tracked</span> ${esc(pick.warning)}</p>` : ''}${pick.link || pick.bookUrl ? `<a class="pick-bet-link" href="${escUrl(pick.link ?? pick.bookUrl)}" target="_blank" rel="noopener">Open ${esc(pick.book)}</a>` : ''}</div>` : ''}
    ${bd ? `<h3 class="ufc-h4">Pixel's read</h3><div class="parlay-breakdown ${bd.confidence >= 4 ? 'is-good' : 'is-risky'}">
      <p><strong>${bd.leanName ? `${esc(bd.leanName)} ${confStars(bd.confidence)}` : 'No read yet.'}</strong> ${esc(bd.summary ?? '')}</p>
      ${(bd.reasons ?? []).length ? `<ul>${bd.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <p class="row-sub">${bd.straight ? `Straight it likes: ${bd.straight.market === 'totals' ? `${bd.straight.side === 'under' ? 'Under' : 'Over'} ${esc(String(bd.straight.point ?? ''))} rounds` : `${esc((bd.straight.fighter === 'b' ? b.b : b.a)?.name ?? '')} to win`}. ` : ''}${bd.parlayPiece ? 'A sound parlay piece.' : ''}${bd.model ? '' : ' The model read was unavailable.'}</p>
    </div>` : '<p class="row-sub">No odds posted for this bout yet; the read comes with them.</p>'}
    ${renderUfcSharp(bd?.sharp)}
    ${bd?.engine ? `<h3 class="ufc-h4">Capper consensus <small>${esc(bd.engine.moneyline?.source ?? bd.engine.methods?.[0]?.source ?? 'the MMA Engine')}</small></h3><div class="ufc-h2h-engine">
      ${bd.engine.moneyline ? `<p><strong>${esc(bd.engine.moneyline.selection)}</strong> · ${esc(String(Math.round(bd.engine.moneyline.consensusPct)))}% ${bd.engine.moneyline.source ? `across ${esc(String(bd.engine.moneyline.pickCount))} channels and the best predictors` : `of ${esc(String(bd.engine.moneyline.pickCount))} picks`} · strength ${esc(String(bd.engine.moneyline.strength))} of 10 · <span class="ufc-fav-tier is-${esc(bd.engine.moneyline.tier)}">${esc(bd.engine.moneyline.tier)}</span>${bd.engine.moneyline.suggestedUnits ? ` · ${esc(String(bd.engine.moneyline.suggestedUnits))}u` : ''}</p>` : '<p class="row-sub">No moneyline consensus on this bout.</p>'}
      ${bd.engine.methods?.length ? `<ul>${bd.engine.methods.map((m) => `<li>${esc(m.selection)} · ${esc(String(Math.round(m.consensusPct)))}% · ${esc(m.tier)}</li>`).join('')}</ul>` : ''}
      ${(bd.engine.moneyline?.comments ?? []).length ? `<ul class="ufc-h2h-quotes">${bd.engine.moneyline.comments.slice(0, bd.engine.moneyline.source ? 6 : 3).map((c) => `<li>${esc(typeof c === 'string' ? c : c.text ?? c.comment ?? '')}</li>`).join('')}</ul>` : ''}
    </div>` : ''}
    ${oddsRows ? `<h3 class="ufc-h4">Moneyline by book</h3><table class="ufc-odds"><thead><tr><th>Book</th><th>${esc((b.a?.name ?? '').split(' ').at(-1))}</th><th>${esc((b.b?.name ?? '').split(' ').at(-1))}</th></tr></thead><tbody>${oddsRows}</tbody></table>` : ''}
    ${totals ? `<h3 class="ufc-h4">Rounds total</h3><ul class="ufc-totals">${totals}</ul>` : ''}
    ${changes ? `<h3 class="ufc-h4">Card changes</h3><ul class="ufc-changes-list">${changes}</ul>` : ''}
    ${sheetClose()}`;
}

function renderUfc() {
  if (!el.ufcView) return;
  el.ufcSub.innerHTML = [['card', 'Card'], ['fighters', 'Fighters']].map(([k, label]) => `<button type="button" class="ufc-sub-btn ${ufcState.sub === k ? 'is-active' : ''}" data-ufc-sub="${k}" aria-pressed="${ufcState.sub === k}">${label}</button>`).join('');
  el.ufcCardView.hidden = ufcState.sub !== 'card';
  el.ufcFightersView.hidden = ufcState.sub !== 'fighters';
  if (ufcState.sub === 'card') {
    const ev = ufcState.event;
    const upcoming = [...ufcState.events].sort((a, b) => (a.date ?? 0) - (b.date ?? 0)).filter((e) => e.status !== 'final' || e.id === ev?.id);
    el.ufcEvents.innerHTML = upcoming.map((e) => `<button type="button" class="rate-chip ${e.id === ev?.id ? 'is-active' : ''}" data-ufc-event="${esc(e.id)}">${esc(e.shortName ?? e.name)} <small>${esc(ufcDayFmt.format(new Date(e.date ?? 0)))}</small></button>`).join('');
    if (!ev) { el.ufcHeader.innerHTML = ''; el.ufcCard.innerHTML = ''; return; }
    const until = untilText(ev.date);
    el.ufcHeader.innerHTML = `<div class="ufc-event-head">
      <div><h2 class="ufc-event-name">${esc(ev.name)}</h2>
      <p class="ufc-event-meta">${esc(ufcDateFmt.format(new Date(ev.date ?? 0)))} ET${ev.venue ? ` · ${esc(ev.venue)}` : ''}${ev.city ? `, ${esc(ev.city)}` : ''}</p></div>
      <span class="ufc-event-status is-${esc(ev.status)}">${ev.status === 'final' ? 'Final' : ev.status === 'live' ? 'Live' : until ?? 'Today'}</span>
    </div>
    ${(ev.changes ?? []).length ? `<div class="ufc-changes"><p class="row-sub">Card changes</p><ul>${ev.changes.slice(-5).reverse().map((c) => `<li><span class="ufc-tag is-${esc(c.type)}">${esc(c.type)}</span> ${esc(c.detail)} <small>${esc(ufcDateFmt.format(new Date(c.at)))}</small></li>`).join('')}</ul></div>` : ''}`;
    const rec = ufcRecordFor(ev.id);
    const picks = (rec?.bets ?? []).filter((p) => p.status !== 'void');
    const lockText = rec?.lockMs ? (rec.locked || rec.lockMs <= Date.now() ? 'Picks locked at the first bout.' : `Picks lock at the first bout, ${esc(ufcDateFmt.format(new Date(rec.lockMs)))} ET.`) : '';
    const eng = rec?.engine;
    const boutFor = (fight) => ev.bouts.find((b) => { const sides = String(fight).split(/\s+vs\.?\s+/i).map((n) => foldName(n).split(' ').at(-1)); const sa = foldName(b.a?.name ?? '').split(' ').at(-1); const sb = foldName(b.b?.name ?? '').split(' ').at(-1); return sides.length === 2 && ((sides[0] === sa && sides[1] === sb) || (sides[0] === sb && sides[1] === sa)); });
    // Only this card's fights: the engine's feed names the last card until its next run, and a record read then must not show it here.
    const onCard = (eng?.picks ?? []).filter((p) => boutFor(p.fight));
    const favs = onCard.filter((p) => p.market === 'moneyline').sort((x, y) => y.strength - x.strength);
    const methods = onCard.filter((p) => p.market === 'method_of_victory').sort((x, y) => y.strength - x.strength);
    const favRow = (p) => { const b = boutFor(p.fight); return `<div class="ufc-fav ${b ? 'is-link' : ''}" ${b ? `data-bout-link="${esc(b.id)}"` : ''}><span class="ufc-fav-tier is-${esc(p.tier)}">${esc(p.tier)}</span><span class="ufc-fav-main"><strong>${esc(p.selection)}</strong><small>${esc(p.fight)}</small></span><span class="ufc-fav-num">${esc(String(Math.round(p.consensusPct)))}%<small>${esc(String(p.pickCount))} picks · ${esc(String(p.strength))}/10${p.suggestedUnits ? ` · ${esc(String(p.suggestedUnits))}u` : ''}</small></span></div>`; };
    const engineHtml = eng ? `<section class="ufc-engine"><h3>Capper consensus <small>${esc(eng.source ?? 'the MMA Engine')}${eng.generatedAt && onCard.length ? `, ${eng.source ? 'counted' : 'run'} ${esc(ufcDayFmt.format(new Date(eng.generatedAt)))}` : ''}</small></h3>
      ${favs.length ? `<p class="row-sub">${eng.source ? 'Who the prediction channels and the tracker\'s best predictors back, strongest first. A tap opens the matchup and its counts.' : 'The favourites the tracked cappers back, strongest first. A tap opens the matchup.'}</p>${favs.map(favRow).join('')}` : '<p class="empty">No consensus on this card yet; the engine runs before the week\'s card.</p>'}
      ${methods.length ? `<details class="ufc-engine-more"><summary>Method calls (${methods.length})</summary>${methods.map(favRow).join('')}</details>` : ''}
      <p class="row-sub"><a href="${escUrl(eng.page ?? 'https://perpetualpixel.github.io/MMA_Engine/')}" target="_blank" rel="noopener">Open the MMA Engine ↗</a></p>
    </section>` : '';
    const dog = rec?.underdog ?? null;
    const dogBout = dog ? ev.bouts.find((b) => b.id === dog.boutId) : null;
    const dogHref = dog ? (dog.link ?? (dog.bookId ? SPORTSBOOKS[dog.bookId]?.url : null)) : null;
    const dogResult = dog?.result ? `<span class="ufc-dog-result is-${esc(dog.result)}">${dog.result === 'win' ? 'Won' : dog.result === 'loss' ? 'Lost' : dog.result === 'push' ? 'Draw' : 'Off the card'}${dog.actual ? ` · ${esc(dog.actual)}` : ''}</span>` : '';
    const underdogHtml = dog ? `<section class="ufc-underdog"><h3>Underdog of the week <small>the live dog with the best chance</small></h3>
      <${dogBout ? 'button type="button"' : 'div'} class="ufc-dog ${dogBout ? 'is-link card-open' : ''}" ${dogBout ? `data-bout-link="${esc(dogBout.id)}" title="Open the matchup"` : ''}>
        ${dogBout ? ufcAvatar(dogBout[dog.side], 48) : ''}
        <span class="ufc-dog-main"><strong>${esc(dog.name)}</strong><small>vs ${esc(dog.opponent)}${dog.weightClass ? ` · ${esc(dog.weightClass)}` : ''}</small>${dogResult}</span>
        <span class="ufc-dog-num">${esc(String(Math.round(dog.chance * 100)))}%<small>to win</small></span>
      </${dogBout ? 'button' : 'div'}>
      <div class="ufc-dog-foot">
        ${dogHref ? `<a class="ufc-price" href="${escUrl(dogHref)}" target="_blank" rel="noopener" title="${esc(dog.link ? `Open this line on your ${dog.book} slip` : `Open ${dog.book}`)}">${bookBadge(dog.bookId, dog.book)}${esc(formatAmerican(dog.american))} ↗</a>` : `<span class="ufc-price">${bookBadge(dog.bookId, dog.book)}${esc(formatAmerican(dog.american))}</span>`}
        ${dog.pickAgrees ? `<span class="ufc-pick-tag">Also a Pixel's Pick</span>` : ''}
      </div>
      <p class="row-sub">${esc(((dog.reasons ?? []).join('; ') || '').replace(/^./, (c) => c.toUpperCase()))}. Shown for the card, not tracked in the ledger; it never goes against a Pixel's Pick.</p>
      <details class="ufc-dog-details" ${ufcState.dogHow ? 'open' : ''}><summary>How ${esc(dog.name)} can win</summary>${ufcDogHowHtml(dog)}</details>
    </section>` : '';
    const picksHtml = `${ufcRecEntryHtml(ufcRecommendedFor(ev.id), ev.id)}${engineHtml}${underdogHtml}<section class="ufc-picks"><h3>Pixel's Picks for this card <small>${picks.length ? `${picks.length} of up to 6` : ''}</small></h3>
      ${picks.length ? picks.map(renderUfcPickCard).join('') : `<p class="empty">${rec?.manual ? 'The picks for this card are posted by hand; none posted yet.' : rec ? (rec.oddsAt ? 'No pick yet: nothing on this card clears confidence 4 at a usable price. It reads again as odds move.' : 'No odds posted yet; the picks come once the books price the card.') : 'No read of this card yet.'}</p>`}
      ${rec?.passed?.length && !picks.length ? `<div class="pick-passed"><p class="row-sub">Read but not picked:</p><ul>${rec.passed.slice(0, 6).map((x) => `<li><strong>${esc(x.selection)}</strong>: ${esc(x.reason)}</li>`).join('')}</ul></div>` : ''}
      ${lockText ? `<p class="row-sub">${lockText}</p>` : ''}
    </section>`;
    const groups = ['main', 'prelims', 'early'].map((seg) => [seg, ev.bouts.filter((b) => b.segment === seg)]).filter(([, list]) => list.length);
    el.ufcCard.innerHTML = picksHtml + groups.map(([seg, list]) => `<section class="ufc-segment"><h3>${UFC_SEGMENT_LABEL[seg]} <small>${list.length} bout${list.length === 1 ? '' : 's'}</small></h3>${list.map((b) => renderUfcBout(b, ev)).join('')}</section>`).join('') || '<p class="empty">No bouts listed yet.</p>';
    el.ufcStatus.textContent = ufcState.builtAt ? `Card as of ${trendTimeFmt.format(new Date(ufcState.builtAt))}; checked every 15 minutes.` : el.ufcStatus.textContent;
  } else {
    const q = foldName(ufcState.query);
    const list = ufcState.fighters;
    el.ufcFightersStatus.textContent = list ? (list.length ? `${list.length} fighters on UFC cards this year. Type a name.` : 'No fighter index yet; the runner builds it on its first pass.') : 'Loading fighters…';
    const matches = !q || !list ? [] : list.filter((f) => foldName(f.name).includes(q) || (f.nickname && foldName(f.nickname).includes(q))).slice(0, 12);
    el.ufcList.hidden = !matches.length;
    el.ufcList.innerHTML = matches.map((f, i) => `<li role="option" class="${i === ufcState.focus ? 'is-focus' : ''}" data-ufc-fighter="${esc(f.id)}" data-ufc-name="${esc(f.name)}">${ufcAvatar(f, 34)}<span class="players-name">${esc(f.name)}${f.nickname ? ` <small>"${esc(f.nickname)}"</small>` : ''}</span><span class="players-meta">${esc(f.weightClass ?? '')}${f.record ? ` · ${esc(recordText(f.record))}` : ''}</span></li>`).join('');
  }
}

/** The fighter sheet: bio, the last five, the method-of-victory bars, every fight. */
function renderUfcFighterSheet(sheet) {
  const f = ufcState.fightersById[sheet.fighterId];
  const head = `${sheetHead('ufc', f?.name ?? sheet.name ?? 'Fighter')}`;
  if (!f) return `${head}<p class="row-sub ufc-sheet-wait">${loadingHtml('Loading the record…')}</p>${sheetClose()}`;
  if (f.missing) return `${head}<p class="row-sub ufc-sheet-wait">${esc(f.error ?? 'No profile for that fighter yet.')}</p>${sheetClose()}`;
  const bio = f.bio ?? {};
  const bioRow = [['Age', bio.age], ['Height', bio.height], ['Weight', bio.weight], ['Reach', bio.reach], ['Stance', bio.stance], ['Style', bio.style], ['Division', bio.weightClass], ['Team', bio.team], ['Country', bio.country]].filter(([, v]) => v != null && v !== '').map(([k, v]) => `<div class="ufc-bio-cell"><span>${k}</span><strong>${esc(String(v))}</strong></div>`).join('');
  const five = (f.lastFive ?? []).map((r) => `<span class="ufc-five is-${esc(r)}">${resultWord[r] ?? r}</span>`).join('') || '<span class="row-sub">No fights on record</span>';
  const bars = (label, m) => { const total = Object.values(m ?? {}).reduce((s, n) => s + n, 0); const rows = [['KO/TKO', m?.ko ?? 0], ['Submission', m?.sub ?? 0], ['Decision', m?.dec ?? 0], ['Other', m?.other ?? 0]].filter(([, n], i) => n || i < 3); return `<div class="ufc-methods"><h4>${label} <small>${total}</small></h4>${rows.map(([k, n]) => `<div class="ufc-method-row"><span class="ufc-method-label">${k}</span><span class="ufc-method-bar"><i style="width:${total ? Math.round((n / total) * 100) : 0}%"></i></span><span class="ufc-method-num">${n}<small>${total ? Math.round((n / total) * 100) : 0}%</small></span></div>`).join('')}</div>`; };
  const history = (f.history ?? []).map((h) => `<tr class="is-${esc(h.result)}">
      <td>${h.date ? esc(ufcDayFmt.format(new Date(h.date))) : ''}</td>
      <td><b class="ufc-res is-${esc(h.result)}">${resultWord[h.result] ?? h.result}</b></td>
      <td>${h.opponent?.id ? `<button type="button" class="ufc-opp" data-ufc-fighter="${esc(h.opponent.id)}" data-ufc-name="${esc(h.opponent.name ?? '')}">${esc(h.opponent.name ?? '')}</button>` : esc(h.opponent?.name ?? '')}${h.opponent?.record ? `<small>${esc(recordText(h.opponent.record))}</small>` : ''}</td>
      <td>${esc(h.method ?? '')}${h.round ? `<small>R${esc(String(h.round))}${h.time ? ` ${esc(h.time)}` : ''}</small>` : ''}</td>
      <td class="ufc-hist-event">${esc(h.event ?? '')}</td>
    </tr>`).join('');
  return `${head}
    <div class="ufc-sheet-head">${ufcAvatar(f, 72)}<div><p class="ufc-sheet-name">${esc(f.name)}${f.nickname ? ` <small>"${esc(f.nickname)}"</small>` : ''}</p><p class="ufc-sheet-record">${esc(recordText(f.record))}</p></div></div>
    ${bioRow ? `<div class="ufc-bio">${bioRow}</div>` : ''}
    <h3 class="ufc-h4">Last five</h3><div class="ufc-five-row">${five}</div>
    <div class="ufc-methods-wrap">${bars('Wins by method', f.methods?.wins)}${bars('Losses by method', f.methods?.losses)}</div>
    <h3 class="ufc-h4">Fight history <small>${(f.history ?? []).length}</small></h3>
    <div class="ufc-hist-wrap"><table class="ufc-hist"><thead><tr><th>Date</th><th></th><th>Opponent</th><th>Method</th><th>Event</th></tr></thead><tbody>${history || '<tr><td colspan="5" class="row-sub">No fights on record.</td></tr>'}</tbody></table></div>
    ${sheetClose()}`;
}

el.ufcView?.addEventListener('click', (event) => {
  const t = event.target;
  const sub = t.closest('[data-ufc-sub]');
  if (sub) { ufcState.sub = sub.dataset.ufcSub; renderUfc(); if (ufcState.sub === 'fighters') { loadUfcFighters(); el.ufcQuery?.focus(); } return; }
  const ev = t.closest('[data-ufc-event]');
  if (ev) { loadUfc(ev.dataset.ufcEvent); return; }
  const why = t.closest('[data-ufc-why]');
  if (why) { ufcState.why = ufcState.why === why.dataset.ufcWhy ? null : why.dataset.ufcWhy; renderUfc(); return; }
  // The underdog tag: how the dog wins, under the bout, without opening the matchup.
  const how = t.closest('[data-dog-how]');
  if (how) { ufcState.dogHow = !ufcState.dogHow; renderUfc(); return; }
  const sp = t.closest('[data-sprinkle]');
  if (sp) { ufcState.sprinkleOpen = ufcState.sprinkleOpen === sp.dataset.sprinkle ? null : sp.dataset.sprinkle; renderUfc(); return; }
  if (t.closest('.ufc-dog-details')) return;
  const f = t.closest('[data-ufc-fighter]');
  if (f) { openUfcFighter(f.dataset.ufcFighter, f.dataset.ufcName); if (el.ufcList) el.ufcList.hidden = true; return; }
  const row = t.closest('[data-ufc-bout]');
  if (row && !t.closest('a')) { openUfcBout(row.dataset.ufcBout); return; }
  const jump = t.closest('[data-bout-link]');
  if (jump && !t.closest('a, .pb-block') && (!t.closest('button') || t.closest('button') === jump)) { openUfcBout(jump.dataset.boutLink); }
});
el.ufcView?.addEventListener('keydown', (event) => {
  const row = event.target.closest('[data-ufc-bout]');
  if (row && !event.target.closest('button, a, summary') && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openUfcBout(row.dataset.ufcBout); }
});
el.ufcQuery?.addEventListener('input', () => { ufcState.query = el.ufcQuery.value; ufcState.focus = 0; renderUfc(); });
el.ufcQuery?.addEventListener('keydown', (event) => {
  const items = [...(el.ufcList?.querySelectorAll('li') ?? [])];
  if (!items.length) return;
  if (event.key === 'ArrowDown') { event.preventDefault(); ufcState.focus = Math.min(items.length - 1, ufcState.focus + 1); renderUfc(); }
  else if (event.key === 'ArrowUp') { event.preventDefault(); ufcState.focus = Math.max(0, ufcState.focus - 1); renderUfc(); }
  else if (event.key === 'Enter') { event.preventDefault(); const li = items[ufcState.focus]; if (li) { openUfcFighter(li.dataset.ufcFighter, li.dataset.ufcName); el.ufcList.hidden = true; } }
});
// A fighter's name inside the sheet (an opponent in the history) opens that fighter.
el.trendsSheet?.addEventListener('click', (event) => {
  const f = event.target.closest('[data-ufc-fighter]');
  if (f) openUfcFighter(f.dataset.ufcFighter, f.dataset.ufcName);
});


/* ================================================================ */
/* Live: the watched games and, on a tap, the bets on each: the slips and the game lines (worker/src/live-board.js) */
/* ================================================================ */

const LIVE_BOOKS_KEY = 'pixelpick.liveBooks.v1';
const LIVE_LEAGUES_KEY = 'pixelpick.liveLeagues.v1';
/** The leagues the Live tab runs (the board says which; NBA and NFL for now), tennis beside them (worker/src/tennis-live.js), and the ones the user has on. */
const LIVE_LEAGUES_DEFAULT = ['nba', 'nfl', 'tennis'];
/** The books a live slip can be at, in the order the picker shows them (worker/src/settings.js's LIVE_BOOKS). */
const LIVE_BOOKS = ['draftkings', 'fanduel', 'caesars', 'betmgm', 'fanatics', 'hardrock', 'bet365', 'betrivers', 'espnbet', 'prizepicks'];
const liveState = { data: null, loading: false, timer: null, open: {}, books: new Set(loadJSON(LIVE_BOOKS_KEY, []) ?? []), leagues: new Set((loadJSON(LIVE_LEAGUES_KEY, null) ?? LIVE_LEAGUES_DEFAULT).filter((k) => LIVE_LEAGUES_DEFAULT.includes(k))), showAll: false, expandAll: false };
if (!liveState.leagues.size) LIVE_LEAGUES_DEFAULT.forEach((k) => liveState.leagues.add(k));
/**
 * The custom parlay (docs/live-builder.js; 2026-11-26): the Live tab as a board of single legs at one sportsbook, ticked
 * onto one ticket. The mode is off at every visit (a link to a slip must land on the slips); its book is kept on this
 * device; the ticked legs last the visit. `board` is the last board read for `boardBook`, so a re-read does not blank it.
 */
const LIVE_BUILDER_KEY = 'pixelpick.liveBuilder.v1';
const liveBuilder = { on: false, book: (() => { const v = loadJSON(LIVE_BUILDER_KEY, null)?.book; return LIVE_BOOKS.includes(v) ? v : null; })(), picked: [], drawer: false, board: null, boardBook: null,
  // The order the board is read in (docs/live-builder.js BOARD_SORTS), kept on this device; and whether a long board is drawn in full.
  sort: (() => { const v = loadJSON(LIVE_BUILDER_KEY, null)?.sort; return BOARD_SORTS.some(([k]) => k === v) ? v : 'pace'; })(), showAll: false };
/** The rows of a long board drawn before "Show all": every line a book has up can be several hundred. */
const LIVE_BUILDER_FIRST = 60;
const saveLiveBuilder = () => saveJSON(LIVE_BUILDER_KEY, { book: liveBuilder.book, sort: liveBuilder.sort });
const liveBuilderName = (id) => SPORTSBOOKS[id]?.name ?? id;
/** The most legs a ticket takes at a book (a PrizePicks lineup stops at six). */
const liveBuilderMax = (id) => PARLAY_MAX_LEGS[id] ?? BUILDER_MAX_LEGS;
/** How a game starts, by league: the tip in basketball, the puck drop in hockey, the kick-off in football and soccer. */
const liveStartWord = (lg) => (lg === 'nba' ? 'Tips off' : lg === 'nhl' ? 'Drops' : 'Kicks off');
/** Whether a game's card is open: tapped open, or every card opened at once. */
const liveOpen = (g) => liveState.expandAll || Boolean(liveState.open[`game:${g.espnEventId}`]);
/**
 * The board's order (2026-11-05): the playable games in play first, the most
 * confident at the top; then the rest in play; then the games still to tip,
 * soonest first.
 */
function liveOrder(games) {
  const rank = (g) => (g.tick?.state === 'in' ? (g.play?.playable ? 0 : 1) : g.tick?.state === 'post' ? 3 : 2);
  return [...games].sort((a, b) => rank(a) - rank(b) || (b.play?.score ?? 0) - (a.play?.score ?? 0) || Date.parse(a.date) - Date.parse(b.date));
}
/** The one-line summary on a closed card: what is playable, or when it tips. */
function liveSummary(g) {
  const t = g.tick;
  if (t?.state === 'in') {
    const slips = groupLiveSlips(liveSlipsFor(g)).length; const reads = (g.game ?? []).length;
    if (!slips && !reads) return g.elapsed < 0.03 ? 'Slips build from the first minutes' : 'Nothing playable right now';
    return [slips ? `${slips} live slip${slips === 1 ? '' : 's'}` : null, reads ? `${reads} game line${reads === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ');
  }
  if (!t || t.state === 'pre') return `${liveStartWord(g.league)} ${liveKickFmt.format(new Date(g.date))}`;
  return 'Final';
}

/** Save the user's live books: to this device at once, and to the account (one PUT, coalesced) when signed in. */
let liveBooksPushTimer = null;
function persistLiveBooks() {
  const list = [...liveState.books];
  saveJSON(LIVE_BOOKS_KEY, list);
  const headers = settingsHeaders();
  if (!headers || !CONFIG.WORKER_URL) return;
  clearTimeout(liveBooksPushTimer);
  liveBooksPushTimer = setTimeout(() => {
    fetch(new URL('/settings', CONFIG.WORKER_URL), { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ liveBooks: list }) }).catch(() => {});
  }, 600);
}
/** The slips the user's books leave standing (all of them with no books chosen, or while "show all" is on). */
// A play is at the reader's books when the book that built it is one of them, or any book that has it is (its `books`: every book's version).
const liveSlipsFor = (g) => { const all = g.slips?.list ?? []; return liveState.books.size && !liveState.showAll ? all.filter((s) => liveState.books.has(s.bookId) || (s.books ?? []).some((b) => liveState.books.has(b.bookId))) : all; };
/** The league toggles (2026-11-06): NBA, NFL and tennis, each on or off; the last one on stays on. */
function liveLeaguePicker(all, { tennis = true } = {}) {
  // The custom parlay is on player props, which tennis has none of: its chip is left off there.
  const leagues = [...(liveState.data?.leagues ?? LIVE_LEAGUES_DEFAULT.filter((k) => k !== 'tennis')), ...(tennis ? ['tennis'] : [])];
  return `<div class="live-books-pick live-leagues-pick" role="group" aria-label="Leagues on the board">${leagues.map((k) => { const n = k === 'tennis' ? (liveState.data?.tennis?.matches?.length ?? 0) : all.filter((g) => g.league === k).length; const on = liveState.leagues.has(k); return `<button type="button" class="league-chip is-sport ${on ? 'is-active' : ''}" data-live-league="${esc(k)}" aria-pressed="${on}">${sportIcon(k)}<span class="league-chip-label">${esc(league(k))}</span><small class="live-league-n">${n}</small>${chipTick(on)}</button>`; }).join('')}</div>`;
}
function liveBooksPicker() {
  const none = !liveState.books.size;
  return `<div class="live-books-pick" role="group" aria-label="Slips at your books"><span class="row-sub">Slips at</span><button type="button" class="league-chip is-sport ${none ? 'is-active' : ''}" data-live-book="all" aria-pressed="${none}"><span class="league-chip-label">All books</span>${chipTick(none)}</button>${LIVE_BOOKS.map((id) => { const on = liveState.books.has(id); return `<button type="button" class="league-chip is-sport ${on ? 'is-active' : ''}" data-live-book="${esc(id)}" aria-pressed="${on}" title="${esc(SPORTSBOOKS[id]?.name ?? id)}">${bookBadge(id, id)}<span class="league-chip-label">${esc(SPORTSBOOKS[id]?.name ?? id)}</span>${chipTick(on)}</button>`; }).join('')}</div>`;
}
const liveTimeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const liveKickFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
/** How long ago, in words a glance reads: "just now", "5 minutes ago", "1 hour 12 minutes ago". */
const agoWords = (ms) => { const m = Math.max(0, Math.floor((Date.now() - ms) / 60e3)); if (m < 1) return 'just now'; if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`; const h = Math.floor(m / 60); const r = m % 60; return `${h} hour${h === 1 ? '' : 's'}${r ? ` ${r} minute${r === 1 ? '' : 's'}` : ''} ago`; };
/** A "posted 5 minutes ago" label that keeps counting between reads of the board (the ticker below rewrites it every half minute). */
const postedTag = (at, word = 'Posted') => (Number.isFinite(at) ? `<span class="live-posted" data-posted-at="${esc(String(at))}" data-posted-word="${esc(word)}" title="${esc(liveTimeFmt.format(new Date(at)))}">${esc(word)} ${esc(agoWords(at))}</span>` : '');
setInterval(() => { if (!el.liveView || el.liveView.hidden) return; for (const n of document.querySelectorAll('[data-posted-at]')) n.textContent = `${n.dataset.postedWord} ${agoWords(Number(n.dataset.postedAt))}`; }, 30e3);
const ago = (ms) => { const s = Math.max(0, Math.round((Date.now() - ms) / 1000)); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`; };
const league = (k) => ({ nfl: 'NFL', nba: 'NBA', nhl: 'NHL', tennis: 'Tennis', ucl: 'Champions League', epl: 'Premier League', laliga: 'La Liga', seriea: 'Serie A', bundesliga: 'Bundesliga', ligue1: 'Ligue 1' }[k] ?? String(k ?? '').toUpperCase());
const LIVE_SOCCER = new Set(['ucl', 'epl', 'laliga', 'seriea', 'bundesliga', 'ligue1']);

/** The Live tab's loader (2026-11-24: "there is no indication that it's loading, add a loading emblem ... and some text saying 'live plays are loading'"): the shared loader, filling the tab or small over a board already on screen. */
const liveLoaderHtml = (text = 'Live plays are loading', { small = false } = {}) => loaderHtml(text, { size: small ? 'line' : 'full' });

async function loadLive({ force = false, announce = false } = {}) {
  if (!el.liveBody || !CONFIG.WORKER_URL) return;
  if (liveState.loading && !force) return;
  liveState.loading = true;
  // Nothing read yet: the emblem fills the tab. A board already on screen keeps its place, with the emblem small over it when the tab was just opened.
  if (!liveState.data) { el.liveStatus.textContent = ''; el.liveBody.innerHTML = liveLoaderHtml(); }
  else if (announce) el.liveStatus.innerHTML = liveLoaderHtml('Live plays are loading', { small: true });
  try {
    // The custom parlay's board: the same read, with each game's legs at the one book chosen.
    const url = new URL('/live', CONFIG.WORKER_URL);
    if (liveBuilder.on && liveBuilder.book) url.searchParams.set('legs', liveBuilder.book);
    const seq = (liveState.seq = (liveState.seq ?? 0) + 1);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const body = await res.json();
    // A newer read went out while this one was on its way (the book was changed): that one draws the board.
    if (seq !== liveState.seq) return;
    liveState.data = body;
    el.liveStatus.textContent = '';
  } catch {
    el.liveStatus.textContent = "Couldn't load this right now. Try again in a moment.";
  }
  liveState.loading = false;
  renderLive();
  // While the tab is open the board re-reads itself every minute, in step with the runner.
  clearTimeout(liveState.timer);
  if (!el.liveView.hidden) liveState.timer = setTimeout(() => loadLive(), 60e3);
}

/** The tab glows while any watched game is in play; the board is re-read every two minutes to keep the glow honest. */
async function pollLiveGlow() {
  if (!CONFIG.WORKER_URL || !el.tabLive) return;
  try {
    const res = await fetch(new URL('/live', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    const d = await res.json();
    if (el.liveView.hidden) liveState.data = d;
    setLiveGlow((d.games ?? []).some((g) => g.tick?.state === 'in') || (d.tennis?.inPlay ?? 0) > 0);
  } catch { /* the glow stays as it was */ }
  setTimeout(pollLiveGlow, 120e3);
}
function setLiveGlow(on) { el.tabLive?.classList.toggle('is-glowing', on); el.liveDot?.classList.toggle('is-on', on); }
setTimeout(pollLiveGlow, 1500);

/** The DraftKings-style track: where the player is now, the number he needs, the green past it. */
function liveBar(current, point, posted = null) {
  const max = Math.max(point * 1.35, current * 1.1, 1);
  const cur = Math.min(100, (current / max) * 100); const line = Math.min(100, (point / max) * 100);
  const was = Number.isFinite(posted) && posted !== current ? Math.min(100, (posted / max) * 100) : null;
  return `<div class="live-bar ${current >= point ? 'is-cleared' : ''}" aria-label="${esc(String(current))} now, needs ${esc(String(point))}">
    <span class="live-bar-track"></span>
    <span class="live-bar-green" style="width:${cur.toFixed(1)}%"></span>
    ${was !== null ? `<span class="live-bar-posted" style="left:${Math.min(was, cur).toFixed(1)}%;width:${Math.abs(cur - was).toFixed(1)}%" title="Since the play was posted"></span>` : ''}
    <span class="live-bar-tick" style="left:${line.toFixed(1)}%"></span>
    <span class="live-bar-line" style="left:${line.toFixed(1)}%"><b>${esc(String(point))}</b></span>
    <span class="live-bar-now" style="left:clamp(20px, ${cur.toFixed(1)}%, calc(100% - 20px))">${esc(String(current))}</span>
  </div>`;
}

/** A leg's number when the play was posted against its number now: "8 → 10" in colour when it has moved, the one number when it has not. */
function liveLegMove(l) {
  const was = l.postedCurrent;
  if (!Number.isFinite(was) || was === l.current) return `${esc(String(l.current))} now${Number.isFinite(was) ? ' <small>(same as when posted)</small>' : ''}`;
  return `<span class="live-move ${l.current > was ? 'is-up' : 'is-down'}" title="His number when the play was posted, and now"><s>${esc(String(was))}</s> → <b>${esc(String(l.current))}</b></span> since posted`;
}
/**
 * A line's pace as three tiles, PrizePicks' own layout (2026-11-13): what
 * he has, what he should have by now to land on the number (the line
 * times the share of the game played), and the one over the other. Green
 * ahead of pace, amber within fifteen points of it, red behind.
 */
function livePaceTiles(current, point, elapsed, { cleared = false } = {}) {
  const pace = livePace(current, point, elapsed);
  if (!pace) return '';
  return `<div class="live-pace is-${cleared ? 'cleared' : pace.level}" role="group" aria-label="${esc(cleared ? `Cleared: ${current} against ${point}` : `${current} now, ${pace.target} is on pace, ${pace.pct}% of pace`)}">
    <span class="live-pace-tile"><b>${esc(String(current))}</b><small>Current</small></span>
    <span class="live-pace-tile"><b>${esc(String(pace.target))}</b><small>Target pace</small></span>
    <span class="live-pace-tile is-pct"><b>${cleared ? 'Cleared' : `${esc(String(pace.pct))}%`}</b><small>${cleared ? `${esc(String(pace.pct))}% pace` : 'Pace %'}</small></span>
  </div>`;
}
function liveLeg(l, { showBook = false, elapsed = null, add = true } = {}) {
  return `<div class="live-leg ${l.cleared ? 'is-cleared' : ''} ${Number.isFinite(l.postedCurrent) && l.postedCurrent !== l.current ? 'is-moved' : ''} ${l.foul ? 'has-foul' : ''}">
    <div class="live-leg-head"><strong>${esc(l.player)}</strong> <small>${esc(l.team ?? '')}</small>${l.onSlips > 1 ? `<span class="live-shared" title="This player rides on more than one slip">on ${esc(String(l.onSlips))} slips</span>` : ''}<span class="live-leg-line">${esc(String(l.point))}+ ${esc(l.label)}</span><span class="live-leg-price">${showBook ? `${bookBadge(l.bookId, l.book)} ` : ''}${esc(formatAmerican(l.price))}</span></div>
    ${liveBar(l.current, l.point, l.postedCurrent)}
    ${livePaceTiles(l.current, l.point, elapsed, { cleared: l.cleared })}
    <p class="live-leg-sub">${liveLegMove(l)}${l.cleared ? ' · Cleared' : ` · proj ${esc(String(l.pace))} · +${esc(String(Math.round(l.cushion * 100)))}%`}${Number.isFinite(l.postedPrice) && l.postedPrice !== l.price ? ` · <span class="live-move" title="The price when the play was posted, and now">${esc(formatAmerican(l.postedPrice))} → <b>${esc(formatAmerican(l.price))}</b></span>` : ''}${add && l.link ? ` · <a href="${escUrl(l.link)}" target="_blank" rel="noopener">add ↗</a>` : ''}</p>
    ${l.foul ? `<p class="live-foul is-${esc(l.foul.level)}">${esc(l.foul.text)}. His minutes are at risk, so this play is replaced on the next build.</p>` : ''}
  </div>`;
}

const statCell = (v) => (v == null ? '<td class="is-empty">–</td>' : `<td>${esc(String(v))}</td>`);
function livePlayersTable(g) {
  const rows = (g.players ?? []).slice(0, liveState.open[`players:${g.espnEventId}`] ? 40 : 10);
  if (!rows.length) return '';
  const nfl = g.league === 'nfl'; const nhl = g.league === 'nhl'; const soccer = LIVE_SOCCER.has(g.league);
  return `<table class="live-table"><thead><tr><th>Player</th>${nfl ? '<th>Pass</th><th>Rush</th><th>Rec</th><th>Rec Yds</th>' : nhl ? '<th>SOG</th><th>G</th><th>A</th><th>Saves</th>' : soccer ? '<th>Shots</th><th>SOT</th><th>G</th><th>A</th>' : '<th>Pts</th><th>Reb</th><th>Ast</th><th title="Personal fouls">PF</th>'}</tr></thead><tbody>
    ${rows.map((p) => `<tr><td><strong>${esc(p.name)}</strong> <small>${esc(p.team ?? '')}</small></td>${soccer ? `${statCell(p.totalShots)}${statCell(p.shotsOnTarget)}${statCell(p.totalGoals)}${statCell(p.goalAssists)}` : nhl ? `${statCell(p.shotsTotal)}${statCell(p.goals)}${statCell(p.assists)}${statCell(p.saves)}` : nfl
      ? `${statCell(p.passingYards != null ? `${p.passingYards}${p.passing ? ` <small>${esc(p.passing)}</small>` : ''}` : null).replace(/&lt;small&gt;|&lt;\/small&gt;/g, (m) => m === '&lt;small&gt;' ? '<small>' : '</small>')}${statCell(p.rushingYards != null ? `${p.rushingYards}${p.carries != null ? ` <small>${p.carries} car</small>` : ''}` : null).replace(/&lt;small&gt;|&lt;\/small&gt;/g, (m) => m === '&lt;small&gt;' ? '<small>' : '</small>')}${statCell(p.receptions != null ? `${p.receptions}${p.targets != null ? ` <small>of ${p.targets}</small>` : ''}` : null).replace(/&lt;small&gt;|&lt;\/small&gt;/g, (m) => m === '&lt;small&gt;' ? '<small>' : '</small>')}${statCell(p.receivingYards)}`
      : `${statCell(p.points)}${statCell(p.rebounds)}${statCell(p.assists)}${p.fouls == null ? '<td class="is-empty">–</td>' : `<td class="${p.foul ? `live-pf is-${esc(p.foul.level)}` : ''}" title="${esc(p.foul?.text ?? '')}">${esc(String(p.fouls))}</td>`}`}</tr>`).join('')}
  </tbody></table>${(g.players ?? []).length > 10 ? `<button type="button" class="parlay-btn live-more" data-live-more="players:${esc(g.espnEventId)}">${liveState.open[`players:${g.espnEventId}`] ? 'Fewer players' : `All ${g.players.length} players`}</button>` : ''}`;
}

/** The game lines with an edge (hockey): the model's chance against the book's, at the user's books when chosen. */
function liveGameReads(g) {
  const reads = (g.game ?? []).map((r) => {
    const mine = liveState.books.size && !liveState.showAll;
    const lines = mine ? r.lines.filter((l) => liveState.books.has(l.bookId)) : r.lines;
    return { ...r, line: lines[0] ?? null, mine, elsewhere: mine ? r.lines.length - lines.length : 0 };
  });
  const shown = reads.filter((r) => r.line);
  const hidden = reads.length - shown.length;
  if (!reads.length) return '';
  return `<p class="live-sub">Game lines with an edge <small>the model's chance to the whistle against the book's price; only where the model is ahead</small></p>
    <div class="live-watch-list">${shown.map((r) => `<div class="live-watch live-read">
      <div class="live-watch-head"><strong>${esc(r.selection)}</strong><span class="live-watch-stat">${esc(r.label)}</span></div>
      <div class="live-watch-nums"><span><small>ours</small><b>${esc(String(Math.round(r.model * 100)))}%</b></span><span class="live-arrow">vs</span><span><small>the price</small><b>${esc(String(Math.round(r.line.implied * 100)))}%</b></span><span class="live-watch-line">${bookBadge(r.line.bookId, r.line.book)} ${esc(formatAmerican(r.line.price))}<small class="live-edge">+${esc(String(Math.round(r.line.edge * 100)))}</small>${r.line.link ? ` <a href="${escUrl(r.line.link)}" target="_blank" rel="noopener">add ↗</a>` : ''}</span></div>
      <p class="row-sub">${esc(r.why)}${r.elsewhere ? ` · ${r.elsewhere} more book${r.elsewhere === 1 ? '' : 's'}` : ''}</p>
    </div>`).join('')}</div>
    ${hidden ? `<p class="row-sub">${hidden} more at books you have not chosen. <button type="button" class="link-button" data-live-showall="1">Show all books</button></p>` : ''}`;
}


/**
 * One bet on the Live tab (docs/live-slips.js): the slips on the same players at every book that prices them, as one
 * card with one button. "Add to sportsbook" opens a bubble of the books that have the bet, each with its own price;
 * a tap on one puts the slip on that book. A book that takes legs one at a time lists them there.
 */
/**
 * Every book under the best price, and a card that folds (2026-11-29, the owner: "Show the best line but ensure you check and highlight
 * all other sportsbooks we offer, to include Hard Rock, PrizePicks etc. ... once a user clicks on the discord link, it should bring them
 * straight to the app's live card and show all books available. In a condensed card format stacked on each other with their respective
 * odds", and "ensure these live play cards are collapsible and expandable with one click").
 *
 * The card no longer hides its books behind a button. Under the legs the best price is one block with its own button, and every other
 * book that has the play is a row beneath it with its price: a tap on a row is the slip at that book. A book whose number for a leg is
 * not the play's says which; one that takes legs one at a time lists them; the books that do not have the play are named at the foot, so
 * it is plain they were looked at. The books are the worker's (worker/src/live-board.js slipBooks: every book the Live tab lists, from the
 * read on screen); a board from before that has only the books that built a slip.
 *
 * The card's head is a button: one click folds the card to that line, one opens it. A game's best play starts open and the rest folded;
 * a play arrived at from a link starts open.
 */
function liveVersions(group) {
  const s = group.lead;
  if (Array.isArray(s.books) && s.books.length) return s.books;
  return group.slips.map((x) => ({ bookId: x.bookId, book: x.book, american: x.american, decimal: x.decimal, pickem: false, multiple: null, differs: Boolean(x.differs), legs: x.legs.map((l) => ({ ...l, differs: Boolean(x.differs) && s.legs.find((m) => m.player === l.player && m.stat === l.stat)?.point !== l.point })) }));
}
const liveLastName = (name) => String(name ?? '').trim().split(/\s+/).at(-1) ?? '';
const liveVersionPrice = (v) => (v.pickem ? `${v.multiple}x` : formatAmerican(v.american));
/** How a book's slip is reached: {all} one link for the whole slip, else {legs} its legs one at a time, else {home} the book itself. */
function liveVersionLinks(v) {
  const all = v.legs.length === 1 ? (v.legs[0].link ?? null) : combinedSlipLink(v.bookId, v.legs.map((l) => l.link));
  if (all) return { all };
  const legs = v.legs.filter((l) => l.link);
  return legs.length ? { legs } : { home: SPORTSBOOKS[v.bookId]?.url ?? null };
}
/** A book's row under the best price: its badge and name, what is different about it, its price, and the way to its slip. */
function liveBookRow(v) {
  const mine = liveState.books.size && liveState.books.has(v.bookId);
  const to = liveVersionLinks(v);
  const odd = v.legs.filter((l) => l.differs);
  const notes = [
    odd.length ? `<span class="live-book-diff">${esc(odd.map((l) => `${liveLastName(l.player)} is ${l.point}+ here`).join(', '))}</span>` : v.pickem ? `Pick'em · ${v.legs.length}-pick lineup, all More` : 'Same lines',
    ...(to.legs ? ['one leg at a time'] : !to.all ? ['add the legs by hand'] : []),
  ].join(' · ');
  const inner = `${bookBadge(v.bookId, v.book, 'book-badge is-large')}<span class="live-book-name"><strong>${esc(v.book)}${mine ? ' <span class="live-mine">your book</span>' : ''}</strong><small>${notes}</small></span><b class="live-book-price">${esc(liveVersionPrice(v))}</b>`;
  if (to.all) return `<a class="live-book" href="${escUrl(to.all)}" target="_blank" rel="noopener" data-live-add-go title="Add ${v.legs.length === 1 ? 'the leg' : `all ${v.legs.length} legs`} to your ${esc(v.book)} slip">${inner}<span class="live-book-go" aria-hidden="true">›</span></a>`;
  if (to.legs) return `<div class="live-book is-legs">${inner}<span class="live-book-legs">${to.legs.map((l) => `<a href="${escUrl(l.link)}" target="_blank" rel="noopener" data-live-add-go>${esc(liveLastName(l.player))} ${esc(String(l.point))}+ ↗</a>`).join('')}</span></div>`;
  return to.home ? `<a class="live-book" href="${escUrl(to.home)}" target="_blank" rel="noopener" data-live-add-go title="Open ${esc(v.book)} and add the legs by hand">${inner}<span class="live-book-go" aria-hidden="true">›</span></a>` : `<div class="live-book">${inner}</div>`;
}
/** The best price's block: the book, the price, and one button for the slip. */
function liveBestBlock(v, n) {
  const mine = liveState.books.size && liveState.books.has(v.bookId);
  const to = liveVersionLinks(v);
  const word = n === 1 ? 'the leg' : n === 2 ? 'both legs' : `all ${n} legs`;
  const go = to.all ? `<a class="live-best-go" href="${escUrl(to.all)}" target="_blank" rel="noopener" data-live-add-go>Add ${word} at ${esc(v.book)} ↗</a>`
    : to.legs ? `<p class="row-sub">${esc(v.book)} takes legs one at a time:</p><span class="live-book-legs">${to.legs.map((l) => `<a href="${escUrl(l.link)}" target="_blank" rel="noopener" data-live-add-go>${esc(liveLastName(l.player))} ${esc(String(l.point))}+ ↗</a>`).join('')}</span>`
      : to.home ? `<a class="live-best-go" href="${escUrl(to.home)}" target="_blank" rel="noopener" data-live-add-go>Open ${esc(v.book)} ↗</a>` : '';
  return `<div class="live-best"><div class="live-best-top">${bookBadge(v.bookId, v.book, 'book-badge is-large')}<span class="live-book-name"><strong>${esc(v.book)}</strong>${v.legs.some((l) => l.differs) ? `<small class="live-book-diff">Nearest line: ${esc(v.legs.filter((l) => l.differs).map((l) => `${liveLastName(l.player)} is ${l.point}+ here`).join(', '))}${mine ? ' · your book' : ''}</small>` : `<small class="live-best-tag">Best price${mine ? ' · your book' : ''}</small>`}</span><b class="live-best-price">${esc(liveVersionPrice(v))}</b></div>${go}</div>`;
}
function liveSlip(group, i, elapsed = null, gameId = '', onBets = null) {
  const s = group.lead;
  // The worker looked and no book has the play up right now (a line pulled between reads): said plainly, with no slip offered.
  const noneUp = Array.isArray(s.books) && !s.books.length && Array.isArray(s.notUp) && s.notUp.length > 0;
  const versions = noneUp ? [] : liveVersions(group);
  const best = versions[0] ?? null;
  const rest = versions.slice(1);
  const many = versions.length > 1;
  const done = s.legs.filter((l) => l.cleared).length;
  const shared = (s.shared ?? []).length;
  const newest = Math.max(0, ...group.slips.map((x) => Number(x.postedAt) || 0));
  const key = `play:${gameId}:${group.key}`;
  const open = liveState.open[key] ?? i === 0;
  const notUp = !noneUp && Array.isArray(s.notUp) ? s.notUp : [];
  const price = best ? liveVersionPrice(best) : formatAmerican(s.american);
  const head = `<button type="button" class="pick-bet-head live-play-head" data-live-play="${esc(key)}" aria-expanded="${open}" title="Show or hide this play">
      <span class="pick-bet-type">${s.cross ? 'Multi-game parlay' : i === 0 ? 'Best slip' : s.diversified ? 'Slip · different players' : 'Slip'} · ${s.legs.length} legs</span>${s.cross && Number(s.units) ? `<span class="live-units" title="The stake: what wins about a unit at this price">${esc(String(s.units))}u</span>` : ''}<span class="live-play-who">${esc(s.legs.map((l) => liveLastName(l.player)).join(' + '))}</span>
      <span class="pick-bet-book">${many ? `<span class="live-add-count">${versions.length} books</span>` : best ? `${bookBadge(best.bookId, best.book)}${esc(best.book)}` : noneUp ? 'not up now' : ''}</span><span class="pick-bet-price" title="${best ? `The best price, at ${esc(best.book)}` : ''}">${many ? '<small>best</small> ' : ''}${esc(price)}</span>${postedTag(newest || s.postedAt)}${Number.isFinite(s.postedAmerican) && s.postedAmerican !== s.american ? `<span class="live-move" title="The slip's price when it was posted, and now">${esc(formatAmerican(s.postedAmerican))} → <b>${esc(formatAmerican(s.american))}</b></span>` : ''}${done ? `<span class="pick-result is-win">${done} of ${s.legs.length} cleared</span>` : ''}${shared && shared < s.legs.length ? `<span class="live-shared" title="${esc(s.shared.join(', '))}">${shared} shared with another slip</span>` : ''}<span class="live-play-caret" aria-hidden="true"></span>
    </button>`;
  const books = best ? `<div class="live-books-stack" role="group" aria-label="Sportsbooks with this play">
      ${liveBestBlock(best, s.legs.length)}
      ${rest.length ? `<p class="live-books-also"><strong>Also up at ${rest.length} more book${rest.length === 1 ? '' : 's'}</strong><small>Tap one to add the slip</small></p>${rest.map(liveBookRow).join('')}` : ''}
      ${notUp.length ? `<p class="live-books-not"><strong>Not up right now</strong> ${esc(notUp.map((n) => `${n.book}${n.why === 'stale' ? ' (its price is not current)' : n.has ? ` (no ${n.missing.map(liveLastName).join(', ')} line)` : ''}`).join(' · '))}</p>` : ''}
      <p class="row-sub live-books-note">Prices are from the last read of the odds. Live prices move: look at the slip before you place it.</p>
    </div>` : noneUp ? '<div class="live-books-stack"><p class="live-books-not"><strong>Not up at any sportsbook right now</strong> The lines for this play are down. Prices are read again every couple of minutes.</p></div>' : '';
  return `<div class="live-play ${i === 0 ? 'is-best' : ''} ${open ? '' : 'is-collapsed'}">
    ${head}
    <div class="live-play-body">
    <div class="live-legs">${s.legs.map((l) => liveLeg({ ...l, ...(s.cross ? { team: [l.team, l.clock].filter(Boolean).join(' · ') } : {}), bookId: s.bookId, book: s.book, onSlips: onBets?.get(l.player) ?? 1 }, { elapsed: l.elapsed ?? elapsed, add: false, showBook: false })).join('')}</div>
    ${s.cross ? `<p class="row-sub live-cross-why">${esc(s.legs.map((l) => `${liveLastName(l.player)} needs ${Math.max(0, Math.ceil(l.point - l.current))} more${l.hist ? ` and passed ${l.point} in ${l.hist.hits} of his last ${l.hist.games}` : ''}`).join(' · '))}</p>` : ''}
    ${books}
    </div>
  </div>`;
}

/**
 * The multi-game parlays (worker/src/live-cross.js; 2026-11-29, the owner: "You may use players from different games ... put together a
 * safer parlay and unit size accordingly ... These parlays should be posted too"): one player from each of two or three games in play,
 * each close to a number he usually reaches, on one ticket at one book. They sit above the games, each the same folding card as a
 * game's play, with its stake, each leg's own game clock, and every book's price for the ticket.
 */
function liveCrossHtml(d) {
  const list = (d?.cross ?? []).filter((p) => liveState.leagues.has(p.league) && Array.isArray(p.legs) && p.legs.length);
  if (!list.length) return '';
  return `<section class="live-cross" aria-label="Multi-game parlays"><p class="live-sub">Multi-game parlays <small>one player from each of several games, each close to a number he usually reaches</small></p>${list.map((p, i) => liveSlip({ key: slipKey(p), lead: p, slips: [p] }, i, null, 'cross')).join('')}</section>`;
}

/**
 * The swing alerts (worker/src/live-swing.js; 2026-12-10): an NBA favourite behind after one quarter whose live spread is
 * eight points or more better than it closed. Each is one row: the team and number with the book that has it, what it
 * closed at and what it trailed by, every book's price as a link, and how it finished. Tracked, not staked, with its record.
 */
function liveSwingHtml(d) {
  const s = d?.swing;
  if (!s || !liveState.leagues.has('nba')) return '';
  const list = s.today ?? [];
  const rec = s.record ?? {};
  if (!list.length && !(rec.wins || rec.losses)) return '';
  const signed = (n) => (n > 0 ? `+${n}` : n === 0 ? 'PK' : String(n));
  const record = rec.wins || rec.losses ? ` · ${rec.wins}-${rec.losses}${rec.pushes ? `-${rec.pushes}` : ''} so far, ${rec.flat >= 0 ? '+' : ''}${Number(rec.flat).toFixed(2)} units at one unit each` : '';
  const row = (p) => {
    const done = p.result ? `<span class="pick-result is-${esc(p.result)}">${p.result === 'win' ? 'Covered' : p.result === 'loss' ? 'Missed' : 'Push'}${p.final ? ` · ${esc(`${p.fav} ${p.final[p.fav]}, ${p.dog} ${p.final[p.dog]}`)}` : ''}</span>` : `<span class="pick-result is-live">${postedTag(p.at)}</span>`;
    const chip = (b, main) => { const inner = `<span class="pick-book-name">${bookBadge(b.bookId, b.book)}<span>${esc(b.book)}</span></span><span class="pick-book-price"><b>${esc(signed(b.point))}</b><small>${esc(formatAmerican(b.american))}</small>${b.link ? '<span class="pick-book-go" aria-hidden="true">↗</span>' : ''}</span>`; return b.link ? `<a class="pick-book ${main ? 'is-main' : ''}" href="${escUrl(b.link)}" target="_blank" rel="noopener" title="${esc(`Open ${b.book} at this number`)}">${inner}</a>` : `<span class="pick-book ${main ? 'is-main' : ''}">${inner}</span>`; };
    return `<article class="trend-card live-swing-card" aria-label="${esc(`Swing alert: ${p.favName ?? p.fav} ${signed(p.point)}`)}">
      <div class="live-swing-head"><span class="pick-face-tag">Swing alert</span><span class="pick-face-tier">Tracked · no units</span>${done}</div>
      <p class="live-swing-line"><strong>${esc(p.favName ?? p.fav)} ${esc(signed(p.point))}</strong> <span>${esc(formatAmerican(p.american))} at ${esc(p.book)}</span></p>
      <p class="row-sub">${esc(p.game ?? '')} · closed ${esc(p.fav)} ${esc(signed(p.close))} · down ${esc(String(p.deficit))} after the 1st (${esc(`${p.fav} ${p.score?.[p.fav] ?? '?'}, ${p.dog} ${p.score?.[p.dog] ?? '?'}`)}) · ${esc(String(Math.round((p.point - p.close) * 10) / 10))} points better than the close</p>
      ${p.result ? '' : `<div class="pick-books live-swing-books" role="group" aria-label="Take it at a sportsbook">${(p.books ?? []).map((b, i) => chip(b, i === 0)).join('')}</div>`}
    </article>`;
  };
  return `<section class="live-cross live-swing" aria-label="Swing alerts"><p class="live-sub">Swing alerts <small>an NBA favourite behind after the first quarter, its live spread ${esc(String(s.rule?.move ?? 8))} points or more better than it closed · tracked, no units${esc(record)}</small></p>${list.length ? list.map(row).join('') : '<p class="row-sub">None today yet. An alert goes up at the end of a first quarter when a book has the number.</p>'}</section>`;
}

/** The card's count of what can be played right now, with how long ago the newest was posted. */
function livePlaysBadge(g, slips) {
  if (g.tick?.state !== 'in') return '';
  const n = slips.length + (g.game ?? []).length;
  if (!n) return '';
  const newest = Math.max(0, ...slips.flatMap((s) => (s.slips ?? [s]).map((x) => Number(x.postedAt) || 0)));
  // How old the prices under it are: a play stands on the last read of the odds, and that is what a bettor needs to know before tapping.
  const checked = g.probe?.at ? ` · prices checked ${ago(g.probe.at)}` : '';
  return `<span class="live-plays-badge" title="Live plays on this game at your books. Prices are read again every couple of minutes while a game is in play.">${n} live play${n === 1 ? '' : 's'} available${newest ? ` · ${postedTag(newest, 'newest')}` : ''}${esc(checked)}</span>`;
}
function renderLiveGame(g) {
  const t = g.tick;
  const live = t?.state === 'in';
  const nhl = g.league === 'nhl'; const soccer = LIVE_SOCCER.has(g.league);
  const state = !t ? 'No read yet' : t.state === 'pre' ? `${liveStartWord(g.league)} ${esc(liveKickFmt.format(new Date(g.date)))}` : t.state === 'post' ? (soccer ? 'Full time' : 'Final') : g.intermission ? `${g.intermission === 1 ? '1st' : '2nd'} intermission` : g.halftime ? (soccer ? 'Half-time' : 'Halftime') : soccer ? esc(t.clock || t.detail || 'In play') : `${nhl ? (Number(t.period) > 3 ? 'OT' : `P${esc(String(t.period ?? ''))}`) : `Q${esc(String(t.period ?? ''))}`} ${esc(t.clock ?? '')}`;
  const score = t?.score ? Object.entries(t.score).map(([k, v]) => `${esc(k)} ${esc(String(v))}`).join(' · ') : '';
  const books = g.probe?.books?.filter((b) => b.markets.length) ?? [];
  const script = g.script?.leader ? `<span class="live-tag">${esc(g.script.leader)} up ${esc(String(g.script.margin))}: ${nhl || soccer ? 'the side behind shoots more' : 'run game favoured, passing faded'}</span>` : '';
  const weather = g.weather ? `<span class="live-tag ${g.weather.rough ? 'is-rough' : ''}">${esc(g.weather.rough ? 'Rough weather: passing faded' : g.weather.roof === 'retractable' ? 'Roof can close' : 'Weather fine')}${g.weather.windSpeed ? ` · wind ${esc(String(g.weather.windSpeed))}` : ''}${g.weather.precipChance != null ? ` · rain ${esc(String(g.weather.precipChance))}%` : ''}</span>` : '';
  // One card a bet: the same players at several books are one slip with a book to pick (docs/live-slips.js).
  const mineSlips = liveSlipsFor(g);
  const slips = groupLiveSlips(mineSlips);
  const hidden = groupLiveSlips(g.slips?.list ?? []).length - slips.length;
  // "On 2 slips" counts bets now, not the same bet at two books.
  const onBets = new Map(); for (const grp of slips) for (const l of grp.lead.legs) onBets.set(l.player, (onBets.get(l.player) ?? 0) + 1);
  const open = liveOpen(g);
  const stars = g.play?.playable ? `<span class="live-conf" title="Confidence: the best slip's cushion against the best game line's edge">${'★'.repeat(g.play.stars)}${'☆'.repeat(5 - g.play.stars)}</span>` : '';
  return `<article class="trend-card live-game ${live ? 'is-live' : ''} ${g.play?.playable ? 'is-playable' : ''} ${open ? 'is-open' : 'is-closed'}">
    <button type="button" class="live-head" data-live-toggle="${esc(g.espnEventId)}" aria-expanded="${open}">
      <div class="live-head-main"><strong>${esc(g.name)}</strong><small>${esc(league(g.league))} · ${esc(liveSummary(g))}</small></div>
      <span class="live-state ${live ? 'is-on' : ''}">${live ? '<i class="live-dot"></i>' : ''}${state}</span>
      <span class="live-score">${score}</span>
      ${g.blowout?.blowout ? '<span class="live-flag" title="The lead is past the time left: no live bets on this game">Blowout risk</span>' : ''}${livePlaysBadge(g, slips)}${stars}
      <span class="live-caret" aria-hidden="true">${open ? '▴' : '▾'}</span>
    </button>
    ${open ? `<div class="live-body">
    <div class="live-reads">
      <span class="live-read ${t && Date.now() - t.at < 3 * 60e3 ? 'is-fresh' : ''}">Box score ${t ? `${esc(ago(t.at))}` : 'not read yet'}</span>
      <span class="live-read ${g.probe && Date.now() - g.probe.at < 3 * 60e3 ? 'is-fresh' : ''}">Odds ${g.probe ? `${esc(ago(g.probe.at))} · ${books.length} book${books.length === 1 ? '' : 's'} posting` : 'not read yet'}</span>
      ${g.blowout?.blowout ? `<span class="live-tag is-blowout">${esc(g.blowout.leader)} up ${esc(String(g.blowout.margin))} with ${esc(String(g.blowout.minutesLeft))} min left: no live bets, the starters may sit</span>` : ''}${script}${weather}
    </div>
    ${slips.length ? `<p class="live-sub">Slips <small>built ${esc(liveBuiltWhen(g.slips))}${g.slips.builtAt ? `, ${esc(liveTimeFmt.format(new Date(g.slips.builtAt)))}` : ''}</small></p>${slips.map((x, i) => liveSlip(x, i, g.elapsed, g.espnEventId, onBets)).join('')}${hidden ? `<p class="row-sub">${hidden} more at books you have not chosen. <button type="button" class="link-button" data-live-showall="1">Show all books</button></p>` : ''}<p class="row-sub">A slip stays as posted while it stands, and is replaced when a leg stops clearing or a player gets into foul trouble. Pace % is what the player has over what it takes by now to land on the number. Shown, not tracked.</p>`
      : hidden ? `<p class="row-sub">No slip at your books right now: nothing there clears the pace with margin at a usable price. ${hidden} at other books. <button type="button" class="link-button" data-live-showall="1">Show all books</button></p>`
      : live ? `<p class="row-sub">${esc(liveNoSlipWhy(g))}</p>` : ''}
    ${liveGameReads(g)}
    ${g.players?.length ? `<details class="live-books-wrap live-box-wrap" data-live-details="box:${esc(g.espnEventId)}" ${liveState.open[`box:${g.espnEventId}`] ? 'open' : ''}><summary>Box score <small>as of ${t ? esc(liveTimeFmt.format(new Date(t.at))) : ''}</small></summary>${livePlayersTable(g)}</details>` : ''}
    ${books.length ? `<details class="live-books-wrap" data-live-details="books:${esc(g.espnEventId)}" ${liveState.open[`books:${g.espnEventId}`] ? 'open' : ''}><summary>Books posting player props now</summary><div class="live-books">${books.map((b) => `<span class="live-book">${bookBadge(b.bookId, b.key)}${esc(SPORTSBOOKS[b.bookId]?.name ?? b.key)} <small>${b.markets.map((m) => `${esc(m.key.replace('player_', '').replace('_alternate', ' alt').replace(/_/g, ' '))} ${esc(String(m.players))}p`).join(' · ')}</small></span>`).join('')}</div></details>` : ''}
    </div>` : ''}
  </article>`;
}

/** When the slips were last built: the game clock at the build ("Q2 7:12", "at the half"). */
function liveBuiltWhen(slips) {
  if (!slips) return '';
  if (/half/i.test(String(slips.detail ?? ''))) return 'at the half';
  return slips.period ? `Q${slips.period} ${slips.clock ?? ''}`.trim() : 'in play';
}
/** Why a game in play has no slip yet. */
function liveNoSlipWhy(g) {
  if (g.blowout?.blowout) return `No live slips: ${g.blowout.leader} is up ${g.blowout.margin} with ${g.blowout.minutesLeft} minutes left, so the starters may sit and the pace no longer holds. Slips come back if the game tightens.`;
  if (g.elapsed < 0.03) return 'Slips build from the first minutes in play, one at every book that prices one, and rebuild as the game moves.';
  if (g.elapsed > 0.9) return 'Too late in the game for a new slip: the books pull their ladders from here.';
  // An NFL slip is two yardage legs at a sportsbook priced better than the others (worker/src/live-board.js, 2026-11-26), so most minutes have none.
  if (g.league === 'nfl') return 'No NFL slip right now. One is posted only when two yardage legs at one sportsbook are each priced better than the other sportsbooks have them, so most of a game has none; checked again every few minutes.';
  return 'Nothing on the board clears the pace with margin at a usable price right now; checked again every few minutes.';
}

/** A play's standing on a live tennis card: the word and the colour. */
const TENNIS_STANDING = { won: ['Won', 'is-win'], lost: ['Lost', 'is-loss'], push: ['Push', ''], void: ['Void', ''], on: ['On track', 'is-live'], off: ['Behind', 'is-loss'], wait: ['Waiting', ''] };
const tennisStanding = (st) => { const [word, cls] = TENNIS_STANDING[st?.state] ?? ['Pending', '']; return `<span class="pick-result ${cls}" title="${esc(st?.text ?? '')}">${word}</span>`; };
const liveSetScore = (m) => (m.sets?.length ? m.sets.map(([a, b]) => `${a}-${b}`).join(' ') : '');
/** A live tennis play (worker/src/tennis-live-plays.js): the moneyline with its book's price and link, or a set with the price to take it at or better; the stake by confidence; where it stands. */
function renderTennisLivePlay(p, { withMatch = false } = {}) {
  // A lean is shown and graded, never counted: its result carries no units.
  const badge = p.status === 'graded' ? `<span class="pick-result ${p.result === 'win' ? 'is-win' : 'is-loss'}" title="${esc(p.actual ?? '')}">${p.result === 'win' ? 'Won' : 'Lost'}${!p.lean && Number.isFinite(p.profit) ? ` ${esc(signedUnits(p.profit))}u` : ''}</span>` : p.status === 'void' ? `<span class="pick-result" title="${esc(p.actual ?? '')}">Void</span>` : '<span class="pick-result is-live">Live</span>';
  const price = Number.isFinite(p.american) ? pricePill(p.bookId, p.book, p.american, p.link) : `<span class="trend-price live-tennis-fair" title="No book in the feed prices this in play: this is the price to take it at or better">${esc(formatAmerican(p.playable))} or better</span>`;
  const stake = p.lean ? '<span class="pick-board-units is-lean" title="A lean: the best call on the match when nothing clears the bar for a tracked play. Graded, not counted in the record.">Lean</span>' : `<span class="pick-board-units" title="${p.market === 'live_set_total' ? 'One unit while this play has no record of its own' : 'Stake sized by confidence'}">${esc(unitsLabel(p.units))}</span>`;
  return `<div class="live-tennis-play is-liveplay ${p.lean ? 'is-lean' : ''}"><span><strong>${esc(p.selection)}</strong> <small>${esc(pct(p.prob))} · ${postedTag(p.postedAt)} at ${esc(p.score ?? '')}${p.nowScore && p.nowScore !== p.score ? ` <span class="live-move is-up" title="The score when it was posted, and now">→ <b>${esc(p.nowScore)}</b></span>` : ''}${withMatch ? ` · ${esc(p.a)} vs ${esc(p.b)}` : ''}</small></span>${stake}${price}${badge}</div>`;
}
/** The sportsbooks a tennis bet is looked for at when the feed has no live price on it, in the order shown (the reader's own books go first). */
const TENNIS_FIND_BOOKS = ['fanduel', 'draftkings', 'betmgm', 'caesars', 'hardrock', 'fanatics', 'bet365', 'betrivers', 'espnbet'];
const TENNIS_BOOKS_SHOWN = 3;
/**
 * Every book on a live tennis call (2026-11-30, the owner, of a lean that named only a price to take: "can we have the links for
 * all books available listed on these tennis lives leans?"), stacked under the call the way a live NBA or NFL play has them:
 *   - the books with a price on it, the best first, each a link to its slip (or to the book where the feed sent no slip link);
 *     a price shorter than the one the call needs says so. Three are shown, the rest open on a tap.
 *   - with no price in the feed (a small tournament, a set no book quotes): a link to each sportsbook, the reader's own first,
 *     to look the bet up there, beside the price to take it at.
 * `quotes` is [{bookId, book, american, link}], `live` whether they are the prices now or the ones when the call posted.
 */
function tennisLiveBooks(p, quotes, { key, live = true } = {}) {
  const mine = myBooks() ?? [];
  const need = Number.isFinite(p.playable) ? p.playable : null;
  const hrefOf = (bookId, link) => (link && !/[{}]/.test(link) ? link : SPORTSBOOKS[bookIdFor(bookId) ?? bookId]?.url ?? null);
  const list = [...(quotes ?? [])].filter((q) => q && Number.isFinite(q.american)).sort((x, y) => y.american - x.american);
  if (!list.length) {
    const ids = [...mine.filter((b) => TENNIS_FIND_BOOKS.includes(b)), ...TENNIS_FIND_BOOKS.filter((b) => !mine.includes(b))];
    const chip = (id) => `<a class="tennis-book is-find${mine.includes(id) ? ' is-mine' : ''}" href="${escUrl(SPORTSBOOKS[id].url)}" target="_blank" rel="noopener" title="Open ${esc(SPORTSBOOKS[id].name)} and look for this match${mine.includes(id) ? ': one of your books' : ''}" data-price-link>${bookBadge(id, SPORTSBOOKS[id].name)}<span class="tennis-book-name">${esc(SPORTSBOOKS[id].name)}</span><span aria-hidden="true">↗</span></a>`;
    return `<div class="live-tennis-books is-find"><span class="tennis-ways-h">No live price in our feed <small>find it at a book${need != null ? ` and take it at ${esc(formatAmerican(need))} or better` : ''}</small></span><div class="tennis-books-row">${ids.map(chip).join('')}</div></div>`;
  }
  const open = Boolean(liveState.open[key]);
  const row = (q, i) => {
    const id = bookIdFor(q.bookId) ?? q.bookId; const name = SPORTSBOOKS[id]?.name ?? q.book ?? q.bookId ?? '';
    const slip = q.link && !/[{}]/.test(q.link);
    const href = hrefOf(q.bookId, q.link);
    const short = need != null && q.american < need;
    const note = short ? `<span class="live-book-diff">Shorter than ${esc(formatAmerican(need))}: wait for a better price</span>` : i === 0 && list.length > 1 ? '<span class="live-best-tag">Best price</span>' : slip ? 'Opens on your slip' : 'Open the book and add it';
    const inner = `${bookBadge(q.bookId, q.book, 'book-badge is-large')}<span class="live-book-name"><strong>${esc(name)}${mine.includes(id) ? ' <span class="live-mine">your book</span>' : ''}</strong><small>${note}</small></span><b class="live-book-price">${esc(formatAmerican(q.american))}</b>`;
    return href ? `<a class="live-book${i === 0 && !short ? ' is-best' : ''}" href="${escUrl(href)}" target="_blank" rel="noopener" data-price-link title="${slip ? `Add it to your ${esc(name)} slip` : `Open ${esc(name)}`}">${inner}<span class="live-book-go" aria-hidden="true">›</span></a>` : `<div class="live-book">${inner}</div>`;
  };
  const shown = open ? list : list.slice(0, TENNIS_BOOKS_SHOWN);
  const more = list.length > TENNIS_BOOKS_SHOWN ? `<button type="button" class="parlay-btn sc-why" data-tennis-live-books="${esc(key)}" aria-expanded="${open}">${open ? 'Fewer books' : `All ${list.length} books`}</button>` : '';
  return `<div class="live-tennis-books"><span class="tennis-ways-h">${live ? 'Live price at every book' : 'Price at every book when it posted'} <small>${list.length === 1 ? 'one book prices this' : `${list.length} books, best first`}</small></span>${shown.map(row).join('')}${more}</div>`;
}
/** The books' prices for a call on a match in play: the live moneyline for a match bet (and for a deciding set, which is the match), else what the call was posted with. */
function tennisLiveCallBooks(p, r) {
  const need = r.bestOf === 5 ? 3 : 2;
  const deciding = p.market === 'live_set' && r.state?.setsA === need - 1 && r.state?.setsB === need - 1;
  const now = p.market === 'live_ml' || deciding ? r.books?.[p.side] ?? [] : [];
  // The games in a set are never read from a book: the call is the price to take, with the books to look it up at.
  const quotes = now.length ? now : p.market === 'live_set_total' ? [] : p.quotes ?? [];
  return tennisLiveBooks(p, quotes, { key: `tlb:${p.id}`, live: now.length > 0 });
}
/**
 * A match's one line (2026-11-24: "Lots of words but not 'Take Luna to win a set +160' ... Use less words and allow the user to tap on
 * more info"): the open play or lean as "Take ...", with its price; else the worker's watch or pass, a few words. Everything else is under More.
 */
function renderTennisLiveCall(r) {
  const nowScore = (r.sets ?? []).map(([x, y]) => `${x}-${y}`).join(' ');
  const open = (r.plays ?? []).filter((p) => p.status === 'pending').sort((x, y) => (x.lean ? 1 : 0) - (y.lean ? 1 : 0));
  if (open.length) return open.map((p) => {
    const price = Number.isFinite(p.american) ? `${pricePill(p.bookId, p.book, p.american, p.link)}${Number.isFinite(p.playable) && p.playable < p.american ? `<small class="live-call-floor">good to ${esc(formatAmerican(p.playable))}</small>` : ''}` : `<span class="trend-price live-tennis-fair" title="No book in the feed prices this in play: take it at this price or better">${esc(formatAmerican(p.playable))} or better</span>`;
    return `<div class="live-call ${p.lean ? 'is-lean' : 'is-play'}">
      <span class="live-call-tag" title="${p.lean ? 'A lean: the best call on this match. Graded, not counted in the record.' : 'A tracked play: counted in the record at this stake.'}">${p.lean ? 'Lean' : `Play · ${esc(unitsLabel(p.units))}`}</span>
      <strong class="live-call-text">Take ${esc(p.selection)}</strong>
      <span class="live-call-price">${price}</span>
      <small class="live-call-sub">${esc(pct(p.prob))} · ${postedTag(p.postedAt)} at ${esc(p.score ?? '')}${nowScore && nowScore !== p.score ? `, now ${esc(nowScore)}` : ''}${p.basis === 'score' ? ' · from the score alone' : p.basis === 'ratings' ? ' · from the score and our ratings' : ''}</small>
    </div>${tennisLiveCallBooks(p, r)}`;
  }).join('');
  const c = r.call ?? (r.already?.length ? { kind: 'pass', text: `On from before the match: ${r.already.join(', ')}.` } : { kind: 'pass', text: 'No call right now.' });
  return `<div class="live-call is-${esc(c.kind)}"><span class="live-call-tag">${c.kind === 'watch' ? 'Watch' : 'No call'}</span><strong class="live-call-text">${esc(String(c.text ?? '').replace(/^No call: /, ''))}</strong>${c.watch ? `<small class="live-call-sub">${esc(c.watch)}</small>` : ''}</div>`;
}
/** The live read of a match in play: the chance bar and the match's one call; the serving, the set's games, what a tracked play needs and the reasons open on a tap. */
function renderTennisLiveRead(r) {
  const a = Math.round(r.prob * 100);
  const setSide = r.model.set >= 0.5 ? 'a' : 'b';
  const setProb = setSide === 'a' ? r.model.set : 1 - r.model.set;
  const holds = r.serve?.first ? `Holds: ${esc(lastName(r.a))} ${r.serve.a.held}/${r.serve.a.served} · ${esc(lastName(r.b))} ${r.serve.b.held}/${r.serve.b.served}` : 'Serve order not read yet';
  const mo = r.momentum?.last?.of >= 4 ? `Last ${r.momentum.last.of} games: ${esc(lastName(r.a))} ${r.momentum.last.a} · ${esc(lastName(r.b))} ${r.momentum.last.b}` : '';
  // The games the set in play runs to: the count expected, and the chance of running past each line still open (12.5 is a tiebreak).
  const sg = r.state?.inSet ? r.model?.setGames : null;
  const sgOpen = sg ? Object.keys(sg.over ?? {}).map(Number).sort((x, y) => x - y).filter((k) => sg.over[k] > 0.005 && sg.over[k] < 0.995) : [];
  const open = Boolean(liveState.open[`tl:${r.id}`]);
  const reasons = (r.plays ?? []).filter((p) => p.status === 'pending' && p.reason);
  const more = open ? `<div class="live-tennis-more">
      <small class="row-sub">To win the match${r.market != null ? ` · model ${esc(pct(r.model.match))}, live price ${esc(pct(r.market))}` : ' · from the score and the serving; no live price'}${r.state?.inSet ? ` · set ${r.state.setNumber}: ${esc(lastName(r[setSide]))} ${esc(pct(setProb))}` : ''}</small>
      <small class="row-sub">${holds}${mo ? ` · ${mo}` : ''}</small>
      ${sgOpen.length ? `<small class="row-sub">Set ${r.state.setNumber} games: about ${esc(String(sg.mean))} expected · ${sgOpen.map((k) => (k === 12.5 ? `a tiebreak ${esc(pct(sg.over[k]))}` : `past ${k}: ${esc(pct(sg.over[k]))}`)).join(' · ')}</small>` : ''}
      ${reasons.map((p) => `<small class="row-sub">${esc(p.reason)}</small>`).join('')}
      ${r.waiting?.length ? `<span class="tennis-ways-h">What a tracked play needs</span><ul class="live-tennis-wait">${r.waiting.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      <span class="tennis-ways-h">The read</span>
      <ul class="tennis-why-list">${(r.why ?? []).map((w) => `<li>${esc(w)}</li>`).join('')}<li>Serve numbers from ${esc(r.serve?.source ?? 'the tour average')}. The scoreboard gives the score game by game and no serve statistics, so the holds and breaks are read from the order of the games.</li></ul>
      ${tennisBookPrices(r.books?.a, `${r.a} to win, live`)}${tennisBookPrices(r.books?.b, `${r.b} to win, live`)}${(r.plays ?? []).filter((p) => p.status !== 'pending').map((p) => tennisBookPrices(p.quotes, `${p.selection}, when it posted`)).join('')}
    </div>` : '';
  return `<div class="live-tennis-read">
    <div class="live-tennis-bar" role="img" aria-label="${esc(r.a)} ${a}% to win, ${esc(r.b)} ${100 - a}%"><span class="is-a" style="width:${a}%">${a >= 12 ? `${a}%` : ''}</span><span class="is-b">${100 - a >= 12 ? `${100 - a}%` : ''}</span></div>
    ${renderTennisLiveCall(r)}
    <button type="button" class="parlay-btn sc-why" data-tennis-live-why="${esc(r.id)}" aria-expanded="${open}">${open ? 'Less' : 'More'}</button>
    ${more}
  </div>`;
}
const lastName = (name) => String(name ?? '').trim().split(/\s+/).at(-1) ?? '';
/** One match on the live tennis list: the players, the sets, the state, and the Tennis tab's plays on it with where each stands. */
function renderLiveTennisMatch(m) {
  const live = m.state === 'in';
  const read = live ? (liveState.data?.tennisLive?.matches ?? []).find((r) => r.id === m.id) ?? null : null;
  const state = live ? esc(m.detail || 'In play') : m.state === 'pre' ? esc(liveKickFmt.format(new Date(m.date))) : m.winner ? `Final · ${esc(m.winner === 'a' ? m.a : m.b)}` : 'Final';
  return `<div class="live-tennis-match ${live ? 'is-live' : ''} ${m.plays.length ? 'has-play' : ''}">
    <div class="live-tennis-row"><strong>${esc(m.a)} <small>vs</small> ${esc(m.b)}</strong><span class="live-state ${live ? 'is-on' : ''}">${live ? '<i class="live-dot"></i>' : ''}${state}</span><span class="live-score">${esc(liveSetScore(m))}</span></div>
    <small class="row-sub">${esc(TENNIS_TOUR_LABEL[m.tour] ?? m.tour)} · ${esc(m.event ?? '')}${m.round ? ` · ${esc(m.round)}` : ''}</small>
    ${m.plays.map((p) => `<div class="live-tennis-play"><span>${esc(p.selection)}${Number.isFinite(p.american) ? ` <small>${esc(formatAmerican(p.american))}${p.book ? ` · ${esc(p.book)}` : ''}</small>` : ''}<small class="live-tennis-note">${esc(p.standing?.text ?? '')}</small></span>${tennisStanding(p.standing)}</div>`).join('')}
    ${read ? renderTennisLiveRead(read) : ''}
  </div>`;
}
/**
 * The live plays' own line (2026-11-25: "no need to have old or outdated live plays, only new and upcoming plays. After
 * it's a win, loss or void it should be going to the results section"): the record in a line with the way to Results,
 * and the plays still open on matches no longer on court. A settled play is not listed here at all; Results has it.
 */
function renderTennisLiveLedger(tl, inPlayIds) {
  if (!tl) return '';
  const rec = (r, label) => (r && r.wins + r.losses > 0 ? `${label} ${r.wins}-${r.losses} <small>${esc(signedUnits(r.units))}u</small>` : '');
  const lines = [rec(tl.record?.ml, 'Moneyline'), rec(tl.record?.sets, 'Sets'), rec(tl.record?.setGames, 'Set games')].filter(Boolean);
  const results = '<button type="button" class="live-results-link" data-live-results>Results ›</button>';
  // Still open, on a match that has gone off court (a match in play shows its own call on its card).
  const open = (tl.today ?? []).filter((p) => p.status === 'pending' && !inPlayIds.has(p.matchId)).sort((x, y) => (y.postedAt ?? 0) - (x.postedAt ?? 0));
  const when = (p) => `<small class="live-tennis-when">${esc(liveWhenFmt.format(new Date(p.postedAt)))}</small>`;
  const openHtml = open.length ? `<div class="live-tennis-today"><p class="row-sub"><strong>Open live plays</strong> · ${open.length}</p>${open.map((p) => `${when(p)}${renderTennisLivePlay(p, { withMatch: true })}`).join('')}</div>` : '';
  if (!lines.length && !open.length) return '<p class="row-sub live-tennis-ledger">Live plays post here while a match is in play. Once one is settled it moves to Results.</p>';
  return `<div class="live-tennis-ledger">${lines.length ? `<p class="row-sub"><strong>Live plays</strong> · ${lines.join(' · ')} · ${results}</p>` : ''}${openHtml}</div>`;
}
const liveWhenFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/**
 * The Challenger and ITF matches in play (2026-11-27, the owner, of the Challenger and ITF board: "for live leans";
 * worker/src/tennis-lower-live.js): each with its score at the last read and one call, the way a tour match has one.
 * The scores come from a metered read, so the block says how old they are; a lean names the price to take it at or
 * better, since no live price is read. Leans are graded on a tally of their own and never counted in a record.
 */
function renderLiveTennisLower(lw) {
  if (!lw) return '';
  const matches = lw.matches ?? [];
  const t = lw.tally ?? {}; const graded = (t.wins ?? 0) + (t.losses ?? 0);
  if (!matches.length && !graded) return '';
  const row = (m) => {
    const score = liveSetScore(m);
    const lean = m.lean && !m.lean.result ? m.lean : null;
    const c = m.call ?? { kind: 'pass', text: 'No call right now.' };
    const open = Boolean(liveState.open[`tl:lower:${m.id}`]);
    const call = lean
      ? `<div class="live-call is-lean">
        <span class="live-call-tag" title="A lean: the best call on this match. Graded on its own tally, not counted in the record.">Lean</span>
        <strong class="live-call-text">Take ${esc(lean.selection)}</strong>
        <span class="live-call-price"><span class="trend-price live-tennis-fair" title="No live price is read for this match: take it at this price or better">${esc(formatAmerican(lean.playable))} or better</span></span>
        <small class="live-call-sub">${esc(pct(lean.prob))} · called at ${esc(lean.score ?? '')}${score && score !== lean.score ? `, now ${esc(score)}` : ''} · ${lean.basis === 'score' ? 'from the score alone' : 'from the score and the pre-match price'}</small>
      </div>${tennisLiveBooks(lean, [], {})}`
      : `<div class="live-call is-${c.kind === 'watch' ? 'watch' : 'pass'}"><span class="live-call-tag">${c.kind === 'watch' ? 'Watch' : 'No call'}</span><strong class="live-call-text">${esc(String(c.text ?? '').replace(/^No call: /, ''))}</strong>${c.watch ? `<small class="live-call-sub">${esc(c.watch)}</small>` : ''}</div>`;
    const a = Math.round((m.read?.prob ?? 0.5) * 100);
    const why = m.read?.why ?? [];
    return `<div class="live-tennis-match is-live">
      <div class="live-tennis-row"><strong>${esc(m.a)} <small>vs</small> ${esc(m.b)}</strong><span class="live-state is-on"><i class="live-dot"></i>${m.points ? esc(m.points) : 'In play'}</span><span class="live-score">${esc(score)}</span></div>
      <small class="row-sub">${esc(m.comp ?? '')}${m.server ? ` · ${esc(lastName(m[m.server]))} serving` : ''}</small>
      <div class="live-tennis-read">
        ${m.read ? `<div class="live-tennis-bar" role="img" aria-label="${esc(m.a)} ${a}% to win, ${esc(m.b)} ${100 - a}%"><span class="is-a" style="width:${a}%">${a >= 12 ? `${a}%` : ''}</span><span class="is-b">${100 - a >= 12 ? `${100 - a}%` : ''}</span></div>` : ''}
        ${call}
        ${why.length ? `<button type="button" class="parlay-btn sc-why" data-tennis-live-why="lower:${esc(m.id)}" aria-expanded="${open}">${open ? 'Less' : 'More'}</button>` : ''}
        ${open && why.length ? `<div class="live-tennis-more"><span class="tennis-ways-h">The read</span><ul class="tennis-why-list">${why.map((w) => `<li>${esc(w)}</li>`).join('')}<li>${m.priced ? 'Serve numbers are solved from the pre-match price: none are on file for players at this level.' : 'No pre-match price and no serve numbers on file: the read is from the score and the holds alone.'}</li></ul></div>` : ''}
      </div>
    </div>`;
  };
  const slow = (lw.everyMin ?? 1) > 2;
  // "every hour from 10 AM ET" on the free plan's schedule; "every 5 minutes" on a quicker one.
  const hour12 = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  const cadence = lw.everyMin === 60 ? 'every hour' : `every ${lw.everyMin} minutes`;
  const schedule = `${cadence}${Number.isInteger(lw.fromHour) ? ` from ${hour12(lw.fromHour)} ET` : ''}`;
  // Scores past their read are not shown as in play: the block says when they come back.
  const note = lw.stale
    ? `<p class="row-sub">No fresh scores right now${lw.at ? `: the last read was ${esc(ago(lw.at))}` : ''}. ${lw.readsLeft === 0 ? "Today's reads are used up; they start again tomorrow." : `Scores are read ${esc(schedule)}.`} Live calls come back with the next read.</p>`
    : slow ? `<p class="row-sub">Scores here are read ${esc(schedule)}${lw.readsLeft === 0 ? ", and today's reads are used up" : ''}. Check the live score before you bet: a lean stands on the score shown.</p>` : '';
  const tally = graded ? `<p class="row-sub"><strong>Leans</strong> · ${t.wins}-${t.losses} <small>${esc(signedUnits(t.units ?? 0))}u at half a unit each · not counted in any record</small></p>` : '';
  return `<div class="live-tennis live-tennis-lower">
    <p class="live-sub">Challenger and ITF <small>${lw.stale ? 'waiting on the next score read' : `${matches.length} in play${lw.at ? ` · scores read ${esc(ago(lw.at))}` : ''}`}</small></p>
    ${note}${tally}
    ${lw.stale ? '' : matches.map(row).join('') || '<p class="row-sub">None in play at the last read.</p>'}
  </div>`;
}
/** Tennis on the Live tab: the day's parlay with each leg's standing, the matches in play, the matches with a play, the rest folded. */
function renderLiveTennis(t) {
  if (!t) return '<p class="row-sub">The tennis scoreboard did not come through.</p>';
  // In play or still to start: a finished match comes off the list like a finished game (the Tennis tab keeps how its plays landed).
  const matches = (t.matches ?? []).filter((m) => m.state === 'in' || m.state === 'pre');
  const finished = (t.matches ?? []).length - matches.length;
  const settled = new Set(['won', 'lost', 'push', 'void']);
  const inPlay = matches.filter((m) => m.state === 'in');
  const withPlay = matches.filter((m) => m.state !== 'in' && m.plays.length);
  const rest = matches.filter((m) => m.state !== 'in' && !m.plays.length);
  const parlays = (t.parlays ?? []).filter((p) => !(p.legs ?? []).every((l) => settled.has(l.standing?.state ?? ''))).map((p) => `<article class="trend-card live-tennis-parlay"><div class="pick-bet-head"><span class="pick-bet-type">Tennis · Moneyline parlay</span><span class="pick-bet-book">${p.bookId ? `${bookBadge(p.bookId, p.book)}${esc(p.book ?? '')}` : ''}</span><span class="pick-bet-price">${Number.isFinite(p.american) ? esc(formatAmerican(p.american)) : ''}</span></div>
    <div class="tennis-legs">${p.legs.map((l) => `<div class="live-tennis-play"><span>${esc(l.selection)} <small>${esc(formatAmerican(l.american))} · ${esc(l.a)} vs ${esc(l.b)}</small><small class="live-tennis-note">${esc(l.standing?.text ?? '')}</small></span>${tennisStanding(l.standing)}</div>`).join('')}</div></article>`).join('');
  if (!matches.length) return `<div class="live-tennis"><p class="live-sub">Tennis <small>${finished ? 'today\'s singles are over' : 'no ATP or WTA singles on today\'s scoreboard'}</small></p>${renderTennisLiveLedger(liveState.data?.tennisLive, new Set())}${parlays}</div>`;
  return `<div class="live-tennis">
    <p class="live-sub">Tennis <small>${inPlay.length ? `${inPlay.length} in play · ` : ''}${matches.length - inPlay.length} still to start · scoreboard read ${esc(ago(t.at))}</small></p>
    ${renderTennisLiveLedger(liveState.data?.tennisLive, new Set(inPlay.map((m) => m.id)))}
    ${parlays}
    ${[...inPlay, ...withPlay].map(renderLiveTennisMatch).join('')}
    ${rest.length ? `<details class="live-tennis-rest" ${liveState.open['tennis:rest'] ? 'open' : ''}><summary>${rest.length} more match${rest.length === 1 ? '' : 'es'} still to start without a play</summary>${rest.map(renderLiveTennisMatch).join('')}</details>` : ''}
  </div>`;
}

function renderLive() {
  if (!el.liveBody) return;
  const d = liveState.data;
  // A finished game is not listed (2026-11-23: "when the games are over, remove the game cards from the live section").
  const all = (d?.games ?? []).filter((g) => g.tick?.state !== 'post');
  const games = all.filter((g) => liveState.leagues.has(g.league));
  const tennisOn = liveState.leagues.has('tennis');
  const tennis = tennisOn ? (d?.tennis ?? null) : null;
  const tennisHtml = tennisOn ? `${renderLiveTennis(d?.tennis ?? null)}${renderLiveTennisLower(d?.tennisLower ?? null)}` : '';
  setLiveGlow(all.some((g) => g.tick?.state === 'in') || (d?.tennis?.inPlay ?? 0) > 0);
  if (liveBuilder.on) { renderLiveBuilder(all); return; }
  const beats = Object.values(d?.watcher ?? {}); const lastBeat = beats.length ? Math.max(...beats.map((b) => b.at ?? 0)) : 0;
  const watcherNote = lastBeat ? (Date.now() - lastBeat < 12 * 60e3 ? `Watcher on, looked ${esc(ago(lastBeat))}` : `Watcher quiet since ${esc(ago(lastBeat))}`) : 'Watcher not started today';
  if (!games.length) {
    const chosen = [...liveState.leagues].filter((k) => k !== 'tennis').map(league).join(' or ');
    const over = (d?.games ?? []).length - all.length;
    const note = all.length ? `No ${esc(chosen)} game still to play on today's board. ${all.length} ${esc([...new Set(all.map((g) => league(g.league)))].join(' and '))} game${all.length === 1 ? '' : 's'} left today: turn the league on above.` : over ? 'Today\'s games are over. A game comes off this list when it ends.' : chosen ? `No ${esc(chosen)} game in play or still to start today. The watcher lists the day's games as it starts, reads each one from tip-off, and a game comes off the list when it ends.` : '';
    el.liveBody.innerHTML = `${liveLeaguePicker(all)}${(tennis?.matches ?? []).some((x) => x.state === 'in' || x.state === 'pre') ? '' : `<p class="empty">${note || 'Nothing on today\'s board.'}</p>`}${liveSwingHtml(d)}${tennisHtml}<p class="row-sub">${watcherNote}.</p>`;
    return;
  }
  const slips = games.reduce((n, g) => n + groupLiveSlips(liveSlipsFor(g)).length, 0);
  const elsewhere = games.reduce((n, g) => n + (g.slips?.list?.length ?? 0), 0) - slips;
  const inPlay = games.filter((g) => g.tick?.state === 'in').length;
  const where = liveState.books.size && !liveState.showAll ? ' at your books' : '';
  const reads = games.reduce((n, g) => n + (g.game ?? []).filter((r) => !liveState.books.size || liveState.showAll || r.lines.some((l) => liveState.books.has(l.bookId))).length, 0);
  const ordered = liveOrder(games);
  const playable = ordered.filter((g) => g.tick?.state === 'in' && g.play?.playable).length;
  el.liveBody.innerHTML = `<div class="live-top"><span class="live-count ${slips || reads ? 'is-on' : ''}">${slips ? `${slips} live slip${slips === 1 ? '' : 's'} ready${where}` : elsewhere ? `No live slip${where}` : inPlay ? 'No live slip yet: they build from the first minutes and rebuild as the game moves' : 'No live slip'}${reads ? ` · ${reads} game line${reads === 1 ? '' : 's'} with an edge` : ''}</span><span class="row-sub">Today's games still to play · board read ${esc(liveTimeFmt.format(new Date(d.at)))}, re-read every minute while open · ${watcherNote}</span></div>${liveBuilderSwitch()}${liveLeaguePicker(all)}${liveBooksPicker()}${liveCrossHtml(d)}${liveSwingHtml(d)}<div class="live-list-head"><span class="row-sub">${playable ? `${playable} playable now, most confident first` : inPlay ? `${inPlay} in play, nothing playable yet` : `${games.length} game${games.length === 1 ? '' : 's'} on the slate`} · ${games.length} listed. Tap a game to open it.</span><button type="button" class="link-button" data-live-expand="1">${liveState.expandAll ? 'Collapse all' : 'Expand all'}</button></div>${ordered.map(renderLiveGame).join('')}${tennisHtml}`;
  liveFocusScroll();
}

/* ---------------------------------------------------------------- */
/* Live: the custom parlay (docs/live-builder.js; 2026-11-26)        */
/* ---------------------------------------------------------------- */
/** The switch between the slips and the custom parlay. */
function liveBuilderSwitch() {
  const on = liveBuilder.on;
  return `<button type="button" class="lb-switch ${on ? 'is-on' : ''}" role="switch" aria-checked="${on}" data-lb-mode><span class="lb-switch-track" aria-hidden="true"><span class="lb-switch-knob"></span></span><span class="lb-switch-text"><strong>Custom parlay mode</strong><small>${on ? 'On. Turn it off to see the slips again.' : 'Tick live legs at one sportsbook and add them all in one go.'}</small></span></button>`;
}
/** The one sportsbook a custom parlay is at: one on at a time. */
function liveBuilderBooks() {
  return `<div class="live-books-pick" role="radiogroup" aria-label="The sportsbook for your parlay"><span class="row-sub">Parlay at</span>${LIVE_BOOKS.map((id) => { const on = liveBuilder.book === id; return `<button type="button" role="radio" class="league-chip is-sport ${on ? 'is-active' : ''}" data-lb-book="${esc(id)}" aria-checked="${on}" title="${esc(liveBuilderName(id))}">${bookBadge(id, id)}<span class="league-chip-label">${esc(liveBuilderName(id))}</span>${chipTick(on)}</button>`; }).join('')}</div>`;
}
/** One leg on the board: its tick box, the player and the number, where he is against it, his pace and the price. */
/** Why a leg cannot be ticked: another number of its line is on the ticket, or the ticket is full. */
const liveBuilderWhy = (r, book) => (r.blocked === 'line' ? 'Another number for this player and stat is ticked.' : r.blocked === 'full' ? `${liveBuilderMax(book)} legs is the most ${liveBuilderName(book)} takes.` : '');
function liveBuilderRow(r, book) {
  const why = liveBuilderWhy(r, book);
  return `<div class="lb-leg ${r.checked ? 'is-checked' : ''} ${r.blocked ? 'is-blocked' : ''}" data-lb-row="${esc(r.id)}" title="${esc(r.game)}">
    <label class="lb-check"><input type="checkbox" data-lb-leg="${esc(r.id)}" ${r.checked ? 'checked' : ''} ${r.blocked ? 'disabled' : ''}><span class="lb-box" aria-hidden="true"></span>
      <span class="lb-who"><strong>${esc(r.player)}</strong>${r.team ? ` <small>${esc(r.team)}</small>` : ''} <span class="lb-line">${esc(String(r.point))}+ ${esc(r.label)}</span>${r.clock ? ` <small class="lb-clock">${esc(r.clock)}</small>` : ''}${r.pick ? ' <span class="lb-pick" title="This line clears the bar our own live slips are built from">Our pick</span>' : ''}</span></label>
    <div class="lb-track">${liveBar(r.current, r.point)}</div>
    <span class="lb-pace is-${esc(r.paceLevel ?? 'none')}"><b>${Number.isFinite(r.pacePct) ? `${esc(String(r.pacePct))}%` : '–'}</b><small>Pace %</small></span>
    <span class="lb-price">${esc(formatAmerican(r.price))}</span>
    ${why ? `<small class="lb-why">${esc(why)}</small>` : ''}
  </div>`;
}
/**
 * The check before the slip (2026-11-29, the owner, of a 25-leg FanDuel ticket: "one or more lines were unavailable but I didn't know
 * which ones so I couldn't make the slip, can you have it check which lines are unavailable before sending the user to the sportsbook?
 * So it will drop the lines that aren't available and make the slip").
 *
 * The button no longer goes straight to the book. It has the worker read the ticked lines again at that book (worker/src/live-probe.js
 * checkLiveLines; a signed-in user's, the board's own next read for anyone else), reads the board, takes off the ticket every line the
 * book no longer has and says which, and then the slip is made of the rest: opened at once on a computer, and offered as the link to tap
 * on a phone (a link opened by script there lands in the browser, not the book's app). A ticket stays checked for LB_CHECK_MS; ticking
 * or unticking a line, or the board losing one, asks for the check again.
 */
const LB_CHECK_MS = 90e3;
const lbCheckKey = (book, live) => `${book}|${(live ?? []).map((l) => l.id).sort().join(',')}`;
/** The one link for the ticket at its book: a single leg's own link, else the book's link for the list; null when the book has none. */
const liveBuilderLink = (view, book) => (!view.ready ? null : view.live.length === 1 ? (view.live[0].link ?? null) : combinedSlipLink(book, view.live.map((l) => l.link)));
async function liveBuilderCheck() {
  const book = liveBuilder.book;
  if (!book || liveBuilder.checking) return;
  const opts = { maxLegs: liveBuilderMax(book), pickem: book === 'prizepicks' };
  const before = builderView(liveBuilder.boardBook === book ? liveBuilder.board ?? [] : [], liveBuilder.picked, opts);
  if (!before.ready) return;
  liveBuilder.checking = true; liveBuilderRedraw();
  try {
    const headers = settingsHeaders();
    const legs = before.live.filter((l) => l.market).map((l) => ({ game: l.gameId, market: l.market }));
    if (headers && CONFIG.WORKER_URL && legs.length) {
      await fetch(new URL('/live/check', CONFIG.WORKER_URL), { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ book, legs }) }).catch(() => null);
    }
    await loadLive({ force: true });
  } catch { /* the ticket goes on with the board there is */ }
  liveBuilder.checking = false;
  if (liveBuilder.book !== book || liveBuilder.boardBook !== book || !liveBuilder.board) { liveBuilderRedraw(); return; }
  const now = builderView(liveBuilder.board, liveBuilder.picked, opts);
  const dropped = now.chosen.filter((c) => c.gone);
  const goneIds = new Set(dropped.map((c) => c.id));
  liveBuilder.picked = liveBuilder.picked.filter((p) => !goneIds.has(p.id));
  const after = builderView(liveBuilder.board, liveBuilder.picked, opts);
  liveBuilder.check = { book, key: lbCheckKey(book, after.live), at: Date.now(), dropped: dropped.map((c) => `${c.player} ${c.point}+ ${c.label ?? ''}`.trim()) };
  liveBuilderRedraw();
  // On a computer the slip opens now. A browser that holds the new tab back still has the link on the ticket.
  if (isPhone(navigator.userAgent, navigator.maxTouchPoints)) return;
  const link = liveBuilderLink(after, book);
  const url = link ? stateSite(withState(link, bookState()), bookState()) : null;
  if (url && safeUrl(url)) { try { window.open(safeUrl(url), '_blank', 'noopener'); } catch { /* the link on the ticket is the way in */ } }
}
/** The ticket: what is ticked, its price with the legs multiplied, and the one link that puts it on the book's slip. */
function liveBuilderPanel(view, book, { loading = false } = {}) {
  const name = liveBuilderName(book);
  const n = view.live.length;
  const price = view.price ? formatAmerican(view.price.american) : null;
  const legLabel = (c) => `${c.point}+ ${c.label ?? ''}`.trim();
  const list = view.chosen.length
    ? `<ul class="lb-picked">${view.chosen.map((c) => `<li class="${c.gone && !loading ? 'is-gone' : ''}"><span class="lb-picked-who"><strong>${esc(c.player)}</strong><small>${esc(legLabel(c))} · ${c.gone && !loading ? 'no longer offered' : esc(formatAmerican(c.price))}</small></span><button type="button" class="lb-remove" data-lb-remove="${esc(c.id)}" aria-label="Remove ${esc(c.player)} ${esc(legLabel(c))}">×</button></li>`).join('')}</ul>`
    : `<p class="row-sub lb-none">${view.minLegs > 1 ? 'Tick two or more legs on the board.' : 'Tick a leg on the board: one is a straight bet, two or more a parlay.'}</p>`;
  // One leg is a straight: its own link is the slip. More are the book's one link for the list.
  const what = n === 1 ? 'bet' : 'parlay';
  const all = liveBuilderLink(view, book);
  // The ticket as it was last checked at its book (liveBuilderCheck): its link is offered for a minute and a half, and what the check took off stays said.
  const chk = liveBuilder.check?.book === book ? liveBuilder.check : null;
  const checked = Boolean(chk) && chk.key === lbCheckKey(book, view.live) && Date.now() - chk.at < LB_CHECK_MS;
  const droppedNote = chk?.dropped?.length && Date.now() - chk.at < 5 * 60e3
    ? `<p class="lb-dropped" role="status"><strong>${chk.dropped.length} line${chk.dropped.length === 1 ? '' : 's'} taken off:</strong> ${esc(name)} no longer has ${chk.dropped.length === 1 ? 'it' : 'them'} up. ${esc(chk.dropped.join(' · '))}</p>` : '';
  let cta;
  if (loading) cta = `<button type="button" class="lb-cta" disabled>Reading ${esc(name)}…</button>`;
  else if (liveBuilder.checking) cta = `<button type="button" class="lb-cta" disabled>Checking ${n === 1 ? 'the line' : `${n} lines`} at ${esc(name)}…</button>`;
  else if (!view.ready) cta = `<button type="button" class="lb-cta" disabled>Create ${view.minLegs > 1 ? 'parlay' : 'bet'} link for ${esc(name)}</button><p class="row-sub lb-hint">${view.minLegs > 1 ? (n === 1 ? `One more: a ${esc(name)} lineup starts at two.` : 'Tick at least two legs.') : 'Tick a leg to start.'}</p>`;
  else if (all && checked) cta = `${droppedNote}<a class="lb-cta" href="${escUrl(all)}" target="_blank" rel="noopener" data-lb-go>Open your ${n === 1 ? 'bet' : `${n}-leg slip`} at ${esc(name)} ↗</a><p class="row-sub lb-hint">${chk.dropped.length ? 'The rest are still up' : n === 1 ? 'The line is still up' : `All ${n} lines are still up`}, checked ${Date.now() - chk.at < 10e3 ? 'just now' : esc(ago(chk.at))}. Prices move: look at the slip before you place it.</p>`;
  else if (all) cta = `${droppedNote}<button type="button" class="lb-cta" data-lb-check>Create ${what} link for ${esc(name)}</button><p class="row-sub lb-hint">Checks ${n === 1 ? 'the line is' : 'every line is'} still up at ${esc(name)} first, and takes off any that ${n === 1 ? 'is' : 'are'} not.</p>`;
  else {
    // A book with no one link for a ticket: its legs one at a time where it links them, the book itself where it does not; and Playbook's slip for any of them.
    const linked = view.live.filter((l) => l.link);
    const bookUrl = SPORTSBOOKS[book]?.url ?? null;
    const pb = playbookBlock({ key: playbookKey(book, view.live.map((l) => l.id)), legs: view.live.map((l) => ({ selection: `${l.player} Over ${l.point} ${l.label ?? ''}`.trim(), game: l.game })), book, bookName: name });
    cta = `${linked.length ? `<p class="row-sub lb-hint">${esc(name)} takes legs one at a time:</p><div class="lb-onebyone">${linked.map((l) => `<a class="parlay-btn is-slip" href="${escUrl(l.link)}" target="_blank" rel="noopener">${esc(String(l.player).split(' ').at(-1))} ${esc(String(l.point))}+ ↗</a>`).join('')}</div>` : `<p class="row-sub lb-hint">${esc(name)} gives out no slip links: add the ${n} legs by hand.</p>${bookUrl ? `<a class="lb-cta" href="${escUrl(bookUrl)}" target="_blank" rel="noopener">Open ${esc(name)} ↗</a>` : ''}`}${pb}`;
  }
  const gone = view.chosen.length - n;
  return `<aside class="lb-panel ${liveBuilder.drawer ? 'is-open' : ''}" aria-label="Custom parlay builder">
    <button type="button" class="lb-panel-head" data-lb-drawer aria-expanded="${liveBuilder.drawer}"><strong>Custom Parlay Builder</strong><span class="lb-panel-sum">${n} leg${n === 1 ? '' : 's'}${price ? ` · <b>${esc(price)}</b>` : ''}</span><span class="lb-caret" aria-hidden="true"></span></button>
    <div class="lb-panel-body">
      <div class="lb-panel-list">
        <p class="lb-kicker">Your custom live parlay</p>
        <p class="lb-count"><span>${n} leg${n === 1 ? '' : 's'} selected${gone && !loading ? ` · ${gone} no longer offered` : ''}</span>${view.chosen.length ? '<button type="button" class="lb-clear" data-lb-clear title="Untick every selected line">Clear all</button>' : ''}</p>
        ${list}
        <div class="lb-odds"><span>${n === 1 ? 'Odds' : 'Estimated odds'}</span><b>${price ? esc(price) : '–'}</b></div>
        ${view.sameGame && book !== 'prizepicks' ? `<p class="row-sub lb-hint">Two of these are from one game: ${esc(name)} sets a same-game price of its own on the slip.</p>` : ''}
      </div>
      ${cta}
    </div>
  </aside>`;
}
/** The Live tab as the custom parlay: the switch, the leagues, the one book, the board of legs and the ticket. */
function renderLiveBuilder(all) {
  const d = liveState.data;
  const book = liveBuilder.book;
  const head = `<div class="live-top"><span class="live-count is-on">Custom parlay</span><span class="row-sub">${d?.at ? `Board read ${esc(liveTimeFmt.format(new Date(d.at)))}, re-read every minute while open` : 'Reading the board'}</span></div>${liveBuilderSwitch()}${liveLeaguePicker(all, { tennis: false })}${liveBuilderBooks()}`;
  if (!book) { el.liveBody.innerHTML = `${head}<div class="lb-wait"><p>Please select a single sportsbook to start building your custom parlay.</p></div>`; return; }
  // The read on screen may be one made without this book's legs (the glow's own read, or the one before the book was picked): the last board for the book stands until the next read lands.
  if (d?.legsBook === book) { liveBuilder.board = boardLegs(all, book); liveBuilder.boardBook = book; }
  const board = liveBuilder.boardBook === book ? liveBuilder.board : null;
  const name = liveBuilderName(book);
  const view = builderView(board ?? [], liveBuilder.picked, { maxLegs: liveBuilderMax(book), pickem: book === 'prizepicks' });
  const leagues = [...liveState.leagues].filter((k) => k !== 'tennis');
  const rows = sortBoard(view.rows.filter((r) => leagues.includes(r.league)), liveBuilder.sort);
  const inPlay = all.filter((g) => g.tick?.state === 'in' && leagues.includes(g.league)).length;
  // A long board draws its first rows and a button for the rest; a ticked row further down is drawn with them, so it can be unticked.
  const shown = liveBuilder.showAll || rows.length <= LIVE_BUILDER_FIRST ? rows : rows.filter((r, i) => i < LIVE_BUILDER_FIRST || r.checked);
  const more = rows.length - shown.length;
  const list = !board ? liveLoaderHtml(`${name} legs are loading`, { small: true })
    : rows.length ? `${shown.map((r) => liveBuilderRow(r, book)).join('')}${more > 0 ? `<button type="button" class="lb-more" data-lb-more>Show all ${rows.length} legs</button>` : ''}`
      : `<p class="empty">${!leagues.length ? 'Turn a league on above to see its legs.' : inPlay ? `${esc(name)} has no live player line up right now. The board re-reads every minute.` : 'No game in play right now. Legs show here once a game is under way.'}</p>`;
  const sorter = `<label class="lb-sort"><span>Sort</span><select data-lb-sort aria-label="Sort the legs">${BOARD_SORTS.map(([k, label]) => `<option value="${esc(k)}" ${k === liveBuilder.sort ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>`;
  // One button unticks every line (2026-11-29, the owner: "create a clear button to clear all selected lines"). It sits over the board,
  // where the ticks are made, as well as on the ticket: on a phone the ticket is a drawer that is shut most of the time.
  const picked = view.chosen.length;
  const clearer = `<button type="button" class="lb-clear" data-lb-clear data-lb-clear-board title="Untick every selected line" ${picked ? '' : 'hidden'}>${esc(liveBuilderClearLabel(picked))}</button>`;
  // The minute's re-read redraws the tab under a reader who is part-way down the board: the page stays where it was.
  const scrollY = window.scrollY;
  el.liveBody.innerHTML = `${head}<div class="lb-wrap"><div class="lb">
    <section class="lb-board" aria-label="Live props board"><div class="lb-board-head"><span>Live props board · every line ${esc(name)} has up</span><b>${board ? `${rows.length} live leg${rows.length === 1 ? '' : 's'} available` : ''}</b>${board ? `<div class="lb-tools">${rows.length > 1 ? sorter : ''}${clearer}</div>` : ''}</div>${list}</section>
    ${liveBuilderPanel(view, book, { loading: !board })}
  </div></div>`;
  if (Math.abs(window.scrollY - scrollY) > 1) window.scrollTo(window.scrollX, scrollY);
}
/**
 * The ticks drawn onto the board that is already on screen (2026-11-26, the owner, on a phone: "When I click the check boxes, the
 * screen jumps to the top ... The screen should not move when I hit a checkbox"). A tick used to redraw the whole tab, which is
 * what moved the page. Now nothing on the board is replaced: each row's box, its shading and its note are set where they stand,
 * and only the ticket under the board is drawn again. False when there is no board on screen to draw onto.
 */
function liveBuilderRefresh() {
  const book = liveBuilder.book;
  const wrap = el.liveBody?.querySelector('.lb');
  const board = liveBuilder.boardBook === book ? liveBuilder.board : null;
  if (!wrap || !board) return false;
  const view = builderView(board, liveBuilder.picked, { maxLegs: liveBuilderMax(book), pickem: book === 'prizepicks' });
  const byId = new Map(view.rows.map((r) => [r.id, r]));
  for (const node of wrap.querySelectorAll('.lb-leg[data-lb-row]')) {
    const r = byId.get(node.dataset.lbRow);
    if (!r) continue;
    node.classList.toggle('is-checked', r.checked);
    node.classList.toggle('is-blocked', Boolean(r.blocked));
    const input = node.querySelector('input[data-lb-leg]');
    if (input) { input.checked = r.checked; input.disabled = Boolean(r.blocked); }
    const why = liveBuilderWhy(r, book);
    let note = node.querySelector('.lb-why');
    if (why) { if (!note) { note = document.createElement('small'); note.className = 'lb-why'; node.appendChild(note); } note.textContent = why; } else note?.remove();
  }
  const clear = wrap.querySelector('[data-lb-clear-board]');
  if (clear) { clear.hidden = !view.chosen.length; clear.textContent = liveBuilderClearLabel(view.chosen.length); }
  const panel = wrap.querySelector('.lb-panel');
  if (panel) panel.outerHTML = liveBuilderPanel(view, book);
  return true;
}
const liveBuilderClearLabel = (n) => `Clear ${n} selected`;
/** A change to the ticket from the ticket itself (a leg removed, cleared, the drawer opened or shut): drawn in place, the page where it was. */
function liveBuilderRedraw() {
  const y = window.scrollY;
  if (!liveBuilderRefresh()) renderLive();
  if (Math.abs(window.scrollY - y) > 1) window.scrollTo(window.scrollX, y);
}
/** A tap on a leg: on the ticket or off it, with the row that was tapped left exactly where it is on the screen. */
function liveBuilderToggle(id) {
  const board = liveBuilder.boardBook === liveBuilder.book ? (liveBuilder.board ?? []) : [];
  const row = board.find((r) => r.id === id);
  liveBuilder.picked = row ? toggleLeg(liveBuilder.picked, row, board, { maxLegs: liveBuilderMax(liveBuilder.book) }) : liveBuilder.picked.filter((p) => p.id !== id);
  const esc1 = (v) => (window.CSS?.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
  const tapped = el.liveBody.querySelector(`[data-lb-row="${esc1(id)}"]`);
  const top = tapped?.getBoundingClientRect().top;
  const y = window.scrollY;
  if (!liveBuilderRefresh()) { renderLive(); return; }
  // A note added to or taken off a row above (the other number of the same player) shifts what is below it by a line: the page
  // is moved by the same, so the row under the finger does not move. Anything else that moved the page is put back.
  if (tapped?.isConnected && Number.isFinite(top)) { const shift = tapped.getBoundingClientRect().top - top; if (Math.abs(shift) >= 1) window.scrollBy(0, shift); }
  else if (Math.abs(window.scrollY - y) > 1) window.scrollTo(window.scrollX, y);
}

/**
 * A link straight to one slip (docs/live-slips.js's liveSlipHash, the button on a Discord post): the Live tab on
 * that league, the game unfolded, the slip's "Add to sportsbook" picker open, and the page scrolled to it. Read at
 * load and whenever the hash changes; the scroll happens on the first render that has the slip (or, failing that,
 * the game), then the mark is dropped so later refreshes leave the reader where they are.
 */
function openLiveFromHash() {
  const link = parseLiveHash(location.hash);
  if (!link) return false;
  if (LIVE_LEAGUES_DEFAULT.includes(link.league) && !liveState.leagues.has(link.league)) { liveState.leagues.add(link.league); saveJSON(LIVE_LEAGUES_KEY, [...liveState.leagues]); }
  liveState.open[`game:${link.gameId}`] = true;
  liveState.open[`play:${link.gameId}:${link.key}`] = true;
  liveBuilder.on = false; // the slip a link names is on the slips view
  liveState.focus = { gameId: link.gameId, key: link.key, since: Date.now() };
  setActiveTab('live');
  return true;
}
function liveFocusScroll() {
  const f = liveState.focus;
  if (!f || !el.liveBody) return;
  const esc1 = (v) => (window.CSS?.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
  const slip = el.liveBody.querySelector(`[data-live-play="${esc1(`play:${f.gameId}:${f.key}`)}"]`);
  const game = slip ? null : el.liveBody.querySelector(`[data-live-toggle="${esc1(f.gameId)}"]`);
  const target = slip?.closest('.live-play') ?? game?.closest('.live-game') ?? null;
  // Nothing drawn for it yet: the board may still be loading. Give up after a minute so a slip that is gone does not keep looking.
  if (!target) { if (liveState.data && Date.now() - f.since > 60e3) liveState.focus = null; return; }
  liveState.focus = null;
  target.classList.add('is-focus');
  requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth', block: slip ? 'center' : 'start' }));
}
window.addEventListener('hashchange', () => { openLiveFromHash(); });

el.liveView?.addEventListener('click', (event) => {
  // A settled play lives on the Results tab, on its Live side.
  if (event.target.closest('[data-live-results]')) { resultsState.side = 'live'; setActiveTab('results'); return; }
  // The custom parlay (docs/live-builder.js).
  if (event.target.closest('[data-lb-mode]')) {
    liveBuilder.on = !liveBuilder.on;
    // The one live book already chosen is the parlay's book until another is picked.
    if (liveBuilder.on && !liveBuilder.book && liveState.books.size === 1) { liveBuilder.book = [...liveState.books][0]; saveLiveBuilder(); }
    renderLive();
    if (liveBuilder.on && liveBuilder.book) loadLive({ force: true });
    return;
  }
  const lbBook = event.target.closest('[data-lb-book]');
  if (lbBook) {
    const id = lbBook.dataset.lbBook;
    if (id === liveBuilder.book || !LIVE_BOOKS.includes(id)) return;
    // Legs are one book's: another book starts another ticket.
    if (liveBuilder.picked.length && !window.confirm('Changing sportsbooks will reset your parlay selection. Continue?')) return;
    liveBuilder.book = id; liveBuilder.picked = []; liveBuilder.board = null; liveBuilder.boardBook = null;
    liveBuilder.showAll = false;
    saveLiveBuilder();
    renderLive(); loadLive({ force: true }); return;
  }
  const lbRemove = event.target.closest('[data-lb-remove]');
  if (lbRemove) { liveBuilder.picked = liveBuilder.picked.filter((p) => p.id !== lbRemove.dataset.lbRemove); liveBuilderRedraw(); return; }
  if (event.target.closest('[data-lb-clear]')) { liveBuilder.picked = []; liveBuilder.check = null; liveBuilderRedraw(); return; }
  if (event.target.closest('[data-lb-check]')) { liveBuilderCheck(); return; }
  if (event.target.closest('[data-lb-more]')) { liveBuilder.showAll = true; renderLive(); return; }
  if (event.target.closest('[data-lb-drawer]')) { liveBuilder.drawer = !liveBuilder.drawer; liveBuilderRedraw(); return; }
  // A tap anywhere on a leg's row ticks it; the box itself is handled as it changes (below).
  const lbRow = event.target.closest('[data-lb-row]');
  if (lbRow) { if (!event.target.closest('label, a, button, input') && !lbRow.classList.contains('is-blocked')) liveBuilderToggle(lbRow.dataset.lbRow); return; }
  const book = event.target.closest('[data-live-book]');
  if (book) {
    const id = book.dataset.liveBook;
    if (id === 'all') liveState.books.clear(); else if (liveState.books.has(id)) liveState.books.delete(id); else liveState.books.add(id);
    liveState.showAll = false;
    persistLiveBooks(); renderLive(); return;
  }
  const lg = event.target.closest('[data-live-league]');
  if (lg) {
    const k = lg.dataset.liveLeague;
    if (liveState.leagues.has(k)) { if (liveState.leagues.size > 1) liveState.leagues.delete(k); } else liveState.leagues.add(k);
    saveJSON(LIVE_LEAGUES_KEY, [...liveState.leagues]); renderLive(); return;
  }
  // "Show all books" is the All books chip, pressed: the chips always say what is on screen. (It was a switch of its own that
  // nothing showed: with FanDuel still lit, every other book's slips were listed. 2026-11-24: "I had FanDuel selected and the
  // live section was showing me a BetRivers parlay, fix that.")
  if (event.target.closest('[data-live-showall]')) { liveState.books.clear(); liveState.showAll = false; persistLiveBooks(); renderLive(); return; }
  const tlWhy = event.target.closest('[data-tennis-live-why]');
  if (tlWhy) { const k = `tl:${tlWhy.dataset.tennisLiveWhy}`; liveState.open[k] = !liveState.open[k]; renderLive(); return; }
  const tlBooks = event.target.closest('[data-tennis-live-books]');
  if (tlBooks) { const k = tlBooks.dataset.tennisLiveBooks; liveState.open[k] = !liveState.open[k]; renderLive(); return; }
  // A folded section on a game card (the box score, the books posting): remembered, so the next refresh draws it the same way.
  // A live play's head: one click folds the card to that line, one opens it. Done in place, so the page stays where it is.
  const playHead = event.target.closest('[data-live-play]');
  if (playHead) {
    const card = playHead.closest('.live-play');
    const nowOpen = card?.classList.contains('is-collapsed') ?? false;
    card?.classList.toggle('is-collapsed', !nowOpen);
    playHead.setAttribute('aria-expanded', String(nowOpen));
    liveState.open[playHead.dataset.livePlay] = nowOpen;
    return;
  }
  // The "Add to sportsbook" bubble: shut after a book is picked, and by a tap anywhere outside it.
  const picked = event.target.closest('[data-live-add-go]');
  for (const d of document.querySelectorAll('details.live-add[open]')) { if (picked || !d.contains(event.target)) { d.open = false; liveState.open[d.dataset.liveDetails] = false; } }
  const fold = event.target.closest('details[data-live-details] > summary');
  if (fold && !fold.parentElement.classList.contains('live-tennis-rest')) { const d = fold.parentElement; setTimeout(() => { liveState.open[d.dataset.liveDetails] = d.open; }, 0); return; }
  const rest = event.target.closest('details.live-tennis-rest');
  if (rest) { const key = rest.dataset.liveDetails ?? 'tennis:rest'; setTimeout(() => { liveState.open[key] = rest.open; }, 0); return; }
  if (event.target.closest('[data-live-expand]')) { liveState.expandAll = !liveState.expandAll; if (!liveState.expandAll) liveState.open = Object.fromEntries(Object.entries(liveState.open).filter(([k]) => !k.startsWith('game:'))); renderLive(); return; }
  const toggle = event.target.closest('[data-live-toggle]');
  if (toggle) { const k = `game:${toggle.dataset.liveToggle}`; if (liveState.expandAll) { liveState.expandAll = false; liveState.data?.games?.forEach((g) => { liveState.open[`game:${g.espnEventId}`] = true; }); } liveState.open[k] = !liveState.open[k]; renderLive(); return; }
  const more = event.target.closest('[data-live-more]');
  if (more) { const k = more.dataset.liveMore; liveState.open[k] = !liveState.open[k]; renderLive(); }
});

el.liveView?.addEventListener('change', (event) => {
  const box = event.target?.closest?.('input[data-lb-leg]');
  if (box) { liveBuilderToggle(box.dataset.lbLeg); return; }
  // The order the board is read in: kept, and the board drawn again in it from its top.
  const sort = event.target?.closest?.('select[data-lb-sort]');
  if (sort && BOARD_SORTS.some(([k]) => k === sort.value)) { liveBuilder.sort = sort.value; saveLiveBuilder(); renderLive(); el.liveBody.querySelector('select[data-lb-sort]')?.focus({ preventScroll: true }); }
});

/* "Fit screen" on desktop: the shell follows the window while it is on; the choice is remembered per browser (docs/wide.js applies it before first paint). */
const wideToggle = document.getElementById('wideToggle');
function renderWide() {
  const on = document.documentElement.dataset.wide === '1';
  if (!wideToggle) return;
  wideToggle.setAttribute('aria-pressed', on ? 'true' : 'false');
  wideToggle.textContent = on ? 'Fit screen \u2713' : 'Fit screen';
}
wideToggle?.addEventListener('click', () => {
  const on = document.documentElement.dataset.wide !== '1';
  if (on) document.documentElement.dataset.wide = '1'; else delete document.documentElement.dataset.wide;
  try { localStorage.setItem('pp_wide', on ? '1' : '0'); } catch { /* storage off: this visit only */ }
  renderWide();
});
renderWide();

/* ---------------------------------------------------------------- */
/* Tennis: the plays that clear the bar (worker/src/tennis-picks.js)  */
/* ---------------------------------------------------------------- */
/* 2026-11-06: "add a tennis section ... very picky ... aces, over games,
   over in the first or second set, plus spreads for games and sets ...
   WTA and ATP ... only display high conviction." The worker reads every
   main-draw singles match on both tours and posts a play only where the
   model clears the bar; the tab shows those, the matches it read and
   why each passed, and keeps its own record in Pixel's Picks. */
const TENNIS_TOURS_KEY = 'pixelpick.tennisTours.v1';
// The Challenger and ITF chips (2026-11-27, the owner: "under an ITF or Challenger tab along with ATP and WTA"): on unless turned off.
const TENNIS_TIERS_KEY = 'pixelpick.tennisTiers.v1';
const TENNIS_TIER_LABEL = { challenger: 'Challenger', itf: 'ITF' };
/** The chip a match below the tours sits under: the women's 125s with the Challengers, their men's counterpart. */
const tennisTierChip = (m) => (m.tier === 'itf' ? 'itf' : 'challenger');
const tennisState = { data: null, loading: false, tours: new Set((loadJSON(TENNIS_TOURS_KEY, null) ?? ['atp', 'wta']).filter((t) => t === 'atp' || t === 'wta')), open: {}, reads: false, graphHover: null, lowerLeans: true, tiers: new Set((loadJSON(TENNIS_TIERS_KEY, null) ?? ['challenger', 'itf']).filter((t) => t === 'challenger' || t === 'itf')) };
if (!tennisState.tours.size && !tennisState.tiers.size) { tennisState.tours.add('atp'); tennisState.tours.add('wta'); }
const TENNIS_TOUR_LABEL = { atp: 'ATP', wta: 'WTA' };
const tennisTimeFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const tennisDayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });

async function loadTennis({ force = false } = {}) {
  if (!CONFIG.WORKER_URL) return;
  if (tennisState.loading && !force) return;
  tennisState.loading = true;
  if (!tennisState.data && el.tennisStatus) showLoading(el.tennisStatus, 'Reading the tennis board…');
  try {
    const res = await fetch(new URL('/tennis/picks', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } });
    if (res.ok) tennisState.data = await res.json();
    if (el.tennisStatus) el.tennisStatus.textContent = '';
  } catch {
    if (el.tennisStatus) el.tennisStatus.textContent = "Couldn't load this right now. Try again in a moment.";
  }
  tennisState.loading = false;
  renderTennis();
  renderTennisLedger();
}

const TENNIS_FLAG_LABEL = { injury: 'injury doubt', fatigue: 'heavy week', rust: 'rust' };
const tennisFlags = (flags) => (flags ?? []).map((f) => `<span class="tennis-flag is-${esc(f)}">${esc(TENNIS_FLAG_LABEL[f] ?? f)}</span>`).join('');
const tennisPickBadge = (p) => {
  if (p.status === 'graded' || p.status === 'void') return `<span class="pick-result is-${esc(p.result)}">${esc(RESULT_LABEL[p.result] ?? p.result)}${Number.isFinite(p.net) && p.result !== 'void' ? ` · ${esc(unitsText(p.net))}` : ''}</span>`;
  if (p.market === 'aces' && p.commenceMs <= Date.now()) return '<span class="pick-result">Awaiting serve stats</span>';
  return p.commenceMs <= Date.now() ? '<span class="pick-result is-live">In play</span>' : '<span class="pick-result">Pending</span>';
};

/** The day's moneyline parlay (2026-11-06: "a 2 leg parlay or a 4 leg moneyline parlay"): the legs with their prices and, once graded, how each went. */
function renderTennisParlay(p) {
  const open = Boolean(tennisState.open[p.id]);
  const start = Number.isFinite(p.commenceMs) ? tennisTimeFmt.format(new Date(p.commenceMs)) : '';
  const legResult = (l) => (l.result ? `<span class="pick-result is-${esc(l.result)}">${esc(RESULT_LABEL[l.result] ?? l.result)}</span>` : l.commenceMs <= Date.now() ? '<span class="pick-result is-live">In play</span>' : '');
  return `<article class="trend-card pick-bet-card tennis-play is-parlay">
    <div class="pick-bet-head">
      <span class="pick-bet-type">${esc(p.tour === 'both' ? 'ATP + WTA' : TENNIS_TOUR_LABEL[p.tour] ?? p.tour)} · Moneyline parlay</span>
      <span class="pick-bet-book">${p.bookId ? `${bookBadge(p.bookId, p.book)}${esc(p.book ?? '')}` : ''}</span>
      <span class="pick-bet-price">${Number.isFinite(p.american) ? esc(formatAmerican(p.american)) : ''}</span>
      <span class="pick-bet-stake">${esc(String(p.units))} unit</span>
      ${tennisPickBadge(p)}
    </div>
    <div class="ufc-pick-body">
      <p class="ufc-pick-sel"><strong>${(p.legs ?? []).length} legs, the clearest favourites of the day</strong><small>${start ? `first ball ${esc(start)}` : ''}</small></p>
      <div class="tennis-legs">${(p.legs ?? []).map((l) => `<div class="tennis-leg"><span><strong>${esc(l.selection)}</strong> <small>${esc(formatAmerican(l.american))} · vs ${esc(l.side === 'a' ? l.b : l.a)} · ${esc(l.event ?? '')}${l.round ? ` · ${esc(l.round)}` : ''}</small><small class="row-sub">${Math.round((l.prob ?? 0) * 100)}% blended: model ${Math.round((l.pModel ?? 0) * 100)}%, market ${Math.round((l.pMarket ?? 0) * 100)}%${l.opponentFlags?.length ? ` · opponent: ${tennisFlags(l.opponentFlags)}` : ''}${l.actual ? ` · ${esc(l.actual)}` : ''}</small></span>${legResult(l)}</div>`).join('')}</div>
      <p class="ufc-pick-conf">${confStars(p.stars)} <small>model ${Math.round(p.prob * 100)}% for the parlay vs the price's ${Math.round((p.implied ?? 0) * 100)}%${p.edge != null ? ` · ${Math.round(p.edge * 100)} points of edge` : ''}</small></p>
      ${tennisBookPrices(p.quotes, 'The parlay at every book when it posted')}
      ${p.actual ? `<p class="row-sub">Result: ${esc(p.actual)}</p>` : ''}
      <button type="button" class="parlay-btn tennis-why" data-tennis-why="${esc(p.id)}">${open ? 'Hide the read' : 'Why these legs'}</button>
      ${open ? `<ul class="tennis-why-list">${(p.why ?? []).map((w) => `<li>${esc(w)}</li>`).join('')}${(p.legs ?? []).flatMap((l) => (l.why ?? []).map((w) => `<li>${esc(w)}</li>`)).join('')}</ul>${(p.legs ?? []).map((l) => tennisBookPrices(l.quotes, `${l.selection}, when it posted`)).join('')}` : ''}
    </div>
    ${p.link || p.bookId ? ticketSlipFoot({ type: 'parlay', bookId: p.bookId, book: p.book, link: p.link, legs: (p.legs ?? []).map((l) => ({ link: l.link })) }) : ''}
  </article>`;
}

function renderTennisPlay(p, opts) {
  if (p.market === 'ml_parlay') return renderTennisParlay(p);
  const market = tennisState.data?.markets?.[p.market] ?? p.market;
  // Pixel's Picks opens the card with its why shown; the Tennis tab on a tap.
  const full = opts?.full === true;
  const open = full ? tennisState.open[p.id] !== false : Boolean(tennisState.open[p.id]);
  const start = Number.isFinite(p.commenceMs) ? tennisTimeFmt.format(new Date(p.commenceMs)) : '';
  const price = Number.isFinite(p.american) ? esc(formatAmerican(p.american)) : '<small>price at your book</small>';
  const book = p.bookId ? `${bookBadge(p.bookId, p.book)}${esc(p.book ?? '')}` : 'Your book';
  const vs = p.implied != null ? `model ${Math.round(p.prob * 100)}% vs the price's ${Math.round(p.implied * 100)}%` : `model ${Math.round(p.prob * 100)}% to clear`;
  return `<article class="trend-card pick-bet-card tennis-play ${p.market === 'aces' ? 'is-aces' : ''}">
    <div class="pick-bet-head">
      <span class="pick-bet-type">${esc(TENNIS_TOUR_LABEL[p.tour] ?? p.tour)} · ${esc(market)}</span>
      <span class="pick-bet-book">${book}</span>
      <span class="pick-bet-price">${price}</span>
      <span class="pick-bet-stake">${esc(unitsLabel(p.units))}</span>
      ${p.conviction === 'high' ? '<span class="tennis-tag is-pick">★ Pixel\'s Pick</span>' : ''}
      ${tennisPickBadge(p)}
    </div>
    <div class="ufc-pick-body">
      <p class="ufc-pick-sel"><strong>${esc(p.selection)}</strong><small>${esc(p.a)} vs ${esc(p.b)} · ${esc(p.event ?? '')}${p.round ? ` · ${esc(p.round)}` : ''}${start ? ` · ${esc(start)}` : ''}</small></p>
      <p class="ufc-pick-conf">${confStars(p.stars)} <small>${esc(vs)}${p.edge != null ? ` · ${Math.round(p.edge * 100)} points of edge` : ''}</small></p>
      ${p.side && p.flags?.[p.side === 'a' ? 'b' : 'a']?.length ? `<p class="row-sub">Opponent flagged: ${tennisFlags(p.flags[p.side === 'a' ? 'b' : 'a'])}</p>` : ''}
      ${p.market === 'aces' && !Number.isFinite(p.american) ? '<p class="row-sub">No book on the board prices this aces line: it is the number the model clears at 80%+; take it at your book where the line sits at or under it.</p>' : ''}
      ${p.how ? `<p class="tennis-how"><b>How</b> ${esc(p.how)}</p>` : ''}
      ${tennisBookPrices(p.quotes, 'Every book when it posted')}
      ${p.actual ? `<p class="row-sub">Result: ${esc(p.actual)}</p>` : ''}
      <div class="tennis-actions">
        <button type="button" class="parlay-btn tennis-why" data-tennis-why="${esc(p.id)}" data-tennis-why-default="${full ? 'open' : 'shut'}" aria-expanded="${open}">${open ? 'Hide the why' : 'Why this play'}</button>
        ${tennisStatButtons(p.a, p.b)}
      </div>
      ${open ? `<ul class="tennis-why-list">${(p.why ?? []).map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    </div>
    ${p.link || p.bookId ? ticketSlipFoot({ type: 'straight', bookId: p.bookId, book: p.book, link: p.link, legs: [{ link: p.link }] }) : ''}
  </article>`;
}

const capFirst = (w) => (w ? w[0].toUpperCase() + w.slice(1) : w);
/** The two players' stat buttons: each opens Player search on that player (his lines at each number, his form, his matches). */
const tennisStatButtons = (a, b) => [a, b].filter(Boolean).map((n) => `<button type="button" class="parlay-btn tennis-stats" data-tennis-player="${esc(n)}" title="${esc(`${n}: lines, form and matches in Player search`)}">${esc(n.split(' ').at(-1))} stats</button>`).join('');
/** How sure a lean is, drawn: the read's chance as the bar, what the price asks for as the tick on it. */
function tennisConfBar(prob, implied, room = null) {
  const p = Math.round((prob ?? 0) * 100); const ask = Number.isFinite(implied) ? Math.round(implied * 100) : null;
  // The room as the read has it (the two rounded shares can differ from it by a point).
  const edge = ask == null ? null : Number.isFinite(room) ? Math.round(room * 100) : p - ask;
  return `<div class="tennis-conf" role="img" aria-label="${esc(`${p}% to land${ask != null ? `, the price asks for ${ask}%` : ''}`)}"><span class="tennis-conf-track"><span class="tennis-conf-fill" style="width:${p}%"></span>${ask != null ? `<span class="tennis-conf-ask" style="left:${ask}%"></span>` : ''}</span><span class="tennis-conf-text"><strong>${p}%</strong> to land${ask != null ? `<small> · the price asks ${ask}% · ${edge >= 0 ? '+' : ''}${edge} pts of room</small>` : ''}</span></div>`;
}
/**
 * One play's price at every book that has it, best first (2026-11-18:
 * "show the books pricing for plays ... so I can see what odds each book
 * has for, let's say, a moneyline"). Each book is named, the best price is
 * marked, and the user's own books stand out. A chip opens the line on the
 * book's slip where the feed gave a link for it, the book otherwise.
 */
function tennisBookPrices(quotes, label = 'Price at every book') {
  const list = [...(quotes ?? [])].filter((q) => q && Number.isFinite(q.american)).sort((x, y) => y.american - x.american);
  if (!list.length) return '';
  const mine = myBooks() ?? [];
  const chip = (q, i) => {
    const id = bookIdFor(q.bookId); const name = (id ? SPORTSBOOKS[id]?.name : null) ?? q.book ?? q.bookId ?? '';
    // A link with a blank left in it (a state, a stake) is not one to follow as it stands.
    const slip = q.link && !/[{}]/.test(q.link) ? q.link : null;
    const href = slip ?? (id ? SPORTSBOOKS[id]?.url : null);
    const own = mine.includes(q.bookId);
    const cls = `tennis-book${i === 0 && list.length > 1 ? ' is-best' : ''}${own ? ' is-mine' : ''}`;
    const title = `${name} ${formatAmerican(q.american)}${i === 0 && list.length > 1 ? ', the best price' : ''}${own ? ', one of your books' : ''}`;
    const inner = `${bookBadge(q.bookId, q.book)}<span class="tennis-book-name">${esc(name)}</span><b>${esc(formatAmerican(q.american))}</b>`;
    return href ? `<a class="${cls}" href="${escUrl(href)}" target="_blank" rel="noopener" title="${esc(title)}" data-price-link>${inner}</a>` : `<span class="${cls}" title="${esc(title)}">${inner}</span>`;
  };
  const count = list.length === 1 ? 'one book prices this' : `${list.length} books, best first${mine.some((b) => list.some((q) => q.bookId === b)) ? ', yours in bold' : ''}`;
  return `<div class="tennis-books"><span class="tennis-ways-h">${esc(label)} <small>${esc(count)}</small></span><div class="tennis-books-row">${list.map(chip).join('')}</div></div>`;
}
/** "Take it at this price or better" for a way to play a match: the shortest price that still leaves the read its room; "needs" when the price on the board is shorter than that. */
const tennisTakeAt = (a) => (Number.isFinite(a.playable) ? ` · ${Number.isFinite(a.american) && a.american < a.playable ? 'needs' : 'take it at'} ${esc(formatAmerican(a.playable))} or better` : '');
/** Another way to play a lean, as a line with its price (a slip link where the book gives one), its chance and its room; with `books`, its price at every book under it. */
const tennisWay = (a, books = false) => `<span class="tennis-way"><strong>${esc(a.short)}</strong>${Number.isFinite(a.american) ? pricePill(a.bookId, a.book, a.american, a.link) : ''}<small>${pct(a.prob)} to land · ${a.edge >= 0 ? '+' : ''}${Math.round(a.edge * 100)} pts${tennisTakeAt(a)}</small></span>${books ? tennisBookPrices(a.quotes, 'At every book') : ''}`;

/** A set line on a lean's side (2026-11-23: "set betting like winning 2-0 sets or -1.5 sets or +1.5 sets"): the line in a bettor's words, the price, the read's share against what the price asks, and a mark where that leaves room. */
const tennisSetLine = (a, books = false) => {
  const what = a.point === -1.5 ? 'to win 2-0' : a.point === 1.5 ? 'to win a set' : '';
  return `<span class="tennis-way"><strong>${esc(lastName(a.name))} ${a.point > 0 ? '+' : ''}${esc(String(a.point))} sets${what ? ` <small>${what}</small>` : ''}${a.value ? ' <span class="tennis-tag is-tracked" title="The read gives this more than the price asks for">Room</span>' : ''}</strong>${Number.isFinite(a.american) ? pricePill(a.bookId, a.book, a.american, a.link) : ''}<small>${pct(a.prob)} by the read · the price asks ${pct(a.implied)}${tennisTakeAt(a)}</small></span>${books ? tennisBookPrices(a.quotes, 'At every book') : ''}`;
};

/**
 * A match worth betting (2026-11-12: "who to lean and how, moneyline,
 * spread, to win a set, take straight or parlay ... add the why as
 * well"): the side, the play and its price, how sure the read is against
 * what the price asks, how to play it, the other ways to play the same
 * side, the why, and the buttons to each player's stats. `full` opens the
 * whole breakdown (Pixel's Picks); the Tennis tab shows the two lines that
 * carry it and opens the rest on a tap.
 */
function renderTennisLean(l, rank, { full = false } = {}) {
  const key = `lean:${l.matchId}`;
  const open = full ? tennisState.open[key] !== false : Boolean(tennisState.open[key]);
  const main = l.main;
  const start = Number.isFinite(l.commenceMs) ? tennisTimeFmt.format(new Date(l.commenceMs)) : '';
  const pair = l.how === 'parlay' ? (tennisState.data?.current?.suggestions ?? []).find((x) => x.legs?.[0]?.matchId === l.matchId) : null;
  const status = l.posted ? `<span class="tennis-tag is-tracked" title="On the record at the price it posted">Tracked · ${esc(unitsLabel(l.posted.units))}${Number.isFinite(l.posted.american) ? ` at ${esc(formatAmerican(l.posted.american))}` : ''}</span>` : l.note ? `<span class="tennis-tag">${esc(l.note)}</span>` : l.how === 'parlay' ? '<span class="tennis-tag">Parlay piece · not tracked alone</span>' : '';
  // The best price may sit at a book the user does not have: their own book's price for the same play, when one of theirs carries it.
  const mine = myBooks();
  const own = mine?.length && main.bookId && !mine.includes(main.bookId) ? [...(main.quotes ?? [])].filter((x) => mine.includes(x.bookId) && Number.isFinite(x.american)).sort((x, y) => y.american - x.american)[0] ?? null : null;
  const gist = [l.why?.[0], (l.why ?? []).find((w) => /which asks for/.test(w))].filter(Boolean);
  const rest = (l.why ?? []).filter((w) => !gist.includes(w));
  // The main play's price at every book is always on the card; the other plays' open on a tap.
  const booksKey = `books:${key}`;
  const booksOpen = Boolean(tennisState.open[booksKey]);
  const otherBooks = [...(l.alternates ?? []), ...(l.also ?? []), ...(l.setBetting ?? [])].some((a) => a.quotes?.length);
  return `<article class="trend-card pick-bet-card tennis-play tennis-lean ${l.conviction === 'high' ? 'is-high' : ''}" aria-label="${esc(`${rank ? `Number ${rank}: ` : ''}${main.short}`)}">
    <div class="pick-bet-head">
      ${rank ? `<span class="tennis-rank" title="Ranked by how likely it is to land">${rank}</span>` : ''}
      <span class="pick-bet-type">${esc(TENNIS_TOUR_LABEL[l.tour] ?? l.tour)} · ${l.side ? `Lean ${esc(l.name)}` : 'No side: the number'}</span>
      <span class="pick-bet-book">${main.bookId ? `${bookBadge(main.bookId, main.book)}${esc(main.book ?? '')}` : ''}</span>
      <span class="pick-bet-price">${Number.isFinite(main.american) ? esc(formatAmerican(main.american)) : ''}</span>
      <span class="pick-bet-stake">${l.how === 'straight' ? `${esc(unitsLabel(l.units))} straight` : 'parlay leg'}</span>
      ${l.conviction === 'high' ? '<span class="tennis-tag is-pick">★ Pixel\'s Pick</span>' : l.thin ? '<span class="tennis-tag" title="No serve numbers on file for a player: the price moved by form alone">Thin read</span>' : ''}
    </div>
    <div class="ufc-pick-body">
      <p class="ufc-pick-sel"><strong>${esc(main.short)}</strong><small>${esc(l.a)} vs ${esc(l.b)} · ${esc(l.event ?? '')}${l.round ? ` · ${esc(l.round)}` : ''}${start ? ` · ${esc(start)}` : ''}</small></p>
      ${tennisConfBar(main.prob, main.implied, main.edge)}
      <p class="tennis-how"><b>How to play it</b> ${esc(l.howText)} ${status}</p>
      ${Number.isFinite(main.playable) ? `<p class="tennis-how tennis-take"><b>Take it at</b> <strong>${esc(formatAmerican(main.playable))} or better</strong> <small class="row-sub">${l.how === 'straight' && main.playable === (tennisState.data?.bar?.straightFloor ?? -250) ? 'shorter than that it is a parlay piece, not a straight play' : 'a shorter price leaves the read no room'}</small></p>` : ''}
      ${own ? `<p class="tennis-how"><b>At your book</b> ${pricePill(own.bookId, own.book, own.american, own.link)} <small class="row-sub">asks ${pct(impliedProb(own.american))}, ${main.prob - impliedProb(own.american) >= 0 ? '+' : ''}${Math.round((main.prob - impliedProb(own.american)) * 100)} pts of room</small></p>` : ''}
      ${tennisBookPrices(main.quotes, `${main.short} at every book`)}
      ${pair ? `<p class="tennis-how"><b>Parlay it</b> with ${esc(pair.legs.slice(1).map((x) => x.short).join(' and '))}: ${esc(formatAmerican(pair.american))} at ${esc(pair.book)}, ${pct(pair.prob)} to land</p>` : ''}
      ${l.opponentFlags?.length ? `<p class="row-sub">${esc(l.opponent ?? 'Opponent')} flagged: ${tennisFlags(l.opponentFlags)}</p>` : ''}
      <ul class="tennis-why-list is-gist">${gist.map((w) => `<li>${esc(capFirst(w))}</li>`).join('')}${open ? rest.map((w) => `<li>${esc(capFirst(w))}</li>`).join('') : ''}</ul>
      ${l.alternates?.length ? `<div class="tennis-ways"><span class="tennis-ways-h">Other ways to play ${esc(l.name ?? 'it')}</span>${l.alternates.map((a) => tennisWay(a, booksOpen)).join('')}</div>` : ''}
      ${l.also?.length ? `<div class="tennis-ways"><span class="tennis-ways-h">Also on this match</span>${l.also.map((a) => tennisWay(a, booksOpen)).join('')}</div>` : ''}
      ${l.setBetting?.length ? `<div class="tennis-ways tennis-setbet"><span class="tennis-ways-h">Set betting on ${esc(lastName(l.name))} <small>the set spread, both ways</small></span>${l.setBetting.map((a) => tennisSetLine(a, booksOpen)).join('')}</div>` : ''}
      <div class="tennis-actions">
        ${rest.length ? `<button type="button" class="parlay-btn tennis-why" data-tennis-why="${esc(key)}" data-tennis-why-default="${full ? 'open' : 'shut'}" aria-expanded="${open}">${open ? 'Hide the full read' : 'The full read'}</button>` : ''}
        ${otherBooks ? `<button type="button" class="parlay-btn tennis-why" data-tennis-why="${esc(booksKey)}" data-tennis-why-default="shut" aria-expanded="${booksOpen}">${booksOpen ? 'Hide the other plays\' books' : 'Every book on the other plays'}</button>` : ''}
        ${tennisStatButtons(l.a, l.b)}
      </div>
    </div>
    ${main.link || main.bookId ? ticketSlipFoot({ type: 'straight', bookId: main.bookId, book: main.book, link: main.link, legs: [{ link: main.link }] }) : ''}
  </article>`;
}

/** A parlay suggestion in the user's own words for one ("take Taylor Fritz ML and parlay it with Jessica Pegula"): the legs, the price together at one book, the chance, the why, and one link for the slip where the book takes a list. */
function renderTennisSuggestion(x) {
  return `<article class="trend-card pick-bet-card tennis-play tennis-suggest" aria-label="${esc(x.text)}">
    <div class="pick-bet-head">
      <span class="pick-bet-type">Parlay suggestion</span>
      <span class="pick-bet-book">${bookBadge(x.bookId, x.book)}${esc(x.book ?? '')}</span>
      <span class="pick-bet-price">${esc(formatAmerican(x.american))}</span>
      <span class="pick-bet-stake">not tracked</span>
    </div>
    <div class="ufc-pick-body">
      <p class="ufc-pick-sel"><strong>${esc(x.text)}</strong></p>
      <div class="tennis-legs">${(x.legs ?? []).map((l) => `<div class="tennis-leg"><span><strong>${esc(l.short)}</strong> <small>${esc(formatAmerican(l.american))} · ${pct(l.prob)} · ${esc(l.a)} vs ${esc(l.b)}</small></span></div>`).join('')}</div>
      ${tennisConfBar(x.prob, x.implied, x.edge)}
      <ul class="tennis-why-list is-gist">${(x.why ?? []).map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
    </div>
    ${ticketSlipFoot({ type: 'parlay', bookId: x.bookId, book: x.book, link: null, legs: (x.legs ?? []).map((l) => ({ link: l.link })) })}
  </article>`;
}

/** Today's leans in the tours shown, the most likely first; and the suggestions whose every leg is among them. */
function tennisLeansShown() {
  const cur = tennisState.data?.current;
  const now = Date.now();
  const leans = (cur?.leans ?? []).filter((l) => tennisState.tours.has(l.tour) && l.commenceMs > now);
  const ids = new Set(leans.map((l) => l.matchId));
  const suggestions = (cur?.suggestions ?? []).filter((x) => (x.legs ?? []).every((l) => ids.has(l.matchId)));
  return { leans, suggestions };
}

/**
 * Tennis below the tours (2026-11-27, the owner, on a sportsbook's list of
 * Challenger and ITF matches: "I'd like all the matches to have a lean
 * unless it's a truly unpredictable match"): every Challenger and ITF
 * singles match FanDuel lists, by tournament, each with its call
 * (worker/src/tennis-lower.js). Every match is researched (2026-11-29, the
 * owner: "find the edge on each match and post those leans ... filter out
 * those pick'em matches"): both players' results, who they beat, the
 * surface, the week so far, set against the price. A lean is a match
 * where that finds an edge the price leaves room on (a missed price, off since the first back-test, is the other kind);
 * a pick'em has none, and every match with none says why. Never tracked,
 * never in the day's units; the leans keep a tally of their own.
 */
/**
 * The favourites parlays on the Tennis tab (2026-11-30, the owner: "I want them in the app too"). The pre-game channel's slate can
 * carry up to two a night (worker/src/discord-pregame.js favouriteParlays): two or three favourites the research agrees with and the
 * price already charges for, on one FanDuel ticket over +100, a quarter unit. Here they are as they were posted, under the same
 * words ("no edge found"), each leg with how it went, and their own count beside the leans', never mixed into it.
 */
function renderTennisFavourites() {
  const f = tennisState.data?.favourites;
  const list = (f?.parlays ?? []).filter((p) => Array.isArray(p.legs) && p.legs.length);
  const t = f?.tally;
  if (!list.length && !(t && t.wins + t.losses + (t.voids ?? 0))) return '';
  const mark = (r) => (r === 'win' ? '<span class="tennis-fav-mark is-win" aria-label="won">✓</span>' : r === 'loss' ? '<span class="tennis-fav-mark is-loss" aria-label="lost">✗</span>' : r ? '<span class="tennis-fav-mark" aria-label="void">–</span>' : '');
  const card = (p) => {
    const state = p.result === 'win' ? `Won · ${signedUnits(p.net ?? 0)}u` : p.result === 'loss' ? `Lost · ${signedUnits(p.net ?? 0)}u` : p.result ? 'Void · stake returned' : 'Open';
    return `<div class="tennis-fav ${p.result ? `is-${esc(p.result)}` : ''}">
      <div class="tennis-fav-head"><strong>${p.legs.length}-leg parlay</strong><span class="tennis-fav-price">${esc(formatAmerican(p.american))}</span><span class="tennis-fav-units">${esc(String(p.units))}u</span><span class="tennis-fav-state">${esc(state)}</span></div>
      <ul class="tennis-fav-legs">${p.legs.map((l) => `<li>${mark(l.result)}<span><strong>${esc(l.name)}</strong>${l.how ? ` ${esc(l.how)}` : ''} over ${esc(l.opponent)} <b>${esc(formatAmerican(l.american))}</b><small>${l.event ? `${esc(l.event)} · ` : ''}${l.start ? esc(tennisTimeFmt.format(new Date(l.start))) : ''}${Number.isFinite(l.ml) ? ` · moneyline ${esc(formatAmerican(l.ml))}` : ''}${l.actual ? ` · ${esc(l.actual)}` : ''}</small></span></li>`).join('')}</ul>
      ${p.link ? `<a class="parlay-btn is-slip tennis-fav-go" href="${escUrl(p.link)}" target="_blank" rel="noopener">Add all ${p.legs.length} legs at ${esc(p.book ?? 'FanDuel')} ↗</a>` : ''}
    </div>`;
  };
  const count = t && t.wins + t.losses + (t.voids ?? 0) ? `<p class="row-sub tennis-fav-tally"><b>Favourites parlays so far</b> ${t.wins}-${t.losses}${t.voids ? `-${t.voids}` : ''}, ${esc(signedUnits(t.units ?? 0))}u. Counted apart from the leans.</p>` : '';
  return `<section class="tennis-favs" aria-label="Favourites parlays">
    <h4 class="tennis-lower-h">Favourites parlays <small>no edge found</small></h4>
    <p class="row-sub">Two or three favourites our research agrees with, on one ticket for a quarter unit. The price already accounts for each of them: this is a bigger price, not a better bet. No leg is priced shorter than -250: a heavier favourite is on the ticket to win 2-0 or on the game spread, or left off.</p>
    ${count}
    ${list.map(card).join('')}
  </section>`;
}

function renderTennisLower() {
  const lower = tennisState.data?.lower;
  if (!tennisState.tiers.size) return '';
  const all = (lower?.matches ?? []).filter((m) => tennisState.tiers.has(tennisTierChip(m)) && m.start > Date.now());
  const t = lower?.tally;
  const graded = ['research', 'straight', 'parlay', 'short'].reduce((n, k) => n + (t?.[k]?.wins ?? 0) + (t?.[k]?.losses ?? 0), 0);
  const which = [...tennisState.tiers].map((k) => TENNIS_TIER_LABEL[k]).join(' and ');
  if (!all.length && !graded) return `<h3 class="tennis-h3">${esc(which)}</h3><p class="empty">No ${esc(which)} match is listed in the next day and a half.</p>`;
  // The leans, the strongest first: a clear edge to take alone, then a missed price, then a parlay piece; inside each by how much the read gives over the price.
  const rank = (m) => (m.call.how === 'straight' ? (m.call.find === 'price' ? 1 : 0) : 2);
  const leans = all.filter((m) => m.call?.kind === 'lean').sort((x, y) => rank(x) - rank(y) || (y.call.edge ?? -1) - (x.call.edge ?? -1) || y.call.share - x.call.share || x.start - y.start);
  const rankTag = (r) => (r ? `#${r.rank}` : 'not listed');
  const row = (m, { withComp = false } = {}) => {
    const c = m.call ?? {}; const key = `lower:${m.id}`; const open = Boolean(tennisState.open[key]);
    const lean = c.kind === 'lean';
    const prices = m.ml ? `${formatAmerican(m.ml.a)} / ${formatAmerican(m.ml.b)}` : '';
    const ranks = c.ranks && (c.ranks.a || c.ranks.b) ? `${rankTag(c.ranks.a)} v ${rankTag(c.ranks.b)}` : '';
    const read = c.basis === 'research' ? `${pct(c.share)} by the read <span class="tennis-lower-split">research ${pct(c.model)} · price ${pct(c.market)}</span>` : `${pct(c.share ?? 0)} by the price`;
    const how = c.how === 'straight' ? 'a read, not a play' : 'a read, too short alone';
    const found = c.find === 'price' ? `<span class="tennis-tag is-tracked" title="The book has this player a clear underdog and the research makes the match near even">Missed price +${Math.round((c.edge ?? 0) * 100)}</span>` : `<span class="tennis-tag is-tracked" title="The research has this player clear of a coin flip, and the read gives more than the price asks for">Edge +${Math.round((c.edge ?? 0) * 100)}</span>`;
    const call = lean
      ? `<span class="tennis-lower-call"><b>Lean</b> <strong>${esc(c.name)}</strong> ${pricePill('fanduel', 'FanDuel', c.american, c.link)}${found} <small>${read} · ${how}</small></span>`
      : `<span class="tennis-lower-call is-none"><b>No lean</b> <small>${esc(c.text ?? 'No price up yet')}</small></span>`;
    return `<div class="tennis-lower-row ${lean ? 'is-lean' : ''}">
      <span class="tennis-lower-match"><strong>${esc(m.a)} vs ${esc(m.b)}</strong><small>${withComp ? `${esc(m.comp ?? '')} · ` : ''}${esc(tennisTimeFmt.format(new Date(m.start)))}${ranks ? ` · ${esc(ranks)}` : ''}${prices ? ` · ${esc(prices)}` : ''}</small></span>
      ${call}
      ${c.why?.length ? `<button type="button" class="parlay-btn tennis-why" data-tennis-why="${esc(key)}" data-tennis-why-default="shut" aria-expanded="${open}">${open ? 'Hide' : 'Why'}</button>` : ''}
      ${open && c.why?.length ? `<ul class="tennis-why-list">${c.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    </div>`;
  };
  const comps = [];
  for (const m of all) { let g = comps.find((x) => x.comp === m.comp); if (!g) { g = { comp: m.comp, rows: [] }; comps.push(g); } g.rows.push(m); }
  const s = t?.straight ?? { wins: 0, losses: 0, units: 0 }; const p = t?.parlay ?? { wins: 0, losses: 0 }; const w = t?.short ?? { wins: 0, losses: 0 };
  const r = t?.research ?? { wins: 0, losses: 0, units: 0 }; const mp = t?.missed ?? { wins: 0, losses: 0, units: 0 };
  // The researched leans are the record now; the leans made off the price and the ranking before them are said apart, as what they were.
  const now = r.wins + r.losses ? `${r.wins}-${r.losses}, ${signedUnits(r.units ?? 0)}u at a unit each${mp.wins + mp.losses ? ` (missed prices ${mp.wins}-${mp.losses}, ${signedUnits(mp.units ?? 0)}u)` : ''}` : 'none graded yet';
  const before = [s.wins + s.losses ? `${s.wins}-${s.losses} taken alone, ${signedUnits(s.units ?? 0)}u` : '', p.wins + p.losses ? `${p.wins}-${p.losses} as parlay pieces` : '', w.wins + w.losses ? `${w.wins}-${w.losses} priced as all but won` : ''].filter(Boolean);
  const tally = graded ? `<p class="row-sub tennis-lower-tally"><b>The researched leans so far</b> ${esc(now)}.${before.length ? ` Before the research, the leans off the price went ${esc(before.join(' · '))}.` : ''} A result is read from the draw: the player listed in the next round went through, so a final is never counted.</p>` : '';
  const researched = all.filter((m) => m.call?.basis === 'research').length;
  const note = `Every match is researched: both players' recent results, who they beat and lost to, their record on the surface, the week so far and the head to head, set against the price. A lean is listed only where that finds a player clear of a coin flip at a price that leaves room. It can be the favourite or the underdog. A pick'em gets no lean, and neither does a price that already charges for the edge. These are reads, not plays: since December 21 they carry no units and are not posted as calls, because their record has not beaten the price.`;
  const list = tennisState.lowerLeans
    ? (leans.length ? `<section class="tennis-lower" aria-label="Leans, the strongest first">${leans.map((m) => row(m, { withComp: true })).join('')}</section>` : '<p class="empty">No match with a lean right now. Every match shows the reason.</p>')
    : comps.map((g) => `<section class="tennis-lower" aria-label="${esc(g.comp ?? 'Tournament')}"><h4 class="tennis-lower-h">${esc(g.comp ?? 'Tournament')} <small>${g.rows.length} match${g.rows.length === 1 ? '' : 'es'}</small></h4>${g.rows.map((m) => row(m)).join('')}</section>`).join('');
  return `<h3 class="tennis-h3">${esc(which)} <small>${all.length} match${all.length === 1 ? '' : 'es'} to come · ${researched} researched · ${leans.length} lean${leans.length === 1 ? '' : 's'}${lower?.at ? ` · prices read ${esc(ago(lower.at))}` : ''}</small></h3>
    <p class="row-sub tennis-bar">${esc(note)} Tap Why for the deep dive on any match.</p>
    ${tally}
    ${renderTennisFavourites()}
    ${all.length ? `<div class="tennis-actions tennis-lower-pick"><button type="button" class="parlay-btn" data-tennis-lower="leans" aria-pressed="${tennisState.lowerLeans}">Leans, best first (${leans.length})</button><button type="button" class="parlay-btn" data-tennis-lower="all" aria-pressed="${!tennisState.lowerLeans}">Every match (${all.length})</button></div>` : ''}
    ${list}`;
}

function renderTennis() {
  if (!el.tennisBody) return;
  const d = tennisState.data;
  if (!d) { el.tennisBody.innerHTML = '<p class="empty">The tennis board has not been read yet.</p>'; return; }
  const { leans, suggestions } = tennisLeansShown();
  // The plays on the record today that no lean card above already carries: the day's parlay, the aces, and whatever has started or settled.
  const onCards = new Set(leans.map((l) => l.posted?.id).filter(Boolean));
  const plays = (d.current?.plays ?? []).filter((p) => (p.tour === 'both' || tennisState.tours.has(p.tour)) && !onCards.has(p.id)).sort((a, b) => (a.market === 'ml_parlay' ? -1 : 0) - (b.market === 'ml_parlay' ? -1 : 0) || (a.commenceMs ?? 0) - (b.commenceMs ?? 0));
  const allPlays = d.current?.plays ?? [];
  const reads = Object.entries(d.current?.reads ?? {}).map(([id, r]) => ({ id, ...r, tour: id.split(':')[0] })).filter((r) => tennisState.tours.has(r.tour)).sort((a, b) => Date.parse(a.start ?? 0) - Date.parse(b.start ?? 0));
  const rec = d.record ?? { wins: 0, losses: 0, pushes: 0, units: 0, roi: null, risked: 0 };
  const chips = ['atp', 'wta'].map((t) => { const n = (d.current?.leans ?? []).filter((l) => l.tour === t && l.commenceMs > Date.now()).length; const on = tennisState.tours.has(t); return `<button type="button" class="league-chip is-sport ${on ? 'is-active' : ''}" data-tennis-tour="${t}" aria-pressed="${on}">${sportIcon(t)}<span class="league-chip-label">${TENNIS_TOUR_LABEL[t]}</span><small class="live-league-n">${n}</small>${chipTick(on)}</button>`; }).join('')
    + ['challenger', 'itf'].map((k) => { const n = (d.lower?.matches ?? []).filter((m) => tennisTierChip(m) === k && m.call?.kind === 'lean' && m.start > Date.now()).length; const on = tennisState.tiers.has(k); return `<button type="button" class="league-chip is-sport ${on ? 'is-active' : ''}" data-tennis-tier="${k}" aria-pressed="${on}">${sportIcon('tennis')}<span class="league-chip-label">${TENNIS_TIER_LABEL[k]}</span><small class="live-league-n">${n}</small>${chipTick(on)}</button>`; }).join('');
  // With both tours' chips off the tab is the Challenger and ITF board alone.
  const toursOn = tennisState.tours.size > 0;
  const bar = d.bar ?? {};
  const barNote = `Only the matches worth a bet are listed, the likeliest play first. Every match on the card is read for form, fatigue, a recent retirement, play style and the surface, then set against the best price on the board. A side is a lean when the read gives it ${Math.round((bar.leanProb ?? 0.55) * 100)}%+ and the price asks for ${Math.round((bar.leanEdge ?? 0.02) * 100)}+ points less, never a player flagged for injury or fatigue. A match with no serve numbers on file for a player is a thin read: the moneyline only, half a unit, listed last and not tracked. ${bar.straightFloor ?? -250} or longer is played straight and tracked, half a unit to two by its chance; shorter is a parlay piece. ${Math.round((bar.convictionProb ?? 0.74) * 100)}%+ with ${Math.round((bar.convictionEdge ?? 0.07) * 100)}+ points of room is a Pixel's Pick. ${bar.maxUnits ?? 5} units a day at most.`;
  const readWhen = d.current?.refreshedAt ? `read ${ago(d.current.refreshedAt)}` : 'not read today yet';
  const worth = reads.filter((r) => !r.passed).length;
  const readsHtml = reads.length ? `<details class="tennis-reads" ${tennisState.reads ? 'open' : ''}><summary>Every match read today <small>${reads.length}, ${worth} worth a bet</small></summary><div class="tennis-reads-list">${reads.map((r) => `<div class="tennis-read ${r.passed ? '' : 'is-play'}"><strong>${esc(r.a)} vs ${esc(r.b)}</strong><small>${esc(TENNIS_TOUR_LABEL[r.tour] ?? r.tour)} · ${esc(r.event ?? '')}${r.round ? ` · ${esc(r.round)}` : ''}${r.start ? ` · ${esc(tennisTimeFmt.format(new Date(r.start)))}` : ''}</small><span class="row-sub">${r.pMarket != null ? `market ${Math.round(Math.max(r.pMarket, 1 - r.pMarket) * 100)}% on the favourite${r.pModel != null ? `, the model ${Math.round(Math.max(r.pModel, 1 - r.pModel) * 100)}% on ${esc(r.pModel >= 0.5 ? r.a : r.b)}` : ''}${r.thin ? ' (form only: no serve numbers on file)' : ''} · ${esc(String(r.meanGames))} games expected · straight sets ${Math.round((r.straightSets ?? 0) * 100)}% · ` : ''}${esc(r.passed ?? (r.lean ? `the lean: ${r.lean}` : 'a play posted'))}</span>${r.flags && (r.flags.a?.length || r.flags.b?.length) ? `<span class="row-sub">${r.flags.a?.length ? `${esc(r.a)}: ${tennisFlags(r.flags.a)} ` : ''}${r.flags.b?.length ? `${esc(r.b)}: ${tennisFlags(r.flags.b)}` : ''}</span>` : ''}${r.form ? `<span class="row-sub tennis-form">${esc(r.form.a)} · ${esc(r.form.b)}</span>` : ''}</div>`).join('')}</div></details>` : '';
  // A week whose only event the books do not carry (a 125 in the off-season): every match is on the card and none has a price to set a read against.
  const unpriced = reads.filter((r) => r.pMarket == null);
  const events = [...new Set(unpriced.map((r) => r.event).filter(Boolean))];
  const noStats = unpriced.filter((r) => /no serve numbers/.test(r.passed ?? '')).length;
  const empty = reads.length && unpriced.length === reads.length ? `<p class="empty">${reads.length} match${reads.length === 1 ? '' : 'es'} on the card${events.length ? ` (${esc(events.slice(0, 2).join(', '))})` : ''} and no book the site reads has a price on any of them${noStats ? `, and ${noStats === reads.length ? 'every one' : noStats} of them ${noStats === 1 || noStats === reads.length ? 'has' : 'have'} a player with no serve numbers on file` : ''}. A lean is the read set against a price, so there is none to make today. The card is read again every quarter hour, and the leans return with the next event the books carry.</p>` : `<p class="empty">${reads.length ? `${reads.length} match${reads.length === 1 ? '' : 'es'} read, none worth a bet at the price right now. The board is read again every quarter hour until the first ball; each match and why it was passed is listed below.` : d.slate?.length ? 'The matches of the day are listed but not read yet: the board is still on its way.' : 'No ATP or WTA singles on the card today.'}</p>`;
  // With the tours' chips off the headline counts the board below them.
  const lowerLeans = (d.lower?.matches ?? []).filter((m) => tennisState.tiers.has(tennisTierChip(m)) && m.call?.kind === 'lean' && m.start > Date.now()).length;
  const headline = toursOn && leans.length ? `${leans.length} match${leans.length === 1 ? '' : 'es'} worth betting` : lowerLeans ? `${lowerLeans} lean${lowerLeans === 1 ? '' : 's'} below the tours` : 'No match worth betting right now';
  // A week with nothing to lean on the tours (the off-season) leads with the board below them, so its leans are not under a page of the tours' notes.
  const lowerFirst = toursOn && !leans.length && !plays.length && lowerLeans > 0;
  const lowerHtml = renderTennisLower();
  el.tennisBody.innerHTML = `<div class="live-top"><span class="live-count ${leans.length || lowerLeans ? 'is-on' : ''}">${headline}</span><span class="row-sub">${esc(tennisDayFmt.format(new Date()))} · ${esc(readWhen)} · ${esc(String(d.unitsToday ?? allPlays.length))} of ${esc(String(bar.maxUnits ?? 5))} units placed · record ${rec.wins}-${rec.losses}${rec.pushes ? `-${rec.pushes}` : ''}, ${esc(signedUnits(rec.units ?? 0))} units</span></div>
    <div class="live-books-pick live-leagues-pick" role="group" aria-label="Tours">${chips}</div>
    ${lowerFirst ? lowerHtml : ''}
    ${toursOn ? `${lowerFirst ? '<h3 class="tennis-h3">ATP and WTA</h3>' : ''}<p class="row-sub tennis-bar">${esc(barNote)}</p>
    ${leans.length ? leans.map((l, i) => renderTennisLean(l, i + 1)).join('') : empty}
    ${suggestions.length ? `<h3 class="tennis-h3">Parlay it <small>the leans together, priced at one book</small></h3>${suggestions.map(renderTennisSuggestion).join('')}` : ''}
    ${plays.length ? `<h3 class="tennis-h3">On the record today <small>the day's parlay, aces, and plays already under way or settled</small></h3>${plays.map(renderTennisPlay).join('')}` : ''}` : ''}
    ${lowerFirst ? '' : lowerHtml}
    ${toursOn ? readsHtml : ''}`;
}

/** The Pixel's Picks tab under its Tennis chip: today's plays as cards, the record, the days. */
function renderTennisPicksTab() {
  const d = tennisState.data;
  if (!d) {
    if (tennisState.loading) showLoading(el.trendPicksStatus, 'Reading the tennis board…');
    else el.trendPicksStatus.textContent = 'The tennis board has not been read yet.';
    el.trendPicksBody.innerHTML = ''; if (el.trendPicksRecord) el.trendPicksRecord.innerHTML = ''; if (el.trendPicksGraph) el.trendPicksGraph.innerHTML = ''; if (el.trendPicksHistory) el.trendPicksHistory.innerHTML = '';
    if (!tennisState.loading) loadTennis();
    return;
  }
  const plays = [...(d.current?.plays ?? [])].sort((a, b) => (a.market === 'ml_parlay' ? -1 : 0) - (b.market === 'ml_parlay' ? -1 : 0) || (a.commenceMs ?? 0) - (b.commenceMs ?? 0));
  const bar = d.bar ?? {};
  el.trendPicksStatus.textContent = plays.length
    ? `${plays.length} tennis play${plays.length === 1 ? '' : 's'} today · ${d.unitsToday ?? plays.length} of ${bar.maxUnits ?? 5} units · read ${d.current?.refreshedAt ? ago(d.current.refreshedAt) : 'today'}`
    : `No tennis play today yet: the board is read every quarter hour; a play posts only where the model clears the bar.`;
  const picks = tennisPixelPicks(); const pickIds = new Set(picks.map((x) => x.play.id));
  const others = plays.filter((p) => !pickIds.has(p.id));
  el.trendPicksBody.innerHTML = `${picks.length ? `<h3 class="tennis-h3">Tennis Pixel's Picks <small>high conviction</small></h3>${picks.map(renderTennisPixelPick).join('')}` : ''}${others.length ? `${picks.length ? '<h3 class="tennis-h3">The other tracked plays <small>leans, the parlay, aces</small></h3>' : ''}${others.map((p) => renderTennisPlay(p)).join('')}` : ''}` || `<p class="empty">${Object.keys(d.current?.reads ?? {}).length ? `${Object.keys(d.current.reads).length} matches read, none with a leg the model likes at the price yet.` : 'No ATP or WTA singles read yet today.'}</p>`;
  const rec = d.record ?? { wins: 0, losses: 0, pushes: 0, units: 0, roi: null, risked: 0 };
  const line = (r) => `${r.wins}-${r.losses}${r.pushes ? `-${r.pushes}` : ''} <small>${esc(signedUnits(r.units ?? 0))}u</small>`;
  if (el.trendPicksRecord) el.trendPicksRecord.innerHTML = `<p class="pick-record">${rec.wins}-${rec.losses}${rec.pushes ? `-${rec.pushes}` : ''} <small>${esc(signedUnits(rec.units ?? 0))} units · ${esc(roiText(rec.roi))} on ${rec.risked ?? 0} risked, half a unit to two by confidence · ATP ${line(d.byTour?.atp ?? rec)} · WTA ${line(d.byTour?.wta ?? rec)}</small></p>`;
  if (el.trendPicksGraph) el.trendPicksGraph.innerHTML = '';
  const days = (d.history ?? []).filter((r) => (r.plays ?? []).length);
  if (el.trendPicksHistory) el.trendPicksHistory.innerHTML = days.length ? days.map((r) => `<div class="pick-day"><h3>${esc(tennisDayFmt.format(new Date(`${r.date}T12:00:00Z`)))}</h3>${r.plays.map((p) => `<div class="pick-hist-row"><span><strong>${esc(p.selection)}</strong> <small>${esc(p.tour === 'both' ? 'ATP + WTA' : TENNIS_TOUR_LABEL[p.tour] ?? p.tour)} · ${p.market === 'ml_parlay' ? `${(p.legs ?? []).length} legs` : `${esc(p.a)} vs ${esc(p.b)}`}${Number.isFinite(p.american) ? ` · ${esc(formatAmerican(p.american))}` : ''}</small></span>${tennisPickBadge(p)}</div>`).join('')}</div>`).join('') : '<p class="empty">No tennis play has posted yet.</p>';
}

/** The Pixel's Picks tab's tennis section: its own record, by tour and by market, and the plays by day. */
function renderTennisLedger() {
  if (!el.trendPicksTennis) return;
  // The All view carries the tennis picks and the board's tennis row, so it is drawn again too once the tennis read lands.
  if (trendPicksState.filter === 'tennis' || trendPicksState.filter === 'all') renderTrendPicks();
  const d = tennisState.data;
  if (!d) { el.trendPicksTennis.innerHTML = ''; return; }
  const rec = d.record;
  const days = (d.history ?? []).filter((r) => (r.plays ?? []).length);
  const line = (r) => `${r.wins}-${r.losses}${r.pushes ? `-${r.pushes}` : ''} <small>${esc(signedUnits(r.units ?? 0))}u</small>`;
  const byMarket = Object.entries(d.byMarket ?? {}).filter(([, r]) => r.wins + r.losses + r.pushes > 0);
  el.trendPicksTennis.innerHTML = `<h2 class="pick-h2">Tennis <small>tracked apart, half a unit to two by confidence</small></h2>
    <p class="pick-record">${rec.wins}-${rec.losses}${rec.pushes ? `-${rec.pushes}` : ''} <small>${esc(signedUnits(rec.units ?? 0))} units · ${esc(roiText(rec.roi))} on ${rec.risked ?? 0} risked · ATP ${line(d.byTour?.atp ?? rec)} · WTA ${line(d.byTour?.wta ?? rec)}</small></p>
    ${byMarket.length ? `<p class="row-sub">${byMarket.map(([k, r]) => `${esc(d.markets?.[k] ?? k)} ${r.wins}-${r.losses}`).join(' · ')}</p>` : ''}
    ${days.length ? days.map((r) => `<div class="pick-day"><h3>${esc(tennisDayFmt.format(new Date(`${r.date}T12:00:00Z`)))}</h3>${r.plays.map((p) => `<div class="pick-hist-row"><span><strong>${esc(p.selection)}</strong> <small>${esc(p.tour === 'both' ? 'ATP + WTA' : TENNIS_TOUR_LABEL[p.tour] ?? p.tour)} · ${p.market === 'ml_parlay' ? `${(p.legs ?? []).length} legs` : `${esc(p.a)} vs ${esc(p.b)}`}${Number.isFinite(p.american) ? ` · ${esc(formatAmerican(p.american))}` : ''}</small></span>${tennisPickBadge(p)}</div>`).join('')}</div>`).join('') : '<p class="empty">No tennis play has posted yet.</p>'}`;
}

/* ---------------------------------------------------------------- */
/* Slip Check: a bet slip in, every leg's hit rates and the ticket's grade out (docs/slip-check.js) */
/* ---------------------------------------------------------------- */
/* 2026-11-06: "importing slips where a user can upload a bet and the app
   analyzes the percentage of each leg on its last 5, 10, 20 game hit rate
   and H2H, scores each leg 0-100 on confidence, an overall rating for the
   parlay ... lotto tickets ... suggestions: drop a leg or move the line".
   The image route is the worker's slip reader (worker/src/slip-vision.js,
   the same one Tail or Fade uses, with its daily allowance); the text
   route is docs/slip-check.js's parser. The legs are read against the
   Trends rows' game logs, a player's log from the Players tab when the
   player is off the board, the tennis legs, and the slate's prices for
   team lines. */
const SLIP_LEAGUES = ['basketball_nba', 'americanfootball_nfl', 'icehockey_nhl', 'soccer'];
const slipState = { legs: [], combinedAmerican: null, imageName: null, busy: false, result: null, open: {}, data: { trends: {}, context: {}, trendsAt: 0, playerIndex: {}, playerLogs: {}, tennisLegs: null, tennisAt: 0 }, quota: null, type: null, pendingImage: null };
/** The ticket type: one at a time, none until the user picks (the check waits for it). */
function renderSlipType() {
  document.querySelectorAll('[data-slip-type]').forEach((b) => { const on = b.dataset.slipType === slipState.type; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on)); });
  const note = document.getElementById('slipTypeNote');
  if (note) note.textContent = slipState.type ? SLIP_TICKET_TYPES[slipState.type].blurb : 'Pick one. The grade and the advice change with it: a builder is held to a strict bar, a regular ticket gets a leg or two trimmed, a lotto gets its one soft leg named.';
  document.getElementById('slipTypes')?.classList.toggle('is-missing', false);
}
/** No type chosen: say so, point at the chips, and remember the legs for when one is picked. */
function slipNeedsType() {
  if (slipState.type) return false;
  slipSay('Pick the ticket type first: Builder, Regular or Lotto. The check runs as soon as you choose.');
  document.getElementById('slipTypes')?.classList.add('is-missing');
  document.getElementById('slipTypes')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return true;
}
document.getElementById('slipTypes')?.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-slip-type]'); if (!chip) return;
  slipState.type = chip.dataset.slipType;
  renderSlipType();
  if (slipState.legs.length) slipRun(); else if (slipState.pendingImage) { const f = slipState.pendingImage; slipState.pendingImage = null; slipHandleImage(f); }
});

function renderSlipQuota(q) {
  slipState.quota = q;
  if (!el.slipQuota) return;
  if (!q || !Number.isFinite(q.limit)) { el.slipQuota.textContent = ''; return; }
  const left = Math.max(0, (q.limit ?? 0) - (q.used ?? 0));
  el.slipQuota.textContent = q.owner ? 'Slip reads: no daily limit on this account.' : `${left} of ${q.limit} slip image reads left today${q.authenticated === false ? ' (sign in for more)' : ''}; pasted text is never limited.`;
}
async function loadSlipQuota() {
  if (!CONFIG.WORKER_URL || !el.slipQuota) return;
  try { const res = await fetch(new URL('/tail-fade/quota', CONFIG.WORKER_URL), { headers: { Accept: 'application/json', ...authHeader() } }); if (res.ok) renderSlipQuota(await res.json()); } catch { /* the allowance is a courtesy */ }
}
const slipSay = (text) => { if (el.slipStatus) el.slipStatus.textContent = text; };

/** A screenshot or photo through the worker's slip reader, then the check. */
async function slipHandleImage(file) {
  if (!file || slipState.busy) return;
  if (!String(file.type ?? '').startsWith('image/')) { slipSay('That file is not an image.'); return; }
  if (!slipState.type) { slipState.pendingImage = file; const url = URL.createObjectURL(file); if (el.slipPreview) { el.slipPreview.hidden = false; el.slipPreview.innerHTML = `<img src="${url}" alt="Your bet slip"><p class="tail-fade-preview-name">${esc(file.name || 'pasted image')}</p>`; } slipNeedsType(); return; }
  slipState.busy = true; slipState.imageName = file.name || 'pasted image';
  const url = URL.createObjectURL(file);
  if (el.slipPreview) { el.slipPreview.hidden = false; el.slipPreview.innerHTML = `<img src="${url}" alt="Your bet slip"><p class="tail-fade-preview-name">${esc(slipState.imageName)}</p>`; }
  showLoading(el.slipStatus, 'Reading the slip…');
  try {
    const image = await fileToBase64(file);
    const res = await fetch(new URL('/tail-fade/extract', CONFIG.WORKER_URL), { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeader() }, body: JSON.stringify({ image, mediaType: file.type }) });
    let body = null; try { body = await res.json(); } catch { /* below */ }
    if (body?.quota) renderSlipQuota(body.quota);
    if (!res.ok) throw new Error(body?.error || `The slip reader answered ${res.status}.`);
    const legs = (body?.legs ?? []).map((l) => parseSlipLeg(l.selection, l)).filter(Boolean);
    if (!legs.length) { slipSay(body?.note || 'No bet legs were readable in that image. Try a clearer screenshot, or paste the legs as text.'); slipState.busy = false; return; }
    slipState.legs = legs; slipState.combinedAmerican = body.combinedAmerican ?? null;
    if (el.slipText) el.slipText.value = (body.legs ?? []).map((l) => `${l.selection}${Number.isFinite(l.american) ? ` ${l.american > 0 ? '+' : ''}${l.american}` : ''}`).join('\n');
    const shaky = (body.legs ?? []).filter((l) => Number(l.confidence) < 0.7).length;
    await slipRun({ note: shaky ? `${shaky} leg${shaky === 1 ? '' : 's'} read with low confidence from the image: check them against your slip (they are in the text box to fix).` : '' });
  } catch (e) { slipSay(e.message || 'Could not read that slip.'); }
  slipState.busy = false;
}

/** The pasted or typed text into legs, then the check. */
async function slipHandleText() {
  if (slipState.busy) return;
  const text = el.slipText?.value ?? '';
  const legs = parseSlipText(text);
  // A line that is only a price is the ticket's combined odds.
  const lone = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[+-]\d{3,5}$/.test(l.replace(/[−–]/g, '-')));
  slipState.combinedAmerican = lone.length ? parseSlipAmerican(lone.at(-1)) : null;
  if (!legs.length) { slipSay('Nothing read as a leg yet. One leg per line, the way the book writes it: player, over or under, the number, the stat.'); return; }
  slipState.legs = legs;
  if (slipNeedsType()) return;
  await slipRun();
}

/** The Trends rows (with their game logs) for every league, cached ten minutes. */
async function slipTrendsRows() {
  const now = Date.now();
  if (now - slipState.data.trendsAt < 10 * 60e3 && Object.keys(slipState.data.trends).length) return slipState.data.trends;
  await Promise.all(SLIP_LEAGUES.map(async (sport) => {
    try {
      const url = new URL('/trends', CONFIG.WORKER_URL); url.searchParams.set('sport', sport);
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      const body = await res.json();
      const t = body.trends;
      slipState.data.trends[sport] = t?.sportKey === sport ? attachSeries(t.rows ?? [], t.logs) : [];
      // The game context the viability read needs: spreads, the depth chart, the starters who are out.
      if (body.context?.[sport]) slipState.data.context[sport] = body.context[sport];
    } catch { slipState.data.trends[sport] = slipState.data.trends[sport] ?? []; }
  }));
  slipState.data.trendsAt = now;
  return slipState.data.trends;
}
async function slipTennisLegs() {
  const now = Date.now();
  if (slipState.data.tennisLegs && now - slipState.data.tennisAt < 10 * 60e3) return slipState.data.tennisLegs;
  try { const res = await fetch(new URL('/tennis/parlay', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } }); const body = await res.json(); slipState.data.tennisLegs = body?.legs ?? []; } catch { slipState.data.tennisLegs = slipState.data.tennisLegs ?? []; }
  slipState.data.tennisAt = now;
  return slipState.data.tennisLegs;
}
/** A player off the board: the Players tab's index and log, by league and stat. */
async function slipPlayerLog(leg, sport) {
  const key = `${sport}:${leg.stat.key}:${leg.player}`;
  if (slipState.data.playerLogs[key] !== undefined) return slipState.data.playerLogs[key];
  try {
    if (!slipState.data.playerIndex[sport]) {
      const url = new URL('/players', CONFIG.WORKER_URL); url.searchParams.set('sport', sport);
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      const body = await res.json();
      slipState.data.playerIndex[sport] = { players: body.players ?? [], stats: body.stats ?? [] };
    }
    const idx = slipState.data.playerIndex[sport];
    if (!idx.stats.some((x) => x.key === leg.stat.key)) { slipState.data.playerLogs[key] = null; return null; }
    const hit = idx.players.find((x) => x.name && (foldName(x.name) === foldName(leg.player) || (foldName(x.name).split(' ').at(-1) === foldName(leg.player).split(' ').at(-1) && foldName(x.name)[0] === foldName(leg.player)[0])));
    if (!hit) { slipState.data.playerLogs[key] = null; return null; }
    const url = new URL('/player', CONFIG.WORKER_URL); url.searchParams.set('sport', hit.sportKey ?? sport); url.searchParams.set('team', hit.team); url.searchParams.set('id', hit.id); url.searchParams.set('stat', leg.stat.key);
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    const body = await res.json();
    slipState.data.playerLogs[key] = res.ok && body.rows ? { rows: body.rows, player: body.player, opponent: null } : null;
  } catch { slipState.data.playerLogs[key] = null; }
  return slipState.data.playerLogs[key];
}
/** The slate's priced games, for team lines, when the slate has loaded. */
function slipSlateGames() {
  try { return state.candidates?.length ? buildSlateGames([...new Set(state.candidates.map((c) => c.sportKey))]) : []; } catch { return []; }
}

/** The check itself: the data, the match, the scores, the render. */
async function slipRun({ note = '' } = {}) {
  if (!CONFIG.WORKER_URL) { slipSay('Slip Check needs the odds worker.'); return; }
  slipState.busy = true; if (el.slipCheckBtn) el.slipCheckBtn.disabled = true;
  showLoading(el.slipStatus, `Reading ${slipState.legs.length} leg${slipState.legs.length === 1 ? '' : 's'} against the game logs…`);
  try {
    const trendsRows = await slipTrendsRows();
    const tennisLegs = slipState.legs.some((l) => l.stat?.leagues?.includes('tennis') || l.kind === 'team') ? await slipTennisLegs() : [];
    // The players the board does not carry: their logs from the Players tab, league by league.
    const playerLogs = {};
    for (const leg of slipState.legs) {
      if (leg.kind !== 'prop' || !leg.stat || !leg.player) continue;
      const onBoard = leg.stat.leagues.some((sport) => (trendsRows[sport] ?? []).some((r) => r.statKey === leg.stat.key && (foldName(r.playerName) === foldName(leg.player) || foldName(r.playerName).includes(foldName(leg.player)) || foldName(leg.player).includes(foldName(r.playerName)))));
      if (onBoard) continue;
      for (const sport of leg.stat.leagues.filter((k) => k !== 'tennis')) {
        const log = await slipPlayerLog(leg, sport);
        if (log) { playerLogs[`${sport}:${leg.stat.key}:${leg.player}`] = log; break; }
      }
    }
    slipState.result = checkSlip(slipState.legs, { trendsRows, playerLogs, tennisLegs, slateGames: slipSlateGames(), context: slipState.data.context }, { combinedAmerican: slipState.combinedAmerican, type: slipState.type, books: [...(trendsState.books ?? [])] });
    slipState.open = {};
    renderSlipResult(note);
  } catch (e) { slipSay(`Could not check the slip: ${e.message}`); }
  slipState.busy = false; if (el.slipCheckBtn) el.slipCheckBtn.disabled = false;
}

const slipTone = (c) => (c == null ? '' : c >= 70 ? 'is-hot' : c >= 50 ? 'is-warm' : 'is-cold');
const slipGradeTone = (g) => (g === 'A' || g === 'B' ? 'is-hot' : g === 'C' ? 'is-warm' : g ? 'is-cold' : '');
const slipPct = (r) => (r ? `${Math.round(r.rate * 100)}%` : '—');
/** The last ten games as bars at the slip's number: a hit in green, a miss in red, a push grey. */
function slipBars(match, leg) {
  const rows = (match?.rows ?? []).slice(0, 10);
  if (!rows.length || leg.point == null || !leg.side) return '';
  const flags = slipHitFlags(rows, leg.point, leg.side);
  const max = Math.max(...rows.map((r) => r.value), leg.point, 1);
  return `<div class="trend-bars sc-bars"><span class="trend-line-mark" style="bottom:${Math.round((leg.point / max) * 100)}%"></span>${rows.map((r, i) => `<span class="trend-bar ${flags[i] === 1 ? 'is-hit' : flags[i] === 0 ? 'is-miss' : 'is-push'}" style="height:${Math.max(8, Math.round((r.value / max) * 100))}%" title="${esc(`${r.value}${r.opponent ? ` vs ${r.opponent}` : ''}${r.date ? ` · ${String(r.date).slice(0, 10)}` : ''}`)}"></span>`).join('')}</div>`;
}
function renderSlipLeg(s, i) {
  const { leg, match, score } = s;
  const open = Boolean(slipState.open[i]);
  const r = score.parts ?? {};
  const v = score.viability ?? null;
  const VIA_ICON = { ok: '✓', info: '•', warn: '!', bad: '✕' };
  // What could hinder the prop: the checks against it first, then the ones in its favor once the read is open.
  const against = (v?.checks ?? []).filter((c) => c.level === 'bad' || c.level === 'warn');
  const rest = (v?.checks ?? []).filter((c) => c.level === 'ok' || c.level === 'info');
  const viaList = (list) => `<ul class="sc-via-list">${list.map((c) => `<li class="is-${esc(c.level)}"><span aria-hidden="true">${VIA_ICON[c.level]}</span>${esc(c.text)}</li>`).join('')}</ul>`;
  const cell = (label, x, title) => `<span class="sc-rate" title="${esc(title ?? '')}"><small>${esc(label)}</small><b class="${x ? slipTone(x.rate * 100) : ''}">${slipPct(x)}</b>${x ? `<i>${x.hits} of ${x.games}</i>` : '<i>no games</i>'}</span>`;
  const name = match?.name ?? (leg.kind === 'prop' ? leg.player : leg.selection.replace(/\s*[+-]\d{3,5}\s*$/, '')) ?? '';
  const where = match?.source === 'trends' ? `on the board${match.opponent ? ` · vs ${esc(match.opponent)}` : ''}` : match?.source === 'player' ? 'from the game log' : match?.source === 'tennis' ? 'tennis model' : score.source === 'market' ? 'priced, not hit-rated' : 'no data';
  const rates = score.source === 'trends' || score.source === 'player' ? `<div class="sc-rates">${cell('L5', r.l5)}${cell('L10', r.l10)}${cell('L20', r.l20)}${cell(`H2H${match?.opponent ? ` ${match.opponent}` : ''}`, r.h2h, 'Against this opponent, every season on the log')}</div>` : score.source === 'tennis' && r.l10 ? `<div class="sc-rates">${cell('L10 at the line', r.l10)}<span class="sc-rate"><small>Model</small><b class="${slipTone(score.confidence)}">${Math.round((r.model ?? 0) * 100)}%</b><i>share</i></span></div>` : '';
  return `<article class="trend-card sc-leg" data-slip-leg="${i}">
    <div class="sc-leg-head">
      <div class="sc-leg-who"><strong>${esc(leg.selection)}</strong><small>${esc(name)}${leg.stat ? ` · ${esc(leg.stat.label)}` : leg.kind === 'total' ? ' · game total' : leg.kind === 'team' ? ' · team line' : ''} · ${where}${match?.injury ? ` ${injuryTag(match.injury)}` : ''}</small></div>
      ${v ? `<span class="sc-via is-${esc(v.level)}" title="Whether anything beyond the hit rates could hinder this prop">${esc(VIABILITY_LABEL[v.level])}</span>` : ''}
      <span class="sc-conf ${slipTone(score.confidence)}">${score.confidence != null ? `${score.confidence}<small>%</small>` : '<small>n/a</small>'}</span>
      ${Number.isFinite(leg.american) ? `<span class="parlay-leg-price">${esc(formatAmerican(leg.american))}</span>` : ''}
    </div>
    ${rates}
    ${slipBars(match, leg)}
    ${against.length ? viaList(against) : ''}
    ${(score.warnings ?? []).filter((w) => !against.some((c) => c.text === w)).length ? `<p class="sc-warn">${score.warnings.filter((w) => !against.some((c) => c.text === w)).map(esc).join(' ')}</p>` : ''}
    <button type="button" class="parlay-btn sc-why" data-slip-why="${i}">${open ? 'Hide the read' : 'The read'}</button>
    ${open && rest.length ? viaList(rest) : ''}
    ${open && v && !v.checks.length ? '<p class="row-sub">No lineup, minutes, spread or depth-chart data has reached this leg yet, so only the hit rates were read.</p>' : ''}
    ${open ? `<ul class="tennis-why-list">${(score.notes ?? []).map((n) => `<li>${esc(n)}</li>`).join('') || '<li>No notes for this leg.</li>'}</ul>` : ''}
  </article>`;
}
/**
 * The play to make instead (2026-11-12 direction: "a suggested deep link
 * to play"): the legs that hold up, each with its price and the book's
 * link, one tap for the whole slip where the book takes one, and the
 * Playbook block for the books that need it.
 */
function renderSlipPlay(play) {
  if (!play) return '';
  const droppedList = play.dropped.length ? `<div class="sc-play-dropped"><p class="row-sub">Left off:</p><ul>${play.dropped.map((d) => `<li><strong>${esc(d.selection)}</strong>: ${esc(d.why)}</li>`).join('')}</ul></div>` : '';
  if (!play.legs.length) return `<section class="trend-card sc-play is-empty"><h3 class="sc-play-h">Suggested play</h3><p class="row-sub">No leg on this slip holds up well enough to suggest: every one is under the bar, flagged, or off today's board.</p>${droppedList}</section>`;
  const linked = play.legs.filter((l) => !l.manual);
  const all = play.bookId && linked.length > 1 && linked.length === play.legs.length ? combinedSlipLink(play.bookId, linked.map((l) => l.link)) : null;
  const single = linked.length === 1 && play.legs.length === 1 ? linked[0].link : null;
  const href = all ?? single;
  const bookName = play.book ?? linked[0]?.book ?? '';
  const pb = linked.length ? playbookBlock({ key: playbookKey(play.bookId ?? linked[0].bookId ?? bookName, linked.map((l) => l.rowId ?? l.selection)), legs: linked.map((l) => ({ selection: l.selection, game: l.game })), book: bookIdFor(play.bookId ?? linked[0].bookId) ?? play.bookId ?? linked[0].bookId ?? bookName, bookName }) : '';
  const same = play.dropped.length === 0 && play.legs.every((l) => l.change === 'kept');
  const row = (l) => `<div class="sc-play-leg"><span class="sc-play-main"><strong>${esc(l.selection)}</strong><small>${l.change === 'moved' ? `moved from ${esc(String(l.from))} · ` : ''}${l.confidence != null ? `${esc(String(l.confidence))}% · ` : ''}${l.level === 'risky' ? '<b class="sc-play-risk">risky, see the leg below</b> · ' : ''}${l.manual ? 'no board price: add this one by hand' : esc(l.game)}</small></span>${l.manual ? (Number.isFinite(l.american) ? `<span class="parlay-leg-price">${esc(formatAmerican(l.american))}</span>` : '') : pricePill(l.bookId, l.book, l.american, l.link)}</div>`;
  return `<section class="trend-card sc-play">
    <div class="sc-play-head"><h3 class="sc-play-h">Suggested play</h3><span class="row-sub">${same ? 'the slip as it stands' : `${play.legs.length} leg${play.legs.length === 1 ? '' : 's'} that hold up`}${play.priced && play.american != null ? ` · ${esc(formatAmerican(play.american))}` : ''}${bookName ? ` at ${esc(bookName)}` : ''}</span></div>
    <div class="sc-play-legs">${play.legs.map(row).join('')}</div>
    ${droppedList}
    <div class="pick-bet-foot">${href ? `<a class="pick-bet-link" href="${escUrl(href)}" target="_blank" rel="noopener">${all ? `Add all ${linked.length} legs to your ${esc(bookName)} slip ↗` : `Open on your ${esc(bookName)} slip ↗`}</a>` : linked.length > 1 ? `<p class="row-sub">${play.bookId ? `${esc(bookName)} takes one leg per link: tap each price above, or use Playbook below for one link to the whole slip.` : 'These legs are best priced at different books: tap each price above.'}</p>` : ''}${pb}</div>
  </section>`;
}
const SLIP_SUGGESTION_ICON = { drop: '✂️', move: '↔️', flip: '🔁', injury: '🩹', warn: '⚠️', 'same-game': '🔗', lotto: '🎟️', unmatched: '🔎', ok: '✅', replace: '🔄' };
/** A replacement leg off the board, with its price and the book's link. */
const renderSlipProp = (p) => `<div class="sc-prop"><span class="sc-prop-main"><strong>${esc(p.selection)}</strong><small>${esc(p.game)} · L20 ${Math.round(p.rate * 100)}%${p.l10 != null ? ` · L10 ${Math.round(p.l10 * 100)}%` : ''}</small></span>${p.link ? `<a class="parlay-btn is-slip" href="${escUrl(p.link)}" target="_blank" rel="noopener">${p.bookId ? bookBadge(p.bookId, p.book) : ''}${esc(formatAmerican(p.american))} · Add to slip ↗</a>` : `<span class="parlay-leg-price">${p.bookId ? bookBadge(p.bookId, p.book) : ''}${esc(formatAmerican(p.american))}</span>`}</div>`;
function renderSlipResult(note = '') {
  const res = slipState.result;
  if (!res || !el.slipResult) return;
  const { scored, slip, suggestions } = res;
  slipSay(`${scored.length} leg${scored.length === 1 ? '' : 's'} checked · ${slip.known} with a read${note ? ` · ${note}` : ''}`);
  const fairText = slip.fair != null ? `${slip.fair > 0 ? '+' : ''}${slip.fair}` : '—';
  const combinedText = slip.combined != null ? `${slip.combined > 0 ? '+' : ''}${slip.combined}` : '—';
  const v = slip.verdict;
  const vTone = v ? (v.state === 'play' ? 'is-hot' : v.state === 'fix' ? 'is-warm' : 'is-cold') : slipGradeTone(slip.grade);
  el.slipResult.innerHTML = `<section class="sc-overall ${vTone} ${slip.type ? `is-type-${esc(slip.type)}` : ''}">
      ${slip.type ? `<div class="sc-type-head"><span class="sc-type-badge is-${esc(slip.type)}">${esc(SLIP_TICKET_TYPES[slip.type].label)} ticket</span>${v ? `<strong class="sc-verdict ${vTone}">${esc(v.title)}</strong>` : ''}</div>${v ? `<p class="sc-verdict-text">${esc(v.text)}</p>` : ''}` : ''}
      <div class="sc-grade"><span class="sc-grade-letter ${slipGradeTone(slip.grade)}">${esc(slip.grade ?? '?')}</span><span class="sc-grade-sub">${esc(SLIP_CATEGORY_LABEL[slip.category] ?? slip.category)}${slip.category === 'lotto' ? ' 🎟️' : ''}</span></div>
      <div class="sc-overall-stats">
        <span><small>Lands</small><b>${slip.lands != null ? `${slip.lands * 100 < 1 ? '<1' : Math.round(slip.lands * 100)}%` : '—'}</b></span>
        <span><small>Strength</small><b>${slip.strength != null ? `${slip.strength}/100` : '—'}</b></span>
        <span><small>Odds</small><b>${esc(combinedText)}</b></span>
        <span><small>Fair odds</small><b>${esc(fairText)}</b></span>
        ${slip.edge != null ? `<span><small>Edge</small><b class="${slip.edge >= 0 ? 'is-hot' : 'is-cold'}">${slip.edge >= 0 ? '+' : ''}${slip.edge} pts</b></span>` : ''}
      </div>
      <p class="row-sub">${slip.known < scored.length ? `${scored.length - slip.known} leg${scored.length - slip.known === 1 ? '' : 's'} without a read are left out of the chance. ` : ''}The chance reads the legs as independent; the strength is the legs' confidence averaged, the grade follows it (A from 75, B from 65, C from 55, D from 45).</p>
    </section>
    ${renderSlipPlay(res.play)}
    <h3 class="sc-h">What to do</h3>
    <ul class="sc-suggestions">${suggestions.map((x) => `<li class="sc-suggestion is-${esc(x.type)}"><span class="sc-sug-icon" aria-hidden="true">${SLIP_SUGGESTION_ICON[x.type] ?? '•'}</span><span class="sc-sug-body"><span>${esc(x.text)}</span>${x.props?.length ? `<div class="sc-props">${x.props.map(renderSlipProp).join('')}</div>` : ''}</span></li>`).join('')}</ul>
    <h3 class="sc-h">Every leg</h3>
    <div class="sc-legs">${scored.map(renderSlipLeg).join('')}</div>`;
  if (window.innerWidth <= 820) el.slipResult.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

el.slipDrop?.addEventListener('click', () => el.slipFile?.click());
el.slipDrop?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.slipFile?.click(); } });
el.slipFile?.addEventListener('change', () => { slipHandleImage(el.slipFile.files?.[0]); el.slipFile.value = ''; });
['dragenter', 'dragover'].forEach((evt) => el.slipDrop?.addEventListener(evt, (e) => { e.preventDefault(); el.slipDrop.classList.add('is-dragging'); }));
['dragleave', 'drop'].forEach((evt) => el.slipDrop?.addEventListener(evt, (e) => { e.preventDefault(); el.slipDrop.classList.remove('is-dragging'); }));
el.slipDrop?.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; if (f) slipHandleImage(f); });
// Paste anywhere on the tab: an image goes to the reader, text into the box.
document.addEventListener('paste', (event) => {
  if (!el.slipCheckView || el.slipCheckView.hidden) return;
  const item = [...(event.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
  if (item) { event.preventDefault(); slipHandleImage(item.getAsFile()); return; }
  if (document.activeElement === el.slipText) return;
  const text = event.clipboardData?.getData('text/plain');
  if (text && el.slipText) { event.preventDefault(); el.slipText.value = text; slipHandleText(); }
});
el.slipPasteBtn?.addEventListener('click', async () => {
  try {
    if (navigator.clipboard?.read) {
      const items = await navigator.clipboard.read();
      for (const it of items) { const type = it.types.find((x) => x.startsWith('image/')); if (type) { const blob = await it.getType(type); slipHandleImage(new File([blob], 'clipboard.png', { type })); return; } }
    }
    const text = await navigator.clipboard.readText();
    if (text?.trim()) { el.slipText.value = text; slipHandleText(); } else slipSay('The clipboard is empty: copy the slip text or a screenshot first.');
  } catch { slipSay('The browser would not hand over the clipboard: paste into the box with Ctrl+V, or long-press and Paste on a phone.'); }
});
el.slipCheckBtn?.addEventListener('click', slipHandleText);
el.slipClearBtn?.addEventListener('click', () => { slipState.legs = []; slipState.result = null; slipState.combinedAmerican = null; slipState.type = null; slipState.pendingImage = null; renderSlipType(); if (el.slipText) el.slipText.value = ''; if (el.slipPreview) { el.slipPreview.hidden = true; el.slipPreview.innerHTML = ''; } if (el.slipResult) el.slipResult.innerHTML = ''; slipSay(''); });
el.slipResult?.addEventListener('click', (event) => { const why = event.target.closest('[data-slip-why]'); if (why) { const i = why.dataset.slipWhy; slipState.open[i] = !slipState.open[i]; renderSlipResult(); } });

/** A why button flips its card's breakdown; a card that opens with it shown (Pixel's Picks) starts from open. */
function toggleTennisWhy(button) {
  const id = button.dataset.tennisWhy;
  const shown = button.dataset.tennisWhyDefault === 'open' ? tennisState.open[id] !== false : Boolean(tennisState.open[id]);
  tennisState.open[id] = !shown;
}
/**
 * Player search opened on a named player (2026-11-12: "the buttons to see
 * the stats"): his card when the name is on file, the name left typed in
 * the search when it is not.
 */
async function openPlayerByName(name, kind = null) {
  if (!name) return;
  setActiveTab('players');
  if (el.playersQuery) el.playersQuery.value = name;
  await loadPlayers();
  const folded = foldName(name);
  const hit = allPlayers().find((p) => (!kind || p.kind === kind) && p.folded === folded) ?? playerMatches(name).find((p) => !kind || p.kind === kind) ?? playerMatches(name)[0];
  if (hit) { pickPlayer(hit); return; }
  if (el.playersQuery) el.playersQuery.value = name;
  if (el.playersStatus) el.playersStatus.textContent = `No card on file for ${name} yet.`;
}

el.tennisView?.addEventListener('click', (event) => {
  const tour = event.target.closest('[data-tennis-tour]');
  if (tour) {
    const t = tour.dataset.tennisTour;
    if (tennisState.tours.has(t)) { if (tennisState.tours.size + tennisState.tiers.size > 1) tennisState.tours.delete(t); } else tennisState.tours.add(t);
    saveJSON(TENNIS_TOURS_KEY, [...tennisState.tours]); renderTennis(); return;
  }
  const tier = event.target.closest('[data-tennis-tier]');
  if (tier) {
    const k = tier.dataset.tennisTier;
    if (tennisState.tiers.has(k)) { if (tennisState.tours.size + tennisState.tiers.size > 1) tennisState.tiers.delete(k); } else tennisState.tiers.add(k);
    saveJSON(TENNIS_TIERS_KEY, [...tennisState.tiers]); renderTennis(); return;
  }
  const stats = event.target.closest('[data-tennis-player]');
  if (stats) { openPlayerByName(stats.dataset.tennisPlayer, 'tennis'); return; }
  const why = event.target.closest('[data-tennis-why]');
  if (why) { toggleTennisWhy(why); renderTennis(); return; }
  const lower = event.target.closest('[data-tennis-lower]');
  if (lower) { tennisState.lowerLeans = lower.dataset.tennisLower === 'leans'; renderTennis(); return; }
  const reads = event.target.closest('details.tennis-reads');
  if (reads) setTimeout(() => { tennisState.reads = reads.open; }, 0);
});

/* ================================================================ */
/* Results: every tracked record in one place (docs/results.js)      */
/* ================================================================ */

/*
 * 2026-11-23, the owner: "Move the results to its own tab. Have it
 * separated by sport and pregame and live ... show pregame results first
 * but have a toggle to show all live results too. Basically showing two
 * sides of the results ... Condensed but able to expand for more info,
 * showing units played, net of units, ROI % and a graph showing the
 * results and able to show by day, week and month and year".
 *
 * Two sides on a toggle, Pregame first. On each: a total, then a card a
 * sport. A card is three numbers until it is tapped; open, it has the
 * graph (net units a period, the period on four buttons) and the results
 * under it, period by period. The graph is bars either side of a zero
 * line, so a winning period reads up and a losing one down before any
 * colour does.
 */
const RESULTS_PREFS_KEY = 'pixelpick.results.v1';
const RESULTS_ICON = { nba: 'basketball_nba', nfl: 'americanfootball_nfl', nhl: 'icehockey_nhl', soccer: 'soccer', ufc: 'ufc', tennis: 'tennis' };
/** Gain and loss on the graph: a green and a red far enough apart to tell under colour-blind vision too (checked on this surface). */
const RESULTS_GAIN = '#12a594'; const RESULTS_LOSS = '#e5484d';
const resultsPrefs = loadJSON(RESULTS_PREFS_KEY, null) ?? {};
const resultsState = {
  side: RESULT_SIDES.some((s) => s.key === resultsPrefs.side) ? resultsPrefs.side : 'pre',
  bucket: RESULT_BUCKETS.some((b) => b.key === resultsPrefs.bucket) ? resultsPrefs.bucket : 'week',
  open: { 'pre:total': true, 'live:total': true }, more: {}, entries: [], loaded: false, loading: false, at: 0, failed: [],
};
const resultsDayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const resultsTimeFmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

async function loadResults({ force = false, quiet = false } = {}) {
  if (resultsState.loading || (!force && resultsState.loaded && Date.now() - resultsState.at < 60e3)) { renderResults(); return; }
  // A quiet read (the two-minute refresh) leaves the board as it is until the new numbers are in.
  resultsState.loading = true; if (!quiet) renderResults();
  const routes = { trendPicks: '/trend-picks', ufcPicks: '/ufc/picks', tennisPicks: '/tennis/picks', tennisLive: '/tennis/live', liveRecap: '/live/results' };
  const got = {}; const failed = [];
  await Promise.all(Object.entries(routes).map(async ([key, path]) => {
    try { const res = await fetch(new URL(path, CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } }); if (!res.ok) throw new Error(String(res.status)); got[key] = await res.json(); } catch { got[key] = null; failed.push(key); }
  }));
  // The kept ledger is written once an hour; until its first write, the last few days' slips stand in.
  if (!got.liveRecap?.games?.length) { try { const res = await fetch(new URL('/live/recap', CONFIG.WORKER_URL), { headers: { Accept: 'application/json' } }); if (res.ok) got.liveRecap = await res.json(); } catch { /* the ledger's answer stands */ } }
  resultsState.entries = resultEntries({ ...got, myBooks: myBooks() ?? [] });
  resultsState.failed = failed; resultsState.loaded = true; resultsState.loading = false; resultsState.at = Date.now();
  renderResults();
}

const resultsSide = () => RESULT_SIDES.find((s) => s.key === resultsState.side) ?? RESULT_SIDES[0];
/** When the board was last read, in words; it reads itself again every two minutes while it is open. */
const resultsUpdatedText = () => (resultsState.at ? `Updated ${ago(resultsState.at)} · refreshes every 2 minutes while open` : '');
const RESULTS_REFRESH_MS = 120e3;
setInterval(() => {
  if (!el.resultsView || el.resultsView.hidden || document.hidden) return;
  const stamp = el.resultsView.querySelector('[data-res-updated]'); if (stamp) stamp.textContent = resultsUpdatedText();
  // Not while a bar's numbers are showing: a redraw would take them away from under a finger.
  if (Date.now() - resultsState.at >= RESULTS_REFRESH_MS && !el.resultsView.querySelector('.res-tip:not([hidden])')) loadResults({ force: true, quiet: true });
}, 20e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden && el.resultsView && !el.resultsView.hidden && Date.now() - resultsState.at >= 60e3) loadResults({ force: true, quiet: true }); });
/** The results a card stands for: the whole side, or one sport of it. */
/** A card's counted results. The leans are in none of them: a lean is shown with its result in its sport's card (resultsLeans), never counted. */
const resultsFor = (key) => resultsState.entries.filter((e) => e.side === resultsState.side && (key === 'leans' ? e.lean : !e.lean && (key === 'total' || e.sport === key)));
const resultsNet = (n) => `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(2)}u`;
const resultsRoi = (roi) => (roi == null ? 'n/a' : `${roi < 0 ? '−' : '+'}${Math.abs(roi * 100).toFixed(1)}%`);
const resultsUnits = (u) => `${Math.round(u * 100) / 100}u`;
const resultsTone = (n) => (n > 0 ? 'is-up' : n < 0 ? 'is-down' : '');
const RESULTS_WORD = { win: 'Won', loss: 'Lost', push: 'Push', void: 'Void' };

/**
 * One settled result as a row (2026-11-25: "less words needed in results, also fix it so the oval isn't hanging off"):
 * what it was with how it ended beside it, then one short line under both: who or where, when, the price, the stake.
 * Under a day's heading the row gives the time alone (a live play) or no date at all; a * on a price is the price the
 * pick said to take (the side's note says so).
 */
function resultsRow(e, { sport = false, byDay = false } = {}) {
  const price = Number.isFinite(e.american) ? `${formatAmerican(e.american)}${e.orBetter ? '*' : ''}` : '';
  const timed = e.side === 'live' && Number.isFinite(e.at) && e.sport === 'tennis';
  const when = timed ? (byDay ? resultsTimeFmt : liveWhenFmt).format(new Date(e.at)) : byDay ? '' : resultsDayFmt.format(new Date(`${e.date}T12:00:00Z`));
  const end = e.result === 'void' || e.net == null ? RESULTS_WORD[e.result] : `${RESULTS_WORD[e.result]} ${resultsNet(e.net)}`;
  return `<div class="res-row">
    <b class="res-row-title">${esc(e.title)}</b><span class="pick-result is-${esc(e.result)}">${esc(end)}</span>
    <small class="res-row-sub">${esc([sport ? RESULT_SPORTS.find((sp) => sp.key === e.sport)?.label : null, e.sub, e.note, when, price, resultsUnits(e.units)].filter(Boolean).join(' · '))}</small>
  </div>`;
}

/** A card: the name and the record, three numbers, and (open) the graph and the results by period. */
/** A card's results by period, the two latest shown and the rest behind a button. `id` names the list for that button. */
function resultsPeriods(entries, bucket, id, { sport = false } = {}) {
  const periods = bucketize(entries, bucket.key).filter((p) => p.count).reverse();
  const all = Boolean(resultsState.more[id]);
  const shown = all ? periods : periods.slice(0, 2);
  const hidden = periods.slice(shown.length).reduce((n, p) => n + p.count, 0);
  return `${shown.map((p) => `<div class="res-period"><h3>${esc(p.label)} <small>${p.wins}-${p.losses}${p.pushes ? `-${p.pushes}` : ''} · <span class="${resultsTone(p.net)}">${esc(resultsNet(p.net))}</span> · ROI ${esc(resultsRoi(p.roi))}</small></h3>${p.entries.map((e) => resultsRow(e, { sport, byDay: bucket.key === 'day' })).join('')}</div>`).join('')}
      ${hidden ? `<button type="button" class="parlay-btn res-more" data-res-more="${esc(id)}">Show ${hidden} earlier result${hidden === 1 ? '' : 's'}</button>` : all && periods.length > 2 ? `<button type="button" class="parlay-btn res-more" data-res-more="${esc(id)}">Show fewer</button>` : ''}`;
}
/** A sport's leans on this side: graded, shown in the sport's own card, and in none of its numbers. */
const resultsLeans = (key) => (key === 'total' ? [] : resultsState.entries.filter((e) => e.side === resultsState.side && e.lean && e.sport === key));

function resultsCard(key, label, icon) {
  const entries = resultsFor(key);
  const s = summarize(entries);
  // The leans sit in their sport's card (2026-11-25: "these should be one card, not separate"): a line under the numbers, and their results under the tracked ones when the card is open. They stay out of the record, the units and the graph.
  const leans = resultsLeans(key);
  const ls = summarize(leans);
  const leanRec = `${ls.wins}-${ls.losses}${ls.pushes ? `-${ls.pushes}` : ''} · <span class="${resultsTone(ls.net)}">${esc(resultsNet(ls.net))}</span>`;
  const id = `${resultsState.side}:${key}`;
  const open = Boolean(resultsState.open[id]);
  const decided = s.wins + s.losses;
  const tile = (name, value, tone = '', title = '') => `<div class="res-stat ${tone}" ${title ? `title="${esc(title)}"` : ''}><dt>${name}</dt><dd>${esc(value)}</dd></div>`;
  let body = '';
  if (open) {
    const bucket = RESULT_BUCKETS.find((b) => b.key === resultsState.bucket) ?? RESULT_BUCKETS[1];
    body = `<div class="res-body">
      <div class="res-graph-head"><h3>Net units by ${esc(bucket.label.toLowerCase())}</h3>
        <div class="res-buckets" role="group" aria-label="Group the graph and the list by">${RESULT_BUCKETS.map((b) => `<button type="button" class="res-bucket ${b.key === bucket.key ? 'is-active' : ''}" data-res-bucket="${b.key}" aria-pressed="${b.key === bucket.key}">${b.label}</button>`).join('')}</div>
      </div>
      <div class="res-chart" data-res-chart="${esc(key)}"></div>
      <p class="res-chart-note">Tap a bar for its numbers.</p>
      ${resultsPeriods(entries, bucket, id, { sport: key === 'total' })}
      ${leans.length ? `<div class="res-leans"><h4 class="res-leans-h">Leans <small>${leanRec} · not counted above</small></h4>${resultsPeriods(leans, bucket, `${id}:leans`)}</div>` : ''}
    </div>`;
  }
  return `<article class="res-card ${open ? 'is-open' : ''} ${key === 'total' ? 'is-total' : ''}" data-res-card="${esc(key)}">
    <button type="button" class="res-head" data-res-toggle="${esc(id)}" aria-expanded="${open}">
      <span class="res-name">${icon}${esc(label)}</span>
      <span class="res-rec" title="Wins and losses">${s.wins}-${s.losses}${s.pushes ? `-${s.pushes}` : ''}${decided ? ` <small>${Math.round((s.wins / decided) * 100)}%</small>` : ''}</span>
      <span class="res-chev" aria-hidden="true">${open ? '▴' : '▾'}</span>
    </button>
    <dl class="res-stats">
      ${tile('Units played', resultsUnits(s.played), '', 'The units risked on everything that settled')}
      ${tile('Net units', resultsNet(s.net), resultsTone(s.net), 'Units won less units lost')}
      ${tile('ROI', resultsRoi(s.roi), resultsTone(s.net), 'Net units over units played')}
    </dl>
    ${leans.length ? `<p class="res-leans-line" title="A lean is the best call on a match when nothing clears the bar for a tracked play. Graded as half a unit at the price it said to take."><strong>Leans</strong> ${leanRec} · ROI ${esc(resultsRoi(ls.roi))} <small>half a unit each, not counted above</small></p>` : ''}
    ${body}
  </article>`;
}

function renderResults() {
  if (!el.resultsBody) return;
  const say = (text) => { el.resultsStatus.textContent = text; el.resultsStatus.hidden = !text; };
  if (!resultsState.loaded) { say(resultsState.loading ? 'Adding up the results…' : ''); el.resultsBody.innerHTML = ''; return; }
  say(resultsState.failed.length ? 'Some results could not be loaded just now, so a few numbers may be short. Try again in a moment.' : '');
  const side = resultsSide();
  const sides = RESULT_SIDES.map((s) => {
    const sum = summarize(countedResults(resultsState.entries.filter((e) => e.side === s.key)));
    const on = s.key === side.key;
    return `<button type="button" class="res-side ${on ? 'is-active' : ''}" data-res-side="${s.key}" aria-pressed="${on}"><span class="res-side-name">${esc(s.label)}</span><small>${esc(s.long)}</small><span class="res-side-net ${resultsTone(sum.net)}">${sum.count ? esc(resultsNet(sum.net)) : 'no results yet'}</span></button>`;
  }).join('');
  // A sport with only leans so far still has its card: the leans are in it.
  const has = (sp) => resultsFor(sp.key).length > 0 || resultsLeans(sp.key).length > 0;
  const withResults = RESULT_SPORTS.filter(has);
  const without = RESULT_SPORTS.filter((sp) => !has(sp));
  const any = resultsFor('total').length > 0 || withResults.length > 0;
  el.resultsBody.innerHTML = `
    <div class="res-sides" role="group" aria-label="Which side of the results">${sides}</div>
    <p class="row-sub res-note">${esc(side.note)} Tap a card to open its graph and results.</p>
    <p class="row-sub res-fresh"><span data-res-updated>${esc(resultsUpdatedText())}</span> <button type="button" class="res-refresh" data-res-refresh>Refresh</button></p>
    ${any ? `${resultsCard('total', `${side.long} · all sports`, '')}
    <h3 class="res-h3">By sport</h3>
    <div class="res-grid">${withResults.map((sp) => resultsCard(sp.key, sp.label, sportIcon(RESULTS_ICON[sp.key]))).join('')}</div>
    ${without.length ? `<p class="row-sub res-none">No ${side.key === 'live' ? 'live' : 'pregame'} results yet for ${esc(without.map((sp) => sp.label).join(', '))}.</p>` : ''}` : `<p class="empty">No ${side.key === 'live' ? 'live' : 'pregame'} results have settled yet.</p>`}`;
  drawResultsCharts();
}

/** The graph in every open card: bars of net units a period either side of a zero line, sized to the card it sits in. */
function drawResultsCharts() {
  for (const box of el.resultsBody.querySelectorAll('[data-res-chart]')) {
    const periods = bucketize(resultsFor(box.dataset.resChart), resultsState.bucket);
    const W = Math.max(260, Math.floor(box.clientWidth || 320)); const H = W < 520 ? 190 : 230;
    // Room under the plot for a losing bar's number, so it never sits on the dates.
    const L = 40; const Rt = 10; const T = 18; const B = 40;
    if (!periods.length) { box.innerHTML = '<p class="empty">The graph starts with the first result.</p>'; continue; }
    const nets = periods.map((p) => p.net);
    const ticks = unitTicks(Math.min(0, ...nets), Math.max(0, ...nets));
    const lo = ticks[0]; const hi = ticks.at(-1); const span = hi - lo || 1;
    const y = (v) => T + (1 - (v - lo) / span) * (H - T - B);
    const band = (W - L - Rt) / periods.length; const bw = Math.max(2, Math.min(24, band - 2));
    const x = (i) => L + band * i + band / 2;
    const tickText = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`;
    const grid = ticks.map((v) => `<line x1="${L}" x2="${W - Rt}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="${v === 0 ? 'res-zero' : 'res-grid-line'}"/><text x="${L - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end" class="res-axis">${tickText(v)}</text>`).join('');
    // A bar from the zero line to its value: rounded at the far end, square on the line.
    const bar = (i, v) => {
      const x0 = x(i) - bw / 2; const y0 = y(0); const y1 = y(v); const h = Math.max(2, Math.abs(y1 - y0)); const r = Math.min(4, bw / 2, h);
      return v > 0
        ? `M${x0.toFixed(1)},${y0.toFixed(1)} v${(-(h - r)).toFixed(1)} q0,${-r} ${r},${-r} h${(bw - 2 * r).toFixed(1)} q${r},0 ${r},${r} v${(h - r).toFixed(1)} z`
        : `M${x0.toFixed(1)},${y0.toFixed(1)} v${(h - r).toFixed(1)} q0,${r} ${r},${r} h${(bw - 2 * r).toFixed(1)} q${r},0 ${r},${-r} v${(-(h - r)).toFixed(1)} z`;
    };
    const bars = periods.map((p, i) => (p.net === 0 ? (p.count ? `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${(y(0) - 1).toFixed(1)}" width="${bw.toFixed(1)}" height="2" class="res-flat"/>` : '') : `<path d="${bar(i, p.net)}" fill="${p.net > 0 ? RESULTS_GAIN : RESULTS_LOSS}" data-res-mark="${i}"/>`)).join('');
    // Labels on the axis only as often as they fit; the value written on the best, the worst and the latest period only.
    const every = Math.max(1, Math.ceil(periods.length / Math.max(1, Math.floor((W - L - Rt) / 52))));
    const axis = periods.map((p, i) => ((periods.length - 1 - i) % every === 0 ? `<text x="${x(i).toFixed(1)}" y="${H - 7}" text-anchor="middle" class="res-axis">${esc(p.tick)}</text>` : '')).join('');
    const played = periods.map((p, i) => ({ p, i })).filter((o) => o.p.count && o.p.net !== 0);
    const pickIdx = new Set([played.at(-1)?.i, [...played].sort((a, b) => b.p.net - a.p.net)[0]?.i, [...played].sort((a, b) => a.p.net - b.p.net)[0]?.i].filter((v) => v != null));
    const labels = [...pickIdx].map((i) => { const p = periods[i]; return `<text x="${Math.min(W - Rt - 16, Math.max(L + 16, x(i))).toFixed(1)}" y="${(p.net > 0 ? y(p.net) - 5 : y(p.net) + 12).toFixed(1)}" text-anchor="middle" class="res-val">${esc(resultsNet(p.net).replace('u', ''))}</text>`; }).join('');
    const hits = periods.map((p, i) => `<rect x="${(L + band * i).toFixed(1)}" y="${T - 8}" width="${band.toFixed(1)}" height="${H - T - B + 16}" fill="transparent" class="res-hit" data-res-bar="${i}" tabindex="0" role="img" aria-label="${esc(`${p.label}: ${p.count ? `${resultsNet(p.net)}, ${p.wins} won and ${p.losses} lost, ${resultsUnits(p.played)} played, ${resultsNet(p.total)} to date` : 'no results'}`)}"/>`).join('');
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="Net units by ${esc(resultsState.bucket)}">${grid}${bars}${axis}${labels}${hits}</svg><div class="res-tip" hidden></div>`;
    box._periods = periods; box._geom = { W, x };
  }
}

/** The numbers of one period, beside its bar: built from text, never from markup. */
function showResultsTip(hit) {
  const box = hit.closest('[data-res-chart]'); const tip = box?.querySelector('.res-tip'); const p = box?._periods?.[Number(hit.dataset.resBar)];
  if (!tip || !p) return;
  const line = (cls, text) => { const n = document.createElement(cls === 'strong' ? 'strong' : 'span'); if (cls !== 'strong') n.className = cls; n.textContent = text; return n; };
  tip.replaceChildren(
    line('res-tip-when', p.label),
    line('strong', p.count ? resultsNet(p.net) : 'No results'),
    ...(p.count ? [line('res-tip-more', `${p.wins}-${p.losses}${p.pushes ? `-${p.pushes}` : ''} · ${resultsUnits(p.played)} played · ROI ${resultsRoi(p.roi)}`)] : []),
    line('res-tip-more', `${resultsNet(p.total)} to date`),
  );
  tip.hidden = false;
  const { W, x } = box._geom; const at = x(Number(hit.dataset.resBar));
  tip.style.left = `${Math.min(Math.max(at, 78), W - 78)}px`;
  box.querySelectorAll('.res-hit.is-on').forEach((n) => n.classList.remove('is-on')); hit.classList.add('is-on');
}
function hideResultsTip(box) { const tip = box?.querySelector('.res-tip'); if (tip) tip.hidden = true; box?.querySelectorAll('.res-hit.is-on').forEach((n) => n.classList.remove('is-on')); }

el.resultsView?.addEventListener('click', (event) => {
  const side = event.target.closest('[data-res-side]');
  if (side) { resultsState.side = side.dataset.resSide; saveJSON(RESULTS_PREFS_KEY, { side: resultsState.side, bucket: resultsState.bucket }); renderResults(); return; }
  const bucket = event.target.closest('[data-res-bucket]');
  if (bucket) { resultsState.bucket = bucket.dataset.resBucket; saveJSON(RESULTS_PREFS_KEY, { side: resultsState.side, bucket: resultsState.bucket }); renderResults(); return; }
  if (event.target.closest('[data-res-refresh]')) { loadResults({ force: true, quiet: true }); return; }
  const more = event.target.closest('[data-res-more]');
  if (more) { resultsState.more[more.dataset.resMore] = !resultsState.more[more.dataset.resMore]; renderResults(); return; }
  const hit = event.target.closest('[data-res-bar]');
  if (hit) { if (hit.classList.contains('is-on') && event.pointerType !== 'mouse') hideResultsTip(hit.closest('[data-res-chart]')); else showResultsTip(hit); return; }
  const toggle = event.target.closest('[data-res-toggle]');
  if (toggle) { resultsState.open[toggle.dataset.resToggle] = !resultsState.open[toggle.dataset.resToggle]; renderResults(); }
});
el.resultsView?.addEventListener('pointerover', (event) => { const hit = event.target.closest('[data-res-bar]'); if (hit && event.pointerType !== 'touch') showResultsTip(hit); });
el.resultsView?.addEventListener('pointerout', (event) => { const box = event.target.closest('[data-res-chart]'); if (box && event.pointerType !== 'touch' && !box.contains(event.relatedTarget)) hideResultsTip(box); });
el.resultsView?.addEventListener('focusin', (event) => { const hit = event.target.closest('[data-res-bar]'); if (hit) showResultsTip(hit); });
el.resultsView?.addEventListener('focusout', (event) => { const box = event.target.closest('[data-res-chart]'); if (box && !box.contains(event.relatedTarget)) hideResultsTip(box); });
// A graph is drawn to the width of its card, so it is drawn again when the window changes size.
let resultsResizeTimer = null;
window.addEventListener('resize', () => { if (el.resultsView?.hidden !== false) return; clearTimeout(resultsResizeTimer); resultsResizeTimer = setTimeout(drawResultsCharts, 150); });

// A Discord post's button names one live slip (docs/live-slips.js's liveSlipHash): open the Live tab on it.
if (parseLiveHash(location.hash)) openLiveFromHash();

/* ================================================================ */
/* Keyboard focus (2026-12-28, the accessibility pass)               */
/* ================================================================ */
/* A dialog or a side panel: focus moves into it when it opens, Tab stays inside it, Escape closes a side panel (the sheets
   close on Escape themselves), and focus goes back to what opened it. And a tab that redraws itself (a refresh, a filter)
   gives focus back to the same control in the new markup, where before it fell to the top of the page. */
const FOCUS_MODALS = '[role="dialog"]';
const focusTabbable = (root) => [...root.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')]
  .filter((n) => !n.disabled && n.tabIndex >= 0 && n.type !== 'hidden' && (n.checkVisibility ? n.checkVisibility() : n.offsetParent !== null));
const focusModalOpen = () => [...document.querySelectorAll(FOCUS_MODALS)].filter((d) => !d.hidden && (d.checkVisibility ? d.checkVisibility() : true)).at(-1) ?? null;
/** What a control is, in words that survive a redraw: its tag, its data attributes, its id and its name. */
const focusSignature = (n) => [n.tagName, n.id, ...Object.entries(n.dataset ?? {}).map(([k, v]) => `${k}=${v}`).sort(), n.getAttribute('aria-label') ?? (n.textContent ?? '').trim().slice(0, 60)].join('|');
const focusKeep = { node: null, box: null, signature: '', outside: null };
const focusReturn = new WeakMap();
document.addEventListener('focusin', (event) => {
  const n = event.target;
  if (!(n instanceof Element)) return;
  focusKeep.node = n; focusKeep.signature = focusSignature(n);
  // The nearest thing with an id that is not the control itself: the box a redraw fills.
  focusKeep.box = n.parentElement?.closest('[id]')?.id ?? null;
  if (!n.closest(FOCUS_MODALS)) focusKeep.outside = n;
});
new MutationObserver(() => {
  const { node, box, signature } = focusKeep;
  if (!node || node.isConnected || !box) return;
  if (document.activeElement && document.activeElement !== document.body) { focusKeep.node = null; return; }
  const home = document.getElementById(box);
  if (!home || home.closest('[hidden]')) { focusKeep.node = null; return; }
  const same = [...home.querySelectorAll(node.tagName)].find((c) => focusSignature(c) === signature);
  focusKeep.node = null;
  if (same) same.focus({ preventScroll: true });
}).observe(document.body, { childList: true, subtree: true });
const focusModalWatch = new MutationObserver((changes) => {
  for (const { target: d } of changes) {
    if (!d.hidden) {
      const opener = d.contains(document.activeElement) ? focusKeep.outside : document.activeElement;
      if (opener && opener !== document.body) focusReturn.set(d, opener);
      if (!d.contains(document.activeElement)) { if (!d.hasAttribute('tabindex')) d.setAttribute('tabindex', '-1'); d.focus({ preventScroll: true }); }
    } else {
      const back = focusReturn.get(d); focusReturn.delete(d);
      if (back?.isConnected && (document.activeElement === document.body || !document.activeElement || d.contains(document.activeElement))) back.focus({ preventScroll: true });
    }
  }
});
for (const d of document.querySelectorAll(FOCUS_MODALS)) focusModalWatch.observe(d, { attributes: true, attributeFilter: ['hidden'] });
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab' && event.key !== 'Escape') return;
  const d = focusModalOpen();
  if (!d) return;
  if (event.key === 'Escape') { if (d.classList.contains('history')) d.querySelector('.overlay-close-btn')?.click(); return; }
  const items = focusTabbable(d);
  if (!items.length) { event.preventDefault(); d.focus({ preventScroll: true }); return; }
  const first = items[0]; const last = items.at(-1); const at = document.activeElement;
  if (!d.contains(at)) { event.preventDefault(); first.focus(); }
  else if (event.shiftKey && (at === first || at === d)) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && at === last) { event.preventDefault(); first.focus(); }
});
