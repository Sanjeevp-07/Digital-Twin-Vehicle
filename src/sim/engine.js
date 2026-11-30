import { clamp, lookup1D, lookup2D } from './math-utils.js';

/**
 * Phase 3.2 Engine Simulation (Section 5.1)
 * - 2D torque map T_eng(rpm, load) per variant calibration profile
 * - Idle governor + rev limiter fuel cut
 * - Engine friction + accessory load subtraction (alternator, A/C, pumps)
 * - BSFC lookup -> fuel mass flow & per-cylinder injected mg/cycle
 */
export class EngineSim {
  constructor(spec, curves) {
    this.spec = spec;
    this.curves = curves;
    this.revLimiterActive = false;
    this.idleState = true;
    this.indicatedTorqueNm = 0;
    this.netTorqueNm = 0;
    this.powerKw = 0;
    this.bsfcGPerKwh = 240;
    this.fuelMassFlowKgS = 0;
    this.fuelFlowLph = 0;
    this.mgPerCycle = 0;
  }

  getProfile(variantCfg) {
    const key = variantCfg.curveProfile || 'diesel_mhawk_129kw';
    return this.curves[key] || this.curves.diesel_mhawk_129kw;
  }

  crankSliderDisplacement(thetaRad, crankRadius, rodRatioLambda) {
    const sinT = Math.sin(thetaRad);
    return crankRadius * ((1 - Math.cos(thetaRad)) + (1 / rodRatioLambda) * (1 - Math.sqrt(Math.max(0.001, 1 - rodRatioLambda * rodRatioLambda * sinT * sinT))));
  }

  lookupIndicatedTorque(variantCfg, rpm, load) {
    const prof = this.getProfile(variantCfg);
    const clampedLoad = clamp(load, 0, 1);
    const base = lookup2D(prof.rpmBreakpoints, prof.loadBreakpoints, prof.torqueTableNm, rpm, clampedLoad);
    // Scale slightly if variant tune maxTorqueNm differs from profile peak
    const profPeak = prof.torqueTableNm[2]?.[4] || variantCfg.maxTorqueNm;
    const scale = variantCfg.maxTorqueNm / Math.max(1, profPeak);
    return base * scale;
  }

  lookupBsfc(variantCfg, rpm, load) {
    const prof = this.getProfile(variantCfg);
    const base = lookup1D(prof.rpmBreakpoints, prof.bsfcGPerKwh, rpm);
    // Part-load efficiency penalty below 0.35 load
    const partLoadPenalty = load < 0.35 ? 1.0 + (0.35 - load) * 0.45 : 1.0;
    return base * partLoadPenalty;
  }

  step({
    variantCfg,
    running,
    rpm,
    driverLoad,
    driveModeScale = 1.0,
    boostBar = 0,
    derateFactor = 1.0,
    acClutchOn = false,
    alternatorPowerW = 400,
    activeFaults = []
  }) {
    if (!running || rpm < 200) {
      this.revLimiterActive = false;
      this.idleState = false;
      this.indicatedTorqueNm = 0;
      this.netTorqueNm = 0;
      this.powerKw = 0;
      this.fuelMassFlowKgS = 0;
      this.fuelFlowLph = 0;
      this.mgPerCycle = 0;
      return this;
    }

    // Idle Governor
    const idleErr = variantCfg.idleRpm - rpm;
    const idleGovernorLoad = idleErr > 0 ? clamp(idleErr / 350, 0, 0.32) : 0.08;
    let effectiveLoad = Math.max(driverLoad, idleGovernorLoad);
    this.idleState = driverLoad < 0.05 && rpm <= variantCfg.idleRpm + 100;

    // Rev Limiter Fuel Cut
    if (rpm >= variantCfg.redlineRpm - 50) {
      this.revLimiterActive = true;
      effectiveLoad = 0;
    } else if (rpm < variantCfg.redlineRpm - 180) {
      this.revLimiterActive = false;
    }
    if (this.revLimiterActive) effectiveLoad = 0;

    // 2D Torque Map + Boost / Derate modifiers
    let tInd = this.lookupIndicatedTorque(variantCfg, rpm, effectiveLoad) * driveModeScale * derateFactor;

    // Underboost / clogged air filter penalty if boost falls well short
    if (effectiveLoad > 0.65 && boostBar < 0.25) {
      tInd *= 0.80;
    }

    // Misfire cylinder drop
    const misfireCount = ['misfire_cyl1', 'misfire_cyl2', 'misfire_cyl3', 'misfire_cyl4'].filter(f => activeFaults.includes(f)).length;
    if (misfireCount > 0) {
      tInd *= Math.max(0.25, 1.0 - misfireCount * 0.24);
    }

    // Engine friction + Accessory loads (oil/water pump, alternator, A/C)
    const omega = (rpm * 2 * Math.PI) / 60.0;
    const frictionNm = 10.0 + (rpm / variantCfg.redlineRpm) * 16.0;
    const altTorqueNm = omega > 10 ? (alternatorPowerW / 0.72) / omega : 0;
    const acTorqueNm = acClutchOn ? 8.5 : 0;
    const pumpTorqueNm = 3.2 + (rpm / variantCfg.redlineRpm) * 4.5;

    this.indicatedTorqueNm = Math.max(0, tInd);
    this.netTorqueNm = Math.max(0, tInd - frictionNm - altTorqueNm - acTorqueNm - pumpTorqueNm);
    this.powerKw = (this.netTorqueNm * rpm) / 9549.3;

    // BSFC Fuel Rate: m_dot_fuel = BSFC(rpm, T) * P_indicated_kW / 3.6e6 (kg/s)
    this.bsfcGPerKwh = this.lookupBsfc(variantCfg, rpm, effectiveLoad);
    const pFuelBaseKw = Math.max(2.2, (this.indicatedTorqueNm * rpm) / 9549.3);
    if (this.revLimiterActive) {
      this.fuelMassFlowKgS = 0;
      this.fuelFlowLph = 0;
      this.mgPerCycle = 0;
    } else {
      this.fuelMassFlowKgS = (this.bsfcGPerKwh * pFuelBaseKw) / 3.6e6;
      const densityKgPerL = variantCfg.fuelType === 'diesel' ? 0.835 : 0.745;
      this.fuelFlowLph = (this.fuelMassFlowKgS * 3600.0) / densityKgPerL;

      // Injected mg per cylinder per 4-stroke cycle (2 revolutions)
      const cyclesPerSecPerCyl = (rpm / 60.0) / 2.0;
      const totalCyclesPerSec = cyclesPerSecPerCyl * variantCfg.cylinders;
      this.mgPerCycle = totalCyclesPerSec > 0 ? (this.fuelMassFlowKgS * 1e6) / totalCyclesPerSec : 0;
    }

    return this;
  }
}
