// Metric definitions shared by the map, the screener and the profile.
//   label      the name people see, in plain words
//   short      a column heading for the results table
//   fmt        how to print a value (see format())
//   tract      false when the metric only exists for counties
//   lowFirst   true when an investor reads a lower number as the better one,
//              so sorting starts from the bottom
//   diverging  true when zero is a real dividing line (gaining or losing
//              people): the map then shows the gains and the losses as two
//              separate maps, one at a time
//   poles      for a diverging metric, what each side of zero means
//   sides      for a diverging metric, the words for its two maps:
//                tab    the switch above the map
//                title  what a county on that map did
//                rank   the heading of its top-ten list ({from}, {to} and
//                       {mig} filled in as in notes)
//   count      for a diverging metric, the column with the same change in
//              people (or jobs), for ranking the biggest gains and losses
//   arrows     the map draws where people moved (IRS address changes)
//   note       a plain explanation, shown under the "Color the map by" menu.
//              {from} and {to} are replaced with the survey periods,
//              {mig} with the migration window (see noteFor).

export const METRICS = {
  effective_tax_rate_agg: {
    label: "Property tax rate (homeowners)", short: "Tax rate", fmt: "pct2", lowFirst: true,
    note: "How much homeowners pay in property tax each year, as a share of what their homes are worth.",
  },
  mean_real_estate_taxes_paid: {
    label: "Property tax bill (homeowners)", short: "Tax bill", fmt: "usd", lowFirst: true,
    note: "The average yearly property tax bill on a home lived in by its owner. Landlords and new buyers often pay more.",
  },
  gross_rent_yield: {
    label: "Rent yield", short: "Rent yield", fmt: "pct1",
    note: "A year's rent as a share of what a home is worth, before any costs. Example: a $200,000 home that rents for $1,000 a month has a 6% yield. High yields show up mostly in cheap places, often ones that are losing people, so check population change and empty rentals too.",
  },
  net_of_tax_yield: {
    label: "Rent yield minus tax rate", short: "Yield − tax", fmt: "pct1",
    note: "Rent yield with the homeowner tax rate taken off. It is not your profit: it leaves out insurance, repairs, empty months, mortgage costs and the higher tax a rental may pay.",
  },
  rental_vacancy_rate: {
    label: "Empty rentals", short: "Empty rentals", fmt: "pct1", lowFirst: true,
    note: "The share of rental homes sitting empty and waiting for a tenant. A high number can mean weak demand, but it also runs high in some beach and college towns, so check year-round demand locally. Homes kept for seasonal use are not counted.",
  },
  price_to_income: {
    label: "Home price ÷ income", short: "Price ÷ income", fmt: "ratio", lowFirst: true,
    note: "How many years of income a typical home costs: the typical home's value divided by the typical household's yearly income. 3× means a home costs three years of income. Higher means harder to afford.",
  },
  rent_to_income: {
    label: "Rent as share of income", short: "Rent ÷ income", fmt: "pct1", lowFirst: true,
    note: "A year's typical rent, utilities included, as a share of the typical household's yearly income. Renters tend to earn less than average, so the real burden on them is higher.",
  },
  median_home_value: {
    label: "Typical home value", short: "Home value", fmt: "usd",
    note: "The middle home value (half are worth more, half less), as estimated by the owners who live in them. An average over {to}, so it runs behind today's prices.",
  },
  median_contract_rent: {
    label: "Typical rent", short: "Rent", fmt: "usd",
    note: "The middle monthly rent paid to the landlord, not counting utilities the tenant pays separately. An average over {to}, so it runs behind today's rents.",
  },
  median_household_income: {
    label: "Typical household income", short: "Income", fmt: "usd",
    note: "The middle yearly income of all households, renters and owners alike.",
  },
  real_home_value_growth: {
    label: "Home value growth", short: "Value growth", fmt: "pct0s", tract: false,
    note: "How much the typical home value changed from {from} to {to}, after inflation. It is the total change over the whole stretch, not a yearly rate. The starting years include the housing crash, so part of the rise in hard-hit places is a recovery.",
  },
  real_rent_growth: {
    label: "Rent growth", short: "Rent growth", fmt: "pct0s", tract: false,
    note: "How much typical rent, utilities included, changed from {from} to {to}, after inflation. The total change, not a yearly rate.",
  },
  real_tax_growth: {
    label: "Tax bill growth", short: "Tax growth", fmt: "pct0s", tract: false, lowFirst: true,
    note: "How much the average homeowner's property tax bill changed from {from} to {to}, after inflation. The total change, not a yearly rate.",
  },
  population_growth: {
    label: "Population change", short: "Pop. change", fmt: "pct0s", tract: false,
    diverging: true, poles: ["Shrank", "Grew"], count: "population_change",
    sides: {
      gain: { tab: "Where population grew", title: "Population grew", rank: "Gained the most people, {from} to {to}" },
      loss: { tab: "Where population fell", title: "Population fell", rank: "Lost the most people, {from} to {to}" },
    },
    note: "How much the number of residents changed from {from} to {to}. The total change, not a yearly rate.",
  },
  net_migration_rate: {
    label: "Net migration", short: "Net migration", fmt: "pct1s", tract: false,
    diverging: true, arrows: true, poles: ["More left", "More arrived"], count: "net_migration",
    sides: {
      gain: { tab: "Where more people arrived", title: "More people arrived than left",
        rank: "Most people gained from moves, {mig}" },
      loss: { tab: "Where more people left", title: "More people left than arrived",
        rank: "Most people lost to moves, {mig}" },
    },
    note: "People who moved in minus people who moved out, {mig}, as a share of the population at the start. Counts moves from the rest of the US and from abroad, but not births and deaths. Example: +5% in a county of 100,000 means about 5,000 more people arrived than left.",
  },
  domestic_migration_rate: {
    label: "Net moves within the US", short: "US moves", fmt: "pct1s", tract: false,
    diverging: true, arrows: true, poles: ["More left", "More arrived"], count: "domestic_migration",
    sides: {
      gain: { tab: "Where more people arrived", title: "More people arrived than left",
        rank: "Most people gained from the rest of the US, {mig}" },
      loss: { tab: "Where more people left", title: "More people left than arrived",
        rank: "Most people lost to the rest of the US, {mig}" },
    },
    note: "Like net migration, but only moves between US counties: people who arrived from elsewhere in the US minus people who left for elsewhere in the US, {mig}. Leaving out arrivals from abroad shows where Americans themselves are choosing to go.",
  },
  permits_per_1000_units: {
    label: "New homes a year (per 1,000)", short: "New homes / 1,000", fmt: "num1", tract: false,
    note: "Homes given a building permit each year, for every 1,000 homes already there. 10 means about 1% more homes a year if all get built. Few permits can mean weak demand or that building is hard. For a landlord, lots of building also means more competition for tenants.",
  },
  multifamily_permit_share: {
    label: "New homes in apartments", short: "In apartments", fmt: "pct0", tract: false,
    note: "The share of newly permitted homes that are in buildings of five or more homes.",
  },
  jobs_per_resident: {
    label: "Jobs per 100 residents", short: "Jobs / 100 people", fmt: "per100", tract: false,
    note: "People who work in the county, wherever they live, for every 100 people who live there, children and retirees included. 50 means one job for every two residents. Job centers that draw commuters score high; suburbs where people mostly sleep, and retirement areas, score low. An average over {to}.",
  },
  job_growth: {
    label: "Job growth", short: "Job growth", fmt: "pct0s", tract: false,
    diverging: true, poles: ["Fewer jobs", "More jobs"], count: "job_change", countUnit: "jobs",
    sides: {
      gain: { tab: "Where jobs grew", title: "Jobs grew", rank: "Added the most jobs, {from} to {to}" },
      loss: { tab: "Where jobs fell", title: "Jobs fell", rank: "Lost the most jobs, {from} to {to}" },
    },
    note: "How much the number of people working in the county changed from {from} to {to}. The total change, not a yearly rate.",
  },
  unemployment_rate: {
    label: "Unemployment rate", short: "Unemployed", fmt: "pct1", tract: false, lowFirst: true,
    note: "The share of people who want a job and are looking for one but don't have one. An average over {to}, so it can differ from today's rate. Whole counties only: for neighborhoods the survey's figure is too rough to use.",
  },
  renter_share: {
    label: "Homes that are rented", short: "Rented", fmt: "pct0",
    note: "The share of lived-in homes that are rented rather than owned.",
  },
  vacancy_rate: {
    label: "All empty homes", short: "All empty", fmt: "pct1", lowFirst: true,
    note: "The share of all homes standing empty, including holiday and second homes, so it runs high in resort areas. Empty rentals is a better guide to demand from tenants.",
  },
  poverty_rate: {
    label: "Poverty rate", short: "Poverty", fmt: "pct1", lowFirst: true,
    note: "The share of people living below the federal poverty line.",
  },
  population: {
    label: "Population", short: "Population", fmt: "int",
    note: "The number of people who live here.",
  },
};

