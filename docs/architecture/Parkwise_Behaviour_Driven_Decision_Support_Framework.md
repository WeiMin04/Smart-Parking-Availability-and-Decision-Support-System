# Figure 3.3: Parkwise Behaviour-Driven Decision Support Framework

Process / methodology diagram for Chapter 3 (not the system architecture figure).

**FigJam (editable):** [Open board](https://www.figma.com/board/QL5NHvf2Sxs0bAbPLbjVLG)

**Export:** Landscape SVG or high-resolution PNG for the report.

## Four stages

| Stage | Colour | Content |
| --- | --- | --- |
| 1. User Interaction Collection | Light blue | Interaction + trip activities → collection → `interaction_logs`, `trip_plans` |
| 2. Behavioural Data Processing | Light green | 1-hour window, unique-user weighting, time decay (0–20 / 20–40 / 40–60), trip pressure → processed signals |
| 3. Parking Demand Estimation | Light yellow | Aggregation → rule-based PDI → Current PDI (0–100) + Same-day/same-hour forecast |
| 4. Intelligent Decision Support | Light purple | PDI + forecast + preference signals + situation reports (context only) → Leave-Home Engine → recommendations, alternatives, in-app notifications |

## Methodology notes (on diagram)

1. Behavioural data from `interaction_logs` and `trip_plans`.  
2. PDI is rule-based (unique-user weighting, time decay, trip pressure) — not ML.  
3. Historical forecast uses same day-of-week and hour.  
4. Situation reports are decision context only; excluded from PDI.  
5. PDI = estimated behavioural crowding risk, not actual occupancy.
