# Project Context — Mahindra Scorpio-N Connected Vehicle Simulator & Cloud Digital Twin

- **Active Plan Version:** Phase 3 Implementation Plan (v3.0)
- **Current Phase:** ALL PHASES COMPLETE (Phases 3.0 through 3.11 Verified)
- **Owner:** Sanjeev
- **Target Audience:** Mahindra CEO Executive Demonstration & Academic Journal Paper

## Completed Phases
- **Phase 3.0:** `shared/` single source of truth, `schemaVersion: 3`, fixed `120 Hz` Web Worker physics, `seq`/jitter/latency tracking, strict monitoring-only Digital Twin.
- **Phase 3.1:** Scorpio-N procedural asset obeying Section 9.2 node contract, optional GLB loader, 6-colour PBR palette, studio HDRI, off-road ground scenes, telemetry lighting, `F3` overlay.
- **Phase 3.2:** Modular engine (`src/sim/engine.js`), fuel (`src/sim/fuel-system.js`), air/turbo/EGR (`src/sim/air-exhaust.js`), and DPF aftertreatment (`src/sim/aftertreatment.js`) with `Shift+D` fault injection drawer.
- **Phase 3.3:** Modular transmission (`src/sim/transmission.js`), 4XPLOR 4x4 (`src/sim/driveline-4x4.js`), terrain modes (`src/sim/terrain-modes.js`), and longitudinal dynamics (`src/sim/vehicle-dynamics.js`).
- **Phase 3.4:** `shared/electrical-map.json`, relay & fuse state machines (`src/sim/relays-fuses.js`), Thevenin 12V battery/alternator/starter & 6-step start sequence (`src/sim/electrical.js`), relay click cues in `src/audio.js`, and 12 injectable electrical/relay/fuse faults.
- **Phase 3.5:** Lumped coolant thermal ODE with 82–95 °C thermostat and relay-gated 2-speed fan (`src/sim/thermal.js`), oil sump temperature & viscosity-coupled pressure (`src/sim/lubrication.js`), and extended backend DTC evaluation (`P0480`, `P0562`, `P0563`, `P0620`, `P0615`, `P0380`, `P0521`, `P0128`).
- **Phase 3.6:** Scorpio-N Instrument Cluster (`src/cluster/instrument-cluster.js` with 0–220 analog speedo, diesel 4600 / petrol 6200 tach, colour MID, 24 tell-tales + `Shift+D` lamp test, startup sweep, DTC banner + chime), 6-tab Infotainment (`src/cluster/infotainment.js`), and variant-specific audio cues (`src/audio.js`).
- **Phase 3.7:** Single-source `shared/flow-graph.json` + `shared/flow-state.js`, pooled `InstancedMesh` 3D flow engine (`src/flow/flow-engine-3d.js` with quality tiers & blown-fuse sparks), and shared data-driven 2D SVG flow & 12V relay schematic (`shared/flow-schematic-2d.js`) mounted in both Simulator and Digital Twin.
- **Phase 3.8:** Modularized `Digital Twin/server/` into `state-shadow.js`, `freeze-frame.js` (5 s pre-trigger ring buffer), `dtc-engine.js` (all 36 codes with debounce & `PENDING`/`CONFIRMED`/`HISTORY`), `health-engine.js`, `rul-engine.js` (95% confidence bands), `replay-store.js`, `fleet.js` (3 vehicles), `ws-gateway.js`, `api.js` (`/api/v1/*`), and `openapi.json`.
- **Phase 3.9:** Digital Twin Observatory v3 (`Digital Twin/index.html`, `Digital Twin/src/observatory-views.js`, `Digital Twin/src/main.js`) with top fleet vehicle selector, Dark/Light theme toggle, left NOC navigation across Views 1–8 (`Live Twin`, `Powertrain`, `Fuel & Air`, `Electrical & Relays`, `Thermal & Oil`, `Driveline & 4x4`, `Diagnostics & Freeze-Frame Inspector` with CSV/PDF export, `Health Radar & RUL Confidence Bands`).
- **Phase 3.10:** Extended Digital Twin with Views 9–11 (`9. Fleet Ops` with corridor map + alerts feed, `10. Session Replay` with timeline scrubber + incident jump, `11. Exec Report` with <5s PDF/JSON executive summary).
- **Phase 3.11:** Shared design tokens (`shared/tokens.css`), i18n English/Hindi string table (`shared/i18n.json`), startup splash overlay, PIN-protected Kiosk mode (`F8`), Auto-Orbit Cinematics, Reset-to-Clean-State (`R`), 4 stored CEO demo scenarios (`scenarios/*.json`) with Scenario Player, and documentation (`ARCHITECTURE.md`, `API.md`, `FAULTS.md`, `ASSET_GUIDE.md`).

## Next Steps / OEM Verification Pending (`OPEN_QUESTIONS.md`)
- Obtain official Mahindra Scorpio-N specification sheets, ECU signal definitions, and licensed CAD/GLB + branding approval to clear `"verified": false` flags.
