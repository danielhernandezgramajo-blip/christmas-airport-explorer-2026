# Methodology

Snapshot date: 15 December 2026.

## Types of figure

The site keeps these apart because they measure different things.

| Type | What is shown |
|---|---|
| Actual traffic | Passengers in 2025, daily European flights, US passengers screened |
| Scheduled seats | Departing seats at US airports in December 2025, as reported by carriers. December 2026 seats are not shown |
| Forecast demand | Festive forecasts from airport operators, and Hopper's outlook for the US |
| Immigration waits | Recorded at 14 US airports, 15 December 2025 to 5 January 2026 |
| Arrival delays | Recorded at four UK airports, December 2025 and January 2026. At US airports, only the share of domestic flights on time |
| Security waits | Unavailable. The site links to official live pages where they exist |
| Airport and airline advice | Arrival times, connection times and deadlines, each with its source |
| Estimated congestion | Not produced. There was no evidence to support a worldwide method |

## Connection rating

`time left = layover − arrival delay − immigration − gate deadline`

The logic is in `site/assets/planner.js`. It produces three what-if cases. They are not predictions, and no probability is calculated.

| Case | Delay | Immigration, where recorded |
|---|---|---|
| Lands on time | 0 min | Band holding the median |
| 30 min late | 30 min | Band holding the 75th percentile |
| 1 hour late | 60 min | Band holding the 90th percentile |

- **Immigration.** US Customs and Border Protection publishes passenger counts in waiting-time bands. The planner adds the counts for the arrival hour and uses the upper edge of the band. Exact percentiles cannot be recovered from bands, so none are shown. Hours with fewer than 1,000 passengers use the figure for all hours. The bands mix US citizens and visitors, so for visitors the recorded visitor average is used when it is higher.
- **Gate deadline.** 15 minutes before domestic and 30 minutes before international departures, which is American Airlines' rule. Users can enter their own.
- **One ticket.** The time left is compared with published connection guidance (Gatwick, Schiphol), then with the user's own allowance, then with the advice for starting a trip at that airport. If none settles it, the result is "Not rated yet".
- **Separate tickets.** The passenger checks in again, so the layover is compared with the advised arrival time for a new trip.
- **Baggage.** At US airports, passengers arriving from abroad collect checked bags and recheck them. Chicago O'Hare and the Port of Seattle document this. Some routes are exempt under a Customs and Border Protection programme.
- **Missing passport data.** Outside the US no passport waits are published, so those connections cannot be rated "Comfortable".
- **No published time.** Leaving the aircraft, security, walking and baggage never carry a number.

The full rules are in the table on the [Analytics page](https://danielhernandezgramajo-blip.github.io/christmas-airport-explorer-2026/analytics.html#methodology).

UK arrival delays combine the Civil Aviation Authority's percentage bands, weighted by flights. They are shown as context and do not change the rating.

## Arrival advice

Airport advice comes first, then airline advice for that airport, then general advice for the region. General advice is labelled. It already includes security, so security is not added again. Advised times are recommendations, not measured waits.

## Airports covered

The list is the 50 busiest airports of 2025, plus ten added for traveller interest: Gatwick, Luton, Manchester, Dublin, Zurich, Geneva, Sydney, Mexico City, Tocumen and La Aurora. The ten have no global or regional rank, because airports between them and the top 50 are not in the dataset.

## Calculations

- **Marker size.** Marker area is proportional to 2025 passengers. Very small markers have a minimum size so that they stay visible. Colour shows only whether a 2026 festive forecast was found.
- **Regional rank.** Position within the region among the global top 50.
- **Peak-day difference.** `peak-day passengers ÷ (2025 passengers ÷ 365) − 1`. Both figures count passengers. Airports that forecast flights, or give no daily figure, are left out. Where an operator says "more than" or "up to", the stated number is used and the wording is shown.
- **US screening comparison.** Each day in 2026 is compared with the day 364 days earlier, so weekdays match. The change covers only days already published for 2026.
- **European peak day.** The day with the most arrivals and departures between 15 December 2025 and 5 January 2026.
- **European delay.** Total pre-departure delay minutes divided by flights with delay data, for December 2025.
- **US punctuality.** The share of flights leaving less than 15 minutes late, as published by the US Department of Transportation. It cannot be compared with the European measure.

Monthly or seasonal totals are never split into daily estimates.

## Validation

`scripts/build_data.py` stops if coordinates are out of range, a source is missing, or published ranks disagree with passenger totals. `tests/test_data.py` then checks coordinates against reference positions, recalculates derived figures, confirms that missing values are stored as null, and confirms that no OAG figures are present. `tests/browser_check.mjs` checks search, filters, all 60 panels, keyboard use, WCAG 2.2 AA rules that can be tested automatically, and narrow screens.

`tests/planner_check.mjs` checks the planner: overnight and invalid layovers, domestic and international rules, single and separate tickets, deadlines, missing data, links, and that a shorter layover never gets a better rating.

Automated accessibility checks find only some problems. The site has not been tested with screen reader users.

## Known data issues

- La Aurora's 2025 total varies between sources, from 4,355,352 to about 5 million. The lower, more precise figure is used.
- Melbourne was left out because no total for calendar 2025 was found.
- The Bureau of Transportation Statistics flight database could not be reached, so US arrival delays have no median or percentiles.
- Values from the Air Travel Consumer Report were copied by hand from a PDF table.
- Some airport websites could not be reached when links were checked. Their panels say so.
