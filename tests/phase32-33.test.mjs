import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { EngineSim } from '../src/sim/engine.js';
import { AirExhaustSim } from '../src/sim/air-exhaust.js';
import { FuelSystemSim } from '../src/sim/fuel-system.js';
import { AftertreatmentSim } from '../src/sim/aftertreatment.js';
import { TerrainModesSim } from '../src/sim/terrain-modes.js';
import { TransmissionSim } from '../src/sim/transmission.js';
import { Driveline4x4Sim } from '../src/sim/driveline-4x4.js';
import { VehicleDynamicsSim } from '../src/sim/vehicle-dynamics.js';

const spec = JSON.parse(fs.readFileSync(path.resolve('shared/vehicle-spec.scorpio-n.json'), 'utf8'));
const curves = JSON.parse(fs.readFileSync(path.resolve('calibration/scorpio-n-seed-curves.json'), 'utf8'));
const dieselCfg = spec.variants.diesel_at_4x4;
const petrolCfg = spec.variants.petrol_at_4x2;

test('Phase 3.2: 2D torque map, BSFC fuel rate, and rev limiter fuel cut', () => {
  const eng = new EngineSim(spec, curves);

  // Peak torque band at 2250 RPM, full load
  eng.step({ variantCfg: dieselCfg, running: true, rpm: 2250, driverLoad: 1.0, boostBar: 1.5 });
  assert.ok(eng.indicatedTorqueNm >= 395 && eng.indicatedTorqueNm <= 405, `Expected ~400 Nm indicated, got ${eng.indicatedTorqueNm}`);
  assert.ok(eng.netTorqueNm < eng.indicatedTorqueNm, 'Friction and accessories must reduce net torque');
  assert.ok(eng.fuelFlowLph > 10 && eng.mgPerCycle > 10, 'BSFC should produce positive fuel flow');

  // Part load reduces torque
  const fullNet = eng.netTorqueNm;
  eng.step({ variantCfg: dieselCfg, running: true, rpm: 2250, driverLoad: 0.25, boostBar: 0.5 });
  assert.ok(eng.netTorqueNm < fullNet * 0.5, '25% load should yield <50% torque');

  // Rev limiter cuts fuel and torque
  eng.step({ variantCfg: dieselCfg, running: true, rpm: dieselCfg.redlineRpm - 10, driverLoad: 1.0, boostBar: 1.0 });
  assert.equal(eng.revLimiterActive, true);
  assert.equal(eng.fuelFlowLph, 0);
  assert.equal(eng.netTorqueNm, 0);
});

test('Phase 3.2: Turbo boost lag is slower at low RPM than high RPM and tracks target', () => {
  const airLow = new AirExhaustSim(spec, curves);
  const airHigh = new AirExhaustSim(spec, curves);

  for (let i = 0; i < 30; i++) {
    airLow.step(0.01, { variantCfg: dieselCfg, running: true, rpm: 1100, load: 1.0 });
    airHigh.step(0.01, { variantCfg: dieselCfg, running: true, rpm: 3200, load: 1.0 });
  }
  assert.ok(airHigh.boostBar > airLow.boostBar, 'High RPM should spool faster than low RPM');

  // Steady-state convergence
  for (let i = 0; i < 300; i++) {
    airHigh.step(0.02, { variantCfg: dieselCfg, running: true, rpm: 2500, load: 1.0 });
  }
  assert.ok(Math.abs(airHigh.boostBar - airHigh.boostTarget) < 0.05, 'Boost should converge to target');

  // Overboost fault
  airHigh.step(0.5, { variantCfg: dieselCfg, running: true, rpm: 2500, load: 1.0, activeFaults: ['overboost'] });
  assert.ok(airHigh.boostTarget > 1.85, 'Overboost fault should push boost target above 1.85 bar');
});

