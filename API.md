# Cloud Digital Twin Backend API Reference (v3.8)

Base URL: `http://localhost:8085` (override port via `PORT=8080`)  
OpenAPI 3.0 Spec: `GET /api/v1/openapi.json` (`Digital Twin/server/openapi.json`)

## Canonical `/api/v1` Endpoints
- `GET /api/v1/vehicles` — List tracked vehicles (Live Primary Unit + Fleet Units) with overall health & speed/RPM summary.
- `GET /api/v1/vehicles/:id/state` — Latest normalized `schemaVersion: 3` telemetry shadow, `streamStats`, and channel timestamps.
- `GET /api/v1/vehicles/:id/dtcs` — Active (`CONFIRMED`), `PENDING`, and `HISTORY` OBD-II DTCs with freeze frames & 5s pre-trigger waveforms.
- `POST /api/v1/vehicles/:id/dtcs/reset` — Simulated service clear for DTC mute/reset.
- `GET /api/v1/vehicles/:id/health` — Weighted 6-axis subsystem health index (`engine`, `cooling`, `fuel`, `electrical`, `driveline`, `brakes`).
- `GET /api/v1/vehicles/:id/rul` — Remaining Useful Life estimates with 95% confidence bands.
- `GET /api/v1/sessions` — Recorded telemetry replay sessions.
- `GET /api/v1/replay/:id?fromSeq=0&limit=500` — Replay session frames with incident markers.
- `GET /api/v1/report/:id` — Structured executive summary JSON report.
- `GET /api/v1/spec` — Returns shared `vehicleSpec`, `dtcRegistry`, and `telemetrySchema`.
