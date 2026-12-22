// The choropleth: counties nationally, tracts for the state of the selected
// county, arrows for where people moved, and two animations: the biggest moves
// drawn one at a time, and movies that step the map through the years.
import { METRICS, aboutPeople, flagsFor, format, mainPlace } from "./metrics.js";

const BASEMAPS = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};

// City and town names: bright yellow with a dark outline, readable over any
// colour of the map in either theme.
const CITY_LABELS = /^(label_city|label_city_capital|label_town|place_city|place_city_large|place_town)$/;
const CITY_TEXT = { color: "#ffd60a", halo: "#141414" };

// One blue ramp, light to dark. On a dark surface the anchor flips so the
// lowest class still recedes toward the background.
const RAMP = ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#1c5cab", "#0d366b"];
const CLASSES = RAMP.length;

// Two-sided scale for metrics where zero divides losing from gaining: three
// reds below zero, three blues above, palest next to zero (on a dark surface,
// dimmest next to zero). Red and blue steps share their lightness, and every
// pair across zero passes the colour-blindness checks of the dataviz skill's
// validator.
const DIVERGING = {
  light: { loss: ["#721c1d", "#d04947", "#ee9b94"], gain: ["#84b9f3", "#257de0", "#0e3d7e"] },
  dark: { loss: ["#ee9b94", "#e3726b", "#af3535"], gain: ["#1b64be", "#519ced", "#84b9f3"] },
};
// Arrow colours: moving in matches gains, moving out matches losses.
const ARROW = {
  light: { gain: "#257de0", loss: "#d04947" },
  dark: { gain: "#519ced", loss: "#e3726b" },
};
// One colour per arrow when they are drawn one at a time: the dataviz skill's
// eight categorical slots, in their fixed order. Past eight, colours stop
// being told apart, so the animation draws the eight biggest moves.
const SERIES = {
  light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
  dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"],
};
const ARROW_LIMIT = { states: 15, state: 10 };
// Arrow width in pixels: in proportion to the people moving, from the
// thinnest a line can be and still be seen, to the biggest move shown.
const WIDTH = { min: 1, max: 12 };
const SEQUENCE = { grow: 900, pause: 450, still: 900 }; // milliseconds

const US_BOUNDS = [[-125, 24], [-66.5, 50]]; // the contiguous states
// Alaska's islands cross the 180th meridian, so its computed box wraps the globe.
const STATE_BOUNDS = { "02": [[-170, 52], [-130, 71.5]] };

const dataUrl = (path) => new URL(`data/${path}`, document.baseURI).href;
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
const calmQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const theme = () => (darkQuery.matches ? "dark" : "light");
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MINUS = "\u2212";

// Quantile class breaks, with duplicates dropped so heavily tied metrics
// (many counties permit zero homes) still give strictly rising steps.
export function quantileBreaks(values) {
  const sorted = values.filter((v) => v != null && !Number.isNaN(v)).sort((a, b) => a - b);
  if (!sorted.length) return [];
  const breaks = [];
  for (let i = 1; i < CLASSES; i++) {
    const value = sorted[Math.floor((i / CLASSES) * (sorted.length - 1))];
    if (value > sorted[0] && value > (breaks[breaks.length - 1] ?? -Infinity)) breaks.push(value);
  }
  return breaks;
}

// Breaks for a two-sided scale: zero, plus the values a third and two thirds
// of the way through each side, so each side splits into three equal groups.
// Returns colours for every class: { breaks, colors }, colors one longer.
export function divergingScale(values, palette = DIVERGING[theme()]) {
  const sorted = values.filter((v) => v != null && !Number.isNaN(v)).sort((a, b) => a - b);
  const below = sorted.filter((v) => v < 0);
  const above = sorted.filter((v) => v >= 0);
  // A cut must really split its side: above the side's smallest value, and new.
  const cuts = (side, limit) => [side[Math.floor(side.length / 3)], side[Math.floor((2 * side.length) / 3)]]
    .filter((v, i, all) => v > side[0] && v < limit && all.indexOf(v) === i);
  const breaks = [];
  const colors = [];
  if (below.length) {
    const inner = cuts(below, 0);
    colors.push(...palette.loss.slice(palette.loss.length - (inner.length + 1)));
    breaks.push(...inner);
  }
  if (below.length && above.length) breaks.push(0);
  if (above.length) {
    const inner = cuts(above, Infinity);
    colors.push(...palette.gain.slice(0, inner.length + 1));
    breaks.push(...inner);
  }
  return { breaks, colors };
}

function rampFor(count) {
  const ramp = darkQuery.matches ? [...RAMP].reverse() : RAMP;
  if (count >= CLASSES) return ramp;
  // Fewer classes than colours: spread the picks across the whole ramp.
  return Array.from({ length: count }, (_, i) =>
    ramp[Math.round((i * (CLASSES - 1)) / Math.max(1, count - 1))]);
}

function scaleFor(values, diverging) {
  if (diverging) return divergingScale(values);
  const breaks = quantileBreaks(values);
  return { breaks, colors: rampFor(breaks.length + 1) };
}

