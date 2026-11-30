# Executive Demo Script — Target 8 to 10 Minutes (Section 15)

Use the 4 pre-loaded JSON scenarios in `scenarios/*.json` via the **`Shift+D` -> Scenario Player** (or press **`F8`** for full-screen PIN-protected Kiosk presentation mode; default PIN `1234`) so zero manual typing is required during the live walkthrough.

## Side-by-Side Layout
- **Left Screen:** Virtual Car Simulator (`http://localhost:3000`)
- **Right Screen:** Cloud Digital Twin Observatory (`http://localhost:3001`, Backend `8085`)

---

## Step-by-Step Script (8–10 Minutes)

1. **Cold Start (0:00 – 0:45):**
   - Launch `START.bat` (or `Run_Without_Node.bat` for zero-install).
   - Point out `"SCORPIO-N • ADRENOX TWIN: ONLINE"` pill, `SCHEMA v3`, `"Simulated telemetry"` badge, disclaimer footer, and press **`F3`** to show real-time `FPS`, `TIER`, `< 400` draw calls, and `120 Hz` worker latency.

2. **6-Step Animated Diesel Start Sequence (0:45 – 1:45):**
   - Press **`START ENGINE`** (`Enter`).
   - Show startup needle sweep on `#cluster-dock` + glow plug preheat -> starter current inrush & battery sag (~9.5–10.5 V) -> cranking -> combustion -> 14.2 V alternator takeover (`Digital Twin View 4: Electrical & Relays`).

3. **City to Highway Drive (`scenarios/01_city_highway_modes.json`, 1:45 – 3:00):**
   - Show smooth cluster speedometer/tachometer damping, 3D/2D Fuel & Turbo Boost particle flows (`X-Ray Cutaway` in Infotainment Settings), and zero-lag mirror on Digital Twin `View 1` & `View 2 (Powertrain)`.

4. **Zip / Zap / Zoom Drive Modes (3:00 – 4:00):**
   - Switch `ZIP` -> `ZAP` -> `ZOOM` (auto-played in Scenario 01 or clicked on HUD/Infotainment). Highlight torque scaling, upshift RPM delay, and instant fuel economy change.

5. **Off-Road 4XPLOR (`scenarios/02_offroad_4x4_sand_mud.json`, 4:00 – 5:30):**
   - Engage `4L Mud/Ruts` -> `4L Sand` + `Rear Diff Lock`.
   - Highlight the off-road terrain scene shift, 45 km/h 4L speed cap, 50/50 front-rear torque bar (`View 6: Driveline & 4x4`), and RL/RR wheel speed equalization under split-mu slip.

6. **Cooling Fan Relay Fault on Hill Climb (`scenarios/03_hill_climb_fan_overheat.json`, 5:30 – 7:00):**
   - Run Scenario 03 (16% climb, 44 °C ambient, `fan_relay_open`).
   - Show coolant climb > 105 °C, cluster warning banner + chime, `P0480` + `P0217` triggers on `View 7: Diagnostics & FF`, click DTC to open the **5-second pre-trigger waveform & Freeze-Frame Inspector**.

7. **Fuel Filter Clog & DPF Active Regen (`scenarios/04_fuel_filter_dpf_regen.json`, 7:00 – 8:15):**
   - Run Scenario 04: show clogged fuel filter rail drop + soot accumulation (`P2463`) -> trigger DPF Active Regen burn -> inspect Weighted 6-Axis Health Radar & RUL 95% confidence drop on `View 8`.

8. **Fleet View, Replay & Executive Report (8:15 – 9:30):**
   - Switch Digital Twin to `View 9 (Fleet Ops)` showing 3 corridor vehicles + alerts feed.
   - Open `View 10 (Session Replay)` and click **Jump to DTC Incident** to scrub back across the fault window.
   - Open `View 11 (Exec Report)` and click **Generate / Print PDF (<5s)** for instant executive sign-off. Press **`R`** in the Simulator anytime to reset cleanly.
