import flowGraph from './flow-graph.json';
import electricalMap from './electrical-map.json';
import { computeEdgeVisualState, FLOW_PALETTES } from './flow-state.js';

const SCHEMATIC_LAYERS = [
  { id: 'fuel', label: 'Fuel' },
  { id: 'electrical', label: '12V & Relays' },
  { id: 'air', label: 'Air & DPF' },
  { id: 'coolant_oil', label: 'Coolant/Oil' },
  { id: 'torque', label: '4x4 Torque' }
];

const ELECTRICAL_POS_2D = {
  battery_12v: [32, 34],
  alternator: [32, 92],
  fuse_box: [118, 62],
  starter: [215, 22],
  ecu: [215, 44],
  fuel_pump: [215, 66],
  glow_plugs: [215, 88],
  cooling_fan: [278, 34],
  ac_clutch: [278, 66],
  headlamps: [278, 96]
};

/**
 * Phase 3.7 Data-Driven 2D SVG Flow & Relay Schematic (Section 10.3 & 10.5)
 * Lives in shared/ so Simulator and Digital Twin share one read-only schematic component.
 */
export class FlowSchematic2D {
  constructor(containerId, options = {}) {
    this.container = document.getElementById(containerId);
    this.activeLayer = options.initialLayer || 'fuel';
    this.colorBlindSafe = Boolean(options.colorBlindSafe);
    this.readOnly = Boolean(options.readOnly);
    this.elapsed = 0;

    if (this.container) {
      this._renderShell();
    }
  }

