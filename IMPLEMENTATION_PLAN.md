# Implementation Plan & Engineering Record: Connected Vehicle Simulator & Cloud Digital Twin

> **Project Name:** Mahindra Scorpio-N Connected Vehicle Simulator & Cloud Digital Twin Platform  
> **Status:** ALL PHASES COMPLETE (Phase 3.11 Verified — Ready for CEO Executive Demo & Journal Paper)  
> **Ecosystem Structure:** Two distinct, strictly separated platforms sharing only `shared/`:
> 1. **Virtual Car Simulator (Port 3000)** — Physical Scorpio-N asset, 120 Hz Web Worker physics, PBR shell, exterior lighting, 3D powertrain & fluids, v3 telematics.
> 2. **Cloud Digital Twin Observatory (Port 3001 + Backend Port 8085 / configurable 8080)** — Pure monitoring NOC observatory with zero driving controls, schema v3 ingestion, seq/jitter tracking, DTC registry & weighted health index.

---

## 1. Directory & Service Topology

```
Car Simulator/
├── index.html                           # Virtual Car Simulator HUD & driving controls (Port 3000)
├── vite.config.js                       # Vite dev configuration with relative base (Port 3000)
├── package.json                         # Root package manifest with zero-dependency scripts
├── START.bat                            # 🚀 Universal Auto-Launcher (Auto-installs & launches)
├── Run_Without_Node.bat                 # 🪟 Windows Native Zero-Install Runner (No Node.js needed)
├── start.sh                             # 🐧/🍎 Cross-Platform Launcher for Linux and macOS
├── standalone_server.js                 # ⚡ Zero-Dependency Node.js server (Built-in http/fs only)
├── server_powershell.ps1                # Native Windows .NET HttpListener static server
├── HOW_TO_RUN.md                        # Beginner-friendly step-by-step execution guide
├── IMPLEMENTATION_PLAN.md               # Living engineering record & milestone history
├── README.md                            # Driving controls reference & GitHub clone quick start
├── dist/                                # Pre-bundled production build (portable relative paths)
├── src/
│   ├── main.js                          # Scene setup, render loop, camera controllers
│   ├── car.js                           # Transparent GT body, chassis, wheels & brakes
│   ├── engine.js                        # 3D kinematic engine (crank, pistons, valves, spark)
│   ├── fluids.js                        # Fuel, coolant & oil fluid circuits
│   ├── physics.js                       # Powertrain thermodynamics & gear ratios
│   ├── audio.js                         # Web Audio procedural engine sound synthesizer
│   ├── ui.js                            # Driving controls HUD & 2D canvas plots
│   └── telematics.js                    # High-frequency telematics gateway (30-60 Hz)
│
└── Digital Twin/                        # Relocated Digital Twin Platform
    ├── index.html                       # Monitoring-only NOC observatory dashboard (Port 3001)
    ├── vite.config.js                   # Vite dev configuration with relative base (Port 3001)
    ├── package.json                     # Backend & frontend dependencies (three, ws, express, cors, vite)
    ├── Run_Digital_Twin.bat             # 1-Click Digital Twin launcher (Backend + Dashboard)
    ├── README.md                        # Digital Twin architecture documentation
    ├── dist/                            # Pre-bundled production build (portable relative paths)
    ├── server/
    │   └── cloud-backend.js             # REST API & WebSocket broker (Port 8080)
    │                                    # - State shadow tracking
    │                                    # - OBD-II DTC diagnostic engine
    │                                    # - Health matrix computation (0-100%)
    │                                    # - Remaining useful life (RUL) estimation
    └── src/
        ├── main.js                      # Ingestion pipeline & sensor data binding
        ├── twin-3d.js                   # 3D synchronized twin with dynamic block swaps & heat glow
        ├── charts.js                    # Rolling 4-channel time-series oscilloscope
        ├── diagnostics.js               # Component health radar & DTC fault logger
        └── style.css                    # NOC dark cyber telemetry theme
```

---

## 2. Completed Milestones (Record of Work Done)

### ✅ Milestone 1: Virtual Car Simulation & Kinematics (`Car Simulator/`)
- **3D Kinematic Engine**: 5 engine architectures (Inline-6, Inline-4, V8, V12, Boxer-4) with realistic slider-crank displacement formulas, rotating crankshaft, oscillating connecting rods, moving pistons, camshafts, and synchronized spark ignition.
- **Fluid Systems**: Fuel tank with dynamic sloshing fluid level, animated fuel pump, high-pressure fuel rail, coolant loop, and oil lubrication circuit.
- **Drivetrain & Physics**: 6-speed manual and automatic transmission, clutch slip dynamics, throttle curve, aerodynamic drag, rolling resistance, and dyno rollers.
- **Procedural Audio**: Web Audio API engine sound synthesis with frequency modulation tracking engine RPM and load.
- **Exploded View**: Interactive slider smoothly separating engine components along their normal axes for inspection.

