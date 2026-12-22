// Wires the page together: one state object, mirrored in the URL hash.
import * as data from "./data.js";
import { createMap } from "./map.js";
import {
  DEFAULT_RANGES, FILTERS, LEGACY_FILTERS, METRICS, METRIC_GROUPS, TAX_METRICS, aboutPeople, format, mainPlace,
  noteFor, period, rangeColumn, rangeKey, splitNote, withPeriods,
} from "./metrics.js";
import { createAnimations } from "./movies.js";
import { createProfile } from "./profile.js";
import { createScreener } from "./screener.js";
import { createRangeSlider } from "./slider.js";

const $ = (selector) => document.querySelector(selector);
const node = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

const firstDirection = (metric) => (METRICS[metric].lowFirst ? "asc" : "desc");
const MINUS = "\u2212";
const TOP = 10;

// The map opens on where people are arriving, with the arrows showing.
const DEFAULTS = {
  metric: "net_migration_rate",
  side: "gain",          // a two-sided measure's map: "gain" or "loss"
  ranges: DEFAULT_RANGES, // { [metric]: [lowest, highest] }; [null, null] clears a default
  st: "",
  reliable: false,
  sort: "net_migration_rate",
  dir: firstDirection("net_migration_rate"),
  county: "",
  compare: [],
  hideArrows: false,
  rankBy: "people",      // the top ten: "people" (or jobs) or "share"
};

// ---- URL hash <-> state ----------------------------------------------------

// "50000~" -> [50000, null]; "~0.012" -> [null, 0.012]; "any" -> [null, null].
function parseRange(text) {
  if (text === "any") return [null, null];
  const [lo, hi] = text.split("~").map((part) => (part === "" ? NaN : Number(part)));
  return [Number.isFinite(lo) ? lo : null, Number.isFinite(hi) ? hi : null];
}

const showNumber = (v) => String(Number(v.toPrecision(8)));

function readHash() {
  const params = new URLSearchParams(location.hash.slice(1));
  const state = { ...DEFAULTS, ranges: { ...DEFAULT_RANGES }, compare: [] };
  if (METRICS[params.get("m")]) state.metric = params.get("m");
  state.side = params.get("side") === "loss" ? "loss" : "gain";
  state.rankBy = params.get("by") === "share" ? "share" : "people";
  state.sort = state.metric;
  if (params.get("sort") === "name" || METRICS[params.get("sort")]) state.sort = params.get("sort");
  state.dir = ["asc", "desc"].includes(params.get("dir")) ? params.get("dir")
    : state.sort === "name" ? "asc" : firstDirection(state.sort);
  if (/^\d{2}$/.test(params.get("st") ?? "")) state.st = params.get("st");
  state.reliable = params.get("ok") === "1";
  state.hideArrows = params.get("ar") === "0";
  if (/^\d{5}$/.test(params.get("c") ?? "")) state.county = params.get("c");
  state.compare = (params.get("cmp") ?? "").split(",").filter((g) => /^\d{5}$/.test(g)).slice(0, 3);
  for (const [key, value] of params) {
    const col = rangeColumn(key);
    if (col) {
      state.ranges[col] = parseRange(value);
    } else if (LEGACY_FILTERS[key]) {
      // A link from before the sliders: one bound, in display units.
      const [legacyCol, end, scale] = LEGACY_FILTERS[key];
      const range = [...(state.ranges[legacyCol] ?? [null, null])];
      const number = parseFloat(value);
      range[end] = Number.isFinite(number) ? number * scale : null;
      state.ranges[legacyCol] = range;
    }
  }
  return state;
}

