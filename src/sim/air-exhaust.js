import { clamp, lookup1D } from './math-utils.js';

/**
 * Phase 3.2 Air Path, Turbocharger, Intercooler & EGR (Section 5.4 & 5.1)
 * - Boost lag ODE: dP_boost/dt = (P_target(rpm, load) - P_boost) / tau_turbo(rpm)
 * - Larger tau_turbo at low RPM (authentic turbo lag)
 * - Intercooler cooling & EGR valve lookup + stuck-open/stuck-closed faults
 */
export class AirExhaustSim {
  constructor(spec, curves) {
    this.spec = spec;
    this.curves = curves;
    this.boostBar = -0.35;
    this.boostTarget = -0.35;
    this.turboRpm = 0;
    this.intakeTemp = 28.0;
    this.intercoolerOutTemp = 32.0;
    this.egrPosition = 0.0;
    this.exhaustTemp = 28.0;
    this.filterRestriction = 0.0;
  }

  step(dt, {
    variantCfg,
    running,
    rpm,
    load,
    boostScale = 1.0,
    ambientTemp = 28.0,
    dpfActiveRegen = false,
    activeFaults = []
  }) {
    const profileKey = variantCfg.curveProfile || 'diesel_mhawk_129kw';
    const prof = this.curves[profileKey] || this.curves.diesel_mhawk_129kw;

    this.intakeTemp = ambientTemp;
    this.filterRestriction = activeFaults.includes('air_filter_clogged') ? 0.65 : 0.0;

    if (!running || rpm < 250) {
      this.boostTarget = 0.0;
      this.boostBar += (0.0 - this.boostBar) * clamp(3.0 * dt, 0, 1);
      this.turboRpm = Math.max(0, this.turboRpm - 35000 * dt);
      this.egrPosition = 0.0;
      this.exhaustTemp = Math.max(ambientTemp, this.exhaustTemp - 4.0 * dt);
      this.intercoolerOutTemp = ambientTemp;
      return this;
    }

    // 1. Target boost lookup with drive mode & fault modifiers
    const fullLoadBoost = lookup1D(prof.rpmBreakpoints, prof.targetBoostBar, rpm);
    const vacuumBase = variantCfg.fuelType === 'petrol' ? -0.55 : -0.08;
    let pTarget = vacuumBase + (fullLoadBoost - vacuumBase) * Math.pow(clamp(load, 0, 1), 0.85) * boostScale;

    if (this.filterRestriction > 0) pTarget *= (1.0 - this.filterRestriction * 0.45);
    if (activeFaults.includes('underboost')) pTarget *= 0.45;
    if (activeFaults.includes('overboost')) pTarget = Math.max(pTarget * 1.45, 2.05);
    if (activeFaults.includes('egr_stuck_open')) pTarget *= 0.78;

    this.boostTarget = pTarget;

    // 2. Turbo lag time constant: larger at low RPM, faster spool at higher RPM
    const rpmNorm = clamp((rpm - variantCfg.idleRpm) / Math.max(1, variantCfg.redlineRpm - variantCfg.idleRpm), 0, 1);
    const tauTurbo = variantCfg.fuelType === 'diesel'
      ? 0.90 - 0.68 * rpmNorm   // Diesel VGT: 0.90s at idle -> 0.22s at redline
      : 0.72 - 0.52 * rpmNorm;  // Petrol wastegate: 0.72s -> 0.20s

    const dP = (this.boostTarget - this.boostBar) / Math.max(0.15, tauTurbo);
    this.boostBar = clamp(this.boostBar + dP * dt, -0.85, 2.45);

    const targetTurboRpm = 16000 + Math.max(0, this.boostBar) * 95000 + rpmNorm * 22000;
    this.turboRpm += (targetTurboRpm - this.turboRpm) * clamp(3.5 * dt, 0, 1);

    // 3. Intercooler outlet temperature (charge air heating minus ~72% intercooler efficiency)
    const compOutTemp = ambientTemp + Math.max(0, this.boostBar) * 62.0;
    const icEff = 0.74;
    this.intercoolerOutTemp = compOutTemp - icEff * (compOutTemp - ambientTemp);

    // 4. EGR valve (Diesel only): opens at light/mid cruise, closes at WOT
    if (variantCfg.hasEgr) {
      if (activeFaults.includes('egr_stuck_open')) {
        this.egrPosition = 0.95;
      } else if (activeFaults.includes('egr_stuck_closed')) {
        this.egrPosition = 0.0;
      } else {
        this.egrPosition = load < 0.65 ? clamp(0.42 * (1 - load / 0.75) * (0.4 + 0.6 * rpmNorm), 0, 0.45) : 0.0;
      }
    } else {
      this.egrPosition = 0.0;
    }

    // 5. Exhaust temperature T_exh(rpm, load)
    const tIdle = prof.exhaustTempIdleC || 180;
    const tMax = prof.exhaustTempMaxC || 740;
    let tTargetExh = ambientTemp + tIdle + (tMax - tIdle) * (0.35 * rpmNorm + 0.65 * clamp(load, 0, 1));
    if (dpfActiveRegen) tTargetExh = Math.max(tTargetExh, 610);
    if (activeFaults.includes('egr_stuck_closed')) tTargetExh += 45;

    this.exhaustTemp += (tTargetExh - this.exhaustTemp) * clamp(1.8 * dt, 0, 1);

    return this;
  }
}
