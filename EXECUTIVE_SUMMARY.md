# Executive Summary — Mahindra Scorpio-N Connected Vehicle Digital Twin Platform

> **Classification:** Concept Demonstration (Simulated Telemetry)  
> **Prepared For:** Mahindra Executive Review & Academic Journal Study  

## 1. Platform Value Proposition
This platform delivers a commercial-grade, real-time **Software-Defined Vehicle (SDV) Simulator** paired with a strictly monitoring-only **Cloud Digital Twin Observatory** modeled around the **Mahindra Scorpio-N** (2.2L mHawk CRDi & 2.0L mStallion TGDi across 4x2 and 4XPLOR 4x4 trims).

## 2. Two-App Architecture
- **Virtual Vehicle Simulator (`http://localhost:3000`):** Fixed 120 Hz Web Worker powertrain/electrical/thermal ODEs driving a contract-bound 3D SUV, Scorpio-N OEM instrument cluster, 6-tab infotainment, procedural diesel/petrol acoustics, 3D/2D flow circuits, and `Shift+D` fault injection.
- **Cloud Digital Twin Observatory (`http://localhost:3001`, Backend `8085` / `PORT=8080`):** 11 live NOC monitoring views including 36 OBD-II DTC rules, 5-second pre-trigger freeze frames, 6-axis weighted health radar, RUL 95% confidence bands, commercial corridor fleet view, timeline replay scrubber, and `< 5 s` executive PDF report generation.

## 3. Verification & Disclosure
- **Simulation Honesty:** All parameters originate from seed models marked `"verified": false` in `shared/vehicle-spec.scorpio-n.json` and `shared/dtc-registry.json`, awaiting official OEM specification sheets and licensed CAD/GLB + branding sign-off (`OPEN_QUESTIONS.md`).
- **Zero-Install Portability:** Launches cleanly in offline demo rooms via `START.bat`, `Run_Without_Node.bat`, `standalone_server.js`, or `start.sh`.
