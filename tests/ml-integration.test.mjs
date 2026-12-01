import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from '../Digital Twin/node_modules/ws/wrapper.mjs';
import { createCloudBackend } from '../Digital Twin/server/cloud-backend.js';

test('ML Diagnostics Client: non-blocking telemetry integration, REST endpoints, WS broadcast & early warning', async () => {
  // Spin up lightweight HTTP server simulating the Python ML Sidecar (/health, /metadata, /predict)
  const mlServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/health') {
        res.end(JSON.stringify({ status: 'READY', model_loaded: true, load_time_s: 0.1 }));
        return;
      }
      if (req.url === '/metadata') {
        res.end(JSON.stringify({
          model_name: 'RandomForest_Tuned',
          sklearn_version: '1.6.1',
          test_metrics: { roc_auc: 0.961, recall_faulty: 0.9892 },
          feature_importances: { MAF: 0.1101, MAP: 0.0693 }
        }));
        return;
      }
      if (req.url === '/predict' && req.method === 'POST') {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        const t = body.telemetry || {};
        const hasFault = (t.activeFaults || []).includes('egr_stuck_open') || (t.boostBar ?? 0) > 1.9;
        const prob = hasFault ? 0.782 : 0.214;
        const th = Number(body.threshold ?? 0.415);
        res.end(JSON.stringify({
          status: t.engineRunning ? 'OK' : 'STANDBY',
          prediction: prob >= th ? 1 : 0,
          label: prob >= th ? 'Faulty' : 'Normal',
          fault_probability: prob,
          normal_probability: Number((1 - prob).toFixed(4)),
          threshold_used: th,
          inference_ms: 4.2,
          operating_gate: t.engineRunning ? 'ACTIVE' : 'STANDBY_ENGINE_OFF',
          direct_channels: ['EngRPM', 'EngTq', 'MAP'],
          derived_channels: ['MAF'],
          imputed_channels: ['NOxconcEx'],
          feature_vector: { EngRPM: 0.12, MAP: 0.31, MAF: -0.15 },
          raw_snapshot: { rpm: t.rpm || 0, boostBar: t.boostBar || 0 }
        }));
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'Not found' }));
    });
  });

  await new Promise((r) => mlServer.listen(0, '127.0.0.1', r));
  const mlPort = mlServer.address().port;
  process.env.ML_SERVICE_URL = `http://127.0.0.1:${mlPort}`;
  delete process.env.DISABLE_ML_CLIENT;
  delete process.env.DISABLE_WS_GATEWAY;

  const { server, gateway, mlClient } = createCloudBackend({ persistJsonl: false });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const apiPort = server.address().port;

  let twinWs;
  let vehWs;
  try {
    const health = await mlClient.checkHealth(true);
    assert.equal(health.status, 'READY');
    assert.equal(health.model_loaded, true);

    twinWs = new WebSocket(`ws://127.0.0.1:${apiPort}?role=dashboard`);
    await new Promise((res, rej) => { twinWs.once('open', res); twinWs.once('error', rej); });
    vehWs = new WebSocket(`ws://127.0.0.1:${apiPort}?role=vehicle`);
    await new Promise((res, rej) => { vehWs.once('open', res); vehWs.once('error', rej); });

    const mlUpdates = [];
    const waitFaultUpdate = new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('Timed out waiting for ML_PREDICTION_UPDATE')), 3000);
      twinWs.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'ML_PREDICTION_UPDATE') {
          mlUpdates.push(msg.mlDiagnostics);
          if (msg.mlDiagnostics?.earlyWarning === true) {
            clearTimeout(to);
            resolve(msg.mlDiagnostics);
          }
        }
      });
    });

    // Send an immediate frame with egr_stuck_open BEFORE 1500ms DTC debounce settles
    vehWs.send(JSON.stringify({
      type: 'TELEMETRY_FRAME',
      payload: {
        schemaVersion: 3,
        seq: 1,
        tSim: 1.0,
        tWall: Date.now(),
        engineRunning: true,
        rpm: 2200,
        boostBar: 1.15,
        egrPosition: 0.95,
        activeFaults: ['egr_stuck_open']
      }
    }));

    const earlyDiag = await waitFaultUpdate;
    assert.equal(earlyDiag.prediction, 1);
    assert.equal(earlyDiag.label, 'Faulty');
    assert.equal(earlyDiag.status, 'EARLY_WARNING');
    assert.equal(earlyDiag.earlyWarning, true);
    assert.ok(earlyDiag.history.length >= 1);

    // Check REST endpoints
    const mlGet = await fetch(`http://127.0.0.1:${apiPort}/api/v1/vehicles/MA1TA2MK2N6A04821/ml-diagnostics`).then((r) => r.json());
    assert.equal(mlGet.mlDiagnostics.label, 'Faulty');

    const mlCfg = await fetch(`http://127.0.0.1:${apiPort}/api/v1/vehicles/MA1TA2MK2N6A04821/ml-diagnostics/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'direct_only', threshold: 0.85 })
    }).then((r) => r.json());
    assert.equal(mlCfg.config.mode, 'direct_only');
    assert.equal(mlCfg.config.threshold, 0.85);
    assert.equal(mlCfg.mlDiagnostics.prediction, 0); // 0.782 < 0.85
  } finally {
    delete process.env.ML_SERVICE_URL;
    if (twinWs) twinWs.terminate();
    if (vehWs) vehWs.terminate();
    gateway?.close?.();
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    mlServer.closeAllConnections?.();
    await new Promise((r) => mlServer.close(r));
  }
});
