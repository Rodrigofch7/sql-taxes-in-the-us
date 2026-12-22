# US Property Tax and Housing Screener

**Live site: https://rodrigofch7.github.io/sql-taxes-in-the-us/** ·
[Findings](https://rodrigofch7.github.io/sql-taxes-in-the-us/findings.html) ·
[How it works](https://rodrigofch7.github.io/sql-taxes-in-the-us/methods.html)

A free website that compares every county in the US on property tax, rents, home prices,
population growth and new building, using only public government data.

## What is this, in plain English?

Say you want to buy a rental property somewhere in the US. There are more than 3,000 counties,
and the facts that matter (what owners pay in tax, how rents compare with prices, whether people
are moving in or out, how much is being built) are scattered across Census tables that few people
have time to dig through.

This site puts all of that on one map and one table. You pick what matters to you, such as
"at least 100,000 people, a tax rate under 1%, and a growing population", and it shows the
counties that fit. Click any county and you get a one-page profile: its key numbers in plain
sentences, how they compare with the rest of the country, how they have changed since 2008–12,
and a checklist of what to look up yourself before you buy.

**Who it is for:** anyone making a shortlist of places to invest in rental property, and anyone
curious about how property tax and housing differ across America.

**What it is not:** advice, or a substitute for the real numbers on a real property. Every figure
is a five-year average from a Census survey, so it runs a few years behind the market, and the
tax figures are what homeowners pay, which is often less than a landlord pays.

## The three pages

| Page | What you get |
|---|---|
| [Screener](https://rodrigofch7.github.io/sql-taxes-in-the-us/) | A map of every county, filters to narrow the list, a sortable table, and a profile for each county with a neighborhood-level map |
| [Findings](https://rodrigofch7.github.io/sql-taxes-in-the-us/findings.html) | Eight short, illustrated takeaways from the data, such as why a big tax bill does not always mean a high tax rate |
| [How it works](https://rodrigofch7.github.io/sql-taxes-in-the-us/methods.html) | What every number means, with worked examples, where the data comes from, and the ways it can mislead you |

## The numbers

| Name on the site | What it tells you | How it is worked out |
|---|---|---|
| Property tax rate (homeowners) | How much homeowners pay in tax each year, as a share of their home's value | All the tax homeowners pay ÷ the total value of their homes |
| Property tax bill (homeowners) | The average yearly tax bill | All the tax homeowners pay ÷ the number of homes they own and live in |
| Rent yield | A year's rent as a share of a home's price, before costs | 12 × typical monthly rent ÷ typical home value |
| Empty rentals | How many homes for rent are sitting empty | Empty homes for rent ÷ all rental homes |
| Home price ÷ income | How many years of income a typical home costs | Typical home value ÷ typical household income |
| Home value, rent, tax bill and population change | How much each changed from 2008–12 to 2020–24, after inflation for the money figures | Total change over the whole 12 years, not a yearly rate |
| New homes a year (per 1,000) | How fast new homes are being built | Homes given a building permit per year, 2020–2024, for every 1,000 existing homes |

"Typical" means the median, the middle value. Counties have every measure plus trends since
2008–12. Neighborhoods (census tracts) have the latest period only.

## Three things that trip people up

- **The tax rate is what homeowners pay, not what landlords pay.** Homestead discounts and
  higher rates for rentals mean a landlord can pay about the same as a homeowner in some states
  and twice as much or more in others, such as Alabama and South Carolina. Where rising values
  are capped, as in California, a new buyer also pays more than long-time owners. So ranking
  counties by this rate can put them in the wrong order for an investor.
- **A high rent yield often means a cheap place that is shrinking.** Read it next to
  population change and empty rentals. It also ignores insurance, repairs and mortgage costs.
- **Every number is a five-year average**, so it runs behind today's prices and rents.

Also worth knowing: building permits show where building happens, not how strict the local
rules are; there are no trends for Connecticut or a few counties in Alaska and Virginia whose
borders changed; insurance costs are not covered yet; and figures that hit a Census reporting
limit or rest on few survey answers are marked ⚠ on the site. The full list is on the
[How it works](web/methods.html) page.

---

## For the technically minded

The repo has two parts:

- a **data pipeline** (Python and DuckDB SQL) that downloads Census data and builds the tables
- a **static web app** (`web/`) with the map, screener, county profiles and Findings report,
  which reads those tables in the browser; there is no server and no build step

### Build the data

Requires Python 3.13 and [uv](https://docs.astral.sh/uv/). Get a free
[Census API key](https://api.census.gov/data/key_signup.html) and put it in `.env`:

```
CENSUS_API_KEY=your_key_here
```

Then run, from the repo root:

```bash
uv sync
uv run python code/fetch_census_data.py   # American Community Survey, about 5 minutes
uv run python code/fetch_permits.py       # building permits
uv run python code/fetch_cpi.py           # inflation index
uv run python code/fetch_geometry.py      # county and tract boundaries
uv run python code/build_db.py            # data/processed/acs.duckdb
uv run pytest                             # checks on the data, the findings and the page wording
uv run python code/export_web.py          # web/data/
```

To look at the site locally: `cd web && uv run python -m http.server 8765`, then open
http://localhost:8765.

### Publish

The live site is the `gh-pages` branch, served by GitHub Pages. After rebuilding the data:

```bash
bash code/deploy.sh
```

### Query the database directly

```bash
duckdb data/processed/acs.duckdb
.read sql/analysis.sql
```

| Object | Contents |
|---|---|
| `state`, `county`, `tract` | Views: every survey period, with all derived measures and data-quality flags |
| `county_latest` | One row per county for 2020–24, with permits, growth and percentile ranks |
| `county_changes` | Counties that were renamed or redrawn, from `data/metadata/county_changes.csv` |
| `county_trend` | One row per county per survey period |
| `tract_latest` | One row per tract for 2020–24 |
| `state_latest` | One row per state for 2020–24 |

Measures and flags are defined in `sql/schema.sql`; the app's tables in `sql/marts.sql`.
Column names use the technical terms (`effective_tax_rate_agg` is the property tax rate,
`gross_rent_yield` the rent yield); `web/metrics.js` maps each to the label and plain
explanation people see on the site.

### Layout

```
code/   fetchers, database build, web export, findings builder
sql/    schema.sql (views), marts.sql (app tables), analysis.sql (example queries)
web/    the static app; web/data/ is generated and not checked in
tests/  checks on the built database
data/   raw downloads and the DuckDB file (not checked in), plus the CPI table,
        the list of county changes and the written findings
```

### How the Findings page stays true

`data/metadata/findings.json` holds the written findings. Each has a headline, a short
explanation above the chart, a note below it, one SQL query, and a chart with its own query.
Every number and place name in the text is a placeholder filled from the query, and the query's
`holds` column says whether the claim is still true. The export and the tests fail if any
finding stops holding, so the page cannot go stale quietly.

```bash
uv run python code/findings.py   # print the findings as they will be published
```

### Review panel and roadmap

`.claude/` defines four review-only specialists for [Claude Code](https://claude.com/claude-code):
an economist, an investor, a data scientist and a designer. `/panel <question>` asks all four
and merges their answers into one memo. What to build next, as agreed by the panel, is in
[ROADMAP.md](ROADMAP.md). A fifth agent, the writer, drafts the Findings page.

## Sources

- US Census Bureau: American Community Survey 5-year estimates (2008–12, 2012–16, 2016–20 and
  2020–24), Building Permits Survey, cartographic boundary files.
- US Bureau of Labor Statistics: consumer price index (CPI-U), retrieved through FRED.
- Basemap: OpenFreeMap, © OpenMapTiles, data from OpenStreetMap.

This product uses Census Bureau data but is not endorsed or certified by the Census Bureau.
Nothing here is investment, tax or legal advice.
