-- =====================================================================
-- marts.sql  —  the tables the web app reads
-- Run automatically by code/build_db.py after schema.sql. Safe to re-run.
--
--   state_latest    one row per state, latest ACS year, with net migration
--   county_latest   one row per county, latest ACS year, with permits,
--                   growth since the first ACS year, net migration, the
--                   biggest city and metro area, and percentile ranks
--   county_trend    one row per (county, ACS year) for the trend charts
--   tract_latest    one row per tract, latest ACS year only
--   county_flows    each county's ten biggest net moves to or from another
--   state_flows     moves between states, net, each pair once
--   downtown_density  people and homes per square mile within a mile of the
--                   centre of each main city, each ACS year
--   downtown_latest one row per city: that density, first and latest year
--   movie_*         one row per place and year, for the map's movies
--
-- Scope is the 50 states + DC. Puerto Rico is left out: it has no tract or
-- permit data here and its property tax system is not comparable.
--
-- Tract trends are deliberately absent. Tract boundaries were redrawn in 2020,
-- so a 2012 tract and a 2024 tract with the same geoid can be different land.
-- (The downtowns get round this by measuring a fixed circle, not tracts.)
-- So is tract unemployment: its margin of error is wide in nine tracts in ten.
-- =====================================================================

-- Permits over the five years ending in the latest ACS year, to line up with
-- the 5-year ACS window. Averaged over the years a county actually appears in,
-- which permit_years records: Connecticut's planning regions only enter the
-- permits survey in 2023, and a few small counties drop in and out of it.
CREATE OR REPLACE TABLE permits_recent AS
WITH p AS (
    SELECT geoid, year,
           units_1 + units_2 + units_3_4 + units_5plus AS units_total,
           units_5plus
    FROM permits_county
    WHERE year BETWEEN (SELECT max(year) - 4 FROM acs_county)
                   AND (SELECT max(year) FROM acs_county)
)
SELECT geoid,
       count(*)                                        AS permit_years,
       avg(units_total)                                AS permits_per_year,
       sum(units_5plus) / NULLIF(sum(units_total), 0)  AS multifamily_permit_share
FROM p
GROUP BY geoid;


-- Net migration (moves in minus moves out) from the Census Bureau's population
-- estimates, summed over whole years from July 2020 to the latest July, as a
-- share of the July 2020 population. The first estimate year only covers
-- April to July 2020, so it is left out.
CREATE OR REPLACE TABLE migration AS
WITH w AS (
    SELECT geoid, level,
           min(year) - 1                AS migration_from,
           max(year)                    AS migration_to,
           sum(net_migration)           AS net_migration,
           sum(domestic_migration)      AS domestic_migration,
           sum(international_migration) AS international_migration
    FROM pep_migration
    WHERE year > (SELECT min(year) FROM pep_migration)
    GROUP BY geoid, level
)
SELECT w.*,
       w.net_migration / NULLIF(b.population, 0)           AS net_migration_rate,
       w.domestic_migration / NULLIF(b.population, 0)      AS domestic_migration_rate,
       w.international_migration / NULLIF(b.population, 0) AS international_migration_rate
FROM w
JOIN pep_migration b ON b.geoid = w.geoid AND b.level = w.level AND b.year = w.migration_from;


-- Each county's biggest city, town or unincorporated community. On a tie an
-- incorporated place wins over a town of the same name (New England lists
-- its cities twice).
CREATE OR REPLACE TABLE main_place AS
SELECT geoid,
       name       AS main_place,
       kind       AS main_place_kind,
       partial    AS main_place_partial,
       population AS main_place_population
FROM places_county
QUALIFY row_number() OVER (PARTITION BY geoid ORDER BY population DESC, kind, name) = 1;


CREATE OR REPLACE TABLE state_latest AS
SELECT s.* EXCLUDE (year),
       m.net_migration, m.net_migration_rate,
       m.domestic_migration_rate, m.international_migration_rate,
       s.year
FROM state s
LEFT JOIN migration m ON m.level = 'state' AND m.geoid = s.state_fips
WHERE s.year = (SELECT max(year) FROM acs_state)
  AND s.state_fips <> '72'
ORDER BY s.geoid;


