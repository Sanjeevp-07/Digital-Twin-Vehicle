import { DigitalTwin3D } from './twin-3d.js';
import { TelemetryCharts } from './charts.js';
import { DiagnosticsManager } from './diagnostics.js';
import vehicleSpec from '@shared/vehicle-spec.scorpio-n.json';
import branding from '@shared/branding.config.json';
import { FlowSchematic2D } from '@shared/flow-schematic-2d.js';
import { ObservatoryViews, NOC_VIEWS } from './observatory-views.js';

class DigitalTwinApp {
  constructor() {
    this.twin3d = new DigitalTwin3D('twin-viewport-container');
    this.charts = new TelemetryCharts('telemetry-chart');
    this.diag = new DiagnosticsManager();
    this.flowSchematic = new FlowSchematic2D('twin-flow2d-mount', {
      initialLayer: 'electrical',
      readOnly: true
    });
    this.selectedVehicleId = branding.vinDemo || 'MA1N2SCORPION0001';
    this.fleetVehicles = [];
    this.localRecordedFrames = [];
    this.replayMode = false;
    this.replayPlaying = false;
    this.replayIndex = 0;

    this.views = new ObservatoryViews('obs-view-mount', {
      onClearDtcs: () => document.getElementById('btn-clear-dtcs')?.click(),
      getFleetList: () => this.fleetVehicles,
      onRefreshFleet: () => this._loadFleetList?.(),
      onSelectFleetVehicle: (vin) => {
        const sel = document.getElementById('twin-vehicle-select');
        if (sel) {
          sel.value = vin;
          sel.dispatchEvent(new Event('change'));
        }
      },
      getRecordedFrames: () => this.localRecordedFrames,
      getReplayIndex: () => this.replayIndex,
      isReplayPlaying: () => this.replayPlaying,
      isReplayMode: () => this.replayMode,
      onScrubFrame: (idx) => this._scrubReplayFrame(idx),
      onToggleReplayPlay: () => {
        this.replayMode = true;
        this.replayPlaying = !this.replayPlaying;
      },
      onStopReplay: () => {
        this.replayMode = false;
        this.replayPlaying = false;
      },
      onJumpToIncident: () => {
        const hitIdx = this.localRecordedFrames.findIndex((f) => (f.activeDTCs || []).length > 0);
        if (hitIdx >= 0) {
          this.replayPlaying = false;
          this._scrubReplayFrame(Math.max(0, hitIdx - 8));
        }
      },
      onLoadServerSession: () => this._syncServerSession?.(),
      getSelectedVin: () => this.selectedVehicleId,
      getMlDiagnostics: () => this.mlDiagnostics,
      onTriggerMlScan: () => this._triggerMlScan?.(),
      onUpdateMlConfig: (cfg) => this._updateMlConfig?.(cfg)
    });
    this.mlDiagnostics = null;
    this._lastMlStatus = null;
    this._lastFlowUpdate = Date.now();
    this._lastFleetPoll = 0;

    setInterval(() => {
      if (this.replayMode && this.replayPlaying && this.localRecordedFrames.length > 0) {
        const next = (this.replayIndex + 1) % this.localRecordedFrames.length;
        this._scrubReplayFrame(next);
      }
    }, 60);

    this.socket = null;
    this.connected = false;
    this.fpsCounter = 0;
    this.lastSeq = 0;
    this.packetLossCount = 0;
    this.jitterMs = 0;
    this.lastArrival = 0;
    this.lastInterval = 0;
    this.broadcastChannel = null;

    this.applyBranding();
    this.initBroadcastFallback();
    this.initWebSocket();
    this.initUIControls();

    setInterval(() => {
      const rateEl = document.getElementById('stream-rate');
      if (rateEl) rateEl.innerText = `${this.fpsCounter} Hz`;
      this.fpsCounter = 0;
    }, 1000);
  }