// Width of an arrow carrying `people`, when the biggest one shown carries `most`.
export const arrowWidth = (people, most) =>
  WIDTH.min + (WIDTH.max - WIDTH.min) * Math.min(1, people / Math.max(1, most));

// "+72,000", "−2,100" or, with no side to take, "72,000".
export function arrowLabel(people, sign) {
  const n = aboutPeople(people);
  return sign > 0 ? `+${n}` : sign < 0 ? `${MINUS}${n}` : n;
}

function brightenCityLabels(style) {
  for (const layer of style.layers ?? []) {
    if (layer.type !== "symbol" || !CITY_LABELS.test(layer.id)) continue;
    layer.layout = { ...layer.layout, "text-font": ["Noto Sans Bold"] };
    layer.paint = {
      ...layer.paint,
      "text-color": CITY_TEXT.color,
      "text-halo-color": CITY_TEXT.halo,
      "text-halo-width": 1.6,
      "text-halo-blur": 0.3,
    };
  }
  return style;
}

async function loadStyle() {
  const background = { id: "background", type: "background", paint: { "background-color": css("--page") } };
  try {
    const response = await fetch(darkQuery.matches ? BASEMAPS.dark : BASEMAPS.light);
    if (!response.ok) throw new Error(response.status);
    return brightenCityLabels(await response.json());
  } catch {
    // No basemap (offline, or the tile host is down): the choropleth still works.
    return { version: 8, sources: {}, layers: [background] };
  }
}

function withProperties(geojson, rowsById) {
  for (const feature of geojson.features) {
    const row = rowsById.get(feature.properties.geoid);
    if (!row) continue;
    for (const [key, value] of Object.entries(row)) {
      // Leave nulls off so the paint expression can test for presence.
      if (value !== null && value !== undefined) feature.properties[key] = value;
    }
  }
  return geojson;
}

