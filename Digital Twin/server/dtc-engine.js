/**
 * Deterministic OBD-II DTC Rule Engine with Debounce, Pending/Confirmed/History Lifecycle
 * and 5-second Pre-Trigger Freeze-Frame Capture (Section 7.2 & 12).
 */

export function buildDtcPredicates(vehicleSpec) {
  return {
    P0217: (t) => (t.coolantTemp ?? 28) > 105,
    P0480: (t, af) => t.relayState?.cooling_fan_low === 'COIL_OPEN' || af.includes('fan_relay_open') || af.includes('blown_fuse_fan'),
    P0116: (_t, af) => af.includes('coolant_sensor_drift'),
    P0128: (_t, af) => af.includes('thermostat_stuck_open'),

    P0524: (t) => Boolean(t.engineRunning) && (t.rpm ?? 0) > 1200 && (t.oilPressureBar ?? 0) < 1.1,
    P0521: (_t, af) => af.includes('oil_viscosity_degraded'),

    P0087: (t) => {
      const fuelType = vehicleSpec?.variants?.[t.engineVariant]?.fuelType || 'diesel';
      const railMinBar = fuelType === 'diesel' ? 180.0 : 28.0;
      return Boolean(t.engineRunning) && (t.railPressureBar ?? 0) < railMinBar;
    },
    P0088: (t) => Boolean(t.engineRunning) && (t.railTargetBar ?? 0) > 0 && (t.railPressureBar ?? 0) > t.railTargetBar * 1.35,
    P0230: (t) => Boolean(t.engineRunning) && !t.liftPumpActive,
    P0171: (t) => Boolean(t.engineRunning) && (t.fuelLevelPct ?? 100) <= 2.0,
    P0172: (_t, af) => af.includes('injector_leak'),
    P0093: (_t, af) => af.includes('rail_leak'),

    P0299: (t) => Boolean(t.engineRunning) && (t.load ?? 0) > 0.7 && ((t.boostTarget ?? 0) - (t.boostBar ?? 0)) > 0.45,
    P0234: (t) => Boolean(t.engineRunning) && (t.boostBar ?? 0) > 1.85,
    P0401: (_t, af) => af.includes('egr_stuck_closed'),
    P0402: (_t, af) => af.includes('egr_stuck_open'),

    P2002: (t) => (t.dpfDeltaP ?? 0) > 45,
    P2463: (t) => (t.dpfSootPct ?? 0) > 85,

    P0300: (t) => Boolean(t.engineRunning) && (t.exhaustTemp ?? 0) > 660 && (t.load ?? 0) > 0.85,
    P0301: (_t, af) => af.includes('misfire_cyl1'),
    P0302: (_t, af) => af.includes('misfire_cyl2'),
    P0303: (_t, af) => af.includes('misfire_cyl3'),
    P0304: (_t, af) => af.includes('misfire_cyl4'),
    P0335: (_t, af) => af.includes('crank_sensor_fault'),
    P0340: (_t, af) => af.includes('cam_sensor_fault'),

    P0562: (t) => (t.batteryVoltage ?? 12.6) < 11.4 && !t.starterActive,
    P0563: (t) => (t.batteryVoltage ?? 12.6) > 15.2,
    P0620: (t) => Boolean(t.engineRunning) && (t.alternatorCurrent ?? 0) < 2 && (t.rpm ?? 0) > 900,
    P0615: (_t, af) => af.includes('starter_relay_open') || af.includes('starter_relay_stuck'),
    P0380: (_t, af) => af.includes('glow_plug_relay_fail') || af.includes('glow_plug_fault'),

    P0218: (t) => (t.transTemp ?? 35) > 125,
    P0731: (_t, af) => af.includes('gear_ratio_err_1'),
    P0700: (_t, af) => af.includes('tcu_fault'),

    'C1201-DEMO': (t) => (t.brakeTempFront ?? 28) > 450 || (t.brakeTempRear ?? 28) > 450,
    'C1401-DEMO': (_t, af) => af.includes('transfer_case_fault'),
    U0100: (_t, af) => af.includes('ecu_comm_loss')
  };
}

