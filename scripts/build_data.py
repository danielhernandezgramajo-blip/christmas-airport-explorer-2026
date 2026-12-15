"""Validate, merge and export the dashboard data.

Inputs : data/raw (official downloads) and data/curated (hand-checked facts,
         each with a source_id that must exist in sources.csv)
Outputs: site/data/airports.json and site/data/insights.json
"""
from __future__ import annotations

import json
import re
from datetime import date, timedelta
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW, CURATED, OUT = ROOT / "data/raw", ROOT / "data/curated", ROOT / "site/data"
SNAPSHOT_DATE = "2026-12-15"
SEASON = pd.date_range("2025-12-15", "2026-01-05").strftime("%Y-%m-%d").tolist()
ICAO = {
    "LHR": "EGLL", "LGW": "EGKK", "LTN": "EGGW", "MAN": "EGCC", "MAD": "LEMD", "BCN": "LEBL",
    "CDG": "LFPG", "AMS": "EHAM", "FRA": "EDDF", "FCO": "LIRF", "IST": "LTFM", "SAW": "LTFJ",
    "DUB": "EIDW", "ZRH": "LSZH", "GVA": "LSGG",
}


def curated(name: str) -> pd.DataFrame:
    return pd.read_csv(CURATED / name, keep_default_na=False)


def number(value):
    """Blank cells become None; whole numbers become int."""
    if value in ("", None) or pd.isna(value):
        return None
    value = float(value)
    return int(value) if value.is_integer() else value


def change(now: float, before: float) -> float:
    return round((now / before - 1) * 100, 1)


def build_bts() -> dict:
    frame = pd.read_json(RAW / "bts_t100.json")
    frame["month"] = frame["reporting_month"].astype(str).str[:7]
    for column in ("total_seats", "total_passengers", "total_departures"):
        frame[column] = pd.to_numeric(frame[column])
    table = frame.set_index(["origin_airport_code", "month"])
    latest = frame["month"].max()
    year_before = f"{int(latest[:4]) - 1}{latest[4:]}"
    result = {}
    for code in frame["origin_airport_code"].unique():
        dec25, dec24 = table.loc[(code, "2025-12")], table.loc[(code, "2024-12")]
        now, before = table.loc[(code, latest)], table.loc[(code, year_before)]
        result[code] = {
            "dec_2025_seats": int(dec25.total_seats),
            "dec_2025_passengers": int(dec25.total_passengers),
            "dec_2025_seats_yoy": change(dec25.total_seats, dec24.total_seats),
            "latest_month": latest,
            "latest_seats": int(now.total_seats),
            "latest_seats_yoy": change(now.total_seats, before.total_seats),
        }
    return result


def build_eurocontrol() -> dict:
    traffic = pd.concat(pd.read_csv(RAW / f"airport_traffic_{y}.csv") for y in (2025, 2026))
    delays = pd.read_csv(RAW / "pre_departure_delays_2025.csv")
    traffic["FLT_DATE"] = traffic["FLT_DATE"].astype(str).str[:10]
    latest = traffic["FLT_DATE"].max()[:7]
    month = int(latest[5:])
    result = {}
    for iata, icao in ICAO.items():
        rows = traffic[traffic.APT_ICAO == icao]
        season = rows[rows.FLT_DATE.isin(SEASON)].set_index("FLT_DATE")["FLT_TOT_1"]
        totals = rows[rows.MONTH_NUM == month].groupby("YEAR")["FLT_TOT_1"].sum()
        dec = delays[(delays.APT_ICAO == icao) & (delays.MONTH_NUM == 12)]
        dec = dec.dropna(subset=["DLY_ALL_PRE_2", "FLT_DEP_IFR_2"])
        departures = dec.FLT_DEP_IFR_2.sum()
        result[iata] = {
            # A missing date means no flights were reported (for example Dublin on 25 December).
            "season_daily_flights": [number(season.get(day)) for day in SEASON],
            "season_peak_date": season.idxmax(),
            "season_peak_flights": int(season.max()),
            "latest_month": latest,
            "latest_flights": int(totals[2026]),
            "latest_flights_yoy": change(totals[2026], totals[2025]),
            "dec_2025_delay_minutes": round(dec.DLY_ALL_PRE_2.sum() / departures, 1) if departures else None,
            "dec_2025_delay_days": int(len(dec)),
        }
    return result


def read_tsa() -> dict:
    daily = {}
    for name in ("tsa_2024.html", "tsa_2025.html", "tsa_current.html"):
        html = (RAW / name).read_text(errors="ignore")
        for day, value in re.findall(r"(\d+/\d+/\d{4})\s*</td>\s*<td[^>]*>\s*([\d,]+)", html):
            month, dom, year = map(int, day.split("/"))
            daily[date(year, month, dom).isoformat()] = int(value.replace(",", ""))
    return daily


def build_tsa() -> dict:
    daily = read_tsa()
    latest = max(daily)

    # Compare the same weekdays: 1 December 2026 is a Tuesday, so shift 2025 by 364 days.
    current = [d for d in daily if d >= "2026-12-01"]
    paired = {d: (date.fromisoformat(d) - timedelta(days=364)).isoformat() for d in current}
    total_now, total_before = sum(daily[d] for d in current), sum(daily[p] for p in paired.values())
    window = [d.strftime("%Y-%m-%d") for d in pd.date_range("2026-12-01", "2027-01-05")]
    matched = [(date.fromisoformat(d) - timedelta(days=364)).isoformat() for d in window]
    last = {d: v for d, v in daily.items() if "2025-12-15" <= d <= "2026-01-05"}
    return {
        "dates_2026": window,
        "values_2026": [daily.get(d) for d in window],
        "dates_2025": matched,
        "values_2025": [daily.get(d) for d in matched],
        "latest_date": latest,
        "month_to_date_2026": total_now,
        "matched_days_2025": total_before,
        "matched_range_2025": [min(paired.values()), max(paired.values())],
        "month_to_date_change_pct": change(total_now, total_before),
        "last_season_peak": max(last, key=last.get),
        "last_season_peak_value": max(last.values()),
        "last_season_low": min(last, key=last.get),
        "last_season_low_value": min(last.values()),
    }


