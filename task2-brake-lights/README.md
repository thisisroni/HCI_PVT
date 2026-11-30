# Brake Lights — a highway-driving PVT

## Overview

The **Psychomotor Vigilance Test (PVT)** measures sustained attention: a stimulus appears at
unpredictable moments and you respond as fast as you can, over and over, for several minutes.
Slow responses (lapses) and premature ones (false starts) are the signs of fatigue it looks for.
*Brake Lights* is a PVT dressed as first-person night-time highway driving (HCI Assignment 3,
Task 2): you follow a car, its **brake lights** come on after a random 1–3 s wait, and you press
**Space** to brake. It stays a simple reaction-time task — one stimulus, one response — but your
reaction time is turned into something you can see: how much road was left when you stopped.
After 3 minutes it reports the 7 standard PVT metrics.

## Quick start

ES modules need a web server, so from this folder:

```
python -m http.server
```

Then open <http://localhost:8000>. Built for current **Chrome** and **Edge** on a desktop with a
keyboard. No build step, no dependencies, works offline.

## How to play

**1. Instructions.** The picture shows the stimulus exactly as it appears in the game: the car
ahead with brake lights off, then on. Press `Space` to start the practice, or `S` to skip it
(`S` also skips the rest of the practice at any point during it).
The sound toggle is here too (default ON).

![Instruction screen: the lead car with brake lights off and on, a SPACE key, and three rules](docs/screenshots/01-instructions.png)

**2. Practice.** Three practice trials with the same timing, feedback and physics as the real
drive, marked by a `PRACTICE n/3` label. They are not on the session clock and never reach the
metrics, the summary or the exports. Afterwards: "Ready? The real drive lasts 3 minutes. Press
SPACE to start", then a 3-2-1 countdown.

![Practice trial: PRACTICE 2/3 label at the top, brake lights on, "Safe stop" feedback](docs/screenshots/02-practice.png)

**3. Driving.** Follow the car. Nothing happens for a random 1000–3000 ms. Don't press: braking
for nothing is a false start ("Too early!").

![Driving: night highway, lead car ahead with brake lights off, HUD along the top](docs/screenshots/03-driving.png)

**4. Brake lights.** They switch on in a single frame, with no sound. Press `Space` as fast as
you can. If you don't respond within 3 s you hit the car: "CRASH! (no reaction)".

