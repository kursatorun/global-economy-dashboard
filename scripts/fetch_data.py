"""Download original World Bank API responses without altering their contents."""

from __future__ import annotations

import json
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
START_YEAR = 2000
END_YEAR = 2024
COUNTRIES = ("TUR", "POL", "DEU", "FRA", "ESP", "GBR", "USA", "CHN", "JPN", "IND")
INDICATORS = {
    "NY.GDP.MKTP.KD.ZG": "gdp_growth",
    "NY.GDP.PCAP.KD": "gdp_per_capita",
    "FP.CPI.TOTL.ZG": "inflation",
    "SL.UEM.TOTL.ZS": "unemployment",
}


def fetch_indicator(indicator: str, label: str) -> Path:
    country_path = quote(";".join(COUNTRIES), safe=";")
    url = (
        f"https://api.worldbank.org/v2/country/{country_path}/indicator/{indicator}"
        f"?date={START_YEAR}:{END_YEAR}&format=json&per_page=20000"
    )
    request = Request(url, headers={"User-Agent": "GlobalEconomyDashboard/1.0"})
    last_error: Exception | None = None

    for attempt in range(3):
        try:
            with urlopen(request, timeout=60) as response:
                body = response.read()
            payload = json.loads(body)
            if (
                not isinstance(payload, list)
                or len(payload) < 2
                or not isinstance(payload[0], dict)
                or not isinstance(payload[1], list)
            ):
                raise ValueError(f"Unexpected World Bank response for {indicator}: {payload!r}")
            metadata = payload[0]
            if metadata.get("pages", 0) > 1:
                raise ValueError(f"Response was paginated for {indicator}; refusing a partial raw file")
            RAW_DIR.mkdir(parents=True, exist_ok=True)
            path = RAW_DIR / f"world_bank_{label}.json"
            path.write_bytes(body)
            print(f"Saved {path.relative_to(ROOT)} ({len(payload[1])} observations)")
            return path
        except (HTTPError, URLError, TimeoutError, json.JSONDecodeError, ValueError) as error:
            last_error = error
            if attempt < 2:
                time.sleep(2**attempt)

    raise RuntimeError(f"Could not download {indicator} after 3 attempts: {last_error}") from last_error


def main() -> None:
    for indicator, label in INDICATORS.items():
        fetch_indicator(indicator, label)


if __name__ == "__main__":
    main()
