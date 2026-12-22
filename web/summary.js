// A plain-language summary of one county, assembled from its numbers.
// Sentences are templates, so they are always current and never invented.
// They describe; they do not judge a place as a good or bad buy.
// Returns [{ topic, text }], one short paragraph per topic.
import { format, period, rankPhrase } from "./metrics.js";

// "grew 12%" / "fell 4%" / "barely changed"
function change(value, [up, down]) {
  if (value == null) return null;
  const pct = Math.round(100 * Math.abs(value));
  if (pct === 0) return "barely changed";
  return `${value > 0 ? up : down} ${pct}%`;
}

const compare = (value, reference) => {
  if (value == null || reference == null) return null;
  const gap = value / reference - 1;
  return Math.abs(gap) < 0.05 ? "close to" : gap > 0 ? "above" : "below";
};

// Sentences say "about", so round: $8,999 -> $9,000; 39.5 -> 40; 0.7 -> 0.7.
const aboutUsd = (value) => format(Math.round(value / 100) * 100, "usd");
const aboutCount = (value) => (value >= 1 ? format(value, "int") : format(value, "num1"));

const list = (parts) =>
  parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];

export function summarise(county, stateRow, meta) {
  const points = [];
  const state = county.state_name;

  if (county.effective_tax_rate_agg != null) {
    const place = rankPhrase(county.pctl_us_tax_rate);
    points.push({ topic: "Tax", text:
      `Homeowners here pay about ${aboutUsd(county.mean_real_estate_taxes_paid)} a year in property tax ` +
      `on average, or ${format(county.effective_tax_rate_agg, "pct2")} of their home's value` +
      (place ? `, a rate ${place}.` : ".") +
      " Landlords and new buyers may pay more." });
  }

  if (county.gross_rent_yield != null) {
    // Washington DC is its own state; comparing it with itself says nothing.
    const wholeState = stateRow?.population === county.population;
    const versus = wholeState ? null : compare(county.gross_rent_yield, stateRow?.gross_rent_yield);
    let text = `A year's typical rent comes to ${format(county.gross_rent_yield, "pct1")} of the typical home's value`;
    if (versus) text += `, ${versus} ${state}'s ${format(stateRow.gross_rent_yield, "pct1")}`;
    text += ".";
    if (county.rental_vacancy_rate != null) {
      text += ` Of all rental homes, ${format(county.rental_vacancy_rate, "pct1")} are empty and waiting for a tenant.`;
    }
    points.push({ topic: "Rent", text });
  }

  if (county.price_to_income != null) {
    points.push({ topic: "Prices", text:
      `The typical home costs ${format(county.price_to_income, "ratio").replace("×", "")} years ` +
      `of the typical household's income.` });
  }

  if (!county.trend_unavailable) {
    const people = change(county.population_growth, ["grew", "fell"]);
    const money = [];
    const values = change(county.real_home_value_growth, ["rose", "fell"]);
    const rents = change(county.real_rent_growth, ["rose", "fell"]);
    if (values) money.push(`home values ${values}`);
    if (rents) money.push(`rents (with utilities) ${rents}`);
    const span = `From ${period(meta.first_year)} to ${period(meta.latest_year)}`;
    const topic = "Change";
    if (people && money.length) {
      points.push({ topic, text: `${span}, the population ${people}; after inflation, ${list(money)}.` });
    } else if (people) {
      points.push({ topic, text: `${span}, the population ${people}.` });
    } else if (money.length) {
      points.push({ topic, text: `${span}, after inflation, ${list(money)}.` });
    }
  }

  if (county.permits_per_1000_units != null) {
    const place = rankPhrase(county.pctl_us_permits);
    const homes = aboutCount(county.permits_per_1000_units);
    points.push({ topic: "Building", text:
      `Building permits are issued each year for about ${homes} new home${homes === "1" ? "" : "s"} ` +
      `for every 1,000 already here` + (place ? `, a pace ${place}.` : ".") });
  }

  return points;
}
