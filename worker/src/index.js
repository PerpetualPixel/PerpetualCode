import {
  handleRegister,
  handleVerifyEmail,
  handleLogin,
  handleMe,
  handleForgotPassword,
  handleResetPassword,
  handleResendVerification,
  handleLogout,
  authenticateRequest,
} from './auth-handlers.js';
import {
  handleUpdateUsername,
  handleUpdatePassword,
  handleRequestEmailChange,
  handleConfirmEmailChange,
  handleUpdateNotifications,
  handleDeleteAccount,
  handleLogoutAll,
} from './account-handlers.js';
import { ssoProviders, handleSso, handleSsoComplete } from './sso.js';
import {
  sendPotdNotifications,
  sendPicksNotifications,
  sendTicketNotifications,
  sendLadderNotifications,
  getNotifiedTop5PickIds,
  markTop5PickIdsNotified,
} from './notifications.js';
import { sendWeeklyTrackingReport } from './weekly-report.js';
import { sendDailyOnboardingReport } from './onboarding-report.js';
import { sendLearningBriefEmail } from './learning-brief-email.js';
import { handleReportBug } from './bug-reports.js';
import { QuotaManager } from './quota.js';
import { fetchContext, hasContext } from './context.js';
import { fetchBoxScore, hasBoxScore } from './boxscore.js';
import { fetchWeather, hasVenue } from './weather.js';
import { fetchMmaContext } from './mma.js';
import { fetchMmaResults } from './ufc-events.js';
import { fetchTennisPhotos } from './tennis-photo.js';
import {
  fetchTeamStats,
  fetchRecentSchedule,
  fetchLeagueStats,
  refreshMlbLeagueStats,
  fetchSituationalSplits,
  rankTeamStats,
  fetchHeadToHead,
  fetchStartingPitchers,
  fetchPitcherOutings,
} from './mlb-stats.js';
import { runMlbPropsGrading, getAllMlbPropsTracked } from './mlb-props.js';
import { runNflPropsScan, runNflPropsGrading, getAllNflPropsTracked } from './nfl-props.js';
import { runWnbaPropsGrading, getAllWnbaPropsTracked } from './wnba-props.js';
import { runPropPlayDaily, runPropPlayGrading, getAllPropPlays } from './prop-play.js';
import { extractSlipFromImage, MAX_IMAGE_BASE64_BYTES } from './slip-vision.js';
import { consumeQuota, getQuotaUsage } from './tail-fade-quota.js';
import { runNhlPropsScan, runNhlPropsGrading, getAllNhlPropsTracked } from './nhl-props.js';
import { runPotdDaily, runPotdClvSnapshot, runPotdGrading, backfillPotdAnalysis, getPotd, getPotdNext, getPotdHold, getPotdLeaning, getPotdHistory, retractPotd, regradePotdTennisVoids, etParts } from './potd.js';
import { runLadderDaily, runLadderGrading, getLadder, getLadderHistory } from './ladder.js';
import { BUILD_INFO } from '../../docs/version.js';
import { runTrendsBuild, getTrends, buildLeagueChunk, TREND_ENABLED_SPORTS, TREND_TABS, isTrendKey, trendKeysOf, getTrendsFor } from './trends.js';
import { loadBundleIndex, loadInjuries, injuryFor, withInjuries, loadRoles, withRoles, loadContext, outByTeam } from './espn-bundle.js';
import { getPlayerIndex, getPlayerLog, playerStats } from './player-search.js';
import { getUfcEvents, getUfcEvent, nextUfcEvent, getUfcFighter, getUfcFighters } from './ufc-card.js';
import { runUfcTick, getUfcPicks } from './ufc-picks.js';
import { runTennisTick, getTennisPicks, getTennisParlay } from './tennis-picks.js';
import { getTennisLive } from './tennis-live.js';
import { runTennisLiveTick, getTennisLivePlays, TENNIS_LIVE_CRON } from './tennis-live-plays.js';
import { runLowerLiveTick, getLowerLive } from './tennis-lower-live.js';
import { runLowerRanksTick, lowerRanksStatus } from './tennis-lower-ranks.js';
import { runResearchTick, runResearchReadsTick, researchStatus, getResearchBacktest } from './tennis-research.js';
// After a read of the Challenger and ITF scores the Discord sync runs each minute for this long, so every lean it opened is posted and a refused post is tried again.
const LOWER_SYNC_MS = 6 * 60e3;
let lowerSyncUntil = 0;
import { syncLiveDiscord, discordStatus, bookRedirect, findLivePlay, recordForPlay } from './discord.js';
import { CARD_VERSION } from './card-svg.js';
import { syncBasketballDiscord, syncFootballDiscord, basketballStatus, footballStatus, postedPlays, channelPlays, liveBookRedirect } from './discord-nba.js';
import { runResultsDigest, digestStatus, DIGEST_HOUR as RESULTS_DIGEST_HOUR } from './discord-results-digest.js';
import { purgeLiveCards } from './discord-purge.js';
import { syncPicksDiscord, picksStatus } from './discord-picks.js';
import { runPregame, runPregameAsk, pregameStatus, favouritesBoard, PREGAME_CRON } from './discord-pregame.js';
import { playPage, missingPlayPage } from './play-page.js';
import { getTennisTrends } from './tennis-trends.js';
import { sendUfcTicketNotifications, sendUfcChangeNotifications } from './notifications.js';
import { legBreakdown } from './parlay-builder.js';
import { lineCheck, redFlags, RED_CHECK_LINES } from './line-check.js';
import { matchupStatus, matchupLook } from './matchup.js';
import { runTrendPicksDaily, runTrendPicksGrading, getTrendPicks, floorPreview } from './trend-picks.js';
import { runMvpPicksDaily, runMvpPicksGrading, getMvpPicks } from './mvp-picks.js';
import { runLiveProbe, runLiveFast, liveFastStatus, getLiveProbe, checkLiveLines, liveCheckStatus } from './live-probe.js';
import { runLiveSwing, getSwing } from './live-swing.js';
import { CROSS_ON, runCross, getCrossBoard, crossStatus } from './live-cross.js';
import { getLiveBoard, getLiveRecap, archiveLiveResults, getLiveResults } from './live-board.js';

/** The Trends build's own cron (must match wrangler.toml's second trigger exactly — Cloudflare hands the string back as written). */
export const TRENDS_CRON = '7,22,37,52 * * * *';

/**
 * Trends only (2026-10-27 direction): the site is the Trends tab, and the
 * worker spends Odds API credits on nothing else. The boards, the prop
 * scans, the grading, the CLV snapshots and the slate routes all stay in
 * the code but neither the tick nor a client can run them — the month's
 * 100,000 credits ran out on 2026-10-25 with all of them spending. What
 * Trends spends is bounded by its schedule: up to 15 NBA games a day, 23
 * markets a game, three builds a day — about 1,000 credits a day, a third
 * of the plan.
 */
export const TRENDS_ONLY = true;
import { getOrGenerateAnalysis, getOrGeneratePropAnalysis, publicAnalysisCandidate } from './analysis.js';
import { overLimit, clientBucket } from './rate-limit.js';
import { repairMissingPayouts } from './repair-payouts.js';
import {
  UPSTREAM,
  regionsFor,
  DEFAULT_CACHE_SECONDS,
  isAllowedSport,
  ALLOWED_SPORTS,
  fetchSport,
  mmaScheduleDiag,
  ODDS_DIAG_KEY,
  fetchScores,
  fetchCatalogue,
} from './odds.js';
import {
  runTop5Batch,
  runClvSnapshot,
  runGrading,
  getTop5,
  getTop5Leaning,
  getAllTrackedPicks,
  fetchFullSlateEvents,
  TOP5_COUNT,
  runTop5DateResync,
  migrateTop5PickDates,
  retractTop5Picks,
  regradeTop5TennisVoids,
  runBoardReview,
  clearTrackedDay,
  GENERATION_HOUR_ET,
} from './tracking.js';
import { authorize as authorizeSettings, getSettings, putSettings, LIVE_BOOKS } from './settings.js';
import {
  runAlgoHealthReview,
  getAlgoConfig,
  getPausedSegments,
  getHealthLog,
  resumeSegmentNow,
  resetAlgoConfigToDefaults,
  defaultAlgoConfig,
  TUNABLE_BOUNDS,
  HEALTH_WINDOW_DAYS,
} from './algo-health.js';
import { refreshNflEfficiency, getNflEfficiency } from './nfl-efficiency.js';
import {
  runFullSlateBatch,
  runFullSlateClvSnapshot,
  runFullSlateGrading,
  getAllFullSlateTracked,
  migrateFullSlatePickDates,
  runFullSlateDateResync,
  retractFullSlatePicks,
  diagnosePendingFullSlate,
  regradeFullSlateTennisVoids,
  backfillMmaFinishDetail,
  manualMmaResult,
  auditMmaTotalsGrading,
  regradeMmaTotals,
} from './full-slate-tracking.js';
import { runStalePickAudit, getStalePickReport } from './stale-picks.js';
import { isWtaPick } from './retraction.js';
import {
  runDailyLearning,
  getLearningProfile,
  getLearningLog,
  LEARN_WINDOW_DAYS,
} from './daily-learning.js';

// Each sport is a separate billed call: 3 markets x 1 region = 3 credits apiece.
// Three is the ceiling the app's league picker enforces, repeated here because
// the browser is not where a spend limit belongs.
const MAX_SPORTS_PER_REQUEST = 3;
// New AI write-ups the public /analysis route will pay for in a day: per
// visitor (an IPv6 visitor is their /64), and for the whole site. A write-up
// already on file is served without counting.
const ANALYSIS_DAILY_PER_VISITOR = 20;
const ANALYSIS_DAILY_SITE = 300;

/**
 * The last odds call's outcome as anyone may read it: whether it worked,
 * when, and the feed's own words if it refused. The credit balance (how
 * many calls are left this month, how many are spent, what the last one
 * cost) is left out: it was on two public routes and in a file published
 * with the site, a running gauge for anyone thinking of draining it. The
 * owner key shows it on /version.
 */
export function publicOddsDiag(diag) {
  if (!diag || typeof diag !== 'object') return diag ?? null;
  const { remaining, used, lastCost, ...rest } = diag;
  return rest;
}
const FREE_TIER_DAILY_LIMIT = 3;

