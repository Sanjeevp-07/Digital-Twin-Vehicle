import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { FreezeFrameStore } from '../Digital Twin/server/freeze-frame.js';
import { DtcEngine } from '../Digital Twin/server/dtc-engine.js';
import { computeHealthIndex } from '../Digital Twin/server/health-engine.js';
import { computeRulMetrics } from '../Digital Twin/server/rul-engine.js';
import { createCloudBackend } from '../Digital Twin/server/cloud-backend.js';

const spec = JSON.parse(fs.readFileSync(path.resolve('shared/vehicle-spec.scorpio-n.json'), 'utf8'));
const dtcRegistry = JSON.parse(fs.readFileSync(path.resolve('shared/dtc-registry.json'), 'utf8'));

test('Phase 3.8: DtcEngine debounce lifecycle (PENDING -> CONFIRMED -> HISTORY) & 5s pre-trigger freeze frame', () => {
  const ffStore = new FreezeFrameStore(5000, 320);
  const dtcEngine = new DtcEngine(dtcRegistry, spec, ffStore);

  const t0 = 100000;
  // Feed 3s of healthy baseline samples into 5s pre-trigger ring buffer
  for (let i = 0; i < 6; i++) {
    dtcEngine.evaluate({
      engineRunning: true,
      rpm: 2100 + i * 50,
      speedKmh: 60,
      coolantTemp: 92 + i * 2,
      oilPressureBar: 3.5,
      railPressureBar: 900,
      liftPumpActive: true,
      batteryVoltage: 14.1,
      alternatorCurrent: 35,
      fuelLevelPct: 80,
      dpfSootPct: 14,
      dpfDeltaP: 6,
      transTemp: 75,
      brakeTempFront: 80,
      brakeTempRear: 70,
      activeFaults: []
    }, t0 + i * 500);
  }

  // Trigger P0217 (coolantTemp > 105, debounceMs = 1500) -> starts PENDING
  const triggerTs = t0 + 3500;
  const r1 = dtcEngine.evaluate({
    engineRunning: true,
    rpm: 2600,
    speedKmh: 72,
    coolantTemp: 112,
    fanState: 2,
    load: 0.85,
    oilPressureBar: 3.2,
    railPressureBar: 950,
    liftPumpActive: true,
    batteryVoltage: 14.1,
    alternatorCurrent: 35,
    fuelLevelPct: 80,
    activeFaults: []
  }, triggerTs);

  assert.equal(r1.pendingDTCs.some((d) => d.code === 'P0217' && d.state === 'PENDING'), true);
  assert.equal(r1.activeDTCs.some((d) => d.code === 'P0217'), false);

  // Sustained past 1500ms -> transitions to CONFIRMED with freeze frame + pre-trigger buffer
  const r2 = dtcEngine.evaluate({
    engineRunning: true,
    rpm: 2650,
    speedKmh: 74,
    coolantTemp: 114,
    fanState: 2,
    load: 0.88,
    oilPressureBar: 3.2,
    railPressureBar: 950,
    liftPumpActive: true,
    batteryVoltage: 14.1,
    alternatorCurrent: 35,
    fuelLevelPct: 80,
    activeFaults: []
  }, triggerTs + 1600);

  const confirmed = r2.activeDTCs.find((d) => d.code === 'P0217');
  assert.ok(confirmed, 'P0217 should be confirmed after debounceMs');
  assert.equal(confirmed.state, 'CONFIRMED');
  assert.equal(confirmed.freezeFrame.coolantTemp, 114);
  assert.ok(confirmed.freezeFrameMeta.preTriggerSamples.length >= 4);
  assert.ok(r2.dtcHistory.some((h) => h.code === 'P0217'));
});

test('Phase 3.8: All 36 DTC registry codes have deterministic predicate bindings', () => {
  assert.ok(dtcRegistry.codes.length >= 35);
  const dtcEngine = new DtcEngine(dtcRegistry, spec, new FreezeFrameStore());
  for (const def of dtcRegistry.codes) {
    assert.equal(typeof dtcEngine.predicates[def.code], 'function', `Missing predicate for ${def.code}`);
  }
});

