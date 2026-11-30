# Changelog

## Section 15, 16 & 17 Demo Runbook, RQ1–RQ4 Benchmarks & Risks Sign-Off (Complete)
- Created `[DEMO_SCRIPT.md](DEMO_SCRIPT.md)` covering the 8–10 minute CEO walkthrough tied to `scenarios/01..04.json`.
- Built and ran `[scripts/run-journal-benchmarks.mjs](scripts/run-journal-benchmarks.mjs)`, outputting reproducible empirical results in `calibration/rq-benchmark-results.json` & `calibration/rq-benchmark-summary.md` (10,000 WS frames `0%` loss p95 `5.66 ms`; 10,000 120 Hz ODE steps `0.0135 ms/step`; 7/7 DTC freeze frames; 4L locked diff `10,693 N` vs 2H open `1,620 N`).
- Expanded `[OPEN_QUESTIONS.md](OPEN_QUESTIONS.md)` with the full Section 17 Risk & Mitigation matrix and passed all **28/28** tests (`tests/section15-17.test.mjs` including 3 consecutive runs of all 4 CEO demo scenarios).

## Section 13 & Section 14 Commercial Polish & Acceptance Verification (Complete)
- Added 24-frame startup performance benchmark auto-selecting particle quality tier (`Low` / `Medium` / `High`) in `src/main.js` and surfacing active tier inside `F3` perf overlay.
- Added keyboard view navigation (`1–9`, `0`, `-`, `[` / `]`) and `:focus-visible` focus rings to Digital Twin Observatory (`Digital Twin/src/main.js`, `Digital Twin/src/style.css`).
- Created `[EXECUTIVE_SUMMARY.md](EXECUTIVE_SUMMARY.md)` and updated `README.md` & `HOW_TO_RUN.md` to match Mahindra Scorpio-N architecture and zero-install launchers.
- Fixed WebSocket gateway clean teardown on server close (`Digital Twin/server/ws-gateway.js`) and passed **26/26** tests across `[tests/section14-acceptance.test.mjs](tests/section14-acceptance.test.mjs)` and all prior phase test suites (including live WS RQ1 latency `< 40 ms`, 120 Hz ODE `< 2 ms/step` RQ2 budget, and `npm run build:all`).

## Phase 3.10 & 3.11 (Complete)
- Added Views 9–11 to `Digital Twin/src/observatory-views.js` & `Digital Twin/src/main.js`: `9. Fleet Ops` (multi-vehicle health matrix, corridor route map, live alerts feed), `10. Session Replay` (recording buffer + timeline scrubber + DTC incident jump + server session sync), and `11. Exec Report` (instant PDF print + JSON export).
- Created `shared/tokens.css`, `shared/i18n.json` (English/Hindi toggle), and 4 stored CEO demo scenarios under `scenarios/*.json` (`01_city_highway_modes`, `02_offroad_4x4_sand_mud`, `03_hill_climb_fan_overheat`, `04_fuel_filter_dpf_regen`).
- Added Simulator presentation polish: startup loading overlay, Kiosk fullscreen mode (`F8`, PIN `1234` gating `Shift+D` drawer), Cinematic Auto-Orbit camera, Reset-to-Clean-State (`R`), and integrated Scenario Player.
- Added `ARCHITECTURE.md`, `API.md`, `FAULTS.md`, `ASSET_GUIDE.md`, and verified all **23/23** unit/integration/contract tests (`node --test tests/phase*.test.mjs`) and production builds (`npm run build:all`).

