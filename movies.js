// The controls under the map: draw the biggest moves one at a time, hide the
// arrows, and play movies that step the map through the years.
import { arrowLabel } from "./map.js";
import { aboutPeople, format, period } from "./metrics.js";

const calmQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const FRAME_MS = 1300;     // a year
const SLOW_FRAME_MS = 2000; // a five-year survey period: fewer, bigger steps

const shortYear = (year) => String(year).slice(2);

// Every value of every frame, for a colour scale that stays put while the
// years go by, so a colour means the same in 2012 as in 2024.
const pool = (frames) => frames.flatMap((f) => [...f.values.values()]).filter((v) => v != null);

// The menu, in order. Years come from meta.movie_years so the labels never
// drift from the data.
export function movieList(meta) {
  const y = meta.movie_years;
  const acs = `${period(meta.first_year)} to ${period(meta.latest_year)}`;
  return [
    { id: "state-moves", label: `Moves between states, ${y.state_moves[0] - 1} to ${y.state_moves[1]}` },
    { id: "net-migration", label: `Who gained and lost people, ${y.migration[0]} to ${y.migration[1]}` },
    { id: "us-moves", label: `Moves within the US only, ${y.migration[0]} to ${y.migration[1]}` },
    { id: "permits", label: `Where new homes were built, ${y.permits[0]} to ${y.permits[1]}` },
    { id: "home-values", label: `Home values after inflation, ${acs}` },
    { id: "rents", label: `Rents after inflation, ${acs}` },
  ];
}

