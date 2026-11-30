// User Interface & Telemetry HUD Coordinator
import vehicleSpec from '@shared/vehicle-spec.scorpio-n.json';
import branding from '@shared/branding.config.json';
import i18nStrings from '@shared/i18n.json';
import { INJECTABLE_FAULTS } from './sim/fault-injector.js';
import { InstrumentCluster } from './cluster/instrument-cluster.js';
import { InfotainmentPanel } from './cluster/infotainment.js';
import { FlowSchematic2D } from './flow/flow-schematic-2d.js';
import scen01 from '../scenarios/01_city_highway_modes.json';
import scen02 from '../scenarios/02_offroad_4x4_sand_mud.json';
import scen03 from '../scenarios/03_hill_climb_fan_overheat.json';
import scen04 from '../scenarios/04_fuel_filter_dpf_regen.json';

const DEMO_SCENARIOS = [scen01, scen02, scen03, scen04];

export class UIController {
  constructor(physics, car, engine, fluids, audio, cameraRig, flowEngine3d = null) {
    this.physics = physics;
    this.car = car;
    this.engine = engine;
    this.fluids = fluids;
    this.audio = audio;
    this.cameraRig = cameraRig;
    this.flowEngine3d = flowEngine3d;

    this.keysDown = {};
    this.explodedFactor = 0.0;
    this.targetExploded = 0.0;
    this.kioskMode = false;
    this.autoOrbit = false;
    this.locale = i18nStrings.defaultLocale || 'en';
    this.activeScenario = null;
    this.scenarioElapsed = 0;
    this.scenarioCursor = 0;

    // Canvas contexts
    this.dynoCanvas = document.getElementById('dyno-canvas');
    this.dynoCtx = this.dynoCanvas ? this.dynoCanvas.getContext('2d') : null;

    this.pvCanvas = document.getElementById('pv-canvas');
    this.pvCtx = this.pvCanvas ? this.pvCanvas.getContext('2d') : null;

    this.schematicCanvas = document.getElementById('schematic-canvas');
    this.schematicCtx = this.schematicCanvas ? this.schematicCanvas.getContext('2d') : null;

    this.cluster = new InstrumentCluster('cluster-canvas', 'cluster-alert-banner', 'cluster-telltales');
    this.cluster.onWarningChime = (sev) => this.audio?.playWarningChime(sev);
    this.flowSchematic2d = new FlowSchematic2D('flow2d-mount');
    this.infotainment = new InfotainmentPanel('infotainment-mount', {
      onVariantChange: (val) => {
        this.physics.setEngineConfig(val);
        this.engine.buildEngine(val);
        const sel = document.getElementById('engine-select');
        if (sel) sel.value = val;
        const tag = document.getElementById('engine-type-tag');
        if (tag) tag.innerText = (this.physics.cfg.shortName || this.physics.cfg.name).toUpperCase();
      },
      onDriveModeChange: (mode) => {
        this.physics.setDriveMode(mode);
        document.querySelectorAll('#drive-mode-pills .mode-pill').forEach((p) =>
          p.classList.toggle('active', p.getAttribute('data-drive') === mode)
        );
        this.updateModeTag();
      },
      onTerrainModeChange: (mode) => {
        this.physics.setTerrainMode(mode);
        document.querySelectorAll('#terrain-mode-pills .mode-pill').forEach((p) =>
          p.classList.toggle('active', p.getAttribute('data-terrain') === mode)
        );
        this.updateModeTag();
      },
      onDiffLockToggle: () => {
        const next = !this.physics.diffLockRear;
        this.physics.setDiffLock(next);
        document.getElementById('btn-diff-lock')?.classList.toggle('active', next);
      },
      onHdcToggle: () => {
        const next = !this.physics.hdcEnabled;
        this.physics.setHdc(next);
        document.getElementById('btn-hdc')?.classList.toggle('active', next);
      },
      onPaintChange: (paintId) => {
        this.car.setBodyMode(paintId);
        const bSel = document.getElementById('body-mode-select');
        if (bSel) bSel.value = paintId;
      },
      onSpeedLimitChange: (kmh) => {
        if (this.cluster) this.cluster.speedLimitWarningKmh = kmh;
      },
      onVolumeChange: (vol) => {
        this.audio?.setMasterVolume(vol);
      },
      onMuteToggle: (muted) => {
        this.audio?.setMasterVolume(muted ? 0 : this.infotainment.settings.volume);
      },
      onQualityChange: (tier) => {
        this.flowEngine3d?.setQualityTier(tier);
      },
      onXrayToggle: (xray) => {
        this.car.setBodyMode(xray ? 'xray' : this.infotainment.settings.paintId);
        this.flowEngine3d?.setXrayMode(xray);
      },
      onColorBlindToggle: (cb) => {
        this.flowEngine3d?.setColorBlindSafe(cb);
        this.flowSchematic2d?.setColorBlindSafe(cb);
      }
    });

    this.initDOM();
    this.initKeyboard();
    this.initLogs();
  }