## Phase 3.8 & 3.9 (Complete)
- Modularized `Digital Twin/server/cloud-backend.js` into `state-shadow.js`, `freeze-frame.js`, `dtc-engine.js`, `health-engine.js`, `rul-engine.js`, `replay-store.js`, `fleet.js`, `ws-gateway.js`, `api.js`, and `openapi.json`.
- Implemented debounce + `PENDING -> CONFIRMED -> HISTORY` lifecycle across all 36 codes in `shared/dtc-registry.json`, with 5-second pre-trigger ring buffer freeze-frame captures and 95% RUL confidence intervals.
- Added versioned REST API `/api/v1/vehicles`, `/api/v1/vehicles/:id/{state,dtcs,dtcs/reset,health,rul}`, `/api/v1/sessions`, `/api/v1/replay/:id`, `/api/v1/report/:id`, `/api/v1/spec`, `/api/v1/openapi.json` (while preserving legacy `/api/{telemetry,dtcs,health}` endpoints and zero-install JSONL replay persistence).
- Built Digital Twin Observatory v3 (`Digital Twin/src/observatory-views.js`, `Digital Twin/index.html`, `Digital Twin/src/main.js`, `Digital Twin/src/style.css`) with fleet vehicle selector, Dark/Light theme toggle, left NOC navigation rail for Views 1–8, 5s pre-trigger Freeze-Frame Inspector, CSV/PDF export, 6-axis Health Radar, and RUL confidence cards while enforcing zero driving controls.
- Added and passed 5 Phase 3.8/3.9 tests including live REST contract suite (`20/20` total tests passing; `npm run build:all` clean).

## Phase 3.6 & 3.7 (Complete)
- Implemented Scorpio-N OEM Instrument Cluster (`src/cluster/instrument-cluster.js`) with 0–220 km/h speedo, diesel/petrol redline tachometer, colour MID, full 24-lamp tell-tale strip (with `Shift+D` `TEST LAMPS` mode), startup needle sweep, and DTC warning banner + chime.
- Implemented 6-Tab AdrenoX Infotainment Panel (`src/cluster/infotainment.js`): `Vehicle` (variant switcher & Claimed/Unverified spec table), `Fuel & Econ` (rail/flow/range + sparkline), `Electrical` (12V/alternator + live relay/fuse matrix), `Terrain 4x4` (drive/terrain pills, diff lock, HDC, axle split, slip bars), `Trips` (Trip A/B, ODO, 0–60/0–100/1/4-mile), and `Settings` (paint, speed chime slider, master volume/mute, quality tier, X-ray cutaway, colour-blind palette).
- Extended `src/audio.js` with diesel CRDi clatter oscillator, speed-dependent road/wind noise, master volume gain control, indicator relay click, and warning/critical chime generator.
- Created `shared/flow-graph.json`, `shared/flow-state.js`, and `shared/flow-schematic-2d.js`, plus pooled `InstancedMesh` 3D flow engine (`src/flow/flow-engine-3d.js`) driving Fuel, 12V Electricity & Relays, Air/DPF, Coolant/Oil, and 4x4 Torque flows across both Simulator (3D + 2D) and Digital Twin (read-only 2D SVG mirror).
- Added and passed 4 Phase 3.6/3.7 unit & architecture tests in `tests/phase36-37.test.mjs` (15/15 total tests passing; `npm run build:all` clean).

## Phase 3.4 & 3.5 (Complete)
- Added `shared/electrical-map.json` (12V sources, 9 fuses, 10 relays, loads, wiring edges) and thermal/electrical seed constants in `shared/vehicle-spec.scorpio-n.json`.
- Implemented `src/sim/relays-fuses.js` (all 9 relay states: `OFF`, `PULLING_IN`, `ON`, `DROPPING_OUT`, `STUCK_ON`, `STUCK_OFF`, `COIL_OPEN`, `HIGH_RESISTANCE`, `CHATTER`; fuse states `OK`, `BLOWN`).
- Implemented `src/sim/electrical.js` (Thevenin 12V battery with cold derating, 14.2V alternator, starter cranking inrush/sag/cutout, and 6-step Section 7.1 start sequence) + relay click transients in `src/audio.js`.
- Implemented `src/sim/thermal.js` (lumped coolant ODE, 82–95 °C thermostat, relay-gated 2-speed fan, A/C condenser load, brake rotor temps) and `src/sim/lubrication.js` (oil sump temp & viscosity-coupled pressure).
- Extended `src/sim/fault-injector.js` (30 total injectable faults) and `Digital Twin/server/cloud-backend.js` DTC evaluation (`P0480`, `P0562`, `P0563`, `P0620`, `P0615`, `P0380`, `P0521`, `P0128`).
- Added and passed 4 Phase 3.4/3.5 unit test suites in `tests/phase34-35.test.mjs`.