function corsHeaders(request, env) {
  const allowed = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const origin = request.headers.get('Origin') ?? '';
  const allow = allowed.includes(origin) ? origin : allowed[0] ?? '';

  return {
    'Access-Control-Allow-Origin': allow,
    // PUT and X-Owner-Key are for /settings (worker/src/settings.js) — a
    // browser preflights both, so omitting either blocks the request before
    // it ever reaches the route.
    // DELETE is for /api/account (self-service account deletion) — a
    // browser preflights it, so omitting it here blocks the request before
    // it ever reaches the route, same reasoning as PUT below.
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Owner-Key',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

async function handleScores(request, env, ctx, cors) {
  const { searchParams } = new URL(request.url);
  const requested = (searchParams.get('sports') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(isAllowedSport);

  if (!requested.length) {
    return json({ error: 'No valid sports requested.' }, { status: 400, headers: cors });
  }

  const sports = [...new Set(requested)];
  const results = await Promise.all(sports.map((s) => fetchScores(s, env, ctx)));

  const events = [];
  const errors = [];
  for (const result of results) {
    if (result.error) {
      errors.push(result.error);
      continue;
    }
    events.push(...result.events);
  }

  if (!events.length && errors.length) {
    return json({ error: 'Upstream scores request failed', errors }, { status: 502, headers: cors });
  }

  return json(
    { events, sports, errors },
    { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
  );
}

/**
 * A tennis event's alternate_spreads market — a wider ladder of game-margin
 * handicaps than the featured 'spreads' market carries, not a sets-won
 * market. (There isn't one: The Odds API's own docs describe
 * alternate_spreads as "all available point spread outcomes" — the same
 * game-margin axis, just denser — and a live match's ladder ran to ±9.5,
 * which is impossible as a sets margin in any tennis format, best-of-3 or
 * best-of-5.)
 *
 * The Odds API doesn't carry this on the featured board endpoint at all
 * (confirmed by direct probe: /odds only ever returns h2h, spreads, totals
 * for tennis). It only shows up on the per-event endpoint, which is billed
 * per event (1 credit/market/region here) rather than per league — which is
 * why this is its own route, called lazily and only for a bounded few
 * matches already on the board, not folded into fetchSport's per-league pull.
 */
async function fetchTennisAltSpread(sportKey, eventId, env, ctx) {
  const ttl = 3600; // an alternate-spread price doesn't need per-tap freshness
  const cacheKey = new Request(
    `https://pixel-pick.cache/altspread/${sportKey}/${eventId}`,
  );
  const cache = caches.default;

  const cached = await cache.match(cacheKey);
  if (cached) return { event: await cached.json(), cached: true };

  const url = new URL(`${UPSTREAM}/sports/${sportKey}/events/${eventId}/odds`);
  url.searchParams.set('apiKey', (env.ODDS_API_KEY ?? '').trim());
  // Same widened book set as the main tennis pull (this only ever runs for
  // tennis keys), so an alt-spread price comes from the same books that
  // priced the match rather than an empty us-only response.
  url.searchParams.set('regions', regionsFor(sportKey));
  url.searchParams.set('markets', 'alternate_spreads');
  url.searchParams.set('oddsFormat', 'american');
  url.searchParams.set('dateFormat', 'iso');

  const upstream = await fetch(url.toString());
  if (!upstream.ok) return { event: null, cached: false };

  const event = await upstream.json();
  ctx.waitUntil(
    cache.put(
      cacheKey,
      new Response(JSON.stringify(event), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${ttl}` },
      }),
    ),
  );
  return { event, cached: false };
}


/** Sign-in is only enforced once REQUIRE_AUTH is switched on in wrangler.toml. */
const authRequired = (env) => String(env.REQUIRE_AUTH ?? '') === 'true';

async function handleOdds(request, env, ctx) {
  const cors = corsHeaders(request, env);

  if (!authRequired(env)) {
    return respondWithOdds(request, env, ctx, cors, null);
  }

  const payload = await authenticateRequest(request, env);

  if (!payload) {
    return json({ error: 'Unauthorized' }, { status: 401, headers: cors });
  }

  // Check quota via Durable Object
  const quotaId = env.QUOTA_MANAGER.idFromName(payload.userId);
  const quotaObj = env.QUOTA_MANAGER.get(quotaId);

  const checkRes = await quotaObj.fetch(
    new Request('http://quota/check', {
      method: 'POST',
      body: JSON.stringify({ userId: payload.userId, limit: FREE_TIER_DAILY_LIMIT }),
    }),
  );
  const quotaStatus = await checkRes.json();

  if (!quotaStatus.allowed) {
    return json(
      { error: 'Daily quota exceeded', remaining: 0, used: quotaStatus.used },
      { status: 429, headers: cors },
    );
  }

  // Increment usage
  await quotaObj.fetch(
    new Request('http://quota/increment', {
      method: 'POST',
      body: JSON.stringify({ userId: payload.userId }),
    }),
  );

  return respondWithOdds(request, env, ctx, cors, quotaStatus);
}

/** The actual odds fan-out, shared by the authed and open paths. */
async function respondWithOdds(request, env, ctx, cors, quotaStatus) {
  const { searchParams } = new URL(request.url);
  const requested = (searchParams.get('sports') ?? 'upcoming')
    .split(',')
    .map((s) => s.trim())
    .filter(isAllowedSport);

  if (!requested.length) {
    return json(
      { error: 'No valid sports requested.', allowed: [...ALLOWED_SPORTS] },
      { status: 400, headers: cors },
    );
  }

  const sports = [...new Set(requested)].slice(0, MAX_SPORTS_PER_REQUEST);
  const results = await Promise.all(sports.map((s) => fetchSport(s, env, ctx)));

  const events = [];
  const errors = [];
  let quota = null;
  let allCached = true;

  for (const result of results) {
    if (result.error) {
      errors.push(result.error);
      continue;
    }
    events.push(...result.events);
    if (!result.cached) allCached = false;
    if (result.quota?.remaining != null) quota = result.quota;
  }

  if (!events.length && errors.length) {
    return json({ error: 'Upstream odds request failed', errors }, { status: 502, headers: cors });
  }

  return json(
    {
      events,
      sports,
      cached: allCached,
      quota,
      errors,
      fetchedAt: new Date().toISOString(),
      ...(quotaStatus
        ? { remaining: quotaStatus.remaining - 1, used: quotaStatus.used + 1 }
        : {}),
    },
    {
      headers: {
        ...cors,
        'Cache-Control': `public, max-age=${env.CACHE_SECONDS ?? DEFAULT_CACHE_SECONDS}`,
      },
    },
  );
}

/**
 * The catalogue of leagues the app may request. The Odds API bills nothing for
 * this endpoint, so the picker can be populated on page load without touching
 * the credit budget — and it stays correct as tournaments come and go.
 */
async function handleSports(env, ctx, cors) {
  const { sports, cached, error } = await fetchCatalogue(env, ctx);
  if (error) {
    return json(
      { error: 'Could not load the sports catalogue', status: error.status },
      { status: 502, headers: cors },
    );
  }
  return json({ sports, cached: Boolean(cached) }, { headers: cors });
}

export { QuotaManager };

const MORNING_PREWARM_HOUR = 4; // 4am ET
const MLB_LEAGUE_STATS_HOUR = 3; // 3am ET
const ALGO_HEALTH_HOUR = 7; // Monday 7am ET
const ALGO_HEALTH_WEEKDAY = 1; // Monday (0=Sunday per Intl's 'short' weekday index below)
// Wednesday 5am ET: nflverse's team-week release is generated nightly, but
// its own doc calls out Wednesday/Thursday as when a game week's numbers are
// fully corrected (stat corrections, official credit changes) — refreshing
// any earlier would risk locking in Tuesday's still-being-corrected numbers
// for the rest of the week. A once-a-week cadence is enough: this feeds a
// rolling multi-game window (see nfl-efficiency.js's ROLLING_GAMES), which
// doesn't meaningfully move day to day even when it could refresh more often.
const NFL_EFFICIENCY_HOUR = 5;
const NFL_EFFICIENCY_WEEKDAY = 3; // Wednesday
const ADMIN_REPORT_HOUR = 20; // 8pm ET daily — owner-only onboarding digest

// 4am ET daily: the reconciliation pass. Deliberately the quietest hour on
// the board — every North American card has finished and the next day's
// lines are barely up, so a wider grading walk competes with nothing.
const RECONCILE_HOUR = 4;
// Two weeks back, against the every-tick default of 2 days. Long enough that
// a settlement source fixed days after the fact still catches the picks it
// was fixed for, short enough that the walk stays cheap enough to run daily.
// The 90-day repair of anything older stays a deliberate, owner-triggered
// action (/admin/regrade-tennis) rather than something on a timer.
const RECONCILE_LOOKBACK_DAYS = 14;
// How close to its own commence time an already-locked, not-yet-emailed
// Pixel's Picks slot can get before waiting any longer for the rest of the
// board risks missing the 1-hour notice floor — see the scheduled()
// notification block's own comment and tracking.js's PICK_LEAD_HOURS for
// why this specific value pairs with those lead times.
const NOTIFY_URGENCY_HOURS = 2;

/** ET wall-clock hour for a given instant — same self-correcting-across-DST
 * approach as potd.js's own etParts, kept local since this is the only other
 * place in the worker that needs an ET hour rather than a UTC one. */
/** The ET weekday, hour and minute of `ms`, for the Trends cron's weekly slot. */
function etClock(ms) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false });
  const parts = Object.fromEntries(fmt.formatToParts(ms).map((p) => [p.type, p.value]));
  return { weekday: parts.weekday, hour: Number(parts.hour) % 24, minute: Number(parts.minute) };
}

function etHour(ms) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hour12: false });
  return Number(fmt.format(ms)) % 24;
}

/** ET calendar weekday for a given instant, 0=Sunday..6=Saturday — same
 * DST-safe Intl approach as etHour, just for the weekly algorithm health
 * review's Monday gate rather than an hourly one. */
function etWeekday(ms) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' });
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return days.indexOf(fmt.format(ms));
}

/**
 * True only on the first of the three ticks now landing within any given
 * hour (the cron fires every 20 minutes — see wrangler.toml). ET's offset
 * from UTC is always a whole number of hours (never a fractional-hour
 * shift), so the UTC minute of "top of the ET hour" is always :00 regardless
 * of DST — no ET-specific minute lookup needed, just the UTC minute.
 *
 * Every once-per-day/week gated block below (2am/3am/4am ET, Monday 7am ET)
 * needs this in addition to its own etHour/etWeekday check: those blocks'
 * own idempotency (a manifest/KV key already written today) only guards the
 * WORK each batch does, not the fetch that feeds it — runTop5Batch and
 * friends all share one fetchFullSlateEvents() call made unconditionally
 * before any of them run, and that fetch alone reaches every sport at real
 * Odds-API cost. Without this gate, three ticks in the target hour would
 * mean three full-slate fetches a day instead of one, even though the
 * batches themselves would still only ever generate picks once.
 */
function isTopOfHour(ms) {
  return new Date(ms).getUTCMinutes() === 0;
}

export default {
  /**
   * Fires every 20 minutes (see wrangler.toml's [triggers]) — most ticks are
   * a no-op for the once-daily/once-weekly gated tasks below. etHour/
   * etWeekday check the actual ET wall-clock, so every gated task self-
   * corrects across DST without a UTC cron needing hand-maintenance twice a
   * year, and still only fires once per matching hour even though the cron
   * itself ticks 3x within that hour.
   */
  async scheduled(event, env, ctx) {
    const now = event.scheduledTime ?? Date.now();

    // The minute schedule is live tennis (worker/src/tennis-live-plays.js), a KV
    // read and nothing else while no match is in play, and the live channels'
    // sweep (worker/src/discord-purge.js), a KV list. Nothing below runs on it.
    // The pre-game tennis leans (worker/src/discord-pregame.js): hourly. Tomorrow's slate goes up once from 9 PM ET,
    // and the calls posted so far are graded, their results to the tennis results channel. Nothing else runs on it.
    if (event.cron === PREGAME_CRON) {
      ctx.waitUntil(runPregame(env, now).catch((e) => console.error('Pre-game leans failed:', String(e?.message ?? e).slice(0, 120))));
      return;
    }

    if (event.cron === TENNIS_LIVE_CRON) {
      // The fast lane for the games in play (worker/src/live-probe.js runLiveFast): a game's odds read again every couple of minutes, its
      // plays built from the read, and a new play sent to its channel in the same pass. It stands down on the minutes the main schedules
      // run, so no two syncs of a league are ever side by side.
      ctx.waitUntil(runLiveFast(env, ctx, now)
        .then(async (r) => {
          if (r?.built?.includes('nba')) await syncBasketballDiscord(env, now);
          if (r?.built?.includes('nfl')) await syncFootballDiscord(env, now);
        })
        .catch((e) => console.error('Live fast lane failed:', String(e?.message ?? e).slice(0, 120))));
      // The swing (worker/src/live-swing.js): an NBA favourite behind after one quarter whose live spread is eight points better than it
      // closed, posted once with the real price and graded. Its own ledger, so it runs beside the syncs; a few store reads when no game is at that point.
      ctx.waitUntil(runLiveSwing(env, ctx, now).catch((e) => console.error('Swing alert failed:', String(e?.message ?? e).slice(0, 120))));
      // A manual post of today's pre-game tennis slate, when the runner has asked for one (worker/src/discord-pregame.js runPregameAsk): one
      // read of the store and out when it has not. Never on the minute the hourly pre-game run takes: the two share a ledger.
      if (new Date(now).getUTCMinutes() !== 5) ctx.waitUntil(runPregameAsk(env, now).catch((e) => console.error('Pre-game manual post failed:', String(e?.message ?? e).slice(0, 120))));
      // Every live card comes down 15 minutes after it went up. The sweep touches no ledger, so it runs beside the syncs.
      ctx.waitUntil(purgeLiveCards(env, now).catch((e) => console.error('Live purge failed:', String(e?.message ?? e).slice(0, 120))));
      // The two live tennis ticks in turn, then the owner's Discord once for both (worker/src/discord.js): a tracked play or a lean goes up when it
      // opens and its result goes to the results channel when it settles. One sync, never two side by side: each would post what the other had not yet marked.
      // A resting tick changed nothing, so there is nothing to send; with no webhook set the sync is a no-op.
      ctx.waitUntil((async () => {
        const live = await runTennisLiveTick(env, ctx, now).catch((e) => { console.error('Tennis live tick failed:', e); return null; });
        // The scores of the Challenger and ITF matches in play (worker/src/tennis-lower-live.js): a metered read, a few a day, resting in memory between them.
        const lower = await runLowerLiveTick(env, now).catch((e) => { console.error('Lower-tier live tick failed:', String(e?.message ?? e).slice(0, 120)); return null; });
        // A read below the tours can open more leans than one run posts: the sync keeps going for a few minutes after it.
        if (lower && !lower.skipped) lowerSyncUntil = now + LOWER_SYNC_MS;
        else if (lower?.fetchedAt && now - lower.fetchedAt < LOWER_SYNC_MS) lowerSyncUntil = Math.max(lowerSyncUntil, lower.fetchedAt + LOWER_SYNC_MS);
        if ((live && !live.skipped) || now < lowerSyncUntil) await syncLiveDiscord(env, now).catch((e) => console.error('Discord sync failed:', String(e?.message ?? e).slice(0, 120)));
      })());
      // The week's world rankings for the Challenger and ITF leans (worker/src/tennis-lower-ranks.js): a page a minute once a week, resting in memory otherwise.
      ctx.waitUntil(runLowerRanksTick(env, now).catch((e) => console.error('Lower-tier rankings tick failed:', String(e?.message ?? e).slice(0, 120))));
      // The results behind the Challenger and ITF reads (worker/src/tennis-research.js): at most one metered call a tick, a few a day, resting in memory otherwise.
      // Then the read of each match on the board from them, for the matches that have none or an old one: database reads only, no call to the source.
      ctx.waitUntil(runResearchTick(env, now).catch((e) => console.error('Tennis research tick failed:', String(e?.message ?? e).slice(0, 120)))
        .then(() => runResearchReadsTick(env, now)).catch((e) => console.error('Tennis research reads failed:', String(e?.message ?? e).slice(0, 120))));
      return;
    }

    // The live-props probe (worker/src/live-probe.js): one game, one
    // window, one props call a tick on either schedule.
    // Then the live NBA plays to the owner's Discord (worker/src/discord-nba.js): the probe has just rebuilt each game's slips.
    // With no webhook set this is a no-op.
    ctx.waitUntil(runLiveProbe(env, ctx, now).catch((e) => console.error('Live probe failed:', e))
      // The multi-game parlay (worker/src/live-cross.js): looked for right after the read, when every game's odds are fresh.
      .then(() => Promise.all(CROSS_ON.map((league) => runCross(env, league, now).catch((e) => console.error('Multi-game parlay failed:', String(e?.message ?? e).slice(0, 120))))))
      .then(() => syncBasketballDiscord(env, now))
      .catch((e) => console.error('Basketball Discord sync failed:', String(e?.message ?? e).slice(0, 120)))
      // And the live NFL plays to theirs, by the same rules.
      .then(() => syncFootballDiscord(env, now))
      .catch((e) => console.error('Football Discord sync failed:', String(e?.message ?? e).slice(0, 120))));
    // The finished games' live slips into the kept ledger (worker/src/live-board.js archiveLiveResults): every quarter hour
    // (2026-11-24: "the board should be updated throughout the day"; it was hourly), a few KV reads when nothing is new.
    if (event.cron !== TRENDS_CRON) ctx.waitUntil(archiveLiveResults(env, now, { posted: (league) => channelPlays(env, league) }).catch((e) => console.error('Live results archive failed:', e)));

    // The Trends build has its own schedule (wrangler.toml's second cron)
    // and so its own invocation and subrequest budget: a chunk of games is
    // hundreds of ESPN requests, and inside the main tick — after the
    // boards, the prop scans and the grading — it hit the per-invocation
    // limit and every game log came back unreachable. Nothing else runs on
    // this schedule.
    if (event.cron === TRENDS_CRON) {
      // The games come from the feed's events listing (free of credits —
      // worker/src/prop-legs.js's listLeagueGames), never the odds board.
      ctx.waitUntil(runTrendsBuild(env, ctx, now, { fetchFullSlate: async () => [] })
        // Then the day's Pixel's Picks from the rows just built, and the
        // grading of the last days' picks (worker/src/trend-picks.js) —
        // ESPN and KV only, no odds credits.
        .then(() => runTrendPicksGrading(env, ctx, now))
        .then(() => runTrendPicksDaily(env, ctx, now))
        // The tickets that just posted, to the users who asked for them
        // (worker/src/notifications.js's sendTicketNotifications sends
        // each ticket once, whatever tick posts it).
        .then((r) => (r && !r.skipped && r.posted > 0 ? sendTicketNotifications(env, now) : 0))
        .catch((e) => console.error('Trends build failed:', e))
        // The MVP Picks (worker/src/mvp-picks.js): one player's same-game parlay, from the rows just built and the
        // stored team records. KV only: no odds call and no model call. After the rest, and never in its way.
        .then(() => runMvpPicksGrading(env, ctx, now))
        .then(() => runMvpPicksDaily(env, ctx, now))
        .catch((e) => console.error('MVP picks failed:', e))
        // The site's picks to the owner's Discord (worker/src/discord-picks.js): the tickets just drawn go up as gold
        // cards, the ones just graded get their outcome under them. With no webhook set this is a no-op.
        .then(() => syncPicksDiscord(env, now))
        .catch((e) => console.error('Picks Discord sync failed:', String(e?.message ?? e).slice(0, 120))));
      // The UFC card's odds, breakdowns, picks and grading (worker/src/ufc-picks.js):
      // KV and the model, plus an odds read on its own cadence.
      ctx.waitUntil(runUfcTick(env, ctx, now)
        .then(async (r) => { if (r?.voided?.length) await sendUfcChangeNotifications(env, r, now); return r; })
        .then((r) => (r && !r.skipped && r.posted > 0 ? sendUfcTicketNotifications(env, now) : 0))
        .catch((e) => console.error('UFC tick failed:', e)));
      // The Tennis tab's plays and grading (worker/src/tennis-picks.js): the runner's card, the serve profiles, the feed.
      ctx.waitUntil(runTennisTick(env, ctx, now).catch((e) => console.error('Tennis tick failed:', e)));
      // Monday, 9 AM ET, the first tick of the hour: the weekly report of
      // the Pixel's Picks tickets (worker/src/weekly-report.js), to the
      // users who asked for it. Its own waitUntil, so a send failure
      // never touches the build.
      const clock = etClock(now);
      if (clock.weekday === 'Mon' && clock.hour === 9 && clock.minute < 15) {
        ctx.waitUntil(sendWeeklyTrackingReport(env, now).catch((e) => console.error('Weekly tracking report failed:', e)));
      }
      // 6am ET, the first tick of the hour: yesterday's live tennis results in one post to the results channel,
      // and on Monday the week's (worker/src/discord-results-digest.js). KV and the webhook only; with no results
      // webhook set it is a no-op. Its own waitUntil, as the weekly report above.
      // Every tick of this schedule: the digest gates itself to the hour (a day or week already posted is a KV read
      // and a skip) and posts a one-off riding a deploy (discord-results-digest.js's ONE_OFF) on the first tick.
      ctx.waitUntil(runResultsDigest(env, now).catch((e) => console.error('Results digest failed:', String(e?.message ?? e).slice(0, 120))));
      return;
    }
    // Trends only: the main tick does nothing (see TRENDS_ONLY).
    if (TRENDS_ONLY) return;

    // 4am ET: pre-warm the 'upcoming' board (the same "next games across
    // every sport" pull the Full Slate/Pixel Picks tabs make on their own
    // first tap) so it's already cached before anyone's awake, rather than
    // the very first user of the day paying for a cold fetch. This is a
    // cache warm, not a bigger pull than normal — it fetches exactly what
    // 'upcoming' already means, once, and normal on-demand 15-minute
    // caching carries the rest of the day exactly as it does today.
    if (etHour(now) === MORNING_PREWARM_HOUR && isTopOfHour(now)) {
      ctx.waitUntil(fetchSport('upcoming', env, ctx));
    }

    // Every tick: MLB starting-pitcher props (Outs Recorded, Strikeouts).
    // Not gated to one fixed hour — see worker/src/mlb-props.js's own header
    // for why: sportsbooks don't reliably post pitcher-prop boards long
    // before game time, so each game is scanned once it falls within a few
    // hours of its own first pitch, whichever tick first notices. Cheap on
    // every other tick — one cached KV read for the day's game list, no
    // fetch, when nothing is currently in-window.
    // The MLB scan is off (2026-10-27): the league left the site with the
    // 2026-10-19 narrowing, and every scan was still spending odds credits
    // — the month's quota ran out on 2026-10-25 and every board went dark.
    // Grading stays so the record settles.
    ctx.waitUntil(runMlbPropsGrading(env, ctx, now));

    // Every tick: NFL starting-QB props (Pass Completions, Pass Attempts) —
    // same per-game dynamic window as MLB props, see worker/src/nfl-props.js.
    ctx.waitUntil(runNflPropsScan(env, ctx, now, { fetchFullSlate: () => fetchFullSlateEvents(env, ctx) }));
    ctx.waitUntil(runNflPropsGrading(env, ctx, now));

    // Every tick: WNBA player props (PRA, Rebounds+Assists) — same per-game
    // dynamic window, see worker/src/wnba-props.js.
    // The WNBA scan is off for the same reason as the MLB one above.
    ctx.waitUntil(runWnbaPropsGrading(env, ctx, now));
    // Prop Play selection moved into the ordered selection chain below —
    // it has to be decided after the Play of the Day and before Pixel's
    // Picks so the day's boards never overlap. Grading stays here on every
    // tick, same as before.
    ctx.waitUntil(runPropPlayGrading(env, ctx, now));

    // Every tick: NHL player props (Shots on Goal) — same per-game dynamic
    // window, see worker/src/nhl-props.js.
    ctx.waitUntil(runNhlPropsScan(env, ctx, now, { fetchFullSlate: () => fetchFullSlateEvents(env, ctx) }));
    ctx.waitUntil(runNhlPropsGrading(env, ctx, now));

    // 3am ET: refresh the league-wide MLB batting/pitching snapshot "View
    // Stats" ranks every team against. Has to run standalone, with nothing
    // else in the same invocation — fetching all 30 teams alongside a live
    // request's own schedule/situational calls blew Cloudflare's per-
    // invocation subrequest cap (confirmed live). The result is one KV blob;
    // a live /mlb-stats request only ever reads it, never re-fetches it.
    if (etHour(now) === MLB_LEAGUE_STATS_HOUR && isTopOfHour(now)) {
      ctx.waitUntil(refreshMlbLeagueStats(env, ctx));
    }

    // Wednesday 5am ET: refresh the NFL team EPA/play snapshot (offense and
    // defense, rolling 8-game window) that team-form.js's applyTeamFormSignal
    // blends into NFL picks, and that docs/take-or-fade.js's football
    // evaluator reads for Tail or Fade. See nfl-efficiency.js's header for
    // why Wednesday and why this specific source. A failed fetch is a no-op
    // — refreshNflEfficiency leaves the previous week's cache in place.
    if (etWeekday(now) === NFL_EFFICIENCY_WEEKDAY && etHour(now) === NFL_EFFICIENCY_HOUR && isTopOfHour(now)) {
      ctx.waitUntil(refreshNflEfficiency(env));
    }

    // Every cron tick (15 min, not gated to the top of the hour — see
    // wrangler.toml's [triggers] comment for the credit-budget reasoning
    // behind that interval). Pixel's Picks, Full Slate tracking, and Play of
    // the Day each lock games in on their own per-game timeline (see
    // tracking.js's isPickWindowOpen/PICK_LEAD_HOURS): a game's pick locks
    // once IT is close enough to its own start, not the whole day's board at
    // once. Ungated as of 2026-08-14 (was hourly, a deliberate cost tradeoff
    // under the old Odds API plan) — now that the plan's monthly credit
    // ceiling is far above actual usage, a lock lands within 15 minutes of
    // its ideal moment instead of up to an hour, and the board's own prices
    // refresh on the same cadence.
    //
    // All three still share one full-slate fetch per tick (fetched once,
    // handed to each batch's own injectable fetchFullSlate parameter) for
    // the same reason as before: three independent fetch cycles would be
    // three real Odds-API charges and the same race-prone subrequest-
    // stampede risk the MMA schedule bug once had, for the same data. Each
    // batch is itself idempotent/self-healing (checks its own manifest/pool
    // state), so a retried or overlapping tick can't double-generate or
    // double-lock anything — the same property that makes running this
    // block every tick (rather than once/hour) safe: nothing here assumes
    // "this is the first time today," except runDailyLearning and the
    // notification/analysis-prewarm steps below, which already document
    // their own idempotency for exactly this reason.
    {
      const sharedSlate = fetchFullSlateEvents(env, ctx);
      const fetchFullSlate = () => sharedSlate;
      // Learn first, then pick: the daily learning review (worker/src/
      // daily-learning.js) digests yesterday's graded results into today's
      // reliability weights, and MUST finish before the selection batches
      // read the profile — otherwise today's picks would be chosen under
      // yesterday's lessons. The Full Slate batch is deliberately inside
      // the same chain but never reads the profile: it records the raw,
      // unadjusted engine so tomorrow's learning stays unbiased. Learning
      // failures fall through to the batches (catch → null) rather than
      // costing the day's picks; runDailyLearning is idempotent per ET
      // date, so calling it every tick (not just the first one) can't
      // double-learn — it's cheap to no-op once today's review exists.
      ctx.waitUntil(
        (async () => {
          const learningResult = await runDailyLearning(env, ctx, now, {
            getPicks: async () => {
              // Props are a real selection surface (graded by genuine edges,
              // like Pixel's Picks/Play of the Day), not a raw-evidence
              // tracker like Full Slate — so, like those two, they both feed
              // this review AND have their own runXPropsScan read its
              // weights back.
              const [top5, slate, mlbProps, nflProps, wnbaProps, nhlProps] = await Promise.all([
                getAllTrackedPicks(env, { now, days: LEARN_WINDOW_DAYS }),
                getAllFullSlateTracked(env, { now, days: LEARN_WINDOW_DAYS }),
                getAllMlbPropsTracked(env, { now, days: LEARN_WINDOW_DAYS }),
                getAllNflPropsTracked(env, { now, days: LEARN_WINDOW_DAYS }),
                getAllWnbaPropsTracked(env, { now, days: LEARN_WINDOW_DAYS }),
                getAllNhlPropsTracked(env, { now, days: LEARN_WINDOW_DAYS }),
              ]);
              return [...top5, ...slate, ...mlbProps, ...nflProps, ...wnbaProps, ...nhlProps];
            },
          }).catch(() => null);

          // Owner briefing on days the review actually adjusted something
          // (worker/src/learning-brief-email.js) — plain language, only
          // when changes.length > 0, at most once/day since the review
          // itself is idempotent per ET date (a skipped repeat run carries
          // no changes array at all). Best-effort: a mail failure never
          // touches the selection chain below.
          if (learningResult && !learningResult.skipped && learningResult.changes?.length) {
            ctx.waitUntil(sendLearningBriefEmail(env, learningResult, now));
          }

          // Top5's own "did it just become complete this tick" is the
          // clean first-time signal for the ideal, single "board's
          // complete" email — compare the count before and after this
          // tick's batch call, since runTop5Batch's "skipped" isn't that
          // signal (it validly no-ops on every tick once full, not just
          // the first).
          const top5Before = await getTop5(env, { now });
          const wasComplete = top5Before.length >= TOP5_COUNT;

          // The day's ranking, in order, per explicit product direction
          // (2026-08-21 reset): the Play of the Day is the slate's #1 pick
          // and is decided FIRST; the Prop Play second; Pixel's Picks are
          // the next 5 after both, with the flagships' games excluded
          // (tracking.js reads them from KV, which is why the awaits are
          // sequential and not a Promise.all — run concurrently, the
          // exclusion reads would race the writes and silently pass on an
          // empty set). Each step is idempotent per ET date and a failure
          // is caught so a bad POTD run can never cost the day's other
          // boards. The Full Slate batch doesn't read any of them, so it
          // runs alongside the Pixel's Picks draw.
          const potdResult = await runPotdDaily(env, ctx, now, { fetchFullSlate })
            .catch((e) => { console.error('Play of the Day selection failed:', e); return null; });
          await runPropPlayDaily(env, ctx, now)
            .catch((e) => console.error('Prop Play selection failed:', e));
          await Promise.all([
            runTop5Batch(env, ctx, now, { fetchFullSlate }),
            runFullSlateBatch(env, ctx, now, { fetchFullSlate }),
          ]);

          // AFTER that Promise.all, never inside it: the ladder's whole
          // selection rule is "not the Play of the Day, not the Prop Play,
          // nothing contradicting today's board", and it reads those from
          // KV. Run concurrently with the batch that writes them and it
          // would be reading a day that hasn't been decided yet — the
          // exclusions would silently pass on an empty set and the ladder
          // could post the exact pick it's supposed to avoid. Both surfaces
          // lock on the same signal (the day's field being settled), so by
          // the time this can pick at all, they're already written.
          ctx.waitUntil(
            runLadderDaily(env, ctx, now, {
              fetchFullSlate,
              getTop5Picks: () => getTop5(env, { now }),
            })
              .then(async (ladderResult) => {
                // Only when a rung actually posted on THIS tick. Safe against
                // double-sending by runLadderDaily's own one-shot guard: once
                // today's play exists it returns skipped:true on every later
                // tick, so this branch can only ever be entered once a day.
                if (ladderResult?.skipped === false && ladderResult.record) {
                  const { state } = await getLadder(env, now);
                  await sendLadderNotifications(env, ladderResult.record, state);
                }
              })
              .catch((e) => console.error('Ladder Challenge selection failed:', e)),
          );

          // Notify whoever opted in (see worker/src/account-handlers.js's
          // handleUpdateNotifications). Best-effort: notifications.js
          // swallows individual send failures itself, and this whole step
          // is wrapped so a D1 hiccup here can never cost the day's picks.
          //
          // Ideally this is exactly two emails a day total: one Play of
          // the Day, one Pixel's Picks once all 5 lock together. But since
          // each of the 5 slots now locks on its own per-game timeline
          // (tracking.js's PICK_LEAD_HOURS) rather than all at once, an
          // early slot's game can start well before a later slot's window
          // even opens — waiting for the full board in that case would
          // mean whoever opted in never hears about a pick before it's too
          // late to act on. NOTIFY_URGENCY_HOURS is the release valve: any
          // already-locked, not-yet-emailed pick within that window of its
          // own commence time goes out immediately in its own smaller
          // email instead of waiting on the rest of the board — sized
          // (2h) together with PICK_LEAD_HOURS so that in the worst case
          // (a lock landing as late as the hourly check cadence allows)
          // there's still at least an hour of notice, and in the common
          // case (most locks land promptly after their window opens)
          // there's enough runway left to bundle into the one ideal email
          // instead.
          const top5Picks = await getTop5(env, { now });
          const isNowComplete = top5Picks.length >= TOP5_COUNT;
          try {
            const sends = [];
            // One email per play this tick posted — today's, or tomorrow's
            // from the evening draw (potd.js's runPotdDaily), each dated.
            for (const day of potdResult?.posted ?? []) sends.push(sendPotdNotifications(env, day.record));

            if (!wasComplete && isNowComplete) {
              sends.push(sendPicksNotifications(env, top5Picks, { isFinal: true }));
              ctx.waitUntil(markTop5PickIdsNotified(env, now, top5Picks.map((p) => p.pickId)));
            } else if (!isNowComplete) {
              const notified = await getNotifiedTop5PickIds(env, now);
              const urgent = top5Picks.filter(
                (p) => !notified.has(p.pickId) && p.commenceMs - now <= NOTIFY_URGENCY_HOURS * 3600000,
              );
              if (urgent.length) {
                sends.push(sendPicksNotifications(env, urgent, { isFinal: false }));
                ctx.waitUntil(markTop5PickIdsNotified(env, now, urgent.map((p) => p.pickId)));
              }
            }

            await Promise.all(sends);
          } catch (e) {
            console.error('Notification send failed:', e);
          }

          // Warm each currently-locked Pixel's Picks write-up, so a newly-
          // locked slot's analysis is ready the moment anyone opens the
          // board rather than the first visitor paying a model call's
          // latency. Already-warmed picks are a cheap cache-hit KV read
          // (getOrGenerateAnalysis's own cache), so calling this for all 5
          // every hourly tick — not just newly-locked ones — costs almost
          // nothing once the board's been stable for a while. Play of the
          // Day already generates its own inside runPotdDaily.
          //
          // Sequential rather than parallel — this invocation has already
          // spent a full-slate fetch, and a burst of model calls alongside
          // it is exactly the per-invocation subrequest pressure that has
          // bitten this cron before. Failures are swallowed per pick: an
          // unwarmed analysis just falls back to the existing on-demand
          // /analysis path, so this is strictly a latency optimization and
          // can never cost the day's picks.
          try {
            for (const pick of top5Picks) {
              await getOrGenerateAnalysis(
                {
                  eventId: pick.eventId,
                  sportKey: pick.sportKey,
                  sportTitle: '',
                  home: pick.home,
                  away: pick.away,
                  // Must match the /analysis route's own candidate exactly —
                  // eventId + outcomeName are the analysis cache key, so a
                  // mismatch here would warm a key no client ever reads.
                  outcomeName: pick.outcomeName,
                },
                env,
                ctx,
                now,
              ).catch(() => null);
            }
          } catch {
            /* prewarm is best-effort; the on-demand path still covers it */
          }
        })(),
      );
    }

    // Every tick (15 min, not gated to the top of the hour): refresh the
    // closing-line snapshot for whatever's still pending and not yet
    // underway, and grade whatever now has a completed score. A pick gets
    // graded within 15 minutes of its game ending instead of sitting
    // "pending" for longer. Safe to run every tick for all three
    // trackers — CLV only touches games that haven't started, grading only
    // touches picks still pending — so there's no "already ran today" gate
    // needed the way the 2am batch has.
    ctx.waitUntil(runClvSnapshot(env, ctx, now));
    ctx.waitUntil(runGrading(env, ctx, now));
    ctx.waitUntil(runPotdClvSnapshot(env, ctx, now));
    ctx.waitUntil(runPotdGrading(env, ctx, now));
    // The ladder compounds, so its grading is what actually moves the
    // bankroll — a rung left ungraded stalls the whole climb, not just one
    // pick's record. Same every-tick, idempotent shape as the rest.
    ctx.waitUntil(runLadderGrading(env, ctx, now));
    ctx.waitUntil(runFullSlateClvSnapshot(env, ctx, now));
    ctx.waitUntil(runFullSlateGrading(env, ctx, now));
    // Self-healing: a still-pending pick's commenceMs can drift onto a
    // different ET calendar day than the one it's filed under — most often
    // tennis order-of-play pushing a match to the next day after it's
    // already locked in and tracked (see full-slate-tracking.js's own
    // runFullSlateDateResync/tracking.js's runTop5DateResync for the full
    // reasoning). Runs every tick so this never again requires a manual
    // admin migration call to fix.
    ctx.waitUntil(runFullSlateDateResync(env, ctx, now));
    ctx.waitUntil(runTop5DateResync(env, ctx, now));
    // Watchdog, every tick: scans every tracker for picks still `pending`
    // whose game started long enough ago that they should have settled, and
    // caches the report for GET /stale-picks. Detection only — it grades
    // nothing and writes no pick (see worker/src/stale-picks.js's own
    // header for why that separation is deliberate).
    //
    // The graders above are all self-healing in the normal case; what was
    // missing was any signal for the ABNORMAL case. A stuck pending pick is
    // invisible by design — it looks identical to one whose game simply
    // hasn't started — so every such incident so far was caught by a human
    // noticing it on the dashboard. Same reasoning as the reconciliation
    // pass below: that belongs on a timer, not on someone remembering to
    // look.
    ctx.waitUntil(runStalePickAudit(env, ctx, now));
    // 4am ET daily: reconciliation — the same three graders, but looking
    // back RECONCILE_LOOKBACK_DAYS instead of the every-tick default of 2,
    // plus a re-settle of tennis voids that a since-improved rule can now
    // decide.
    //
    // This exists because the short lookback has a sharp edge: a pick that
    // couldn't settle within two days of its date was stranded PERMANENTLY,
    // with no code path that would ever look at it again. That is not
    // hypothetical — a full WTA board sat unsettleable because the odds feed
    // never posts tennis results, and by the time ESPN was wired in as a
    // source those picks had long since aged out of every grading pass. They
    // only came back because someone noticed and ran a manual sweep.
    //
    // Same reasoning as the date-resync above: the fix belongs on a timer,
    // not in a runbook. Any future settlement improvement now heals its own
    // history within a day rather than waiting to be noticed.
    //
    // Cheap precisely because it should normally find nothing: each grader
    // returns immediately when no pick in its window is still pending, and
    // /scores is only fetched for sports that actually have one — so a
    // healthy night costs a handful of KV reads and no upstream credits.
    if (etHour(now) === RECONCILE_HOUR && isTopOfHour(now)) {
      // Pixel's Picks' own 3-of-5 accountability check runs in the same
      // nightly slot, and deliberately AFTER the graders above: it reviews
      // the most recent fully-settled day, so it wants the day's last
      // stragglers settled before it decides whether the standard was met.
      ctx.waitUntil((async () => {
        const opts = { lookbackDays: RECONCILE_LOOKBACK_DAYS };
        const results = {
          top5: await runGrading(env, ctx, now, opts).catch((e) => ({ error: String(e) })),
          fullSlate: await runFullSlateGrading(env, ctx, now, opts).catch((e) => ({ error: String(e) })),
          potd: await runPotdGrading(env, ctx, now, opts).catch((e) => ({ error: String(e) })),
          tennisVoids: await regradeFullSlateTennisVoids(env, ctx, { now, days: RECONCILE_LOOKBACK_DAYS })
            .catch((e) => ({ error: String(e) })),
        };
        // Logged only when it actually did something — a silent healthy
        // night is the expected case and shouldn't fill the tail with noise.
        const touched = (results.top5?.graded ?? 0) + (results.fullSlate?.graded ?? 0)
          + (results.tennisVoids?.regraded ?? 0) + (results.potd?.graded ? 1 : 0);
        if (touched > 0) console.log('Nightly reconciliation settled', touched, JSON.stringify(results));

        const board = await runBoardReview(env, ctx, now).catch((e) => ({ error: String(e) }));
        // Logged whenever it actually reached a verdict — unlike the
        // settlement counts above, a board that met or missed its standard
        // is worth a line either way, since that is the number the whole
        // feedback loop turns on.
        if (!board?.skipped) console.log('Pixel\'s Picks board review:', JSON.stringify(board));
      })());
    }

    // Retries today's Play of the Day write-up if the 2am generation attempt
    // came back empty — see backfillPotdAnalysis's own comment for why that
    // one-shot attempt needs a way to recover. No-ops (one KV get) once a
    // write-up exists, so running it every tick costs nothing once it's done
    // its job for the day.
    ctx.waitUntil(backfillPotdAnalysis(env, ctx, now));

    // Monday 7am ET: the weekly algorithm health review (worker/src/
    // algo-health.js) — looks at the last HEALTH_WINDOW_DAYS of graded
    // history, auto-pauses a sport+bet-type segment that's significantly
    // underperforming its own no-vig expectation, auto-resumes one that's
    // recovered, and can tighten (never loosen below the shipped default)
    // one global EV/Kelly/score floor if overall performance is weak.
    // runAlgoHealthReview is itself idempotent per ISO week, so a retried
    // or overlapping tick can't double-act.
    //
    // Reads the SAME six boards runDailyLearning already reads (see its own
    // getPicks above), not Pixel's Picks alone as it originally did. That
    // narrowness was a real hole rather than a scoping choice: the Full
    // Slate takes one pick per game per day and the prop pools take several
    // more, so the overwhelming majority of this app's graded record was
    // invisible to the one mechanism whose entire job is noticing a market
    // that stopped working. A segment could run deep into the red across
    // hundreds of Full Slate picks while its handful of Pixel's Picks
    // entries never reached MIN_SEGMENT_SAMPLE, and nothing would fire.
    //
    // Mixing a curated board with the deliberately-unfiltered Full Slate is
    // sound here specifically because the test is relative, not absolute:
    // segmentStats z-tests actual wins against the sum of each pick's OWN
    // consensusProb, so a Full Slate pick on a game with no real edge is
    // measured against the modest expectation it actually carried. What the
    // combined sample answers is "is the engine's read on this segment
    // wrong," which is the right question for both boards — and each pick
    // is tagged with its `source` so a pause names the board that drove it
    // (see algo-health.js's sourceBreakdown). The tag is added here, in
    // memory, and never written back to the stored record.
    if (etWeekday(now) === ALGO_HEALTH_WEEKDAY && etHour(now) === ALGO_HEALTH_HOUR && isTopOfHour(now)) {
      ctx.waitUntil(
        runAlgoHealthReview(env, ctx, now, {
          getPicks: async () => {
            const tagged = (picks, source) => (picks ?? []).map((p) => ({ ...p, source }));
            const opts = { now, days: HEALTH_WINDOW_DAYS };
            const [top5, slate, mlbProps, nflProps, wnbaProps, nhlProps, propPlays, ladder] =
              await Promise.all([
                getAllTrackedPicks(env, opts),
                getAllFullSlateTracked(env, opts),
                getAllMlbPropsTracked(env, opts),
                getAllNflPropsTracked(env, opts),
                getAllWnbaPropsTracked(env, opts),
                getAllNhlPropsTracked(env, opts),
                // Prop Play of the Day and the ladder are posted, graded
                // surfaces like any other, and were the last two boards
                // still invisible here. Prop plays only entered the sample
                // at all once their records started carrying consensusProb
                // (worker/src/prop-play.js's playConsensusProb) — without
                // it segmentStats has no expectation to test wins against
                // and drops every one, which is why "is the Prop Play any
                // good" had no mechanical answer before.
                getAllPropPlays(env, opts),
                getLadderHistory(env, opts),
              ]);
            // getLadderHistory returns { plays, runs, state, plan }, and each
            // play wraps its bet in `pick` with the stake beside it. Until
            // 2026-09-30 the object itself was spread into `tagged`, whose
            // `.map` threw on it — which is the actual reason this review ran
            // once (W33, before the ladder existed) and never again: every
            // later Monday died here, silently, inside waitUntil.
            const ladderPicks = (ladder?.plays ?? []).map((play) => ({
              ...play.pick, dateKey: play.dateKey, suggested_stake: play.stake,
            }));
            return [
              ...tagged(top5, 'top5'),
              ...tagged(slate, 'fullslate'),
              ...tagged(mlbProps, 'mlbprops'),
              ...tagged(nflProps, 'nflprops'),
              ...tagged(wnbaProps, 'wnbaprops'),
              ...tagged(nhlProps, 'nhlprops'),
              ...tagged(propPlays, 'propplay'),
              ...tagged(ladderPicks, 'ladder'),
            ];
          },
        })
          // Logged, never swallowed: this review ran once in W33 and silently
          // never again (see algo-health.js's HEALTH_WINDOW_DAYS), and no
          // segment was ever paused because nothing said it had stopped.
          .then((r) => console.log('Algorithm health review:', JSON.stringify(r).slice(0, 500)))
          .catch((e) => console.error('Algorithm health review failed:', e)),
      );

      // Same Monday-morning slot for the optional weekly tracking-dashboard
      // email digest (off by default — see account-handlers.js's
      // notify_tracking_report_email toggle). Independent ctx.waitUntil, not
      // folded into runAlgoHealthReview above: a report-send failure
      // shouldn't affect the health review, and vice versa.
      ctx.waitUntil(
        sendWeeklyTrackingReport(env, now).catch((e) =>
          console.error('Weekly tracking report failed:', e),
        ),
      );
    }

    // 8pm ET daily: the owner-only new-signups digest (worker/src/
    // onboarding-report.js) — who onboarded today, plus running totals for
    // the week and month. Independent ctx.waitUntil, same as the weekly
    // report above, so a send failure here can never affect anything else.
    if (etHour(now) === ADMIN_REPORT_HOUR && isTopOfHour(now)) {
      ctx.waitUntil(
        sendDailyOnboardingReport(env, now).catch((e) =>
          console.error('Daily onboarding report failed:', e),
        ),
      );
    }
  },

  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    const { pathname } = new URL(request.url);

    // Per-IP throttle (10/min) on every credential-adjacent endpoint:
    // login brute-forcing, reset-email spam toward a victim's inbox, and
    // scripted account creation all get cut off at the same gate.
    // Report-bug shares the mechanism under its own key prefix, so its
    // budget is independent. Backed by the QuotaManager Durable Object
    // (one instance per key via idFromName) rather than the platform's
    // [[ratelimits]] binding — see quota.js's handleRateLimit for why the
    // binding didn't actually work for this. Fails open if the DO call
    // errors — a rate-limiter outage should degrade to "no throttle,"
    // never to "nobody can log in."
    const rateLimited = (key, opts) => overLimit(env, key, opts);
    const AUTH_LIMITED_PATHS = new Set([
      '/api/auth/register',
      '/api/auth/login',
      '/api/auth/sso',
      '/api/auth/sso/complete',
      '/api/auth/forgot-password',
      '/api/auth/reset-password',
      '/api/auth/verify-email',
      '/api/auth/resend-verification',
      '/api/account/email',
      '/api/account/email/confirm',
    ]);
    // Every guess at the owner passphrase is counted, whatever route or
    // method carries it. This used to be a list of the owner-gated POST
    // routes, and a list goes stale: four routes added later were never on
    // it, and GET /tail-fade/quota (which answers `exempt: true` to the
    // right key) was no POST at all, so the passphrase could be guessed
    // there without limit. Now: any request that carries X-Owner-Key, and
    // any POST to an owner-gated route by prefix. Own key prefix so a burst
    // here can never eat into the auth/bug-report budgets or vice versa.
    const ownerRoute = pathname.startsWith('/admin/') || pathname === '/algo-health/resume'
      || pathname === '/algo-health/reset' || pathname === '/trends/build';
    const ownerAttempt = request.headers.has('X-Owner-Key') || (request.method === 'POST' && ownerRoute);
    // Bet-slip extraction spends real model credits on every call, and the
    // request body is an image, so an unthrottled endpoint is both a cost
    // and a bandwidth exposure. Its own key prefix, same as the others, so a
    // burst here can never eat the auth or bug-report budgets.
    const VISION_LIMITED_PATHS = new Set(['/tail-fade/extract']);
    if (ownerAttempt || (request.method === 'POST' && (AUTH_LIMITED_PATHS.has(pathname) || pathname === '/api/report-bug' || VISION_LIMITED_PATHS.has(pathname)))) {
      // An IPv6 visitor is counted by their /64, not by one of its endless addresses (see rate-limit.js).
      const ip = clientBucket(request);
      const prefix = ownerAttempt ? 'owner'
        : pathname === '/api/report-bug' ? 'bug'
        : VISION_LIMITED_PATHS.has(pathname) ? 'vision' : 'auth';
      if (await rateLimited(`${prefix}:${ip}`)) {
        return json({ error: 'Too many attempts — try again in a minute.' }, { status: 429, headers: cors });
      }
    }

    if (pathname === '/api/auth/register' && request.method === 'POST') {
      const res = await handleRegister(request, env, ctx);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/auth/verify-email' && request.method === 'POST') {
      const res = await handleVerifyEmail(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/auth/login' && request.method === 'POST') {
      const res = await handleLogin(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    // Single sign-on (worker/src/sso.js): which providers are set up (public values, for the sign-in page's
    // buttons), a provider's token checked and turned into a session, and a new account's username.
    if (pathname === '/api/auth/sso/providers' && request.method === 'GET') {
      return json({ providers: ssoProviders(env) }, { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } });
    }
    if (pathname === '/api/auth/sso' && request.method === 'POST') {
      const res = await handleSso(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }
    if (pathname === '/api/auth/sso/complete' && request.method === 'POST') {
      const res = await handleSsoComplete(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/auth/forgot-password' && request.method === 'POST') {
      const res = await handleForgotPassword(request, env, ctx);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/auth/reset-password' && request.method === 'POST') {
      const res = await handleResetPassword(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/auth/resend-verification' && request.method === 'POST') {
      const res = await handleResendVerification(request, env, ctx);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      const res = await handleLogout(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/auth/me' && request.method === 'GET') {
      const res = await handleMe(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/account/username' && request.method === 'PUT') {
      const res = await handleUpdateUsername(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/account/password' && request.method === 'PUT') {
      const res = await handleUpdatePassword(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/account/email' && request.method === 'POST') {
      const res = await handleRequestEmailChange(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/account/email/confirm' && request.method === 'POST') {
      const res = await handleConfirmEmailChange(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/account/notifications' && request.method === 'PUT') {
      const res = await handleUpdateNotifications(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/report-bug' && request.method === 'POST') {
      const res = await handleReportBug(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/account' && request.method === 'DELETE') {
      const res = await handleDeleteAccount(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    if (pathname === '/api/account/logout-all' && request.method === 'POST') {
      const res = await handleLogoutAll(request, env);
      return new Response(res.body, { status: res.status, headers: { ...cors, ...Object.fromEntries(res.headers) } });
    }

    // Live or finished box score (per-inning/quarter linescores — see
    // worker/src/boxscore.js) for one fixture already on the board. Free —
    // ESPN cdn scoreboard, never the odds feed. { box: null } is a normal
    // answer (unmatched fixture / not started / unsupported sport), not
    // an error: the card just keeps its plain score line.
    if (pathname === '/boxscore') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      // Every answer carries supportsLive: true — a deploy stamp, not a
      // per-fixture fact. The client warns (once) when it's absent, which is
      // how "the production worker predates live box scores" surfaces as a
      // console line instead of as live cards silently never growing a grid.
      const { searchParams } = new URL(request.url);
      const sportKey = searchParams.get('sport') ?? '';
      if (!hasBoxScore(sportKey)) {
        return json({ box: null, supportsLive: true, reason: 'unsupported sport' }, { headers: cors });
      }
      try {
        // reason/source always ride along ('unmatched', 'no_scoreboard',
        // 'pregame', ... / 'cdn' vs 'site') — opening this URL in a browser
        // is the whole remote-diagnosis story for "why is there no grid."
        const { box, reason, source, attempts } = await fetchBoxScore(
          {
            sportKey,
            home: searchParams.get('home') ?? '',
            away: searchParams.get('away') ?? '',
            date: searchParams.get('date') ?? '',
          },
          ctx,
        );
        // A finished box is immutable, but a live one is stale the moment the
        // half-inning turns — caching it for 5 minutes would pin the card to
        // an old inning no matter how often the slate re-asks. A null gets the
        // short TTL too: for a live fixture it usually means ESPN just hasn't
        // started serving the game yet, and a 5-minute cached null would keep
        // the grid off well into the first innings.
        const maxAge = box && (!box.status || box.status.completed) ? 300 : 30;
        // attempts lists every scoreboard page consulted and its verdict
        // ("cdn-dated:wrong_day", "cdn:ok", ...) — the one-paste answer to
        // "which page did this come from / why did every page refuse."
        return json({ box, reason, source, attempts, supportsLive: true }, { headers: { ...cors, 'Cache-Control': `public, max-age=${maxAge}` } });
      } catch (error) {
        return json({ box: null, supportsLive: true, reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    if (pathname === '/context') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      const { searchParams } = new URL(request.url);
      const sportKey = searchParams.get('sport') ?? '';

      if (!hasContext(sportKey)) {
        return json({ context: null, reason: 'unsupported sport' }, { headers: cors });
      }

      try {
        const context = await fetchContext(
          {
            sportKey,
            home: searchParams.get('home') ?? '',
            away: searchParams.get('away') ?? '',
          },
          ctx,
        );
        return json(
          { context },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=900' } },
        );
      } catch (error) {
        // Context is a bonus, never a blocker: a card without it is still a card.
        return json({ context: null, reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // Live venue weather for one NFL/MLB fixture, from the National Weather
    // Service — free, no key, no odds credit. Only ever asked for the two
    // outdoor US sports this app has a venue table for; every other sport
    // (and a game further out than NWS forecasts reach) gets null, not a
    // guess.
    if (pathname === '/weather') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      const { searchParams } = new URL(request.url);
      const sportKey = searchParams.get('sport') ?? '';
      const homeTeam = searchParams.get('home') ?? '';
      const commenceMs = Number(searchParams.get('commenceMs') ?? '');

      if (!hasVenue(sportKey) || !homeTeam || !Number.isFinite(commenceMs)) {
        return json({ weather: null, reason: 'unsupported sport or missing params' }, { headers: cors });
      }

      try {
        const weather = await fetchWeather({ sportKey, homeTeam, commenceMs }, ctx);
        return json(
          { weather },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=1800' } },
        );
      } catch (error) {
        return json({ weather: null, reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // MMA fighter research (UFC/PFL/DWCS — the Odds API bundles all of them
    // under one key, with no way to tell them apart at that layer). Free —
    // it reads Sherdog, not the odds feed.
    // AI-written matchup analysis, one per game per ET calendar day — see
    // analysis.js for the full design. Free to the client (reads/writes KV,
    // never touches the odds feed); the real cost is the model call itself,
    // which only happens on that game's first request of the day.
    if (pathname === '/analysis') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      const { searchParams } = new URL(request.url);
      // The fields come from the browser and go into a model prompt, and the
      // route is open to anyone, so they are held to the shape a real pick's
      // fields have (see publicAnalysisCandidate). outcomeName is the side
      // this app's own pricing already picked — the model builds its case
      // around it rather than independently guessing (see analysis.js), so
      // the write-up can never disagree with the pick shown next to it.
      const candidate = publicAnalysisCandidate(searchParams);
      if (!candidate) {
        return json({ analysis: null, reason: 'missing or malformed eventId/sportKey/home/away/outcomeName' }, { headers: cors });
      }
      try {
        // The owner key lifts every limit below and alone unlocks
        // &isPotd=true (getOrGenerateAnalysis's POTD variant: longer prompt,
        // higher maxTokens, its own cache namespace), for reproducing a
        // write-up failure by hand. &isAudit=true is Tail or Fade's per-leg
        // "why" — same depth as POTD, its own cache namespace, but framed as
        // the user's own bet rather than this app's pick (see analysis.js).
        const owner = request.headers.has('X-Owner-Key') && authorizeSettings(request, env).ok;
        const isPotd = owner && searchParams.get('isPotd') === 'true';
        const isAudit = searchParams.get('isAudit') === 'true';
        const now = Date.now();
        // A write-up already on file costs nothing to serve.
        let analysis = await getOrGenerateAnalysis(candidate, env, ctx, now, { isPotd, isAudit, cacheOnly: true });
        let reason;
        if (!analysis) {
          // Writing a new one is a paid model call, and this used to make
          // one for anyone, for any text, without limit. Now: none at all
          // while the boards are not drawn (TRENDS_ONLY: nothing the app
          // shows asks for one, so every such request is somebody else's),
          // and otherwise a daily allowance per visitor and for the site.
          if (owner) {
            analysis = await getOrGenerateAnalysis(candidate, env, ctx, now, { isPotd, isAudit });
          } else if (TRENDS_ONLY) {
            reason = 'write-ups are not being generated on request right now';
          } else if (await rateLimited(`analysis:${clientBucket(request)}`, { limit: ANALYSIS_DAILY_PER_VISITOR, windowSeconds: 86400 })
            || await rateLimited('analysis:site', { limit: ANALYSIS_DAILY_SITE, windowSeconds: 86400 })) {
            reason = 'the daily allowance of new write-ups is used up';
          } else {
            analysis = await getOrGenerateAnalysis(candidate, env, ctx, now, { isPotd, isAudit });
          }
        }
        return json(
          reason ? { analysis: null, reason } : { analysis },
          { headers: { ...cors, 'Cache-Control': analysis ? 'public, max-age=3600' : 'no-store' } },
        );
      } catch (error) {
        return json({ analysis: null, reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    if (pathname === '/mma-context') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      const { searchParams } = new URL(request.url);
      try {
        const context = await fetchMmaContext(
          {
            fighterA: searchParams.get('a') ?? '',
            fighterB: searchParams.get('b') ?? '',
          },
          ctx,
        );
        return json(
          { context },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=3600' } },
        );
      } catch (error) {
        return json({ context: null, reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // Finished MMA fights from ESPN's scoreboard (worker/src/ufc-events.js),
    // the same source worker/src/full-slate-tracking.js's grading pass
    // already trusts over the Odds API's own /scores for this sport — see
    // that function's own comment for why. Full Slate's client-side live/
    // finished badge (docs/app.js's slateGameState) had no equivalent: it
    // could only key off Odds API completion (rarely set for MMA — books
    // simply stop pricing a fight once it starts, they don't report a
    // result) or a server-tracked pick already having graded to won/lost,
    // which lags behind the actual finish and misses void grades entirely.
    // A fight card sat labelled "Live" long after it ended. This route lets
    // the client ask ESPN directly. Free — no odds credit — and cheap to
    // call on every poll: fetchMmaResults's own scoreboard fetch is already
    // cached (RESULTS_TTL, 300s) inside worker/src/ufc-events.js, so this
    // is a KV/cache read on every call after the first per window, not a
    // fresh ESPN hit per request.
    if (pathname === '/mma-results') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      try {
        const results = await fetchMmaResults(ctx);
        return json(
          { results },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ results: [], reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // Today's Play of the Day — written by the scheduled() cron, read-only
    // here. Free: reads KV, never touches the odds feed on this path.
    // `leaning` is the current pool leader when today's pick hasn't locked
    // yet (see potd.js's getPotdLeaning) — null once `potd` itself is set,
    // since there's nothing left to lean on at that point.
    // Head-to-head tennis player photos for "More Info", from Wikipedia
    // (see worker/src/tennis-photo.js for why: ESPN's tennis surface is a
    // dead end and the app's one paid tennis source has nowhere near the
    // budget). Free, no odds credits. { context: null } is a normal answer
    // (neither player has a confidently-matched Wikipedia photo), not an
    // error — the card just keeps the initials-circle fallback.
    if (pathname === '/tennis-photo') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      const { searchParams } = new URL(request.url);
      try {
        const context = await fetchTennisPhotos(
          {
            a: searchParams.get('a') ?? '',
            b: searchParams.get('b') ?? '',
          },
          ctx,
        );
        return json(
          { context },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=3600' } },
        );
      } catch (error) {
        return json({ context: null, reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    if (pathname === '/prop-play-history' && request.method === 'GET') {
      try {
        const picks = await getAllPropPlays(env);
        return json({ picks }, { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } });
      } catch (error) {
        return json({ picks: [], reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // Bet-slip image extraction for Tail or Fade (worker/src/slip-vision.js).
    // POST rather than GET because the payload is an image, and server-side
    // because the API key cannot go to the browser and the alternative —
    // shipping a WASM OCR bundle to every visitor for a feature most never
    // open — is a far worse trade.
    // Read-only: what's left today. Lets the drawer show the allowance
    // before a user commits to an upload, rather than after it is refused.
    if (pathname === '/tail-fade/quota') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      try {
        return json(await getQuotaUsage(request, env, { authenticate: authenticateRequest }), { headers: cors });
      } catch (error) {
        console.error('Tail or Fade quota read failed:', error);
        return json({ error: 'The allowance could not be read just now.' }, { status: 500, headers: cors });
      }
    }

    if (pathname === '/tail-fade/extract') {
      if (request.method !== 'POST') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      // Daily per-user ceiling on top of the per-minute burst limiter above
      // — those answer different questions (a loop vs. a costly day), and
      // the owner is exempt so a debugging session can't be stopped by the
      // feature it is debugging. Consumed BEFORE the paid call: a request
      // that fails upstream has already cost the spend.
      // A body far past the largest image the reader takes is refused on
      // its declared length, before any of it is read or a unit is spent.
      if (Number(request.headers.get('Content-Length')) > MAX_IMAGE_BASE64_BYTES + 64 * 1024) {
        return json({ error: 'That image is too large — please crop it to the slip itself or reduce its size.', legs: [] }, { status: 413, headers: cors });
      }
      const quota = await consumeQuota(request, env, { authenticate: authenticateRequest });
      if (!quota.allowed) {
        return json(
          { error: quota.message, legs: [], quota: { used: quota.used, limit: quota.limit, remaining: 0 } },
          { status: 429, headers: cors },
        );
      }

      try {
        const body = await request.json();
        // Accepts either a full data: URL or a bare base64 string plus a
        // mediaType — the browser produces the former naturally from
        // FileReader, and hand-written callers tend to send the latter.
        let image = String(body?.image ?? '');
        let mediaType = String(body?.mediaType ?? '');
        const dataUrl = image.match(/^data:([^;,]+);base64,(.*)$/s);
        if (dataUrl) {
          mediaType = mediaType || dataUrl[1];
          image = dataUrl[2];
        }
        const result = await extractSlipFromImage(image, mediaType, env);
        // Echoed so the drawer can show what's left without a second call.
        return json({
          ...result,
          quota: quota.exempt
            ? { exempt: true }
            : { used: quota.used, limit: quota.limit, remaining: quota.remaining },
        }, { headers: cors });
      } catch (error) {
        // 422 rather than 500: every throw from extractSlipFromImage is a
        // problem with what was sent (wrong type, too large, unconfigured),
        // and the message is written to be shown to the user as-is.
        return json({ error: error.message, legs: [] }, { status: 422, headers: cors });
      }
    }

    if (pathname === '/prop-play') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      try {
        // ?date=YYYY-MM-DD reads a past day's record; ?debug=1 re-runs the
        // selection with its full decision trace (which legs were rejected
        // and why) — the shapes ESPN and the alternate markets return can't
        // be verified anywhere but live, so the trace IS the debugger.
        const url = new URL(request.url);
        // The trace re-runs the day's selection, so it takes the owner key; without it ?debug=1 is an ordinary read.
        const debug = url.searchParams.get('debug') === '1' && request.headers.has('X-Owner-Key') && authorizeSettings(request, env).ok;
        const date = url.searchParams.get('date');
        if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
          const raw = await env.POTD_KV.get(`propplay:${date}`);
          const past = raw ? JSON.parse(raw) : null;
          const pastAnalysis = past
            ? await getOrGeneratePropAnalysis(past, env, ctx, Date.now()).catch(() => null)
            : null;
          return json(
            { propPlay: past ? { ...past, analysis: pastAnalysis } : null },
            { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
          );
        }
        const result = await runPropPlayDaily(env, ctx, Date.now(), { debug });
        // The sharp write-up for the ticket, generated on the first read of
        // the day and cached in KV from then on — the same lazy pattern
        // /analysis uses for a game, rather than blocking the daily draw on a
        // model call. Attached to the record here rather than stored inside
        // it so a play written before this existed still picks one up.
        const propAnalysis = result.record
          ? await getOrGeneratePropAnalysis(result.record, env, ctx, Date.now()).catch(() => null)
          : null;
        return json(
          {
            propPlay: result.record ? { ...result.record, analysis: propAnalysis } : null,
            // Why there is no play today, when there isn't — the gates found
            // nothing, or there was nothing to scan. Always present so the
            // card can say so instead of rendering nothing.
            hold: result.record ? null : (result.reason ?? null),
            ...(debug ? { created: result.created, reason: result.reason ?? null, trace: result.trace ?? null, wouldPost: result.wouldPost ?? null } : {}),
          },
          { headers: { ...cors, 'Cache-Control': debug ? 'no-store' : 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ propPlay: null, reason: String(error).slice(0, 160) }, { headers: cors });
      }
    }

    // The Ladder Challenge's live state: the current climb, the day's rung,
    // and the ideal plan the section draws. KV only, no odds credit.
    // Trends (docs/trends.js): every player-prop line on the day's games
    // with the player's hit rate at that number, built by the scheduled
    // tick (worker/src/trends.js) and served from KV. ?sport= picks the
    // league; the default is the first with rows.
    // The Players tab (worker/src/player-search.js): the league's player
    // index for the type-ahead, and one player's game log at a stat. KV
    // only, from the runner's ESPN bundle.
    if (pathname === '/players' && request.method === 'GET') {
      const sportKey = new URL(request.url).searchParams.get('sport') ?? 'basketball_nba';
      if (!isTrendKey(sportKey)) return json({ error: 'unknown sport' }, { status: 400, headers: cors });
      // A group's index is its leagues' players side by side, each carrying the league its log lives under.
      const keys = trendKeysOf(sportKey);
      const parts = await Promise.all(keys.map((k) => getPlayerIndex(env, k)));
      const index = keys.length === 1 ? parts[0] : { sportKey, builtAt: parts.reduce((m, p) => (p.builtAt && (!m || p.builtAt > m) ? p.builtAt : m), null), players: parts.flatMap((p) => (p.players ?? []).map((x) => ({ ...x, sportKey: p.sportKey }))) };
      return json({ ...index, stats: playerStats(keys[0]) }, { headers: { ...cors, 'Cache-Control': 'public, max-age=1800' } });
    }
    if (pathname === '/player' && request.method === 'GET') {
      const q = new URL(request.url).searchParams;
      const sportKey = q.get('sport') ?? 'basketball_nba';
      const stat = q.get('stat') ?? '';
      if (!TREND_ENABLED_SPORTS.includes(sportKey) || !playerStats(sportKey).some((x) => x.key === stat)) return json({ error: 'unknown sport or stat' }, { status: 400, headers: cors });
      const log = await getPlayerLog(env, sportKey, q.get('team') ?? '', q.get('id') ?? '', stat);
      if (!log) return json({ error: 'no game log for that player' }, { status: 404, headers: cors });
      log.player.injury = injuryFor(await loadInjuries(env, sportKey), log.player.id);
      return json(log, { headers: { ...cors, 'Cache-Control': 'public, max-age=600' } });
    }

    // The UFC side (worker/src/ufc-card.js): the cards the runner wrote, one
    // event with its bouts (the next one by default), the fighter index and
    // one fighter's profile and history.
    // The custom parlay's check before the slip (worker/src/live-probe.js checkLiveLines): the ticked lines read again at their book.
    // It spends odds credits, so it is a signed-in user's, a few a minute; anyone else's ticket goes on with the board there is.
    if (pathname === '/live/check' && request.method === 'POST') {
      const who = await authenticateRequest(request, env);
      if (!who) return json({ ok: false, reason: 'sign in' }, { status: 401, headers: { ...cors, 'Cache-Control': 'no-store' } });
      if (await overLimit(env, `livecheck:${who.userId}`, { limit: 6, windowSeconds: 60 })) return json({ ok: true, read: [], skipped: [], reason: 'slow down' }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
      const body = await request.json().catch(() => null);
      const asked = typeof body?.book === 'string' && LIVE_BOOKS.includes(body.book) ? body.book : null;
      if (!asked) return json({ ok: false, reason: 'book' }, { status: 400, headers: cors });
      const out = await checkLiveLines(env, { book: asked, legs: body?.legs }, Date.now()).catch((e) => { console.error('Live check failed:', String(e?.message ?? e).slice(0, 120)); return { ok: true, read: [], skipped: [] }; });
      // What it cost is the owner's to see (/live/probe), not the caller's.
      return json({ ok: out.ok !== false, read: (out.read ?? []).map((r) => r.game), skipped: (out.skipped ?? []).length }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
    }

    // The Live tab's board (worker/src/live-board.js): the watched games, their last reads, the lines and the play.
    if (pathname === '/live' && request.method === 'GET') {
      // The board, and tennis beside it (worker/src/tennis-live.js: the day's singles from ESPN with the Tennis tab's plays on them).
      const now = Date.now();
      // ?legs=<book>: the board also carries each game's legs at that one book (the custom parlay, docs/live-builder.js). A book not on the live list asks for nothing.
      const asked = new URL(request.url).searchParams.get('legs');
      const legsBook = asked && LIVE_BOOKS.includes(asked) ? asked : null;
      const [board, tennis, tennisLive] = await Promise.all([getLiveBoard(env, now, { ctx, legsBook }), getTennisLive(env, now).catch((e) => { console.error('Tennis live failed:', e); return null; }), getTennisLivePlays(env, now).catch((e) => { console.error('Tennis live plays failed:', e); return null; })]);
      // tennisLive: the matches in play read game by game, the live plays and their record (worker/src/tennis-live-plays.js).
      // tennisLower: the Challenger and ITF matches in play at the last metered read, each with its call (worker/src/tennis-lower-live.js).
      const tennisLower = await getLowerLive(env, now).catch(() => null);
      // cross: the multi-game parlays still open (worker/src/live-cross.js), each with where its players stand and every book's price.
      const cross = await getCrossBoard(env, now).catch((e) => { console.error('Multi-game board failed:', String(e?.message ?? e).slice(0, 120)); return []; });
      // swing: the day's swing alerts and their record (worker/src/live-swing.js).
      const swing = await getSwing(env, now).catch(() => null);
      return json({ ...board, cross, swing, tennis, tennisLive, tennisLower }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
    }
    // Last night's slips graded against the final box scores (worker/src/live-board.js): read-only.
    if (pathname === '/live/recap' && request.method === 'GET') {
      return json(await getLiveRecap(env), { headers: { ...cors, 'Cache-Control': 'no-store' } });
    }
    // The live slips' kept results, month by month (worker/src/live-board.js): read-only, what the Results tab draws.
    if (pathname === '/live/results' && request.method === 'GET') {
      return json(await getLiveResults(env), { headers: { ...cors, 'Cache-Control': 'public, max-age=60' } });
    }
    // Every live play posted in the last four days and how it settled (worker/src/discord-nba.js postedPlays): read-only, for studying the record.
    if (pathname === '/live/posted' && request.method === 'GET') {
      return json({ at: Date.now(), nba: await postedPlays(env, 'nba'), nfl: await postedPlays(env, 'nfl') }, { headers: { ...cors, 'Cache-Control': 'public, max-age=60' } });
    }
    // The live-props probe's logs (worker/src/live-probe.js): read-only.
    if (pathname === '/live/probe' && request.method === 'GET') {
      const q = new URL(request.url).searchParams;
      // The two ids become the ends of KV keys, so they are held to what an id is: an unchecked one read any key under those prefixes.
      const [event, espn] = [q.get('event'), q.get('espn')];
      if ([event, espn].some((v) => v != null && !/^[A-Za-z0-9_-]{1,64}$/.test(v))) return json({ error: 'event and espn are ids' }, { status: 400, headers: cors });
      return json({ ...(await getLiveProbe(env, { eventId: event, espnEventId: espn })), fast: await liveFastStatus(env).catch(() => null), check: await liveCheckStatus(env).catch(() => null), cross: await crossStatus(env).catch(() => null) }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
    }

    if (pathname === '/ufc/events' && request.method === 'GET') {
      const index = await getUfcEvents(env);
      return json({ ...index, next: nextUfcEvent(index.events)?.id ?? null }, { headers: { ...cors, 'Cache-Control': 'public, max-age=120' } });
    }
    if (pathname === '/ufc/event' && request.method === 'GET') {
      const want = new URL(request.url).searchParams.get('id');
      const index = await getUfcEvents(env);
      const id = want || nextUfcEvent(index.events)?.id;
      const event = await getUfcEvent(env, id);
      if (!event) return json({ error: 'no card yet' }, { status: 404, headers: cors });
      return json({ event, events: index.events, builtAt: index.builtAt }, { headers: { ...cors, 'Cache-Control': 'public, max-age=120' } });
    }
    if (pathname === '/ufc/picks' && request.method === 'GET') {
      return json(await getUfcPicks(env), { headers: { ...cors, 'Cache-Control': 'public, max-age=120' } });
    }
    // The matchup read's records (worker/src/matchup.js): how many games, players and teams are on file. Counts only.
    if (pathname === '/matchup/status' && request.method === 'GET') {
      const q = new URL(request.url).searchParams;
      const look = q.get('player') || q.get('team') ? await matchupLook(env, { athleteId: (q.get('player') ?? '').slice(0, 12) || null, team: (q.get('team') ?? '').slice(0, 5) || null }) : null;
      return json({ nba: await matchupStatus(env, 'basketball_nba'), nfl: await matchupStatus(env, 'americanfootball_nfl'), ...(look ? { look } : {}) }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
    }
    // The Tennis tab (worker/src/tennis-picks.js): today's plays that clear the bar, the matches read, the record.
    if (pathname === '/tennis/picks' && request.method === 'GET') {
      // favourites: the favourites parlays the pre-game channel was sent (worker/src/discord-pregame.js favouritesBoard), with their own count.
      return json({ ...(await getTennisPicks(env)), favourites: await favouritesBoard(env).catch(() => null) }, { headers: { ...cors, 'Cache-Control': 'public, max-age=120' } });
    }
    // Tennis in the Trends tab (worker/src/tennis-trends.js): every player's consistent lines, aces modeled from the rate.
    if (pathname === '/tennis/trends' && request.method === 'GET') {
      return json(await getTennisTrends(env), { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } });
    }
    // Tennis in the Parlay Builder (worker/src/tennis-picks.js builderLegs): every priced leg on the matches read, scored.
    // Live tennis on its own: the reads of the matches in play, the live plays and their record.
    if (pathname === '/tennis/live' && request.method === 'GET') {
      return json({ ...(await getTennisLivePlays(env)), lower: await getLowerLive(env, Date.now(), { debug: true }).catch(() => null), ranks: await lowerRanksStatus(env).catch(() => null) }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
    }
    // Where the research behind the Challenger and ITF reads stands: public results and counts, nothing of an account.
    if (pathname === '/tennis/research' && request.method === 'GET') {
      return json(await researchStatus(env), { headers: { ...cors, 'Cache-Control': 'no-store' } });
    }
    // The lean rule tested against the results on file and the prices kept with them: made with the ratings, read here.
    if (pathname === '/tennis/research/backtest' && request.method === 'GET') {
      return json((await getResearchBacktest(env)) ?? { samples: 0 }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
    }
    if (pathname === '/tennis/parlay' && request.method === 'GET') {
      return json(await getTennisParlay(env), { headers: { ...cors, 'Cache-Control': 'public, max-age=120' } });
    }
    if (pathname === '/ufc/fighters' && request.method === 'GET') {
      return json(await getUfcFighters(env), { headers: { ...cors, 'Cache-Control': 'public, max-age=1800' } });
    }
    if (pathname === '/ufc/fighter' && request.method === 'GET') {
      const fighter = await getUfcFighter(env, new URL(request.url).searchParams.get('id') ?? '');
      if (!fighter) return json({ error: 'no profile for that fighter yet' }, { status: 404, headers: cors });
      return json(fighter, { headers: { ...cors, 'Cache-Control': 'public, max-age=600' } });
    }

    // The Parlay Builder's breakdown of one leg (worker/src/parlay-builder.js):
    // the model's read of a stored Trends row, cached for the day.
    // "Too good to be true?" for one Trends line (worker/src/line-check.js): the flags read off the line and the lineup around it.
    // The stored rows, the bundled logs, the injury report and ESPN's free summary: no odds call, no model call.
    if (pathname === '/trends/check' && request.method === 'GET') {
      const q = new URL(request.url).searchParams;
      const sportKey = q.get('sport') ?? 'basketball_nba';
      const rowId = q.get('id') ?? '';
      if (!TREND_ENABLED_SPORTS.includes(sportKey) || !rowId || rowId.length > 300) return json({ error: 'unknown sport or line' }, { status: 400, headers: cors });
      try {
        const out = await lineCheck(env, sportKey, rowId, ctx);
        if (!out) return json({ error: 'that line is no longer on the board' }, { status: 404, headers: cors });
        return json(out, { headers: { ...cors, 'Cache-Control': 'public, max-age=600' } });
      } catch (error) {
        return json({ error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }

    // The red flags on a list of lines, for the Parlay Builder's "leave out red flags" (worker/src/line-check.js's redFlags):
    // the same stored records the card above reads, once for the whole list. No odds call, no model call.
    if (pathname === '/trends/flags' && request.method === 'GET') {
      const q = new URL(request.url).searchParams;
      const sportKey = q.get('sport') ?? 'basketball_nba';
      const ids = q.getAll('id').filter((id) => id && id.length <= 300);
      if (!TREND_ENABLED_SPORTS.includes(sportKey) || !ids.length || ids.length > RED_CHECK_LINES) return json({ error: `a sport and one to ${RED_CHECK_LINES} lines` }, { status: 400, headers: cors });
      try {
        return json(await redFlags(env, sportKey, ids, ctx), { headers: { ...cors, 'Cache-Control': 'public, max-age=600' } });
      } catch (error) {
        return json({ error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }

    if (pathname === '/parlay/leg' && request.method === 'GET') {
      const q = new URL(request.url).searchParams;
      const sportKey = q.get('sport') ?? 'basketball_nba';
      const rowId = q.get('id') ?? '';
      if (!TREND_ENABLED_SPORTS.includes(sportKey) || !rowId) return json({ error: 'unknown sport or line' }, { status: 400, headers: cors });
      try {
        // The visitor, for the day's per-person model budget (worker/src/parlay-builder.js's DAILY_MODEL_READS_PER_PERSON).
        const who = request.headers.get('cf-connecting-ip') ?? null;
        const out = await legBreakdown(env, sportKey, rowId, ctx, { who });
        if (!out) return json({ error: 'that line is no longer on the board' }, { status: 404, headers: cors });
        return json(out, { headers: { ...cors, 'Cache-Control': out.capped ? 'no-store' : 'public, max-age=600' } });
      } catch (error) {
        return json({ error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }

    // Today's Pixel's Picks and the last 30 days, with the running record
    // (worker/src/trend-picks.js). KV only.
    // The personal ticket is gone (2026-11-12 direction: every user sees the same Pixel's Pick): the route answers that plainly to an old client.
    if (pathname === '/trend-picks/mine') return json({ error: 'The personal ticket was retired; everyone sees the same Pixel\'s Pick.', retired: true }, { status: 410, headers: cors });

    // The US state this request came from, as Cloudflare reads it: the app writes it into Caesars' and BetMGM's
    // slip links, which are a site a state (docs/book-links.js withState). Nothing is stored.
    // The page behind a card's "More info" button (worker/src/play-page.js): one play in full. No script, its own styles.
    const playRoute = request.method === 'GET' ? pathname.match(/^\/play\/([^/]{1,120})$/) : null;
    if (playRoute) {
      let playId = ''; try { playId = decodeURIComponent(playRoute[1]); } catch { playId = ''; }
      const play = await findLivePlay(env, playId);
      const html = play ? playPage(play, { record: await recordForPlay(env, play) }) : missingPlayPage();
      return new Response(html, { status: play ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'Content-Security-Policy': "default-src 'none'; img-src https://perpetualpicks.com https://pixel-pick-odds.mgbouldering.workers.dev; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors https://perpetualpicks.com", 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' } });
    }
    // A play's card as a picture (worker/src/card-svg.js draws it, card-render.js makes the PNG): for the stats page, and
    // as .json a report that the renderer works here (its size and how long it took), which a probe can read.
    const cardRoute = request.method === 'GET' ? pathname.match(/^\/card\/([^/]{1,120})\.(png|json)$/) : null;
    if (cardRoute) {
      let playId = ''; try { playId = decodeURIComponent(cardRoute[1]); } catch { playId = ''; }
      const play = await findLivePlay(env, playId);
      if (!play) return json({ error: 'no such play' }, { status: 404, headers: cors });
      // Drawing costs CPU, so a drawn card is kept at the edge under the play and its state: a settled card for a day, an open one for ten minutes.
      const settled = play.status === 'graded' || play.status === 'void';
      const kept = new Request(`${new URL(request.url).origin}/card/${encodeURIComponent(play.id)}.png?s=${settled ? `${play.status}-${play.result ?? ''}` : 'open'}&v=${CARD_VERSION}`);
      const edge = globalThis.caches?.default ?? null;
      try {
        const hit = edge ? await edge.match(kept).catch(() => null) : null;
        if (hit && cardRoute[2] === 'png') return hit;
        if (hit) return json({ ok: true, id: play.id, status: play.status, kept: true }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
        const started = Date.now();
        const { renderCardPng } = await import('./card-render.js');
        const png = await renderCardPng(play);
        const picture = new Response(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': `public, max-age=${settled ? 86400 : 600}`, 'X-Content-Type-Options': 'nosniff' } });
        if (edge) ctx.waitUntil(edge.put(kept, picture.clone()).catch(() => {}));
        if (cardRoute[2] === 'json') return json({ ok: true, id: play.id, status: play.status, bytes: png.length, ms: Date.now() - started, png: png[0] === 0x89 && png[1] === 0x50 }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
        return picture;
      } catch (error) {
        return json({ ok: false, error: String(error?.message ?? error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    // A book link on a Discord card (worker/src/discord.js bookRedirect): the play's own stored link for that book, finished for the reader's state and phone.
    const go = request.method === 'GET' ? pathname.match(/^\/go\/([^/]{1,120})\/([a-z0-9_]{1,40})$/) : null;
    if (go) {
      let playId = ''; try { playId = decodeURIComponent(go[1]); } catch { playId = ''; }
      // A live NFL or NBA post's book ("live:<league>:<post>", worker/src/discord-nba.js): the slip is made now, from the odds now.
      const who = { region: request.cf?.regionCode ?? null, userAgent: request.headers.get('User-Agent') ?? '' };
      const to = playId.startsWith('live:') ? await liveBookRedirect(env, playId, go[2], who).catch(() => 'https://perpetualpicks.com/app.html') : await bookRedirect(env, playId, go[2], who);
      return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
    }

    // Whether the Discord alerts are set up and working (worker/src/discord.js): yes or no and when, never the address.
    if (pathname === '/discord/status' && request.method === 'GET') {
      return json({ ...(await discordStatus(env)), basketball: await basketballStatus(env), football: await footballStatus(env), digest: await digestStatus(env), picks: await picksStatus(env), pregame: await pregameStatus(env) }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
    }

    // Owner-only (the settings key): post the results channel's roll-ups now rather than at 6am ET
    // (worker/src/discord-results-digest.js). A day or week already posted is skipped and said so.
    if (pathname === '/discord/digest/run' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        // `day` (an ET date, YYYY-MM-DD, in the body or the query): that day's roll-up alone, "so far" while its window is open.
        let day = url.searchParams.get('day');
        if (!day && request.headers.get('content-type')?.includes('application/json')) { try { day = (await request.json())?.day ?? null; } catch { day = null; } }
        day = /^\d{4}-\d{2}-\d{2}$/.test(String(day ?? '')) ? String(day) : null;
        return json(await runResultsDigest(env, Date.now(), { force: true, day }), { headers: { ...cors, 'Cache-Control': 'no-store' } });
      } catch (e) {
        return json({ error: String(e?.message ?? e).slice(0, 200) }, { status: 502, headers: cors });
      }
    }

    if (pathname === '/region' && request.method === 'GET') {
      return json({ country: request.cf?.country ?? null, region: request.cf?.regionCode ?? null }, { headers: { ...cors, 'Cache-Control': 'private, no-store' } });
    }

    // The MVP Picks alone (they also ride /trend-picks): today's, the days before and the tracked record. Stored records only.
    if (pathname === '/mvp-picks' && request.method === 'GET') {
      try { return json(await getMvpPicks(env, Date.now()), { headers: { ...cors, 'Cache-Control': 'public, max-age=120' } }); }
      catch (error) { return json({ today: null, history: [], record: null, error: String(error).slice(0, 120) }, { status: 500, headers: cors }); }
    }

    // What a day's board would give the high-floor ticket under each setting: counts and lines off the stored board, nothing posted.
    if (pathname === '/trend-picks/floor' && request.method === 'GET') {
      try {
        const date = new URL(request.url).searchParams.get('date');
        return json(await floorPreview(env, /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? date : null, Date.now()), { headers: { ...cors, 'Cache-Control': 'no-store' } });
      } catch (error) {
        return json({ error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }
    if (pathname === '/trend-picks' && request.method === 'GET') {
      try {
        const data = await getTrendPicks(env, Date.now());
        // Today's legs carry the injury report as of the last half hour.
        if (data.today?.bets?.length) {
          const reports = Object.fromEntries(await Promise.all(TREND_ENABLED_SPORTS.map(async (k) => [k, await loadInjuries(env, k)])));
          data.today = { ...data.today, bets: data.today.bets.map((b) => ({ ...b, legs: b.legs.map((l) => ({ ...l, injury: injuryFor(reports[l.sportKey], l.athleteId) })) })) };
        }
        // The MVP Picks ride the same answer: the tab and the Results board read them from here.
        data.mvp = await getMvpPicks(env, Date.now()).catch(() => null);
        return json(data, { headers: { ...cors, 'Cache-Control': 'public, max-age=120' } });
      } catch (error) {
        return json({ today: null, history: [], record: null, error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }

    if (pathname === '/trends' && request.method === 'GET') {
      try {
        const wanted = new URL(request.url).searchParams.get('sport');
        const keys = wanted && isTrendKey(wanted) ? [wanted] : TREND_TABS;
        // The Trends tab asks for PrizePicks' goblins and demons on numbers no sportsbook prices (rows with no price); nothing else is sent them.
        const pickem = new URL(request.url).searchParams.get('pickem') === '1';
        // Each league's stored rows are read once per request: the board and the list of leagues under it share the read.
        const reads = new Map();
        const read = (k) => { if (!reads.has(k)) reads.set(k, getTrendsFor(env, k, { pickem })); return reads.get(k); };
        const all = await Promise.all(keys.map(read));
        const found = all.find((t) => t.rows.length) ?? all[0];
        // The injury report as of the last half hour, on every row: a
        // player questionable or out is tagged on the card the moment the
        // report says so, whatever the stored rows carried when built. A
        // group's rows each read their own league's report.
        const reports = Object.fromEntries(await Promise.all(trendKeysOf(found.sportKey).map(async (k) => [k, await loadInjuries(env, k)])));
        const reportOf = (r) => reports[r.sportKey] ?? reports[trendKeysOf(found.sportKey)[0]];
        const injuriesAt = Object.values(reports).reduce((m, r) => (r?.builtAt && (!m || r.builtAt > m) ? r.builtAt : m), null);
        // Who started his team's last game, the same way (the Parlay Builder's Starters only toggle).
        const roles = Object.fromEntries(await Promise.all(trendKeysOf(found.sportKey).map(async (k) => [k, await loadRoles(env, k)])));
        const rolesOf = (r) => roles[r.sportKey] ?? roles[trendKeysOf(found.sportKey)[0]];
        const rolesAt = Object.values(roles).reduce((m, r) => (r?.builtAt && (!m || r.builtAt > m) ? r.builtAt : m), null);
        const trends = { ...found, rows: (found.rows ?? []).map((r) => withRoles(withInjuries([r], reportOf(r)), rolesOf(r))[0]), injuriesAt, rolesAt };
        // The game context the Slip Check judges a prop against (docs/slip-viability.js): each game's spread and total by team, the NFL depth chart, and the starters who are out.
        const context = Object.fromEntries(await Promise.all(trendKeysOf(found.sportKey).map(async (k) => {
          const c = await loadContext(env, k);
          return [k, { builtAt: c.builtAt, lines: c.lines, depth: c.depth, out: outByTeam(reports[k], roles[k], c.depth) }];
        })));
        // `feed` is the last Odds API call's outcome (odds.js's
        // recordOddsDiag): a tab with no rows can say the feed refused the
        // call rather than look like a build that never ran.
        const feedRaw = await env.POTD_KV.get(ODDS_DIAG_KEY).catch(() => null);
        return json({
          trends,
          context,
          feed: feedRaw ? publicOddsDiag(JSON.parse(feedRaw)) : null,
          leagues: TREND_TABS,
          available: await Promise.all(TREND_TABS.map(async (k) => { const t = await read(k); return { sportKey: k, title: t.title, rows: t.rows.length, builtAt: t.builtAt }; })),
        }, { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } });
      } catch (error) {
        return json({ error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }

    // Owner-only: build one league's next chunk of Trends rows now rather
    // than on the next tick (same X-Owner-Key gate as /settings). Spends
    // the same odds credits a scheduled build would. Body:
    // {"sport": "americanfootball_nfl"}; call again while `pending` > 0.
    if (pathname === '/trends/build' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const body = await request.json().catch(() => ({}));
        const sport = TREND_ENABLED_SPORTS.includes(body.sport) ? body.sport : TREND_ENABLED_SPORTS[0];
        const events = await fetchFullSlateEvents(env, ctx);
        const payload = await buildLeagueChunk(sport, events, env, ctx, Date.now());
        if (!payload) return json({ sportKey: sport, skipped: true, reason: 'every game in the lookahead is fresh' }, { headers: cors });
        return json({ sportKey: sport, games: payload.games, pending: payload.pending, rows: payload.rows.length, builtAt: payload.builtAt }, { headers: cors });
      } catch (error) {
        return json({ error: String(error?.stack ?? error).slice(0, 400) }, { status: 500, headers: cors });
      }
    }

    if (pathname === '/ladder') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      try {
        const ladder = await getLadder(env);
        // Today's rung is an ordinary game pick (eventId, sportKey, home,
        // away, outcomeName), so it gets the same sharp write-up every other
        // surface shows rather than being the one board with a bare
        // selection and no reasoning. getOrGenerateAnalysis is keyed on
        // event + outcome, so when the rung is also a Full Slate or Pixel's
        // Picks pick this is a cache hit and costs no extra model call.
        const pick = ladder?.play?.pick;
        if (pick?.eventId && pick?.outcomeName) {
          const analysis = await getOrGenerateAnalysis(
            {
              eventId: pick.eventId,
              sportKey: pick.sportKey,
              sportTitle: pick.sportTitle ?? pick.sportKey,
              home: pick.home,
              away: pick.away,
              outcomeName: pick.outcomeName,
            },
            env, ctx, Date.now(),
          ).catch(() => null);
          if (analysis) ladder.play = { ...ladder.play, analysis };
        }
        return json(
          { ladder },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=120' } },
        );
      } catch (error) {
        return json({ ladder: null, reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // Every settled rung plus every finished climb — what the Tracking
    // Dashboard's ladder panel is built from.
    if (pathname === '/ladder-history') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      try {
        return json(
          await getLadderHistory(env),
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ plays: [], runs: [], state: null, reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    if (pathname === '/potd') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      try {
        // `hold` is today's no-play record (see potd.js's getPotdHold) — set
        // when the draw ran and found no gradeable game. The client shows
        // it in place of yesterday's stale pick, which getPotd still
        // returns for the days the draw simply hasn't happened yet. `next`
        // is tomorrow's play once the evening draw has posted it.
        const [potd, next, hold] = await Promise.all([getPotd(env), getPotdNext(env), getPotdHold(env)]);
        const leaning = potd ? null : await getPotdLeaning(env);
        return json(
          { potd, next, leaning, hold },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ potd: null, next: null, leaning: null, hold: null, reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // Every Play of the Day pick still in KV (up to 90 days) — the raw
    // material for the Tracking Dashboard's Play of the Day section.
    // Read-only, KV only, no odds credit.
    if (pathname === '/potd-history') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      try {
        const picks = await getPotdHistory(env);
        return json(
          { picks },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ picks: [], reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // Today's server-side tracked Top 5 — written by the scheduled() cron,
    // updated by its hourly CLV/grading passes, read-only here. Independent
    // of the client's own browser-local IndexedDB tracking (see
    // docs/learning.js) — this is the one shared history that exists
    // whether or not anyone has the app open. `leaning` fills in whichever
    // of the 5 slots aren't locked yet with the current pool leaders (see
    // tracking.js's getTop5Leaning) — [] once all 5 are locked.
    if (pathname === '/top5' && request.method === 'GET') {
      try {
        const picks = await getTop5(env);
        const leaning = picks.length < TOP5_COUNT ? await getTop5Leaning(env) : [];
        return json(
          { picks, leaning },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ picks: [], leaning: [], reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // Every tracked pick still in KV (up to 90 days) — the raw material for
    // the client's calibration/audit reporting view (Brier score, CLV
    // correlation, segmented accuracy). Read-only, KV only, no odds credit.
    if (pathname === '/top5-history' && request.method === 'GET') {
      try {
        const picks = await getAllTrackedPicks(env);
        return json(
          { picks },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ picks: [], reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // Every Full Slate pick still in KV (up to 90 days, or fewer via
    // ?days=N) — one pick per game, every sport, no filtering. Used by both
    // the Tracking Dashboard's Full Slate tab (full 90-day window) and the
    // Full Slate board itself (?days=2, just enough to label a just-finished
    // game whose odds have already dropped off the feed). Read-only, KV
    // only, no odds credit.
    if (pathname === '/full-slate-history' && request.method === 'GET') {
      try {
        const { searchParams } = new URL(request.url);
        const daysParam = Number(searchParams.get('days'));
        const days = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 90) : 90;
        const picks = await getAllFullSlateTracked(env, { days });
        return json(
          { picks },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ picks: [], reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // The stuck-pick watchdog's latest report (worker/src/stale-picks.js),
    // written by the hourly cron. Read-only, KV only, no odds credit — and
    // deliberately public like the other history routes, since it exposes
    // nothing /full-slate-history and friends don't already serve. Returns
    // { report: null } before the first cron tick has ever run: a real
    // "nothing scanned yet" answer, not an error.
    if (pathname === '/stale-picks' && request.method === 'GET') {
      try {
        const report = await getStalePickReport(env);
        return json(
          { report },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ report: null, reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    if (pathname === '/mlb-props-history' && request.method === 'GET') {
      try {
        const { searchParams } = new URL(request.url);
        const daysParam = Number(searchParams.get('days'));
        const days = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 90) : 90;
        const picks = await getAllMlbPropsTracked(env, { days });
        return json(
          { picks },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ picks: [], reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    if (pathname === '/nfl-props-history' && request.method === 'GET') {
      try {
        const { searchParams } = new URL(request.url);
        const daysParam = Number(searchParams.get('days'));
        const days = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 90) : 90;
        const picks = await getAllNflPropsTracked(env, { days });
        return json(
          { picks },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ picks: [], reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    if (pathname === '/wnba-props-history' && request.method === 'GET') {
      try {
        const { searchParams } = new URL(request.url);
        const daysParam = Number(searchParams.get('days'));
        const days = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 90) : 90;
        const picks = await getAllWnbaPropsTracked(env, { days });
        return json(
          { picks },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ picks: [], reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    if (pathname === '/nhl-props-history' && request.method === 'GET') {
      try {
        const { searchParams } = new URL(request.url);
        const daysParam = Number(searchParams.get('days'));
        const days = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(daysParam, 90) : 90;
        const picks = await getAllNhlPropsTracked(env, { days });
        return json(
          { picks },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ picks: [], reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // DISABLED. This used to wipe every server-side tracker (Pixel's Picks
    // and Full Slate) on an unauthenticated POST — meaning anyone who found
    // the URL could destroy the entire performance record, and the "Reset
    // All Tracking" button that called it was the only thing keeping it out
    // of reach. The tracked record is the whole point of the app right now,
    // so the endpoint is closed rather than merely unlinked from the UI.
    //
    // To genuinely reset: delete this block and redeploy. That friction is
    // deliberate for an irreversible, once-in-a-blue-moon operation. When
    // per-user accounts land, this should come back scoped to the calling
    // user's own history instead of being global.
    if (pathname === '/top5-reset' && request.method === 'POST') {
      return json(
        { error: 'Tracking reset is disabled on this deployment' },
        { status: 403, headers: cors },
      );
    }

    // Durable bankroll/unit settings (see worker/src/settings.js) — one
    // record per authenticated account now, keyed by the JWT's userId
    // rather than the old single hardcoded "owner" identity. settings.js's
    // own header comment anticipated exactly this migration: settingsKey()
    // is the only place the identity->KV-key mapping lives, so passing a
    // real per-user identity here is the entire change on that side. The
    // bankroll is personal, and this site is publicly reachable, so an
    // unauthenticated GET would publish it to every visitor.
    if (pathname === '/settings' && (request.method === 'GET' || request.method === 'PUT')) {
      const payload = await authenticateRequest(request, env);
      if (!payload) return json({ error: 'unauthorized' }, { status: 401, headers: cors });

      try {
        if (request.method === 'GET') {
          return json({ settings: await getSettings(env, payload.userId) }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
        }
        const body = await request.json().catch(() => null);
        if (!body) return json({ error: 'Expected a JSON body' }, { status: 400, headers: cors });
        return json({ settings: await putSettings(env, body, payload.userId) }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
      } catch (error) {
        return json({ error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }

    // Current state of the weekly algorithm health review (worker/src/
    // algo-health.js) — tuned config vs. shipped defaults, currently paused
    // segments, and the recent action/proposal log — for the Tracking
    // Dashboard's Algorithm Health panel. Read-only, KV only.
    // The daily learning review's current weight profile and day-by-day
    // report log (worker/src/daily-learning.js) — read by the Tracking
    // panel's "Daily Learning" section. Read-only; the review itself only
    // ever runs from the 2am scheduled gate.
    if (pathname === '/learning' && request.method === 'GET') {
      try {
        const [profile, log] = await Promise.all([getLearningProfile(env), getLearningLog(env)]);
        return json(
          { profile, log, windowDays: LEARN_WINDOW_DAYS },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }

    // Which build of the worker is serving. The site's About panel shows
    // docs/version.js from GitHub Pages; this is the same file as bundled
    // into the worker at `wrangler deploy` time, so the two disagreeing
    // means the worker was deployed from a stale checkout — which is
    // exactly what happened between 2026-09-15 and 2026-10-19, when six
    // weeks of merged selection changes never ran in production. The
    // tracking export snapshots this route beside the boards' histories.
    if (pathname === '/version' && request.method === 'GET') {
      // `mmaSchedule` says what the last ESPN MMA schedule fetch found (see
      // odds.js's mmaScheduleDiag): a Full Slate of "Card - MM/DD" labels
      // means it found nothing, and this says why.
      // `odds` is the last Odds API call's outcome (odds.js's recordOddsDiag):
      // a failing key or a spent quota shows here as its status and body.
      // `espn` is what the runner's ESPN bundle last wrote per league
      // (espn-bundle.js): null means the "ESPN bundle" workflow has not
      // run, and the Trends build has no players to match.
      const oddsDiagRaw = await env.POTD_KV.get(ODDS_DIAG_KEY).catch(() => null);
      const espn = Object.fromEntries(await Promise.all(TREND_ENABLED_SPORTS.map(async (k) => [k, await loadBundleIndex(env, k)])));
      // The credit balance only with the owner key (see publicOddsDiag).
      const oddsDiag = oddsDiagRaw ? JSON.parse(oddsDiagRaw) : null;
      const owner = request.headers.has('X-Owner-Key') && authorizeSettings(request, env).ok;
      return json({ ...BUILD_INFO, worker: env.CF_VERSION_METADATA?.id ?? null, mmaSchedule: mmaScheduleDiag, odds: owner ? oddsDiag : publicOddsDiag(oddsDiag), espn }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
    }

    if (pathname === '/algo-health' && request.method === 'GET') {
      try {
        const [config, paused, log] = await Promise.all([
          getAlgoConfig(env),
          getPausedSegments(env),
          getHealthLog(env),
        ]);
        return json(
          { config, defaults: defaultAlgoConfig(), bounds: TUNABLE_BOUNDS, paused, log },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=300' } },
        );
      } catch (error) {
        return json({ error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }

    // Manual early resume of one paused segment — the human-override
    // counterpart to the automatic, evidence-based resume the weekly review
    // does on its own. Body: {"key": "sportKey|marketKey"}.
    // Both mutating algo-health routes are owner-only (same X-Owner-Key
    // gate as /settings) — the Tracking Dashboard's UI no longer exposes
    // either (removed: "Resume now" per paused segment, and "Reset Tuning
    // to Defaults"), since the dashboard is meant to be view-only for every
    // visitor. Left reachable by the owner directly (curl/a future admin
    // tool) rather than removed outright — closing the UI button but
    // leaving the route wide open would still let anyone who found the URL
    // mutate the live algorithm tuning, which defeats the point.
    if (pathname === '/algo-health/resume' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const body = await request.json().catch(() => ({}));
        if (!body.key) return json({ error: 'Missing "key"' }, { status: 400, headers: cors });
        const resumed = await resumeSegmentNow(env, body.key);
        return json({ resumed }, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }

    // Manual full reset of the tuned config back to shipped defaults — does
    // not touch paused segments (those resume individually via the route
    // above). Never run on a schedule; only ever hit by the owner directly.
    if (pathname === '/algo-health/reset' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const config = await resetAlgoConfigToDefaults(env);
        return json({ config }, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }

    // Manual send of the daily onboarding digest (worker/src/
    // onboarding-report.js) — lets the owner trigger/test it on demand
    // instead of waiting for the 8pm ET cron gate. Same owner-only
    // X-Owner-Key gate as /settings and the algo-health admin routes above.
    if (pathname === '/admin/onboarding-report' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        await sendDailyOnboardingReport(env, Date.now());
        return json({ sent: true }, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 120) }, { status: 500, headers: cors });
      }
    }

    // Owner-only: Diagnose and migrate Full Slate picks that were tracked
    // under the wrong date (commenceMs doesn't match storage dateKey). Now
    // also self-heals every hourly tick (see full-slate-tracking.js's
    // runFullSlateDateResync in scheduled()) — this route stays for one-off
    // repair of already-graded historical picks, which the automatic resync
    // deliberately leaves alone.
    if (pathname === '/admin/migrate-slate-dates' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const result = await migrateFullSlatePickDates(env, ctx, Date.now(), { days: 5 });
        return json(result, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    // Manual (re)send of the plain-language learning briefing (worker/src/
    // learning-brief-email.js) from the most recent review's stored log
    // entry — lets the owner test the email without waiting for a morning
    // when the review actually changes something. Same owner-only gate as
    // the other admin routes. 404s meaningfully when no review has run yet;
    // sends even when that entry carried zero changes (it's a test hook),
    // which the response body says outright.
    if (pathname === '/admin/learning-brief' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const log = await getLearningLog(env);
        const latest = log[0];
        if (!latest) return json({ error: 'No learning review has run yet' }, { status: 404, headers: cors });
        const result = await sendLearningBriefEmail(env, latest, Date.now());
        return json({ ...result, dateKey: latest.dateKey, changeCount: latest.changes?.length ?? 0 }, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    /**
     * Forces an immediate grading pass across all three trackers, then
     * reports why anything still hasn't settled.
     *
     * Grading otherwise only ever runs from the cron, so a stuck board has
     * no manual recovery and no visibility: gradePick() returns null for
     * anything it can't settle and the pick just stays pending, and a failed
     * scores fetch (quota exhausted, rotated key) degrades to an empty event
     * list that looks identical to "nothing has finished yet." Both are the
     * right runtime behavior — never guess a result — but together they mean
     * a whole day can sit pending with nothing to point at. Confirmed live:
     * an exhausted Odds API quota left a full WTA board unsettled with no
     * signal anywhere.
     *
     * Safe to call repeatedly: every grader is already idempotent (each only
     * touches picks still pending) and the scores it reads are 5-minute
     * cached, so a burst of calls costs at most one upstream fetch per sport.
     * The `diagnostics` block is read-only and reports per sport whether the
     * fetch errored, whether the feed carried the tracked event id at all,
     * whether it's completed, and whether its score names line up with the
     * stored home/away — the four independent ways settlement silently
     * fails.
     */
    /**
     * Backfill sweep: re-settle tennis spreads/totals across the whole
     * retention window, not just the two days the live grading pass looks
     * back.
     *
     * Those picks were voided as "priced in games but scored in sets" under
     * a rule that was correct only while no games-level score existed. ESPN
     * supplies one now (see worker/src/tennis-espn.js), and the live passes
     * reopen such voids automatically — but only inside their own 2-day
     * lookback, which leaves every older day carrying a settled-but-wrong
     * void. This is what fixes those.
     *
     * Resumable by design. A 90-day walk of the Full Slate reads every pick
     * on every day across every sport, which runs past the subrequest
     * ceiling a single Worker invocation has. Rather than die partway with
     * no record of how far it got, the sweep stops at a read budget and
     * returns `nextOffsetDays`; call again with ?offset=<that> to continue.
     * Null means the range is fully swept.
     *
     * Idempotent — only picks whose outcome actually changes are written, so
     * re-running over a swept range is a no-op.
     */
    if (pathname === '/admin/regrade-tennis' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const now = Date.now();
        // The fetch handler only destructures `pathname` from the request
        // URL; every route that needs the query string builds its own, same
        // as the routes above.
        const { searchParams } = new URL(request.url);
        const days = Math.min(Number(searchParams.get('days')) || 90, 90);
        const offsetDays = Math.max(Number(searchParams.get('offset')) || 0, 0);

        // Sequential, not Promise.all: all three share one invocation's
        // subrequest ceiling, and running them concurrently would spend it
        // three times as fast for no wall-clock benefit worth the risk of
        // the sweep dying mid-run.
        const fullSlate = await regradeFullSlateTennisVoids(env, ctx, { now, days, offsetDays })
          .catch((e) => ({ error: String(e).slice(0, 200) }));
        const top5 = await regradeTop5TennisVoids(env, ctx, { now, days, offsetDays })
          .catch((e) => ({ error: String(e).slice(0, 200) }));
        // Only on the first chunk: Play of the Day is one record per day, so
        // it sweeps the entire window in a single pass and re-walking it per
        // chunk would be pure waste.
        const potd = offsetDays === 0
          ? await regradePotdTennisVoids(env, ctx, { now, days }).catch((e) => ({ error: String(e).slice(0, 200) }))
          : { skipped: 'swept on the first chunk' };

        const nextOffsetDays = fullSlate?.nextOffsetDays ?? top5?.nextOffsetDays ?? null;
        return json({
          regraded: { fullSlate, top5, potd },
          nextOffsetDays,
          done: nextOffsetDays == null,
        }, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    if (pathname === '/admin/grade-now' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const now = Date.now();
        const [top5, fullSlate, potd] = await Promise.all([
          runGrading(env, ctx, now).catch((e) => ({ error: String(e).slice(0, 200) })),
          runFullSlateGrading(env, ctx, now).catch((e) => ({ error: String(e).slice(0, 200) })),
          runPotdGrading(env, ctx, now).catch((e) => ({ error: String(e).slice(0, 200) })),
        ]);
        // Diagnosed AFTER the grading pass, so it explains what's left
        // rather than what was already about to settle on its own — but
        // told explicitly which picks that pass just settled, since the
        // grader's own writes are waitUntil'd into an eventually-consistent
        // KV and re-reading here would otherwise report them as stuck.
        const diagnostics = await diagnosePendingFullSlate(env, ctx, now, {
          justSettledPickIds: fullSlate?.settledPickIds ?? [],
        }).catch((e) => ({ error: String(e).slice(0, 200) }));
        return json({ graded: { top5, fullSlate, potd }, diagnostics }, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    // One-time repair: patches result.detail.method onto already-graded MMA
    // picks that settled before worker/src/ufc-events.js's finish-method fix
    // shipped, and so have that detail frozen at null forever otherwise —
    // see backfillMmaFinishDetail's own comment. Never changes status,
    // payout, or voidReason on any pick; a pick already carrying a method is
    // left untouched, so this is safe to call more than once. ?days=N
    // controls the lookback window (default 14).
    if (pathname === '/admin/backfill-mma-detail' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const { searchParams } = new URL(request.url);
        const days = Math.min(90, Math.max(1, Number(searchParams.get('days')) || 14));
        const result = await backfillMmaFinishDetail(env, ctx, Date.now(), { days });
        return json(result, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    // Manually settles ONE pending MMA pick from a result no automated
    // source has — see manualMmaResult's own comment for exactly when this
    // is the right tool (an untelevised/early-prelim bout, or a promotion
    // outside ESPN's UFC/PFL/discovered-league coverage, both confirmed by
    // this app's own README as real, recurring gaps, not hypothetical).
    // Deliberately refuses anything but a still-pending pick — this can
    // never overwrite an existing grade, right or wrong.
    //
    // Body: { dateKey?, pickId?, home?, away?, winnerName, method?, round? }
    // Either pickId, or dateKey+home+away, identifies the pick; dateKey
    // defaults to today. winnerName must match pick.home or pick.away
    // (by the same name-normalization every other MMA match in this app
    // uses) or the request is refused rather than guessed.
    if (pathname === '/admin/manual-mma-result' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const body = await request.json();
        if (!body?.winnerName) {
          return json({ error: 'winnerName is required' }, { status: 400, headers: cors });
        }
        const result = await manualMmaResult(env, body);
        if (result.error) return json(result, { status: 400, headers: cors });
        return json(result, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    // Read-only — writes nothing. Reports every already-graded MMA rounds-
    // total pick whose current status disagrees with a fresh recompute
    // using the fixed grading path (see buildMmaRoundsScoreEvent's own
    // comment for the bug this checks for). A disagreement here is
    // something to look at, not something this route ever corrects on its
    // own — use /admin/manual-mma-result's judgment call for that, deliberately
    // by hand. ?days=N controls the lookback window (default 14); a pick
    // older than ESPN's own 3-day results retention is reported separately
    // as unauditable rather than silently skipped.
    if (pathname === '/admin/audit-mma-totals' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const { searchParams } = new URL(request.url);
        const days = Math.min(90, Math.max(1, Number(searchParams.get('days')) || 14));
        const result = await auditMmaTotalsGrading(env, ctx, Date.now(), { days });
        return json(result, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    // The write half of the audit above: corrects MMA rounds-total picks the
    // now-fixed grading bug settled wrong. DRY RUN BY DEFAULT — pass
    // ?apply=true to actually write, so the natural first call shows exactly
    // what would change before anything does. See regradeMmaTotals' own
    // comment for why this is allowed to overwrite a settled outcome when
    // manualMmaResult deliberately refuses to: this only ever touches picks
    // where the shared, fixed grading math provably disagrees with what's
    // stored, and every rewritten record carries regradedAt/regradedReason
    // so a changed outcome always says why.
    if (pathname === '/admin/regrade-mma-totals' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const { searchParams } = new URL(request.url);
        const days = Math.min(90, Math.max(1, Number(searchParams.get('days')) || 14));
        const apply = searchParams.get('apply') === 'true';
        const result = await regradeMmaTotals(env, ctx, Date.now(), { days, apply });
        return json(result, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    /**
     * Rebuilds the dollar figure on settled picks that stored a missing or
     * NaN payout, which the tracker renders as "$NaN".
     *
     * Needed because grading only ever visits PENDING picks: fixing the
     * grader stops new bad payouts but can never repair one already written.
     * Unlike /admin/regrade-mma-totals this never re-decides an outcome — it
     * touches no scoreboard and no grader, and a won pick stays won. It only
     * recomputes the number that should already have followed from the
     * pick's own stored price and stake, so it is safe across settled
     * history. Dry run unless ?apply=true.
     */
    if (pathname === '/admin/repair-payouts' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const { searchParams } = new URL(request.url);
        const days = Math.min(120, Math.max(1, Number(searchParams.get('days')) || 30));
        const apply = searchParams.get('apply') === 'true';
        const result = await repairMissingPayouts(env, ctx, Date.now(), { days, apply });
        return json(result, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    /**
     * Retracts every WTA pick still standing for a day, across all three
     * trackers, then re-runs the selection batches so the day is picked
     * again under the current algorithm.
     *
     * This is the manual counterpart to a mid-day algorithm change. The
     * tennis form gate (docs/qualitative.js) shipped while a slate was
     * already live, and every batch is a self-healing top-up that only ever
     * ADDS games it hasn't seen — so nothing in the normal run loop would
     * ever revisit the WTA picks made that morning under the pure-price
     * engine. Without this route the board would stay permanently split:
     * pre-gate picks alongside post-gate ones, on the same day, with no way
     * to tell them apart.
     *
     * Retracted picks are voided, not deleted — stake returned, no win, no
     * loss, still on the dashboard with the reason attached (see
     * worker/src/retraction.js). Regeneration is genuinely a re-pick, not a
     * replay: a match that has since started is past its pick window
     * (tracking.js's isPickWindowOpen) and simply doesn't get a replacement,
     * which is the honest outcome — you cannot pick a match already in
     * progress. So `retracted` and `added` are reported separately rather
     * than as one number; they are not expected to match.
     */
    if (pathname === '/admin/retract-wta' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const now = Date.now();
        const body = await request.json().catch(() => ({}));
        const dateKey = typeof body?.dateKey === 'string' ? body.dateKey : undefined;
        const reason = typeof body?.reason === 'string' && body.reason.trim()
          ? body.reason.trim()
          : 'retracted — re-picked under the tennis recent-form gate';

        const [slate, top5, potd] = await Promise.all([
          retractFullSlatePicks(env, { now, dateKey, match: isWtaPick, reason }),
          retractTop5Picks(env, { now, dateKey, match: isWtaPick, reason }),
          retractPotd(env, { now, dateKey, match: isWtaPick, reason }),
        ]);

        // Re-pick only if something was actually pulled — an accidental
        // repeat call shouldn't spend a full-slate Odds-API fetch for
        // nothing. The batches share one fetch, same as the hourly tick.
        const retracted = slate.retracted + top5.retracted + potd.retracted;
        let regenerated = null;
        if (retracted > 0) {
          const sharedSlate = fetchFullSlateEvents(env, ctx);
          const fetchFullSlate = () => sharedSlate;
          const [top5Run, slateRun, potdRun] = await Promise.all([
            runTop5Batch(env, ctx, now, { fetchFullSlate }),
            runFullSlateBatch(env, ctx, now, { fetchFullSlate }),
            runPotdDaily(env, ctx, now, { fetchFullSlate }),
          ]);
          regenerated = { top5: top5Run, fullSlate: slateRun, potd: potdRun };
        }

        return json({
          retracted,
          byTracker: {
            fullSlate: slate.retracted, top5: top5.retracted, potd: potd.retracted,
          },
          dateKey: slate.dateKey,
          reason,
          regenerated,
        }, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    /**
     * Redraws TODAY's four boards from scratch, under whatever selection
     * logic and stake bands are currently deployed.
     *
     * Every board is idempotent per ET date on purpose — once drawn, a
     * pick is an editorial call made at a point in time and no later tick
     * may quietly replace it. That guarantee is exactly what gets in the
     * way the one time you WANT a redraw: a worker deployed after 2am ET
     * finds the day already drawn by the previous build and skips all four
     * boards, so the new logic doesn't take effect until tomorrow. This is
     * the explicit, owner-only escape hatch for that case (it's what the
     * 2026-08-21 reset needed, the worker having gone out after the batch
     * hour) — never on a timer, never reachable by the app.
     *
     * Refuses once any of the day's games has started: past that point the
     * board is partly live or already graded, deleting a pick would lose a
     * real tracked result, and a replacement can't be drawn for a game in
     * progress anyway. `{"force": true}` overrides, which is only ever
     * right if you accept losing those picks outright.
     *
     * Full Slate is deliberately left alone — it's the raw research record
     * feeding the learning review, locked per-game on its own timeline
     * rather than a promised daily board.
     */
    if (pathname === '/admin/redraw-today' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const now = Date.now();
        const { date: dateKey, hour } = etParts(now);
        const body = await request.json().catch(() => ({}));
        const force = body?.force === true;

        // Before the batch hour there's nothing drawn to redraw, and the
        // generators would all skip anyway — clearing here would just wipe
        // yesterday's still-current boards for no gain.
        if (hour < GENERATION_HOUR_ET) {
          return json({
            error: `before the ${GENERATION_HOUR_ET}am ET generation hour — today's boards haven't been drawn yet`,
            dateKey,
          }, { status: 409, headers: cors });
        }

        const potdKey = `potd:${dateKey}`;
        const propKey = `propplay:${dateKey}`;
        const [top5Existing, potdRaw, propRaw] = await Promise.all([
          getTop5(env, { now }),
          env.POTD_KV.get(potdKey),
          env.POTD_KV.get(propKey),
        ]);
        const potdRecord = potdRaw ? JSON.parse(potdRaw) : null;
        const propRecord = propRaw ? JSON.parse(propRaw) : null;

        // Prop Play legs carry an ISO `commence`; every other board stores
        // epoch ms. Anything unparseable counts as started, so a record
        // shaped in a way this doesn't understand fails closed.
        const startedAlready = (value) => {
          const ms = typeof value === 'number' ? value : Date.parse(value ?? '');
          return !Number.isFinite(ms) || ms <= now;
        };
        const started = [
          ...top5Existing.filter((p) => startedAlready(p.commenceMs))
            .map((p) => `Pixel's Picks: ${p.selection}`),
          ...(potdRecord?.pick && startedAlready(potdRecord.pick.commenceMs)
            ? [`Play of the Day: ${potdRecord.pick.selection}`] : []),
          ...(propRecord?.legs ?? []).filter((l) => startedAlready(l.commenceMs ?? l.commence))
            .map((l) => `Prop Play: ${l.label}`),
        ];
        if (started.length && !force) {
          return json({
            error: "today's board is already underway — redrawing now would delete tracked picks whose games have started",
            dateKey,
            started,
            hint: 'resend with {"force": true} to redraw anyway, accepting the loss of those picks',
          }, { status: 409, headers: cors });
        }

        // The Ladder is not part of the daily draw any more: it posts one
        // props parlay a day on its own schedule (worker/src/
        // ladder.js), and a riding rung has the climb's whole bankroll on
        // it. It is never cleared or redrawn here.
        const cleared = {
          top5: await clearTrackedDay(env, dateKey),
          potd: Boolean(potdRecord),
          propPlay: Boolean(propRecord),
          ladder: false,
        };
        await Promise.all([
          potdRecord ? env.POTD_KV.delete(potdKey) : null,
          propRecord ? env.POTD_KV.delete(propKey) : null,
        ].filter(Boolean));

        // Same order, same shared slate fetch, same reasoning as the 2am
        // scheduled run above: Play of the Day first, Prop Play second,
        // then Pixel's Picks (which read both from KV to exclude their
        // games). Sequential for that reason — run concurrently the
        // exclusion reads would race the writes.
        const sharedSlate = fetchFullSlateEvents(env, ctx);
        const fetchFullSlate = () => sharedSlate;
        const potd = await runPotdDaily(env, ctx, now, { fetchFullSlate });
        const propPlay = await runPropPlayDaily(env, ctx, now);
        const top5 = await runTop5Batch(env, ctx, now, { fetchFullSlate });
        const ladder = { skipped: true, reason: 'the Ladder posts one props rung a day on its own schedule and is not part of the daily draw', dateKey };

        return json({
          dateKey,
          cleared,
          drawn: {
            potd: potd?.skipped ? potd : { posted: true, selection: potd?.record?.pick?.selection ?? null },
            propPlay: { posted: propPlay?.created === true, legs: propPlay?.record?.legs?.length ?? 0 },
            top5: { picks: (await getTop5(env, { now })).length, result: top5 },
            ladder: ladder?.skipped ? ladder : { posted: true, selection: ladder?.record?.pick?.selection ?? null },
          },
          forced: force,
        }, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    // Same as /admin/migrate-slate-dates but for Pixel's Picks (worker/src/
    // tracking.js's migrateTop5PickDates) — the two trackers share the
    // identical isEligibleTennisMatch/isEligibleMmaFight logic and the same
    // exposure to a match rescheduling after its pick already locked in.
    if (pathname === '/admin/migrate-top5-dates' && request.method === 'POST') {
      const auth = authorizeSettings(request, env);
      if (!auth.ok) return json({ error: auth.error }, { status: auth.status, headers: cors });
      try {
        const result = await migrateTop5PickDates(env, ctx, Date.now(), { days: 5 });
        return json(result, { headers: cors });
      } catch (error) {
        return json({ error: String(error).slice(0, 200) }, { status: 500, headers: cors });
      }
    }

    // Tennis alternate-spread ladder for one match already on the board.
    // Costs a real odds credit (unlike /context and /mma-context) — app.js
    // calls this for only a small, score-ranked slice of the tennis matches
    // it already has, never the whole tour.
    if (pathname === '/tennis-alt-spread') {
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      const { searchParams } = new URL(request.url);
      const sportKey = searchParams.get('sport') ?? '';
      const eventId = searchParams.get('eventId') ?? '';

      // The Odds API's own event IDs are opaque alphanumeric tokens — this
      // isn't reachable for host redirection either way (eventId only ever
      // lands in a URL *path* segment, and URL parsing can't have a later
      // path segment introduce a new scheme/host), but rejecting anything
      // outside that shape up front stops odd characters (?, #, /, ..) from
      // reaching fetchTennisAltSpread's URL-building at all, rather than
      // relying on it being harmless there.
      if (!isAllowedSport(sportKey) || !/^tennis_/.test(sportKey) || !/^[a-zA-Z0-9]{1,64}$/.test(eventId)) {
        return json({ event: null, reason: 'invalid sport or eventId' }, { headers: cors });
      }

      try {
        const { event } = await fetchTennisAltSpread(sportKey, eventId, env, ctx);
        return json(
          { event },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=3600' } },
        );
      } catch (error) {
        return json({ event: null, reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }

    // MLB team stats endpoint
    if (pathname === '/mlb-stats' && request.method === 'GET') {
      const { searchParams } = new URL(request.url);
      const teamAbbr = searchParams.get('team') ?? '';
      // The opponent, for the Starting Pitchers section (both teams' probable
      // starter for this specific matchup) and, once the client opens the
      // Head-to-Head tab, for scanning the requesting team's whole-season
      // schedule for their meetings — sent on every call since it's cheap
      // (same schedule fetch either way), but headToHead itself only
      // computed when explicitly asked for.
      const opponentAbbr = searchParams.get('opponent') ?? '';
      const wantHeadToHead = searchParams.get('h2h') === '1';

      if (!teamAbbr) {
        return json({ error: 'team parameter required' }, { status: 400, headers: cors });
      }

      try {
        const [teamStats, leagueStats, recentSchedule, situational, headToHead, startingPitchers] = await Promise.all([
          fetchTeamStats(teamAbbr, ctx),
          fetchLeagueStats(env),
          fetchRecentSchedule(teamAbbr, ctx),
          fetchSituationalSplits(teamAbbr, ctx),
          wantHeadToHead && opponentAbbr ? fetchHeadToHead(teamAbbr, opponentAbbr, ctx) : Promise.resolve(null),
          opponentAbbr ? fetchStartingPitchers(teamAbbr, opponentAbbr, ctx) : Promise.resolve(null),
        ]);

        // Ranked server-side against all 30 teams so the client only ever
        // gets {value, rank} pairs, not the full league's raw numbers.
        const rankedStats = teamStats ? rankTeamStats(teamStats, leagueStats) : null;

        return json(
          { teamStats: rankedStats, recentSchedule, situational, headToHead, startingPitchers },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=3600' } },
        );
      } catch (error) {
        return json(
          { error: String(error).slice(0, 120) },
          { status: 500, headers: cors },
        );
      }
    }

    // A single pitcher's last 5 real outings — lazy-loaded only once the
    // client opens that drilldown, same reasoning as head-to-head above.
    if (pathname === '/mlb-pitcher-outings' && request.method === 'GET') {
      const { searchParams } = new URL(request.url);
      const playerId = searchParams.get('player') ?? '';
      if (!playerId) {
        return json({ error: 'player parameter required' }, { status: 400, headers: cors });
      }
      try {
        const outings = await fetchPitcherOutings(playerId, ctx);
        return json(
          { outings },
          { headers: { ...cors, 'Cache-Control': 'public, max-age=3600' } },
        );
      } catch (error) {
        return json({ outings: [], reason: String(error).slice(0, 120) }, { headers: cors });
      }
    }


    if (pathname === '/odds' || pathname === '/sports' || pathname === '/scores') {
      // Trends only: the odds board and the scores feed are off — an old
      // tab still open on the slate must not spend a credit (see TRENDS_ONLY).
      if (TRENDS_ONLY && pathname !== '/sports') {
        return json({ error: 'Perpetual Picks is Trends only now; the odds board is off.' }, { status: 410, headers: cors });
      }
      if (request.method !== 'GET') {
        return json({ error: 'Method not allowed' }, { status: 405, headers: cors });
      }
      if (!env.ODDS_API_KEY) {
        return json(
          { error: 'Proxy is missing ODDS_API_KEY. Set it with: wrangler secret put ODDS_API_KEY' },
          { status: 500, headers: cors },
        );
      }
      if (pathname === '/sports') return handleSports(env, ctx, cors);
      if (pathname === '/scores') return handleScores(request, env, ctx, cors);
      return handleOdds(request, env, ctx);
    }

    return json(
      { error: 'Not found. Try GET /sports or GET /odds?sports=upcoming' },
      { status: 404, headers: cors },
    );
  },
};
