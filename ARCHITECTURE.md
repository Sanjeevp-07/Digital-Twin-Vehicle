# Architecture — Mahindra Scorpio-N Simulator & Cloud Digital Twin

## Two-App Separation
1. **Virtual Car Simulator (Port 3000)** — Physical Scorpio-N asset (`src/vehicle/`), fixed 120 Hz Web Worker powertrain/electrical/thermal ODE core (`src/sim/`), Scorpio-N Instrument Cluster & 6-Tab Infotainment (`src/cluster/`), 3D/2D flow engine (`src/flow/`), procedural audio (`src/audio.js`), and v3 Telematics Gateway (`src/telematics.js`).
2. **Cloud Digital Twin Observatory (Port 3001 + Backend Port 8085 / configurable `PORT=8080`)** — Pure monitoring NOC observatory with zero driving controls (`Digital Twin/src/`), synchronized 3D twin (`twin-3d.js`), 11 telemetry views (`observatory-views.js`), and modular Node.js backend (`Digital Twin/server/`).
3. **Single Source of Truth (`shared/`)** — Neither app imports from the other; both consume `shared/vehicle-spec.scorpio-n.json`, `shared/telemetry-schema.v3.json`, `shared/dtc-registry.json`, `shared/electrical-map.json`, `shared/flow-graph.json`, `shared/flow-state.js`, `shared/flow-schematic-2d.js`, `shared/branding.config.json`, `shared/tokens.css`, and `shared/i18n.json`.

## Telemetry Transport
- Primary real-time channel: WebSocket (`ws://localhost:8085?role=vehicle` -> backend -> `ws://localhost:8085?role=twin`).
- Zero-config fallback: Browser-native `BroadcastChannel('connected_car_telematics_stream')` carrying `schemaVersion: 3` frames with monotonic `seq`, `tSim`, and `tWall`.
