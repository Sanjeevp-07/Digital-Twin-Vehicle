import { clamp } from './math-utils.js';

/**
 * Phase 3.3 Longitudinal Vehicle Dynamics & 4-Wheel Load Transfer (Section 5.2)
 * m_eff * dv/dt = F_t - (0.5 * rho * Cd * A * v^2 + Crr * m * g + m * g * sin(grade) + F_brake)
 */
export class VehicleDynamicsSim {
  constructor(spec) {
    this.spec = spec;
    this.speedMs = 0;
    this.speedKmh = 0;
    this.accelLong = 0;
    this.accelLat = 0;
    this.yawRate = 0;
    this.wheelRotSpeed = 0;
    this.wheelAngle = 0;
    this.distanceM = 0;
    this.wheelLoadsN = [5200, 5200, 5200, 5200];
  }

  computeWheelLoads(massKg, accelLongMs2) {
    const g = 9.81;
    const wb = this.spec.dimensions.wheelbaseMm.value / 1000.0;
    const hCg = 0.68; // SUV center of gravity height
    const staticFront = massKg * g * 0.52;
    const staticRear = massKg * g * 0.48;
    const transfer = (massKg * accelLongMs2 * hCg) / wb;

    const fFront = clamp(staticFront - transfer, massKg * g * 0.25, massKg * g * 0.75);
    const fRear = clamp(staticRear + transfer, massKg * g * 0.25, massKg * g * 0.75);
    this.wheelLoadsN = [fFront * 0.5, fFront * 0.5, fRear * 0.5, fRear * 0.5];
    return this.wheelLoadsN;
  }

  step(dt, {
    variantCfg,
    totalTractiveForceN,
    brakePedal,
    hdcBrakeForceN = 0,
    gradePct = 0,
    steeringAngle = 0
  }) {
    const aero = this.spec.aerodynamics;
    const m = variantCfg.kerbMassKg;
    const g = 9.81;
    const gradeRad = Math.atan(gradePct / 100.0);

    const airDrag = 0.5 * aero.airDensityKgM3.value * aero.cd.value * aero.frontalAreaM2.value * this.speedMs * Math.abs(this.speedMs);
    const rollingRes = m * g * aero.rollingResistanceCrr.value * Math.cos(gradeRad) * (this.speedMs > 0.05 ? 1 : 0);
    const gradeForce = m * g * Math.sin(gradeRad);
    const totalBrakeN = (brakePedal * 16500 + hdcBrakeForceN) * (this.speedMs > 0.05 ? 1 : 0);

    const netForce = totalTractiveForceN - airDrag - rollingRes - gradeForce - totalBrakeN;
    const accel = netForce / (m * 1.04); // +4% rotational inertia factor

    this.accelLong = accel;
    this.speedMs = Math.max(0, this.speedMs + accel * dt);
    this.speedKmh = this.speedMs * 3.6;

    const wb = this.spec.dimensions.wheelbaseMm.value / 1000.0;
    this.accelLat = this.speedMs > 0.5 ? (this.speedMs * this.speedMs * Math.tan(steeringAngle)) / wb : 0;
    this.yawRate = this.speedMs > 0.5 ? ((this.speedMs * Math.tan(steeringAngle)) / wb) * (180 / Math.PI) : 0;

    this.wheelRotSpeed = this.speedMs / variantCfg.wheelRadiusM;
    this.wheelAngle += this.wheelRotSpeed * dt;
    this.distanceM += this.speedMs * dt;
    this.computeWheelLoads(m, this.accelLong);

    return this;
  }
}
