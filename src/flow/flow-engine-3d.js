import * as THREE from 'three';
import flowGraph from '@shared/flow-graph.json';
import electricalMap from '@shared/electrical-map.json';
import { computeEdgeVisualState } from './flow-state.js';

const ELECTRICAL_NODE_3D = {
  battery_12v: [0.42, 0.72, 1.56],
  alternator: [0.22, 0.66, 1.28],
  fuse_box: [0.46, 0.78, 1.38],
  starter: [-0.20, 0.44, 0.90],
  ecu: [0.48, 0.80, 0.96],
  fuel_pump: [0.24, 0.45, -1.18],
  glow_plugs: [-0.04, 0.82, 1.15],
  cooling_fan: [0.0, 0.64, 1.92],
  ac_clutch: [-0.22, 0.56, 1.38],
  headlamps: [0.68, 0.82, 2.02]
};

// Module-level scratch objects to prevent per-frame GC allocations
const _pos = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _color = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Phase 3.7 3D Particle Flow Engine (Section 10)
 * Driven strictly by shared/flow-graph.json and shared/electrical-map.json.
 * Uses a single InstancedMesh particle pool with quality-tier particle caps.
 */
export class FlowEngine3D {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'scorpio-flow-engine-3d';

    this.qualityTier = 'Medium';
    this.activeLayer = 'all';
    this.colorBlindSafe = false;
    this.xrayEnabled = false;
    this.elapsed = 0;

    this.edges = [];
    this.sparkNodes = [];

    this._buildCurves();
    this._buildInstancedPool();
    this._buildSparkMarkers();

