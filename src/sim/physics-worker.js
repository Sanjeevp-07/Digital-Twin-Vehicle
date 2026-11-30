import vehicleSpec from '@shared/vehicle-spec.scorpio-n.json';
import electricalMap from '@shared/electrical-map.json';
import seedCurves from '../../calibration/scorpio-n-seed-curves.json';
import { EngineSim } from './engine.js';
import { FuelSystemSim } from './fuel-system.js';
import { AirExhaustSim } from './air-exhaust.js';
import { AftertreatmentSim } from './aftertreatment.js';
import { TerrainModesSim } from './terrain-modes.js';
import { TransmissionSim } from './transmission.js';
import { Driveline4x4Sim } from './driveline-4x4.js';
import { VehicleDynamicsSim } from './vehicle-dynamics.js';
import { ElectricalSim } from './electrical.js';
import { ThermalSim } from './thermal.js';
import { LubricationSim } from './lubrication.js';

/**
 * Fixed 120 Hz Vehicle Physics Web Worker (Phase 3.0 -> 3.5)
 */
const FIXED_HZ = 120;
const FIXED_DT = 1.0 / FIXED_HZ;
const PUBLISH_EVERY_N_STEPS = 2; // 60 Hz output

let seq = 0;
let stepCount = 0;
let tSim = 0;

let variantKey = vehicleSpec.defaultVariant || 'diesel_at_4x4';
let cfg = vehicleSpec.variants[variantKey];

const engineSim = new EngineSim(vehicleSpec, seedCurves);
const fuelSim = new FuelSystemSim(vehicleSpec, seedCurves);
const airSim = new AirExhaustSim(vehicleSpec, seedCurves);
const dpfSim = new AftertreatmentSim(vehicleSpec);
const terrainSim = new TerrainModesSim(vehicleSpec);
const transSim = new TransmissionSim(vehicleSpec, seedCurves);
const drivelineSim = new Driveline4x4Sim(vehicleSpec);
const dynamicsSim = new VehicleDynamicsSim(vehicleSpec);
const elecSim = new ElectricalSim(vehicleSpec, electricalMap);
const thermalSim = new ThermalSim(vehicleSpec);
const oilSim = new LubricationSim(vehicleSpec);

const state = {
  throttle: 0,
  brake: 0,
  clutch: 0,
  autoClutch: true,
  steeringAngle: 0,
  fuelPumpActive: true,
  coolingFanActive: true,
  ambientTemp: 28.0,
  timeScale: 1.0,
  driveMode: 'ZAP',
  terrainMode: '2H_NORMAL',
  diffLockRear: false,
  hdcEnabled: false,
  gradePct: 0,
  lightsState: { drl: true, lowBeam: false, highBeam: false, fog: false },
  indicatorState: 0,
  activeFaults: [],

  running: false,
  rpm: 0,
  crankAngle: 0,

  launchActive: false,
  launchTime: 0,
  launchDist: 0,
  time0to60: null,
  time0to100: null,
  timeQuarterMile: null,
  quarterSpeed: null
};

const eventsQueue = [];
const relayClickQueue = [];
function emitLog(msg, type = 'normal') {
  eventsQueue.push({ msg, type, tWall: Date.now() });
}

