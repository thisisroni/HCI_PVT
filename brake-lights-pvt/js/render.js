// Canvas scene (pseudo-3D night highway) + DOM HUD.
// Everything here is cosmetic: animations are driven by timestamps / dt and never feed back
// into the trial state machine.
//
// Salience rule: the lead car's brake lights are the only red / abruptly changing element.
// Scenery and HUD use neutral whites, greys and blues only.

import { speedMs, deceleration } from './physics.js';

const LANE_W = 3.6; // m
const ROAD_HALF = LANE_W * 1.5; // three lanes, player in the middle one
const CAM_H = 1.25; // camera height above the road, m
const HOOD_OFFSET = 2.0; // m from the camera to the player's own front bumper
const CAR_W = 1.8; // m, lead car width
const CAR_SHARE = 0.275; // lead car width as a fraction of canvas width at the baseline gap
const Z_NEAR = 2.5; // m, nearest ground distance that is drawn

// Outcome animation after a trial resolves, in ms since resolution. Everything is a pure
// function of elapsed time, so the scene is exactly back at baseline at RESTORE_END_MS
// (= the shortest possible ISI) no matter the frame rate.
const STOP_MS = 500; // gap animates to the final stopped gap
const HOLD_END_MS = 700; // hold (bump/crash effect if the gap is 0); lights go off here
const RESTORE_END_MS = 1000; // gap and speed are back to baseline

