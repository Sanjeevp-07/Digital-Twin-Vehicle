import branding from '@shared/branding.config.json';

// Connected Vehicle Telematics Control Unit (TCU) — Schema v3 (30 to 60 Hz)
export class VehicleTelematicsGateway {
  constructor(physics, car, engine, fluids, ui) {
    this.physics = physics;
    this.car = car;
    this.engine = engine;
    this.fluids = fluids;
    this.ui = ui;

    this.vin = branding.vinDemo;
    const port = branding.network.backendPort || 8085;
    this.wsUrl = `ws://localhost:${port}?role=vehicle`;
    this.socket = null;
    this.connected = false;
    this.packetsSent = 0;
    this.txInterval = null;
    this.lastSeq = 0;

    // Dual-channel BroadcastChannel fallback
    this.broadcastChannel = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.broadcastChannel = new BroadcastChannel('connected_car_telematics_stream');
      } catch (e) {
        console.warn('BroadcastChannel not supported in this environment');
      }
    }

    this.connect();
    this.startStreaming();
  }

  connect() {
    try {
      this.socket = new WebSocket(this.wsUrl);

      this.socket.onopen = () => {
        this.connected = true;
        this.updatePillUI();
        this.physics.log(`Telematics Gateway connected to Cloud Twin (v3 schema, Port ${branding.network.backendPort})`, 'highlight');
      };

      this.socket.onclose = () => {
        this.connected = false;
        this.updatePillUI();
        setTimeout(() => this.connect(), 3000);
      };

      this.socket.onerror = () => {
        this.connected = false;
        this.updatePillUI();
      };
    } catch (e) {
      this.connected = false;
      this.updatePillUI();
      setTimeout(() => this.connect(), 3000);
    }
  }

  startStreaming() {
    // 60 Hz publish aligned with 120 Hz Worker snapshots
    this.txInterval = setInterval(() => {
      this.transmitFrame();
    }, 16);
  }

  transmitFrame() {
    const v3 = this.physics.latestV3Frame;
    if (!v3) return;
    if (v3.seq === this.lastSeq) return; // Avoid duplicate re-sends
    this.lastSeq = v3.seq;

    const payload = {
      ...v3,
      vin: this.vin,
      vehicleModel: branding.productName,
      timestamp: Date.now(),
      explodedFactor: Number((this.ui?.explodedFactor || 0).toFixed(2)),
      dynoRollersActive: !!(this.car?.dynoRollersGroup?.visible),
      // Legacy aliases kept until Phase 3.8 migrates all consumers strictly to v3 names
      torque: v3.torqueNm,
      boostPressure: v3.boostBar,
      oilPressure: v3.oilPressureBar,
      fuelRailPressure: v3.railPressureBar,
      fuelPumpActive: v3.liftPumpActive,
      brakeTemp: v3.brakeTempFront,
      distanceTraveled: v3.odometerKm,
      engineConfig: v3.engineVariant
    };

    const envelope = {
      type: 'TELEMETRY_FRAME',
      schemaVersion: 3,
      vin: this.vin,
      seq: v3.seq,
      payload
    };

    const serialized = JSON.stringify(envelope);

    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(serialized);
      this.packetsSent++;
    }

    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage(envelope);
    }

    this.updatePillUI();
  }

  updatePillUI() {
    const pill = document.getElementById('cloud-telematics-pill');
    if (!pill) return;

    if (this.connected) {
      pill.innerHTML = `<span class="status-dot-live"></span> CLOUD TWIN v3: ONLINE <span style="font-size:9px; color:#94a3b8;">(seq #${this.lastSeq})</span>`;
      pill.style.borderColor = 'rgba(16, 185, 129, 0.45)';
    } else {
      pill.innerHTML = `<span class="status-dot-amber"></span> LOCAL BUS v3 <span style="font-size:9px; color:#94a3b8;">(seq #${this.lastSeq})</span>`;
      pill.style.borderColor = 'rgba(212, 163, 89, 0.45)';
    }
  }
}