function stepPhysics() {
  const stepStart = performance.now();
  const dt = FIXED_DT * state.timeScale;
  tSim += dt;

  const dm = terrainSim.getDriveConfig(state.driveMode);
  const tm = terrainSim.getTerrainConfig(cfg, state.terrainMode);
  const surfaces = terrainSim.getSurfaceFriction(cfg, state.terrainMode, state.activeFaults);

  // 1. 12V Electrical, Relay/Fuse State Machines & Start Sequence
  const elecOut = elecSim.step(dt, {
    variantCfg: cfg,
    running: state.running,
    rpm: state.rpm,
    coolantTemp: thermalSim.coolantTemp,
    ambientTemp: state.ambientTemp,
    brakePedal: state.brake,
    clutchPedal: state.clutch,
    gear: transSim.gear,
    fuelPumpEnabled: state.fuelPumpActive,
    fanState: thermalSim.fanCommandState,
    acClutchRequested: state.running,
    headlampsRequested: state.lightsState.lowBeam || state.lightsState.highBeam,
    blowerRequested: state.running,
    autoInterlockBypass: true,
    activeFaults: state.activeFaults,
    onEvent: emitLog
  });

  if (elecOut.clickEvents?.length) {
    for (const c of elecOut.clickEvents) relayClickQueue.push(c);
  }

  // Handle cranking & ignition transition from Start Sequence
  if (!state.running) {
    if (elecOut.starterActive) {
      state.rpm = Math.min(280, state.rpm + 620 * dt);
    }
    if (elecOut.firstCombustionReady && elecOut.fuelPumpPowered && fuelSim.fuelLevel > 0.001) {
      state.running = true;
      state.rpm = cfg.idleRpm;
      emitLog(`${cfg.label} ignited. Idle stabilized at ${cfg.idleRpm} RPM.`, 'highlight');
    } else if (elecOut.firstCombustionReady && !elecOut.fuelPumpPowered) {
      elecSim.requestStop();
      emitLog('No-start: Fuel pump relay/fuse open (no fuel delivery).', 'alert');
    }
  } else if (!elecOut.ecuPowered) {
    state.running = false;
    emitLog('Main ECU power lost. Engine shut down.', 'alert');
  }

  // 2. Air Path, Turbo Lag, Intercooler & EGR
  airSim.step(dt, {
    variantCfg: cfg,
    running: state.running,
    rpm: state.rpm,
    load: state.throttle,
    boostScale: dm.boostScale,
    ambientTemp: state.ambientTemp,
    dpfActiveRegen: dpfSim.regenState === 2,
    activeFaults: state.activeFaults
  });

  // 3. DPF Aftertreatment & Backpressure Derate
  dpfSim.step(dt, {
    variantCfg: cfg,
    running: state.running,
    rpm: state.rpm,
    load: state.throttle,
    exhaustTemp: airSim.exhaustTemp,
    activeFaults: state.activeFaults
  });

  // 4. 2D Engine Torque Map, BSFC, Friction & Accessory Loads
  const shapedLoad = Math.pow(Math.max(0, Math.min(1, state.throttle)), dm.throttleExponent);
  const altPowerW = elecOut.alternatorCurrent * (elecOut.alternatorVoltage || 14.2);
  engineSim.step({
    variantCfg: cfg,
    running: state.running,
    rpm: state.rpm,
    driverLoad: shapedLoad,
    driveModeScale: dm.torqueScale,
    boostBar: airSim.boostBar,
    derateFactor: dpfSim.derateFactor,
    acClutchOn: elecOut.acClutchPowered,
    alternatorPowerW: altPowerW,
    activeFaults: state.activeFaults
  });

  // 5. Fuel System (Lift pump gated by electrical relay/fuse)
  fuelSim.step(dt, {
    variantCfg: cfg,
    running: state.running,
    starterActive: elecOut.starterActive,
    rpm: state.rpm,
    load: state.throttle,
    fuelFlowLph: engineSim.fuelFlowLph,
    liftPumpEnabled: state.fuelPumpActive && elecOut.fuelPumpPowered,
    ambientTemp: state.ambientTemp,
    activeFaults: state.activeFaults
  });

  if (state.running && fuelSim.fuelLevel <= 0.001) {
    state.running = false;
    elecSim.requestStop();
    emitLog('Fuel tank depleted. Engine stopped.', 'alert');
  } else if (state.running && !fuelSim.liftPumpActive && fuelSim.railPressureBar < 15) {
    state.running = false;
    elecSim.requestStop();
    emitLog('Fuel rail pressure collapsed. Engine stalled.', 'alert');
  }

  // 6. Transmission & 7. 4XPLOR Driveline & 8. Vehicle Dynamics
  const transOut = transSim.step(dt, {
    variantCfg: cfg,
    driveMode: state.driveMode,
    throttle: state.throttle,
    clutchPedal: state.clutch,
    autoClutch: state.autoClutch,
    engineRpm: state.rpm,
    speedKmh: dynamicsSim.speedKmh,
    wheelRotSpeed: dynamicsSim.wheelRotSpeed,
    lowRangeRatio: tm.lowRangeRatio,
    ambientTemp: state.ambientTemp
  });

  const driveOut = drivelineSim.step({
    variantCfg: cfg,
    terrainCfg: tm,
    surfaces,
    engineNetTorqueNm: engineSim.netTorqueNm,
    torqueRatio: transOut.torqueRatio,
    gearRatio: transOut.gearRatio,
    clutchSlip: transOut.clutchSlip,
    transType: cfg.transType,
    diffLockRear: state.diffLockRear,
    hdcEnabled: state.hdcEnabled,
    gradePct: state.gradePct,
    speedMs: dynamicsSim.speedMs,
    speedKmh: dynamicsSim.speedKmh,
    wheelLoadsN: dynamicsSim.wheelLoadsN,
    activeFaults: state.activeFaults
  });

  dynamicsSim.step(dt, {
    variantCfg: cfg,
    totalTractiveForceN: transOut.gear === 0 ? 0 : driveOut.totalTractiveForceN,
    brakePedal: state.brake,
    hdcBrakeForceN: driveOut.hdcBrakeForceN,
    gradePct: state.gradePct,
    steeringAngle: state.steeringAngle
  });

  // 9. Engine RPM Coupling
  if (state.running) {
    const isDecoupled = transOut.gear === 0 || (cfg.transType === 'MT' && transOut.clutchSlip > 0.65);
    if (isDecoupled) {
      let targetRpm = cfg.idleRpm + state.throttle * (cfg.redlineRpm - cfg.idleRpm);
      if (engineSim.revLimiterActive) targetRpm = cfg.redlineRpm - 320;
      const revRate = 3600;
      state.rpm = state.rpm < targetRpm
        ? Math.min(targetRpm, state.rpm + revRate * dt)
        : Math.max(targetRpm, state.rpm - revRate * 0.7 * dt);
    } else if (cfg.transType === 'AT' && !transOut.convLockup) {
      const wheelRpmRef = Math.abs(dynamicsSim.wheelRotSpeed * transOut.totalRatio * (60.0 / (2.0 * Math.PI)));
      const stallFloor = cfg.idleRpm + state.throttle * 1450;
      const targetRpm = Math.min(cfg.redlineRpm, Math.max(wheelRpmRef, stallFloor));
      state.rpm += (targetRpm - state.rpm) * Math.min(1.0, 6.5 * dt);
    } else {
      const wheelRpmRef = Math.abs(dynamicsSim.wheelRotSpeed * transOut.totalRatio * (60.0 / (2.0 * Math.PI)));
      if (wheelRpmRef < cfg.idleRpm) {
        if (state.autoClutch || cfg.transType === 'AT') {
          state.rpm = Math.max(cfg.idleRpm, state.rpm + (state.throttle * 1800 - 900) * dt);
        } else {
          if (wheelRpmRef < 350) {
            state.running = false;
            elecSim.requestStop();
            emitLog('Engine stalled due to low RPM in gear.', 'alert');
          }
          state.rpm = wheelRpmRef;
        }
      } else {
        state.rpm = Math.min(cfg.redlineRpm, wheelRpmRef);
      }
    }
  } else if (!elecOut.starterActive) {
    state.rpm = Math.max(0, state.rpm - 1800 * dt);
  }

  state.crankAngle = (state.crankAngle + (state.rpm / 60.0) * 360.0 * dt) % 720.0;

  // 10. Thermal (Coolant ODE + Thermostat + Relay-gated Fan + Brakes) & Oil Lubrication
  const thermalOut = thermalSim.step(dt, {
    variantCfg: cfg,
    running: state.running,
    rpm: state.rpm,
    load: state.throttle,
    speedMs: dynamicsSim.speedMs,
    brakePedal: state.brake,
    ambientTemp: state.ambientTemp,
    coolingFanEnabled: state.coolingFanActive,
    fanLowPowered: elecOut.fanLowPowered,
    fanHighPowered: elecOut.fanHighPowered,
    acClutchOn: elecOut.acClutchPowered,
    gradePct: state.gradePct,
    activeFaults: state.activeFaults
  });

  const oilOut = oilSim.step(dt, {
    variantCfg: cfg,
    running: state.running,
    rpm: state.rpm,
    load: state.throttle,
    coolantTemp: thermalOut.coolantTemp,
    ambientTemp: state.ambientTemp,
    activeFaults: state.activeFaults
  });

  // Launch Benchmarks
  if (dynamicsSim.speedKmh < 0.5 && state.throttle > 0.8 && transOut.gear >= 1) {
    state.launchActive = true;
    state.launchTime = 0;
    state.time0to60 = null;
    state.time0to100 = null;
    state.timeQuarterMile = null;
    state.launchDist = 0;
  }
  if (state.launchActive) {
    state.launchTime += dt;
    state.launchDist += dynamicsSim.speedMs * dt;
    if (dynamicsSim.speedKmh >= 96.56 && state.time0to60 === null) {
      state.time0to60 = state.launchTime.toFixed(2);
      emitLog(`0-60 MPH benchmark: ${state.time0to60}s`, 'highlight');
    }
    if (dynamicsSim.speedKmh >= 100.0 && state.time0to100 === null) {
      state.time0to100 = state.launchTime.toFixed(2);
      emitLog(`0-100 KM/H benchmark: ${state.time0to100}s`, 'highlight');
    }
    if (state.launchDist >= 402.3 && state.timeQuarterMile === null) {
      state.timeQuarterMile = state.launchTime.toFixed(2);
      state.quarterSpeed = dynamicsSim.speedKmh.toFixed(1);
      state.launchActive = false;
      emitLog(`1/4 Mile: ${state.timeQuarterMile}s @ ${state.quarterSpeed} km/h`, 'highlight');
    }
  }

  const physicsStepMs = performance.now() - stepStart;
  stepCount++;
  if (stepCount % PUBLISH_EVERY_N_STEPS === 0) {
    publishState(physicsStepMs, transOut, driveOut, tm, elecOut, thermalOut, oilOut);
  }
}

