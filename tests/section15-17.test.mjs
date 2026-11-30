import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createCloudBackend } from '../Digital Twin/server/cloud-backend.js';
import { EngineSim } from '../src/sim/engine.js';
import { AirExhaustSim } from '../src/sim/air-exhaust.js';
import { AftertreatmentSim } from '../src/sim/aftertreatment.js';
import { FuelSystemSim } from '../src/sim/fuel-system.js';
import { TerrainModesSim } from '../src/sim/terrain-modes.js';
import { TransmissionSim } from '../src/sim/transmission.js';
import { Driveline4x4Sim } from '../src/sim/driveline-4x4.js';
import { VehicleDynamicsSim } from '../src/sim/vehicle-dynamics.js';
import { ElectricalSim } from '../src/sim/electrical.js';
import { ThermalSim } from '../src/sim/thermal.js';
import { LubricationSim } from '../src/sim/lubrication.js';

const spec = JSON.parse(fs.readFileSync(path.resolve('shared/vehicle-spec.scorpio-n.json'), 'utf8'));
const curves = JSON.parse(fs.readFileSync(path.resolve('calibration/scorpio-n-seed-curves.json'), 'utf8'));
const elecMap = JSON.parse(fs.readFileSync(path.resolve('shared/electrical-map.json'), 'utf8'));
const dtcRegistry = JSON.parse(fs.readFileSync(path.resolve('shared/dtc-registry.json'), 'utf8'));
const branding = JSON.parse(fs.readFileSync(path.resolve('shared/branding.config.json'), 'utf8'));

function executeScenarioHeadless(scenarioJson) {
  const cfg = spec.variants[scenarioJson.variant || 'diesel_at_4x4'];
  const eng = new EngineSim(spec, curves);
  const air = new AirExhaustSim(spec, curves);
  const aft = new AftertreatmentSim(spec);
  const fuel = new FuelSystemSim(spec, curves);
  const terrain = new TerrainModesSim(spec);
  const trans = new TransmissionSim(spec, curves);
  const drv = new Driveline4x4Sim(spec);
  const dyn = new VehicleDynamicsSim(spec);
  const elec = new ElectricalSim(spec, elecMap);
  const thm = new ThermalSim(spec);
  const lub = new LubricationSim(spec);

  process.env.DISABLE_WS_GATEWAY = '1';
  const { fleet } = createCloudBackend({ persistJsonl: false });
  delete process.env.DISABLE_WS_GATEWAY;

  let t = 0;
  let cursor = 0;
  let driveMode = 'ZAP';
  let terrainMode = '2H_NORMAL';
  let diffLock = false;
  let throttle = 0;
  let brake = 0;
  let gradePct = 0;
  let ambientTemp = 28;
  let running = false;
  let faults = [];
  let rpm = cfg.idleRpm;
  const kfs = scenarioJson.keyframes || [];
  const dt = 0.05; // 20 Hz stepped validation across full scenario duration
  let seq = 1;
  const dtcObserved = new Set();

  while (t <= scenarioJson.durationS) {
    while (cursor < kfs.length && t >= kfs[cursor].atS) {
      const kf = kfs[cursor++];
      if (kf.command === 'START_ENGINE') running = true;
      if (kf.command === 'SET_DRIVE_MODE') driveMode = kf.value;
      if (kf.command === 'SET_TERRAIN_MODE') terrainMode = kf.value;
      if (kf.command === 'SET_DIFF_LOCK') diffLock = Boolean(kf.value);
      if (kf.command === 'SET_AUTO_DRIVE') trans.setAutomaticDrive();
      if (kf.command === 'TOGGLE_FAULT') faults.push(kf.value);
      if (kf.command === 'TRIGGER_DPF_REGEN') aft.triggerActiveRegen();
      if (kf.throttle !== undefined) throttle = kf.throttle;
      if (kf.brake !== undefined) brake = kf.brake;
      if (kf.gradePct !== undefined) gradePct = kf.gradePct;
      if (kf.ambientTemp !== undefined) ambientTemp = kf.ambientTemp;
    }

    air.step(dt, { variantCfg: cfg, running, rpm, load: throttle, activeFaults: faults });
    aft.step(dt, { variantCfg: cfg, running, rpm, load: throttle, exhaustTemp: air.exhaustTemp, activeFaults: faults });
    eng.step({ variantCfg: cfg, running, rpm, driverLoad: throttle, boostBar: air.boostBar, derateFactor: aft.derateFactor });
    fuel.step(dt, { variantCfg: cfg, running, rpm, load: throttle, fuelFlowLph: eng.fuelFlowLph, liftPumpCmd: true, activeFaults: faults });
    const tr = trans.step(dt, { variantCfg: cfg, driveMode, throttle, clutchPedal: 0, autoClutch: true, engineRpm: rpm, speedKmh: dyn.speedKmh, wheelRotSpeed: dyn.wheelRotSpeed });
    const dr = drv.step({
      variantCfg: cfg,
      terrainCfg: terrain.getTerrainConfig(cfg, terrainMode),
      surfaces: terrain.getSurfaceFriction(cfg, terrainMode),
      engineNetTorqueNm: eng.netTorqueNm,
      torqueRatio: tr.torqueRatio,
      gearRatio: tr.gearRatio,
      clutchSlip: tr.clutchSlip,
      transType: 'AT',
      diffLockRear: diffLock,
      hdcEnabled: false,
      gradePct,
      speedMs: dyn.speedMs,
      speedKmh: dyn.speedKmh,
      wheelLoadsN: dyn.wheelLoadsN
    });
    dyn.step(dt, { variantCfg: cfg, totalTractiveForceN: dr.totalTractiveForceN, brakePedal: brake, gradePct });
    elec.step(dt, { variantCfg: cfg, rpm, running, starterCmd: false, coolantTempC: thm.coolantTemp, activeFaults: faults });
    thm.step(dt, { variantCfg: cfg, engineRunning: running, rpm, load: throttle, speedMs: dyn.speedMs, ambientTemp, activeFaults: faults });
    lub.step(dt, { variantCfg: cfg, rpm, load: throttle, coolantTemp: thm.coolantTemp, activeFaults: faults });

    assert.ok(Number.isFinite(dyn.speedKmh) && Number.isFinite(thm.coolantTemp), 'Simulation step produced NaN');

    const shadow = fleet.ingestTelemetry(fleet.primaryId, {
      schemaVersion: 3,
      seq: seq++,
      engineRunning: running,
      rpm,
      speedKmh: dyn.speedKmh,
      coolantTemp: thm.coolantTemp,
      oilPressureBar: lub.oilPressureBar,
      railPressureBar: fuel.railPressureBar,
      boostBar: air.boostBar,
      dpfSootPct: aft.dpfSootPct,
      batteryVoltage: elec.batteryVoltage,
      alternatorCurrent: elec.alternatorCurrent,
      activeFaults: faults
    }, 500000 + Math.round(t * 1000));
    for (const d of shadow.activeDTCs) dtcObserved.add(d.code);

    t += dt;
  }

  return Array.from(dtcObserved).sort();
}

