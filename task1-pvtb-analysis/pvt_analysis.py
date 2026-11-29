#!/usr/bin/env python3
"""
HCI Assignment 3 - Task 1.2: PVT-B data analysis
Reads a PsyToolkit PVT-B raw data file (pvtb / pvtb_touch) and computes
basic trial statistics plus the 7 standard PVT metrics from the lecture.

Usage:
    python pvt_analysis.py pvtb.data.2026-xxxx.txt [--out summary]

PsyToolkit output columns (one line per trial):
    1 trial count
    2 outcome (1 = correct, 2 = too early [before stimulus],
               3 = too late, 0 = too early [1-100 ms after onset])
    3 random delay (ms)
    4 total time so far (ms)
    5 RT from start of trial
    6 RT from counter onset (ms; 0 if responded too early)
    7 running average RT
    8 total trials so far
    9 cumulative lapses
   10 cumulative commissions (false starts)
"""
import argparse
import sys

import numpy as np
import pandas as pd

FALSE_START_MS = 100   # RT < 100 ms counts as false start / anticipation
LAPSE_MS = 500         # RT >= 500 ms counts as lapse (assignment definition)

COLS = ["trial", "outcome", "delay", "total_time", "rt_from_start",
        "rt", "avg_rt", "n_trials", "cum_lapses", "cum_commissions"]


def load(path: str) -> pd.DataFrame:
    df = pd.read_csv(path, sep=r"\s+", header=None, names=COLS, engine="python")
    return df.dropna(how="all")


def classify(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df["false_start"] = df["outcome"].isin([0, 2]) | ((df["rt"] > 0) & (df["rt"] < FALSE_START_MS))
    df["responded"] = ~df["false_start"]                     # stimulus shown and responded to
    df["lapse"] = df["responded"] & (df["rt"] >= LAPSE_MS)
    df["clean"] = df["responded"] & ~df["lapse"]             # neither false start nor lapse
    return df


def mean_extreme_10pct(recip: np.ndarray, fastest: bool) -> float:
    """Mean 1/RT of the fastest (or slowest) 10% of trials.
    1/RT sorted descending = fastest first. Uses 10% of n rounded half-up, at least 1 trial."""
    k = max(1, int(np.floor(0.10 * len(recip) + 0.5)))
    s = np.sort(recip)[::-1] if fastest else np.sort(recip)
    return float(s[:k].mean())


def compute(df: pd.DataFrame) -> tuple[dict, dict]:
    resp = df[df["responded"]]
    rt_s = resp["rt"].to_numpy() / 1000.0
    recip = 1.0 / rt_s
    recip_clean = 1.0 / (df.loc[df["clean"], "rt"].to_numpy() / 1000.0)

    n_total = len(df)
    n_fs = int(df["false_start"].sum())
    n_lapse = int(df["lapse"].sum())
    n_resp = len(resp)

    stats = {
        "Total trials": n_total,
        "Valid trials (excl. false starts & lapses)": int(df["clean"].sum()),
        "Error trials (false starts + lapses)": n_fs + n_lapse,
        "  - False starts / anticipations (RT < 100 ms or before stimulus)": n_fs,
        "  - Lapses (RT >= 500 ms)": n_lapse,
        "Responded trials used for RT metrics (excl. false starts)": n_resp,
    }

    p10, p90 = np.percentile(recip, [10, 90])
    metrics = {
        "1. Mean 1/RT (1/s)": recip.mean(),
        "2. Mean 1/RT excl. lapses (1/s)": recip_clean.mean(),
        "3. 10-90th percentile range of 1/RT (1/s)": p90 - p10,
        "4. False start rate (%)": 100.0 * n_fs / n_resp,
        "5. Lapses (count)": n_lapse,
        "5. Lapses (% of responded trials)": 100.0 * n_lapse / n_resp,
        "6. Fastest 10% mean 1/RT (1/s)": mean_extreme_10pct(recip, fastest=True),
        "7. Slowest 10% mean 1/RT (1/s)": mean_extreme_10pct(recip, fastest=False),
        "(ref) Mean RT (ms)": resp["rt"].mean(),
        "(ref) Median RT (ms)": resp["rt"].median(),
    }
    return stats, metrics


def to_table(d: dict, value_name: str) -> pd.DataFrame:
    rows = []
    for k, v in d.items():
        if isinstance(v, (int, np.integer)):
            rows.append((k, f"{v}"))
        else:
            rows.append((k, f"{v:.3f}"))
    return pd.DataFrame(rows, columns=["Metric", value_name])


def main() -> None:
    ap = argparse.ArgumentParser(description="PVT-B analysis (HCI Assignment 3)")
    ap.add_argument("datafile")
    ap.add_argument("--out", default="pvt_summary", help="output file prefix")
    args = ap.parse_args()

    df = classify(load(args.datafile))
    stats, metrics = compute(df)

    t_stats = to_table(stats, "Count")
    t_metrics = to_table(metrics, "Value")

    print("=== Basic Trial Statistics ===")
    print(t_stats.to_string(index=False))
    print("\n=== PVT Performance Summary ===")
    print(t_metrics.to_string(index=False))

    with open(f"{args.out}.md", "w", encoding="utf-8") as f:
        f.write("## Basic Trial Statistics\n\n" + t_stats.to_markdown(index=False))
        f.write("\n\n## PVT Performance Summary\n\n" + t_metrics.to_markdown(index=False) + "\n")
    pd.concat([t_stats.rename(columns={"Count": "Value"}), t_metrics]).to_csv(
        f"{args.out}.csv", index=False)
    df.to_csv(f"{args.out}_trials.csv", index=False)
    print(f"\nSaved: {args.out}.md, {args.out}.csv, {args.out}_trials.csv", file=sys.stderr)


if __name__ == "__main__":
    main()
