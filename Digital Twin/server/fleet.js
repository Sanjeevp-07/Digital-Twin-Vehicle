import { createVehicleShadow, updateShadowTelemetry, downConvertToV3 } from './state-shadow.js';
import { FreezeFrameStore } from './freeze-frame.js';
import { DtcEngine } from './dtc-engine.js';
import { computeHealthIndex } from './health-engine.js';
import { computeRulMetrics } from './rul-engine.js';

/**
 * Multi-Vehicle Fleet Registry (Section 11.9 & 12)
 * Holds the live primary Scorpio-N simulator unit plus 2 synthetic/replayed fleet units.
 */
export class FleetManager {
  constructor({ vehicleSpec, dtcRegistry, branding, replayStore, mlClient = null }) {
    this.vehicleSpec = vehicleSpec;
    this.dtcRegistry = dtcRegistry;
    this.branding = branding;
    this.replayStore = replayStore;
    this.mlClient = mlClient;
    this.onMlUpdate = null;
    this.vehicles = new Map();

    this.primaryId = branding.vinDemo || 'MA1N2SCORPION0001';
    this._registerVehicle(this.primaryId, {
      variantKey: vehicleSpec.defaultVariant || 'diesel_at_4x4',
      label: 'Primary Simulator Unit (Live)',
      route: 'Chakan Test Track -> Mumbai Expwy',
      connected: false,
      isLive: true
    });

    // Synthetic / replayed fleet vehicles for NOC fleet & API completeness
    this._registerVehicle('MA1N2SCORPION0002', {
      variantKey: 'diesel_mt_4x4',
      label: 'Fleet Unit #2 (Nashik Endurance)',
      route: 'Nashik -> Igatpuri Ghat Climb',
      connected: true,
      isLive: false,
      seedTelemetry: {
        engineRunning: true,
        rpm: 2350,
        speedKmh: 64,
        gear: 4,
        load: 0.62,
        boostBar: 1.12,
        coolantTemp: 94.5,
        oilPressureBar: 3.6,
        oilTemp: 102,
        railPressureBar: 980,
        railTargetBar: 990,
        fuelFlowLph: 11.2,
        batteryVoltage: 14.1,
        alternatorCurrent: 38,
        dpfSootPct: 54,
        dpfDeltaP: 18.4,
        transferCase: '4H',
        frontTorqueSplit: 35,
        odometerKm: 412.6,
        activeFaults: []
      }
    });

    this._registerVehicle('MA1N2SCORPION0003', {
      variantKey: 'petrol_at_4x2',
      label: 'Fleet Unit #3 (Chennai Highway)',
      route: 'Mahindra World City -> ECR',
      connected: true,
      isLive: false,
      seedTelemetry: {
        engineRunning: true,
        rpm: 2950,
        speedKmh: 98,
        gear: 6,
        load: 0.48,
        boostBar: 0.65,
        coolantTemp: 90.2,
        oilPressureBar: 4.1,
        oilTemp: 98,
        railPressureBar: 145,
        railTargetBar: 145,
        fuelFlowLph: 10.4,
        batteryVoltage: 14.2,
        alternatorCurrent: 31,
        dpfSootPct: 0,
        dpfDeltaP: 0,
        transferCase: '2H',
        frontTorqueSplit: 0,
        odometerKm: 289.4,
        activeFaults: []
      }
    });
  }

  _registerVehicle(id, opts) {
    const shadow = createVehicleShadow({
      vin: id,
      vehicleSpec: this.vehicleSpec,
      branding: this.branding,
      variantKey: opts.variantKey,
      connected: opts.connected
    });
    shadow.label = opts.label;
    shadow.route = opts.route;
    shadow.isLive = Boolean(opts.isLive);

    const ffStore = new FreezeFrameStore(5000, 320);
    const dtcEngine = new DtcEngine(this.dtcRegistry, this.vehicleSpec, ffStore);

    if (opts.seedTelemetry) {
      updateShadowTelemetry(shadow, downConvertToV3(opts.seedTelemetry, this.vehicleSpec), Date.now());
    }
    const diag = dtcEngine.evaluate(shadow.telemetry, Date.now());
    shadow.activeDTCs = diag.activeDTCs;
    shadow.pendingDTCs = diag.pendingDTCs;
    shadow.dtcHistory = diag.dtcHistory;
    shadow.health = computeHealthIndex(shadow.telemetry, this.vehicleSpec, shadow.activeDTCs);
    shadow.rul = computeRulMetrics(shadow.telemetry, shadow.health);

    this.vehicles.set(id, { shadow, ffStore, dtcEngine });
  }

  setMlBroadcastCallback(fn) {
    this.onMlUpdate = fn;
  }

  getVehicle(id = this.primaryId) {
    return this.vehicles.get(id) || this.vehicles.get(this.primaryId);
  }

  listVehicles() {
    return Array.from(this.vehicles.values()).map(({ shadow }) => ({
      id: shadow.vin,
      vin: shadow.vin,
      label: shadow.label,
      model: shadow.model,
      variant: shadow.variant,
      route: shadow.route,
      isLive: shadow.isLive,
      connected: shadow.connected,
      healthOverall: shadow.health.overall,
      healthStatus: shadow.health.status,
      activeDtcCount: shadow.activeDTCs.length,
      speedKmh: shadow.telemetry.speedKmh,
      rpm: shadow.telemetry.rpm,
      lastHeartbeat: shadow.lastHeartbeat,
      mlStatus: shadow.mlDiagnostics?.status || 'STANDBY',
      mlLabel: shadow.mlDiagnostics?.label || 'Normal',
      mlFaultProb: shadow.mlDiagnostics?.faultProbability ?? 0
    }));
  }

  ingestTelemetry(vehicleId, rawPayload, nowMs = Date.now()) {
    const entry = this.getVehicle(vehicleId || this.primaryId);
    const normalized = downConvertToV3(rawPayload, this.vehicleSpec);
    if (!normalized) return null;

    updateShadowTelemetry(entry.shadow, normalized, nowMs);
    const diag = entry.dtcEngine.evaluate(entry.shadow.telemetry, nowMs);
    entry.shadow.activeDTCs = diag.activeDTCs;
    entry.shadow.pendingDTCs = diag.pendingDTCs;
    entry.shadow.dtcHistory = diag.dtcHistory;

    entry.shadow.health = computeHealthIndex(entry.shadow.telemetry, this.vehicleSpec, diag.activeDTCs);
    entry.shadow.rul = computeRulMetrics(entry.shadow.telemetry, entry.shadow.health);
    entry.shadow.predictiveMaintenance.oilServiceKmRemaining = entry.shadow.rul.engineOil.value;
    entry.shadow.predictiveMaintenance.brakePadThicknessMm = entry.shadow.rul.brakePads.value;

    if (this.replayStore) {
      this.replayStore.appendFrame(entry.shadow.vin, entry.shadow.telemetry, diag.activeDTCs);
    }
    if (this.mlClient) {
      this.mlClient.scheduleInference(entry, this.onMlUpdate);
    }
    return entry.shadow;
  }

  resetDtcs(vehicleId = this.primaryId, nowMs = Date.now()) {
    const entry = this.getVehicle(vehicleId);
    entry.dtcEngine.muteFor(8000, nowMs);
    entry.shadow.activeDTCs = [];
    entry.shadow.pendingDTCs = [];
    entry.shadow.dtcHistory = [];
    entry.shadow.health = computeHealthIndex(entry.shadow.telemetry, this.vehicleSpec, []);
    entry.shadow.rul = computeRulMetrics(entry.shadow.telemetry, entry.shadow.health);
    return entry.shadow;
  }
}