  initDOM() {
    // Engine Start / Stop
    const btnStart = document.getElementById('btn-engine-start');
    const btnStop = document.getElementById('btn-engine-stop');

    if (btnStart) {
      btnStart.addEventListener('click', () => {
        this.audio.init();
        this.physics.startEngine();
        this.cluster?.triggerStartupSweep();
      });
    }
    if (btnStop) {
      btnStop.addEventListener('click', () => {
        this.physics.stopEngine();
      });
    }

    // Disclaimer footer & Dynamic Spec Selectors
    const footerEl = document.getElementById('concept-disclaimer-footer');
    if (footerEl) footerEl.innerText = `${branding.telemetryBadge} • ${branding.disclaimerFooter}`;

    // Populate Engine Variants from shared/vehicle-spec.scorpio-n.json
    const engineSelect = document.getElementById('engine-select');
    if (engineSelect) {
      engineSelect.innerHTML = '';
      for (const [key, v] of Object.entries(vehicleSpec.variants)) {
        const opt = document.createElement('option');
        opt.value = key;
        opt.innerText = `${v.label} (${v.maxHpPs} PS / ${v.maxTorqueNm} Nm)`;
        if (key === this.physics.currentConfigKey) opt.selected = true;
        engineSelect.appendChild(opt);
      }
      engineSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        this.physics.setEngineConfig(val);
        this.engine.buildEngine(val);
        document.getElementById('engine-type-tag').innerText = (this.physics.cfg.shortName || this.physics.cfg.name).toUpperCase();
      });
    }

    // Populate PBR Paint Palette from shared/vehicle-spec.scorpio-n.json
    const bodySelect = document.getElementById('body-mode-select');
    if (bodySelect && vehicleSpec.paintPalette) {
      const insertAt = 1;
      vehicleSpec.paintPalette.forEach((p, idx) => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.innerText = `${p.name} Metallic (PBR Clear-Coat)`;
        bodySelect.insertBefore(opt, bodySelect.options[insertAt + idx] || null);
      });
      bodySelect.addEventListener('change', (e) => {
        this.car.setBodyMode(e.target.value);
      });
    }

    // Exterior Lamp Toggles
    const bindLampToggle = (id, key) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('click', () => {
        this.physics.lightsState[key] = !this.physics.lightsState[key];
        btn.classList.toggle('active', this.physics.lightsState[key]);
      });
    };
    bindLampToggle('btn-light-drl', 'drl');
    bindLampToggle('btn-light-low', 'lowBeam');
    bindLampToggle('btn-light-high', 'highBeam');
    const btnHazard = document.getElementById('btn-light-hazard');
    if (btnHazard) {
      btnHazard.addEventListener('click', () => {
        this.physics.indicatorState = this.physics.indicatorState === 2 ? 0 : 2;
        btnHazard.classList.toggle('active', this.physics.indicatorState === 2);
      });
    }

    // Drive Mode Pills (ZIP / ZAP / ZOOM)
    const drivePills = document.querySelectorAll('#drive-mode-pills .mode-pill');
    drivePills.forEach(pill => {
      pill.addEventListener('click', () => {
        drivePills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        this.physics.setDriveMode(pill.getAttribute('data-drive'));
        this.updateModeTag();
      });
    });

    // 4XPLOR Terrain Mode Pills
    const terrainPills = document.querySelectorAll('#terrain-mode-pills .mode-pill');
    terrainPills.forEach(pill => {
      pill.addEventListener('click', () => {
        terrainPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        this.physics.setTerrainMode(pill.getAttribute('data-terrain'));
        this.updateModeTag();
      });
    });

    // Open Digital Twin Observatory Button
    const btnOpenTwin = document.getElementById('btn-open-twin');
    if (btnOpenTwin) {
      btnOpenTwin.addEventListener('click', () => {
        window.open('http://localhost:3001', '_blank');
      });
    }

    // Rear Diff Lock, HDC, Grade Slope & Automatic D Selector
    const btnDiffLock = document.getElementById('btn-diff-lock');
    if (btnDiffLock) {
      btnDiffLock.addEventListener('click', () => {
        const next = !this.physics.diffLockRear;
        this.physics.setDiffLock(next);
        btnDiffLock.classList.toggle('active', next);
      });
    }

    const btnHdc = document.getElementById('btn-hdc');
    if (btnHdc) {
      btnHdc.addEventListener('click', () => {
        const next = !this.physics.hdcEnabled;
        this.physics.setHdc(next);
        btnHdc.classList.toggle('active', next);
      });
    }

    const gradeSlider = document.getElementById('grade-slider');
    if (gradeSlider) {
      gradeSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.physics.gradePct = val;
        document.getElementById('grade-val').innerText = `${val}%`;
      });
    }

    const btnAutoD = document.getElementById('btn-auto-d');
    if (btnAutoD) {
      btnAutoD.addEventListener('click', () => {
        this.physics.setAutoDrive();
      });
    }

    // Developer / Fault Injection Drawer (Hidden by default, Shift+D; PIN-protected in Kiosk mode)
    const faultDrawer = document.getElementById('fault-drawer');
    const toggleDrawer = () => {
      if (!faultDrawer) return;
      const open = faultDrawer.style.display !== 'block';
      if (open && this.kioskMode) {
        const pin = window.prompt('Kiosk Mode Active — Enter Presenter PIN (default 1234):', '');
        if (pin !== '1234') {
          this.physics.log('Developer drawer blocked: invalid Kiosk PIN.', 'warn');
          return;
        }
      }
      faultDrawer.style.display = open ? 'block' : 'none';
      document.getElementById('btn-dev-drawer')?.classList.toggle('active', open);
    };
    document.getElementById('btn-dev-drawer')?.addEventListener('click', toggleDrawer);
    document.getElementById('btn-close-faults')?.addEventListener('click', () => {
      if (faultDrawer) faultDrawer.style.display = 'none';
      document.getElementById('btn-dev-drawer')?.classList.remove('active');
    });
    document.getElementById('btn-clear-faults')?.addEventListener('click', () => {
      this.physics.clearAllFaults();
    });
    document.getElementById('btn-dpf-regen')?.addEventListener('click', () => {
      this.physics.triggerDpfRegen();
    });
    const btnTellTaleTest = document.getElementById('btn-tell-tale-test');
    if (btnTellTaleTest) {
      let testingLamps = false;
      btnTellTaleTest.addEventListener('click', () => {
        testingLamps = !testingLamps;
        this.cluster?.setTestAllLamps(testingLamps);
        btnTellTaleTest.classList.toggle('active', testingLamps);
        btnTellTaleTest.textContent = testingLamps ? 'STOP TEST' : 'TEST LAMPS';
      });
    }
    const btnClusterToggle = document.getElementById('btn-cluster-toggle');
    const clusterBody = document.getElementById('cluster-body');
    if (btnClusterToggle && clusterBody) {
      btnClusterToggle.addEventListener('click', () => {
        const hidden = clusterBody.style.display === 'none';
        clusterBody.style.display = hidden ? 'block' : 'none';
        btnClusterToggle.textContent = hidden ? 'HIDE' : 'SHOW';
      });
    }

    const faultGrid = document.getElementById('fault-list-grid');
    if (faultGrid) {
      faultGrid.innerHTML = '';
      for (const f of INJECTABLE_FAULTS) {
        const btn = document.createElement('button');
        btn.className = 'fault-toggle-btn';
        btn.setAttribute('data-fault-id', f.id);
        btn.innerHTML = `<span>${f.label}</span><span style="font-size:9px; opacity:0.7;">${f.system}</span>`;
        btn.addEventListener('click', () => {
          this.physics.toggleFault(f.id);
        });
        faultGrid.appendChild(btn);
      }
    }
    this._toggleFaultDrawer = toggleDrawer;

    // Populate & wire Scenario Player (Phase 3.11 Section 15)
    const scenSel = document.getElementById('scenario-select');
    if (scenSel) {
      scenSel.innerHTML = DEMO_SCENARIOS.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
    }
    const startScenario = (id) => {
      const scen = DEMO_SCENARIOS.find((s) => s.id === id) || DEMO_SCENARIOS[0];
      if (!scen) return;
      this.activeScenario = scen;
      this.scenarioElapsed = 0;
      this.scenarioCursor = 0;
      const st = document.getElementById('scenario-status');
      if (st) st.textContent = `RUNNING: ${scen.id}`;
      this.physics.log(`Scenario started: ${scen.name}`, 'highlight');
    };
    const stopScenario = () => {
      this.activeScenario = null;
      const st = document.getElementById('scenario-status');
      if (st) st.textContent = 'IDLE';
    };
    document.getElementById('btn-run-scenario')?.addEventListener('click', () => {
      this.audio.init();
      startScenario(scenSel?.value);
    });
    document.getElementById('btn-stop-scenario')?.addEventListener('click', stopScenario);
    this._stopScenario = stopScenario;

    // Throttle Slider
    const throttleSlider = document.getElementById('throttle-slider');
    if (throttleSlider) {
      throttleSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value) / 100.0;
        this.physics.throttle = val;
        document.getElementById('throttle-val').innerText = `${Math.round(val * 100)}%`;
      });
    }

    // Gear Buttons
    const gearBtns = document.querySelectorAll('.gear-btn');
    gearBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const g = parseInt(btn.getAttribute('data-gear'));
        this.physics.shiftGear(g);
        this.updateGearUI();
      });
    });

    // Shift Paddles
    const btnShiftUp = document.getElementById('btn-shift-up');
    const btnShiftDown = document.getElementById('btn-shift-down');
    if (btnShiftUp) {
      btnShiftUp.addEventListener('click', () => {
        this.physics.shiftUp();
        this.updateGearUI();
      });
    }
    if (btnShiftDown) {
      btnShiftDown.addEventListener('click', () => {
        this.physics.shiftDown();
        this.updateGearUI();
      });
    }

    // Auto-clutch toggle
    const toggleAutoclutch = document.getElementById('toggle-autoclutch');
    const clutchRow = document.getElementById('clutch-slider-row');
    if (toggleAutoclutch) {
      toggleAutoclutch.addEventListener('change', (e) => {
        this.physics.autoClutch = e.target.checked;
        if (clutchRow) clutchRow.style.display = e.target.checked ? 'none' : 'flex';
      });
    }

    // Clutch Slider
    const clutchSlider = document.getElementById('clutch-slider');
    if (clutchSlider) {
      clutchSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value) / 100.0;
        this.physics.clutch = 1.0 - val;
        document.getElementById('clutch-val').innerText = `${Math.round(val * 100)}%`;
      });
    }

    // Refuel Button & Fuel Slider
    const btnRefuel = document.getElementById('btn-refuel');
    if (btnRefuel) {
      btnRefuel.addEventListener('click', () => {
        this.physics.refuel();
        const fuelSlider = document.getElementById('fuel-slider');
        if (fuelSlider) fuelSlider.value = 100;
      });
    }
    const fuelSlider = document.getElementById('fuel-slider');
    if (fuelSlider) {
      fuelSlider.addEventListener('input', (e) => {
        this.physics.setFuelLevelFromUI(parseFloat(e.target.value) / 100.0);
      });
    }

    // Fuel Pump Toggle
    const toggleFuelPump = document.getElementById('toggle-fuel-pump');
    if (toggleFuelPump) {
      toggleFuelPump.addEventListener('change', (e) => {
        this.physics.fuelPumpActive = e.target.checked;
      });
    }

    // Cooling Fan Toggle
    const toggleCoolingFan = document.getElementById('toggle-cooling-fan');
    if (toggleCoolingFan) {
      toggleCoolingFan.addEventListener('change', (e) => {
        this.physics.coolingFanActive = e.target.checked;
      });
    }

    // Ambient Slider
    const ambientSlider = document.getElementById('ambient-slider');
    if (ambientSlider) {
      ambientSlider.addEventListener('input', (e) => {
        const val = parseFloat(e.target.value);
        this.physics.ambientTemp = val;
        document.getElementById('ambient-temp-val').innerText = `${val} °C`;
      });
    }

    // Exploded View Slider
    const explodedSlider = document.getElementById('exploded-slider');
    if (explodedSlider) {
      explodedSlider.addEventListener('input', (e) => {
        this.targetExploded = parseFloat(e.target.value) / 100.0;
        document.getElementById('exploded-val').innerText = `${Math.round(this.targetExploded * 100)}%`;
      });
    }

    // Subsystem Toggles
    const setupSubsystem = (id, targetObj, subsystem) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('change', (e) => {
          targetObj.setVisibility(subsystem, e.target.checked);
        });
      }
    };
    setupSubsystem('toggle-show-engine', this.engine, 'engine');
    setupSubsystem('toggle-show-fluids', this.fluids, 'fluids');
    setupSubsystem('toggle-show-coolant', this.fluids, 'coolant');
    setupSubsystem('toggle-show-oil', this.fluids, 'oil');
    setupSubsystem('toggle-show-drivetrain', this.car, 'drivetrain');
    setupSubsystem('toggle-show-exhaust', this.engine, 'exhaust');
    setupSubsystem('toggle-show-chassis', this.car, 'chassis');
    setupSubsystem('toggle-show-wheels', this.car, 'wheels');

    // Time Scale Pills
    const timePills = document.querySelectorAll('.time-pill');
    timePills.forEach(pill => {
      pill.addEventListener('click', () => {
        timePills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        const scale = parseFloat(pill.getAttribute('data-scale'));
        this.physics.timeScale = scale;
        document.getElementById('time-scale-tag').innerText = `${scale}x ${scale === 1 ? 'Realtime' : 'Slow-Mo'}`;
      });
    });

    // Top Bar Camera Buttons
    const camButtons = [
      { id: 'cam-iso', name: 'iso' },
      { id: 'cam-engine', name: 'engine' },
      { id: 'cam-fluids', name: 'fluids' },
      { id: 'cam-cockpit', name: 'cockpit' },
      { id: 'cam-chassis', name: 'chassis' }
    ];
    camButtons.forEach(cb => {
      const el = document.getElementById(cb.id);
      if (el) {
        el.addEventListener('click', () => {
          camButtons.forEach(b => {
            const bEl = document.getElementById(b.id);
            if (bEl) bEl.classList.remove('active');
          });
          el.classList.add('active');
          this.cameraRig.setPreset(cb.name);
        });
      }
    });

    // Audio & Reset & Help Buttons
    const btnAudio = document.getElementById('btn-audio');
    if (btnAudio) {
      btnAudio.addEventListener('click', () => {
        this.audio.init();
        const state = this.audio.toggleAudio();
        btnAudio.innerText = state ? 'Audio ON' : 'Audio OFF';
        btnAudio.classList.toggle('active', state);
      });
    }

    const btnResetCam = document.getElementById('btn-reset-cam');
    if (btnResetCam) {
      btnResetCam.addEventListener('click', () => {
        this.cameraRig.setPreset('iso');
      });
    }

    const btnAutoOrbit = document.getElementById('btn-auto-orbit');
    if (btnAutoOrbit) {
      btnAutoOrbit.addEventListener('click', () => {
        this.autoOrbit = !this.autoOrbit;
        this.cameraRig.setAutoOrbit?.(this.autoOrbit);
        btnAutoOrbit.classList.toggle('active', this.autoOrbit);
      });
    }

    const resetToCleanState = () => {
      this._stopScenario?.();
      this.physics.clearAllFaults();
      this.physics.stopEngine();
      this.physics.throttle = 0;
      this.physics.brake = 0;
      this.physics.gradePct = 0;
      this.physics.ambientTemp = 28;
      this.physics.setDriveMode('ZAP');
      this.physics.setTerrainMode('2H_NORMAL');
      this.physics.setDiffLock(false);
      const tSlider = document.getElementById('throttle-slider');
      if (tSlider) tSlider.value = '0';
      const gSlider = document.getElementById('grade-slider');
      if (gSlider) gSlider.value = '0';
      const aSlider = document.getElementById('ambient-slider');
      if (aSlider) aSlider.value = '28';
      this.cameraRig.setPreset('iso');
      this.physics.log('Simulator reset to nominal clean state.', 'highlight');
    };
    this._resetToCleanState = resetToCleanState;
    document.getElementById('btn-reset-clean')?.addEventListener('click', resetToCleanState);

    const toggleKioskMode = () => {
      this.kioskMode = !this.kioskMode;
      document.body.classList.toggle('kiosk-mode', this.kioskMode);
      const btn = document.getElementById('btn-kiosk-mode');
      if (btn) btn.classList.toggle('active', this.kioskMode);
      if (this.kioskMode && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else if (!this.kioskMode && document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
      this.physics.log(this.kioskMode ? 'Executive Kiosk Mode Enabled (Dev Drawer PIN-protected).' : 'Kiosk Mode Disabled.', 'highlight');
    };
    this._toggleKioskMode = toggleKioskMode;
    document.getElementById('btn-kiosk-mode')?.addEventListener('click', toggleKioskMode);

    const btnLocale = document.getElementById('btn-locale');
    if (btnLocale) {
      btnLocale.addEventListener('click', () => {
        this.locale = this.locale === 'en' ? 'hi' : 'en';
        btnLocale.textContent = this.locale.toUpperCase();
        const dict = i18nStrings.locales?.[this.locale] || {};
        const titleEl = document.querySelector('.brand-title span');
        if (titleEl && dict.appTitle) titleEl.textContent = dict.appTitle;
      });
    }

    // Virtual Chassis Dyno Rollers Toggle
    const btnDynoMode = document.getElementById('btn-dyno-mode');
    if (btnDynoMode) {
      btnDynoMode.addEventListener('click', () => {
        const isVisible = !this.car.dynoRollersGroup.visible;
        this.car.dynoRollersGroup.visible = isVisible;
        btnDynoMode.classList.toggle('active', isVisible);
        this.physics.log(isVisible ? 'Virtual Chassis Dyno Rollers Engaged.' : 'Chassis Dyno Rollers Retracted.', 'highlight');
      });
    }

    // Help Modal
    const helpModal = document.getElementById('help-modal');
    const btnHelp = document.getElementById('btn-help');
    const btnCloseModal = document.getElementById('btn-close-modal');
    if (btnHelp && helpModal) {
      btnHelp.addEventListener('click', () => helpModal.style.display = 'flex');
    }
    if (btnCloseModal && helpModal) {
      btnCloseModal.addEventListener('click', () => helpModal.style.display = 'none');
    }

    // Clear log button
    const btnClearLog = document.getElementById('btn-clear-log');
    if (btnClearLog) {
      btnClearLog.addEventListener('click', () => {
        const logBox = document.getElementById('event-log');
        if (logBox) logBox.innerHTML = '';
      });
    }
  }

  initKeyboard() {
    window.addEventListener('keydown', (e) => {
      this.keysDown[e.key.toLowerCase()] = true;

      // Audio init on first keystroke
      this.audio.init();

      if (e.shiftKey && (e.key === 'D' || e.key === 'd')) {
        e.preventDefault();
        if (this._toggleFaultDrawer) this._toggleFaultDrawer();
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (this._toggleKioskMode) this._toggleKioskMode();
      } else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey) {
        if (this._resetToCleanState) this._resetToCleanState();
      } else if (e.key === 'q' || e.key === 'Q') {
        this.physics.shiftDown();
        this.updateGearUI();
      } else if (e.key === 'e' || e.key === 'E') {
        this.physics.shiftUp();
        this.updateGearUI();
      } else if (e.key === 'Enter') {
        if (this.physics.running) {
          this.physics.stopEngine();
        } else {
          this.physics.startEngine();
          this.cluster?.triggerStartupSweep();
        }
      } else if (e.key === 'x' || e.key === 'X') {
        // Toggle exploded view
        this.targetExploded = (this.targetExploded > 0.3) ? 0.0 : 1.0;
        const slider = document.getElementById('exploded-slider');
        if (slider) slider.value = Math.round(this.targetExploded * 100);
        document.getElementById('exploded-val').innerText = `${Math.round(this.targetExploded * 100)}%`;
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown[e.key.toLowerCase()] = false;
    });
  }

  initLogs() {
    this.physics.onLog = (msg, type) => {
      const logBox = document.getElementById('event-log');
      if (!logBox) return;

      const now = new Date();
      const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;

      const entry = document.createElement('div');
      entry.className = 'log-entry';
      entry.innerHTML = `<span class="log-time">[${timeStr}]</span> <span class="log-msg ${type}">${msg}</span>`;
      logBox.appendChild(entry);
      logBox.scrollTop = logBox.scrollHeight;
    };

    // Initial greeting logs
    this.physics.log('Mahindra Scorpio-N Z8L 4XPLOR Simulator initialized.', 'highlight');
    this.physics.log('Common-Rail fuel pump online. System primed at 4.8 bar.', 'normal');
    this.physics.log('Press START ENGINE or Hit ENTER to crank.', 'warn');
  }

  updateModeTag() {
    const tag = document.getElementById('terrain-split-tag');
    if (tag) {
      const shortTerrain = this.physics.terrainMode.replace('_NORMAL', '').replace('_', ' ');
      tag.innerText = `${this.physics.driveMode} • ${shortTerrain}`;
    }
  }

  updateGearUI() {
    const gearBtns = document.querySelectorAll('.gear-btn');
    gearBtns.forEach(btn => {
      const g = parseInt(btn.getAttribute('data-gear'));
      btn.classList.toggle('active', g === this.physics.gear);
    });
    const autoBtn = document.getElementById('btn-auto-d');
    if (autoBtn) {
      autoBtn.classList.toggle('active', this.physics.selector === 'D');
    }
  }

  syncFaultButtons() {
    const active = this.physics.activeFaults || [];
    document.querySelectorAll('.fault-toggle-btn').forEach(btn => {
      const fid = btn.getAttribute('data-fault-id');
      btn.classList.toggle('active', active.includes(fid));
    });
  }

  stepScenario(dt) {
    if (!this.activeScenario) return;
    this.scenarioElapsed += dt;
    const kfs = this.activeScenario.keyframes || [];
    while (this.scenarioCursor < kfs.length && this.scenarioElapsed >= kfs[this.scenarioCursor].atS) {
      const kf = kfs[this.scenarioCursor];
      this.scenarioCursor++;
      if (kf.command === 'RESET_CLEAN') this._resetToCleanState?.();
      if (kf.command === 'START_ENGINE') {
        this.physics.startEngine();
        this.cluster?.triggerStartupSweep();
      }
      if (kf.command === 'SET_DRIVE_MODE') this.physics.setDriveMode(kf.value);
      if (kf.command === 'SET_TERRAIN_MODE') this.physics.setTerrainMode(kf.value);
      if (kf.command === 'SET_DIFF_LOCK') this.physics.setDiffLock(kf.value);
      if (kf.command === 'SET_AUTO_DRIVE') this.physics.setAutoDrive();
      if (kf.command === 'TOGGLE_FAULT') this.physics.toggleFault(kf.value);
      if (kf.command === 'TRIGGER_DPF_REGEN') this.physics.triggerDpfRegen();

      if (kf.throttle !== undefined) {
        this.physics.throttle = kf.throttle;
        const sl = document.getElementById('throttle-slider');
        if (sl) sl.value = String(Math.round(kf.throttle * 100));
      }
      if (kf.brake !== undefined) this.physics.brake = kf.brake;
      if (kf.gradePct !== undefined) this.physics.gradePct = kf.gradePct;
      if (kf.ambientTemp !== undefined) this.physics.ambientTemp = kf.ambientTemp;
    }
    if (this.scenarioElapsed >= (this.activeScenario.durationS || 16)) {
      this._stopScenario?.();
    }
  }

  pollGamepad() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const gp = Array.from(navigator.getGamepads()).find(Boolean);
    if (!gp) return;

    const dead = (v, dz = 0.08) => (Math.abs(v) < dz ? 0 : v);
    const axisSteer = dead(gp.axes[0] || 0);
    if (axisSteer !== 0) {
      this.physics.steeringAngle = Math.max(-0.48, Math.min(0.48, axisSteer * 0.48));
    }
    const rTrig = gp.buttons[7]?.value || 0;
    const lTrig = gp.buttons[6]?.value || 0;
    if (rTrig > 0.05) {
      this.physics.throttle = rTrig;
      const sl = document.getElementById('throttle-slider');
      if (sl) sl.value = String(Math.round(rTrig * 100));
    }
    if (lTrig > 0.05) {
      this.physics.brake = lTrig;
    }
    const lb = Boolean(gp.buttons[4]?.pressed);
    const rb = Boolean(gp.buttons[5]?.pressed);
    if (lb && !this._gpLbPrev) {
      this.physics.shiftDown();
      this.updateGearUI();
    }
    if (rb && !this._gpRbPrev) {
      this.physics.shiftUp();
      this.updateGearUI();
    }
    this._gpLbPrev = lb;
    this._gpRbPrev = rb;
  }

  update(dt) {
    this.stepScenario(dt);
    this.pollGamepad();
    // 1. Process continuous keyboard driving input
    const isW = this.keysDown['w'] || this.keysDown['arrowup'];
    const isS = this.keysDown['s'] || this.keysDown['arrowdown'] || this.keysDown[' '];
    const isC = this.keysDown['c'];

    if (isW) {
      this.physics.throttle = Math.min(1.0, this.physics.throttle + 2.5 * dt);
      const throttleSlider = document.getElementById('throttle-slider');
      if (throttleSlider) throttleSlider.value = Math.round(this.physics.throttle * 100);
      document.getElementById('throttle-val').innerText = `${Math.round(this.physics.throttle * 100)}%`;
    } else if (document.activeElement !== document.getElementById('throttle-slider')) {
      // Return slowly to idle if not dragging slider
      const sliderVal = parseFloat(document.getElementById('throttle-slider').value) / 100.0;
      this.physics.throttle += (sliderVal - this.physics.throttle) * 6.0 * dt;
    }

    if (isS) {
      this.physics.brake = Math.min(1.0, this.physics.brake + 4.0 * dt);
    } else {
      this.physics.brake = Math.max(0.0, this.physics.brake - 5.0 * dt);
    }

    // Steering controls (A / D or ArrowLeft / ArrowRight)
    const isA = this.keysDown['a'] || this.keysDown['arrowleft'];
    const isD = this.keysDown['d'] || this.keysDown['arrowright'];

    if (isA) {
      this.physics.steeringAngle = Math.max(-0.48, this.physics.steeringAngle - 2.2 * dt);
    } else if (isD) {
      this.physics.steeringAngle = Math.min(0.48, this.physics.steeringAngle + 2.2 * dt);
    } else {
      // Auto-center spring
      this.physics.steeringAngle += (0.0 - this.physics.steeringAngle) * 5.5 * dt;
    }

    if (isC) {
      this.physics.clutch = 1.0; // Disengaged
    } else if (!this.physics.autoClutch) {
      const clutchSlider = document.getElementById('clutch-slider');
      if (clutchSlider) {
        this.physics.clutch = 1.0 - (parseFloat(clutchSlider.value) / 100.0);
      }
    }

    // 2. Smooth Exploded View Interpolation
    this.explodedFactor += (this.targetExploded - this.explodedFactor) * 5.0 * dt;

    // 3. Update HUD DOM Elements
    document.getElementById('hud-rpm').innerText = Math.round(this.physics.rpm);
    document.getElementById('hud-speed').innerText = Math.round(this.physics.speedKmh);
    document.getElementById('hud-hp').innerText = `${Math.round(this.physics.calculateHorsepower())} PS`;
    document.getElementById('hud-torque').innerText = `${Math.round(this.physics.calculateTorque())} Nm`;
    document.getElementById('hud-fuel-flow').innerText = `${this.physics.fuelFlowRate.toFixed(1)} L/h`;
    document.getElementById('hud-fuel-pressure').innerText = `${this.physics.fuelRailPressure.toFixed(1)} bar`;
    document.getElementById('hud-coolant-temp').innerText = `${Math.round(this.physics.coolantTemp)} °C`;
    document.getElementById('hud-oil-pressure').innerText = `${this.physics.oilPressure.toFixed(1)} bar`;
    document.getElementById('hud-exhaust-temp').innerText = `${Math.round(this.physics.exhaustTemp)} °C`;
    document.getElementById('hud-brake-temp').innerText = `${Math.round(this.physics.brakeTemp)} °C`;

    // Turbo Boost & Steering Angle
    const boostEl = document.getElementById('hud-boost');
    if (boostEl) {
      const b = this.physics.boostPressure;
      boostEl.innerText = b >= 0 ? `+${b.toFixed(2)} bar` : `${b.toFixed(2)} bar (Vac)`;
      boostEl.style.color = b > 0.4 ? 'var(--accent-amber)' : 'var(--accent-cyan)';
    }

    const steerEl = document.getElementById('hud-steer');
    if (steerEl) {
      steerEl.innerText = `${(this.physics.steeringAngle * 180 / Math.PI).toFixed(1)}°`;
    }

    const dpfEl = document.getElementById('hud-dpf');
    if (dpfEl) {
      const regenTag = this.physics.dpfRegenState === 2 ? ' (REGEN)' : this.physics.dpfRegenState === 3 ? ' (CLOG)' : '';
      dpfEl.innerText = `${(this.physics.dpfSootPct ?? 0).toFixed(1)}%${regenTag}`;
      dpfEl.style.color = this.physics.dpfSootPct > 75 ? 'var(--accent-red)' : this.physics.dpfRegenState === 2 ? 'var(--accent-amber)' : '#fff';
    }

    const lockupEl = document.getElementById('hud-lockup');
    if (lockupEl) {
      lockupEl.innerText = `${this.physics.selector || 'N'} • ${this.physics.convLockup ? 'LOCKED' : 'CONV'}`;
    }

    const battEl = document.getElementById('hud-battery');
    if (battEl) {
      const v = this.physics.batteryVoltage ?? 12.6;
      const gp = this.physics.glowPlugActive ? ' • GLOW' : this.physics.starterActive ? ' • CRANK' : '';
      battEl.innerText = `${v.toFixed(1)} V${gp}`;
      battEl.style.color = v < 11.4 ? 'var(--accent-red)' : v >= 13.8 ? 'var(--accent-green)' : 'var(--accent-cyan)';
    }

    // Keep gear buttons & fault button states synced with worker
    this.updateGearUI();
    this.syncFaultButtons();

    // Fuel remaining UI
    const fuelLiters = (this.physics.fuelLevel * this.physics.fuelCapacity).toFixed(1);
    document.getElementById('fuel-val').innerText = `${Math.round(this.physics.fuelLevel * 100)}% (${fuelLiters} L)`;

    // Pedals Fill Heights
    const gasBar = document.getElementById('gas-bar');
    if (gasBar) gasBar.style.height = `${Math.round(this.physics.throttle * 100)}%`;

    const brakeBar = document.getElementById('brake-bar');
    if (brakeBar) brakeBar.style.height = `${Math.round(this.physics.brake * 100)}%`;

    const clutchBar = document.getElementById('clutch-bar');
    if (clutchBar) clutchBar.style.height = `${Math.round(this.physics.clutch * 100)}%`;

    // Start Button Glow State
    const btnStart = document.getElementById('btn-engine-start');
    if (btnStart) {
      btnStart.classList.toggle('running', this.physics.running);
      btnStart.innerText = this.physics.running ? 'ENGINE RUNNING' : 'START ENGINE';
    }

    // Benchmarks
    if (this.physics.launchTimer.time0to60) {
      document.getElementById('stat-0-60').innerText = `${this.physics.launchTimer.time0to60} s`;
    }
    if (this.physics.launchTimer.time0to100) {
      document.getElementById('stat-0-100').innerText = `${this.physics.launchTimer.time0to100} s`;
    }
    if (this.physics.launchTimer.timeQuarterMile) {
      document.getElementById('stat-quarter').innerText = `${this.physics.launchTimer.timeQuarterMile} s`;
    }

    // 4. Render Dynamic Canvas Plots, Instrument Cluster, Infotainment & 2D Flow
    this.renderDynoChart();
    this.renderPVDiagram();
    if (this.schematicCtx) this.renderFluidSchematic();
    this.cluster?.render(this.physics, dt);
    this.infotainment?.update(this.physics, dt);
    this.flowSchematic2d?.update(this.physics.latestV3Frame || this.physics, dt);
  }

  // Live Dyno Chart: HP & Torque vs RPM with current tracer dot
  renderDynoChart() {
    if (!this.dynoCtx) return;
    const ctx = this.dynoCtx;
    const w = this.dynoCanvas.width;
    const h = this.dynoCanvas.height;

    ctx.clearRect(0, 0, w, h);

    // Background grid lines
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 30; x < w; x += 45) {
      ctx.beginPath();
      ctx.moveTo(x, 10);
      ctx.lineTo(x, h - 20);
      ctx.stroke();
    }
    for (let y = 15; y < h - 20; y += 25) {
      ctx.beginPath();
      ctx.moveTo(30, y);
      ctx.lineTo(w - 10, y);
      ctx.stroke();
    }

    // Max values for scaling
    const maxRpm = this.physics.cfg.redlineRpm + 500;
    const maxVal = Math.max(this.physics.cfg.maxHp, this.physics.cfg.maxTorque) * 1.15;

    const toX = (rpm) => 30 + (rpm / maxRpm) * (w - 45);
    const toY = (val) => (h - 22) - (val / maxVal) * (h - 35);

    // Draw Torque Curve (Blue)
    ctx.beginPath();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    for (let r = 500; r <= this.physics.cfg.redlineRpm; r += 120) {
      const norm = (r - this.physics.cfg.idleRpm) / (this.physics.cfg.redlineRpm - this.physics.cfg.idleRpm);
      const plateau = Math.sin(Math.min(Math.PI, Math.max(0, Math.pow(Math.max(0, norm), 0.72) * Math.PI * 0.9 + 0.18)));
      const tq = this.physics.cfg.maxTorque * (0.42 + 0.58 * plateau);
      const x = toX(r);
      const y = toY(tq);
      if (r === 500) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Draw HP Curve (Red)
    ctx.beginPath();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2.2;
    for (let r = 500; r <= this.physics.cfg.redlineRpm; r += 120) {
      const norm = (r - this.physics.cfg.idleRpm) / (this.physics.cfg.redlineRpm - this.physics.cfg.idleRpm);
      const plateau = Math.sin(Math.min(Math.PI, Math.max(0, Math.pow(Math.max(0, norm), 0.72) * Math.PI * 0.9 + 0.18)));
      const tq = this.physics.cfg.maxTorque * (0.42 + 0.58 * plateau);
      const hp = (tq * r) / 7127.0;
      const x = toX(r);
      const y = toY(hp);
      if (r === 500) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Live Tracer Dot
    if (this.physics.rpm > 100) {
      const curX = toX(this.physics.rpm);
      const curHp = this.physics.calculateHorsepower();
      const curY = toY(curHp);

      ctx.beginPath();
      ctx.arc(curX, curY, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Cylinder 1 Thermodynamics P-V Diagram
  renderPVDiagram() {
    if (!this.pvCtx) return;
    const ctx = this.pvCtx;
    const w = this.pvCanvas.width;
    const h = this.pvCanvas.height;

    ctx.clearRect(0, 0, w, h);

    const thermo = this.physics.getCylinder1Thermodynamics();
    document.getElementById('cycle-stroke-label').innerText = thermo.strokeName;

    // Grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1;
    ctx.strokeRect(30, 10, w - 40, h - 30);

    // Reference Ideal Otto Cycle Loop
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1.5;
    // 1 -> 2 Compression
    ctx.moveTo(w - 20, h - 22);
    ctx.quadraticCurveTo(w * 0.5, h * 0.5, 45, h * 0.38);
    // 2 -> 3 Combustion spike
    ctx.lineTo(45, 18);
    // 3 -> 4 Expansion
    ctx.quadraticCurveTo(w * 0.5, h * 0.35, w - 20, h * 0.65);
    // 4 -> 1 Blowdown
    ctx.lineTo(w - 20, h - 22);
    ctx.stroke();

    // Current Operating Tracer Dot on PV plane
    // Map volume (1 to r) to X (45 to w - 20)
    const r = this.physics.cfg.compressionRatio;
    const curX = 45 + ((thermo.volume - 1.0) / (r - 1.0)) * (w - 65);
    const curY = (h - 22) - Math.min(1.0, thermo.pressure / 50.0) * (h - 38);

    ctx.beginPath();
    ctx.arc(curX, curY, 5, 0, Math.PI * 2);
    ctx.fillStyle = (thermo.strokeName.includes('POWER')) ? '#f59e0b' : '#00e5ff';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Pressure label
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px JetBrains Mono';
    ctx.fillText(`${thermo.pressure.toFixed(1)} bar`, curX + 8, curY - 2);
  }

  // 2D Fuel & Coolant Flow Schematic (recreates screenshot diagram!)
  renderFluidSchematic() {
    if (!this.schematicCtx) return;
    const ctx = this.schematicCtx;
    const w = this.schematicCanvas.width;
    const h = this.schematicCanvas.height;

    ctx.clearRect(0, 0, w, h);

    const pumpLabel = document.getElementById('pump-status-label');
    if (pumpLabel) {
      pumpLabel.innerText = this.physics.fuelPumpActive ? 'PUMP ACTIVE' : 'PUMP OFF';
      pumpLabel.style.color = this.physics.fuelPumpActive ? 'var(--accent-green)' : 'var(--accent-red)';
    }

    // 1. Tank Box (Left)
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(12, 18, 48, 64);

    // Liquid fill inside tank
    const fuelH = 60 * this.physics.fuelLevel;
    ctx.fillStyle = 'rgba(245, 158, 11, 0.4)';
    ctx.fillRect(14, 18 + (60 - fuelH), 44, fuelH);

    ctx.fillStyle = '#fff';
    ctx.font = '9px JetBrains Mono';
    ctx.fillText('TANK', 22, 54);

    // 2. Line from Tank to Pump
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(60, 50);
    ctx.lineTo(95, 50);
    ctx.stroke();

    // 3. Fuel Pump Circle
    ctx.beginPath();
    ctx.arc(115, 50, 16, 0, Math.PI * 2);
    ctx.fillStyle = this.physics.fuelPumpActive ? '#064e3b' : '#334155';
    ctx.fill();
    ctx.strokeStyle = this.physics.fuelPumpActive ? '#10b981' : '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#fff';
    ctx.font = '9px JetBrains Mono';
    ctx.fillText('PUMP', 104, 53);

    // 4. Line to Fuel Rail
    ctx.beginPath();
    ctx.moveTo(131, 50);
    ctx.lineTo(170, 50);
    ctx.stroke();

    // 5. Fuel Rail (Horizontal manifold)
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.strokeRect(170, 32, 115, 12);

    ctx.fillStyle = '#38bdf8';
    ctx.font = '8px JetBrains Mono';
    ctx.fillText(`RAIL ${this.physics.fuelRailPressure.toFixed(1)} bar`, 190, 41);

    // 6. 4 Injectors (Downward arrows)
    for (let i = 0; i < 4; i++) {
      const ix = 186 + i * 26;
      ctx.beginPath();
      ctx.moveTo(ix, 44);
      ctx.lineTo(ix, 68);
      ctx.strokeStyle = '#00e5ff';
      ctx.stroke();

      // Arrowhead
      ctx.beginPath();
      ctx.moveTo(ix - 3, 62);
      ctx.lineTo(ix, 68);
      ctx.lineTo(ix + 3, 62);
      ctx.stroke();
    }

    // Animated particle pulse along line
    if (this.physics.fuelPumpActive && this.physics.fuelFlowRate > 0) {
      const pulseX = 60 + ((Date.now() * 0.05) % 110);
      ctx.beginPath();
      ctx.arc(pulseX, 50, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#00ffff';
      ctx.fill();
    }
  }
}
