# HCI Assignment 3 — Psychomotor Vigilance Test

This repository holds both parts of the assignment. **Task 1** establishes a baseline: one
participant's 3-minute Brief Psychomotor Vigilance Test (PVT-B) run on PsyToolkit, analysed with a
Python script into the 7 standard PVT metrics. **Task 2** is a PVT-based game, *Brake Lights*,
that keeps the PVT a simple reaction-time task (one stimulus, one response, random 1–3 s waits,
3 minutes) but dresses it as night-time highway driving and reports the same 7 metrics.

Demo video: <link>

## Task 1 — PVT-B baseline analysis

[`task1-pvtb-analysis/`](task1-pvtb-analysis/README.md) contains the raw PsyToolkit data file, the
analysis script and its results (trial statistics and the 7 metrics).

```bash
cd task1-pvtb-analysis
pip install -r requirements.txt
python pvt_analysis.py data/pvtb.data.2026-112030014.txt --out results/pvt_summary
python -m unittest discover -s tests -v     # regression test
```

Details: [`task1-pvtb-analysis/README.md`](task1-pvtb-analysis/README.md)

## Task 2 — Brake Lights, a highway-driving PVT

Follow the car ahead; when its brake lights come on, press Space to brake — your reaction time is
shown as how much road was left when you stopped.

```bash
cd task2-brake-lights
python -m http.server
# open http://localhost:8000 in Chrome or Edge
```

![Brake Lights: the lead car's brake lights come on and the player must brake](task2-brake-lights/docs/screenshots/04-brake-onset.png)

How to play, data export format, configuration and tests:
[`task2-brake-lights/README.md`](task2-brake-lights/README.md) ·
specification: [`task2-brake-lights/SPEC.md`](task2-brake-lights/SPEC.md)

## Same metric definitions in both tasks

Both tasks classify trials and compute the 7 metrics identically:

- false start = response before the stimulus or RT < 100 ms; lapse = RT ≥ 500 ms; valid = neither
- RT metrics use all responded trials (false starts excluded, lapses included), with 1/RT in 1/s
- percentiles by linear interpolation; fastest/slowest 10% use `k = max(1, floor(0.1·n + 0.5))`

This is tested, not just stated: `task2-brake-lights/tests/crosscheck.test.mjs` feeds the Task 1
raw data file through the game's `metrics.js` and requires every number to equal the Python
script's output in `task1-pvtb-analysis/results/pvt_summary.csv` (total 67, valid 64, false
starts 1, lapses 2, mean 1/RT 2.714, excl. lapses 2.756, 10–90 range 0.743, false start rate
1.515 %, fastest 10 % 3.270, slowest 10 % 1.990).

## Run all tests

```bash
cd task2-brake-lights && for t in tests/*.test.mjs; do node "$t"; done
cd ../task1-pvtb-analysis && python -m unittest discover -s tests -v
```

## Repository layout

```
README.md               this file
make_zip.sh             builds the submission zip from the last commit
task1-pvtb-analysis/    Task 1: raw PVT-B data, pvt_analysis.py, results, test
task2-brake-lights/     Task 2: the game (HTML/CSS/JS, no dependencies), tests, SPEC.md
```

`./make_zip.sh` writes `HCI_<LastName>_<FirstName>_Assignment3_Code.zip` using `git archive`,
so the zip contains exactly the committed files. Photos and recordings of the participant and
demo videos are git-ignored and must never be committed.
