/**
 * Pure data-driven visual state evaluator for Phase 3.7 3D & 2D Flow Engines.
 * Lives in shared/ so Simulator and Digital Twin consume one single source of truth.
 */

export const FLOW_PALETTES = {
  standard: {
    fuel_lp: '#38bdf8',
    fuel_hp: '#f59e0b',
    fuel_return: '#64748b',
    air_ambient: '#94a3b8',
    air_boost: '#f97316',
    air_cooled_boost: '#06b6d4',
    exhaust_hot: '#ef4444',
    exhaust_clean: '#a8a29e',
    coolant_cold: '#0ea5e9',
    coolant_hot: '#dc2626',
    oil: '#eab308',
    torque_primary: '#a855f7',
    torque_front: '#22d3ee',
    torque_rear: '#c084fc',
    dc_12v: '#22c55e',
    dc_charge: '#38bdf8',
    dc_high_current: '#f59e0b',
    fault: '#ef4444',
    regen: '#fb923c',
    inactive: '#334155'
  },
  colorBlindSafe: {
    fuel_lp: '#56b4e9',
    fuel_hp: '#e69f00',
    fuel_return: '#7f7f7f',
    air_ambient: '#999999',
    air_boost: '#d55e00',
    air_cooled_boost: '#0072b2',
    exhaust_hot: '#cc79a7',
    exhaust_clean: '#b0b0b0',
    coolant_cold: '#0072b2',
    coolant_hot: '#d55e00',
    oil: '#f0e442',
    torque_primary: '#cc79a7',
    torque_front: '#56b4e9',
    torque_rear: '#009e73',
    dc_12v: '#009e73',
    dc_charge: '#56b4e9',
    dc_high_current: '#e69f00',
    fault: '#d55e00',
    regen: '#e69f00',
    inactive: '#475569'
  }
};

