// Run: node tests/crosscheck.test.mjs   (no dependencies)
// Cross-language check: the Task 1 raw PVT-B data, run through this game's metrics.js, must
// give exactly the numbers that Task 1's Python script wrote to results/pvt_summary.csv.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { computeMetrics, classifyRt, TYPES } from '../js/metrics.js';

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

const task1 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../task1-pvtb-analysis');
const dataFiles = readdirSync(path.join(task1, 'data')).filter((f) => /^pvtb.*\.data\..*\.txt$/.test(f));
assert.equal(dataFiles.length, 1, `expected one raw data file, found ${dataFiles}`);

// PsyToolkit columns: 1 trial, 2 outcome (1 correct, 2 too early before the stimulus,
// 3 too late, 0 too early within 100 ms of onset), ..., 6 RT from stimulus onset (ms).
const records = readFileSync(path.join(task1, 'data', dataFiles[0]), 'utf8')
  .split('\n')
  .map((line) => line.trim().split(/\s+/).map(Number))
  .filter((cols) => cols.length >= 6)
  .map((cols, i) => {
    const outcome = cols[1];
    const rt = cols[5];
    if (outcome === 2) return { trial: i + 1, type: TYPES.FS_WAIT, rt_ms: null, timed_out: false };
    const type = outcome === 0 ? TYPES.FS_ANTICIPATION : classifyRt(rt);
    return { trial: i + 1, type, rt_ms: rt, timed_out: false };
  });

// Python's output, as "Metric,Value" rows with values already formatted (3 decimals or integer).
const python = new Map(
  readFileSync(path.join(task1, 'results', 'pvt_summary.csv'), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => {
      const i = line.lastIndexOf(',');
      return [line.slice(0, i).trim(), line.slice(i + 1)];
    }),
);

const m = computeMetrics(records);
const f3 = (v) => v.toFixed(3);
const js = new Map([
  ['Total trials', String(m.total)],
  ['Valid trials (excl. false starts & lapses)', String(m.valid)],
  ['Error trials (false starts + lapses)', String(m.errors)],
  ['- False starts / anticipations (RT < 100 ms or before stimulus)', String(m.falseStarts)],
  ['- Lapses (RT >= 500 ms)', String(m.lapses)],
  ['Responded trials used for RT metrics (excl. false starts)', String(m.n)],
  ['1. Mean 1/RT (1/s)', f3(m.meanSpeed)],
  ['2. Mean 1/RT excl. lapses (1/s)', f3(m.meanSpeedNoLapses)],
  ['3. 10-90th percentile range of 1/RT (1/s)', f3(m.speedRange1090)],
  ['4. False start rate (%)', f3(m.falseStartRate)],
  ['5. Lapses (count)', String(m.lapses)],
  ['5. Lapses (% of responded trials)', f3(m.lapsePct)],
  ['6. Fastest 10% mean 1/RT (1/s)', f3(m.fastest10)],
  ['7. Slowest 10% mean 1/RT (1/s)', f3(m.slowest10)],
  ['(ref) Mean RT (ms)', f3(m.meanRt)],
  ['(ref) Median RT (ms)', f3(m.medianRt)],
]);

test('raw Task 1 data file has 67 trials', () => {
  assert.equal(records.length, 67);
});

test('every value in the Python summary has a JS counterpart, and vice versa', () => {
  assert.deepEqual([...js.keys()].sort(), [...python.keys()].sort());
});

for (const [name, value] of js) {
  test(`JS = Python: ${name} = ${value}`, () => {
    assert.equal(value, python.get(name));
  });
}

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
