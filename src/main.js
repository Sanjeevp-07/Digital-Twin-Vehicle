import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PhysicsSimulator } from './physics.js';
import { EngineAudioSystem } from './audio.js';
import { EngineModel } from './engine.js';
import { FluidSystems } from './fluids.js';
import { CarModel } from './car.js';
import { UIController } from './ui.js';
import { VehicleTelematicsGateway } from './telematics.js';
import { resolveContractNodes } from './vehicle/scorpio-n-loader.js';
import { FlowEngine3D } from './flow/flow-engine-3d.js';

class App {
  constructor() {
    this.container = document.getElementById('canvas-container');
    this.clock = new THREE.Clock();

    // Scene & Camera
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x06080e);
    this.scene.fog = new THREE.FogExp2(0x06080e, 0.045);

    this.camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
    this.camera.position.set(4.3, 2.4, 4.7);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.container.appendChild(this.renderer.domElement);

    // Studio HDRI Environment Map for realistic PBR paint & glass reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 16;
    this.controls.target.set(0, 0.72, 0);

    this.cameraRig = {
      targetPos: this.camera.position.clone(),
      targetLookAt: new THREE.Vector3(0, 0.72, 0),
      isTransitioning: false,
      setPreset: (name) => this.setCameraPreset(name),
      setAutoOrbit: (enabled) => {
        this.controls.autoRotate = Boolean(enabled);
        this.controls.autoRotateSpeed = 1.6;
      }
    };

    // Environment & Ground Scenes (Showroom + Off-Road terrain patches)
    this.initLighting();
    this.initEnvironmentScenes();

    // Subsystems
    this.physics = new PhysicsSimulator();
    this.audio = new EngineAudioSystem();
    this.physics.onRelayClick = (rc) => this.audio.playRelayClick(rc.type);
    this.car = new CarModel(this.scene);
    this.engine = new EngineModel(this.scene);
    this.fluids = new FluidSystems(this.scene);
    this.flowEngine3d = new FlowEngine3D(this.scene);

    // Verify full Section 9.2 contract across car + engine + fluids
    const fullContract = resolveContractNodes(this.car.group, [this.engine.group, this.fluids.group]);
    this.contractStatus = fullContract;

    this.initExhaustParticles();

    this.ui = new UIController(
      this.physics,
      this.car,
      this.engine,
      this.fluids,
      this.audio,
      this.cameraRig,
      this.flowEngine3d
    );

    this.telematics = new VehicleTelematicsGateway(
      this.physics,
      this.car,
      this.engine,
      this.fluids,
      this.ui
    );

    // Performance & Latency Overlay (F3 toggle)
    this.perfOverlay = document.getElementById('perf-overlay');
    this.perfVisible = false;
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.currentFps = 60;
    this._benchFrames = 0;
    this._benchAccumMs = 0;
    this._benchDone = false;

    // Dismiss startup splash smoothly once scene & subsystems mount
    const loadBar = document.getElementById('sim-load-bar');
    const loadScreen = document.getElementById('sim-loading-screen');
    if (loadBar) loadBar.style.width = '100%';
    if (loadScreen) {
      setTimeout(() => {
        loadScreen.style.opacity = '0';
        setTimeout(() => { loadScreen.style.display = 'none'; }, 350);
      }, 150);
    }

    window.addEventListener('keydown', (e) => {
      if (e.key === 'F3') {
        e.preventDefault();
        this.perfVisible = !this.perfVisible;
        if (this.perfOverlay) this.perfOverlay.style.display = this.perfVisible ? 'block' : 'none';
      }
    });

