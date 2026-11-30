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
const flowGraph = JSON.parse(fs.readFileSync(path.resolve('shared/flow-graph.json'), 'utf8'));

function quantile(sorted, q) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
}

async function runRQ1() {
  delete process.env.DISABLE_WS_GATEWAY;
  const { server, gateway } = createCloudBackend({ persistJsonl: false });
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const { port } = server.address();

  const totalPackets = 10000;
  const latencies = [];
  let rxCount = 0;
  let twinWs;
  let vehWs;
  let sampleBytes = 0;

  try {
    twinWs = new WebSocket(`ws://127.0.0.1:${port}?role=twin`);
    await new Promise((res, rej) => { twinWs.once('open', res); twinWs.once('error', rej); });

    vehWs = new WebSocket(`ws://127.0.0.1:${port}?role=vehicle`);
    await new Promise((res, rej) => { vehWs.once('open', res); vehWs.once('error', rej); });

    const done = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`RQ1 timeout at ${rxCount}/${totalPackets}`)), 30000);
      twinWs.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'TELEMETRY_STREAM') {
          latencies.push(Math.max(0, performance.now() - (msg.payload.tPerf ?? performance.now())));
          rxCount++;
          if (rxCount >= totalPackets) {
            clearTimeout(timer);
            resolve();
          }
        }
      });
    });

    const startWall = performance.now();
    // Paced bursts (~4,000 pkt/s, >65x 60 Hz real rate) to measure gateway throughput cleanly below backpressure drop ceiling
    for (let seq = 1; seq <= totalPackets; seq++) {
      const frame = {
        schemaVersion: 3,
        seq,
        tSim: Number((seq * 0.016).toFixed(3)),
        tWall: Date.now(),
        tPerf: performance.now(),
        rpm: 1800 + (seq % 2000),
        speedKmh: 55 + (seq % 60),
        load: 0.55,
        boostBar: 1.15,
        coolantTemp: 89.5,
        oilPressureBar: 3.4,
        railPressureBar: 1120,
        batteryVoltage: 14.2,
        engineRunning: true
      };
      const payloadStr = JSON.stringify({ type: 'TELEMETRY_FRAME', payload: frame });
      if (seq === 1) sampleBytes = Buffer.byteLength(JSON.stringify(frame), 'utf8');
      vehWs.send(payloadStr);
      if (seq % 40 === 0) await new Promise((r) => setTimeout(r, 12));
    }

    await done;
    const totalMs = performance.now() - startWall;
    latencies.sort((a, b) => a - b);

    return {
      packetsSent: totalPackets,
      packetsReceived: rxCount,
      packetLossPct: Number((((totalPackets - rxCount) / totalPackets) * 100).toFixed(2)),
      throughputPktPerSec: Math.round(totalPackets / (totalMs / 1000)),
      payloadBytes: sampleBytes,
      latencyMs: {
        min: Number(latencies[0].toFixed(2)),
        p50: Number(quantile(latencies, 0.50).toFixed(2)),
        p95: Number(quantile(latencies, 0.95).toFixed(2)),
        p99: Number(quantile(latencies, 0.99).toFixed(2)),
        max: Number(latencies[latencies.length - 1].toFixed(2))
      }
    };
  } finally {
    if (twinWs) twinWs.terminate();
    if (vehWs) vehWs.terminate();
    gateway?.close?.();
    server.closeAllConnections?.();
    await new Promise((res) => server.close(res));
  }
}

