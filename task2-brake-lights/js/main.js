// Screens, input handling and the frame loop.

import { TrialMachine, DEFAULTS } from './trial.js';
import { Scene, Hud, drawInstructionDemo } from './render.js';
import { Sound } from './audio.js';
import { showSummary } from './summary.js';
import { PHYSICS, finalGap, reactionDistance, stopOutcome } from './physics.js';
import { SessionLog, PRACTICE_TRIALS } from './session.js';

// --- configuration (URL parameters are for development only) ---

function readConfig() {
  const q = new URLSearchParams(location.search);
  const read = (key) => {
    const v = Number(q.get(key));
    return q.has(key) && Number.isFinite(v) && v > 0 ? v : DEFAULTS[key];
  };
  const values = {
    duration: read('duration'),
    isiMin: Math.round(read('isiMin')),
    isiMax: Math.round(read('isiMax')),
    timeout: Math.round(read('timeout')),
  };
  if (values.isiMax < values.isiMin) values.isiMax = values.isiMin;
  const practice = q.get('practice') !== '0';
  const units = { duration: ' s', isiMin: ' ms', isiMax: ' ms', timeout: ' ms' };
  const changed = Object.keys(DEFAULTS)
    .filter((k) => values[k] !== DEFAULTS[k])
    .map((k) => `${k} = ${values[k]}${units[k]}`);
  if (!practice) changed.push('practice = 0 (skipped)');
  return {
    cfg: {
      durationMs: values.duration * 1000,
      isiMin: values.isiMin,
      isiMax: values.isiMax,
      timeout: values.timeout,
    },
    practice,
    nonDefault: changed.join(', '),
    debug: q.get('debug') === '1',
  };
}

const { cfg, practice: practiceEnabled, nonDefault, debug } = readConfig();

// --- elements ---

const $ = (sel) => document.querySelector(sel);
const el = {
  title: $('#title'),
  ready: $('#ready'),
  paused: $('#paused'),
  countdown: $('#countdown'),
  summary: $('#summary'),
  notice: $('#param-notice'),
  soundBtn: $('#btn-sound'),
  demo: $('#demo'),
};

const scene = new Scene($('#scene'), PHYSICS, cfg.timeout);
const hud = new Hud($('#hud'));
const sound = new Sound();
const log = new SessionLog(); // practice and session records, kept apart

// --- game state ---

// title -> practice -> ending -> ready -> countdown -> playing -> ending -> summary -> title
// (practice and playing can both go to paused and back)
let screen = 'title';
let phase = 'session'; // which kind of trials `machine` is running: 'practice' | 'session'
let machine = null;
let countdownStart = 0;
let pausedFrom = 'playing';
let endAt = 0;
let streak = 0;
let score = 0;

const COUNTDOWN_MS = 3000;
const END_DELAY_MS = 300; // brief beat before the next screen (feedback has already finished)

const isRunning = () => screen === 'practice' || screen === 'playing';

function setScreen(next) {
  screen = next;
  el.title.hidden = next !== 'title';
  el.ready.hidden = next !== 'ready';
  el.paused.hidden = next !== 'paused';
  el.countdown.hidden = next !== 'countdown';
  hud.show(next === 'practice' || next === 'playing' || next === 'ending' || next === 'paused');
  if (next === 'title' || next === 'ready' || next === 'countdown' || next === 'summary') {
    hud.setPractice(null);
  }
  document.body.classList.toggle('in-summary', next === 'summary');
  if (next === 'title') drawInstructionDemo(el.demo);
}

function resetHudStats() {
  streak = 0;
  score = 0;
  hud.set('trials', '0');
  hud.set('rt', '—');
  hud.set('gap', '—');
  hud.set('streak', '0');
  hud.set('score', '0');
}

/** Practice: same ISI, timing, feedback and physics as the real thing, but never recorded
 *  as session data and not on the session clock. */
function startPractice(now) {
  sound.unlock();
  sound.startEngine();
  scene.reset();
  log.reset();
  phase = 'practice';
  machine = new TrialMachine(
    { ...cfg, durationMs: Infinity, trialLimit: PRACTICE_TRIALS },
    { onResolve, onDone },
  );
  resetHudStats();
  hud.set('time', '—');
  updatePracticeLabel();
  setScreen('practice');
  machine.start(now);
}

function updatePracticeLabel() {
  const n = Math.min(PRACTICE_TRIALS, machine.stimulusTrials + 1);
  hud.setPractice(`PRACTICE ${n}/${PRACTICE_TRIALS}`);
}

function startCountdown(now) {
  sound.unlock();
  sound.startEngine();
  scene.reset();
  countdownStart = now;
  setScreen('countdown');
}

