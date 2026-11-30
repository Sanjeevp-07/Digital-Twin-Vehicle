import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { RelaysFusesSim, RELAY_STATES, FUSE_STATES } from '../src/sim/relays-fuses.js';
import { ElectricalSim, START_STAGES } from '../src/sim/electrical.js';
import { ThermalSim } from '../src/sim/thermal.js';
import { LubricationSim } from '../src/sim/lubrication.js';

const spec = JSON.parse(fs.readFileSync(path.resolve('shared/vehicle-spec.scorpio-n.json'), 'utf8'));
const electricalMap = JSON.parse(fs.readFileSync(path.resolve('shared/electrical-map.json'), 'utf8'));
const dieselCfg = spec.variants.diesel_at_4x4;

test('Phase 3.4: Relay state machine transitions (OFF -> PULLING_IN -> ON -> DROPPING_OUT -> OFF) and fault states', () => {
  const rf = new RelaysFusesSim(spec, electricalMap);
  assert.equal(rf.relays.headlamp.state, RELAY_STATES.OFF);

  // Command ON -> PULLING_IN -> ON
  rf.step(0.005, { commands: { headlamp: true }, busVoltageV: 12.6 });
  assert.equal(rf.relays.headlamp.state, RELAY_STATES.PULLING_IN);

  rf.step(0.020, { commands: { headlamp: true }, busVoltageV: 12.6 });
  assert.equal(rf.relays.headlamp.state, RELAY_STATES.ON);
  assert.equal(rf.relays.headlamp.loadPowered, true);

  // Command OFF -> DROPPING_OUT -> OFF
  rf.step(0.005, { commands: { headlamp: false }, busVoltageV: 12.6 });
  assert.equal(rf.relays.headlamp.state, RELAY_STATES.DROPPING_OUT);

  rf.step(0.020, { commands: { headlamp: false }, busVoltageV: 12.6 });
  assert.equal(rf.relays.headlamp.state, RELAY_STATES.OFF);
  assert.equal(rf.relays.headlamp.loadPowered, false);

  // Fault: STUCK_ON
  rf.step(0.02, { commands: { starter: false }, busVoltageV: 12.6, activeFaults: ['starter_relay_stuck'] });
  assert.equal(rf.relays.starter.state, RELAY_STATES.STUCK_ON);
  assert.equal(rf.relays.starter.loadPowered, true);

  // Fault: STUCK_OFF
  rf.step(0.02, { commands: { fuel_pump: true }, busVoltageV: 12.6, activeFaults: ['fuel_pump_relay_fail'] });
  assert.equal(rf.relays.fuel_pump.state, RELAY_STATES.STUCK_OFF);
  assert.equal(rf.relays.fuel_pump.loadPowered, false);

  // Fault: COIL_OPEN
  rf.step(0.02, { commands: { starter: true }, busVoltageV: 12.6, activeFaults: ['starter_relay_open'] });
  assert.equal(rf.relays.starter.state, RELAY_STATES.COIL_OPEN);
  assert.equal(rf.relays.starter.loadPowered, false);

  // Fault: HIGH_RESISTANCE
  rf.step(0.02, { commands: { headlamp: true }, busVoltageV: 12.6, activeFaults: ['high_contact_resistance'] });
  assert.equal(rf.relays.headlamp.state, RELAY_STATES.HIGH_RESISTANCE);
  assert.ok(rf.relays.headlamp.contactDropV > 2.0);

  // Fault: CHATTER on low bus voltage
  rf.step(0.02, { commands: { starter: true }, busVoltageV: 8.4 });
  assert.equal(rf.relays.starter.state, RELAY_STATES.CHATTER);
  assert.equal(rf.relays.starter.loadPowered, false);

  // Fault: BLOWN fuse cuts downstream load even when relay is ON
  rf.step(0.02, { commands: { cooling_fan_low: true }, busVoltageV: 12.6, activeFaults: ['blown_fuse_fan'] });
  rf.step(0.02, { commands: { cooling_fan_low: true }, busVoltageV: 12.6, activeFaults: ['blown_fuse_fan'] });
  assert.equal(rf.fuses.cooling_fan_40a.state, FUSE_STATES.BLOWN);
  assert.equal(rf.relays.cooling_fan_low.loadPowered, false);
});