export class DtcEngine {
  constructor(dtcRegistry, vehicleSpec, freezeFrameStore) {
    this.registry = dtcRegistry;
    this.codes = dtcRegistry?.codes || [];
    this.predicates = buildDtcPredicates(vehicleSpec);
    this.freezeFrameStore = freezeFrameStore;

    // Lifecycle trackers per DTC code
    this.firstTriggeredAt = new Map();
    this.confirmedCodes = new Map();
    this.history = [];
    this.mutedUntilMs = 0;
  }

  muteFor(durationMs = 8000, nowMs = Date.now()) {
    this.mutedUntilMs = nowMs + durationMs;
    this.firstTriggeredAt.clear();
    this.confirmedCodes.clear();
  }

  evaluate(telemetry, nowMs = Date.now()) {
    if (!telemetry) {
      return { activeDTCs: [], pendingDTCs: [], dtcHistory: this.history };
    }

    if (this.freezeFrameStore) {
      this.freezeFrameStore.pushTelemetry(telemetry, nowMs);
    }

    if (nowMs < this.mutedUntilMs) {
      return { activeDTCs: [], pendingDTCs: [], dtcHistory: this.history };
    }

    const activeFaults = Array.isArray(telemetry.activeFaults) ? telemetry.activeFaults : [];
    const activeDTCs = [];
    const pendingDTCs = [];

    for (const def of this.codes) {
      const pred = this.predicates[def.code];
      if (!pred) continue;

      const triggered = Boolean(pred(telemetry, activeFaults));
      if (!triggered) {
        this.firstTriggeredAt.delete(def.code);
        this.confirmedCodes.delete(def.code);
        continue;
      }

      if (!this.firstTriggeredAt.has(def.code)) {
        this.firstTriggeredAt.set(def.code, nowMs);
      }

      const elapsedMs = nowMs - this.firstTriggeredAt.get(def.code);
      const debounceRequired = def.debounceMs ?? 0;

      if (elapsedMs < debounceRequired && !this.confirmedCodes.has(def.code)) {
        pendingDTCs.push({
          code: def.code,
          title: def.title,
          system: def.system,
          severity: def.severity,
          state: 'PENDING',
          elapsedMs,
          debounceMs: debounceRequired,
          verified: def.verified
        });
        continue;
      }

      // Transition PENDING -> CONFIRMED (capture freeze frame once on transition)
      let record = this.confirmedCodes.get(def.code);
      if (!record) {
        const ff = this.freezeFrameStore
          ? this.freezeFrameStore.captureForDtc(def, telemetry, nowMs)
          : { capturedAt: new Date(nowMs).toISOString(), channels: {}, preTriggerSamples: [] };

        record = {
          code: def.code,
          title: def.title,
          system: def.system,
          description: `${def.title} — ${def.driverMessage}`,
          driverMessage: def.driverMessage,
          severity: def.severity,
          safeState: def.safeState,
          clearCondition: def.clearCondition,
          state: 'CONFIRMED',
          verified: def.verified,
          timestamp: new Date(nowMs).toISOString(),
          freezeFrame: ff.channels,
          freezeFrameMeta: ff
        };
        this.confirmedCodes.set(def.code, record);

        // Record into persistent history (capped at 100 entries)
        if (!this.history.find((h) => h.code === record.code && (nowMs - Date.parse(h.timestamp)) < 3000)) {
          this.history.unshift({ ...record, state: 'HISTORY' });
          if (this.history.length > 100) this.history.pop();
        }
      }
      activeDTCs.push(record);
    }

    return {
      activeDTCs,
      pendingDTCs,
      dtcHistory: this.history
    };
  }
}
