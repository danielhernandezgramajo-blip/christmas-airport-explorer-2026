"""Build site/data/planner.json: the evidence used by the connection and departure planners,
site/data/places.json: the airports people can name as an origin or destination,
and site/data/terminals.json: airlines, terminals, transfers between them and transit rules.

Waiting and delay figures stay in the bands their publishers use. Percentiles are reported
as the band that contains them, because exact minutes cannot be recovered from banded counts.
"""
from __future__ import annotations

import csv
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW, CURATED, OUT = ROOT / "data/raw", ROOT / "data/curated", ROOT / "site/data/planner.json"
US = "ATL MIA JFK DFW ORD LAX SFO SEA IAH MCO CLT DEN LAS PHX".split()
UK = {"HEATHROW": "LHR", "GATWICK": "LGW", "LUTON": "LTN", "MANCHESTER": "MAN"}
CBP_BANDS = [  # CSV column, lower edge, upper edge (None: open-ended)
    ("Average_0_15_PassengerCount", 0, 15), ("Average_16_30_PassengerCount", 16, 30),
    ("Average_31_45_PassengerCount", 31, 45), ("Average_46_60_PassengerCount", 46, 60),
    ("Average_61_90_PassengerCount", 61, 90), ("Average_91_120_PassengerCount", 91, 120),
    ("Average_121_PassengerCount", 121, None)]
CAA_BANDS = [
    ("flights_more_than_15_minutes_early_percent", 0, 0), ("flights_15_minutes_early_to_1_minute_early_percent", 0, 0),
    ("flights_0_to_15_minutes_late_percent", 0, 15), ("flights_between_16_and_30_minutes_late_percent", 16, 30),
    ("flights_between_31_and_60_minutes_late_percent", 31, 60), ("flights_between_61_and_120_minutes_late_percent", 61, 120),
    ("flights_between_121_and_180_minutes_late_percent", 121, 180), ("flights_between_181_and_360_minutes_late_percent", 181, 360),
    ("flights_more_than_360_minutes_late_percent", 361, None)]
MIN_PASSENGERS = 1000  # below this an hourly figure is not published


def rows(path: Path) -> list[dict]:
    with open(path, encoding="utf-8-sig") as handle:
        return list(csv.DictReader(handle))


def summarise(counts: list[float], bands: list[tuple]) -> dict:
    total, result = sum(counts), {}
    for name, share in (("p50", 0.5), ("p75", 0.75), ("p90", 0.9)):
        running = 0.0
        for count, (_, low, high) in zip(counts, bands):
            running += count
            if running >= share * total - 1e-9:
                result[name] = [low, high]
                break
    for limit in (15, 30, 60):
        result[f"over{limit}"] = round(100 * sum(c for c, (_, low, _) in zip(counts, bands) if low > limit) / total, 1)
    return {"n": round(total), **result}


def build_cbp() -> tuple[dict, dict]:
    """Waits by landing hour, for each airport and for each terminal whose building has not changed since."""
    halls = {(row["iata"], row["cbp_terminal"]): row["code"] for row in rows(CURATED / "terminals.csv") if row["cbp_terminal"]}
    seen, airports, terminals = set(), {}, defaultdict(dict)
    for code in US:
        hours = defaultdict(lambda: {"counts": [0] * len(CBP_BANDS), "us": [0, 0], "non": [0, 0]})
        for row in rows(RAW / f"cbp_{code}.csv"):
            hall = halls.get((code, row["TerminalName"].strip()))
            seen.add((code, row["TerminalName"].strip()))
            for key in [(None, row["HourRange"][:2]), (None, "all")] + ([(hall, row["HourRange"][:2]), (hall, "all")] if hall else []):
                cell = hours[key]
                cell["counts"] = [a + int(row[col]) for a, (col, _, _) in zip(cell["counts"], CBP_BANDS)]
                for group, prefix in (("us", "Usa"), ("non", "NonUsa")):
                    people = int(row[f"{prefix}PassengerCount"])
                    cell[group][0] += people
                    cell[group][1] += people * int(row[f"{prefix}PassengerAverageWait"])
        for (hall, hour), cell in sorted(hours.items(), key=lambda item: (item[0][0] or "", item[0][1])):
            if sum(cell["counts"]) < MIN_PASSENGERS:
                continue
            target = airports.setdefault(code, {}) if hall is None else terminals[code].setdefault(hall, {})
            target[hour] = {**summarise(cell["counts"], CBP_BANDS), "avg_us": round(cell["us"][1] / cell["us"][0]) if cell["us"][0] else None,
                            "avg_non": round(cell["non"][1] / cell["non"][0]) if cell["non"][0] else None}
    if set(halls) - seen:
        raise SystemExit(f"Terminal names not in the CBP files: {set(halls) - seen}")
    return airports, terminals


