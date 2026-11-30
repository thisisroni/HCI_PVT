# Task 1 — PVT-B Baseline Analysis

Analysis of one participant's 3-minute Brief Psychomotor Vigilance Test (PVT-B), run on
PsyToolkit (touch version, `pvtb_touch`; same output format as `pvtb`).

## Run

```bash
pip install -r requirements.txt
python pvt_analysis.py data/pvtb.data.2026-112030014.txt --out results/pvt_summary
```

Regression test (checks the numbers below and that `results/` is current):

```bash
python -m unittest discover -s tests -v
```

Outputs:
- `results/pvt_summary.md` — summary tables (paste into the report)
- `results/pvt_summary.csv` — same values as CSV
- `results/pvt_summary_trials.csv` — every trial with its classification

## Definitions

- **False start / anticipation**: response before the stimulus (PsyToolkit outcome 2), or RT < 100 ms (outcome 0)
- **Lapse**: RT ≥ 500 ms
- **Valid trial**: neither a false start nor a lapse
- RT-based metrics use all responded trials (false starts excluded, lapses included), with
  1/RT in 1/s. Fastest/slowest 10% use k = max(1, floor(0.1·n + 0.5)) trials; percentiles use
  linear interpolation.

The 7 metrics: mean 1/RT · mean 1/RT excluding lapses · 10–90th percentile range of 1/RT ·
false start rate (%) · lapses · fastest 10% mean 1/RT · slowest 10% mean 1/RT
(plus mean and median RT in ms for reference).

These definitions are identical to the in-game summary of Task 2 (`task2-brake-lights/js/metrics.js`).
This is verified by `task2-brake-lights/tests/crosscheck.test.mjs`, which runs this folder's raw data
file through the JavaScript implementation and requires every value to equal
`results/pvt_summary.csv`.

## Result for this data file

Total 67 trials · valid 64 · false starts 1 · lapses 2 · mean 1/RT 2.714 · excluding lapses 2.756 ·
10–90th percentile range 0.743 · false start rate 1.515 % · fastest 10 % 3.270 · slowest 10 % 1.990
(1/s) · mean RT 379.864 ms · median RT 363 ms.
