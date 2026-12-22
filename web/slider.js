// A slider with two handles, running from the lowest value to the highest,
// for keeping only the counties in between.
//
// The handles move through the counties evenly rather than through the
// numbers: each step passes about the same number of counties. On a measure
// like population, where a few counties are enormous, an even scale of
// numbers would squeeze almost every county into the first sliver of the track.
import { format } from "./metrics.js";

export const STEPS = 200;

// Decimal places each format shows, in the data's own units (0.012 is "1.2%").
const SHOWN_DECIMALS = { pct2: 4, pct1: 3, pct1s: 3, pct0: 2, pct0s: 2, per100: 2, ratio: 1, num1: 1, num1s: 1 };

// A bound rounded to what its label shows, so the label and the bound agree:
// 0.01234 shown as "1.2%" becomes 0.012; 52,341 people become 52,000.
export function snap(value, fmt) {
  if (value == null || !Number.isFinite(value) || value === 0) return value;
  const decimals = SHOWN_DECIMALS[fmt];
  if (decimals !== undefined) return Number(value.toFixed(decimals));
  // Money and head counts: two significant figures.
  const power = 10 ** (Math.floor(Math.log10(Math.abs(value))) - 1);
  return Math.round(value / power) * power;
}

// "Any", "50,000 or more", "1.2% or less", "+1.0% to +5.0%".
export function rangeText([lo, hi], fmt) {
  if (lo == null && hi == null) return "Any";
  if (hi == null) return `${format(lo, fmt)} or more`;
  if (lo == null) return `${format(hi, fmt)} or less`;
  return `${format(lo, fmt)} to ${format(hi, fmt)}`;
}

// First index whose value is at least `x` (sorted ascending).
function firstAtLeast(sorted, x) {
  let a = 0, b = sorted.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (sorted[m] < x) a = m + 1; else b = m;
  }
  return a;
}

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

// label     what the slider narrows ("Population")
// fmt       how to print a value (see format() in metrics.js)
// onChange  called with [lowest, highest] once a handle stops moving; an end
//           left at the edge of the track is null, meaning no bound
// banded    true to paint the track with the map's colours (see setColors)
export function createRangeSlider({ label, fmt, onChange, banded = false }) {
  let sorted = [];
  let range = [null, null];

  const root = el("div", `range-slider${banded ? " banded" : ""}`);
  const head = el("div", "rs-head");
  const name = el("span", "rs-label", label);
  const output = el("output", "rs-value");
  head.append(name, output);

  const body = el("div", "rs-body");
  const track = el("div", "rs-track");
  const fill = el("div", "rs-fill");
  const masks = [el("div", "rs-mask lo"), el("div", "rs-mask hi")];
  const handle = (end) => {
    const input = el("input");
    input.type = "range";
    input.min = "0";
    input.max = String(STEPS);
    input.step = "1";
    input.value = end ? String(STEPS) : "0";
    input.setAttribute("aria-label", `${label}: ${end ? "highest" : "lowest"}`);
    return input;
  };
  const inputs = [handle(0), handle(1)];
  body.append(track, ...masks, fill, ...inputs);

  const ends = el("div", "rs-ends");
  const minLabel = el("span");
  const maxLabel = el("span");
  ends.append(minLabel, maxLabel);
  root.append(head, body, ends);

  const valueAt = (p) => snap(sorted[Math.round((p / STEPS) * (sorted.length - 1))], fmt);
  // Where on the track a bound sits: the share of counties below it.
  function positionOf(value, end) {
    if (value == null || sorted.length < 2) return end ? STEPS : 0;
    const below = end
      ? firstAtLeast(sorted, value + Number.EPSILON * Math.max(1, Math.abs(value))) - 1 // last at or under
      : firstAtLeast(sorted, value);
    return Math.min(STEPS, Math.max(0, Math.round((below / (sorted.length - 1)) * STEPS)));
  }

  function paint() {
    const [lo, hi] = inputs.map((input) => Number(input.value) / STEPS);
    root.style.setProperty("--lo", lo);
    root.style.setProperty("--hi", hi);
    output.textContent = rangeText(range, fmt);
    inputs[0].setAttribute("aria-valuetext", range[0] == null ? "no lower bound" : format(range[0], fmt));
    inputs[1].setAttribute("aria-valuetext", range[1] == null ? "no upper bound" : format(range[1], fmt));
    // When the handles meet, the one that can still move must be on top.
    inputs[0].style.zIndex = lo > 0.5 ? "3" : "2";
    root.classList.toggle("on", range[0] != null || range[1] != null);
  }

  let timer;
  inputs.forEach((input, end) => {
    input.addEventListener("input", () => {
      const [a, b] = inputs.map((i) => Number(i.value));
      if (a > b) input.value = String(end ? a : b); // handles cannot cross
      const p = Number(input.value);
      const atEdge = end ? p === STEPS : p === 0;
      range = end ? [range[0], atEdge ? null : valueAt(p)] : [atEdge ? null : valueAt(p), range[1]];
      paint();
      clearTimeout(timer);
      timer = setTimeout(() => onChange([...range]), 120);
    });
  });

  return {
    el: root,
    // The values the handles move through: every county's figure.
    setValues(values) {
      sorted = values.filter((v) => v != null && Number.isFinite(v)).sort((a, b) => a - b);
      minLabel.textContent = sorted.length ? format(sorted[0], fmt) : "";
      maxLabel.textContent = sorted.length ? format(sorted[sorted.length - 1], fmt) : "";
      this.set(range);
    },
    set([lo, hi]) {
      range = [lo ?? null, hi ?? null];
      inputs[0].value = String(positionOf(range[0], 0));
      inputs[1].value = String(positionOf(range[1], 1));
      paint();
    },
    // Paint the track with colorOf(value) along its length, so it doubles as
    // the map's legend.
    setColors(colorOf) {
      if (!sorted.length) return;
      const stops = [];
      let last = null;
      for (let p = 0; p <= STEPS; p++) {
        const color = colorOf(sorted[Math.round((p / STEPS) * (sorted.length - 1))]);
        const at = `${((p / STEPS) * 100).toFixed(2)}%`;
        if (color !== last) {
          if (last !== null) stops.push(`${last} ${at}`);
          stops.push(`${color} ${at}`);
          last = color;
        }
      }
      stops.push(`${last} 100%`);
      track.style.background = `linear-gradient(to right, ${stops.join(", ")})`;
    },
  };
}
