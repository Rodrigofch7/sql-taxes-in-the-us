"""Sanity checks on the built database.

Usage:
    python code/build_db.py
    pytest
"""
import re
import shutil
import subprocess
import sys
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "data/processed/acs.duckdb"
METRICS_JS = ROOT / "web/metrics.js"

if not DB_PATH.exists():
    pytest.skip("database not built; run code/build_db.py", allow_module_level=True)


@pytest.fixture(scope="module")
def con():
    con = duckdb.connect(str(DB_PATH), read_only=True)
    yield con
    con.close()


def scalar(con, sql):
    return con.execute(sql).fetchone()[0]


def test_one_row_per_county_and_tract(con):
    for mart in ["state_latest", "county_latest", "tract_latest"]:
        assert scalar(con, f"SELECT count(*) - count(DISTINCT geoid) FROM {mart}") == 0


def test_scope_is_50_states_and_dc(con):
    assert scalar(con, "SELECT count(*) FROM state_latest") == 51
    assert scalar(con, "SELECT count(DISTINCT state_fips) FROM county_latest") == 51
    assert scalar(con, "SELECT count(DISTINCT state_fips) FROM tract_latest") == 51


@pytest.mark.parametrize("view", ["county", "tract"])
def test_topcoded_medians_are_flagged(con, view):
    unflagged = scalar(con, f"""
        SELECT count(*) FROM {view}
        WHERE (median_real_estate_taxes_paid >= 10001 AND NOT tax_topcoded)
           OR (median_home_value >= 2000001 AND NOT value_topcoded)
           OR (median_rent >= 3501 AND NOT rent_topcoded)
    """)
    assert unflagged == 0
    # No county median reaches the value or rent cap, so only the tract run
    # exercises those two flags. Make sure it really does.
    if view == "tract":
        for year in (2012, 2024):
            assert scalar(con, f"SELECT count(*) FROM tract WHERE year = {year} AND value_topcoded") > 100
            assert scalar(con, f"SELECT count(*) FROM tract WHERE year = {year} AND rent_topcoded") > 100
    # The cap was lower before 2015: a $1,000,001 median in 2012 is top-coded.
    assert scalar(con, f"""
        SELECT count(*) FROM {view}
        WHERE year = 2012 AND median_home_value >= 1000001 AND NOT value_topcoded
    """) == 0


def test_aggregate_rate_is_plausible(con):
    lo, hi = con.execute(
        "SELECT min(effective_tax_rate_agg), max(effective_tax_rate_agg) FROM county_latest"
    ).fetchone()
    assert lo > 0
    assert hi < 0.05


def test_aggregate_rate_survives_the_topcode(con):
    """Counties whose median tax sits at the cap must still be told apart."""
    n, distinct = con.execute("""
        SELECT count(*), count(DISTINCT round(mean_real_estate_taxes_paid))
        FROM county_latest WHERE tax_topcoded
    """).fetchone()
    assert n > 1
    assert distinct == n


def test_state_rates_match_published_ordering(con):
    """New Jersey and Illinois lead every published ranking; Hawaii is last."""
    ranked = [r[0] for r in con.execute(
        "SELECT name FROM state_latest ORDER BY effective_tax_rate_agg DESC"
    ).fetchall()]
    assert set(ranked[:2]) == {"New Jersey", "Illinois"}
    assert ranked[-1] == "Hawaii"


def test_connecticut_is_kept_and_flagged(con):
    assert scalar(con, "SELECT count(*) FROM county_latest WHERE state_fips = '09'") > 0
    assert scalar(con, """
        SELECT bool_and(trend_unavailable) FROM county_latest WHERE state_fips = '09'
    """)
    assert scalar(con, """
        SELECT bool_and(trend_unavailable) FROM county_trend WHERE geoid LIKE '09%'
    """)
    assert scalar(con, """
        SELECT count(*) FROM county_latest
        WHERE trend_unavailable AND real_home_value_growth IS NOT NULL
    """) == 0


def test_most_counties_have_a_trend(con):
    share = scalar(con, "SELECT avg(trend_unavailable::INT) FROM county_latest")
    assert share < 0.01


