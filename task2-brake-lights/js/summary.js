// Summary screen: statistics tables, RT timeline chart (Canvas, no libraries), exports.

import { computeMetrics, isiBinDiagnostics, isFalseStart, TYPES, LAPSE_MS } from './metrics.js';
import { FEEDBACK_MS } from './trial.js';
import { PHYSICS, gameStats, finalGap, speedMs } from './physics.js';

const CHART_MAX_MS = 1000; // fixed y-axis; slower responses are pinned to the top edge

const FIELDS = ['trial', 'type', 'isi_ms', 'isi_actual_ms', 'rt_ms', 'timed_out', 'session_time_ms'];

const COLORS = {
  surface: '#1a1a19',
  text: '#f0efec',
  textMuted: '#c3c2b7',
  grid: '#33332f',
  valid: '#3987e5',
  lapse: '#d95926',
  neutral: '#c3c2b7',
};

const num = (v, digits) => (v === null || v === undefined ? '—' : v.toFixed(digits));

export function toCsv(records) {
  const rows = records.map((r) => FIELDS.map((f) => (r[f] === null ? '' : r[f])).join(','));
  return [FIELDS.join(','), ...rows].join('\n') + '\n';
}

function download(filename, text, mime) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * The object behind "Download summary (JSON)". Pure: no DOM. `records` must be the real
 * session's records only — practice trials are never passed in here.
 */
export function buildSummaryJson(records, cfg, sessionMs, nonDefault) {
  const m = computeMetrics(records);
  const g = gameStats(records);
  return {
    task: 'Brake Lights PVT',
    finished_at: new Date().toISOString(),
    config: {
      duration_s: cfg.durationMs / 1000,
      isi_min_ms: cfg.isiMin,
      isi_max_ms: cfg.isiMax,
      timeout_ms: cfg.timeout,
      feedback_ms: cfg.feedbackMs ?? FEEDBACK_MS,
      default_settings: !nonDefault,
    },
    session_time_ms: Math.round(sessionMs),
    trials: {
      total: m.total,
      valid: m.valid,
      errors: m.errors,
      false_starts: m.falseStarts,
      lapses: m.lapses,
      aborted: m.aborted,
      responded_n: m.n,
    },
    game_stats: {
      note: 'Not PVT metrics. stopping gap = gap0 - speed * RT; a crash counts as 0 m.',
      speed_kmh: PHYSICS.speedKmh,
      speed_m_per_s: speedMs(),
      baseline_gap_m: PHYSICS.gap0,
      mean_stopping_gap_m: g.meanStopGap,
      crashes: g.crashes,
    },
    metrics: {
      mean_speed_per_s: m.meanSpeed,
      mean_speed_excl_lapses_per_s: m.meanSpeedNoLapses,
      speed_range_10_90_per_s: m.speedRange1090,
      false_start_rate_pct: m.falseStartRate,
      lapses: m.lapses,
      lapse_pct: m.lapsePct,
      fastest_10pct_mean_speed_per_s: m.fastest10,
      slowest_10pct_mean_speed_per_s: m.slowest10,
      mean_rt_ms: m.meanRt,
      median_rt_ms: m.medianRt,
    },
    // Diagnostic, not part of the 7 metrics: RT should not depend on the drawn ISI.
    diagnostics: {
      note: 'RT by drawn ISI over responded trials (valid + lapses).',
      rt_by_isi_bin: isiBinDiagnostics(records),
    },
  };
}

function metricRows(m) {
  return [
    ['Mean 1/RT', `${num(m.meanSpeed, 3)} /s`,
      'Overall response speed, lapses included. Higher = faster, more alert.'],
    ['Mean 1/RT excluding lapses', `${num(m.meanSpeedNoLapses, 3)} /s`,
      'Speed when you were on task (RT under 500 ms). Higher = faster on-task responses.'],
    ['10–90th percentile range of 1/RT', `${num(m.speedRange1090, 3)} /s`,
      'Gap between your fast and slow responses. Lower = more consistent.'],
    ['False start rate', `${num(m.falseStartRate, 3)} %`,
      'Braking before, or within 100 ms of, the brake lights. Lower = less impulsive.'],
    ['Lapses', m.n === 0 ? '—' : `${m.lapses} (${num(m.lapsePct, 3)} %)`,
      'Responses of 500 ms or slower, crashes included. Fewer = better sustained attention.'],
    ['Fastest 10% mean 1/RT', `${num(m.fastest10, 3)} /s`,
      `Your best ${m.k || ''} response${m.k === 1 ? '' : 's'}. Higher = better peak speed.`],
    ['Slowest 10% mean 1/RT', `${num(m.slowest10, 3)} /s`,
      `Your worst ${m.k || ''} response${m.k === 1 ? '' : 's'}. Higher = milder attention drops.`],
  ];
}

