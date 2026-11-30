import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from '../Digital Twin/node_modules/ws/wrapper.mjs';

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
const schemaV3 = JSON.parse(fs.readFileSync(path.resolve('shared/telemetry-schema.v3.json'), 'utf8'));
const flowGraph = JSON.parse(fs.readFileSync(path.resolve('shared/flow-graph.json'), 'utf8'));

test('Section 16 RQ1: Live WebSocket telemetry latency (< 40 ms p95) and 0% packet loss over 100 packets', async () => {
  delete process.env.DISABLE_WS_GATEWAY;
  const { server, gateway } = createCloudBackend({ persistJsonl: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const { port } = server.address();
  const latencies = [];
  const receivedSeqs = [];
  let twinWs;
  let vehWs;

  try {
    twinWs = new WebSocket(`ws://127.0.0.1:${port}?role=twin`);
    await new Promise((res, rej) => {
      twinWs.once('open', res);
      twinWs.once('error', rej);
    });

    vehWs = new WebSocket(`ws://127.0.0.1:${port}?role=vehicle`);
    await new Promise((res, rej) => {
      vehWs.once('open', res);
      vehWs.once('error', rej);
    });

    const doneAll = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Timed out after receiving ${receivedSeqs.length}/100 packets`)), 3000);
      twinWs.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'TELEMETRY_STREAM') {
          const dtMs = Date.now() - (msg.payload.tWall || Date.now());
          latencies.push(Math.max(0, dtMs));
          receivedSeqs.push(msg.payload.seq);
          if (receivedSeqs.length >= 100) {
            clearTimeout(timeout);
            resolve();
          }
        }
      });
    });

    for (let seq = 1; seq <= 100; seq++) {
      vehWs.send(JSON.stringify({
        type: 'TELEMETRY_FRAME',
        payload: {
          schemaVersion: 3,
          seq,
          tSim: Number((seq * 0.016).toFixed(3)),
          tWall: Date.now(),
          rpm: 1500 + seq * 10,
          speedKmh: 40 + seq * 0.2,
          engineRunning: true
        }
      }));
    }

    await doneAll;

    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(latencies.length * 0.95)];
    assert.equal(receivedSeqs.length, 100);
    assert.equal(receivedSeqs[0], 1);
    assert.equal(receivedSeqs[99], 100);
    assert.ok(p95 < 40, `Expected WebSocket p95 latency < 40ms, measured ${p95}ms`);
  } finally {
    if (twinWs) twinWs.terminate();
    if (vehWs) vehWs.terminate();
    gateway?.close?.();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Section 16 RQ2 & Budgets: Full 120 Hz ODE step stays < 2.0 ms/step and flow tier caps hold', () => {
  const cfg = spec.variants.diesel_at_4x4;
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

  trans.setAutomaticDrive();
  let rpm = 2100;
  const dt = 1 / 120;
  const tStart = performance.now();

  for (let i = 0; i < 600; i++) {
    air.step(dt, { variantCfg: cfg, running: true, rpm, load: 0.75, boostScale: 1.0 });
    aft.step(dt, { variantCfg: cfg, running: true, rpm, load: 0.75, exhaustTemp: air.exhaustTemp });
    eng.step({ variantCfg: cfg, running: true, rpm, driverLoad: 0.75, boostBar: air.boostBar, derateFactor: aft.derateFactor });
    fuel.step(dt, { variantCfg: cfg, running: true, rpm, load: 0.75, fuelFlowLph: eng.fuelFlowLph, liftPumpCmd: true });
    const tr = trans.step(dt, { variantCfg: cfg, driveMode: 'ZAP', throttle: 0.75, clutchPedal: 0, autoClutch: true, engineRpm: rpm, speedKmh: dyn.speedKmh, wheelRotSpeed: dyn.wheelRotSpeed });
    const d4 = drv.step({
      variantCfg: cfg,
      terrainCfg: terrain.getTerrainConfig(cfg, '2H_NORMAL'),
      surfaces: terrain.getSurfaceFriction(cfg, '2H_NORMAL'),
      engineNetTorqueNm: eng.netTorqueNm,
      torqueRatio: tr.torqueRatio,
      gearRatio: tr.gearRatio,
      clutchSlip: tr.clutchSlip,
      transType: 'AT',
      diffLockRear: false,
      hdcEnabled: false,
      gradePct: 2,
      speedMs: dyn.speedMs,
      speedKmh: dyn.speedKmh,
      wheelLoadsN: dyn.wheelLoadsN
    });
    dyn.step(dt, { variantCfg: cfg, totalTractiveForceN: d4.totalTractiveForceN, brakePedal: 0, gradePct: 2 });
    elec.step(dt, { variantCfg: cfg, rpm, running: true, starterCmd: false, coolantTempC: thm.coolantTemp });
    thm.step(dt, { variantCfg: cfg, engineRunning: true, rpm, load: 0.75, speedMs: dyn.speedMs, ambientTemp: 32 });
    lub.step(dt, { variantCfg: cfg, rpm, load: 0.75, coolantTemp: thm.coolantTemp });
  }

  const totalMs = performance.now() - tStart;
  const perStepMs = totalMs / 600;
  assert.ok(perStepMs < 2.0, `Expected 120Hz step < 2.0ms, measured ${perStepMs.toFixed(4)}ms`);
  assert.ok(Object.keys(schemaV3.channels).length >= 60);
  assert.equal(flowGraph.qualityTiers.Low.maxTotalParticles, 160);
  assert.equal(flowGraph.qualityTiers.High.maxTotalParticles, 540);
});

test('Section 14 Gate & Section 13: Zero-install runners present & Digital Twin clean separation', () => {
  for (const f of ['START.bat', 'Run_Without_Node.bat', 'standalone_server.js', 'start.sh', 'EXECUTIVE_SUMMARY.md', 'ARCHITECTURE.md', 'API.md', 'FAULTS.md', 'ASSET_GUIDE.md']) {
    assert.ok(fs.existsSync(path.resolve(f)), `Missing required deliverable: ${f}`);
  }
  const twinFiles = ['Digital Twin/index.html', 'Digital Twin/src/main.js', 'Digital Twin/src/observatory-views.js', 'Digital Twin/src/twin-3d.js', 'Digital Twin/src/charts.js', 'Digital Twin/src/diagnostics.js'];
  for (const tf of twinFiles) {
    const content = fs.readFileSync(path.resolve(tf), 'utf8');
    assert.doesNotMatch(content, /\.\.\/\.\.\/src\//, `Violation: ${tf} imports from simulator src/`);
  }
});
