/**
 * ESPN's line on a game, read the same way wherever a script needs it (the live watcher's closing spread, the
 * favourite-behind-early back-test): the scoreboard's odds entry before a game, the summary's pickcenter after.
 */

/** The home team's closing spread from an ESPN odds entry (negative when the home team is the favourite), or null. */
export function homeSpread(odds, home, away) {
  if (!odds) return null;
  const num = (v) => { const n = Number(String(v ?? '').replace('+', '')); return String(v ?? '').trim() !== '' && Number.isFinite(n) ? n : null; };
  const direct = num(odds.pointSpread?.home?.close?.line) ?? (num(odds.pointSpread?.away?.close?.line) != null ? -num(odds.pointSpread.away.close.line) : null);
  if (direct != null) return direct;
  if (Number.isFinite(odds.spread) && (odds.homeTeamOdds?.favorite != null || odds.awayTeamOdds?.favorite != null)) return odds.homeTeamOdds?.favorite ? -Math.abs(odds.spread) : Math.abs(odds.spread);
  const m = /^([A-Za-z]{2,4})\s+([+-]?\d+(?:\.\d+)?)/.exec(String(odds.details ?? ''));
  if (m) { const who = m[1].toUpperCase(); const n = Number(m[2]); return who === String(home).toUpperCase() ? n : who === String(away).toUpperCase() ? -n : null; }
  if (/^(even|pk|pick)/i.test(String(odds.details ?? ''))) return 0;
  return null;
}
