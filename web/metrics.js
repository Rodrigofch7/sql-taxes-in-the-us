// Metric definitions shared by the map, the screener and the profile.
//   label      the name people see, in plain words
//   short      a column heading for the results table
//   fmt        how to print a value (see format())
//   tract      false when the metric only exists for counties
//   lowFirst   true when an investor reads a lower number as the better one,
//              so sorting starts from the bottom
//   note       a plain explanation, shown under the "Color the map by" menu.
//              {from} and {to} are replaced with the survey periods.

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
    note: "How much the number of residents changed from {from} to {to}. The total change, not a yearly rate.",
  },
  permits_per_1000_units: {
    label: "New homes a year (per 1,000)", short: "New homes / 1,000", fmt: "num1", tract: false,
    note: "Homes given a building permit each year, for every 1,000 homes already there. 10 means about 1% more homes a year if all get built. Few permits can mean weak demand or that building is hard. For a landlord, lots of building also means more competition for tenants.",
  },
  multifamily_permit_share: {
    label: "New homes in apartments", short: "In apartments", fmt: "pct0", tract: false,
    note: "The share of newly permitted homes that are in buildings of five or more homes.",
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

// Screener filters: one bound each, in the direction an investor screens for.
//   default   applied on first load and on reset; the user can clear it
export const FILTERS = [
  { key: "pop_min", col: "population", op: ">=", label: "Population", unit: "", scale: 1, step: 10000, default: 50000 },
  { key: "tax_max", col: "effective_tax_rate_agg", op: "<=", label: "Tax rate", unit: "%", scale: 0.01, step: 0.1 },
  { key: "yield_min", col: "gross_rent_yield", op: ">=", label: "Rent yield", unit: "%", scale: 0.01, step: 0.5 },
  { key: "rvac_max", col: "rental_vacancy_rate", op: "<=", label: "Empty rentals", unit: "%", scale: 0.01, step: 1 },
  { key: "pti_max", col: "price_to_income", op: "<=", label: "Price ÷ income", unit: "yrs", scale: 1, step: 0.5 },
  { key: "popg_min", col: "population_growth", op: ">=", label: "Population change", unit: "%", scale: 0.01, step: 5 },
  { key: "growth_min", col: "real_home_value_growth", op: ">=", label: "Home value growth", unit: "%", scale: 0.01, step: 5 },
  { key: "rentg_min", col: "real_rent_growth", op: ">=", label: "Rent growth", unit: "%", scale: 0.01, step: 5 },
  { key: "permits_min", col: "permits_per_1000_units", op: ">=", label: "New homes / 1,000", unit: "", scale: 1, step: 1 },
];

export const DEFAULT_FILTERS = Object.fromEntries(
  FILTERS.filter((f) => f.default !== undefined).map((f) => [f.key, f.default])
);

export const TABLE_COLUMNS = [
  "effective_tax_rate_agg",
  "gross_rent_yield",
  "rental_vacancy_rate",
  "price_to_income",
  "real_home_value_growth",
  "population_growth",
  "permits_per_1000_units",
  "population",
];

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const int = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export function format(value, fmt) {
  if (value === null || value === undefined || Number.isNaN(value)) return "–";
  switch (fmt) {
    case "pct2": return (100 * value).toFixed(2) + "%";
    case "pct1": return (100 * value).toFixed(1) + "%";
    case "pct0": return Math.round(100 * value) + "%";
    case "pct0s": return (value > 0 ? "+" : "") + Math.round(100 * value) + "%";
    case "ratio": return value.toFixed(1) + "×";
    case "num1": return value.toFixed(1);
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

// "2008–12" for the five-year survey period ending in `year`.
export const period = (year) => `${year - 4}–${String(year).slice(2)}`;

// Plain-language data-quality warnings for a county or tract row.
// A warning is only reported where it actually touches the metric being shown.
const VALUE_BASED = ["median_home_value", "gross_rent_yield", "net_of_tax_yield", "price_to_income", "real_home_value_growth"];
const RENT_BASED = ["median_contract_rent", "gross_rent_yield", "net_of_tax_yield", "rent_to_income", "real_rent_growth"];
const SAMPLE_BASED = [
  ...new Set([...VALUE_BASED, ...RENT_BASED]),
  "effective_tax_rate_agg", "mean_real_estate_taxes_paid", "real_tax_growth", "rental_vacancy_rate",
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
  if (row.low_reliability && touches(SAMPLE_BASED)) {
    flags.push("Rough estimate: few survey answers stand behind this figure, or its margin of error is wide or missing.");
  }
  if (row.permit_years != null && row.permit_years < 5 && touches(PERMIT_BASED)) {
    flags.push(`Based on only ${row.permit_years} of the last 5 years of permit records.`);
  }
  return flags;
}
