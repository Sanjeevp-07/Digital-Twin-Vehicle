import vehicleSpec from '@shared/vehicle-spec.scorpio-n.json';
import electricalMap from '@shared/electrical-map.json';

/**
 * Phase 3.6 Scorpio-N Central Infotainment Panel (Section 9.4)
 * 6 Tabs: Vehicle | Fuel & Economy | Electrical | Terrain & 4x4 | Trips | Settings
 */
export const INFOTAINMENT_TABS = [
  { id: 'vehicle', label: 'Vehicle' },
  { id: 'fuel', label: 'Fuel & Econ' },
  { id: 'electrical', label: 'Electrical' },
  { id: 'terrain', label: 'Terrain 4x4' },
  { id: 'trips', label: 'Trips' },
  { id: 'settings', label: 'Settings' }
];

export function buildVariantSpecRows(spec, variantId) {
  const v = spec.variants?.[variantId] || spec.variants?.[spec.defaultVariant];
  if (!v) return [];
  const dims = spec.dimensions || {};
  return [
    { key: 'Variant', value: v.label, verified: Boolean(v.verified) },
    { key: 'Engine', value: `${v.displacementL.toFixed(3)}L ${v.fuelType === 'diesel' ? 'mHawk CRDi' : 'mStallion TGDi'}`, verified: Boolean(v.verified) },
    { key: 'Max Power', value: `${v.maxPowerKw} kW (${v.maxHpPs} PS)`, verified: Boolean(v.verified) },
    { key: 'Peak Torque', value: `${v.maxTorqueNm} Nm`, verified: Boolean(v.verified) },
    { key: 'Transmission', value: `6-Speed ${v.transType} (${v.driveline.toUpperCase()})`, verified: Boolean(v.verified) },
    { key: 'Redline / Idle', value: `${v.redlineRpm} / ${v.idleRpm} RPM`, verified: Boolean(v.verified) },
    { key: 'Kerb Mass', value: `${v.kerbMassKg} kg`, verified: Boolean(v.verified) },
    { key: 'Tyres', value: v.tyreSize, verified: Boolean(v.verified) },
    { key: 'LxWxH (mm)', value: `${dims.lengthMm?.value || 4662} × ${dims.widthMm?.value || 1917} × ${dims.heightMm?.value || 1857}`, verified: Boolean(dims.lengthMm?.verified) },
    { key: 'Wheelbase', value: `${dims.wheelbaseMm?.value || 2750} mm`, verified: Boolean(dims.wheelbaseMm?.verified) },
    { key: 'Fuel Tank', value: `${spec.fuelSystem?.tankCapacityL?.value || 57} L`, verified: Boolean(spec.fuelSystem?.tankCapacityL?.verified) }
  ];
}

export function computeEconomyMetrics(frame) {
  const flowLph = Math.max(0, frame?.fuelFlowLph ?? 0);
  const speedKmh = Math.max(0, frame?.speedKmh ?? 0);
  const tankCapL = frame?.tankCapacityL || 57;
  const fuelPct = Math.max(0, Math.min(100, frame?.fuelLevelPct ?? 100));
  const fuelLitres = (fuelPct / 100) * tankCapL;
  const instantKmpl = flowLph > 0.08 ? Math.min(35, speedKmh / flowLph) : 0;
  const rangeKm = frame?.rangeKm ?? (instantKmpl > 1 ? fuelLitres * instantKmpl : fuelLitres * 12.5);
  return {
    flowLph,
    fuelLitres,
    fuelPct,
    instantKmpl,
    rangeKm,
    railPressureBar: frame?.railPressureBar ?? 0,
    railTargetBar: frame?.railTargetBar ?? 0
  };
}

export class InfotainmentPanel {
  constructor(containerId, callbacks = {}) {
    this.container = document.getElementById(containerId);
    this.callbacks = callbacks;
    this.activeTab = 'vehicle';

    this.tripAStartDistKm = 0;
    this.tripBStartDistKm = 0;
    this.tripAFuelUsedL = 0;
    this.tripDistAccumKm = 0;
    this.odometerBaseKm = 1428.4;
    this.maxSpeedKmh = 0;
    this.maxTorqueNm = 0;

    this.econHistory = new Array(60).fill(0);
    this._histAccum = 0;
    this._lastVariant = null;
    this._lastTab = null;

    this.settings = {
      paintId: 'deep_forest',
      xray: false,
      speedLimitKmh: 120,
      volume: 0.75,
      muted: false,
      qualityTier: 'Medium',
      colorBlindSafe: false
    };

    if (this.container) {
      this.renderShell();
    }
  }