def test_percentiles_are_bounded_and_null_safe(con):
    lo, hi, bad = con.execute("""
        SELECT min(pctl_us_tax_rate), max(pctl_us_tax_rate),
               count(*) FILTER (WHERE effective_tax_rate_agg IS NULL
                                AND pctl_us_tax_rate IS NOT NULL)
        FROM county_latest
    """).fetchone()
    assert (lo, hi, bad) == (0, 1, 0)


def test_permits_cover_most_counties(con):
    share = scalar(con, "SELECT avg((permits_per_1000_units IS NOT NULL)::INT) FROM county_latest")
    assert share > 0.9


def test_shares_are_between_zero_and_one(con):
    for col in ["poverty_rate", "renter_share", "vacancy_rate", "multifamily_permit_share",
                "unemployment_rate"]:
        lo, hi = con.execute(f"SELECT min({col}), max({col}) FROM county_latest").fetchone()
        assert 0 <= lo and hi <= 1, col


# ---- inputs ----------------------------------------------------------------

def test_every_level_covers_the_same_years(con):
    years = [
        tuple(r[0] for r in con.execute(f"SELECT DISTINCT year FROM acs_{level} ORDER BY 1").fetchall())
        for level in ["state", "county", "tract"]
    ]
    assert years[0] == years[1] == years[2]
    assert len(years[0]) >= 2


def test_row_counts_are_complete(con):
    """A partial download shows up as a year with too few places."""
    for level, low in [("state", 52), ("county", 3200), ("tract", 70000)]:
        fewest = scalar(con, f"SELECT min(n) FROM (SELECT count(*) n FROM acs_{level} GROUP BY year)")
        assert fewest >= low, level


def test_no_duplicate_rows(con):
    assert scalar(con, "SELECT count(*) - count(DISTINCT (geoid, year)) FROM county_trend") == 0
    # Only the years that feed the permit average need to be clean.
    assert scalar(con, """
        SELECT count(*) - count(DISTINCT (geoid, year)) FROM permits_county
        WHERE year > (SELECT max(year) - 5 FROM acs_county)
    """) == 0


def test_real_figures_exist_for_every_year(con):
    """A gap in the CPI table would turn a whole year's real figures NULL."""
    assert scalar(con, """
        SELECT count(*) FROM (
            SELECT year FROM county GROUP BY year
            HAVING count(real_median_home_value) = 0)
    """) == 0


# ---- floor values and reliability ------------------------------------------

@pytest.mark.parametrize("view", ["county", "tract"])
def test_floor_values_give_no_ratio(con, view):
    assert scalar(con, f"""
        SELECT count(*) FROM {view}
        WHERE median_home_value <= 9999
          AND (gross_rent_yield IS NOT NULL OR price_to_income IS NOT NULL
               OR NOT value_bottomcoded)
    """) == 0


def test_tract_yields_are_bounded(con):
    """Floor-coded values used to give yields near 200%.

    What remains above 50% is real but describes mismatched stock (cheap owned
    mobile homes beside ordinary apartments); the app warns on those.
    """
    assert scalar(con, "SELECT max(gross_rent_yield) FROM tract_latest") < 1.5
    assert scalar(con, "SELECT avg((gross_rent_yield > 0.5)::INT) FROM tract_latest") < 0.001


@pytest.mark.parametrize("median", ["median_home_value", "median_rent", "median_contract_rent"])
def test_median_without_margin_is_unreliable(con, median):
    n, unflagged = con.execute(f"""
        SELECT count(*), count(*) FILTER (WHERE NOT low_reliability) FROM tract
        WHERE {median} IS NOT NULL AND {median}_moe IS NULL
    """).fetchone()
    assert n > 0 and unflagged == 0


def test_capped_tax_median_does_not_mark_a_county_unreliable(con):
    """Large, well-sampled counties whose median tax is merely above the cap."""
    assert scalar(con, """
        SELECT count(*) FROM county_latest
        WHERE tax_topcoded AND population > 500000 AND NOT low_reliability
    """) > 0


def test_every_trendless_county_is_explained(con):
    """Connecticut aside, a county with no trend must appear in county_changes."""
    assert scalar(con, """
        SELECT count(*) FROM county_latest
        WHERE trend_unavailable AND state_fips <> '09'
          AND geoid NOT IN (SELECT geoid FROM county_changes WHERE kind IN ('boundary', 'split'))
    """) == 0


# ---- county changes --------------------------------------------------------

