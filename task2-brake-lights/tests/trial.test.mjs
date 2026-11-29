// Run: node tests/trial.test.mjs   (no dependencies)
// Drives the state machine with a fake clock to check timing and logging rules.
import assert from 'node:assert/strict';
import { TrialMachine, FEEDBACK_MS } from '../js/trial.js';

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

test('valid response: RT measured from onset_ts, then FEEDBACK, then the ISI', () => {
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
  // The ISI no longer starts at the response: a fixed feedback phase comes first.
  assert.equal(m.state, 'feedback');
  m.update(onset + 312.4 + FEEDBACK_MS - 1);
  assert.equal(m.state, 'feedback');
  m.update(onset + 312.4 + FEEDBACK_MS + 5); // a frame slightly late
  assert.equal(m.state, 'isi_wait');
  assert.equal(m.isiStart, onset + 312.4 + FEEDBACK_MS); // exact end of feedback, not the frame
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

test('press during the wait: false start, rt null, then FEEDBACK and a fresh ISI', () => {
  const m = new TrialMachine(CFG, { rng: () => 0.25 });
  m.start(0);
  m.update(400);
  m.press(400);
  const r = m.records[0];
  assert.equal(r.type, 'false_start_wait');
  assert.equal(r.rt_ms, null);
  assert.equal(r.isi_actual_ms, null);
  assert.equal(m.state, 'feedback');
  m.update(400 + FEEDBACK_MS);
  assert.equal(m.state, 'isi_wait');
  assert.equal(m.isiStart, 400 + FEEDBACK_MS);
  assert.equal(m.isi, 1500); // drawn again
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
  assert.equal(m.state, 'feedback');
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
  // Onset at ~2000, response at ~2300, feedback until ~3300; the next ISI would end at ~5300,
  // after the 5000 ms session, so there is exactly one trial.
  assert.equal(m.records.length, 1);
  for (const r of m.records) assert.ok(r.session_time_ms - 300 < 5000);

  // A stimulus that is active when time runs out still resolves.
  const m2 = new TrialMachine({ ...CFG, durationMs: 2100 }, { rng: () => 0.5 });
  m2.start(0);
  runToStimulus(m2, 0); // onset ~2000
  m2.update(2150);
  assert.equal(m2.state, 'stimulus');
  const resolved = m2.onsetTs + 400;
  m2.press(resolved);
  assert.equal(m2.records.length, 1);
  // The trailing feedback phase finishes before the session ends.
  assert.equal(m2.state, 'feedback');
  m2.update(resolved + FEEDBACK_MS - 1);
  assert.equal(m2.state, 'feedback');
  m2.update(resolved + FEEDBACK_MS);
  assert.equal(m2.state, 'done');
});

// --- feedback phase (change request #3, part A) ---

test('FEEDBACK_MS is 1000 and the first trial starts with the ISI directly', () => {
  assert.equal(FEEDBACK_MS, 1000);
  const m = new TrialMachine(CFG, { rng: () => 0 });
  m.start(50);
  assert.equal(m.state, 'isi_wait');
  assert.equal(m.isiStart, 50);
});

test('next onset >= resolution + FEEDBACK_MS + drawn ISI, for every kind of resolution', () => {
  let seed = 12345;
  const rng = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const resolutions = [];
  const m = new TrialMachine({ ...CFG, durationMs: 120000 }, {
    rng,
    onResolve: (r, d) => resolutions.push({ r, ts: d.ts }),
  });
  m.start(0);
  let t = 0;
  let checked = 0;
  const kinds = new Set();
  for (let i = 0; m.state !== 'done' && i < 400; i++) {
    const prev = resolutions[resolutions.length - 1];
    t = runToStimulus(m, t);
    if (m.state !== 'stimulus') break;
    if (prev) {
      // m.isi is the ISI drawn for this trial, after the previous resolution.
      assert.ok(
        m.onsetTs >= prev.ts + FEEDBACK_MS + m.isi,
        `onset ${m.onsetTs} < ${prev.ts} + ${FEEDBACK_MS} + ${m.isi}`,
      );
      assert.ok(m.onsetTs - (prev.ts + FEEDBACK_MS + m.isi) < 2 * FRAME + 2, 'and not much later');
      assert.equal(m.isiStart, prev.ts + FEEDBACK_MS);
      assert.ok(m.isi >= 1000 && m.isi <= 3000);
      kinds.add(prev.r.type + (prev.r.timed_out ? ':timeout' : ''));
      checked++;
    }
    const mode = i % 5;
    if (mode === 0) t = m.onsetTs + 250; // valid
    else if (mode === 1) t = m.onsetTs + 700; // lapse
    else if (mode === 2) t = m.onsetTs + 40; // anticipation
    else if (mode === 3) {
      // timeout
      while (m.state === 'stimulus') {
        t += FRAME;
        m.update(t);
      }
      continue;
    } else {
      // valid, then a false start in the following wait
      t = m.onsetTs + 300;
      m.press(t);
      t += FEEDBACK_MS + 200;
      m.update(t);
      if (m.state !== 'isi_wait') break; // session ran out
    }
    m.press(t);
  }
  assert.ok(checked > 20, `only ${checked} onsets checked`);
  assert.deepEqual(
    [...kinds].sort(),
    ['false_start_anticipation', 'false_start_wait', 'lapse', 'lapse:timeout', 'valid'],
  );
});

test('Space during FEEDBACK creates no trial and no false start', () => {
  const m = new TrialMachine(CFG, { rng: () => 0.5 });
  m.start(0);
  runToStimulus(m, 0);
  const resolved = m.onsetTs + 300;
  m.press(resolved);
  assert.equal(m.records.length, 1);
  for (const dt of [1, 200, 600, FEEDBACK_MS - 1]) m.press(resolved + dt);
  assert.equal(m.records.length, 1, 'no extra record');
  assert.equal(m.ignoredPresses, 4);
  assert.equal(m.state, 'feedback');
  assert.equal(m.feedbackEnd, resolved + FEEDBACK_MS, 'ignored presses do not extend feedback');
  // ... and the same after a timeout and after a false start.
  m.update(resolved + FEEDBACK_MS);
  m.press(resolved + FEEDBACK_MS + 100); // false start in the wait
  assert.equal(m.records[1].type, 'false_start_wait');
  m.press(resolved + FEEDBACK_MS + 300); // during the false start's feedback
  assert.equal(m.records.length, 2);
  assert.equal(m.ignoredPresses, 5);
});

test('Space during ISI_WAIT is still a false start, followed by FEEDBACK and a fresh ISI', () => {
  const draws = [0.1, 0.9, 0.4];
  const m = new TrialMachine(CFG, { rng: () => draws.shift() });
  m.start(0);
  assert.equal(m.isi, 1200);
  m.update(500);
  m.press(500);
  assert.equal(m.records.length, 1);
  assert.deepEqual(
    [m.records[0].type, m.records[0].rt_ms, m.records[0].isi_ms],
    ['false_start_wait', null, 1200],
  );
  assert.equal(m.state, 'feedback');
  m.update(500 + FEEDBACK_MS);
  assert.equal(m.state, 'isi_wait');
  assert.equal(m.isi, 2800, 'fresh ISI drawn after feedback');
  assert.equal(m.isiStart, 500 + FEEDBACK_MS);
});

test('a press timestamped after feedback ended is a false start even if no frame ran yet', () => {
  const m = new TrialMachine(CFG, { rng: () => 0.5 });
  m.start(0);
  m.press(100); // false start -> feedback until 1100
  m.press(1150); // update() has not run since
  assert.equal(m.ignoredPresses, 0);
  assert.equal(m.records.length, 2);
  assert.equal(m.records[1].type, 'false_start_wait');
});

test('isi_actual_ms is measured from the start of ISI_WAIT, not from the response', () => {
  const m = new TrialMachine(CFG, { rng: () => 0.5 });
  m.start(0);
  runToStimulus(m, 0);
  const resolved = m.onsetTs + 300;
  m.press(resolved);
  runToStimulus(m, resolved);
  m.press(m.onsetTs + 300);
  const r = m.records[1];
  assert.equal(r.isi_ms, 2000);
  assert.ok(r.isi_actual_ms >= 2000 && r.isi_actual_ms - 2000 < 40, `isi_actual ${r.isi_actual_ms}`);
});

test('pause during FEEDBACK logs nothing; resume goes straight to a fresh ISI', () => {
  const m = new TrialMachine(CFG, { rng: () => 0.5 });
  m.start(0);
  m.press(100);
  m.pause(400);
  assert.equal(m.records.length, 1);
  m.resume(9000);
  assert.equal(m.state, 'isi_wait');
  assert.equal(m.isiStart, 9000);
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
