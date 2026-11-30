/**
 * Phase 3.4 Relay & Fuse State Machines (Section 7.1)
 * Relay states: OFF, PULLING_IN, ON, DROPPING_OUT, STUCK_ON, STUCK_OFF,
 *               COIL_OPEN, HIGH_RESISTANCE, CHATTER
 * Fuse states:  OK, BLOWN
 */
export const RELAY_STATES = {
  OFF: 'OFF',
  PULLING_IN: 'PULLING_IN',
  ON: 'ON',
  DROPPING_OUT: 'DROPPING_OUT',
  STUCK_ON: 'STUCK_ON',
  STUCK_OFF: 'STUCK_OFF',
  COIL_OPEN: 'COIL_OPEN',
  HIGH_RESISTANCE: 'HIGH_RESISTANCE',
  CHATTER: 'CHATTER'
};

export const FUSE_STATES = {
  OK: 'OK',
  BLOWN: 'BLOWN'
};

export class RelaysFusesSim {
  constructor(spec, electricalMap) {
    this.spec = spec;
    this.map = electricalMap;
    this.fuses = {};
    this.relays = {};
    this.clickEvents = [];

    for (const f of electricalMap.fuses) {
      this.fuses[f.id] = {
        ...f,
        state: FUSE_STATES.OK
      };
    }

    for (const r of electricalMap.relays) {
      this.relays[r.id] = {
        ...r,
        state: RELAY_STATES.OFF,
        transitionTimer: 0,
        coilCurrentA: 0,
        contactDropV: 0,
        loadPowered: false,
        feedbackOk: true,
        chatterPhase: 0
      };
    }
  }

  _applyFaultOverrides(activeFaults = []) {
    // Reset fuse faults unless explicitly injected
    for (const fid of Object.keys(this.fuses)) {
      this.fuses[fid].state = FUSE_STATES.OK;
    }
    if (activeFaults.includes('blown_fuse_fuel')) this.fuses.fuel_pump_20a.state = FUSE_STATES.BLOWN;
    if (activeFaults.includes('blown_fuse_fan')) this.fuses.cooling_fan_40a.state = FUSE_STATES.BLOWN;
    if (activeFaults.includes('blown_fuse_headlamp')) this.fuses.headlamp_20a.state = FUSE_STATES.BLOWN;
    if (activeFaults.includes('blown_fuse_main')) this.fuses.main_80a.state = FUSE_STATES.BLOWN;
  }

  _getRelayFaultOverride(relayId, activeFaults) {
    if (relayId === 'starter' && activeFaults.includes('starter_relay_stuck')) return RELAY_STATES.STUCK_ON;
    if (relayId === 'starter' && activeFaults.includes('starter_relay_open')) return RELAY_STATES.COIL_OPEN;
    if (relayId === 'fuel_pump' && activeFaults.includes('fuel_pump_relay_fail')) return RELAY_STATES.STUCK_OFF;
    if (relayId === 'main_ecu' && activeFaults.includes('main_relay_fail')) return RELAY_STATES.COIL_OPEN;
    if (relayId === 'glow_plug' && activeFaults.includes('glow_plug_relay_fail')) return RELAY_STATES.COIL_OPEN;
    if ((relayId === 'cooling_fan_low' || relayId === 'cooling_fan_high') && activeFaults.includes('fan_relay_open')) return RELAY_STATES.COIL_OPEN;
    if (relayId === 'ac_clutch' && activeFaults.includes('ac_clutch_stuck')) return RELAY_STATES.STUCK_ON;
    if (relayId === 'headlamp' && activeFaults.includes('high_contact_resistance')) return RELAY_STATES.HIGH_RESISTANCE;
    return null;
  }

