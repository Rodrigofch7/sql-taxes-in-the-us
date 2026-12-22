#!/usr/bin/env python
"""Export the marts and boundaries the web app reads into web/data/.

Usage:
    python code/export_web.py      # after code/build_db.py and fetch_geometry.py

Produces:
  web/data/{state_latest,county_latest,county_trend}.json
  web/data/tracts/tract_latest_<state fips>.json
  web/data/geo/*.geojson
  web/data/places.json             cities and towns of 10,000+, for the search box
  web/data/flows.json              where movers went: each county's biggest net
                                   moves, moves between states, and the map
                                   point each arrow starts or ends at
  web/data/movies/*.json           year-by-year values for the map's movies
  web/data/downtowns.json          how crowded the centres of the main
                                   cities are, survey period by period
  web/data/findings.json           the written findings, numbers filled in
  docs/findings.md                 the same findings with the query behind
                                   each, for readers of the code on GitHub
  web/data/meta.json               years covered and build date, for the footer

Tables are written as {"columns": [...], "rows": [[...], ...]}: a third of the
size of one object per row, and the app turns them back into objects on load.
"""
import datetime
import glob
import json
import math
import os
import shutil

import duckdb
import geopandas as gpd

from findings import render_findings, write_docs

DB_PATH = "data/processed/acs.duckdb"
GEO_DIR = "data/processed/geo"
OUT_DIR = "web/data"

MARTS = ["state_latest", "county_latest", "county_trend"]

# Six significant digits is far finer than the survey's own precision.
SIGNIFICANT_DIGITS = 6


def compact(value):
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            return None
        # Counts such as population are stored as floats; keep them exact.
        if value.is_integer():
            return int(value)
        return float(f"{value:.{SIGNIFICANT_DIGITS}g}")
    return value


def table(con, sql):
    cursor = con.execute(sql)
    columns = [d[0] for d in cursor.description]
    return {"columns": columns, "rows": [[compact(v) for v in row] for row in cursor.fetchall()]}


