"""Clean World Bank observations and produce auditable analysis outputs."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any
from urllib.parse import quote

import pandas as pd


ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
OUTPUT_DIR = ROOT / "data" / "processed"
START_YEAR = 2000
END_YEAR = 2024
INDICATORS = {
    "gdp_growth": {
        "code": "NY.GDP.MKTP.KD.ZG",
        "label": "GDP growth (annual %)",
        "unit": "%",
        "raw_file": "world_bank_gdp_growth.json",
    },
    "gdp_per_capita": {
        "code": "NY.GDP.PCAP.KD",
        "label": "GDP per capita (constant 2015 US$)",
        "unit": "constant 2015 US$",
        "raw_file": "world_bank_gdp_per_capita.json",
    },
    "inflation": {
        "code": "FP.CPI.TOTL.ZG",
        "label": "Inflation, consumer prices (annual %)",
        "unit": "%",
        "raw_file": "world_bank_inflation.json",
    },
    "unemployment": {
        "code": "SL.UEM.TOTL.ZS",
        "label": "Unemployment, total (% of total labor force, modeled ILO estimate)",
        "unit": "%",
        "raw_file": "world_bank_unemployment.json",
    },
}
COUNTRY_CODES = ("TUR", "POL", "DEU", "FRA", "ESP", "GBR", "USA", "CHN", "JPN", "IND")


def read_observations(path: Path, column: str) -> pd.DataFrame:
    """Extract country/year/value from one unmodified World Bank API response."""
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, list) or len(payload) < 2 or not isinstance(payload[1], list):
        raise ValueError(f"Invalid World Bank JSON structure in {path}")
    records: list[dict[str, Any]] = []
    for item in payload[1]:
        if not item:
            continue
        country = item.get("countryiso3code")
        date = item.get("date")
        if not country or not date:
            continue
        records.append(
            {
                "country_code": country,
                "country": (item.get("country") or {}).get("value"),
                "year": int(date),
                column: item.get("value"),
            }
        )
    frame = pd.DataFrame.from_records(records)
    if frame.empty:
        return pd.DataFrame(columns=["country_code", "country", "year", column])
    frame[column] = pd.to_numeric(frame[column], errors="raise")
    return frame.drop_duplicates(["country_code", "year"], keep="last")


def build_dataset(raw_dir: Path = RAW_DIR) -> pd.DataFrame:
    """Join all indicators, keep nulls, and explicitly complete the requested year grid."""
    merged: pd.DataFrame | None = None
    for column, details in INDICATORS.items():
        frame = read_observations(raw_dir / details["raw_file"], column)
        if merged is None:
            merged = frame
        else:
            merged = merged.merge(
                frame[["country_code", "year", column]],
                on=["country_code", "year"],
                how="outer",
                validate="one_to_one",
            )
    if merged is None or merged.empty:
        raise ValueError("No observations were found in the raw World Bank files")

    available_countries = merged[["country_code", "country"]].drop_duplicates("country_code")
    expected = pd.MultiIndex.from_product(
        [COUNTRY_CODES, range(START_YEAR, END_YEAR + 1)],
        names=["country_code", "year"],
    ).to_frame(index=False)
    dataset = expected.merge(available_countries, on="country_code", how="left")
    dataset = dataset.merge(merged, on=["country_code", "year"], how="left", suffixes=("", "_source"))
    dataset["country"] = dataset["country"].fillna(dataset.pop("country_source"))
    if dataset["country"].isna().any():
        missing = sorted(dataset.loc[dataset["country"].isna(), "country_code"].unique())
        raise ValueError(f"Country names are missing from the raw files: {missing}")
    ordered = ["country_code", "country", "year", *INDICATORS]
    return dataset[ordered].sort_values(["country", "year"]).reset_index(drop=True)


def calculate_analysis(dataset: pd.DataFrame) -> dict[str, Any]:
    """Calculate rankings, period averages, and pairwise-complete Pearson correlations."""
    latest: dict[str, dict[str, Any]] = {}
    for indicator in INDICATORS:
        latest[indicator] = {}
        for country_code, group in dataset.groupby("country_code", sort=True):
            valid = group.loc[group[indicator].notna(), ["year", "country", indicator]]
            if not valid.empty:
                row = valid.sort_values("year").iloc[-1]
                latest[indicator][country_code] = {
                    "country": row["country"],
                    "year": int(row["year"]),
                    "value": float(row[indicator]),
                }

    period_means: dict[str, dict[str, Any]] = {}
    periods = {"2000-2009": (2000, 2009), "2015-2024": (2015, 2024)}
    pooled_period_means: dict[str, dict[str, Any]] = {}
    for indicator in INDICATORS:
        period_means[indicator] = {}
        pooled_period_means[indicator] = {}
        for label, (start, end) in periods.items():
            values = dataset.loc[dataset["year"].between(start, end), indicator].dropna()
            pooled_period_means[indicator][label] = {
                "mean": float(values.mean()) if not values.empty else None,
                "observations": int(values.size),
            }
        for country_code, group in dataset.groupby("country_code", sort=True):
            period_means[indicator][country_code] = {}
            for label, (start, end) in periods.items():
                values = group.loc[group["year"].between(start, end), indicator].dropna()
                period_means[indicator][country_code][label] = {
                    "mean": float(values.mean()) if not values.empty else None,
                    "observations": int(values.size),
                }

    correlations: dict[str, dict[str, Any]] = {}
    for first in INDICATORS:
        correlations[first] = {}
        for second in INDICATORS:
            paired = dataset[[first, second]].dropna()
            value = paired.iloc[:, 0].corr(paired.iloc[:, 1]) if len(paired) >= 2 else None
            correlations[first][second] = {
                "pearson_r": float(value) if pd.notna(value) else None,
                "n": int(len(paired)),
            }

    return {
        "latest": latest,
        "pooled_period_means": pooled_period_means,
        "period_means": period_means,
        "pearson_correlations": correlations,
        "correlation_population": "Pooled country-year observations, pairwise complete",
        "caveat": (
            "Pearson correlation describes linear association in the pooled observations; "
            "it does not establish causation and may reflect between-country differences."
        ),
    }


def build_metadata(raw_dir: Path = RAW_DIR) -> dict[str, Any]:
    country_path = quote(";".join(COUNTRY_CODES), safe=";")
    snapshots = {}
    for column, details in INDICATORS.items():
        path = raw_dir / details["raw_file"]
        body = path.read_bytes()
        payload = json.loads(body.decode("utf-8"))
        observations = payload[1]
        snapshots[column] = {
            "file": f"data/raw/{details['raw_file']}",
            "api_url": (
                f"https://api.worldbank.org/v2/country/{country_path}/indicator/{details['code']}"
                f"?date={START_YEAR}:{END_YEAR}&format=json&per_page=20000"
            ),
            "sha256": hashlib.sha256(body).hexdigest(),
            "byte_length": len(body),
            "observations": len(observations),
            "missing_values": sum(item.get("value") is None for item in observations),
            "source_last_updated": payload[0].get("lastupdated"),
        }
    return {
        "source": "World Bank, World Development Indicators (WDI), API v2",
        "source_url": "https://api.worldbank.org/v2/",
        "api_endpoint_template": (
            "https://api.worldbank.org/v2/country/{countries}/indicator/{indicator}"
            "?date=2000:2024&format=json&per_page=20000"
        ),
        "retrieved_by": "scripts/fetch_data.py",
        "years": {"start": START_YEAR, "end": END_YEAR},
        "countries": list(COUNTRY_CODES),
        "raw_snapshots": snapshots,
        "snapshot_missing_values": sum(item["missing_values"] for item in snapshots.values()),
        "license": (
            "World Bank data is generally available under the Creative Commons "
            "Attribution 4.0 International license (CC BY 4.0); individual indicator "
            "metadata and third-party data may carry additional terms. See the World "
            "Bank data terms before redistribution."
        ),
        "license_url": "https://datacatalog.worldbank.org/public-licenses",
        "indicators": INDICATORS,
        "transformations": [
            "Extract country ISO3 code, country label, year and numeric value from each JSON response.",
            "For duplicate country/year records within an indicator response, retain the last API occurrence.",
            "Outer-join indicator observations on ISO3 country code and year.",
            "Complete the requested 10-country by 25-year grid (250 country-year rows).",
            "Preserve missing indicator values as null/NaN; do not impute or interpolate.",
            "Keep GDP per capita in constant 2015 US dollars; do not rescale.",
            "Sort processed rows by country label and year; exports retain source numeric precision.",
            "Calculate period means from available observations only and report each sample count.",
            "Calculate Pearson r from pairwise-complete pooled country-year observations and report n.",
        ],
        "missing_values": (
            "World Bank null values remain missing in processed output and are omitted only "
            "from calculations that explicitly report their available observation count."
        ),
        "limitations": [
            "The latest year may have incomplete reporting; the dashboard labels each metric's actual latest observation.",
            "World Bank estimates and revisions can change; rerunning the fetch may produce updated source data.",
            "Modeled ILO unemployment is not directly interchangeable with national survey estimates.",
            "Inflation and GDP growth are annual percentage changes; they are not price or output levels.",
            "Pooled correlations can be influenced by country-level differences and missingness; correlation is not causation.",
            "These four indicators do not capture all dimensions of economic welfare or distribution.",
        ],
    }


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    dataset = build_dataset()
    dataset.to_csv(OUTPUT_DIR / "economic_data.csv", index=False, float_format="%.17g")
    records = dataset.to_dict(orient="records")
    for record in records:
        record["year"] = int(record["year"])
        for column in INDICATORS:
            value = record[column]
            record[column] = None if pd.isna(value) else float(value)
    (OUTPUT_DIR / "economic_data.json").write_text(
        json.dumps(records, ensure_ascii=False, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    (OUTPUT_DIR / "analysis.json").write_text(
        json.dumps(calculate_analysis(dataset), indent=2, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    (OUTPUT_DIR / "metadata.json").write_text(
        json.dumps(build_metadata(), indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(dataset)} country-year rows to {OUTPUT_DIR.relative_to(ROOT)}")
    print("Non-null observations:")
    print(dataset[list(INDICATORS)].count().to_string())


if __name__ == "__main__":
    main()
