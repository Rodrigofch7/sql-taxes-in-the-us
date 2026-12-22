#!/usr/bin/env python
"""Find the downtowns of the country's main cities, and the census tracts in them.

Usage:
    python code/fetch_downtowns.py      # after code/fetch_places.py and
                                        # code/fetch_census_data.py

Produces:
  data/raw/downtowns.parquet        one row per city, and the point we treat
                                    as its centre
  data/raw/downtown_tracts.parquet  for each survey year, every census tract
                                    that overlaps the circle of one mile around
                                    that point, with the share of the tract
                                    inside the circle and the land it brings

Which cities: the biggest in each state, so every state has at least one, and
the first-named city of every metro area of a million people or more, so a
state with several big cities gets each of them: Dallas, Austin and San
Antonio as well as Houston; San Francisco and San Diego as well as Los Angeles.

"Downtown" here is a circle, the same size everywhere, around the city's
official centre point, so the measure stays comparable from city to city and
from one survey period to the next:

  - The centre is the city's point in the US Geological Survey's Geographic
    Names Information System (GNIS), which for a city usually marks its old
    centre: Philadelphia City Hall, Five Points in Atlanta, Monument Circle in
    Indianapolis. The one exception we found is Chicago, whose GNIS point sits
    near Cermak Road, two miles south of the Loop; we use City Hall instead.
  - The tracts come from the Census Bureau's cartographic boundary files of
    the matching decade: 2010 tracts for the 2008-12 and 2012-16 surveys, 2020
    tracts for the later ones (with Connecticut's new county codes from 2022).
    Where a tract is only partly inside the circle, the share of its area
    inside is kept, so the database can count that share of its people,
    assuming they are spread evenly across the tract.

The population itself comes from the tract tables that
code/fetch_census_data.py already fetches, joined in sql/marts.sql. Only the
margins of error of the tracts' population and homes are downloaded here, so
the database can tell a real change in a downtown from survey noise: a
downtown can have as few as a few thousand residents.
"""
import io
import os
import re
import zipfile

import geopandas as gpd
import pandas as pd
from shapely.geometry import Point
from tqdm import tqdm

from fetch_census_data import API_KEY, STATE_FIPS, build_url, fetch, log, make_session, to_df
from fetch_census_data import YEARS as ACS_YEARS

GNIS_URL = ("https://prd-tnm.s3.amazonaws.com/StagedProducts/GeographicNames/"
            "Topical/PopulatedPlaces_National_Text.zip")
TRACT_URL = "https://www2.census.gov/geo/tiger/GENZ{vintage}/shp/cb_{vintage}_us_tract_500k.zip"
GEO_DIR = "data/raw/geo"
PLACES_PATH = "data/raw/places_county.parquet"
CBSA_PATH = "data/raw/cbsa_county.parquet"
COUNTY_PATH = "data/raw/acs_county_{year}.parquet"
METRO_MIN = 1_000_000
DOWNTOWNS_PATH = "data/raw/downtowns.parquet"
TRACTS_PATH = "data/raw/downtown_tracts.parquet"

RADIUS_MILES = 1
METERS_PER_MILE = 1609.344
SQ_METERS_PER_SQ_MILE = METERS_PER_MILE ** 2

# Which boundary file describes the tracts of each survey year. The 2019 file
# still has the 2010 tracts; the surveys switched to 2020 tracts with 2016-20.
TRACT_VINTAGE = {2012: 2019, 2016: 2019, 2020: 2020, 2024: 2024}

# Census name -> the name people use, and the name GNIS uses.
DISPLAY_NAMES = {"Urban Honolulu": "Honolulu", "Boise City": "Boise", "Nashville-Davidson": "Nashville"}
GNIS_NAMES = {**DISPLAY_NAMES, "St. Louis": "Saint Louis"}

# Where the GNIS point is not downtown. Chicago City Hall, 121 N LaSalle St,
# as OpenStreetMap places it (way 108240964).
CENTRE_FIXES = {("17", "Chicago"): {"centre": "Chicago City Hall", "lat": 41.88383, "lon": -87.63195}}


def place_totals(places):
    """One row per city, town or community, with its whole population."""
    # Both sources can list the same place in one county (Urban Honolulu is
    # both a Census-designated place and the seat of a city-county): keep one.
    places = places.sort_values("population", ascending=False).drop_duplicates(["geoid", "census_name"])
    # A city spread over several counties is one row per county part.
    totals = (places.groupby(["state_fips", "census_name", "name", "kind"], as_index=False)
              .agg(population=("population", "sum")))
    main_county = (places.sort_values("population", ascending=False)
                   .drop_duplicates(["state_fips", "census_name"])[["state_fips", "census_name", "county_fips"]])
    return totals.merge(main_county, on=["state_fips", "census_name"])


