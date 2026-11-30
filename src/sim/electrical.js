import { clamp } from './math-utils.js';
import { RelaysFusesSim } from './relays-fuses.js';

/**
 * Phase 3.4 12V Electrical System & Animated Start Sequence (Sections 5.6 & 7.1)
 * - Battery Thevenin model: V = OCV(SoC) - I*R0 - V_rc with cold-temp derating
 * - Alternator regulated ~14.2V charging curve
 * - Starter inrush current, voltage sag (~9-10V), cutout > 600 rpm
 * - 6-step Engine Start Sequence:
 *   IDLE -> INTERLOCK_CHECK -> MAIN_RELAY_CLOSE -> GLOW_PREHEAT -> CRANKING -> ECU_SYNC_IGNITION -> RUNNING_ALT_TAKEOVER
 */
export const START_STAGES = {
  IDLE: 'IDLE',
  INTERLOCK_CHECK: 'INTERLOCK_CHECK',
  MAIN_RELAY_CLOSE: 'MAIN_RELAY_CLOSE',
  GLOW_PREHEAT: 'GLOW_PREHEAT',
  CRANKING: 'CRANKING',
  ECU_SYNC_IGNITION: 'ECU_SYNC_IGNITION',
  RUNNING_ALT_TAKEOVER: 'RUNNING_ALT_TAKEOVER'
};

export class ElectricalSim {
  constructor(spec, electricalMap) {
    this.spec = spec;
    this.map = electricalMap;
    this.relaysFuses = new RelaysFusesSim(spec, electricalMap);

    const elec = spec.electrical;
    this.capacityAh = elec.batteryCapacityAh?.value ?? 72;
    this.baseR0 = elec.batteryInternalResistanceOhm?.value ?? 0.0085;
    this.altRegulatedV = elec.alternatorRegulatedV?.value ?? 14.2;
    this.altMaxAmps = elec.alternatorMaxAmps?.value ?? 140;
    this.starterCutoffRpm = elec.starterCutoffRpm?.value ?? 600;

    this.batterySoc = 92.0;
    this.vRc = 0.0;
    this.batteryVoltage = 12.6;
    this.batteryCurrent = 0; // + charging, - discharging
    this.alternatorVoltage = 0;
    this.alternatorCurrent = 0;
    this.starterCurrent = 0;
    this.starterActive = false;
    this.glowPlugActive = false;
    this.ecuPowered = false;
    this.fuelPumpPowered = false;

    this.startStage = START_STAGES.IDLE;
    this.stageTimer = 0;
    this.startPending = false;
    this.ignitionSwitchOn = false;
    this.starterCycles = 0;
  }

  getOcv(socPct) {
    // Lead-acid / AGM 12V open-circuit voltage curve (11.7V @ 0% -> 12.75V @ 100%)
    return 11.70 + (clamp(socPct, 0, 100) / 100.0) * 1.05;
  }

  requestStart() {
    this.ignitionSwitchOn = true;
    this.startPending = true;
    this.startStage = START_STAGES.INTERLOCK_CHECK;
    this.stageTimer = 0;
  }

  requestStop() {
    this.ignitionSwitchOn = false;
    this.startPending = false;
    this.startStage = START_STAGES.IDLE;
    this.starterActive = false;
    this.glowPlugActive = false;
  }

