import { clamp } from './math-utils.js';

/**
 * Phase 3.2 Diesel Particulate Filter (DPF) Aftertreatment (Section 5.4)
 * - dm_soot/dt = k_soot(rpm, load) - k_regen(T_DPF, O2) * m_soot
 * - Passive regen above passive threshold; active regen state machine with post-injection
 * - Clogged DPF raises differential pressure (dpfDeltaP) and derates engine power
 */
export class AftertreatmentSim {
  constructor(spec) {
    this.spec = spec;
    const cfg = spec.aftertreatment || {};
    this.maxSootGrams = cfg.dpfMaxSootGrams?.value ?? 45.0;
    this.passiveTempC = cfg.dpfPassiveRegenTempC?.value ?? 340.0;
    this.activeTempC = cfg.dpfActiveRegenTempC?.value ?? 590.0;
    this.activeTriggerPct = cfg.dpfActiveRegenTriggerPct?.value ?? 68.0;
    this.activeStopPct = cfg.dpfActiveRegenStopPct?.value ?? 12.0;

    this.sootGrams = 5.4; // 12% nominal
    this.dpfSootPct = 12.0;
    this.dpfDeltaP = 4.2; // kPa
    this.regenState = 0;  // 0: IDLE, 1: PASSIVE, 2: ACTIVE, 3: CLOGGED_FAULT
    this.derateFactor = 1.0;
  }

  triggerActiveRegen() {
    if (this.dpfSootPct > 5) {
      this.regenState = 2;
    }
  }

  step(dt, {
    variantCfg,
    running,
    rpm,
    load,
    exhaustTemp,
    activeFaults = []
  }) {
    if (!variantCfg.hasDpf) {
      this.dpfSootPct = 0;
      this.dpfDeltaP = 0;
      this.regenState = 0;
      this.derateFactor = 1.0;
      return this;
    }

    if (activeFaults.includes('dpf_clogged')) {
      this.sootGrams = Math.max(this.sootGrams, this.maxSootGrams * 0.90);
    }

    if (running) {
      // Soot accumulation rate (g/s) higher under heavy load / low AFR
      const rpmNorm = rpm / Math.max(1000, variantCfg.redlineRpm);
      const kSoot = 0.0045 + 0.022 * Math.pow(clamp(load, 0, 1), 1.4) + 0.005 * rpmNorm;

      // Passive or active regeneration burn rate
      let kRegen = 0;
      if (this.regenState === 2 || exhaustTemp >= this.activeTempC) {
        this.regenState = 2;
        kRegen = 0.095; // Active burn clears soot quickly
      } else if (exhaustTemp >= this.passiveTempC) {
        this.regenState = 1;
        kRegen = 0.014 * ((exhaustTemp - this.passiveTempC) / 250.0);
      } else {
        this.regenState = 0;
      }

      const dSoot = kSoot - kRegen * this.sootGrams;
      this.sootGrams = clamp(this.sootGrams + dSoot * dt, 0.5, this.maxSootGrams * 1.15);
    }

    this.dpfSootPct = clamp((this.sootGrams / this.maxSootGrams) * 100.0, 0, 100);

    // Trigger active regen automatically above threshold if warm, stop below stopPct
    if (running && this.dpfSootPct >= this.activeTriggerPct && !activeFaults.includes('dpf_clogged')) {
      this.regenState = 2;
    } else if (this.regenState === 2 && this.dpfSootPct <= this.activeStopPct) {
      this.regenState = 0;
    }

    // Differential back-pressure across DPF (kPa)
    const flowFactor = running ? (0.3 + 0.7 * (rpm / Math.max(1000, variantCfg.redlineRpm))) : 0.05;
    this.dpfDeltaP = Number(((2.0 + Math.pow(this.dpfSootPct / 100.0, 1.8) * 62.0) * flowFactor).toFixed(2));

    if (activeFaults.includes('dpf_clogged') || this.dpfSootPct >= 88) {
      this.regenState = 3;
      this.derateFactor = 0.62;
    } else if (this.dpfSootPct >= 75) {
      this.derateFactor = 0.82;
    } else {
      this.derateFactor = 1.0;
    }

    return this;
  }
}
