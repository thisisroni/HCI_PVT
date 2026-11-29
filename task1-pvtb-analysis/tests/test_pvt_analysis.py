"""Regression test for the Task 1 analysis. Run from task1-pvtb-analysis/:

    python -m unittest discover -s tests -v

Checks the raw PVT-B data file against the numbers reported for Task 1, and that the files in
results/ are what pvt_analysis.py produces for that data (Task 2's JS tests compare against
results/pvt_summary.csv, so it must be current).
"""
import csv
import glob
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

import pvt_analysis as pa  # noqa: E402


def data_file() -> str:
    matches = sorted(glob.glob(os.path.join(ROOT, "data", "pvtb*.data.*.txt")))
    if len(matches) != 1:
        raise AssertionError(f"expected exactly one raw data file in data/, found {matches}")
    return matches[0]


class Task1Numbers(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.df = pa.classify(pa.load(data_file()))
        cls.stats, cls.metrics = pa.compute(cls.df)

    def test_basic_trial_statistics(self):
        values = list(self.stats.values())
        # total, valid, errors, false starts, lapses, responded
        self.assertEqual(values, [67, 64, 3, 1, 2, 66])

    def test_seven_metrics(self):
        expected = {
            "1. Mean 1/RT (1/s)": 2.714,
            "2. Mean 1/RT excl. lapses (1/s)": 2.756,
            "3. 10-90th percentile range of 1/RT (1/s)": 0.743,
            "4. False start rate (%)": 1.515,
            "5. Lapses (count)": 2,
            "5. Lapses (% of responded trials)": 3.030,
            "6. Fastest 10% mean 1/RT (1/s)": 3.270,
            "7. Slowest 10% mean 1/RT (1/s)": 1.990,
            "(ref) Mean RT (ms)": 379.864,
            "(ref) Median RT (ms)": 363.0,
        }
        self.assertEqual(list(self.metrics.keys()), list(expected.keys()))
        for key, want in expected.items():
            self.assertAlmostEqual(float(self.metrics[key]), want, delta=0.0005, msg=key)

    def test_results_file_matches_the_script_output(self):
        table = {}
        for name, d in (("Count", self.stats), ("Value", self.metrics)):
            for _, row in pa.to_table(d, name).iterrows():
                table[row["Metric"]] = row[name]
        with open(os.path.join(ROOT, "results", "pvt_summary.csv"), newline="", encoding="utf-8") as f:
            on_disk = {row["Metric"]: row["Value"] for row in csv.DictReader(f)}
        self.assertEqual(on_disk, table)


if __name__ == "__main__":
    unittest.main()