def test_redrawn_counties_have_no_trend(con):
    # Bedford County VA absorbed Bedford city in 2013: same code, different land.
    unavailable, growth = con.execute("""
        SELECT trend_unavailable, population_growth FROM county_latest WHERE geoid = '51019'
    """).fetchone()
    assert unavailable and growth is None


def test_renamed_counties_keep_their_trend(con):
    # Shannon County SD became Oglala Lakota County (46113 -> 46102), same area.
    unavailable, growth = con.execute("""
        SELECT trend_unavailable, population_growth FROM county_latest WHERE geoid = '46102'
    """).fetchone()
    assert not unavailable and growth is not None
    assert scalar(con, "SELECT count(*) FROM county_trend WHERE geoid = '46102'") == 4


# ---- migration, jobs and places ----------------------------------------------

def test_every_county_has_migration_jobs_and_a_place(con):
    n, migration, jobs, unemployment, place = con.execute("""
        SELECT count(*), count(net_migration_rate), count(jobs_per_resident),
               count(unemployment_rate), count(main_place)
        FROM county_latest
    """).fetchone()
    assert migration == jobs == unemployment == n
    # Two tiny counties have no city, town or community at all.
    assert place >= n - 5


def test_county_migration_adds_up_to_the_state(con):
    """The Census controls county estimates to state totals; a join that
    dropped or doubled a county would break the sum."""
    assert scalar(con, """
        SELECT max(abs(c.total - s.net_migration)) FROM state_latest s
        JOIN (SELECT state_fips, sum(net_migration) AS total FROM county_latest GROUP BY 1) c
        USING (state_fips)
    """) == 0


@pytest.mark.parametrize("geoid, place", [
    ("17031", "Chicago"),
    ("21111", "Louisville"),          # a consolidated city-county, listed as "(balance)"
    ("47037", "Nashville-Davidson"),
    ("24027", "Columbia"),            # unincorporated
    ("36059", "Hempstead"),           # a New York town, not a place
    ("36047", "New York"),            # a city split between five counties
])
def test_biggest_places(con, geoid, place):
    assert scalar(con, f"SELECT main_place FROM county_latest WHERE geoid = '{geoid}'") == place


def test_moves_mirror_each_other(con):
    """People who moved from A to B are B's moves out to A."""
    assert scalar(con, """
        SELECT count(*) FROM county_flows a
        JOIN county_flows b ON b.geoid = a.partner AND b.partner = a.geoid
        WHERE a.people_in <> b.people_out OR a.net <> -b.net
    """) == 0
    assert scalar(con, "SELECT count(*) FROM county_flows WHERE net = 0 OR geoid = partner") == 0
    assert scalar(con, "SELECT max(n) FROM (SELECT count(*) n FROM county_flows GROUP BY geoid)") <= 10


def test_each_pair_of_states_appears_once(con):
    assert scalar(con, """
        SELECT count(*) FROM state_flows a
        JOIN state_flows b ON b.from_state = a.to_state AND b.to_state = a.from_state
    """) == 0
    assert scalar(con, "SELECT min(net) FROM state_flows") > 0


def test_movie_years_run_without_gaps(con):
    """Every movie year once per place, in an unbroken run: a missing or doubled
    year would make the map jump. Connecticut's planning regions are the only
    counties missing from the older years."""
    for table, places in [("movie_migration", "geoid"), ("movie_permits", "geoid"),
                          ("movie_state_rate", "state")]:
        first, last, years = con.execute(
            f"SELECT min(year), max(year), count(DISTINCT year) FROM {table}").fetchone()
        assert years == last - first + 1, table
        assert scalar(con, f"SELECT count(*) FROM (SELECT {places}, year FROM {table} "
                           "GROUP BY ALL HAVING count(*) > 1)") == 0, table
    missing = {r[0] for r in con.execute("""
        SELECT geoid FROM county_latest
        WHERE geoid NOT IN (SELECT geoid FROM movie_migration WHERE year = (SELECT min(year) FROM movie_migration))
    """).fetchall()}
    assert missing and all(g.startswith("09") for g in missing)


