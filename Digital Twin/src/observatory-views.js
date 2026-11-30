import vehicleSpec from '@shared/vehicle-spec.scorpio-n.json';
import electricalMap from '@shared/electrical-map.json';
import { FlowSchematic2D } from '@shared/flow-schematic-2d.js';

export const NOC_VIEWS = [
  { id: 'live', label: '1. Live Twin' },
  { id: 'powertrain', label: '2. Powertrain' },
  { id: 'fuel-air', label: '3. Fuel & Air' },
  { id: 'electrical', label: '4. Electrical & Relays' },
  { id: 'thermal', label: '5. Thermal & Oil' },
  { id: 'driveline', label: '6. Driveline & 4x4' },
  { id: 'diagnostics', label: '7. Diagnostics & FF' },
  { id: 'health-rul', label: '8. Health & RUL' },
  { id: 'fleet', label: '9. Fleet Ops' },
  { id: 'replay', label: '10. Session Replay' },
  { id: 'reports', label: '11. Exec Report' }
];

const START_STEPS = ['IDLE', 'INTERLOCK_CHECK', 'MAIN_RELAY_ON', 'GLOW_PREHEAT', 'CRANKING', 'RUNNING'];

export class ObservatoryViews {
  constructor(mountId, callbacks = {}) {
    this.mount = document.getElementById(mountId);
    this.callbacks = callbacks;
    this.activeView = 'live';
    this.dtcFilterStatus = 'ALL';
    this.dtcFilterSeverity = 'ALL';
    this.selectedDtcCode = null;
    this.latestState = null;

    this.fuelAirSchematic = null;
    this.elecSchematic = null;

    if (this.mount) {
      this._renderViewContainer();
    }
  }

  setView(viewId) {
    if (!NOC_VIEWS.some((v) => v.id === viewId)) return;
    this.activeView = viewId;
    document.querySelectorAll('.noc-nav-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.nocView === viewId)
    );

    const liveDeck = document.getElementById('noc-live-deck');
    if (liveDeck) {
      liveDeck.style.display = viewId === 'live' ? 'contents' : 'none';
    }
    if (this.mount) {
      this.mount.style.display = viewId === 'live' ? 'none' : 'flex';
      if (viewId !== 'live') {
        this._renderViewContainer();
        if (this.latestState) this.update(this.latestState);
      }
    }
  }

