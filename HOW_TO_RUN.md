# Step-by-Step Guide: How to Run the Scorpio-N Simulator & Digital Twin

1. **Windows All-in-One (`START.bat`):** Double-click `START.bat` to auto-install if needed and launch Simulator (`http://localhost:3000`), Digital Twin (`http://localhost:3001`), and Cloud Backend (`http://localhost:8085` or `PORT=8080`).
2. **Windows Zero-Node Mode (`Run_Without_Node.bat`):** Runs pre-built production `dist/` folders via built-in Windows `.NET HttpListener` with zero Node.js installation required; Simulator & Digital Twin sync live over browser `BroadcastChannel`.
3. **Node Zero-Dependency Mode (`npm start`):** Boots static zero-dependency servers on `3000` and `3001` via `standalone_server.js`.
4. **Developer Build & Tests:**
   - Run all automated unit, integration, API contract, and RQ acceptance tests:
     ```bash
     node --test tests/*.test.mjs
     ```
   - Rebuild both production apps:
     ```bash
     npm run build:all
     ```
5. **Recommended CEO Demo Flow (`scenarios/*.json`):**
   Open Simulator (`3000`) and Digital Twin (`3001`) side-by-side -> press `Shift+D` -> pick any stored scenario (`01_city_highway_modes` through `04_fuel_filter_dpf_regen`) -> click `PLAY SCENARIO` -> inspect live DTC Freeze Frames (`View 7`), RUL (`View 8`), Replay (`View 10`), and generate the PDF summary (`View 11`).
