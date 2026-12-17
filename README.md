# HolidayFlight

**Flying home for the holidays?** Less airport stress. More time with the people who matter.

**Live site:** https://danielhernandezgramajo-blip.github.io/christmas-airport-explorer-2026/

Holiday Season 2026–27, with a focus on 15 December 2026 to 5 January 2027.

![Home page with a short connection form](docs/screenshots/01-home.png)

## What it does

- **Check my connection.** Enter three airports, a date and your flight times. HolidayFlight shows the time you have, the steps you face and three things to do.
- **See your terminals.** Add your airlines, if you know them, to see where you land and leave, how to get between terminals and whether you pass security again. You can correct any terminal.
- **Know the checks you face.** Passport control, customs, bags, check-in, security and terminal changes are judged separately, with links to official pages. Entry and transit visas get a general alert, never personal advice.
- **Try a delay.** A slider from 0 to 2 hours shows what is left if the first flight is late, with last season's average or slower immigration wait where one is recorded.
- **When to arrive.** One time to be at the airport, from published airport or airline advice.
- **Look up an airport.** Busy days, advice and official links for 60 airports.
- **Read it in Spanish.** English is the default. Add `?lang=es`, or use the link in the header.
- **Share a trip.** Copy a link or save a card. Links hold only airports, dates, times and trip choices, and that part of the address is never sent to a server. Passport answers are never included. The link keeps your language.

| | |
|---|---|
| ![Connection result styled as a boarding pass](docs/screenshots/02-connection.png) | ![Recommended airport arrival time](docs/screenshots/03-departure.png) |
| ![Airport details beside a map](docs/screenshots/04-map.png) | ![Calendar of published busy days](docs/screenshots/05-analytics.png) |

![Expected terminals and how to change between them](docs/screenshots/11-terminals.png)

On a phone: [home](docs/screenshots/06-mobile-home.png), [connection](docs/screenshots/07-mobile-connection.png), [terminals](docs/screenshots/12-mobile-terminals.png), [arrival time](docs/screenshots/08-mobile-departure.png), [delay slider](docs/screenshots/09-mobile-delay.png), [shared card](docs/screenshots/10-journey-card.png).

## What the result means

HolidayFlight works out the time you have. It does not claim to know the time you need. Nobody publishes reliable figures for walking, security or bag collection, so those steps are named, not estimated. No result says a connection is safe, and none is a probability of missing a flight.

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

### Visit counter

`site/assets/count.js` can count visits with [GoatCounter](https://www.goatcounter.com/), which is free and uses no cookies. It is **off** until a site code is added to that file, and then the footer says so. It sends a fixed page or button name, the site that linked here and the screen size. GoatCounter works out the country from the IP address and does not store the address. Airports, dates, answers and the part of the address after `#` are never sent.

| Path | Contents |
|---|---|
| `data/curated/` | Figures copied from published sources, each with a source ID |
| `scripts/` | Download, build and publishing scripts |
| `site/` | The published website. `assets/planner.js` holds the connection and departure logic, `assets/transit.js` the terminal and transit rules, `assets/es.js` the Spanish text, and `assets/count.js` the optional visit counter |
| `tests/` | Data validation and browser checks |
| `docs/` | Methodology, data sources and licences |

## Data and method

The main sources are US Customs and Border Protection, the UK Civil Aviation Authority, EUROCONTROL, the US Transportation Security Administration, the US Department of Transportation, airport operators, Hopper, OurAirports and Wikipedia.

- [Data sources and licences](docs/DATA_SOURCES.md)
- [Methodology](docs/METHODOLOGY.md)

## Limitations

- It is a dated snapshot, not live information. Always follow your airline.
- Coverage differs by airport. US airports have the most data. Madrid, Tocumen and La Aurora have no open figures for waits or arrival delays.
- Past waits are records, not forecasts. US immigration waits cover 14 airports.
- Minimum connection times belong to airlines and tickets. Published guidance was found for Gatwick, Schiphol and Paris CDG only.
- Airline terminals cover 20 airports: New York JFK, Heathrow, Gatwick, Madrid, Barcelona, Paris CDG, Frankfurt, Munich, Lisbon, Dubai, Singapore, Tokyo Haneda, Dallas Fort Worth, Chicago O'Hare, Los Angeles, Toronto, Mexico City, Bogotá, São Paulo Guarulhos and Tocumen (Copa only). Amsterdam, Doha, Istanbul, Zurich and Hong Kong have one set of gates. Atlanta and Miami let you choose a terminal, but have no airline list. La Aurora and San Salvador have none, because no official list or transit rules were found. Elsewhere the site says it cannot verify the terminal.
- Mexico City's airlines were read from one day of the airport's flight board, so airlines that did not fly that day may be missing. Singapore, Munich and São Paulo list where you check in, which may not be where you land.
- Colombian and airport pages differ on who needs a transit visa in Bogotá. The site says so and sends you to your airline.
- The Spanish version covers the planner page. The data page, source titles and link previews are in English.
- Terminals change without notice. They are shown as expected, never as confirmed flight information.
- No open source gives past security waits or walking times, so none are estimated.
- Bag and security exceptions in the US are pilots and can change.
- December 2026 scheduled seats are not shown. OAG's terms prohibit republishing them, so the site links to OAG.
- Holiday forecasts were found for 12 of the 60 airports, many through press reports of operator figures.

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
node tests/mobile_check.mjs http://localhost:8000/
```

GitHub Actions also runs the phone checks in WebKit, the engine behind Safari.

Each push to `main` runs all tests and then deploys to GitHub Pages.

## What could come next

- Licensed seat capacity data, with permission from OAG or another provider
- Forecasts for more airports as operators publish them
- A January review comparing forecasts with actual traffic
- Surface access and catchment analysis for the London airports

## Licence

The code is under the [MIT licence](LICENSE). Data, bundled libraries and fonts keep their own terms. EUROCONTROL data is for non-commercial use and CAA data may not be sold, so check [the licences](docs/DATA_SOURCES.md) before reusing the dataset.
