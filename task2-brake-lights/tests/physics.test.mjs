// Run: node tests/physics.test.mjs   (no dependencies)
import assert from 'node:assert/strict';
import {
  PHYSICS, speedMs, deceleration, gapBeforeResponse, finalGap, stopOutcome, gameStats,
} from '../js/physics.js';
import { recordsFromRts } from '../js/metrics.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`ok   ${name}`);
  } catch (err) {
    console.error(`FAIL ${name}\n     ${err.message}`);
    process.exitCode = 1;
  }
}
const near = (actual, expected, label, tol = 0.005) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${label}: expected ${expected} ±${tol}, got ${actual}`);

test('config: 100 km/h, 16.7 m baseline gap', () => {
  assert.equal(PHYSICS.speedKmh, 100);
  assert.equal(PHYSICS.gap0, 16.7);
  near(speedMs(), 27.78, 'v');
});

test('final gap = g0 - v*RT', () => {
  near(finalGap(300), 8.37, 'RT 300');
  near(finalGap(500), 2.81, 'RT 500');
  near(finalGap(600), 0.03, 'RT 600');
  assert.equal(finalGap(0), 16.7);
  assert.ok(finalGap(602) < 0, 'RT 602 collides');
});

test('deceleration is derived from the timeout: gap hits 0 exactly at the timeout', () => {
  near(deceleration(3000), 3.7, 'a at 3 s', 0.02);
  assert.equal(gapBeforeResponse(0, 3000), 16.7);
  near(gapBeforeResponse(3000, 3000), 0, 'gap at timeout', 1e-9);
  near(gapBeforeResponse(2000, 2000), 0, 'gap at a 2 s timeout', 1e-9);
  assert.equal(gapBeforeResponse(5000, 3000), 0, 'never negative');
});

test('pre-response looming is small by design', () => {
  // Half a second after onset the gap has shrunk by under half a metre.
  assert.ok(16.7 - gapBeforeResponse(500, 3000) < 0.5);
});

test('outcome labels: > 5 m safe, 0-5 m close, <= 0 crash', () => {
  assert.equal(stopOutcome(300), 'safe');
  assert.equal(stopOutcome(421), 'safe'); // 5.006 m
  assert.equal(stopOutcome(422), 'close'); // 4.98 m
  assert.equal(stopOutcome(500), 'close');
  assert.equal(stopOutcome(601), 'close'); // 0.006 m
  assert.equal(stopOutcome(602), 'crash');
});

test('game stats: mean stopping gap and crashes over responded trials', () => {
  const recs = recordsFromRts([300, 500, 'F', 700]);
  recs.push({ trial: 5, type: 'lapse', rt_ms: 3000, timed_out: true });
  recs.push({ trial: 6, type: 'aborted', rt_ms: null, timed_out: false });
  const g = gameStats(recs);
  assert.equal(g.crashes, 2); // RT 700 and the timeout
  near(g.meanStopGap, (finalGap(300) + finalGap(500) + 0 + 0) / 4, 'mean gap', 1e-9);
});

test('game stats: nothing responded -> null mean, zero crashes', () => {
  assert.deepEqual(gameStats(recordsFromRts(['F', 'F'])), { crashes: 0, meanStopGap: null });
  assert.deepEqual(gameStats([]), { crashes: 0, meanStopGap: null });
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
