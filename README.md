# US Property Tax and Housing Screener

**Live site: https://rodrigofch7.github.io/sql-taxes-in-the-us/** ·
[Findings](https://rodrigofch7.github.io/sql-taxes-in-the-us/findings.html) ·
[How it works](https://rodrigofch7.github.io/sql-taxes-in-the-us/methods.html)

A free website that compares every county in the US on property tax, rents, home prices,
jobs, who is moving in and out, and new building, using only public government data. It opens
on a map of where Americans are moving, with arrows as thick as the moves are big, and it can
draw the biggest moves one at a time or play movies of the map changing over the years. Gains
and losses get separate maps, the counties that gained or lost the most are circled and ranked,
every measure has a slider to narrow the list, and each state shows how crowded the downtowns of
its main cities are getting.

## What is this, in plain English?

Say you want to buy a rental property somewhere in the US. There are more than 3,000 counties,
and the facts that matter (what owners pay in tax, how rents compare with prices, whether people
are moving in or out, how much is being built) are scattered across Census tables that few people
have time to dig through.

This site puts all of that on one map and one table. You pick what matters to you, such as
"at least 100,000 people, a tax rate under 1%, and a growing population", and it shows the
counties that fit. Search for a county or a city, or click one on the map, and you get a
one-page profile: its biggest city and metro area, its key numbers in plain sentences, how they
compare with the rest of the country, how they have changed since 2008–12, where its newcomers
came from and its leavers went, and a checklist of what to look up yourself before you buy.

**Who it is for:** anyone making a shortlist of places to invest in rental property, and anyone
curious about how property tax and housing differ across America.

**What it is not:** advice, or a substitute for the real numbers on a real property. Most
figures are five-year averages from a Census survey, so they run a few years behind the market,
and the tax figures are what homeowners pay, which is often less than a landlord pays.

## The three pages

| Page | What you get |
|---|---|
| [Screener](https://rodrigofch7.github.io/sql-taxes-in-the-us/) | A map of every county with arrows for where people moved, separate maps for gains and losses with the biggest circled, movies of the years going by, a slider for every measure, the downtowns of each state's main cities, a sortable table, and a profile for each county with a neighborhood-level map |
| [Findings](https://rodrigofch7.github.io/sql-taxes-in-the-us/findings.html) | Short, illustrated takeaways from the data, such as why a big tax bill does not always mean a high tax rate, and whether movers head for lower property tax |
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
| Net migration | How many more people moved in than out, July 2020 to July 2025 | Census estimate of moves in minus moves out ÷ the July 2020 population; also split into moves within the US and moves from abroad |
| Moving arrows | Where people moved from and to; each arrow's number and thickness is how many more people went that way than came back | IRS counts of people whose tax-return address moved between two counties or states, tax returns filed from 2022 to 2024 |
| Jobs per 100 residents | How many people work in the county for every 100 who live there | People whose job is in the county ÷ residents × 100 |
| Job growth, unemployment rate | How the number of people working there changed since 2008–12, and the share of people looking for work who have none | From the same Census survey as the housing figures |
| Biggest city, metro area | The place where most of the county's people live, and the metro area it belongs to | Census population estimates for each city or town, counting only the part inside the county |
| Downtown people per square mile | How crowded the center of each state's biggest city, and of the main city of every metro area of a million or more, is getting | People living within one mile of the city's center ÷ the land in that circle, from the survey's census tract figures, in each of the four survey periods |

The movies under the map step through the years: Moves between states, 2011 to 2024 (IRS);
Who gained and lost people, 2011 to 2025, and moves within the US only (Census estimates);
Where new homes were built, 2012 to 2024 (building permits); and home values and rents after
inflation over the four survey periods. Each keeps one color scale for every year.

"Typical" means the median, the middle value. Counties have every measure plus trends since
2008–12. Neighborhoods (census tracts) have the latest period only, and no moving, job or
unemployment figures.

## Three things that trip people up

- **The tax rate is what homeowners pay, not what landlords pay.** Homestead discounts and
  higher rates for rentals mean a landlord can pay about the same as a homeowner in some states
  and twice as much or more in others, such as Alabama and South Carolina. Where rising values
  are capped, as in California, a new buyer also pays more than long-time owners. So ranking
  counties by this rate can put them in the wrong order for an investor.
- **A high rent yield often means a cheap place that is shrinking.** Read it next to
  population change and empty rentals. It also ignores insurance, repairs and mortgage costs.
- **Most numbers are five-year averages**, so they run behind today's prices and rents.

On moving: counties with lower property tax rates were more likely to gain people from the rest
of the US, but the link is loose. California and Hawaii have low rates and still lost residents,
Texas has a high rate and gained, and part of the link may run the other way, because rising
prices in popular places lower the rate. The IRS data behind the arrows misses people who do not
file a tax return and leaves out small moves.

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
uv run python code/fetch_places.py        # each county's cities and towns, and its metro area
uv run python code/fetch_migration.py     # Census migration estimates and IRS moves, back to 2010
uv run python code/fetch_downtowns.py     # city centers and the tracts within a mile of each, about 4 minutes
uv run python code/build_db.py            # data/processed/acs.duckdb
uv run pytest                             # checks on the data, the findings and the page wording
uv run python code/export_web.py          # web/data/ and docs/findings.md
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
| `county_latest` | One row per county for 2020–24, with permits, growth, migration, jobs, its biggest city and percentile ranks |
| `county_changes` | Counties that were renamed or redrawn, from `data/metadata/county_changes.csv` |
| `county_trend` | One row per county per survey period |
| `tract_latest` | One row per tract for 2020–24 |
| `state_latest` | One row per state for 2020–24, with migration |
| `migration` | Net migration per state and county, July 2020 to July 2025 |
| `main_place` | Each county's biggest city, town or unincorporated community |
| `county_flows` | Each county's ten biggest moves to or from another county, from IRS data |
| `state_flows` | Net moves between each pair of states, from IRS data |
| `movie_migration`, `movie_permits`, `movie_state_moves`, `movie_state_rate` | One row per place and year, for the map's movies |
| `downtowns`, `downtown_tracts` | The 77 downtown centers, and the share of each census tract inside each one's one-mile circle |
| `downtown_density` | People and homes per square mile of land within each circle, per survey period, with margins of error |
| `downtown_latest` | One row per downtown: its density now and in 2008–12, and whether the change is bigger than the margin of error |

Measures and flags are defined in `sql/schema.sql`; the app's tables in `sql/marts.sql`.
Column names use the technical terms (`effective_tax_rate_agg` is the property tax rate,
`gross_rent_yield` the rent yield); `web/metrics.js` maps each to the label and plain
explanation people see on the site.

### Layout

```
code/   fetchers, database build, web export, findings builder
sql/    schema.sql (views), marts.sql (app tables), analysis.sql (example queries)
web/    the static app; web/data/ is generated and not checked in
docs/   findings.md, the queries behind the Findings page (generated)
tests/  checks on the built database and the web app
data/   raw downloads and the DuckDB file (not checked in), plus the CPI table,
        the list of county changes and the written findings
```

### How the Findings page stays true

`data/metadata/findings.json` holds the written findings. Each has a headline, a short
explanation above the chart, a note below it, one SQL query, and a chart with its own query.
Every number and place name in the text is a placeholder filled from the query, and the query's
`holds` column says whether the claim is still true. The export and the tests fail if any
finding stops holding, so the page cannot go stale quietly.

The site shows the findings without their SQL. The export writes every finding with both of
its queries, formatted for reading, to [docs/findings.md](docs/findings.md).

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
  2020–24), Building Permits Survey, Vintage 2025 population estimates (county migration, city
  and town populations, metro areas), 2024 Gazetteer place file, cartographic boundary files
  (counties, and census tracts for 2019, 2020 and 2024).
- US Geological Survey: Geographic Names Information System, populated places, for city centers;
  OpenStreetMap for the location of Chicago City Hall.
- Office of Management and Budget: metro and micro area delineation, July 2023.
- US Census Bureau: Vintage 2020 county population estimates, 2010 to 2020, for the movies.
- Internal Revenue Service, Statistics of Income: US population migration data, county files for
  2022–2023 and 2023–2024 and state files from 2011–2012 to 2023–2024.
- US Bureau of Labor Statistics: consumer price index (CPI-U), retrieved through FRED.
- Basemap: OpenFreeMap, © OpenMapTiles, data from OpenStreetMap.

This product uses Census Bureau data but is not endorsed or certified by the Census Bureau.
Nothing here is investment, tax or legal advice.