// Each movie: a definition for the map, and its frames.
// frame: { values, label (for tooltips), stamp (the big year), caption,
//          warning?, arrows?, arrowText? }
async function buildMovie(id, { meta, counties, loadFlows, loadMovie, loadTrends }) {
  const stateNames = new Map(counties.map((c) => [c.state_fips, c.state_name]));

  if (id === "state-moves") {
    const [data, flows] = await Promise.all([loadMovie("state_moves"), loadFlows()]);
    const points = flows.statePoints;
    const named = (fips) => stateNames.get(fips) ?? fips;
    const unusual = new Set(data.unusual_years);
    const typical = [...data.movers].sort((a, b) => a - b)[Math.floor(data.movers.length / 2)];
    const frames = data.years.map((year, i) => {
      const values = new Map(Object.entries(data.values)
        .map(([fips, list]) => [fips, list[i] == null ? null : list[i] / data.scale]));
      const span = `${year - 1}–${shortYear(year)}`;
      const arrows = data.moves.filter((m) => m[0] === year && points[m[1]] && points[m[2]])
        .map(([, from, to, there, back, net]) => {
          const route = `${named(from)} → ${named(to)}`;
          return {
            from: points[from], to: points[to], people: net, kind: "ink",
            label: arrowLabel(net, 0), route,
            tip: [route, `${format(net, "int")} more people moved this way than back, ${span}`,
              `${format(there, "int")} moved this way; ${format(back, "int")} went the other way`],
          };
        });
      const top = arrows[0];
      const fewer = data.movers[i] < typical;
      return {
        values,
        label: `Moves seen on tax returns filed in ${year - 1} and ${year}`,
        stamp: span,
        caption: top ? `Biggest move: ${top.route}, about ${aboutPeople(top.people)} people` : "",
        warning: unusual.has(year)
          ? `The IRS counted far ${fewer ? "fewer" : "more"} moves than usual this year. It warns that ` +
            "changes in how it processes returns can affect comparisons between years."
          : null,
        arrows,
        arrowText: "The 15 biggest moves between states that year",
      };
    });
    return {
      def: {
        title: "Net moves per 1,000 residents, by state",
        short: "net moves per 1,000 residents",
        fmt: "num1s",
        diverging: true,
        poles: ["More left", "More arrived"],
        level: "state",
        pooled: pool(frames),
        arrowMax: Math.max(...data.moves.map((m) => m[5])),
        note: "Each year's moves come from comparing the addresses on tax returns filed a year apart. " +
          "States are colored by people arriving from other states minus people leaving for them, " +
          "for every 1,000 residents. People who do not file a tax return are missed. " +
          "The colors and arrow widths mean the same in every year, so years can be compared.",
      },
      frames,
    };
  }

  if (id === "net-migration" || id === "us-moves") {
    const data = await loadMovie("migration");
    const byCounty = id === "net-migration" ? data.net : data.domestic;
    const frames = data.years.map((year, i) => ({
      values: new Map(Object.entries(byCounty)
        .map(([geoid, list]) => [geoid, list[i] == null ? null : list[i] / data.scale])),
      label: `July ${year - 1} to July ${year}`,
      stamp: String(year),
      caption: `July ${year - 1} to July ${year}`,
    }));
    const usOnly = id === "us-moves";
    return {
      def: {
        title: usOnly ? "Moves within the US, each year" : "Net migration, each year",
        short: usOnly ? "net moves within the US" : "net migration",
        fmt: "pct1s",
        diverging: true,
        poles: ["More left", "More arrived"],
        level: "county",
        pooled: pool(frames),
        note: (usOnly
          ? "People who arrived from elsewhere in the US minus people who left for elsewhere in the US"
          : "People who moved in minus people who moved out, from the rest of the US and from abroad") +
          ", in the year to July 1, as a share of the population a year earlier. These are Census Bureau " +
          `estimates: up to ${data.years.find((y) => y > 2020) - 1} from the last series built on the 2010 ` +
          "census, after that from the latest series, so the two may not line up exactly. Connecticut's " +
          "planning regions have no figures before they replaced its counties. The colors mean the same " +
          "in every year.",
      },
      frames,
    };
  }

  if (id === "permits") {
    const data = await loadMovie("permits");
    const frames = data.years.map((year, i) => ({
      values: new Map(Object.entries(data.values)
        .map(([geoid, list]) => [geoid, list[i] == null ? null : list[i] / data.scale])),
      label: `Homes given a permit in ${year}`,
      stamp: String(year),
      caption: `Homes given a building permit in ${year}`,
    }));
    return {
      def: {
        title: "New homes a year (per 1,000)",
        short: "new homes per 1,000",
        fmt: "num1",
        diverging: false,
        ramp: "homes",
        level: "county",
        pooled: pool(frames),
        note: "Homes given a building permit that year, for every 1,000 homes already there " +
          "(as counted by the nearest five-year survey). Blank where no permit office reported. " +
          "The colors mean the same in every year.",
      },
      frames,
    };
  }

  // Home values and rents: the four five-year survey periods.
  const key = id === "home-values" ? "real_median_home_value" : "real_median_rent";
  const rows = await loadTrends(counties.map((c) => c.geoid));
  const years = [...new Set(rows.map((r) => r.year))].sort((a, b) => a - b);
  const frames = years.map((year) => ({
    // A county whose borders changed has only its latest figure.
    values: new Map(rows.filter((r) => r.year === year && (!r.trend_unavailable || year === meta.latest_year))
      .map((r) => [r.geoid, r[key]])),
    label: `Survey answers from ${year - 4} to ${year}`,
    stamp: period(year),
    caption: `Survey answers from ${year - 4} to ${year}, in ${meta.latest_year} dollars`,
  }));
  return {
    def: {
      title: id === "home-values" ? "Typical home value, after inflation" : "Typical rent and utilities, after inflation",
      short: id === "home-values" ? "typical home value" : "typical rent and utilities",
      fmt: "usd",
      diverging: false,
      ramp: "rent",
      level: "county",
      pooled: pool(frames),
      note: `Each step is a five-year survey average, in ${meta.latest_year} dollars, so a darker color ` +
        "means a real rise, not just inflation. The colors mean the same in every period. Counties " +
        "whose borders changed show only the latest period.",
    },
    frames,
  };
}

