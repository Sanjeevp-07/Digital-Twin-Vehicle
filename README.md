git add README.md<<<<<<< HEAD
# Mahindra Scorpio-N Connected Vehicle Simulator & Cloud Digital Twin

A commercial-grade 3D WebGL vehicle engineering simulator (`Port 3000`) paired with a strictly monitoring-only Cloud Digital Twin Observatory (`Port 3001` & Backend `Port 8085` / `PORT=8080`), connected over WebSocket (`ws`) + `BroadcastChannel` (`schemaVersion: 3`).

> **Disclaimer:** Concept demonstration, not an official Mahindra product. Vehicle specifications and SAE seed DTC meanings are marked `"verified": false` in `shared/` pending OEM calibration.

---

## Quick Start (Zero Manual Setup)

- **Windows Automatic Launcher:** Double-click [`START.bat`](./START.bat)
- **Windows Zero-Node Mode:** Double-click [`Run_Without_Node.bat`](./Run_Without_Node.bat) (runs `.NET HttpListener` + `BroadcastChannel`, zero installs)
- **Node Zero-Dependency Mode:** Run `npm start` (or `node standalone_server.js`)
- **macOS & Linux:** `chmod +x start.sh && ./start.sh`

See [HOW_TO_RUN.md](./HOW_TO_RUN.md), [EXECUTIVE_SUMMARY.md](./EXECUTIVE_SUMMARY.md), [ARCHITECTURE.md](./ARCHITECTURE.md), [API.md](./API.md), [FAULTS.md](./FAULTS.md), and [ASSET_GUIDE.md](./ASSET_GUIDE.md) for full details.

---

## Key Capabilities

### 1. Virtual Car Simulator (`Port 3000`)
- **5 Scorpio-N Powertrain Variants:** `diesel_at_4x4` (default Z8L 129 kW / 400 Nm), `diesel_mt_4x4`, `diesel_mt_4x2`, `petrol_at_4x2`, `petrol_mt_4x2`.
- **120 Hz Modular ODE Physics Core (`src/sim/`):** Slider-crank kinematics, 2D torque/BSFC maps, VGT/wastegate turbo lag, closed-loop common rail, DPF soot/regen, 6MT/6AT lock-up & `ZIP/ZAP/ZOOM`, `4XPLOR` `2H/4H/4L` + rear diff lock, Thevenin 12V battery + 10 relays/9 fuses, 6-step start sequence, coolant thermostat thermal ODE, and oil lubrication.
- **OEM Cluster, 6-Tab Infotainment & Flow System:** Analog dials + colour MID + 24 tell-tales, 6 infotainment tabs, pooled `InstancedMesh` 3D particles & shared 2D SVG schematics (`Fuel`, `12V & Relays`, `Air & DPF`, `Coolant/Oil`, `4x4 Torque`) with colour-blind-safe Okabe-Ito mode.
- **Presentation Polish:** PIN-protected (`1234`) Kiosk Mode (`F8`), 4 stored CEO demo scenarios (`scenarios/*.json`), Auto-Orbit Cinematics, Reset Clean (`R`), `F3` perf/tier overlay, and English/Hindi toggle.

### 2. Cloud Digital Twin Observatory (`Port 3001`, Backend `8085`)
- **Strict Monitoring-Only NOC (11 Views):** `1. Live Twin`, `2. Powertrain`, `3. Fuel & Air`, `4. Electrical & Relays`, `5. Thermal & Oil`, `6. Driveline & 4x4`, `7. Diagnostics & Freeze-Frame Inspector (5s pre-trigger)`, `8. Health Radar & RUL (95% CI)`, `9. Fleet Ops`, `10. Session Replay`, `11. Exec Report (PDF/JSON)`.
- **REST API v1 & OpenAPI (`Digital Twin/server/openapi.json`):** `/api/v1/vehicles`, `/state`, `/dtcs`, `/health`, `/rul`, `/sessions`, `/replay/:id`, `/report/:id`, `/spec`.

---

## Controls & Presenter Hotkeys
- **Driving:** `W / Up` (Accel), `S / Down / Space` (Brake), `A / D` (Steer), `E / Q` (Shift Up/Down), `C` (Manual Clutch), `Enter` (Start/Stop Ignition)
- **Camera & View:** `1–5` (Presets), `X` (Exploded Assembly), `Mouse Drag / Wheel` (Orbit/Pan/Zoom)
- **Presenter / Debug:** `Shift+D` (Fault Injector & Scenario Player), `F3` (FPS & Quality Tier), `F8` (Kiosk Mode), `R` (Reset Clean State)
- **Digital Twin NOC Keys:** `1–9`, `0`, `-`, or `[` / `]` to switch monitoring Views 1–11.
=======
# Digital-Twin-Vehicle
>>>>>>> origin/main
