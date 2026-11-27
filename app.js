"use strict";

const INDICATORS = {
  gdp_growth: { label: "GDP growth", full: "GDP growth (annual %)", code: "NY.GDP.MKTP.KD.ZG", unit: "%", color: "#78e1be", decimals: 2 },
  gdp_per_capita: { label: "GDP per capita", full: "GDP per capita (constant 2015 US$)", code: "NY.GDP.PCAP.KD", unit: "constant 2015 US$", color: "#83b9ef", decimals: 0 },
  inflation: { label: "Inflation", full: "Inflation, consumer prices (annual %)", code: "FP.CPI.TOTL.ZG", unit: "%", color: "#e7a36f", decimals: 2 },
  unemployment: { label: "Unemployment", full: "Unemployment, total (% of total labor force, modeled ILO estimate)", code: "SL.UEM.TOTL.ZS", unit: "%", color: "#e18bab", decimals: 2 }
};
const COUNTRY_COLORS = ["#78e1be", "#83b9ef", "#e7a36f", "#e18bab", "#c5a1f0", "#e9d477", "#6ed1d7", "#f38e78", "#a9c876", "#b3a5a0"];
const YEARS = Array.from({ length: 25 }, (_, index) => 2000 + index);
const $ = (selector) => document.querySelector(selector);
const fmt = (value, digits = 2) => Number.isFinite(value)
  ? new Intl.NumberFormat("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(value)
  : "—";
const csvEscape = (value) => {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

let rows = [];
let countries = [];
let analysis = null;
let countryColors = new Map();
let plotConfig = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d"], toImageButtonOptions: { format: "png", filename: "world-in-focus-chart" } };
const baseLayout = {
  paper_bgcolor: "rgba(0,0,0,0)",
  plot_bgcolor: "rgba(0,0,0,0)",
  font: { family: "DM Sans, Segoe UI, sans-serif", color: "#91a0ad", size: 10 },
  margin: { l: 47, r: 18, t: 12, b: 42 },
  xaxis: { gridcolor: "rgba(157,178,192,.1)", zerolinecolor: "rgba(157,178,192,.17)", linecolor: "rgba(157,178,192,.18)", tickfont: { size: 9 }, automargin: true },
  yaxis: { gridcolor: "rgba(157,178,192,.1)", zerolinecolor: "rgba(157,178,192,.17)", linecolor: "rgba(157,178,192,.18)", tickfont: { size: 9 }, automargin: true },
  hoverlabel: { bgcolor: "#17232d", bordercolor: "#344854", font: { color: "#e8eef3", size: 11 } },
  showlegend: true,
  legend: { orientation: "h", y: 1.17, x: 0, font: { size: 9 }, bgcolor: "rgba(0,0,0,0)" }
};

function showLoadError(message) {
  document.querySelectorAll(".chart").forEach((chart) => {
    chart.innerHTML = `<p class="empty-state">${message}</p>`;
  });
  $("#data-table-body").innerHTML = `<tr><td colspan="6" class="empty-state">${message}</td></tr>`;
  $("#table-count").textContent = "Data unavailable";
  $("#filter-status").textContent = "Check that processed files exist in data/processed/ and that the site is served over HTTP.";
}

function selectedCountries() {
  return [...document.querySelectorAll("#country-options input:checked")].map((input) => input.value);
}

function selectedRange() {
  return { start: Number($("#year-start").value), end: Number($("#year-end").value) };
}

function selectedRows() {
  const chosen = new Set(selectedCountries());
  const { start, end } = selectedRange();
  return rows.filter((row) => chosen.has(row.country_code) && row.year >= start && row.year <= end);
}

function metricValue(key, value) {
  const indicator = INDICATORS[key];
  if (!Number.isFinite(value)) return "—";
  return key === "gdp_per_capita" ? fmt(value, indicator.decimals) : fmt(value, indicator.decimals);
}

function initializeControls() {
  const indicatorOptions = Object.entries(INDICATORS)
    .map(([key, item]) => `<option value="${key}">${item.full}</option>`).join("");
  $("#indicator-select").innerHTML = indicatorOptions;
  $("#scatter-x").innerHTML = indicatorOptions;
  $("#scatter-y").innerHTML = indicatorOptions;
  $("#indicator-select").value = "gdp_growth";
  $("#scatter-x").value = "gdp_growth";
  $("#scatter-y").value = "inflation";
  $("#year-start").innerHTML = YEARS.map((year) => `<option value="${year}">${year}</option>`).join("");
  $("#year-end").innerHTML = YEARS.map((year) => `<option value="${year}">${year}</option>`).join("");
  $("#year-start").value = String(YEARS[0]);
  $("#year-end").value = String(YEARS[YEARS.length - 1]);

  const names = new Map();
  rows.forEach((row) => names.set(row.country_code, row.country));
  countries = [...names.entries()].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
  countryColors = new Map(countries.map((country, index) => [country.code, COUNTRY_COLORS[index % COUNTRY_COLORS.length]]));
  $("#hero-countries").textContent = countries.length;
  $("#country-options").innerHTML = countries.map((country) =>
    `<label class="country-check"><input type="checkbox" value="${country.code}" checked><span>${country.name}</span></label>`
  ).join("");

  $("#indicator-select").addEventListener("change", renderDashboard);
  $("#country-options").addEventListener("change", renderDashboard);
  $("#select-all-countries").addEventListener("click", () => {
    document.querySelectorAll("#country-options input").forEach((input) => { input.checked = true; });
    renderDashboard();
  });
  $("#clear-countries").addEventListener("click", () => {
    document.querySelectorAll("#country-options input").forEach((input) => { input.checked = false; });
    renderDashboard();
  });
  $("#year-start").addEventListener("change", () => {
    if (Number($("#year-start").value) > Number($("#year-end").value)) $("#year-end").value = $("#year-start").value;
    renderDashboard();
  });
  $("#year-end").addEventListener("change", () => {
    if (Number($("#year-end").value) < Number($("#year-start").value)) $("#year-start").value = $("#year-end").value;
    renderDashboard();
  });
  $("#scatter-x").addEventListener("change", renderDashboard);
  $("#scatter-y").addEventListener("change", renderDashboard);
  $("#download-csv").addEventListener("click", downloadFilteredCsv);
}

function updateOverview() {
  const totalCells = rows.length * Object.keys(INDICATORS).length;
  const observedCells = rows.reduce((count, row) =>
    count + Object.keys(INDICATORS).filter((key) => Number.isFinite(row[key])).length, 0);
  const coverage = totalCells ? observedCells / totalCells * 100 : 0;
  $("#coverage-value").textContent = `${fmt(coverage, 1)}%`;
  $("#coverage-caption").textContent = `${observedCells.toLocaleString("en-US")} of ${totalCells.toLocaleString("en-US")} expected country-year-indicator values are observed.`;

  const early = analysis.pooled_period_means.gdp_growth["2000-2009"];
  const late = analysis.pooled_period_means.gdp_growth["2015-2024"];
  const earlyMean = early.mean;
  const lateMean = late.mean;
  $("#period-early").textContent = `${fmt(earlyMean, 2)}%`;
  $("#period-late").textContent = `${fmt(lateMean, 2)}%`;
  const difference = Number.isFinite(earlyMean) && Number.isFinite(lateMean) ? lateMean - earlyMean : null;
  $("#period-delta").textContent = `Pooled mean difference: ${Number.isFinite(difference) ? `${difference > 0 ? "+" : ""}${fmt(difference, 2)} percentage points` : "not available"}`;
  $("#period-early-n").textContent = `${early.observations} observed country-years`;
  $("#period-late-n").textContent = `${late.observations} observed country-years`;

  Object.keys(INDICATORS).forEach((key) => {
    const latestByCountry = Object.values(analysis.latest[key]);
    const average = latestByCountry.length
      ? latestByCountry.reduce((sum, row) => sum + row.value, 0) / latestByCountry.length
      : null;
    const id = key === "gdp_growth" ? "growth" : key === "gdp_per_capita" ? "income" : key === "inflation" ? "inflation" : "work";
    $(`#metric-${id}`).innerHTML = `${metricValue(key, average)}<small>${key === "gdp_per_capita" ? " US$" : "%"}</small>`;
    const latestYears = latestByCountry.map((row) => row.year);
    const yearText = latestYears.length ? `${Math.min(...latestYears)}–${Math.max(...latestYears)}` : "no reports";
    $(`#metric-${id}-caption`).textContent = `Mean of latest reports · ${yearText} · ${latestByCountry.length}/${countries.length} economies`;
  });
}

function updateStatus(filteredRows) {
  const { start, end } = selectedRange();
  const chosen = selectedCountries().length;
  $("#country-count").textContent = `(${chosen}/${countries.length})`;
  $("#filter-status").textContent = `${chosen} economies · ${start}–${end} · ${filteredRows.length} country-year rows`;
  $("#table-count").textContent = `${filteredRows.length} rows · ${filteredRows.reduce((count, row) => count + Object.keys(INDICATORS).filter((key) => Number.isFinite(row[key])).length, 0)} reported values`;
}

function renderTimeSeries(filteredRows) {
  const key = $("#indicator-select").value;
  const item = INDICATORS[key];
  $("#series-unit").textContent = item.unit.toUpperCase();
  const traces = selectedCountries().map((code) => {
    const country = countries.find((candidate) => candidate.code === code);
    const series = filteredRows.filter((row) => row.country_code === code).sort((a, b) => a.year - b.year);
    return {
      x: series.map((row) => row.year),
      y: series.map((row) => Number.isFinite(row[key]) ? row[key] : null),
      name: country ? country.name : code,
      type: "scatter",
      mode: "lines+markers",
      connectgaps: false,
      line: { color: countryColors.get(code), width: 2 },
      marker: { color: countryColors.get(code), size: 5 },
      customdata: series.map((row) => row.country_code),
      hovertemplate: `%{fullData.name}<br>%{x}: %{y:.${item.decimals}f} ${item.unit}<extra></extra>`
    };
  });
  Plotly.react("time-series", traces, {
    ...baseLayout,
    margin: { ...baseLayout.margin, l: key === "gdp_per_capita" ? 70 : 48 },
    xaxis: { ...baseLayout.xaxis, title: { text: "Year", font: { size: 9 } }, dtick: 2 },
    yaxis: { ...baseLayout.yaxis, title: { text: item.unit, font: { size: 9 } }, tickformat: key === "gdp_per_capita" ? ",.0f" : ".1f" },
    legend: { ...baseLayout.legend, y: 1.15 }
  }, plotConfig);
}

function renderRanking(filteredRows) {
  const key = $("#indicator-select").value;
  const item = INDICATORS[key];
  const latest = selectedCountries().map((code) => {
    const values = filteredRows.filter((row) => row.country_code === code && Number.isFinite(row[key])).sort((a, b) => b.year - a.year);
    return values[0] || null;
  }).filter(Boolean).sort((a, b) => a[key] - b[key]);
  const trace = {
    x: latest.map((row) => row[key]),
    y: latest.map((row) => row.country),
    type: "bar",
    orientation: "h",
    marker: { color: item.color, opacity: .84 },
    text: latest.map((row) => String(row.year)),
    textposition: "outside",
    textfont: { color: "#8998a3", size: 9 },
    cliponaxis: false,
    customdata: latest.map((row) => [row.year, row.country_code]),
    hovertemplate: `%{y}<br>%{x:.${item.decimals}f} ${item.unit}<br>Reported: %{customdata[0]}<extra></extra>`
  };
  Plotly.react("ranking", [trace], {
    ...baseLayout,
    margin: { l: 105, r: 36, t: 8, b: 37 },
    xaxis: { ...baseLayout.xaxis, title: { text: item.unit, font: { size: 9 } }, tickformat: key === "gdp_per_capita" ? ",.0f" : ".1f" },
    yaxis: { ...baseLayout.yaxis, automargin: true },
    showlegend: false
  }, plotConfig);
}

function renderScatter(filteredRows) {
  const xKey = $("#scatter-x").value;
  const yKey = $("#scatter-y").value;
  const xItem = INDICATORS[xKey];
  const yItem = INDICATORS[yKey];
  const traces = selectedCountries().map((code) => {
    const country = countries.find((candidate) => candidate.code === code);
    const points = filteredRows.filter((row) => row.country_code === code &&
      Number.isFinite(row[xKey]) && Number.isFinite(row[yKey]));
    return {
      x: points.map((row) => row[xKey]),
      y: points.map((row) => row[yKey]),
      text: points.map((row) => `${row.country} · ${row.year}`),
      type: "scatter",
      mode: "markers",
      name: country ? country.name : code,
      marker: { color: countryColors.get(code), size: 7, opacity: .78, line: { color: "#0a1119", width: 1 } },
      hovertemplate: `%{text}<br>${xItem.label}: %{x:.${xItem.decimals}f} ${xItem.unit}<br>${yItem.label}: %{y:.${yItem.decimals}f} ${yItem.unit}<extra></extra>`
    };
  });
  Plotly.react("scatter", traces, {
    ...baseLayout,
    margin: { l: 55, r: 14, t: 8, b: 54 },
    xaxis: { ...baseLayout.xaxis, title: { text: `${xItem.label} (${xItem.unit})`, font: { size: 9 } } },
    yaxis: { ...baseLayout.yaxis, title: { text: `${yItem.label} (${yItem.unit})`, font: { size: 9 } } },
    legend: { ...baseLayout.legend, y: 1.19, font: { size: 8 } }
  }, plotConfig);
}

function pearson(left, right) {
  const pairs = [];
  for (let index = 0; index < left.length; index += 1) {
    if (Number.isFinite(left[index]) && Number.isFinite(right[index])) pairs.push([left[index], right[index]]);
  }
  if (pairs.length < 2) return { value: null, n: pairs.length };
  const meanX = pairs.reduce((sum, pair) => sum + pair[0], 0) / pairs.length;
  const meanY = pairs.reduce((sum, pair) => sum + pair[1], 0) / pairs.length;
  let numerator = 0;
  let squareX = 0;
  let squareY = 0;
  pairs.forEach(([x, y]) => {
    numerator += (x - meanX) * (y - meanY);
    squareX += (x - meanX) ** 2;
    squareY += (y - meanY) ** 2;
  });
  const denominator = Math.sqrt(squareX * squareY);
  return { value: denominator ? numerator / denominator : null, n: pairs.length };
}

function renderCorrelation(filteredRows) {
  const keys = Object.keys(INDICATORS);
  const matrix = keys.map((yKey) => keys.map((xKey) =>
    pearson(filteredRows.map((row) => row[xKey]), filteredRows.map((row) => row[yKey]))));
  const labels = keys.map((key) => INDICATORS[key].label);
  const values = matrix.map((row) => row.map((pair) => pair.value));
  const counts = matrix.map((row) => row.map((pair) => pair.n));
  Plotly.react("correlation", [{
    x: labels,
    y: labels,
    z: values,
    customdata: counts,
    type: "heatmap",
    zmin: -1,
    zmax: 1,
    colorscale: [[0, "#d8829c"], [.5, "#23303a"], [1, "#78e1be"]],
    xgap: 3,
    ygap: 3,
    colorbar: { title: { text: "Pearson r", font: { size: 9, color: "#91a0ad" } }, tickfont: { size: 9 }, thickness: 10, len: .82, outlinewidth: 0 },
    hovertemplate: "%{y} × %{x}<br>Pearson r: %{z:.3f}<br>Complete pairs: %{customdata}<extra></extra>"
  }], {
    ...baseLayout,
    margin: { l: 110, r: 50, t: 7, b: 75 },
    xaxis: { ...baseLayout.xaxis, tickangle: -22, side: "bottom" },
    yaxis: { ...baseLayout.yaxis, autorange: "reversed" },
    showlegend: false
  }, plotConfig);

  const gdpInflation = matrix[keys.indexOf("gdp_growth")][keys.indexOf("inflation")];
  $("#correlation-note").textContent = gdpInflation.value === null
    ? "GDP growth × inflation: insufficient paired observations in this selection."
    : `GDP growth × inflation: r = ${gdpInflation.value.toFixed(3)} · n = ${gdpInflation.n} paired country-years. Association only; not evidence of causation.`;
}

function renderTable(filteredRows) {
  const sorted = [...filteredRows].sort((a, b) => a.country.localeCompare(b.country) || a.year - b.year);
  if (!sorted.length) {
    $("#data-table-body").innerHTML = '<tr><td colspan="6" class="empty-state">No matching observations. Select one or more economies.</td></tr>';
    return;
  }
  $("#data-table-body").innerHTML = sorted.map((row) => `<tr>
    <td>${escapeHtml(row.country)}</td><td>${row.year}</td>
    <td>${Number.isFinite(row.gdp_growth) ? fmt(row.gdp_growth, 2) : "—"}</td>
    <td>${Number.isFinite(row.gdp_per_capita) ? fmt(row.gdp_per_capita, 0) : "—"}</td>
    <td>${Number.isFinite(row.inflation) ? fmt(row.inflation, 2) : "—"}</td>
    <td>${Number.isFinite(row.unemployment) ? fmt(row.unemployment, 2) : "—"}</td>
  </tr>`).join("");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function downloadFilteredCsv() {
  const filtered = [...selectedRows()].sort((a, b) => a.country_code.localeCompare(b.country_code) || a.year - b.year);
  const columns = ["country_code", "country", "year", ...Object.keys(INDICATORS)];
  const content = [columns.join(","), ...filtered.map((row) => columns.map((column) => csvEscape(row[column])).join(","))].join("\r\n");
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  const { start, end } = selectedRange();
  link.href = url;
  link.download = `world-bank-economic-data-${start}-${end}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderDashboard() {
  const filtered = selectedRows();
  updateStatus(filtered);
  renderTimeSeries(filtered);
  renderRanking(filtered);
  renderScatter(filtered);
  renderCorrelation(filtered);
  renderTable(filtered);
}

async function start() {
  try {
    const [dataResponse, metadataResponse, analysisResponse] = await Promise.all([
      fetch("data/processed/economic_data.json"),
      fetch("data/processed/metadata.json"),
      fetch("data/processed/analysis.json")
    ]);
    if (!dataResponse.ok || !metadataResponse.ok || !analysisResponse.ok) throw new Error("Published data files could not be loaded.");
    rows = await dataResponse.json();
    const metadata = await metadataResponse.json();
    analysis = await analysisResponse.json();
    if (!Array.isArray(rows) || !rows.length || !metadata.indicators || !analysis.latest || !analysis.pooled_period_means) {
      throw new Error("Processed data is empty or missing its data dictionary or analysis.");
    }
    rows = rows.map((row) => {
      Object.keys(INDICATORS).forEach((key) => {
        row[key] = row[key] === null || row[key] === "" ? null : Number(row[key]);
      });
      row.year = Number(row.year);
      return row;
    });
    initializeControls();
    updateOverview();
    renderDashboard();
  } catch (error) {
    console.error("Dashboard data initialization failed:", error);
    showLoadError("Unable to load the processed World Bank data.");
  }
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
