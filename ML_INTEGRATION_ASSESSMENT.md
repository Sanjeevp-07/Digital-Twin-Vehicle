# ML Integration Assessment — Phase 1

**Project:** Mahindra Scorpio-N Connected Vehicle Simulator & Cloud Digital Twin  
**Assessment Scope:** Existing source code, `Technical-Implementation-Plan.pdf`, and `ml/engine_fault_model_output.zip` (extracted to `ml/artifacts/`)  
**Phase Status:** Phase 1 Complete (Assessment Only — No application source code modified, no model retrained, no mock predictions generated)

---

## 1. Existing Architecture

The repository implements a decoupled two-application connected vehicle architecture (`shared/branding.config.json`, `Technical-Implementation-Plan.pdf`):

| Component | Entry / Core Modules | Runtime & Port | Cadence / Role |
| :--- | :--- | :--- | :--- |
| **Virtual Car Simulator** | `src/main.js`, `src/sim/physics-worker.js`, `src/telematics.js` | Vite dev server (`3000`) / Web Worker | `120 Hz` physics ODE loop (`FIXED_DT = 1/120`), emits Schema v3 frames every 2 steps (`60 Hz`). Only interactive driving/fault-injection UI. |
| **Cloud Digital Twin Backend** | `Digital Twin/server/cloud-backend.js`, `ws-gateway.js`, `fleet.js`, `api.js` | Node.js Express + `ws` (`8085`, alt `8080`) | Authoritative in-memory state shadow (`FleetManager`), deterministic OBD-II `DtcEngine`, `FreezeFrameStore`, 6-axis `computeHealthIndex`, `computeRulMetrics`, `ReplayStore`, REST `/api/v1/*`, WS broker. |
| **Digital Twin Observatory UI** | `Digital Twin/src/main.js`, `observatory-views.js`, `twin-3d.js`, `charts.js`, `diagnostics.js` | Vite dev server (`3001`) | Strictly **monitoring-only** NOC dashboard across 11 views (`live`, `powertrain`, `fuel-air`, `electrical`, `thermal`, `driveline`, `diagnostics`, `health-rul`, `fleet`, `replay`, `reports`). |
| **Shared Contracts** | `shared/telemetry-schema.v3.json`, `vehicle-spec.scorpio-n.json`, `dtc-registry.json`, `branding.config.json` | JSON schemas & calibration | Single source of truth for vehicle specs (5 Scorpio-N variants), telemetry channels, DTC catalog, and port assignments. |

### WebSocket & Communication Architecture
1. **Simulator -> Backend (`VehicleTelematicsGateway`, `src/telematics.js`):**
   - Polls `this.physics.latestV3Frame` every `16 ms` (`~60 Hz`) and deduplicates by `seq`.
   - Wraps v3 telemetry + legacy compatibility aliases in an envelope `{ type: "TELEMETRY_FRAME", schemaVersion: 3, vin, seq, payload }`.
   - Transports over `ws://localhost:8085?role=vehicle` with dual `BroadcastChannel('connected_car_telematics_stream')` local fallback.
2. **Backend Ingestion & Broker (`ws-gateway.js`, `fleet.js`):**
   - Receives `TELEMETRY_FRAME` on `role=vehicle`, calls `fleet.ingestTelemetry(vehicleId, payload)` which runs `downConvertToV3()`, `updateShadowTelemetry()`, `dtcEngine.evaluate()`, `computeHealthIndex()`, `computeRulMetrics()`, and `replayStore.appendFrame()`.
   - Broadcasts `TELEMETRY_STREAM` (`{ type, vehicleId, payload, health, rul, activeDTCs, pendingDTCs, dtcHistory, streamStats }`) to `role=dashboard` and `role=admin` sockets with a `256 KB` `bufferedAmount` backpressure guard and `15 s` heartbeat.
3. **REST API v1 (`Digital Twin/server/api.js`, `openapi.json`):**
   - Read-only telemetry/diagnostics endpoints (`/api/v1/vehicles`, `/state`, `/dtcs`, `/health`, `/rul`, `/sessions`, `/replay/:id`, `/report/:id`) plus `POST /api/v1/vehicles/:id/dtcs/reset`.
