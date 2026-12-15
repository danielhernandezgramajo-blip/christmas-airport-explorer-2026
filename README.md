# Christmas Airport Traffic Explorer 2026

An interactive map and dashboard of airport activity for Christmas 2026. It covers 60 airports, the peak travel days that operators have published, and official links for waiting times and passenger advice.

**Live site:** https://danielhernandezgramajo-blip.github.io/christmas-airport-explorer-2026/

![World map of airports with a search box, filters and an airport list](docs/screenshots/01-map.png)

## Why I built it

Festive travel information is scattered across airport press releases, government statistics and news reports. This project puts it in one place and shows where each figure came from. It builds on my earlier research into airport accessibility and catchment areas for Heathrow, Gatwick and Luton.

Created by Daniel Hernandez, MSc Applied Artificial Intelligence, University of Westminster. This is an independent project. It is not sponsored or endorsed by the university or by any airport, airline or data provider.

## What it found

All figures are from the snapshot dated 15 December 2026.

- Dubai, the world's second-busiest airport in 2025, expects 7 million passengers this December. A trade report puts that 19.5% below the record 8.7 million of December 2025.
- US airports screened 28.8 million passengers from 1 to 13 December, 5.4% fewer than on the same weekdays last year.
- Geneva says its peak Saturdays could exceed 80,000 passengers, at least 63.6% above its average day in 2025.
- Nine of the 15 European airports analysed had their busiest day of last season on Friday 19 December 2025.
- At the 30 largest US airports, 87.6% of flights scheduled between 06:00 and 06:59 left on time in December 2025. Between 20:00 and 20:59 it was 60.9%.

## Features

- **Map** of 60 airports, with markers sized by 2025 passengers and grouped where they overlap
- **Search** by airport name, city or IATA code, plus filters for region, country, passenger volume and available data
- **Airport panels** with forecasts, peak dates, rankings, delays, operator advice and official links
- **Peak-day calendar** from 13 December to 4 January
- **Rankings** worldwide and by region, and a comparison of up to three airports
- **December 2025 and 2026** compared for US passenger screening
- **Missing data** labelled as unavailable

| | |
|---|---|
| ![Geneva panel beside a map of Europe](docs/screenshots/02-airport-panel.png) | ![Calendar of published peak days](docs/screenshots/04-peak-calendar.png) |
| ![Bar chart of peak days against an average day](docs/screenshots/05-peak-uplift.png) | ![US passenger screening and punctuality charts](docs/screenshots/06-us-traffic.png) |

## How it works

```
official downloads ──> scripts/fetch_sources.py ──> data/raw/   (not committed)
hand-checked figures ─────────────────────────────> data/curated/*.csv
                                                         │
                                       scripts/build_data.py (pandas)
                                                         │
                                                  site/data/*.json ──> site/ ──> GitHub Pages
```

The site is plain HTML, CSS and JavaScript with no build step. It uses Leaflet for the map and Chart.js for two charts. Libraries, fonts and map outlines are bundled, so the page makes no third-party requests and needs no API keys.

| Path | Contents |
|---|---|
| `data/curated/` | Figures copied from published sources, each with a source ID |
| `scripts/` | Download, build and publishing scripts |
| `site/` | The published website |
| `tests/` | Data validation and browser checks |
| `docs/` | Methodology, data sources and licences |

## Data and method

The main sources are EUROCONTROL, the UK Civil Aviation Authority, the US Transportation Security Administration, the US Department of Transportation, airport operators, Hopper, OurAirports and Wikipedia.

- [Data sources and licences](docs/DATA_SOURCES.md)
- [Methodology](docs/METHODOLOGY.md)

## Limitations

- It is a dated snapshot, not a live feed.
- There is no congestion score. A busy airport does not necessarily have long queues, and no open dataset links the two worldwide.
- Average security waiting times are unavailable because no comparable, reusable source was found. The site links to official pages instead.
- December 2026 scheduled seats are not shown. OAG publishes them, but its terms prohibit republishing, so the site links to OAG.
- Forecasts were found for 12 of the 60 airports, many through press reports of operator figures.
- Passenger rankings use 2025 totals compiled by Wikipedia contributors from ACI and operator data.

## Run it locally

You need Python 3.9 or later.

```bash
cd site && python3 -m http.server 8000
```

Then open http://localhost:8000. To rebuild the data and run its tests:

```bash
pip install -r requirements.txt
python scripts/fetch_sources.py
python scripts/build_data.py
python -m pytest tests
```

The browser checks need Node.js and Google Chrome, with the site running:

```bash
npm install --no-save playwright-core@1 axe-core@4
node tests/browser_check.mjs http://localhost:8000/
```

Each push to `main` runs all tests and then deploys to GitHub Pages.

## What could come next

- Licensed seat capacity data, with permission from OAG or another provider
- Forecasts for more airports as operators publish them
- A January review comparing forecasts with actual traffic
- Surface access and catchment analysis for the London airports

## Licence

The code is under the [MIT licence](LICENSE). Data, bundled libraries and fonts keep their own terms. EUROCONTROL data is for non-commercial use and CAA data may not be sold, so check [the licences](docs/DATA_SOURCES.md) before reusing the dataset.
