// Keeps practice and real-session trial records apart. No DOM.
//
// Practice trials live only in `practice` (tagged phase = "practice") and are never read by
// the summary, the metrics or the exports — those take `session` and nothing else.

export const PRACTICE_TRIALS = 3;

export class SessionLog {
  constructor() {
    this.practice = [];
    this.session = [];
  }

  /** @param {'practice'|'session'} phase */
  add(phase, record) {
    if (phase === 'practice') this.practice.push({ ...record, phase: 'practice' });
    else this.session.push(record);
  }

  /** Start a new real session; practice records are kept in memory, separately. */
  resetSession() {
    this.session = [];
  }

  reset() {
    this.practice = [];
    this.session = [];
  }
}
