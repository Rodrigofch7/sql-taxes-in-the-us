// Loads the exported tables and answers the app's questions about them.
// Everything is small enough to filter and sort in plain JavaScript.
import { METRICS } from "./metrics.js";

const dataUrl = (path) => new URL(`data/${path}`, document.baseURI).href;

async function fetchJson(path) {
  const response = await fetch(dataUrl(path));
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
  return response.json();
}

// Tables are stored as { columns, rows } to save space; turn rows into objects.
async function table(path) {
  const { columns, rows } = await fetchJson(path);
  return rows.map((row) => {
    const out = {};
    columns.forEach((column, i) => { out[column] = row[i]; });
    return out;
  });
}

export const loadCounties = () => table("county_latest.json");
export const loadStates = () => table("state_latest.json");
export const loadMeta = () => fetchJson("meta.json");

// How crowded the centres of the main cities are, period by period: each
// state's biggest city and the main city of every metro of a million or more.
// { years, downtowns: [{ id, state_fips, city, lat, lon, people_per_sqmi: [...] }] }.
export const loadDowntowns = () => fetchJson("downtowns.json");

// Geoids of the counties passing the screener, in sorted order.
//   ranges    { [metric]: [lowest, highest] } in the data's own units; a null
//             end, or a missing range, means no bound
//   options   { state, sort, dir, reliableOnly }
// A county with no figure for a narrowed measure does not pass.
export function screen(counties, ranges, { state, sort, dir, reliableOnly }) {
  const tests = [];
  for (const [col, [lo, hi] = []] of Object.entries(ranges)) {
    const hasLo = Number.isFinite(lo);
    const hasHi = Number.isFinite(hi);
    if (!hasLo && !hasHi) continue;
    tests.push((row) => row[col] != null && (!hasLo || row[col] >= lo) && (!hasHi || row[col] <= hi));
  }
  if (state) tests.push((row) => row.state_fips === state);
  if (reliableOnly) tests.push((row) => !row.low_reliability);

  const key = sort === "name" || METRICS[sort] ? sort : "effective_tax_rate_agg";
  const sign = dir === "asc" ? 1 : -1;
  const compare = (a, b) => {
    const x = a[key], y = b[key];
    if (x == null || y == null) return (x == null) - (y == null) || a.name.localeCompare(b.name); // blanks last
    if (x === y) return a.name.localeCompare(b.name);
    return key === "name" ? sign * x.localeCompare(y) : sign * (x - y);
  };

  return counties
    .filter((row) => tests.every((test) => test(row)))
    .sort(compare)
    .map((row) => row.geoid);
}

// The counties among `rows` that gained (side "gain") or lost ("loss") the
// most on a two-sided measure, biggest first: in people or jobs (rankBy
// "people", using the measure's count column) or as a share ("share").
export function biggestChanges(rows, metricKey, side, rankBy, limit = 10) {
  const metric = METRICS[metricKey];
  const sign = side === "gain" ? 1 : -1;
  const key = rankBy === "share" ? metricKey : metric.count;
  return rows
    .filter((r) => r[metric.count] != null && r[metricKey] != null
      && sign * r[metric.count] > 0 && sign * r[metricKey] > 0)
    .sort((a, b) => sign * (b[key] - a[key]) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

let trendsByGeoid;

export async function trends(geoids) {
  if (!trendsByGeoid) {
    trendsByGeoid = new Map();
    for (const row of await table("county_trend.json")) {
      if (!trendsByGeoid.has(row.geoid)) trendsByGeoid.set(row.geoid, []);
      trendsByGeoid.get(row.geoid).push(row);
    }
  }
  return geoids.flatMap((geoid) => trendsByGeoid.get(geoid) ?? []);
}

// Cities and towns of 10,000 or more: [{ name, geoid, population }].
export const loadPlaces = () => table("places.json");

// Year-by-year values for one of the map's movies, loaded when first played.
const movieCache = new Map();
export function loadMovie(name) {
  if (!movieCache.has(name)) movieCache.set(name, fetchJson(`movies/${name}.json`));
  return movieCache.get(name);
}

// Where movers went, loaded the first time it is needed.
//   byCounty      geoid -> [{ partner, people_in, people_out, net }], biggest first
//   states        [{ from_state, to_state, people_there, people_back, net }], biggest first
//   countyPoints  geoid -> [lon, lat];  statePoints  state fips -> [lon, lat]
let flowsPromise;

export function flows() {
  flowsPromise ??= fetchJson("flows.json").then((raw) => {
    const rows = ({ columns, rows }) => rows.map((row) =>
      Object.fromEntries(columns.map((column, i) => [column, row[i]])));
    const byCounty = new Map();
    for (const row of rows(raw.county)) {
      if (!byCounty.has(row.geoid)) byCounty.set(row.geoid, []);
      byCounty.get(row.geoid).push(row);
    }
    return {
      byCounty,
      states: rows(raw.state),
      countyPoints: raw.county_points,
      statePoints: raw.state_points,
    };
  });
  return flowsPromise;
}

const tractCache = new Map();

export function tracts(stateFips) {
  if (!/^\d{2}$/.test(stateFips)) throw new Error(`Bad state code: ${stateFips}`);
  if (!tractCache.has(stateFips)) {
    tractCache.set(stateFips, table(`tracts/tract_latest_${stateFips}.json`));
  }
  return tractCache.get(stateFips);
}

export function median(values) {
  const sorted = values.filter((v) => v != null).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
