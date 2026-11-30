import { clamp } from './math-utils.js';

/**
 * Phase 3.5 Thermal System (Section 5.5)
 * Coolant ODE: dTc/dt = [Q_comb(rpm, load) - (h_passive + h_fan * u_fan + h_ram * v) * (Tc - Tamb)] / C_thermal
 * - Thermostat opening between ~82°C and ~95°C
 * - 2-speed fan (off/low/high) gated by electrical relay/fuse availability
 * - A/C compressor condenser heat & brake rotor thermal dissipation
 */
export class ThermalSim {
  constructor(spec) {
    this.spec = spec;
    const tCfg = spec.thermal || {};
    this.cThermal = tCfg.coolantThermalCapJPerC?.value ?? 18500;
    this.tOpenStart = tCfg.thermostatOpenStartC?.value ?? 82.0;
    this.tOpenFull = tCfg.thermostatFullOpenC?.value ?? 95.0;
    this.fanLowC = tCfg.fanLowTriggerC?.value ?? 88.0;
    this.fanHighC = tCfg.fanHighTriggerC?.value ?? 98.0;
    this.hPassive = tCfg.passiveCoolingWPerC?.value ?? 18.0;
    this.hFanLow = tCfg.fanLowCoolingWPerC?.value ?? 85.0;
    this.hFanHigh = tCfg.fanHighCoolingWPerC?.value ?? 148.0;
    this.hRam = tCfg.ramAirCoolingWPerCPerMs?.value ?? 3.2;

    this.coolantTemp = 28.0;
    this.thermostatOpen = 0.0;
    this.fanCommandState = 'off';
    this.fanActualState = 'off';
    this.brakeTempFront = 28.0;
    this.brakeTempRear = 28.0;
  }

  step(dt, {
    variantCfg,
    running,
    rpm,
    load,
    speedMs = 0,
    brakePedal = 0,
    ambientTemp = 28.0,
    coolingFanEnabled = true,
    fanLowPowered = true,
    fanHighPowered = true,
    acClutchOn = false,
    gradePct = 0,
    activeFaults = []
  }) {
    // 1. Thermostat valve opening (82°C -> 95°C)
    if (activeFaults.includes('thermostat_stuck_open')) {
      this.thermostatOpen = 1.0;
    } else {
      this.thermostatOpen = clamp((this.coolantTemp - this.tOpenStart) / Math.max(1, this.tOpenFull - this.tOpenStart), 0, 1);
    }

    // 2. Fan command & electrical relay/fuse gating
    if (!coolingFanEnabled || !running) {
      this.fanCommandState = 'off';
    } else if (this.coolantTemp >= this.fanHighC) {
      this.fanCommandState = 'high';
    } else if (this.coolantTemp >= this.fanLowC) {
      this.fanCommandState = 'low';
    } else {
      this.fanCommandState = 'off';
    }

    // Electrical gating: if cooling fan relay/fuse is open/blown, actual fan stays off!
    if (this.fanCommandState === 'high' && fanHighPowered) this.fanActualState = 'high';
    else if ((this.fanCommandState === 'low' || this.fanCommandState === 'high') && fanLowPowered) this.fanActualState = 'low';
    else this.fanActualState = 'off';

    // 3. Coolant Heat Balance ODE (Watts -> J/s)
    const rpmNorm = running ? clamp(rpm / Math.max(1000, variantCfg.redlineRpm), 0, 1.1) : 0;
    const gradeLoadBoost = gradePct > 5 ? 1.0 + (gradePct / 40.0) : 1.0;
    const qCombW = running
      ? (1200 + 8200 * (0.35 * rpmNorm + 0.65 * clamp(load, 0, 1)) * gradeLoadBoost) + (acClutchOn ? 650 : 0)
      : 0;

    // Coolant pump circulates through radiator proportional to thermostatOpen * rpm
    const radBypassFactor = 0.20 + 0.80 * this.thermostatOpen;
    const hFan = this.fanActualState === 'high' ? this.hFanHigh : this.fanActualState === 'low' ? this.hFanLow : 0;
    const hTotal = this.hPassive + radBypassFactor * (hFan + this.hRam * Math.abs(speedMs));

    const dTc = (qCombW - hTotal * (this.coolantTemp - ambientTemp)) / this.cThermal;
    this.coolantTemp = clamp(this.coolantTemp + dTc * dt, ambientTemp, 132.0);

    // 4. Brake Rotor Thermal ODE
    const speedKmh = Math.abs(speedMs) * 3.6;
    if (brakePedal > 0.05 && speedKmh > 5) {
      const heatIn = brakePedal * (speedKmh / 100.0) * 120.0 * dt;
      this.brakeTempFront = Math.min(750, this.brakeTempFront + heatIn);
      this.brakeTempRear = Math.min(680, this.brakeTempRear + heatIn * 0.72);
    } else {
      const cool = (5.0 + (speedKmh / 50.0) * 15.0) * dt;
      this.brakeTempFront = Math.max(ambientTemp, this.brakeTempFront - cool);
      this.brakeTempRear = Math.max(ambientTemp, this.brakeTempRear - cool);
    }

    return {
      coolantTemp: Number(this.coolantTemp.toFixed(1)),
      thermostatOpen: Number(this.thermostatOpen.toFixed(2)),
      fanCommandState: this.fanCommandState,
      fanState: this.fanActualState,
      brakeTempFront: Number(this.brakeTempFront.toFixed(1)),
      brakeTempRear: Number(this.brakeTempRear.toFixed(1))
    };
  }
}