### ✅ Milestone 2: Telematics Gateway (`src/telematics.js`)
- Engineered real-time transmission of 26 telemetry channels at 30–60 Hz:
  - Dynamic: `rpm`, `speedKmh`, `gear`, `throttle`, `brake`, `clutch`, `steeringAngle`, `crankAngle`, `wheelAngle`, `explodedFactor`, `dynoRollersActive`.
  - Powertrain: `horsepower`, `torque`, `boostPressure`, `engineConfig`, `engineConfigName`.
  - Fluids & Thermals: `fuelLevel`, `fuelFlowRate`, `fuelRailPressure`, `fuelPumpActive`, `coolantTemp`, `oilPressure`, `oilTemp`, `exhaustTemp`, `brakeTemp`.
  - Odometry: `distanceTraveled`.
- Dual communication pipeline: WebSocket (`ws://localhost:8080?role=vehicle`) with fallback to browser `BroadcastChannel('connected_car_telematics_stream')` for instant zero-latency cross-tab communication.

### ✅ Milestone 3: Cloud Telematics Backend (`Digital Twin/server/cloud-backend.js`)
- Express REST API & WebSocket server on Port 8080.
- State Shadow tracking all parameters with timestamps.
- Rule-based OBD-II Diagnostic Trouble Code (DTC) evaluation:
  - `P0217`: Engine Coolant Over-Temperature Condition (> 108°C)
  - `P0524`: Engine Oil Pressure Too Low (< 1.2 bar while running)
  - `P0087`: Fuel Rail/System Pressure Too Low (< 3.0 bar while active)
  - `P0234`: Engine Overboost Condition (> 1.85 bar)
  - `P0500`: Vehicle Speed Sensor Malfunction
  - `P0300`: Random/Multiple Cylinder Misfire Detected
- Component Health Matrix calculations (0–100%): Engine Block, Transmission, Brake System, Fuel Injection, Cooling Loop, Lubrication Circuit.
- Remaining Useful Life (RUL) predictive degradation models.

### ✅ Milestone 4: Dedicated Digital Twin Monitoring Dashboard (`Digital Twin/`)
- **Strict Separation of Concerns**: Zero driving controls on the Digital Twin dashboard. Pure monitoring, telemetry display, and diagnostics observatory.
- **3D Synchronized Avatar (`src/twin-3d.js`)**:
  - Live mirror of crankshaft rotation, piston displacement, steering angle, wheel spin, and sloshing fuel level.
  - Dynamic 3D engine block swapping when the virtual vehicle switches engine configs (I6, I4, V8, V12, Boxer-4).
  - Dynamic thermal glow on exhaust manifold and brake discs mapped to temperature.
  - Health X-Ray shader overlay highlighting degraded subsystems in warning yellow or critical red.
- **Multi-Channel Oscilloscope (`src/charts.js`)**: Rolling 4-channel Canvas time-series plotter displaying RPM, Coolant Temp, Boost Pressure, and Oil Pressure.
- **Component Health Matrix & Diagnostics (`src/diagnostics.js`)**: Live health percentage gauges, active DTC warnings, and one-click DTC clear actions.

### ✅ Milestone 5: Relocation & Standalone Packaging (`Car Simulator/Digital Twin`)
- Relocated Digital Twin into user-specified directory: `C:\Users\Sanjeev\OneDrive\Desktop\Car Simulator\Digital Twin`.
- Installed all dependencies (`three`, `ws`, `express`, `cors`, `vite`).
- Verified production bundling: `npm run build` completed with 0 errors.
- Created `Run_Digital_Twin.bat` and updated master desktop launcher `Launch_Full_Connected_System.bat`.

### ✅ Milestone 6: Universal Clone & Zero-Dependency Execution System (v2.3.0)
- **Zero-Manual-Setup Auto-Launcher (`START.bat`)**:
  - Checks if Node.js is installed; if not, automatically falls back to Windows native engine.
  - Detects if `node_modules` is missing; if so, runs `npm install` automatically in background without asking user to type commands.
  - Launches all 3 services and opens browser.
- **Windows Built-in Zero-Install Runner (`Run_Without_Node.bat` & `server_powershell.ps1`)**:
  - Uses Windows native .NET `System.Net.HttpListener` to serve pre-bundled production builds on ports 3000 and 3001.
  - Requires **zero Node.js, zero Python, zero npm, zero external libraries**.
  - Telematics syncs seamlessly in real-time across tabs via browser-native `BroadcastChannel`.
