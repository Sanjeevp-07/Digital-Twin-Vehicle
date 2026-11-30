# Scorpio-N 3D Assets Directory

Place an official or licensed Mahindra Scorpio-N model at:
- `assets/scorpio-n/scorpio-n.glb` (Draco or Meshopt compressed, under 15 MB)

The loader (`src/vehicle/scorpio-n-loader.js`) binds nodes by the **Section 9.2 Node-Naming Contract**.
If `scorpio-n.glb` is not present, the simulator automatically renders the dimension-accurate procedural Scorpio-N model implementing the exact same node contract.
