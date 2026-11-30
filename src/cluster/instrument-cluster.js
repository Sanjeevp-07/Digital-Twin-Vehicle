import dtcRegistry from '@shared/dtc-registry.json';
import branding from '@shared/branding.config.json';

/**
 * Phase 3.6 Scorpio-N Instrument Cluster (Section 9.3)
 * Crisp high-DPI HTML5 Canvas dial cluster + full 23-lamp tell-tale matrix + colour MID.
 * Includes startup needle sweep self-test, shutdown sequence, and DTC alert banner.
 */
export const TELL_TALES = [
  { id: 'check_engine', label: 'MIL', color: 'amber' },
  { id: 'glow_plug', label: 'GLOW', color: 'amber' },
  { id: 'dpf', label: 'DPF', color: 'amber' },
  { id: 'oil_pressure', label: 'OIL', color: 'red' },
  { id: 'battery', label: 'BATT', color: 'red' },
  { id: 'coolant_temp', label: 'TEMP', color: 'red' },
  { id: 'brake', label: 'BRAKE', color: 'red' },
  { id: 'abs', label: 'ABS', color: 'amber' },
  { id: 'esp', label: 'ESP', color: 'amber' },
  { id: 'hdc', label: 'HDC', color: 'green' },
  { id: 'hill_hold', label: 'HHC', color: 'green' },
  { id: 'airbag', label: 'SRS', color: 'red' },
  { id: 'seatbelt', label: 'BELT', color: 'red' },
  { id: 'door_open', label: 'DOOR', color: 'red' },
  { id: 'low_fuel', label: 'FUEL', color: 'amber' },
  { id: 'tpms', label: 'TPMS', color: 'amber' },
  { id: 'four_wd', label: '4WD', color: 'green' },
  { id: 'diff_lock', label: 'LOCK', color: 'amber' },
  { id: 'headlamp', label: 'LOW', color: 'green' },
  { id: 'high_beam', label: 'HIGH', color: 'blue' },
  { id: 'fog', label: 'FOG', color: 'green' },
  { id: 'ind_left', label: '<', color: 'green' },
  { id: 'ind_right', label: '>', color: 'green' },
  { id: 'cruise', label: 'CRUISE', color: 'green' }
];

export class InstrumentCluster {
  constructor(canvasId, alertBannerId, tellTaleContainerId) {
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.alertBanner = document.getElementById(alertBannerId);
    this.tellTaleContainer = document.getElementById(tellTaleContainerId);

    this.dampedSpeed = 0;
    this.dampedRpm = 0;
    this.speedLimitWarningKmh = 120;
    this.testAllLamps = false;
    this.sweepTimer = 1.4; // Startup needle sweep self-test (1.4s)
    this.wasRunning = false;
    this.shutdownTimer = 0;
    this.lastBannerCode = null;
    this.onWarningChime = null;

    this._initTellTaleDOM();
  }

  _initTellTaleDOM() {
    if (!this.tellTaleContainer) return;
    this.tellTaleContainer.innerHTML = '';
    this.tellTaleEls = {};
    for (const tt of TELL_TALES) {
      const el = document.createElement('span');
      el.className = `tt-lamp tt-${tt.color}`;
      el.innerText = tt.label;
      this.tellTaleContainer.appendChild(el);
      this.tellTaleEls[tt.id] = el;
    }
  }

  triggerStartupSweep() {
    this.sweepTimer = 1.4;
  }

  setTestAllLamps(enabled) {
    this.testAllLamps = Boolean(enabled);
  }

