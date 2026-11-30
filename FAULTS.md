# Injectable Faults & OBD-II DTC Catalogue

Open the Developer / Fault Injection Drawer in the Simulator via **`Shift+D`** (PIN `1234` required when **Kiosk Mode** is active).

## Diagnostic Codes (`shared/dtc-registry.json`)
All 36 codes use generic SAE J2012 seed definitions or project demo tags (`-DEMO`) marked `"verified": false` until checked against official OEM tables. Every DTC transitions cleanly from `PENDING` (debounced by `debounceMs`) to `CONFIRMED`, capturing freeze-frame channels plus a **5-second pre-trigger ring buffer** (`Digital Twin/server/freeze-frame.js`).

## Stored CEO Demo Scenarios (`scenarios/*.json`)
1. `01_city_highway_modes.json` — Engine start -> `ZIP` -> `ZAP` -> `ZOOM` progression.
2. `02_offroad_4x4_sand_mud.json` — `4L_MUD` -> `4L_SAND`, rear diff lock, split-traction climb.
3. `03_hill_climb_fan_overheat.json` — 16% grade + 44 °C ambient + `fan_relay_open` (`P0480` + `P0217`).
4. `04_fuel_filter_dpf_regen.json` — `clogged_filter` + `dpf_clogged` (`P2463`) + active DPF regeneration.
