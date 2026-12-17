# HolidayFlight methodology

Snapshot date: 15 December 2026. Terminals and transit rules: 16 December 2026.

## Types of figure

The site keeps these apart because they measure different things.

| Type | What is shown |
|---|---|
| Actual traffic | Passengers in 2025, daily European flights, US passengers screened |
| Scheduled seats | Departing seats at US airports in December 2025, as reported by carriers. December 2026 seats are not shown |
| Forecast demand | Holiday forecasts from airport operators, and Hopper's outlook for the US |
| Immigration waits | Recorded at 14 US airports, 15 December 2025 to 5 January 2026 |
| Arrival delays | Recorded at four UK airports, December 2025 and January 2026. At US airports, only the share of domestic flights on time |
| Security waits | Unavailable. The site links to official live pages where they exist |
| Airport and airline advice | Arrival times, connection times and deadlines, each with its source |
| Estimated congestion | Not produced. There was no evidence to support a worldwide method |

## Connections

`time left = layover − chosen delay − recorded US immigration wait − gate buffer`

The logic is in `site/assets/planner.js`. It gives the time available. It does not estimate the time needed, and no probability is calculated.

| Result | When it appears |
|---|---|
| Not enough time | Nothing is left before the gate buffer, even with an on-time landing |
| Very short connection | The average immigration wait alone uses all the time |
| Shorter than advised | Below connection guidance published for Gatwick, Schiphol or Paris CDG |
| Risky on separate tickets | Layover, after the average immigration wait, is below the arrival advice for a new trip |
| Little room for delays | Landing an hour late, with the slower wait, leaves nothing |
| Self-transfer: confirm each step | Separate tickets that pass the checks above |
| Possible, with steps to confirm | One ticket that passes the checks above |
| Room for delays, with steps to confirm | Landing two hours late, with the slower wait, still leaves an hour. The hour is a display rule, not a required time |

- **No reassuring result.** An earlier version let a traveller's own allowance produce "Comfortable" or "Reasonable". That was misleading, because the allowance covered steps nobody had measured. The allowance and both labels were removed.
- **Unknown steps.** Leaving the plane, passport control outside the US, bags, security and walking are named in the result. They are never counted as zero, and never given an estimate.
- **Immigration.** US Customs and Border Protection counts passengers in waiting-time bands, by the hour their flight landed. The average is the published average for US citizens or for everyone else, weighted by passengers. The slower wait is the top of the band holding the 90th percentile of all passengers. Hours with fewer than 1,000 passengers use all hours. The slider keeps the scheduled landing hour. These are records of last season, not forecasts for a 2026 date.
- **Gate buffer.** The traveller's own figure comes first, then the deadline published by the connecting airline (`airline_gate_rules.csv`, 17 airlines), then an illustrative 15 minutes for domestic and 30 for international flights. Airlines publish different things: the time boarding closes, the time to be at the gate, or the time to be on board. The label says which. One airline's rule is never applied to another airline.
- **One airline is not one ticket.** Flying the same airline twice never changes the result. The page asks about the booking instead.
- **US arrivals.** Passengers normally collect checked bags and pass security again, even when bags are tagged through. If an old link says otherwise, the result explains the conflict. Flights from preclearance airports ask whether immigration is done before departure. Routes in the One Stop Security and remote baggage screening pilots show those steps as "May apply", because only some passengers qualify. They are listed in `data/curated/us_transfer_exceptions.csv`.
- **Passport control elsewhere.** The Schengen area, the Common Travel Area and staying airside are considered before the country of each airport. Where the answer is not certain, the step shows as "May apply".
- **Arrival advice.** Used for connections only on separate tickets, where the traveller checks in again. It is not a minimum connection time.

### Check of the JFK example

Recalculated from the source file on 15 December 2026, for flights that landed between 15:00 and 15:59 from 15 December 2025 to 5 January 2026:

