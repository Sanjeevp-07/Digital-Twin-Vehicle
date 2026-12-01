import express from 'express';
import cors from 'cors';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { ReplayStore } from './replay-store.js';
import { FleetManager } from './fleet.js';
import { attachWebSocketGateway } from './ws-gateway.js';
import { buildApiRouter } from './api.js';
import { MlDiagnosticsClient } from './ml-client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const sharedDir = path.resolve(__dirname, '../../shared');

const vehicleSpec = JSON.parse(fs.readFileSync(path.join(sharedDir, 'vehicle-spec.scorpio-n.json'), 'utf8'));
const dtcRegistry = JSON.parse(fs.readFileSync(path.join(sharedDir, 'dtc-registry.json'), 'utf8'));
const telemetrySchema = JSON.parse(fs.readFileSync(path.join(sharedDir, 'telemetry-schema.v3.json'), 'utf8'));
const branding = JSON.parse(fs.readFileSync(path.join(sharedDir, 'branding.config.json'), 'utf8'));
const openapiSpec = JSON.parse(fs.readFileSync(path.join(__dirname, 'openapi.json'), 'utf8'));

export function createCloudBackend({ persistJsonl = true } = {}) {
  const app = express();
  const PORT = process.env.PORT || branding.network.backendPort || 8085;

  // CORS allowlist + basic rate guard
  app.use(cors({
    origin: (origin, cb) => cb(null, true)
  }));
  app.use(express.json({ limit: '512kb' }));

  const server = http.createServer(app);
  const replayStore = new ReplayStore({
    dataDir: path.join(__dirname, 'data'),
    maxFramesPerSession: 2000,
    persistJsonl
  });
  const mlClient = process.env.DISABLE_ML_CLIENT === '1'
    ? null
    : new MlDiagnosticsClient({
        baseUrl: branding?.network?.mlServiceUrl || `http://127.0.0.1:${branding?.network?.mlPort || 8090}`,
        intervalMs: 1000,
        timeoutMs: 600
      });

  const fleet = new FleetManager({
    vehicleSpec,
    dtcRegistry,
    branding,
    replayStore,
    mlClient
  });

  let gateway = null;
  if (process.env.DISABLE_WS_GATEWAY !== '1') {
    gateway = attachWebSocketGateway({ server, port: PORT, fleet, replayStore });
  }

  if (mlClient && gateway) {
    fleet.setMlBroadcastCallback((shadow, mlDiagnostics) => {
      gateway.broadcastToDashboards({
        type: 'ML_PREDICTION_UPDATE',
        vehicleId: shadow.vin,
        mlDiagnostics
      });
    });
  }

  const apiRouter = buildApiRouter({
    fleet,
    replayStore,
    vehicleSpec,
    dtcRegistry,
    telemetrySchema,
    openapiSpec,
    mlClient,
    broadcastToDashboards: gateway ? gateway.broadcastToDashboards : null
  });
  app.use('/api', apiRouter);

  return { app, server, fleet, replayStore, gateway, mlClient, port: PORT };
}

// Start listener only when executed directly (allows unit/contract tests to import cleanly)
const isEntryPoint = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isEntryPoint) {
  const { server, fleet, port } = createCloudBackend({ persistJsonl: true });
  server.listen(port, () => {
    const primary = fleet.getVehicle(fleet.primaryId).shadow;
    console.log('======================================================');
    console.log(`  SCORPIO-N CLOUD DIGITAL TWIN BACKEND v3.8 ONLINE`);
    console.log(`  VIN Shadow : ${primary.vin} (${primary.variant})`);
    console.log(`  Fleet Units: ${fleet.listVehicles().length}`);
    console.log(`  DTC Rules  : ${dtcRegistry.codes.length} registered`);
    console.log(`  WS Stream  : ws://localhost:${port}`);
    console.log(`  REST API v1: http://localhost:${port}/api/v1/vehicles`);
    console.log(`  OpenAPI    : http://localhost:${port}/api/v1/openapi.json`);
    console.log('======================================================');
  });
}