![Stimulus onset: the lead car's brake lights and centre brake light are on](docs/screenshots/04-brake-onset.png)

**5. Feedback.** Both cars travel at 100 km/h, 16.7 m apart, and brake equally hard — so you end
up `speed × reaction time` closer to the car ahead. The game animates that and tells you:

| Final gap (`16.7 m − 27.78 m/s × RT`) | Feedback |
|---|---|
| more than 5 m | "Safe stop" |
| 0–5 m | "Close call!" |
| 0 or less (RT of about 600 ms or more) | "CRASH!" |

![Feedback: "Safe stop · 405 ms · 11.3 m before braking · stopped 5.4 m behind"](docs/screenshots/05-feedback.png)

Every trial — response, crash, or false start — is followed by a fixed **1000 ms feedback phase**
in which the animation and the text play out. Only when it ends does the next random 1000–3000 ms
wait begin, always from the same calm scene, so a short wait never overlaps the previous trial's
feedback. Pressing `Space` during the feedback phase is simply ignored (it is not a false start).
Expect about 50–60 trials in a 3-minute drive.

The stopping distance, streak and safety score are game feel only; they never affect how reaction
time is measured or classified.

**6. Summary.** After 3 minutes of session time the drive ends on the summary screen.

![Summary: trial statistics, reference values, driving stats and the 7 PVT metrics](docs/screenshots/06-summary.png)

![Reaction-time timeline: one point per trial over session time, with the 500 ms lapse threshold](docs/screenshots/07-summary-chart.png)

If the tab is hidden or the window loses focus, the game pauses: the session clock stops and an
active trial is discarded as `aborted`. Press `Space` to continue.

## What the summary shows

Each trial is classified from its reaction time (RT, measured from the first frame with the
lights on to the `Space` keydown):

| Type | Rule |
|---|---|
| False start | pressed during the wait, or RT < 100 ms |
| Valid | 100 ≤ RT < 500 ms |
| Lapse | RT ≥ 500 ms, including timeouts (logged as RT = 3000 ms) |

**Basic trial statistics:** total, valid, error trials (false starts + lapses).

**The 7 PVT metrics.** `R` = RTs of all responded trials (valid + lapses; false starts and
aborted trials excluded), speed `r = 1000 / RT` in 1/s, `n = |R|`.

| # | Metric | Definition |
|---|---|---|
| 1 | Mean 1/RT | mean of `r` over all of `R` |
| 2 | Mean 1/RT excluding lapses | mean of `r` over trials with RT < 500 ms |
| 3 | 10–90th percentile range of 1/RT | `P90(r) − P10(r)`, linear interpolation (NumPy default / R type 7) |
| 4 | False start rate | `100 × false starts / n` |
| 5 | Lapses | number of trials with RT ≥ 500 ms, and as % of `n` |
| 6 | Fastest 10% mean 1/RT | mean of the `k` largest `r`, `k = max(1, floor(0.1·n + 0.5))` |
| 7 | Slowest 10% mean 1/RT | mean of the `k` smallest `r`, same `k` |

**Reference values:** mean RT and median RT (ms).

**Driving stats (game only, not PVT metrics):**

| Stat | Definition |
|---|---|
| Mean stopping gap (m) | mean of `16.7 − 27.78 × RT[s]` over responded trials; a crash counts as 0 m |
| Crashes | responded trials whose final gap is ≤ 0, plus timeouts |

**RT timeline:** RT per trial over session time, y-axis fixed at 0–1000 ms, dashed line at the
500 ms lapse threshold. Slower responses (including timeouts) are arrows on the top edge, false
starts are triangles on the x-axis; hover a point for its values. A full trial table is folded
below the chart.

## Data export format

Both exports contain the real session only — never practice trials.

**Download trials (CSV)** — one row per trial, in order:

| Column | Meaning |
|---|---|
| `trial` | 1-based index; every record counts, including false starts |
| `type` | `valid`, `lapse`, `false_start_wait`, `false_start_anticipation`, `aborted` |
| `isi_ms` | the ISI that was drawn (1000–3000); it starts when the feedback phase ends |
| `isi_actual_ms` | measured onset − start of the wait; empty for `false_start_wait` |
| `rt_ms` | reaction time; empty for `false_start_wait` and `aborted`; 3000 for a timeout |
| `timed_out` | `true` if there was no response before the timeout |
| `session_time_ms` | session time when the trial resolved |

**Download summary (JSON)**:

| Field | Contents |
|---|---|
| `task`, `finished_at` | task name, ISO timestamp |
| `config` | `duration_s`, `isi_min_ms`, `isi_max_ms`, `timeout_ms`, `feedback_ms`, `default_settings` |
| `session_time_ms` | session time at the end of the run |
| `trials` | `total`, `valid`, `errors`, `false_starts`, `lapses`, `aborted`, `responded_n` |
| `game_stats` | `speed_kmh`, `speed_m_per_s`, `baseline_gap_m`, `mean_stopping_gap_m`, `crashes`, `note` |
| `metrics` | `mean_speed_per_s`, `mean_speed_excl_lapses_per_s`, `speed_range_10_90_per_s`, `false_start_rate_pct`, `lapses`, `lapse_pct`, `fastest_10pct_mean_speed_per_s`, `slowest_10pct_mean_speed_per_s`, `mean_rt_ms`, `median_rt_ms` |

| `diagnostics.rt_by_isi_bin` | for each drawn-ISI bin `[1000,1500)`, `[1500,2000)`, `[2000,2500)`, `[2500,3000]`: `n`, `mean_rt_ms`, `median_rt_ms`, `lapses` over responded trials |

The diagnostics block is a validity check, not one of the 7 metrics: reaction time should not
depend on how long the wait was. Values that are undefined (no responded trials, an empty bin)
are `null`.

## Configuration

URL parameters, for development only. The defaults are the assignment values; any change is
flagged on the instruction and summary screens.

| Parameter | Default | Meaning |
|---|---|---|
| `duration` | `180` | session length, s |
| `isiMin` / `isiMax` | `1000` / `3000` | inter-stimulus interval range, ms |
| `timeout` | `3000` | response deadline, ms |
| `practice` | `1` | `practice=0` skips the practice phase |
| `debug` | off | `debug=1` shows FPS, state, drawn/actual ISI, `ignored_presses`, scene gap/speed and raw timestamps |

Example: `http://localhost:8000/?duration=20&practice=0&debug=1`

Speed and baseline gap for the stopping-distance model are constants in `js/physics.js`.

## Tests

No dependencies, just Node:

```
node tests/metrics.test.mjs    # the 7 metrics, checked against the Task 1 PsyToolkit data
node tests/trial.test.mjs      # state machine, feedback phase and timing, on a fake clock
node tests/physics.test.mjs    # stopping-distance model (final gap = g0 − v·RT)
node tests/practice.test.mjs   # practice trials never reach metrics or exports
node tests/crosscheck.test.mjs # Task 1 raw data: JS metrics == Python results, value by value
```

## Project structure

```
index.html            page skeleton: stage, HUD, instruction / ready / pause overlays, summary
css/style.css         layout and neutral-colour UI
js/main.js            screens, input handling, frame loop
js/trial.js           trial state machine + timing (no rendering code)
js/metrics.js         pure functions: classification + the 7 metrics (no DOM)
js/physics.js         pure functions: stopping-distance model + game stats (no DOM)
js/session.js         keeps practice and session records apart (no DOM)
js/render.js          canvas scene, instruction picture, HUD
js/summary.js         summary tables, timeline chart, CSV / JSON export
js/audio.js           Web Audio engine hum and feedback sounds
tests/                dependency-free Node tests
SPEC.md               full specification
docs/screenshots/     images used in this README
```

The full specification is in [`SPEC.md`](SPEC.md). Task 1 (the PVT-B baseline analysis this game's
metrics are checked against) is in [`../task1-pvtb-analysis/`](../task1-pvtb-analysis/README.md).

### Timing notes

- One clock everywhere: `performance.now()`, the same timebase as `KeyboardEvent.timeStamp`.
- Onset time is taken right after the first frame with the brake lights on has been drawn.
- After every trial there is a fixed 1000 ms feedback phase; the ISI starts at its exact end.
- The ISI is a deadline on that clock, checked once per frame — not a frame count — so dropped
  frames don't accumulate. Each record stores both the drawn and the measured ISI.
- Animations are pure functions of elapsed time and never delay the state machine.
- As with any browser task, measured RT includes display and keyboard latency (typically a few
  tens of ms combined), so compare absolute values across devices with care.