CREATE OR REPLACE TABLE county_trend AS
SELECT geoid, year,
       population,
       median_home_value,
       median_rent,
       median_household_income,
       mean_real_estate_taxes_paid,
       real_median_home_value,
       real_median_rent,
       real_median_household_income,
       real_mean_real_estate_taxes_paid,
       effective_tax_rate_agg,
       gross_rent_yield,
       net_of_tax_yield,
       price_to_income,
       tax_topcoded, value_topcoded, rent_topcoded, low_reliability,
       -- No trend when the county did not exist under this geoid in the first
       -- ACS year (all of Connecticut, two Alaska areas split in 2019), or
       -- when it kept its code but its boundaries moved (county_changes).
       min(year) OVER (PARTITION BY geoid)
               > (SELECT min(year) FROM acs_county)
           OR geoid IN (SELECT geoid FROM county_changes
                        WHERE kind = 'boundary')  AS trend_unavailable
FROM county_bridged
WHERE geoid IN (SELECT geoid FROM acs_county
                WHERE year = (SELECT max(year) FROM acs_county))
  AND state_fips <> '72'
ORDER BY geoid, year;


CREATE OR REPLACE TABLE county_latest AS
WITH latest AS (
    SELECT * FROM county
    WHERE year = (SELECT max(year) FROM acs_county)
      AND state_fips <> '72'
),
first AS (
    SELECT * FROM county_bridged
    WHERE year = (SELECT min(year) FROM acs_county)
      AND geoid NOT IN (SELECT geoid FROM county_changes WHERE kind = 'boundary')
),
joined AS (
    SELECT l.geoid,
           l.name,
           split_part(l.name, ', ', 1) AS county_name,
           split_part(l.name, ', ', 2) AS state_name,
           l.state_fips,
           l.year,
           f.year AS trend_from_year,
           f.geoid IS NULL AS trend_unavailable,

           l.population,
           l.housing_units,
           l.median_household_income,
           l.median_home_value,
           l.median_rent,
           l.median_contract_rent,
           l.median_real_estate_taxes_paid,
           l.mean_real_estate_taxes_paid,

           l.effective_tax_rate_agg,
           l.effective_property_tax_rate,
           l.tax_to_income_ratio,
           l.gross_rent_yield,
           l.net_of_tax_yield,
           l.price_to_income,
           l.rent_to_income,
           l.poverty_rate,
           l.renter_share,
           l.vacancy_rate,
           l.rental_vacancy_rate,

           l.unemployment_rate,
           l.unemployment_rough,
           l.jobs_per_resident,
           l.workplace_workers / NULLIF(f.workplace_workers, 0) - 1  AS job_growth,

           mp.main_place,
           mp.main_place_kind,
           mp.main_place_partial,
           mp.main_place_population,
           cb.cbsa_name,
           cb.cbsa_kind,

           m.net_migration,
           m.domestic_migration,
           m.net_migration_rate,
           m.domestic_migration_rate,
           m.international_migration_rate,

           -- total real change from the first ACS year to the latest
           l.real_median_home_value
               / NULLIF(f.real_median_home_value, 0) - 1           AS real_home_value_growth,
           l.real_median_rent
               / NULLIF(f.real_median_rent, 0) - 1                 AS real_rent_growth,
           l.real_mean_real_estate_taxes_paid
               / NULLIF(f.real_mean_real_estate_taxes_paid, 0) - 1 AS real_tax_growth,
           l.real_median_household_income
               / NULLIF(f.real_median_household_income, 0) - 1     AS real_income_growth,
           l.population / NULLIF(f.population, 0) - 1              AS population_growth,
           -- the same two changes in people, for ranking the biggest
           l.population - f.population                             AS population_change,
           l.workplace_workers - f.workplace_workers               AS job_change,

           p.permit_years,
           p.permits_per_year,
           1000 * p.permits_per_year / NULLIF(l.housing_units, 0)  AS permits_per_1000_units,
           p.multifamily_permit_share,

           l.tax_topcoded, l.value_topcoded, l.rent_topcoded,
           l.value_bottomcoded, l.rent_bottomcoded, l.low_reliability
    FROM latest l
    LEFT JOIN first f USING (geoid)
    LEFT JOIN permits_recent p USING (geoid)
    LEFT JOIN main_place mp USING (geoid)
    LEFT JOIN cbsa_county cb USING (geoid)
    LEFT JOIN migration m ON m.level = 'county' AND m.geoid = l.geoid
)
SELECT *,
       -- Percentile ranks, 0 = lowest in the group, 1 = highest. NULL metrics
       -- are ranked in their own partition so they stay NULL.
       CASE WHEN effective_tax_rate_agg IS NOT NULL THEN percent_rank() OVER (
           PARTITION BY effective_tax_rate_agg IS NULL
           ORDER BY effective_tax_rate_agg) END                  AS pctl_us_tax_rate,
       CASE WHEN effective_tax_rate_agg IS NOT NULL THEN percent_rank() OVER (
           PARTITION BY state_fips, effective_tax_rate_agg IS NULL
           ORDER BY effective_tax_rate_agg) END                  AS pctl_state_tax_rate,
       CASE WHEN gross_rent_yield IS NOT NULL THEN percent_rank() OVER (
           PARTITION BY gross_rent_yield IS NULL
           ORDER BY gross_rent_yield) END                        AS pctl_us_yield,
       CASE WHEN gross_rent_yield IS NOT NULL THEN percent_rank() OVER (
           PARTITION BY state_fips, gross_rent_yield IS NULL
           ORDER BY gross_rent_yield) END                        AS pctl_state_yield,
       CASE WHEN price_to_income IS NOT NULL THEN percent_rank() OVER (
           PARTITION BY price_to_income IS NULL
           ORDER BY price_to_income) END                         AS pctl_us_price_to_income,
       CASE WHEN price_to_income IS NOT NULL THEN percent_rank() OVER (
           PARTITION BY state_fips, price_to_income IS NULL
           ORDER BY price_to_income) END                         AS pctl_state_price_to_income,
       CASE WHEN permits_per_1000_units IS NOT NULL THEN percent_rank() OVER (
           PARTITION BY permits_per_1000_units IS NULL
           ORDER BY permits_per_1000_units) END                  AS pctl_us_permits,
       CASE WHEN permits_per_1000_units IS NOT NULL THEN percent_rank() OVER (
           PARTITION BY state_fips, permits_per_1000_units IS NULL
           ORDER BY permits_per_1000_units) END                  AS pctl_state_permits,
       CASE WHEN net_migration_rate IS NOT NULL THEN percent_rank() OVER (
           PARTITION BY net_migration_rate IS NULL
           ORDER BY net_migration_rate) END                      AS pctl_us_migration,
       CASE WHEN net_migration_rate IS NOT NULL THEN percent_rank() OVER (
           PARTITION BY state_fips, net_migration_rate IS NULL
           ORDER BY net_migration_rate) END                      AS pctl_state_migration
