"""Download the open official datasets used by the pipeline into data/raw/.

Only sources whose terms allow automated download and reuse are fetched here.
OAG is deliberately absent: its website terms prohibit automated access and
redistribution without written permission (see docs/DATA_SOURCES.md).
"""
from __future__ import annotations

import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

RAW = Path(__file__).resolve().parents[1] / "data" / "raw"
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; data-pipeline/1.0)"}
EUROCONTROL = "https://www.eurocontrol.int/performance/data/download/csv"
US_AIRPORTS = "ATL DFW ORD DEN LAX JFK MCO MIA LAS SFO CLT SEA PHX IAH".split()


def bts_url() -> str:
    codes = ",".join(f"'{c}'" for c in US_AIRPORTS)
    query = {
        "$select": "reporting_month,origin_airport_code,total_departures,total_passengers,total_seats",
        "$where": f"origin_airport_code in({codes}) and reporting_month>='2024-12-01'",
        "$order": "reporting_month",
        "$limit": "5000",
    }
    return "https://data.bts.gov/resource/r495-tyji.json?" + urllib.parse.urlencode(query)


SOURCES = {
    "ourairports.csv": "https://davidmegginson.github.io/ourairports-data/airports.csv",
    "countries.csv": "https://davidmegginson.github.io/ourairports-data/countries.csv",
    "airport_traffic_2025.csv": f"{EUROCONTROL}/airport_traffic_2025.csv",
    "airport_traffic_2026.csv": f"{EUROCONTROL}/airport_traffic_2026.csv",
    "pre_departure_delays_2025.csv": f"{EUROCONTROL}/all_pre_departure_delays_2025.csv",
    "tsa_2024.html": "https://www.tsa.gov/travel/passenger-volumes/2024",
    "tsa_2025.html": "https://www.tsa.gov/travel/passenger-volumes/2025",
    "tsa_current.html": "https://www.tsa.gov/travel/passenger-volumes",
    "bts_t100.json": bts_url(),
    "caa_punctuality_202512.csv": "https://www.caa.co.uk/Documents/Download/24022/3d82eddc-84f7-4692-bc12-a9ab96562d04/1710",
    "caa_punctuality_202601.csv": "https://www.caa.co.uk/Documents/Download/26825/de96ee2c-f138-4043-b7d5-08a1edf7a5c8/1719",
}
CBP_AIRPORTS = "ATL MIA JFK DFW ORD LAX SFO SEA IAH MCO CLT DEN LAS PHX".split()


def requests() -> list[tuple[str, urllib.request.Request]]:
    result = [(name, urllib.request.Request(url, headers=HEADERS)) for name, url in SOURCES.items()]
    for code in CBP_AIRPORTS:  # the same export the CBP Airport Wait Times page offers as a download
        body = json.dumps({"Id": code, "FromDate": "2025-12-15", "ToDate": "2026-01-05"}).encode()
        headers = {**HEADERS, "Content-Type": "application/json"}
        result.append((f"cbp_{code}.csv", urllib.request.Request("https://awt.cbp.gov/api/waitTime/csv", data=body, headers=headers)))
    return result


def main() -> int:
    RAW.mkdir(parents=True, exist_ok=True)
    failed = []
    for name, request in requests():
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                body = response.read()
            if name.endswith(".json"):
                json.loads(body)
            (RAW / name).write_bytes(body)
            print(f"ok      {name:32} {len(body):>12,} bytes")
        except Exception as error:  # keep any earlier copy and report the failure
            failed.append(name)
            print(f"FAILED  {name:32} {error}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