test('Phase 3.8: Weighted health index & RUL confidence intervals', () => {
  const telemetry = {
    engineRunning: true,
    rpm: 2200,
    speedKmh: 70,
    coolantTemp: 112,
    oilPressureBar: 0.8,
    railPressureBar: 900,
    liftPumpActive: true,
    batteryVoltage: 12.2,
    exhaustTemp: 540,
    dpfSootPct: 50,
    filterRestriction: 0.3,
    odometerKm: 250,
    brakeTempFront: 340,
    brakeTempRear: 220,
    activeFaults: []
  };
  const dtcs = [{ code: 'P0217', severity: 'CRITICAL' }];
  const health = computeHealthIndex(telemetry, spec, dtcs);
  assert.equal(health.status, 'CRITICAL');
  assert.ok(health.cooling < 80);
  assert.ok(health.engine < 90);
  assert.ok(health.overall < 90);

  const rul = computeRulMetrics(telemetry, health);
  for (const metric of Object.values(rul)) {
    assert.ok(metric.confidenceLow <= metric.value, `${metric.label} low bound`);
    assert.ok(metric.value <= metric.confidenceHigh, `${metric.label} high bound`);
    assert.ok(metric.unit);
  }
});

test('Phase 3.8: REST API v1 contract test (/api/v1/vehicles, state, dtcs, health, rul, replay, report, spec, openapi)', async () => {
  process.env.DISABLE_WS_GATEWAY = '1';
  const { server, fleet } = createCloudBackend({ persistJsonl: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    // Ingest one frame to populate primary session replay
    fleet.ingestTelemetry(fleet.primaryId, { schemaVersion: 3, seq: 1, rpm: 1800, speedKmh: 45, engineRunning: true });

    const vehiclesRes = await fetch(`${base}/api/v1/vehicles`);
    assert.equal(vehiclesRes.status, 200);
    const vJson = await vehiclesRes.json();
    assert.ok(vJson.vehicles.length >= 3, 'Should expose >= 3 fleet vehicles');

    const vid = vJson.vehicles[0].vin;
    for (const ep of [
      `/api/v1/vehicles/${vid}/state`,
      `/api/v1/vehicles/${vid}/dtcs`,
      `/api/v1/vehicles/${vid}/health`,
      `/api/v1/vehicles/${vid}/rul`,
      `/api/v1/report/${vid}`,
      `/api/v1/sessions`,
      `/api/v1/spec`,
      `/api/v1/openapi.json`
    ]) {
      const r = await fetch(`${base}${ep}`);
      assert.equal(r.status, 200, `Expected 200 from ${ep}`);
    }

    const sessJson = await (await fetch(`${base}/api/v1/sessions`)).json();
    assert.ok(sessJson.sessions.length >= 1);
    const replayRes = await fetch(`${base}/api/v1/replay/${sessJson.sessions[0].id}`);
    assert.equal(replayRes.status, 200);
    const replayJson = await replayRes.json();
    assert.ok(replayJson.frames.length >= 1);

    const resetRes = await fetch(`${base}/api/v1/vehicles/${vid}/dtcs/reset`, { method: 'POST' });
    assert.equal(resetRes.status, 200);
  } finally {
    delete process.env.DISABLE_WS_GATEWAY;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Phase 3.9: Observatory Views 1..8 & strict monitoring-only compliance in Digital Twin', () => {
  const twinHtml = fs.readFileSync(path.resolve('Digital Twin/index.html'), 'utf8');
  const obsSrc = fs.readFileSync(path.resolve('Digital Twin/src/observatory-views.js'), 'utf8');

  assert.match(twinHtml, /Simulated telemetry/);
  assert.match(twinHtml, /twin-vehicle-select/);
  assert.match(twinHtml, /noc-nav/);
  assert.match(twinHtml, /btn-theme-toggle/);
  assert.doesNotMatch(twinHtml, /throttle-slider/);
  assert.doesNotMatch(twinHtml, /btn-engine-start/);

  for (const id of ['live', 'powertrain', 'fuel-air', 'electrical', 'thermal', 'driveline', 'diagnostics', 'health-rul']) {
    assert.match(obsSrc, new RegExp(`id:\\s*'${id}'`));
  }
});
