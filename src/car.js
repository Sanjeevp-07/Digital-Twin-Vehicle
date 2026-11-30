import * as THREE from 'three';
import vehicleSpec from '@shared/vehicle-spec.scorpio-n.json';
import { resolveContractNodes, tryLoadScorpioNGltf } from './vehicle/scorpio-n-loader.js';

/**
 * Mahindra Scorpio-N Z8L 4XPLOR 3D Vehicle Assembly
 * Dimensions driven by shared/vehicle-spec.scorpio-n.json (within 3% tolerance).
 * Exposes Section 9.2 Node-Naming Contract for exterior, driveline, lighting, and electrical nodes.
 */
export class CarModel {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'scorpio_n_root';
    this.scene.add(this.group);

    // Sub-groups
    this.chassisGroup = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.bodyGroup.name = 'body';
    this.wheelsGroup = new THREE.Group();
    this.drivetrainGroup = new THREE.Group();
    this.interiorGroup = new THREE.Group();
    this.electricalGroup = new THREE.Group();
    this.exhaustAfterGroup = new THREE.Group();
    this.dynoRollersGroup = new THREE.Group();
    this.dynoRollersGroup.visible = false;

    this.group.add(this.chassisGroup);
    this.group.add(this.bodyGroup);
    this.group.add(this.wheelsGroup);
    this.group.add(this.drivetrainGroup);
    this.group.add(this.interiorGroup);
    this.group.add(this.electricalGroup);
    this.group.add(this.exhaustAfterGroup);
    this.group.add(this.dynoRollersGroup);

    this.bodyMeshes = [];
    this.glassMeshes = [];
    this.wheels = [];
    this.brakeDiscs = [];
    this.gearboxGears = [];
    this.contractNodes = {};
    this.missingContractNodes = [];

    // Dimensions from shared spec (in meters)
    const dim = vehicleSpec.dimensions;
    this.L = dim.lengthMm.value / 1000.0;      // 4.662m
    this.W = dim.widthMm.value / 1000.0;       // 1.917m
    this.H = dim.heightMm.value / 1000.0;      // 1.857m
    this.WB = dim.wheelbaseMm.value / 1000.0;  // 2.750m
    this.frontZ = this.WB / 2;                 // +1.375m
    this.rearZ = -this.WB / 2;                 // -1.375m
    this.trackHalf = (dim.trackFrontMm.value / 1000.0) / 2; // 0.805m

    this.initMaterials();
    this.buildLadderChassis();
    this.build4XplorDrivetrain();
    this.buildWheelsAndBrakes();
    this.buildRhdSuvInterior();
    this.buildElectricalHardware();
    this.buildAftertreatmentHardware();
    this.buildScorpioNBody();
    this.buildDynoRollers();
    this.refreshContract();

