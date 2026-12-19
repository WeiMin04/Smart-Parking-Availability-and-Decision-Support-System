# Parkwise report figures

Select a file and choose **Download raw file** for the full-resolution PNG. Filenames use leading zeros so that A.10 follows A.09. The table uses the report numbering.

Captured on 19 December 2026 with Chromium against an isolated demo database. Driver captures use the unchanged driver interface from 637d945. Administrator captures include the Situation Reports update in this commit.

## [Chapter 4](figures/chapter-4/)

Figure | Section | Caption | PNG files
---|---|---|---
4.1 | 4.3.2 | Main Driver Interface | [Driver home](figures/chapter-4/4.01-driver-home.png)
4.2 | 4.3.2 | Parking Information and Estimated Cost Comparison | [Parking information](figures/chapter-4/4.02-parking-information.png) · [Cost comparison](figures/chapter-4/4.02-cost-comparison.png)
4.3 | 4.3.4 | Parking Demand Index and Crowding Risk Visualisation | [Risk analysis](figures/chapter-4/4.03-risk-analysis.png)
4.4 | 4.3.5 | Personalised Parking Recommendation | [Personalised](figures/chapter-4/4.04-personalised.png)
4.5 | 4.3.6 | Alternative Parking Suggestion | [Overview](figures/chapter-4/4.05-overview.png) · [Alternatives](figures/chapter-4/4.05-alternatives.png)
4.6 | 4.3.7 | Trip Planning and Navigation | [Planning](figures/chapter-4/4.06-planning.png) · [Navigation](figures/chapter-4/4.06-navigation.png)
4.7 | 4.3.8 | Proactive Parking Notification | [Notifications](figures/chapter-4/4.07-notifications.png)
4.8 | 4.3.10 | Administrator Dashboard | [Admin dashboard](figures/chapter-4/4.08-admin-dashboard.png)

## [Appendix A — Supplementary System Interface Screenshots](figures/appendix/)

Figure | Section | Caption | PNG files
---|---|---|---
A.1 | A | User Registration Interface | [Register](figures/appendix/A.01-register.png)
A.2 | A | User Login Interface | [Login](figures/appendix/A.02-login.png)
A.3 | A | Password Recovery Interface | [Password recovery](figures/appendix/A.03-password-recovery.png)
A.4 | A | Recorded Parking-Related User Interactions | [Activity](figures/appendix/A.04-activity.png)
A.5 | A | Active Trip Replacement Confirmation | [Trip replacement](figures/appendix/A.05-trip-replacement.png)
A.6 | A | Trip Arrival Confirmation | [Arrival](figures/appendix/A.06-arrival.png)
A.7 | A | Trip Cancellation Interface | [Trip cancellation](figures/appendix/A.07-trip-cancellation.png) · [Cancelled history](figures/appendix/A.07-cancelled-history.png)
A.8 | A | User Profile Interface | [User profile](figures/appendix/A.08-user-profile.png)
A.9 | A | Parking Preference Configuration Interface | [Preferences](figures/appendix/A.09-preferences.png)
A.10 | A | Saved Parking Locations Interface | [Saved](figures/appendix/A.10-saved.png)
A.11 | A | Parking Location Management Interface | [Locations](figures/appendix/A.11-locations.png)
A.12 | A | Parking Facility Management Interface | [Facilities](figures/appendix/A.12-facilities.png)
A.13 | A | Parking Tariff Management Interface | [Rates](figures/appendix/A.13-rates.png)
A.14 | A | Mall Event Management Interface | [Events](figures/appendix/A.14-events.png)
A.15 | A | Situation Report Management Interface | [Situation reports](figures/appendix/A.15-situation-reports.png)

## Evidence notes

- Use paired images as panels (a) and (b) under one caption. Figure 4.5 shows the same panel at two scroll positions.
- PDI estimates crowding from activity. The driver, activity, alerts and trip history are demonstration data. Google routing was unconfigured, so Figure 4.6 shows the Parkwise navigation state. Figure A.3 shows the request form only.
- A.5 shows the choice before replacement. A.7 shows the cancel control and the resulting history entry. The current app cancels immediately when the control is selected.
- A.15 shows **Admin → Situation Reports** with demonstration reports submitted via the API. Administrators can filter the latest 100 reports and hide or restore unexpired notes. Changes apply on the next driver data refresh. The original 45-minute expiry and 15-minute submission cooldown still apply.

[Earlier screenshot catalogue and test evidence](capture-catalogue.md) uses the original capture identifiers. Use the table above for report numbering.