// The headings of the "Color the map by" menu, each metric under exactly one.
export const METRIC_GROUPS = [
  ["Property tax", ["effective_tax_rate_agg", "mean_real_estate_taxes_paid", "real_tax_growth"]],
  ["Rent and prices", ["gross_rent_yield", "net_of_tax_yield", "rental_vacancy_rate", "price_to_income",
    "rent_to_income", "median_home_value", "median_contract_rent", "real_home_value_growth", "real_rent_growth"]],
  ["People and moving", ["population", "population_growth", "net_migration_rate", "domestic_migration_rate"]],
  ["Jobs and income", ["jobs_per_resident", "job_growth", "unemployment_rate", "median_household_income", "poverty_rate"]],
  ["Homes and building", ["permits_per_1000_units", "multifamily_permit_share", "renter_share", "vacancy_rate"]],
];

// Measures that come from what homeowners pay, where the warning that a
// landlord or new buyer often pays more applies.
export const TAX_METRICS = ["effective_tax_rate_agg", "mean_real_estate_taxes_paid", "real_tax_growth", "net_of_tax_yield"];

// "First sentence. The rest." -> ["First sentence.", "The rest."], so a note
// can show its first sentence and keep the rest for whoever asks.
export function splitNote(text) {
  const match = /^(.+?[.!?])\s+(?=[A-Z0-9"“])([\s\S]*)$/.exec(text);
  return match ? [match[1], match[2]] : [text, ""];
}

// Text with its periods filled in: {from} and {to} the first and latest
// survey periods, {mig} the migration window.
export function withPeriods(text, meta) {
  const [migFrom, migTo] = meta.migration_years ?? [];
  return text
    .replaceAll("{from}", period(meta.first_year))
    .replaceAll("{to}", period(meta.latest_year))
    .replaceAll("{mig}", `July ${migFrom} to July ${migTo}`);
}

// A metric's note with its periods filled in. In a note, the migration
// window reads "from July 2020 to July 2025".
export function noteFor(key, meta) {
  return withPeriods(METRICS[key].note.replaceAll("{mig}", "from {mig}"), meta);
}

// The sliders under "Narrow the list", in order. Every measure can be
// narrowed, the one on the map from its own slider; these are the ones an
// investor screens on most. `key` names the range in the page address.
export const FILTERS = [
  { key: "pop", col: "population" },
  { key: "tax", col: "effective_tax_rate_agg" },
  { key: "yield", col: "gross_rent_yield" },
  { key: "rvac", col: "rental_vacancy_rate" },
  { key: "pti", col: "price_to_income" },
  { key: "popg", col: "population_growth" },
  { key: "growth", col: "real_home_value_growth" },
  { key: "rentg", col: "real_rent_growth" },
  { key: "permits", col: "permits_per_1000_units" },
  { key: "mig", col: "net_migration_rate" },
  { key: "jobg", col: "job_growth" },
  { key: "unemp", col: "unemployment_rate" },
];

// A range is [lowest, highest] in the data's own units (0.012 for 1.2%), either
// end null for no bound. The list starts with counties of 50,000 people or
// more, where the survey's numbers are more reliable.
export const DEFAULT_RANGES = { population: [50000, null] };

// The name of a measure's range in the page address.
export const rangeKey = (col) => FILTERS.find((f) => f.col === col)?.key ?? col;
export const rangeColumn = (key) => FILTERS.find((f) => f.key === key)?.col ?? (METRICS[key] ? key : null);

// Links made before the sliders carried one bound each, in display units
// ("tax_max=1.2" for at most 1.2%): [measure, which end, scale].
export const LEGACY_FILTERS = {
  pop_min: ["population", 0, 1],
  tax_max: ["effective_tax_rate_agg", 1, 0.01],
  yield_min: ["gross_rent_yield", 0, 0.01],
  rvac_max: ["rental_vacancy_rate", 1, 0.01],
  pti_max: ["price_to_income", 1, 1],
  popg_min: ["population_growth", 0, 0.01],
  growth_min: ["real_home_value_growth", 0, 0.01],
  rentg_min: ["real_rent_growth", 0, 0.01],
  permits_min: ["permits_per_1000_units", 0, 1],
  mig_min: ["net_migration_rate", 0, 0.01],
  jobg_min: ["job_growth", 0, 0.01],
  unemp_max: ["unemployment_rate", 1, 0.01],
};

// The table starts with a few columns; "Show more columns" adds the rest.
export const BASIC_COLUMNS = ["net_migration_rate", "effective_tax_rate_agg", "gross_rent_yield", "population"];

export const TABLE_COLUMNS = [
  "effective_tax_rate_agg",
  "gross_rent_yield",
  "rental_vacancy_rate",
  "price_to_income",
  "real_home_value_growth",
  "population_growth",
  "net_migration_rate",
  "permits_per_1000_units",
  "population",
];

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

// Negative numbers get a true minus sign (−), not a hyphen, everywhere.
export function format(value, fmt) {
  if (value === null || value === undefined || Number.isNaN(value)) return "–";
  const text = formatPlain(value, fmt);
  if (!text.startsWith("-")) return text;
  // A value that rounds to zero ("-0.0%") shows no sign at all.
  return /[1-9]/.test(text) ? `\u2212${text.slice(1)}` : text.slice(1);
}

function formatPlain(value, fmt) {
  switch (fmt) {
    case "pct2": return (100 * value).toFixed(2) + "%";
    case "pct1": return (100 * value).toFixed(1) + "%";
    case "pct0": return Math.round(100 * value) + "%";
    case "pct0s": return (Math.round(100 * value) > 0 ? "+" : "") + Math.round(100 * value) + "%";
    case "pct1s": return (+(100 * value).toFixed(1) > 0 ? "+" : "") + (100 * value).toFixed(1) + "%";
    case "per100": return String(Math.round(100 * value));
    case "ratio": return value.toFixed(1) + "×";
    case "num1": return value.toFixed(1);
    case "num1s": return (value > 0 ? "+" : value < 0 ? "\u2212" : "") + Math.abs(value).toFixed(1);
    case "usd": return usd.format(value);
    case "usdk": return "$" + compact.format(value);
    case "int": return int.format(value);
    case "compact": return compact.format(value);
    default: return String(value);
  }
}

export function formatMetric(row, key) {
  return format(row?.[key], METRICS[key].fmt);
}

// Where a percentile puts a county, in words:
//   "higher than 87% of US counties" / "lower than 70% of US counties" /
//   "near the middle of US counties". `pctl` is the share with a lower value.
export function rankPhrase(pctl, group = "US counties") {
  if (pctl == null) return null;
  const share = Math.round(100 * pctl);
  if (share >= 100) return `among the highest of ${group}`;
  if (share <= 0) return `among the lowest of ${group}`;
  if (share >= 45 && share <= 55) return `near the middle of ${group}`;
  return share > 55 ? `higher than ${share}% of ${group}` : `lower than ${100 - share}% of ${group}`;
}

// A head count rounded for a sentence that says "about":
// 49,123 -> "49,000"; 1,234 -> "1,200"; 87 -> "90".
export function aboutPeople(value) {
  const n = Math.abs(value);
  const step = n >= 100 ? 10 ** (Math.floor(Math.log10(n)) - 1) : 10;
  return format(Math.max(10, Math.round(n / step) * step), "int");
}

// "2008–12" for the five-year survey period ending in `year`.
export const period = (year) => `${year - 4}–${String(year).slice(2)}`;

// The county's biggest city, town or unincorporated community. With `long`,
// says when it is unincorporated or only partly in the county.
export function mainPlace(row, { long = false } = {}) {
  if (!row?.main_place) return null;
  if (!long) return row.main_place;
  const notes = [];
  if (row.main_place_kind === "unincorporated") notes.push("unincorporated");
  if (row.main_place_partial) notes.push("partly in this county");
  return notes.length ? `${row.main_place} (${notes.join(", ")})` : row.main_place;
}

// "Part of the Austin-Round Rock-San Marcos, TX metro area".
export function metroArea(row) {
  if (!row) return null;
  if (!row.cbsa_name) return "Rural: not part of any metro or small-city area";
  return `Part of the ${row.cbsa_name} ${row.cbsa_kind === "metro" ? "metro area" : "small-city area"}`;
}

// Plain-language data-quality warnings for a county or tract row.
// A warning is only reported where it actually touches the metric being shown.
const VALUE_BASED = ["median_home_value", "gross_rent_yield", "net_of_tax_yield", "price_to_income", "real_home_value_growth"];
const RENT_BASED = ["median_contract_rent", "gross_rent_yield", "net_of_tax_yield", "rent_to_income", "real_rent_growth"];
const SAMPLE_BASED = [
  ...new Set([...VALUE_BASED, ...RENT_BASED]),
  "effective_tax_rate_agg", "mean_real_estate_taxes_paid", "real_tax_growth", "rental_vacancy_rate",
  // Few homes surveyed means few workers surveyed too.
  "jobs_per_resident", "job_growth",
];
const PERMIT_BASED = ["permits_per_1000_units", "multifamily_permit_share"];

// Above this, rent is being divided by the value of a different kind of home,
// typically cheap owned mobile homes next to ordinary rented apartments.
const MISMATCH_YIELD = 0.25;

export function flagsFor(row, key) {
  const flags = [];
  if (!row) return flags;
  const touches = (keys) => !key || keys.includes(key);
  if (row.value_topcoded && touches(VALUE_BASED)) {
    flags.push("The typical home here is worth more than the Census's $2 million reporting limit, so the real figure is higher than shown.");
  }
  if (row.value_bottomcoded && touches(VALUE_BASED)) {
    flags.push("The typical home value here is below the Census's $10,000 reporting floor, so figures built on it are left out.");
  }
  if (row.rent_topcoded && touches(RENT_BASED)) {
    flags.push("The typical rent here is above the Census's $3,500 reporting limit, so the real figure is higher than shown.");
  }
  if (row.rent_bottomcoded && touches(RENT_BASED)) {
    flags.push("The typical rent here is below the Census's $100 reporting floor, so figures built on it are left out.");
  }
  if (row.gross_rent_yield > MISMATCH_YIELD && touches(["gross_rent_yield", "net_of_tax_yield"])) {
    flags.push("The homes people rent here are very different from the homes people own, so this yield doesn't really describe either.");
  }
  if ((row.low_reliability && touches(SAMPLE_BASED))
      || (row.unemployment_rough && touches(["unemployment_rate"]))) {
    flags.push("Rough estimate: few survey answers stand behind this figure, or its margin of error is wide or missing.");
  }
  if (row.permit_years != null && row.permit_years < 5 && touches(PERMIT_BASED)) {
    flags.push(`Based on only ${row.permit_years} of the last 5 years of permit records.`);
  }
  return flags;
}