test('Phase 3.2: Common-rail pressure closed-loop tracking and clogged filter fault', () => {
  const fuel = new FuelSystemSim(spec, curves);
  for (let i = 0; i < 200; i++) {
    fuel.step(0.01, { variantCfg: dieselCfg, running: true, rpm: 2400, load: 0.8, fuelFlowLph: 18 });
  }
  assert.ok(fuel.railPressureBar > 700, `Expected high CRDi rail pressure, got ${fuel.railPressureBar}`);
  assert.ok(Math.abs(fuel.railPressureBar - fuel.railTargetBar) < 120, 'Rail pressure should track target');

  // Petrol GDI operates at lower pressure band than diesel CRDi
  const petrolFuel = new FuelSystemSim(spec, curves);
  for (let i = 0; i < 200; i++) {
    petrolFuel.step(0.01, { variantCfg: petrolCfg, running: true, rpm: 3000, load: 0.8, fuelFlowLph: 20 });
  }
  assert.ok(petrolFuel.railPressureBar < 300 && petrolFuel.railPressureBar > 90);

  // Weak pump + rail leak drops pressure
  const healthyP = fuel.railPressureBar;
  for (let i = 0; i < 150; i++) {
    fuel.step(0.01, { variantCfg: dieselCfg, running: true, rpm: 2400, load: 0.8, fuelFlowLph: 18, activeFaults: ['weak_pump', 'rail_leak'] });
  }
  assert.ok(fuel.railPressureBar < healthyP * 0.7, 'Weak pump + rail leak should drop rail pressure');
});

test('Phase 3.2: DPF soot accumulation, active regeneration, and clogged power derate', () => {
  const dpf = new AftertreatmentSim(spec);
  dpf.sootGrams = dpf.maxSootGrams * 0.92;
  dpf.step(0.1, { variantCfg: dieselCfg, running: true, rpm: 2500, load: 0.8, exhaustTemp: 300, activeFaults: ['dpf_clogged'] });
  assert.ok(dpf.dpfDeltaP > 30, 'Clogged DPF should raise backpressure');
  assert.ok(dpf.derateFactor < 0.75, 'Clogged DPF should derate engine power');

  // Active regen clears soot
  dpf.triggerActiveRegen();
  const initialSoot = dpf.sootGrams;
  for (let i = 0; i < 200; i++) {
    dpf.step(0.1, { variantCfg: dieselCfg, running: true, rpm: 2500, load: 0.5, exhaustTemp: 620, activeFaults: [] });
  }
  assert.ok(dpf.sootGrams < initialSoot * 0.4, 'Active regeneration should burn off DPF soot');
});

test('Phase 3.3: AT shift schedule per drive mode, torque converter multiplication, and lock-up', () => {
  const transZip = new TransmissionSim(spec, curves);
  const transZoom = new TransmissionSim(spec, curves);
  transZip.setAutomaticDrive();
  transZoom.setAutomaticDrive();

  // At 28 km/h and 40% throttle: ZIP shifts up earlier than ZOOM
  for (let i = 0; i < 10; i++) {
    transZip.step(0.5, { variantCfg: dieselCfg, driveMode: 'ZIP', throttle: 0.4, clutchPedal: 0, autoClutch: true, engineRpm: 2200, speedKmh: 28, wheelRotSpeed: 20 });
    transZoom.step(0.5, { variantCfg: dieselCfg, driveMode: 'ZOOM', throttle: 0.4, clutchPedal: 0, autoClutch: true, engineRpm: 2200, speedKmh: 28, wheelRotSpeed: 20 });
  }
  assert.ok(transZip.gear >= transZoom.gear, 'ZIP mode should upshift at lower speed than ZOOM');

  // Stall torque converter multiplication (SR ~ 0)
  const stall = transZoom.step(0.05, { variantCfg: dieselCfg, driveMode: 'ZAP', throttle: 1.0, clutchPedal: 0, autoClutch: true, engineRpm: 2000, speedKmh: 0, wheelRotSpeed: 0 });
  assert.ok(stall.torqueRatio > 1.8 && !stall.convLockup, 'Torque converter should multiply torque at stall');

  // Lock-up in 4th gear at 65 km/h
  transZoom.shiftGear(4, false);
  const cruise = transZoom.step(0.05, { variantCfg: dieselCfg, driveMode: 'ZAP', throttle: 0.35, clutchPedal: 0, autoClutch: true, engineRpm: 1900, speedKmh: 65, wheelRotSpeed: 47.3 });
  assert.equal(cruise.convLockup, true);
  assert.equal(cruise.torqueRatio, 1.0);
});

