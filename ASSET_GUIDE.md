# Scorpio-N 3D Asset & Node-Naming Contract Guide

See `src/vehicle/scorpio-n-loader.js` and `assets/scorpio-n/README.md`.

- **Asset Precedence:** Loads optional licensed `assets/scorpio-n/scorpio-n.glb` if present; otherwise falls back automatically with zero errors to the dimension-accurate procedural Mahindra Scorpio-N model.
- **Required Contract Nodes (`resolveContractNodes`):** `body`, `glass`, `bonnet`, `door_FL/FR/RL/RR`, `tailgate`, `wheel_FL/FR/RL/RR`, `disc_*`, `caliper_*`, `steering_wheel`, `headlight_L/R`, `drl_L/R`, `taillight_L/R`, `indicator_*`, `engine_block`, `crankshaft`, `piston_1..4`, `camshaft`, `turbo`, `intercooler`, `egr_valve`, `dpf`, `muffler`, `fuel_tank`, `fuel_pump`, `fuel_filter`, `fuel_rail`, `injector_1..4`, `radiator`, `fan`, `coolant_hose_*`, `oil_pan`, `battery_12v`, `alternator`, `starter`, `fuse_box`, `relay_*`, `gearbox`, `torque_converter`, `transfer_case`, `driveshaft_F/R`, `diff_F/R`, `axle_F/R`, `exhaust_pipe_*`, `fuel_line_*`, `wire_*`.
- **Budget & Textures:** Target < 15 MB GLB (Draco/meshopt), < 400 draw calls (`F3` overlay), KTX2/WebP textures.