FROM joined
ORDER BY geoid;


-- Where each county's movers came from and went, from IRS address changes
-- summed over the years downloaded. One row per county and partner county:
-- people who moved in from the partner, people who moved out to it, and the
-- difference. Only the ten partners with the biggest net flow are kept. The
-- IRS leaves out any pair with fewer than 20 households moving in a year, so
-- a missing direction counts as zero here.
CREATE OR REPLACE TABLE county_flows AS
WITH pairs AS (
    SELECT origin, destination, sum(people) AS people
    FROM irs_county_flows
    GROUP BY ALL
),
sides AS (
    SELECT destination AS geoid, origin AS partner, people AS people_in, 0 AS people_out FROM pairs
    UNION ALL
    SELECT origin, destination, 0, people FROM pairs
)
SELECT geoid, partner,
       sum(people_in)                   AS people_in,
       sum(people_out)                  AS people_out,
       sum(people_in) - sum(people_out) AS net
FROM sides
WHERE geoid IN (SELECT geoid FROM county_latest)
  AND partner IN (SELECT geoid FROM county_latest)
GROUP BY geoid, partner
HAVING sum(people_in) <> sum(people_out)
QUALIFY row_number() OVER (
    PARTITION BY geoid ORDER BY abs(sum(people_in) - sum(people_out)) DESC, partner) <= 10
ORDER BY geoid, abs(net) DESC;


-- Moves between states, each pair once, in the direction more people went,
-- over the same IRS years as the county moves (the state file goes further
-- back, for the year-by-year movie).
CREATE OR REPLACE TABLE state_flows AS
WITH pairs AS (
    SELECT origin, destination, sum(people) AS people
    FROM irs_state_flows
    WHERE year BETWEEN (SELECT min(year) FROM irs_county_flows)
                   AND (SELECT max(year) FROM irs_county_flows)
    GROUP BY ALL
)
SELECT a.origin                     AS from_state,
       a.destination                AS to_state,
       a.people                     AS people_there,
       coalesce(b.people, 0)        AS people_back,
       a.people - coalesce(b.people, 0) AS net
FROM pairs a
LEFT JOIN pairs b ON b.origin = a.destination AND b.destination = a.origin
WHERE a.people > coalesce(b.people, 0)
ORDER BY net DESC;