def build_caa() -> dict:
    cells = defaultdict(lambda: {"counts": [0.0] * len(CAA_BANDS), "cancelled": 0})
    for month in ("202512", "202601"):
        for row in rows(RAW / f"caa_punctuality_{month}.csv"):
            code = UK.get(row["reporting_airport"])
            if not code:
                continue
            kind = "domestic" if row["origin_destination_country"] == "UNITED KINGDOM" else "international"
            cell = cells[code, row["arrival_departure"], kind]
            cancelled = int(row["number_flights_cancelled"] or 0)
            # CAA percentages include cancelled and unmatched flights in the denominator.
            base = int(row["number_flights_matched"]) + int(row["actual_flights_unmatched"] or 0) + cancelled
            cell["counts"] = [a + base * float(row[col] or 0) / 100 for a, (col, _, _) in zip(cell["counts"], CAA_BANDS)]
            cell["cancelled"] += cancelled
    result = defaultdict(lambda: {"arrivals": {}, "departures": {}})
    for (code, direction, kind), cell in sorted(cells.items()):
        result[code]["arrivals" if direction == "A" else "departures"][kind] = {**summarise(cell["counts"], CAA_BANDS), "cancelled": cell["cancelled"]}
    return result


def build_guidance() -> tuple[dict, dict]:
    arrive = defaultdict(dict)
    for row in rows(CURATED / "arrival_guidance.csv"):
        for kind in ("domestic", "short", "long"):
            if row[f"{kind}_h"]:
                arrive[row["iata"]][kind] = {"hours": float(row[f"{kind}_h"]), "source": row["source_id"]}
    connect = {row["iata"]: {"same": int(row["same_terminal_min"] or 0) or None, "different": int(row["different_terminal_min"] or 0) or None,
                             "text": row["text"], "source": row["source_id"]} for row in rows(CURATED / "connection_guidance.csv")}
    return arrive, connect


def build_deadlines() -> dict:
    result = defaultdict(dict)
    for row in rows(CURATED / "airline_deadlines.csv"):
        result[row["scope"]][row["kind"]] = {"bag": int(row["bag_min"] or 0) or None, "gate": int(row["gate_min"] or 0) or None,
                                             "airline": row["airline"], "source": row["source_id"]}
    return result


def build_gates() -> dict:
    """What each airline itself publishes: when boarding closes, or by when it wants you at the gate or on board."""
    return {row["airline"]: {key: value for key, value in (("domestic", int(row["domestic_min"] or 0)), ("international", int(row["international_min"] or 0)),
                                                           ("kind", row["kind"]), ("source", row["source_id"])) if value} for row in rows(CURATED / "airline_gate_rules.csv")}


def build_us_arrivals() -> dict:
    table = rows(CURATED / "us_arrival_punctuality_dec2025.csv")
    result = {code: {row["scheduled_arrival"][:2] if row["scheduled_arrival"] != "total" else "all": float(row[code]) for row in table}
              for code in table[0] if code not in ("scheduled_arrival", "US30")}
    return {**result, "LAS": {"all": 77.9}}


def build_exceptions() -> dict:
    """Pilot routes on which some passengers keep their bags checked through, or skip a second security check."""
    result = defaultdict(list)
    for row in rows(CURATED / "us_transfer_exceptions.csv"):
        result[f"{row['from']}-{row['via']}"].append({"bags": row["skips_bags"] == "1", "security": row["skips_security"] == "1", "airlines": row["airlines"],
                                                      "codes": row["codes"].split(), "source": row["source_id"]})
    return result


