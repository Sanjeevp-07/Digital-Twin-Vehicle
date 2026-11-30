import vehicleSpec from '@shared/vehicle-spec.scorpio-n.json';

export const ENGINE_CONFIGS = Object.fromEntries(
  Object.entries(vehicleSpec.variants).map(([key, v]) => [
    key,
    {
      name: v.label,
      shortName: v.shortLabel,
      fuelType: v.fuelType,
      transType: v.transType,
      driveline: v.driveline,
      cylinders: v.cylinders,
      displacement: v.displacementL,
      layout: 'inline',
      bore: v.boreMm,
      stroke: v.strokeMm,
      compressionRatio: v.compressionRatio,
      idleRpm: v.idleRpm,
      redlineRpm: v.redlineRpm,
      maxTorque: v.maxTorqueNm,
      maxHp: v.maxHpPs,
      maxBoost: v.maxBoostBar,
      firingOrder: v.firingOrder,
      crankOffsets: v.crankOffsetsDeg,
      pistonOffsets: v.pistonOffsets
    }
  ])
);

export class PhysicsSimulator {
  constructor() {
    this.currentConfigKey = vehicleSpec.defaultVariant || 'diesel_at_4x4';
    this.cfg = ENGINE_CONFIGS[this.currentConfigKey];
    this.spec = vehicleSpec;

    this.schemaVersion = 3;
    this.seq = 0;
    this.tSim = 0;
    this.tWall = Date.now();
    this.physicsStepMs = 0;
    this.latestV3Frame = null;

    this.running = false;
    this.starterActive = false;
    this.rpm = 0;
    this.crankAngle = 0;
    this.throttle = 0;
    this.brake = 0;
    this.clutch = 0;
    this.autoClutch = true;

    this.driveMode = 'ZAP';
    this.terrainMode = '2H_NORMAL';
    this.frontTorqueSplit = 0;
    this.diffLockRear = false;
    this.hdcEnabled = false;
    this.gradePct = 0;
    this.activeFaults = [];

    this.gear = 0;
    this.selector = 'N';
    this.convLockup = false;
    this.finalDrive = vehicleSpec.variants[this.currentConfigKey].finalDrive;
    this.wheelRadius = vehicleSpec.variants[this.currentConfigKey].wheelRadiusM;
    this.carMass = vehicleSpec.variants[this.currentConfigKey].kerbMassKg;

    this.speedKmh = 0;
    this.speedMs = 0;
    this.wheelRotSpeed = 0;
    this.wheelAngle = 0;
    this.steeringAngle = 0;
    this.distanceTraveled = 0;
    this.wheelSlip = [0, 0, 0, 0];
    this.wheelSpeed = [0, 0, 0, 0];
    this.tractionControlActive = false;
    this.hillDescentActive = false;

    this.boostPressure = -0.35;
    this.fuelLevel = 1.0;
    this.fuelCapacity = vehicleSpec.fuelSystem.tankCapacityL.value;
    this.fuelPumpActive = true;
    this.fuelRailPressure = 0.0;
    this.fuelFlowRate = 0.0;
    this.coolingFanActive = true;
    this.ambientTemp = 28.0;
    this.coolantTemp = 28.0;
    this.oilPressure = 0.0;
    this.oilTemp = 28.0;
    this.exhaustTemp = 28.0;
    this.brakeTemp = 28.0;
    this.brakeTempFront = 28.0;
    this.brakeTempRear = 28.0;
    this.dpfSootPct = 12.0;
    this.dpfDeltaP = 4.2;
    this.dpfRegenState = 0;
    this.batteryVoltage = vehicleSpec.electrical.nominalVoltageV.value;
    this.batterySoc = 92.0;
    this.alternatorCurrent = 0;
    this.glowPlugActive = false;
    this.startStage = 'IDLE';
    this.relayState = {};
    this.fuseState = {};
    this.onRelayClick = null;
    this.timeScale = 1.0;

    this.lightsState = { drl: true, lowBeam: false, highBeam: false, fog: false };
    this.indicatorState = 0;

    this.launchTimer = {
      active: false,
      time0to60: null,
      time0to100: null,
      timeQuarterMile: null,
      quarterSpeed: null
    };

    this.onLog = null;
    this._initWorker();
  }