def write_table(con, sql, path):
    data = table(con, sql)
    with open(path, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    return len(data["rows"])


def by_year(con, sql, scale):
    """Rows of (place, year, value) as {"years": [...], "scale": n, "values":
    {place: [round(value * n) or null, one per year]}}: whole numbers keep the
    file small, and the app divides by scale."""
    rows = con.execute(sql).fetchall()
    years = sorted({r[1] for r in rows})
    at = {y: i for i, y in enumerate(years)}
    values = {}
    for place, year, value in rows:
        values.setdefault(place, [None] * len(years))
        if value is not None and math.isfinite(value):
            values[place][at[year]] = round(value * scale)
    return {"years": years, "scale": scale, "values": values}


def write_movies(con):
    os.makedirs(f"{OUT_DIR}/movies", exist_ok=True)
    net = by_year(con, "SELECT geoid, year, net_migration_rate FROM movie_migration", 10000)
    domestic = by_year(con, "SELECT geoid, year, domestic_migration_rate FROM movie_migration", 10000)
    movies = {
        "migration": {"years": net["years"], "scale": net["scale"],
                      "net": net["values"], "domestic": domestic["values"]},
        "permits": by_year(con, "SELECT geoid, year, permits_per_1000_units FROM movie_permits", 10),
    }
    rate = by_year(con, "SELECT state, year, net_per_1000 FROM movie_state_rate", 10)
    movies["state_moves"] = {
        **rate,
        "moves": con.execute("""
            SELECT year, from_state, to_state, people_there, people_back, net
            FROM movie_state_moves ORDER BY year, net DESC""").fetchall(),
        "movers": [r[0] for r in con.execute("""
            SELECT any_value(movers) FROM movie_state_rate GROUP BY year ORDER BY year""").fetchall()],
        "unusual_years": [r[0] for r in con.execute("""
            SELECT DISTINCT year FROM movie_state_rate WHERE unusual_year ORDER BY 1""").fetchall()],
    }
    for name, data in movies.items():
        path = f"{OUT_DIR}/movies/{name}.json"
        with open(path, "w") as f:
            json.dump(data, f, separators=(",", ":"))
        print(f"   {path}: {data['years'][0]}-{data['years'][-1]}, "
              f"{os.path.getsize(path) / 1e3:.0f} kB")


def write_downtowns(con):
    """One entry per city: its centre, and the density period by period."""
    years = [r[0] for r in con.execute("SELECT DISTINCT year FROM downtown_density ORDER BY 1").fetchall()]
    series = {}
    for gnis_id, year, people, homes in con.execute("""
            SELECT gnis_id, year, people_per_sqmi, homes_per_sqmi
            FROM downtown_density ORDER BY gnis_id, year""").fetchall():
        entry = series.setdefault(gnis_id, {"people_per_sqmi": [], "homes_per_sqmi": []})
        entry["people_per_sqmi"].append(round(people))
        entry["homes_per_sqmi"].append(round(homes))
    cursor = con.execute("""
        SELECT gnis_id AS id, state_fips, state_name, city, city_population, biggest_in_state, metro,
               county_geoid, lat, lon, radius_miles, people,
               density_change, homes_change, density_change_sure, homes_change_sure
        FROM downtown_latest ORDER BY state_fips, city_population DESC""")
    columns = [d[0] for d in cursor.description]
    rows = []
    for row in cursor.fetchall():
        entry = {k: compact(v) for k, v in zip(columns, row)}
        entry["people"] = round(entry["people"])
        entry.update(series[entry["id"]])
        rows.append(entry)
    path = f"{OUT_DIR}/downtowns.json"
    with open(path, "w") as f:
        json.dump({"years": years, "downtowns": rows}, f, separators=(",", ":"))
    print(f"   {path}: {len(rows)} downtowns")


def flow_points(con):
    """[lon, lat] for each county's centre, and for each state's centre of population.

    Arrows between states start where people live, not at the middle of the
    land: California's sits near Los Angeles rather than in the Sierra Nevada.
    """
    counties = gpd.read_file(f"{GEO_DIR}/counties.geojson")[["geoid", "geometry"]]
    centres = counties.to_crs("EPSG:5070").centroid
    pop = dict(con.execute("SELECT geoid, population FROM county_latest").fetchall())
    counties["x"], counties["y"] = centres.x, centres.y
    counties["pop"] = counties.geoid.map(pop).fillna(0)
    counties["state"] = counties.geoid.str[:2]
    weighted = counties.assign(px=counties.x * counties["pop"], py=counties.y * counties["pop"])
    states = weighted.groupby("state")[["px", "py", "pop"]].sum()
    states_xy = gpd.GeoSeries(
        gpd.points_from_xy(states.px / states["pop"], states.py / states["pop"]),
        crs="EPSG:5070", index=states.index).to_crs("EPSG:4326")
    county_xy = centres.to_crs("EPSG:4326")
    rounded = lambda p: [round(p.x, 3), round(p.y, 3)]
    return ({g: rounded(p) for g, p in zip(counties.geoid, county_xy)},
            {s: rounded(p) for s, p in states_xy.items()})


def main():
    con = duckdb.connect(DB_PATH, read_only=True)

    geo_files = sorted(glob.glob(f"{GEO_DIR}/*.geojson"))
    if not geo_files:
        raise FileNotFoundError(f"no GeoJSON in {GEO_DIR}; run code/fetch_geometry.py")

    # Before touching the output: a finding that no longer holds stops the export.
    findings = render_findings(con)

    # Everything here is generated, so start clean: no stale files survive.
    shutil.rmtree(OUT_DIR, ignore_errors=True)
    os.makedirs(f"{OUT_DIR}/geo")
    os.makedirs(f"{OUT_DIR}/tracts")

    for mart in MARTS:
        path = f"{OUT_DIR}/{mart}.json"
        n = write_table(con, f"SELECT * FROM {mart}", path)
        print(f"   {path}: {n:,} rows, {os.path.getsize(path) / 1e6:.1f} MB")

    # The app loads tracts one state at a time.
    states = [r[0] for r in con.execute(
        "SELECT DISTINCT state_fips FROM tract_latest ORDER BY 1").fetchall()]
    for state_fips in states:
        write_table(
            con,
            f"SELECT * EXCLUDE (state_fips) FROM tract_latest WHERE state_fips = '{state_fips}'",
            f"{OUT_DIR}/tracts/tract_latest_{state_fips}.json",
        )
    print(f"   {OUT_DIR}/tracts: {len(states)} files")

    # Every city, town or community of 10,000 or more, for the place search:
    # typing a city name finds its county. A city in several counties is
    # listed once for each county holding 10,000 of its people.
    n = write_table(con, """
        SELECT name, geoid, max(population) AS population
        FROM places_county
        WHERE population >= 10000 AND geoid IN (SELECT geoid FROM county_latest)
        GROUP BY name, geoid
        ORDER BY population DESC, name, geoid
    """, f"{OUT_DIR}/places.json")
    print(f"   {OUT_DIR}/places.json: {n:,} places")

    county_points, state_points = flow_points(con)
    flows = {
        "county": table(con, "SELECT geoid, partner, people_in, people_out, net FROM county_flows"),
        "state": table(con, "SELECT from_state, to_state, people_there, people_back, net "
                            "FROM state_flows ORDER BY net DESC"),
        "county_points": county_points,
        "state_points": state_points,
    }
    with open(f"{OUT_DIR}/flows.json", "w") as f:
        json.dump(flows, f, separators=(",", ":"))
    print(f"   {OUT_DIR}/flows.json: {len(flows['county']['rows']):,} county moves, "
          f"{os.path.getsize(f'{OUT_DIR}/flows.json') / 1e6:.1f} MB")

    write_movies(con)
    write_downtowns(con)

    # The website shows the findings without their queries; those live in
    # docs/findings.md, next to the code.
    with open(f"{OUT_DIR}/findings.json", "w") as f:
        json.dump([{k: v for k, v in item.items() if k != "sql"} for item in findings],
                  f, ensure_ascii=False, separators=(",", ":"))
    print(f"   {OUT_DIR}/findings.json: {len(findings)} findings")
    write_docs(findings)

    for src in geo_files:
        shutil.copy(src, f"{OUT_DIR}/geo/")
    print(f"   {OUT_DIR}/geo: {len(geo_files)} files")

    latest, first = con.execute("SELECT max(year), min(year) FROM acs_county").fetchone()
    permit_first, permit_last = con.execute(
        "SELECT min(year), max(year) FROM permits_county WHERE year BETWEEN ? AND ?",
        [latest - 4, latest],
    ).fetchone()
    meta = {
        "latest_year": latest,
        "first_year": first,
        "acs_years": [r[0] for r in con.execute(
            "SELECT DISTINCT year FROM acs_county ORDER BY 1").fetchall()],
        "permit_years": [permit_first, permit_last],
        # July of the first and last year of the net-migration window
        "migration_years": list(con.execute(
            "SELECT min(migration_from), max(migration_to) FROM migration").fetchone()),
        # IRS years are named by the later filing year: 2024 compares the
        # addresses on returns filed in 2023 and in 2024.
        "irs_years": list(con.execute(
            "SELECT min(year) - 1, max(year) FROM irs_county_flows").fetchone()),
        # First and last year of each year-by-year movie
        "movie_years": {
            "migration": list(con.execute("SELECT min(year), max(year) FROM movie_migration").fetchone()),
            "permits": list(con.execute("SELECT min(year), max(year) FROM movie_permits").fetchone()),
            "state_moves": list(con.execute("SELECT min(year), max(year) FROM movie_state_moves").fetchone()),
        },
        "built": datetime.date.today().isoformat(),
    }
    with open(f"{OUT_DIR}/meta.json", "w") as f:
        json.dump(meta, f, indent=2)
    print(f"   {OUT_DIR}/meta.json")


if __name__ == "__main__":
    main()