    window.addEventListener('resize', () => this.onResize());
    this.animate();
  }

  initLighting() {
    const hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x0f172a, 0.65);
    this.scene.add(hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xe0f2fe, 1.8);
    this.keyLight.position.set(5, 8, 5);
    this.scene.add(this.keyLight);

    const rimAmber = new THREE.DirectionalLight(0xf59e0b, 1.0);
    rimAmber.position.set(-5, 4, -6);
    this.scene.add(rimAmber);

    const rimCyan = new THREE.DirectionalLight(0x00e5ff, 0.9);
    rimCyan.position.set(4, 3, -4);
    this.scene.add(rimCyan);

    this.engineSpot = new THREE.PointLight(0x38bdf8, 1.4, 4.0);
    this.engineSpot.position.set(0, 1.25, 1.15);
    this.scene.add(this.engineSpot);
  }

  initEnvironmentScenes() {
    // 1. Showroom Floor (Default 2H_NORMAL)
    this.showroomGroup = new THREE.Group();
    const gridHelper = new THREE.GridHelper(32, 64, 0x00e5ff, 0x1e293b);
    gridHelper.position.y = -0.01;
    this.showroomGroup.add(gridHelper);

    const floorGeo = new THREE.CircleGeometry(7.5, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x080d16,
      metalness: 0.72,
      roughness: 0.24,
      transparent: true,
      opacity: 0.86
    });
    const showroomFloor = new THREE.Mesh(floorGeo, floorMat);
    showroomFloor.position.y = -0.015;
    this.showroomGroup.add(showroomFloor);
    this.scene.add(this.showroomGroup);

    // 2. Off-Road Terrain Ground (switches color/surface for 4H_SNOW, 4L_MUD, 4L_SAND)
    this.offroadGroup = new THREE.Group();
    this.offroadGroup.visible = false;
    const terrainFloorGeo = new THREE.CircleGeometry(14, 48);
    terrainFloorGeo.rotateX(-Math.PI / 2);
    this.matTerrainGround = new THREE.MeshStandardMaterial({
      color: 0x3b2f24,
      roughness: 0.94,
      metalness: 0.04
    });
    const terrainFloor = new THREE.Mesh(terrainFloorGeo, this.matTerrainGround);
    terrainFloor.position.y = -0.02;
    this.offroadGroup.add(terrainFloor);

    // Textured terrain patches
    this.terrainPatches = [];
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2;
      const rad = 2.6 + (i % 3) * 2.2;
      const patch = new THREE.Mesh(
        new THREE.CircleGeometry(0.65 + (i % 4) * 0.25, 16),
        new THREE.MeshStandardMaterial({ color: 0x4b3b2c, roughness: 0.96 })
      );
      patch.rotation.x = -Math.PI / 2;
      patch.position.set(Math.cos(ang) * rad, -0.012, Math.sin(ang) * rad);
      this.offroadGroup.add(patch);
      this.terrainPatches.push(patch);
    }
    this.scene.add(this.offroadGroup);
  }

  updateTerrainEnvironment(terrainMode) {
    if (terrainMode === '2H_NORMAL') {
      this.showroomGroup.visible = true;
      this.offroadGroup.visible = false;
      return;
    }
    this.showroomGroup.visible = false;
    this.offroadGroup.visible = true;

    let baseHex = 0x3b2f24;
    let patchHex = 0x4b3b2c;
    if (terrainMode === '4H_SNOW') {
      baseHex = 0x64748b;
      patchHex = 0xcbd5e1;
    } else if (terrainMode === '4L_MUD') {
      baseHex = 0x2c1e16;
      patchHex = 0x4a3224;
    } else if (terrainMode === '4L_SAND') {
      baseHex = 0x7c5e34;
      patchHex = 0xb58d52;
    }
    this.matTerrainGround.color.setHex(baseHex);
    for (const p of this.terrainPatches) p.material.color.setHex(patchHex);
  }

  initExhaustParticles() {
    this.exhaustPuffs = [];
    const puffGeo = new THREE.SphereGeometry(0.04, 8, 8);
    const puffMat = new THREE.MeshBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.0 });
    for (let i = 0; i < 30; i++) {
      const puff = new THREE.Mesh(puffGeo, puffMat.clone());
      puff.visible = false;
      this.scene.add(puff);
      this.exhaustPuffs.push({ mesh: puff, life: 0, velocity: new THREE.Vector3() });
    }
  }

  spawnExhaustPuff(isBackfire = false) {
    const puffObj = this.exhaustPuffs.find(p => p.life <= 0);
    if (!puffObj) return;
    const side = Math.random() > 0.5 ? -0.52 : 0.52;
    puffObj.mesh.position.set(side, 0.41, -2.28);
    puffObj.life = 1.0;
    puffObj.mesh.visible = true;

    if (isBackfire) {
      puffObj.mesh.material.color.setHex(0xffaa00);
      puffObj.mesh.material.opacity = 0.9;
      puffObj.mesh.scale.set(1.5, 1.5, 1.5);
      puffObj.velocity.set((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.3, -2.5);
    } else {
      puffObj.mesh.material.color.setHex(0x94a3b8);
      puffObj.mesh.material.opacity = 0.35;
      puffObj.mesh.scale.set(1.0, 1.0, 1.0);
      puffObj.velocity.set((Math.random() - 0.5) * 0.2, 0.2 + Math.random() * 0.3, -1.2);
    }
  }

  setCameraPreset(name) {
    this.cameraRig.isTransitioning = true;
    if (name === 'iso') {
      this.cameraRig.targetPos.set(4.3, 2.4, 4.7);
      this.cameraRig.targetLookAt.set(0, 0.72, 0);
    } else if (name === 'engine') {
      this.cameraRig.targetPos.set(1.25, 1.35, 2.15);
      this.cameraRig.targetLookAt.set(0, 0.62, 1.15);
    } else if (name === 'fluids') {
      this.cameraRig.targetPos.set(1.55, 1.05, -0.85);
      this.cameraRig.targetLookAt.set(0.0, 0.42, -1.18);
    } else if (name === 'cockpit') {
      this.cameraRig.targetPos.set(0.36, 1.18, 0.15);
      this.cameraRig.targetLookAt.set(0.36, 0.95, 2.2);
    } else if (name === 'chassis') {
      this.cameraRig.targetPos.set(3.2, 0.65, -0.4);
      this.cameraRig.targetLookAt.set(0, 0.38, 0.0);
    }
  }

  onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);

    this.physics.update(dt);
    this.audio.update(this.physics);

    const exploded = this.ui.explodedFactor;
    this.engine.update(this.physics, exploded);
    this.fluids.update(this.physics, dt, exploded);
    this.car.update(this.physics, dt, exploded);
    this.flowEngine3d.update(this.physics.latestV3Frame || this.physics, dt);
    this.updateTerrainEnvironment(this.physics.terrainMode);
    this.ui.update(dt);

    if (this.physics.running && Math.random() < (0.2 + (this.physics.rpm / this.physics.cfg.redlineRpm) * 0.6)) {
      const isBackfire = (this.physics.rpm > this.physics.cfg.redlineRpm - 150);
      this.spawnExhaustPuff(isBackfire);
    }

    for (const p of this.exhaustPuffs) {
      if (p.life > 0) {
        p.life -= dt * 1.8;
        p.mesh.position.addScaledVector(p.velocity, dt);
        p.mesh.scale.multiplyScalar(1.0 + dt * 1.5);
        p.mesh.material.opacity = Math.max(0, p.life * 0.35);
        if (p.life <= 0) p.mesh.visible = false;
      }
    }

    if (this.cameraRig.isTransitioning) {
      this.camera.position.lerp(this.cameraRig.targetPos, 0.08);
      this.controls.target.lerp(this.cameraRig.targetLookAt, 0.08);
      if (this.camera.position.distanceTo(this.cameraRig.targetPos) < 0.05) {
        this.cameraRig.isTransitioning = false;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    // FPS & Budget Telemetry (F3) + Short Startup Benchmark Auto-Tier (Section 13)
    const rawFrameMs = dt * 1000;
    if (!this._benchDone && rawFrameMs > 1 && rawFrameMs < 100) {
      this._benchFrames++;
      this._benchAccumMs += rawFrameMs;
      if (this._benchFrames >= 24) {
        this._benchDone = true;
        const avgMs = this._benchAccumMs / this._benchFrames;
        const autoTier = avgMs <= 20 ? 'High' : avgMs <= 30 ? 'Medium' : 'Low';
        this.flowEngine3d.setQualityTier(autoTier);
        if (this.ui?.infotainment?.settings) {
          this.ui.infotainment.settings.qualityTier = autoTier;
        }
        this.physics.log(`Performance benchmark (${avgMs.toFixed(1)} ms/frame) -> Quality tier: ${autoTier}`, 'highlight');
      }
    }

    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
      if (this.perfVisible && this.perfOverlay) {
        const calls = this.renderer.info.render.calls;
        const tier = this.flowEngine3d.qualityTier || 'Medium';
        this.perfOverlay.innerText = `FPS: ${this.currentFps} | TIER: ${tier} | DRAW CALLS: ${calls}/400 | WORKER: ${this.physics.physicsStepMs.toFixed(2)} ms | SEQ: #${this.physics.seq}`;
      }
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new App();
});