test('Phase 3.3: 4L multiplies torque and caps speed; locked rear diff equalises rear wheels on split-mu', () => {
  const terrainSim = new TerrainModesSim(spec);
  const driveline = new Driveline4x4Sim(spec);
  const wheelLoads = [5200, 5200, 5200, 5200];

  // Compare 2H vs 4L torque at low speed
  const out2H = driveline.step({
    variantCfg: dieselCfg,
    terrainCfg: terrainSim.getTerrainConfig(dieselCfg, '2H_NORMAL'),
    surfaces: terrainSim.getSurfaceFriction(dieselCfg, '2H_NORMAL'),
    engineNetTorqueNm: 350,
    torqueRatio: 1.0,
    gearRatio: 3.60,
    clutchSlip: 0,
    transType: 'AT',
    diffLockRear: false,
    hdcEnabled: false,
    gradePct: 0,
    speedMs: 3,
    speedKmh: 10.8,
    wheelLoadsN: wheelLoads
  });

  const out4L = driveline.step({
    variantCfg: dieselCfg,
    terrainCfg: terrainSim.getTerrainConfig(dieselCfg, '4L_MUD'),
    surfaces: terrainSim.getSurfaceFriction(dieselCfg, '2H_NORMAL'),
    engineNetTorqueNm: 350,
    torqueRatio: 1.0,
    gearRatio: 3.60,
    clutchSlip: 0,
    transType: 'AT',
    diffLockRear: false,
    hdcEnabled: false,
    gradePct: 0,
    speedMs: 3,
    speedKmh: 10.8,
    wheelLoadsN: wheelLoads
  });

  const total2H = out2H.frontTorqueNm + out2H.rearTorqueNm;
  const total4L = out4L.frontTorqueNm + out4L.rearTorqueNm;
  assert.ok(Math.abs((total4L / total2H) - 2.48) < 0.05, `4L must multiply torque by ~2.48x, got ${total4L / total2H}`);

  // 4L caps torque above 45 km/h
  const out4LCapped = driveline.step({
    variantCfg: dieselCfg,
    terrainCfg: terrainSim.getTerrainConfig(dieselCfg, '4L_MUD'),
    surfaces: terrainSim.getSurfaceFriction(dieselCfg, '2H_NORMAL'),
    engineNetTorqueNm: 350,
    torqueRatio: 1.0,
    gearRatio: 1.0,
    clutchSlip: 0,
    transType: 'AT',
    diffLockRear: false,
    hdcEnabled: false,
    gradePct: 0,
    speedMs: 13.6,
    speedKmh: 49,
    wheelLoadsN: wheelLoads
  });
  assert.equal(out4LCapped.totalTractiveForceN, 0, '4L top speed cap must cut tractive force above 45 km/h');

  // Split-friction test (mu_L = 0.15, mu_R = 0.90)
  const splitSurfaces = terrainSim.getSurfaceFriction(dieselCfg, '2H_NORMAL', ['split_mu_surface']);
  const openSplit = driveline.step({
    variantCfg: dieselCfg,
    terrainCfg: terrainSim.getTerrainConfig(dieselCfg, '2H_NORMAL'),
    surfaces: splitSurfaces,
    engineNetTorqueNm: 350,
    torqueRatio: 1.0,
    gearRatio: 3.60,
    clutchSlip: 0,
    transType: 'AT',
    diffLockRear: false,
    hdcEnabled: false,
    gradePct: 0,
    speedMs: 5,
    speedKmh: 18,
    wheelLoadsN: wheelLoads
  });
  assert.ok(openSplit.wheelSpeedKmh[2] > openSplit.wheelSpeedKmh[3], 'Unlocked diff spins low-grip left rear wheel faster');

  const lockedSplit = driveline.step({
    variantCfg: dieselCfg,
    terrainCfg: terrainSim.getTerrainConfig(dieselCfg, '2H_NORMAL'),
    surfaces: splitSurfaces,
    engineNetTorqueNm: 350,
    torqueRatio: 1.0,
    gearRatio: 3.60,
    clutchSlip: 0,
    transType: 'AT',
    diffLockRear: true,
    hdcEnabled: false,
    gradePct: 0,
    speedMs: 5,
    speedKmh: 18,
    wheelLoadsN: wheelLoads
  });
  assert.equal(lockedSplit.wheelSpeedKmh[2], lockedSplit.wheelSpeedKmh[3], 'Locked rear diff must equalise RL and RR wheel speeds');
  assert.ok(lockedSplit.totalTractiveForceN > openSplit.totalTractiveForceN, 'Locked diff must deliver more traction on split-mu');
});

