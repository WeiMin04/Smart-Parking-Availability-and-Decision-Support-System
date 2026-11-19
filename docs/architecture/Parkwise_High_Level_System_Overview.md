# Parkwise High-Level System Overview

Chapter 3 overview figure (not the detailed architecture diagram).

**FigJam (editable):** [Open board](https://www.figma.com/board/qqqOv2hWP7s4THcH2JZ2vD)

**Title:** Parkwise High-Level System Overview

**Export:** Landscape SVG or high-resolution PNG for the report.

## Structure

1. **System Users** — Driver | Administrator  
2. **Presentation** — Parkwise Web Application (React + TypeScript + Vite) with Driver Interface and Administrator Interface  
3. **Application** — Backend Services (Node.js + Express.js) with nine service capabilities  
4. **Data** — MySQL `smart_parking` (InnoDB) storing the nine entity groups as one database  
5. **External Services** — Google Maps JavaScript API (browser map + traffic) | Google Places API New (via backend proxy)

## Connectors

| Connector | Meaning |
| --- | --- |
| Solid | Internal communication / database read-write |
| Dashed | External API integration |
| Double-headed | Bidirectional exchange (SPA ↔ API; API ↔ DB) |

## Relation to Figure 3.X architecture

Use this overview for the Chapter 3 introduction. Refer to **Figure 3.X: Overall System Architecture of Parkwise** for layered internals (PDI, decision support, module-level detail).