  step(dt, {
    variantCfg,
    running,
    rpm,
    coolantTemp = 28.0,
    ambientTemp = 28.0,
    brakePedal = 0,
    clutchPedal = 0,
    gear = 0,
    fuelPumpEnabled = true,
    fanState = 'off', // 'off' | 'low' | 'high'
    acClutchRequested = false,
    headlampsRequested = false,
    hornRequested = false,
    blowerRequested = false,
    autoInterlockBypass = true,
    activeFaults = [],
    onEvent = null
  }) {
    const emit = (msg, type = 'normal') => { if (onEvent) onEvent(msg, type); };
    const weakBatt = activeFaults.includes('weak_battery');
    const effSoc = weakBatt ? Math.min(this.batterySoc, 18.0) : this.batterySoc;

    // 1. Start Sequence State Machine (Section 7.1)
    let crankingCommanded = false;
    let glowCommanded = false;
    let firstCombustionReady = false;

    if (this.startPending && !running) {
      this.stageTimer += dt;
      if (this.startStage === START_STAGES.INTERLOCK_CHECK) {
        const interlockOk = autoInterlockBypass ||
          (variantCfg.transType === 'AT' ? (brakePedal > 0.1 || gear === 0) : (clutchPedal > 0.5 || gear === 0));
        if (!interlockOk) {
          emit('Start blocked: Press brake (AT) or clutch (MT) / Neutral interlock.', 'warn');
          this.startPending = false;
          this.startStage = START_STAGES.IDLE;
        } else if (this.batteryVoltage < (this.spec.electrical.minStartVoltageV?.value ?? 9.5) && !weakBatt) {
          emit('Start blocked: Battery voltage too low.', 'alert');
          this.startPending = false;
          this.startStage = START_STAGES.IDLE;
        } else if (this.stageTimer >= 0.08) {
          this.startStage = START_STAGES.MAIN_RELAY_CLOSE;
          this.stageTimer = 0;
          emit('Step 1-2: Interlocks verified. Main ECU relay closing...', 'normal');
        }
      } else if (this.startStage === START_STAGES.MAIN_RELAY_CLOSE) {
        if (this.stageTimer >= 0.12) {
          if (activeFaults.includes('main_relay_fail')) {
            emit('Start aborted: Main ECU relay COIL_OPEN (no ECU power).', 'alert');
            this.startPending = false;
            this.startStage = START_STAGES.IDLE;
          } else if (variantCfg.hasGlowPlugs && coolantTemp < 45.0) {
            this.startStage = START_STAGES.GLOW_PREHEAT;
            this.stageTimer = 0;
            emit('Step 3: Diesel glow plug preheat active...', 'normal');
          } else {
            this.startStage = START_STAGES.CRANKING;
            this.stageTimer = 0;
            this.starterCycles++;
            emit('Step 4: Starter solenoid engaged; cranking engine...', 'normal');
          }
        }
      } else if (this.startStage === START_STAGES.GLOW_PREHEAT) {
        glowCommanded = true;
        const preheatDuration = coolantTemp < 10 ? 0.85 : 0.40;
        if (this.stageTimer >= preheatDuration) {
          this.startStage = START_STAGES.CRANKING;
          this.stageTimer = 0;
          this.starterCycles++;
          emit('Step 3-4: Glow plug preheat complete. Starter cranking...', 'normal');
        }
      } else if (this.startStage === START_STAGES.CRANKING) {
        crankingCommanded = true;
        if (activeFaults.includes('starter_relay_open')) {
          if (this.stageTimer >= 0.35) {
            emit('No-crank fault: Starter relay COIL_OPEN.', 'alert');
            this.startPending = false;
            this.startStage = START_STAGES.IDLE;
          }
        } else if (weakBatt && this.stageTimer >= 0.45) {
          emit('No-crank fault: Weak battery causing starter relay CHATTER.', 'alert');
          this.startPending = false;
          this.startStage = START_STAGES.IDLE;
        } else if (this.stageTimer >= 0.65 && rpm >= 180) {
          this.startStage = START_STAGES.ECU_SYNC_IGNITION;
          this.stageTimer = 0;
          emit('Step 5: Crank/cam sync achieved. Fuel injection enabled.', 'normal');
        }
      } else if (this.startStage === START_STAGES.ECU_SYNC_IGNITION) {
        crankingCommanded = rpm < this.starterCutoffRpm;
        firstCombustionReady = true;
        if (rpm >= this.starterCutoffRpm || this.stageTimer >= 0.35) {
          this.startStage = START_STAGES.RUNNING_ALT_TAKEOVER;
          this.startPending = false;
          this.stageTimer = 0;
          emit('Step 6: Starter cutout (>600 RPM). Alternator charging bus at 14.2 V.', 'highlight');
        }
      }
    } else if (running) {
      this.startStage = START_STAGES.RUNNING_ALT_TAKEOVER;
    } else if (!this.ignitionSwitchOn) {
      this.startStage = START_STAGES.IDLE;
    }

    // 2. Relay & Fuse Command Matrix
    const commands = {
      main_ecu: this.ignitionSwitchOn || running,
      starter: crankingCommanded,
      fuel_pump: (this.ignitionSwitchOn || running) && fuelPumpEnabled,
      glow_plug: glowCommanded,
      cooling_fan_low: (this.ignitionSwitchOn || running) && (fanState === 'low' || fanState === 'high'),
      cooling_fan_high: (this.ignitionSwitchOn || running) && fanState === 'high',
      ac_clutch: running && acClutchRequested,
      headlamp: headlampsRequested,
      horn: hornRequested,
      blower: (this.ignitionSwitchOn || running) && blowerRequested
    };

    const rfOut = this.relaysFuses.step(dt, {
      commands,
      busVoltageV: this.batteryVoltage,
      activeFaults
    });

    this.ecuPowered = Boolean(rfOut.loadPowerMap.ecu);
    this.fuelPumpPowered = this.ecuPowered && Boolean(rfOut.loadPowerMap.fuel_pump);
    this.starterActive = Boolean(rfOut.loadPowerMap.starter);
    this.glowPlugActive = Boolean(rfOut.loadPowerMap.glow_plugs);
    this.starterCurrent = this.starterActive ? (rfOut.loadCurrentMap.starter || 260) : 0;

    // 3. Total Load Current (Amps)
    let totalLoadA = 0;
    for (const val of Object.values(rfOut.loadCurrentMap)) {
      totalLoadA += val;
    }

    // 4. Alternator Output (14.2V regulated when running & healthy)
    const altFailed = activeFaults.includes('alternator_fail');
    if (running && !altFailed && rpm > 450 && this.ecuPowered) {
      const rpmCapA = clamp(25 + (rpm / Math.max(1000, variantCfg.redlineRpm)) * (this.altMaxAmps - 25), 0, this.altMaxAmps);
      const targetChargeA = clamp((100 - effSoc) * 0.45, 2.0, 22.0);
      this.alternatorCurrent = Math.min(rpmCapA, totalLoadA + targetChargeA);
      this.alternatorVoltage = this.altRegulatedV;
    } else {
      this.alternatorCurrent = 0;
      this.alternatorVoltage = 0;
    }

    // 5. Thevenin 12V Battery Model: V = OCV(SoC) - I_discharge * R0 - V_rc
    const netBattCurrent = this.alternatorCurrent - totalLoadA; // + charging, - discharging
    this.batteryCurrent = Number(netBattCurrent.toFixed(2));

    const tempFactor = ambientTemp < 10 ? 1.0 + (10 - ambientTemp) * 0.035 : 1.0;
    const r0 = this.baseR0 * tempFactor * (weakBatt ? 3.8 : 1.0);
    const ocv = this.getOcv(effSoc);

    // RC polarization voltage lag
    const iDischarge = -netBattCurrent; // positive during discharge
    const targetVrc = iDischarge * (r0 * 0.65);
    this.vRc += (targetVrc - this.vRc) * clamp(2.5 * dt, 0, 1);

    let vTerm = ocv - iDischarge * r0 - this.vRc;
    if (this.alternatorCurrent > 0 && netBattCurrent >= 0) {
      // Alternator voltage regulator holds the 12V bus at ~14.2V
      const regulatedTarget = this.altRegulatedV - Math.max(0, totalLoadA - 30) * 0.005;
      vTerm = this.batteryVoltage + (regulatedTarget - this.batteryVoltage) * clamp(6.0 * dt, 0, 1);
    }
    this.batteryVoltage = Number(clamp(vTerm, 6.5, 15.8).toFixed(2));

    // Integrate SoC
    const dSocPct = (netBattCurrent / (this.capacityAh * 3600.0)) * 100.0 * dt;
    this.batterySoc = Number(clamp(this.batterySoc + dSocPct, 0, 100).toFixed(2));

    return {
      startStage: this.startStage,
      ecuPowered: this.ecuPowered,
      fuelPumpPowered: this.fuelPumpPowered,
      starterActive: this.starterActive,
      glowPlugActive: this.glowPlugActive,
      firstCombustionReady,
      batteryVoltage: this.batteryVoltage,
      batteryCurrent: this.batteryCurrent,
      batterySoc: this.batterySoc,
      alternatorCurrent: Number(this.alternatorCurrent.toFixed(1)),
      alternatorVoltage: Number(this.alternatorVoltage.toFixed(2)),
      starterCurrent: Math.round(this.starterCurrent),
      fanLowPowered: Boolean(rfOut.loadPowerMap.cooling_fan) && commands.cooling_fan_low,
      fanHighPowered: Boolean(rfOut.loadPowerMap.cooling_fan) && commands.cooling_fan_high,
      acClutchPowered: Boolean(rfOut.loadPowerMap.ac_clutch),
      headlampPowered: Boolean(rfOut.loadPowerMap.headlamps),
      relayState: rfOut.relayStateMap,
      fuseState: rfOut.fuseStateMap,
      loadCurrent: rfOut.loadCurrentMap,
      clickEvents: rfOut.clickEvents
    };
  }
}
