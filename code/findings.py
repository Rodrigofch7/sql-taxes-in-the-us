#!/usr/bin/env python
"""Turn the written findings into text whose numbers come from the database.

Usage:
    python code/findings.py        # print every finding as it would be published

Each entry in data/metadata/findings.json is a claim plus the query behind it:

    {
      "id":       "short-slug",
      "headline": "Text with {placeholders}",
      "body":     "The short explanation shown above the chart, with {placeholders:pct1}",
      "detail":   "Optional: what to keep in mind, shown below the chart",
      "sql":      "SELECT ... AS some_value, <condition> AS holds"
    }

The query must return exactly one row. Its `holds` column says whether the
claim is still true; every other column can be used as a placeholder. Nothing
in the text is typed in by hand, so a data refresh updates the numbers, and a
finding that has stopped being true fails the build instead of going stale.

A finding may also carry a "chart": a chart type, its labels, and a second
query whose rows are the data drawn (see web/report-charts.js for the row shape
each type expects). The chart's own text can use the same placeholders. Its
"source" names the data behind it, joined with "+": acs-latest (the latest
survey period), acs-trend (first to latest period), permits, cpi (inflation),
pep (Census population estimates, for migration), irs (IRS moves between places)
and downtowns (survey tracts within a mile of each downtown).

Placeholder formats: pct0, pct1, pct2 (0.123 -> 12%), usd, int, num1, x1 (3.4x),
times1 (3.4 times), times0 (3 times), usd3 ($1,851,083 -> $1,850,000),
signed0 (+12%). With no format the value is
inserted as is.
"""
import json
import math
import os
import re
import sys

import duckdb

DB_PATH = "data/processed/acs.duckdb"
FINDINGS_PATH = "data/metadata/findings.json"

FORMATS = {
    "pct0": lambda v: f"{100 * v:.0f}%",
    "pct1": lambda v: f"{100 * v:.1f}%",
    "pct2": lambda v: f"{100 * v:.2f}%",
    "signed0": lambda v: f"{100 * v:+.0f}%",
    "usd": lambda v: f"${v:,.0f}",
    "usd3": lambda v: f"${float(f'{v:.3g}'):,.0f}",
    "int": lambda v: f"{v:,.0f}",
    "num1": lambda v: f"{v:,.1f}",
    "x1": lambda v: f"{v:.1f}×",
    "times1": lambda v: f"{v:.1f} times",
    "times0": lambda v: f"{v:.0f} times",
}
SOURCES = {"acs-latest", "acs-trend", "permits", "cpi", "pep", "irs", "downtowns"}
PLACEHOLDER = re.compile(r"\{(\w+)(?::(\w+))?\}")


def fill(template, values, finding_id):
    def replace(match):
        name, fmt = match.groups()
        if name not in values:
            raise ValueError(f"{finding_id}: text uses {{{name}}} but the query has no such column")
        value = values[name]
        if value is None:
            raise ValueError(f"{finding_id}: {name} is NULL")
        if fmt is None:
            return str(value)
        if fmt not in FORMATS:
            raise ValueError(f"{finding_id}: unknown format {fmt!r}")
        return FORMATS[fmt](value)

    return PLACEHOLDER.sub(replace, template)


def compact(value):
    """Six significant digits: plenty for a chart, and a much smaller file."""
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            return None
        return int(value) if value.is_integer() else float(f"{value:.6g}")
    return value


def render_chart(con, chart, values, finding_id):
    cursor = con.execute(chart["sql"])
    columns = [d[0] for d in cursor.description]
    rows = [dict(zip(columns, map(compact, row))) for row in cursor.fetchall()]
    if not rows:
        raise ValueError(f"{finding_id}: chart query returned no rows")

    def text(value):
        if isinstance(value, str):
            return fill(value, values, finding_id)
        if isinstance(value, dict):
            return {k: text(v) for k, v in value.items()}
        return value

    unknown = set(chart.get("source", "acs-latest").split("+")) - SOURCES
    if unknown:
        raise ValueError(f"{finding_id}: unknown chart source {sorted(unknown)}")
    spec = {k: text(v) for k, v in chart.items() if k != "sql"}
    return {**spec, "rows": rows}