const easeOut = (x) => 1 - (1 - x) ** 3;
const smooth = (x) => x * x * (3 - 2 * x);

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class Scene {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} physics   PHYSICS config (gap0, speedKmh)
   * @param {number} timeoutMs response deadline; sets the deceleration
   */
  constructor(canvas, physics, timeoutMs) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.gap0 = physics.gap0;
    this.cruise = speedMs(physics);
    this.decel = deceleration(timeoutMs, physics);
    // Apparent size is focal / (gap + HOOD_OFFSET); calibrated for the baseline gap.
    this.focal = (CAR_SHARE * (this.gap0 + HOOD_OFFSET)) / CAR_W;
    this.dist = 0; // metres travelled, drives all scrolling
    this.backdrop = null;
    this.reset();
    this.resize();
  }

  /** Back to steady cruising with the lights off (also used when a trial is aborted). */
  reset() {
    this.phase = 'cruise';
    this.phaseAt = 0;
    this.gap = this.gap0;
    this.gapFrom = this.gap0;
    this.gapFinal = this.gap0;
    this.collide = false;
    this.stopMs = STOP_MS;
    this.speed = this.cruise;
    this.pitch = 0;
    this.shake = 0;
    this.lightsHoldUntil = 0;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(180, Math.round(this.canvas.clientHeight * dpr));
    if (w === this.canvas.width && h === this.canvas.height && this.backdrop) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.backdrop = this._buildBackdrop(w, h);
  }

  // --- trial events (visual consequences only) ---

  stimulusOn(ts) {
    this.phase = 'loom';
    this.phaseAt = ts;
    this.gapFrom = this.gap;
  }

  /** The player braked: show where both cars end up. finalGap <= 0 is a collision. */
  responded(ts, finalGap) {
    this._stop(ts, finalGap, STOP_MS);
  }

  /** No response by the timeout: the gap has just reached zero. */
  crashed(ts) {
    this._stop(ts, 0, 120);
  }

  falseStart(ts) {
    this.phase = 'needless_brake';
    this.phaseAt = ts;
    this.gapFrom = this.gap;
    this.lightsHoldUntil = 0;
  }

  _stop(ts, finalGap, stopMs) {
    this.phase = 'stop';
    this.phaseAt = ts;
    this.gapFrom = this.gap;
    this.gapFinal = Math.max(0, finalGap);
    this.collide = finalGap <= 0;
    this.stopMs = stopMs;
    this.lightsHoldUntil = ts + HOLD_END_MS;
  }

  update(now, dt) {
    const t = now - this.phaseAt;
    const g0 = this.gap0;
    let gap = g0;
    let speed = this.cruise;
    let pitch = 0;
    let shake = 0;

    if (this.phase === 'loom') {
      // Lead car brakes, we don't yet: gap = g0 - a·t²/2. Truthful, and small by design —
      // the brake lights, not the looming, are the stimulus.
      const s = t / 1000;
      gap = Math.max(0, this.gapFrom - 0.5 * this.decel * s * s);
    } else if (this.phase === 'stop') {
      const { gapFrom, gapFinal, stopMs } = this;
      if (t < stopMs) {
        const u = easeOut(t / stopMs);
        gap = gapFrom + (gapFinal - gapFrom) * u;
        speed = this.cruise * (1 - u);
        pitch = Math.min(1, t / 120);
      } else if (t < HOLD_END_MS) {
        gap = gapFinal;
        speed = 0;
        pitch = 1 - (t - stopMs) / (HOLD_END_MS - stopMs);
      } else if (t < RESTORE_END_MS) {
        const w = smooth((t - HOLD_END_MS) / (RESTORE_END_MS - HOLD_END_MS));
        gap = gapFinal + (g0 - gapFinal) * w;
        speed = this.cruise * w;
      } else {
        this.phase = 'cruise';
      }
      if (this.collide && t >= stopMs) shake = Math.max(0, 1 - (t - stopMs) / 350);
    } else if (this.phase === 'needless_brake') {
      // Braking for nothing: we dip, the lead car pulls away a little, then we catch up.
      if (t < 600) {
        const u = t / 600;
        const dip = Math.sin(Math.PI * u);
        gap = this.gapFrom + (g0 - this.gapFrom) * smooth(u) + 1.2 * dip;
        speed = this.cruise * (1 - 0.3 * dip);
        pitch = 0.6 * dip;
      } else {
        this.phase = 'cruise';
      }
    }

    this.gap = gap;
    this.speed = speed;
    this.pitch = pitch;
    this.shake = shake;
    this.dist += speed * dt;
  }

  /** Draw one frame. `lit` = the state machine says the stimulus is on. */
  draw(now, lit) {
    const { ctx } = this;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const lights = lit || now < this.lightsHoldUntil;

    const shakeX = this.shake * Math.sin(now * 0.09) * w * 0.012;
    const shakeY = this.shake * Math.cos(now * 0.13) * h * 0.014;
    const cx = w / 2 + shakeX;
    const hy = h * 0.44 + this.pitch * h * 0.012 + shakeY;
    const F = this.focal * w;
    const zCar = this.gap + HOOD_OFFSET;
    const px = (x, z) => cx + (x * F) / z;
    const py = (z) => hy + (CAM_H * F) / z;

    // Sky + far scenery (pre-rendered), then ground.
    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(this.backdrop, Math.round(shakeX * 0.3), Math.round(hy - this.backdrop.height));
    ctx.fillStyle = '#070b09';
    ctx.fillRect(0, hy, w, h - hy + 1);

    // Road surface: brighter close to the car (headlights), fading into the dark.
    const road = ctx.createLinearGradient(0, hy, 0, h);
    road.addColorStop(0, '#0c0e12');
    road.addColorStop(0.25, '#1a1d23');
    road.addColorStop(1, '#31353d');
    ctx.fillStyle = road;
    const shoulder = ROAD_HALF + 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, hy);
    ctx.lineTo(px(-shoulder, Z_NEAR), py(Z_NEAR));
    ctx.lineTo(px(shoulder, Z_NEAR), py(Z_NEAR));
    ctx.closePath();
    ctx.fill();

    const quad = (x0, x1, z0, z1) => {
      ctx.beginPath();
      ctx.moveTo(px(x0, z0), py(z0));
      ctx.lineTo(px(x1, z0), py(z0));
      ctx.lineTo(px(x1, z1), py(z1));
      ctx.lineTo(px(x0, z1), py(z1));
      ctx.closePath();
      ctx.fill();
    };

    // Solid edge lines.
    ctx.fillStyle = 'rgba(205, 212, 224, 0.5)';
    quad(-ROAD_HALF - 0.08, -ROAD_HALF + 0.08, Z_NEAR, 500);
    quad(ROAD_HALF - 0.08, ROAD_HALF + 0.08, Z_NEAR, 500);

    // Scrolling dashed lane markings (4 m dash, 8 m gap).
    const DASH_PERIOD = 12;
    const dashOffset = this.dist % DASH_PERIOD;
    ctx.fillStyle = '#d5dae3';
    for (let z0 = -dashOffset; z0 < 260; z0 += DASH_PERIOD) {
      const a = Math.max(z0, Z_NEAR);
      const b = z0 + 4;
      if (b <= a) continue;
      ctx.globalAlpha = 0.8 * Math.max(0, 1 - a / 260);
      quad(-LANE_W / 2 - 0.07, -LANE_W / 2 + 0.07, a, b);
      quad(LANE_W / 2 - 0.07, LANE_W / 2 + 0.07, a, b);
    }
    ctx.globalAlpha = 1;

    // Haze at the horizon.
    const haze = ctx.createLinearGradient(0, hy, 0, hy + h * 0.1);
    haze.addColorStop(0, 'rgba(9, 14, 24, 0.95)');
    haze.addColorStop(1, 'rgba(9, 14, 24, 0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, hy, w, h * 0.1);

    this._drawRoadside(ctx, px, py, F);
    Scene.drawLeadCar(ctx, cx, py(zCar) + Math.sin(now / 430) * 0.012 * (F / zCar), F / zCar, lights);
    this._drawHood(ctx, w, h);

    // Vignette (darker during a crash; never a bright flash).
    const v = ctx.createRadialGradient(w / 2, h * 0.5, h * 0.35, w / 2, h * 0.5, w * 0.72);
    v.addColorStop(0, 'rgba(0, 0, 0, 0)');
    v.addColorStop(1, `rgba(0, 0, 0, ${0.55 + 0.4 * this.shake})`);
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
  }

  // --- pieces ---

  _buildBackdrop(w, h) {
    // Everything above the horizon; drawn so that its bottom edge sits on the horizon line.
    const c = document.createElement('canvas');
    c.width = w + 40;
    c.height = Math.round(h * 0.6);
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, c.height);
    sky.addColorStop(0, '#03050b');
    sky.addColorStop(0.7, '#081020');
    sky.addColorStop(1, '#0f1b30');
    g.fillStyle = sky;
    g.fillRect(0, 0, c.width, c.height);

    const rand = seededRandom(7);
    for (let i = 0; i < 110; i++) {
      const x = rand() * c.width;
      const y = rand() * c.height * 0.8;
      const r = (0.4 + rand() * 0.9) * (w / 1280);
      g.fillStyle = `rgba(200, 215, 240, ${0.15 + rand() * 0.5})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }

    // Distant hills.
    g.fillStyle = '#060a12';
    g.beginPath();
    g.moveTo(0, c.height);
    let y = c.height * 0.93;
    for (let x = 0; x <= c.width; x += c.width / 48) {
      y += (rand() - 0.5) * c.height * 0.03;
      y = Math.min(c.height * 0.97, Math.max(c.height * 0.86, y));
      g.lineTo(x, y);
    }
    g.lineTo(c.width, c.height);
    g.closePath();
    g.fill();
    return c;
  }

  _drawRoadside(ctx, px, py, F) {
    // Reflector posts on both sides.
    const POST_PERIOD = 24;
    const postX = ROAD_HALF + 1.6;
    for (let z = 240 - (this.dist % POST_PERIOD); z > 3; z -= POST_PERIOD) {
      const s = F / z;
      const alpha = Math.max(0, 1 - z / 240);
      const y = py(z);
      for (const side of [-1, 1]) {
        const x = px(side * postX, z);
        ctx.globalAlpha = alpha * 0.9;
        ctx.fillStyle = '#4a515c';
        ctx.fillRect(x - 0.06 * s, y - 1.0 * s, 0.12 * s, 1.0 * s);
        ctx.fillStyle = '#cfd8e6';
        ctx.fillRect(x - 0.06 * s, y - 0.95 * s, 0.12 * s, 0.2 * s);
      }
    }

    // Street lights, alternating sides. Steady, pale light.
    const LAMP_PERIOD = 96;
    const lampX = ROAD_HALF + 3;
    for (const [side, phase] of [[-1, 0], [1, LAMP_PERIOD / 2]]) {
      for (let z = 384 - ((this.dist + phase) % LAMP_PERIOD); z > 4; z -= LAMP_PERIOD) {
        const s = F / z;
        // Fade out on approach so a lamp never sweeps past as a large bright blob.
        const alpha = Math.max(0, 1 - z / 384) * Math.min(1, Math.max(0, (z - 14) / 30));
        const x = px(side * lampX, z);
        const y = py(z);
        const top = y - 9 * s;
        const headX = x - side * 2.6 * s;
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#3a404a';
        ctx.lineWidth = Math.max(1, 0.16 * s);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, top);
        ctx.lineTo(headX, top);
        ctx.stroke();
        const r = Math.min(Math.max(2, 1.5 * s), this.canvas.width * 0.022);
        const glow = ctx.createRadialGradient(headX, top, 0, headX, top, r);
        glow.addColorStop(0, 'rgba(236, 240, 232, 0.9)');
        glow.addColorStop(0.25, 'rgba(210, 222, 235, 0.3)');
        glow.addColorStop(1, 'rgba(210, 222, 235, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(headX - r, top - r, r * 2, r * 2);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Rear view of the lead car. Drawn in metres: origin on the road under the car's centre. */
  static drawLeadCar(ctx, cx, groundY, s, lights) {
    ctx.save();
    ctx.translate(cx, groundY);
    ctx.scale(s, s);

    // Shadow.
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.ellipse(0, 0.02, 1.05, 0.14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Wheels.
    ctx.fillStyle = '#07080a';
    ctx.fillRect(-0.89, -0.34, 0.27, 0.34);
    ctx.fillRect(0.62, -0.34, 0.27, 0.34);

    // Cabin + rear window.
    ctx.fillStyle = '#262d39';
    ctx.beginPath();
    ctx.moveTo(-0.8, -0.92);
    ctx.lineTo(-0.63, -1.42);
    ctx.quadraticCurveTo(0, -1.5, 0.63, -1.42);
    ctx.lineTo(0.8, -0.92);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0a0e15';
    ctx.beginPath();
    ctx.moveTo(-0.68, -0.97);
    ctx.lineTo(-0.56, -1.36);
    ctx.quadraticCurveTo(0, -1.42, 0.56, -1.36);
    ctx.lineTo(0.68, -0.97);
    ctx.closePath();
    ctx.fill();

    // Body.
    const body = ctx.createLinearGradient(0, -0.98, 0, -0.18);
    body.addColorStop(0, '#465163');
    body.addColorStop(0.5, '#343d4c');
    body.addColorStop(1, '#1d232d');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(-0.9, -0.98, 1.8, 0.8, 0.12);
    ctx.fill();
    // Bumper, plate.
    ctx.fillStyle = '#161a21';
    ctx.beginPath();
    ctx.roundRect(-0.9, -0.4, 1.8, 0.24, 0.08);
    ctx.fill();
    ctx.fillStyle = '#aab1bc';
    ctx.fillRect(-0.26, -0.62, 0.52, 0.14);

    // Tail lights + centre high-mounted brake light. Switching is instant: one frame.
    const lampY = -0.88;
    const lampH = 0.2;
    if (lights) {
      ctx.fillStyle = '#ff2a1c';
      ctx.fillRect(-0.87, lampY, 0.42, lampH);
      ctx.fillRect(0.45, lampY, 0.42, lampH);
      ctx.fillRect(-0.24, -1.37, 0.48, 0.055);
      ctx.fillStyle = '#ffb4a0';
      ctx.fillRect(-0.82, lampY + 0.06, 0.32, 0.08);
      ctx.fillRect(0.5, lampY + 0.06, 0.32, 0.08);

      ctx.globalCompositeOperation = 'lighter';
      const glowAt = (x, y, r, a) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(255, 45, 30, ${a})`);
        g.addColorStop(1, 'rgba(255, 45, 30, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      };
      glowAt(-0.66, lampY + lampH / 2, 0.8, 0.6);
      glowAt(0.66, lampY + lampH / 2, 0.8, 0.6);
      glowAt(0, -1.34, 0.4, 0.45);
      // Reflection on the road behind the car.
      ctx.save();
      ctx.translate(0, 0.22);
      ctx.scale(1, 0.22);
      glowAt(0, 0, 1.7, 0.3);
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
    } else {
      ctx.fillStyle = '#5a1015';
      ctx.fillRect(-0.87, lampY, 0.42, lampH);
      ctx.fillRect(0.45, lampY, 0.42, lampH);
      ctx.fillStyle = '#1c0d10';
      ctx.fillRect(-0.24, -1.37, 0.48, 0.055);
    }
    ctx.restore();
  }

  _drawHood(ctx, w, h) {
    const top = h * 0.93;
    const hood = ctx.createLinearGradient(0, h * 0.86, 0, h);
    hood.addColorStop(0, '#1b212b');
    hood.addColorStop(1, '#090b0f');
    ctx.fillStyle = hood;
    ctx.beginPath();
    ctx.moveTo(-2, h + 2);
    ctx.lineTo(-2, top);
    ctx.bezierCurveTo(w * 0.25, h * 0.855, w * 0.75, h * 0.855, w + 2, top);
    ctx.lineTo(w + 2, h + 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(150, 165, 190, 0.22)';
    ctx.lineWidth = Math.max(1, h * 0.003);
    ctx.beginPath();
    ctx.moveTo(-2, top);
    ctx.bezierCurveTo(w * 0.25, h * 0.855, w * 0.75, h * 0.855, w + 2, top);
    ctx.stroke();
  }
}

/**
 * Instruction picture: the lead car with brake lights off (left) and on (right), drawn with
 * the same code as the game so the player sees exactly the stimulus they will respond to.
 */
export function drawInstructionDemo(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(200, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(70, Math.round(canvas.clientHeight * dpr));
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const road = ctx.createLinearGradient(0, 0, 0, h);
  road.addColorStop(0, '#080b11');
  road.addColorStop(0.55, '#14171d');
  road.addColorStop(1, '#262a31');
  ctx.fillStyle = road;
  ctx.fillRect(0, 0, w, h);

  const s = (w * 0.27) / CAR_W; // px per metre
  const ground = h * 0.9;
  Scene.drawLeadCar(ctx, w * 0.25, ground, s, false);
  Scene.drawLeadCar(ctx, w * 0.75, ground, s, true);

  // Arrow from "off" to "on".
  const y = h * 0.52;
  const len = w * 0.045;
  ctx.strokeStyle = '#9aa2ae';
  ctx.lineWidth = Math.max(2, w * 0.004);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(w / 2 - len, y);
  ctx.lineTo(w / 2 + len, y);
  ctx.moveTo(w / 2 + len * 0.35, y - len * 0.6);
  ctx.lineTo(w / 2 + len, y);
  ctx.lineTo(w / 2 + len * 0.35, y + len * 0.6);
  ctx.stroke();
}

/** Peripheral DOM HUD. Text nodes are only touched when their content changes. */
export class Hud {
  constructor(root) {
    this.root = root;
    this.els = {
      time: root.querySelector('#hud-time'),
      trials: root.querySelector('#hud-trials'),
      rt: root.querySelector('#hud-rt'),
      gap: root.querySelector('#hud-gap'),
      streak: root.querySelector('#hud-streak'),
      score: root.querySelector('#hud-score'),
    };
    this.feedback = document.querySelector('#feedback');
    this.fbLabel = this.feedback.querySelector('.fb-label');
    this.fbDetail = this.feedback.querySelector('.fb-detail');
    this.debugEl = document.querySelector('#debug');
    this.practiceEl = document.querySelector('#hud-practice');
    this.cache = {};
    this.feedbackUntil = 0;
  }

  show(visible) {
    this.root.hidden = !visible;
    if (!visible) this.clearFeedback();
  }

  set(key, text) {
    if (this.cache[key] === text) return;
    this.cache[key] = text;
    this.els[key].textContent = text;
  }

  /** Persistent "PRACTICE n/3" label; pass null to hide it. */
  setPractice(text) {
    if (this.cache.practice === text) return;
    this.cache.practice = text;
    this.practiceEl.hidden = text === null;
    if (text !== null) this.practiceEl.textContent = text;
  }

  setTimeRemaining(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    this.set('time', `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
  }

  /** Outcome label plus an optional detail line, shown centre-low for a short time. */
  flash(label, detail, now, durationMs = 900) {
    this.fbLabel.textContent = label;
    this.fbDetail.textContent = detail;
    this.feedback.classList.add('visible');
    this.feedbackUntil = now + durationMs;
  }

  clearFeedback() {
    this.feedback.classList.remove('visible');
    this.feedbackUntil = 0;
  }

  /** Call every frame to expire the feedback text. */
  tick(now) {
    if (this.feedbackUntil && now >= this.feedbackUntil) this.clearFeedback();
  }

  debug(text) {
    this.debugEl.hidden = false;
    this.debugEl.textContent = text;
  }
}