export function createAnimations({ map, meta, counties, loadFlows, loadMovie, loadTrends, onNeedArrows, onArrowsHidden }) {
  const $ = (selector) => document.querySelector(selector);
  const sequenceButton = $("#play-sequence");
  const arrowsButton = $("#toggle-arrows");
  const picker = $("#movie-pick");
  const player = $("#movie-player");
  const playButton = $("#movie-play");
  const slider = $("#movie-frame");
  const closeButton = $("#movie-close");
  const stamp = $("#map-stamp");

  for (const movie of movieList(meta)) picker.append(new Option(movie.label, movie.id));

  // ---- one at a time ----

  const SEQUENCE_LABELS = {
    idle: "▶ Draw the biggest moves one by one",
    playing: "■ Stop",
    done: "Back to all the arrows",
  };
  let sequence = "idle";
  function setSequence(next) {
    sequence = next;
    sequenceButton.textContent = SEQUENCE_LABELS[next];
    sequenceButton.classList.toggle("active", next !== "idle");
  }

  sequenceButton.addEventListener("click", () => {
    if (sequence !== "idle") {
      setSequence("idle");
      map.stop();
      return;
    }
    stopMovie({ quiet: true });
    onNeedArrows(); // switch to a moving measure, arrows on, if they are not
    setSequence("playing");
    map.playSequence();
  });

  // ---- hide or show the arrows ----

  let hidden = false;
  arrowsButton.addEventListener("click", () => onArrowsHidden(!hidden));
  function syncArrows({ available, arrowsHidden }) {
    hidden = arrowsHidden;
    arrowsButton.hidden = !available;
    arrowsButton.textContent = arrowsHidden ? "Show the arrows" : "Hide the arrows";
    arrowsButton.setAttribute("aria-pressed", String(arrowsHidden));
  }

  // ---- movies ----

  let movie = null; // { def, frames, at, timer }

  function showStamp(frame) {
    stamp.hidden = false;
    stamp.querySelector(".stamp-big").textContent = frame.stamp;
    stamp.querySelector(".stamp-small").textContent = frame.caption ?? "";
    const warning = stamp.querySelector(".stamp-warning");
    warning.hidden = !frame.warning;
    warning.textContent = frame.warning ? `⚠ ${frame.warning}` : "";
  }

  function show(at) {
    movie.at = at;
    const frame = movie.frames[at];
    map.showFrame(frame);
    showStamp(frame);
    slider.value = String(at);
    slider.setAttribute("aria-valuetext", frame.stamp);
  }

  const frameMs = () => (movie.frames.length <= 5 ? SLOW_FRAME_MS : FRAME_MS);

  function pause() {
    if (!movie) return;
    clearTimeout(movie.timer);
    movie.timer = null;
    playButton.textContent = movie.at === movie.frames.length - 1 ? "↺ Play again" : "▶ Play";
  }

  function play() {
    if (!movie) return;
    if (movie.at === movie.frames.length - 1) show(0);
    playButton.textContent = "❚❚ Pause";
    const tick = () => {
      if (movie.at >= movie.frames.length - 1) return pause();
      show(movie.at + 1);
      movie.timer = setTimeout(tick, frameMs());
    };
    clearTimeout(movie.timer);
    movie.timer = setTimeout(tick, frameMs());
  }

  async function startMovie(id) {
    stopMovie({ quiet: true, keepPick: true });
    if (sequence !== "idle") setSequence("idle");
    picker.disabled = true;
    const label = picker.selectedOptions[0]?.textContent ?? "";
    picker.setAttribute("aria-busy", "true");
    try {
      const built = await buildMovie(id, { meta, counties, loadFlows, loadMovie, loadTrends });
      if (picker.value !== id) return; // another choice was made meanwhile
      movie = { ...built, at: 0, timer: null };
      map.startMovie(built.def);
      slider.max = String(built.frames.length - 1);
      player.hidden = false;
      player.setAttribute("aria-label", label);
      show(0);
      // Respect a wish for less motion: show the first year and wait for Play.
      if (calmQuery.matches) pause(); else play();
    } catch (error) {
      console.error(error);
      picker.value = "";
    } finally {
      picker.disabled = false;
      picker.removeAttribute("aria-busy");
    }
  }

  // `quiet` when the map has already moved on, or something else is starting;
  // `keepPick` when that something is the movie just picked.
  function stopMovie({ quiet = false, keepPick = false } = {}) {
    if (movie) clearTimeout(movie.timer);
    const was = movie;
    movie = null;
    player.hidden = true;
    stamp.hidden = true;
    if (!keepPick) picker.value = "";
    if (was && !quiet) map.stop();
  }

  picker.addEventListener("change", () => (picker.value ? startMovie(picker.value) : stopMovie()));
  playButton.addEventListener("click", () => (movie?.timer ? pause() : play()));
  slider.addEventListener("input", () => {
    if (!movie) return;
    pause();
    show(Number(slider.value));
    pause(); // relabel the button for the new position
  });
  closeButton.addEventListener("click", () => stopMovie());

  // The map ends an animation itself when another view is picked.
  map.onModeEnd((what) => {
    if (what === "sequence-done") setSequence("done");
    else if (what === "sequence") setSequence("idle");
    else if (what === "movie") stopMovie({ quiet: true });
  });

  return { syncArrows };
}
