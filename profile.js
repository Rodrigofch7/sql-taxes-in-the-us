// The county profile: headline tiles, trend charts and a comparison.
import { lineChart } from "./charts.js";
import { METRICS, aboutPeople, flagsFor, format, mainPlace, metroArea, period, rankPhrase, splitNote } from "./metrics.js";
import { summarise } from "./summary.js";

const MAX_COMPARE = 3;

// A percentile within a state only means something with enough counties.
const MIN_COUNTIES_FOR_STATE_RANK = 5;

// Tiles: metric, and the percentile columns that rank it where they exist.
const TILES = [
  { key: "effective_tax_rate_agg", pctl: "tax_rate" },
  { key: "mean_real_estate_taxes_paid" },
  { key: "gross_rent_yield", pctl: "yield" },
  { key: "rental_vacancy_rate" },
  { key: "price_to_income", pctl: "price_to_income" },
  { key: "real_home_value_growth" },
  { key: "population_growth" },
  { key: "permits_per_1000_units", pctl: "permits" },
  { key: "net_migration_rate", pctl: "migration" },
  { key: "jobs_per_resident" },
  { key: "job_growth" },
  { key: "unemployment_rate" },
];

// How many partner counties to list on each side of "Where people moved".
const MOVES_LISTED = 5;

// What the data here cannot tell a buyer. Shown on every profile.
const CHECKLIST = [
  "The real tax bill for a rental or second home. Ask the county assessor: it can be well above the homeowner rate shown here.",
  "An insurance quote for a rental (a landlord policy), and whether the home is in a flood zone. Near the coast or in storm country, insurance can cost more than the property tax.",
  "Today's asking rents and prices. The numbers here are five-year averages, so they run behind the market.",
  "What you are allowed to build or rent out: zoning, and any limits on short-term rentals. Ask the city or county planning office.",
  "State and local rules for landlords and tenants, including any rent control.",
  "Your mortgage rate, against what the rent earns after costs. The rent yield here is before tax, insurance, repairs and empty months, so what you keep is well below it. If that is below your mortgage rate, each borrowed dollar costs more in interest than it earns, and loan repayments squeeze your monthly cash flow further.",
];

// Growth tiles say over what stretch, and whether inflation was taken out.
const GROWTH = {
  real_home_value_growth: ", after inflation",
  population_growth: " (total change)",
  job_growth: " (total change)",
};

const CHARTS = [
  { key: "real_median_home_value", title: "Typical home value", fmt: "usd", axisFmt: "usdk" },
  { key: "real_median_rent", title: "Monthly rent + utilities", fmt: "usd", axisFmt: "usd" },
  { key: "real_mean_real_estate_taxes_paid", title: "Average homeowner tax bill", fmt: "usd", axisFmt: "usd" },
  { key: "real_median_household_income", title: "Typical household income", fmt: "usd", axisFmt: "usdk" },
];

// The summary leads with moving, which the map opens on.
const TOPIC_ORDER = ["Moving", "Tax", "Rent", "Prices", "Jobs", "Building", "Change"];

const node = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