def build_airports(bts: dict, euro: dict) -> list[dict]:
    meta = curated("airports.csv").merge(curated("annual_passengers_2025.csv"), on="iata", validate="1:1")
    reference = pd.read_csv(RAW / "ourairports.csv", keep_default_na=False)
    reference = reference[reference.type == "large_airport"].set_index("iata_code")
    countries = pd.read_csv(RAW / "countries.csv", keep_default_na=False).set_index("code")["name"]
    forecasts = curated("festive_forecasts_2026.csv").set_index("iata")
    advice = curated("advice.csv").set_index("iata")
    latest = curated("latest_2026.csv").set_index("iata")
    last_season = curated("last_season_2025.csv").set_index("iata")
    punctuality = curated("us_departure_punctuality_dec2025.csv").set_index("code")["on_time_departure_pct"]
    ranked = meta[meta.global_rank != ""].copy()
    ranked["global_rank"] = ranked.global_rank.astype(int)
    regional = ranked.sort_values("global_rank").groupby("region").cumcount() + 1
    regional_rank = dict(zip(ranked.sort_values("global_rank").iata, regional))

    airports = []
    for row in meta.itertuples():
        code, place = row.iata, reference.loc[row.iata]
        passengers = int(row.passengers_2025)
        item = {
            "iata": code, "icao": place.icao_code or place.ident, "name": row.name, "city": row.city,
            "country": countries[place.iso_country], "region": row.region,
            "lat": round(float(place.latitude_deg), 4), "lon": round(float(place.longitude_deg), 4),
            "passengers_2025": passengers, "passengers_period": row.period,
            "passengers_yoy": number(row.yoy_pct), "passengers_source": row.source_id,
            "global_rank": number(row.global_rank),
            "region_rank": int(regional_rank[code]) if code in regional_rank else None,
            "website": row.website or None, "website_check": row.website_check or None,
            "security_url": row.security_url or None, "security_kind": row.security_kind or None,
            "forecast": None, "advice": None, "latest": None, "last_season": None,
            "bts": bts.get(code), "eurocontrol": euro.get(code),
            "on_time_departures_dec_2025": number(punctuality.get(code)),
        }
        if code in forecasts.index:
            f = forecasts.loc[code]
            comparable = f.comparable_to_average == "yes" and f.peak_unit == "passengers"
            peak = number(f.peak_value)
            item["forecast"] = {
                "period": [f.period_start, f.period_end] if f.period_start else None,
                "total": number(f.period_total), "change_pct": number(f.period_change_pct),
                "peak_dates": f.peak_dates.split("|") if f.peak_dates else [],
                "peak_value": peak, "peak_unit": f.peak_unit or None,
                # Peak forecast day against the average day of 2025.
                "peak_uplift_pct": change(peak, passengers / 365) if comparable else None,
                "statement": f.statement, "source": f.source_id,
            }
        if code in advice.index:
            item["advice"] = {"text": advice.loc[code].advice, "source": advice.loc[code].source_id}
        if code in latest.index:
            l = latest.loc[code]
            item["latest"] = {"metric": l.metric, "period": l.period, "value": int(l.value),
                              "yoy": float(l.yoy_pct), "source": l.source_id}
        if code in last_season.index:
            s = last_season.loc[code]
            item["last_season"] = {"peak_date": s.peak_date, "peak_value": int(s.peak_value),
                                   "unit": s.unit, "note": s.note, "source": s.source_id}
        airports.append(item)
    return sorted(airports, key=lambda a: -a["passengers_2025"])


def validate(airports: list[dict], source_ids: set[str]) -> None:
    for a in airports:
        assert -90 <= a["lat"] <= 90 and -180 <= a["lon"] <= 180, a["iata"]
        used = [a["passengers_source"]] + [a[k]["source"] for k in ("forecast", "advice", "latest", "last_season") if a[k]]
        assert set(used) <= source_ids, (a["iata"], used)
    order = [a["iata"] for a in airports if a["global_rank"]]
    by_rank = sorted((a for a in airports if a["global_rank"]), key=lambda a: a["global_rank"])
    assert order == [a["iata"] for a in by_rank], "published rank disagrees with passenger totals"


def main() -> None:
    sources = curated("sources.csv").to_dict("records")
    airports = build_airports(build_bts(), build_eurocontrol())
    validate(airports, {s["id"] for s in sources})
    hours = curated("us_departure_punctuality_by_hour_dec2025.csv")
    insights = {
        "snapshot_date": SNAPSHOT_DATE,
        "season_days": SEASON,
        "tsa": build_tsa(),
        "punctuality_by_hour": {"labels": hours.hour.tolist(), "values": hours.on_time_departure_pct.tolist()},
        "us_on_time_average": 70.6,
        "sources": {s.pop("id"): s for s in sources},
    }
    OUT.mkdir(parents=True, exist_ok=True)
    for name, payload in (("airports.json", airports), ("insights.json", insights)):
        (OUT / name).write_text(json.dumps(payload, ensure_ascii=False, indent=1, allow_nan=False) + "\n", encoding="utf-8")
    print(f"{len(airports)} airports, {sum(bool(a['forecast']) for a in airports)} with a published 2026 festive forecast")


if __name__ == "__main__":
    main()