function writeHash(state) {
  const params = new URLSearchParams();
  if (state.metric !== DEFAULTS.metric) params.set("m", state.metric);
  if (state.side !== DEFAULTS.side && METRICS[state.metric].diverging) params.set("side", state.side);
  if (state.rankBy !== DEFAULTS.rankBy) params.set("by", state.rankBy);
  if (state.sort !== state.metric) params.set("sort", state.sort);
  const expected = state.sort === "name" ? "asc" : firstDirection(state.sort);
  if (state.dir !== expected) params.set("dir", state.dir);
  if (state.st) params.set("st", state.st);
  if (state.reliable) params.set("ok", "1");
  if (state.hideArrows) params.set("ar", "0");
  for (const col of new Set([...Object.keys(DEFAULT_RANGES), ...Object.keys(state.ranges)])) {
    const [lo, hi] = state.ranges[col] ?? [null, null];
    const [dlo, dhi] = DEFAULT_RANGES[col] ?? [null, null];
    if (lo === dlo && hi === dhi) continue;
    params.set(rangeKey(col), lo == null && hi == null ? "any"
      : `${lo == null ? "" : showNumber(lo)}~${hi == null ? "" : showNumber(hi)}`);
  }
  if (state.county) params.set("c", state.county);
  if (state.compare.length) params.set("cmp", state.compare.join(","));
  const hash = params.toString().replaceAll("%7E", "~");
  history.replaceState(null, "", hash ? `#${hash}` : location.pathname + location.search);
}

const isNarrowed = ([lo, hi] = []) => lo != null || hi != null;
const activeFilters = (state) =>
  Object.values(state.ranges).filter(isNarrowed).length + (state.st ? 1 : 0) + (state.reliable ? 1 : 0);

// ---- controls --------------------------------------------------------------

function buildControls(states, counties, onRange) {
  const metricSelect = $("#metric");
  for (const [heading, keys] of METRIC_GROUPS) {
    const group = document.createElement("optgroup");
    group.label = heading;
    for (const key of keys) group.append(new Option(METRICS[key].label, key));
    metricSelect.append(group);
  }

  const stateSelect = $("#state");
  stateSelect.append(new Option("All states", ""));
  for (const s of states) stateSelect.append(new Option(s.name, s.state_fips));

  // One slider per screening measure, from its lowest value to its highest.
  const sliders = new Map();
  const box = $("#filters");
  for (const f of FILTERS) {
    const metric = METRICS[f.col];
    const slider = createRangeSlider({
      label: metric.label, fmt: metric.fmt, onChange: (range) => onRange(f.col, range),
    });
    slider.setValues(counties.map((c) => c[f.col]));
    box.append(slider.el);
    sliders.set(f.col, slider);
  }
  return sliders;
}

// The slider under "Color the map by": the measure on the map, its track in
// the map's colours. Rebuilt when the measure changes.
function metricSlider(metric, counties, onRange) {
  const slider = createRangeSlider({
    label: METRICS[metric].label, fmt: METRICS[metric].fmt, banded: true,
    onChange: (range) => onRange(metric, range),
  });
  slider.setValues(counties.map((c) => c[metric]));
  $("#metric-range").replaceChildren(slider.el);
  return slider;
}

function syncControls(state, meta, sliders, mapSlider) {
  $("#metric").value = state.metric;
  // The first sentence explains the measure; the rest waits behind "More".
  const [first, rest] = splitNote(noteFor(state.metric, meta));
  $("#metric-note").textContent = first;
  $("#metric-note-rest").textContent = rest;
  $("#metric-more").hidden = !rest;
  const open = $("#metric-more").getAttribute("aria-expanded") === "true";
  $("#metric-note-rest").hidden = !rest || !open;
  $("#tax-caveat").hidden = !TAX_METRICS.includes(state.metric);
  $("#state").value = state.st;
  $("#reliable").checked = state.reliable;
  for (const [col, slider] of sliders) slider.set(state.ranges[col] ?? [null, null]);
  mapSlider.set(state.ranges[state.metric] ?? [null, null]);
  const n = activeFilters(state);
  $("#filter-count").textContent = n ? `${n} filter${n === 1 ? "" : "s"} on` : "no filters on";

  // The switch between a two-sided measure's gains map and its losses map.
  const sides = METRICS[state.metric].sides;
  $("#side-switch").hidden = !sides;
  if (sides) {
    for (const button of document.querySelectorAll("#side-switch button")) {
      const side = button.dataset.side;
      button.querySelector(".side-text").textContent = sides[side].tab;
      button.setAttribute("aria-pressed", String(side === state.side));
    }
  }
}

