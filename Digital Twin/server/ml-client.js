import http from 'http';
import https from 'https';

/**
 * Non-blocking async client connecting Digital Twin Node Backend to the
 * persistent Python ML Engine Fault Predictor sidecar (:8090).
 */
export class MlDiagnosticsClient {
  constructor({ baseUrl = 'http://127.0.0.1:8090', intervalMs = 1000, timeoutMs = 600 } = {}) {
    this.baseUrl = process.env.ML_SERVICE_URL || baseUrl;
    this.intervalMs = intervalMs;
    this.timeoutMs = timeoutMs;
    this.config = {
      enabled: true,
      mode: 'physics_augmented',
      threshold: 0.415
    };
    this.vehicleTrackers = new Map();
    this.sidecarHealth = {
      status: 'UNKNOWN',
      model_loaded: false,
      lastCheckedAt: 0
    };
    this.modelMetadata = null;
    this._healthProbePending = false;
  }

  _getTracker(vin) {
    if (!this.vehicleTrackers.has(vin)) {
      this.vehicleTrackers.set(vin, {
        inFlight: false,
        lastRequestedAt: 0,
        lastFaultKey: '',
        emaProb: null,
        firstFaultPredictedAt: null,
        firstDtcConfirmedAt: null,
        mlLeadTimeMs: null,
        history: []
      });
    }
    return this.vehicleTrackers.get(vin);
  }

  _requestJson(method, pathname, bodyObj = null) {
    return new Promise((resolve, reject) => {
      let parsed;
      try {
        parsed = new URL(pathname, this.baseUrl);
      } catch (err) {
        return reject(err);
      }
      const lib = parsed.protocol === 'https:' ? https : http;
      const payload = bodyObj ? JSON.stringify(bodyObj) : null;
      const headers = { Accept: 'application/json' };
      if (payload) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(payload);
      }
      const req = lib.request(
        {
          hostname: parsed.hostname,
          port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
          path: parsed.pathname + parsed.search,
          method,
          headers,
          timeout: this.timeoutMs
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            if (res.statusCode < 200 || res.statusCode >= 300) {
              return reject(new Error(`HTTP ${res.statusCode}: ${raw}`));
            }
            try {
              resolve(JSON.parse(raw));
            } catch (e) {
              reject(e);
            }
          });
        }
      );
      req.on('timeout', () => {
        req.destroy(new Error('ML sidecar request timeout'));
      });
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  async checkHealth(force = false) {
    const now = Date.now();
    if (!force && now - this.sidecarHealth.lastCheckedAt < 5000) {
      return this.sidecarHealth;
    }
    try {
      const h = await this._requestJson('GET', '/health');
      this.sidecarHealth = { ...h, lastCheckedAt: now };
      if (h.model_loaded && !this.modelMetadata) {
        this.modelMetadata = await this._requestJson('GET', '/metadata').catch(() => null);
      }
    } catch (err) {
      this.sidecarHealth = {
        status: 'OFFLINE',
        model_loaded: false,
        lastCheckedAt: now,
        error: err.message
      };
    }
    return this.sidecarHealth;
  }

  setConfig(next = {}) {
    if (typeof next.enabled === 'boolean') this.config.enabled = next.enabled;
    if (next.mode === 'physics_augmented' || next.mode === 'direct_only') {
      this.config.mode = next.mode;
    }
    if (next.threshold !== undefined) {
      const th = Number(next.threshold);
      if (!Number.isNaN(th) && th >= 0.05 && th <= 0.95) {
        this.config.threshold = Number(th.toFixed(3));
      }
    }
    return { ...this.config };
  }

  clearHistory(vin) {
    const tr = this._getTracker(vin);
    tr.history = [];
    tr.emaProb = null;
    tr.firstFaultPredictedAt = null;
    tr.firstDtcConfirmedAt = null;
    tr.mlLeadTimeMs = null;
  }