function publishState(physicsStepMs, transOut, driveOut, tm, elecOut, thermalOut, oilOut) {
  seq++;
  const tWall = Date.now();
  const phaseOffsets = cfg.pistonOffsets || [0, 2, 3, 1];
  const cylinderPhase = phaseOffsets.map(o => (state.crankAngle + o * 180) % 720);
  const pulseMs = state.running ? Number((1.2 + (engineSim.mgPerCycle / 12.0)).toFixed(2)) : 0;
  const injectorPulse = cylinderPhase.map(ph => (state.running && (ph >= 350 || ph <= 40)) ? pulseMs : 0);

  const instantKmpl = engineSim.fuelFlowLph > 0.1 ? Number((dynamicsSim.speedKmh / engineSim.fuelFlowLph).toFixed(1)) : 0;

  const frame = {
    schemaVersion: 3,
    seq,
    tSim: Number(tSim.toFixed(3)),
    tWall,
    physicsStepMs: Number(physicsStepMs.toFixed(3)),
    activeFaults: [...state.activeFaults],

    speedKmh: Math.round(dynamicsSim.speedKmh),
    speedMs: Number(dynamicsSim.speedMs.toFixed(3)),
    accelLong: Number(dynamicsSim.accelLong.toFixed(2)),
    accelLat: Number(dynamicsSim.accelLat.toFixed(2)),
    yawRate: Number(dynamicsSim.yawRate.toFixed(1)),
    steeringAngle: Number(state.steeringAngle.toFixed(3)),
    wheelSpeed: driveOut.wheelSpeedKmh,
    wheelSlip: driveOut.wheelSlip,
    wheelRotSpeed: Number(dynamicsSim.wheelRotSpeed.toFixed(3)),
    wheelAngle: Number(dynamicsSim.wheelAngle.toFixed(3)),
    odometerKm: Number((dynamicsSim.distanceM / 1000.0).toFixed(3)),
    tripKm: Number((dynamicsSim.distanceM / 1000.0).toFixed(3)),
    gradePct: state.gradePct,
    driveMode: state.driveMode,
    terrainMode: state.terrainMode,
    pedalAccel: Number(state.throttle.toFixed(2)),
    pedalBrake: Number(state.brake.toFixed(2)),
    pedalClutch: Number(state.clutch.toFixed(2)),

    engineVariant: variantKey,
    engineConfigName: cfg.label,
    redlineRpm: cfg.redlineRpm,
    cylinders: cfg.cylinders,
    displacement: cfg.displacementL,
    rpm: Math.round(state.rpm),
    load: Number(state.throttle.toFixed(2)),
    torqueNm: Math.round(engineSim.netTorqueNm),
    powerKw: Number(engineSim.powerKw.toFixed(1)),
    horsepower: Math.round(engineSim.powerKw * 1.35962),
    crankAngle: Number(state.crankAngle.toFixed(1)),
    cylinderPhase,
    injectorPulse,
    idleState: engineSim.idleState,
    revLimiterActive: engineSim.revLimiterActive,
    engineRunning: state.running,

    boostBar: Number(airSim.boostBar.toFixed(2)),
    boostTarget: Number(airSim.boostTarget.toFixed(2)),
    turboRpm: Math.round(airSim.turboRpm),
    intakeTemp: airSim.intakeTemp,
    intercoolerOutTemp: Number(airSim.intercoolerOutTemp.toFixed(1)),
    egrPosition: Number(airSim.egrPosition.toFixed(2)),
    exhaustTemp: Number(airSim.exhaustTemp.toFixed(1)),
    dpfSootPct: Number(dpfSim.dpfSootPct.toFixed(1)),
    dpfDeltaP: dpfSim.dpfDeltaP,
    dpfRegenState: dpfSim.regenState,

    fuelLevelPct: Number((fuelSim.fuelLevel * 100).toFixed(1)),
    fuelLevel: Number(fuelSim.fuelLevel.toFixed(3)),
    fuelFlowLph: Number(engineSim.fuelFlowLph.toFixed(2)),
    fuelFlowRate: Number(engineSim.fuelFlowLph.toFixed(2)),
    liftPumpActive: fuelSim.liftPumpActive,
    filterRestriction: fuelSim.filterRestriction,
    railPressureBar: Number(fuelSim.reportedRailBar.toFixed(1)),
    railTargetBar: Number(fuelSim.railTargetBar.toFixed(1)),
    fuelTemp: Number(fuelSim.fuelTemp.toFixed(1)),
    instantKmpl,
    tripKmpl: instantKmpl,
    rangeKm: Math.round(fuelSim.fuelLevel * vehicleSpec.fuelSystem.tankCapacityL.value * 14.5),

    gear: transOut.gear,
    selector: transOut.selector,
    transType: cfg.transType,
    convLockup: transOut.convLockup,
    clutchSlip: Number(transOut.clutchSlip.toFixed(2)),
    transTemp: Number(transOut.transTemp.toFixed(1)),
    transferCase: tm.transferCase,
    diffLockRear: state.diffLockRear,
    frontTorqueNm: Math.round(driveOut.frontTorqueNm),
    rearTorqueNm: Math.round(driveOut.rearTorqueNm),
    frontTorqueSplit: driveOut.frontTorqueSplit,
    hillDescentActive: driveOut.hillDescentActive,
    tractionControlActive: driveOut.tractionControlActive,

    coolantTemp: thermalOut.coolantTemp,
    thermostatOpen: thermalOut.thermostatOpen,
    fanState: thermalOut.fanState,
    oilPressureBar: oilOut.oilPressureBar,
    oilTemp: oilOut.oilTemp,
    brakeTempFront: thermalOut.brakeTempFront,
    brakeTempRear: thermalOut.brakeTempRear,
    cabinTemp: 23.0,
    ambientTemp: state.ambientTemp,
    acClutchOn: elecOut.acClutchPowered,

    startStage: elecOut.startStage,
    batteryVoltage: elecOut.batteryVoltage,
    batteryCurrent: elecOut.batteryCurrent,
    batterySoc: elecOut.batterySoc,
    alternatorCurrent: elecOut.alternatorCurrent,
    alternatorVoltage: elecOut.alternatorVoltage,
    starterCurrent: elecOut.starterCurrent,
    starterActive: elecOut.starterActive,
    glowPlugActive: elecOut.glowPlugActive,
    relayState: elecOut.relayState,
    fuseState: elecOut.fuseState,
    loadCurrent: elecOut.loadCurrent,

    tpms: [33, 33, 33, 33],
    doorsOpen: [false, false, false, false],
    seatbeltOk: true,
    lightsState: { ...state.lightsState, headlampPowered: elecOut.headlampPowered },
    indicatorState: state.indicatorState,
    absActive: false,
    espActive: driveOut.tractionControlActive,
    cruiseState: 0,

    launchTimer: {
      active: state.launchActive,
      time0to60: state.time0to60,
      time0to100: state.time0to100,
      timeQuarterMile: state.timeQuarterMile,
      quarterSpeed: state.quarterSpeed
    }
  };

  const logs = eventsQueue.splice(0, eventsQueue.length);
  const relayClicks = relayClickQueue.splice(0, relayClickQueue.length);
  self.postMessage({ type: 'STATE', frame, logs, relayClicks });
}