  step(dt, { commands = {}, busVoltageV = 12.6, activeFaults = [] }) {
    this._applyFaultOverrides(activeFaults);
    this.clickEvents = [];

    const chatterThresh = this.spec.electrical?.relayChatterThresholdV?.value ?? 9.2;
    const pullInDelay = 0.015; // 15 ms mechanical armature travel
    const mainFuseOk = this.fuses.main_80a?.state === FUSE_STATES.OK;

    const loadPowerMap = {};
    const loadCurrentMap = {};
    const relayStateMap = {};
    const fuseStateMap = {};

    for (const [fid, f] of Object.entries(this.fuses)) {
      fuseStateMap[fid] = f.state;
    }

    for (const [rid, r] of Object.entries(this.relays)) {
      const cmdOn = Boolean(commands[rid]);
      const fuseOk = mainFuseOk && (this.fuses[r.fuseId]?.state === FUSE_STATES.OK);
      const faultOverride = this._getRelayFaultOverride(rid, activeFaults);
      const prevState = r.state;

      if (faultOverride === RELAY_STATES.COIL_OPEN) {
        r.state = RELAY_STATES.COIL_OPEN;
        r.coilCurrentA = 0;
        r.contactDropV = 0;
        r.loadPowered = false;
        r.feedbackOk = !cmdOn;
      } else if (faultOverride === RELAY_STATES.STUCK_ON) {
        r.state = RELAY_STATES.STUCK_ON;
        r.coilCurrentA = cmdOn ? r.coilCurrentA : 0;
        r.contactDropV = 0.05;
        r.loadPowered = fuseOk;
        r.feedbackOk = cmdOn;
      } else if (faultOverride === RELAY_STATES.STUCK_OFF) {
        r.state = RELAY_STATES.STUCK_OFF;
        r.coilCurrentA = cmdOn ? r.coilCurrentA : 0;
        r.contactDropV = 0;
        r.loadPowered = false;
        r.feedbackOk = !cmdOn;
      } else if (cmdOn && busVoltageV < chatterThresh) {
        r.state = RELAY_STATES.CHATTER;
        r.chatterPhase += dt * 18.0;
        const contactSnap = Math.sin(r.chatterPhase * Math.PI * 2) > 0.3;
        r.coilCurrentA = r.coilCurrentA * 0.7;
        r.contactDropV = 1.6;
        r.loadPowered = false;
        r.feedbackOk = false;
        if (contactSnap) this.clickEvents.push({ relay: rid, type: 'chatter' });
      } else if (faultOverride === RELAY_STATES.HIGH_RESISTANCE && cmdOn) {
        r.state = RELAY_STATES.HIGH_RESISTANCE;
        r.coilCurrentA = r.coilCurrentA;
        r.contactDropV = 3.2; // Causes dimming lights / voltage sag
        r.loadPowered = fuseOk;
        r.feedbackOk = true;
      } else {
        // Normal coil-contact transition machine:
        // OFF -> PULLING_IN -> ON -> DROPPING_OUT -> OFF
        if (cmdOn) {
          if (r.state === RELAY_STATES.OFF || r.state === RELAY_STATES.DROPPING_OUT ||
              r.state === RELAY_STATES.CHATTER || r.state === RELAY_STATES.COIL_OPEN ||
              r.state === RELAY_STATES.STUCK_ON || r.state === RELAY_STATES.STUCK_OFF) {
            r.state = RELAY_STATES.PULLING_IN;
            r.transitionTimer = pullInDelay;
          } else if (r.state === RELAY_STATES.PULLING_IN) {
            r.transitionTimer -= dt;
            if (r.transitionTimer <= 0) {
              r.state = RELAY_STATES.ON;
              this.clickEvents.push({ relay: rid, type: 'pull_in' });
            }
          }
        } else {
          if (r.state === RELAY_STATES.ON || r.state === RELAY_STATES.PULLING_IN ||
              r.state === RELAY_STATES.HIGH_RESISTANCE || r.state === RELAY_STATES.CHATTER ||
              r.state === RELAY_STATES.STUCK_ON) {
            r.state = RELAY_STATES.DROPPING_OUT;
            r.transitionTimer = pullInDelay;
          } else if (r.state === RELAY_STATES.DROPPING_OUT) {
            r.transitionTimer -= dt;
            if (r.transitionTimer <= 0) {
              r.state = RELAY_STATES.OFF;
              this.clickEvents.push({ relay: rid, type: 'drop_out' });
            }
          } else {
            r.state = RELAY_STATES.OFF;
          }
        }

        const isClosed = r.state === RELAY_STATES.ON || r.state === RELAY_STATES.DROPPING_OUT;
        r.coilCurrentA = cmdOn ? (this.map.relays.find(x => x.id === rid)?.coilCurrentA ?? 0.18) : 0;
        r.contactDropV = isClosed ? 0.04 : 0;
        r.loadPowered = isClosed && fuseOk;
        r.feedbackOk = true;
      }

      if (prevState !== r.state && (r.state === RELAY_STATES.ON || r.state === RELAY_STATES.OFF)) {
        // Click tracked above
      }

      relayStateMap[rid] = r.state;
      const specRelay = this.map.relays.find(x => x.id === rid);
      const baseLoadA = specRelay ? specRelay.loadCurrentA : 0;
      const voltageRatio = r.loadPowered ? Math.max(0.3, (busVoltageV - r.contactDropV) / 12.6) : 0;
      const actualLoadA = r.loadPowered ? Number((baseLoadA * voltageRatio).toFixed(2)) : 0;

      loadPowerMap[specRelay.loadId] = Boolean(loadPowerMap[specRelay.loadId] || r.loadPowered);
      loadCurrentMap[specRelay.loadId] = (loadCurrentMap[specRelay.loadId] || 0) + actualLoadA + r.coilCurrentA;
    }

    return {
      relayStateMap,
      fuseStateMap,
      loadPowerMap,
      loadCurrentMap,
      clickEvents: this.clickEvents
    };
  }
}
