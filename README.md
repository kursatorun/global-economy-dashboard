# World / In Focus — Global Economy Data Observatory

A responsive, interactive dashboard for a university data analysis and presentation project. It explores four World Bank indicators for Turkey, Poland, Germany, France, Spain, the United Kingdom, the United States, China, Japan and India over 2000–2024. The project keeps original API responses, makes cleaning and calculations reproducible with Pandas, and publishes as a static site with no backend.

## What is included

- **Discover:** live World Bank API downloader and unmodified raw JSON snapshots.
- **Analyze:** reproducible country/year alignment, explicit missing-value handling, period averages, rankings and pairwise Pearson correlations.
- **Present:** dark, responsive dashboard with country/year filters, time series, latest-value ranking, indicator scatter plot, correlation heatmap, processed-data table and CSV downloads.
- **Test:** focused tests for the country-year grid, missing observations and correlation sample counts.
- **Traceability:** each processed observation retains country code, country and year; the data dictionary maps every column to its World Bank indicator code, unit, source endpoint and original JSON file.

## Quick start

Requires Python 3.10+ and a network connection to the World Bank API.

```powershell
py -3 -m pip install -r requirements.txt
py -3 scripts/fetch_data.py
py -3 scripts/analyze_data.py
py -3 -m unittest discover -s tests -v
py -3 -m http.server 8000
```

Open <http://localhost:8000>. Serve the directory over HTTP (rather than opening `index.html` directly) so the browser can load the generated JSON files.

`fetch_data.py` saves each complete World Bank API response as received under `data/raw/`. It retries temporary network failures and stops with an explicit error if a response is invalid or paginated. `analyze_data.py` reads those snapshots and overwrites the derived files under `data/processed/`. Re-run both scripts to refresh the dataset and all derived calculations. The fetch and analysis steps are deliberately separate so the exact raw snapshot used for an analysis can be retained.

## Live demonstration guide

1. Start the local HTTP server using the command above, or open the deployed GitHub Pages or GitLab Pages site. Confirm the World Bank source badge, coverage, metric labels and observation counts are visible.
2. Change the **Indicator** to switch the time-series and ranking views. Hover a point or bar to inspect the country, value and observation year.
3. Use **Select all / Clear** or individual economy checkboxes. Compare the same indicator across a subset of countries.
4. Change the year start and end. The time series, latest-in-range ranking, scatter plot, correlation matrix, table and filtered CSV update together. The start and end controls prevent an inverted range.
5. Choose different **X** and **Y** measures in the scatter plot. Each mark is one country-year; gaps are not interpolated.
6. Read a heatmap cell’s tooltip for its Pearson r and pair count. The note beneath the heatmap reports GDP-growth/inflation association for the current filter. Correlation is descriptive and is **not** evidence of causation.
7. Scroll to the data table. A dash means the source value is missing, not zero. Download the current filtered rows as CSV or the complete processed JSON. The raw JSON snapshots and metadata are retained in the repository.
8. Use **Methodology** and the expandable notes to discuss indicator definitions, source licensing, missingness, transformations and limits in a presentation.

Suggested discussion prompts: How do average GDP growth rates differ between 2000–09 and 2015–24, and what does the later period’s inclusion of the COVID-19 shock mean for interpretation? How do inflation and growth move together in the selected pooled country-years, and why is that association not a causal result? Which economies have the latest available per-capita output observation, and are all countries being compared for the same year?

## Data dictionary and provenance

