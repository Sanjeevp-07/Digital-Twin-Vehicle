import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { INJECTABLE_FAULTS } from '../src/sim/fault-injector.js';
import { createCloudBackend } from '../Digital Twin/server/cloud-backend.js';

const i18n = JSON.parse(fs.readFileSync(path.resolve('shared/i18n.json'), 'utf8'));
const faultIds = new Set(INJECTABLE_FAULTS.map((f) => f.id));

test('Phase 3.11: All 4 stored executive demo scenarios are valid and reference known fault IDs', () => {
  const files = [
    '01_city_highway_modes.json',
    '02_offroad_4x4_sand_mud.json',
    '03_hill_climb_fan_overheat.json',
    '04_fuel_filter_dpf_regen.json'
  ];
  for (const fname of files) {
    const sc = JSON.parse(fs.readFileSync(path.resolve('scenarios', fname), 'utf8'));
    assert.ok(sc.id && sc.name && sc.durationS > 0, `Invalid metadata in ${fname}`);
    let lastT = -1;
    for (const kf of sc.keyframes) {
      assert.ok(kf.atS >= lastT && kf.atS <= sc.durationS, `Invalid keyframe timestamp in ${fname}`);
      lastT = kf.atS;
      if (kf.command === 'TOGGLE_FAULT') {
        assert.ok(faultIds.has(kf.value), `Unknown fault ID ${kf.value} in ${fname}`);
      }
    }
  }
});

test('Phase 3.10: Session replay preserves fault incidents identically & report generates in < 5s', async () => {
  process.env.DISABLE_WS_GATEWAY = '1';
  const { server, fleet, replayStore } = createCloudBackend({ persistJsonl: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const vid = fleet.primaryId;

    // Record a deterministic sequence with overheat fault (debounce 1000ms -> PENDING at t+1s, CONFIRMED at t+2.1s)
    const frames = [
      { schemaVersion: 3, seq: 101, rpm: 2200, speedKmh: 55, coolantTemp: 94, engineRunning: true, activeFaults: [] },
      { schemaVersion: 3, seq: 102, rpm: 2600, speedKmh: 62, coolantTemp: 112, engineRunning: true, activeFaults: ['fan_relay_open'] },
      { schemaVersion: 3, seq: 103, rpm: 2600, speedKmh: 62, coolantTemp: 113, engineRunning: true, activeFaults: ['fan_relay_open'] }
    ];
    fleet.ingestTelemetry(vid, frames[0], 200000);
    fleet.ingestTelemetry(vid, frames[1], 201000);
    fleet.ingestTelemetry(vid, frames[2], 202100);

    const sessions = replayStore.listSessions();
    assert.ok(sessions.length >= 1);
    const replay = replayStore.getReplay(sessions[sessions.length - 1].id);
    assert.equal(replay.frames[2].seq, 103);
    assert.ok(replay.frames[2].activeDtcCodes.includes('P0480'));

    // Measure executive report latency budget (< 5000ms) & telemetry payload budget (< 4096B)
    const tStart = performance.now();
    const repRes = await fetch(`${base}/api/v1/report/${vid}`);
    const elapsedMs = performance.now() - tStart;
    assert.equal(repRes.status, 200);
    assert.ok(elapsedMs < 5000, `Report latency ${elapsedMs}ms exceeded 5s budget`);

    const frameBytes = Buffer.byteLength(JSON.stringify(frames[1]), 'utf8');
    assert.ok(frameBytes < 4096, `Telemetry payload ${frameBytes}B exceeded 4 KB budget`);
  } finally {
    delete process.env.DISABLE_WS_GATEWAY;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Phase 3.10 & 3.11: Views 9..11, Design System tokens, i18n, and Presentation Chrome present', () => {
  const obsSrc = fs.readFileSync(path.resolve('Digital Twin/src/observatory-views.js'), 'utf8');
  const simHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const tokensCss = fs.readFileSync(path.resolve('shared/tokens.css'), 'utf8');

  for (const id of ['fleet', 'replay', 'reports']) {
    assert.match(obsSrc, new RegExp(`id:\\s*'${id}'`));
  }
  assert.ok(i18n.locales.en && i18n.locales.hi);
  assert.match(tokensCss, /--dt-crimson/);
  assert.match(simHtml, /sim-loading-screen/);
  assert.match(simHtml, /scenario-player-bar/);
  assert.match(simHtml, /btn-kiosk-mode/);
  assert.match(simHtml, /btn-auto-orbit/);
});
