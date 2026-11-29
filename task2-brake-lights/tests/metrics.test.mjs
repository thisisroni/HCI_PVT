// Run: node tests/metrics.test.mjs   (no dependencies)
import assert from 'node:assert/strict';
import {
  computeMetrics, recordsFromRts, classifyRt, percentile, isiBinDiagnostics,
} from '../js/metrics.js';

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
const near = (actual, expected, label, tol = 0.001) =>
  assert.ok(
    actual !== null && Math.abs(actual - expected) <= tol,
    `${label}: expected ${expected} ±${tol}, got ${actual}`,
  );

// Task 1 PsyToolkit data, in trial order. F = false start before the stimulus.
const F = 'F';
// prettier-ignore
const TASK1 = [
  1027, 446, 567, 353, 410, 439, 421, 355, 436, 327, 319, 386, 362, 372, 351, 323, 335, 343, 348,
  361, 360, 351, 369, F, 355, 364, 479, 356, 371, 389, 346, 373, 410, 387, 327, 368, 397, 317, 360,
  390, 364, 344, 327, 327, 419, 402, 390, 391, 333, 282, 436, 370, 356, 417, 387, 397, 327, 362, 294,
  369, 375, 392, 303, 353, 307, 358, 339,
];

test('Task 1 fixture: basic trial statistics', () => {
  const m = computeMetrics(recordsFromRts(TASK1));
  assert.equal(m.total, 67);
  assert.equal(m.valid, 64);
  assert.equal(m.falseStarts, 1);
  assert.equal(m.lapses, 2);
  assert.equal(m.errors, 3);
  assert.equal(m.n, 66);
  assert.equal(m.aborted, 0);
});

test('Task 1 fixture: 7 PVT metrics + reference values', () => {
  const m = computeMetrics(recordsFromRts(TASK1));
  near(m.meanSpeed, 2.714, 'mean 1/RT');
  near(m.meanSpeedNoLapses, 2.756, 'mean 1/RT excl. lapses');
  near(m.speedRange1090, 0.743, '10-90 range');
  near(m.falseStartRate, 1.515, 'false start rate');
  near(m.lapsePct, 3.03, 'lapse %');
  near(m.fastest10, 3.27, 'fastest 10%');
  near(m.slowest10, 1.99, 'slowest 10%');
  near(m.meanRt, 379.864, 'mean RT');
  near(m.medianRt, 363, 'median RT');
});

test('empty input: counts are zero, RT metrics are null', () => {
  const m = computeMetrics([]);
  assert.equal(m.total, 0);
  assert.equal(m.n, 0);
  assert.equal(m.valid, 0);
  assert.equal(m.lapses, 0);
  for (const key of [
    'meanSpeed', 'meanSpeedNoLapses', 'speedRange1090', 'falseStartRate', 'lapsePct',
    'fastest10', 'slowest10', 'meanRt', 'medianRt',
  ]) {
    assert.equal(m[key], null, key);
  }
});

test('all false starts: no division by zero', () => {
  const m = computeMetrics(recordsFromRts([F, F, F]));
  assert.equal(m.total, 3);
  assert.equal(m.falseStarts, 3);
  assert.equal(m.errors, 3);
  assert.equal(m.n, 0);
  assert.equal(m.falseStartRate, null);
  assert.equal(m.meanSpeed, null);
  assert.equal(m.fastest10, null);
});

test('single trial', () => {
  const m = computeMetrics(recordsFromRts([250]));
  assert.equal(m.n, 1);
  assert.equal(m.valid, 1);
  near(m.meanSpeed, 4, 'mean 1/RT');
  near(m.meanSpeedNoLapses, 4, 'excl. lapses');
  near(m.speedRange1090, 0, 'range');
  near(m.fastest10, 4, 'fastest');
  near(m.slowest10, 4, 'slowest');
  near(m.meanRt, 250, 'mean RT');
  near(m.medianRt, 250, 'median RT');
  near(m.falseStartRate, 0, 'false start rate');
});

test('single lapse: excl.-lapses mean is undefined, not NaN', () => {
  const m = computeMetrics(recordsFromRts([800]));
  assert.equal(m.lapses, 1);
  assert.equal(m.meanSpeedNoLapses, null);
  near(m.lapsePct, 100, 'lapse %');
});

test('boundaries: 99 = false start, 100 = valid, 499 = valid, 500 = lapse', () => {
  assert.equal(classifyRt(99), 'false_start_anticipation');
  assert.equal(classifyRt(100), 'valid');
  assert.equal(classifyRt(499), 'valid');
  assert.equal(classifyRt(500), 'lapse');
  const m = computeMetrics(recordsFromRts([99, 100, 500]));
  assert.equal(m.total, 3);
  assert.equal(m.falseStarts, 1);
  assert.equal(m.valid, 1);
  assert.equal(m.lapses, 1);
  assert.equal(m.n, 2);
  near(m.falseStartRate, 50, 'false start rate');
  near(m.meanSpeed, (10 + 2) / 2, 'mean 1/RT');
  near(m.meanSpeedNoLapses, 10, 'excl. lapses');
});

test('aborted trials are excluded from metrics', () => {
  const recs = recordsFromRts([300, 400]);
  recs.push({ trial: 3, type: 'aborted', rt_ms: null, timed_out: false });
  const m = computeMetrics(recs);
  assert.equal(m.total, 3);
  assert.equal(m.aborted, 1);
  assert.equal(m.n, 2);
  assert.equal(m.errors, 0);
  near(m.falseStartRate, 0, 'false start rate');
});

test('percentile uses linear interpolation (NumPy default / R type 7)', () => {
  near(percentile([1, 2, 3, 4], 0.1), 1.3, 'P10');
  near(percentile([1, 2, 3, 4], 0.9), 3.7, 'P90');
  near(percentile([4, 1, 3, 2], 0.5), 2.5, 'median, unsorted input');
});

test('ISI-bin diagnostic: half-open bins, last bin includes 3000, responded trials only', () => {
  const rec = (isi, rt, type) => ({ isi_ms: isi, rt_ms: rt, type });
  const bins = isiBinDiagnostics([
    rec(1000, 300, 'valid'), rec(1499, 500, 'lapse'), rec(1500, 400, 'valid'),
    rec(2999, 320, 'valid'), rec(3000, 340, 'valid'),
    rec(1200, null, 'false_start_wait'), rec(1300, 50, 'false_start_anticipation'),
    rec(1400, null, 'aborted'),
  ]);
  assert.deepEqual(bins.map((b) => b.n), [2, 1, 0, 2]);
  assert.deepEqual(bins.map((b) => b.lapses), [1, 0, 0, 0]);
  near(bins[0].mean_rt_ms, 400, 'bin 1 mean');
  near(bins[3].median_rt_ms, 330, 'bin 4 median');
  assert.equal(bins[2].mean_rt_ms, null);
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