def test_moves_between_states_cancel_out(con):
    """Every move between states leaves one state and enters another, so each
    year the states' net moves add up to zero."""
    assert scalar(con, "SELECT max(abs(t)) FROM (SELECT sum(net) t FROM movie_state_rate GROUP BY year)") == 0
    assert scalar(con, "SELECT max(n) FROM (SELECT count(*) n FROM movie_state_moves GROUP BY year)") == 15
    assert scalar(con, "SELECT count(*) FROM movie_state_moves WHERE net <> people_there - people_back OR net <= 0") == 0


def test_movie_matches_the_arrows_for_the_same_years(con):
    """The movie's state moves, summed over the arrows' years, are the arrows."""
    assert scalar(con, """
        SELECT count(*) FROM state_flows f
        JOIN (SELECT origin, destination, sum(people) AS people FROM irs_state_flows
              WHERE year BETWEEN (SELECT min(year) FROM irs_county_flows)
                             AND (SELECT max(year) FROM irs_county_flows)
              GROUP BY ALL) m ON m.origin = f.from_state AND m.destination = f.to_state
        WHERE m.people <> f.people_there
    """) == 0


# ---- contract between the data and the web app -----------------------------

def columns(con, table):
    return {r[0] for r in con.execute(f"DESCRIBE {table}").fetchall()}


def test_app_metrics_exist_in_the_data(con):
    """A renamed column would otherwise only show up as blank cells in the browser."""
    js = METRICS_JS.read_text()
    block = js[js.index("export const METRICS"):js.index("export const FILTERS")]
    metrics = dict(re.findall(r"^  (\w+): \{(.*?)^  \},", block, flags=re.S | re.M))
    assert len(metrics) > 10

    county, tract = columns(con, "county_latest"), columns(con, "tract_latest")
    assert set(metrics) <= county
    assert {key for key, body in metrics.items() if "tract: false" not in body} <= tract

    filter_columns = set(re.findall(r'col: "(\w+)"', js))
    assert filter_columns and filter_columns <= county


# ---- written findings ------------------------------------------------------

def test_every_written_finding_still_holds(con):
    """The Findings page must not state something the data no longer supports."""
    sys.path.insert(0, str(ROOT / "code"))
    from findings import SOURCES, render_findings

    findings = render_findings(con, ROOT / "data/metadata/findings.json")
    irs = con.execute("SELECT min(year) - 1, max(year) FROM irs_county_flows").fetchone()
    for finding in findings:
        chart = finding["chart"]
        text = (finding["headline"] + finding["body"] + finding.get("detail", "")
                + chart["title"] + chart.get("subtitle", ""))
        assert "{" not in text, finding["id"]
        assert set(chart.get("source", "acs-latest").split("+")) <= SOURCES
        assert chart["rows"], finding["id"]
        # No chart may plot a missing value as if it were a number.
        for row in chart["rows"]:
            assert all(v is not None for k, v in row.items() if k in ("x", "y", "value", "lo", "hi")), finding["id"]
        # Every group a chart colours by is one it names in its legend.
        if "groups" in chart and chart["type"] == "strip":
            assert {row["grp"] for row in chart["rows"]} <= set(chart["groups"]), finding["id"]
        # The IRS years a finding names are the years its moves were summed over.
        for a, b in re.findall(r"tax returns filed (?:from |in )?(20\d\d) (?:to|and) (20\d\d)", text):
            assert (int(a), int(b)) == tuple(irs), f"{finding['id']}: IRS {a} to {b}"


def test_queries_are_documented_not_published():
    """The findings' queries live in docs/findings.md, not on the site."""
    import json
    sys.path.insert(0, str(ROOT / "code"))
    from findings import readable

    docs = (ROOT / "docs/findings.md").read_text()
    for finding in json.loads((ROOT / "data/metadata/findings.json").read_text()):
        assert readable(finding["sql"]) in docs, finding["id"]
        if "chart" in finding:
            assert readable(finding["chart"]["sql"]) in docs, finding["id"]
    site = ROOT / "web/findings.js"
    assert "finding.sql" not in site.read_text()


# ---- downtowns ---------------------------------------------------------------

