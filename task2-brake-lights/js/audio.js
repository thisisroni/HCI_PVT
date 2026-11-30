// Web Audio sounds. The engine hum is constant and carries no information; every other
// sound is feedback played only AFTER a trial has resolved. Nothing plays at stimulus onset.

export class Sound {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.master = null;
    this.engine = null;
    this.noise = null;
  }

  /** Must be called from a user gesture (the Space press that starts the game). */
  unlock() {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) this.stopEngine();
  }

  get ready() {
    return this.enabled && this.ctx !== null;
  }

  startEngine() {
    if (!this.ready || this.engine) return;
    const { ctx } = this;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, ctx.currentTime);
    out.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.6);
    out.connect(this.master);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 210;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.07;
    lp.connect(humGain).connect(out);
    const sources = [];
    for (const [type, freq] of [['sawtooth', 48], ['sawtooth', 72.4], ['triangle', 96.6]]) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.connect(lp);
      osc.start();
      sources.push(osc);
    }

    // Road/wind noise bed.
    const road = ctx.createBufferSource();
    road.buffer = this.noise;
    road.loop = true;
    const roadLp = ctx.createBiquadFilter();
    roadLp.type = 'lowpass';
    roadLp.frequency.value = 380;
    const roadGain = ctx.createGain();
    roadGain.gain.value = 0.035;
    road.connect(roadLp).connect(roadGain).connect(out);
    road.start();
    sources.push(road);

    this.engine = { out, sources };
  }

  stopEngine() {
    if (!this.engine) return;
    const { out, sources } = this.engine;
    const t = this.ctx.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setValueAtTime(out.gain.value, t);
    out.gain.linearRampToValueAtTime(0, t + 0.25);
    for (const s of sources) s.stop(t + 0.3);
    this.engine = null;
  }

  _noiseBurst(duration) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.start(this.ctx.currentTime, Math.random());
    src.stop(this.ctx.currentTime + duration);
    return src;
  }

  _envelope(peak, attack, duration) {
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    g.connect(this.master);
    return g;
  }

  /** Short tire screech: played after a response. */
  screech() {
    if (!this.ready) return;
    const { ctx } = this;
    const t = ctx.currentTime;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 7;
    bp.frequency.setValueAtTime(2600, t);
    bp.frequency.linearRampToValueAtTime(1900, t + 0.3);
    this._noiseBurst(0.32).connect(bp).connect(this._envelope(0.3, 0.02, 0.3));
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(2100, t);
    osc.frequency.linearRampToValueAtTime(1650, t + 0.28);
    osc.connect(this._envelope(0.025, 0.02, 0.28));
    osc.start(t);
    osc.stop(t + 0.3);
  }

  /** Crash: played after a timeout, or `delay` s after a response that came too late. */
  crash(delay = 0) {
    if (!this.ready) return;
    const { ctx } = this;
    const t = ctx.currentTime + delay;
    const env = (peak, duration) => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      g.connect(this.master);
      return g;
    };
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + 0.5);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    noise.connect(lp).connect(env(0.7, 0.55));
    noise.start(t, Math.random());
    noise.stop(t + 0.6);
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(95, t);
    thump.frequency.exponentialRampToValueAtTime(38, t + 0.3);
    thump.connect(env(0.7, 0.35));
    thump.start(t);
    thump.stop(t + 0.4);
  }

  /** Buzzer: played after a false start. */
  buzzer() {
    if (!this.ready) return;
    const { ctx } = this;
    const t = ctx.currentTime;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    lp.connect(this._envelope(0.14, 0.01, 0.24));
    for (const f of [148, 153]) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = f;
      osc.connect(lp);
      osc.start(t);
      osc.stop(t + 0.25);
    }
  }
}
