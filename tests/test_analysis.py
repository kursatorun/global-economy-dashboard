import json
import tempfile
import unittest
from pathlib import Path

import pandas as pd

from scripts.analyze_data import (
    COUNTRY_CODES,
    INDICATORS,
    build_dataset,
    calculate_analysis,
    read_observations,
)


class AnalysisTests(unittest.TestCase):
    def test_null_values_are_preserved_and_country_year_grid_is_complete(self):
        with tempfile.TemporaryDirectory() as temporary:
            directory = Path(temporary)
            for label, details in INDICATORS.items():
                observations = [
                    {
                        "countryiso3code": code,
                        "country": {"value": "Turkey" if code == "TUR" else code},
                        "date": "2000",
                        "value": 2.5 if code == "TUR" and label != "inflation" else None,
                    }
                    for code in COUNTRY_CODES
                ]
                payload = [{"pages": 1}, observations]
                (directory / details["raw_file"]).write_text(json.dumps(payload), encoding="utf-8")
            dataset = build_dataset(directory)
            self.assertEqual(len(dataset), 250)
            self.assertTrue(pd.isna(dataset.loc[dataset.country_code == "TUR", "inflation"]).all())
            self.assertEqual(dataset.loc[dataset.country_code == "TUR", "gdp_growth"].iloc[0], 2.5)

    def test_observation_parser_keeps_nulls(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "raw.json"
            path.write_text(
                json.dumps([{"pages": 1}, [{
                    "countryiso3code": "TUR",
                    "country": {"value": "Turkey"},
                    "date": "2024",
                    "value": None,
                }]]),
                encoding="utf-8",
            )
            frame = read_observations(path, "inflation")
            self.assertTrue(pd.isna(frame.loc[0, "inflation"]))

    def test_pairwise_correlation_reports_sample_count_and_no_causality_claim(self):
        frame = pd.DataFrame(
            {
                "country_code": ["TUR", "TUR", "TUR", "TUR"],
                "country": ["Turkey"] * 4,
                "year": [2000, 2001, 2002, 2003],
                "gdp_growth": [1.0, 2.0, 3.0, 4.0],
                "gdp_per_capita": [100.0, 200.0, 300.0, 400.0],
                "inflation": [None, 4.0, 6.0, 8.0],
                "unemployment": [3.0, 2.0, 1.0, 0.0],
            }
        )
        result = calculate_analysis(frame)
        pair = result["pearson_correlations"]["gdp_growth"]["inflation"]
        self.assertAlmostEqual(pair["pearson_r"], 1.0)
        self.assertEqual(pair["n"], 3)
        early = result["pooled_period_means"]["gdp_growth"]["2000-2009"]
        self.assertAlmostEqual(early["mean"], 2.5)
        self.assertEqual(early["observations"], 4)
        self.assertIn("does not establish causation", result["caveat"])


if __name__ == "__main__":
    unittest.main()