// Headline numbers for whatever the filters currently let through.
function renderSummary(rows, all, metricKey) {
  const metric = METRICS[metricKey];
  const tiles = [
    ["Counties on the list", format(rows.length, "int"), `out of ${format(all.length, "int")}`],
    ["People living there", format(rows.reduce((sum, r) => sum + (r.population ?? 0), 0), "compact"),
      `out of ${format(all.reduce((sum, r) => sum + (r.population ?? 0), 0), "compact")}`],
    [metric.label, format(data.median(rows.map((r) => r[metricKey])), metric.fmt),
      `typical on the list · all US ${format(data.median(all.map((r) => r[metricKey])), metric.fmt)}`],
  ];
  if (metricKey !== "gross_rent_yield") {
    tiles.push([METRICS.gross_rent_yield.label, format(data.median(rows.map((r) => r.gross_rent_yield)), "pct1"),
      `typical on the list · all US ${format(data.median(all.map((r) => r.gross_rent_yield)), "pct1")}`]);
  }
  const box = $("#summary");
  box.replaceChildren();
  for (const [label, value, sub] of tiles) {
    const tile = node("div", "stat");
    tile.append(node("div", "stat-label", label), node("div", "stat-value", value), node("div", "stat-sub", sub));
    box.append(tile);
  }
}

// ---- the ten biggest gains or losses ---------------------------------------

const countText = (n) => `${n > 0 ? "+" : MINUS}${aboutPeople(n)}`;

function renderRanking(rows, state, meta, onPick) {
  const metric = METRICS[state.metric];
  const box = $("#ranking");
  if (!metric.sides || !metric.count) {
    box.hidden = true;
    return [];
  }
  box.hidden = false;
  const unit = metric.countUnit ?? "people";
  const top = data.biggestChanges(rows, state.metric, state.side, state.rankBy, TOP);
  $("#ranking-title").textContent = withPeriods(metric.sides[state.side].rank, meta);
  for (const button of box.querySelectorAll(".segmented button")) {
    button.setAttribute("aria-pressed", String(button.dataset.by === state.rankBy));
    if (button.dataset.by === "people") button.textContent = `In ${unit}`;
  }

  const byShare = state.rankBy === "share";
  const sizeOf = (r) => Math.abs(byShare ? r[state.metric] : r[metric.count]);
  // One decimal more than the map, so a county that lost a few hundred
  // people out of many shows "−0.3%", not "0%".
  const shareFmt = { pct0s: "pct1s", pct1s: "pct1s" }[metric.fmt] ?? metric.fmt;
  const shareText = (r) => format(r[state.metric], shareFmt);
  const most = Math.max(1e-9, ...top.map(sizeOf));
  const list = $("#ranking-list");
  list.replaceChildren();
  for (const r of top) {
    const item = node("li");
    const button = node("button", "rk-row");
    button.type = "button";
    // With one state shown, its name after every county would only repeat.
    const name = node("span", "rk-name", state.st ? r.name.replace(/, [^,]+$/, "") : r.name);
    const city = mainPlace(r);
    if (city) name.append(node("small", null, city));
    const bar = node("span", "rk-bar");
    const fill = node("span", `rk-fill ${state.side}`);
    fill.style.width = `${(100 * sizeOf(r)) / most}%`;
    bar.append(fill);
    const [main, other] = byShare ? [shareText(r), countText(r[metric.count])] : [countText(r[metric.count]), shareText(r)];
    const figures = node("span", "rk-figures");
    figures.append(node("strong", null, main), node("small", null, other));
    button.append(name, bar, figures);
    button.addEventListener("click", () => onPick(r.geoid));
    item.append(button);
    list.append(item);
  }
  $("#ranking-empty").hidden = top.length > 0;
  $("#ranking-empty").textContent = `No county on your list ${state.side === "gain" ? "gained" : "lost"} ${unit} on this measure.`;

  // What the map circles: the same counties, the circle sized by the ranking.
  return top.map((r) => ({
    geoid: r.geoid,
    size: byShare ? r[state.metric] : r[metric.count],
    text: byShare ? shareText(r) : countText(r[metric.count]),
  }));
}

