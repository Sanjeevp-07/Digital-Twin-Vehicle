/**
 * Phase 3.2 - 3.5 Injectable Fault Catalog (Simulator Debug Drawer - Shift+D)
 */
export const INJECTABLE_FAULTS = [
  // Fuel & Air (Phase 3.2)
  { id: 'clogged_filter', label: 'Clogged Fuel Filter', system: 'Fuel' },
  { id: 'weak_pump', label: 'Weak Fuel Pump', system: 'Fuel' },
  { id: 'injector_leak', label: 'Leaking Injector', system: 'Fuel' },
  { id: 'rail_leak', label: 'High-Pressure Rail Leak', system: 'Fuel' },
  { id: 'rail_sensor_drift', label: 'Rail Pressure Sensor Drift', system: 'Fuel' },
  { id: 'air_in_fuel', label: 'Air in Fuel Line', system: 'Fuel' },
  { id: 'air_filter_clogged', label: 'Restricted Air Filter', system: 'Air' },
  { id: 'underboost', label: 'Turbo Underboost', system: 'Air' },
  { id: 'overboost', label: 'Turbo Overboost', system: 'Air' },
  { id: 'egr_stuck_open', label: 'EGR Valve Stuck Open', system: 'Air' },
  { id: 'egr_stuck_closed', label: 'EGR Valve Stuck Closed', system: 'Air' },
  { id: 'dpf_clogged', label: 'DPF Soot Clogged (>90%)', system: 'DPF' },
  { id: 'misfire_cyl1', label: 'Cylinder 1 Misfire', system: 'Engine' },

  // 4x4 & Driveline (Phase 3.3)
  { id: 'split_mu_surface', label: 'Split-Friction Road (mu L=0.15 / R=0.90)', system: '4x4' },
  { id: 'transfer_case_fault', label: '4XPLOR Transfer Case Fault', system: '4x4' },

  // 12V Electrical & Relays (Phase 3.4)
  { id: 'starter_relay_open', label: 'Starter Relay Coil Open (No Crank)', system: 'Electrical' },
  { id: 'starter_relay_stuck', label: 'Starter Relay Stuck On (Overrun)', system: 'Electrical' },
  { id: 'weak_battery', label: 'Weak Battery (Relay Chatter)', system: 'Electrical' },
  { id: 'fuel_pump_relay_fail', label: 'Fuel Pump Relay Stuck Off', system: 'Electrical' },
  { id: 'main_relay_fail', label: 'Main ECU Relay Coil Open', system: 'Electrical' },
  { id: 'glow_plug_relay_fail', label: 'Glow Plug Relay Coil Open', system: 'Electrical' },
  { id: 'fan_relay_open', label: 'Cooling Fan Relay Coil Open', system: 'Electrical' },
  { id: 'ac_clutch_stuck', label: 'A/C Clutch Relay Stuck On', system: 'Electrical' },
  { id: 'alternator_fail', label: 'Alternator Failure (No Charge)', system: 'Electrical' },
  { id: 'blown_fuse_fan', label: 'Blown Cooling Fan Fuse (40A)', system: 'Fuse' },
  { id: 'blown_fuse_fuel', label: 'Blown Fuel Pump Fuse (20A)', system: 'Fuse' },
  { id: 'high_contact_resistance', label: 'High Contact Resistance (Dimming)', system: 'Electrical' },

  // Thermal & Oil (Phase 3.5)
  { id: 'thermostat_stuck_open', label: 'Thermostat Stuck Open', system: 'Thermal' },
  { id: 'oil_viscosity_degraded', label: 'Oil Viscosity Degraded', system: 'Oil' },
  { id: 'oil_pump_wear', label: 'Oil Pump Low Pressure Fault', system: 'Oil' }
];