def render_findings(con, path=FINDINGS_PATH):
    """Return the findings ready to publish; raise if any no longer holds."""
    with open(path) as f:
        findings = json.load(f)

    rendered = []
    for finding in findings:
        cursor = con.execute(finding["sql"])
        rows = cursor.fetchall()
        if len(rows) != 1:
            raise ValueError(f"{finding['id']}: query returned {len(rows)} rows, expected 1")
        values = dict(zip([d[0] for d in cursor.description], rows[0]))
        if values.get("holds") is not True:
            raise ValueError(f"{finding['id']}: no longer holds ({values}); rewrite or remove it")
        item = {
            "id": finding["id"],
            "kicker": finding.get("kicker", ""),
            "headline": fill(finding["headline"], values, finding["id"]),
            "body": fill(finding["body"], values, finding["id"]),
            "sql": finding["sql"],
        }
        if "detail" in finding:
            item["detail"] = fill(finding["detail"], values, finding["id"])
        if "chart" in finding:
            item["chart"] = render_chart(con, finding["chart"], values, finding["id"])
        rendered.append(item)
    return rendered


DOCS_PATH = "docs/findings.md"
SITE_URL = "https://rodrigofch7.github.io/sql-taxes-in-the-us/findings.html"
CTE_START = re.compile(r"\),\s*(\w+) AS \(")
BREAK_BEFORE = re.compile(
    r"(?<!LEFT)(?<!UNION)\s+(?=(?:WITH|SELECT|FROM|WHERE|LEFT JOIN|JOIN|GROUP BY|ORDER BY|QUALIFY|HAVING|UNION ALL)\b)")


def readable(sql):
    """The one-line queries of findings.json, one clause per line. Text inside
    quotes is left alone."""
    parts = re.split(r"('(?:[^']|'')*')", sql)
    out = "".join(part if i % 2 else CTE_START.sub(r"),\n\1 AS (", BREAK_BEFORE.sub("\n", part))
                  for i, part in enumerate(parts))
    return out.strip()


def write_docs(findings, path=DOCS_PATH, source=FINDINGS_PATH):
    """docs/findings.md: each published finding with the queries behind it."""
    with open(source) as f:
        charts = {item["id"]: item["chart"]["sql"] for item in json.load(f) if "chart" in item}
    lines = [
        "# The findings and the queries behind them",
        "",
        f"The site's [Findings page]({SITE_URL}) shows these without the code. This file adds,",
        "for each one, the DuckDB query that produces its numbers and the query behind its chart.",
        "Both run against `data/processed/acs.duckdb` (see the README to build it). The query's",
        "`holds` column must be true or the build stops, so a finding that stops being true",
        "cannot be published.",
        "",
        "Generated by `code/export_web.py` from `data/metadata/findings.json`; edit that file, not this one.",
    ]
    for i, finding in enumerate(findings, 1):
        lines += ["", f"## {i}. {finding['headline']}", "", finding["body"], "",
                  "The numbers:", "", "```sql", readable(finding["sql"]), "```"]
        if finding["id"] in charts:
            lines += ["", "The chart:", "", "```sql", readable(charts[finding["id"]]), "```"]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write("\n".join(lines) + "\n")
    print(f"   {path}: {len(findings)} findings with their queries")


def main():
    con = duckdb.connect(DB_PATH, read_only=True)
    try:
        findings = render_findings(con)
    except ValueError as e:
        sys.exit(f"FAILED  {e}")
    for finding in findings:
        print(f"\n## {finding['headline']}\n{finding['body']}")
        if "detail" in finding:
            print(f"   ({finding['detail']})")
        if "chart" in finding:
            chart = finding["chart"]
            print(f"   [chart: {chart['type']}, {len(chart['rows'])} rows] {chart['title']}")
    print(f"\n{len(findings)} findings hold.")


if __name__ == "__main__":
    main()
