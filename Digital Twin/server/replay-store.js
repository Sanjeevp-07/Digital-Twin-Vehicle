import fs from 'fs';
import path from 'path';

/**
 * In-memory ring buffer + rolling JSONL persistence (zero-dependency mode, Section 12).
 */
export class ReplayStore {
  constructor({ dataDir = null, maxFramesPerSession = 2000, persistJsonl = false } = {}) {
    this.dataDir = dataDir;
    this.maxFramesPerSession = maxFramesPerSession;
    this.persistJsonl = persistJsonl && Boolean(dataDir);
    this.sessions = new Map();
    this.activeSessionId = null;

    if (this.persistJsonl) {
      try {
        fs.mkdirSync(this.dataDir, { recursive: true });
      } catch (_e) {
        this.persistJsonl = false;
      }
    }
  }

  startSession(vehicleId, metadata = {}) {
    const id = `sess_${vehicleId}_${Date.now()}`;
    const session = {
      id,
      vehicleId,
      startedAt: new Date().toISOString(),
      endedAt: null,
      frameCount: 0,
      dtcCount: 0,
      metadata,
      frames: []
    };
    this.sessions.set(id, session);
    this.activeSessionId = id;
    return session;
  }

  appendFrame(vehicleId, frame, activeDTCs = []) {
    let session = this.activeSessionId ? this.sessions.get(this.activeSessionId) : null;
    if (!session || session.vehicleId !== vehicleId) {
      session = this.startSession(vehicleId);
    }

    const entry = {
      seq: frame.seq || session.frameCount + 1,
      tWall: frame.tWall || Date.now(),
      tSim: frame.tSim || 0,
      rpm: frame.rpm || 0,
      speedKmh: frame.speedKmh || 0,
      coolantTemp: frame.coolantTemp || 28,
      oilPressureBar: frame.oilPressureBar || 0,
      railPressureBar: frame.railPressureBar || 0,
      boostBar: frame.boostBar || 0,
      batteryVoltage: frame.batteryVoltage || 12.6,
      frontTorqueSplit: frame.frontTorqueSplit || 0,
      dpfSootPct: frame.dpfSootPct || 0,
      activeDtcCodes: activeDTCs.map((d) => d.code),
      telemetry: frame
    };

    session.frames.push(entry);
    session.frameCount++;
    session.dtcCount = Math.max(session.dtcCount, activeDTCs.length);
    if (session.frames.length > this.maxFramesPerSession) {
      session.frames.shift();
    }

    if (this.persistJsonl && this.dataDir && entry.seq % 10 === 0) {
      try {
        const line = JSON.stringify({ ...entry, telemetry: undefined }) + '\n';
        fs.appendFileSync(path.join(this.dataDir, `${session.id}.jsonl`), line, 'utf8');
      } catch (_e) {
        // Ignore disk write failure in read-only sandboxes
      }
    }
    return entry;
  }

  listSessions() {
    return Array.from(this.sessions.values()).map((s) => ({
      id: s.id,
      vehicleId: s.vehicleId,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      frameCount: s.frameCount,
      dtcCount: s.dtcCount
    }));
  }

  getReplay(sessionId, { fromSeq = 0, limit = 500 } = {}) {
    const s = this.sessions.get(sessionId);
    if (!s) return null;
    const sliced = s.frames.filter((f) => f.seq >= fromSeq).slice(0, limit);
    return {
      id: s.id,
      vehicleId: s.vehicleId,
      startedAt: s.startedAt,
      frameCount: s.frameCount,
      frames: sliced
    };
  }

  getRecentFramesAfterSeq(vehicleId, afterSeq) {
    for (const s of Array.from(this.sessions.values()).reverse()) {
      if (s.vehicleId === vehicleId) {
        return s.frames.filter((f) => f.seq > afterSeq).slice(-200);
      }
    }
    return [];
  }
}
