// Checks on the words the browser builds from the data.
// Run with: node --test tests/web.test.mjs   (pytest runs it too, when node is installed)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  BASIC_COLUMNS, DEFAULT_RANGES, FILTERS, LEGACY_FILTERS, METRICS, METRIC_GROUPS, TABLE_COLUMNS, TAX_METRICS,
  aboutPeople, flagsFor, format, mainPlace, metroArea, noteFor, rangeColumn, rangeKey, rankPhrase, splitNote,
  withPeriods,
} from "../web/metrics.js";
import { summarise } from "../web/summary.js";
import { biggestChanges, screen } from "../web/data.js";
import { rangeText, snap } from "../web/slider.js";

const data = (file) => JSON.parse(readFileSync(new URL(`../web/data/${file}`, import.meta.url)));
const rows = (file) => {
  const { columns, rows } = data(file);
  return rows.map((row) => Object.fromEntries(columns.map((c, i) => [c, row[i]])));
};

test("a rank never claims more than 100%", () => {
  for (const pctl of [0, 0.001, 0.004, 0.005, 0.5, 0.995, 0.999, 1]) {
    const text = rankPhrase(pctl);
    assert.ok(!/\b(100|0)%/.test(text), `${pctl}: ${text}`);
  }
  assert.equal(rankPhrase(1), "among the highest of US counties");
  assert.equal(rankPhrase(0), "among the lowest of US counties");
  assert.equal(rankPhrase(null), null);
});

test("every county summary is complete, plain sentences", () => {
  const counties = rows("county_latest.json");
  const states = new Map(rows("state_latest.json").map((s) => [s.state_fips, s]));
  const meta = data("meta.json");
  assert.ok(counties.length > 3000);
  for (const county of counties) {
    for (const { topic, text } of summarise(county, states.get(county.state_fips), meta)) {
      const where = `${county.name} (${topic}): ${text}`;
      assert.ok(!/undefined|NaN|null/.test(text), where);
      assert.ok(!/(^|\s)–(\s|[.,;]|$)/.test(text), `missing value: ${where}`);
      assert.ok(!/\b(100|0)% of (US )?counties/.test(text), `impossible rank: ${where}`);
      assert.ok(!/ 1 new homes/.test(text), `grammar: ${where}`);
      assert.match(text, /\.$/, where);
    }
  }
});

test("every measure and filter has a plain label and explanation", () => {
  for (const [key, metric] of Object.entries(METRICS)) {
    assert.ok(metric.label && metric.short && metric.note, key);
    assert.ok(metric.note.endsWith("."), key);
  }
  for (const f of FILTERS) assert.ok(METRICS[f.col], f.key);
});

test("every measure sits under exactly one menu heading", () => {
  const listed = METRIC_GROUPS.flatMap(([, keys]) => keys);
  assert.equal(new Set(listed).size, listed.length);
  assert.deepEqual([...listed].sort(), Object.keys(METRICS).sort());
});

test("notes have every period filled in", () => {
  const meta = data("meta.json");
  for (const key of Object.keys(METRICS)) assert.ok(!/[{}]/.test(noteFor(key, meta)), key);
});

test("two-sided measures say what each side means", () => {
  for (const [key, metric] of Object.entries(METRICS)) {
    if (metric.diverging) assert.equal(metric.poles?.length, 2, key);
  }
});

test("head counts are rounded the way a sentence says 'about'", () => {
  assert.equal(aboutPeople(49123), "49,000");
  assert.equal(aboutPeople(-1234), "1,200");
  assert.equal(aboutPeople(87), "90");
  assert.equal(aboutPeople(3), "10");
});

test("every county names its biggest city and metro area plainly", () => {
  const counties = new Map(rows("county_latest.json").map((c) => [c.geoid, c]));
  assert.equal(mainPlace(counties.get("48453")), "Austin");
  assert.equal(mainPlace(counties.get("36047"), { long: true }), "New York (partly in this county)");
  assert.equal(mainPlace(counties.get("24027"), { long: true }), "Columbia (unincorporated)");
  assert.match(metroArea(counties.get("48453")), /^Part of the Austin-Round Rock-San Marcos, TX metro area$/);
  for (const county of counties.values()) {
    const line = metroArea(county);
    assert.ok(line && !/undefined|null/.test(line), county.name);
  }
});