| Figure | Value | Covers |
|---|---|---|
| Passengers counted in the bands | 63,015 | All passports, all terminals |
| Average wait | 45 min | Non-US citizens |
| Average wait | 11 min | US citizens |
| Waited over 30 min | 30.7% | All passports |
| Waited over 60 min | 14.0% | All passports |

UK arrival delays combine the Civil Aviation Authority's percentage bands, weighted by flights. They are shown as context and do not change the result.

## Terminals and transit

The logic is in `site/assets/transit.js`, and the facts are in `data/curated/`:

| File | Contents |
|---|---|
| `airline_terminals.csv` | Airport, airline, arrival and departure terminals, type of flight, routes, hours, note, source, date verified, and start and end dates where published |
| `terminals.csv` | Terminal names, and the matching name in the US immigration file |
| `terminal_transfers.csv` | How to change terminal, whether you leave the secure area, security, published ride time, published connection time |
| `transit_rules.csv` | Airport rules for passport control, exit, security, bags and customs |
| `airline_gate_rules.csv` | Published gate or boarding deadline by airline, with what the deadline means |
| `entry_documents.csv` | General travel document alerts by country |

**Expected terminals.** The most specific published line wins: route, then hours, then type of flight. If several terminals remain, all are shown and the traveller is asked to check. The traveller's own choice always replaces the expected terminal. Airlines are the operating airline, not the one that sold the ticket.

| Airport | Airlines listed |
|---|---|
| SIN | 89 |
| DXB | 88 |
| LHR | 82 |
| MAD | 80 |
| FRA | 77 |
| BCN | 76 |
| LAX | 71 |
| MUC | 70 |
| JFK | 69 |
| CDG | 60 |
| YYZ | 52 |
| LGW | 50 |
| ORD | 47 |
| LIS | 40 |
| HND | 35 |
| GRU | 33 |
| BOG | 29 |
| DFW | 20 |
| MEX | 12 |
| PTY | 1 |

Amsterdam, Doha, Istanbul, Zurich and Hong Kong have one set of gates. Atlanta and Miami have terminal names but no airline list: Atlanta's page gives no concourses, and Miami's site could not be opened. No official list or transit procedure was found for La Aurora or San Salvador, so their checks stay at Unable to verify. Mexico City's list comes from its flight board on 16 December 2026. Singapore, Munich and São Paulo list check-in terminals.

**Eight checks.** Entry immigration, exit passport control, customs, baggage collection, baggage recheck, check-in, security and terminal transfer are judged separately. Each is Required, Normally not required, Conditional or Unable to verify, with a reason and, where there is one, a source.

- An unanswered question gives Conditional. A missing rule gives Unable to verify. Neither is treated as "not required".
- In the US, immigration and customs happen at the first airport, even between two international flights. Preclearance counts only when the traveller confirms it.
- Zones are domestic, Schengen and outside Schengen. Terminal changes outside the secure area can also mean entering the country.
- Gatwick has no airside transit, so international connections pass UK border control there. At Heathrow, most connections on one booking stay airside, and everyone passes security.
- Madrid, Barcelona, Doha, Istanbul and Dubai follow the rules on each airport's own connection page. They are not applied to other airports in the region.
- Bogotá screens every passenger connecting from abroad. Two international flights with bags tagged through stay airside; collecting bags or checking in again means entering Colombia.
- Canada runs border control at Toronto even between two international flights.
- Mexico City and São Paulo publish bag rules for international to domestic connections. São Paulo's comes from LATAM and is shown as Conditional for everyone.
- Bag exceptions on US routes apply only to the airlines that run them.

**Terminal records for immigration.** Terminal figures are used for JFK Terminals 4 and 8, Atlanta Concourses E and F, the three Miami terminals, and Los Angeles Terminals 7 and B. JFK Terminals 1, 5 and 7 are left out because airlines or arrival halls have moved since last season. If an hour has fewer than 1,000 passengers at the terminal, the airport figure for that hour is used and labelled.

**Documents.** Alerts are general. The site does not ask for nationality, passport number or booking reference, and gives no personal visa decision.

## Arrival advice