export function computeEdgeVisualState(edge, telemetry = {}, colorBlindSafe = false) {
  const palette = colorBlindSafe ? FLOW_PALETTES.colorBlindSafe : FLOW_PALETTES.standard;
  const f = telemetry || {};
  const rpm = f.rpm ?? 0;
  const running = Boolean(f.engineRunning ?? (rpm > 350));
  const relays = f.relayState || {};
  const fuses = f.fuseState || {};

  let active = false;
  let speed = 0;
  let thickness = 1.0;
  let color = palette[edge.medium] || '#38bdf8';
  let faultState = 'OK';
  let label = '';

  switch (edge.id) {
    case 'fuel_lp_supply':
    case 'fuel_filter_line': {
      const fuseOk = (fuses.fuel_pump_20a || 'OK') === 'OK';
      const pumpOn = Boolean(f.liftPumpActive) && fuseOk && (relays.fuel_pump !== 'COIL_OPEN');
      if (!fuseOk) {
        faultState = 'BLOWN_FUSE';
        color = palette.fault;
      } else if (pumpOn) {
        active = true;
        const restr = f.filterRestriction ?? 0;
        speed = (0.6 + (f.fuelFlowLph ?? 0) * 0.08) * Math.max(0.25, 1 - restr * 0.75);
        thickness = restr > 0.5 ? 0.65 : 1.0;
      }
      break;
    }
    case 'fuel_hp_supply': {
      const railBar = f.railPressureBar ?? 0;
      active = running || railBar > 60;
      speed = Math.min(3.5, 0.5 + railBar / 650);
      thickness = Math.min(1.8, 0.8 + railBar / 1800);
      if (fuses.fuel_pump_20a === 'BLOWN') {
        active = false;
        faultState = 'STARVED';
        color = palette.fault;
      }
      break;
    }
    case 'fuel_return_line': {
      active = running;
      speed = running ? 0.55 + (rpm / 4500) * 0.6 : 0;
      thickness = 0.75;
      break;
    }
    case 'air_intake': {
      active = running;
      speed = running ? 0.5 + (rpm / 4500) * 1.8 : 0;
      break;
    }
    case 'air_boost_ic':
    case 'air_ic_manifold': {
      const boost = Math.max(0, f.boostBar ?? 0);
      active = running;
      speed = running ? 0.6 + boost * 1.6 : 0;
      thickness = 0.9 + Math.min(0.9, boost * 0.55);
      if (boost > 0.35 && edge.id === 'air_boost_ic') color = palette.air_boost;
      break;
    }
    case 'exhaust_dpf':
    case 'exhaust_tail': {
      const regen = (f.dpfRegenState ?? 0) > 0;
      const soot = f.dpfSootPct ?? 12;
      active = running;
      speed = running ? (0.7 + (rpm / 4500) * 2.0) * (soot > 75 ? 0.55 : 1.0) : 0;
      if (regen) {
        color = palette.regen;
        faultState = 'REGEN';
        thickness = 1.45;
      } else if (soot > 70 && edge.id === 'exhaust_tail') {
        color = '#6b7280';
        faultState = 'SOOT_HIGH';
      }
      break;
    }
    case 'coolant_cold':
    case 'coolant_hot': {
      const temp = f.coolantTemp ?? 28;
      const tOpen = f.thermostatOpen ?? 0;
      active = running || temp > 75;
      speed = running ? 0.4 + tOpen * 1.4 : (temp > 80 ? 0.3 : 0);
      if (temp > 106) {
        color = palette.fault;
        faultState = 'OVERHEAT';
      }
      break;
    }
    case 'oil_feed': {
      const oilP = f.oilPressureBar ?? 0;
      const lowOil = running && oilP < 1.1;
      active = rpm > 180 && oilP > 0.2;
      speed = active ? Math.min(2.6, 0.4 + oilP * 0.45) : 0;
      thickness = lowOil ? 0.45 : Math.min(1.4, 0.7 + oilP * 0.14);
      if (lowOil) {
        color = palette.fault;
        faultState = 'LOW_PRESSURE';
      }
      break;
    }
    case 'torque_engine_gb':
    case 'torque_gb_tc': {
      const tq = Math.abs(f.torqueNm ?? 0);
      const gear = f.gear ?? 0;
      active = running && gear !== 0 && tq > 8;
      speed = active ? 0.6 + (tq / 400) * 2.2 : 0;
      thickness = 0.8 + (tq / 400) * 1.0;
      break;
    }
    case 'torque_rear_shaft': {
      const rTq = Math.abs(f.rearTorqueNm ?? 0);
      const gear = f.gear ?? 0;
      active = running && gear !== 0 && rTq > 5;
      speed = active ? 0.6 + (rTq / 400) * 2.0 : 0;
      thickness = 0.75 + (rTq / 400) * 1.0;
      break;
    }
    case 'torque_front_shaft': {
      const fSplit = f.frontTorqueSplit ?? 0;
      const fTq = Math.abs(f.frontTorqueNm ?? 0);
      const gear = f.gear ?? 0;
      active = running && gear !== 0 && fSplit > 0 && fTq > 5;
      speed = active ? 0.6 + (fTq / 250) * 1.8 : 0;
      thickness = active ? 0.75 + (fTq / 250) * 0.9 : 0.4;
      break;
    }
    case 'e_batt_pdc': {
      const mainFuseOk = (fuses.main_80a || 'OK') === 'OK';
      if (!mainFuseOk) {
        faultState = 'BLOWN_FUSE';
        color = palette.fault;
      } else {
        active = (f.loadCurrent ?? 0) > 0.2 || Boolean(f.starterActive) || running;
        speed = 0.7 + Math.min(2.2, (f.loadCurrent ?? 0) / 35);
      }
      break;
    }
    case 'e_alt_batt': {
      const altA = f.alternatorCurrent ?? 0;
      active = running && altA > 1.0;
      speed = active ? 0.6 + Math.min(2.5, altA / 40) : 0;
      if (running && altA <= 0.5) {
        faultState = 'NO_CHARGE';
        color = palette.fault;
      }
      break;
    }
    case 'e_pdc_starter': {
      const stRelay = relays.starter || 'OFF';
      const fuseOk = (fuses.main_80a || 'OK') === 'OK';
      active = fuseOk && (Boolean(f.starterActive) || stRelay === 'ON' || stRelay === 'STUCK_ON');
      speed = active ? 2.6 : 0;
      thickness = 1.6;
      if (!fuseOk || stRelay === 'STUCK_ON' || stRelay === 'CHATTER') {
        faultState = !fuseOk ? 'BLOWN_FUSE' : stRelay;
        color = palette.fault;
      }
      break;
    }
    case 'e_pdc_ecu': {
      const ecuFuseOk = (fuses.ecu_15a || 'OK') === 'OK';
      const ecuRelay = relays.main_ecu || 'OFF';
      active = ecuFuseOk && (ecuRelay === 'ON' || ecuRelay === 'STUCK_ON' || running);
      speed = active ? 1.1 : 0;
      if (!ecuFuseOk || ecuRelay === 'COIL_OPEN') {
        active = false;
        faultState = !ecuFuseOk ? 'BLOWN_FUSE' : ecuRelay;
        color = palette.fault;
      }
      break;
    }
    case 'e_pdc_pump': {
      const pFuseOk = (fuses.fuel_pump_20a || 'OK') === 'OK';
      const pRelay = relays.fuel_pump || 'OFF';
      active = pFuseOk && (pRelay === 'ON' || pRelay === 'STUCK_ON' || Boolean(f.liftPumpActive));
      speed = active ? 1.3 : 0;
      if (!pFuseOk || pRelay === 'COIL_OPEN' || pRelay === 'CHATTER') {
        if (!pFuseOk || pRelay === 'COIL_OPEN') active = false;
        faultState = !pFuseOk ? 'BLOWN_FUSE' : pRelay;
        color = palette.fault;
      }
      break;
    }
    case 'e_pdc_glow': {
      const gFuseOk = (fuses.glow_plug_60a || 'OK') === 'OK';
      const gRelay = relays.glow_plug || 'OFF';
      active = gFuseOk && (Boolean(f.glowPlugActive) || gRelay === 'ON' || gRelay === 'STUCK_ON');
      speed = active ? 2.1 : 0;
      thickness = 1.4;
      if (!gFuseOk || gRelay === 'STUCK_ON') {
        faultState = !gFuseOk ? 'BLOWN_FUSE' : gRelay;
        color = palette.fault;
      }
      break;
    }
    case 'e_pdc_fan': {
      const fFuseOk = (fuses.cooling_fan_40a || 'OK') === 'OK';
      const fanState = f.fanState ?? 0;
      const rLow = relays.cooling_fan_low || 'OFF';
      const rHigh = relays.cooling_fan_high || 'OFF';
      active = fFuseOk && (fanState > 0 || rLow === 'ON' || rHigh === 'ON' || rHigh === 'STUCK_ON');
      speed = active ? (fanState >= 2 || rHigh === 'ON' ? 2.2 : 1.2) : 0;
      if (!fFuseOk || rHigh === 'STUCK_ON') {
        if (!fFuseOk) active = false;
        faultState = !fFuseOk ? 'BLOWN_FUSE' : rHigh;
        color = palette.fault;
      }
      break;
    }
    case 'e_pdc_ac': {
      const acFuseOk = (fuses.ac_clutch_15a || 'OK') === 'OK';
      const acRelay = relays.ac_clutch || 'OFF';
      active = acFuseOk && acRelay === 'ON';
      speed = active ? 1.1 : 0;
      if (!acFuseOk) {
        faultState = 'BLOWN_FUSE';
        color = palette.fault;
      }
      break;
    }
    case 'e_pdc_lights': {
      const lFuseOk = (fuses.headlamp_20a || 'OK') === 'OK';
      const lRelay = relays.headlamp || 'OFF';
      const lights = f.lightsState || {};
      active = lFuseOk && (Boolean(lights.headlamp) || Boolean(lights.highBeam) || lRelay === 'ON');
      speed = active ? 1.2 : 0;
      if (!lFuseOk) {
        active = false;
        faultState = 'BLOWN_FUSE';
        color = palette.fault;
      }
      break;
    }
    default:
      break;
  }

  if (!active && faultState === 'OK') {
    color = palette.inactive;
  }

  return { active, speed, thickness, color, faultState, label };
}