  _renderViewContainer() {
    if (!this.mount) return;

    if (this.activeView === 'powertrain') {
      this.mount.innerHTML = `
        <div class="card" style="flex:1;">
          <div class="card-header">
            <div class="card-title">Powertrain Operating Envelope &amp; Firing Order</div>
            <span class="badge-mon">MONITORING ONLY</span>
          </div>
          <canvas id="obs-pt-curve" width="620" height="190" class="obs-canvas"></canvas>
          <div class="telemetry-grid" style="margin-top:10px; grid-template-columns: repeat(4, 1fr);">
            <div class="telemetry-item"><span class="t-label">Engine Speed</span><span class="t-val" id="opt-rpm">0 RPM</span></div>
            <div class="telemetry-item"><span class="t-label">Output / Torque</span><span class="t-val" id="opt-tq">0 kW / 0 Nm</span></div>
            <div class="telemetry-item"><span class="t-label">Boost / Target</span><span class="t-val" id="opt-boost">0.00 / 0.00 bar</span></div>
            <div class="telemetry-item"><span class="t-label">Turbo / Exhaust</span><span class="t-val" id="opt-turbo">0 RPM / 28 °C</span></div>
          </div>
          <div class="obs-subhead">Injector Pulse Widths — Firing Order 1-3-4-2</div>
          <div class="obs-inj-grid" id="opt-inj-grid">
            ${[1, 3, 4, 2].map((cyl, idx) => `
              <div class="obs-inj-cell">
                <span class="k">CYL ${cyl}</span>
                <div class="inj-track"><div class="inj-fill" id="opt-inj-${idx}" style="width:0%"></div></div>
                <strong id="opt-inj-v-${idx}">0.0 ms</strong>
              </div>
            `).join('')}
          </div>
        </div>
      `;
      return;
    }

    if (this.activeView === 'fuel-air') {
      this.mount.innerHTML = `
        <div class="card" style="flex:1;">
          <div class="card-header">
            <div class="card-title">Fuel Rail, Intake Boost, EGR &amp; DPF Aftertreatment</div>
            <span class="badge-mon">READ-ONLY FLOW</span>
          </div>
          <div class="telemetry-grid" style="grid-template-columns: repeat(3, 1fr);">
            <div class="telemetry-item"><span class="t-label">HP Rail / Target</span><span class="t-val" id="ofa-rail">0 / 0 bar</span></div>
            <div class="telemetry-item"><span class="t-label">Fuel Flow Rate</span><span class="t-val" id="ofa-flow">0.0 L/h</span></div>
            <div class="telemetry-item"><span class="t-label">Filter Restriction</span><span class="t-val" id="ofa-filter">0%</span></div>
            <div class="telemetry-item"><span class="t-label">EGR Valve Pos</span><span class="t-val" id="ofa-egr">0%</span></div>
            <div class="telemetry-item"><span class="t-label">DPF Soot / ΔP</span><span class="t-val" id="ofa-dpf">12% / 4.2 kPa</span></div>
            <div class="telemetry-item"><span class="t-label">DPF Regen State</span><span class="t-val" id="ofa-regen">IDLE</span></div>
          </div>
          <div class="obs-subhead">2D Fuel &amp; Air Path Schematic</div>
          <div id="obs-fuel-flow2d"></div>
        </div>
      `;
      this.fuelAirSchematic = new FlowSchematic2D('obs-fuel-flow2d', { initialLayer: 'fuel', readOnly: true });
      return;
    }

    if (this.activeView === 'electrical') {
      this.mount.innerHTML = `
        <div class="card" style="flex:1;">
          <div class="card-header">
            <div class="card-title">12V Electrical Bus, PDC Relays &amp; Start Sequence</div>
            <span class="badge-mon">LIVE PDC TELEMETRY</span>
          </div>
          <div class="telemetry-grid" style="grid-template-columns: repeat(4, 1fr);">
            <div class="telemetry-item"><span class="t-label">12V Battery</span><span class="t-val" id="oel-batt">12.6 V / 88%</span></div>
            <div class="telemetry-item"><span class="t-label">Alternator Out</span><span class="t-val" id="oel-alt">0 A / 0.0 V</span></div>
            <div class="telemetry-item"><span class="t-label">Starter Draw</span><span class="t-val" id="oel-starter">0 A (OFF)</span></div>
            <div class="telemetry-item"><span class="t-label">Glow Plugs</span><span class="t-val" id="oel-glow">OFF</span></div>
          </div>
          <div class="obs-subhead">6-Step Engine Start Sequence Monitor</div>
          <div class="start-seq-bar" id="oel-start-seq">
            ${START_STEPS.map((st, idx) => `<div class="seq-pill" data-seq-step="${st}">${idx + 1}. ${st.replace('_', ' ')}</div>`).join('')}
          </div>
          <div class="obs-split-two">
            <div>
              <div class="obs-subhead">PDC Relays (10) &amp; Fuses (9)</div>
              <div class="obs-relay-grid" id="oel-relay-grid">
                ${electricalMap.relays.map((r) => `
                  <div class="obs-relay-chip" data-r="${r.id}" data-f="${r.fuseId}">
                    <span>${r.label.replace(' Relay', '')}</span>
                    <strong id="oel-rc-${r.id}">OFF / OK</strong>
                  </div>
                `).join('')}
              </div>
            </div>
            <div>
              <div class="obs-subhead">12V Single-Line Schematic</div>
              <div id="obs-elec-flow2d"></div>
            </div>
          </div>
        </div>
      `;
      this.elecSchematic = new FlowSchematic2D('obs-elec-flow2d', { initialLayer: 'electrical', readOnly: true });
      return;
    }

    if (this.activeView === 'thermal') {
      this.mount.innerHTML = `
        <div class="card" style="flex:1;">
          <div class="card-header">
            <div class="card-title">Thermal Loop, Thermostat, Cooling Fan &amp; Lubrication</div>
            <span class="badge-mon">LUMPED THERMAL ODE</span>
          </div>
          <div class="telemetry-grid" style="grid-template-columns: repeat(4, 1fr);">
            <div class="telemetry-item"><span class="t-label">Coolant Temp</span><span class="t-val" id="oth-cool">28.0 °C</span></div>
            <div class="telemetry-item"><span class="t-label">Thermostat Valve</span><span class="t-val" id="oth-tstat">0% OPEN</span></div>
            <div class="telemetry-item"><span class="t-label">Radiator Fan</span><span class="t-val" id="oth-fan">OFF</span></div>
            <div class="telemetry-item"><span class="t-label">Oil Sump Temp</span><span class="t-val" id="oth-oilt">28.0 °C</span></div>
            <div class="telemetry-item"><span class="t-label">Oil Pressure</span><span class="t-val" id="oth-oilp">0.00 bar</span></div>
            <div class="telemetry-item"><span class="t-label">Exhaust Manifold</span><span class="t-val" id="oth-exh">28.0 °C</span></div>
            <div class="telemetry-item"><span class="t-label">AT Fluid Temp</span><span class="t-val" id="oth-trans">35.0 °C</span></div>
            <div class="telemetry-item"><span class="t-label">Brakes (F / R)</span><span class="t-val" id="oth-brake">28 / 28 °C</span></div>
          </div>
        </div>
      `;
      return;
    }

    if (this.activeView === 'driveline') {
      this.mount.innerHTML = `
        <div class="card" style="flex:1;">
          <div class="card-header">
            <div class="card-title">4XPLOR 4x4 Driveline, Transfer Case &amp; Wheel Slip Matrix</div>
            <span class="badge-mon">KINEMATIC MIRROR</span>
          </div>
          <div class="telemetry-grid" style="grid-template-columns: repeat(4, 1fr);">
            <div class="telemetry-item"><span class="t-label">Gear / Selector</span><span class="t-val" id="odl-gear">N</span></div>
            <div class="telemetry-item"><span class="t-label">Converter Lock-Up</span><span class="t-val" id="odl-lockup">CONV</span></div>
            <div class="telemetry-item"><span class="t-label">Transfer Case</span><span class="t-val" id="odl-tcase">2H</span></div>
            <div class="telemetry-item"><span class="t-label">Rear Diff Lock</span><span class="t-val" id="odl-difflock">OPEN</span></div>
            <div class="telemetry-item"><span class="t-label">Front Axle Torque</span><span class="t-val" id="odl-ftq">0 Nm (0%)</span></div>
            <div class="telemetry-item"><span class="t-label">Rear Axle Torque</span><span class="t-val" id="odl-rtq">0 Nm (100%)</span></div>
            <div class="telemetry-item"><span class="t-label">Terrain / Drive</span><span class="t-val" id="odl-modes">2H / ZAP</span></div>
            <div class="telemetry-item"><span class="t-label">HDC / TCS</span><span class="t-val" id="odl-assists">STANDBY</span></div>
          </div>
          <div class="obs-subhead">Per-Wheel Speed &amp; Longitudinal Slip Ratio</div>
          <div class="obs-wheel-grid">
            ${['FL', 'FR', 'RL', 'RR'].map((w, i) => `
              <div class="obs-wheel-card">
                <div class="w-title">${w} WHEEL</div>
                <div class="w-spd" id="odl-ws-${i}">0.0 km/h</div>
                <div class="w-slip" id="odl-sl-${i}">Slip: 0.0%</div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
      return;
    }

    if (this.activeView === 'diagnostics') {
      this.mount.innerHTML = `
        <div class="card" style="flex:1;">
          <div class="card-header">
            <div class="card-title">OBD-II Scanner &amp; 5s Pre-Trigger Freeze-Frame Inspector</div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button id="odg-export-csv" class="viewport-btn">Export CSV</button>
              <button id="odg-export-pdf" class="viewport-btn">Print / PDF</button>
              <button id="odg-clear-dtcs" class="viewport-btn" style="border-color:var(--color-red);color:var(--color-red);">Service Clear</button>
            </div>
          </div>
          <div class="obs-filter-bar">
            <div class="filter-group">
              ${['ALL', 'CONFIRMED', 'PENDING', 'HISTORY'].map((st) => `
                <button class="viewport-btn ${this.dtcFilterStatus === st ? 'active' : ''}" data-dtc-st="${st}">${st}</button>
              `).join('')}
            </div>
            <div class="filter-group">
              ${['ALL', 'CRITICAL', 'HIGH', 'MODERATE', 'INFO'].map((sv) => `
                <button class="viewport-btn ${this.dtcFilterSeverity === sv ? 'active' : ''}" data-dtc-sv="${sv}">${sv}</button>
              `).join('')}
            </div>
          </div>
          <div class="obs-diag-split">
            <div class="obs-dtc-scroll" id="odg-dtc-list"></div>
            <div class="obs-ff-pane" id="odg-ff-pane">
              <div class="obs-subhead">Select a DTC to inspect Freeze Frame &amp; 5s Pre-Trigger Buffer</div>
              <canvas id="odg-pretrig-canvas" width="320" height="105" class="obs-canvas"></canvas>
              <div id="odg-ff-channels" class="ff-channels-table"></div>
            </div>
          </div>
        </div>
      `;
      this.mount.querySelectorAll('[data-dtc-st]').forEach((b) =>
        b.addEventListener('click', () => {
          this.dtcFilterStatus = b.dataset.dtcSt;
          this._renderViewContainer();
          if (this.latestState) this.update(this.latestState);
        })
      );
      this.mount.querySelectorAll('[data-dtc-sv]').forEach((b) =>
        b.addEventListener('click', () => {
          this.dtcFilterSeverity = b.dataset.dtcSv;
          this._renderViewContainer();
          if (this.latestState) this.update(this.latestState);
        })
      );
      this.mount.querySelector('#odg-export-csv')?.addEventListener('click', () => this._exportDtcCsv());
      this.mount.querySelector('#odg-export-pdf')?.addEventListener('click', () => window.print());
      this.mount.querySelector('#odg-clear-dtcs')?.addEventListener('click', () => this.callbacks.onClearDtcs?.());
      return;
    }

    if (this.activeView === 'health-rul') {
      this.mount.innerHTML = `
        <div class="card" style="flex:1;">
          <div class="card-header">
            <div class="card-title">Weighted 6-Axis Health Radar &amp; RUL Confidence Bands</div>
            <span class="badge-mon">SECTION 7.3 &amp; 12</span>
          </div>
          <div class="obs-split-two">
            <div>
              <canvas id="ohr-radar" width="300" height="240" class="obs-canvas"></canvas>
            </div>
            <div id="ohr-rul-grid" class="obs-rul-grid"></div>
          </div>
        </div>
      `;
      return;
    }

    if (this.activeView === 'fleet') {
      this.mount.innerHTML = `
        <div class="card" style="flex:1;">
          <div class="card-header">
            <div class="card-title">Scorpio-N Commercial Fleet Matrix, Corridor Map &amp; Alerts Feed</div>
            <button id="ofl-refresh" class="viewport-btn">Refresh Fleet</button>
          </div>
          <div class="obs-split-two">
            <div>
              <div class="obs-subhead">Tracked Fleet Vehicles</div>
              <div id="ofl-table" class="ofl-table"></div>
              <div class="obs-subhead">Fleet Alerts Feed</div>
              <div id="ofl-alerts" class="ofl-alerts"></div>
            </div>
            <div>
              <div class="obs-subhead">Telematics Corridor Map</div>
              <canvas id="ofl-map" width="360" height="240" class="obs-canvas"></canvas>
            </div>
          </div>
        </div>
      `;
      this.mount.querySelector('#ofl-refresh')?.addEventListener('click', () => {
        this.callbacks.onRefreshFleet?.();
      });
      this._renderFleetView();
      return;
    }

    if (this.activeView === 'replay') {
      const frames = this.callbacks.getRecordedFrames?.() || [];
      const curIdx = this.callbacks.getReplayIndex?.() ?? Math.max(0, frames.length - 1);
      const isPlaying = this.callbacks.isReplayPlaying?.() || false;
      const isActive = this.callbacks.isReplayMode?.() || false;
      this.mount.innerHTML = `
        <div class="card" style="flex:1;">
          <div class="card-header">
            <div class="card-title">Session Recorder, Timeline Scrubber &amp; Incident Replay</div>
            <span class="badge-mon">${isActive ? 'REPLAY MODE' : 'LIVE CAPTURE'}</span>
          </div>
          <div class="filter-group" style="margin-bottom:8px;">
            <button id="orp-toggle-play" class="viewport-btn">${isPlaying ? 'Pause Replay' : 'Play Recorded'}</button>
            <button id="orp-return-live" class="viewport-btn ${!isActive ? 'active' : ''}">Return to Live</button>
            <button id="orp-jump-dtc" class="viewport-btn" style="border-color:var(--color-amber);color:var(--color-amber);">Jump to DTC Incident</button>
            <button id="orp-load-backend" class="viewport-btn">Sync Server Sessions</button>
          </div>
          <div style="display:flex;align-items:center;gap:10px;margin:8px 0;">
            <span style="font-family:var(--font-mono);font-size:11px;min-width:95px;" id="orp-counter">Frame ${curIdx + 1} / ${Math.max(1, frames.length)}</span>
            <input type="range" id="orp-scrubber" min="0" max="${Math.max(0, frames.length - 1)}" value="${curIdx}" style="flex:1;" />
          </div>
          <div id="orp-summary" class="telemetry-grid" style="grid-template-columns: repeat(4, 1fr);">
            <div class="telemetry-item"><span class="t-label">Replay SEQ</span><span class="t-val" id="orp-seq">#0</span></div>
            <div class="telemetry-item"><span class="t-label">Speed / RPM</span><span class="t-val" id="orp-spd">0 km/h / 0</span></div>
            <div class="telemetry-item"><span class="t-label">Coolant / Oil</span><span class="t-val" id="orp-thm">28 °C / 0.0 bar</span></div>
            <div class="telemetry-item"><span class="t-label">Active DTCs</span><span class="t-val" id="orp-dtcs">0</span></div>
          </div>
          <div class="obs-subhead">Incident Marker Timeline (Red = Fault Active)</div>
          <canvas id="orp-timeline" width="600" height="72" class="obs-canvas"></canvas>
        </div>
      `;
      this.mount.querySelector('#orp-scrubber')?.addEventListener('input', (e) => {
        this.callbacks.onScrubFrame?.(Number(e.target.value));
      });
      this.mount.querySelector('#orp-toggle-play')?.addEventListener('click', () => {
        this.callbacks.onToggleReplayPlay?.();
        this._renderViewContainer();
      });
      this.mount.querySelector('#orp-return-live')?.addEventListener('click', () => {
        this.callbacks.onStopReplay?.();
        this._renderViewContainer();
      });
      this.mount.querySelector('#orp-jump-dtc')?.addEventListener('click', () => {
        this.callbacks.onJumpToIncident?.();
      });
      this.mount.querySelector('#orp-load-backend')?.addEventListener('click', () => {
        this.callbacks.onLoadServerSession?.();
      });
      this._renderReplayTimeline();
      return;
    }

    if (this.activeView === 'reports') {
      this.mount.innerHTML = `
        <div class="card" style="flex:1;">
          <div class="card-header">
            <div class="card-title">Executive Session Summary &amp; Audit Report (PDF)</div>
            <div class="filter-group">
              <button id="ore-print-pdf" class="viewport-btn active">Generate / Print PDF (&lt;5s)</button>
              <button id="ore-dl-json" class="viewport-btn">Export JSON</button>
            </div>
          </div>
          <div id="ore-report-body" class="ore-report-body"></div>
        </div>
      `;
      this.mount.querySelector('#ore-print-pdf')?.addEventListener('click', () => window.print());
      this.mount.querySelector('#ore-dl-json')?.addEventListener('click', () => this._downloadExecutiveJson());
      this._renderExecutiveReport();
    }
  }

