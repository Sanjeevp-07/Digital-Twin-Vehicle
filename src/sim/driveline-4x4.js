import { clamp } from './math-utils.js';

/**
 * Phase 3.3 4XPLOR Transfer Case, Differentials, Rear Diff Lock, Wheel Slip & HDC (Section 5.2)
 * - 2H / 4H / 4L transfer case with low-range torque multiplier & top speed cap
 * - Open front differential & lockable mechanical rear differential
 * - Per-wheel slip, TCS brake intervention, and Hill Descent Control (HDC)
 */
export class Driveline4x4Sim {
  constructor(spec) {
    this.spec = spec;
    this.wheelSpeedKmh = [0, 0, 0, 0]; // FL, FR, RL, RR
    this.wheelSlip = [0, 0, 0, 0];
    this.frontTorqueNm = 0;
    this.rearTorqueNm = 0;
    this.tractionControlActive = false;
    this.hillDescentActive = false;
    this.wheelTractionForceN = [0, 0, 0, 0];
    this.totalTractiveForceN = 0;
    this.hdcBrakeForceN = 0;
  }

  step({
    variantCfg,
    terrainCfg,
    surfaces,
    engineNetTorqueNm,
    torqueRatio,
    gearRatio,
    clutchSlip,
    transType,
    diffLockRear,
    hdcEnabled,
    gradePct,
    speedMs,
    speedKmh,
    wheelLoadsN, // [FzFL, FzFR, FzRL, FzRR]
    activeFaults = []
  }) {
    const eff = this.spec.driveline?.drivelineEfficiency?.value ?? 0.90;
    const tcFault = activeFaults.includes('transfer_case_fault');
    const effectiveLowRange = tcFault ? 1.0 : terrainCfg.lowRangeRatio;
    const frontSplitPct = tcFault ? 0 : terrainCfg.frontSplitPct;
    const lowRangeCapKmh = this.spec.driveline?.lowRangeMaxSpeedKmh?.value ?? 45;

    // 1. Total Wheel Torque (T_wheel = T_eng * TR * R_g * R_final * lowRange * eta)
    const totalRatio = Math.abs(gearRatio) * variantCfg.finalDrive * effectiveLowRange;
    const clutchFactor = transType === 'MT' ? clamp(1.0 - clutchSlip, 0, 1) : 1.0;

    let wheelTorqueTotal = Math.max(0, engineNetTorqueNm * torqueRatio * totalRatio * eff * clutchFactor);

    // 4L Speed Limiter (caps top speed in low range)
    if (effectiveLowRange > 1.5 && speedKmh >= lowRangeCapKmh) {
      wheelTorqueTotal *= clamp(1.0 - (speedKmh - lowRangeCapKmh) / 4.0, 0, 1);
    }

    const dir = gearRatio < 0 ? -1 : 1;
    const frontFrac = frontSplitPct / 100.0;
    const rearFrac = 1.0 - frontFrac;

    this.frontTorqueNm = wheelTorqueTotal * frontFrac;
    this.rearTorqueNm = wheelTorqueTotal * rearFrac;

    const r = variantCfg.wheelRadiusM;
    const vRef = Math.max(Math.abs(speedMs), 0.8);

    // Per-wheel requested tractive forces: [FL, FR, RL, RR]
    const reqF = [
      (this.frontTorqueNm * 0.5) / r,
      (this.frontTorqueNm * 0.5) / r,
      (this.rearTorqueNm * 0.5) / r,
      (this.rearTorqueNm * 0.5) / r
    ];

    const mus = [surfaces.muFL, surfaces.muFR, surfaces.muRL, surfaces.muRR];
    const maxCap = mus.map((mu, i) => Math.max(50, mu * wheelLoadsN[i]));

    // 2. Differential Behavior (Open Front; Lockable Mechanical Rear)
    const wheelTraction = [0, 0, 0, 0];
    const wheelSlip = [0, 0, 0, 0];
    const wheelSpeedKmh = [speedKmh, speedKmh, speedKmh, speedKmh];
    let tcsActive = false;

    // Front open diff: limited by weaker wheel unless TCS brakes spinning wheel
    const frontMinCap = Math.min(maxCap[0], maxCap[1]);
    for (let i = 0; i < 2; i++) {
      if (reqF[i] > maxCap[i]) {
        const excess = reqF[i] - maxCap[i];
        wheelSlip[i] = clamp(excess / maxCap[i], 0, 0.85);
        if (wheelSlip[i] > terrainCfg.tcsSlipThreshold) {
          tcsActive = true;
          wheelTraction[i] = maxCap[i] * 0.92;
        } else {
          wheelTraction[i] = maxCap[i];
        }
      } else {
        wheelTraction[i] = Math.min(reqF[i], frontMinCap * 1.15);
      }
      wheelSpeedKmh[i] = Number((speedKmh * (1.0 + wheelSlip[i])).toFixed(1));
    }

    // Rear differential: Open vs Locked
    const rearLocked = Boolean(diffLockRear && variantCfg.hasRearDiffLock);
    if (rearLocked) {
      // Mechanical Rear Diff Lock: both rear wheels turn at the exact same speed
      // Total rear traction is the sum of each tire's grip cap up to total rear torque demand
      const totalRearCap = maxCap[2] + maxCap[3];
      const totalRearReq = reqF[2] + reqF[3];
      const deliveredRear = Math.min(totalRearReq, totalRearCap);

      // Distribute proportionally to each tire's available traction
      wheelTraction[2] = deliveredRear * (maxCap[2] / totalRearCap);
      wheelTraction[3] = deliveredRear * (maxCap[3] / totalRearCap);

      const commonSlip = totalRearReq > totalRearCap ? clamp((totalRearReq - totalRearCap) / totalRearCap, 0, 0.6) : 0;
      wheelSlip[2] = commonSlip;
      wheelSlip[3] = commonSlip;
      const lockedSpeed = Number((speedKmh * (1.0 + commonSlip)).toFixed(1));
      wheelSpeedKmh[2] = lockedSpeed;
      wheelSpeedKmh[3] = lockedSpeed;
    } else {
      // Open Rear Diff: torque splits 50/50, so low-grip wheel limits the axle
      const minRearCap = Math.min(maxCap[2], maxCap[3]);
      for (let i = 2; i < 4; i++) {
        if (reqF[i] > maxCap[i]) {
          const excess = reqF[i] - maxCap[i];
          wheelSlip[i] = clamp(excess / maxCap[i], 0, 0.95);
          if (wheelSlip[i] > terrainCfg.tcsSlipThreshold) {
            tcsActive = true;
          }
          wheelTraction[i] = Math.min(maxCap[i], minRearCap);
        } else {
          wheelTraction[i] = Math.min(reqF[i], minRearCap);
        }
        wheelSpeedKmh[i] = Number((speedKmh * (1.0 + wheelSlip[i])).toFixed(1));
      }
    }

    this.wheelTractionForceN = wheelTraction;
    this.totalTractiveForceN = (wheelTraction[0] + wheelTraction[1] + wheelTraction[2] + wheelTraction[3]) * dir;
    this.wheelSlip = wheelSlip.map(s => Number(s.toFixed(3)));
    this.wheelSpeedKmh = wheelSpeedKmh;
    this.tractionControlActive = tcsActive;

    // 3. Hill Descent Control (HDC)
    const hdcTarget = terrainCfg.hdcSpeedKmh || 8;
    if (hdcEnabled && gradePct < -5 && speedKmh > hdcTarget) {
      this.hillDescentActive = true;
      this.hdcBrakeForceN = clamp((speedKmh - hdcTarget) * 950, 0, 9000);
    } else {
      this.hillDescentActive = false;
      this.hdcBrakeForceN = 0;
    }

    return {
      totalTractiveForceN: this.totalTractiveForceN,
      frontTorqueNm: this.frontTorqueNm,
      rearTorqueNm: this.rearTorqueNm,
      frontTorqueSplit: frontSplitPct,
      effectiveLowRange,
      wheelSpeedKmh: this.wheelSpeedKmh,
      wheelSlip: this.wheelSlip,
      tractionControlActive: this.tractionControlActive,
      hillDescentActive: this.hillDescentActive,
      hdcBrakeForceN: this.hdcBrakeForceN
    };
  }
}