def build_terminals(waits: dict) -> dict:
    """Airlines and terminals from each airport's own pages. Empty values are dropped, so a missing key means not known."""
    tidy = lambda cell: {k: v for k, v in cell.items() if v not in ("", None, [], {})}
    airports = defaultdict(lambda: {"terminals": {}, "airlines": defaultdict(list), "transfers": [], "rules": []})
    for row in rows(CURATED / "terminals.csv"):
        airports[row["iata"]]["terminals"][row["code"]] = row["name"]
        airports[row["iata"]]["source"] = row["source_id"]
        if row["note"]:
            airports[row["iata"]]["note"] = row["note"]
    airlines = {row["code"]: row["name"] for row in rows(CURATED / "airlines.csv")}
    for row in rows(CURATED / "airline_terminals.csv"):
        airport, arrive, leave = airports[row["iata"]], row["arrival_terminals"].split(), row["departure_terminals"].split()
        if set(arrive + leave) - set(airport["terminals"]) or row["airline"] not in airlines or not (arrive or leave):
            raise SystemExit(f"Unknown terminal or airline: {row}")
        airport["airlines"][row["airline"]].append(tidy({
            "arr": arrive, "dep": leave, "applies": row["applies"].replace("any", ""), "routes": row["routes"].split(), "hours": row["hours"], "note": row["note"],
            "source": row["source_id"], "checked": row["verified"], "from": row["valid_from"], "to": row["valid_to"]}))
    for row in rows(CURATED / "terminal_transfers.csv"):
        airports[row["iata"]]["transfers"].append(tidy({
            "a": row["from"].split(), "b": row["to"].split(), "flow": row["flow"], "mode": row["mode"], "leaves": row["leaves_secure"], "security": row["security"],
            "ride": row["ride"], "service": row["service"], "advice": int(row["advice_min"] or 0) or None, "text": row["text"], "source": row["source_id"]}))
    for row in rows(CURATED / "transit_rules.csv"):
        airports[row["iata"]]["rules"].append({"id": row["procedure"], "in": row["from_zone"], "out": row["to_zone"], "status": row["status"], "text": row["text"], "source": row["source_id"]})
    documents = {row["region"]: {"airside": row["airside_visa"], "text": row["text"], "sources": row["source_ids"].split()} for row in rows(CURATED / "entry_documents.csv")}
    return {"airlines": airlines, "airports": {code: tidy(cell) for code, cell in sorted(airports.items())}, "documents": documents, "immigration": waits}


SPELLING = {"BOG": "Bogotá"}  # the open list drops the accent here, unlike for other Colombian cities


def build_places() -> dict:
    """Airports with scheduled flights, so any origin or destination can be named. Public domain, from OurAirports."""
    countries = {row["code"]: [row["name"], "Europe" if row["continent"] == "EU" or row["code"] in ("TR", "CY") else "Other"] for row in rows(RAW / "countries.csv")}
    covered = {a["iata"]: a for a in json.loads((ROOT / "site/data/airports.json").read_text(encoding="utf-8"))}
    found = {}
    for row in rows(RAW / "ourairports.csv"):
        code = row["iata_code"]
        if not re.fullmatch("[A-Z]{3}", code) or (code not in covered and (row["scheduled_service"] != "yes" or row["type"] not in ("large_airport", "medium_airport"))):
            continue
        city = covered[code]["city"] if code in covered else SPELLING.get(code) or re.sub(r"\s*\(.*", "", row["municipality"]) or row["name"]
        name = covered[code]["name"] if code in covered else re.sub(r"\s*(International)?\s*Airport$", "", row["name"]) or row["name"]
        rank = 0 if code in covered else 1 if row["type"] == "large_airport" else 2
        if code not in found or rank < found[code][4]:
            found[code] = [code, city, name, row["iso_country"], rank]
    missing = set(covered) - set(found)
    if missing:
        raise SystemExit(f"Covered airports missing from OurAirports: {missing}")
    airports = sorted(found.values(), key=lambda a: (a[4], a[0]))
    return {"countries": {c: countries[c] for c in sorted({a[3] for a in airports})}, "airports": [a[:4] for a in airports]}


def main() -> None:
    arrive, connect = build_guidance()
    waits, by_terminal = build_cbp()
    terminals = build_terminals(by_terminal)
    data = {"immigration": waits, "uk": build_caa(), "us_arrivals_on_time": build_us_arrivals(), "arrive": arrive, "connect": connect,
            "deadlines": build_deadlines(), "gates": build_gates(), "exceptions": build_exceptions()}
    known = {row["id"] for row in rows(CURATED / "sources.csv")}
    used = {cell["source"] for group in arrive.values() for cell in group.values()} | {c["source"] for c in connect.values()}
    used |= {cell["source"] for group in data["deadlines"].values() for cell in group.values()} | {cell["source"] for cell in data["gates"].values()}
    used |= {cell["source"] for group in data["exceptions"].values() for cell in group}
    used |= {source for cell in terminals["documents"].values() for source in cell["sources"]}
    for airport in terminals["airports"].values():
        used |= {airport["source"]} | {cell["source"] for cell in airport.get("transfers", []) + airport.get("rules", []) + [c for group in airport.get("airlines", {}).values() for c in group]}
    if used - known:
        raise SystemExit(f"Unknown sources: {used - known}")
    OUT.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    (ROOT / "site/data/terminals.json").write_text(json.dumps(terminals, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    places = build_places()
    (ROOT / "site/data/places.json").write_text(json.dumps(places, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"terminals.json: {sum(1 for a in terminals['airports'].values() if 'airlines' in a)} airports with airline terminals")
    print(f"places.json: {len(places['airports'])} airports")
    print(f"planner.json: immigration waits for {len(data['immigration'])} airports, delay bands for {len(data['uk'])}")


if __name__ == "__main__":
    main()
