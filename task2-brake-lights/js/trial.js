// PVT trial state machine + timing. No rendering, no DOM: every method takes a timestamp
// on the performance.now() timebase, so the same code runs under Node for tests.
//
//   isi_wait --(ISI deadline passed)--> armed --(first lit frame drawn: markOnset)--> stimulus
//   stimulus --press--> resolved (valid / lapse / anticipation)   --> feedback
//   stimulus --timeout--> resolved (lapse, timed_out)              --> feedback
//   isi_wait | armed --press--> false_start_wait                   --> feedback
//   feedback --(fixed FEEDBACK_MS)--> isi_wait (fresh random ISI)
//
// "feedback" is a fixed pause after every resolution in which the outcome animation and the
// feedback text play out. The random ISI only starts when it ends, so every ISI begins from the
// same calm scene and a short ISI no longer overlaps the previous trial's feedback. A press
// during feedback is ignored: it is not a false start and creates no trial.
//
// "armed" means the ISI is over and the brake lights must be drawn on the next frame; the
// stimulus only exists for the player once that frame is drawn, which is when onset_ts is taken.

import { TYPES, classifyRt } from './metrics.js';

export const DEFAULTS = Object.freeze({
  duration: 180, // s
  isiMin: 1000, // ms
  isiMax: 3000, // ms
  timeout: 3000, // ms
});

export const FEEDBACK_MS = 1000; // fixed feedback phase before every ISI

export class TrialMachine {
  /**
   * @param {object} cfg       { durationMs, isiMin, isiMax, timeout } (ms), plus optional
   *                           trialLimit: finish after that many stimulus trials (practice),
   *                           feedbackMs: length of the feedback phase (default FEEDBACK_MS)
   * @param {object} [hooks]   { onResolve(record, detail), onDone(), rng() }
   */
  constructor(cfg, hooks = {}) {
    this.cfg = cfg;
    this.onResolve = hooks.onResolve || (() => {});
    this.onDone = hooks.onDone || (() => {});
    this.rng = hooks.rng || Math.random;
    this.feedbackMs = cfg.feedbackMs ?? FEEDBACK_MS;
    this.feedbackEnd = 0;
    this.ignoredPresses = 0; // presses during feedback: counted for the debug overlay only
    this.state = 'idle';
    this.records = [];
    this.stimulusTrials = 0; // resolved trials in which the stimulus was shown
    this.isi = 0; // drawn ISI of the current wait/trial
    this.isiStart = 0;
    this.isiActual = null;
    this.onsetTs = null;
    this.sessionStart = 0;
    this.pausedTotal = 0;
    this.pauseAt = 0;
    this.endSessionTime = 0;
    // Raw timestamps of the most recent trial, for the debug overlay.
    this.last = { onset_ts: null, response_ts: null, rt_raw: null };
  }

  start(now) {
    this.records = [];
    this.stimulusTrials = 0;
    this.ignoredPresses = 0;
    this.sessionStart = now;
    this.pausedTotal = 0;
    this._beginIsi(now);
  }

  /** Session time in ms: excludes paused time, frozen once the session is done. */
  sessionTime(now) {
    if (this.state === 'idle') return 0;
    if (this.state === 'done') return this.endSessionTime;
    const t = this.state === 'paused' ? this.pauseAt : now;
    return t - this.sessionStart - this.pausedTotal;
  }

  /** True while the stimulus must be displayed. */
  get lightsOn() {
    return this.state === 'armed' || this.state === 'stimulus';
  }

  get active() {
    return (
      this.state === 'feedback' ||
      this.state === 'isi_wait' ||
      this.state === 'armed' ||
      this.state === 'stimulus'
    );
  }

  /** Advance timers. Call once per frame, before drawing. */
  update(now) {
    // Feedback over: the ISI starts at the exact end of the feedback phase, not at this frame.
    if (this.state === 'feedback' && now >= this.feedbackEnd) this._next(this.feedbackEnd);
    if (this.state === 'isi_wait') {
      if (this.sessionTime(now) >= this.cfg.durationMs) this._finish(now);
      else if (now - this.isiStart >= this.isi) this.state = 'armed';
    } else if (this.state === 'stimulus') {
      if (now - this.onsetTs >= this.cfg.timeout) this._timeout(now);
    }
  }

