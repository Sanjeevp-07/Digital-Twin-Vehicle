import express from 'express';

/**
 * Backend v3 REST API Router (Section 12)
 */
export function buildApiRouter({ fleet, replayStore, vehicleSpec, dtcRegistry, telemetrySchema, openapiSpec, mlClient = null, broadcastToDashboards }) {
  const router = express.Router();

  // Optional token auth (off by default for zero-install local demo)
  const requiredToken = process.env.API_AUTH_TOKEN || null;
  router.use((req, res, next) => {
    if (!requiredToken) return next();
    const auth = req.headers.authorization || '';
    if (auth === `Bearer ${requiredToken}`) return next();
    return res.status(401).json({ error: 'Unauthorized' });
  });

  // --- v1 Canonical Endpoints ---
  router.get('/v1/openapi.json', (_req, res) => {
    res.json(openapiSpec);
  });

  router.get('/v1/spec', (_req, res) => {
    res.json({
      vehicleSpec,
      dtcRegistry,
      telemetrySchema
    });
  });

  router.get('/v1/vehicles', (_req, res) => {
    res.json({ vehicles: fleet.listVehicles() });
  });

  router.get('/v1/vehicles/:id/state', (req, res) => {
    const entry = fleet.getVehicle(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Vehicle not found' });
    res.json({
      vin: entry.shadow.vin,
      connected: entry.shadow.connected,
      schemaVersion: entry.shadow.schemaVersion,
      telemetry: entry.shadow.telemetry,
      streamStats: entry.shadow.streamStats,
      channelTimestamps: entry.shadow.channelTimestamps
    });
  });

  router.get('/v1/vehicles/:id/dtcs', (req, res) => {
    const entry = fleet.getVehicle(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Vehicle not found' });
    res.json({
      vin: entry.shadow.vin,
      activeDTCs: entry.shadow.activeDTCs,
      pendingDTCs: entry.shadow.pendingDTCs,
      dtcHistory: entry.shadow.dtcHistory
    });
  });

  router.post('/v1/vehicles/:id/dtcs/reset', (req, res) => {
    const shadow = fleet.resetDtcs(req.params.id);
    if (broadcastToDashboards) {
      broadcastToDashboards({
        type: 'TELEMETRY_STREAM',
        vehicleId: shadow.vin,
        payload: shadow.telemetry,
        health: shadow.health,
        rul: shadow.rul,
        activeDTCs: shadow.activeDTCs,
        pendingDTCs: shadow.pendingDTCs,
        dtcHistory: shadow.dtcHistory,
        streamStats: shadow.streamStats
      });
    }
    res.json({ status: 'DTCs cleared (Simulated Service Tool)', vin: shadow.vin });
  });

  router.get('/v1/vehicles/:id/health', (req, res) => {
    const entry = fleet.getVehicle(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Vehicle not found' });
    res.json({ vin: entry.shadow.vin, health: entry.shadow.health });
  });

  router.get('/v1/vehicles/:id/rul', (req, res) => {
    const entry = fleet.getVehicle(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Vehicle not found' });
    res.json({ vin: entry.shadow.vin, rul: entry.shadow.rul });
  });

  router.get('/v1/vehicles/:id/ml-diagnostics', async (req, res) => {
    const entry = fleet.getVehicle(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Vehicle not found' });
    const sidecarHealth = mlClient ? await mlClient.checkHealth(false) : { status: 'DISABLED', model_loaded: false };
    res.json({
      vin: entry.shadow.vin,
      sidecarHealth,
      config: mlClient ? mlClient.config : null,
      mlDiagnostics: entry.shadow.mlDiagnostics
    });
  });

  router.post('/v1/vehicles/:id/ml-diagnostics/predict', async (req, res) => {
    const entry = fleet.getVehicle(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Vehicle not found' });
    if (!mlClient) return res.status(503).json({ error: 'ML client disabled' });
    const diag = await mlClient.runImmediate(entry);
    if (broadcastToDashboards && diag) {
      broadcastToDashboards({
        type: 'ML_PREDICTION_UPDATE',
        vehicleId: entry.shadow.vin,
        mlDiagnostics: diag
      });
    }
    res.json({ vin: entry.shadow.vin, mlDiagnostics: diag });
  });

  router.post('/v1/vehicles/:id/ml-diagnostics/config', async (req, res) => {
    const entry = fleet.getVehicle(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Vehicle not found' });
    if (!mlClient) return res.status(503).json({ error: 'ML client disabled' });
    if (req.body?.clearHistory) {
      mlClient.clearHistory(entry.shadow.vin);
    }
    const config = mlClient.setConfig(req.body || {});
    const diag = await mlClient.runImmediate(entry);
    if (broadcastToDashboards && diag) {
      broadcastToDashboards({
        type: 'ML_PREDICTION_UPDATE',
        vehicleId: entry.shadow.vin,
        mlDiagnostics: diag
      });
    }
    res.json({ vin: entry.shadow.vin, config, mlDiagnostics: diag });
  });

  router.get('/v1/sessions', (_req, res) => {
    res.json({ sessions: replayStore ? replayStore.listSessions() : [] });
  });

  router.get('/v1/replay/:id', (req, res) => {
    if (!replayStore) return res.status(404).json({ error: 'Replay store disabled' });
    const fromSeq = Number(req.query.fromSeq || 0);
    const limit = Math.min(2000, Number(req.query.limit || 500));
    const replay = replayStore.getReplay(req.params.id, { fromSeq, limit });
    if (!replay) return res.status(404).json({ error: 'Session not found' });
    res.json(replay);
  });

  router.get('/v1/report/:id', (req, res) => {
    const entry = fleet.getVehicle(req.params.id);
    if (!entry) return res.status(404).json({ error: 'Vehicle not found' });
    const s = entry.shadow;
    res.json({
      generatedAt: new Date().toISOString(),
      simulatedNotice: 'Simulated telemetry — Concept demonstration, not an official Mahindra product.',
      vin: s.vin,
      model: s.model,
      variant: s.variant,
      kpis: {
        speedKmh: s.telemetry.speedKmh,
        rpm: s.telemetry.rpm,
        odometerKm: s.telemetry.odometerKm,
        coolantTemp: s.telemetry.coolantTemp,
        oilPressureBar: s.telemetry.oilPressureBar,
        batteryVoltage: s.telemetry.batteryVoltage
      },
      health: s.health,
      rul: s.rul,
      activeDTCs: s.activeDTCs,
      dtcHistoryCount: s.dtcHistory.length,
      mlDiagnostics: s.mlDiagnostics
    });
  });

  // --- Backwards-Compatible Legacy Endpoints ---
  router.get('/telemetry', (_req, res) => {
    res.json(fleet.getVehicle(fleet.primaryId).shadow);
  });

  router.get('/health', (_req, res) => {
    const s = fleet.getVehicle(fleet.primaryId).shadow;
    res.json({ health: s.health, predictiveMaintenance: s.predictiveMaintenance, rul: s.rul });
  });

  router.get('/dtcs', (_req, res) => {
    const s = fleet.getVehicle(fleet.primaryId).shadow;
    res.json({ active: s.activeDTCs, pending: s.pendingDTCs, history: s.dtcHistory });
  });

  router.post('/dtcs/reset', (_req, res) => {
    const shadow = fleet.resetDtcs(fleet.primaryId);
    if (broadcastToDashboards) {
      broadcastToDashboards({
        type: 'TELEMETRY_STREAM',
        vehicleId: shadow.vin,
        payload: shadow.telemetry,
        health: shadow.health,
        rul: shadow.rul,
        activeDTCs: shadow.activeDTCs,
        pendingDTCs: shadow.pendingDTCs,
        dtcHistory: shadow.dtcHistory,
        streamStats: shadow.streamStats
      });
    }
    res.json({ status: 'DTCs cleared (simulated service action)' });
  });

  return router;
}