- **Node.js Zero-Dependency Runner (`standalone_server.js`)**:
  - Uses strictly Node standard library (`http`, `fs`, `path`).
  - Launches in under 1 second without running `npm install`.
- **Cross-Platform Launcher (`start.sh`)**:
  - Handles dependency auto-installation and browser launch on Linux and macOS.
  - Beginner-Friendly Step-by-Step Documentation (`HOW_TO_RUN.md` & `How to run.md`).

### ✅ Phase 3.0: Foundations & Specs (`shared/` + 120 Hz Web Worker + v3 Schema)
- Created `shared/vehicle-spec.scorpio-n.json`, `shared/telemetry-schema.v3.json` (~80 channels, `schemaVersion: 3`), `shared/dtc-registry.json` (36 generic SAE J2012 seed + demo codes), and `shared/branding.config.json`.
- Created `CONTEXT.md`, `OPEN_QUESTIONS.md`, `CHANGELOG.md`, and `calibration/scorpio-n-seed-curves.json`.
- Moved physics into fixed `120 Hz` Web Worker (`src/sim/physics-worker.js`) emitting `schemaVersion: 3` frames with monotonic `seq`, `tSim`, `tWall`, and `physicsStepMs`.
- Updated `Digital Twin/server/cloud-backend.js` and `Digital Twin/src/main.js` to load `shared/`, down-convert older frames, track `seq`/jitter/packet loss, enforce strict monitoring-only mode (no driving/vehicle control buttons), and render `"Simulated telemetry"` + disclaimer footer.

### ✅ Phase 3.1: Scorpio-N Asset, Scene & Physical Look
- Implemented `src/vehicle/scorpio-n-loader.js` with optional `assets/scorpio-n/scorpio-n.glb` loader and procedural fallback obeying the **Section 9.2 Node-Naming Contract** (`resolveContractNodes()`).
- Modeled Mahindra Scorpio-N dimensions (`4662 / 1917 / 1857 / 2750 mm`) with hydroformed ladder chassis, 4XPLOR transfer case & front/rear shafts, RHD 3-row cabin, 6-slat grille, C-DRLs, roof rails, and vertical tail-lamp towers.
- Added PBR clear-coat palette from `shared/vehicle-spec.scorpio-n.json` (`Deep Forest`, `Napoli Black`, `Everest White`, `Dazzling Silver`, `Red Rage`, `Royal Gold`), `RoomEnvironment` studio HDRI, showroom & off-road terrain scenes (`2H`, `4H_SNOW`, `4L_MUD`, `4L_SAND`), telemetry-driven lighting, and `F3` FPS/draw-call/worker latency overlay.

### ✅ Phase 3.2: Engines, Turbo & Fuel
- Implemented `src/sim/engine.js` (2D torque map, BSFC, friction/accessory loads, idle governor, rev-limiter fuel cut), `src/sim/air-exhaust.js` (RPM-dependent turbo lag ODE, intercooler, EGR), `src/sim/aftertreatment.js` (DPF soot & regen state machine, backpressure derate), and `src/sim/fuel-system.js` (closed-loop high-pressure rail ODE & injectable fuel faults).
- Added hidden `Shift+D` Developer / Fault Injection Drawer (`src/sim/fault-injector.js`).

### ✅ Phase 3.3: Transmission, 4x4 & Terrain Modes
- Implemented `src/sim/transmission.js` (MT clutch slip + AT torque converter `TR(SR)` / lock-up + `ZIP`/`ZAP`/`ZOOM` shift schedules), `src/sim/driveline-4x4.js` (`2H`/`4H`/`4L` transfer case, `2.48x` low range + speed cap, mechanical rear diff lock, wheel slip, TCS, HDC), `src/sim/terrain-modes.js`, and `src/sim/vehicle-dynamics.js`.
- Verified all Phase 3.2 & 3.3 acceptance criteria via `node --test tests/phase32-33.test.mjs`.

### ✅ Phase 3.4: Electrical, Relays & Starting
- Created `shared/electrical-map.json`, `src/sim/relays-fuses.js` (9 relay states + blown fuses), and `src/sim/electrical.js` (Thevenin 12V battery, 14.2V alternator, starter sag/cutout, 6-step start sequence with glow plug preheat), plus relay click audio cues in `src/audio.js`.

### ✅ Phase 3.5: Thermal, Oil & Aftertreatment
- Implemented `src/sim/thermal.js` (lumped coolant ODE, 82–95 °C thermostat, relay-gated 2-speed fan, brake thermal ODE) and `src/sim/lubrication.js` (oil sump temp & viscosity-coupled pressure).
- Verified hot-ambient hill-climb overheat on fan relay failure, relay state transitions, start sequence, and oil pressure faults via `node --test tests/phase34-35.test.mjs`.