  _buildDiagnosticState(vin, rawRes, activeDTCs = [], telemetry = {}) {
    const tr = this._getTracker(vin);
    const now = Date.now();
    const faultProb = Number(rawRes.fault_probability ?? 0);
    const threshold = Number(rawRes.threshold_used ?? this.config.threshold);

    if (rawRes.status === 'STANDBY') {
      tr.emaProb = 0;
      tr.firstFaultPredictedAt = null;
      tr.firstDtcConfirmedAt = null;
      tr.mlLeadTimeMs = null;
    } else {
      tr.emaProb = tr.emaProb === null ? faultProb : Number((tr.emaProb * 0.65 + faultProb * 0.35).toFixed(4));
    }

    const smoothedProb = tr.emaProb ?? faultProb;
    const isFaulty = rawRes.status !== 'STANDBY' && (rawRes.prediction === 1 || smoothedProb >= threshold);
    const hasConfirmedDtc = Array.isArray(activeDTCs) && activeDTCs.length > 0;

    if (isFaulty && !tr.firstFaultPredictedAt) {
      tr.firstFaultPredictedAt = now;
    } else if (!isFaulty && !hasConfirmedDtc) {
      tr.firstFaultPredictedAt = null;
      tr.firstDtcConfirmedAt = null;
      tr.mlLeadTimeMs = null;
    }

    if (hasConfirmedDtc && !tr.firstDtcConfirmedAt) {
      tr.firstDtcConfirmedAt = now;
      if (tr.firstFaultPredictedAt && tr.firstFaultPredictedAt <= now) {
        tr.mlLeadTimeMs = now - tr.firstFaultPredictedAt;
      }
    }

    const earlyWarning = isFaulty && !hasConfirmedDtc;
    let status = rawRes.status === 'STANDBY' ? 'STANDBY' : isFaulty ? 'FAULTY' : 'NORMAL';
    if (earlyWarning) status = 'EARLY_WARNING';

    const point = {
      t: now,
      faultProbability: faultProb,
      emaProbability: smoothedProb,
      prediction: isFaulty ? 1 : 0,
      label: isFaulty ? 'Faulty' : 'Normal',
      status,
      rpm: Math.round(telemetry.rpm ?? rawRes.raw_snapshot?.rpm ?? 0),
      boostBar: Number((telemetry.boostBar ?? rawRes.raw_snapshot?.boostBar ?? 0).toFixed(2)),
      exhaustTemp: Number((telemetry.exhaustTemp ?? rawRes.raw_snapshot?.exhaustTempC ?? 28).toFixed(1))
    };
    tr.history.push(point);
    if (tr.history.length > 60) tr.history.shift();

    return {
      status,
      sidecarOnline: true,
      enabled: this.config.enabled,
      mode: this.config.mode,
      prediction: isFaulty ? 1 : 0,
      label: isFaulty ? 'Faulty' : 'Normal',
      earlyWarning,
      mlLeadTimeMs: tr.mlLeadTimeMs,
      faultProbability: faultProb,
      normalProbability: Number((1 - faultProb).toFixed(4)),
      smoothedProbability: smoothedProb,
      thresholdUsed: threshold,
      inferenceMs: rawRes.inference_ms ?? 0,
      operatingGate: rawRes.operating_gate || 'ACTIVE',
      directChannels: rawRes.direct_channels || [],
      derivedChannels: rawRes.derived_channels || [],
      imputedChannels: rawRes.imputed_channels || [],
      featureVector: rawRes.feature_vector || {},
      rawSnapshot: rawRes.raw_snapshot || {},
      modelInfo: this.modelMetadata
        ? {
            modelName: this.modelMetadata.model_name,
            sklearnVersion: this.modelMetadata.sklearn_version,
            rocAuc: this.modelMetadata.test_metrics?.roc_auc,
            recallFaulty: this.modelMetadata.test_metrics?.recall_faulty,
            featureImportances: this.modelMetadata.feature_importances
          }
        : null,
      history: [...tr.history],
      updatedAt: now
    };
  }

  async runImmediate(entry) {
    if (!entry?.shadow) return null;
    const vin = entry.shadow.vin;
    const tr = this._getTracker(vin);
    if (!this.config.enabled) {
      entry.shadow.mlDiagnostics = {
        ...entry.shadow.mlDiagnostics,
        status: 'DISABLED',
        enabled: false,
        updatedAt: Date.now()
      };
      return entry.shadow.mlDiagnostics;
    }

    tr.inFlight = true;
    tr.lastRequestedAt = Date.now();
    try {
      const res = await this._requestJson('POST', '/predict', {
        telemetry: entry.shadow.telemetry,
        mode: this.config.mode,
        threshold: this.config.threshold
      });
      if (!this.modelMetadata) {
        this._requestJson('GET', '/metadata')
          .then((meta) => { this.modelMetadata = meta; })
          .catch(() => {});
      }
      this.sidecarHealth = { status: 'READY', model_loaded: true, lastCheckedAt: Date.now() };
      const diag = this._buildDiagnosticState(vin, res, entry.shadow.activeDTCs, entry.shadow.telemetry);
      entry.shadow.mlDiagnostics = diag;
      return diag;
    } catch (err) {
      this.sidecarHealth = {
        status: 'OFFLINE',
        model_loaded: false,
        lastCheckedAt: Date.now(),
        error: err.message
      };
      entry.shadow.mlDiagnostics = {
        ...entry.shadow.mlDiagnostics,
        status: 'OFFLINE',
        sidecarOnline: false,
        enabled: this.config.enabled,
        mode: this.config.mode,
        thresholdUsed: this.config.threshold,
        error: err.message,
        updatedAt: Date.now()
      };
      return entry.shadow.mlDiagnostics;
    } finally {
      tr.inFlight = false;
    }
  }

  scheduleInference(entry, onUpdate) {
    if (!entry?.shadow || !this.config.enabled) return;
    const vin = entry.shadow.vin;
    const tr = this._getTracker(vin);
    if (tr.inFlight) return;

    const now = Date.now();
    // Avoid blocking fast telemetry bursts when sidecar is unknown/offline; probe /health gently in background
    if (this.sidecarHealth.status !== 'READY') {
      if (!this._healthProbePending && now - this.sidecarHealth.lastCheckedAt >= 5000) {
        this._healthProbePending = true;
        const timer = setTimeout(() => {
          this.checkHealth(true).finally(() => {
            this._healthProbePending = false;
          });
        }, 120);
        if (timer.unref) timer.unref();
      }
      return;
    }

    const faultKey = (entry.shadow.telemetry?.activeFaults || []).join(',');
    const faultsChanged = faultKey !== tr.lastFaultKey;
    const minWait = faultsChanged ? 200 : this.intervalMs;
    if (now - tr.lastRequestedAt < minWait) return;

    tr.lastFaultKey = faultKey;
    tr.lastRequestedAt = now;
    const timer = setTimeout(() => {
      this.runImmediate(entry).then((diag) => {
        if (diag && typeof onUpdate === 'function') {
          onUpdate(entry.shadow, diag);
        }
      }).catch(() => {});
    }, 10);
    if (timer.unref) timer.unref();
  }
}