def big_metros():
    """Metro areas of METRO_MIN people or more, from the latest survey."""
    year = max(ACS_YEARS)
    counties = pd.read_parquet(COUNTY_PATH.format(year=year), columns=["state", "county", "B01003_001E"])
    population = dict(zip(counties.state + counties.county, pd.to_numeric(counties.B01003_001E)))
    cbsa = pd.read_parquet(CBSA_PATH)
    cbsa = cbsa[cbsa.cbsa_kind == "metro"].assign(population=lambda d: d.geoid.map(population))
    metros = cbsa.groupby(["cbsa_code", "cbsa_name"], as_index=False).population.sum()
    metros = metros[metros.population >= METRO_MIN]
    return metros, cbsa


def chosen_cities():
    """The biggest city of each state, and the main city of each big metro area."""
    places = pd.read_parquet(PLACES_PATH)
    places["state_fips"] = places.geoid.str[:2]
    places["county_fips"] = places.geoid.str[2:]
    totals = place_totals(places)

    biggest = totals.sort_values("population", ascending=False).drop_duplicates("state_fips")
    missing = set(STATE_FIPS) - set(biggest.state_fips)
    if missing:
        raise ValueError(f"no places for states {sorted(missing)}; rerun code/fetch_places.py")
    chosen = {(r.state_fips, r.census_name): {"biggest_in_state": True, "metro": None, "metro_population": None}
              for r in biggest.itertuples()}

    metros, cbsa = big_metros()
    for metro in metros.itertuples():
        # "Louisville/Jefferson County, KY-IN" -> "Louisville";
        # "Nashville-Davidson--Murfreesboro--Franklin, TN" -> "Nashville".
        first = re.split(r"[-/]", metro.cbsa_name.split(",")[0])[0].strip()
        inside = places[places.geoid.isin(cbsa[cbsa.cbsa_code == metro.cbsa_code].geoid)]
        match = inside[(inside.name == first) | inside.name.str.startswith(first + "-")]
        if match.empty:
            raise ValueError(f"{metro.cbsa_name}: no place called {first!r} in the metro")
        top = match.sort_values("population", ascending=False).iloc[0]
        entry = chosen.setdefault((top.state_fips, top.census_name), {"biggest_in_state": False})
        entry.update(metro=metro.cbsa_name, metro_population=int(metro.population))

    rows = totals.set_index(["state_fips", "census_name"]).loc[list(chosen)].reset_index()
    flags = pd.DataFrame([{"state_fips": k[0], "census_name": k[1], **v} for k, v in chosen.items()])
    return rows.merge(flags, on=["state_fips", "census_name"]).sort_values(
        ["state_fips", "population"], ascending=[True, False])


def gnis_points(session):
    log.info("downloading GNIS populated places")
    r = session.get(GNIS_URL, timeout=300)
    r.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        name = next(n for n in z.namelist() if n.endswith(".txt"))
        with z.open(name) as f:
            gnis = pd.read_csv(f, sep="|", dtype=str, encoding="utf-8-sig")
    expected = {"feature_id", "feature_name", "feature_class", "state_numeric",
                "county_numeric", "prim_lat_dec", "prim_long_dec"}
    if expected - set(gnis.columns):
        raise ValueError(f"GNIS file is missing {sorted(expected - set(gnis.columns))}")
    return gnis[gnis.feature_class == "Populated Place"]


def centres(session):
    cities = chosen_cities()
    gnis = gnis_points(session)
    rows = []
    for city in cities.itertuples():
        name = GNIS_NAMES.get(city.name, city.name)
        match = gnis[(gnis.state_numeric == city.state_fips) & (gnis.feature_name == name)]
        # Two places of one name in a state: take the one in the city's county.
        if len(match) > 1:
            match = match[match.county_numeric == city.county_fips]
        if len(match) != 1:
            raise ValueError(f"{city.census_name}: {len(match)} GNIS matches for {name!r}")
        point = match.iloc[0]
        display = DISPLAY_NAMES.get(city.name, city.name)
        row = {
            "gnis_id": point.feature_id,
            "state_fips": city.state_fips,
            "city": display,
            "census_name": city.census_name,
            "city_population": int(city.population),
            "biggest_in_state": bool(city.biggest_in_state),
            "metro": city.metro,
            "metro_population": None if pd.isna(city.metro_population) else int(city.metro_population),
            "centre": "GNIS",
            "lat": float(point.prim_lat_dec),
            "lon": float(point.prim_long_dec),
            "radius_miles": RADIUS_MILES,
        }
        row.update(CENTRE_FIXES.get((city.state_fips, display), {}))
        rows.append(row)
    return pd.DataFrame(rows)