const div = (className, text) => {
  const el = document.createElement("div");
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

export async function createMap({ container, legend, tooltip, counties, onSelect, loadFlows, meta }) {
  const countiesById = new Map(counties.map((c) => [c.geoid, c]));
  const countyGeo = withProperties(await (await fetch(dataUrl("geo/counties.geojson"))).json(), countiesById);
  const tractCache = new Map();

  const stateNames = new Map(counties.map((c) => [c.state_fips, c.state_name]));

  const state = {
    metric: "net_migration_rate",
    breaks: [],
    colors: [],
    focusState: "",    // the state picked under "Show one state"
    arrowToken: 0,     // bumped by every arrow redraw, so stale ones give up
    arrowsHidden: false,
    mode: "normal",    // "normal", "sequence" (one at a time) or "movie"
    movie: null,       // { def, scale, frame } while a movie is on
    matches: null,     // Set of geoids passing the screener, or null for all
    selected: null,    // county geoid
    tractState: null,  // state fips whose tracts are on the map
    tractRows: new Map(),
  };
  let modeEnded = () => {};
  let legendMoreOpen = false;

  const map = new maplibregl.Map({
    container,
    style: await loadStyle(),
    bounds: US_BOUNDS,
    fitBoundsOptions: { padding: 20 },
    minZoom: 2,
    maxZoom: 13,
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  map.dragRotate.disable();
  map.touchZoomRotate.disableRotation();

  const tractsOn = () => state.mode === "normal" && state.tractState && METRICS[state.metric].tract !== false;
  const glyphs = () => Boolean(map.getStyle()?.glyphs);

  // Class breaks and colours for the current metric (or movie), and theme.
  function computeScale() {
    Object.assign(state, scaleFor(counties.map((c) => c[state.metric]), METRICS[state.metric].diverging));
    if (state.movie) state.movie.scale = scaleFor(state.movie.def.pooled, state.movie.def.diverging);
  }

  function fillColor() {
    const movie = state.mode === "movie";
    const { breaks, colors } = movie ? state.movie.scale : state;
    const value = movie ? ["to-number", ["feature-state", "mv"], 0] : ["get", state.metric];
    const has = movie ? ["==", ["typeof", ["feature-state", "mv"]], "number"] : ["has", state.metric];
    const steps = ["step", value, colors[0]];
    breaks.forEach((b, i) => steps.push(b, colors[i + 1]));
    return ["case", has, breaks.length ? steps : colors[0], css("--no-data")];
  }

  function fillOpacity() {
    if (state.mode === "movie") return 0.9;
    const dimmed = ["boolean", ["feature-state", "dimmed"], false];
    // Drawing one at a time: the colours step back so the arrows stand out.
    if (state.mode === "sequence") return ["case", dimmed, 0.04, 0.3];
    return ["case", dimmed, 0.07, 0.9];
  }

  function addLayers() {
    // Draw under the basemap's labels so place names stay readable.
    const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol")?.id;

    map.addSource("counties", { type: "geojson", data: countyGeo, promoteId: "geoid" });
    map.addSource("tracts", { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "geoid" });

    map.addLayer({ id: "county-fill", type: "fill", source: "counties", paint: {} }, firstLabel);
    map.addLayer({ id: "tract-fill", type: "fill", source: "tracts", paint: {} }, firstLabel);
    // Hairlines in the surface colour separate neighbours without adding ink.
    map.addLayer({
      id: "tract-line", type: "line", source: "tracts", minzoom: 8,
      paint: { "line-color": css("--surface"), "line-width": 0.5 },
    }, firstLabel);
    map.addLayer({
      id: "county-line", type: "line", source: "counties",
      paint: { "line-color": css("--surface"), "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.2, 8, 1.2] },
    }, firstLabel);
    map.addLayer({
      id: "county-selected", type: "line", source: "counties",
      filter: ["==", ["get", "geoid"], state.selected ?? ""],
      paint: { "line-color": css("--text"), "line-width": 2.5 },
    });
    addArrowLayers();
    repaint();
    applyMatches();
    if (state.movie?.frame) paintFrame(state.movie.frame);
  }

  function repaint() {
    if (!map.getLayer("county-fill")) return;
    const color = fillColor();
    map.setPaintProperty("county-fill", "fill-color", color);
    map.setPaintProperty("county-fill", "fill-opacity", fillOpacity());
    map.setPaintProperty("tract-fill", "fill-color", color);
    map.setPaintProperty("tract-fill", "fill-opacity", 0.9);
    // A movie coloured by state keeps county borders faint.
    map.setPaintProperty("county-line", "line-opacity", state.movie?.def.level === "state" ? 0.2 : 1);

    // Where tracts are showing, the counties underneath step aside.
    map.setLayoutProperty("tract-fill", "visibility", tractsOn() ? "visible" : "none");
    map.setLayoutProperty("tract-line", "visibility", tractsOn() ? "visible" : "none");
    map.setFilter("county-fill", tractsOn() ? ["!=", ["get", "state_fips"], state.tractState] : null);
    map.setFilter("county-selected", ["==", ["get", "geoid"], state.selected ?? ""]);
    renderLegend();
  }

  function applyMatches() {
    renderLegend();
    if (!map.getSource("counties")) return;
    for (const county of counties) {
      map.setFeatureState({ source: "counties", id: county.geoid },
        { dimmed: state.matches !== null && !state.matches.has(county.geoid) });
    }
  }

  // ---- legend ----------------------------------------------------------------
  //
  // Kept short: what the colours and arrows mean. The rest sits under "More",
  // for whoever wants it.

  function colorBar({ breaks, colors }, fmt, poles) {
    const bar = div("legend-bar");
    const ticks = div("legend-ticks");
    colors.forEach((color, i) => {
      const step = div("legend-step");
      step.style.background = color;
      bar.append(step);
      if (i < breaks.length) {
        const tick = div("legend-tick", format(breaks[i], fmt));
        tick.style.left = `${((i + 1) / colors.length) * 100}%`;
        ticks.append(tick);
      }
    });
    const parts = [bar, ticks];
    if (poles) {
      const row = div("legend-poles");
      row.append(div("legend-pole", `◀ ${poles[0]}`), div("legend-pole", `${poles[1]} ▶`));
      parts.push(row);
    }
    return parts;
  }

  function swatchRow(swatchClass, color, label) {
    const row = div("legend-row");
    const swatch = document.createElement("span");
    swatch.className = swatchClass;
    swatch.style.background = color;
    row.append(swatch, label instanceof Node ? label : document.createTextNode(label));
    return row;
  }

  // Three sample widths, so a reader can put a number on any arrow's thickness.
  function widthKey(most, color) {
    const key = div("width-key");
    key.append(div("width-key-title", "Thicker arrow, more people:"));
    const samples = div("width-samples");
    for (const share of [1, 0.5, 0.15]) {
      const sample = div("width-sample");
      const line = div("width-line");
      line.style.height = `${arrowWidth(share * most, most)}px`;
      line.style.background = color;
      sample.append(line, div("width-label", aboutPeople(share * most)));
      samples.append(sample);
    }
    key.append(samples);
    return key;
  }

  function moreBox(...children) {
    const more = document.createElement("details");
    more.className = "legend-more";
    more.open = legendMoreOpen;
    more.addEventListener("toggle", () => { legendMoreOpen = more.open; });
    const summary = document.createElement("summary");
    summary.textContent = "More";
    more.append(summary, ...children);
    return more;
  }

  function renderLegend() {
    const parts = [];
    const noData = swatchRow("swatch", css("--no-data"), "No data");

    if (state.mode === "movie") {
      const { def, scale, frame } = state.movie;
      parts.push(div("legend-title", def.title), ...colorBar(scale, def.fmt, def.diverging ? def.poles : null));
      if (frame?.arrows?.length) {
        parts.push(swatchRow("swatch line", css("--text"), frame.arrowText));
        parts.push(widthKey(def.arrowMax, css("--text")));
      }
      parts.push(moreBox(noData, div("legend-note", def.note)));
    } else if (state.mode === "sequence") {
      parts.push(div("legend-title", "The biggest moves, one at a time"));
      const list = document.createElement("ol");
      list.className = "legend-list";
      arrowView.features.slice(0, arrowView.shown).forEach((f) => {
        const item = document.createElement("li");
        const swatch = document.createElement("span");
        swatch.className = "swatch line";
        swatch.style.background = f.color;
        const text = document.createElement("span");
        const figure = document.createElement("strong");
        figure.textContent = f.label;
        text.append(`${f.route} `, figure);
        item.append(swatch, text);
        list.append(item);
      });
      parts.push(list);
      if (arrowView.features.length) parts.push(widthKey(arrowView.most, css("--text")));
      parts.push(moreBox(div("legend-note",
        `Each arrow points the way more people went, and its number is how many more went that way ` +
        `than came back, ${years()}. The map's colors are faded so the arrows stand out.`)));
    } else {
      const metric = METRICS[state.metric];
      parts.push(div("legend-title", metric.label),
        ...colorBar(state, metric.fmt, metric.diverging ? metric.poles : null));
      // Counties the filters leave out are drawn almost transparent; say so.
      if (state.matches !== null) {
        parts.push(swatchRow("swatch faded", state.colors[Math.floor(state.colors.length / 2)],
          "Faded: not on your list"));
      }
      const rows = arrowLegend();
      for (const [color, text, dated] of rows) {
        const label = document.createElement("span");
        label.textContent = text;
        // Keep "2022–24" in one piece when the line wraps.
        if (dated && meta.irs_years) {
          const when = document.createElement("span");
          when.className = "nowrap";
          when.textContent = years();
          label.append(", ", when);
        }
        parts.push(swatchRow("swatch line", color, label));
      }
      if (arrowView.features.length) parts.push(widthKey(arrowView.most, rows[0]?.[0] ?? css("--text")));
      parts.push(moreBox(noData, div("legend-note",
        state.tractState && metric.tract === false
          ? "Whole counties only: there is no neighborhood figure for this."
          : tractsOn() ? "Neighborhoods use the same color scale as counties."
          : metric.diverging ? "Each side of zero is split into three groups of about the same number of counties."
          : "Each color band holds about a sixth of counties.")));
    }
    legend.replaceChildren(...parts);
  }

  // ---- migration arrows ----------------------------------------------------
  //
  // Shown while the map is coloured by a migration measure, unless hidden.
  // With no county open: the biggest moves between states, or into and out of
  // the state picked under "Show one state". With a county open: its biggest
  // moves. Each arrow is one pair of places, pointing the way more people
  // went; its width is in proportion to the number of people, and its label
  // gives that number.

  const EMPTY = { type: "FeatureCollection", features: [] };
  const arrowsOn = () => Boolean(METRICS[state.metric].arrows) && !state.arrowsHidden;
  const arrowTheme = () => ARROW[theme()];
  // What is drawn now: { kind, features, most, shown }. Kinds: "county",
  // "state", "states", "sequence", "movie".
  let arrowView = { kind: null, features: [], most: 1 };

  function arrowImage(color) {
    // A triangle pointing up (north), drawn at twice the size for sharp edges.
    const size = 40;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.beginPath();
    ctx.moveTo(size / 2, 4);
    ctx.lineTo(size - 6, size - 6);
    ctx.lineTo(6, size - 6);
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = css("--surface");
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
    return ctx.getImageData(0, 0, size, size);
  }

  function arrowColors() {
    const colors = { gain: arrowTheme().gain, loss: arrowTheme().loss, ink: css("--text") };
    SERIES[theme()].forEach((color, i) => { colors[`s${i}`] = color; });
    return colors;
  }

  function addArrowLayers() {
    const colors = arrowColors();
    for (const [name, color] of Object.entries(colors)) {
      const id = `arrow-${name}`;
      if (map.hasImage(id)) map.removeImage(id);
      map.addImage(id, arrowImage(color), { pixelRatio: 2 });
    }
    map.addSource("arrows", { type: "geojson", data: EMPTY });
    map.addSource("arrow-heads", { type: "geojson", data: EMPTY });
    map.addSource("arrow-labels", { type: "geojson", data: EMPTY });
    const color = ["match", ["get", "kind"], ...Object.entries(colors).flat(), colors.ink];
    // A casing in the surface colour keeps each arrow readable over any fill.
    map.addLayer({
      id: "arrow-casing", type: "line", source: "arrows",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": css("--surface"), "line-width": ["+", ["get", "width"], 3], "line-opacity": 0.9 },
    });
    map.addLayer({
      id: "arrow-line", type: "line", source: "arrows",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": color, "line-width": ["get", "width"], "line-opacity": 0.9 },
    });
    // Wide and invisible: makes a thin arrow easy to hover.
    map.addLayer({
      id: "arrow-hit", type: "line", source: "arrows",
      paint: { "line-color": "#000", "line-width": ["+", ["get", "width"], 10], "line-opacity": 0 },
    });
    map.addLayer({
      id: "arrow-head", type: "symbol", source: "arrow-heads",
      layout: {
        "icon-image": ["concat", "arrow-", ["get", "kind"]],
        "icon-size": ["get", "size"],
        "icon-rotate": ["get", "bearing"],
        "icon-rotation-alignment": "map",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });
    // The number on each arrow. Where labels would collide the bigger move
    // keeps its label; zooming in brings the others back.
    if (glyphs()) {
      map.addLayer({
        id: "arrow-label", type: "symbol", source: "arrow-labels",
        layout: {
          "text-field": ["get", "label"],
          "text-font": ["Noto Sans Bold"],
          "text-size": 12,
          "symbol-sort-key": ["-", 0, ["get", "people"]],
          "text-padding": 2,
        },
        paint: { "text-color": css("--text"), "text-halo-color": css("--surface"), "text-halo-width": 2 },
      });
    }
    drawArrows(arrowView.features, { most: arrowView.most });
  }

  // Web Mercator, so curves look the same as the map's own lines.
  const toXY = ([lon, lat]) => [lon, (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))];
  const toLonLat = ([x, y]) => [x, (360 / Math.PI) * Math.atan(Math.exp((y * Math.PI) / 180)) - 90];

  // A gentle curve from a to b, bending to the right of the direction of
  // travel, so the two directions between one pair never overlap. Only the
  // first `progress` of it, for an arrow still being drawn.
  function curve(a, b, progress = 1) {
    const [x0, y0] = toXY(a);
    const [x1, y1] = toXY(b);
    const [dx, dy] = [x1 - x0, y1 - y0];
    const [cx, cy] = [(x0 + x1) / 2 + dy * 0.18, (y0 + y1) / 2 - dx * 0.18];
    const at = (t) => [
      (1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t ** 2 * x1,
      (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t ** 2 * y1,
    ];
    const steps = Math.max(1, Math.ceil(32 * progress));
    const points = Array.from({ length: steps + 1 }, (_, i) => at((i / steps) * progress));
    // The heading at the tip, in degrees clockwise from north.
    const [px, py] = points[points.length - 2];
    const [ex, ey] = points[points.length - 1];
    const bearing = (Math.atan2(ex - px, ey - py) * 180) / Math.PI;
    return { line: points.map(toLonLat), tip: toLonLat([ex, ey]), middle: toLonLat(at(0.5)), bearing };
  }

  // features: [{ from, to, people, kind, label, progress? }] with [lon, lat]
  // ends. `most` fixes the width scale, so widths can be compared across the
  // frames of a movie; by default the biggest arrow drawn sets it.
  function drawArrows(features, { most } = {}) {
    const sources = ["arrows", "arrow-heads", "arrow-labels"].map((id) => map.getSource(id));
    if (sources.some((s) => !s)) return;
    const top = most ?? Math.max(1, ...features.map((f) => f.people));
    const lines = [];
    const heads = [];
    const labels = [];
    features.forEach((f, i) => {
      const progress = f.progress ?? 1;
      if (progress <= 0) return;
      const share = Math.min(1, f.people / top);
      const { line, tip, middle, bearing } = curve(f.from, f.to, progress);
      lines.push({ type: "Feature", properties: { i, kind: f.kind, width: arrowWidth(f.people, top) },
        geometry: { type: "LineString", coordinates: line } });
      heads.push({ type: "Feature", properties: { i, kind: f.kind, bearing, size: 0.35 + 0.85 * share },
        geometry: { type: "Point", coordinates: tip } });
      if (progress === 1 && f.label) {
        labels.push({ type: "Feature", properties: { label: f.label, people: f.people },
          geometry: { type: "Point", coordinates: middle } });
      }
    });
    const [lineSource, headSource, labelSource] = sources;
    lineSource.setData({ type: "FeatureCollection", features: lines });
    headSource.setData({ type: "FeatureCollection", features: heads });
    labelSource.setData({ type: "FeatureCollection", features: labels });
  }

  const people = (n) => format(Math.round(n / 10) * 10, "int");
  const years = () => `${meta.irs_years[0]}–${String(meta.irs_years[1]).slice(2)}`;
  const shortName = (geoid) => countiesById.get(geoid)?.name.replace(/, [^,]+$/, "") ?? geoid;
  const named = (fips) => stateNames.get(fips) ?? fips;

  // Which arrows the current view calls for, biggest first.
  function arrowsFor(flows) {
    if (state.selected) {
      const here = flows.countyPoints[state.selected];
      const list = flows.byCounty.get(state.selected) ?? [];
      return list.filter((r) => flows.countyPoints[r.partner] && here).map((r) => {
        const inward = r.net > 0;
        const partner = countiesById.get(r.partner)?.name ?? r.partner;
        const name = countiesById.get(state.selected)?.name ?? state.selected;
        const route = `${inward ? shortName(r.partner) : shortName(state.selected)} → ` +
          `${inward ? shortName(state.selected) : shortName(r.partner)}`;
        return {
          from: inward ? flows.countyPoints[r.partner] : here,
          to: inward ? here : flows.countyPoints[r.partner],
          people: Math.abs(r.net),
          kind: inward ? "gain" : "loss",
          label: arrowLabel(Math.abs(r.net), inward ? 1 : -1),
          route,
          tip: [
            route,
            `${people(Math.abs(r.net))} more people moved this way than back, ${years()}`,
            `${people(r.people_in)} came to ${name} from ${partner}; ${people(r.people_out)} went the other way`,
          ],
        };
      });
    }
    const between = (r, kind, sign) => ({
      from: flows.statePoints[r.from_state],
      to: flows.statePoints[r.to_state],
      people: r.net,
      kind,
      label: arrowLabel(r.net, sign),
      route: `${named(r.from_state)} → ${named(r.to_state)}`,
      tip: [`${named(r.from_state)} → ${named(r.to_state)}`,
        `${people(r.net)} more people moved this way than back, ${years()}`,
        `${people(r.people_there)} moved this way; ${people(r.people_back)} went the other way`],
    });
    if (state.focusState) {
      const own = state.focusState;
      return flows.states
        .filter((r) => r.from_state === own || r.to_state === own)
        .slice(0, ARROW_LIMIT.state)
        .map((r) => between(r, r.to_state === own ? "gain" : "loss", r.to_state === own ? 1 : -1));
    }
    return flows.states.slice(0, ARROW_LIMIT.states).map((r) => between(r, "ink", 0));
  }

  const viewKind = () => (state.selected ? "county" : state.focusState ? "state" : "states");

  async function updateArrows({ fit = false } = {}) {
    const mine = ++state.arrowToken;
    if (state.mode !== "normal") return;
    if (!arrowsOn()) {
      arrowView = { kind: null, features: [], most: 1 };
      drawArrows([]);
      renderLegend();
      return;
    }
    const flows = await loadFlows();
    if (mine !== state.arrowToken) return; // the view changed while loading
    const features = arrowsFor(flows);
    arrowView = { kind: viewKind(), features, most: Math.max(1, ...features.map((f) => f.people)) };
    drawArrows(features);
    renderLegend();
    // Zoom out far enough to see where a county's or a state's movers went.
    if (fit && (state.selected || state.focusState)) fitArrows(features);
  }

  function fitArrows(features) {
    if (!features.length) return;
    const bounds = new maplibregl.LngLatBounds();
    for (const f of features) bounds.extend(f.from).extend(f.to);
    map.fitBounds(bounds, { padding: arrowPadding(), maxZoom: 9, duration: 600 });
  }

  // Keep what matters out from under the legend in the map's top-left
  // corner. On a narrow screen the legend spans most of the map, so leave it.
  function besideLegend(edge, gap) {
    const pad = { top: edge, right: edge, bottom: edge, left: edge };
    const box = legend.getBoundingClientRect();
    const frame = map.getContainer().getBoundingClientRect();
    if (box.width && box.width < frame.width / 2) pad.left = box.right - frame.left + gap;
    return pad;
  }
  const arrowPadding = () => besideLegend(50, 30);
  const countryPadding = () => besideLegend(20, 10);

  function arrowLegend() {
    const { gain, loss } = arrowTheme();
    // Only the colours actually drawn get a line in the legend.
    const has = (kind) => arrowView.features.some((f) => f.kind === kind);
    if (arrowView.kind === "county") {
      if (!arrowView.features.length) return [[css("--no-data"), "Too few moves recorded to draw"]];
      return [
        ...(has("gain") ? [[gain, "Moving here, on balance", true]] : []),
        ...(has("loss") ? [[loss, "Moving away, on balance", true]] : []),
      ];
    }
    if (arrowView.kind === "state") {
      const name = stateNames.get(state.focusState);
      return [
        ...(has("gain") ? [[gain, `Biggest moves into ${name}`, true]] : []),
        ...(has("loss") ? [[loss, `Biggest moves out of ${name}`, true]] : []),
      ];
    }
    if (arrowView.kind === "states") {
      return [[css("--text"), `The ${ARROW_LIMIT.states} biggest moves between states`, true]];
    }
    return [];
  }

  // ---- one at a time -------------------------------------------------------
  //
  // The biggest moves of the current view, drawn one after another, each in
  // its own colour, each growing from where people left to where they went.

  async function playSequence() {
    endMode({ quiet: true });
    const mine = ++state.arrowToken;
    state.mode = "sequence";
    const flows = await loadFlows();
    if (mine !== state.arrowToken) return;
    const colors = SERIES[theme()];
    const features = arrowsFor(flows).slice(0, colors.length)
      .map((f, i) => ({ ...f, kind: `s${i}`, color: colors[i], progress: 0 }));
    const most = Math.max(1, ...features.map((f) => f.people));
    arrowView = { kind: "sequence", features, most, shown: 0 };
    hideTooltip();
    repaint();
    drawArrows([], { most });
    const live = () => mine === state.arrowToken && state.mode === "sequence";
    for (const [i, f] of features.entries()) {
      if (!live()) return;
      arrowView.shown = i + 1;
      renderLegend();
      if (calmQuery.matches) {
        f.progress = 1;
        drawArrows(features, { most });
        await wait(SEQUENCE.still);
        continue;
      }
      const start = performance.now();
      await new Promise((resolve) => {
        const step = (now) => {
          if (!live()) return resolve();
          const t = Math.min(1, (now - start) / SEQUENCE.grow);
          f.progress = t === 1 ? 1 : 1 - (1 - t) ** 3; // quick start, gentle landing
          drawArrows(features, { most });
          if (t < 1) requestAnimationFrame(step); else resolve();
        };
        requestAnimationFrame(step);
      });
      await wait(SEQUENCE.pause);
    }
    if (live()) modeEnded("sequence-done");
  }

  // ---- movies --------------------------------------------------------------
  //
  // def: { title, short, fmt, diverging, poles, level ("county" or "state"),
  //        pooled (every value in every frame, for one fixed colour scale),
  //        note, arrowMax }
  // frame: { values (Map of geoid or state fips to value), label, arrows,
  //          arrowText }

  function paintFrame(frame) {
    if (!map.getSource("counties")) return;
    const byState = state.movie.def.level === "state";
    for (const c of counties) {
      const value = frame.values.get(byState ? c.state_fips : c.geoid);
      map.setFeatureState({ source: "counties", id: c.geoid }, { mv: value ?? null });
    }
    arrowView = { kind: "movie", features: frame.arrows ?? [], most: state.movie.def.arrowMax ?? 1 };
    drawArrows(arrowView.features, { most: arrowView.most });
  }

  function startMovie(def) {
    endMode({ quiet: true });
    ++state.arrowToken; // a pending arrow redraw must not paint over the movie
    state.mode = "movie";
    state.movie = { def, scale: scaleFor(def.pooled, def.diverging), frame: null };
    arrowView = { kind: "movie", features: [], most: 1 };
    drawArrows([]);
    hideTooltip();
    repaint();
    if (def.level === "state") map.fitBounds(US_BOUNDS, { padding: countryPadding(), duration: 600 });
  }

  function showFrame(frame) {
    if (state.mode !== "movie") return;
    state.movie.frame = frame;
    paintFrame(frame);
    renderLegend();
  }

  // Back to the normal map. `quiet` when the caller is starting something
  // else, so the page's controls are not told the animation ended.
  function endMode({ quiet = false } = {}) {
    if (state.mode === "normal") return;
    const was = state.mode;
    if (was === "movie" && map.getSource("counties")) {
      for (const c of counties) map.setFeatureState({ source: "counties", id: c.geoid }, { mv: null });
    }
    state.mode = "normal";
    state.movie = null;
    arrowView = { kind: null, features: [], most: 1 };
    drawArrows([]);
    repaint();
    updateArrows(); // the normal arrows come back (a caller starting something else cancels this)
    if (!quiet) modeEnded(was);
  }

  // ---- hover tooltip -------------------------------------------------------

  function placeTooltip(event) {
    tooltip.hidden = false;
    const box = container.getBoundingClientRect();
    const flip = event.point.x > box.width - 260;
    tooltip.style.left = flip ? "auto" : `${event.point.x + 14}px`;
    tooltip.style.right = flip ? `${box.width - event.point.x + 14}px` : "auto";
    tooltip.style.top = `${event.point.y + 14}px`;
  }

  // lines: the first is bold, or a [value, label] pair; the rest are muted.
  function fillTooltip(lines, flags = []) {
    tooltip.replaceChildren();
    lines.filter(Boolean).forEach((line, i) => {
      const el = document.createElement("div");
      if (i === 0) {
        const strong = document.createElement("strong");
        strong.textContent = Array.isArray(line) ? line[0] : line;
        el.append(strong);
        if (Array.isArray(line)) el.append(` ${line[1]}`);
      } else {
        el.className = "muted";
        el.textContent = line;
      }
      tooltip.append(el);
    });
    for (const flag of flags) {
      const warn = document.createElement("div");
      warn.className = "flag";
      warn.textContent = `⚠ ${flag}`;
      tooltip.append(warn);
    }
  }

  function showArrowTooltip(event, feature) {
    const tip = arrowView.features[feature.properties.i]?.tip;
    if (!tip) return false;
    fillTooltip([...tip, "From IRS records of tax-return addresses."]);
    placeTooltip(event);
    return true;
  }

  function showCountyTooltip(event, row, name, city) {
    if (state.mode === "movie" && state.movie.frame) {
      const { def, frame } = state.movie;
      const byState = def.level === "state";
      const value = frame.values.get(byState ? row?.state_fips : row?.geoid);
      fillTooltip([[format(value, def.fmt), def.short], byState ? row?.state_name : name, frame.label]);
    } else {
      const metric = METRICS[state.metric];
      fillTooltip([[format(row?.[state.metric], metric.fmt), metric.short],
        city ? `${name} · biggest city ${city}` : name], flagsFor(row, state.metric));
    }
    placeTooltip(event);
  }

  const hideTooltip = () => { tooltip.hidden = true; map.getCanvas().style.cursor = ""; };

  // One handler, so an arrow drawn over a county wins over the county below it.
  map.on("mousemove", (e) => {
    const hit = (layer) => (map.getLayer(layer)
      ? map.queryRenderedFeatures(e.point, { layers: [layer] })[0] : undefined);
    const arrow = arrowView.features.length ? hit("arrow-hit") : undefined;
    if (arrow && showArrowTooltip(e, arrow)) {
      map.getCanvas().style.cursor = "default";
      return;
    }
    const tract = tractsOn() ? hit("tract-fill") : undefined;
    if (tract) {
      const id = tract.properties.geoid;
      const row = state.tractRows.get(id);
      map.getCanvas().style.cursor = "pointer";
      // "Census Tract 4012; Autauga County; Alabama" -> "Census Tract 4012, Autauga County"
      const name = row?.name ? row.name.split(/[;,]\s*/).slice(0, 2).join(", ") : `Tract ${id}`;
      const metric = METRICS[state.metric];
      fillTooltip([[format(row?.[state.metric], metric.fmt), metric.short], name], flagsFor(row, state.metric));
      placeTooltip(e);
      return;
    }
    const county = hit("county-fill");
    if (county) {
      const row = countiesById.get(county.properties.geoid);
      map.getCanvas().style.cursor = state.mode === "movie" ? "default" : "pointer";
      showCountyTooltip(e, row, row?.name ?? county.properties.geoid, mainPlace(row));
      return;
    }
    hideTooltip();
  });
  map.getCanvas().addEventListener("mouseleave", hideTooltip);

  // During a movie a stray click must not stop it by opening a county.
  map.on("click", "county-fill", (e) => {
    if (state.mode !== "movie") onSelect(e.features[0].properties.geoid);
  });
  map.on("click", "tract-fill", (e) => onSelect(e.features[0].properties.geoid.slice(0, 5)));

  // ---- tracts --------------------------------------------------------------

  async function showTracts(stateFips, loadRows) {
    if (state.tractState === stateFips) return;
    if (!tractCache.has(stateFips)) {
      const [geojson, rows] = await Promise.all([
        fetch(dataUrl(`geo/tracts_${stateFips}.geojson`)).then((r) => r.json()),
        loadRows(stateFips),
      ]);
      const rowsById = new Map(rows.map((r) => [r.geoid, r]));
      tractCache.set(stateFips, { geojson: withProperties(geojson, rowsById), rowsById });
    }
    // The user may have picked a county elsewhere while this was downloading.
    // Whichever download finishes last must not decide what is on the map.
    if (state.selected?.slice(0, 2) !== stateFips) return;

    const cached = tractCache.get(stateFips);
    state.tractState = stateFips;
    state.tractRows = cached.rowsById;
    map.getSource("tracts")?.setData(cached.geojson);
    repaint();
  }

  function clearTracts() {
    state.tractState = null;
    state.tractRows = new Map();
    map.getSource("tracts")?.setData({ type: "FeatureCollection", features: [] });
    repaint();
  }

  // The box around every county feature that passes `test`.
  function boundsOf(test) {
    const bounds = new maplibregl.LngLatBounds();
    const walk = (coords) => (typeof coords[0] === "number" ? bounds.extend(coords) : coords.forEach(walk));
    for (const feature of countyGeo.features) {
      if (test(feature.properties)) walk(feature.geometry.coordinates);
    }
    return bounds.isEmpty() ? null : bounds;
  }

  // ---- lifecycle -----------------------------------------------------------

  await new Promise((resolve) => (map.loaded() ? resolve() : map.once("load", resolve)));
  computeScale();
  addLayers();

  // Following the system theme means a new basemap and a flipped ramp.
  darkQuery.addEventListener("change", async () => {
    // The one-at-a-time colours are drawn into the arrows: stop rather than
    // finish in the old theme's colours.
    if (state.mode === "sequence") endMode();
    computeScale();
    map.setStyle(await loadStyle());
    map.once("style.load", () => {
      addLayers();
      const cached = tractCache.get(state.tractState);
      if (cached) map.getSource("tracts").setData(cached.geojson);
      if (state.mode === "normal") updateArrows();
    });
  });

  return {
    setMetric(key) {
      endMode();
      state.metric = key;
      computeScale();
      repaint();
      updateArrows({ fit: true });
    },
    setMatches(geoids) {
      state.matches = geoids;
      applyMatches();
    },
    async select(geoid, loadRows) {
      endMode();
      state.selected = geoid;
      if (!geoid) {
        clearTracts();
        updateArrows();
        return;
      }
      repaint();
      const bounds = boundsOf((p) => p.geoid === geoid);
      if (bounds) map.fitBounds(bounds, { padding: 60, maxZoom: 10, duration: 600 });
      // With arrows on, the view then widens to take in where movers went.
      updateArrows({ fit: true });
      await showTracts(geoid.slice(0, 2), loadRows);
    },
    // Frame one state, or the whole country when no state is given.
    focusState(stateFips) {
      endMode();
      state.focusState = stateFips || "";
      // With arrows on, the view then widens to take in where movers went.
      updateArrows({ fit: true });
      const bounds = !stateFips ? US_BOUNDS
        : STATE_BOUNDS[stateFips] ?? boundsOf((p) => p.state_fips === stateFips);
      if (bounds) map.fitBounds(bounds, { padding: stateFips ? 40 : countryPadding(), duration: 600 });
    },
    setArrowsHidden(hidden) {
      state.arrowsHidden = hidden;
      if (state.mode === "normal") updateArrows();
    },
    playSequence,
    startMovie,
    showFrame,
    // Back to the normal map, from either animation.
    stop: () => endMode({ quiet: true }),
    // Called with "sequence" or "movie" when the map ends an animation itself
    // (another view was picked), and with "sequence-done" when every arrow of
    // a one-at-a-time drawing is on the map.
    onModeEnd(callback) { modeEnded = callback; },
    resize: () => map.resize(),
    _map: map,
  };
}