  _initWorker() {
    this.worker = new Worker(new URL('./sim/physics-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => {
      const msg = e.data;
      if (!msg || msg.type !== 'STATE') return;

      const f = msg.frame;
      this.latestV3Frame = f;
      this.schemaVersion = f.schemaVersion;
      this.seq = f.seq;
      this.tSim = f.tSim;
      this.tWall = f.tWall;
      this.physicsStepMs = f.physicsStepMs;
      this.activeFaults = f.activeFaults || [];

      this.running = f.engineRunning;
      this.starterActive = f.starterActive;
      this.rpm = f.rpm;
      this.crankAngle = f.crankAngle;
      this.speedKmh = f.speedKmh;
      this.speedMs = f.speedMs;
      this.wheelRotSpeed = f.wheelRotSpeed;
      this.wheelAngle = f.wheelAngle;
      this.distanceTraveled = f.odometerKm * 1000.0;
      this.wheelSlip = f.wheelSlip;
      this.wheelSpeed = f.wheelSpeed;
      this.tractionControlActive = f.tractionControlActive;
      this.hillDescentActive = f.hillDescentActive;

      this.boostPressure = f.boostBar;
      this.fuelLevel = f.fuelLevel;
      this.fuelFlowRate = f.fuelFlowLph;
      this.fuelRailPressure = f.railPressureBar;
      this.coolantTemp = f.coolantTemp;
      this.oilPressure = f.oilPressureBar;
      this.oilTemp = f.oilTemp;
      this.exhaustTemp = f.exhaustTemp;
      this.brakeTempFront = f.brakeTempFront;
      this.brakeTempRear = f.brakeTempRear;
      this.brakeTemp = f.brakeTempFront;
      this.dpfSootPct = f.dpfSootPct;
      this.dpfDeltaP = f.dpfDeltaP;
      this.dpfRegenState = f.dpfRegenState;
      this.batteryVoltage = f.batteryVoltage;
      this.batterySoc = f.batterySoc;
      this.alternatorCurrent = f.alternatorCurrent;
      this.glowPlugActive = f.glowPlugActive;
      this.startStage = f.startStage || 'IDLE';
      this.relayState = f.relayState || {};
      this.fuseState = f.fuseState || {};

      this.frontTorqueSplit = f.frontTorqueSplit;
      this.gear = f.gear;
      this.selector = f.selector;
      this.convLockup = f.convLockup;

      this._torqueNm = f.torqueNm;
      this._horsepower = f.horsepower;

      if (f.launchTimer) this.launchTimer = f.launchTimer;
      if (msg.logs?.length) {
        for (const item of msg.logs) this.log(item.msg, item.type);
      }
      if (msg.relayClicks?.length && this.onRelayClick) {
        for (const rc of msg.relayClicks) this.onRelayClick(rc);
      }
    };
  }

  log(msg, type = 'normal') {
    if (this.onLog) this.onLog(msg, type);
  }

  setEngineConfig(key) {
    if (!ENGINE_CONFIGS[key]) return;
    this.currentConfigKey = key;
    this.cfg = ENGINE_CONFIGS[key];
    const v = vehicleSpec.variants[key];
    this.finalDrive = v.finalDrive;
    this.wheelRadius = v.wheelRadiusM;
    this.carMass = v.kerbMassKg;
    this.worker.postMessage({ type: 'COMMAND', command: 'SET_VARIANT', value: key });
  }

  setDriveMode(mode) {
    if (!vehicleSpec.driveModes[mode]) return;
    this.driveMode = mode;
    this.worker.postMessage({ type: 'COMMAND', command: 'SET_DRIVE_MODE', value: mode });
  }

  setTerrainMode(mode) {
    if (!vehicleSpec.terrainModes[mode]) return;
    this.terrainMode = mode;
    this.frontTorqueSplit = vehicleSpec.terrainModes[mode].frontSplitPct;
    this.worker.postMessage({ type: 'COMMAND', command: 'SET_TERRAIN_MODE', value: mode });
  }

  setDiffLock(enabled) {
    this.diffLockRear = Boolean(enabled);
    this.worker.postMessage({ type: 'COMMAND', command: 'SET_DIFF_LOCK', value: this.diffLockRear });
  }

  setHdc(enabled) {
    this.hdcEnabled = Boolean(enabled);
    this.worker.postMessage({ type: 'COMMAND', command: 'SET_HDC', value: this.hdcEnabled });
  }

  setAutoDrive() {
    this.worker.postMessage({ type: 'COMMAND', command: 'SET_AUTO_DRIVE' });
  }

  toggleFault(faultId) {
    this.worker.postMessage({ type: 'COMMAND', command: 'TOGGLE_FAULT', value: faultId });
  }

  clearAllFaults() {
    this.worker.postMessage({ type: 'COMMAND', command: 'CLEAR_FAULTS' });
  }

  triggerDpfRegen() {
    this.worker.postMessage({ type: 'COMMAND', command: 'TRIGGER_DPF_REGEN' });
  }

  startEngine() {
    this.worker.postMessage({ type: 'COMMAND', command: 'START_ENGINE' });
  }

  stopEngine() {
    this.worker.postMessage({ type: 'COMMAND', command: 'STOP_ENGINE' });
  }

  shiftGear(newGear) {
    if (newGear < -1 || newGear > 6) return;
    this.gear = newGear;
    this.worker.postMessage({ type: 'COMMAND', command: 'SHIFT_GEAR', value: newGear });
  }

  shiftUp() {
    if (this.gear < 6) this.shiftGear(this.gear + 1);
  }

  shiftDown() {
    if (this.gear > -1) this.shiftGear(this.gear - 1);
  }

  refuel() {
    this.fuelLevel = 1.0;
    this.worker.postMessage({ type: 'COMMAND', command: 'REFUEL' });
  }

  setFuelLevelFromUI(level) {
    this.fuelLevel = level;
    this.worker.postMessage({ type: 'INPUTS', payload: { fuelLevel: level } });
  }

  update() {
    this.worker.postMessage({
      type: 'INPUTS',
      payload: {
        throttle: this.throttle,
        brake: this.brake,
        clutch: this.clutch,
        autoClutch: this.autoClutch,
        steeringAngle: this.steeringAngle,
        fuelPumpActive: this.fuelPumpActive,
        coolingFanActive: this.coolingFanActive,
        ambientTemp: this.ambientTemp,
        timeScale: this.timeScale,
        gradePct: this.gradePct,
        lightsState: this.lightsState,
        indicatorState: this.indicatorState
      }
    });
  }

  calculateTorque() {
    return this._torqueNm || 0;
  }

  calculateHorsepower() {
    return this._horsepower || 0;
  }

  getCylinder1Thermodynamics() {
    const angle = this.crankAngle;
    let strokeName = 'INTAKE';
    let pressure = 1.0;
    const r = this.cfg.compressionRatio;
    const rad = (angle * Math.PI) / 180.0;
    const normPiston = 0.5 * (1 - Math.cos(rad));
    const volume = 1.0 + (r - 1.0) * normPiston;

    if (angle < 180) {
      strokeName = 'INTAKE';
      pressure = 0.8 + 0.2 * this.throttle;
    } else if (angle < 360) {
      strokeName = 'COMPRESSION';
      const compProgress = (angle - 180) / 180.0;
      pressure = 1.0 + Math.pow(r, 1.3) * Math.pow(compProgress, 2.5);
    } else if (angle < 540) {
      strokeName = 'POWER / COMBUSTION';
      const expProgress = (angle - 360) / 180.0;
      if (this.running) {
        const peakPress = 22.0 + (this.throttle * 48.0) * (this.rpm / Math.max(1000, this.cfg.redlineRpm));
        pressure = peakPress * Math.exp(-expProgress * 3.0) + 2.0;
      } else {
        pressure = 2.0;
      }
    } else {
      strokeName = 'EXHAUST';
      const exhProgress = (angle - 540) / 180.0;
      pressure = 1.8 - exhProgress * 0.7;
    }

    return { strokeName, pressure: Math.max(0.9, pressure), volume, angle };
  }
}