def test_every_state_has_its_biggest_city_downtown(con):
    states = scalar(con, "SELECT count(*) FROM state_latest")
    assert scalar(con, "SELECT count(DISTINCT state_fips) FROM downtown_latest WHERE biggest_in_state") == states
    assert scalar(con, "SELECT count(*) - count(DISTINCT state_fips) FROM downtown_latest WHERE biggest_in_state") == 0
    # The other cities are each the main city of a metro area of a million or more.
    assert scalar(con, """SELECT count(*) FROM downtown_latest
                          WHERE NOT biggest_in_state AND (metro IS NULL OR metro_population < 1000000)""") == 0
    assert scalar(con, "SELECT count(*) - count(DISTINCT gnis_id) FROM downtown_latest") == 0
    for city in ["San Francisco", "Dallas", "Houston", "Austin", "San Antonio", "Miami", "Pittsburgh"]:
        assert scalar(con, f"SELECT count(*) FROM downtown_latest WHERE city = '{city}'") == 1, city


def test_downtown_circles_are_measured_every_period(con):
    years = scalar(con, "SELECT count(DISTINCT year) FROM acs_county")
    assert scalar(con, f"""SELECT count(*) FROM (SELECT gnis_id FROM downtown_density
                           GROUP BY gnis_id HAVING count(DISTINCT year) <> {years})""") == 0
    # Land inside a circle of one mile can be no more than the circle (pi square miles).
    assert scalar(con, "SELECT max(land_sqmi) FROM downtown_density") <= 3.1416 * 1.02
    assert scalar(con, "SELECT min(land_sqmi) FROM downtown_density") > 0.5
    assert scalar(con, "SELECT count(*) FROM downtown_density WHERE people <= 0 OR people_moe < 0") == 0
    # Every downtown sits in the county the site files it under.
    assert scalar(con, """SELECT count(*) FROM downtown_latest d
                          LEFT JOIN county_latest c ON c.geoid = d.county_geoid WHERE c.geoid IS NULL""") == 0


def test_a_downtown_change_is_sure_only_beyond_the_margin(con):
    rows = con.execute("""
        SELECT a.gnis_id, a.people_per_sqmi, a.people_per_sqmi_moe, b.people_per_sqmi, b.people_per_sqmi_moe,
               l.density_change, l.density_change_sure
        FROM downtown_latest l
        JOIN downtown_density a ON a.gnis_id = l.gnis_id AND a.year = l.first_year
        JOIN downtown_density b ON b.gnis_id = l.gnis_id AND b.year = l.latest_year""").fetchall()
    assert rows
    for gnis, first, first_moe, last, last_moe, change, sure in rows:
        assert abs(last / first - 1 - change) < 1e-6, gnis
        assert sure == (abs(last - first) > (first_moe ** 2 + last_moe ** 2) ** 0.5), gnis


def test_typed_in_downtown_figures_match_the_data(con):
    n = scalar(con, "SELECT count(*) FROM downtown_latest")
    methods = re.sub(r"\s+", " ", (ROOT / "web/methods.html").read_text())
    readme = re.sub(r"\s+", " ", (ROOT / "README.md").read_text())
    assert f"That makes {n} downtowns in all" in methods
    assert f"The {n} downtown centers" in readme
    for city in ["Houston", "San Antonio", "Dallas", "Austin"]:
        assert scalar(con, f"SELECT count(*) FROM downtown_latest WHERE state_fips = '48' AND city = '{city}'") == 1
    assert scalar(con, "SELECT count(*) FROM downtown_latest WHERE city = 'Fort Worth'") == 0
    # The worked example: Cleveland's downtown, rounded to the hundred.
    first, last, county_change = con.execute("""
        SELECT d.first_people_per_sqmi, d.people_per_sqmi, c.population_change
        FROM downtown_latest d JOIN county_latest c ON c.geoid = d.county_geoid
        WHERE d.city = 'Cleveland'""").fetchone()
    assert (f"about {round(last, -2):,.0f} people lived in each square mile within a mile of the center "
            f"of Cleveland, up from about {round(first, -2):,.0f} in 2008–12") in methods
    assert county_change < 0
    centre = con.execute("SELECT centre FROM downtown_latest WHERE city = 'Chicago'").fetchone()[0]
    assert "City Hall" in centre


def test_population_change_matches_growth(con):
    assert scalar(con, """SELECT count(*) FROM county_latest
                          WHERE population_change IS NOT NULL AND population_growth IS NOT NULL
                            AND sign(population_change) <> sign(population_growth)""") == 0
    assert scalar(con, """SELECT count(*) FROM county_latest
                          WHERE job_change IS NOT NULL AND job_growth IS NOT NULL
                            AND sign(job_change) <> sign(job_growth)""") == 0