4. **Simulated Powertrain Variants (`shared/vehicle-spec.scorpio-n.json`):**
   - **Diesel (2.2L mHawk CRDi):** `diesel_at_4x4` (default: 129 kW, 400 Nm, max boost 1.65 bar, `hasEgr: true`, `hasDpf: true`, idle 750 RPM, redline 4600 RPM), `diesel_mt_4x4` (129 kW, 370 Nm, max boost 1.55 bar), `diesel_mt_4x2` (97 kW, 300 Nm, max boost 1.25 bar).
   - **Petrol (2.0L mStallion TGDi):** `petrol_at_4x2` (149 kW, 380 Nm, max boost 1.45 bar, `hasEgr: false`, `hasDpf: false`, idle 800 RPM, redline 6200 RPM), `petrol_mt_4x2` (149 kW, 370 Nm, max boost 1.40 bar).

---

## 2. ML Model Details

Extracted from `ml/engine_fault_model_output.zip` into `ml/artifacts/` (original ZIP preserved untouched):

| Artifact File | Size (Bytes) | Role / Contents |
| :--- | :---: | :--- |
| `ml/artifacts/engine_fault_model.pkl` | `1,263,825,506` (~1.18 GiB) | Joblib-serialized `sklearn.pipeline.Pipeline` |
| `ml/artifacts/feature_schema.json` | `4,059` | Ordered 19 feature names, post-standardization quantiles, label map, threshold, test metrics |
| `ml/artifacts/predict_engine_fault.py` | `4,161` | Reference wrapper class `EngineFaultPredictor` and CLI entrypoint |
| `ml/artifacts/test_metrics.json` | `278` | Held-out evaluation metrics |
| `ml/artifacts/__pycache__/predict_engine_fault.cpython-313.pyc` | `6,722` | Compiled Python 3.13 bytecode from training/packaging environment |

### Model Internals & Training Provenance
- **Pipeline Architecture (verified via `joblib.load`):**
  1. Step `'imputer'`: `SimpleImputer(strategy='median')` populated with training medians for all 19 columns.
  2. Step `'model'`: `RandomForestClassifier(class_weight='balanced', min_samples_leaf=2, n_estimators=150, n_jobs=1, random_state=42, max_depth=None)`.
  - **No scaler (`StandardScaler`, `MinMaxScaler`, etc.) is embedded inside the `.pkl` pipeline.**
- **Classification Task:** Binary (`classes_ = [0, 1]`, `label_map = {"0": "Normal", "1": "Faulty"}`).
- **Decision Rule:** `EngineFaultPredictor` computes `probs = model.predict_proba(df_input)` and predicts `Faulty (1)` when `probs[:, 1] >= 0.415` (`optimal_threshold`).
- **Training Source & Scope (`feature_schema.json`):**
  - Trained `2026-11-30T23:37:17.298578+00:00` on `"/content/processed/main_df_standardized.parquet"`.
  - 15 drive cycles seen: `Cycle_ECE`, `Cycle_EUDC`, `Cycle_FTP72`, `Cycle_HWFET`, `Cycle_Japan1015`, `Cycle_Japan11`, `Cycle_LA92DDS`, `Cycle_NEDC`, `Cycle_RDE_Aachen`, `Cycle_RDE_Aachen_inv`, `Cycle_RDE_Eifel`, `Cycle_RDE_Eifel2`, `Cycle_UDDS`, `Cycle_US06m`, `Cycle_WLTC`.
  - 10 physical dataset conditions rolled into binary normal/faulty: `Healthy`, `EGVClog_10`, `EGVClog_20`, `EGVClog_30`, `MAFLowDrift_70`, `MAFLowDrift_80`, `MAFLowDrift_90`, `MAPLowDrift_70`, `MAPLowDrift_80`, `MAPLowDrift_90`.