    // Non-blocking optional GLB check
    tryLoadScorpioNGltf().then((glbScene) => {
      if (glbScene) {
        console.info('[Scorpio-N] Official/licensed GLB loaded. Binding contract nodes.');
        this.bodyGroup.clear();
        this.bodyGroup.add(glbScene);
        this.refreshContract();
      }
    });
  }

  refreshContract() {
    const res = resolveContractNodes(this.group);
    this.contractNodes = res.nodes;
    this.missingContractNodes = res.missing;
  }

  initMaterials() {
    // 1. Engineering Glass Shell (Default X-Ray Transparency)
    this.matBodyGlass = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0369a1,
      emissiveIntensity: 0.08,
      metalness: 0.08,
      roughness: 0.06,
      transmission: 0.88,
      transparent: true,
      opacity: 0.80,
      ior: 1.50,
      thickness: 1.3,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      side: THREE.DoubleSide
    });

    // 2. Hologram CAD Overlay
    this.matBodyHolo = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x0284c7,
      emissiveIntensity: 0.65,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide
    });

    // 3. Structural Wireframe Mesh
    this.matBodyWire = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.6
    });

    // 4. PBR Paint Materials generated from shared/vehicle-spec.scorpio-n.json palette
    this.paintMaterials = {};
    for (const p of vehicleSpec.paintPalette) {
      this.paintMaterials[p.id] = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(p.hex),
        metalness: p.metalness,
        roughness: p.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        side: THREE.DoubleSide
      });
    }

    this.matCladding = new THREE.MeshStandardMaterial({ color: 0x161b22, metalness: 0.22, roughness: 0.68, side: THREE.DoubleSide });
    this.matChrome = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.96, roughness: 0.14 });
    this.matSkidSilver = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.85, roughness: 0.28 });
    this.matChassis = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.82, roughness: 0.28 });
    this.matRim = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.94, roughness: 0.16 });
    this.matLeatherTan = new THREE.MeshStandardMaterial({ color: 0x7c4a2d, metalness: 0.08, roughness: 0.68 });
    this.matInteriorDark = new THREE.MeshStandardMaterial({ color: 0x151921, metalness: 0.15, roughness: 0.72 });
    this.matTire = new THREE.MeshStandardMaterial({ color: 0x18181b, metalness: 0.06, roughness: 0.88 });
    this.matBrakeDisc = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.9, roughness: 0.25, emissive: 0x000000 });
    this.matCaliper = new THREE.MeshStandardMaterial({ color: 0xe31837, metalness: 0.55, roughness: 0.28 });
    this.matTransCasing = new THREE.MeshPhysicalMaterial({ color: 0x64748b, transmission: 0.80, transparent: true, opacity: 0.84, roughness: 0.20 });

    // Telemetry-driven Lamp Materials
    this.matHeadlight = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0xbae6fd, emissiveIntensity: 0.4 });
    this.matDrl = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0xbae6fd, emissiveIntensity: 2.0 });
    this.matTaillight = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xe31837, emissiveIntensity: 0.8 });
    this.matIndicatorL = new THREE.MeshStandardMaterial({ color: 0x78350f, emissive: 0xf59e0b, emissiveIntensity: 0.0 });
    this.matIndicatorR = new THREE.MeshStandardMaterial({ color: 0x78350f, emissive: 0xf59e0b, emissiveIntensity: 0.0 });
    this.matReverseLamp = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, emissive: 0xffffff, emissiveIntensity: 0.0 });

    this.matWindowGlass = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      transmission: 0.72,
      transparent: true,
      opacity: 0.72,
      roughness: 0.05,
      ior: 1.5,
      side: THREE.DoubleSide
    });

    this.currentBodyMaterial = this.matBodyGlass;
  }

  buildLadderChassis() {
    const steel = this.matChassis;
    for (const side of [-0.48, 0.48]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.11, 4.15), steel);
      rail.position.set(side, 0.34, -0.02);
      this.chassisGroup.add(rail);
    }
    for (const z of [-1.95, -1.375, -0.45, 0.35, 1.15, 1.92]) {
      const cross = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.085, 0.09), steel);
      cross.position.set(0, 0.34, z);
      this.chassisGroup.add(cross);
    }

    // Front & Rear Axles (Contract Nodes: axle_F, axle_R)
    const axleF = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 1.62, 12), steel);
    axleF.rotation.z = Math.PI / 2;
    axleF.position.set(0, 0.36, this.frontZ);
    axleF.name = 'axle_F';
    this.chassisGroup.add(axleF);

    const axleR = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 1.62, 14), steel);
    axleR.rotation.z = Math.PI / 2;
    axleR.position.set(0, 0.36, this.rearZ);
    axleR.name = 'axle_R';
    this.chassisGroup.add(axleR);

    for (const side of [-0.74, 0.74]) {
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.06, 2.75), steel);
      sill.position.set(side, 0.44, -0.10);
      this.chassisGroup.add(sill);

      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.78, 0.055), steel);
      aPillar.position.set(side * 0.94, 1.38, 0.56);
      aPillar.rotation.x = -0.52;
      this.chassisGroup.add(aPillar);

      const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.72, 0.065), steel);
      bPillar.position.set(side * 0.96, 1.40, -0.15);
      this.chassisGroup.add(bPillar);

      const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.72, 0.075), steel);
      cPillar.position.set(side * 0.95, 1.40, -0.98);
      this.chassisGroup.add(cPillar);

      const dPillar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.70, 0.075), steel);
      dPillar.position.set(side * 0.93, 1.38, -1.78);
      dPillar.rotation.x = 0.16;
      this.chassisGroup.add(dPillar);
    }
  }

  build4XplorDrivetrain() {
    const tcMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.18, 20), this.matRim);
    tcMesh.rotation.x = Math.PI / 2;
    tcMesh.position.set(0, 0.46, 0.76);
    tcMesh.name = 'torque_converter';
    this.drivetrainGroup.add(tcMesh);

    const gbMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.52), this.matTransCasing);
    gbMesh.position.set(0, 0.44, 0.44);
    gbMesh.name = 'gearbox';
    this.drivetrainGroup.add(gbMesh);

    for (let g = 0; g < 4; g++) {
      const gearGeo = new THREE.CylinderGeometry(0.065 + (g % 2) * 0.02, 0.065 + (g % 2) * 0.02, 0.028, 16);
      gearGeo.rotateX(Math.PI / 2);
      const gearMesh = new THREE.Mesh(gearGeo, this.matRim);
      gearMesh.position.set(0, 0.44, 0.58 - g * 0.09);
      this.drivetrainGroup.add(gearMesh);
      this.gearboxGears.push(gearMesh);
    }

    const tCase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.28), this.matTransCasing);
    tCase.position.set(-0.06, 0.40, 0.02);
    tCase.name = 'transfer_case';
    this.drivetrainGroup.add(tCase);

    const rearShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 1.30, 12), this.matRim);
    rearShaft.rotation.x = Math.PI / 2;
    rearShaft.position.set(0, 0.38, -0.68);
    rearShaft.name = 'driveshaft_R';
    this.drivetrainGroup.add(rearShaft);

    const frontShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 1.28, 12), this.matRim);
    frontShaft.rotation.x = Math.PI / 2;
    frontShaft.position.set(-0.14, 0.36, 0.72);
    frontShaft.name = 'driveshaft_F';
    this.drivetrainGroup.add(frontShaft);

    const rearDiff = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 14), this.matChassis);
    rearDiff.position.set(0, 0.36, this.rearZ);
    rearDiff.name = 'diff_R';
    this.drivetrainGroup.add(rearDiff);

    const frontDiff = new THREE.Mesh(new THREE.SphereGeometry(0.10, 12, 12), this.matChassis);
    frontDiff.position.set(-0.12, 0.36, this.frontZ);
    frontDiff.name = 'diff_F';
    this.drivetrainGroup.add(frontDiff);
  }

  buildWheelsAndBrakes() {
    const wheelPositions = [
      { id: 'FL', x: -0.84, y: 0.382, z: this.frontZ, isFront: true, isLeft: true },
      { id: 'FR', x: 0.84, y: 0.382, z: this.frontZ, isFront: true, isLeft: false },
      { id: 'RL', x: -0.84, y: 0.382, z: this.rearZ, isFront: false, isLeft: true },
      { id: 'RR', x: 0.84, y: 0.382, z: this.rearZ, isFront: false, isLeft: false }
    ];

    const wheelRadius = vehicleSpec.variants[vehicleSpec.defaultVariant].wheelRadiusM;
    const wheelWidth = 0.255;

    for (const wp of wheelPositions) {
      const wheelHub = new THREE.Group();
      wheelHub.position.set(wp.x, wp.y, wp.z);
      wheelHub.name = `wheel_${wp.id}`;

      const rotatingPart = new THREE.Group();

      const tireGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 32);
      tireGeo.rotateZ(Math.PI / 2);
      rotatingPart.add(new THREE.Mesh(tireGeo, this.matTire));

      const rimGeo = new THREE.CylinderGeometry(wheelRadius * 0.66, wheelRadius * 0.66, wheelWidth * 1.02, 24);
      rimGeo.rotateZ(Math.PI / 2);
      rotatingPart.add(new THREE.Mesh(rimGeo, this.matCladding));

      for (let s = 0; s < 6; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.025, wheelRadius * 1.24, 0.042), this.matRim);
        spoke.position.x = wp.isLeft ? -wheelWidth * 0.44 : wheelWidth * 0.44;
        spoke.rotation.x = (s * Math.PI) / 3;
        rotatingPart.add(spoke);
      }

      const discGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.024, 24);
      discGeo.rotateZ(Math.PI / 2);
      const discMesh = new THREE.Mesh(discGeo, this.matBrakeDisc.clone());
      discMesh.position.x = wp.isLeft ? 0.055 : -0.055;
      discMesh.name = `disc_${wp.id}`;
      rotatingPart.add(discMesh);
      this.brakeDiscs.push(discMesh);

      wheelHub.add(rotatingPart);

      const calMesh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.12, 0.09), this.matCaliper);
      calMesh.position.set(wp.isLeft ? 0.055 : -0.055, 0.12, 0);
      calMesh.name = `caliper_${wp.id}`;
      wheelHub.add(calMesh);

      const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.44, 10), this.matChassis);
      shock.position.set(wp.isLeft ? 0.14 : -0.14, 0.24, 0);
      shock.rotation.z = wp.isLeft ? -0.16 : 0.16;
      wheelHub.add(shock);

      this.wheelsGroup.add(wheelHub);
      this.wheels.push({ hub: wheelHub, rotating: rotatingPart, isFront: wp.isFront, isLeft: wp.isLeft });
    }
  }

  buildRhdSuvInterior() {
    const rows = [
      { z: 0.08, xs: [-0.36, 0.36], backH: 0.56 },
      { z: -0.70, xs: [-0.36, 0.36], backH: 0.54 },
      { z: -1.48, xs: [-0.30, 0.30], backH: 0.46 }
    ];

    for (const r of rows) {
      for (const x of r.xs) {
        const seatGroup = new THREE.Group();
        seatGroup.position.set(x, 0.62, r.z);
        seatGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.44), this.matLeatherTan));
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, r.backH, 0.10), this.matLeatherTan);
        back.position.set(0, r.backH * 0.52, -0.19);
        back.rotation.x = -0.16;
        seatGroup.add(back);
        this.interiorGroup.add(seatGroup);
      }
    }

    const dash = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.28, 0.40), this.matInteriorDark);
    dash.position.set(0, 0.96, 0.60);
    this.interiorGroup.add(dash);

    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.02), new THREE.MeshBasicMaterial({ color: 0x0ea5e9 }));
    screen.position.set(0, 1.00, 0.40);
    this.interiorGroup.add(screen);

    const steerGroup = new THREE.Group();
    steerGroup.name = 'steering_wheel';
    steerGroup.position.set(0.36, 1.04, 0.36);
    steerGroup.rotation.x = 0.42;
    steerGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.018, 10, 24), this.matInteriorDark));
    const steerHub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14), this.matChrome);
    steerHub.rotation.x = Math.PI / 2;
    steerGroup.add(steerHub);
    this.interiorGroup.add(steerGroup);
  }

  buildElectricalHardware() {
    // 12V Battery (Contract Node: battery_12v)
    const battery = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.18), this.matCladding);
    battery.position.set(-0.46, 0.72, 1.56);
    battery.name = 'battery_12v';
    this.electricalGroup.add(battery);

    // Fuse Box & Relays (Contract Nodes: fuse_box, relay_*)
    const fuseBox = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.16), this.matInteriorDark);
    fuseBox.position.set(-0.48, 0.70, 1.30);
    fuseBox.name = 'fuse_box';
    this.electricalGroup.add(fuseBox);

    const relayMain = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.04), new THREE.MeshStandardMaterial({ color: 0xf59e0b }));
    relayMain.position.set(-0.48, 0.76, 1.30);
    relayMain.name = 'relay_main';
    this.electricalGroup.add(relayMain);

    // Alternator & Starter (Contract Nodes: alternator, starter)
    const alternator = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 14), this.matRim);
    alternator.rotation.x = Math.PI / 2;
    alternator.position.set(0.26, 0.66, 1.38);
    alternator.name = 'alternator';
    this.electricalGroup.add(alternator);

    const starter = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.18, 12), this.matChassis);
    starter.rotation.x = Math.PI / 2;
    starter.position.set(-0.22, 0.48, 0.88);
    starter.name = 'starter';
    this.electricalGroup.add(starter);

    // Main 12V Wire Bus (Contract Node: wire_main_bus)
    const wireCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.46, 0.74, 1.56),
      new THREE.Vector3(-0.48, 0.72, 1.30),
      new THREE.Vector3(-0.22, 0.56, 1.05),
      new THREE.Vector3(0.26, 0.66, 1.38)
    ]);
    const wireBus = new THREE.Mesh(
      new THREE.TubeGeometry(wireCurve, 24, 0.008, 6, false),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b })
    );
    wireBus.name = 'wire_main_bus';
    this.electricalGroup.add(wireBus);
  }

  buildAftertreatmentHardware() {
    // Turbocharger, Intercooler, EGR, DPF, Muffler & Exhaust Line
    const turbo = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.032, 10, 18), this.matRim);
    turbo.position.set(0.28, 0.64, 1.15);
    turbo.name = 'turbo';
    this.exhaustAfterGroup.add(turbo);

    const intercooler = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.16, 0.06), this.matSkidSilver);
    intercooler.position.set(0, 0.44, 2.04);
    intercooler.name = 'intercooler';
    this.exhaustAfterGroup.add(intercooler);

    const egr = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.10, 10), this.matSkidSilver);
    egr.position.set(0.18, 0.76, 1.02);
    egr.name = 'egr_valve';
    this.exhaustAfterGroup.add(egr);

    const dpf = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.42, 14), this.matChassis);
    dpf.rotation.x = Math.PI / 2;
    dpf.position.set(0.28, 0.36, 0.25);
    dpf.name = 'dpf';
    this.exhaustAfterGroup.add(dpf);

    const muffler = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.15, 0.48), this.matChassis);
    muffler.position.set(0.26, 0.38, -1.55);
    muffler.name = 'muffler';
    this.exhaustAfterGroup.add(muffler);

    const pipeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.28, 0.56, 1.08),
      new THREE.Vector3(0.28, 0.36, 0.25),
      new THREE.Vector3(0.26, 0.36, -0.75),
      new THREE.Vector3(0.26, 0.38, -1.55),
      new THREE.Vector3(0.50, 0.41, -2.22)
    ]);
    const exPipe = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 32, 0.026, 8, false), this.matChassis);
    exPipe.name = 'exhaust_pipe_main';
    this.exhaustAfterGroup.add(exPipe);
  }

  buildScorpioNBody() {
    const mat = this.currentBodyMaterial;
    const cladding = this.matCladding;
    const chrome = this.matChrome;
    const skid = this.matSkidSilver;

    const addBodyPart = (mesh, nodeName) => {
      if (nodeName) mesh.name = nodeName;
      this.bodyGroup.add(mesh);
      this.bodyMeshes.push(mesh);
      return mesh;
    };

    // Bonnet (Contract Node: bonnet)
    const bonnetGroup = new THREE.Group();
    bonnetGroup.name = 'bonnet';
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.09, 1.28), mat);
    hood.position.set(0, 1.13, 1.48);
    hood.rotation.x = 0.05;
    bonnetGroup.add(hood);
    this.bodyMeshes.push(hood);
    for (const side of [-0.42, 0.42]) {
      const bulge = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.035, 1.08), mat);
      bulge.position.set(side, 1.18, 1.46);
      bulge.rotation.x = 0.05;
      bonnetGroup.add(bulge);
      this.bodyMeshes.push(bulge);
    }
    this.bodyGroup.add(bonnetGroup);

    // Front Fascia & 6-Vertical-Slat Chrome Grille
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.34, 0.22), mat);
    nose.position.set(0, 0.94, 2.12);
    addBodyPart(nose);

    const grilleBack = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.30, 0.06), cladding);
    grilleBack.position.set(0, 0.94, 2.22);
    this.bodyGroup.add(grilleBack);

    for (const sx of [-0.42, -0.25, -0.09, 0.09, 0.25, 0.42]) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.24, 0.04), chrome);
      slat.position.set(sx, 0.94, 2.24);
      this.bodyGroup.add(slat);
    }

    // Headlights, DRLs, Indicators (Contract Nodes: headlight_L/R, drl_L/R, indicator_FL/FR)
    for (const [tag, side] of [['L', -0.66], ['R', 0.66]]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.14), this.matHeadlight);
      hl.position.set(side, 0.95, 2.16);
      hl.rotation.y = side > 0 ? -0.14 : 0.14;
      hl.name = `headlight_${tag}`;
      this.bodyGroup.add(hl);

      const drlGroup = new THREE.Group();
      drlGroup.name = `drl_${tag}`;
      const drlTop = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.04), this.matDrl);
      drlTop.position.set(side * 1.06, 0.68, 2.22);
      drlGroup.add(drlTop);
      const drlOut = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.18, 0.04), this.matDrl);
      drlOut.position.set(side * 1.21, 0.59, 2.21);
      drlGroup.add(drlOut);
      const drlBot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.04), this.matDrl);
      drlBot.position.set(side * 1.06, 0.50, 2.22);
      drlGroup.add(drlBot);
      this.bodyGroup.add(drlGroup);

      const indMat = tag === 'L' ? this.matIndicatorL : this.matIndicatorR;
      const indF = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.04, 0.05), indMat);
      indF.position.set(side * 1.15, 0.90, 2.18);
      indF.name = `indicator_F${tag}`;
      this.bodyGroup.add(indF);
    }

    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.28, 0.28), cladding);
    frontBumper.position.set(0, 0.58, 2.12);
    this.bodyGroup.add(frontBumper);

    const frontSkid = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.14, 0.16), skid);
    frontSkid.position.set(0, 0.44, 2.20);
    frontSkid.rotation.x = 0.25;
    this.bodyGroup.add(frontSkid);

    // Greenhouse Glass (Contract Node: glass)
    const glassGroup = new THREE.Group();
    glassGroup.name = 'glass';
    const wind = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.04, 0.88), this.matWindowGlass);
    wind.position.set(0, 1.44, 0.62);
    wind.rotation.x = -0.78;
    glassGroup.add(wind);

    const sunroof = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.055, 0.62), this.matWindowGlass);
    sunroof.position.set(0, 1.785, -0.22);
    glassGroup.add(sunroof);

    for (const side of [-0.90, 0.90]) {
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.52, 2.38), this.matWindowGlass);
      sideGlass.position.set(side * 0.98, 1.44, -0.68);
      glassGroup.add(sideGlass);
    }
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.46, 0.04), this.matWindowGlass);
    rearGlass.position.set(0, 1.48, -2.02);
    rearGlass.rotation.x = 0.16;
    glassGroup.add(rearGlass);
    this.bodyGroup.add(glassGroup);

    // Roof & Silver Ski-Rack Roof Rails
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.05, 2.15), mat);
    roof.position.set(0, 1.78, -0.76);
    addBodyPart(roof);

    for (const side of [-0.66, 0.66]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.055, 1.98), chrome);
      rail.position.set(side, 1.84, -0.82);
      this.bodyGroup.add(rail);
    }

    // Doors (Contract Nodes: door_FL, door_FR, door_RL, door_RR) + Flanks + Arches
    for (const [sideTag, side] of [['L', -0.90], ['R', 0.90]]) {
      const sign = side > 0 ? 1 : -1;

      const frontDoor = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 1.08), mat);
      frontDoor.position.set(side, 0.84, 0.30);
      addBodyPart(frontDoor, `door_F${sideTag}`);

      const rearDoor = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 1.06), mat);
      rearDoor.position.set(side, 0.84, -0.78);
      addBodyPart(rearDoor, `door_R${sideTag}`);

      const frontFender = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 1.12), mat);
      frontFender.position.set(side, 0.84, 1.44);
      addBodyPart(frontFender);

      const rearQuarter = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.68, 0.82), mat);
      rearQuarter.position.set(side, 0.84, -1.72);
      addBodyPart(rearQuarter);

      // Chrome Scorpion-Sting Beltline
      const beltTrim = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.035, 2.38), chrome);
      beltTrim.position.set(side * 1.00, 1.18, -0.68);
      this.bodyGroup.add(beltTrim);

      const stingKink = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.44, 0.04), chrome);
      stingKink.position.set(side * 1.00, 1.38, -1.04);
      stingKink.rotation.x = 0.25;
      this.bodyGroup.add(stingKink);

      for (const zAxle of [this.frontZ, this.rearZ]) {
        const arch = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.065, 10, 22, Math.PI), cladding);
        arch.rotation.y = Math.PI / 2;
        arch.position.set(side * 1.02, 0.38, zAxle);
        this.bodyGroup.add(arch);
      }

      const footStep = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 1.72), skid);
      footStep.position.set(side * 1.04, 0.34, 0.0);
      this.bodyGroup.add(footStep);

      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.11, 0.18), mat);
      mirror.position.set(side + sign * 0.12, 1.24, 0.56);
      addBodyPart(mirror);
    }

    // Tailgate & Vertical Stacked LED Tail-Lamps (Contract Nodes: tailgate, taillight_L/R, indicator_RL/RR)
    const tailgate = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.86, 0.16), mat);
    tailgate.position.set(0, 1.08, -2.08);
    tailgate.rotation.x = 0.08;
    addBodyPart(tailgate, 'tailgate');

    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.06, 0.24), mat);
    spoiler.position.set(0, 1.76, -1.96);
    addBodyPart(spoiler);

    for (const [tag, side] of [['L', -0.79], ['R', 0.79]]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.72, 0.14), this.matTaillight);
      tower.position.set(side, 1.22, -2.08);
      tower.name = `taillight_${tag}`;
      this.bodyGroup.add(tower);

      const indMat = tag === 'L' ? this.matIndicatorL : this.matIndicatorR;
      const indR = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.05), indMat);
      indR.position.set(side * 0.94, 0.92, -2.14);
      indR.name = `indicator_R${tag}`;
      this.bodyGroup.add(indR);
    }

    const revLamp = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.045, 0.04), this.matReverseLamp);
    revLamp.position.set(0, 0.72, -2.18);
    this.bodyGroup.add(revLamp);

    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.28, 0.26), cladding);
    rearBumper.position.set(0, 0.54, -2.12);
    this.bodyGroup.add(rearBumper);

    const rearSkid = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.12, 0.10), skid);
    rearSkid.position.set(0, 0.42, -2.22);
    this.bodyGroup.add(rearSkid);
  }

  buildDynoRollers() {
    const rollerMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.95, roughness: 0.2 });
    const dynoFrameMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.8, roughness: 0.4 });
    this.dynoRollers = [];

    for (const z of [this.frontZ, this.rearZ]) {
      const pitMesh = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.06, 0.90), dynoFrameMat);
      pitMesh.position.set(0, -0.04, z);
      this.dynoRollersGroup.add(pitMesh);

      for (const side of [-0.84, 0.84]) {
        for (const rOffset of [-0.16, 0.16]) {
          const rollerGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.36, 20);
          rollerGeo.rotateZ(Math.PI / 2);
          const roller = new THREE.Mesh(rollerGeo, rollerMat);
          roller.position.set(side, -0.01, z + rOffset);
          this.dynoRollersGroup.add(roller);
          this.dynoRollers.push(roller);
        }
      }
    }
  }

  setBodyMode(mode) {
    let mat = this.matBodyGlass;
    let visible = true;

    if (mode === 'glass') mat = this.matBodyGlass;
    else if (mode === 'hologram') mat = this.matBodyHolo;
    else if (mode === 'wireframe') mat = this.matBodyWire;
    else if (mode === 'hidden') visible = false;
    else if (this.paintMaterials[mode]) mat = this.paintMaterials[mode];

    this.bodyGroup.visible = visible;
    for (const m of this.bodyMeshes) {
      m.material = mat;
    }
  }

  update(physics, dt, explodedFactor) {
    const rotAngle = physics.wheelAngle;
    for (const w of this.wheels) {
      w.rotating.rotation.x = rotAngle;
      if (w.isFront) w.hub.rotation.y = physics.steeringAngle;
    }

    const steerNode = this.contractNodes.steering_wheel;
    if (steerNode) steerNode.rotation.z = -physics.steeringAngle * 2.8;

    for (const roller of this.dynoRollers) {
      roller.rotation.x += physics.wheelRotSpeed * dt * 1.5;
    }

    const rearShaft = this.contractNodes.driveshaft_R;
    if (rearShaft) rearShaft.rotation.z += (physics.wheelRotSpeed * physics.finalDrive) * dt;

    const frontShaft = this.contractNodes.driveshaft_F;
    if (frontShaft) {
      const active4wd = physics.frontTorqueSplit > 0 ? 1.0 : 0.2;
      frontShaft.rotation.z += (physics.wheelRotSpeed * physics.finalDrive * active4wd) * dt;
    }

    for (const g of this.gearboxGears) {
      g.rotation.z += (physics.rpm / 60.0) * Math.PI * 2.0 * dt;
    }

    // Telemetry-driven Exterior Lamps
    const lights = physics.lightsState || { drl: true, lowBeam: false, highBeam: false };
    this.matDrl.emissiveIntensity = lights.drl ? 2.1 : 0.1;
    this.matHeadlight.emissiveIntensity = lights.highBeam ? 3.5 : lights.lowBeam ? 2.0 : 0.2;

    const brakeActive = physics.brake > 0.08;
    this.matTaillight.emissiveIntensity = brakeActive ? 3.5 : (lights.lowBeam || lights.drl ? 1.1 : 0.2);
    this.matReverseLamp.emissiveIntensity = physics.gear === -1 ? 2.6 : 0.0;

    // Indicators (1.5 Hz SAE blink cadence)
    const blinkOn = Math.floor(Date.now() / 350) % 2 === 0;
    const ind = physics.indicatorState || 0;
    this.matIndicatorL.emissiveIntensity = (blinkOn && (ind === -1 || ind === 2)) ? 2.8 : 0.0;
    this.matIndicatorR.emissiveIntensity = (blinkOn && (ind === 1 || ind === 2)) ? 2.8 : 0.0;

    // Dynamic Thermal Brake Rotor Glow
    const brakeRatio = Math.max(0, Math.min(1.0, (physics.brakeTemp - 45) / 550.0));
    for (const bd of this.brakeDiscs) {
      if (brakeRatio > 0.05) bd.material.emissive.setRGB(brakeRatio * 1.0, brakeRatio * 0.25, 0.0);
      else bd.material.emissive.setRGB(0, 0, 0);
    }

    // Exploded View Displacements
    this.bodyGroup.position.set(0, explodedFactor * 0.65, 0);
    for (const w of this.wheels) {
      const sign = w.isLeft ? -1 : 1;
      w.hub.position.x = (sign * 0.84) + (sign * explodedFactor * 0.42);
    }
    this.drivetrainGroup.position.set(0, -explodedFactor * 0.20, 0);
    this.electricalGroup.position.set(-explodedFactor * 0.25, explodedFactor * 0.15, 0);
    this.exhaustAfterGroup.position.set(explodedFactor * 0.25, -explodedFactor * 0.12, 0);
  }

  setVisibility(subsystem, visible) {
    if (subsystem === 'chassis') this.chassisGroup.visible = visible;
    else if (subsystem === 'drivetrain') this.drivetrainGroup.visible = visible;
    else if (subsystem === 'wheels') this.wheelsGroup.visible = visible;
  }
}
