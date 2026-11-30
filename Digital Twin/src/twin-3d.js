import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import vehicleSpec from '@shared/vehicle-spec.scorpio-n.json';

/**
 * Synchronized 3D Mahindra Scorpio-N Z8L 4XPLOR Digital Twin Avatar
 */
export class DigitalTwin3D {
  constructor(containerId) {
    this.container = document.getElementById(containerId);
    if (!this.container) return;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x05070c);
    this.scene.fog = new THREE.FogExp2(0x05070c, 0.055);

    this.camera = new THREE.PerspectiveCamera(
      45,
      this.container.clientWidth / this.container.clientHeight,
      0.1,
      50
    );
    this.camera.position.set(4.1, 2.3, 4.4);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.container.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.target.set(0, 0.65, 0);

    this.healthMode = true;
    this.currentEngineConfig = vehicleSpec.defaultVariant || 'diesel_at_4x4';
    this.explodedFactor = 0.0;

    this.initLights();
    this.initGrid();
    this.buildTwinVehicle();

    window.addEventListener('resize', () => this.onResize());
    this.animate();
  }

  initLights() {
    const hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x090d16, 0.85);
    this.scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xe0f2fe, 1.9);
    dirLight.position.set(5, 8, 5);
    this.scene.add(dirLight);

    const rimCrimson = new THREE.DirectionalLight(0xe31837, 0.65);
    rimCrimson.position.set(-5, 3, -5);
    this.scene.add(rimCrimson);

    const rimCyan = new THREE.DirectionalLight(0x38bdf8, 1.1);
    rimCyan.position.set(4, 3, -4);
    this.scene.add(rimCyan);
  }

  initGrid() {
    const grid = new THREE.GridHelper(18, 36, 0x38bdf8, 0x1e293b);
    grid.position.y = -0.05;
    this.scene.add(grid);
  }

  buildTwinVehicle() {
    this.twinGroup = new THREE.Group();
    this.scene.add(this.twinGroup);

    this.matGlass = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      transmission: 0.88,
      opacity: 0.85,
      transparent: true,
      roughness: 0.06,
      ior: 1.50,
      thickness: 1.4,
      clearcoat: 1.0,
      side: THREE.DoubleSide
    });

    this.matCladding = new THREE.MeshStandardMaterial({
      color: 0x111827,
      metalness: 0.35,
      roughness: 0.55,
      side: THREE.DoubleSide
    });

    this.matChrome = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.95,
      roughness: 0.16
    });

    this.matSteel = new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      metalness: 0.9,
      roughness: 0.2
    });

    this.matExhaust = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.7,
      roughness: 0.35,
      emissive: 0x000000
    });

    this.matEngineHealth = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.85
    });

    this.matFuelHealth = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.85
    });

    this.matCoolingHealth = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.85
    });

    this.matBrakeHealth = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.85,
      roughness: 0.3,
      emissive: 0x000000
    });

    // Sub-Groups
    this.bodyGroup = new THREE.Group();
    this.chassisGroup = new THREE.Group();
    this.engineGroup = new THREE.Group();
    this.fuelGroup = new THREE.Group();
    this.coolingGroup = new THREE.Group();
    this.wheelsGroup = new THREE.Group();
    this.drivetrainGroup = new THREE.Group();
    this.dynoRollersGroup = new THREE.Group();

    this.twinGroup.add(this.bodyGroup);
    this.twinGroup.add(this.chassisGroup);
    this.twinGroup.add(this.engineGroup);
    this.twinGroup.add(this.fuelGroup);
    this.twinGroup.add(this.coolingGroup);
    this.twinGroup.add(this.wheelsGroup);
    this.twinGroup.add(this.drivetrainGroup);
    this.twinGroup.add(this.dynoRollersGroup);

    this.buildChassisAndDrivetrain();
    this.buildScorpioNBody();
    this.buildEngine(this.currentEngineConfig);
    this.buildFluids();
    this.buildWheels();
    this.buildDynoRollers();
  }

  buildChassisAndDrivetrain() {
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.3 });

    for (const side of [-0.48, 0.48]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.10, 4.10), frameMat);
      rail.position.set(side, 0.34, -0.02);
      this.chassisGroup.add(rail);
    }
    for (const z of [-1.95, -1.35, -0.45, 0.35, 1.15, 1.92]) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.08, 0.08), frameMat);
      cross.position.set(0, 0.34, z);
      this.chassisGroup.add(cross);
    }

    // 4XPLOR Transfer Case & Propeller Shafts
    const tCase = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.22, 0.28), this.matSteel);
    tCase.position.set(-0.05, 0.40, 0.02);
    this.drivetrainGroup.add(tCase);

    const rearShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.30, 12), this.matSteel);
    rearShaft.rotation.x = Math.PI / 2;
    rearShaft.position.set(0, 0.38, -0.68);
    this.drivetrainGroup.add(rearShaft);

    const frontShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 1.25, 12), this.matSteel);
    frontShaft.rotation.x = Math.PI / 2;
    frontShaft.position.set(-0.14, 0.36, 0.72);
    this.drivetrainGroup.add(frontShaft);
  }

  buildScorpioNBody() {
    const mat = this.matGlass;
    const cladding = this.matCladding;
    const chrome = this.matChrome;

    // Clamshell Hood & Bulges
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.10, 1.28), mat);
    hood.position.set(0, 1.13, 1.48);
    hood.rotation.x = 0.05;
    this.bodyGroup.add(hood);

    // 6-Vertical-Slat Mahindra Grille
    const grilleBack = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.30, 0.06), cladding);
    grilleBack.position.set(0, 0.94, 2.22);
    this.bodyGroup.add(grilleBack);

    for (const sx of [-0.42, -0.25, -0.09, 0.09, 0.25, 0.42]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.24, 0.04), chrome);
      slat.position.set(sx, 0.94, 2.24);
      this.bodyGroup.add(slat);
    }

    // LED Headlamps + C-DRL Strips
    const hlMat = new THREE.MeshBasicMaterial({ color: 0xbae6fd });
    for (const side of [-0.66, 0.66]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.11, 0.12), hlMat);
      hl.position.set(side, 0.95, 2.16);
      this.bodyGroup.add(hl);

      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.04), hlMat);
      drl.position.set(side * 1.06, 0.68, 2.22);
      this.bodyGroup.add(drl);
    }

    // Front Bumper
    const fBumper = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.26, 0.26), cladding);
    fBumper.position.set(0, 0.58, 2.12);
    this.bodyGroup.add(fBumper);

    // Upright SUV Windshield & Flat Roof + Ski Rails
    const wind = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.04, 0.88), mat);
    wind.position.set(0, 1.44, 0.62);
    wind.rotation.x = -0.78;
    this.bodyGroup.add(wind);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.05, 2.15), mat);
    roof.position.set(0, 1.78, -0.76);
    this.bodyGroup.add(roof);

    for (const side of [-0.66, 0.66]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.055, 1.98), chrome);
      rail.position.set(side, 1.84, -0.82);
      this.bodyGroup.add(rail);
    }

    // Body Sides, Wheel Arches & Scorpion-Sting Chrome Beltline
    for (const side of [-0.90, 0.90]) {
      const flank = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 3.85), mat);
      flank.position.set(side, 0.84, -0.02);
      this.bodyGroup.add(flank);

      const belt = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 2.38), chrome);
      belt.position.set(side * 1.0, 1.18, -0.68);
      this.bodyGroup.add(belt);

      const step = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 1.72), cladding);
      step.position.set(side * 1.04, 0.34, 0.0);
      this.bodyGroup.add(step);
    }

    // Tall Rear Tailgate & Vertical Stacked C-Shaped Tail Lamps
    const tailgate = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.86, 0.16), mat);
    tailgate.position.set(0, 1.08, -2.08);
    this.bodyGroup.add(tailgate);

    const tailMat = new THREE.MeshBasicMaterial({ color: 0xe31837 });
    for (const side of [-0.79, 0.79]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.72, 0.14), tailMat);
      tower.position.set(side, 1.22, -2.08);
      this.bodyGroup.add(tower);
    }

    const rBumper = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.26, 0.24), cladding);
    rBumper.position.set(0, 0.54, -2.12);
    this.bodyGroup.add(rBumper);
  }

  buildEngine(cfgKey) {
    this.currentEngineConfig = cfgKey;
    while (this.engineGroup.children.length > 0) {
      this.engineGroup.remove(this.engineGroup.children[0]);
    }
    this.pistons = [];

    this.engineGroup.position.set(0, 0.56, 1.15);

    const numCyl = 4;
    const blockWidth = 0.34;
    const blockLength = numCyl * 0.11 + 0.12;

    const blockGeo = new THREE.BoxGeometry(blockWidth, 0.36, blockLength);
    this.engineBlockMesh = new THREE.Mesh(blockGeo, this.matEngineHealth);
    this.engineBlockMesh.position.set(0, 0.08, 0);
    this.engineGroup.add(this.engineBlockMesh);

    const crankGeo = new THREE.CylinderGeometry(0.016, 0.016, blockLength - 0.04, 16);
    crankGeo.rotateX(Math.PI / 2);
    this.crankshaftMesh = new THREE.Mesh(crankGeo, this.matSteel);
    this.engineGroup.add(this.crankshaftMesh);

    const fwGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.035, 24);
    fwGeo.rotateX(Math.PI / 2);
    const flywheel = new THREE.Mesh(fwGeo, this.matSteel);
    flywheel.position.set(0, 0, -blockLength / 2 - 0.02);
    this.engineGroup.add(flywheel);

    for (let i = 0; i < numCyl; i++) {
      const z = (i - (numCyl - 1) / 2) * 0.11;
      const pMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.05, 16), this.matSteel);
      this.engineGroup.add(pMesh);
      this.pistons.push({
        mesh: pMesh,
        z,
        bankAngle: 0,
        phase: (i * 180 * Math.PI) / 180.0
      });
    }

    this.exhaustManifold = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, blockLength * 0.85), this.matExhaust);
    this.exhaustManifold.position.set(blockWidth / 2 + 0.08, 0.08, 0);
    this.engineGroup.add(this.exhaustManifold);
  }

  buildFluids() {
    this.fuelGroup.position.set(-0.18, 0.42, -1.18);

    const tankGeo = new THREE.BoxGeometry(0.62, 0.36, 0.52);
    this.tankMesh = new THREE.Mesh(tankGeo, this.matFuelHealth);
    this.fuelGroup.add(this.tankMesh);

    this.fuelLiquidMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.58, 0.32, 0.48),
      new THREE.MeshPhysicalMaterial({ color: 0xf59e0b, transmission: 0.7, transparent: true, opacity: 0.85 })
    );
    this.fuelGroup.add(this.fuelLiquidMesh);

    const pumpGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.22, 20);
    this.pumpMesh = new THREE.Mesh(pumpGeo, this.matFuelHealth);
    this.pumpMesh.position.set(0.42, 0, 0);
    this.fuelGroup.add(this.pumpMesh);

    this.coolingGroup.position.set(0, 0.66, 2.02);

    const radGeo = new THREE.BoxGeometry(0.78, 0.46, 0.06);
    this.radiatorMesh = new THREE.Mesh(radGeo, this.matCoolingHealth);
    this.coolingGroup.add(this.radiatorMesh);

    this.fans = [];
    for (const f of [-0.20, 0.20]) {
      const fan = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.27, 0.02), this.matSteel);
      fan.position.set(f, 0, -0.04);
      this.coolingGroup.add(fan);
      this.fans.push(fan);
    }
  }

  buildWheels() {
    this.wheels = [];
    this.brakeDiscs = [];

    const wheelPositions = [
      { x: -0.84, y: 0.38, z: 1.375, isFront: true, isLeft: true },
      { x: 0.84, y: 0.38, z: 1.375, isFront: true, isLeft: false },
      { x: -0.84, y: 0.38, z: -1.375, isFront: false, isLeft: true },
      { x: 0.84, y: 0.38, z: -1.375, isFront: false, isLeft: false }
    ];

    for (const wp of wheelPositions) {
      const hub = new THREE.Group();
      hub.position.set(wp.x, wp.y, wp.z);

      const rotating = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.255, 28), this.matCladding);
      tire.rotateZ(Math.PI / 2);
      rotating.add(tire);

      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.265, 22), this.matSteel);
      rim.rotateZ(Math.PI / 2);
      rotating.add(rim);

      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.024, 24), this.matBrakeHealth.clone());
      disc.rotateZ(Math.PI / 2);
      disc.position.x = wp.isLeft ? 0.055 : -0.055;
      rotating.add(disc);
      this.brakeDiscs.push(disc);

      hub.add(rotating);
      this.wheelsGroup.add(hub);

      this.wheels.push({ hub, rotating, isFront: wp.isFront, isLeft: wp.isLeft });
    }
  }

  buildDynoRollers() {
    const rollerMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.95, roughness: 0.2 });
    this.dynoRollers = [];

    for (const z of [1.375, -1.375]) {
      const pit = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.06, 0.90), new THREE.MeshStandardMaterial({ color: 0x0f172a }));
      pit.position.set(0, -0.04, z);
      this.dynoRollersGroup.add(pit);

      for (const side of [-0.84, 0.84]) {
        for (const rOffset of [-0.16, 0.16]) {
          const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.36, 20), rollerMat);
          roller.rotateZ(Math.PI / 2);
          roller.position.set(side, -0.01, z + rOffset);
          this.dynoRollersGroup.add(roller);
          this.dynoRollers.push(roller);
        }
      }
    }
  }

  updateFromTelemetry(telemetry, health, activeDTCs) {
    if (!telemetry) return;

    if (telemetry.engineConfig && telemetry.engineConfig !== this.currentEngineConfig) {
      this.buildEngine(telemetry.engineConfig);
    }

    const crankRad = ((telemetry.crankAngle || 0) * Math.PI) / 180.0;
    if (this.crankshaftMesh) {
      this.crankshaftMesh.rotation.z = crankRad;
    }
    for (const p of this.pistons) {
      const r = 0.045;
      const pY = 0.12 + Math.cos(crankRad + p.phase) * r;
      p.mesh.position.set(0, pY, p.z);
    }

    for (const w of this.wheels) {
      w.rotating.rotation.x = telemetry.wheelAngle || 0;
      if (w.isFront) {
        w.hub.rotation.y = telemetry.steeringAngle || 0;
      }
    }
    for (const r of this.dynoRollers) {
      r.rotation.x += (telemetry.speedKmh || 0) * 0.05;
    }

    if (telemetry.dynoRollersActive !== undefined) {
      this.dynoRollersGroup.visible = telemetry.dynoRollersActive;
    }

    if (this.fuelLiquidMesh && telemetry.fuelLevel !== undefined) {
      const level = Math.max(0.02, Math.min(1.0, telemetry.fuelLevel));
      this.fuelLiquidMesh.scale.y = level;
      this.fuelLiquidMesh.position.y = -(1.0 - level) * 0.15;
    }

    if (telemetry.coolantTemp > 80.0 || telemetry.engineRunning) {
      for (const fan of this.fans) {
        fan.rotation.z += 0.4;
      }
    }

    if (this.exhaustManifold && telemetry.exhaustTemp) {
      const exhRatio = Math.max(0, Math.min(1.0, (telemetry.exhaustTemp - 80) / 680.0));
      if (exhRatio > 0.05) {
        this.exhaustManifold.material.emissive.setRGB(exhRatio * 1.0, exhRatio * 0.3, 0);
      } else {
        this.exhaustManifold.material.emissive.setRGB(0, 0, 0);
      }
    }

    if (telemetry.brakeTemp) {
      const brakeRatio = Math.max(0, Math.min(1.0, (telemetry.brakeTemp - 45) / 500.0));
      for (const bd of this.brakeDiscs) {
        if (brakeRatio > 0.05) {
          bd.material.emissive.setRGB(brakeRatio * 1.0, brakeRatio * 0.25, 0);
        } else {
          bd.material.emissive.setRGB(0, 0, 0);
        }
      }
    }

    if (telemetry.explodedFactor !== undefined) {
      const ef = telemetry.explodedFactor;
      this.bodyGroup.position.set(0, ef * 0.65, 0);
      for (const w of this.wheels) {
        const sign = w.isLeft ? -1 : 1;
        w.hub.position.x = (sign * 0.84) + (sign * ef * 0.42);
      }
      this.fuelGroup.position.set(-0.18, 0.42, -1.18 - ef * 0.35);
      this.coolingGroup.position.set(0, 0.66, 2.02 + ef * 0.35);
    }

    if (this.healthMode && health) {
      const dtcCodes = (activeDTCs || []).map(d => d.code);

      const getHealthColor = (score, hasDtc) => {
        if (hasDtc || score < 60) return 0xef4444;
        if (score < 80) return 0xf59e0b;
        return 0x10b981;
      };

      const engHasDtc = dtcCodes.includes('P0217') || dtcCodes.includes('P0524') || dtcCodes.includes('P0300') || dtcCodes.includes('P0234');
      this.matEngineHealth.color.setHex(getHealthColor(health.powertrain, engHasDtc));
      this.matEngineHealth.emissive.setHex(engHasDtc ? 0xef4444 : 0x059669);

      const coolHasDtc = dtcCodes.includes('P0217');
      this.matCoolingHealth.color.setHex(getHealthColor(health.cooling, coolHasDtc));

      const fuelHasDtc = dtcCodes.includes('P0087') || dtcCodes.includes('P0171');
      this.matFuelHealth.color.setHex(getHealthColor(health.fuelSystem, fuelHasDtc));
    }
  }

  setCameraPreset(name) {
    if (name === 'iso') {
      this.camera.position.set(4.1, 2.3, 4.4);
      this.controls.target.set(0, 0.65, 0);
    } else if (name === 'engine') {
      this.camera.position.set(1.25, 1.35, 2.15);
      this.controls.target.set(0, 0.62, 1.15);
    } else if (name === 'fuel') {
      this.camera.position.set(1.55, 1.05, -0.85);
      this.controls.target.set(0, 0.42, -1.18);
    } else if (name === 'chassis') {
      this.camera.position.set(3.2, 0.65, -0.4);
      this.controls.target.set(0, 0.38, 0);
    }
  }

  onResize() {
    if (!this.container) return;
    this.camera.aspect = this.container.clientWidth / this.container.clientHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