- **Reported Test Metrics (`test_metrics.json`):**
  - Accuracy: `0.8002` | Balanced Accuracy: `0.7103`
  - Faulty Precision: `0.7724` | Faulty Recall: `0.9892` | Faulty F1: `0.8675`
  - ROC AUC: `0.9610` | PR AUC: `0.9813`
- **Python Environment Note:** Built with `scikit-learn 1.6.1` (Python 3.13 bytecode). Local host Python is `Python 3.10.0` with `scikit-learn 1.7.2`, `joblib 1.5.2`, `pandas 2.3.3`, `numpy 2.2.6`, `fastapi`, `uvicorn`, and `flask`. Unpickling emits `InconsistentVersionWarning` (`1.6.1` vs `1.7.2`).

---

## 3. Model Input Features

All 19 input features in exact `feature_names_in_` order, observed statistics from `feature_schema.json`, stored `SimpleImputer` fill values, and Random Forest split importance (`feature_importances_`):

| # | Feature Name | Physical Meaning (Domain) | Min | P05 | Median (`SimpleImputer`) | P95 | Max | Scale State | RF Importance |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- | :---: |
| 1 | `TempEGR` | EGR gas temperature | `-2.0644` | `-1.1293` | `-0.1122` | `1.5654` | `2.2687` | Z-score standardized | `0.0508` |
| 2 | `HPCInPrs` | High-pressure compressor inlet pressure | `-0.9138` | `-0.9048` | `-0.3131` | `2.4061` | `4.0649` | Z-score standardized | `0.0296` |
| 3 | `EngRPM` | Engine speed | `-1.8183` | `-1.8183` | `0.0812` | `2.0043` | `2.5446` | Z-score standardized | `0.0311` |
| 4 | `ExPrs` | Exhaust manifold pressure | `-1.0378` | `-1.0368` | `-0.2007` | `3.0513` | `8.7529` | Z-score standardized | `0.0508` |
| 5 | `CACOutTemp` | Charge air cooler (intercooler) outlet temp | `-5.0591` | `-1.3750` | `0.1832` | `2.1641` | `7.5760` | Z-score standardized | `0.0723` |
| 6 | `MAF` | Mass Air Flow | `-2.4722` | `-1.0230` | `-0.2847` | `2.8779` | `5.9330` | Z-score standardized | **`0.1101`** |
| 7 | `EngTq` | Engine torque | `-1.4366` | `-0.8632` | `-0.2418` | `1.9176` | `3.6671` | Z-score standardized | `0.0397` |
| 8 | `O2concEx` | Exhaust O₂ concentration | `-2.3435` | `-1.3991` | `0.0692` | `1.0886` | `1.6727` | Z-score standardized | `0.0650` |
| 9 | `TempCoEGR` | EGR cooler outlet temperature | `-2.0889` | `-0.8477` | `-0.3948` | `1.5452` | `6.9267` | Z-score standardized | `0.0591` |
| 10 | `ExTemp` | Exhaust gas temperature | `-2.3375` | `-1.1088` | `-0.0476` | `1.6593` | `3.1547` | Z-score standardized | `0.0448` |
| 11 | `InThrPos` | Intake throttle position | `-2.5904` | `-1.8247` | `-0.0469` | `0.9657` | `0.9657` | Z-score standardized | `0.0261` |
| 12 | `NOxconcEx` | Exhaust NOx concentration | `-0.9180` | `-0.9180` | `-0.0101` | `2.4603` | `9.8093` | Z-score standardized | `0.0688` |
| 13 | `PrsEGR` | EGR upstream pressure (identical stats to `ExPrs`) | `-1.0378` | `-1.0368` | `-0.2007` | `3.0513` | `8.7529` | Z-score standardized | `0.0511` |
| 14 | `HPCOutTemp` | High-pressure compressor outlet temp | `-1.5947` | `-1.2430` | `-0.0781` | `2.2558` | `4.7194` | Z-score standardized | `0.0369` |
| 15 | `InTemp` | Intake / ambient / manifold air temperature | `-2.4517` | `-1.2935` | `-0.2990` | `1.4287` | `5.5841` | Z-score standardized | `0.0619` |
| 16 | `LPTOutTemp` | Low-pressure turbine outlet temp | `-2.8339` | `-1.0592` | `0.0445` | `1.4493` | `3.2695` | Z-score standardized | `0.0667` |
| 17 | `MAP` | Manifold Absolute Pressure | `-2.5073` | `-0.9062` | `-0.4588` | `2.1744` | `4.0290` | Z-score standardized | `0.0693` |
| 18 | `EGR_position_desired` | Commanded EGR valve opening | `0.0` | `0.0` | `17.6598` | `75.0` | `75.0` | Unstandardized (`%`) | `0.0657` |
| 19 | `flag` | Dataset validity/mask flag | `1.0` | `1.0` | `1.0` | `1.0` | `1.0` | Constant `1.0` | `0.0000` |