test('Phase 3.4: 6-step start sequence with glow plug preheat, cranking sag, and alternator 14.2V takeover', () => {
  const elec = new ElectricalSim(spec, electricalMap);
  const seenStages = new Set();

  elec.requestStart();
  let running = false;
  let rpm = 0;
  let minVoltageDuringCrank = 99;

  for (let i = 0; i < 160; i++) {
    const out = elec.step(0.02, {
      variantCfg: dieselCfg,
      running,
      rpm,
      coolantTemp: 20.0,
      ambientTemp: 20.0,
      gear: 0
    });
    seenStages.add(out.startStage);

    if (out.starterActive && !running) {
      rpm = Math.min(260, rpm + 12);
      minVoltageDuringCrank = Math.min(minVoltageDuringCrank, out.batteryVoltage);
    }
    if (out.starterActive) {
      minVoltageDuringCrank = Math.min(minVoltageDuringCrank, out.batteryVoltage);
    }
    if (out.firstCombustionReady && !running) {
      running = true;
      rpm = 750;
    }
  }

  assert.ok(seenStages.has(START_STAGES.INTERLOCK_CHECK));
  assert.ok(seenStages.has(START_STAGES.MAIN_RELAY_CLOSE));
  assert.ok(seenStages.has(START_STAGES.GLOW_PREHEAT));
  assert.ok(seenStages.has(START_STAGES.CRANKING));
  assert.ok(seenStages.has(START_STAGES.ECU_SYNC_IGNITION));
  assert.ok(seenStages.has(START_STAGES.RUNNING_ALT_TAKEOVER));

  assert.ok(minVoltageDuringCrank < 11.3, `Expected cranking voltage sag, got ${minVoltageDuringCrank}V`);
  assert.ok(elec.batteryVoltage > 13.8 && elec.alternatorCurrent > 0, `Expected alternator charging ~14.2V, got ${elec.batteryVoltage}V`);

  // Alternator failure drains voltage
  const vBeforeFail = elec.batteryVoltage;
  for (let i = 0; i < 60; i++) {
    elec.step(0.05, {
      variantCfg: dieselCfg,
      running: true,
      rpm: 1800,
      coolantTemp: 85.0,
      headlampsRequested: true,
      blowerRequested: true,
      activeFaults: ['alternator_fail']
    });
  }
  assert.equal(elec.alternatorCurrent, 0);
  assert.ok(elec.batteryVoltage < vBeforeFail - 1.0, 'Alternator fail should drop bus voltage');
});

test('Phase 3.5: Hot-ambient hill climb overheats (>105C) when cooling fan relay fails vs controlled when healthy', () => {
  const thermalHealthy = new ThermalSim(spec);
  const thermalFailed = new ThermalSim(spec);
  const elecFailed = new ElectricalSim(spec, electricalMap);

  thermalHealthy.coolantTemp = 88.0;
  thermalFailed.coolantTemp = 88.0;
  elecFailed.ignitionSwitchOn = true;

  for (let i = 0; i < 240; i++) {
    const dt = 0.5;
    thermalHealthy.step(dt, {
      variantCfg: dieselCfg,
      running: true,
      rpm: 3200,
      load: 0.95,
      speedMs: 11.0,
      ambientTemp: 45.0,
      coolingFanEnabled: true,
      fanLowPowered: true,
      fanHighPowered: true,
      gradePct: 15
    });

    const elOut = elecFailed.step(dt, {
      variantCfg: dieselCfg,
      running: true,
      rpm: 3200,
      coolantTemp: thermalFailed.coolantTemp,
      ambientTemp: 45.0,
      fanState: thermalFailed.fanCommandState,
      activeFaults: ['fan_relay_open']
    });

    thermalFailed.step(dt, {
      variantCfg: dieselCfg,
      running: true,
      rpm: 3200,
      load: 0.95,
      speedMs: 11.0,
      ambientTemp: 45.0,
      coolingFanEnabled: true,
      fanLowPowered: elOut.fanLowPowered,
      fanHighPowered: elOut.fanHighPowered,
      gradePct: 15,
      activeFaults: ['fan_relay_open']
    });
  }

  assert.ok(thermalHealthy.coolantTemp < 105.0, `Healthy fan should hold coolant <105C, got ${thermalHealthy.coolantTemp}`);
  assert.ok(thermalFailed.coolantTemp > 105.0, `Failed fan relay should overheat >105C, got ${thermalFailed.coolantTemp}`);
  assert.equal(thermalFailed.fanActualState, 'off');
  assert.equal(thermalHealthy.thermostatOpen, 1.0);
});

test('Phase 3.5: Oil pressure responds to RPM, temperature, and degraded viscosity fault', () => {
  const oil = new LubricationSim(spec);
  oil.oilTemp = 45.0;
  const coldIdle = oil.step(0.2, { variantCfg: dieselCfg, running: true, rpm: 1500, load: 0.4, coolantTemp: 45 });

  oil.oilTemp = 115.0;
  const hotIdle = oil.step(0.2, { variantCfg: dieselCfg, running: true, rpm: 1500, load: 0.4, coolantTemp: 95 });
  assert.ok(coldIdle.oilPressureBar > hotIdle.oilPressureBar, 'Cold oil should have higher pressure than hot oil');

  // Degraded viscosity / oil pump wear triggers low pressure (<1.1 bar)
  for (let i = 0; i < 20; i++) {
    oil.step(0.1, { variantCfg: dieselCfg, running: true, rpm: 1400, load: 0.4, coolantTemp: 95, activeFaults: ['oil_pump_wear'] });
  }
  assert.ok(oil.oilPressureBar < 1.1, `Oil pump wear should drop pressure < 1.1 bar, got ${oil.oilPressureBar}`);
});