  applyBranding() {
    const kicker = document.getElementById('oem-kicker-label');
    if (kicker) kicker.innerText = branding.oemLabel;
    const vinEl = document.getElementById('twin-vin-label');
    if (vinEl) vinEl.innerText = `VIN: ${branding.vinDemo}`;
    const simBadge = document.getElementById('simulated-badge');
    if (simBadge) simBadge.innerText = branding.telemetryBadge;
    const footer = document.getElementById('twin-disclaimer-footer');
    if (footer) footer.innerText = branding.disclaimerFooter;
  }

  initBroadcastFallback() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.broadcastChannel = new BroadcastChannel('connected_car_telematics_stream');
        this.broadcastChannel.onmessage = (event) => {
          if (event.data && event.data.type === 'TELEMETRY_FRAME') {
            if (this.selectedVehicleId === (branding.vinDemo || 'MA1N2SCORPION0001')) {
              this.handleTelemetryFrame(event.data.payload);
              this.updateConnectionStatus(true);
            }
          }
        };
      } catch (e) {
        console.warn('BroadcastChannel fallback not supported');
      }
    }
  }

  initWebSocket() {
    const port = branding.network.backendPort || 8085;
    const wsUrl = `ws://localhost:${port}?role=dashboard`;

    const connect = () => {
      try {
        this.socket = new WebSocket(wsUrl);

        this.socket.onopen = () => {
          this.connected = true;
          this.updateConnectionStatus(true);
          this.diag.logTerminal(`Connected to Cloud Twin Broker (ws://localhost:${port}, v3)`, 'highlight');
        };

        this.socket.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'TELEMETRY_STREAM') {
              if (!data.vehicleId || data.vehicleId === this.selectedVehicleId) {
                const mlSnap = data.mlDiagnostics || (data.mlSummary && this.mlDiagnostics ? { ...this.mlDiagnostics, ...data.mlSummary } : data.mlSummary);
                this.handleTelemetryFrame(
                  data.payload,
                  data.health,
                  data.activeDTCs,
                  data.streamStats,
                  data.rul,
                  data.pendingDTCs,
                  data.dtcHistory,
                  mlSnap
                );
              }
            } else if (data.type === 'ML_PREDICTION_UPDATE') {
              if (!data.vehicleId || data.vehicleId === this.selectedVehicleId) {
                this.updateMlDiagnostics(data.mlDiagnostics);
              }
            } else if (data.type === 'INITIAL_STATE_SHADOW') {
              this.diag.logTerminal(`State Shadow Loaded [VIN: ${data.shadow.vin}]`, 'highlight');
              if (data.shadow.mlDiagnostics) {
                this.updateMlDiagnostics(data.shadow.mlDiagnostics);
              }
              if (data.shadow.telemetry) {
                this.handleTelemetryFrame(
                  data.shadow.telemetry,
                  data.shadow.health,
                  data.shadow.activeDTCs,
                  data.shadow.streamStats,
                  data.shadow.rul,
                  data.shadow.pendingDTCs,
                  data.shadow.dtcHistory,
                  data.shadow.mlDiagnostics
                );
              }
            } else if (data.type === 'VEHICLE_CONNECTED') {
              this.diag.logTerminal(`Scorpio-N TCU Online: [${data.vin}]`, 'highlight');
              this.updateConnectionStatus(true);
            } else if (data.type === 'VEHICLE_DISCONNECTED') {
              this.diag.logTerminal('Scorpio-N Telematics Link Lost. Standby.', 'alert');
              this.updateConnectionStatus(false);
            }
          } catch (e) {
            console.error('Error handling WebSocket message:', e);
          }
        };

        this.socket.onclose = () => {
          this.connected = false;
          this.updateConnectionStatus(false);
          setTimeout(connect, 3000);
        };

        this.socket.onerror = () => {
          this.connected = false;
          this.updateConnectionStatus(false);
        };
      } catch (e) {
        this.connected = false;
        this.updateConnectionStatus(false);
        setTimeout(connect, 3000);
      }
    };

    connect();
  }

  updateConnectionStatus(isOnline) {
    const pill = document.getElementById('conn-status-pill');
    const text = document.getElementById('conn-status-text');
    if (!pill || !text) return;

    if (isOnline) {
      pill.className = 'status-pill';
      text.innerText = 'SCORPIO-N STREAM LIVE';
    } else {
      pill.className = 'status-pill offline';
      text.innerText = 'AWAITING VEHICLE LINK';
    }
  }

  _scrubReplayFrame(idx) {
    if (!this.localRecordedFrames.length) return;
    this.replayMode = true;
    this.replayIndex = Math.max(0, Math.min(this.localRecordedFrames.length - 1, idx));
    const rec = this.localRecordedFrames[this.replayIndex];
    if (rec) {
      this._renderFrameToTwin(rec.telemetry, rec.health, rec.activeDTCs, rec.streamStats, rec.rul, rec.pendingDTCs, rec.dtcHistory);
    }
  }

  handleTelemetryFrame(t, health, activeDTCs, streamStats, rul = null, pendingDTCs = [], dtcHistory = [], mlDiagnostics = null) {
    if (!t) return;
    if (mlDiagnostics) {
      this.updateMlDiagnostics(mlDiagnostics);
    }
    if (!this.replayMode) {
      this.localRecordedFrames.push({
        telemetry: t,
        health,
        activeDTCs: activeDTCs || [],
        streamStats,
        rul,
        pendingDTCs: pendingDTCs || [],
        dtcHistory: dtcHistory || []
      });
      if (this.localRecordedFrames.length > 1200) this.localRecordedFrames.shift();
      this.replayIndex = Math.max(0, this.localRecordedFrames.length - 1);
    }
    if (this.replayMode) return;
    this._renderFrameToTwin(t, health, activeDTCs, streamStats, rul, pendingDTCs, dtcHistory);
  }

  _renderFrameToTwin(t, health, activeDTCs, streamStats, rul = null, pendingDTCs = [], dtcHistory = []) {
    if (!t) return;
    const now = Date.now();
    this.fpsCounter++;

    // Client-side seq / jitter / latency measurement
    const seq = t.seq || 0;
    if (this.lastSeq > 0 && seq > this.lastSeq + 1) {
      this.packetLossCount += (seq - this.lastSeq - 1);
    }
    if (this.lastArrival > 0) {
      const interval = now - this.lastArrival;
      if (this.lastInterval > 0) {
        this.jitterMs = Number((this.jitterMs * 0.8 + Math.abs(interval - this.lastInterval) * 0.2).toFixed(1));
      }
      this.lastInterval = interval;
    }
    this.lastSeq = seq;
    this.lastArrival = now;

    const seqEl = document.getElementById('packets-count');
    if (seqEl) seqEl.innerText = `#${seq}`;

    const latencyMs = t.tWall ? Math.max(0, now - t.tWall) : 0;
    const latEl = document.getElementById('stream-latency');
    if (latEl) latEl.innerText = `${latencyMs} ms`;

    const jitterEl = document.getElementById('proto-jitter');
    if (jitterEl) jitterEl.innerText = `${streamStats ? streamStats.jitterMs : this.jitterMs} ms`;

    const lossEl = document.getElementById('proto-loss');
    if (lossEl) lossEl.innerText = `${streamStats ? streamStats.packetLossCount : this.packetLossCount}`;

    const schemaEl = document.getElementById('proto-schema');
    if (schemaEl) schemaEl.innerText = `v${t.schemaVersion || 3}`;

    this.twin3d.updateFromTelemetry(t, health, activeDTCs);
    this.charts.pushSample(t);
    const fDt = Math.min(0.08, Math.max(0.01, (now - (this._lastFlowUpdate || now)) / 1000));
    this._lastFlowUpdate = now;
    this.flowSchematic?.update(t, fDt);

    const clientRulFallback = rul || {
      engineOil: { label: 'Engine Oil Life', unit: 'km', value: Math.max(0, 10000 - Math.round((t.odometerKm || 0) * 10)), confidenceLow: 8200, confidenceHigh: 10000, status: 'NOMINAL' },
      brakePads: { label: 'Brake Pad Thickness', unit: 'mm', value: Number(Math.max(2, 12 - (t.odometerKm || 0) * 0.015).toFixed(1)), confidenceLow: 11.2, confidenceHigh: 12.0, status: 'NOMINAL' },
      batterySoh: { label: '12V Battery SoH', unit: '%', value: 94, confidenceLow: 89, confidenceHigh: 99, status: 'NOMINAL' }
    };
    this.views?.update({
      telemetry: t,
      health: health || { overall: 100, engine: 100, cooling: 100, fuel: 100, electrical: 100, driveline: 100, brakes: 100 },
      rul: clientRulFallback,
      activeDTCs: activeDTCs || [],
      pendingDTCs: pendingDTCs || [],
      dtcHistory: dtcHistory || [],
      mlDiagnostics: this.mlDiagnostics
    }, fDt);

    if (health) this.diag.updateHealthMatrix(health);
    if (activeDTCs) {
      this.diag.updateDTCList(activeDTCs);
      const dtcCountBadge = document.getElementById('dtc-count-badge');
      if (dtcCountBadge) {
        dtcCountBadge.innerText = `${activeDTCs.length} ACTIVE`;
        dtcCountBadge.style.color = activeDTCs.length > 0 ? 'var(--color-red)' : 'var(--color-green)';
      }
    }

    document.getElementById('twin-rpm').innerText = t.rpm || 0;
    document.getElementById('twin-speed').innerHTML = `${t.speedKmh || 0} <span style="font-size:9px;">KM/H</span>`;

    const gearNames = { '-1': 'R', '0': 'N', '1': '1', '2': '2', '3': '3', '4': '4', '5': '5', '6': '6' };
    document.getElementById('twin-gear').innerText = gearNames[t.gear?.toString()] || 'N';
    document.getElementById('twin-throttle').innerText = `${Math.round((t.load ?? t.throttle ?? 0) * 100)}%`;

    const boost = t.boostBar ?? t.boostPressure ?? 0;
    document.getElementById('twin-boost').innerText = boost >= 0 ? `+${boost.toFixed(2)} bar` : `${boost.toFixed(2)} bar`;

    if (t.engineConfigName) document.getElementById('twin-engine-name').innerText = t.engineConfigName;

    const driveTerrainEl = document.getElementById('twin-drive-terrain');
    if (driveTerrainEl && t.driveMode && t.terrainMode) {
      driveTerrainEl.innerText = `${t.driveMode} / ${t.terrainMode.replace('_', ' ')}`;
    }

    const splitEl = document.getElementById('twin-4wd-split');
    if (splitEl) {
      const split = t.frontTorqueSplit || 0;
      splitEl.innerText = split > 0 ? `${split}% Front (4WD)` : '0% (RWD 2H)';
    }

    const steerDeg = ((t.steeringAngle || 0) * 180 / Math.PI).toFixed(1);
    document.getElementById('twin-steer-angle').innerText = `${steerDeg}°`;
    document.getElementById('twin-brake-force').innerText = `${Math.round((t.pedalBrake ?? t.brake ?? 0) * 100)}%`;

    const lockupDiffEl = document.getElementById('twin-lockup-diff');
    if (lockupDiffEl) {
      const lu = t.convLockup ? 'LOCKED' : 'CONV SLIP';
      const dl = t.diffLockRear ? 'DIFF LOCKED' : 'OPEN';
      lockupDiffEl.innerText = `${lu} / ${dl}`;
    }

    const dpfEl = document.getElementById('twin-dpf-status');
    if (dpfEl) {
      dpfEl.innerText = `${(t.dpfSootPct ?? 0).toFixed(1)}% / ${(t.dpfDeltaP ?? 0).toFixed(1)} kPa`;
    }

    const assistEl = document.getElementById('twin-assist-status');
    if (assistEl) {
      const parts = [];
      if (t.hillDescentActive) parts.push('HDC');
      if (t.tractionControlActive) parts.push('TCS');
      assistEl.innerText = parts.length ? parts.join(' + ') : 'STANDBY';
    }

    document.getElementById('twin-odo').innerText = `${(t.odometerKm ?? t.distanceTraveled ?? 0).toFixed(2)} km`;
    document.getElementById('twin-ambient').innerText = `${t.ambientTemp || 28} °C / ${t.gradePct || 0}%`;

    // Sensors (spec tank capacity)
    const tankCap = vehicleSpec.fuelSystem.tankCapacityL.value;
    document.getElementById('sensor-coolant').innerText = `${(t.coolantTemp || 28).toFixed(1)} °C`;
    document.getElementById('sensor-oil').innerText = `${(t.oilPressureBar ?? t.oilPressure ?? 0).toFixed(2)} bar`;
    document.getElementById('sensor-fuel-press').innerText = `${(t.railPressureBar ?? t.fuelRailPressure ?? 0).toFixed(2)} bar`;
    document.getElementById('sensor-fuel-flow').innerText = `${(t.fuelFlowLph ?? t.fuelFlowRate ?? 0).toFixed(1)} L/h`;
    document.getElementById('sensor-exhaust').innerText = `${(t.exhaustTemp || 28).toFixed(1)} °C`;
    document.getElementById('sensor-brake').innerText = `${(t.brakeTempFront ?? t.brakeTemp ?? 28).toFixed(1)} °C`;
    document.getElementById('sensor-battery').innerText = `${(t.batteryVoltage || 12.6).toFixed(1)} V`;

    const fuelRatio = t.fuelLevel ?? ((t.fuelLevelPct ?? 100) / 100);
    const fuelLiters = (fuelRatio * tankCap).toFixed(1);
    document.getElementById('sensor-fuel-level').innerText = `${Math.round(fuelRatio * 100)}% (${fuelLiters} L)`;

    const pumpActive = t.liftPumpActive ?? t.fuelPumpActive ?? true;
    const pumpStateEl = document.getElementById('sensor-pump-state');
    if (pumpStateEl) {
      pumpStateEl.innerText = pumpActive ? 'ACTIVE' : 'OFFLINE';
      pumpStateEl.style.color = pumpActive ? 'var(--color-green)' : 'var(--color-red)';
    }

    document.getElementById('sensor-power').innerText = `${t.horsepower || 0} PS / ${t.torqueNm ?? t.torque ?? 0} Nm`;

    const dist = t.odometerKm ?? t.distanceTraveled ?? 0;
    const oilKm = Math.max(0, 10000 - Math.round(dist * 10));
    document.getElementById('pm-oil-km').innerText = `${oilKm.toLocaleString()} km`;

    const brakeMm = Math.max(2.0, (12.0 - dist * 0.015)).toFixed(1);
    document.getElementById('pm-brake-mm').innerText = `${brakeMm} mm`;
  }

  updateMlDiagnostics(ml) {
    if (!ml) return;
    this.mlDiagnostics = ml;

    const pill = document.getElementById('ml-status-pill');
    const pillText = document.getElementById('ml-status-text');
    const liveBadge = document.getElementById('ml-live-badge');
    const probLabel = document.getElementById('ml-live-prob-label');
    const metaEl = document.getElementById('ml-live-meta');
    const barFill = document.getElementById('ml-live-bar-fill');
    const barThresh = document.getElementById('ml-live-bar-thresh');

    const probPct = Math.max(0, Math.min(100, (ml.faultProbability ?? 0) * 100));
    const threshPct = Math.max(5, Math.min(95, (ml.thresholdUsed ?? 0.415) * 100));
    const st = ml.status || 'STANDBY';

    let pillCls = 'status-pill ml-standby';
    let badgeCls = 'ml-badge standby';
    let badgeTxt = st;
    if (st === 'NORMAL') {
      pillCls = 'status-pill ml-normal';
      badgeCls = 'ml-badge normal';
      badgeTxt = 'NORMAL';
    } else if (st === 'EARLY_WARNING') {
      pillCls = 'status-pill ml-early';
      badgeCls = 'ml-badge early';
      badgeTxt = 'EARLY FAULT WARN';
    } else if (st === 'FAULTY') {
      pillCls = 'status-pill ml-faulty';
      badgeCls = 'ml-badge faulty';
      badgeTxt = 'FAULTY';
    } else if (st === 'OFFLINE' || st === 'DISABLED') {
      pillCls = 'status-pill ml-offline';
      badgeCls = 'ml-badge standby';
      badgeTxt = st;
    }

    if (pill) pill.className = pillCls;
    if (pillText) {
      pillText.innerText = st === 'STANDBY' || st === 'OFFLINE' || st === 'DISABLED'
        ? `ML: ${st}`
        : `ML: ${ml.label || st} (${probPct.toFixed(0)}%)`;
    }
    if (liveBadge) {
      liveBadge.className = badgeCls;
      liveBadge.innerText = badgeTxt;
    }
    if (probLabel) {
      const normalPct = (100 - probPct).toFixed(1);
      probLabel.innerText = `Fault Risk: ${probPct.toFixed(1)}% (Normal: ${normalPct}%)`;
    }
    if (metaEl) {
      const leadTxt = ml.mlLeadTimeMs != null ? `+${ml.mlLeadTimeMs}ms lead` : (ml.earlyWarning ? 'Pre-DTC Alert' : `${ml.inferenceMs || 0}ms`);
      metaEl.innerText = `Thresh: ${threshPct.toFixed(1)}% • ${leadTxt}`;
    }
    if (barFill) {
      barFill.style.width = `${probPct.toFixed(1)}%`;
      barFill.classList.toggle('is-fault', st === 'FAULTY');
      barFill.classList.toggle('is-warn', st === 'EARLY_WARNING');
    }
    if (barThresh) {
      barThresh.style.left = `${threshPct.toFixed(1)}%`;
    }

    this._drawMlSparkline(ml.history || [], ml.thresholdUsed ?? 0.415);

    if (st !== this._lastMlStatus && (st === 'EARLY_WARNING' || st === 'FAULTY' || (this._lastMlStatus === 'FAULTY' && st === 'NORMAL'))) {
      const logType = st === 'NORMAL' ? 'highlight' : 'alert';
      const note = st === 'EARLY_WARNING'
        ? `ML EARLY WARNING: Fault risk ${probPct.toFixed(1)}% detected BEFORE DTC confirmation`
        : st === 'FAULTY'
          ? `ML ENGINE FAULT: RandomForest classified FAULTY (${probPct.toFixed(1)}%)`
          : `ML ENGINE RECOVERY: Fault risk returned to NORMAL (${probPct.toFixed(1)}%)`;
      this.diag.logTerminal(note, logType);
    }
    this._lastMlStatus = st;

    if (this.views && this.views.activeView === 'ml-fault-ai') {
      this.views.update({
        ...(this.views.latestState || {}),
        mlDiagnostics: this.mlDiagnostics
      });
    }
  }

  _drawMlSparkline(history, threshold = 0.415) {
    const canvas = document.getElementById('ml-live-sparkline');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle threshold guide
    const ty = h - 5 - Math.max(0, Math.min(1, threshold)) * (h - 10);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, ty);
    ctx.lineTo(w, ty);
    ctx.stroke();
    ctx.setLineDash([]);

    if (!history || history.length < 2) {
      ctx.fillStyle = '#64748b';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText('Awaiting ML inference stream...', 10, h / 2 + 3);
      return;
    }

    const n = history.length;
    ctx.beginPath();
    ctx.strokeStyle = '#00e5ff';
    ctx.lineWidth = 1.8;
    history.forEach((pt, i) => {
      const x = (i / Math.max(1, n - 1)) * (w - 8) + 4;
      const y = h - 5 - Math.max(0, Math.min(1, pt.faultProbability ?? 0)) * (h - 10);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const last = history[n - 1];
    const lx = w - 4;
    const ly = h - 5 - Math.max(0, Math.min(1, last.faultProbability ?? 0)) * (h - 10);
    ctx.beginPath();
    ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = (last.faultProbability ?? 0) >= threshold ? '#ef4444' : '#10b981';
    ctx.fill();
  }

  initUIControls() {
    const camBtns = [
      { id: 'btn-cam-iso', name: 'iso' },
      { id: 'btn-cam-engine', name: 'engine' },
      { id: 'btn-cam-fuel', name: 'fuel' },
      { id: 'btn-cam-chassis', name: 'chassis' }
    ];

    camBtns.forEach(cb => {
      const el = document.getElementById(cb.id);
      if (el) {
        el.addEventListener('click', () => {
          camBtns.forEach(b => document.getElementById(b.id)?.classList.remove('active'));
          el.classList.add('active');
          this.twin3d.setCameraPreset(cb.name);
        });
      }
    });

    const btnHealthToggle = document.getElementById('btn-toggle-health');
    if (btnHealthToggle) {
      btnHealthToggle.addEventListener('click', () => {
        this.twin3d.healthMode = !this.twin3d.healthMode;
        btnHealthToggle.classList.toggle('active', this.twin3d.healthMode);
        this.diag.logTerminal(`Diagnostic Health Shaders: ${this.twin3d.healthMode ? 'ENABLED' : 'DISABLED'}`, 'highlight');
      });
    }

    const port = branding.network.backendPort || 8085;
    this._triggerMlScan = async () => {
      try {
        const res = await fetch(`http://localhost:${port}/api/v1/vehicles/${this.selectedVehicleId}/ml-diagnostics/predict`, {
          method: 'POST'
        });
        if (res.ok) {
          const d = await res.json();
          if (d.mlDiagnostics) this.updateMlDiagnostics(d.mlDiagnostics);
          this.diag.logTerminal('On-demand ML fault scan completed.', 'highlight');
        }
      } catch (_e) {
        this.diag.logTerminal('ML backend unreachable for immediate scan.', 'alert');
      }
    };
    this._updateMlConfig = async (cfg) => {
      try {
        const res = await fetch(`http://localhost:${port}/api/v1/vehicles/${this.selectedVehicleId}/ml-diagnostics/config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cfg)
        });
        if (res.ok) {
          const d = await res.json();
          if (d.mlDiagnostics) this.updateMlDiagnostics(d.mlDiagnostics);
        }
      } catch (_e) {
        // Offline
      }
    };

    document.getElementById('ml-status-pill')?.addEventListener('click', () => {
      this.views?.setView('ml-fault-ai');
    });
    document.getElementById('btn-ml-open-view')?.addEventListener('click', () => {
      this.views?.setView('ml-fault-ai');
    });
    document.getElementById('btn-ml-scan-live')?.addEventListener('click', () => {
      this._triggerMlScan?.();
    });

    document.getElementById('btn-clear-dtcs')?.addEventListener('click', async () => {
      this.diag.updateDTCList([]);
      const dtcCountBadge = document.getElementById('dtc-count-badge');
      if (dtcCountBadge) {
        dtcCountBadge.innerText = '0 ACTIVE';
        dtcCountBadge.style.color = 'var(--color-green)';
      }
      try {
        await fetch(`http://localhost:${port}/api/dtcs/reset`, { method: 'POST' });
      } catch (e) {
        // Offline BroadcastChannel mode
      }
      this.diag.logTerminal('Active DTC log cleared in Cloud Shadow.', 'highlight');
    });

    document.getElementById('btn-clear-term')?.addEventListener('click', () => {
      const term = document.getElementById('ingest-log');
      if (term) term.innerHTML = '';
    });

    // NOC Left Navigation Rail (Views 1..8)
    const navEl = document.getElementById('noc-nav');
    if (navEl) {
      navEl.innerHTML = NOC_VIEWS.map((v, idx) => `
        <button class="noc-nav-btn ${idx === 0 ? 'active' : ''}" data-noc-view="${v.id}">${v.label}</button>
      `).join('');
      navEl.querySelectorAll('.noc-nav-btn').forEach((btn) => {
        btn.addEventListener('click', () => this.views.setView(btn.dataset.nocView));
      });
    }

    // Section 13 Accessibility: Keyboard navigation across NOC Views (1..9, 0, -, [ / ])
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      const idxMap = { '1': 0, '2': 1, '3': 2, '4': 3, '5': 4, '6': 5, '7': 6, '8': 7, '9': 8, '0': 9, '-': 10 };
      if (idxMap[e.key] !== undefined && NOC_VIEWS[idxMap[e.key]]) {
        this.views.setView(NOC_VIEWS[idxMap[e.key]].id);
      } else if (e.key === '[' || e.key === ']') {
        const cur = NOC_VIEWS.findIndex((v) => v.id === this.views.activeView);
        const next = e.key === ']'
          ? (cur + 1) % NOC_VIEWS.length
          : (cur - 1 + NOC_VIEWS.length) % NOC_VIEWS.length;
        this.views.setView(NOC_VIEWS[next].id);
      }
    });

    // Theme Toggle (Dark / Light)
    const themeBtn = document.getElementById('btn-theme-toggle');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const isLight = document.body.classList.toggle('theme-light');
        themeBtn.textContent = isLight ? 'DARK' : 'LIGHT';
      });
    }

    // Fleet Vehicle Selector (/api/v1/vehicles)
    const vSel = document.getElementById('twin-vehicle-select');
    const loadFleetList = async () => {
      try {
        const res = await fetch(`http://localhost:${port}/api/v1/vehicles`);
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.vehicles)) {
          this.fleetVehicles = data.vehicles;
          if (vSel) {
            const prev = vSel.value;
            vSel.innerHTML = data.vehicles.map((v) => `
              <option value="${v.vin}">${v.label} (${v.healthOverall}%)</option>
            `).join('');
            vSel.value = data.vehicles.some((v) => v.vin === prev) ? prev : data.vehicles[0].vin;
          }
        }
      } catch (_e) {
        // Offline BroadcastChannel mode
      }
    };
    this._loadFleetList = loadFleetList;
    this._syncServerSession = async () => {
      try {
        const sRes = await fetch(`http://localhost:${port}/api/v1/sessions`);
        if (!sRes.ok) return;
        const { sessions } = await sRes.json();
        if (sessions?.length) {
          const rRes = await fetch(`http://localhost:${port}/api/v1/replay/${sessions[sessions.length - 1].id}`);
          if (rRes.ok) {
            const rJson = await rRes.json();
            if (Array.isArray(rJson.frames) && rJson.frames.length) {
              this.localRecordedFrames = rJson.frames.map((f) => ({
                telemetry: f.telemetry || f,
                activeDTCs: (f.activeDtcCodes || []).map((c) => ({ code: c, severity: 'HIGH', title: c }))
              }));
              this.replayMode = true;
              this._scrubReplayFrame(0);
              this.views?._renderViewContainer();
            }
          }
        }
      } catch (_e) {
        // Offline
      }
    };
    loadFleetList();

    if (vSel) {
      vSel.addEventListener('change', async (e) => {
        this.selectedVehicleId = e.target.value;
        const vinLabel = document.getElementById('twin-vin-label');
        if (vinLabel) vinLabel.textContent = `VIN: ${this.selectedVehicleId}`;
        try {
          const [stRes, hRes, rRes, dRes, mlRes] = await Promise.all([
            fetch(`http://localhost:${port}/api/v1/vehicles/${this.selectedVehicleId}/state`),
            fetch(`http://localhost:${port}/api/v1/vehicles/${this.selectedVehicleId}/health`),
            fetch(`http://localhost:${port}/api/v1/vehicles/${this.selectedVehicleId}/rul`),
            fetch(`http://localhost:${port}/api/v1/vehicles/${this.selectedVehicleId}/dtcs`),
            fetch(`http://localhost:${port}/api/v1/vehicles/${this.selectedVehicleId}/ml-diagnostics`)
          ]);
          if (stRes.ok) {
            const st = await stRes.json();
            const h = hRes.ok ? (await hRes.json()).health : null;
            const r = rRes.ok ? (await rRes.json()).rul : null;
            const d = dRes.ok ? await dRes.json() : {};
            const mlJson = mlRes.ok ? await mlRes.json() : {};
            this.handleTelemetryFrame(st.telemetry, h, d.activeDTCs, st.streamStats, r, d.pendingDTCs, d.dtcHistory, mlJson.mlDiagnostics);
          }
        } catch (_err) {
          // Offline mode
        }
      });
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new DigitalTwinApp();
});
