/**
 * Phase 3.3 Drive Modes (Zip/Zap/Zoom) & 4XPLOR Terrain Management (Section 5.2)
 * Reads all parameters from shared/vehicle-spec.scorpio-n.json.
 */
export class TerrainModesSim {
  constructor(spec) {
    this.spec = spec;
  }

  getDriveConfig(driveMode) {
    return this.spec.driveModes[driveMode] || this.spec.driveModes.ZAP;
  }

  getTerrainConfig(variantCfg, terrainMode) {
    if (!variantCfg.hasTransferCase) {
      return this.spec.terrainModes['2H_NORMAL'];
    }
    return this.spec.terrainModes[terrainMode] || this.spec.terrainModes['2H_NORMAL'];
  }

  getSurfaceFriction(variantCfg, terrainMode, activeFaults = []) {
    const tCfg = this.getTerrainConfig(variantCfg, terrainMode);
    if (activeFaults.includes('split_mu_surface')) {
      // Split-mu test surface: icy left side, high-grip right side
      return { muFL: 0.15, muFR: 0.90, muRL: 0.15, muRR: 0.90 };
    }
    const mu = tCfg.mu;
    return { muFL: mu, muFR: mu, muRL: mu, muRR: mu };
  }
}