  evaluateTellTales(physics) {
    const f = physics.latestV3Frame || {};
    const activeFaults = f.activeFaults || physics.activeFaults || [];
    const blinkOn = Math.floor(Date.now() / 350) % 2 === 0;
    const sweepActive = this.sweepTimer > 0;

    if (this.testAllLamps || sweepActive) {
      const allOn = {};
      for (const tt of TELL_TALES) allOn[tt.id] = true;
      return allOn;
    }

    const fuelPct = f.fuelLevelPct ?? (physics.fuelLevel * 100);
    const oilLow = physics.running && physics.rpm > 900 && physics.oilPressure < 1.1;
    const tempHigh = physics.coolantTemp > 105;
    const battLow = (physics.batteryVoltage < 11.8 && !physics.starterActive) || activeFaults.includes('alternator_fail');
    const ind = physics.indicatorState || 0;

    return {
      check_engine: activeFaults.length > 0 || tempHigh || oilLow,
      glow_plug: Boolean(physics.glowPlugActive),
      dpf: (physics.dpfSootPct > 65) || physics.dpfRegenState >= 2,
      oil_pressure: oilLow,
      battery: battLow,
      coolant_temp: tempHigh,
      brake: physics.brake > 0.1,
      abs: Boolean(f.absActive),
      esp: Boolean(physics.tractionControlActive),
      hdc: Boolean(physics.hillDescentActive || physics.hdcEnabled),
      hill_hold: physics.gradePct > 4 && physics.speedKmh < 2,
      airbag: false,
      seatbelt: f.seatbeltOk === false,
      door_open: Array.isArray(f.doorsOpen) && f.doorsOpen.some(Boolean),
      low_fuel: fuelPct <= 12,
      tpms: Array.isArray(f.tpms) && f.tpms.some(p => p < 28),
      four_wd: physics.frontTorqueSplit > 0,
      diff_lock: Boolean(physics.diffLockRear),
      headlamp: Boolean(physics.lightsState?.lowBeam),
      high_beam: Boolean(physics.lightsState?.highBeam),
      fog: Boolean(physics.lightsState?.fog),
      ind_left: blinkOn && (ind === -1 || ind === 2),
      ind_right: blinkOn && (ind === 1 || ind === 2),
      cruise: (f.cruiseState || 0) > 0
    };
  }

  updateAlerts(physics) {
    if (!this.alertBanner) return;
    const activeFaults = physics.activeFaults || [];
    let matched = null;

    if (physics.coolantTemp > 105) matched = dtcRegistry.codes.find(c => c.code === 'P0217');
    else if (physics.running && physics.rpm > 1200 && physics.oilPressure < 1.1) matched = dtcRegistry.codes.find(c => c.code === 'P0524');
    else if (physics.running && physics.fuelRailPressure < 150 && physics.cfg.fuelType === 'diesel') matched = dtcRegistry.codes.find(c => c.code === 'P0087');
    else if (physics.dpfSootPct > 85) matched = dtcRegistry.codes.find(c => c.code === 'P2463');
    else if (activeFaults.includes('alternator_fail')) matched = dtcRegistry.codes.find(c => c.code === 'P0620');
    else if (activeFaults.includes('fan_relay_open') || activeFaults.includes('blown_fuse_fan')) matched = dtcRegistry.codes.find(c => c.code === 'P0480');
    else if (physics.running && physics.batteryVoltage < 11.4) matched = dtcRegistry.codes.find(c => c.code === 'P0562');

    if (matched) {
      this.alertBanner.style.display = 'flex';
      this.alertBanner.className = `cluster-alert severity-${matched.severity.toLowerCase()}`;
      this.alertBanner.innerHTML = `<span class="alert-code">${matched.code}</span><span>${matched.driverMessage}</span>`;
      if (this.lastBannerCode !== matched.code) {
        this.lastBannerCode = matched.code;
        if (this.onWarningChime) this.onWarningChime(matched.severity);
      }
    } else {
      this.alertBanner.style.display = 'none';
      this.lastBannerCode = null;
    }
  }

  drawGauge(cx, cy, radius, val, maxVal, redlineVal, label, unit, ticksCount, isSpeedo = false) {
    const ctx = this.ctx;
    const startAng = Math.PI * 0.75;
    const endAng = Math.PI * 2.25;
    const span = endAng - startAng;

    // Outer metallic bezel
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#090e17';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.stroke();

    // Redline arc (Tachometer)
    if (redlineVal && redlineVal < maxVal) {
      const redStart = startAng + (redlineVal / maxVal) * span;
      ctx.beginPath();
      ctx.arc(cx, cy, radius - 7, redStart, endAng);
      ctx.strokeStyle = '#e31837';
      ctx.lineWidth = 5;
      ctx.stroke();
    }

    // Tick marks & numbers
    ctx.font = '600 9px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i <= ticksCount; i++) {
      const frac = i / ticksCount;
      const ang = startAng + frac * span;
      const numVal = Math.round(frac * maxVal);
      const isRed = redlineVal && numVal >= redlineVal;

      const x1 = cx + Math.cos(ang) * (radius - 4);
      const y1 = cy + Math.sin(ang) * (radius - 4);
      const x2 = cx + Math.cos(ang) * (radius - 13);
      const y2 = cy + Math.sin(ang) * (radius - 13);

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = isRed ? '#ef4444' : '#94a3b8';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      const tx = cx + Math.cos(ang) * (radius - 23);
      const ty = cy + Math.sin(ang) * (radius - 23);
      ctx.fillStyle = isRed ? '#fca5a5' : '#cbd5e1';
      ctx.fillText(isSpeedo ? `${numVal}` : `${(numVal / 1000).toFixed(numVal % 1000 === 0 ? 0 : 1)}`, tx, ty);
    }