CREATE OR REPLACE TABLE tract_latest AS
SELECT geoid,
       state_fips || county_fips AS county_geoid,
       state_fips,
       name,
       population,
       housing_units,
       median_household_income,
       median_home_value,
       median_rent,
       median_contract_rent,
       median_real_estate_taxes_paid,
       mean_real_estate_taxes_paid,
       effective_tax_rate_agg,
       effective_property_tax_rate,
       tax_to_income_ratio,
       gross_rent_yield,
       net_of_tax_yield,
       price_to_income,
       rent_to_income,
       poverty_rate,
       renter_share,
       vacancy_rate,
       rental_vacancy_rate,
       tax_topcoded, value_topcoded, rent_topcoded,
       value_bottomcoded, rent_bottomcoded, low_reliability
FROM tract
WHERE year = (SELECT max(year) FROM acs_tract)
ORDER BY geoid;


-- =====================================================================
-- Downtowns: how crowded the centres of the main cities are getting. The
-- cities are each state's biggest and the main city of every metro area of a
-- million people or more (see code/fetch_downtowns.py).
-- =====================================================================

-- People and homes per square mile of land within a mile of the city's centre
-- (see code/fetch_downtowns.py), in each survey period. A tract only partly
-- inside the circle counts with the share of its area inside. Margins of
-- error (90%) of a sum are the square root of the summed squares, the Census
-- Bureau's approximation; the land area has none.
CREATE OR REPLACE TABLE downtown_density AS
WITH parts AS (
    SELECT t.gnis_id, t.year, t.land_sqmi,
           a.population * t.share      AS people,
           a.housing_units * t.share   AS homes,
           t.population_moe * t.share  AS people_moe,
           t.housing_units_moe * t.share AS homes_moe
    FROM downtown_tracts t
    JOIN acs_tract a ON a.geoid = t.geoid AND a.year = t.year
),
sums AS (
    SELECT gnis_id, year,
           sum(people) AS people,
           sum(homes) AS homes,
           sqrt(sum(people_moe ^ 2)) AS people_moe,
           sqrt(sum(homes_moe ^ 2)) AS homes_moe,
           sum(land_sqmi) AS land_sqmi
    FROM parts
    GROUP BY ALL
)
SELECT d.gnis_id, d.state_fips, d.city, s.year,
       s.people, s.people_moe, s.homes, s.homes_moe, s.land_sqmi,
       s.people / s.land_sqmi      AS people_per_sqmi,
       s.people_moe / s.land_sqmi  AS people_per_sqmi_moe,
       s.homes / s.land_sqmi       AS homes_per_sqmi,
       s.homes_moe / s.land_sqmi   AS homes_per_sqmi_moe
FROM downtowns d
JOIN sums s USING (gnis_id)
ORDER BY d.state_fips, d.city_population DESC, s.year;