  renderShell() {
    this.container.innerHTML = `
      <div class="info-tabs" role="tablist" aria-label="Scorpio-N Infotainment">
        ${INFOTAINMENT_TABS.map((t) => `
          <button class="info-tab-btn ${t.id === this.activeTab ? 'active' : ''}" data-info-tab="${t.id}" role="tab" aria-selected="${t.id === this.activeTab}">${t.label}</button>
        `).join('')}
      </div>
      <div class="info-body" id="info-tab-body"></div>
    `;
    this.bodyEl = this.container.querySelector('#info-tab-body');

    this.container.querySelectorAll('.info-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setTab(btn.dataset.infoTab);
      });
    });

    this.renderTabStructure();
  }

  setTab(tabId) {
    if (!INFOTAINMENT_TABS.some((t) => t.id === tabId)) return;
    this.activeTab = tabId;
    if (!this.container) return;
    this.container.querySelectorAll('.info-tab-btn').forEach((btn) => {
      const active = btn.dataset.infoTab === tabId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    this.renderTabStructure();
  }

  renderTabStructure(variantId = vehicleSpec.defaultVariant) {
    if (!this.bodyEl) return;
    this._lastTab = this.activeTab;
    this._lastVariant = variantId;

    if (this.activeTab === 'vehicle') {
      const rows = buildVariantSpecRows(vehicleSpec, variantId);
      const options = Object.entries(vehicleSpec.variants).map(([id, v]) => `
        <option value="${id}" ${id === variantId ? 'selected' : ''}>${v.shortLabel} (${v.maxHpPs} PS / ${v.maxTorqueNm} Nm)</option>
      `).join('');
      this.bodyEl.innerHTML = `
        <div class="info-section-row">
          <label class="info-label" for="info-variant-select">Powertrain Variant</label>
          <select id="info-variant-select" class="info-select">${options}</select>
        </div>
        <div class="spec-table">
          ${rows.map((r) => `
            <div class="spec-row">
              <span class="spec-key">${r.key}</span>
              <span class="spec-val">${r.value}
                <span class="badge-verify ${r.verified ? 'verified' : 'unverified'}">${r.verified ? 'Verified' : 'Claimed (Unverified)'}</span>
              </span>
            </div>
          `).join('')}
        </div>
      `;
      const sel = this.bodyEl.querySelector('#info-variant-select');
      if (sel) {
        sel.addEventListener('change', (e) => {
          this.callbacks.onVariantChange?.(e.target.value);
        });
      }
      return;
    }

    if (this.activeTab === 'fuel') {
      this.bodyEl.innerHTML = `
        <div class="info-kv-grid">
          <div class="info-kv"><span class="k">Fuel Flow</span><strong id="if-fuel-flow">0.0 L/h</strong></div>
          <div class="info-kv"><span class="k">HP Rail</span><strong id="if-rail-p">0 bar</strong></div>
          <div class="info-kv"><span class="k">Instant Econ</span><strong id="if-inst-econ">0.0 km/L</strong></div>
          <div class="info-kv"><span class="k">Est. Range</span><strong id="if-range">0 km</strong></div>
          <div class="info-kv"><span class="k">Tank Level</span><strong id="if-tank">57.0 L (100%)</strong></div>
          <div class="info-kv"><span class="k" id="if-after-k">DPF Soot</span><strong id="if-after-v">12%</strong></div>
        </div>
        <div class="info-chart-label">Rolling Fuel Economy (km/L)</div>
        <canvas id="if-econ-canvas" width="320" height="72" class="info-sparkline"></canvas>
      `;
      return;
    }

    if (this.activeTab === 'electrical') {
      this.bodyEl.innerHTML = `
        <div class="info-kv-grid">
          <div class="info-kv"><span class="k">Battery 12V</span><strong id="ie-batt-v">12.6 V</strong></div>
          <div class="info-kv"><span class="k">Battery SoC</span><strong id="ie-batt-soc">88%</strong></div>
          <div class="info-kv"><span class="k">Alternator</span><strong id="ie-alt">0 A / 0.0 V</strong></div>
          <div class="info-kv"><span class="k">Bus Load</span><strong id="ie-load">0.0 A</strong></div>
        </div>
        <div class="info-chart-label">PDC Relays &amp; Fuses Matrix</div>
        <div class="matrix-grid" id="ie-matrix">
          ${electricalMap.relays.map((r) => `
            <div class="matrix-chip" data-relay="${r.id}" data-fuse="${r.fuseId}">
              <span class="mc-name">${r.label.replace(' Relay', '')}</span>
              <span class="mc-state" id="ie-r-${r.id}">OFF</span>
            </div>
          `).join('')}
        </div>
      `;
      return;
    }

    if (this.activeTab === 'terrain') {
      const dmKeys = Object.keys(vehicleSpec.driveModes);
      const tmKeys = Object.keys(vehicleSpec.terrainModes);
      this.bodyEl.innerHTML = `
        <div class="info-section-row">
          <span class="info-label">Drive Mode</span>
          <div class="mode-pills" id="it-drive-pills">
            ${dmKeys.map((m) => `<button class="mode-pill" data-dm="${m}">${m}</button>`).join('')}
          </div>
        </div>
        <div class="info-section-row">
          <span class="info-label">4XPLOR Terrain</span>
          <div class="mode-pills" id="it-terrain-pills">
            ${tmKeys.map((t) => `<button class="mode-pill" data-tm="${t}">${t.replace('_', ' ')}</button>`).join('')}
          </div>
        </div>
        <div class="info-toggle-row">
          <button id="it-btn-difflock" class="info-chip-btn">Rear Diff Lock: OFF</button>
          <button id="it-btn-hdc" class="info-chip-btn">HDC: OFF</button>
        </div>
        <div class="split-meter">
          <div class="split-labels">
            <span id="it-front-nm">Front: 0 Nm (0%)</span>
            <span id="it-rear-nm">Rear: 0 Nm (100%)</span>
          </div>
          <div class="split-track"><div class="split-fill" id="it-split-bar" style="width:0%"></div></div>
        </div>
        <div class="slip-grid">
          ${['FL', 'FR', 'RL', 'RR'].map((w, idx) => `
            <div class="slip-col">
              <span class="slip-w">${w}</span>
              <span class="slip-spd" id="it-ws-${idx}">0 km/h</span>
              <div class="slip-bar-bg"><div class="slip-bar-fg" id="it-sl-${idx}" style="height:0%"></div></div>
            </div>
          `).join('')}
        </div>
      `;
      this.bodyEl.querySelectorAll('[data-dm]').forEach((b) =>
        b.addEventListener('click', () => this.callbacks.onDriveModeChange?.(b.dataset.dm))
      );
      this.bodyEl.querySelectorAll('[data-tm]').forEach((b) =>
        b.addEventListener('click', () => this.callbacks.onTerrainModeChange?.(b.dataset.tm))
      );
      this.bodyEl.querySelector('#it-btn-difflock')?.addEventListener('click', () =>
        this.callbacks.onDiffLockToggle?.()
      );
      this.bodyEl.querySelector('#it-btn-hdc')?.addEventListener('click', () =>
        this.callbacks.onHdcToggle?.()
      );
      return;
    }

    if (this.activeTab === 'trips') {
      this.bodyEl.innerHTML = `
        <div class="info-kv-grid">
          <div class="info-kv"><span class="k">Odometer</span><strong id="itr-odo">1428.4 km</strong></div>
          <div class="info-kv"><span class="k">Trip A</span><strong id="itr-tripa">0.00 km</strong></div>
          <div class="info-kv"><span class="k">Trip B</span><strong id="itr-tripb">0.00 km</strong></div>
          <div class="info-kv"><span class="k">Trip Avg Econ</span><strong id="itr-avg">0.0 km/L</strong></div>
          <div class="info-kv"><span class="k">0-60 km/h</span><strong id="itr-060">-- s</strong></div>
          <div class="info-kv"><span class="k">0-100 km/h</span><strong id="itr-0100">-- s</strong></div>
          <div class="info-kv"><span class="k">1/4 Mile</span><strong id="itr-qtr">-- s</strong></div>
          <div class="info-kv"><span class="k">Peak Torque / Speed</span><strong id="itr-peak">0 Nm / 0</strong></div>
        </div>
        <div class="info-toggle-row">
          <button id="itr-reset-a" class="info-chip-btn">Reset Trip A</button>
          <button id="itr-reset-b" class="info-chip-btn">Reset Trip B</button>
        </div>
      `;
      this.bodyEl.querySelector('#itr-reset-a')?.addEventListener('click', () => {
        this.tripAStartDistKm = this.tripDistAccumKm;
        this.tripAFuelUsedL = 0;
      });
      this.bodyEl.querySelector('#itr-reset-b')?.addEventListener('click', () => {
        this.tripBStartDistKm = this.tripDistAccumKm;
      });
      return;
    }

    if (this.activeTab === 'settings') {
      this.bodyEl.innerHTML = `
        <div class="info-section-row">
          <span class="info-label">Scorpio-N Paint</span>
          <div class="paint-swatches">
            ${vehicleSpec.paintPalette.map((p) => `
              <button class="paint-swatch ${p.id === this.settings.paintId ? 'active' : ''}"
                data-paint="${p.id}" title="${p.name}" style="background:${p.hex}"></button>
            `).join('')}
          </div>
        </div>
        <div class="info-section-row">
          <label class="info-label">Speed Chime Limit: <strong id="is-limit-val">${this.settings.speedLimitKmh} km/h</strong></label>
          <input type="range" id="is-limit-slider" min="60" max="180" step="5" value="${this.settings.speedLimitKmh}" />
        </div>
        <div class="info-section-row">
          <label class="info-label">Master Audio Vol: <strong id="is-vol-val">${Math.round(this.settings.volume * 100)}%</strong></label>
          <div style="display:flex;gap:6px;align-items:center;">
            <input type="range" id="is-vol-slider" min="0" max="1" step="0.05" value="${this.settings.volume}" style="flex:1;" />
            <button id="is-btn-mute" class="info-chip-btn">${this.settings.muted ? 'Muted' : 'Mute'}</button>
          </div>
        </div>
        <div class="info-section-row">
          <span class="info-label">Flow Quality Tier</span>
          <div class="mode-pills">
            ${['Low', 'Medium', 'High'].map((q) => `
              <button class="mode-pill ${q === this.settings.qualityTier ? 'active' : ''}" data-quality="${q}">${q}</button>
            `).join('')}
          </div>
        </div>
        <div class="info-toggle-row">
          <button id="is-btn-xray" class="info-chip-btn ${this.settings.xray ? 'active' : ''}">X-Ray Cutaway</button>
          <button id="is-btn-cb" class="info-chip-btn ${this.settings.colorBlindSafe ? 'active' : ''}">Colour-Blind Flow</button>
        </div>
      `;
      this.bodyEl.querySelectorAll('[data-paint]').forEach((b) =>
        b.addEventListener('click', () => {
          this.settings.paintId = b.dataset.paint;
          this.callbacks.onPaintChange?.(b.dataset.paint);
          this.bodyEl.querySelectorAll('[data-paint]').forEach((x) =>
            x.classList.toggle('active', x.dataset.paint === this.settings.paintId)
          );
        })
      );
      this.bodyEl.querySelector('#is-limit-slider')?.addEventListener('input', (e) => {
        this.settings.speedLimitKmh = Number(e.target.value);
        const lbl = this.bodyEl.querySelector('#is-limit-val');
        if (lbl) lbl.textContent = `${this.settings.speedLimitKmh} km/h`;
        this.callbacks.onSpeedLimitChange?.(this.settings.speedLimitKmh);
      });
      this.bodyEl.querySelector('#is-vol-slider')?.addEventListener('input', (e) => {
        this.settings.volume = Number(e.target.value);
        const lbl = this.bodyEl.querySelector('#is-vol-val');
        if (lbl) lbl.textContent = `${Math.round(this.settings.volume * 100)}%`;
        this.callbacks.onVolumeChange?.(this.settings.volume);
      });
      this.bodyEl.querySelector('#is-btn-mute')?.addEventListener('click', () => {
        this.settings.muted = !this.settings.muted;
        const btn = this.bodyEl.querySelector('#is-btn-mute');
        if (btn) btn.textContent = this.settings.muted ? 'Muted' : 'Mute';
        this.callbacks.onMuteToggle?.(this.settings.muted);
      });
      this.bodyEl.querySelectorAll('[data-quality]').forEach((b) =>
        b.addEventListener('click', () => {
          this.settings.qualityTier = b.dataset.quality;
          this.callbacks.onQualityChange?.(b.dataset.quality);
          this.bodyEl.querySelectorAll('[data-quality]').forEach((x) =>
            x.classList.toggle('active', x.dataset.quality === this.settings.qualityTier)
          );
        })
      );
      this.bodyEl.querySelector('#is-btn-xray')?.addEventListener('click', (e) => {
        this.settings.xray = !this.settings.xray;
        e.currentTarget.classList.toggle('active', this.settings.xray);
        this.callbacks.onXrayToggle?.(this.settings.xray);
      });
      this.bodyEl.querySelector('#is-btn-cb')?.addEventListener('click', (e) => {
        this.settings.colorBlindSafe = !this.settings.colorBlindSafe;
        e.currentTarget.classList.toggle('active', this.settings.colorBlindSafe);
        this.callbacks.onColorBlindToggle?.(this.settings.colorBlindSafe);
      });
    }
  }

  update(physics, dt = 0.016) {
    if (!physics || !this.bodyEl) return;
    const f = physics.latestV3Frame || {};
    const variantId = physics.currentConfigKey || vehicleSpec.defaultVariant;
    const variant = vehicleSpec.variants[variantId] || vehicleSpec.variants[vehicleSpec.defaultVariant];

    // Accumulate trip telemetry
    const speedKmh = f.speedKmh ?? physics.speedKmh ?? 0;
    const flowLph = f.fuelFlowLph ?? physics.fuelFlowRate ?? 0;
    this.tripDistAccumKm += (speedKmh / 3600) * dt;
    this.tripAFuelUsedL += (flowLph / 3600) * dt;
    if (speedKmh > this.maxSpeedKmh) this.maxSpeedKmh = speedKmh;
    const tq = Math.abs(f.torqueNm ?? physics._torqueNm ?? 0);
    if (tq > this.maxTorqueNm) this.maxTorqueNm = tq;

    const econ = computeEconomyMetrics({
      fuelFlowLph: flowLph,
      speedKmh,
      tankCapacityL: physics.fuelCapacity || 57,
      fuelLevelPct: f.fuelLevelPct ?? (physics.fuelLevel ?? 1) * 100,
      rangeKm: f.rangeKm
    });

    this._histAccum += dt;
    if (this._histAccum >= 0.4) {
      this._histAccum = 0;
      this.econHistory.push(econ.instantKmpl);
      if (this.econHistory.length > 60) this.econHistory.shift();
    }

    if (this.activeTab === 'vehicle' && this._lastVariant !== variantId) {
      this.renderTabStructure(variantId);
      return;
    }

    if (this.activeTab === 'fuel') {
      this._setText('if-fuel-flow', `${econ.flowLph.toFixed(1)} L/h`);
      this._setText('if-rail-p', `${Math.round(econ.railPressureBar)} / ${Math.round(econ.railTargetBar)} bar`);
      this._setText('if-inst-econ', `${econ.instantKmpl.toFixed(1)} km/L`);
      this._setText('if-range', `${Math.round(econ.rangeKm)} km`);
      this._setText('if-tank', `${econ.fuelLitres.toFixed(1)} L (${Math.round(econ.fuelPct)}%)`);
      this._setText('if-after-k', variant.hasDpf ? 'DPF Soot' : 'Injection');
      this._setText('if-after-v', variant.hasDpf
        ? `${Math.round(f.dpfSootPct ?? 12)}% ${(f.dpfRegenState ?? 0) > 0 ? '(REGEN)' : ''}`
        : 'TGDi Direct');
      this._drawEconSparkline();
      return;
    }

    if (this.activeTab === 'electrical') {
      this._setText('ie-batt-v', `${(f.batteryVoltage ?? 12.6).toFixed(2)} V`);
      this._setText('ie-batt-soc', `${Math.round(f.batterySoc ?? 88)}%`);
      this._setText('ie-alt', `${(f.alternatorCurrent ?? 0).toFixed(0)} A / ${(f.alternatorVoltage ?? 0).toFixed(1)} V`);
      this._setText('ie-load', `${(f.loadCurrent ?? 0).toFixed(1)} A`);

      const relays = f.relayState || {};
      const fuses = f.fuseState || {};
      this.bodyEl.querySelectorAll('.matrix-chip').forEach((chip) => {
        const rid = chip.dataset.relay;
        const fid = chip.dataset.fuse;
        const rState = relays[rid] || 'OFF';
        const fState = fuses[fid] || 'OK';
        const stateEl = chip.querySelector('.mc-state');
        if (stateEl) stateEl.textContent = fState === 'BLOWN' ? 'FUSE BLOWN' : rState;
        chip.classList.toggle('is-on', rState === 'ON' && fState === 'OK');
        chip.classList.toggle('is-fault', fState === 'BLOWN' || rState === 'COIL_OPEN' || rState === 'STUCK_ON' || rState === 'CHATTER');
      });
      return;
    }

    if (this.activeTab === 'terrain') {
      const dm = f.driveMode || physics.driveMode || 'ZAP';
      const tm = f.terrainMode || physics.terrainMode || '2H_NORMAL';
      this.bodyEl.querySelectorAll('[data-dm]').forEach((b) => b.classList.toggle('active', b.dataset.dm === dm));
      this.bodyEl.querySelectorAll('[data-tm]').forEach((b) => b.classList.toggle('active', b.dataset.tm === tm));

      const dlBtn = this.bodyEl.querySelector('#it-btn-difflock');
      if (dlBtn) {
        const hasLock = Boolean(variant.hasRearDiffLock);
        dlBtn.disabled = !hasLock;
        dlBtn.classList.toggle('active', hasLock && Boolean(f.diffLockRear ?? physics.diffLockRear));
        dlBtn.textContent = !hasLock
          ? 'Rear Diff Lock (4x2 N/A)'
          : `Rear Diff Lock: ${(f.diffLockRear ?? physics.diffLockRear) ? 'LOCKED' : 'OFF'}`;
      }
      const hdcBtn = this.bodyEl.querySelector('#it-btn-hdc');
      if (hdcBtn) {
        const active = Boolean(f.hillDescentActive ?? physics.hdcEnabled);
        hdcBtn.classList.toggle('active', active);
        hdcBtn.textContent = `HDC: ${active ? 'ACTIVE' : 'OFF'}`;
      }

      const splitPct = Math.round(f.frontTorqueSplit ?? physics.frontTorqueSplit ?? 0);
      const frontNm = Math.round(f.frontTorqueNm ?? 0);
      const rearNm = Math.round(f.rearTorqueNm ?? Math.round(tq));
      this._setText('it-front-nm', `Front: ${frontNm} Nm (${splitPct}%)`);
      this._setText('it-rear-nm', `Rear: ${rearNm} Nm (${100 - splitPct}%)`);
      const bar = this.bodyEl.querySelector('#it-split-bar');
      if (bar) bar.style.width = `${splitPct}%`;

      const ws = f.wheelSpeed || physics.wheelSpeed || [0, 0, 0, 0];
      const slip = f.wheelSlip || physics.wheelSlip || [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        this._setText(`it-ws-${i}`, `${Math.round(ws[i] ?? speedKmh)} km/h`);
        const sb = this.bodyEl.querySelector(`#it-sl-${i}`);
        if (sb) {
          const pct = Math.min(100, Math.round((slip[i] ?? 0) * 100));
          sb.style.height = `${pct}%`;
          sb.style.background = pct > 22 ? '#ef4444' : pct > 10 ? '#f59e0b' : '#22c55e';
        }
      }
      return;
    }

    if (this.activeTab === 'trips') {
      const tripA = Math.max(0, this.tripDistAccumKm - this.tripAStartDistKm);
      const tripB = Math.max(0, this.tripDistAccumKm - this.tripBStartDistKm);
      const avgEcon = this.tripAFuelUsedL > 0.002 ? tripA / this.tripAFuelUsedL : econ.instantKmpl;
      this._setText('itr-odo', `${(this.odometerBaseKm + this.tripDistAccumKm).toFixed(1)} km`);
      this._setText('itr-tripa', `${tripA.toFixed(2)} km`);
      this._setText('itr-tripb', `${tripB.toFixed(2)} km`);
      this._setText('itr-avg', `${Math.min(35, avgEcon).toFixed(1)} km/L`);
      const lt = f.launchTimer || physics.launchTimer || {};
      this._setText('itr-060', lt.zeroTo60 ? `${lt.zeroTo60.toFixed(2)} s` : '-- s');
      this._setText('itr-0100', lt.zeroTo100 ? `${lt.zeroTo100.toFixed(2)} s` : '-- s');
      this._setText('itr-qtr', lt.quarterMile ? `${lt.quarterMile.toFixed(2)} s` : '-- s');
      this._setText('itr-peak', `${Math.round(this.maxTorqueNm)} Nm / ${Math.round(this.maxSpeedKmh)}`);
    }
  }

  _setText(id, text) {
    const el = this.bodyEl?.querySelector(`#${id}`);
    if (el) el.textContent = text;
  }

  _drawEconSparkline() {
    const canvas = this.bodyEl?.querySelector('#if-econ-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.5);
    ctx.lineTo(w, h * 0.5);
    ctx.stroke();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const len = this.econHistory.length;
    for (let i = 0; i < len; i++) {
      const x = (i / Math.max(1, len - 1)) * w;
      const val = Math.min(28, Math.max(0, this.econHistory[i]));
      const y = h - 6 - (val / 28) * (h - 12);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}
