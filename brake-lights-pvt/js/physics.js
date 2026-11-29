// Stopping-distance model. Pure functions, no DOM: used by the scene, the feedback text and
// the summary's game stats. It turns an RT into a distance; it never influences timing,
// classification or the PVT metrics.
//
// Both cars cruise at v and brake with the same deceleration a. The lead car brakes at onset,
// the player at onset + RT, so the player travels v·RT further before braking and both cars
// come to rest v·RT closer together than they started.

import { TYPES } from './metrics.js';

export const PHYSICS = Object.freeze({
  speedKmh: 100, // cruising speed of both cars
  gap0: 16.7, // m, baseline bumper-to-bumper gap
  safeGap: 5, // m, a stop with more room than this is a "Safe stop"
});

/** Cruising speed in m/s. */
export function speedMs(p = PHYSICS) {
  return p.speedKmh / 3.6;
}

/** Deceleration (m/s²) chosen so an unanswered stimulus closes the gap exactly at the timeout. */
export function deceleration(timeoutMs, p = PHYSICS) {
  const T = timeoutMs / 1000;
  return (2 * p.gap0) / (T * T);
}

/** Gap (m) t ms after onset while the player has not braked yet. Never below 0. */
export function gapBeforeResponse(tMs, timeoutMs, p = PHYSICS) {
  const t = tMs / 1000;
  return Math.max(0, p.gap0 - 0.5 * deceleration(timeoutMs, p) * t * t);
}

/** Distance (m) covered at full speed during the reaction time. */
export function reactionDistance(rtMs, p = PHYSICS) {
  return (speedMs(p) * rtMs) / 1000;
}

/** Gap (m) once both cars have stopped. Zero or negative means a collision. */
export function finalGap(rtMs, p = PHYSICS) {
  return p.gap0 - reactionDistance(rtMs, p);
}

/** 'safe' | 'close' | 'crash' for a responded trial. */
export function stopOutcome(rtMs, p = PHYSICS) {
  const g = finalGap(rtMs, p);
  if (g <= 0) return 'crash';
  return g > p.safeGap ? 'safe' : 'close';
}

/**
 * Game-only statistics over responded trials (valid + lapse, timeouts included).
 * A crash counts as a stopping gap of 0 m. meanStopGap is null when nothing was responded to.
 */
export function gameStats(records, p = PHYSICS) {
  const responded = records.filter((r) => r.type === TYPES.VALID || r.type === TYPES.LAPSE);
  let crashes = 0;
  let sum = 0;
  for (const r of responded) {
    const g = r.timed_out ? 0 : finalGap(r.rt_ms, p);
    if (g <= 0) crashes += 1;
    sum += Math.max(0, g);
  }
  return {
    crashes,
    meanStopGap: responded.length === 0 ? null : sum / responded.length,
  };
}
