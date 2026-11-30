/**
 * Physics-Informed Remaining Useful Life (RUL) Engine with Confidence Intervals (Section 12)
 */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function computeRulMetrics(t = {}, health = {}, cycleCounters = {}) {
  const odoKm = Math.max(0, t.odometerKm ?? 0);
  const starterCycles = cycleCounters.starterCycles ?? 124;
  const relayCycles = cycleCounters.relayCycles ?? 312;
  const coolantHours = cycleCounters.coolantPumpHours ?? Number((48.2 + (t.tSim ?? 0) / 3600).toFixed(1));

  // Oil life (10,000 km service interval accelerated by oil temp & degraded oil fault)
  const oilStress = ((t.oilTemp ?? 90) > 120 ? 1.6 : 1.0) * (t.activeFaults?.includes('oil_viscosity_degraded') ? 2.2 : 1.0);
  const oilKm = Math.round(clamp(10000 - odoKm * 12 * oilStress, 200, 10000));

  // Fuel & Air Filters (20,000 km interval degraded by restriction)
  const filterDeg = clamp(1 - (t.filterRestriction ?? 0) * 0.85, 0.1, 1.0);
  const filterKm = Math.round(clamp(20000 * filterDeg - odoKm * 6, 300, 20000));

  // DPF Soot Capacity Remaining (% before active/service cleaning threshold at 90%)
  const dpfHeadroom = clamp(90 - (t.dpfSootPct ?? 12), 0, 90);
  const dpfKm = Math.round(dpfHeadroom * 18);

  // 12V Battery State of Health (SoH %)
  const battPenalty = (t.activeFaults?.includes('weak_battery') ? 28 : 0) + ((t.batteryVoltage ?? 12.6) < 11.4 ? 12 : 0);
  const batterySohPct = Math.round(clamp(94 - battPenalty - odoKm * 0.01, 25, 100));

  // Brake Pads Thickness (12.0 mm new -> 2.0 mm replace)
  const maxBrakeT = Math.max(t.brakeTempFront ?? 28, t.brakeTempRear ?? 28);
  const padMm = Number(clamp(12.0 - odoKm * 0.015 - Math.max(0, maxBrakeT - 300) * 0.004, 2.0, 12.0).toFixed(1));

  // Clutch / Torque Converter & Coolant Pump
  const clutchSohPct = Math.round(clamp(98 - (t.clutchSlip ?? 0) * 18 - odoKm * 0.008, 30, 100));
  const starterCyclesLeft = Math.max(0, 45000 - starterCycles);
  const relayCyclesLeft = Math.max(0, 100000 - relayCycles);

  const band = (val, pctSpread = 0.08, loFloor = 0, hiCap = Infinity, decimals = 0) => {
    const delta = Math.abs(val) * pctSpread;
    const fmt = (x) => (decimals > 0 ? Number(clamp(x, loFloor, hiCap).toFixed(decimals)) : Math.round(clamp(x, loFloor, hiCap)));
    return {
      value: fmt(val),
      confidenceLow: fmt(val - delta),
      confidenceHigh: fmt(val + delta)
    };
  };

  return {
    engineOil: { label: 'Engine Oil Life', unit: 'km', ...band(oilKm, 0.09, 0, 10000), status: oilKm < 1500 ? 'CRITICAL' : oilKm < 3500 ? 'ADVISORY' : 'NOMINAL' },
    fuelFilter: { label: 'Fuel & Air Filters', unit: 'km', ...band(filterKm, 0.12, 0, 20000), status: filterKm < 2500 ? 'CRITICAL' : filterKm < 6000 ? 'ADVISORY' : 'NOMINAL' },
    dpfCapacity: { label: 'DPF Ash/Soot Headroom', unit: 'km', ...band(dpfKm, 0.14, 0, 2000), status: dpfKm < 250 ? 'CRITICAL' : dpfKm < 600 ? 'ADVISORY' : 'NOMINAL' },
    batterySoh: { label: '12V AGM Battery SoH', unit: '%', ...band(batterySohPct, 0.05, 0, 100), status: batterySohPct < 60 ? 'CRITICAL' : batterySohPct < 78 ? 'ADVISORY' : 'NOMINAL' },
    brakePads: { label: 'Brake Pad Thickness', unit: 'mm', ...band(padMm, 0.07, 1.5, 12.0, 1), status: padMm <= 3.5 ? 'CRITICAL' : padMm <= 5.5 ? 'ADVISORY' : 'NOMINAL' },
    clutchOrConverter: { label: 'Clutch / Converter Wear', unit: '%', ...band(clutchSohPct, 0.06, 0, 100), status: clutchSohPct < 65 ? 'ADVISORY' : 'NOMINAL' },
    starterRelayCycles: { label: 'Starter & Relay Margin', unit: 'cycles', value: starterCyclesLeft, confidenceLow: Math.round(starterCyclesLeft * 0.92), confidenceHigh: Math.round(starterCyclesLeft * 1.05), relayMargin: relayCyclesLeft, status: 'NOMINAL' },
    coolantPumpHours: { label: 'Coolant Pump Service Margin', unit: 'hrs', ...band(Math.max(50, 5000 - coolantHours), 0.06, 0, 5000), status: (health?.cooling ?? 100) < 70 ? 'ADVISORY' : 'NOMINAL' }
  };
}
