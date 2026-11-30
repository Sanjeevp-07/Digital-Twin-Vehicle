import { clamp, lookup1D } from './math-utils.js';

/**
 * Phase 3.3 Transmission Simulation (Section 5.2)
 * - Manual (MT): clutch slip capacity & engagement
 * - Automatic (AT): torque converter K(SR), TR(SR) multiplication, lock-up clutch,
 *   and speed/throttle shift schedule per drive mode (ZIP / ZAP / ZOOM)
 */
export class TransmissionSim {
  constructor(spec, curves) {
    this.spec = spec;
    this.curves = curves;
    this.gear = 0;         // -1: R, 0: N, 1..6
    this.selector = 'N';   // P, R, N, D, M
    this.manualOverride = false;
    this.convLockup = false;
    this.torqueRatio = 1.0;
    this.clutchSlip = 0.0;
    this.transTemp = 34.0;
    this.shiftCooldown = 0.0;
  }

  shiftGear(newGear, isManualAction = false) {
    if (newGear < -1 || newGear > 6) return;
    this.gear = newGear;
    if (newGear === -1) this.selector = 'R';
    else if (newGear === 0) this.selector = 'N';
    else if (isManualAction) {
      this.manualOverride = true;
      this.selector = 'M';
    } else {
      this.manualOverride = false;
      this.selector = 'D';
    }
  }

  setAutomaticDrive() {
    this.manualOverride = false;
    if (this.gear <= 0) this.gear = 1;
    this.selector = 'D';
  }

  step(dt, {
    variantCfg,
    driveMode,
    throttle,
    clutchPedal,
    autoClutch,
    engineRpm,
    speedKmh,
    wheelRotSpeed,
    lowRangeRatio = 1.0,
    ambientTemp = 28.0
  }) {
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    const gearRatios = variantCfg.gearRatios;
    const isAT = variantCfg.transType === 'AT';

    // 1. AT Shift Schedule (only when in D and not manual override)
    if (isAT && !this.manualOverride && this.gear >= 1 && this.shiftCooldown <= 0) {
      const sched = this.spec.driveline?.shiftSchedulesAt?.[driveMode] || this.spec.driveline.shiftSchedulesAt.ZAP;
      const delay = throttle * (sched.throttleShiftDelayKmh || 20) / lowRangeRatio;
      const gRatio = Math.abs(gearRatios[this.gear.toString()] || 1) * variantCfg.finalDrive * lowRangeRatio;
      const maxGearSpeedKmh = ((variantCfg.redlineRpm * 0.92 * 2 * Math.PI / 60.0) / Math.max(0.1, gRatio)) * variantCfg.wheelRadiusM * 3.6;

      if (this.gear < 6) {
        const scheduledUp = (sched.upshiftKmh[this.gear - 1] / lowRangeRatio) + delay;
        const upKmh = Math.min(scheduledUp, maxGearSpeedKmh);
        if (speedKmh >= upKmh || engineRpm >= variantCfg.redlineRpm * 0.93) {
          this.gear += 1;
          this.shiftCooldown = 0.35;
        }
      }
      if (this.gear > 1 && this.shiftCooldown <= 0) {
        const downKmh = (sched.downshiftKmh[this.gear - 2] / lowRangeRatio) + delay * 0.4;
        if (speedKmh <= downKmh) {
          this.gear -= 1;
          this.shiftCooldown = 0.35;
        }
      }
    }

    const activeRatio = gearRatios[this.gear.toString()] || 0;
    const totalRatio = Math.abs(activeRatio) * variantCfg.finalDrive * lowRangeRatio;

    // 2. Torque Converter (AT) vs Friction Clutch (MT)
    if (this.gear === 0) {
      this.torqueRatio = 1.0;
      this.convLockup = false;
      this.clutchSlip = 1.0;
    } else if (isAT) {
      const tc = this.curves.torqueConverter;
      const impellerOmega = Math.max(10, (engineRpm * 2 * Math.PI) / 60.0);
      const turbineOmega = Math.abs(wheelRotSpeed * totalRatio);
      const sr = clamp(turbineOmega / impellerOmega, 0, 1.02);

      const lockupReady = this.gear >= (tc.lockupMinGear || 3) && speedKmh >= (tc.lockupMinSpeedKmh / lowRangeRatio) && throttle < 0.92;
      this.convLockup = lockupReady;
      if (this.convLockup) {
        this.torqueRatio = 1.0;
        this.clutchSlip = 0.0;
      } else {
        this.torqueRatio = lookup1D(tc.speedRatioBreakpoints, tc.torqueRatioTR, sr);
        this.clutchSlip = clamp(1.0 - sr, 0, 1);
      }
    } else {
      // Manual transmission clutch
      this.convLockup = false;
      this.torqueRatio = 1.0;
      const pedalSlip = autoClutch && speedKmh < 12 ? clamp(1.0 - speedKmh / 12.0, 0, 0.7) : clutchPedal;
      this.clutchSlip = clamp(pedalSlip, 0, 1);
    }

    // 3. Transmission Fluid Temperature
    const slipHeat = this.gear !== 0 ? this.clutchSlip * throttle * 16.0 : 0;
    const targetTransTemp = ambientTemp + 16 + slipHeat * 2.5 + (speedKmh * 0.22);
    this.transTemp += (targetTransTemp - this.transTemp) * clamp(0.4 * dt, 0, 1);

    return {
      gear: this.gear,
      selector: this.selector,
      gearRatio: activeRatio,
      totalRatio,
      torqueRatio: this.torqueRatio,
      convLockup: this.convLockup,
      clutchSlip: this.clutchSlip,
      transTemp: this.transTemp
    };
  }
}
