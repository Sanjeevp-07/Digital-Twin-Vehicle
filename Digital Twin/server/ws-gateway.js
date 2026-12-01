import { WebSocketServer, WebSocket } from 'ws';

/**
 * Modular WebSocket Gateway (Section 12)
 * Supports roles: `vehicle`, `twin` / `dashboard`, `admin`.
 * Includes heartbeat, bufferedAmount backpressure guard, and seq resume.
 */
export function attachWebSocketGateway({ server, port, fleet, replayStore }) {
  const wss = new WebSocketServer({ server });
  const vehicleSockets = new Set();
  const dashboardSockets = new Set();
  const adminSockets = new Set();

  const sendSafe = (ws, payloadObj) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    // Backpressure guard (skip low-priority telemetry push if socket buffer > 256 KB)
    if (ws.bufferedAmount > 256 * 1024) return;
    ws.send(JSON.stringify(payloadObj));
  };

  const broadcastToDashboards = (payloadObj) => {
    const msg = JSON.stringify(payloadObj);
    for (const client of dashboardSockets) {
      if (client.readyState === WebSocket.OPEN && client.bufferedAmount <= 256 * 1024) {
        client.send(msg);
      }
    }
    for (const client of adminSockets) {
      if (client.readyState === WebSocket.OPEN && client.bufferedAmount <= 256 * 1024) {
        client.send(msg);
      }
    }
  };

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://localhost:${port}`);
    const role = url.searchParams.get('role') || 'twin';
    const vehicleId = url.searchParams.get('vehicleId') || fleet.primaryId;
    const resumeSeq = Number(url.searchParams.get('resumeSeq') || 0);

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    if (role === 'vehicle') {
      vehicleSockets.add(ws);
      const entry = fleet.getVehicle(vehicleId);
      entry.shadow.connected = true;
      entry.shadow.streamStats.lastSeq = 0;
      entry.shadow.streamStats.lastArrivalMs = 0;
      console.log(`[CLOUD TWIN] Vehicle connected: ${entry.shadow.vin}`);
      broadcastToDashboards({ type: 'VEHICLE_CONNECTED', vin: entry.shadow.vin, timestamp: Date.now() });
    } else {
      if (role === 'admin') adminSockets.add(ws);
      else dashboardSockets.add(ws);

      const entry = fleet.getVehicle(vehicleId);
      sendSafe(ws, { type: 'INITIAL_STATE_SHADOW', shadow: entry.shadow });
      if (resumeSeq > 0 && replayStore) {
        const missed = replayStore.getRecentFramesAfterSeq(entry.shadow.vin, resumeSeq);
        if (missed.length > 0) {
          sendSafe(ws, { type: 'RESUME_FRAMES', frames: missed });
        }
      }
    }

    ws.on('message', (rawMsg) => {
      try {
        const msg = JSON.parse(rawMsg.toString());
        if (msg.type === 'PING') {
          sendSafe(ws, { type: 'PONG', t: Date.now() });
          return;
        }
        if (msg.type === 'TELEMETRY_FRAME' && msg.payload) {
          const shadow = fleet.ingestTelemetry(msg.vehicleId || vehicleId, msg.payload);
          if (shadow) {
            const mlCompact = shadow.mlDiagnostics
              ? {
                  status: shadow.mlDiagnostics.status,
                  label: shadow.mlDiagnostics.label,
                  faultProbability: shadow.mlDiagnostics.faultProbability,
                  smoothedProbability: shadow.mlDiagnostics.smoothedProbability,
                  thresholdUsed: shadow.mlDiagnostics.thresholdUsed,
                  earlyWarning: shadow.mlDiagnostics.earlyWarning,
                  mlLeadTimeMs: shadow.mlDiagnostics.mlLeadTimeMs
                }
              : null;
            broadcastToDashboards({
              type: 'TELEMETRY_STREAM',
              vehicleId: shadow.vin,
              payload: shadow.telemetry,
              health: shadow.health,
              rul: shadow.rul,
              activeDTCs: shadow.activeDTCs,
              pendingDTCs: shadow.pendingDTCs,
              dtcHistory: shadow.dtcHistory,
              streamStats: shadow.streamStats,
              mlSummary: mlCompact
            });
          }
        }
      } catch (err) {
        console.error('[CLOUD TWIN] WS parse error:', err.message);
      }
    });

    ws.on('close', () => {
      vehicleSockets.delete(ws);
      dashboardSockets.delete(ws);
      adminSockets.delete(ws);

      if (role === 'vehicle' && vehicleSockets.size === 0) {
        const entry = fleet.getVehicle(vehicleId);
        entry.shadow.connected = false;
        broadcastToDashboards({ type: 'VEHICLE_DISCONNECTED', vin: entry.shadow.vin });
      }
    });
  });

  const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (ws.isAlive === false) return ws.terminate();
      ws.isAlive = false;
      ws.ping();
    });
  }, 15000);
  if (heartbeatInterval.unref) heartbeatInterval.unref();

  const cleanup = () => {
    clearInterval(heartbeatInterval);
    for (const c of wss.clients) {
      try { c.terminate(); } catch (_e) {}
    }
    try { wss.close(); } catch (_e) {}
  };
  wss.on('close', () => clearInterval(heartbeatInterval));
  server.on('close', cleanup);

  return { wss, broadcastToDashboards, close: cleanup };
}
