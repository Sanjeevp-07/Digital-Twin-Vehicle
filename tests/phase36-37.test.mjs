import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { computeEdgeVisualState, FLOW_PALETTES } from '../shared/flow-state.js';

const flowGraph = JSON.parse(fs.readFileSync(path.resolve('shared/flow-graph.json'), 'utf8'));
const electricalMap = JSON.parse(fs.readFileSync(path.resolve('shared/electrical-map.json'), 'utf8'));
const vehicleSpec = JSON.parse(fs.readFileSync(path.resolve('shared/vehicle-spec.scorpio-n.json'), 'utf8'));

test('Phase 3.7: shared/flow-graph.json splines, SVG node links, and quality tiers', () => {
  const tiers = flowGraph.qualityTiers;
  assert.ok(tiers.Low && tiers.Medium && tiers.High);
  assert.ok(tiers.Low.maxTotalParticles < tiers.Medium.maxTotalParticles);
  assert.ok(tiers.Medium.maxTotalParticles < tiers.High.maxTotalParticles);

  for (const key of ['fuel', 'air', 'coolant_oil', 'torque']) {
    const g = flowGraph.graphs[key];
    assert.ok(g, `Missing graph: ${key}`);
    const nodeIds = new Set(g.nodes.map((n) => n.id));
    for (const n of g.nodes) {
      assert.equal(typeof n.x2d, 'number');
      assert.equal(typeof n.y2d, 'number');
    }
    for (const e of g.edges) {
      assert.ok(nodeIds.has(e.from), `Unknown from node ${e.from} in ${key}`);
      assert.ok(nodeIds.has(e.to), `Unknown to node ${e.to} in ${key}`);
      assert.ok(e.svgPathId, `Missing svgPathId on ${e.id}`);
      assert.ok(Array.isArray(e.points3d) && e.points3d.length >= 2, `Missing points3d on ${e.id}`);
    }
  }
});

test('Phase 3.7: computeEdgeVisualState nominal diesel 4x4 vs 2H RWD torque split', () => {
  const nominal4wd = {
    rpm: 2400,
    engineRunning: true,
    liftPumpActive: true,
    fuelFlowLph: 14.5,
    railPressureBar: 1100,
    boostBar: 1.2,
    coolantTemp: 88,
    thermostatOpen: 0.7,
    oilPressureBar: 3.8,
    gear: 3,
    torqueNm: 360,
    frontTorqueSplit: 35,
    frontTorqueNm: 126,
    rearTorqueNm: 234,
    alternatorCurrent: 45,
    loadCurrent: 22,
    relayState: { main_ecu: 'ON', fuel_pump: 'ON', cooling_fan_low: 'ON' },
    fuseState: { main_80a: 'OK', ecu_15a: 'OK', fuel_pump_20a: 'OK', cooling_fan_40a: 'OK' }
  };

  for (const [id] of [
    ['fuel_lp_supply'],
    ['fuel_hp_supply'],
    ['air_boost_ic'],
    ['coolant_hot'],
    ['oil_feed'],
    ['torque_rear_shaft'],
    ['torque_front_shaft']
  ]) {
    const edge = Object.values(flowGraph.graphs).flatMap((g) => g.edges).find((e) => e.id === id);
    const vis = computeEdgeVisualState(edge, nominal4wd, false);
    assert.equal(vis.active, true, `${id} should be active`);
    assert.ok(vis.speed > 0, `${id} should have positive flow speed`);
    assert.equal(vis.faultState, 'OK', `${id} should have OK faultState`);
  }

  // In 2H RWD, front axle torque split is 0% -> front shaft flow inactive
  const frontEdge = flowGraph.graphs.torque.edges.find((e) => e.id === 'torque_front_shaft');
  const rwdVis = computeEdgeVisualState(frontEdge, { ...nominal4wd, frontTorqueSplit: 0, frontTorqueNm: 0 });
  assert.equal(rwdVis.active, false);
});

test('Phase 3.7: Blown fuse spark, low oil pressure, DPF regen, and colour-blind palette', () => {
  const lpEdge = flowGraph.graphs.fuel.edges.find((e) => e.id === 'fuel_lp_supply');
  const hpEdge = flowGraph.graphs.fuel.edges.find((e) => e.id === 'fuel_hp_supply');
  const pumpWire = electricalMap.edges.find((e) => e.id === 'e_pdc_pump');
  const oilEdge = flowGraph.graphs.coolant_oil.edges.find((e) => e.id === 'oil_feed');
  const dpfEdge = flowGraph.graphs.air.edges.find((e) => e.id === 'exhaust_dpf');

  const faultFrame = {
    rpm: 2000,
    engineRunning: true,
    liftPumpActive: true,
    oilPressureBar: 0.45,
    dpfRegenState: 2,
    fuseState: { fuel_pump_20a: 'BLOWN' },
    relayState: { fuel_pump: 'ON' }
  };

  const lpVis = computeEdgeVisualState(lpEdge, faultFrame);
  assert.equal(lpVis.active, false);
  assert.equal(lpVis.faultState, 'BLOWN_FUSE');

  const hpVis = computeEdgeVisualState(hpEdge, faultFrame);
  assert.equal(hpVis.faultState, 'STARVED');

  const wireVis = computeEdgeVisualState(pumpWire, faultFrame);
  assert.equal(wireVis.active, false);
  assert.equal(wireVis.faultState, 'BLOWN_FUSE');

  const oilVis = computeEdgeVisualState(oilEdge, faultFrame);
  assert.equal(oilVis.faultState, 'LOW_PRESSURE');
  assert.ok(oilVis.thickness < 0.6);

  const dpfVisCb = computeEdgeVisualState(dpfEdge, faultFrame, true);
  assert.equal(dpfVisCb.faultState, 'REGEN');
  assert.equal(dpfVisCb.color, FLOW_PALETTES.colorBlindSafe.regen);
});

test('Phase 3.6 & Two-App Architecture: Cluster/Infotainment modules & zero cross-app imports', () => {
  const clusterSrc = fs.readFileSync(path.resolve('src/cluster/instrument-cluster.js'), 'utf8');
  const infoSrc = fs.readFileSync(path.resolve('src/cluster/infotainment.js'), 'utf8');
  const twinMainSrc = fs.readFileSync(path.resolve('Digital Twin/src/main.js'), 'utf8');
  const twinHtml = fs.readFileSync(path.resolve('Digital Twin/index.html'), 'utf8');

  assert.match(clusterSrc, /export const TELL_TALES/);
  assert.match(clusterSrc, /export class InstrumentCluster/);
  assert.match(infoSrc, /export const INFOTAINMENT_TABS/);
  assert.match(infoSrc, /export class InfotainmentPanel/);
  assert.equal(Object.keys(vehicleSpec.variants).length, 5);

  // Two-app separation: Digital Twin never imports from Simulator src/
  assert.doesNotMatch(twinMainSrc, /\.\.\/\.\.\/src\//);
  assert.match(twinMainSrc, /@shared\/flow-schematic-2d\.js/);
  assert.match(twinHtml, /twin-flow2d-mount/);
});