/** The real session: a fresh state machine, so session time and trial numbers start at 0. */
function startSession(now) {
  phase = 'session';
  log.resetSession();
  machine = new TrialMachine(cfg, { onResolve, onDone });
  resetHudStats();
  setScreen('playing');
  machine.start(now);
}

const OUTCOME_LABEL = { safe: 'Safe stop', close: 'Close call!', crash: 'CRASH!' };

/** A trial just resolved: logging + feedback. Nothing here affects timing or classification. */
function onResolve(record, { kind, ts }) {
  log.add(phase, record);
  if (debug) trace.resolutions.push({ phase, ts, trial: record.trial, type: record.type, kind });
  hud.set('trials', String(record.trial));
  if (kind === 'aborted') return;

  let gapText = '—';
  if (kind === 'valid' || kind === 'lapse') {
    // Responded: translate the RT into a stopping distance.
    const rt = record.rt_ms;
    const gap = finalGap(rt);
    const outcome = stopOutcome(rt);
    const crash = outcome === 'crash';
    if (kind === 'valid') {
      streak += 1;
      score += 100 + Math.round((500 - rt) / 2) + Math.min(streak, 10) * 5;
    } else {
      streak = 0;
      score -= crash ? 200 : 100;
    }
    gapText = crash ? 'crash' : `${gap.toFixed(1)} m`;
    hud.flash(
      OUTCOME_LABEL[outcome],
      `${rt} ms · ${reactionDistance(rt).toFixed(1)} m before braking · ${
        crash ? 'no room left to stop' : `stopped ${gap.toFixed(1)} m behind`
      }`,
      ts,
    );
    scene.responded(ts, gap);
    sound.screech();
    if (crash) sound.crash(0.5); // at the moment of the bump
  } else if (kind === 'timeout') {
    streak = 0;
    score -= 200;
    gapText = 'crash';
    hud.flash('CRASH! (no reaction)', '', ts);
    scene.crashed(ts);
    sound.crash();
  } else {
    streak = 0;
    score -= 100;
    hud.flash('Too early!', '', ts);
    scene.falseStart(ts);
    sound.buzzer();
  }
  score = Math.max(0, score);
  hud.set('rt', record.rt_ms !== null && !record.timed_out ? `${record.rt_ms} ms` : '—');
  hud.set('gap', gapText);
  hud.set('streak', String(streak));
  hud.set('score', String(score));
}

function onDone() {
  endAt = performance.now() + END_DELAY_MS;
  setScreen('ending');
}

function afterEnding() {
  if (phase === 'practice') {
    scene.reset();
    setScreen('ready');
  } else {
    openSummary();
  }
}

function openSummary() {
  setScreen('summary');
  sound.stopEngine();
  showSummary(el.summary, {
    records: log.session, // real session only; practice trials are never passed on
    cfg,
    sessionMs: machine.endSessionTime,
    nonDefault,
    onRestart: () => {
      scene.reset();
      setScreen('title');
    },
  });
}

function pause() {
  if (!isRunning() && screen !== 'countdown') return;
  pausedFrom = screen;
  if (isRunning()) machine.pause(performance.now());
  scene.reset();
  sound.stopEngine();
  setScreen('paused');
}

function resume(now) {
  sound.unlock();
  sound.startEngine();
  if (pausedFrom === 'countdown') {
    startCountdown(now);
    return;
  }
  setScreen(pausedFrom);
  machine.resume(now); // fresh ISI; may finish immediately if time was already up
}

// --- input ---

/** KeyboardEvent.timeStamp shares performance.now()'s timebase; guard against odd values. */
function eventTime(e) {
  const now = performance.now();
  const ts = e.timeStamp;
  return ts > 0 && ts <= now + 1 ? ts : now;
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyS' && !e.repeat) {
    // Skip practice: from the instructions, or at any point during the practice itself.
    const inPractice = phase === 'practice' && (screen === 'practice' || screen === 'ending');
    if ((screen === 'title' && practiceEnabled) || inPractice) startCountdown(eventTime(e));
    return;
  }
  if (e.code !== 'Space') return;
  if (screen === 'summary') return; // let buttons and scrolling work normally
  e.preventDefault();
  if (e.repeat) return; // holding Space is one press
  const ts = eventTime(e);
  if (screen === 'title') {
    if (practiceEnabled) startPractice(ts);
    else startCountdown(ts);
  } else if (isRunning()) machine.press(ts);
  else if (screen === 'ready') startCountdown(ts);
  else if (screen === 'paused') resume(ts);
  // countdown / ending: ignored
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
window.addEventListener('blur', pause);
window.addEventListener('resize', () => {
  scene.resize();
  if (screen === 'title') drawInstructionDemo(el.demo);
});

