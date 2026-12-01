"""
Plug-and-Play Inference Module for Standardized Engine Fault Diagnosis.

Python Usage (FastAPI / Flask / Scripts):
    from predict_engine_fault import EngineFaultPredictor
    predictor = EngineFaultPredictor()
    result = predictor.predict_one({"InPrs": 1.25, ...})

CLI Usage (Node.js / Backend Subprocess):
    python predict_engine_fault.py '{"InPrs": 1.25, ...}'
"""

import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Union

import joblib
import numpy as np
import pandas as pd

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_MODEL_PATH = BASE_DIR / "engine_fault_model.pkl"
DEFAULT_SCHEMA_PATH = BASE_DIR / "feature_schema.json"


class EngineFaultPredictor:
    def __init__(
        self,
        model_path: Union[str, Path] = DEFAULT_MODEL_PATH,
        schema_path: Union[str, Path] = DEFAULT_SCHEMA_PATH,
        threshold: Union[float, None] = None,
    ):
        self.model = joblib.load(model_path)
        self.schema = json.loads(Path(schema_path).read_text(encoding="utf-8"))
        self.features: List[str] = self.schema["features"]
        self.label_map: Dict[str, str] = self.schema["label_map"]
        self.mode: str = self.schema["classification_mode"]
        self.threshold: float = (
            float(threshold) if threshold is not None else float(self.schema["optimal_threshold"])
        )
        self._lower_to_canonical = {f.lower(): f for f in self.features}

    def _normalize_record(self, record: Dict[str, Any]) -> Dict[str, float]:
        normalized = {feat: np.nan for feat in self.features}
        for raw_key, val in record.items():
            canonical = self._lower_to_canonical.get(str(raw_key).strip().lower())
            if canonical is not None and val is not None:
                try:
                    normalized[canonical] = float(val)
                except (TypeError, ValueError):
                    normalized[canonical] = np.nan
        return normalized

    def predict_batch(self, records: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        if not records:
            return []
        rows = [self._normalize_record(r) for r in records]
        df_input = pd.DataFrame(rows, columns=self.features)
        probs = self.model.predict_proba(df_input)

        results = []
        if self.mode == "binary":
            fault_probs = probs[:, 1]
            preds = (fault_probs >= self.threshold).astype(int)
            for prob, pred in zip(fault_probs, preds):
                prob_f = round(float(prob), 4)
                pred_i = int(pred)
                results.append({
                    "prediction": pred_i,
                    "label": self.label_map[str(pred_i)],
                    "fault_probability": prob_f,
                    "normal_probability": round(1.0 - prob_f, 4),
                    "threshold_used": self.threshold,
                })
        else:
            preds = np.argmax(probs, axis=1)
            for row_probs, pred in zip(probs, preds):
                pred_i = int(pred)
                class_probs = {
                    self.label_map[str(idx)]: round(float(p), 4)
                    for idx, p in enumerate(row_probs)
                }
                results.append({
                    "prediction": pred_i,
                    "label": self.label_map[str(pred_i)],
                    "confidence": round(float(row_probs[pred_i]), 4),
                    "class_probabilities": class_probs,
                })
        return results

    def predict_one(self, record: Dict[str, Any]) -> Dict[str, Any]:
        return self.predict_batch([record])[0]


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Provide JSON payload as first CLI argument"}))
        sys.exit(1)
    try:
        payload = json.loads(sys.argv[1])
        predictor = EngineFaultPredictor()
        if isinstance(payload, list):
            output = predictor.predict_batch(payload)
        else:
            output = predictor.predict_one(payload)
        print(json.dumps(output))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)
