/**
 * Backend v3 State Shadow & Schema Normalizer (Section 12)
 */

export function downConvertToV3(raw, vehicleSpec) {
  const defaultVariantKey = vehicleSpec?.defaultVariant || 'diesel_at_4x4';
  if (!raw || typeof raw !== 'object') return null;
  if (raw.schemaVersion === 3) return raw;

  const nominalV = vehicleSpec?.electrical?.nominalVoltageV?.value ?? 12.6;
  return {
    ...raw,
    schemaVersion: 3,
    seq: raw.seq || 0,
    tSim: raw.tSim || 0,
    tWall: raw.tWall || Date.now(),
    load: raw.load ?? raw.throttle ?? 0,
    pedalBrake: raw.pedalBrake ?? raw.brake ?? 0,
    pedalClutch: raw.pedalClutch ?? raw.clutch ?? 0,
    torqueNm: raw.torqueNm ?? raw.torque ?? 0,
    boostBar: raw.boostBar ?? raw.boostPressure ?? 0,
    oilPressureBar: raw.oilPressureBar ?? raw.oilPressure ?? 0,
    railPressureBar: raw.railPressureBar ?? raw.fuelRailPressure ?? 0,
    liftPumpActive: raw.liftPumpActive ?? raw.fuelPumpActive ?? true,
    fuelFlowLph: raw.fuelFlowLph ?? raw.fuelFlowRate ?? 0,
    fuelLevelPct: raw.fuelLevelPct ?? ((raw.fuelLevel ?? 1) * 100),
    brakeTempFront: raw.brakeTempFront ?? raw.brakeTemp ?? 28,
    brakeTempRear: raw.brakeTempRear ?? raw.brakeTemp ?? 28,
    odometerKm: raw.odometerKm ?? raw.distanceTraveled ?? 0,
    engineVariant: raw.engineVariant ?? raw.engineConfig ?? defaultVariantKey,
    batteryVoltage: raw.batteryVoltage ?? nominalV,
    activeFaults: raw.activeFaults || []
  };
}

export function createVehicleShadow({ vin, vehicleSpec, branding, variantKey, connected = false }) {
  const vKey = variantKey || vehicleSpec.defaultVariant || 'diesel_at_4x4';
  const variant = vehicleSpec.variants[vKey] || vehicleSpec.variants[vehicleSpec.defaultVariant];
  const nominalV = vehicleSpec.electrical.nominalVoltageV.value;

  return {
    vin,
    model: vehicleSpec.vehicle,
    variant: vKey,
    firmware: branding.firmwareDemo,
    schemaVersion: 3,
    connected,
    lastHeartbeat: 0,
    channelTimestamps: {},
    streamStats: {
      lastSeq: 0,
      packetLossCount: 0,
      jitterMs: 0,
      lastIntervalMs: 0,
      lastArrivalMs: 0
    },
    telemetry: {
      schemaVersion: 3,
      seq: 0,
      tSim: 0,
      tWall: Date.now(),
      engineRunning: false,
      rpm: 0,
      speedKmh: 0,
      gear: 0,
      selector: 'N',
      load: 0,
      pedalBrake: 0,
      pedalClutch: 0,
      steeringAngle: 0,
      driveMode: 'ZAP',
      terrainMode: '2H_NORMAL',
      transferCase: '2H',
      frontTorqueSplit: 0,
      frontTorqueNm: 0,
      rearTorqueNm: 0,
      fuelLevel: 1.0,
      fuelLevelPct: 100,
      fuelFlowLph: 0.0,
      railPressureBar: 0.0,
      railTargetBar: 0.0,
      liftPumpActive: true,
      filterRestriction: 0,
      coolantTemp: 28.0,
      thermostatOpen: 0,
      fanState: 0,
      oilPressureBar: 0.0,
      oilTemp: 28.0,
      exhaustTemp: 28.0,
      transTemp: 35.0,
      brakeTempFront: 28.0,
      brakeTempRear: 28.0,
      boostBar: -0.35,
      boostTarget: 0,
      turboRpm: 0,
      egrPosition: 0,
      dpfSootPct: 12,
      dpfDeltaP: 4.2,
      dpfRegenState: 0,
      horsepower: 0,
      torqueNm: 0,
      odometerKm: 0,
      batteryVoltage: nominalV,
      batterySoc: 88,
      alternatorCurrent: 0,
      alternatorVoltage: 0,
      starterCurrent: 0,
      starterActive: false,
      glowPlugActive: false,
      startStage: 'IDLE',
      relayState: {},
      fuseState: {},
      injectorPulse: [0, 0, 0, 0],
      wheelSpeed: [0, 0, 0, 0],
      wheelSlip: [0, 0, 0, 0],
      crankAngle: 0,
      wheelAngle: 0,
      explodedFactor: 0.0,
      dynoRollersActive: false,
      engineVariant: vKey,
      engineConfigName: variant.label,
      redlineRpm: variant.redlineRpm,
      activeFaults: []
    },
    health: {
      overall: 100,
      engine: 100,
      powertrain: 100,
      cooling: 100,
      fuel: 100,
      fuelSystem: 100,
      electrical: 100,
      driveline: 100,
      brakes: 100,
      oilLife: 100,
      status: 'NORMAL'
    },
    activeDTCs: [],
    pendingDTCs: [],
    dtcHistory: [],
    rul: {},
    predictiveMaintenance: {
      oilServiceKmRemaining: 10000,
      brakePadThicknessMm: 12.0,
      coolantLifeDaysRemaining: 365
    },
    mlDiagnostics: {
      status: 'STANDBY',
      sidecarOnline: false,
      enabled: true,
      mode: 'physics_augmented',
      prediction: 0,
      label: 'Normal',
      earlyWarning: false,
      mlLeadTimeMs: null,
      faultProbability: 0,
      normalProbability: 1,
      smoothedProbability: 0,
      thresholdUsed: 0.415,
      inferenceMs: 0,
      operatingGate: 'STANDBY_ENGINE_OFF',
      directChannels: [],
      derivedChannels: [],
      imputedChannels: [],
      featureVector: {},
      rawSnapshot: {},
      modelInfo: null,
      history: [],
      updatedAt: 0
    }
  };
}

export function updateShadowTelemetry(shadow, normalizedFrame, nowMs = Date.now()) {
  const prevSeq = shadow.streamStats.lastSeq;
  if (prevSeq > 0 && normalizedFrame.seq > prevSeq + 1) {
    shadow.streamStats.packetLossCount += (normalizedFrame.seq - prevSeq - 1);
  }
  if (shadow.streamStats.lastArrivalMs > 0) {
    const interval = nowMs - shadow.streamStats.lastArrivalMs;
    if (shadow.streamStats.lastIntervalMs > 0) {
      const diff = Math.abs(interval - shadow.streamStats.lastIntervalMs);
      shadow.streamStats.jitterMs = Number((shadow.streamStats.jitterMs * 0.8 + diff * 0.2).toFixed(1));
    }
    shadow.streamStats.lastIntervalMs = interval;
  }
  shadow.streamStats.lastSeq = normalizedFrame.seq || 0;
  shadow.streamStats.lastArrivalMs = nowMs;

  shadow.lastHeartbeat = nowMs;
  shadow.telemetry = { ...shadow.telemetry, ...normalizedFrame };
  if (normalizedFrame.engineVariant) {
    shadow.variant = normalizedFrame.engineVariant;
  }
  for (const key of Object.keys(normalizedFrame)) {
    shadow.channelTimestamps[key] = nowMs;
  }
  return shadow;
}