def tract_file(session, vintage):
    filename = f"cb_{vintage}_us_tract_500k.zip"
    path = os.path.join(GEO_DIR, filename)
    if not os.path.exists(path):
        os.makedirs(GEO_DIR, exist_ok=True)
        log.info("downloading %s", filename)
        r = session.get(TRACT_URL.format(vintage=vintage), timeout=600)
        r.raise_for_status()
        with open(path, "wb") as f:
            f.write(r.content)
    tracts = gpd.read_file(path)
    tracts = tracts[tracts.STATEFP.isin(STATE_FIPS)]
    return tracts[["GEOID", "ALAND", "geometry"]].rename(columns={"GEOID": "geoid", "ALAND": "aland"})


def overlaps(tracts, centre):
    """Tracts overlapping the circle around `centre`, with the share inside."""
    # Measure in metres on a projection centred on the point itself.
    local = f"+proj=aeqd +lat_0={centre.lat} +lon_0={centre.lon} +units=m"
    near = tracts.cx[centre.lon - 0.2:centre.lon + 0.2, centre.lat - 0.2:centre.lat + 0.2].to_crs(local)
    circle = Point(0, 0).buffer(RADIUS_MILES * METERS_PER_MILE, quad_segs=64)
    inside = near.geometry.intersection(circle).area / near.geometry.area
    near = near.assign(share=inside)
    near = near[near.share > 0.001]
    return pd.DataFrame({
        "gnis_id": centre.gnis_id,
        "state_fips": centre.state_fips,
        "geoid": near.geoid,
        "share": near.share,
        "land_sqmi": near.aland * near.share / SQ_METERS_PER_SQ_MILE,
    })


MOE = {"B01003_001M": "population_moe", "B25001_001M": "housing_units_moe"}


def margins(session, rows):
    """Margins of error (90%) of each tract's population and homes."""
    frames = []
    wanted = rows[["year", "geoid"]].assign(state=rows.geoid.str[:2], county=rows.geoid.str[2:5])
    groups = wanted[["year", "state", "county"]].drop_duplicates().itertuples(index=False)
    for year, state, county in tqdm(list(groups), desc="margins of error"):
        data = fetch(session, build_url(year), {
            "get": ",".join(MOE), "for": "tract:*", "in": f"state:{state} county:{county}", "key": API_KEY,
        })
        df = to_df(data)
        if df.empty:
            raise ValueError(f"no tracts returned for {state}{county} in {year}")
        df["geoid"] = df.state + df.county + df.tract
        frames.append(df.assign(year=year)[["year", "geoid", *MOE]])
    moe = pd.concat(frames, ignore_index=True).rename(columns=MOE)
    for column in MOE.values():
        moe[column] = pd.to_numeric(moe[column])
        # The API's special values (-555555555 and the like) mean no margin.
        moe.loc[moe[column] < 0, column] = None
    return rows.merge(moe, on=["year", "geoid"], how="left")


def main():
    session = make_session()
    downtowns = centres(session)
    for d in downtowns.itertuples():
        log.info("%s %-16s %.4f, %.4f  (%s; %s)", d.state_fips, d.city, d.lat, d.lon, d.centre,
                 "biggest in state" if d.biggest_in_state else d.metro)

    frames = []
    for vintage in sorted(set(TRACT_VINTAGE.values())):
        tracts = tract_file(session, vintage)
        if vintage == TRACT_VINTAGE[max(ACS_YEARS)]:
            # The county each centre is in, with today's county codes.
            downtowns["county_geoid"] = [
                tracts[tracts.contains(Point(d.lon, d.lat))].geoid.str[:5].item()
                for d in downtowns.itertuples()]
        found = pd.concat([overlaps(tracts, d) for d in downtowns.itertuples()], ignore_index=True)
        for year, v in TRACT_VINTAGE.items():
            if v == vintage and year in ACS_YEARS:
                frames.append(found.assign(year=year))
    rows = margins(session, pd.concat(frames, ignore_index=True))
    if rows.population_moe.isna().any():
        missing = rows[rows.population_moe.isna()]
        raise ValueError(f"{len(missing)} tracts have no margin of error: {missing.head()}")

    # Every downtown must have tracts in every year, and the circle's land
    # cannot exceed the circle.
    counts = rows.groupby(["gnis_id", "year"]).size()
    if len(counts) != len(downtowns) * len(ACS_YEARS):
        raise ValueError("some downtowns have no tracts in some years")
    circle = 3.14159 * RADIUS_MILES ** 2
    land = rows.groupby(["gnis_id", "year"]).land_sqmi.sum()
    if (land > circle * 1.02).any():
        raise ValueError(f"more land than the circle holds: {land[land > circle * 1.02]}")

    downtowns.to_parquet(DOWNTOWNS_PATH, index=False)
    rows.to_parquet(TRACTS_PATH, index=False)
    log.info("saved %s (%d cities) and %s (%d rows)", DOWNTOWNS_PATH, len(downtowns), TRACTS_PATH, len(rows))


if __name__ == "__main__":
    main()
