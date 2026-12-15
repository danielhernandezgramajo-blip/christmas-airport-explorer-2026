"""Build site/data/planner.json: the evidence used by the connection and departure planners.

Waiting and delay figures stay in the bands their publishers use. Percentiles are reported
as the band that contains them, because exact minutes cannot be recovered from banded counts.
"""
from __future__ import annotations

import csv
import json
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


def build_cbp() -> dict:
    result = {}
    for code in US:
        hours = defaultdict(lambda: {"counts": [0] * len(CBP_BANDS), "us": [0, 0], "non": [0, 0]})
        for row in rows(RAW / f"cbp_{code}.csv"):
            for key in (row["HourRange"][:2], "all"):
                cell = hours[key]
                cell["counts"] = [a + int(row[col]) for a, (col, _, _) in zip(cell["counts"], CBP_BANDS)]
                for group, prefix in (("us", "Usa"), ("non", "NonUsa")):
                    people = int(row[f"{prefix}PassengerCount"])
                    cell[group][0] += people
                    cell[group][1] += people * int(row[f"{prefix}PassengerAverageWait"])
        result[code] = {
            key: {**summarise(cell["counts"], CBP_BANDS),
                  "avg_us": round(cell["us"][1] / cell["us"][0]) if cell["us"][0] else None,
                  "avg_non": round(cell["non"][1] / cell["non"][0]) if cell["non"][0] else None}
            for key, cell in sorted(hours.items()) if sum(cell["counts"]) >= MIN_PASSENGERS}
    return result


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


def build_us_arrivals() -> dict:
    table = rows(CURATED / "us_arrival_punctuality_dec2025.csv")
    result = {code: {row["scheduled_arrival"][:2] if row["scheduled_arrival"] != "total" else "all": float(row[code]) for row in table}
              for code in table[0] if code not in ("scheduled_arrival", "US30")}
    return {**result, "LAS": {"all": 77.9}}


def main() -> None:
    arrive, connect = build_guidance()
    data = {"immigration": build_cbp(), "uk": build_caa(), "us_arrivals_on_time": build_us_arrivals(), "arrive": arrive, "connect": connect,
            "deadlines": build_deadlines()}
    known = {row["id"] for row in rows(CURATED / "sources.csv")}
    used = {cell["source"] for group in arrive.values() for cell in group.values()} | {c["source"] for c in connect.values()}
    used |= {cell["source"] for group in data["deadlines"].values() for cell in group.values()}
    if used - known:
        raise SystemExit(f"Unknown sources: {used - known}")
    OUT.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"planner.json: immigration waits for {len(data['immigration'])} airports, delay bands for {len(data['uk'])}")


if __name__ == "__main__":
    main()