test("warnings are full sentences", () => {
  const row = {
    value_topcoded: true, value_bottomcoded: true, rent_topcoded: true, rent_bottomcoded: true,
    gross_rent_yield: 0.3, low_reliability: true, permit_years: 3,
  };
  const flags = flagsFor(row);
  assert.equal(flags.length, 7);
  for (const flag of flags) assert.match(flag, /^[A-Z].*\.$/);
});

test("a note shows its first sentence and keeps the rest", () => {
  assert.deepEqual(splitNote("One. Two. Three."), ["One.", "Two. Three."]);
  // A decimal point or a figure is not the end of a sentence.
  assert.deepEqual(splitNote("Rose 1.5% a year. Then fell."), ["Rose 1.5% a year.", "Then fell."]);
  assert.deepEqual(splitNote("Just one."), ["Just one.", ""]);
  const meta = data("meta.json");
  for (const key of Object.keys(METRICS)) {
    const [first, rest] = splitNote(noteFor(key, meta));
    assert.ok(first.length >= 20 && /[.!?]$/.test(first), `${key}: "${first}"`);
    assert.equal(`${first} ${rest}`.trim(), noteFor(key, meta).trim(), key);
  }
});

test("columns and warnings name real measures", () => {
  for (const key of [...BASIC_COLUMNS, ...TABLE_COLUMNS, ...TAX_METRICS]) assert.ok(METRICS[key], key);
});

test("signed numbers use a true minus sign", () => {
  assert.equal(format(2.25, "num1s"), "+2.3");
  assert.equal(format(-3.6, "num1s"), "\u22123.6");
  assert.equal(format(0, "num1s"), "0.0");
  assert.equal(format(-0.031, "pct0s"), "\u22123%");
  assert.equal(format(-0.02, "pct1"), "\u22122.0%");
  assert.equal(format(-1200, "usd"), "\u2212$1,200");
  // A value that rounds to zero carries no sign.
  assert.equal(format(-0.003, "pct0s"), "0%");
  assert.equal(format(-0.0004, "pct1s"), "0.0%");
  for (const fmt of ["pct0", "pct1", "pct2", "pct0s", "pct1s", "num1", "num1s", "usd", "int", "ratio"]) {
    assert.ok(!format(-12.345, fmt).includes("-"), fmt);
  }
});

test("every filter is a slider over a real measure, with a short address name", () => {
  const counties = rows("county_latest.json");
  const keys = FILTERS.map((f) => f.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const { key, col } of FILTERS) {
    assert.ok(METRICS[col], key);
    assert.equal(rangeKey(col), key);
    assert.equal(rangeColumn(key), col);
    assert.ok(counties.some((c) => c[col] != null), `${col} has data`);
  }
  // A measure without a short name keeps its own; anything else is not a range.
  assert.equal(rangeColumn("median_contract_rent"), "median_contract_rent");
  assert.equal(rangeColumn("nonsense"), null);
  for (const [old, [col, end]] of Object.entries(LEGACY_FILTERS)) {
    assert.ok(METRICS[col], old);
    assert.ok(end === 0 || end === 1, old);
  }
  for (const col of Object.keys(DEFAULT_RANGES)) assert.ok(METRICS[col], col);
});

test("a slider's bound is what its label shows", () => {
  assert.equal(snap(0.01234, "pct1"), 0.012);
  assert.equal(snap(0.01234, "pct2"), 0.0123);
  assert.equal(snap(52341, "int"), 52000);
  assert.equal(snap(1849, "usd"), 1800);
  assert.equal(snap(null, "int"), null);
  assert.equal(rangeText([null, null], "int"), "Any");
  assert.equal(rangeText([50000, null], "int"), "50,000 or more");
  assert.equal(rangeText([null, 0.012], "pct1"), "1.2% or less");
  assert.equal(rangeText([-0.01, 0.05], "pct1s"), "\u22121.0% to +5.0%");
});

test("the list keeps only the counties inside every range", () => {
  const counties = rows("county_latest.json");
  const all = screen(counties, {}, {});
  assert.equal(all.length, counties.length);
  const byId = new Map(counties.map((c) => [c.geoid, c]));
  const big = screen(counties, DEFAULT_RANGES, {});
  assert.ok(big.length > 900 && big.length < 1100, big.length);
  for (const geoid of big) assert.ok(byId.get(geoid).population >= 50000);
  const both = screen(counties, { population: [50000, null], effective_tax_rate_agg: [null, 0.01] }, { sort: "effective_tax_rate_agg", dir: "asc" });
  for (const geoid of both) assert.ok(byId.get(geoid).effective_tax_rate_agg <= 0.01);
  const rates = both.map((g) => byId.get(g).effective_tax_rate_agg);
  assert.deepEqual(rates, [...rates].sort((a, b) => a - b));
  // A county with no figure for a narrowed measure is left out.
  const permits = screen(counties, { permits_per_1000_units: [0, null] }, {});
  for (const geoid of permits) assert.ok(byId.get(geoid).permits_per_1000_units != null);
  assert.ok(permits.length < counties.length);
  // Both ends empty means no bound at all.
  assert.equal(screen(counties, { population: [null, null] }, {}).length, counties.length);
});

