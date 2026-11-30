import { clamp } from './math-utils.js';

/**
 * Phase 3.2 Fuel System (Section 5.3)
 * - Low-pressure tank, lift pump, fuel filter restriction
 * - High-pressure common-rail / GDI rail dynamics ODE:
 *   dP_rail/dt = beta * [V_pump * u_pump - V_injectors(rpm, load) - k_leak * P_rail]
 * - Closed-loop controller tracking railTargetBar(rpm, load)
 * - Return line flow, fuel temp, and injectable faults
 */
export class FuelSystemSim {
  constructor(spec, curves) {
    this.spec = spec;
    this.curves = curves;
    this.fuelLevel = 1.0;
    this.liftPumpActive = true;
    this.filterRestriction = 0.0;
    this.railPressureBar = 0.0;
    this.railTargetBar = 0.0;
    this.reportedRailBar = 0.0;
    this.returnFlowLph = 0.0;
    this.fuelTemp = 28.0;
    this.integralErr = 0.0;
  }

  getProfile(variantCfg) {
    const key = variantCfg.curveProfile || 'diesel_mhawk_129kw';
    return this.curves[key] || this.curves.diesel_mhawk_129kw;
  }

  step(dt, {
    variantCfg,
    running,
    starterActive,
    rpm,
    load,
    fuelFlowLph,
    liftPumpEnabled = true,
    ambientTemp = 28.0,
    activeFaults = []
  }) {
    const tankCap = this.spec.fuelSystem.tankCapacityL.value;
    const prof = this.getProfile(variantCfg);

    // Drain fuel from tank
    if (running && fuelFlowLph > 0) {
      const usedL = (fuelFlowLph / 3600.0) * dt;
      this.fuelLevel = clamp(this.fuelLevel - usedL / tankCap, 0, 1);
    }

    // Low-pressure circuit
    this.liftPumpActive = liftPumpEnabled && this.fuelLevel > 0.001 && !activeFaults.includes('fuel_pump_fail');
    this.filterRestriction = activeFaults.includes('clogged_filter') ? 0.72 : 0.0;

    // Target rail pressure from rpm & load (CRDi Diesel: 320..1800 bar; TGDi Petrol: 65..220 bar)
    const idleTarget = prof.railTargetBarIdle || 300;
    const maxTarget = prof.railTargetBarMax || 1800;
    if (running || starterActive) {
      const rpmNorm = clamp(rpm / Math.max(1, variantCfg.redlineRpm), 0, 1);
      this.railTargetBar = idleTarget + (maxTarget - idleTarget) * (0.45 * clamp(load, 0, 1) + 0.55 * rpmNorm);
    } else {
      this.railTargetBar = 0;
    }

    // Closed-loop rail pressure controller + High-pressure rail ODE
    const beta = variantCfg.fuelType === 'diesel' ? 24.0 : 14.0; // Bulk stiffness scaling
    const maxPumpFlow = Math.max(95.0, maxTarget * 0.16);
    let pumpEfficiency = this.liftPumpActive ? (1.0 - this.filterRestriction * 0.65) : 0.05;
    if (activeFaults.includes('weak_pump')) pumpEfficiency *= 0.42;
    if (activeFaults.includes('air_in_fuel')) pumpEfficiency *= 0.55;

    let uPump = 0;
    if (this.railTargetBar > 0 && this.liftPumpActive) {
      const errNorm = (this.railTargetBar - this.railPressureBar) / Math.max(1, maxTarget);
      this.integralErr = clamp(this.integralErr + errNorm * dt, -2.0, 2.0);
      uPump = clamp(0.24 + (errNorm * 2.2) + (this.integralErr * 1.4), 0, 1.35);
    } else {
      this.integralErr = 0;
    }

    const vPump = maxPumpFlow * pumpEfficiency * uPump;
    const vInjectors = running ? (fuelFlowLph * 1.15 + (activeFaults.includes('injector_leak') ? 18.0 : 0.0)) : 0.0;
    const kLeak = activeFaults.includes('rail_leak') ? 0.14 : 0.045;

    const dP = beta * (vPump - vInjectors - kLeak * this.railPressureBar);
    this.railPressureBar = clamp(this.railPressureBar + dP * dt, 0, maxTarget * 1.35);

    // Sensor drift fault affects reported rail pressure
    this.reportedRailBar = activeFaults.includes('rail_sensor_drift')
      ? this.railPressureBar * 0.78 + 45
      : this.railPressureBar;

    // Return line flow & fuel temp
    this.returnFlowLph = running ? Math.max(0, (vPump - vInjectors) * 0.25) : 0;
    const targetTemp = running ? ambientTemp + 18.0 + (this.railPressureBar / maxTarget) * 16.0 : ambientTemp;
    this.fuelTemp += (targetTemp - this.fuelTemp) * clamp(0.5 * dt, 0, 1);

    return this;
  }
}
