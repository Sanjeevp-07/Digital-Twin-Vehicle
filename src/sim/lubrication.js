import { clamp } from './math-utils.js';

/**
 * Phase 3.5 Engine Lubrication & Oil Circuit (Section 5.5)
 * - Oil sump temperature T_oil
 * - Pressure P_oil(rpm, T_oil) with cold viscosity bonus & hot thinning
 * - Supports degraded viscosity and low oil pressure faults
 */
export class LubricationSim {
  constructor(spec) {
    this.spec = spec;
    this.oilTemp = 28.0;
    this.oilPressureBar = 0.0;
  }

  step(dt, {
    variantCfg,
    running,
    rpm,
    load,
    coolantTemp = 28.0,
    ambientTemp = 28.0,
    activeFaults = []
  }) {
    if (running) {
      const rpmNorm = clamp(rpm / Math.max(1000, variantCfg.redlineRpm), 0, 1);
      const targetOilTemp = Math.max(coolantTemp + 6.0, ambientTemp + 45.0 + 38.0 * (0.5 * rpmNorm + 0.5 * clamp(load, 0, 1)));
      this.oilTemp += (targetOilTemp - this.oilTemp) * clamp(0.08 * dt, 0, 1);

      // Viscosity factor: cold oil produces higher gallery pressure; hot/degraded oil drops pressure
      const tempViscosityFactor = clamp(1.22 - ((this.oilTemp - 40.0) / 140.0), 0.72, 1.35);
      let faultFactor = 1.0;
      if (activeFaults.includes('oil_viscosity_degraded')) faultFactor *= 0.52;
      if (activeFaults.includes('oil_pump_wear')) faultFactor *= 0.32;

      const targetPress = (1.35 + rpmNorm * 4.25) * tempViscosityFactor * faultFactor;
      this.oilPressureBar += (targetPress - this.oilPressureBar) * clamp(5.0 * dt, 0, 1);
    } else {
      this.oilTemp = Math.max(ambientTemp, this.oilTemp - 0.35 * dt);
      this.oilPressureBar = Math.max(0.0, this.oilPressureBar - 6.0 * dt);
    }

    return {
      oilTemp: Number(this.oilTemp.toFixed(1)),
      oilPressureBar: Number(this.oilPressureBar.toFixed(2))
    };
  }
}
