# Methodology

Snapshot date: 15 December 2026.

## Types of figure

The site keeps these apart because they measure different things.

| Type | What is shown |
|---|---|
| Actual traffic | Passengers in 2025, daily European flights, US passengers screened |
| Scheduled seats | Departing seats at US airports in December 2025, as reported by carriers. December 2026 seats are not shown |
| Forecast demand | Festive forecasts from airport operators, and Hopper's outlook for the US |
| Observed waiting times | Not stored. The site links to official live pages where they exist |
| Historical waiting times | Unavailable. No comparable, reusable source was found |
| Estimated congestion | Not produced. There was no evidence to support a worldwide method |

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

Automated accessibility checks find only some problems. The site has not been tested with screen reader users.

## Known data issues

- La Aurora's 2025 total varies between sources, from 4,355,352 to about 5 million. The lower, more precise figure is used.
- Melbourne was left out because no total for calendar 2025 was found.
- Values from the Air Travel Consumer Report were copied by hand from a PDF table.
- Some airport websites could not be reached when links were checked. Their panels say so.