  update(state, dt = 0.03) {
    this.latestState = state;
    if (!state || this.activeView === 'live' || !this.mount) return;
    const t = state.telemetry || {};

    if (this.activeView === 'powertrain') {
      this._set('opt-rpm', `${Math.round(t.rpm || 0)} RPM`);
      this._set('opt-tq', `${Math.round(t.horsepower || 0)} PS / ${Math.round(t.torqueNm || 0)} Nm`);
      this._set('opt-boost', `${(t.boostBar ?? 0).toFixed(2)} / ${(t.boostTarget ?? 0).toFixed(2)} bar`);
      this._set('opt-turbo', `${Math.round(t.turboRpm || 0)} RPM / ${Math.round(t.exhaustTemp || 28)} °C`);
      const pulses = Array.isArray(t.injectorPulse) ? t.injectorPulse : [0, 0, 0, 0];
      [1, 3, 4, 2].forEach((cyl, idx) => {
        const pw = Number(pulses[cyl - 1] ?? 0);
        const bar = this.mount.querySelector(`#opt-inj-${idx}`);
        if (bar) bar.style.width = `${Math.min(100, (pw / 8) * 100)}%`;
        this._set(`opt-inj-v-${idx}`, `${pw.toFixed(2)} ms`);
      });
      this._drawPowertrainCurve(t);
      return;
    }

    if (this.activeView === 'fuel-air') {
      this._set('ofa-rail', `${Math.round(t.railPressureBar || 0)} / ${Math.round(t.railTargetBar || 0)} bar`);
      this._set('ofa-flow', `${(t.fuelFlowLph ?? 0).toFixed(1)} L/h`);
      this._set('ofa-filter', `${Math.round((t.filterRestriction ?? 0) * 100)}%`);
      this._set('ofa-egr', `${Math.round((t.egrPosition ?? 0) * 100)}%`);
      this._set('ofa-dpf', `${Math.round(t.dpfSootPct ?? 0)}% / ${(t.dpfDeltaP ?? 0).toFixed(1)} kPa`);
      const regMap = { 0: 'IDLE', 1: 'PASSIVE', 2: 'ACTIVE REGEN', 3: 'CLOGGED DERATE' };
      this._set('ofa-regen', regMap[t.dpfRegenState || 0] || 'IDLE');
      this.fuelAirSchematic?.update(t, dt);
      return;
    }

    if (this.activeView === 'electrical') {
      this._set('oel-batt', `${(t.batteryVoltage ?? 12.6).toFixed(2)} V / ${Math.round(t.batterySoc ?? 88)}%`);
      this._set('oel-alt', `${Math.round(t.alternatorCurrent ?? 0)} A / ${(t.alternatorVoltage ?? 0).toFixed(1)} V`);
      this._set('oel-starter', `${Math.round(t.starterCurrent ?? 0)} A (${t.starterActive ? 'CRANK' : 'OFF'})`);
      this._set('oel-glow', t.glowPlugActive ? 'PREHEATING' : 'OFF');
      const stage = t.startStage || (t.engineRunning ? 'RUNNING' : 'IDLE');
      this.mount.querySelectorAll('.seq-pill').forEach((p) => {
        p.classList.toggle('active', p.dataset.seqStep === stage);
      });
      const relays = t.relayState || {};
      const fuses = t.fuseState || {};
      this.mount.querySelectorAll('.obs-relay-chip').forEach((chip) => {
        const rid = chip.dataset.r;
        const fid = chip.dataset.f;
        const rs = relays[rid] || 'OFF';
        const fs = fuses[fid] || 'OK';
        this._set(`oel-rc-${rid}`, `${rs} / ${fs}`);
        chip.classList.toggle('is-on', rs === 'ON' && fs === 'OK');
        chip.classList.toggle('is-fault', fs === 'BLOWN' || rs === 'COIL_OPEN' || rs === 'STUCK_ON' || rs === 'CHATTER');
      });
      this.elecSchematic?.update(t, dt);
      return;
    }

    if (this.activeView === 'thermal') {
      this._set('oth-cool', `${(t.coolantTemp ?? 28).toFixed(1)} °C`);
      this._set('oth-tstat', `${Math.round((t.thermostatOpen ?? 0) * 100)}% OPEN`);
      this._set('oth-fan', t.fanState === 2 ? 'HIGH' : t.fanState === 1 ? 'LOW' : 'OFF');
      this._set('oth-oilt', `${(t.oilTemp ?? 28).toFixed(1)} °C`);
      this._set('oth-oilp', `${(t.oilPressureBar ?? 0).toFixed(2)} bar`);
      this._set('oth-exh', `${Math.round(t.exhaustTemp ?? 28)} °C`);
      this._set('oth-trans', `${(t.transTemp ?? 35).toFixed(1)} °C`);
      this._set('oth-brake', `${Math.round(t.brakeTempFront ?? 28)} / ${Math.round(t.brakeTempRear ?? 28)} °C`);
      return;
    }

    if (this.activeView === 'driveline') {
      const gMap = { '-1': 'R', '0': 'N', '1': '1', '2': '2', '3': '3', '4': '4', '5': '5', '6': '6' };
      this._set('odl-gear', `${t.selector || 'N'} (${gMap[String(t.gear ?? 0)] || 'N'})`);
      this._set('odl-lockup', t.convLockup ? 'LOCKED' : 'CONV SLIP');
      this._set('odl-tcase', t.transferCase || '2H');
      this._set('odl-difflock', t.diffLockRear ? 'LOCKED' : 'OPEN');
      const sp = Math.round(t.frontTorqueSplit ?? 0);
      this._set('odl-ftq', `${Math.round(t.frontTorqueNm ?? 0)} Nm (${sp}%)`);
      this._set('odl-rtq', `${Math.round(t.rearTorqueNm ?? 0)} Nm (${100 - sp}%)`);
      this._set('odl-modes', `${(t.terrainMode || '2H_NORMAL').replace('_', ' ')} / ${t.driveMode || 'ZAP'}`);
      this._set('odl-assists', `${t.hillDescentActive ? 'HDC ' : ''}${t.tractionControlActive ? 'TCS' : (!t.hillDescentActive ? 'STANDBY' : '')}`);
      const ws = t.wheelSpeed || [0, 0, 0, 0];
      const sl = t.wheelSlip || [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        this._set(`odl-ws-${i}`, `${Number(ws[i] ?? t.speedKmh ?? 0).toFixed(1)} km/h`);
        this._set(`odl-sl-${i}`, `Slip: ${(Number(sl[i] ?? 0) * 100).toFixed(1)}%`);
      }
      return;
    }

    if (this.activeView === 'diagnostics') {
      this._renderDiagnosticsView(state);
      return;
    }

    if (this.activeView === 'health-rul') {
      this._drawHealthRadar(state.health || {});
      this._renderRulCards(state.rul || {});
      return;
    }

    if (this.activeView === 'fleet') {
      this._renderFleetView();
      return;
    }

    if (this.activeView === 'replay') {
      this._renderReplayTimeline();
      return;
    }

    if (this.activeView === 'reports') {
      this._renderExecutiveReport();
    }
  }