test('Section 15 & Phase 3.11 Gate: Full 4-scenario CEO demo script runs 3 times consecutively without error', () => {
  const scenFiles = [
    '01_city_highway_modes.json',
    '02_offroad_4x4_sand_mud.json',
    '03_hill_climb_fan_overheat.json',
    '04_fuel_filter_dpf_regen.json'
  ].map((f) => JSON.parse(fs.readFileSync(path.resolve('scenarios', f), 'utf8')));

  const signatures = [];
  for (let run = 0; run < 3; run++) {
    const perScen = scenFiles.map((s) => executeScenarioHeadless(s));
    signatures.push(JSON.stringify(perScen));
    assert.ok(perScen[2].includes('P0480'), 'Scenario 03 must trigger P0480 deterministically');
  }
  assert.equal(signatures[0], signatures[1], 'Run 1 and Run 2 outputs must match deterministically');
  assert.equal(signatures[1], signatures[2], 'Run 2 and Run 3 outputs must match deterministically');
});

test('Section 17: Risks & Open Questions, unverified seed flags, and branding disclaimer integrity', () => {
  const oq = fs.readFileSync(path.resolve('OPEN_QUESTIONS.md'), 'utf8');
  const demoDoc = fs.readFileSync(path.resolve('DEMO_SCRIPT.md'), 'utf8');

  assert.match(oq, /No licensed Scorpio-N 3D asset/);
  assert.match(oq, /Inconsistent thresholds in v2\.3\.0 docs/);
  assert.match(demoDoc, /01_city_highway_modes\.json/);
  assert.match(demoDoc, /04_fuel_filter_dpf_regen\.json/);

  for (const v of Object.values(spec.variants)) {
    assert.equal(v.verified, false, 'Variant seeds must remain marked verified:false until OEM sign-off');
  }
  for (const c of dtcRegistry.codes) {
    assert.equal(c.verified, false, `DTC ${c.code} must remain marked verified:false until verified`);
  }
  assert.ok(branding.disclaimerFooter.includes('Concept demonstration'));
  assert.equal(branding.telemetryBadge, 'Simulated telemetry');
});