| Processed column | World Bank indicator | Definition and unit | Raw snapshot |
|---|---|---|---|
| `gdp_growth` | [`NY.GDP.MKTP.KD.ZG`](https://api.worldbank.org/v2/indicator/NY.GDP.MKTP.KD.ZG) | GDP growth (annual %), real GDP growth rate | `world_bank_gdp_growth.json` |
| `gdp_per_capita` | [`NY.GDP.PCAP.KD`](https://api.worldbank.org/v2/indicator/NY.GDP.PCAP.KD) | GDP per capita (constant 2015 US$) | `world_bank_gdp_per_capita.json` |
| `inflation` | [`FP.CPI.TOTL.ZG`](https://api.worldbank.org/v2/indicator/FP.CPI.TOTL.ZG) | Inflation, consumer prices (annual %) | `world_bank_inflation.json` |
| `unemployment` | [`SL.UEM.TOTL.ZS`](https://api.worldbank.org/v2/indicator/SL.UEM.TOTL.ZS) | Unemployment, total (% of total labor force, modeled ILO estimate) | `world_bank_unemployment.json` |
| `country_code` | World Bank country ISO3 code | Stable join key, e.g. `TUR`, `USA` | All four files |
| `country` | World Bank country label | Display label returned by the API | All four files |
| `year` | World Bank observation date | Integer calendar year, 2000–2024 inclusive | All four files |

**Source and terms:** World Bank [Indicators API v2](https://api.worldbank.org/v2/), [World Development Indicators](https://databank.worldbank.org/source/world-development-indicators). World Bank data is generally made available under [CC BY 4.0](https://datacatalog.worldbank.org/public-licenses). Attribution: *World Bank, World Development Indicators; accessed via the World Bank API.* Review indicator-level metadata and applicable data terms before reuse, especially for third-party series.

**Transformations:** The fetch script requests all ten ISO3 country codes and the 2000:2024 date range for each indicator with JSON output. It preserves those response bytes, not a rewritten export. The Pandas script extracts the source country code, name, date and numeric value; parses values as numbers (and errors on invalid numeric text); keeps the last API occurrence if an indicator response contains duplicate country/year records; outer-joins indicators on country code and year; and completes the requested 10 × 25 country-year grid (250 rows), sorted by country label then year. GDP per capita remains in constant 2015 US dollars. No conversions, imputations, interpolation, winsorization or normalization are applied. JSON `null` values remain missing in processed data and become blank CSV cells. The current downloaded snapshot has 0 nulls among 1,000 indicator observations; null handling is also covered by a synthetic regression test, not invented source records. `metadata.json` records each raw file’s exact API URL, size, SHA-256 digest, source update date, observation count and null count.

**Calculations:** Dashboard metric cards average each economy’s latest available value for that indicator (and report the actual year span and number of economies). The period comparison pools available country-year GDP-growth observations within each stated decade window. Country rankings use each selected economy’s latest nonmissing value inside the selected year range and display that value’s year. Pearson correlations use pairwise-complete country-year observations inside the selected country and year filters; each cell shows its pair count. The generated `analysis.json` records per-country latest values, per-country and pooled period means, observation counts and full-sample Pearson results. A pooled correlation can reflect both differences between countries and changes within countries; it does not identify a causal effect.

**Example findings from the checked-in snapshot** (World Bank source last updated 2026-11-11): pooled mean GDP growth was **3.38%** across 100 country-years in 2000–09 and **2.93%** across 100 country-years in 2015–24, a descriptive change of **−0.45 percentage points**. Pooled GDP-growth/inflation Pearson correlation was **r = 0.139** across 250 paired country-years. These summaries describe this sample; they do not explain why growth changed or imply that inflation caused growth. Refreshing the source updates these calculations.

**Limitations:** Latest values can come from different years; the dashboard labels those years rather than implying a common reference year. Coverage is not uniform across countries, indicators or time, and estimates are revised. The unemployment series is a modeled ILO estimate, not necessarily comparable to each country’s national survey. Annual percent growth and inflation are rates, not levels. Four indicators do not measure every aspect of economic welfare or distribution.

Generated artifacts:

- `data/raw/`: source JSON snapshots, preserved as downloaded.
- `data/processed/economic_data.csv`: tidy 250-row source-aligned table.
- `data/processed/economic_data.json`: same observations for the static dashboard.
- `data/processed/analysis.json`: actual full-sample derived results.
- `data/processed/metadata.json`: data dictionary, source, terms, missingness, transformations and limitations.

## GitHub Pages deployment

The workflow in `.github/workflows/pages.yml` publishes this repository’s root as a static GitHub Pages site after pushes to `main` and on manual dispatch. In repository **Settings → Pages**, set the source to **GitHub Actions**. The first deployment may take a few minutes; its Actions run provides the published URL. No server, API key or backend is needed at runtime: the site reads the committed processed JSON files. Plotly.js and web fonts are loaded from their public CDNs.

The Pages build does not download data, so it remains deterministic and deploys the reviewed snapshot. To refresh, run both Python scripts, review the raw and processed file changes, then commit and push them with the site changes. GitHub Pages has no API credentials and serves the committed snapshot only.

## GitLab Pages deployment

The root `.gitlab-ci.yml` adds a separate GitLab Pages deployment and does not change the GitHub Actions workflow. Push the project to GitLab and push `.gitlab-ci.yml` plus the site and data files to the project’s **default branch**. The `pages` job checks for every required entrypoint, stylesheet, script, raw JSON snapshot and processed data file; it then stages them under `public/` and publishes that directory as a static site. Review the pipeline’s `pages` job for its result and find the generated URL in **Deploy → Pages**.

The job copies `index.html`, `app.js`, `styles.css`, `README.md`, `LICENSE`, `.nojekyll` and the complete `data/` directory, including both `raw/` and `processed/`. The dashboard’s local styles, scripts, JSON requests and download links are relative paths, so they work under GitLab’s project Pages path as well as a root-domain site. Plotly.js and fonts continue to load from their existing public CDNs. No runtime backend, API token or data download is required; the deployment serves the committed snapshot. To publish refreshed data, regenerate and commit the raw and processed datasets, then push to the default branch.

## Project structure

```text
.
├── .github/workflows/pages.yml
├── .gitlab-ci.yml
├── app.js
├── data/
│   ├── raw/                  # Original World Bank API JSON
│   └── processed/            # CSV, dashboard JSON, analysis and metadata
├── index.html
├── scripts/
│   ├── analyze_data.py       # Pandas cleaning and calculations
│   └── fetch_data.py         # Reproducible API download
├── styles.css
└── tests/test_analysis.py
```

## Reproducibility and validation

The test suite checks that the 250-row grid is complete, source nulls remain missing, and Pearson r uses only complete pairs while reporting their sample size. Manual dashboard checks are described in the live demonstration guide above. To check a refresh, verify that all four raw JSON files parse and cover the requested country/year period, `economic_data.csv` has 250 rows, the counts in `analysis.json` match the available nonmissing pairs, and the dashboard filters update every chart and the CSV consistently. Data is intentionally not fabricated: if the API is unreachable, the downloader stops and the existing snapshot remains untouched.