// ---- downtowns ---------------------------------------------------------------

// The downtowns of a state's main cities, biggest city first, with how
// crowded each is and how that changed.
function renderDowntowns(list, years, onShow) {
  const card = $("#downtown-card");
  card.hidden = !list.length;
  if (!list.length) return;
  const items = list.map((d) => {
    const box = node("div", "downtown");
    const head = node("div", "dt-head");
    const show = node("button", "link-button", "Show");
    show.type = "button";
    show.setAttribute("aria-label", `Zoom the map to downtown ${d.city}`);
    show.addEventListener("click", () => onShow(d.id));
    head.append(node("span", "dt-dot"), node("strong", null, `Downtown ${d.city}`), show);

    const values = d.people_per_sqmi;
    const latest = values[values.length - 1];
    const figure = node("div", "dt-figure", format(latest, "int"));
    figure.append(node("small", null, ` people per sq mi, ${period(years[years.length - 1])}`));
    const change = node("div", `dt-change ${d.density_change_sure ? (d.density_change > 0 ? "up" : "down") : "same"}`,
      d.density_change_sure
        ? `${format(d.density_change, "pct0s")} since ${period(years[0])}`
        : `About the same as in ${period(years[0])}`);

    // One bar per survey period, all on one scale.
    const bars = node("div", "dt-bars");
    const top = Math.max(...values);
    values.forEach((v, i) => {
      const col = node("div", "dt-col");
      col.title = `${period(years[i])}: ${format(v, "int")} people per square mile`;
      const room = node("div", "dt-room");
      const bar = node("div", "dt-bar");
      bar.style.height = `${Math.max(4, (100 * v) / top)}%`;
      room.append(bar);
      col.append(room, node("span", null, period(years[i]).replace(/^20/, "’")));
      bars.append(col);
    });
    box.append(head, figure, change, bars);
    return box;
  });
  $("#downtown-list").replaceChildren(...items);
}

// ---- place search ----------------------------------------------------------

// "Find a county or city": every county, labelled with its biggest city, and
// every other city or town of 10,000 people, labelled with its county.
// Cities load the first time the box gets focus.
function setUpSearch(counties, countiesById, onPick) {
  const input = $("#place-search");
  const list = $("#place-names");
  const choices = new Map();
  const add = (label, geoid) => {
    if (choices.has(label)) return;
    choices.set(label, geoid);
    list.append(new Option(label));
  };
  for (const c of counties) {
    choices.set(c.name, c.geoid); // typing the plain county name also works
    add(c.main_place ? `${c.name} (${c.main_place})` : c.name, c.geoid);
  }
  let loaded = false;
  input.addEventListener("focus", async () => {
    if (loaded) return;
    loaded = true;
    try {
      for (const p of await data.loadPlaces()) {
        const county = countiesById.get(p.geoid);
        if (!county || county.main_place === p.name) continue;
        add(`${p.name}, ${county.state_name} (in ${county.county_name})`, p.geoid);
      }
    } catch (error) {
      console.error(error); // counties still work without the city list
    }
  });
  input.addEventListener("change", () => {
    const geoid = choices.get(input.value.trim());
    if (!geoid) return;
    input.value = "";
    input.blur();
    onPick(geoid);
  });
}

// ---- first-visit introduction ----------------------------------------------

