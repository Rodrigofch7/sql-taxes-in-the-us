// Renders the Findings report from web/data/findings.json, which the build
// writes with every number, place name and chart row filled in from the database.
import { renderChart } from "./report-charts.js";

const list = document.querySelector("#findings");
const contents = document.querySelector("#contents");
const status = document.querySelector("#status");

const node = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

async function load(file) {
  const response = await fetch(new URL(`data/${file}`, document.baseURI));
  if (!response.ok) throw new Error(`Could not load ${file} (${response.status})`);
  return response.json();
}

const period = (year) => `${year - 4}–${String(year).slice(2)}`;

// "acs-trend+permits" -> the line under a chart naming the data behind it.
function sourceLine(codes, meta) {
  const names = {
    "acs-latest": `US Census Bureau, American Community Survey ${period(meta.latest_year)}`,
    "acs-trend": `US Census Bureau, American Community Survey ${period(meta.first_year)} to ${period(meta.latest_year)}`,
    permits: `US Census Bureau, Building Permits Survey ${meta.permit_years[0]}–${meta.permit_years[1]}`,
    cpi: "US Bureau of Labor Statistics, consumer price index",
    pep: `US Census Bureau, Vintage ${meta.migration_years[1]} population estimates, ` +
      `July ${meta.migration_years[0]} to July ${meta.migration_years[1]}`,
    irs: `IRS Statistics of Income, migration data from tax returns filed ${meta.irs_years[0]}–${meta.irs_years[1]}`,
    downtowns: `US Census Bureau, American Community Survey ${period(meta.first_year)} to ${period(meta.latest_year)} ` +
      "by census tract, and cartographic boundary files; US Geological Survey, Geographic Names Information System",
  };
  const parts = (codes ?? "acs-latest").split("+").map((code) => {
    if (!names[code]) throw new Error(`Unknown chart source: ${code}`);
    return names[code];
  });
  return `Source: ${parts.join("; ")}; author's calculations`;
}

async function main() {
  const [findings, meta] = await Promise.all([load("findings.json"), load("meta.json")]);

  const toc = node("ol");
  findings.forEach((finding, i) => {
    const story = node("article", "story");
    story.id = finding.id;
    story.append(
      node("div", "kicker", `${String(i + 1).padStart(2, "0")} · ${finding.kicker}`),
      node("h2", null, finding.headline),
      node("p", "standfirst", finding.body),
    );

    if (finding.chart) {
      const figure = node("figure");
      figure.append(node("figcaption", "fig-title", finding.chart.title));
      if (finding.chart.subtitle) figure.append(node("div", "fig-sub", finding.chart.subtitle));
      const chart = node("div", "rc");
      figure.append(chart, node("div", "fig-source", sourceLine(finding.chart.source, meta)));
      story.append(figure);
      // Draw once the figure is in the page and has a width.
      queueMicrotask(() => renderChart(chart, finding.chart));
    }

    if (finding.detail) story.append(node("p", "detail", finding.detail));

    list.append(story);

    const item = node("li");
    const link = node("a", null, finding.headline);
    link.href = `#${finding.id}`;
    item.append(link);
    toc.append(item);
  });
  contents.append(node("div", "kicker", "In this report"), toc);
  contents.hidden = false;

  document.querySelector("#dateline").textContent =
    `Data: Census Bureau American Community Survey ${period(meta.latest_year)}, ` +
    `building permits ${meta.permit_years[0]}–${meta.permit_years[1]}. Last updated ${meta.built}.`;
  status.hidden = true;

  // The page is built after load, so a link to one finding has to be followed by hand,
  // once the charts queued above have been drawn and the page has its final height.
  if (location.hash) {
    queueMicrotask(() => document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView());
  }
}

main().catch((error) => {
  console.error(error);
  status.textContent = `Sorry, the findings did not load (${error.message}). Try reloading the page.`;
});
