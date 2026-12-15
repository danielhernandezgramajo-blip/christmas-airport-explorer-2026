# Christmas Travel Planner 2026

**Flying home for Christmas?** Check your connection, plan your airport arrival and travel with greater confidence.

**Live site:** https://danielhernandezgramajo-blip.github.io/christmas-airport-explorer-2026/

![Home page with three options: check my connection, plan my departure, explore airports](docs/screenshots/01-home.png)

## What it does

- **Check my connection.** Enter a layover at any of 60 airports. The planner shows the time left if your first flight is late, each step in the terminal, and what to do next.
- **Plan my departure.** Get an arrival time from published airport or airline advice, with bag and gate deadlines where they could be verified.
- **Explore airports.** A map of 60 airports with published peak days, advice and official links.
- **Share a journey.** Copy a link or save a card. Links hold only airports, dates, times and choices, and that part of the address is never sent to a server.
- **Analytics.** Rankings, comparisons, charts, method and sources, on their own page.

| | |
|---|---|
| ![Connection result with three delay scenarios](docs/screenshots/02-connection.png) | ![Departure plan with an arrival time](docs/screenshots/03-departure.png) |
| ![Airport panel beside a map of Europe](docs/screenshots/04-map.png) | ![Calendar of published peak days](docs/screenshots/05-analytics.png) |

On a phone: [home](docs/screenshots/06-mobile-home.png), [connection](docs/screenshots/07-mobile-connection.png), [departure](docs/screenshots/08-mobile-departure.png).

## What the rating means

The rating is not a probability of missing your flight. No open data could support one. It compares your layover with published guidance, after allowing for a possible delay, recorded immigration waits and the gate deadline. Steps with no published time, such as security and walking, are shown without a number. You can add your own allowance.

Created by Daniel Hernandez, MSc Applied Artificial Intelligence, University of Westminster. This is an independent project. It is not sponsored or endorsed by the university or by any airport, airline or data provider. It builds on my earlier research into airport accessibility and catchment areas for Heathrow, Gatwick and Luton.

## How it works

```
official downloads ──> scripts/fetch_sources.py ──> data/raw/   (not committed)
hand-checked figures ─────────────────────────────> data/curated/*.csv
                                                         │
                                       scripts/build_data.py and build_planner.py
                                                         │
                                                  site/data/*.json ──> site/ ──> GitHub Pages
```

The site is plain HTML, CSS and JavaScript with no build step. It uses Leaflet for the map and Chart.js for two charts. Libraries, fonts and map outlines are bundled, so the page makes no third-party requests and needs no API keys.

| Path | Contents |
|---|---|
| `data/curated/` | Figures copied from published sources, each with a source ID |
| `scripts/` | Download, build and publishing scripts |
| `site/` | The published website. `assets/planner.js` holds the planner logic |
| `tests/` | Data validation and browser checks |
| `docs/` | Methodology, data sources and licences |

## Data and method

The main sources are US Customs and Border Protection, the UK Civil Aviation Authority, EUROCONTROL, the US Transportation Security Administration, the US Department of Transportation, airport operators, Hopper, OurAirports and Wikipedia.

- [Data sources and licences](docs/DATA_SOURCES.md)
- [Methodology](docs/METHODOLOGY.md)

## Limitations

- It is a dated snapshot, not live information. Always follow your airline.
- Coverage differs by airport. US airports have the most data. Madrid, Tocumen and La Aurora have no open figures for waits or arrival delays.
- Minimum connection times belong to airlines and tickets. Published guidance was found for Gatwick and Schiphol only.
- No open source gives past security waits or walking times, so none are estimated.
- Last Christmas does not predict this one.
- December 2026 scheduled seats are not shown. OAG's terms prohibit republishing them, so the site links to OAG.
- Festive forecasts were found for 12 of the 60 airports, many through press reports of operator figures.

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
python scripts/build_planner.py
python -m pytest tests
node tests/planner_check.mjs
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
