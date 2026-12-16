# Parkwise operating guide and evaluation notes

## What the driver sees

PDI measures estimated crowding from Parkwise activity. The service has no physical occupancy feed. Compare uses a two-hour stay by default. When the driver shares an origin, each available driving ETA sets the arrival for that lot. Without an ETA the comparison assumes immediate arrival. Recommendations default to a one-hour planning horizon. The existing views and controls remain in place.

Pass an ISO 8601 `arrivalAt` with an explicit offset or Z, or `travelMinutes` from 0 to 1440. Explicit arrival takes priority over travel time. Pass `durationMinutes` from 1 to 1440 and optionally `zone` (default standard). For example, `/api/malls/compare?mallIds=1,2&arrivalAt=2026-12-17T02:00:00Z&durationMinutes=120`. The authenticated `/api/malls/for-you` endpoint accepts the same inputs plus `destinationLat` and `destinationLng`. Alternatives use the destination car park as the distance reference. Individual quotes carry their arrival, day category and rate identifier.

## Evidence and ranking

All five desirability scales run from 0 to 100. Weights are initial hypotheses.

| Factor | Weight | Rule |
|---|---:|---|
| Current risk | 30% | Invert PDI after moving it toward 50 according to evidence. Low, medium and high evidence retain 35%, 75% and 100% of the deviation. |
| Cost | 25% | Divide 100 by one plus cost divided by budget. The default reference is RM10. Unknown gets 40. Unconfirmed estimates move halfway toward 40. |
| Distance | 20% | Linear decline from 100 at the destination to 0 at 8 km. Beyond the driver’s limit the score is at most 25. |
| Arrival demand | 15% | Invert the historical forecast only when eligible. Otherwise use 50. |
| Preference | 10% | Bound personal interest to 0–100. Saved and usual lots get at least 80. Cold start uses 50. A quiet preference averages personal interest with quietness. |

Unknown distance and risk get 50. No weights are redistributed. Current evidence considers distinct interactions, decay, repeated days, variability of hourly signed-in user counts and event context. Anonymous events cannot reliably identify unique people. A coefficient of variation at most 0.5 across observed days is a heuristic. Sparse and absent samples are a limitation. Before setting `VALIDATED_FORECAST=true`, evaluate later held-out PDI against persistence and seasonal baselines using the chronological evaluator. Without validation the forecast slot stays neutral. Event dates can prompt warnings and reduce confidence. No fixed event uplift is assumed.

## Tariff audit

Checked the following operator pages on 16 December 2026. The seed uses this observation date as the earliest supported quote date. Earlier effective dates are unknown.

| Standard car park | Source and scope |
|---|---|
| [Suria KLCC](https://www.suriaklcc.com.my/mall-services/parking) | RM5 each for hours one and two, then RM4 per started hour. Weekdays 5 pm to 5 am cap RM18. Saturday from noon, Sunday and configured holidays cost RM5 for three hours, RM5 for hour four and RM4 per subsequent hour. Unclear split periods return unavailable. Premium and valet excluded. |
| [Mid Valley Megamall](https://www.midvalley.com.my/locate/by-car/) | Weekday first three hours RM3, fourth RM1, then RM2.50 per hour. Weekend and holiday first three hours RM4, then RM1 per hour. |
| [Sunway Velocity](https://www.sunwayvelocitymall.com/getting-here) | First two hours RM3 on weekdays or RM4 on weekends and holidays. Then RM1 per hour with RM20 daily maximum. |

Fresh bootstrap covers 10 of 23 locations. Seven other locations retain curated rates. The remaining 13 have no structured price. Check active coverage via the administrator rate endpoint. The engine supports an exit grace period, after which the full stay is billable. Explicit time windows override base rules and day-specific rules override all-days rates. Unsupported split windows stay unavailable. Rate edits save the prior row and its steps in `parking_rate_history`. Zone, grace and schedule-source inputs are available through the API.

## Deployment

1. Back up before bootstrap. Check duplicate mall name and city pairs and duplicate facility names within each mall. Unique indexes reject conflicts. Bootstrap adds the monitor, history and rate fields. Rehearse on a copy of existing records before deployment. SQL sessions use +08:00 for Malaysia business dates and legacy DATETIME values. MySQL stores TIMESTAMP instants in UTC. No existing timestamp values are rewritten.
2. Supply operator-verified Malaysia dates in `PUBLIC_HOLIDAY_DATES` as comma-separated YYYY-MM-DD values. Confirm local applicability across states. For holiday programmes, school breaks, sales, concerts or exhibitions, administrators must check the organiser schedule and supply its HTTPS `sourceUrl` with each event write. A URL alone cannot establish authenticity. Production excludes unsourced events from driver advice. Recurring sample events require demo mode.
3. Restrict `GOOGLE_MAPS_API_KEY` to approved browser referrers and Maps JavaScript. Set `GOOGLE_PLACES_API_KEY` and `GOOGLE_ROUTES_API_KEY` separately with server IP and API restrictions. Configure quotas in Google Cloud and budget alerts in Billing. These account settings require operator access. The API shares pending calls, uses a three-second timeout per attempt and retries transient failures once. No completed Google result cache is retained.
4. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` and the HTTPS frontend `APP_BASE_URL`. Use STARTTLS on 587 or implicit TLS on 465. The default reset window is 20 minutes. Only the hash is stored. Test a real mailbox before launch.
5. Every five minutes the running API evaluates active trips, retrying outstanding conditions on the next tick. Six hours from planning or navigation expires an abandoned trip as cancelled. Each trigger delivers once per trip. Related risk and forecast alerts share a 30-minute cooldown. A lower-risk alternative requires at least 25 PDI points of improvement within 2 km and medium or high evidence. The daily audit logs missing rates, stale verification, expiry and past event counts. Alerts are in-app only.
6. Schedule `15 2 * * * /absolute/path/to/backend/scripts/nightly-backup.sh` in one Linux host’s crontab with Node, flock, mysql and mysqldump on PATH. Use a restricted backup account able to create and drop disposable restore databases. Keep backups private, monitor exit status, arrange encrypted off-host retention and plan for disk usage. The command verifies table counts in a scratch restore. Concurrent writes may require a quiet verification window.

## Evaluation evidence

The local run used a disposable MariaDB 11.8 instance, Chromium, and no Google credentials. The frontend built. The backend passed 116 unit and 41 database/API checks including SMTP simulations, concurrent trips, rollback, alert deduplication, expiry, rate history and single-use reset. Playwright recorded 58 passes and seven observations across four viewport sizes. A dump restored with matching counts. EXPLAIN selected the source/time index for recent interactions and the date/mall index for events.

A single local client made one warmup and 30 sequential requests per endpoint, timing through JSON parsing. Nearest-rank p95 was 85.3 ms for recommendations with 30 minutes travel and 46.0 ms for a two-lot comparison. These measurements exclude live provider latency and production load.

Run `node backend/scripts/evaluate-choices.js scenarios.json` with an array of anonymised scenarios. Each needs a numeric `choice` and at least four distinct `candidates` with numeric IDs, distanceKm, demand and estimatedCost from the same decision snapshot. Optional `preferences` maps IDs to interest scores. Use `options` for budget and distance preferences. Collect choices independently before revealing rankings. The evaluator reports top-three agreement for nearest, lowest PDI and weighted ranking over identical candidates. Empty input returns null results.

Study targets remain 80% top-three agreement, 95% trip completion, SUS 80, 100% accuracy on verified tariff examples, p95 under 500 ms, zero duplicate active trips and trigger deliveries, and 23 sourced locations. No participant responses, full operator audit or production load results were available.
