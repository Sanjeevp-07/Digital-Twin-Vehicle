import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import vehicleSpec from '@shared/vehicle-spec.scorpio-n.json';

/**
 * Section 9.2 Scorpio-N Model Node-Naming Contract
 * Binds GLB or procedural fallback nodes by deterministic names so animation code
 * never depends on mesh internals. Logs a warning if a contract node is missing.
 */
export const REQUIRED_CONTRACT_NODES = [
  'body', 'glass', 'bonnet',
  'door_FL', 'door_FR', 'door_RL', 'door_RR', 'tailgate',
  'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR',
  'disc_FL', 'disc_FR', 'disc_RL', 'disc_RR',
  'caliper_FL', 'caliper_FR', 'caliper_RL', 'caliper_RR',
  'steering_wheel',
  'headlight_L', 'headlight_R', 'drl_L', 'drl_R',
  'taillight_L', 'taillight_R', 'indicator_FL', 'indicator_FR', 'indicator_RL', 'indicator_RR',
  'gearbox', 'torque_converter', 'transfer_case',
  'driveshaft_F', 'driveshaft_R', 'diff_F', 'diff_R', 'axle_F', 'axle_R',
  'battery_12v', 'alternator', 'starter', 'fuse_box',
  'turbo', 'intercooler', 'egr_valve', 'dpf', 'muffler',
  'exhaust_pipe_main', 'wire_main_bus'
];

export function resolveContractNodes(root, additionalRoots = []) {
  const nodes = {};
  const scan = (obj) => {
    if (!obj) return;
    obj.traverse((child) => {
      if (child.name) {
        nodes[child.name] = child;
      }
    });
  };
  scan(root);
  for (const r of additionalRoots) scan(r);

  const missing = [];
  for (const req of REQUIRED_CONTRACT_NODES) {
    if (!nodes[req]) {
      missing.push(req);
    }
  }
  if (missing.length > 0) {
    console.warn(`[Scorpio-N Contract] Missing optional/feature nodes (${missing.length}):`, missing.join(', '));
  }
  return { nodes, missing };
}

/**
 * Attempts to load assets/scorpio-n/scorpio-n.glb.
 * Returns null cleanly if no licensed/official GLB file is placed yet so the
 * procedural Scorpio-N model (implementing the same contract) runs seamlessly.
 */
export async function tryLoadScorpioNGltf(url = './assets/scorpio-n/scorpio-n.glb') {
  try {
    const head = await fetch(url, { method: 'HEAD' });
    if (!head.ok) return null;
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    return gltf.scene;
  } catch {
    return null;
  }
}

export function getPaintPalette() {
  return vehicleSpec.paintPalette || [];
}