  _renderShell() {
    this.container.innerHTML = `
      <div class="flow2d-bar">
        <div class="flow2d-tabs">
          ${SCHEMATIC_LAYERS.map((l) => `
            <button class="flow2d-tab ${l.id === this.activeLayer ? 'active' : ''}" data-flow-layer="${l.id}">${l.label}</button>
          `).join('')}
        </div>
        <span class="flow2d-legend" id="flow2d-legend">Std Palette</span>
      </div>
      <svg id="flow2d-svg" viewBox="0 0 310 120" class="flow2d-svg" role="img" aria-label="Vehicle Flow & Relay Schematic"></svg>
    `;
    this.svgEl = this.container.querySelector('#flow2d-svg');
    this.legendEl = this.container.querySelector('#flow2d-legend');

    this.container.querySelectorAll('.flow2d-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setLayer(btn.dataset.flowLayer);
      });
    });

    this._buildLayerSvg();
  }

  setLayer(layerId) {
    if (!SCHEMATIC_LAYERS.some((l) => l.id === layerId)) return;
    this.activeLayer = layerId;
    if (!this.container) return;
    this.container.querySelectorAll('.flow2d-tab').forEach((b) =>
      b.classList.toggle('active', b.dataset.flowLayer === layerId)
    );
    this._buildLayerSvg();
  }

  setColorBlindSafe(enabled) {
    this.colorBlindSafe = Boolean(enabled);
    if (this.legendEl) {
      this.legendEl.textContent = this.colorBlindSafe ? 'Okabe-Ito CB-Safe' : 'Std Palette';
    }
  }

  _buildLayerSvg() {
    if (!this.svgEl) return;

    if (this.activeLayer === 'electrical') {
      const nodeMap = {};
      for (const n of electricalMap.nodes) {
        const pt = ELECTRICAL_POS_2D[n.id] || [155, 60];
        nodeMap[n.id] = { ...n, x2d: pt[0], y2d: pt[1] };
      }

      const wiresSvg = electricalMap.edges.map((e) => {
        const a = nodeMap[e.from];
        const b = nodeMap[e.to];
        if (!a || !b) return '';
        const mx = (a.x2d + b.x2d) * 0.5;
        return `<path id="f2d-${e.id}" d="M ${a.x2d} ${a.y2d} C ${mx} ${a.y2d}, ${mx} ${b.y2d}, ${b.x2d} ${b.y2d}"
          fill="none" stroke="#334155" stroke-width="2.2" stroke-dasharray="5 4" />`;
      }).join('');

      const keyRelays = [
        { id: 'main_ecu', fuse: 'ecu_15a', label: 'ECU', x: 158, y: 20 },
        { id: 'fuel_pump', fuse: 'fuel_pump_20a', label: 'PUMP', x: 158, y: 50 },
        { id: 'starter', fuse: 'main_80a', label: 'START', x: 158, y: 80 },
        { id: 'cooling_fan_high', fuse: 'cooling_fan_40a', label: 'FAN', x: 158, y: 106 }
      ];
      const relaysSvg = keyRelays.map((r) => `
        <g transform="translate(${r.x},${r.y})" class="relay-glyph" data-relay-svg="${r.id}" data-fuse-svg="${r.fuse}">
          <rect x="-15" y="-9" width="30" height="18" rx="3" fill="#0f172a" stroke="#475569" stroke-width="1"/>
          <path d="M -11 -4 L -6 -4 L -6 4 L -11 4 Z" fill="none" stroke="#64748b" stroke-width="1" class="coil-rect"/>
          <line x1="-2" y1="3" x2="10" y2="-4" stroke="#94a3b8" stroke-width="1.6" stroke-linecap="round" class="contact-arm"/>
          <text x="0" y="-11" text-anchor="middle" font-size="6.2" fill="#94a3b8">${r.label}</text>
          <text x="12" y="4" font-size="7" fill="#ef4444" class="fuse-spark" opacity="0">⚡</text>
        </g>
      `).join('');

      const nodesSvg = Object.values(nodeMap).map((n) => `
        <g>
          <rect x="${n.x2d - 22}" y="${n.y2d - 8}" width="44" height="16" rx="4" fill="#0b1220" stroke="#334155" stroke-width="1"/>
          <text x="${n.x2d}" y="${n.y2d + 2.5}" text-anchor="middle" font-size="6.3" fill="#e2e8f0">${n.label.split(' ')[0]}</text>
        </g>
      `).join('');

      this.svgEl.innerHTML = wiresSvg + nodesSvg + relaysSvg;
      return;
    }

    const graph = flowGraph.graphs?.[this.activeLayer];
    if (!graph) return;
    const nodeMap = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));

    const edgesSvg = graph.edges.map((e) => {
      const a = nodeMap[e.from];
      const b = nodeMap[e.to];
      if (!a || !b) return '';
      const mx = (a.x2d + b.x2d) * 0.5;
      const my = (a.y2d + b.y2d) * 0.5 - (e.id.includes('return') ? -18 : 0);
      return `<path id="f2d-${e.id}" d="M ${a.x2d} ${a.y2d} Q ${mx} ${my} ${b.x2d} ${b.y2d}"
        fill="none" stroke="#334155" stroke-width="2.6" stroke-dasharray="6 4" stroke-linecap="round" />`;
    }).join('');

    const nodesSvg = graph.nodes.map((n) => `
      <g>
        <rect x="${n.x2d - 25}" y="${n.y2d - 10}" width="50" height="20" rx="4" fill="#0b1220" stroke="#475569" stroke-width="1"/>
        <text x="${n.x2d}" y="${n.y2d + 2.5}" text-anchor="middle" font-size="6.4" fill="#f1f5f9">${n.label}</text>
      </g>
    `).join('');

    this.svgEl.innerHTML = edgesSvg + nodesSvg;
  }

  update(telemetry, dt = 0.016) {
    if (!this.svgEl) return;
    this.elapsed += dt;
    const f = telemetry || {};
    const palette = this.colorBlindSafe ? FLOW_PALETTES.colorBlindSafe : FLOW_PALETTES.standard;

    const edges = this.activeLayer === 'electrical'
      ? (electricalMap.edges || [])
      : (flowGraph.graphs?.[this.activeLayer]?.edges || []);

    for (const edge of edges) {
      const pathEl = this.svgEl.querySelector(`#f2d-${edge.id}`);
      if (!pathEl) continue;
      const vis = computeEdgeVisualState(edge, f, this.colorBlindSafe);
      pathEl.setAttribute('stroke', vis.color);
      pathEl.setAttribute('stroke-width', (2.0 * vis.thickness).toFixed(2));
      if (vis.active) {
        const dashOffset = -(this.elapsed * 26 * vis.speed) % 20;
        pathEl.setAttribute('stroke-dashoffset', dashOffset.toFixed(1));
        pathEl.setAttribute('opacity', '0.96');
      } else {
        pathEl.setAttribute('opacity', vis.faultState !== 'OK' ? '0.9' : '0.35');
      }
    }

    if (this.activeLayer === 'electrical') {
      const relays = f.relayState || {};
      const fuses = f.fuseState || {};
      this.svgEl.querySelectorAll('.relay-glyph').forEach((g) => {
        const rid = g.dataset.relaySvg;
        const fid = g.dataset.fuseSvg;
        const rState = relays[rid] || 'OFF';
        const fState = fuses[fid] || 'OK';

        const coil = g.querySelector('.coil-rect');
        const arm = g.querySelector('.contact-arm');
        const spark = g.querySelector('.fuse-spark');

        const closed = rState === 'ON' || rState === 'STUCK_ON';
        const isFault = fState === 'BLOWN' || rState === 'COIL_OPEN' || rState === 'STUCK_ON' || rState === 'CHATTER';

        if (coil) {
          coil.setAttribute('stroke', isFault ? palette.fault : closed ? palette.dc_12v : '#64748b');
        }
        if (arm) {
          arm.setAttribute('y2', closed ? '3' : '-4');
          arm.setAttribute('stroke', isFault ? palette.fault : closed ? palette.dc_12v : '#94a3b8');
        }
        if (spark) {
          spark.setAttribute('opacity', fState === 'BLOWN' ? (Math.sin(this.elapsed * 14) > 0 ? '1' : '0.25') : '0');
        }
      });
    }
  }
}