el.soundBtn.addEventListener('click', () => {
  sound.setEnabled(!sound.enabled);
  el.soundBtn.textContent = `Sound: ${sound.enabled ? 'ON' : 'OFF'}`;
  el.soundBtn.setAttribute('aria-pressed', String(sound.enabled));
  el.soundBtn.blur(); // so the starting Space press doesn't also click it
});

if (nonDefault) {
  el.notice.textContent = `Development settings active: ${nonDefault}`;
  el.notice.hidden = false;
}
if (!practiceEnabled) {
  $('#start-action').textContent = 'start';
  $('#skip-hint').hidden = true;
}
{
  const s = cfg.durationMs / 1000;
  const text = s % 60 === 0 ? `${s / 60} minute${s === 60 ? '' : 's'}` : `${s} seconds`;
  $('#ready-duration').textContent = text;
}

// --- debug trace (only with ?debug=1): evidence that every ISI starts from a calm scene ---

const trace = { isiStarts: [], onsets: [], resolutions: [] };
let tracedIsiStart = null;
if (debug) window.__pvtTrace = trace;

function traceIsiStart(now) {
  if (!debug || !machine || machine.state !== 'isi_wait' || machine.isiStart === tracedIsiStart) return;
  tracedIsiStart = machine.isiStart;
  trace.isiStarts.push({
    phase,
    frame_ts: now,
    isi_start: machine.isiStart,
    isi_ms: machine.isi,
    scene_phase: scene.phase,
    gap_m: scene.gap,
    speed_kmh: scene.speed * 3.6,
    pitch: scene.pitch,
    shake: scene.shake,
    lights_on: now < scene.lightsHoldUntil,
    feedback_text_visible: hud.feedbackUntil !== 0,
  });
}

// --- frame loop ---

let lastFrame = performance.now();
let fps = 60;

function frame() {
  const now = performance.now();
  const elapsed = now - lastFrame;
  lastFrame = now;
  const dt = Math.min(0.1, elapsed / 1000);
  if (elapsed > 0) fps += (1000 / elapsed - fps) * 0.05;

  if (screen === 'countdown') {
    const t = now - countdownStart;
    if (t >= COUNTDOWN_MS) startSession(now);
    else el.countdown.textContent = String(3 - Math.floor(t / 1000));
  }

  if (isRunning()) machine.update(now); // ISI deadline, timeout, session end

  if (screen !== 'summary') {
    if (screen !== 'paused') scene.update(now, dt);
    hud.tick(now);
    if (isRunning()) traceIsiStart(now);
    const lit = isRunning() && machine.lightsOn;
    scene.draw(now, lit);
    if (lit && machine.state === 'armed') {
      // First frame with the brake lights drawn: this is stimulus onset.
      const onset = performance.now();
      machine.markOnset(onset);
      scene.stimulusOn(onset);
      if (debug) {
        trace.onsets.push({ phase, onset_ts: onset, isi_start: machine.isiStart, isi_ms: machine.isi });
      }
      if (phase === 'practice') updatePracticeLabel(); // label shows the trial in progress
    }
    if (machine && phase === 'session' && screen !== 'countdown') {
      hud.setTimeRemaining(cfg.durationMs - machine.sessionTime(now));
    }
    if (screen === 'ending' && now >= endAt) afterEnding();
  }

  if (debug) {
    const f = (v) => (v === null || v === undefined ? '—' : v.toFixed(1));
    const last = machine ? machine.last : {};
    const rec = machine && machine.records.length ? machine.records[machine.records.length - 1] : null;
    hud.debug(
      [
        `fps          ${fps.toFixed(0)}`,
        `screen       ${screen}`,
        `phase        ${phase}  (practice ${log.practice.length} / session ${log.session.length} records)`,
        `state        ${machine ? machine.state : '—'}`,
        `session ms   ${machine && phase === 'session' ? machine.sessionTime(now).toFixed(0) : '—'}`,
        `isi drawn    ${machine ? machine.isi : '—'}`,
        `isi actual   ${machine && machine.isiActual !== null ? machine.isiActual : '—'}`,
        `ignored_presses ${machine ? machine.ignoredPresses : '—'}  (during feedback)`,
        `scene        ${scene.phase}  gap ${scene.gap.toFixed(2)} m  ${(scene.speed * 3.6).toFixed(0)} km/h`,
        `onset_ts     ${f(last.onset_ts)}`,
        `response_ts  ${f(last.response_ts)}`,
        `rt raw       ${f(last.rt_raw)}`,
        `last record  ${rec ? `#${rec.trial} ${rec.type} rt=${rec.rt_ms} isi=${rec.isi_ms}/${rec.isi_actual_ms}` : '—'}`,
      ].join('\n'),
    );
  }

  requestAnimationFrame(frame);
}

setScreen('title');
requestAnimationFrame(frame);