function runRQ2() {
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

  const steps = 10000;
  const dt = 1 / 120;
  const heapStart = process.memoryUsage().heapUsed;
  const stepTimes = [];

  for (let i = 0; i < steps; i++) {
    const t0 = performance.now();
    air.step(dt, { variantCfg: cfg, running: true, rpm: 2200, load: 0.72, boostScale: 1.0 });
    aft.step(dt, { variantCfg: cfg, running: true, rpm: 2200, load: 0.72, exhaustTemp: air.exhaustTemp });
    eng.step({ variantCfg: cfg, running: true, rpm: 2200, driverLoad: 0.72, boostBar: air.boostBar, derateFactor: aft.derateFactor });
    fuel.step(dt, { variantCfg: cfg, running: true, rpm: 2200, load: 0.72, fuelFlowLph: eng.fuelFlowLph, liftPumpCmd: true });
    const tr = trans.step(dt, { variantCfg: cfg, driveMode: 'ZAP', throttle: 0.72, clutchPedal: 0, autoClutch: true, engineRpm: 2200, speedKmh: dyn.speedKmh, wheelRotSpeed: dyn.wheelRotSpeed });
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
      gradePct: 0,
      speedMs: dyn.speedMs,
      speedKmh: dyn.speedKmh,
      wheelLoadsN: dyn.wheelLoadsN
    });
    dyn.step(dt, { variantCfg: cfg, totalTractiveForceN: d4.totalTractiveForceN, brakePedal: 0 });
    elec.step(dt, { variantCfg: cfg, rpm: 2200, running: true, starterCmd: false, coolantTempC: thm.coolantTemp });
    thm.step(dt, { variantCfg: cfg, engineRunning: true, rpm: 2200, load: 0.72, speedMs: dyn.speedMs, ambientTemp: 30 });
    lub.step(dt, { variantCfg: cfg, rpm: 2200, load: 0.72, coolantTemp: thm.coolantTemp });
    stepTimes.push(performance.now() - t0);
  }

  const heapGrowthMb = Number(((process.memoryUsage().heapUsed - heapStart) / 1048576).toFixed(2));
  stepTimes.sort((a, b) => a - b);
  const avgMs = stepTimes.reduce((s, v) => s + v, 0) / stepTimes.length;

  return {
    odeSteps: steps,
    simulatedSeconds: Number((steps * dt).toFixed(1)),
    avgStepMs: Number(avgMs.toFixed(4)),
    p95StepMs: Number(quantile(stepTimes, 0.95).toFixed(4)),
    heapGrowthMb,
    qualityTierCaps: flowGraph.qualityTiers
  };
}

function runRQ3AndRQ4() {
  process.env.DISABLE_WS_GATEWAY = '1';
  const { fleet } = createCloudBackend({ persistJsonl: false });
  const vid = fleet.primaryId;

  // RQ3: Inject cooling fan relay failure -> overheat + alternator failure + DPF soot
  fleet.ingestTelemetry(vid, { schemaVersion: 3, seq: 1, engineRunning: true, rpm: 2600, coolantTemp: 112, alternatorCurrent: 0, batteryVoltage: 11.2, dpfSootPct: 88, activeFaults: ['fan_relay_open', 'alternator_fail'] }, 10000);
  const shadow = fleet.ingestTelemetry(vid, { schemaVersion: 3, seq: 2, engineRunning: true, rpm: 2650, coolantTemp: 114, alternatorCurrent: 0, batteryVoltage: 11.1, dpfSootPct: 89, activeFaults: ['fan_relay_open', 'alternator_fail'] }, 13500);

  // RQ4: 4XPLOR 4L torque gain vs 2H + split-mu diff lock
  const cfg = spec.variants.diesel_at_4x4;
  const terrain = new TerrainModesSim(spec);
  const drv = new Driveline4x4Sim(spec);
  const splitSurfaces = terrain.getSurfaceFriction(cfg, '2H_NORMAL', ['split_mu_surface']);
  const high2 = drv.step({
    variantCfg: cfg,
    terrainCfg: terrain.getTerrainConfig(cfg, '2H_NORMAL'),
    surfaces: splitSurfaces,
    engineNetTorqueNm: 350,
    torqueRatio: 1.0,
    gearRatio: 3.6,
    clutchSlip: 0,
    transType: 'AT',
    diffLockRear: false,
    hdcEnabled: false,
    gradePct: 0,
    speedMs: 5,
    speedKmh: 18,
    wheelLoadsN: [5200, 5200, 5400, 5400]
  });
  const low4Locked = drv.step({
    variantCfg: cfg,
    terrainCfg: terrain.getTerrainConfig(cfg, '4L_MUD'),
    surfaces: terrain.getSurfaceFriction(cfg, '4L_MUD', ['split_mu_surface']),
    engineNetTorqueNm: 350,
    torqueRatio: 1.0,
    gearRatio: 3.6,
    clutchSlip: 0,
    transType: 'AT',
    diffLockRear: true,
    hdcEnabled: false,
    gradePct: 0,
    speedMs: 5,
    speedKmh: 18,
    wheelLoadsN: [5200, 5200, 5400, 5400]
  });

  delete process.env.DISABLE_WS_GATEWAY;
  return {
    rq3FaultFidelity: {
      detectedCodes: shadow.activeDTCs.map((d) => d.code),
      healthOverallDegraded: shadow.health.overall,
      freezeFrameCapturedCount: shadow.activeDTCs.filter((d) => Object.keys(d.freezeFrame || {}).length > 0).length
    },
    rq4Driveline4x4: {
      tractiveForce2H_N: Math.round(high2.totalTractiveForceN),
      tractiveForce4LLocked_N: Math.round(low4Locked.totalTractiveForceN),
      unlockedRearSlipDeltaKmh: Number(Math.abs(high2.wheelSpeedKmh[2] - high2.wheelSpeedKmh[3]).toFixed(2)),
      lockedRearSlipDeltaKmh: Number(Math.abs(low4Locked.wheelSpeedKmh[2] - low4Locked.wheelSpeedKmh[3]).toFixed(2))
    }
  };
}

