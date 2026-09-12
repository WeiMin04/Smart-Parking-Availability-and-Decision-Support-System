# MVP system design

The first implementation intentionally separates actual parking facts from behavioural estimates. `malls` and `parking_facilities` hold administrator-managed information. `interaction_logs` captures user intent signals. The API derives a bounded score from a two-hour rolling window and assigns it to a demand band:

| Score | Demand band |
| --- | --- |
| 0-24 | Low |
| 25-59 | Moderate |
| 60-79 | High |
| 80-100 | Very high |

The weighting is `search × 2`, `view × 3`, `navigation × 7`, and `favourite × 1`. These are transparent initial assumptions, not a trained prediction model. They should be recalibrated and evaluated after representative interaction data is collected.

## API surface

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/malls?q=` | Search malls with current demand estimates |
| GET | `/api/malls/:id` | Mall and parking details with recommendation |
| POST | `/api/malls/:id/interactions` | Record search, view, navigation, or favourite activity |
| POST | `/api/auth/register` | Create a driver account |
| POST | `/api/auth/login` | Start an authenticated session |
| GET | `/api/admin/analytics` | Two-hour PDI, 2-hour forecast, and 7-day trip funnel (administrator only) |
| GET | `/api/malls/for-you` | Multi-criteria ranked recommendations |
| GET | `/api/malls/:id/recommendation` | Current PDI, forecast, and ranked alternatives |

Demand now uses a rolling two-hour window. A short-horizon forecast blends the current PDI with the same weekday/hour pattern from the last four weeks. Recommendations rank malls with a transparent DecisionScore: quieter forecast, user preference, funnel intention quality, and trip match. This still estimates behavioural demand, not physical occupancy.