## Phase 3.2 & 3.3 (Complete)
- Added modular simulation cores under `src/sim/` with zero hard-coded vehicle constants:
  - `src/sim/engine.js`: 2D bilinear torque map, idle governor, rev-limiter fuel cut, friction/accessory load subtraction, BSFC fuel consumption & mg/cycle.
  - `src/sim/air-exhaust.js`: RPM-dependent turbo boost lag ODE (`tau_turbo`), VGT/wastegate targets, intercooler cooling, diesel EGR valve lookup, and exhaust temperature.
  - `src/sim/aftertreatment.js`: DPF soot accumulation/regen ODE, passive & active regeneration state machine, differential backpressure, and power derate.
  - `src/sim/fuel-system.js`: Low-pressure lift pump + filter restriction, closed-loop common-rail/GDI rail pressure ODE, return flow, and fuel faults.
  - `src/sim/transmission.js`: Manual clutch slip + Automatic torque converter (`TR(SR)` / lock-up clutch) + drive-mode AT shift schedules (`ZIP`, `ZAP`, `ZOOM`).
  - `src/sim/driveline-4x4.js` & `src/sim/terrain-modes.js`: `2H`/`4H`/`4L` transfer case (`2.48x` low range + 45 km/h cap), mechanical rear diff lock, split-friction wheel slip, TCS, and HDC.
  - `src/sim/vehicle-dynamics.js`: Longitudinal ODE with grade force and 4-wheel weight transfer.
  - `src/sim/fault-injector.js` + hidden `Shift+D` Developer/Fault Injection drawer in Simulator UI.
- Extended `Digital Twin/server/cloud-backend.js` DTC evaluation for Phase 3.2/3.3 codes (`P0087`, `P0088`, `P0093`, `P0172`, `P0218`, `P0299`, `P0401`, `P0402`, `P2002`, `P2463`, `P0301`).
- Added and passed 6 unit/integration tests in `tests/phase32-33.test.mjs`.

## Phase 3.0 & 3.1 (Complete)
- Created `shared/` single source of truth:
  - `shared/vehicle-spec.scorpio-n.json` (variants, dimensions, ratios, paint palette, health weights, unverified flags)
  - `shared/telemetry-schema.v3.json` (`schemaVersion: 3` channel registry with units, min/max, rate classes)
  - `shared/dtc-registry.json` (36 SAE J2012 generic seed + project demo DTC definitions with freeze-frame channel lists)
  - `shared/branding.config.json` (configurable OEM branding, colors, and simulation/concept disclaimers)
- Created `CONTEXT.md`, `OPEN_QUESTIONS.md`, `calibration/` folder, and `assets/scorpio-n/README.md`.
- Moved vehicle physics into a fixed `120 Hz` Web Worker (`src/sim/physics-worker.js`) emitting `schemaVersion: 3` frames with `seq`, `tSim`, and `tWall`.
- Implemented `src/vehicle/scorpio-n-loader.js` with optional GLB loader + procedural Mahindra Scorpio-N fallback obeying the Section 9.2 Node-Naming Contract, PBR clear-coat paint picker, studio HDRI & off-road terrain scenes, telemetry-driven exterior lighting, and `F3` FPS/draw-call/latency overlay.
- Restored strict monitoring-only compliance in Digital Twin (`Digital Twin/index.html`, `Digital Twin/src/main.js`) with `schemaVersion: 3` validation, `seq`/jitter/latency metrics, and `"Simulated telemetry"` + disclaimer footer.
