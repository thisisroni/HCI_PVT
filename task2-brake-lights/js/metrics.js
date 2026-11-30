// Pure PVT classification + metrics. No DOM, no timers — runs in the browser and in Node.

export const ANTICIPATION_MS = 100; // rt below this = false start (anticipation)
export const LAPSE_MS = 500; // rt at or above this = lapse

export const TYPES = Object.freeze({
  VALID: 'valid',
  LAPSE: 'lapse',
  FS_WAIT: 'false_start_wait',
  FS_ANTICIPATION: 'false_start_anticipation',
  ABORTED: 'aborted',
});

/** Classify a response that happened after stimulus onset, from its RT in ms. */
export function classifyRt(rtMs) {
  if (rtMs < ANTICIPATION_MS) return TYPES.FS_ANTICIPATION;
  if (rtMs >= LAPSE_MS) return TYPES.LAPSE;
  return TYPES.VALID;
}

export function isFalseStart(type) {
  return type === TYPES.FS_WAIT || type === TYPES.FS_ANTICIPATION;
}

export function mean(xs) {
  if (xs.length === 0) return null;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

/** Percentile with linear interpolation (NumPy default / R type 7). p in [0, 1]. */
export function percentile(xs, p) {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/**
 * Build trial records from a compact list: numbers are RTs in ms, 'F' is a false start
 * before the stimulus. Used by tests and handy for re-analysing external data.
 */
export function recordsFromRts(list) {
  return list.map((v, i) => {
    if (v === 'F') {
      return { trial: i + 1, type: TYPES.FS_WAIT, rt_ms: null, timed_out: false };
    }
    return { trial: i + 1, type: classifyRt(v), rt_ms: v, timed_out: false };
  });
}

/**
 * Compute basic statistics and the 7 PVT metrics from trial records.
 * Only `type` and `rt_ms` are read. RT-based metrics are null when undefined (n = 0).
 */
export function computeMetrics(records) {
  const falseStarts = records.filter((r) => isFalseStart(r.type)).length;
  const aborted = records.filter((r) => r.type === TYPES.ABORTED).length;
  // R: all responded trials, lapses and timeouts included.
  const R = records
    .filter((r) => r.type === TYPES.VALID || r.type === TYPES.LAPSE)
    .map((r) => r.rt_ms);
  const n = R.length;
  const lapses = R.filter((rt) => rt >= LAPSE_MS).length;
  const valid = n - lapses;

  const speeds = R.map((rt) => 1000 / rt);
  const sorted = [...speeds].sort((a, b) => a - b);
  const k = n === 0 ? 0 : Math.max(1, Math.floor(0.1 * n + 0.5));

  return {
    total: records.length,
    valid,
    errors: falseStarts + lapses,
    falseStarts,
    lapses,
    aborted,
    n,
    k,
    meanSpeed: mean(speeds),
    meanSpeedNoLapses: mean(R.filter((rt) => rt < LAPSE_MS).map((rt) => 1000 / rt)),
    speedRange1090: n === 0 ? null : percentile(speeds, 0.9) - percentile(speeds, 0.1),
    falseStartRate: n === 0 ? null : (100 * falseStarts) / n,
    lapsePct: n === 0 ? null : (100 * lapses) / n,
    fastest10: n === 0 ? null : mean(sorted.slice(n - k)),
    slowest10: n === 0 ? null : mean(sorted.slice(0, k)),
    meanRt: mean(R),
    medianRt: percentile(R, 0.5),
  };
}

export const ISI_BINS = Object.freeze([
  [1000, 1500],
  [1500, 2000],
  [2000, 2500],
  [2500, 3000],
]);

/**
 * Diagnostic only (not one of the 7 metrics): RT by drawn ISI, to check that reaction time
 * does not depend on how long the wait was. Responded trials only (valid + lapses). Bins are
 * half-open, [lo, hi), except the last, which includes 3000.
 */
export function isiBinDiagnostics(records) {
  const responded = records.filter((r) => r.type === TYPES.VALID || r.type === TYPES.LAPSE);
  return ISI_BINS.map(([lo, hi], i) => {
    const last = i === ISI_BINS.length - 1;
    const rts = responded
      .filter((r) => r.isi_ms >= lo && (last ? r.isi_ms <= hi : r.isi_ms < hi))
      .map((r) => r.rt_ms);
    return {
      bin: `[${lo},${hi}${last ? ']' : ')'}`,
      n: rts.length,
      mean_rt_ms: mean(rts),
      median_rt_ms: percentile(rts, 0.5),
      lapses: rts.filter((rt) => rt >= LAPSE_MS).length,
    };
  });
}