  /** Call right after the first frame showing the brake lights has been drawn. */
  markOnset(ts) {
    if (this.state !== 'armed') return;
    this.onsetTs = ts;
    this.isiActual = Math.round(ts - this.isiStart);
    this.last = { onset_ts: ts, response_ts: null, rt_raw: null };
    this.state = 'stimulus';
  }

  /** Space keydown at timestamp ts (KeyboardEvent.timeStamp). */
  press(ts) {
    // The press may carry a timestamp after the end of feedback that update() hasn't seen yet.
    if (this.state === 'feedback' && ts >= this.feedbackEnd) this._next(this.feedbackEnd);
    if (this.state === 'feedback') {
      this.ignoredPresses += 1; // not a false start, not a trial
    } else if (this.state === 'isi_wait' || this.state === 'armed') {
      this._falseStartWait(ts);
    } else if (this.state === 'stimulus') {
      const raw = ts - this.onsetTs;
      this.last.response_ts = ts;
      this.last.rt_raw = raw;
      if (raw <= 0) {
        // Pressed before the lit frame was on screen: a press during the wait.
        this._falseStartWait(ts);
      } else if (raw >= this.cfg.timeout) {
        this._timeout(ts);
      } else {
        const rt = Math.round(raw);
        const type = classifyRt(rt);
        const kind = type === TYPES.FS_ANTICIPATION ? 'false_start' : type;
        this._resolve(ts, { type, isi_actual_ms: this.isiActual, rt_ms: rt, timed_out: false }, kind);
      }
    }
  }

  /** Tab hidden / window blurred: stop the clock and discard any active trial. */
  pause(now) {
    if (!this.active) return;
    if (this.state === 'stimulus') {
      this._record(now, {
        type: TYPES.ABORTED,
        isi_actual_ms: this.isiActual,
        rt_ms: null,
        timed_out: false,
      }, 'aborted');
    }
    this.pauseAt = now;
    this.state = 'paused';
  }

  resume(now) {
    if (this.state !== 'paused') return;
    this.pausedTotal += now - this.pauseAt;
    this._next(now); // straight to a fresh ISI: the scene was reset to baseline by the pause
  }

  // --- internals ---

  _drawIsi() {
    const { isiMin, isiMax } = this.cfg;
    return isiMin + Math.floor(this.rng() * (isiMax - isiMin + 1));
  }

  _beginIsi(now) {
    this.state = 'isi_wait';
    if (this.sessionTime(now) >= this.cfg.durationMs) {
      this._finish(now);
      return;
    }
    this.isi = this._drawIsi();
    this.isiStart = now;
    this.isiActual = null;
    this.onsetTs = null;
  }

  _falseStartWait(ts) {
    this.last = { onset_ts: null, response_ts: ts, rt_raw: null };
    this._resolve(
      ts,
      { type: TYPES.FS_WAIT, isi_actual_ms: null, rt_ms: null, timed_out: false },
      'false_start',
    );
  }

  _timeout(now) {
    this._resolve(
      now,
      { type: TYPES.LAPSE, isi_actual_ms: this.isiActual, rt_ms: this.cfg.timeout, timed_out: true },
      'timeout',
    );
  }

  _record(ts, fields, kind) {
    const record = {
      trial: this.records.length + 1,
      type: fields.type,
      isi_ms: this.isi,
      isi_actual_ms: fields.isi_actual_ms,
      rt_ms: fields.rt_ms,
      timed_out: fields.timed_out,
      session_time_ms: Math.round(this.sessionTime(ts)),
    };
    this.records.push(record);
    this.onResolve(record, { kind, ts });
    return record;
  }

  _resolve(ts, fields, kind) {
    // A press during the wait never showed a stimulus, so it doesn't use up a practice trial.
    if (fields.type !== TYPES.FS_WAIT) this.stimulusTrials += 1;
    this._record(ts, fields, kind);
    this.state = 'feedback'; // the next ISI starts only when the feedback phase ends
    this.feedbackEnd = ts + this.feedbackMs;
  }

  /** After feedback (or a pause): finish if the trial limit is reached, else start an ISI. */
  _next(ts) {
    if (this.cfg.trialLimit && this.stimulusTrials >= this.cfg.trialLimit) this._finish(ts);
    else this._beginIsi(ts);
  }

  _finish(now) {
    this.endSessionTime = this.sessionTime(now);
    this.state = 'done';
    this.onDone();
  }
}