  _renderDiagnosticsView(state) {
    const listEl = this.mount?.querySelector('#odg-dtc-list');
    if (!listEl) return;
    const all = [
      ...(state.activeDTCs || []).map((d) => ({ ...d, statusTag: d.state || 'CONFIRMED' })),
      ...(state.pendingDTCs || []).map((d) => ({ ...d, statusTag: 'PENDING' })),
      ...(state.dtcHistory || []).map((d) => ({ ...d, statusTag: 'HISTORY' }))
    ];
    const filtered = all.filter((d) => {
      if (this.dtcFilterStatus !== 'ALL' && d.statusTag !== this.dtcFilterStatus) return false;
      if (this.dtcFilterSeverity !== 'ALL' && d.severity !== this.dtcFilterSeverity) return false;
      return true;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `<div style="padding:18px;color:#10b981;font-family:var(--font-mono);font-size:11px;text-align:center;">NO MATCHING DTCs FOR CURRENT FILTER</div>`;
    } else {
      listEl.innerHTML = filtered.slice(0, 30).map((d) => `
        <div class="dtc-item ${d.severity === 'CRITICAL' || d.severity === 'HIGH' ? 'critical' : 'warning'} ${this.selectedDtcCode === d.code ? 'selected' : ''}" data-pick-dtc="${d.code}" style="cursor:pointer;">
          <div class="dtc-code"><span>${d.code} [${d.statusTag}]</span><span>${d.severity}</span></div>
          <div class="dtc-desc">${d.title}</div>
        </div>
      `).join('');
      listEl.querySelectorAll('[data-pick-dtc]').forEach((el) => {
        el.addEventListener('click', () => {
          this.selectedDtcCode = el.dataset.pickDtc;
          this._renderFreezeFrame(all.find((x) => x.code === this.selectedDtcCode));
        });
      });
    }
    const picked = all.find((x) => x.code === this.selectedDtcCode) || filtered[0];
    if (picked) this._renderFreezeFrame(picked);
  }

  _renderFreezeFrame(dtc) {
    if (!dtc) return;
    const chBox = this.mount?.querySelector('#odg-ff-channels');
    if (chBox) {
      const ch = dtc.freezeFrame || {};
      const entries = Object.entries(ch);
      chBox.innerHTML = entries.length
        ? entries.map(([k, v]) => `<div class="ff-row"><span>${k}</span><b>${typeof v === 'number' ? v.toFixed(2) : JSON.stringify(v)}</b></div>`).join('')
        : `<div class="ff-row"><span>Code</span><b>${dtc.code} (${dtc.system || 'ECU'})</b></div>`;
    }
    const canvas = this.mount?.querySelector('#odg-pretrig-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const samples = dtc.freezeFrameMeta?.preTriggerSamples || [];
    if (samples.length < 2) {
      ctx.fillStyle = '#64748b';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText('5s pre-trigger buffer populates on trigger edge', 14, h / 2);
      return;
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    samples.forEach((s, i) => {
      const x = (i / (samples.length - 1)) * (w - 16) + 8;
      const y = h - 10 - (Math.min(5000, s.rpm) / 5000) * (h - 24);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  _drawPowertrainCurve(t) {
    const c = this.mount?.querySelector('#obs-pt-curve');
    if (!c) return;
    const ctx = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);

    const v = vehicleSpec.variants[t.engineVariant || vehicleSpec.defaultVariant] || vehicleSpec.variants[vehicleSpec.defaultVariant];
    const maxRpm = v.redlineRpm + 600;
    const maxTq = v.maxTorqueNm * 1.15;

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.moveTo(32, 12);
    ctx.lineTo(32, h - 22);
    ctx.lineTo(w - 16, h - 22);
    ctx.stroke();

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let r = v.idleRpm; r <= v.redlineRpm; r += 200) {
      const x = 32 + (r / maxRpm) * (w - 56);
      const frac = 0.68 + 0.32 * Math.sin(((r - 1200) / Math.max(1000, v.redlineRpm - 1200)) * Math.PI);
      const tqVal = v.maxTorqueNm * Math.max(0.55, frac);
      const y = h - 22 - (tqVal / maxTq) * (h - 38);
      if (r === v.idleRpm) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    const ox = 32 + (Math.min(maxRpm, t.rpm || 0) / maxRpm) * (w - 56);
    const oy = h - 22 - (Math.min(maxTq, Math.abs(t.torqueNm || 0)) / maxTq) * (h - 38);
    ctx.fillStyle = '#00e5ff';
    ctx.beginPath();
    ctx.arc(ox, oy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawHealthRadar(health) {
    const c = this.mount?.querySelector('#ohr-radar');
    if (!c) return;
    const ctx = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const r = 82;
    const axes = [
      { k: 'Engine', v: health.engine ?? 100 },
      { k: 'Cooling', v: health.cooling ?? 100 },
      { k: 'Fuel', v: health.fuel ?? health.fuelSystem ?? 100 },
      { k: 'Electrical', v: health.electrical ?? 100 },
      { k: 'Driveline', v: health.driveline ?? 100 },
      { k: 'Brakes', v: health.brakes ?? 100 }
    ];

    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    for (const ring of [0.33, 0.66, 1.0]) {
      ctx.beginPath();
      axes.forEach((_a, idx) => {
        const ang = -Math.PI / 2 + (idx / axes.length) * Math.PI * 2;
        const x = cx + Math.cos(ang) * r * ring;
        const y = cy + Math.sin(ang) * r * ring;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    axes.forEach((a, idx) => {
      const ang = -Math.PI / 2 + (idx / axes.length) * Math.PI * 2;
      const frac = Math.max(0.1, (a.v || 100) / 100);
      const x = cx + Math.cos(ang) * r * frac;
      const y = cy + Math.sin(ang) * r * frac;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 10px Inter, sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    axes.forEach((a, idx) => {
      const ang = -Math.PI / 2 + (idx / axes.length) * Math.PI * 2;
      const lx = cx + Math.cos(ang) * (r + 22);
      const ly = cy + Math.sin(ang) * (r + 16);
      ctx.fillText(`${a.k} ${a.v}%`, lx, ly);
    });
  }

  _renderRulCards(rul) {
    const grid = this.mount?.querySelector('#ohr-rul-grid');
    if (!grid) return;
    const entries = Object.values(rul || {});
    if (!entries.length) {
      grid.innerHTML = `<div style="color:var(--text-muted);font-size:11px;">Awaiting backend RUL stream...</div>`;
      return;
    }
    grid.innerHTML = entries.map((item) => `
      <div class="rul-card">
        <div class="rul-lbl">${item.label}</div>
        <div class="rul-val">${item.value} <span style="font-size:10px;color:var(--text-muted);">${item.unit}</span></div>
        <div class="rul-sub">CI 95%: ${item.confidenceLow}–${item.confidenceHigh} ${item.unit} (${item.status})</div>
      </div>
    `).join('');
  }

  _exportDtcCsv() {
    const rows = [
      ['Code', 'Severity', 'State', 'System', 'Title', 'Timestamp'],
      ...(this.latestState?.activeDTCs || []).map((d) => [d.code, d.severity, d.state || 'CONFIRMED', d.system, d.title, d.timestamp]),
      ...(this.latestState?.dtcHistory || []).map((d) => [d.code, d.severity, 'HISTORY', d.system, d.title, d.timestamp])
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v || '').replaceAll('"', '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `scorpio-n-dtcs-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  _set(id, txt) {
    const el = this.mount?.querySelector(`#${id}`);
    if (el) el.textContent = txt;
  }

  _renderFleetView() {
    const tableEl = this.mount?.querySelector('#ofl-table');
    const alertsEl = this.mount?.querySelector('#ofl-alerts');
    const vehicles = this.callbacks.getFleetList?.() || [
      {
        vin: 'MA1TA2MK2N6A04821',
        label: 'Primary Simulator Unit (Live)',
        variant: this.latestState?.telemetry?.engineVariant || 'diesel_at_4x4',
        healthOverall: this.latestState?.health?.overall ?? 100,
        healthStatus: this.latestState?.health?.status || 'NORMAL',
        speedKmh: Math.round(this.latestState?.telemetry?.speedKmh || 0),
        rpm: Math.round(this.latestState?.telemetry?.rpm || 0),
        activeDtcCount: this.latestState?.activeDTCs?.length || 0,
        route: 'Chakan -> Mumbai Expwy'
      }
    ];

    if (tableEl) {
      tableEl.innerHTML = vehicles.map((v) => `
        <div class="ofl-row" data-pick-fleet="${v.vin}">
          <div><b>${v.label}</b><div style="font-size:9px;color:var(--text-muted);">${v.vin} • ${v.variant}</div></div>
          <div style="text-align:right;font-family:var(--font-mono);font-size:10px;">
            <span style="color:${v.healthOverall > 80 ? '#10b981' : v.healthOverall > 60 ? '#f59e0b' : '#ef4444'};font-weight:800;">${v.healthOverall}%</span>
            <div>${Math.round(v.speedKmh || 0)} km/h • ${v.activeDtcCount || 0} DTC</div>
          </div>
        </div>
      `).join('');
      tableEl.querySelectorAll('[data-pick-fleet]').forEach((row) =>
        row.addEventListener('click', () => this.callbacks.onSelectFleetVehicle?.(row.dataset.pickFleet))
      );
    }

    if (alertsEl) {
      const dtcs = this.latestState?.activeDTCs || [];
      alertsEl.innerHTML = dtcs.length
        ? dtcs.map((d) => `<div class="ofl-alert-item">[${d.severity}] ${d.code}: ${d.title}</div>`).join('')
        : `<div class="ofl-alert-ok">All corridor units reporting nominal OBD-II state.</div>`;
    }

    const canvas = this.mount?.querySelector('#ofl-map');
    if (canvas) {
      const ctx = canvas.getContext('2d');
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(56,189,248,0.14)';
      ctx.lineWidth = 1;
      for (let x = 20; x < w; x += 40) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      }
      for (let y = 20; y < h; y += 40) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }

      const routes = [
        { pts: [[45, 70], [115, 55], [185, 85]], label: 'Pune-Mumbai', color: '#00e5ff' },
        { pts: [[65, 155], [140, 125], [220, 145]], label: 'Nashik Ghat', color: '#d4a359' },
        { pts: [[210, 195], [275, 175], [325, 200]], label: 'Chennai ECR', color: '#10b981' }
      ];
      routes.forEach((rt, i) => {
        const v = vehicles[i] || vehicles[0];
        ctx.strokeStyle = rt.color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        rt.pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
        ctx.stroke();

        const pos = rt.pts[1];
        ctx.fillStyle = (v?.activeDtcCount || 0) > 0 ? '#ef4444' : rt.color;
        ctx.beginPath();
        ctx.arc(pos[0], pos[1], 5.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#e2e8f0';
        ctx.font = '700 9px JetBrains Mono, monospace';
        ctx.fillText(`${rt.label} (${v?.healthOverall ?? 100}%)`, pos[0] - 28, pos[1] - 10);
      });
    }
  }

  _renderReplayTimeline() {
    const frames = this.callbacks.getRecordedFrames?.() || [];
    const idx = this.callbacks.getReplayIndex?.() ?? Math.max(0, frames.length - 1);
    const scrubber = this.mount?.querySelector('#orp-scrubber');
    if (scrubber) {
      scrubber.max = String(Math.max(0, frames.length - 1));
      scrubber.value = String(idx);
    }
    this._set('orp-counter', `Frame ${Math.min(frames.length, idx + 1)} / ${Math.max(1, frames.length)}`);
    const cur = frames[idx];
    if (cur) {
      const t = cur.telemetry || cur;
      this._set('orp-seq', `#${t.seq || idx + 1}`);
      this._set('orp-spd', `${Math.round(t.speedKmh || 0)} km/h / ${Math.round(t.rpm || 0)}`);
      this._set('orp-thm', `${(t.coolantTemp ?? 28).toFixed(1)} °C / ${(t.oilPressureBar ?? 0).toFixed(1)} bar`);
      this._set('orp-dtcs', `${(cur.activeDTCs || []).length}`);
    }

    const canvas = this.mount?.querySelector('#orp-timeline');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (frames.length < 2) {
      ctx.fillStyle = '#64748b';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText('Recording telemetry frames into replay ring buffer...', 16, h / 2);
      return;
    }
    frames.forEach((f, i) => {
      const x = (i / Math.max(1, frames.length - 1)) * (w - 8) + 4;
      const hasDtc = (f.activeDTCs || []).length > 0;
      const rpmFrac = Math.min(1, ((f.telemetry?.rpm ?? f.rpm ?? 0) / 5000));
      ctx.fillStyle = hasDtc ? '#ef4444' : '#38bdf8';
      ctx.fillRect(x, h - 8 - rpmFrac * (h - 20), 2, Math.max(4, rpmFrac * (h - 20)));
    });
    const curX = (idx / Math.max(1, frames.length - 1)) * (w - 8) + 4;
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(curX - 1, 4, 2, h - 8);
  }

  _buildExecutiveReportPayload() {
    const s = this.latestState || {};
    const t = s.telemetry || {};
    const h = s.health || { overall: 100, engine: 100, cooling: 100, fuel: 100, electrical: 100, driveline: 100, brakes: 100, status: 'NORMAL' };
    return {
      generatedAt: new Date().toISOString(),
      disclaimer: 'Concept demonstration, not an official Mahindra product. All vehicle parameters are simulated.',
      vehicle: `${vehicleSpec.vehicle} (${t.engineConfigName || vehicleSpec.defaultVariant})`,
      vin: this.callbacks.getSelectedVin?.() || 'MA1TA2MK2N6A04821',
      health: h,
      kpis: {
        speedKmh: Math.round(t.speedKmh || 0),
        rpm: Math.round(t.rpm || 0),
        coolantTempC: Number((t.coolantTemp ?? 28).toFixed(1)),
        oilPressureBar: Number((t.oilPressureBar ?? 0).toFixed(2)),
        batteryVoltageV: Number((t.batteryVoltage ?? 12.6).toFixed(2)),
        dpfSootPct: Math.round(t.dpfSootPct ?? 0)
      },
      activeDTCs: s.activeDTCs || [],
      dtcHistoryCount: (s.dtcHistory || []).length,
      rul: s.rul || {}
    };
  }

  _renderExecutiveReport() {
    const body = this.mount?.querySelector('#ore-report-body');
    if (!body) return;
    const r = this._buildExecutiveReportPayload();
    body.innerHTML = `
      <div class="ore-banner">
        <strong>${r.vehicle}</strong> — VIN ${r.vin} • Generated ${new Date(r.generatedAt).toLocaleTimeString()}
      </div>
      <div class="telemetry-grid" style="grid-template-columns: repeat(4, 1fr);">
        <div class="telemetry-item"><span class="t-label">Overall Health</span><span class="t-val">${r.health.overall}% (${r.health.status})</span></div>
        <div class="telemetry-item"><span class="t-label">Engine / Speed</span><span class="t-val">${r.kpis.rpm} RPM / ${r.kpis.speedKmh} km/h</span></div>
        <div class="telemetry-item"><span class="t-label">Thermal / Oil</span><span class="t-val">${r.kpis.coolantTempC} °C / ${r.kpis.oilPressureBar} bar</span></div>
        <div class="telemetry-item"><span class="t-label">Active DTCs</span><span class="t-val">${r.activeDTCs.length} (${r.dtcHistoryCount} hist)</span></div>
      </div>
      <div class="obs-subhead">Active OBD-II Faults &amp; Advisories</div>
      <div class="ore-dtc-box">
        ${r.activeDTCs.length ? r.activeDTCs.map((d) => `<div><b>${d.code}</b> [${d.severity}] — ${d.title}</div>`).join('') : '<div style="color:#10b981;">Zero active DTCs — All systems within nominal envelopes.</div>'}
      </div>
      <div class="ore-footer-note">${r.disclaimer} Spec baseline tagged Claimed (Unverified) pending OEM data sheet sign-off.</div>
    `;
  }

  _downloadExecutiveJson() {
    const payload = this._buildExecutiveReportPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `scorpio-n-executive-report-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