    // Needle
    const clampedFrac = Math.max(0, Math.min(1, val / maxVal));
    const needleAng = startAng + clampedFrac * span;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(needleAng) * (radius - 12), cy + Math.sin(needleAng) * (radius - 12));
    ctx.strokeStyle = isSpeedo && val >= this.speedLimitWarningKmh ? '#f59e0b' : '#e31837';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Center cap
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();

    // Digital readout inside dial
    ctx.fillStyle = isSpeedo && val >= this.speedLimitWarningKmh ? '#f59e0b' : '#fff';
    ctx.font = '800 16px JetBrains Mono, monospace';
    ctx.fillText(`${Math.round(val)}`, cx, cy + radius * 0.42);
    ctx.fillStyle = '#64748b';
    ctx.font = '700 8px Inter, sans-serif';
    ctx.fillText(unit, cx, cy + radius * 0.64);

    if (isSpeedo) {
      const overLimit = val >= this.speedLimitWarningKmh;
      ctx.fillStyle = overLimit ? 'rgba(245, 158, 11, 0.25)' : 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = overLimit ? '#f59e0b' : 'rgba(148, 163, 184, 0.3)';
      ctx.lineWidth = 1;
      ctx.fillRect(cx - 22, cy - radius * 0.44, 44, 13);
      ctx.strokeRect(cx - 22, cy - radius * 0.44, 44, 13);
      ctx.fillStyle = overLimit ? '#fbbf24' : '#94a3b8';
      ctx.font = '700 7.5px JetBrains Mono, monospace';
      ctx.fillText(`LIM ${this.speedLimitWarningKmh}`, cx, cy - radius * 0.44 + 7);
    }
  }

  render(physics, dt) {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    if (this.sweepTimer > 0) this.sweepTimer = Math.max(0, this.sweepTimer - dt);
    if (this.wasRunning && !physics.running && !physics.starterActive) {
      this.shutdownTimer = 1.1;
    }
    this.wasRunning = physics.running;
    if (this.shutdownTimer > 0) this.shutdownTimer = Math.max(0, this.shutdownTimer - dt);

    // Smooth needle damping
    const maxRpmScale = physics.cfg.redlineRpm > 5000 ? 7000 : 6000;
    let targetSpeed = physics.speedKmh;
    let targetRpm = physics.rpm;

    if (this.sweepTimer > 0) {
      const half = 0.7;
      const frac = this.sweepTimer > half ? (1.4 - this.sweepTimer) / half : this.sweepTimer / half;
      targetSpeed = 220 * frac;
      targetRpm = maxRpmScale * frac;
    }

    this.dampedSpeed += (targetSpeed - this.dampedSpeed) * Math.min(1, 14 * dt);
    this.dampedRpm += (targetRpm - this.dampedRpm) * Math.min(1, 16 * dt);

    ctx.clearRect(0, 0, w, h);

    // Left Analog Dial: Speedometer (0..220 km/h)
    this.drawGauge(86, 86, 74, this.dampedSpeed, 220, null, 'SPEED', 'KM/H', 11, true);

    // Right Analog Dial: Tachometer (Diesel 4600 vs Petrol 6200 redline)
    this.drawGauge(w - 86, 86, 74, this.dampedRpm, maxRpmScale, physics.cfg.redlineRpm, 'RPM', 'x1000 RPM', maxRpmScale / 1000, false);

    // Center Colour MID (Multi-Information Display)
    const midX = 172;
    const midW = w - 344;
    ctx.fillStyle = '#070b13';
    ctx.strokeStyle = 'rgba(212, 163, 89, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.fillRect(midX, 12, midW, h - 24);
    ctx.strokeRect(midX, 12, midW, h - 24);

    ctx.textAlign = 'center';
    if (this.sweepTimer > 0) {
      ctx.fillStyle = branding.colors.primaryAccent;
      ctx.font = '800 13px Inter, sans-serif';
      ctx.fillText('SCORPIO-N', midX + midW / 2, 74);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 9px JetBrains Mono, monospace';
      ctx.fillText('SYSTEM SELF-CHECK', midX + midW / 2, 94);
    } else if (this.shutdownTimer > 0) {
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 11px Inter, sans-serif';
      ctx.fillText('TRIP SUMMARY', midX + midW / 2, 62);
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 12px JetBrains Mono, monospace';
      ctx.fillText(`${(physics.distanceTraveled / 1000).toFixed(2)} km`, midX + midW / 2, 86);
      ctx.fillStyle = '#64748b';
      ctx.font = '600 9px Inter, sans-serif';
      ctx.fillText('KEY OFF', midX + midW / 2, 108);
    } else {
      const f = physics.latestV3Frame || {};
      const gearLabel = physics.gear === -1 ? 'R' : physics.gear === 0 ? 'N' : `${physics.selector === 'D' ? 'D' : 'M'}${physics.gear}`;

      // Gear + Drive Mode + 4XPLOR header
      ctx.fillStyle = '#00e5ff';
      ctx.font = '800 20px JetBrains Mono, monospace';
      ctx.fillText(gearLabel, midX + midW / 2, 34);

      ctx.fillStyle = '#d4a359';
      ctx.font = '700 9.5px JetBrains Mono, monospace';
      const tCase = f.transferCase || '2H';
      ctx.fillText(`${physics.driveMode} • ${tCase}${physics.diffLockRear ? ' LOCK' : ''}`, midX + midW / 2, 52);

      // Instant Economy & Range
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 10px JetBrains Mono, monospace';
      ctx.fillText(`${(f.instantKmpl ?? 0).toFixed(1)} km/L • DTE ${f.rangeKm ?? 820} km`, midX + midW / 2, 74);

      // Coolant & Fuel Mini Bars
      const drawMiniBar = (bx, by, bw, label, frac, warn) => {
        ctx.fillStyle = '#64748b';
        ctx.font = '700 8px JetBrains Mono, monospace';
        ctx.fillText(label, bx + bw / 2, by - 5);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(bx, by, bw, 6);
        ctx.fillStyle = warn ? '#ef4444' : '#10b981';
        ctx.fillRect(bx, by, bw * Math.max(0, Math.min(1, frac)), 6);
      };
      drawMiniBar(midX + 10, 96, midW / 2 - 14, `TEMP ${Math.round(physics.coolantTemp)}°C`, (physics.coolantTemp - 20) / 100, physics.coolantTemp > 102);
      drawMiniBar(midX + midW / 2 + 4, 96, midW / 2 - 14, `FUEL ${Math.round(physics.fuelLevel * 100)}%`, physics.fuelLevel, physics.fuelLevel <= 0.12);

      // Bottom ODO + Ambient + Clock + TPMS + DPF
      const now = new Date();
      const clockStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const tpmsArr = Array.isArray(f.tpms) ? f.tpms : [33, 33, 33, 33];
      const minPsi = Math.round(Math.min(...tpmsArr));
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 8.5px JetBrains Mono, monospace';
      ctx.fillText(`ODO ${(1428.4 + physics.distanceTraveled / 1000).toFixed(1)} • ${Math.round(physics.ambientTemp)}°C • ${clockStr}`, midX + midW / 2, 124);

      if (physics.cfg.fuelType === 'diesel') {
        ctx.fillStyle = physics.dpfRegenState === 2 ? '#f59e0b' : '#64748b';
        ctx.fillText(`DPF ${physics.dpfSootPct.toFixed(0)}% • TPMS ${minPsi} PSI`, midX + midW / 2, 139);
      } else {
        ctx.fillStyle = '#64748b';
        ctx.fillText(`TPMS ${minPsi} PSI • TGDi`, midX + midW / 2, 139);
      }

      // Shift-up / Rev-Limiter indicator
      if (physics.latestV3Frame?.revLimiterActive) {
        ctx.fillStyle = '#ef4444';
        ctx.font = '800 9px JetBrains Mono, monospace';
        ctx.fillText('FUEL CUT LIMITER', midX + midW / 2, 156);
      } else if (physics.cfg.transType === 'MT' && physics.gear >= 1 && physics.gear < 6 && physics.rpm > physics.cfg.redlineRpm * 0.72) {
        ctx.fillStyle = '#10b981';
        ctx.font = '700 9px JetBrains Mono, monospace';
        ctx.fillText('SHIFT UP ▲', midX + midW / 2, 156);
      }
    }

    // Update Tell-Tale Matrix & DTC Banner
    const states = this.evaluateTellTales(physics);
    if (this.tellTaleEls) {
      for (const [id, el] of Object.entries(this.tellTaleEls)) {
        el.classList.toggle('on', Boolean(states[id]));
      }
    }
    this.updateAlerts(physics);
  }
}