> **Key Observation:** `ExPrs` and `PrsEGR` exhibit identical quantiles (`min -1.0378`, `p05 -1.0368`, `median -0.2007`, `p95 3.0513`, `max 8.7529`), indicating they originated from the same upstream exhaust/EGR pressure channel in the source dataset.

---

## 4. Telemetry Compatibility Analysis

1. **Physical Domain Compatibility:**
   - **ML Model Origin:** Trained on a **two-stage turbocharged diesel engine** air-path dataset (evidence: `HPCInPrs`, `HPCOutTemp`, `LPTOutTemp`, `TempCoEGR`, `TempEGR`, `NOxconcEx`, `O2concEx`) targeting EGR clogging (`EGVClog_*`) and MAF/MAP sensor drift (`MAFLowDrift_*`, `MAPLowDrift_*`).
   - **Simulator Origin (`src/sim/air-exhaust.js`, `shared/vehicle-spec.scorpio-n.json`):** Models a **single-stage VGT diesel** (`2.2L mHawk CRDi` variants with EGR + DPF) and **single-stage wastegate TGDi petrol** (`2.0L mStallion` variants with `hasEgr: false`, `hasDpf: false`).
   - Consequently, the ML model aligns reasonably with **running diesel air-path health monitoring** (`diesel_at_4x4`, `diesel_mt_4x4`, `diesel_mt_4x2`), but lacks native instrumentation for multi-stage turbo temperatures/pressures and exhaust gas concentrations, and is **domain-incompatible with petrol variants** (`hasEgr: false`) and non-air-path faults (electrical, brakes, driveline, cooling relays).
2. **Scale & Representation Compatibility (Critical Mismatch):**
   - `telemetry-schema.v3.json` emits raw engineering SI/customary units (`rpm`, `torqueNm` [Nm], `boostBar` [gauge bar], `exhaustTemp` [°C], `egrPosition` [`0..1`], `intakeTemp` [°C], `intercoolerOutTemp` [°C]).
   - The `.pkl` model expects **pre-standardized z-scores (`mean=0, std=1`)** for features 1–17 and `%` (`0..75`) for `EGR_position_desired`. Passing raw simulator numbers directly into `.pkl` would invalidate every split threshold in the 150 trees.
3. **Sampling Rate & Runtime Compatibility:**
   - Simulator emits `TELEMETRY_FRAME` at `60 Hz` (`16 ms`), while `predict_engine_fault.py` CLI loads a **1.26 GB `.pkl` per invocation** — completely incompatible with real-time streaming.
   - However, because `EngineFaultPredictor` scores single instantaneous rows (stateless cross-sectional features, no sequence/lag buffer required inside `.pkl`), a persistent resident Python service can execute `predict_proba` on single snapshots in milliseconds once throttled cleanly (e.g., `1–2 Hz`) on the Node.js backend.

---

## 5. Feature Mapping Table

Comparison of all 19 ML features against `shared/telemetry-schema.v3.json` and `src/sim/physics-worker.js` / `air-exhaust.js`:

| ML Feature | Simulator v3 Field | Simulator Unit / Range | ML Expected Scale / Range | Required Transform / Status | Compatibility |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `EngRPM` | `rpm` | `rpm` (`0..4600` diesel / `0..6200` petrol) | Z-score (`-1.82..2.54`) | Normalize `(rpm - mu) / sigma` | **Direct (Needs Z-Scale)** |
| `EngTq` | `torqueNm` | `Nm` (up to `400 Nm` diesel) | Z-score (`-1.44..3.67`) | Normalize `(torqueNm - mu) / sigma` | **Direct (Needs Z-Scale)** |
| `CACOutTemp` | `intercoolerOutTemp` | `°C` (ambient + boost heat * `(1 - 0.74)`) | Z-score (`-5.06..7.58`) | Normalize `(intercoolerOutTemp - mu) / sigma` | **Direct (Needs Z-Scale)** |
| `ExTemp` | `exhaustTemp` | `°C` (`~28..740+ °C`) | Z-score (`-2.34..3.15`) | Normalize `(exhaustTemp - mu) / sigma` | **Direct (Needs Z-Scale)** |
| `InTemp` | `intakeTemp` | `°C` (`ambientTemp`, default `28 °C`) | Z-score (`-2.45..5.58`) | Normalize `(intakeTemp - mu) / sigma` | **Direct (Needs Z-Scale)** |
| `MAP` | `boostBar` | `bar` gauge (`-0.85..2.45`, healthy `~-0.08..1.65`) | Z-score (`-2.51..4.03`, absolute MAP) | Convert gauge->abs `1.013 + boostBar` (or kPa), then Z-scale | **Unit Conversion + Z-Scale** |
| `EGR_position_desired` | `egrPosition` | Ratio `0..1` (`0..0.45` healthy, `0.95` stuck open) | Unstandardized `%` (`0.0..75.0`) | Map `egrPosition * 100` (clamped `0..75`); note actual vs desired gap under EGR faults | **Unit Scale + Semantic Gap** |
| `InThrPos` | `pedalAccel` / `load` | Normalized ratio `0..1` | Z-score (`-2.59..0.97`, max == p95) | Semantics unclear (`load` vs diesel intake flap usually 100% open except EGR/shutdown); Z-scale | **Semantic Mismatch** |
| `MAF` | *None* (`dpfDeltaP` / `boostBar` / `rpm` exist) | *Not emitted* | Z-score (`-2.47..5.93`) | Impute (`NaN` -> `-0.2847`) OR derive via physics volumetric flow model + Z-scale | **Missing Signal (#1 Imp `0.1101`)** |
| `O2concEx` | *None* | *Not emitted* | Z-score (`-2.34..1.67`) | Impute (`NaN` -> `0.0692`) OR physics AFR approximation | **Missing Signal (`0.0650` Imp)** |
| `NOxconcEx` | *None* | *Not emitted* | Z-score (`-0.92..9.81`) | Impute (`NaN` -> `-0.0101`); unobservable in v3 | **Missing Signal (`0.0688` Imp)** |
| `LPTOutTemp` | *None* (`exhaustTemp` only) | *Not emitted* (single-turbo sim) | Z-score (`-2.83..3.27`) | Impute (`NaN` -> `0.0445`) OR derive from `exhaustTemp` drop | **Missing / Arch Mismatch (`0.0667`)** |
| `TempCoEGR` | *None* | *Not emitted* | Z-score (`-2.09..6.93`) | Impute (`NaN` -> `-0.3948`) | **Missing Signal (`0.0591` Imp)** |
| `TempEGR` | *None* | *Not emitted* | Z-score (`-2.06..2.27`) | Impute (`NaN` -> `-0.1122`) | **Missing Signal (`0.0508` Imp)** |
| `ExPrs` | *None* (only `dpfDeltaP` kPa, `boostBar`) | *Not emitted* | Z-score (`-1.04..8.75`) | Impute (`NaN` -> `-0.2007`) OR backpressure surrogate | **Missing Signal (`0.0508` Imp)** |
| `PrsEGR` | *None* | *Not emitted* | Z-score (`-1.04..8.75`) | Identical to `ExPrs`; impute (`NaN` -> `-0.2007`) | **Missing Signal (`0.0511` Imp)** |
| `HPCOutTemp` | *Computed internally* in `air-exhaust.js` (`compOutTemp`), not emitted in v3 | Derived locally as `ambient + max(0, boostBar)*62` | Z-score (`-1.59..4.72`) | Re-derive on backend or impute (`NaN` -> `-0.0781`) | **Not in v3 Payload (`0.0369`)** |
| `HPCInPrs` | *None* (`filterRestriction` internal fault state) | *Not emitted* | Z-score (`-0.91..4.06`) | Impute (`NaN` -> `-0.3131`) | **Missing Signal (`0.0296` Imp)** |
| `flag` | *None* | *Constant* | `1.0` | Set constant `1.0` | **Trivial Constant (`0.0000` Imp)** |

---

## 6. Missing or Incompatible Signals

1. **Missing Training Standardization Parameters (Mean & Std Dev):**
   - `feature_schema.json` documents `/content/processed/main_df_standardized.parquet` post-standardization quantiles (`min`, `p05`, `median`, `p95`, `max`) for features 1–17, and `engine_fault_model.pkl` contains no `StandardScaler`.
   - The original raw training `mean` and `std` per sensor are **absent from the ZIP archive**.
2. **8–9 Uninstrumented Air-Path / Gas / Multi-Stage Turbo Signals (~63% of Model Importance):**
   - `MAF` (`0.1101`), `NOxconcEx` (`0.0688`), `LPTOutTemp` (`0.0667`), `O2concEx` (`0.0650`), `TempCoEGR` (`0.0591`), `PrsEGR` (`0.0511`), `TempEGR` (`0.0508`), `ExPrs` (`0.0508`), `HPCOutTemp` (`0.0369`), and `HPCInPrs` (`0.0296`) are absent from `telemetry-schema.v3.json`.
   - `EngineFaultPredictor` handles missing keys by inserting `np.nan`, which `SimpleImputer(strategy='median')` replaces with static medians (`-0.2847`, `0.0692`, etc.). Relying on static imputation for >50% of split importance reduces the effective input dimensionality to 7–8 live channels (`EngRPM`, `EngTq`, `MAP`, `ExTemp`, `CACOutTemp`, `InTemp`, `EGR_position_desired`, `InThrPos`).
3. **Actual vs. Desired EGR Semantics:**
   - Under `egr_stuck_open`, `air-exhaust.js` drives actual `egrPosition = 0.95`, whereas `EGR_position_desired` represents the **ECU setpoint** (`0..75%`), creating potential inverse behavior if mapped directly without distinguishing ECU demand from valve feedback.
4. **Petrol Variant Incompatibility:**
   - `petrol_at_4x2` and `petrol_mt_4x2` set `hasEgr: false` and `hasDpf: false`, with higher redline (`6200 RPM`) and deeper intake vacuum (`-0.55 bar`), falling outside the diesel training manifold.

---

## 7. Preprocessing Requirements

To bridge Schema v3 telemetry into `EngineFaultPredictor` safely in Phase 2 (without retraining):

1. **Persistent Process Loading:** Load `engine_fault_model.pkl` once at startup in a resident Python worker (avoiding CLI per-frame reload of `1.26 GB`).
2. **Operating & Variant Gate:**
   - Do not classify cranking/key-off stationary noise as engine faults: bypass or mark `STANDBY` when `engineRunning === false || rpm < 250`.
   - Flag predictions on `petrol_*` variants as `OUT_OF_DOMAIN` (or disable active fault classification on non-diesel profiles).
3. **Engineering-Unit Alignment & Adapter Calibration (`ml/feature_adapter.py`):**
   - Compute `MAP_abs_bar = 1.01325 + boostBar`.
   - Map `EGR_position_desired = clamp(egrPosition * 100.0, 0.0, 75.0)` (or healthy ECU target curve when modeling EGR discrepancy).
   - Provide configurable/documented reference calibration (`mean`, `std`) to z-score normalize the available channels (`EngRPM`, `EngTq`, `CACOutTemp`, `ExTemp`, `InTemp`, `MAP`, optional `InThrPos`), and supply `flag = 1.0`.
   - Clearly track `coverageRatio` and which signals are live-measured vs. physics-estimated vs. `SimpleImputer`-imputed (`NaN`). Note carefully that physics-synthesized surrogates (e.g., speed-density `MAF` using `engineRunning`, `rpm`, `boostBar`, `intercoolerOutTemp`, and `2.198 L` displacement) vs. `NaN` median imputation have different false-positive behavior and should be toggleable (`median_impute` vs `physics_surrogate`) with explicit labeling.
4. **Temporal Debouncing:**
   - Apply an exponential moving average (`EMA`) or sliding window (e.g., 3–5 consecutive 1 Hz evaluations above `0.415`) on the backend before marking ML status `Faulty`, preventing transient step-load spikes from flickering on the dashboard.

---

## 8. Recommended Integration Architecture

Adopt a **decoupled Backend-to-Python Sidecar microservice pattern** that keeps the 60 Hz WebSocket loop non-blocking, keeps Vite frontends free of Python coupling, and preserves the monitoring-only Digital Twin guarantee:

```text
Virtual Car Simulator (Vite :3000)
  │  WebSocket (60 Hz TELEMETRY_FRAME, v3)
  ▼
Cloud Digital Twin Backend (Node.js :8085 / :8080)
  ├── Real-time path (unchanged): state-shadow -> DtcEngine -> Health/RUL -> TELEMETRY_STREAM (WS)
  └── Async ML Inference Loop (1–2 Hz per active vehicle, non-blocking HTTP keep-alive)
        │  POST http://127.0.0.1:8090/predict (v3 telemetry snapshot)
        ▼
Python ML Inference Sidecar (FastAPI + Uvicorn :8090)
  ├── Loads ml/artifacts/engine_fault_model.pkl ONCE into memory
  ├── Runs feature_adapter (unit conversion + z-scaling + missing handling)
  └── Returns { prediction, label, fault_probability, normal_probability, threshold_used, imputed_features }
        │
        ▼ (stored on shadow.mlDiagnostics, broadcast via TELEMETRY_STREAM & GET /api/v1/vehicles/:id/ml-diagnostics)
Digital Twin Observatory UI (Vite :3001 — Read-Only Display)
```

### Design Highlights
- **Cadence Decoupling:** Backend invokes the sidecar at `1 Hz` (max `2 Hz`) or on significant fault-state transitions instead of every `16 ms` (`60 Hz`), capping Python CPU usage while staying responsive in the Digital Twin.
- **Fault Tolerance / Graceful Degradation:** If the Python sidecar (`:8090`) is offline or still booting (`1.26 GB` unpickle takes several seconds), Node.js sets `shadow.mlDiagnostics = { status: 'UNAVAILABLE', ... }` and deterministic OBD-II DTCs + Health/RUL continue operating normally with zero impact on telemetry streaming.
- **Advisory Separation:** ML predictions augment diagnostics cleanly as an **Advisory ML Engine Fault Classifier** card/badge in Observatory Views (`7. Diagnostics & FF` and `8. Health & RUL`) rather than overwriting deterministic SAE J2012 OBD-II DTC rules.

---

## 9. Required Code Changes (Planned for Phase 2+)

*No files below have been created or edited during Phase 1:*

1. **New Python Sidecar (`ml/`):**
   - `ml/requirements.txt`: Pin/document `fastapi`, `uvicorn`, `joblib`, `scikit-learn`, `pandas`, `numpy`, `pydantic`.
   - `ml/feature_adapter.py`: Schema v3 -> 19-feature adapter (unit alignment, variant/running guard, explicit z-score scaling config, coverage & imputation metadata).
   - `ml/inference_service.py`: FastAPI service on `127.0.0.1:8090` exposing `GET /health` and `POST /predict` (reusing `EngineFaultPredictor` / loaded `Pipeline`, single load at startup).
2. **Backend Integration (`Digital Twin/server/` & `shared/`):**
   - `shared/branding.config.json`: Add optional `mlServiceUrl` / `mlPort: 8090` configuration entry under `network`.
   - `Digital Twin/server/ml-client.js`: Non-blocking async HTTP client with timeout (`~500 ms`), circuit breaker / retry backoff, and rolling probability smoothing (`EMA`).
   - `Digital Twin/server/state-shadow.js`: Initialize `shadow.mlDiagnostics` schema field.
   - `Digital Twin/server/fleet.js` & `ws-gateway.js`: Schedule 1 Hz ML inference per active vehicle and include `mlDiagnostics` in `TELEMETRY_STREAM` and `INITIAL_STATE_SHADOW`.
   - `Digital Twin/server/api.js` & `openapi.json`: Add `GET /api/v1/vehicles/:id/ml-diagnostics` and include `mlDiagnostics` summary in `/api/v1/report/:id`.
3. **Observatory Frontend (`Digital Twin/src/`):**
   - `Digital Twin/src/main.js`: Handle incoming `data.mlDiagnostics` / `data.shadow.mlDiagnostics` without altering simulation state.
   - `Digital Twin/src/observatory-views.js` & `style.css`: Render read-only ML Engine Fault Probability gauge, `Normal`/`Faulty` badge (`threshold: 0.415`), imputed-signal transparency note, and sidecar online/offline status in Views `7. Diagnostics & FF` / `8. Health & RUL`.
4. **Startup / Ops (`start_all.bat` or package scripts):**
   - Optional sidecar launch step with readiness wait/graceful fallback.

---

## 10. Potential Risks & Mitigations

| Risk | Severity | Technical Cause | Mitigation Strategy (Phase 2+) |
| :--- | :---: | :--- | :--- |
| **Z-Score Calibration Drift** | **High** | Raw training `mean`/`std` are missing from `ml/engine_fault_model_output.zip`; 17 features require z-scores (`engine_fault_model.pkl` has no `StandardScaler`). | Obtain exact scaler `mean`/`std` from training pipeline if available; otherwise calibrate z-score normalization transparently against vehicle physical operating envelopes (`idle..redline`, `0..maxTorque`, etc.) and surface a `CALIBRATION_UNVERIFIED` notice in UI/API. |
| **False-Positive Bias Under Partial Telemetry** | **High** | `optimal_threshold = 0.415` is tuned for `recall_faulty = 0.9892` (`precision = 0.7724`), and ~63% of RF importance comes from missing signals (`MAF`, `NOxconcEx`, `LPTOutTemp`, `O2concEx`, `TempCoEGR`, `TempEGR`, `PrsEGR`, `ExPrs`). | Expose `imputedCount`, `faultProbability`, and `EMA`-smoothed status; evaluate both `median_impute` and physics-surrogate mapping against healthy idle/cruise/WOT runs and `egr_stuck_*` / `underboost` fault runs during Phase 2 validation. |
| **High Memory & Startup Latency** | **Medium** | `engine_fault_model.pkl` is `1.26 GB` (`150` unpruned `max_depth=None` trees), requiring several seconds and ~1.5–2+ GB RAM to unpickle. | Load model once at sidecar boot; add `/health` readiness endpoint (`model_loaded: true/false`); never block Node backend startup on Python boot. |
| **`scikit-learn` Pickle Version Mismatch** | **Medium** | Model pickled with `scikit-learn 1.6.1` (Python 3.13); host uses `scikit-learn 1.7.2` on Python `3.10.0`, producing `InconsistentVersionWarning`. | Verify inference stability and identical outputs on startup; if any tree attribute errors arise, create an isolated Python venv pinned to `scikit-learn==1.6.1`. |
| **Out-of-Distribution Faults & Petrol Variants** | **Medium** | Model trained only on diesel EGR/MAF/MAP faults (`EGVClog_*`, `MAFLowDrift_*`, `MAPLowDrift_*`), not electrical, brake, fuel-rail, or petrol TGDi engines. | Gate active fault classification on `engineRunning` + diesel variants (`hasEgr: true`), displaying `N/A (Petrol)` or `STANDBY (Engine Off)` otherwise. |