test('Phase 3.2/3.3 Integration: Full-throttle 0-100 km/h launch falls in plausible Scorpio-N band', () => {
  const eng = new EngineSim(spec, curves);
  const air = new AirExhaustSim(spec, curves);
  const dpf = new AftertreatmentSim(spec);
  const terrain = new TerrainModesSim(spec);
  const trans = new TransmissionSim(spec, curves);
  const driveline = new Driveline4x4Sim(spec);
  const dyn = new VehicleDynamicsSim(spec);

  trans.setAutomaticDrive();
  let rpm = dieselCfg.idleRpm;
  let t = 0;
  let timeTo100 = null;
  const dt = 1 / 60;

  while (t < 25) {
    t += dt;
    air.step(dt, { variantCfg: dieselCfg, running: true, rpm, load: 1.0, boostScale: 1.0 });
    dpf.step(dt, { variantCfg: dieselCfg, running: true, rpm, load: 1.0, exhaustTemp: air.exhaustTemp });
    eng.step({ variantCfg: dieselCfg, running: true, rpm, driverLoad: 1.0, boostBar: air.boostBar, derateFactor: dpf.derateFactor });

    const trOut = trans.step(dt, { variantCfg: dieselCfg, driveMode: 'ZOOM', throttle: 1.0, clutchPedal: 0, autoClutch: true, engineRpm: rpm, speedKmh: dyn.speedKmh, wheelRotSpeed: dyn.wheelRotSpeed });
    const drOut = driveline.step({
      variantCfg: dieselCfg,
      terrainCfg: terrain.getTerrainConfig(dieselCfg, '2H_NORMAL'),
      surfaces: terrain.getSurfaceFriction(dieselCfg, '2H_NORMAL'),
      engineNetTorqueNm: eng.netTorqueNm,
      torqueRatio: trOut.torqueRatio,
      gearRatio: trOut.gearRatio,
      clutchSlip: trOut.clutchSlip,
      transType: 'AT',
      diffLockRear: false,
      hdcEnabled: false,
      gradePct: 0,
      speedMs: dyn.speedMs,
      speedKmh: dyn.speedKmh,
      wheelLoadsN: dyn.wheelLoadsN
    });
    dyn.step(dt, { variantCfg: dieselCfg, totalTractiveForceN: drOut.totalTractiveForceN, brakePedal: 0 });
    const wheelRpm = Math.abs(dyn.wheelRotSpeed * trOut.totalRatio * (60 / (2 * Math.PI)));
    rpm = Math.min(dieselCfg.redlineRpm, Math.max(dieselCfg.idleRpm + 900, wheelRpm));

    if (dyn.speedKmh >= 100 && timeTo100 === null) {
      timeTo100 = t;
      break;
    }
  }

  assert.ok(timeTo100 !== null && timeTo100 >= 7.5 && timeTo100 <= 16.5, `Expected plausible Scorpio-N 0-100 km/h (7.5-16.5s), got ${timeTo100}`);
});