# ---- words on the pages ------------------------------------------------------

def test_typed_in_periods_and_counts_match_the_data(con):
    """Pages that are not generated must not drift from the data they describe."""
    years = [r[0] for r in con.execute("SELECT DISTINCT year FROM acs_county ORDER BY 1").fetchall()]
    periods = {f"{y - 4}–{y % 100:02d}" for y in years}
    periods.add("2018–22")  # the Census release that began adjusting home values for inflation
    for page in ["web/methods.html", "web/index.html", "README.md"]:
        for found in re.findall(r"\b20\d\d–\d\d\b", (ROOT / page).read_text()):
            assert found in periods, f"{page} mentions {found}, not a survey period in the data"

    # Migration years typed into the pages must be the years in the data.
    first, last = con.execute("SELECT min(migration_from), max(migration_to) FROM migration").fetchone()
    irs_first, irs_last = con.execute("SELECT min(year) - 1, max(year) FROM irs_county_flows").fetchone()
    for page in ["web/methods.html", "README.md"]:
        text = (ROOT / page).read_text()
        for a, b in re.findall(r"July (20\d\d) to July (20\d\d)", text):
            assert (int(a), int(b)) == (first, last), f"{page}: July {a} to July {b}"
        for a, b in re.findall(r"tax returns filed (?:from |in )?(20\d\d) (?:to|and) (20\d\d)", text):
            assert (int(a), int(b)) == (irs_first, irs_last), f"{page}: IRS {a} to {b}"

    # The movie menu's years, where the pages name a movie.
    movie_years = {
        "Moves between states": con.execute("SELECT min(year) - 1, max(year) FROM movie_state_moves").fetchone(),
        "Who gained and lost people": con.execute("SELECT min(year), max(year) FROM movie_migration").fetchone(),
        "Where new homes were built": con.execute("SELECT min(year), max(year) FROM movie_permits").fetchone(),
    }
    for page in ["web/methods.html", "README.md"]:
        text = re.sub(r"\s+", " ", (ROOT / page).read_text())
        for name, (a, b) in movie_years.items():
            found = re.findall(rf"{name},? (20\d\d) to (20\d\d)", text)
            assert found, f"{page} does not name the movie {name!r}"
            for x, y in found:
                assert (int(x), int(y)) == (a, b), f"{page}: {name}, {x} to {y}"

    methods = (ROOT / "web/methods.html").read_text()
    # The years the IRS counted unusually few and unusually many moves.
    unusual = con.execute("""
        SELECT year, movers < (SELECT median(movers) FROM movie_state_rate) AS fewer
        FROM movie_state_rate WHERE unusual_year GROUP BY ALL ORDER BY year""").fetchall()
    fewer = [y for y, f in unusual if f]
    more = [y for y, f in unusual if not f]
    assert len(fewer) == 1 and len(more) == 1, unusual
    assert (f"far fewer moves than usual between returns filed in {fewer[0] - 1} and {fewer[0]}, "
            f"and far more between those filed in {more[0] - 1} and {more[0]}") in re.sub(r"\s+", " ", methods)
    few_years = scalar(con, "SELECT count(*) FROM county_latest WHERE permit_years < 5")
    assert re.search(rf"\b{few_years}, including all of Connecticut", methods)
    no_permits = scalar(con, "SELECT avg(CASE WHEN permit_years IS NULL THEN 1.0 ELSE 0 END) FROM county_latest")
    assert f"About {round(100 * no_permits)}% of counties have no permit data" in methods
    no_moves, total = con.execute("""
        SELECT count(*) FILTER (WHERE geoid NOT IN (SELECT geoid FROM county_flows)), count(*)
        FROM county_latest""").fetchone()
    assert f"{no_moves:,} of {total:,} counties have none" in methods


def test_web_scripts():
    """The JavaScript that turns numbers into sentences (tests/web.test.mjs)."""
    node = shutil.which("node")
    if node is None or not (ROOT / "web/data/county_latest.json").exists():
        pytest.skip("needs node and an exported web/data/")
    result = subprocess.run([node, "--test", "tests/web.test.mjs"], cwd=ROOT, capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr
