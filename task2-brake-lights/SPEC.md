# SPEC — "Brake Lights": A Highway-Driving PVT (HCI Assignment 3, Task 2)

> Revision 4 — includes change request #1 (reaction time made visible through stopping distance:
> §4, §7, §8), #2 (illustrated instructions and practice trials: §3, §3.1) and #3 part A (fixed
> feedback phase before every ISI: §4, §4.2, §5, §8).

## 1. Goal

Build a browser game that is a scientifically valid **Psychomotor Vigilance Test (PVT)** dressed as
first-person night-time highway driving. The player follows a lead car; at random moments the lead
car's **brake lights turn on**, and the player must press **Space** to brake as fast as possible.
After a **3-minute** session the game shows the 7 standard PVT metrics.

The game must stay a **simple reaction-time task**: exactly one stimulus type (lead car brake lights),
exactly one response (Space). Do NOT add steering, lane changes, cut-in vehicles, or any second
response key.

UI language: **English**.

## 2. Hard requirements (from the assignment) → where they are met

| Requirement | Section |
|---|---|
| Random inter-stimulus interval (1–3 s), unpredictable onset | §4, §5 |
| RT logged in ms from stimulus onset to input; false starts logged | §5, §6 |
| Novel HCI / game mechanics beyond a plain counter | §3, §4, §7 |
| ≥ 3 minutes of play, then summary with the 7 PVT metrics | §4, §8 |

## 3. Experience flow

1. **Instruction screen** (illustrated)
   - The lead car drawn twice side by side — brake lights OFF (left) and ON (right) — with a SPACE
     key icon below, using the same render code as the game.
   - Three short rules only: "Brake lights on → press SPACE" · "Don't press early" ·
     "Slower reaction = shorter stopping distance".
   - Keys: SPACE = start practice, S = skip practice (small, secondary). These presses must not
     count as trial responses.
2. **Practice** (§3.1): 3 practice trials.
3. **Ready screen**: "Ready? The real drive lasts 3 minutes. Press SPACE to start."
4. **Countdown** 3-2-1 (not part of the session time, no trials).
5. **Driving session** (default 180 s of session time, see §4); starts at session time 0.
6. **Summary screen** (§8) with Restart and Export buttons.

### 3.1 Practice phase

- 3 practice trials with the same ISI, FEEDBACK phase, timing, feedback and physics as the real
  session. A press
  during the wait is a false start as usual and does not use up a practice trial.
- A persistent "PRACTICE n/3" label is shown in the HUD.
- Practice trials are NOT counted in session time, metrics, summary, or CSV/JSON exports. They are
  kept only in a separate in-memory array, tagged `phase = "practice"`.
- S skips the practice, either from the instruction screen or at any point during the practice
  (the HUD shows a small "S to skip" hint under the label); it goes straight to the countdown.
- `?practice=0` skips the phase (development use).

## 4. Trial state machine

```
        ┌────────────────────────────────────────────────────────────────────────┐
        v                                                                        │
  ISI_WAIT (random 1000–3000 ms) ──timer──> STIMULUS ──Space──> RESPONDED ──┐    │
     │  Space pressed during wait               │ no Space by TIMEOUT       │    │
     v                                          v                           v    │
  FALSE_START ─────────────────────────────> TIMEOUT ──────────────> FEEDBACK ───┘
  (log, "Too early!")                        (log, crash)      (FEEDBACK_MS = 1000, fixed;
                                                                Space is ignored)
```

- **FEEDBACK**: a fixed `FEEDBACK_MS = 1000` ms phase between every trial resolution (valid
  response, lapse, crash/timeout, false start alike) and the next ISI. All outcome animation and
  the feedback text complete within it, so when ISI_WAIT begins the scene is in the identical calm
  baseline state every time. Without it, a short ISI overlapped the previous trial's animation and
  feedback, and RT depended on the drawn ISI.
  - **Space during FEEDBACK is ignored**: not a false start, not logged as a trial. Such presses
    are only counted in the debug overlay (`ignored_presses`).
  - The first trial of a session or of the practice starts with ISI_WAIT directly after the
    countdown (no FEEDBACK).
- **ISI**: uniform random integer in `[ISI_MIN, ISI_MAX] = [1000, 3000]` ms, drawn fresh for every
  wait (including after a false start). The ISI starts **when FEEDBACK ends**, not when the trial
  resolves. Space during ISI_WAIT remains a false start.
- **Stimulus**: lead car's brake lights switch from dim tail-light red to bright brake red (plus the
  centre high-mounted brake light). Switch is **instant** (no fade-in), so onset is a single frame.
- **Timeout**: at `TIMEOUT = 3000` ms with no response → crash, trial logged as a lapse with
  `rt_ms = 3000` and `timed_out = true`.
- **Session end**: after `SESSION_MS = 180000` of session time, schedule no new stimuli; if a
  stimulus is active, let that trial resolve, then go to the summary (a trailing FEEDBACK phase
  finishes first). FEEDBACK time is session time.
- Expected: about 50–60 trials per 3-minute session.

### 4.1 Stopping-distance model

Reaction time is made visible as a stopping distance. The model is cosmetic: it turns a measured RT
into metres and never affects timing, classification or the PVT metrics.

- Both cars cruise at `v = 100 km/h` (27.78 m/s) with a baseline bumper-to-bumper gap `g0 = 16.7 m`,
  and brake with the same deceleration `a`.
- `a = 2·g0 / TIMEOUT²` (3.70 m/s² with `TIMEOUT = 3 s`), so with no response the gap reaches 0
  exactly at `TIMEOUT`.
- **Before the response**: `gap(t) = g0 − ½·a·t²`, rendered truthfully. This is small by design
  (under 0.5 m in the first 500 ms): there must be **no fast looming before the response**, or it
  would become a second stimulus and break comparability with PVT-B.
- **Final stopped gap** = `g0 − v·RT`. RT 300 ms → 8.37 m, 500 ms → 2.81 m, 600 ms → 0.03 m;
  from about 600 ms the final gap is ≤ 0 → collision.
- `v` and `g0` live in a config object; `a` is derived from `TIMEOUT`.

### 4.2 Outcome animation (after a trial resolves)

Runs during the FEEDBACK phase, as a pure function of time since resolution. It must finish
within `FEEDBACK_MS` (1000 ms) and must never block or delay the state machine timers.

| Time since response | What happens |
|---|---|
| 0–500 ms | Gap animates from its current value to the final stopped gap (ease-out); road scroll slows to a stop; slight forward camera pitch (nose dive). |
| 500–700 ms | Hold. If the final gap ≤ 0: bump / crash effect. |
| 700–1000 ms | Lead car brake lights off; gap eases back to `g0`; speed back to cruise. |

- Timeout: the gap is already 0, so the crash effect starts immediately; lights off at 700 ms and
  baseline by 1000 ms as above.
- False start: a short needless-brake dip (no brake lights), back to baseline within 600 ms.
- The scene must be fully back to baseline when FEEDBACK ends, i.e. at the start of every ISI.

## 5. Timing and RT measurement (validity-critical)

- Use one clock everywhere: `performance.now()` (same timebase as `KeyboardEvent.timeStamp`).
- **Onset time** = timestamp taken in the `requestAnimationFrame` callback of the **first frame that
  draws the brake lights on**, immediately after drawing. Store it as `onset_ts`.
- **Response time** = `event.timeStamp` of the `keydown` for Space.
- `rt_ms = round(response_ts - onset_ts)`.
- Ignore `event.repeat` (holding Space must not generate responses). Call `preventDefault()` on Space
  so the page doesn't scroll.
- A Space press **during ISI_WAIT** → false start (`type = "false_start_wait"`, `rt_ms = null`).
- A response with `0 < rt_ms < 100` → false start / anticipation (`type = "false_start_anticipation"`).
- Schedule stimulus onset from the state machine timer, not from frame counts, so frame drops don't
  shift ISI. Log the actual measured ISI (`isi_actual_ms` = onset_ts − ISI_WAIT start, i.e. from the
  end of FEEDBACK) as well as the drawn ISI.
- Pause/blur: if the tab loses visibility mid-session, pause the session clock and the current trial
  (discard an active trial — log it as `type = "aborted"`, excluded from metrics) and show a
  "Paused — press SPACE to continue" overlay.

## 6. Data model

Per-trial record (kept in memory, exportable):

| field | type | notes |
|---|---|---|
| `trial` | int | 1-based, every record including false starts |
| `type` | string | `valid`, `lapse`, `false_start_wait`, `false_start_anticipation`, `aborted` |
| `isi_ms` | int | drawn ISI |
| `isi_actual_ms` | int\|null | measured onset − ISI start (null for false_start_wait) |
| `rt_ms` | int\|null | null for false_start_wait |
| `timed_out` | bool | |
| `session_time_ms` | int | session time at trial resolution |

Classification (must match Task 1 analysis exactly):
- **false start**: `false_start_wait` or `false_start_anticipation`
- **lapse**: responded (not a false start) and `rt_ms >= 500` (includes timeouts)
- **valid**: responded and `100 <= rt_ms < 500`

The stopping gap is derived from `rt_ms` (§4.1) and is not stored in the record.

## 7. Visuals, audio, game feel

**Rendering**: HTML5 Canvas 2D, pseudo-3D first-person view (no external libraries, no build step).
- Night highway: dark sky, road as a perspective trapezoid, scrolling dashed lane markings and
  roadside reflector posts/street lights to convey speed. Player's car hood at the bottom edge.
- Lead car: rear view, **always horizontally centred in the player's lane**. At the baseline gap
  `g0` it is **≈ 25–30% of canvas width**.
- **Perspective**: apparent size is proportional to `1 / (gap + camera-to-hood offset)`, so every
  change in gap is physically consistent. The gap follows §4.1 / §4.2.
- **Stimulus salience rule**: the brake lights must be the ONLY red/bright-flashing element on
  screen. No red UI elements, no oncoming-traffic lights, no flashing scenery.
- Keep the scene low-clutter: no other vehicles in the player's lane; optional sparse, non-flashing
  traffic far away in other lanes is allowed only if it never resembles the stimulus.

**HUD** (small, peripheral, neutral colours — white/grey):
- Time remaining (mm:ss), trial count, **last reaction time, last stopping gap**, current
  "safe-braking streak".
- Feedback text shown briefly after each trial, centre-low, neutral colours, **no red**. Two lines:
  - a label chosen by the final stopped gap: `> 5 m` "Safe stop" · `0–5 m` "Close call!" ·
    `≤ 0` "CRASH!" · timeout "CRASH! (no reaction)" · false start "Too early!"
  - for responded trials, the detail line
    `<RT> ms · <v·RT> m before braking · stopped <final gap> m behind`
    (when the final gap is ≤ 0 the last part reads "no room left to stop").
- Optional: a "Safety score" that rewards fast valid responses and penalises lapses and false
  starts. Score is cosmetic; it must not change timing or classification.

**Audio** (Web Audio API, toggle on title screen, default ON):
- Continuous low engine hum (non-informative, constant).
- **No sound at stimulus onset** — the stimulus is purely visual so RT is comparable to PVT-B.
- Sounds only as feedback *after* a trial resolves: short tire screech on response, crash sound on
  a collision (timeout, or a response too late to stop), buzzer on false start.

**Canvas size**: responsive, fills the window, keeps 16:9; target 60 fps.

## 8. Summary screen

Show, in clear tables:

**Basic trial statistics**: total trials, valid trials, error trials, of which false starts and lapses.

**7 PVT metrics** (definitions in §9) — these stay exactly as defined:
1. Mean 1/RT (1/s)
2. Mean 1/RT excluding lapses (1/s)
3. 10–90th percentile range of 1/RT (1/s)
4. False start rate (%)
5. Lapses (count and %)
6. Fastest 10% mean 1/RT (1/s)
7. Slowest 10% mean 1/RT (1/s)

Plus reference values: mean RT (ms), median RT (ms).

Each metric gets a one-line plain-English interpretation (e.g., "Higher = faster on-task responses").

**Game stats** — extra, clearly separated from the 7 PVT metrics and labelled as game-only:
- **Mean stopping gap (m)**: mean final stopped gap over responded trials (lapses and timeouts
  included); a crash counts as 0 m.
- **Crashes (count)**: responded trials whose final gap is ≤ 0, plus timeouts.

**RT timeline chart**: RT (ms) per trial over session time, **y-axis fixed at 0–1000 ms**, a dashed
line at 500 ms (lapse threshold), false starts as markers on the x-axis. Points above 1000 ms
(including timeouts) are drawn as markers on the top edge, with their value in the hover tooltip.
Draw with Canvas, no libraries.

**Buttons**: "Download trials (CSV)", "Download summary (JSON)", "Play again".

**JSON export extras** (not shown in the 7-metric table): `config.feedback_ms`, and a diagnostic
block with mean RT, median RT, n and lapse count per drawn-ISI bin
`[1000,1500) [1500,2000) [2000,2500) [2500,3000]` over responded trials.

## 9. Metric definitions (exact)

Let `R` = list of `rt_ms` for all responded trials (exclude false starts and aborted; **include
lapses/timeouts**). Let `r_i = 1000 / rt_i` (1/s). Let `n = |R|`.

1. **Mean 1/RT** = mean(r) over R
2. **Mean 1/RT excl. lapses** = mean(r) over trials in R with `rt < 500`
3. **10–90 range** = P90(r) − P10(r), percentile with **linear interpolation** (same as NumPy's
   default / R type 7): `pos = (n−1)·p`, interpolate between sorted values at floor/ceil of `pos`
4. **False start rate (%)** = 100 × (#false starts) / n
5. **Lapses** = count of trials in R with `rt >= 500`; also as % of n
6. **Fastest 10%** = mean of the `k` largest r, `k = max(1, floor(0.1·n + 0.5))`
7. **Slowest 10%** = mean of the `k` smallest r, same `k`

Edge cases: if `n = 0`, show "—" for RT-based metrics; never divide by zero.

## 10. Configuration

URL query parameters (for development only; defaults are the assignment values):
`?duration=180` (s) · `?isiMin=1000` · `?isiMax=3000` · `?timeout=3000` · `?practice=0` · `?debug=1`

`debug=1` shows an overlay with FPS, current state, drawn ISI, scene gap/speed, and last raw
timestamps. The instruction screen must show a small notice if any parameter differs from the defaults
(including `practice=0`).

Physics constants (`v`, `g0`) are a config object in code, not URL parameters.

## 11. Tech stack and files

Plain HTML + CSS + vanilla JavaScript (ES modules). No frameworks, no CDN, works offline.

```
task2-brake-lights/
  SPEC.md
  index.html
  css/style.css
  js/main.js        # screens, input handling, loop
  js/trial.js       # state machine + timing (no rendering code)
  js/metrics.js     # pure functions: classify + 7 metrics + ISI-bin diagnostic (no DOM)
  js/physics.js     # pure functions: stopping-distance model + game stats (no DOM)
  js/session.js     # keeps practice and session records apart (no DOM)
  js/render.js      # canvas scene, instruction picture, HUD
  js/summary.js     # summary tables, chart, exports
  js/audio.js       # Web Audio sounds
  tests/metrics.test.mjs
  tests/physics.test.mjs
  tests/trial.test.mjs
  tests/practice.test.mjs
  tests/crosscheck.test.mjs   # Task 1 raw data: JS metrics == Python results
  docs/screenshots/ # images used in the README
  README.md         # overview, how to play (with screenshots), data format, tests
```

Run: `python -m http.server` in the folder and open `http://localhost:8000` (ES modules need a
server). Must work in current Chrome and Edge.

## 12. Acceptance tests

**A. Metrics unit test** (`node tests/metrics.test.mjs`, no dependencies) using the Task 1 PsyToolkit
data as a fixture. Trials in order (`F` = false start before stimulus):

```
1027, 446, 567, 353, 410, 439, 421, 355, 436, 327, 319, 386, 362, 372, 351, 323, 335, 343, 348,
361, 360, 351, 369, F, 355, 364, 479, 356, 371, 389, 346, 373, 410, 387, 327, 368, 397, 317, 360,
390, 364, 344, 327, 327, 419, 402, 390, 391, 333, 282, 436, 370, 356, 417, 387, 397, 327, 362, 294,
369, 375, 392, 303, 353, 307, 358, 339
```

Expected (±0.001): total 67, valid 64, false starts 1, lapses 2, n = 66;
Mean 1/RT 2.714 · excl. lapses 2.756 · 10–90 range 0.743 · false start rate 1.515% ·
lapses 2 (3.030%) · fastest 10% 3.270 · slowest 10% 1.990 · mean RT 379.864 ms · median RT 363 ms.

Also test: empty input, all false starts, single trial, an RT of exactly 100 (valid) and exactly
500 (lapse), and 99 (false start).

**A2. Physics unit test** (`node tests/physics.test.mjs`): final gap = `g0 − v·RT` —
RT 300 → 8.37 m, 500 → 2.81 m, 600 → 0.03 m; the gap before a response reaches 0 exactly at the
timeout.

**A3. Practice unit test** (`node tests/practice.test.mjs`): practice ends after 3 stimulus trials;
practice trials never appear in the metrics, the CSV or the JSON summary; the real session starts
at session time 0 with trial 1.

**A4. Feedback-phase unit tests** (`node tests/trial.test.mjs`, fake clock): next onset ≥ resolution
time + `FEEDBACK_MS` + drawn ISI; Space during FEEDBACK creates no trial and no false start; Space
during ISI_WAIT still creates `false_start_wait`, then FEEDBACK, then a fresh ISI.

**A5. Cross-language check** (`node tests/crosscheck.test.mjs`): the Task 1 raw data file gives
identical numbers in JS (`metrics.js`) and Python (`../task1-pvtb-analysis/pvt_analysis.py`).

**B. Timing checks** (manual, with `?debug=1`):
- Drawn ISIs fall within [1000, 3000]; `isi_actual_ms − isi_ms` is typically < 20 ms.
- Holding Space produces one response only.
- Pressing Space during the wait produces a false start and a fresh ISI.
- 1000 ms after any resolution (= every ISI start) the scene reads `cruise`, gap 16.70 m, 100 km/h.
- Pressing Space during the feedback phase only increases `ignored_presses`.

**C. Session checks**: a full default run lasts ≥ 180 s of play and ends on the summary screen;
exported CSV row count equals the total trials shown.

## 13. Out of scope

Steering, lane changes, cut-in vehicles, multiple stimulus types, touch input, user accounts,
server-side storage, mobile layout.