async function main() {
  const rq1 = await runRQ1();
  const rq2 = runRQ2();
  const rq34 = runRQ3AndRQ4();

  const report = {
    generatedAt: new Date().toISOString(),
    note: 'Section 16 Journal Paper Evaluation Results (Simulated Benchmarks)',
    rq1,
    rq2,
    ...rq34
  };

  fs.writeFileSync(path.resolve('calibration/rq-benchmark-results.json'), JSON.stringify(report, null, 2), 'utf8');

  const md = `# Section 16 Journal Benchmark Results (RQ1–RQ4)

Generated: ${report.generatedAt}

## RQ1: Telemetry Latency & Loss (10,000 Live WebSocket Packets)
- **Packets Sent / Received:** ${rq1.packetsSent} / ${rq1.packetsReceived} (${rq1.packetLossPct}% loss)
- **Throughput:** ${rq1.throughputPktPerSec} pkt/s
- **Payload Size:** ${rq1.payloadBytes} bytes (< 4096 B budget)
- **Latency (ms):** min ${rq1.latencyMs.min}, p50 ${rq1.latencyMs.p50}, p95 ${rq1.latencyMs.p95}, p99 ${rq1.latencyMs.p99}, max ${rq1.latencyMs.max}

## RQ2: 120 Hz Physics CPU Cost & Particle Quality Tier Caps
- **ODE Steps:** ${rq2.odeSteps} (${rq2.simulatedSeconds}s sim time)
- **Avg / p95 CPU Step:** ${rq2.avgStepMs} ms / ${rq2.p95StepMs} ms (< 2.0 ms budget)
- **Heap Delta:** ${rq2.heapGrowthMb} MB (< 50 MB/hr budget)
- **Particle Caps:** Low=${rq2.qualityTierCaps.Low.maxTotalParticles}, Medium=${rq2.qualityTierCaps.Medium.maxTotalParticles}, High=${rq2.qualityTierCaps.High.maxTotalParticles}

## RQ3: Fault-Injection Fidelity
- **Detected DTCs:** ${rq34.rq3FaultFidelity.detectedCodes.join(', ')}
- **Health Index Score:** ${rq34.rq3FaultFidelity.healthOverallDegraded}%
- **Freeze Frames Captured:** ${rq34.rq3FaultFidelity.freezeFrameCapturedCount}/${rq34.rq3FaultFidelity.detectedCodes.length}

## RQ4: 4XPLOR Driveline & Diff-Lock Validation
- **2H Open Diff Tractive Force:** ${rq34.rq4Driveline4x4.tractiveForce2H_N} N (Rear L/R delta: ${rq34.rq4Driveline4x4.unlockedRearSlipDeltaKmh} km/h)
- **4L Locked Diff Tractive Force:** ${rq34.rq4Driveline4x4.tractiveForce4LLocked_N} N (Rear L/R delta: ${rq34.rq4Driveline4x4.lockedRearSlipDeltaKmh} km/h)
`;
  fs.writeFileSync(path.resolve('calibration/rq-benchmark-summary.md'), md, 'utf8');
  console.log(md);
}

main();
