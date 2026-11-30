/**
 * Section 7.3 Weighted Vehicle Health Index Engine
 * H_overall = sum(w_i * H_i) using weights from shared/vehicle-spec.scorpio-n.json
 */

export function computeHealthIndex(t, vehicleSpec, activeDTCs = []) {
  const w = vehicleSpec?.healthWeights || {
    engine: 0.30,
    cooling: 0.15,
    fuel: 0.15,
    electrical: 0.15,
    driveline: 0.15,
    brakes: 0.10
  };
  const activeFaults = t?.activeFaults || [];
  const variant = vehicleSpec?.variants?.[t?.engineVariant || vehicleSpec?.defaultVariant];
  const isDiesel = (variant?.fuelType || 'diesel') === 'diesel';
  const railMinBar = isDiesel ? 180.0 : 28.0;

  let hEngine = 100;
  if ((t.exhaustTemp ?? 28) > 500) hEngine -= ((t.exhaustTemp - 500) * 0.05);
  if ((t.oilPressureBar ?? 0) < 1.8 && t.engineRunning) hEngine -= 20;
  if (activeFaults.some((f) => f.startsWith('misfire_') || f.includes('sensor_fault'))) hEngine -= 18;
  if ((t.dpfSootPct ?? 0) > 80) hEngine -= 10;
  hEngine = Math.max(10, Math.min(100, hEngine));

  let hCooling = 100;
  if ((t.coolantTemp ?? 28) > 95) hCooling -= (t.coolantTemp - 95) * 1.8;
  if (activeFaults.includes('fan_relay_open') || activeFaults.includes('blown_fuse_fan')) hCooling -= 20;
  if (activeFaults.includes('thermostat_stuck_open')) hCooling -= 10;
  hCooling = Math.max(10, Math.min(100, hCooling));

  let hFuel = 100;
  if ((t.railPressureBar ?? 0) < railMinBar && t.engineRunning) hFuel -= 35;
  if (activeFaults.includes('clogged_filter') || activeFaults.includes('injector_leak') || activeFaults.includes('rail_leak')) hFuel -= 20;
  if (!t.liftPumpActive && t.engineRunning) hFuel -= 25;
  hFuel = Math.max(10, Math.min(100, hFuel));

  let hElec = 100;
  if ((t.batteryVoltage ?? 12.6) < 11.8 && !t.starterActive) hElec -= 25;
  if ((t.batteryVoltage ?? 12.6) > 15.1) hElec -= 25;
  if (activeFaults.includes('alternator_fail') || activeFaults.includes('weak_battery')) hElec -= 30;
  if (activeFaults.some((f) => f.startsWith('blown_fuse_'))) hElec -= 20;
  hElec = Math.max(10, Math.min(100, hElec));

  let hDriveline = 100;
  if ((t.transTemp ?? 35) > 115) hDriveline -= (t.transTemp - 115) * 1.5;
  if (activeFaults.includes('transfer_case_fault') || activeFaults.includes('gear_ratio_err_1') || activeFaults.includes('tcu_fault')) {
    hDriveline -= 25;
  }
  hDriveline = Math.max(15, Math.min(100, hDriveline));

  let hBrakes = 100;
  const maxBrakeTemp = Math.max(t.brakeTempFront ?? 28, t.brakeTempRear ?? 28);
  if (maxBrakeTemp > 300) hBrakes -= (maxBrakeTemp - 300) * 0.08;
  hBrakes = Math.max(15, Math.min(100, hBrakes));

  const overall = Math.round(
    hEngine * w.engine +
    hCooling * w.cooling +
    hFuel * w.fuel +
    hElec * w.electrical +
    hDriveline * w.driveline +
    hBrakes * w.brakes
  );

  const hasCritical = activeDTCs.some((d) => d.severity === 'CRITICAL');
  const status = hasCritical || overall <= 60 ? 'CRITICAL' : overall <= 82 ? 'ADVISORY' : 'NORMAL';

  return {
    overall,
    engine: Math.round(hEngine),
    powertrain: Math.round(hEngine),
    cooling: Math.round(hCooling),
    fuel: Math.round(hFuel),
    fuelSystem: Math.round(hFuel),
    electrical: Math.round(hElec),
    driveline: Math.round(hDriveline),
    brakes: Math.round(hBrakes),
    oilLife: Math.max(5, Math.round(100 - ((t.odometerKm ?? 0) / 150))),
    status
  };
}