    if (this.scene) {
      this.scene.add(this.group);
    }
  }

  _buildCurves() {
    for (const [layerKey, g] of Object.entries(flowGraph.graphs || {})) {
      for (const edge of g.edges || []) {
        const pts = (edge.points3d || []).map((p) => new THREE.Vector3(p[0], p[1], p[2]));
        if (pts.length < 2) continue;
        const curve = new THREE.CatmullRomCurve3(pts);
        this.edges.push({
          ...edge,
          layer: layerKey,
          curve,
          phaseOffset: Math.random()
        });
      }
    }

    for (const edge of electricalMap.edges || []) {
      const p1 = ELECTRICAL_NODE_3D[edge.from];
      const p2 = ELECTRICAL_NODE_3D[edge.to];
      if (!p1 || !p2) continue;
      const mid = [
        (p1[0] + p2[0]) * 0.5,
        Math.max(p1[1], p2[1]) + 0.08,
        (p1[2] + p2[2]) * 0.5
      ];
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(...p1),
        new THREE.Vector3(...mid),
        new THREE.Vector3(...p2)
      ]);
      this.edges.push({
        ...edge,
        layer: 'electrical',
        curve,
        phaseOffset: Math.random()
      });
    }
  }

  _buildInstancedPool() {
    const maxTotal = flowGraph.qualityTiers?.High?.maxTotalParticles || 540;
    const geom = new THREE.SphereGeometry(0.017, 6, 6);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false
    });
    this.instancedMesh = new THREE.InstancedMesh(geom, mat, maxTotal);
    this.instancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.instancedMesh.frustumCulled = false;

    const initColor = new THREE.Color('#38bdf8');
    for (let i = 0; i < maxTotal; i++) {
      this.instancedMesh.setColorAt(i, initColor);
      _scale.set(0, 0, 0);
      _mat.compose(_pos.set(0, -10, 0), _quat.identity(), _scale);
      this.instancedMesh.setMatrixAt(i, _mat);
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;
    if (this.instancedMesh.instanceColor) {
      this.instancedMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.instancedMesh);
  }

  _buildSparkMarkers() {
    const sparkGeom = new THREE.OctahedronGeometry(0.045, 0);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xff3b30,
      wireframe: true,
      transparent: true,
      opacity: 0.95
    });
    for (const edge of this.edges) {
      if (edge.layer !== 'electrical') continue;
      const toPt = ELECTRICAL_NODE_3D[edge.to] || ELECTRICAL_NODE_3D.fuse_box;
      const mesh = new THREE.Mesh(sparkGeom, sparkMat);
      mesh.position.set(toPt[0], toPt[1] + 0.04, toPt[2]);
      mesh.visible = false;
      this.group.add(mesh);
      this.sparkNodes.push({ edgeId: edge.id, edge, mesh });
    }
  }

  setQualityTier(tier) {
    if (flowGraph.qualityTiers?.[tier]) {
      this.qualityTier = tier;
    }
  }

  setLayer(layer) {
    this.activeLayer = layer || 'all';
  }

  setColorBlindSafe(enabled) {
    this.colorBlindSafe = Boolean(enabled);
  }

  setXrayMode(enabled) {
    this.xrayEnabled = Boolean(enabled);
  }

  update(telemetry, dt = 0.016) {
    this.elapsed += dt;
    const tierCfg = flowGraph.qualityTiers?.[this.qualityTier] || { particlesPerEdge: 12, maxTotalParticles: 320 };
    const perEdge = tierCfg.particlesPerEdge;
    const maxCap = tierCfg.maxTotalParticles;

    // Show particles cleanly when X-ray is active OR when any engine flow/electrical view is active
    const baseOpacity = this.xrayEnabled ? 0.95 : 0.65;
    this.instancedMesh.material.opacity = baseOpacity;

    let idx = 0;
    for (let e = 0; e < this.edges.length; e++) {
      const edge = this.edges[e];
      if (this.activeLayer !== 'all' && edge.layer !== this.activeLayer) continue;

      const vis = computeEdgeVisualState(edge, telemetry, this.colorBlindSafe);
      if (!vis.active && vis.faultState === 'OK') continue;

      _color.set(vis.color);
      const radiusScale = vis.active ? vis.thickness : 0.75;

      for (let p = 0; p < perEdge; p++) {
        if (idx >= maxCap) break;

        let t = (p / perEdge + edge.phaseOffset + this.elapsed * vis.speed * 0.45) % 1;
        if (!vis.active) {
          // Fault pulse along stationary path
          t = (p / perEdge + edge.phaseOffset) % 1;
        }
        edge.curve.getPointAt(t, _pos);
        edge.curve.getTangentAt(t, _tan);
        _quat.setFromUnitVectors(_up, _tan);

        const pulse = vis.faultState !== 'OK'
          ? 0.75 + 0.55 * Math.abs(Math.sin(this.elapsed * 9.0 + p))
          : 1.0;

        const isStretch = edge.layer === 'electrical' || edge.layer === 'torque';
        _scale.set(
          radiusScale * pulse,
          radiusScale * (isStretch ? 1.85 : 1.0) * pulse,
          radiusScale * pulse
        );
        _mat.compose(_pos, _quat, _scale);
        this.instancedMesh.setMatrixAt(idx, _mat);
        this.instancedMesh.setColorAt(idx, _color);
        idx++;
      }
      if (idx >= maxCap) break;
    }

    this.instancedMesh.count = idx;
    this.instancedMesh.instanceMatrix.needsUpdate = true;
    if (this.instancedMesh.instanceColor) {
      this.instancedMesh.instanceColor.needsUpdate = true;
    }

    // Update fault spark markers
    for (let i = 0; i < this.sparkNodes.length; i++) {
      const s = this.sparkNodes[i];
      const vis = computeEdgeVisualState(s.edge, telemetry, this.colorBlindSafe);
      const hasSpark = vis.faultState === 'BLOWN_FUSE' || vis.faultState === 'STUCK_ON' || vis.faultState === 'CHATTER';
      s.mesh.visible = hasSpark && (this.activeLayer === 'all' || this.activeLayer === 'electrical');
      if (s.mesh.visible) {
        s.mesh.rotation.y += dt * 7.5;
        const sc = 0.8 + 0.45 * Math.sin(this.elapsed * 14.0);
        s.mesh.scale.setScalar(sc);
      }
    }
  }
}
