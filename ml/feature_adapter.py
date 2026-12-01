"""
Telemetry Schema v3 -> Engine Fault ML Feature Adapter.

Bridges raw Scorpio-N simulator telemetry (physical engineering units) into the
19-feature standardized input space expected by engine_fault_model.pkl.
Supports two transparent mapping modes:
  - 'physics_augmented': maps 8 direct v3 signals + derives physically consistent
    turbo/MAF/EGR/O2/NOx/exhaust proxies from AirExhaustSim & FuelSystemSim equations.
  - 'direct_only': maps only directly emitted telemetry channels and leaves missing
    sensors as NaN so the pipeline's SimpleImputer(strategy='median') fills them.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Tuple


# Reference normalization constants (mu, sigma) aligned to diesel WLTC/RDE physical
# operating ranges and feature_schema.json standardized distributions.
Z_CALIBRATION: Dict[str, Tuple[float, float]] = {
    "EngRPM": (1950.0, 920.0),
    "EngTq": (150.0, 115.0),
    "MAP": (1.50, 0.72),
    "CACOutTemp": (62.0, 20.0),
    "InTemp": (42.0, 10.5),
    "ExTemp": (510.0, 150.0),
    "InThrPos": (82.0, 22.0),
    "MAF": (235.0, 125.0),
    "HPCOutTemp": (185.0, 62.0),
    "HPCInPrs": (1.035, 0.025),
    "ExPrs": (1.92, 0.72),
    "PrsEGR": (1.92, 0.72),
    "O2concEx": (12.5, 4.5),
    "TempEGR": (360.0, 120.0),
    "TempCoEGR": (195.0, 65.0),
    "LPTOutTemp": (600.0, 145.0),
    "NOxconcEx": (280.0, 180.0),
}


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def z_norm(raw_val: float, key: str, clip_lo: float = -4.5, clip_hi: float = 6.0) -> float:
    mu, sigma = Z_CALIBRATION[key]
    return round(clamp((raw_val - mu) / sigma, clip_lo, clip_hi), 4)


def _num(d: Dict[str, Any], key: str, default: float) -> float:
    v = d.get(key, default)
    if v is None:
        return default
    try:
        f = float(v)
        return default if math.isnan(f) or math.isinf(f) else f
    except (TypeError, ValueError):
        return default


def adapt_telemetry_to_features(
    telemetry: Dict[str, Any],
    mode: str = "physics_augmented",
) -> Dict[str, Any]:
    """
    Convert a Schema v3 telemetry dict into:
      - feature_vector: dict ready for EngineFaultPredictor.predict_one()
      - metadata: coverage, operating gate, direct vs derived vs imputed channels
    """
    variant = str(telemetry.get("engineVariant", "diesel_at_4x4"))
    is_diesel = not variant.startswith("petrol")
    engine_running = bool(telemetry.get("engineRunning", False))
    rpm = _num(telemetry, "rpm", 0.0)
    load = clamp(_num(telemetry, "load", _num(telemetry, "pedalAccel", 0.0)), 0.0, 1.0)
    torque_nm = _num(telemetry, "torqueNm", _num(telemetry, "torque", 0.0))
    boost_bar = _num(telemetry, "boostBar", _num(telemetry, "boostPressure", -0.1))
    boost_target = _num(telemetry, "boostTarget", boost_bar)
    intake_temp = _num(telemetry, "intakeTemp", _num(telemetry, "ambientTemp", 28.0))
    cac_out_temp = _num(telemetry, "intercoolerOutTemp", intake_temp + 4.0)
    exhaust_temp = _num(telemetry, "exhaustTemp", intake_temp)
    coolant_temp = _num(telemetry, "coolantTemp", 88.0)
    egr_pos = clamp(_num(telemetry, "egrPosition", 0.0), 0.0, 1.0)
    fuel_flow_lph = _num(telemetry, "fuelFlowLph", _num(telemetry, "fuelFlowRate", 0.0))
    dpf_delta_p = _num(telemetry, "dpfDeltaP", 4.0)
    filter_restriction = clamp(_num(telemetry, "filterRestriction", 0.0), 0.0, 1.0)
    displacement_l = _num(telemetry, "displacement", 2.198)

    map_abs_bar = max(0.25, 1.01325 + boost_bar)
    egr_pct_desired = round(clamp(egr_pos * 100.0, 0.0, 75.0), 2)
    in_thr_pct = clamp(100.0 - egr_pos * 42.0 - (1.0 - load) * 12.0, 20.0, 100.0)

    record: Dict[str, Any] = {
        "EngRPM": z_norm(rpm, "EngRPM"),
        "EngTq": z_norm(torque_nm, "EngTq"),
        "MAP": z_norm(map_abs_bar, "MAP"),
        "CACOutTemp": z_norm(cac_out_temp, "CACOutTemp"),
        "InTemp": z_norm(intake_temp, "InTemp"),
        "ExTemp": z_norm(exhaust_temp, "ExTemp"),
        "InThrPos": z_norm(in_thr_pct, "InThrPos", -2.59, 0.9657),
        "EGR_position_desired": egr_pct_desired,
        "flag": 1.0,
    }

    direct_channels: List[str] = [
        "EngRPM",
        "EngTq",
        "MAP",
        "CACOutTemp",
        "InTemp",
        "ExTemp",
        "InThrPos",
        "EGR_position_desired",
        "flag",
    ]
    derived_channels: List[str] = []
    imputed_channels: List[str] = []

    if mode == "physics_augmented":
        # 1. Compressor outlet temp (mirrors AirExhaustSim formula in src/sim/air-exhaust.js)
        comp_out_temp = intake_temp + max(0.0, boost_bar) * 62.0
        record["HPCOutTemp"] = z_norm(comp_out_temp, "HPCOutTemp")
        derived_channels.append("HPCOutTemp")

        # 2. Pre-compressor intake pressure (drops when air filter is clogged)
        hpc_in_bar = 1.01325 * (1.0 - 0.14 * filter_restriction - 0.015 * clamp(rpm / 4500.0, 0.0, 1.0))
        record["HPCInPrs"] = z_norm(hpc_in_bar, "HPCInPrs")
        derived_channels.append("HPCInPrs")

        # 3. Volumetric speed-density fresh MAF (kg/h)
        t_man_k = max(250.0, 273.15 + cac_out_temp)
        rho_man = (map_abs_bar * 1e5) / (287.05 * t_man_k)
        vol_eff = 0.88 * (1.0 - 0.32 * egr_pos) * (1.0 - 0.35 * filter_restriction)
        maf_kg_s = rho_man * (displacement_l / 1000.0) * (max(rpm, 0.0) / 120.0) * vol_eff
        maf_kg_h = maf_kg_s * 3600.0
        # Significant boost tracking error indicates air-path / MAF / turbo leak drift
        boost_error = max(0.0, boost_target - boost_bar)
        if engine_running and boost_error > 0.25:
            maf_kg_h *= max(0.35, 1.0 - 0.85 * clamp(boost_error, 0.0, 1.0))
        record["MAF"] = z_norm(maf_kg_h, "MAF")
        derived_channels.append("MAF")

        # 4. Exhaust manifold & upstream EGR pressure (bar abs)
        ex_prs_bar = 1.01325 + max(0.0, boost_bar) * 0.42 + (dpf_delta_p / 100.0) + load * 0.15
        record["ExPrs"] = z_norm(ex_prs_bar, "ExPrs")
        record["PrsEGR"] = record["ExPrs"]
        derived_channels.extend(["ExPrs", "PrsEGR"])

        # 5. Lean diesel exhaust O2 concentration (%)
        fuel_kg_h = max(0.15, fuel_flow_lph * 0.835)
        afr = maf_kg_h / fuel_kg_h if engine_running else 60.0
        o2_pct = clamp(20.9 * (1.0 - 14.5 / max(15.0, afr)) - egr_pos * 5.0, 2.0, 20.9)
        record["O2concEx"] = z_norm(o2_pct, "O2concEx")
        derived_channels.append("O2concEx")

        # 6. Exhaust post-turbine temperature (LPTOutTemp) & EGR cooler thermal circuit
        lpt_out_temp = max(intake_temp, exhaust_temp - 55.0 - max(0.0, boost_bar) * 28.0)
        temp_egr = max(coolant_temp, exhaust_temp * 0.82)
        # Normal EGR cooler chills exhaust close to coolantTemp; stuck-open EGR (>0.65) saturates cooler
        cooler_sat = clamp((egr_pos - 0.50) / 0.45, 0.0, 1.0)
        temp_co_egr = coolant_temp + 12.0 + egr_pos * 22.0 + cooler_sat * (temp_egr - coolant_temp - 30.0)
        # Thermal NOx rises sharply when EGR closes under load/cruise or exhaust overheats
        egr_closed_penalty = (1.65 if (engine_running and load >= 0.20 and egr_pos < 0.02) else 1.0)
        nox_ppm = max(
            25.0,
            (110.0 + load * 240.0) * max(0.30, 1.10 - egr_pos * 0.80) * egr_closed_penalty
            + max(0.0, exhaust_temp - 430.0) * 1.15,
        )

        record["LPTOutTemp"] = z_norm(lpt_out_temp, "LPTOutTemp")
        record["TempEGR"] = z_norm(temp_egr, "TempEGR")
        record["TempCoEGR"] = z_norm(temp_co_egr, "TempCoEGR")
        record["NOxconcEx"] = z_norm(nox_ppm, "NOxconcEx")
        derived_channels.extend(["LPTOutTemp", "TempEGR", "TempCoEGR", "NOxconcEx"])
    else:
        for missing_feat in (
            "TempEGR",
            "HPCInPrs",
            "ExPrs",
            "MAF",
            "O2concEx",
            "TempCoEGR",
            "NOxconcEx",
            "PrsEGR",
            "HPCOutTemp",
            "LPTOutTemp",
        ):
            record[missing_feat] = None
            imputed_channels.append(missing_feat)

    operating_gate = "ACTIVE"
    if not engine_running or rpm < 250.0:
        operating_gate = "STANDBY_ENGINE_OFF"
    elif not is_diesel:
        operating_gate = "PETROL_OUT_OF_DOMAIN"

    boost_deviation = round(boost_target - boost_bar, 3)

    return {
        "operating_gate": operating_gate,
        "engine_running": engine_running,
        "variant": variant,
        "is_diesel": is_diesel,
        "mapping_mode": mode,
        "direct_channels": direct_channels,
        "derived_channels": derived_channels,
        "imputed_channels": imputed_channels,
        "raw_snapshot": {
            "rpm": round(rpm, 1),
            "torqueNm": round(torque_nm, 1),
            "mapAbsBar": round(map_abs_bar, 3),
            "boostBar": round(boost_bar, 3),
            "boostDeviationBar": boost_deviation,
            "cacOutTempC": round(cac_out_temp, 1),
            "exhaustTempC": round(exhaust_temp, 1),
            "egrDesiredPct": egr_pct_desired,
            "fuelFlowLph": round(fuel_flow_lph, 2),
        },
        "feature_vector": record,
    }