-- One row per city: the first and latest period side by side. A change counts
-- as real when it is bigger than the two margins of error combined (the Census
-- Bureau's test at 90% confidence); a smaller one could be survey noise.
CREATE OR REPLACE TABLE downtown_latest AS
WITH f AS (SELECT * FROM downtown_density WHERE year = (SELECT min(year) FROM downtown_density)),
     l AS (SELECT * FROM downtown_density WHERE year = (SELECT max(year) FROM downtown_density))
SELECT d.gnis_id,
       d.state_fips,
       s.name AS state_name,
       d.city,
       d.city_population,
       d.biggest_in_state,
       d.metro,
       d.metro_population,
       d.county_geoid,
       d.lat, d.lon, d.radius_miles, d.centre,
       f.year AS first_year,
       l.year AS latest_year,
       f.people_per_sqmi AS first_people_per_sqmi,
       l.people_per_sqmi,
       l.people_per_sqmi_moe,
       l.people,
       f.homes_per_sqmi AS first_homes_per_sqmi,
       l.homes_per_sqmi,
       l.people_per_sqmi / f.people_per_sqmi - 1 AS density_change,
       l.homes_per_sqmi / f.homes_per_sqmi - 1   AS homes_change,
       abs(l.people_per_sqmi - f.people_per_sqmi)
           > sqrt(l.people_per_sqmi_moe ^ 2 + f.people_per_sqmi_moe ^ 2) AS density_change_sure,
       abs(l.homes_per_sqmi - f.homes_per_sqmi)
           > sqrt(l.homes_per_sqmi_moe ^ 2 + f.homes_per_sqmi_moe ^ 2)   AS homes_change_sure
FROM downtowns d
JOIN f USING (gnis_id)
JOIN l USING (gnis_id)
JOIN state_latest s ON s.state_fips = d.state_fips
ORDER BY d.state_fips, d.city_population DESC;


-- =====================================================================
-- Movies: one row per place and year, for the map's year-by-year views.
-- =====================================================================

-- Net migration each year, July to July, as a share of the population at the
-- start of that year. 2011-2020 come from the Vintage 2020 estimates, the last
-- built on the 2010 census, which were never revised to match the 2020 census;
-- later years from the latest vintage. Each vintage's first year covers only
-- April to July of a census year, and has no July population before it, so it
-- drops out. Connecticut's planning regions are missing before 2021.
CREATE OR REPLACE TABLE movie_migration AS
WITH v AS (
    SELECT 2025 AS vintage, * FROM pep_migration
    UNION ALL BY NAME
    SELECT 2020 AS vintage, * FROM pep_migration_2010s
),
r AS (
    SELECT geoid, level, year,
           net_migration
               / NULLIF(lag(population) OVER w, 0)      AS net_migration_rate,
           domestic_migration
               / NULLIF(lag(population) OVER w, 0)      AS domestic_migration_rate
    FROM v
    WINDOW w AS (PARTITION BY geoid, level, vintage ORDER BY year)
)
SELECT geoid, year, net_migration_rate, domestic_migration_rate
FROM r
WHERE level = 'county'
  AND net_migration_rate IS NOT NULL
  AND geoid IN (SELECT geoid FROM county_latest)
ORDER BY geoid, year;


-- Homes given a permit each year, per 1,000 homes in the survey period
-- nearest that year (the earlier one on a tie). Counties that report no
-- permits in a year have no row for it.
CREATE OR REPLACE TABLE movie_permits AS
SELECT p.geoid, p.year,
       1000.0 * (p.units_1 + p.units_2 + p.units_3_4 + p.units_5plus)
           / NULLIF(h.housing_units, 0) AS permits_per_1000_units
FROM permits_county p
JOIN acs_county h ON h.geoid = p.geoid
WHERE p.geoid IN (SELECT geoid FROM county_latest)
QUALIFY row_number() OVER (PARTITION BY p.geoid, p.year
                           ORDER BY abs(h.year - p.year), h.year) = 1
ORDER BY p.geoid, p.year;


-- Moves between states, year by year: the fifteen biggest net moves each IRS
-- year, each pair once, in the direction more people went.
CREATE OR REPLACE TABLE movie_state_moves AS
WITH net AS (
    SELECT a.year,
           a.origin                          AS from_state,
           a.destination                     AS to_state,
           a.people                          AS people_there,
           coalesce(b.people, 0)             AS people_back,
           a.people - coalesce(b.people, 0)  AS net
    FROM irs_state_flows a
    LEFT JOIN irs_state_flows b
           ON b.year = a.year AND b.origin = a.destination AND b.destination = a.origin
    WHERE a.people > coalesce(b.people, 0)
)
SELECT * FROM net
QUALIFY row_number() OVER (PARTITION BY year ORDER BY net DESC, from_state, to_state) <= 15
ORDER BY year, net DESC;


-- Each state's net moves to and from the rest of the US, each IRS year, per
-- 1,000 residents on July 1 of the year before (when the moves began). The
-- IRS warns that changes in how it processes returns, to fight identity theft,
-- can affect comparisons between years: unusual_year marks a year whose total
-- of movers is more than 20% off the typical year's.
CREATE OR REPLACE TABLE movie_state_rate AS
WITH moves AS (
    SELECT year, state, sum(people) AS net
    FROM (SELECT year, destination AS state, people FROM irs_state_flows
          UNION ALL
          SELECT year, origin, -people FROM irs_state_flows)
    GROUP BY ALL
),
pop AS (
    SELECT geoid AS state, year, population FROM pep_migration WHERE level = 'state'
    UNION ALL
    SELECT geoid, year, population FROM pep_migration_2010s
    WHERE level = 'state' AND year < (SELECT min(year) FROM pep_migration)
),
totals AS (
    SELECT year, sum(people) AS movers FROM irs_state_flows GROUP BY year
)
SELECT m.year, m.state, m.net,
       1000.0 * m.net / p.population                          AS net_per_1000,
       t.movers,
       abs(t.movers / (SELECT median(movers) FROM totals) - 1) > 0.2 AS unusual_year
FROM moves m
JOIN pop p ON p.state = m.state AND p.year = m.year - 1
JOIN totals t ON t.year = m.year
ORDER BY m.year, m.state;