test("two-sided measures can be split into gains and losses", () => {
  const counties = rows("county_latest.json");
  const meta = data("meta.json");
  for (const [key, metric] of Object.entries(METRICS)) {
    if (!metric.sides) continue;
    assert.ok(metric.diverging, key);
    for (const side of ["gain", "loss"]) {
      const { tab, title, rank } = metric.sides[side];
      assert.ok(tab && title && rank, `${key} ${side}`);
      assert.ok(!/[{}]/.test(withPeriods(rank, meta)), `${key} ${side}`);
    }
    assert.ok(counties.some((c) => c[metric.count] != null), `${key}: ${metric.count} has data`);
    // A county's count and its share point the same way.
    for (const c of counties) {
      if (c[metric.count] == null || c[key] == null || c[metric.count] === 0) continue;
      assert.ok(Math.sign(c[metric.count]) === Math.sign(c[key]) || Math.abs(c[key]) < 1e-9, `${key} ${c.name}`);
    }
  }
});

test("the biggest losses come biggest first, and only losses", () => {
  const counties = rows("county_latest.json").filter((c) => c.population >= 50000);
  const lost = biggestChanges(counties, "population_growth", "loss", "people");
  assert.equal(lost.length, 10);
  for (const c of lost) assert.ok(c.population_change < 0 && c.population_growth < 0, c.name);
  const counts = lost.map((c) => c.population_change);
  assert.deepEqual(counts, [...counts].sort((a, b) => a - b));
  const byShare = biggestChanges(counties, "population_growth", "loss", "share");
  const shares = byShare.map((c) => c.population_growth);
  assert.deepEqual(shares, [...shares].sort((a, b) => a - b));
  const gained = biggestChanges(counties, "net_migration_rate", "gain", "people", 5);
  assert.equal(gained.length, 5);
  for (const c of gained) assert.ok(c.net_migration > 0, c.name);
});

test("every downtown has a center, a county and a figure for every period", () => {
  const { years, downtowns } = data("downtowns.json");
  const counties = new Set(rows("county_latest.json").map((c) => c.geoid));
  const states = new Set(rows("state_latest.json").map((s) => s.state_fips));
  assert.equal(years.length, 4);
  assert.ok(downtowns.length >= 51, downtowns.length);
  // Every state and DC has its biggest city.
  const biggest = new Set(downtowns.filter((d) => d.biggest_in_state).map((d) => d.state_fips));
  assert.deepEqual([...biggest].sort(), [...states].sort());
  for (const d of downtowns) {
    assert.ok(counties.has(d.county_geoid), d.city);
    assert.ok(d.lat > 18 && d.lat < 72 && d.lon > -170 && d.lon < -65, d.city);
    assert.equal(d.people_per_sqmi.length, years.length, d.city);
    assert.equal(d.homes_per_sqmi.length, years.length, d.city);
    assert.ok(d.people_per_sqmi.every((v) => v > 0), d.city);
    const [first, last] = [d.people_per_sqmi[0], d.people_per_sqmi[years.length - 1]];
    assert.ok(Math.abs(last / first - 1 - d.density_change) < 0.01, d.city);
  }
});

test("the findings page ships without its queries", () => {
  for (const finding of data("findings.json")) {
    assert.equal(finding.sql, undefined, finding.id);
    assert.equal(finding.chart?.sql, undefined, finding.id);
  }
});

test("every movie has the data its menu promises", () => {
  const meta = data("meta.json");
  for (const [name, [first, last]] of Object.entries(meta.movie_years)) {
    const movie = data(`movies/${name}.json`);
    assert.equal(movie.years[0], first, name);
    assert.equal(movie.years[movie.years.length - 1], last, name);
    const lists = name === "migration" ? [movie.net, movie.domestic] : [movie.values];
    for (const list of lists) {
      for (const values of Object.values(list)) assert.equal(values.length, movie.years.length, name);
    }
  }
});
