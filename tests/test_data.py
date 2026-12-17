"""Validation of the exported dataset. Runs offline against the committed snapshot."""
import csv
import json
import re
from datetime import date
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
AIRPORTS = json.loads((ROOT / "site/data/airports.json").read_text(encoding="utf-8"))
INSIGHTS = json.loads((ROOT / "site/data/insights.json").read_text(encoding="utf-8"))
BY_CODE = {a["iata"]: a for a in AIRPORTS}
REQUESTED = "LHR LGW LTN MAD BCN CDG AMS FRA DXB DOH ATL JFK MIA LAX MEX PTY GUA SIN HND IST".split()


def curated(name):
    with open(ROOT / "data/curated" / name, encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def test_requested_airports_present_and_unique():
    assert len(BY_CODE) == len(AIRPORTS) == 60
    assert not set(REQUESTED) - set(BY_CODE)


# Independent reference positions, so a wrong join to OurAirports is caught.
@pytest.mark.parametrize("code,lat,lon", [
    ("LHR", 51.47, -0.45), ("LTN", 51.87, -0.37), ("ATL", 33.64, -84.43), ("DXB", 25.25, 55.36),
    ("SYD", -33.95, 151.18), ("GUA", 14.58, -90.53), ("PTY", 9.07, -79.38), ("HND", 35.55, 139.78),
    ("SIN", 1.36, 103.99), ("GRU", -23.43, -46.47), ("IST", 41.26, 28.74), ("GVA", 46.24, 6.11),
])
def test_coordinates(code, lat, lon):
    assert BY_CODE[code]["lat"] == pytest.approx(lat, abs=0.05)
    assert BY_CODE[code]["lon"] == pytest.approx(lon, abs=0.05)


def test_ranks_match_passenger_totals():
    ranked = [a for a in AIRPORTS if a["global_rank"]]
    assert [a["global_rank"] for a in ranked] == list(range(1, 51))
    assert [a["passengers_2025"] for a in AIRPORTS] == sorted((a["passengers_2025"] for a in AIRPORTS), reverse=True)
    floor = ranked[-1]["passengers_2025"]
    for a in AIRPORTS:
        if not a["global_rank"]:
            assert a["passengers_2025"] < floor and a["region_rank"] is None
    for region in {a["region"] for a in ranked}:
        ranks = [a["region_rank"] for a in ranked if a["region"] == region]
        assert ranks == list(range(1, len(ranks) + 1))


def test_uplift_recalculates_from_source_values():
    for a in AIRPORTS:
        f = a["forecast"]
        if f and f["peak_uplift_pct"] is not None:
            assert f["peak_unit"] == "passengers"
            expected = (f["peak_value"] / (a["passengers_2025"] / 365) - 1) * 100
            assert f["peak_uplift_pct"] == pytest.approx(expected, abs=0.06)


def test_forecast_dates_are_in_season():
    for a in AIRPORTS:
        for day in (a["forecast"] or {}).get("peak_dates", []):
            assert date(2026, 12, 13) <= date.fromisoformat(day) <= date(2027, 1, 4), a["iata"]


def test_every_figure_has_a_source():
    known = set(INSIGHTS["sources"])
    for a in AIRPORTS:
        assert a["passengers_source"] in known
        for key in ("forecast", "advice", "latest", "last_season"):
            assert a[key] is None or a[key]["source"] in known
    for source in INSIGHTS["sources"].values():
        assert source["url"].startswith("https://") and source["licence"] and source["accessed"]


def test_missing_values_are_null_not_zero():
    assert BY_CODE["SAW"]["eurocontrol"]["dec_2025_delay_minutes"] is None
    assert BY_CODE["LHR"]["forecast"] is None
    assert BY_CODE["GUA"]["passengers_yoy"] is None
    christmas = INSIGHTS["season_days"].index("2025-12-25")
    assert BY_CODE["DUB"]["eurocontrol"]["season_daily_flights"][christmas] is None


def test_tsa_comparison_uses_matching_weekdays():
    t = INSIGHTS["tsa"]
    for now, before in zip(t["dates_2026"], t["dates_2025"]):
        assert date.fromisoformat(now).weekday() == date.fromisoformat(before).weekday()
    pairs = [(n, b) for n, b in zip(t["values_2026"], t["values_2025"]) if n is not None]
    now, before = sum(p[0] for p in pairs), sum(p[1] for p in pairs)
    assert (now, before) == (t["month_to_date_2026"], t["matched_days_2025"])
    assert t["month_to_date_change_pct"] == pytest.approx((now / before - 1) * 100, abs=0.06)


def test_no_oag_figures_are_redistributed():
    """OAG's terms prohibit redistribution, so OAG may only ever appear as a link."""
    for path in (ROOT / "data/curated").glob("*.csv"):
        for row in curated(path.name):
            if path.name != "sources.csv":
                assert "oag" not in row.get("source_id", "").lower()
    assert INSIGHTS["sources"]["oag_link"]["kind"] == "link only"


def test_published_files_contain_no_secrets():
    pattern = re.compile(r"(api[_-]?key|secret|password|bearer)\s*[:=]\s*['\"][\w-]{12,}|gh[pousr]_\w{20,}|AKIA[0-9A-Z]{16}", re.I)
    for path in (ROOT / "site").rglob("*"):
        if path.suffix in {".js", ".json", ".html", ".css"} and "vendor" not in path.parts:
            assert not pattern.search(path.read_text(encoding="utf-8")), path


def test_site_paths_are_relative():
    """GitHub Pages serves project sites from a subpath, so root-relative URLs would break."""
    for page in ("index.html", "analytics.html"):
        html = (ROOT / "site" / page).read_text(encoding="utf-8")
        for url in re.findall(r'(?<![\w-])(?:src|href)="([^"]+)"', html):
            assert not url.startswith("/"), url
            if not url.startswith(("http", "#", "__SITE_URL__")):  # the deploy step fills in the address
                assert (ROOT / "site" / re.split("[?#]", url)[0]).exists(), url


PLANNER = json.loads((ROOT / "site/data/planner.json").read_text(encoding="utf-8"))


def test_planner_bands_are_ordered_and_shares_fall():
    cells = [c for hours in PLANNER["immigration"].values() for c in hours.values()]
    cells += [c for a in PLANNER["uk"].values() for d in a.values() for c in d.values()]
    for c in cells:
        assert c["p50"][0] <= c["p75"][0] <= c["p90"][0]
        assert 100 >= c["over15"] >= c["over30"] >= c["over60"] >= 0


def test_planner_medians_agree_with_shares():
    for hours in PLANNER["immigration"].values():
        for c in hours.values():
            assert (c["p50"][0] > 15) == (c["over15"] > 50) or abs(c["over15"] - 50) < 0.1
            assert (c["p90"][0] > 60) == (c["over60"] > 10) or abs(c["over60"] - 10) < 0.1


def test_planner_hours_add_up_to_no_more_than_the_total():
    for hours in PLANNER["immigration"].values():
        total = hours["all"]["n"]
        assert 0.97 * total <= sum(c["n"] for h, c in hours.items() if h != "all") <= total


def test_planner_sources_exist_and_us_airports_are_covered():
    cells = [c for group in ("arrive", "deadlines") for a in PLANNER[group].values() for c in a.values()] + list(PLANNER["connect"].values())
    assert all(c["source"] in INSIGHTS["sources"] for c in cells)
    assert set(PLANNER["immigration"]) == {a["iata"] for a in AIRPORTS if a["country"] == "United States"}


PLACES = json.loads((ROOT / "site/data/places.json").read_text(encoding="utf-8"))


def test_places_cover_every_airport_on_the_map():
    codes = [a[0] for a in PLACES["airports"]]
    assert len(codes) == len(set(codes)) and set(BY_CODE) <= set(codes)
    assert all(re.fullmatch("[A-Z]{3}", c) for c in codes)
    for code, city, name, country in PLACES["airports"]:
        assert city and name and country in PLACES["countries"], code


def test_place_countries_agree_with_the_map():
    for code, _, _, country in PLACES["airports"]:
        if code in BY_CODE:
            assert PLACES["countries"][country][0] == BY_CODE[code]["country"], code


def test_transfer_exceptions_are_sourced():
    codes = {a[0] for a in PLACES["airports"]}
    for route, rule in [(route, rule) for route, rules in PLANNER["exceptions"].items() for rule in rules]:
        assert set(route.split("-")) <= codes and rule["source"] in INSIGHTS["sources"] and (rule["bags"] or rule["security"]), route


def test_jfk_afternoon_matches_the_published_example():
    cell = PLANNER["immigration"]["JFK"]["15"]
    assert (cell["n"], cell["avg_non"], cell["over30"], cell["over60"]) == (63015, 45, 30.7, 14.0)


TERMINALS = json.loads((ROOT / "site/data/terminals.json").read_text(encoding="utf-8"))


def test_every_terminal_row_is_known_sourced_and_dated():
    sources, listed = INSIGHTS["sources"], {(r["iata"], r["code"]) for r in curated("terminals.csv")}
    names = {r["code"] for r in curated("airlines.csv")}
    seen = set()
    for row in curated("airline_terminals.csv"):
        arrive, leave = row["arrival_terminals"].split(), row["departure_terminals"].split()
        assert arrive or leave, row
        assert all((row["iata"], t) in listed for t in arrive + leave), row
        assert row["airline"] in names and row["source_id"] in sources and sources[row["source_id"]]["url"].startswith("https://")
        assert date(2026, 12, 1) <= date.fromisoformat(row["verified"]) <= date(2026, 12, 31)
        assert row["applies"] in ("any", "domestic", "international", "schengen", "non_schengen")
        assert re.fullmatch(r"(\d\d:\d\d-\d\d:\d\d)?", row["hours"]) and re.fullmatch(r"([A-Z]{3}( |$))*", row["routes"])
        key = (row["iata"], row["airline"], row["applies"], row["routes"], row["hours"], row["valid_from"])
        assert key not in seen, key
        seen.add(key)


def test_terminal_coverage_is_stated_honestly():
    covered = {code for code, a in TERMINALS["airports"].items() if "airlines" in a}
    assert covered == set("JFK LHR LGW MAD BCN CDG FRA DXB DFW ORD LAX PTY BOG MEX GRU LIS YYZ SIN HND MUC".split())
    assert {c for c, a in TERMINALS["airports"].items() if len(a["terminals"]) == 1} == {"AMS", "DOH", "IST", "HKG", "ZRH"}
    assert not {"GUA", "SAL"} & set(TERMINALS["airports"]) and "airlines" not in TERMINALS["airports"]["MIA"] and "airlines" not in TERMINALS["airports"]["ATL"]


def test_gate_rules_are_published_and_dated():
    names = {r["code"] for r in curated("airlines.csv")}
    for row in curated("airline_gate_rules.csv"):
        assert row["airline"] in names and row["kind"] in {"closes", "gate", "aboard"}
        assert INSIGHTS["sources"][row["source_id"]]["url"].startswith("https://") and date.fromisoformat(row["verified"])
        assert all(10 <= int(row[k]) <= 60 for k in ("domestic_min", "international_min") if row[k])


def test_transit_rules_and_transfers_are_sourced():
    statuses = {"required", "not", "conditional"}
    for row in curated("transit_rules.csv"):
        assert row["status"] in statuses and row["text"] and row["source_id"] in INSIGHTS["sources"]
    for row in curated("terminal_transfers.csv"):
        assert row["leaves_secure"] in {"yes", "no", "maybe"} and row["security"] in statuses and row["source_id"] in INSIGHTS["sources"]
    for cell in TERMINALS["documents"].values():
        assert cell["sources"] and all(s in INSIGHTS["sources"] for s in cell["sources"])


def test_terminal_waits_add_up_to_the_airport_where_every_hall_is_listed():
    for code in ("ATL", "MIA", "DFW", "ORD"):
        assert sum(hall["all"]["n"] for hall in TERMINALS["immigration"][code].values()) == pytest.approx(PLANNER["immigration"][code]["all"]["n"], abs=3)
    assert set(TERMINALS["immigration"]["JFK"]) == {"4", "8"}


def test_link_previews_are_complete():
    SITE = Path(__file__).resolve().parents[1] / "site"
    png = (SITE / "assets/social-preview.png").read_bytes()
    assert png[1:4] == b"PNG" and (int.from_bytes(png[16:20], "big"), int.from_bytes(png[20:24], "big")) == (1200, 630) and len(png) < 300_000
    for page in ("index.html", "analytics.html"):
        html = (SITE / page).read_text()
        for name in ("og:title", "og:description", "og:image", "og:url", "twitter:card", "twitter:title", "twitter:description", "twitter:image"):
            assert html.count(f'="{name}"') == 1, (page, name)
        # GitHub Actions replaces __SITE_URL__ with the public address, so every one of these is absolute.
        assert html.count("__SITE_URL__/assets/social-preview.png") == 2 and 'rel="canonical" href="__SITE_URL__/' in html