// Shown until the reader hides it; remembered in this browser only.
function setUpIntro() {
  const intro = $("#intro");
  const remember = (hidden) => {
    try { localStorage.setItem("intro-hidden", hidden ? "1" : "0"); } catch { /* private mode */ }
  };
  let dismissed = false;
  try { dismissed = localStorage.getItem("intro-hidden") === "1"; } catch { /* private mode */ }
  // A link to one county should open on that county, not on the introduction.
  const linksToCounty = /(^|[#&])c=\d{5}/.test(location.hash);
  intro.hidden = dismissed || linksToCounty;
  $("#intro-close").addEventListener("click", () => {
    intro.hidden = true;
    remember(true);
    $("#metric").focus();
  });
  $("#intro-open").addEventListener("click", () => {
    intro.hidden = false;
    remember(false);
    intro.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

// ---- main ------------------------------------------------------------------

async function main() {
  const status = $("#status");
  setUpIntro();
  let state = readHash();

  const [counties, states, meta, downtownData] = await Promise.all([
    data.loadCounties(), data.loadStates(), data.loadMeta(),
    // The page works without the downtowns, so a failure here is not fatal.
    data.loadDowntowns().catch((error) => {
      console.error(error);
      return { years: [], downtowns: [] };
    }),
  ]);
  const countiesById = new Map(counties.map((c) => [c.geoid, c]));
  const downtowns = downtownData.downtowns;

  const setRange = (col, range) => update({ ranges: { ...state.ranges, [col]: range } });
  const sliders = buildControls(states, counties, setRange);
  let mapSlider = metricSlider(state.metric, counties, setRange);

  const names = $("#county-names");
  for (const c of counties) names.append(new Option(c.name));
  $("#vintage").textContent =
    `Data: Census Bureau American Community Survey, ${period(meta.latest_year)} average; ` +
    `building permits ${meta.permit_years[0]}–${meta.permit_years[1]}; ` +
    `migration estimates July ${meta.migration_years[0]} to July ${meta.migration_years[1]}; ` +
    `IRS moves ${meta.irs_years[0]}–${meta.irs_years[1]}. Last updated ${meta.built}.`;
  $("#growth-span").textContent =
    `${meta.latest_year - meta.first_year}-year totals (${period(meta.first_year)} to ${period(meta.latest_year)})`;

  const select = (geoid) => update({ county: geoid, compare: [] });

  const map = await createMap({
    container: $("#map"),
    legend: $("#legend"),
    tooltip: $("#map-tooltip"),
    counties,
    onSelect: select,
    loadFlows: data.flows,
    meta,
  });
  setUpSearch(counties, countiesById, select);

  // Arrows are drawn on the gains map everywhere, and on the losses map for
  // one state or county.
  const arrowsAvailable = (s) => Boolean(METRICS[s.metric].arrows) && (s.side === "gain" || Boolean(s.st || s.county));

  const animations = createAnimations({
    map,
    meta,
    counties,
    loadFlows: data.flows,
    loadMovie: data.loadMovie,
    loadTrends: data.trends,
    // Drawing the moves needs a moving measure on the map, arrows showing.
    onNeedArrows: () => {
      if (arrowsAvailable(state) && !state.hideArrows) return;
      const metric = METRICS[state.metric].arrows ? state.metric : "net_migration_rate";
      update({ metric, side: "gain", sort: metric, dir: firstDirection(metric), hideArrows: false });
    },
    onArrowsHidden: (hideArrows) => update({ hideArrows }),
  });

  const screener = createScreener({
    root: $("#results-panel"),
    countiesById,
    onSort: (sort, dir) => update({ sort, dir }),
    onSelect: select,
  });

  const profile = createProfile({
    root: $("#profile"),
    counties,
    states,
    meta,
    downtowns: downtownData,
    loadTrends: data.trends,
    loadFlows: data.flows,
    onClose: () => update({ county: "", compare: [] }),
    onCompare: (compare) => update({ compare }),
    onSelect: select,
    onShowMoves: () => {
      if (!METRICS[state.metric].arrows) {
        update({ metric: "net_migration_rate", sort: "net_migration_rate", dir: firstDirection("net_migration_rate") });
      }
      $("#map").scrollIntoView({ behavior: "smooth", block: "center" });
    },
    onShowDowntown: (id) => {
      map.zoomToDowntown(id);
      $("#map").scrollIntoView({ behavior: "smooth", block: "center" });
    },
  });

  let shown = {};

  function render() {
    writeHash(state);
    if (shown.metric !== state.metric) mapSlider = metricSlider(state.metric, counties, setRange);
    syncControls(state, meta, sliders, mapSlider);

    if (shown.metric !== state.metric || shown.side !== state.side) map.setMetric(state.metric, state.side);
    mapSlider.setColors(map.colorFor);
    if ((shown.hideArrows ?? false) !== state.hideArrows) map.setArrowsHidden(state.hideArrows);
    animations.syncArrows({ available: arrowsAvailable(state), arrowsHidden: state.hideArrows });

    const geoids = data.screen(counties, state.ranges, {
      state: state.st, sort: state.sort, dir: state.dir, reliableOnly: state.reliable,
    });
    const rows = geoids.map((g) => countiesById.get(g));
    map.setMatches(geoids.length === counties.length ? null : new Set(geoids));
    renderSummary(rows, counties, state.metric);
    const listed = state.reliable ? data.screen(counties, state.ranges, {
      state: state.st, sort: state.sort, dir: state.dir, reliableOnly: false,
    }) : geoids;
    const rough = listed.filter((g) => countiesById.get(g).low_reliability).length;
    $("#reliable-count").textContent = rough ? `(${format(rough, "int")} on the list)` : "(none on the list)";
    screener.render({ geoids, metric: state.metric, sort: state.sort, dir: state.dir, selected: state.county });

    const inProfile = Boolean(state.county);
    $("#results-panel").hidden = inProfile;
    $("#profile").hidden = !inProfile;

    if (shown.county !== state.county) {
      map.select(state.county || null, data.tracts).catch((error) => {
        console.error(error);
        status.textContent = "Neighborhood detail could not be loaded for this state. The county figures still work.";
        status.hidden = false;
      });
    }
    // Picking a state frames it; leaving a profile returns to the state or country.
    if (!inProfile && (shown.st !== state.st || shown.county)) map.focusState(state.st);

    map.setHighlights(renderRanking(rows, state, meta, select));

    // A picked state's downtowns; with no state picked, the open county's own.
    const here = state.st ? downtowns.filter((d) => d.state_fips === state.st)
      : downtowns.filter((d) => d.county_geoid === state.county);
    map.setDowntowns(here);
    renderDowntowns(state.st ? here : [], downtownData.years, (id) => {
      map.zoomToDowntown(id);
      $("#map").scrollIntoView({ behavior: "smooth", block: "center" });
    });

    if (inProfile && (shown.county !== state.county || shown.compare !== state.compare.join())) {
      profile.render(state.county, state.compare);
      $("#profile").scrollIntoView({ behavior: "smooth", block: shown.county === undefined ? "start" : "nearest" });
    }

    shown = { metric: state.metric, side: state.side, st: state.st, county: state.county,
      compare: state.compare.join(), hideArrows: state.hideArrows };
  }

  function update(patch) {
    state = { ...state, ...patch };
    render();
  }

  // ---- events ----
  $("#metric").addEventListener("change", (e) =>
    update({ metric: e.target.value, sort: e.target.value, dir: firstDirection(e.target.value) }));
  $("#state").addEventListener("change", (e) => update({ st: e.target.value, county: "", compare: [] }));
  $("#reliable").addEventListener("change", (e) => update({ reliable: e.target.checked }));
  for (const button of document.querySelectorAll("#side-switch button")) {
    button.addEventListener("click", () => update({ side: button.dataset.side }));
  }
  for (const button of document.querySelectorAll("#ranking .segmented button")) {
    button.addEventListener("click", () => update({ rankBy: button.dataset.by }));
  }
  $("#reset").addEventListener("click", () => {
    document.activeElement?.blur();
    update({ ranges: { ...DEFAULT_RANGES }, st: "", reliable: false,
      sort: state.metric, dir: firstDirection(state.metric), county: "", compare: [] });
  });
  $("#metric-more").addEventListener("click", (e) => {
    const open = e.target.getAttribute("aria-expanded") !== "true";
    e.target.setAttribute("aria-expanded", String(open));
    e.target.textContent = open ? "Less" : "More";
    $("#metric-note-rest").hidden = !open;
  });
  window.addEventListener("hashchange", () => { state = readHash(); render(); });

  render();
  status.hidden = true;
  document.body.classList.add("ready");
}

main().catch((error) => {
  console.error(error);
  const status = $("#status");
  status.textContent = `Sorry, the data did not load (${error.message}). Try reloading the page.`;
  status.classList.add("error");
  status.hidden = false;
});
