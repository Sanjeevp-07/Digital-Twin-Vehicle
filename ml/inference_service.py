"""
Persistent FastAPI + Uvicorn ML Inference Sidecar for Scorpio-N Digital Twin.

Loads the 1.26 GB RandomForest_Tuned pipeline ONCE at startup from:
  1) <repo>/engine_fault_model_output (user primary folder)
  2) <repo>/ml/artifacts (extracted ZIP fallback)
Exposes:
  - GET  /health
  - GET  /metadata
  - POST /predict
"""

from __future__ import annotations

from contextlib import asynccontextmanager
import os
import sys
import time
import warnings
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import uvicorn

try:
    from sklearn.exceptions import InconsistentVersionWarning
    warnings.filterwarnings("ignore", category=InconsistentVersionWarning)
except Exception:
    pass

REPO_ROOT = Path(__file__).resolve().parent.parent
PRIMARY_MODEL_DIR = REPO_ROOT / "engine_fault_model_output"
FALLBACK_MODEL_DIR = REPO_ROOT / "ml" / "artifacts"
MODEL_DIR = PRIMARY_MODEL_DIR if (PRIMARY_MODEL_DIR / "engine_fault_model.pkl").exists() else FALLBACK_MODEL_DIR

if str(MODEL_DIR) not in sys.path:
    sys.path.insert(0, str(MODEL_DIR))
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from predict_engine_fault import EngineFaultPredictor  # noqa: E402
from feature_adapter import adapt_telemetry_to_features  # noqa: E402


class PredictRequest(BaseModel):
    telemetry: Dict[str, Any] = Field(default_factory=dict)
    mode: str = Field(default="physics_augmented")
    threshold: Optional[float] = Field(default=None)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_model_once()
    yield


app = FastAPI(
    title="Scorpio-N ML Engine Fault Predictor Sidecar",
    version="1.0.0",
    description="Persistent inference server wrapping RandomForest_Tuned for Digital Twin.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class _SidecarState:
    predictor: Optional[EngineFaultPredictor] = None
    load_time_s: float = 0.0
    load_error: Optional[str] = None
    total_predictions: int = 0


STATE = _SidecarState()


def load_model_once() -> None:
    t0 = time.perf_counter()
    try:
        model_path = MODEL_DIR / "engine_fault_model.pkl"
        schema_path = MODEL_DIR / "feature_schema.json"
        STATE.predictor = EngineFaultPredictor(model_path=model_path, schema_path=schema_path)
        STATE.load_time_s = round(time.perf_counter() - t0, 2)
        STATE.load_error = None
        print(
            f"[ML SIDECAR] Loaded {STATE.predictor.schema.get('model_name')} "
            f"from {MODEL_DIR} in {STATE.load_time_s}s "
            f"(threshold={STATE.predictor.threshold})"
        )
    except Exception as exc:
        STATE.load_error = str(exc)
        print(f"[ML SIDECAR] ERROR loading model from {MODEL_DIR}: {exc}")


@app.get("/health")
def health() -> Dict[str, Any]:
    ready = STATE.predictor is not None and STATE.load_error is None
    return {
        "status": "READY" if ready else "ERROR",
        "model_loaded": ready,
        "model_dir": str(MODEL_DIR),
        "load_time_s": STATE.load_time_s,
        "total_predictions": STATE.total_predictions,
        "error": STATE.load_error,
    }


@app.get("/metadata")
def metadata() -> Dict[str, Any]:
    if STATE.predictor is None:
        raise HTTPException(status_code=503, detail=STATE.load_error or "Model still loading")
    schema = STATE.predictor.schema
    rf = STATE.predictor.model.named_steps.get("model")
    importances = {}
    if rf is not None and hasattr(rf, "feature_importances_"):
        importances = {
            name: round(float(val), 4)
            for name, val in zip(STATE.predictor.features, rf.feature_importances_)
        }
    return {
        "model_name": schema.get("model_name"),
        "classification_mode": schema.get("classification_mode"),
        "optimal_threshold": schema.get("optimal_threshold"),
        "trained_at_utc": schema.get("trained_at_utc"),
        "sklearn_version": schema.get("sklearn_version"),
        "features": schema.get("features"),
        "feature_importances": importances,
        "fault_types_seen": schema.get("fault_types_seen"),
        "drive_cycles_seen": schema.get("drive_cycles_seen"),
        "test_metrics": schema.get("test_metrics"),
        "model_dir": str(MODEL_DIR),
    }


@app.post("/predict")
def predict(req: PredictRequest) -> Dict[str, Any]:
    if STATE.predictor is None:
        raise HTTPException(status_code=503, detail=STATE.load_error or "Model not loaded")

    t0 = time.perf_counter()
    mode = req.mode if req.mode in ("physics_augmented", "direct_only") else "physics_augmented"
    adapted = adapt_telemetry_to_features(req.telemetry, mode=mode)

    threshold = (
        float(req.threshold)
        if req.threshold is not None and 0.05 <= float(req.threshold) <= 0.95
        else float(STATE.predictor.threshold)
    )

    if adapted["operating_gate"] == "STANDBY_ENGINE_OFF":
        return {
            "status": "STANDBY",
            "prediction": 0,
            "label": "Normal",
            "fault_probability": 0.0,
            "normal_probability": 1.0,
            "threshold_used": threshold,
            "inference_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            **adapted,
        }

    raw_pred = STATE.predictor.predict_one(adapted["feature_vector"])
    fault_prob = float(raw_pred["fault_probability"])
    pred_bin = 1 if fault_prob >= threshold else 0
    label = STATE.predictor.label_map.get(str(pred_bin), "Faulty" if pred_bin == 1 else "Normal")

    STATE.total_predictions += 1
    inference_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return {
        "status": "OK",
        "prediction": pred_bin,
        "label": label,
        "fault_probability": round(fault_prob, 4),
        "normal_probability": round(1.0 - fault_prob, 4),
        "threshold_used": threshold,
        "inference_ms": inference_ms,
        **adapted,
    }


if __name__ == "__main__":
    host = os.environ.get("ML_HOST", "127.0.0.1")
    port = int(os.environ.get("ML_PORT", "8090"))
    uvicorn.run(app, host=host, port=port, log_level="warning")