const LEGEND_SHAPES = {
  valid: `<svg viewBox="0 0 14 14" width="14" height="14"><circle cx="7" cy="7" r="4.5" fill="${COLORS.valid}"/></svg>`,
  lapse: `<svg viewBox="0 0 14 14" width="14" height="14"><path d="M7 1.5 12.5 7 7 12.5 1.5 7Z" fill="${COLORS.lapse}"/></svg>`,
  fs: `<svg viewBox="0 0 14 14" width="14" height="14"><path d="M7 2 12.5 12H1.5Z" fill="${COLORS.neutral}"/></svg>`,
  over: `<svg viewBox="0 0 14 14" width="14" height="14"><path d="M7 1.5 13 9H9.5V12.5H4.5V9H1Z" fill="${COLORS.lapse}"/></svg>`,
  threshold: `<svg viewBox="0 0 22 14" width="22" height="14"><path d="M1 7H21" stroke="${COLORS.textMuted}" stroke-width="1.5" stroke-dasharray="4 3"/></svg>`,
};

function buildHtml(m, g, records, cfg, nonDefault) {
  const stat = (label, value, sub = false) =>
    `<tr${sub ? ' class="sub"' : ''}><th scope="row">${label}</th><td>${value}</td></tr>`;
  const trialRows = records
    .map((r) => `<tr>${FIELDS.map((f) => `<td>${r[f] === null ? '—' : r[f]}</td>`).join('')}</tr>`)
    .join('');
  return `
    <div class="summary-inner">
      <header>
        <h1>Drive complete</h1>
        <p class="lede">${m.n === 0
          ? 'No brake-light responses were recorded, so reaction-time metrics are unavailable.'
          : `Median reaction time <strong>${num(m.medianRt, 0)} ms</strong> over ${m.n} braking events, with ${m.lapses} lapse${m.lapses === 1 ? '' : 's'} and ${m.falseStarts} false start${m.falseStarts === 1 ? '' : 's'}.`}</p>
        ${nonDefault ? `<p class="notice">Non-default settings: ${nonDefault}. Results are not comparable to a standard 3-minute run.</p>` : ''}
      </header>

      <div class="summary-grid">
        <section>
          <h2>Basic trial statistics</h2>
          <table class="stats">
            <tbody>
              ${stat('Total trials', m.total)}
              ${stat('Valid trials', m.valid)}
              ${stat('Error trials', m.errors)}
              ${stat('of which false starts', m.falseStarts, true)}
              ${stat('of which lapses', m.lapses, true)}
              ${m.aborted ? stat('Aborted by pause (excluded)', m.aborted) : ''}
            </tbody>
          </table>
          <h2>Reference values</h2>
          <table class="stats">
            <tbody>
              ${stat('Mean RT', `${num(m.meanRt, 1)} ms`)}
              ${stat('Median RT', `${num(m.medianRt, 1)} ms`)}
            </tbody>
          </table>
          <h2>Driving stats <span class="tag">game only</span></h2>
          <table class="stats">
            <tbody>
              ${stat('Mean stopping gap', `${num(g.meanStopGap, 1)} m`)}
              ${stat('Crashes', g.crashes)}
            </tbody>
          </table>
          <p class="footnote">Not PVT metrics. Stopping gap = ${PHYSICS.gap0} m − ${PHYSICS.speedKmh} km/h × RT,
            averaged over braking events; a crash (gap ≤ 0, or no reaction) counts as 0 m.</p>
        </section>

        <section>
          <h2>The 7 PVT metrics</h2>
          <table class="metrics">
            <tbody>
              ${metricRows(m).map(([name, value, note], i) => `
                <tr>
                  <th scope="row"><span class="idx">${i + 1}</span>${name}<small>${note}</small></th>
                  <td>${value}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </section>
      </div>

      <section>
        <h2>Reaction time over the session</h2>
        <div class="legend">
          <span>${LEGEND_SHAPES.valid}Valid</span>
          <span>${LEGEND_SHAPES.lapse}Lapse (≥ ${LAPSE_MS} ms)</span>
          <span>${LEGEND_SHAPES.over}Lapse above ${CHART_MAX_MS} ms, incl. timeouts (value on hover)</span>
          <span>${LEGEND_SHAPES.fs}False start</span>
          <span>${LEGEND_SHAPES.threshold}Lapse threshold</span>
        </div>
        <div class="chart-wrap">
          <canvas id="rt-chart" role="img" aria-label="Reaction time per trial over session time"></canvas>
          <div id="chart-tip" class="chart-tip" hidden></div>
        </div>
        <details>
          <summary>Trial table (${records.length} rows)</summary>
          <div class="table-scroll">
            <table class="trials">
              <thead><tr>${FIELDS.map((f) => `<th>${f}</th>`).join('')}</tr></thead>
              <tbody>${trialRows}</tbody>
            </table>
          </div>
        </details>
      </section>

      <div class="actions">
        <button id="btn-csv" type="button">Download trials (CSV)</button>
        <button id="btn-json" type="button">Download summary (JSON)</button>
        <button id="btn-again" type="button" class="primary">Play again</button>
      </div>
    </div>`;
}

function niceStep(range, targetTicks) {
  const raw = range / targetTicks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}

/** Draws the timeline and returns the plotted points for hit-testing. */
function drawChart(canvas, records, sessionMs, hover) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = COLORS.surface;
  ctx.fillRect(0, 0, W, H);

  const pad = { l: 52, r: 18, t: 22, b: 40 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const yStep = 200;
  const yMax = CHART_MAX_MS;
  const xMaxS = Math.max(1, sessionMs, ...records.map((r) => r.session_time_ms)) / 1000;
  const xStep = niceStep(xMaxS, Math.max(2, Math.min(8, Math.floor(plotW / 90))));
  const X = (ms) => pad.l + (ms / 1000 / xMaxS) * plotW;
  const Y = (rt) => pad.t + plotH - (rt / yMax) * plotH;

  ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.lineWidth = 1;

  // Horizontal grid + y ticks.
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let v = 0; v <= yMax + 1e-9; v += yStep) {
    const y = Math.round(Y(v)) + 0.5;
    ctx.strokeStyle = COLORS.grid;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(W - pad.r, y);
    ctx.stroke();
    ctx.fillStyle = COLORS.textMuted;
    ctx.fillText(String(Math.round(v)), pad.l - 8, y);
  }
  // X ticks.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let s = 0; s <= xMaxS + 1e-9; s += xStep) {
    ctx.fillStyle = COLORS.textMuted;
    ctx.fillText(String(Math.round(s * 10) / 10), X(s * 1000), pad.t + plotH + 7);
  }
  ctx.fillText('Session time (s)', pad.l + plotW / 2, H - 14);
  ctx.save();
  ctx.translate(13, pad.t + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textBaseline = 'middle';
  ctx.fillText('RT (ms)', 0, 0);
  ctx.restore();

  // Lapse threshold.
  const yT = Math.round(Y(LAPSE_MS)) + 0.5;
  ctx.strokeStyle = COLORS.textMuted;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(pad.l, yT);
  ctx.lineTo(W - pad.r, yT);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = COLORS.textMuted;
  ctx.fillText(`${LAPSE_MS} ms lapse threshold`, W - pad.r - 2, yT - 3);

  // Marks. Shape + colour both encode the trial type.
  const points = [];
  const ring = (path) => {
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.surface;
    ctx.stroke(path);
  };
  for (const r of records) {
    const x = X(r.session_time_ms);
    const path = new Path2D();
    let y;
    if (r.type === TYPES.VALID) {
      y = Y(r.rt_ms);
      path.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.valid;
    } else if (r.type === TYPES.LAPSE && r.rt_ms > CHART_MAX_MS) {
      // Off the scale (timeouts included): arrow pinned to the top edge, value in the tooltip.
      y = pad.t - 5;
      path.moveTo(x, y - 7);
      path.lineTo(x + 7, y + 1.5);
      path.lineTo(x + 3, y + 1.5);
      path.lineTo(x + 3, y + 6);
      path.lineTo(x - 3, y + 6);
      path.lineTo(x - 3, y + 1.5);
      path.lineTo(x - 7, y + 1.5);
      path.closePath();
      ctx.fillStyle = COLORS.lapse;
    } else if (r.type === TYPES.LAPSE) {
      y = Y(r.rt_ms);
      path.moveTo(x, y - 6);
      path.lineTo(x + 6, y);
      path.lineTo(x, y + 6);
      path.lineTo(x - 6, y);
      path.closePath();
      ctx.fillStyle = COLORS.lapse;
    } else if (isFalseStart(r.type)) {
      y = pad.t + plotH - 5;
      path.moveTo(x, y - 6);
      path.lineTo(x + 6, y + 5);
      path.lineTo(x - 6, y + 5);
      path.closePath();
      ctx.fillStyle = COLORS.neutral;
    } else {
      continue; // aborted trials are not plotted
    }
    ctx.fill(path);
    ring(path);
    points.push({ x, y, r });
  }

  if (hover) {
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(hover.x, hover.y, 9, 0, Math.PI * 2);
    ctx.stroke();
  }
  return points;
}

const TYPE_LABEL = {
  [TYPES.VALID]: 'Valid',
  [TYPES.LAPSE]: 'Lapse',
  [TYPES.FS_WAIT]: 'False start (before the lights)',
  [TYPES.FS_ANTICIPATION]: 'False start (anticipation)',
};

let detachChart = null;

/**
 * Fill `root` with the summary for a finished session.
 * @param {object} opts { records, cfg, sessionMs, nonDefault (string|''), onRestart }
 */
export function showSummary(root, { records, cfg, sessionMs, nonDefault, onRestart }) {
  if (detachChart) detachChart();
  const m = computeMetrics(records);
  const g = gameStats(records);
  root.innerHTML = buildHtml(m, g, records, cfg, nonDefault);
  root.hidden = false;
  root.scrollTop = 0;

  const canvas = root.querySelector('#rt-chart');
  const tip = root.querySelector('#chart-tip');
  let points = [];
  let hover = null;
  const redraw = () => {
    points = drawChart(canvas, records, sessionMs, hover);
  };
  redraw();

  const onMove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best = null;
    let bestD = 18;
    for (const p of points) {
      const d = Math.hypot(p.x - mx, p.y - my);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best !== hover) {
      hover = best;
      redraw();
    }
    if (!best) {
      tip.hidden = true;
      return;
    }
    const { r } = best;
    const rt = r.rt_ms === null ? '' : `<strong>${r.rt_ms} ms</strong>${r.timed_out ? ' (timeout)' : ''}<br>`;
    let stop = '';
    if (r.type === TYPES.VALID || r.type === TYPES.LAPSE) {
      const gap = r.timed_out ? 0 : finalGap(r.rt_ms);
      stop = gap > 0 ? `<br>Stopped ${gap.toFixed(1)} m behind` : '<br>Crash';
    }
    tip.innerHTML = `${rt}${TYPE_LABEL[r.type]}${stop}<br>Trial ${r.trial} · ${(r.session_time_ms / 1000).toFixed(1)} s`;
    tip.hidden = false;
    const flip = best.x > rect.width * 0.7;
    tip.style.marginTop = best.y < 40 ? '26px' : '';
    tip.style.left = `${best.x + (flip ? -12 : 12)}px`;
    tip.style.top = `${Math.max(4, best.y - 12)}px`;
    tip.style.transform = flip ? 'translateX(-100%)' : 'none';
  };
  const onLeave = () => {
    tip.hidden = true;
    if (hover) {
      hover = null;
      redraw();
    }
  };
  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('mouseleave', onLeave);
  window.addEventListener('resize', redraw);
  detachChart = () => {
    window.removeEventListener('resize', redraw);
    detachChart = null;
  };

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  root.querySelector('#btn-csv').addEventListener('click', () => {
    download(`brake-lights-trials-${stamp}.csv`, toCsv(records), 'text/csv');
  });
  root.querySelector('#btn-json').addEventListener('click', () => {
    const summary = buildSummaryJson(records, cfg, sessionMs, nonDefault);
    download(`brake-lights-summary-${stamp}.json`, JSON.stringify(summary, null, 2) + '\n', 'application/json');
  });
  root.querySelector('#btn-again').addEventListener('click', () => {
    if (detachChart) detachChart();
    root.hidden = true;
    root.innerHTML = '';
    onRestart();
  });
}
