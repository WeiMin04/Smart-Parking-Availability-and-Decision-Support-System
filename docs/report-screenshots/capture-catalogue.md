# Parkwise report screenshots

Captured 19 December 2026 from [application revision 17659ac](https://github.com/WeiMin04/Smart-Parking-Availability-and-Decision-Support-System/commit/17659ac). Select a PNG below, then use **Download raw file** on GitHub to keep the original resolution. The figure numbers are suggested placements.

## Chapter 4

Figure | Suggested caption | PNG files
---|---|---
4-01 | Main driver interface and destination search | [Driver home](chapter-4/4-01-driver-home.png)
4-02 | Parking search results and an individual car park’s information panel | [Parking information](chapter-4/4-02-parking-information.png) · [Search results](chapter-4/4-02-search-results.png)
4-03 | Rate rules and estimated costs for the same stay at two car parks | [Cost comparison](chapter-4/4-03-cost-comparison.png)
4-04 | Parking Demand Index (PDI) and estimated crowding indicators | [Risk analysis](chapter-4/4-04-risk-analysis.png)
4-05 | Historical demand analysis and one-hour forecasts by location | [Demand forecast](chapter-4/4-05-demand-forecast.png) · [Forecast table](chapter-4/4-05-forecast-table.png)
4-06 | Personalised parking recommendations for the demo driver | [Personalised](chapter-4/4-06-personalised.png)
4-07 | Nearby alternatives for Suria KLCC, before and after scrolling | [Overview](chapter-4/4-07-overview.png) · [Alternatives](chapter-4/4-07-alternatives.png)
4-08 | Trip planning and the active navigation controls | [Planning](chapter-4/4-08-planning.png) · [Navigation](chapter-4/4-08-navigation.png)
4-09 | Proactive risk and alternative alerts across separate trips | [Notifications](chapter-4/4-09-notifications.png)
4-10 | Administrator dashboard and system overview | [Admin dashboard](chapter-4/4-10-admin-dashboard.png)

## Appendix

Figure | Suggested caption | PNG files
---|---|---
A01 | User registration and login | [Register](appendix/A01-register.png) · [Login](appendix/A01-login.png)
A02 | Password recovery request form | [Password recovery](appendix/A02-password-recovery.png)
A03 | Nearby parking discovery using local catalogue results | [Nearby catalogue](appendix/A03-nearby-catalogue.png)
A04 | Driver preference settings | [Preferences](appendix/A04-preferences.png)
A05 | Arrival confirmation and trip history including cancellation (see 4-08 for the cancel control) | [Arrival](appendix/A05-arrival.png) · [Trip history](appendix/A05-trip-history.png)
A06 | Saved parking locations | [Saved](appendix/A06-saved.png)
A07 | Situation reporting displayed as an entrance queue note | [Situation report](appendix/A07-situation-report.png)
A08 | Administrative management interfaces | [Activity](appendix/A08-activity.png) · [Events](appendix/A08-events.png) · [Facilities](appendix/A08-facilities.png) · [Locations](appendix/A08-locations.png) · [Rates](appendix/A08-rates.png) · [Roles](appendix/A08-roles.png) · [Trips](appendix/A08-trips.png)
A09 | Responsive layouts on phone (390 × 844) and tablet (820 × 1180) | [Phone](appendix/A09-phone.png) · [Tablet](appendix/A09-tablet.png)
A10 | Detailed automated checks and production build output | [Api 1](appendix/A10-api-1.png) · [Browser 1](appendix/A10-browser-1.png) · [Browser 2](appendix/A10-browser-2.png) · [Build 1](appendix/A10-build-1.png) · [Integration 1](appendix/A10-integration-1.png) · [Integration 2](appendix/A10-integration-2.png) · [Unit 1](appendix/A10-unit-1.png) · [Unit 2](appendix/A10-unit-2.png) · [Unit 3](appendix/A10-unit-3.png)

## How to interpret the figures

- Chromium rendered the running React application against an isolated MySQL database. The driver, administrator, activity, history and trips are demonstration data. PDI and forecasts estimate crowding risk. They do not measure occupied spaces. Scores can change between captures as activity is recorded.
- Google Maps and Routes were unconfigured. A03 shows the catalogue fallback. Figure 4-08 shows Parkwise trip state only. No live driving directions or travel times were verified.
- The trip monitor was run manually on separate trips to generate 4-09. Similar alerts can appear for different trips. This capture does not establish the scheduler interval.
- A02 shows the request screen. No external recovery email was sent during capture.
- A07 shows the saved card after an authenticated POST to `/malls/1/reports`. The current driver screen displays the note but does not mount the submission form. Use this as evidence of report display only.

## Test evidence

A10 contains browser-rendered, paginated copies of the recorded output. Blank lines and npm update notices were omitted from the images. The text files below retain the run details without npm update notices.

Check | Result | Output
---|---|---
Backend unit tests | 116 passed | [Unit log](appendix/outputs/unit.txt)
MySQL and API integration | 41 passed | [Integration log](appendix/outputs/integration.txt)
Offline Chromium across four viewport sizes | 58 passed, 0 failed, 7 informational observations | [Browser log](appendix/outputs/browser.txt)
OpenAPI consistency | 60 implemented operations matched 60 documented operations | [API log](appendix/outputs/api.txt)
TypeScript and Vite production build | Passed | [Build log](appendix/outputs/build.txt)

The seven observations include unavailable Google Maps, content-dependent sections and layout captures. They are excluded from the pass count.