Airport advice comes first, then airline advice for that airport, then general advice for the region. General advice is labelled. It already includes security, so security is not added again. Advised times are recommendations, not measured waits.

## Airports covered

The planners accept about 3,200 airports with scheduled flights, from OurAirports, so any origin or destination can be named. Detailed data exists for 60. Those 60 are the 50 busiest airports of 2025, plus ten added for traveller interest: Gatwick, Luton, Manchester, Dublin, Zurich, Geneva, Sydney, Mexico City, Tocumen and La Aurora. The ten have no global or regional rank, because airports between them and the top 50 are not in the dataset.

## Calculations

- **Marker size.** Marker area is proportional to 2025 passengers. Very small markers have a minimum size so that they stay visible. Colour shows only whether a 2026 holiday forecast was found.
- **Regional rank.** Position within the region among the global top 50.
- **Peak-day difference.** `peak-day passengers ÷ (2025 passengers ÷ 365) − 1`. Both figures count passengers. Airports that forecast flights, or give no daily figure, are left out. Where an operator says "more than" or "up to", the stated number is used and the wording is shown.
- **US screening comparison.** Each day in 2026 is compared with the day 364 days earlier, so weekdays match. The change covers only days already published for 2026.
- **European peak day.** The day with the most arrivals and departures between 15 December 2025 and 5 January 2026.
- **European delay.** Total pre-departure delay minutes divided by flights with delay data, for December 2025.
- **US punctuality.** The share of flights leaving less than 15 minutes late, as published by the US Department of Transportation. It cannot be compared with the European measure.

Monthly or seasonal totals are never split into daily estimates.

## Languages

The Spanish version translates finished English sentences in the browser (`site/assets/es.js`). It cannot change a calculation. A sentence without a translation stays in English, and a browser test fails if the Bogotá journey has any.

## Validation

`scripts/build_data.py` stops if coordinates are out of range, a source is missing, or published ranks disagree with passenger totals. `tests/test_data.py` then checks coordinates against reference positions, recalculates derived figures, confirms that missing values are stored as null, and confirms that no OAG figures are present. `tests/browser_check.mjs` checks twenty sample journeys, the delay slider, older shared links, search, filters, all 60 panels, keyboard use, WCAG 2.2 AA rules that can be tested automatically, and narrow screens. `tests/mobile_check.mjs` repeats the main journeys by touch at 375, 390 and 430 px, in Chrome and in WebKit, and checks target sizes, layout shifts, sharing and the language switch.

`tests/planner_check.mjs` checks the planner: overnight and invalid layovers, domestic and international rules, single and separate tickets, deadlines, missing data, links, and that a shorter layover never gets a better result.

Automated accessibility checks find only some problems. The site has not been tested with screen reader users.

## Known data issues

- Madrid's introduction says changing terminal means entering Spain, but its detailed list gives an airside shuttle between T1 and T4S for flights outside Schengen without bags. The site shows this as Conditional.
- Official pages differ on transit visas in Bogotá. The foreign ministry treats the transit area as outside immigration entry and asks some nationalities for a transit visa; the airport's notice, seen only in search results, says some travellers must enter Colombia. The site gives no answer and sends the traveller to the airline.
- Cathay Pacific still has older pages that say gates close 10 minutes before departure. The page with the rule in force since 1 June 2026 says 15, which is used.
- Paris Aéroport lists two terminals for some airlines, such as 2C and 3. Both are shown.
- Pages from Miami Airport, Copa, the US State Department, the EU, the UAE and Türkiye could not be opened directly, so those facts were read through search results.

- La Aurora's 2025 total varies between sources, from 4,355,352 to about 5 million. The lower, more precise figure is used.
- Melbourne was left out because no total for calendar 2025 was found.
- The Bureau of Transportation Statistics flight database could not be reached, so US arrival delays have no median or percentiles.
- Values from the Air Travel Consumer Report were copied by hand from a PDF table.
- Some airport websites could not be reached when links were checked. Their panels say so.