export function createProfile({
  root, counties, states, meta, downtowns = { years: [], downtowns: [] }, loadTrends, loadFlows,
  onClose, onCompare, onSelect, onShowMoves, onShowDowntown,
}) {
  const countiesById = new Map(counties.map((c) => [c.geoid, c]));
  const byName = new Map(counties.map((c) => [c.name, c.geoid]));
  const statesByFips = new Map(states.map((s) => [s.state_fips, s]));
  const countiesInState = new Map();
  for (const c of counties) countiesInState.set(c.state_fips, (countiesInState.get(c.state_fips) ?? 0) + 1);
  let token = 0;
  // Sections the reader opened stay open when the page redraws (for example
  // after adding a county to compare).
  const opened = new Set();

  // A section that starts closed, with its title as the thing to click.
  function fold(key, title, ...children) {
    const details = node("details", "fold");
    details.open = opened.has(key);
    details.addEventListener("toggle", () => (details.open ? opened.add(key) : opened.delete(key)));
    const summary = node("summary");
    summary.append(node("h3", null, title));
    details.append(summary, ...children);
    return details;
  }

  // A downtown in this county: how crowded it is, and how that changed.
  function downtownSection(d) {
    const { years } = downtowns;
    const [first, last] = [years[0], years[years.length - 1]];
    const people = d.people_per_sqmi;
    const homes = d.homes_per_sqmi;
    const box = node("div", "downtown-profile");
    const change = d.density_change_sure
      ? `${d.density_change > 0 ? "up" : "down"} ${format(Math.abs(d.density_change), "pct0")} from about ${aboutPeople(people[0])} in ${period(first)}`
      : `about the same as in ${period(first)}: the change is within the survey's margin of error`;
    box.append(node("p", null,
      `In ${period(last)}, about ${aboutPeople(people[people.length - 1])} people lived in each square mile ` +
      `within a mile of the center of ${d.city}, ${change}.`));
    const table = node("table");
    const head = node("tr");
    head.append(node("th", null, "Survey period"), node("th", "num", "People per sq mi"), node("th", "num", "Homes per sq mi"));
    const thead = node("thead");
    thead.append(head);
    const tbody = node("tbody");
    years.forEach((year, i) => {
      const row = node("tr");
      row.append(node("td", null, period(year)), node("td", "num", format(people[i], "int")),
        node("td", "num", format(homes[i], "int")));
      tbody.append(row);
    });
    table.append(thead, tbody);
    const show = node("button", "link-button", `Show downtown ${d.city} on the map`);
    show.type = "button";
    show.addEventListener("click", () => onShowDowntown?.(d.id));
    const how = node("a", null, "How we measure");
    how.href = "methods.html#downtowns";
    const links = node("p", "downtown-links");
    links.append(show, how);
    box.append(table, links);
    return box;
  }

  const seriesColor = (i) =>
    getComputedStyle(document.documentElement).getPropertyValue(`--series-${i + 1}`).trim();

  function tile({ key, pctl }, county, stateRow) {
    const metric = METRICS[key];
    const box = node("div", "tile");
    box.append(node("div", "tile-label", metric.label));
    const value = node("div", "tile-value", format(county[key], metric.fmt));
    box.append(value);

    const lines = [];
    const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
    if (pctl && county[`pctl_us_${pctl}`] != null) {
      lines.push(capital(rankPhrase(county[`pctl_us_${pctl}`])));
      if (county[`pctl_state_${pctl}`] != null
          && countiesInState.get(county.state_fips) >= MIN_COUNTIES_FOR_STATE_RANK) {
        lines.push(capital(rankPhrase(county[`pctl_state_${pctl}`], `counties in ${county.state_name}`)));
      }
    } else if (stateRow?.[key] != null) {
      lines.push(`${county.state_name} as a whole: ${format(stateRow[key], metric.fmt)}`);
    }
    if (GROWTH[key] && county[key] != null) {
      lines.push(`${period(meta.first_year)} to ${period(meta.latest_year)}${GROWTH[key]}`);
    }
    if (key === "net_migration_rate" && county[key] != null) {
      const [from, to] = meta.migration_years;
      lines.push(`July ${from} to July ${to}: ${format(county.domestic_migration_rate, "pct1s")} from the rest of the US, ` +
        `${format(county.international_migration_rate, "pct1s")} from abroad`);
    }
    if (key === "permits_per_1000_units" && county.multifamily_permit_share != null) {
      lines.push(`${format(county.multifamily_permit_share, "pct0")} of them in apartment buildings (5+ homes)`);
    }
    if (county[key] == null) lines.push("Not available for this county");
    for (const line of lines) box.append(node("div", "tile-sub", line));

    return box;
  }

  function compareControl(county, compare) {
    const wrap = node("div", "compare");
    const chips = node("div", "chips");
    [county.geoid, ...compare].forEach((geoid, i) => {
      const chip = node("span", "chip");
      const key = node("span", "line-key");
      key.style.background = seriesColor(i);
      chip.append(key, node("span", null, countiesById.get(geoid)?.name ?? geoid));
      if (i > 0) {
        const remove = node("button", "chip-remove", "×");
        remove.type = "button";
        remove.setAttribute("aria-label", `Remove ${countiesById.get(geoid)?.name ?? geoid}`);
        remove.addEventListener("click", () => onCompare(compare.filter((g) => g !== geoid)));
        chip.append(remove);
      }
      chips.append(chip);
    });
    wrap.append(chips);

    if (compare.length < MAX_COMPARE) {
      const label = node("label", "compare-add");
      label.append(node("span", null, "Compare with"));
      const input = node("input");
      input.type = "search";
      input.placeholder = "Type a county name";
      input.setAttribute("list", "county-names");
      // Re-rendering removes this input while it has focus, which makes the
      // browser fire a second change event halfway through. Take only the first.
      let added = false;
      input.addEventListener("change", () => {
        const geoid = byName.get(input.value);
        if (added || !geoid || geoid === county.geoid || compare.includes(geoid)) return;
        added = true;
        onCompare([...compare, geoid]);
      });
      label.append(input);
      wrap.append(label);
    }
    return wrap;
  }

  // "Austin, about 980,000 people" and the metro area, under the county's name.
  function placeLine(county) {
    const line = node("p", "place-line");
    const city = mainPlace(county, { long: false });
    if (city) {
      const people = aboutPeople(county.main_place_population);
      const about = county.main_place_kind === "unincorporated"
        ? `${city}, an unincorporated community of about ${people} people`
        : county.main_place_partial
          ? `${city} (about ${people} of its people live in this county)`
          : `${city}, about ${people} people`;
      const part = node("span");
      part.append(node("strong", null, "Biggest city: "), about);
      line.append(part);
    }
    line.append(node("span", null, metroArea(county)));
    return line;
  }

  // Where people moved from and to: two short lists from the IRS flows.
  function movesSection(county) {
    const wrap = node("div", "moves");
    wrap.append(node("p", "muted",
      "From IRS records of the addresses on tax returns filed a year apart. Each line is one other county: " +
      "the people who moved here from it minus the people who moved there from here. The IRS leaves out " +
      "people who don't file a tax return, and any pair of counties with fewer than 20 households moving " +
      "between them in a year."));
    const body = node("div", "moves-body");
    body.append(node("p", "muted", "Loading…"));
    wrap.append(body);
    const show = node("button", "link-button", "Show these moves as arrows on the map");
    show.type = "button";
    show.addEventListener("click", onShowMoves);
    wrap.append(show);

    const fill = (flows) => {
      const rows = flows.byCounty.get(county.geoid) ?? [];
      if (!rows.length) {
        body.replaceChildren(node("p", null,
          "Too few moves were recorded between this county and any other county to show."));
        show.hidden = true;
        return;
      }
      const columns = [
        ["Most people came from", rows.filter((r) => r.net > 0)],
        ["Most people left for", rows.filter((r) => r.net < 0)],
      ];
      body.replaceChildren();
      for (const [title, list] of columns) {
        const box = node("div", "moves-list");
        box.append(node("h4", null, title));
        if (!list.length) {
          box.append(node("p", "muted", "No county stands out."));
        } else {
          const ol = node("ol");
          for (const r of list.slice(0, MOVES_LISTED)) {
            const partner = countiesById.get(r.partner);
            const li = node("li");
            const link = node("button", "link-button", partner?.name ?? r.partner);
            link.type = "button";
            link.addEventListener("click", () => onSelect(r.partner));
            li.append(link);
            if (partner?.main_place) li.append(node("span", "muted", ` (${partner.main_place})`));
            li.append(node("div", "move-figures",
              `${r.net > 0 ? "+" : "−"}${aboutPeople(r.net)} people on balance: ` +
              `${format(r.people_in, "int")} came here, ${format(r.people_out, "int")} went there`));
            ol.append(li);
          }
          box.append(ol);
        }
        body.append(box);
      }
    };
    loadFlows().then(fill).catch((error) => {
      console.error(error);
      body.replaceChildren(node("p", "muted", "The moves could not be loaded. The rest of the page still works."));
      show.hidden = true;
    });
    return wrap;
  }

  function trendTable(series) {
    const details = node("details", "table-view");
    details.append(node("summary", null, "Show these figures as a table"));
    const table = node("table");
    const head = node("tr");
    head.append(node("th", null, "County"), node("th", null, "Year"));
    for (const chart of CHARTS) head.append(node("th", "num", chart.title));
    const thead = node("thead");
    thead.append(head);
    const tbody = node("tbody");
    for (const s of series) {
      for (const row of s.rows) {
        const tr = node("tr");
        tr.append(node("th", null, s.name), node("td", null, String(row.year)));
        for (const chart of CHARTS) tr.append(node("td", "num", format(row[chart.key], chart.fmt)));
        tbody.append(tr);
      }
    }
    table.append(thead, tbody);
    details.append(table);
    return details;
  }

  async function render(geoid, compare) {
    const mine = ++token;
    const county = countiesById.get(geoid);
    if (!county) {
      root.replaceChildren(node("p", "muted", "There is no data for that county."));
      return;
    }
    const stateRow = statesByFips.get(county.state_fips);

    const header = node("div", "profile-head");
    const back = node("button", "back", "← Back to the list");
    back.type = "button";
    back.addEventListener("click", onClose);
    const title = node("h2", null, county.name);
    header.append(back, title);
    const where = placeLine(county);

    const facts = node("p", "muted",
      `${format(county.population, "int")} residents · typical home ${format(county.median_home_value, "usd")} · ` +
      `typical rent ${format(county.median_contract_rent, "usd")} a month before utilities · ` +
      `typical household income ${format(county.median_household_income, "usd")} a year`);

    // One sentence per topic to start; "Read more" adds the rest.
    const summary = node("ul", "summary-text");
    const points = summarise(county, stateRow, meta)
      .sort((a, b) => TOPIC_ORDER.indexOf(a.topic) - TOPIC_ORDER.indexOf(b.topic));
    const rests = [];
    for (const { topic, text } of points) {
      const [first, rest] = splitNote(text);
      const item = node("li");
      item.append(node("strong", null, `${topic}. `), first);
      if (rest) {
        const more = node("span", "summary-rest", ` ${rest}`);
        more.hidden = true;
        rests.push(more);
        item.append(more);
      }
      summary.append(item);
    }
    const readMore = node("button", "link-button read-more", "Read more");
    readMore.type = "button";
    readMore.hidden = !rests.length;
    readMore.setAttribute("aria-expanded", "false");
    readMore.addEventListener("click", () => {
      const open = readMore.getAttribute("aria-expanded") !== "true";
      for (const rest of rests) rest.hidden = !open;
      readMore.setAttribute("aria-expanded", String(open));
      readMore.textContent = open ? "Read less" : "Read more";
    });

    const tiles = node("div", "tiles");
    for (const t of TILES) tiles.append(tile(t, county, stateRow));

    // Each warning once, above the figures it applies to.
    const warnings = node("div", "warnings");
    const seen = new Set(TILES.flatMap((t) => (county[t.key] == null ? [] : flagsFor(county, t.key))));
    for (const flag of seen) warnings.append(node("p", "flag", `⚠ ${flag}`));

    const trendNote = node("p", "muted",
      `Each point is a five-year average ending in the year shown, in ${meta.latest_year} dollars (adjusted for inflation).`);
    const charts = node("div", "charts");
    const chartBoxes = CHARTS.map(() => node("div", "chart"));
    charts.append(...chartBoxes);

    const checklist = node("ul", "checklist");
    for (const item of CHECKLIST) checklist.append(node("li", null, item));

    const moves = movesSection(county);

    const [y0, y1] = meta.irs_years;
    const trends = fold("trends", `How things changed, ${period(meta.first_year)} to ${period(meta.latest_year)}`,
      trendNote, compareControl(county, compare), charts);
    const centres = downtowns.downtowns.filter((d) => d.county_geoid === geoid)
      .map((d) => fold(`downtown-${d.id}`, `How crowded downtown ${d.city} is getting`, downtownSection(d)));
    root.replaceChildren(header, where, facts, summary, readMore,
      fold("moves", `Where people moved from and to, ${y0}–${String(y1).slice(2)}`, moves),
      ...centres,
      fold("numbers", "All the numbers, and how they rank", warnings, tiles),
      trends,
      fold("checklist", "Before you buy: what to check yourself", checklist));

    const geoids = [geoid, ...compare];
    const rows = await loadTrends(geoids);
    if (mine !== token) return; // a newer selection replaced this one

    const series = geoids.map((g, i) => ({
      name: countiesById.get(g)?.name ?? g,
      color: seriesColor(i),
      rows: rows.filter((r) => r.geoid === g),
    }));

    if (county.trend_unavailable) {
      trendNote.textContent =
        `No trend for this county: its borders changed after ${period(meta.first_year)}, ` +
        "so older figures cover a different area." +
        (county.state_name === "Connecticut"
          ? " Connecticut replaced its counties with planning regions in 2022." : "");
    }

    CHARTS.forEach((chart, i) => {
      lineChart(chartBoxes[i], {
        title: chart.title,
        fmt: chart.fmt,
        axisFmt: chart.axisFmt,
        series: series.map((s) => ({
          name: s.name,
          color: s.color,
          // A county with no first-year row has no comparable history.
          points: s.rows.filter((r) => !r.trend_unavailable || r.year === meta.latest_year)
            .map((r) => ({ x: r.year, y: r[chart.key] })),
        })),
      });
    });
    trends.append(trendTable(series));
  }

  return { render };
}
