#!/usr/bin/env python
"""Download what is needed to name each county's biggest city and its metro area.

Usage:
    python code/fetch_places.py      # after code/fetch_geometry.py

Produces:
  data/raw/places_county.parquet  every city, town or unincorporated community in
                                  each county, with its population there
  data/raw/cbsa_county.parquet    the metro or small-city area each county is in

Three Census sources, because none has all of it:
  - The Vintage 2025 subcounty population estimates split every incorporated
    city or town between the counties it spans (New York City, Kansas City), and
    list the towns and townships that are the local government in twelve
    northeastern and midwestern states.
  - They leave out unincorporated communities (census-designated places), such
    as Columbia, Maryland, or Wesley Chapel, Florida, which are often a county's
    biggest. Their population comes from the latest five-year survey and their
    county from where the Census places their centre point.
  - The metro area each county is in comes from the Vintage 2025 metro
    estimates, which follow the 2023 Office of Management and Budget delineation.
"""
import io
import os
import re
import zipfile

import geopandas as gpd
import pandas as pd

from fetch_census_data import API_KEY, STATE_FIPS, fetch, log, make_session, to_df
from fetch_census_data import YEARS as ACS_YEARS

SUBCOUNTY_URL = ("https://www2.census.gov/programs-surveys/popest/datasets/"
                 "2020-2025/cities/totals/sub-est2025.csv")
CBSA_URL = ("https://www2.census.gov/programs-surveys/popest/datasets/"
            "2020-2025/metro/totals/cbsa-est2025-alldata.csv")
GAZETTEER_URL = ("https://www2.census.gov/geo/docs/maps-data/data/gazetteer/"
                 "2024_Gazetteer/2024_Gaz_place_national.zip")
COUNTY_SHAPES = "data/raw/geo/cb_2024_us_county_5m.zip"

PLACES_PATH = "data/raw/places_county.parquet"
CBSA_PATH = "data/raw/cbsa_county.parquet"

# The estimate year used for incorporated places: the last year of the latest
# five-year survey, so both sources describe about the same moment.
ESTIMATE_YEAR = max(ACS_YEARS)

# Where towns and townships (minor civil divisions) are the local government,
# as the Census lists them: CT, ME, MA, MI, MN, NH, NJ, NY, PA, RI, VT, WI.
TOWNSHIP_STATES = {"09", "23", "25", "26", "27", "33", "34", "36", "42", "44", "50", "55"}

# The Census's legal descriptions at the end of a name, longest first. A
# lower-case match only, so "Kansas City city" keeps its own "City".
SUFFIX = re.compile(
    r"\s+(city and borough|metropolitan government|metro government|unified government"
    r"|consolidated government|urban county|charter township|township|borough|village"
    r"|city|town|CDP|municipality|plantation|corporation)$"
)


def display_name(name):
    """'Louisville/Jefferson County metro government (balance)' -> 'Louisville'."""
    name = re.sub(r"\s+\((pt\.|balance)\)$", "", name)
    name = SUFFIX.sub("", name)
    return name.split("/")[0].strip()


def read_csv(session, url):
    r = session.get(url, timeout=120)
    r.raise_for_status()
    # Census population files are Latin-1 (Doña Ana County).
    return pd.read_csv(io.BytesIO(r.content), dtype=str, encoding="latin-1")


def expect_columns(df, columns, what):
    missing = set(columns) - set(df.columns)
    if missing:
        raise ValueError(f"{what}: layout changed, missing {sorted(missing)}")


def incorporated(session):
    """Cities, towns and townships, split by county, from the subcounty estimates."""
    df = read_csv(session, SUBCOUNTY_URL)
    pop = f"POPESTIMATE{ESTIMATE_YEAR}"
    expect_columns(df, ["SUMLEV", "STATE", "COUNTY", "PLACE", "FUNCSTAT", "NAME", pop],
                   "subcounty estimates")
    places = df[(df.SUMLEV == "157")
                & (df.PLACE != "99990")  # "Balance of X County": the land outside any place
                & ~df.NAME.str.startswith("Balance of")]
    # Consolidated city-counties (Nashville, Louisville, Indianapolis) appear
    # as a "(balance)" place marked fictitious (F); keep those, as the city.
    towns = df[(df.SUMLEV == "061") & (df.FUNCSTAT == "A") & df.STATE.isin(TOWNSHIP_STATES)]
    out = pd.concat([places.assign(kind="incorporated"), towns.assign(kind="town")])
    return pd.DataFrame({
        "geoid": out.STATE + out.COUNTY,
        "name": out.NAME.map(display_name),
        "census_name": out.NAME,
        "kind": out.kind,
        "partial": out.NAME.str.endswith("(pt.)"),
        "population": pd.to_numeric(out[pop]),
    })


