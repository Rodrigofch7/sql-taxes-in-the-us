#!/usr/bin/env python
"""Download where people are moving: Census estimates and IRS address changes.

Usage:
    python code/fetch_migration.py

Produces:
  data/raw/pep_migration.parquet     one row per state or county and year, from
                                     the Census Bureau's Vintage 2025 population
                                     estimates: the population on July 1 and the
                                     net migration in the twelve months before it
  data/raw/pep_migration_2010s.parquet  the same from the Vintage 2020 estimates,
                                     2010 to 2020, for the year-by-year movies
  data/raw/irs_county_flows.parquet  people who moved from one county to another
  data/raw/irs_state_flows.parquet   the same between states, every year since
                                     2011-12, for the year-by-year movie

Two sources, because they answer different questions:
  - The Census estimates give every county's net migration (moves in minus
    moves out), split into moves within the US and moves from abroad. They are
    the official numbers, but say nothing about where people came from.
  - The IRS compares the addresses on tax returns filed a year apart, so it
    knows where each household moved from and to. It only sees people who file
    a return, and it leaves out any pair of counties with fewer than 20
    households moving between them in a year.
"""
import io
import os

import pandas as pd

from fetch_census_data import STATE_FIPS, log, make_session

PEP_URL = ("https://www2.census.gov/programs-surveys/popest/datasets/"
           "2020-2025/counties/totals/co-est2025-alldata.csv")
PEP_YEARS = range(2020, 2026)  # 2020 covers only April 1 to July 1, 2020
# The last estimates built on the 2010 census. Never revised to match the 2020
# census, so they only feed the year-by-year movies, never the totals. Their
# county codes are those of 2020: Connecticut still has its old counties.
PEP_2010S_URL = ("https://www2.census.gov/programs-surveys/popest/datasets/"
                 "2010-2020/counties/totals/co-est2020-alldata.csv")
PEP_2010S_YEARS = range(2010, 2021)  # 2010 covers only April 1 to July 1, 2010

# IRS migration years: "2324" compares returns filed in 2023 with those filed
# in 2024. From 2022-23 the IRS uses Connecticut's planning regions, as the
# rest of this project does; earlier years use its old counties.
IRS_URL = "https://www.irs.gov/pub/irs-soi/{level}inflow{years}.csv"
IRS_YEARS = ["2223", "2324"]
# Between states, every year the IRS publishes in this layout, which starts
# with 2011-12.
IRS_STATE_YEARS = [f"{y % 100:02d}{(y + 1) % 100:02d}" for y in range(2011, 2024)]

PEP_PATH = "data/raw/pep_migration.parquet"
PEP_2010S_PATH = "data/raw/pep_migration_2010s.parquet"
COUNTY_FLOWS_PATH = "data/raw/irs_county_flows.parquet"
STATE_FLOWS_PATH = "data/raw/irs_state_flows.parquet"


def get_csv(session, url, encoding):
    r = session.get(url, timeout=120)
    r.raise_for_status()
    try:
        text = r.content.decode(encoding)
    except UnicodeDecodeError:
        # The IRS files switch between UTF-8 and Latin-1 from year to year.
        # Only codes and counts are read, so the place names may come out odd.
        text = r.content.decode("latin-1")
    df = pd.read_csv(io.StringIO(text.lstrip("\ufeff")), dtype=str)
    # Column names also change case between years (AGI, agi).
    if "irs.gov" in url:
        df.columns = [c.strip().lower() for c in df.columns]
    return df


def expect_columns(df, columns, what):
    missing = set(columns) - set(df.columns)
    if missing:
        raise ValueError(f"{what}: layout changed, missing {sorted(missing)}")


def pep(session, url, years):
    df = get_csv(session, url, "latin-1")
    fields = {"POPESTIMATE": "population", "DOMESTICMIG": "domestic_migration",
              "INTERNATIONALMIG": "international_migration", "NETMIG": "net_migration"}
    expect_columns(df, ["SUMLEV", "STATE", "COUNTY"]
                   + [f"{f}{y}" for f in fields for y in years], "population estimates")
    df = df[df.SUMLEV.isin(["040", "050"]) & df.STATE.isin(STATE_FIPS)]
    geoid = df.STATE.where(df.SUMLEV == "040", df.STATE + df.COUNTY)
    frames = []
    for year in years:
        frame = pd.DataFrame({
            "geoid": geoid,
            "level": df.SUMLEV.map({"040": "state", "050": "county"}),
            "year": year,
        })
        for field, name in fields.items():
            frame[name] = pd.to_numeric(df[f"{field}{year}"])
        frames.append(frame)
    return pd.concat(frames, ignore_index=True)


def irs(session, level, years):
    """One row per (origin, destination) pair and IRS year, real places only."""
    frames = []
    for code in years:
        df = get_csv(session, IRS_URL.format(level=level, years=code), "utf-8-sig")
        if level == "county":
            expect_columns(df, ["y2_statefips", "y2_countyfips", "y1_statefips",
                                "y1_countyfips", "n1", "n2", "agi"], f"IRS county {code}")
            origin = df.y1_statefips.str.zfill(2) + df.y1_countyfips.str.zfill(3)
            dest = df.y2_statefips.str.zfill(2) + df.y2_countyfips.str.zfill(3)
        else:
            expect_columns(df, ["y2_statefips", "y1_statefips", "n1", "n2", "agi"],
                           f"IRS state {code}")
            origin = df.y1_statefips.str.zfill(2)
            dest = df.y2_statefips.str.zfill(2)
        out = pd.DataFrame({
            "origin": origin,
            "destination": dest,
            "year": 2000 + int(code[2:]),  # the year the later return was filed
            "households": pd.to_numeric(df.n1),
            "people": pd.to_numeric(df.n2),
            "agi_thousands": pd.to_numeric(df.agi),
        })
        # Codes 57-59 and 96-98 are totals, moves abroad and pooled small
        # flows; a pair with the same origin and destination is non-movers;
        # -1 marks a figure the IRS suppressed.
        real = (out.origin.str[:2].isin(STATE_FIPS) & out.destination.str[:2].isin(STATE_FIPS)
                & (out.origin != out.destination) & (out.people >= 0))
        frames.append(out[real])
    return pd.concat(frames, ignore_index=True)


def main():
    session = make_session()
    os.makedirs("data/raw", exist_ok=True)

    for url, years, path in [(PEP_URL, PEP_YEARS, PEP_PATH),
                             (PEP_2010S_URL, PEP_2010S_YEARS, PEP_2010S_PATH)]:
        df = pep(session, url, years)
        df.to_parquet(path, index=False)
        log.info("saved %s (%d rows)", path, len(df))

    for level, years, path in [("county", IRS_YEARS, COUNTY_FLOWS_PATH),
                               ("state", IRS_STATE_YEARS, STATE_FLOWS_PATH)]:
        df = irs(session, level, years)
        df.to_parquet(path, index=False)
        log.info("saved %s (%d rows)", path, len(df))


if __name__ == "__main__":
    main()