### ✅ Phase 3.6: Instrument Cluster, 6-Tab Infotainment & Variant Audio
- Implemented high-DPI Scorpio-N Instrument Cluster (`src/cluster/instrument-cluster.js`) with 0–220 km/h speedo, diesel (4600 RPM) / petrol (6200 RPM) tachometer, colour MID, full 24-lamp tell-tale strip (`Shift+D` lamp self-test), startup needle sweep, and DTC warning banner.
- Implemented 6-Tab Central Infotainment (`src/cluster/infotainment.js`): `Vehicle`, `Fuel & Econ`, `Electrical`, `Terrain 4x4`, `Trips`, and `Settings`.
- Extended `src/audio.js` with diesel CRDi clatter, speed-linked wind/road noise, master volume + mute, indicator relay click, and warning/critical chime synthesis.

### ✅ Phase 3.7: Data-Driven 3D Particle & 2D SVG Flow System
- Created `shared/flow-graph.json`, `shared/flow-state.js`, and `shared/flow-schematic-2d.js` as a unified data-driven schema across Fuel, 12V Electrical & Relays, Air & DPF Exhaust, Coolant/Oil, and 4x4 Torque split.
- Built pooled `InstancedMesh` 3D flow particle engine (`src/flow/flow-engine-3d.js`) with quality-tier particle caps (`Low` / `Medium` / `High`), colour-blind-safe Okabe-Ito toggle, and electrical blown-fuse sparks.
- Mounted shared read-only `FlowSchematic2D` inside both Simulator and Digital Twin (`Digital Twin/index.html`, `Digital Twin/src/main.js`) with zero cross-app imports and verified 15/15 passing tests (`node --test tests/*.test.mjs`) + clean production builds (`npm run build:all`).

### ✅ Phase 3.8 & 3.9: Modular Cloud Backend v3 & Digital Twin Observatory Views 1–8
- Split `Digital Twin/server/cloud-backend.js` into clean modules (`state-shadow.js`, `freeze-frame.js`, `dtc-engine.js`, `health-engine.js`, `rul-engine.js`, `replay-store.js`, `fleet.js`, `ws-gateway.js`, `api.js`, `openapi.json`) supporting all 36 DTCs with debounce, `PENDING -> CONFIRMED -> HISTORY`, 5 s pre-trigger freeze-frame capture, 95% RUL confidence bands, 3 fleet units, and zero-dependency rolling JSONL replay storage.
- Upgraded `Digital Twin/` NOC dashboard with top fleet vehicle selector, NOC Dark / Clean Light theme toggle, and Left Nav Views 1–8 (`Live Twin`, `Powertrain`, `Fuel & Air`, `Electrical & Relays`, `Thermal & Oil`, `Driveline & 4x4`, `Diagnostics & Freeze-Frame Inspector`, `Health Radar & RUL`) with zero driving controls.
- Verified 20/20 passing tests in `node --test tests/phase32-33.test.mjs tests/phase34-35.test.mjs tests/phase36-37.test.mjs tests/phase38-39.test.mjs` and clean production bundles (`npm run build:all`).

### ✅ Phase 3.10 & 3.11: Fleet, Replay, Executive Reports & Commercial Polish
- Completed Digital Twin Views 9–11 (`Fleet Ops` corridor map & alerts, `Session Replay` timeline scrubber + incident jump, `Executive Report` <5s PDF/JSON export).
- Added `shared/tokens.css`, `shared/i18n.json` (EN/HI), startup splash screen, PIN-protected Kiosk mode (`F8`), Auto-Orbit Cinematics, Reset-to-Clean-State (`R`), 4 stored scenarios (`scenarios/*.json`) with Scenario Player, and `ARCHITECTURE.md` / `API.md` / `FAULTS.md` / `ASSET_GUIDE.md`.
- Verified **23/23** tests passing (`tests/phase32-33.test.mjs` through `tests/phase310-311.test.mjs`) and clean zero-error builds (`npm run build:all`).

---

## 3. Quick Run Summary

| If your user has... | They simply run: | What happens: |
| :--- | :--- | :--- |
| **Windows + Any Setup** | Double-click `START.bat` | Auto-detects everything, installs missing packages if needed, launches both dashboards. |
| **Windows + NO Node.js** | Double-click `Run_Without_Node.bat` | Runs immediately using Windows built-in engine with 0 installations. |
| **Node.js Installed** | `npm start` | Boots instant zero-dependency standalone servers on ports 3000 and 3001. |
| **Linux or macOS** | `./start.sh` | Auto-installs missing dependencies and opens both apps in default browser. |