self.onmessage = (e) => {
  const msg = e.data;
  if (!msg) return;

  if (msg.type === 'INPUTS') {
    const p = msg.payload || {};
    if (p.throttle !== undefined) state.throttle = p.throttle;
    if (p.brake !== undefined) state.brake = p.brake;
    if (p.clutch !== undefined) state.clutch = p.clutch;
    if (p.autoClutch !== undefined) state.autoClutch = p.autoClutch;
    if (p.steeringAngle !== undefined) state.steeringAngle = p.steeringAngle;
    if (p.fuelLevel !== undefined) fuelSim.fuelLevel = p.fuelLevel;
    if (p.fuelPumpActive !== undefined) state.fuelPumpActive = p.fuelPumpActive;
    if (p.coolingFanActive !== undefined) state.coolingFanActive = p.coolingFanActive;
    if (p.ambientTemp !== undefined) state.ambientTemp = p.ambientTemp;
    if (p.timeScale !== undefined) state.timeScale = p.timeScale;
    if (p.gradePct !== undefined) state.gradePct = p.gradePct;
    if (p.lightsState !== undefined) state.lightsState = { ...state.lightsState, ...p.lightsState };
    if (p.indicatorState !== undefined) state.indicatorState = p.indicatorState;
  } else if (msg.type === 'COMMAND') {
    const { command, value } = msg;
    if (command === 'START_ENGINE') {
      if (!state.running && !elecSim.startPending) {
        if (fuelSim.fuelLevel <= 0.001) {
          emitLog('Cannot start: Fuel tank is empty.', 'alert');
        } else {
          elecSim.requestStart();
        }
      }
    } else if (command === 'STOP_ENGINE') {
      state.running = false;
      elecSim.requestStop();
      emitLog('Ignition off. Engine stopped.', 'warn');
    } else if (command === 'SHIFT_GEAR') {
      const ng = Number(value);
      const oldG = transSim.gear;
      transSim.shiftGear(ng, ng >= 1);
      const names = { '-1': 'Reverse', '0': 'Neutral', '1': '1st', '2': '2nd', '3': '3rd', '4': '4th', '5': '5th', '6': '6th' };
      emitLog(`Shifted ${names[oldG]} -> ${names[ng]}`, 'normal');
    } else if (command === 'SET_AUTO_DRIVE') {
      transSim.setAutomaticDrive();
      emitLog('Automatic transmission set to D (Drive) shift schedule.', 'highlight');
    } else if (command === 'SET_VARIANT') {
      if (vehicleSpec.variants[value]) {
        variantKey = value;
        cfg = vehicleSpec.variants[value];
        emitLog(`Switched variant to: ${cfg.label}`, 'highlight');
        if (state.running) state.rpm = cfg.idleRpm;
      }
    } else if (command === 'SET_DRIVE_MODE') {
      if (vehicleSpec.driveModes[value]) {
        state.driveMode = value;
        emitLog(`Drive Mode switched to ${value} calibration.`, 'highlight');
      }
    } else if (command === 'SET_TERRAIN_MODE') {
      if (vehicleSpec.terrainModes[value]) {
        state.terrainMode = value;
        const tm = vehicleSpec.terrainModes[value];
        emitLog(`4XPLOR Terrain Management: ${tm.label} (${tm.frontSplitPct}% Front Split).`, 'highlight');
      }
    } else if (command === 'SET_DIFF_LOCK') {
      state.diffLockRear = Boolean(value);
      emitLog(`Mechanical Rear Differential Lock: ${state.diffLockRear ? 'ENGAGED' : 'OPEN'}.`, 'highlight');
    } else if (command === 'SET_HDC') {
      state.hdcEnabled = Boolean(value);
      emitLog(`Hill Descent Control (HDC): ${state.hdcEnabled ? 'ARMED' : 'OFF'}.`, 'highlight');
    } else if (command === 'REFUEL') {
      fuelSim.fuelLevel = 1.0;
      emitLog(`Fuel tank filled to 100% (${vehicleSpec.fuelSystem.tankCapacityL.value} L).`, 'highlight');
    } else if (command === 'TOGGLE_FAULT') {
      const idx = state.activeFaults.indexOf(value);
      if (idx >= 0) {
        state.activeFaults.splice(idx, 1);
        emitLog(`Cleared fault: ${value}`, 'normal');
      } else {
        state.activeFaults.push(value);
        emitLog(`Injected fault: ${value}`, 'alert');
      }
    } else if (command === 'CLEAR_FAULTS') {
      state.activeFaults = [];
      dpfSim.sootGrams = 5.4;
      emitLog('All injected faults cleared.', 'highlight');
    } else if (command === 'TRIGGER_DPF_REGEN') {
      dpfSim.triggerActiveRegen();
      emitLog('Manual DPF Active Regeneration triggered.', 'highlight');
    }
  }
};

setInterval(stepPhysics, 1000 / FIXED_HZ);
