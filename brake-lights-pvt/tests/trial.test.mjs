// Run: node tests/trial.test.mjs   (no dependencies)
// Drives the state machine with a fake clock to check timing and logging rules.
import assert from 'node:assert/strict';
import { TrialMachine } from '../js/trial.js';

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

const CFG = { durationMs: 180000, isiMin: 1000, isiMax: 3000, timeout: 3000 };
const FRAME = 1000 / 60;

/** Simulate frames until the stimulus is on screen; returns the frame time. */
function runToStimulus(m, t) {
  for (let i = 0; i < 100000; i++) {
    m.update(t);
    if (m.state === 'armed') m.markOnset(t + 2); // "draw" takes 2 ms
    if (m.state === 'stimulus' || m.state === 'done') return t;
    t += FRAME;
  }
  throw new Error('stimulus never appeared');
}

test('ISI is a uniform integer in [isiMin, isiMax], inclusive at both ends', () => {
  const lo = new TrialMachine(CFG, { rng: () => 0 });
  lo.start(0);
  assert.equal(lo.isi, 1000);
  const hi = new TrialMachine(CFG, { rng: () => 0.999999 });
  hi.start(0);
  assert.equal(hi.isi, 3000);
  const m = new TrialMachine(CFG);
  m.start(0);
  for (let i = 0; i < 2000; i++) {
    m.press(i); // each false start draws a fresh ISI
    assert.ok(Number.isInteger(m.isi) && m.isi >= 1000 && m.isi <= 3000, `isi ${m.isi}`);
  }
});

test('valid response: RT measured from onset_ts, ISI measured from previous resolution', () => {
  const m = new TrialMachine(CFG, { rng: () => 0.5 });
  m.start(100);
  const t = runToStimulus(m, 100);
  const onset = m.onsetTs;
  assert.equal(onset, t + 2);
  m.press(onset + 312.4);
  const r = m.records[0];
  assert.deepEqual(
    { type: r.type, rt: r.rt_ms, timedOut: r.timed_out, trial: r.trial, isi: r.isi_ms },
    { type: 'valid', rt: 312, timedOut: false, trial: 1, isi: 2000 },
  );
  assert.ok(r.isi_actual_ms >= 2000 && r.isi_actual_ms - r.isi_ms < 20, `isi_actual ${r.isi_actual_ms}`);
  assert.equal(m.state, 'isi_wait');
  assert.equal(m.isiStart, onset + 312.4);
});

test('classification boundaries on live responses', () => {
  for (const [rt, type] of [[99, 'false_start_anticipation'], [100, 'valid'], [499, 'valid'], [500, 'lapse']]) {
    const m = new TrialMachine(CFG);
    m.start(0);
    runToStimulus(m, 0);
    m.press(m.onsetTs + rt);
    assert.equal(m.records[0].type, type, `rt ${rt}`);
    assert.equal(m.records[0].rt_ms, rt);
  }
});

test('press during the wait: false start, rt null, fresh ISI', () => {
  const m = new TrialMachine(CFG, { rng: () => 0.25 });
  m.start(0);
  m.update(400);
  m.press(400);
  const r = m.records[0];
  assert.equal(r.type, 'false_start_wait');
  assert.equal(r.rt_ms, null);
  assert.equal(r.isi_actual_ms, null);
  assert.equal(m.state, 'isi_wait');
  assert.equal(m.isiStart, 400);
});

test('press after the ISI deadline but before the lit frame is drawn: still a false start', () => {
  const m = new TrialMachine(CFG, { rng: () => 0 });
  m.start(0);
  m.update(1001);
  assert.equal(m.state, 'armed');
  m.press(1003);
  assert.equal(m.records[0].type, 'false_start_wait');
});

test('no response: timeout logged as a lapse with rt = timeout', () => {
  const m = new TrialMachine(CFG, { rng: () => 0 });
  m.start(0);
  let t = runToStimulus(m, 0);
  while (m.state === 'stimulus') {
    t += FRAME;
    m.update(t);
  }
  const r = m.records[0];
  assert.deepEqual([r.type, r.rt_ms, r.timed_out], ['lapse', 3000, true]);
  assert.equal(m.state, 'isi_wait');
});

test('pause discards an active trial as aborted and stops the session clock', () => {
  const m = new TrialMachine(CFG, { rng: () => 0 });
  m.start(0);
  const t = runToStimulus(m, 0);
  m.pause(t + 50);
  assert.equal(m.records[0].type, 'aborted');
  assert.equal(m.state, 'paused');
  const frozen = m.sessionTime(t + 50);
  assert.equal(m.sessionTime(t + 99999), frozen);
  m.press(t + 500); // ignored while paused
  assert.equal(m.records.length, 1);
  m.resume(t + 10050);
  assert.equal(m.state, 'isi_wait');
  assert.ok(Math.abs(m.sessionTime(t + 10050) - frozen) < 1e-6);
  assert.equal(m.isiStart, t + 10050);
});

test('pause during the wait logs nothing', () => {
  const m = new TrialMachine(CFG);
  m.start(0);
  m.pause(300);
  assert.equal(m.records.length, 0);
});

test('session: no new stimulus after the duration, an active trial is allowed to resolve', () => {
  let done = 0;
  const m = new TrialMachine({ ...CFG, durationMs: 5000 }, { rng: () => 0.5, onDone: () => done++ });
  m.start(0);
  let t = 0;
  // Respond 300 ms after every onset until the machine finishes.
  for (let guard = 0; guard < 100 && m.state !== 'done'; guard++) {
    t = runToStimulus(m, t);
    if (m.state === 'stimulus') {
      t = m.onsetTs + 300;
      m.press(t);
    }
  }
  assert.equal(m.state, 'done');
  assert.equal(done, 1);
  assert.ok(m.endSessionTime >= 5000, `ended at ${m.endSessionTime}`);
  // Onsets at ~2000 and ~4300 only; the third would start after 5000 ms.
  assert.equal(m.records.length, 2);
  for (const r of m.records) assert.ok(r.session_time_ms - 300 < 5000);

  // A stimulus that is active when time runs out still resolves.
  const m2 = new TrialMachine({ ...CFG, durationMs: 2100 }, { rng: () => 0.5 });
  m2.start(0);
  runToStimulus(m2, 0); // onset ~2000
  m2.update(2150);
  assert.equal(m2.state, 'stimulus');
  m2.press(m2.onsetTs + 400);
  assert.equal(m2.records.length, 1);
  assert.equal(m2.state, 'done');
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
