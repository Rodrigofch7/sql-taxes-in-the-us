// Checks on the words the browser builds from the data.
// Run with: node --test tests/web.test.mjs   (pytest runs it too, when node is installed)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { FILTERS, METRICS, flagsFor, rankPhrase } from "../web/metrics.js";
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

test("warnings are full sentences", () => {
  const row = {
    value_topcoded: true, value_bottomcoded: true, rent_topcoded: true, rent_bottomcoded: true,
    gross_rent_yield: 0.3, low_reliability: true, permit_years: 3,
  };
  const flags = flagsFor(row);
  assert.equal(flags.length, 7);
  for (const flag of flags) assert.match(flag, /^[A-Z].*\.$/);
});
