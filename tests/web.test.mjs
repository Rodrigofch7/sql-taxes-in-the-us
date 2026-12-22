// Checks on the words the browser builds from the data.
// Run with: node --test tests/web.test.mjs   (pytest runs it too, when node is installed)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  BASIC_COLUMNS, FILTERS, METRICS, METRIC_GROUPS, TABLE_COLUMNS, TAX_METRICS, aboutPeople, flagsFor, format,
  mainPlace, metroArea, noteFor, rankPhrase, splitNote,
} from "../web/metrics.js";
import { summarise } from "../web/summary.js";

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