def unincorporated(session):
    """Census-designated places, placed in the county holding their centre point."""
    r = session.get(GAZETTEER_URL, timeout=120)
    r.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        (member,) = [n for n in z.namelist() if n.endswith(".txt")]
        gaz = pd.read_csv(z.open(member), sep="\t", dtype=str, encoding="latin-1")
    gaz.columns = [c.strip() for c in gaz.columns]
    expect_columns(gaz, ["GEOID", "NAME", "LSAD", "INTPTLAT", "INTPTLONG"], "gazetteer")
    cdp = gaz[gaz.LSAD == "57"].copy()  # 57 = census-designated place

    acs = to_df(fetch(session, f"https://api.census.gov/data/{ESTIMATE_YEAR}/acs/acs5",
                      {"get": "B01003_001E", "for": "place:*", "in": "state:*", "key": API_KEY}))
    acs["GEOID"] = acs["state"] + acs["place"]
    cdp = cdp.merge(acs[["GEOID", "B01003_001E"]], on="GEOID", how="inner")

    points = gpd.GeoDataFrame(
        cdp,
        geometry=gpd.points_from_xy(pd.to_numeric(cdp.INTPTLONG), pd.to_numeric(cdp.INTPTLAT)),
        crs="EPSG:4326",
    )
    counties = gpd.read_file(f"zip://{COUNTY_SHAPES}")[["GEOID", "geometry"]].to_crs("EPSG:4326")
    joined = gpd.sjoin(points, counties.rename(columns={"GEOID": "county"}),
                       how="inner", predicate="within")
    return pd.DataFrame({
        "geoid": joined.county,
        "name": joined.NAME.map(display_name),
        "census_name": joined.NAME,
        "kind": "unincorporated",
        "partial": False,
        "population": pd.to_numeric(joined.B01003_001E),
    })


def metro_areas(session):
    df = read_csv(session, CBSA_URL)
    expect_columns(df, ["CBSA", "STCOU", "NAME", "LSAD"], "metro estimates")
    areas = df[df.LSAD.isin(["Metropolitan Statistical Area", "Micropolitan Statistical Area"])]
    titles = dict(zip(areas.CBSA, areas.NAME))
    kinds = dict(zip(areas.CBSA, areas.LSAD.map(
        {"Metropolitan Statistical Area": "metro", "Micropolitan Statistical Area": "micro"})))
    counties = df[(df.LSAD == "County or equivalent") & df.STCOU.notna()].drop_duplicates("STCOU")
    return pd.DataFrame({
        "geoid": counties.STCOU,
        "cbsa_code": counties.CBSA,
        "cbsa_name": counties.CBSA.map(titles),
        "cbsa_kind": counties.CBSA.map(kinds),
    })


def main():
    if not API_KEY:
        raise ValueError("Missing CENSUS_API_KEY in .env")
    if not os.path.exists(COUNTY_SHAPES):
        raise FileNotFoundError(f"{COUNTY_SHAPES} is missing; run code/fetch_geometry.py")
    session = make_session()

    places = pd.concat([incorporated(session), unincorporated(session)], ignore_index=True)
    places = places[places.geoid.str[:2].isin(STATE_FIPS) & (places.population > 0)]
    os.makedirs(os.path.dirname(PLACES_PATH), exist_ok=True)
    places.to_parquet(PLACES_PATH, index=False)
    log.info("saved %s (%d places in %d counties)", PLACES_PATH, len(places), places.geoid.nunique())

    cbsa = metro_areas(session)
    cbsa = cbsa[cbsa.geoid.str[:2].isin(STATE_FIPS)]
    cbsa.to_parquet(CBSA_PATH, index=False)
    log.info("saved %s (%d counties in a metro or small-city area)", CBSA_PATH, len(cbsa))


if __name__ == "__main__":
    main()
