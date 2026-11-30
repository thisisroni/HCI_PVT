// Run: node tests/practice.test.mjs   (no dependencies)
// Practice trials must never reach the metrics or the exports.
import assert from 'node:assert/strict';
import { TrialMachine, FEEDBACK_MS } from '../js/trial.js';
import { SessionLog, PRACTICE_TRIALS } from '../js/session.js';
import { computeMetrics } from '../js/metrics.js';
import { gameStats } from '../js/physics.js';
import { toCsv, buildSummaryJson } from '../js/summary.js';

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

const CFG = { durationMs: 8000, isiMin: 1000, isiMax: 3000, timeout: 3000 };
const FRAME = 1000 / 60;

/** Run frames until the stimulus is on screen (or the machine is done). */
function runToStimulus(m, t) {
  for (let i = 0; i < 100000; i++) {
    m.update(t);
    if (m.state === 'armed') m.markOnset(t + 2);
    if (m.state === 'stimulus' || m.state === 'done') return t;
    t += FRAME;
  }
  throw new Error('stimulus never appeared');
}

/**
 * Play the whole flow the way main.js wires it: a practice machine, then a fresh session
 * machine, both logging through one SessionLog. Practice RTs are all 777 ms (lapses) and
 * session RTs all 250 ms, so any leak is obvious.
 */
function playFlow() {
  const log = new SessionLog();
  let phase = 'practice';
  const hooks = { rng: () => 0.5, onResolve: (r) => log.add(phase, r) };

  const practice = new TrialMachine({ ...CFG, durationMs: Infinity, trialLimit: PRACTICE_TRIALS }, hooks);
  let t = 1000;
  practice.start(t);
  practice.press(t + 300); // an early press: logged, but doesn't use up a practice trial
  while (practice.state !== 'done') {
    t = runToStimulus(practice, t);
    t = practice.onsetTs + 777;
    practice.press(t);
  }

  phase = 'session';
  log.resetSession();
  const session = new TrialMachine(CFG, hooks);
  t += 5000; // "Ready?" screen + countdown
  const sessionStart = t;
  session.start(t);
  for (let guard = 0; guard < 100 && session.state !== 'done'; guard++) {
    t = runToStimulus(session, t);
    if (session.state === 'stimulus') {
      t = session.onsetTs + 250;
      session.press(t);
    }
  }
  return { log, practice, session, sessionStart };
}

test('practice ends after 3 stimulus trials; an early press does not count as one', () => {
  const { log, practice } = playFlow();
  assert.equal(PRACTICE_TRIALS, 3);
  assert.equal(practice.state, 'done');
  assert.equal(practice.stimulusTrials, 3);
  assert.deepEqual(log.practice.map((r) => r.type), ['false_start_wait', 'lapse', 'lapse', 'lapse']);
  assert.ok(log.practice.every((r) => r.phase === 'practice'));
});

test('practice uses the same ISI range and RT measurement as the real session', () => {
  const { log } = playFlow();
  for (const r of log.practice) assert.ok(r.isi_ms >= 1000 && r.isi_ms <= 3000);
  assert.deepEqual(log.practice.filter((r) => r.rt_ms !== null).map((r) => r.rt_ms), [777, 777, 777]);
});

test('the real session starts at 0: own clock, own trial numbering', () => {
  const { log, session, sessionStart } = playFlow();
  assert.equal(session.sessionStart, sessionStart);
  assert.equal(log.session[0].trial, 1);
  assert.ok(log.session[0].session_time_ms < 3300 + 250, `first trial at ${log.session[0].session_time_ms}`);
  assert.ok(session.endSessionTime >= CFG.durationMs);
  assert.deepEqual(log.session, session.records);
});

test('practice trials never appear in the metrics', () => {
  const { log } = playFlow();
  assert.ok(log.session.length > 0);
  assert.ok(log.session.every((r) => r.rt_ms === 250 && r.type === 'valid' && !('phase' in r)));
  const m = computeMetrics(log.session);
  assert.equal(m.total, log.session.length);
  assert.equal(m.lapses, 0); // every practice response was a 777 ms lapse
  assert.equal(m.falseStarts, 0); // the early press happened in practice
  assert.equal(m.meanRt, 250);
  assert.equal(gameStats(log.session).crashes, 0); // 777 ms would have been a crash
});

test('practice trials never appear in the CSV export', () => {
  const { log } = playFlow();
  const lines = toCsv(log.session).trim().split('\n');
  assert.equal(lines.length - 1, log.session.length);
  assert.equal(lines[0], 'trial,type,isi_ms,isi_actual_ms,rt_ms,timed_out,session_time_ms');
  const csv = lines.join('\n');
  assert.ok(!csv.includes('777'), 'practice RT leaked into CSV');
  assert.ok(!csv.includes('practice') && !csv.includes('false_start'), 'practice row leaked into CSV');
});

test('practice trials never appear in the JSON summary', () => {
  const { log, session } = playFlow();
  const json = buildSummaryJson(log.session, CFG, session.endSessionTime, '');
  assert.equal(json.trials.total, log.session.length);
  assert.equal(json.trials.lapses, 0);
  assert.equal(json.trials.false_starts, 0);
  assert.equal(json.metrics.mean_rt_ms, 250);
  assert.equal(json.game_stats.crashes, 0);
  assert.ok(!JSON.stringify(json).includes('practice'));
});

test('practice has the same FEEDBACK phase, and ends only after the last one finishes', () => {
  const m = new TrialMachine({ ...CFG, durationMs: Infinity, trialLimit: 3 }, { rng: () => 0 });
  m.start(0);
  let t = 0;
  for (let i = 0; i < 3; i++) {
    t = runToStimulus(m, t);
    t = m.onsetTs + 300;
    m.press(t);
    assert.equal(m.state, 'feedback');
  }
  m.press(t + 500); // ignored
  m.update(t + FEEDBACK_MS - 1);
  assert.equal(m.state, 'feedback');
  m.update(t + FEEDBACK_MS);
  assert.equal(m.state, 'done');
  assert.equal(m.records.length, 3);
});

test('the JSON summary carries feedback_ms and the per-ISI-bin diagnostic, session only', () => {
  const { log, session } = playFlow();
  const json = buildSummaryJson(log.session, CFG, session.endSessionTime, '');
  assert.equal(json.config.feedback_ms, 1000);
  const bins = json.diagnostics.rt_by_isi_bin;
  assert.deepEqual(bins.map((b) => b.bin), ['[1000,1500)', '[1500,2000)', '[2000,2500)', '[2500,3000]']);
  assert.equal(bins.reduce((n, b) => n + b.n, 0), log.session.length);
  assert.equal(bins[2].n, log.session.length); // rng 0.5 -> every ISI is 2000 ms
  assert.equal(bins[2].mean_rt_ms, 250);
  assert.equal(bins[2].median_rt_ms, 250);
  assert.equal(bins[2].lapses, 0);
  assert.equal(bins[0].mean_rt_ms, null); // empty bin: no division by zero
});

test('a new game clears the previous practice and session records', () => {
  const { log } = playFlow();
  log.reset();
  assert.deepEqual([log.practice, log.session], [[], []]);
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
