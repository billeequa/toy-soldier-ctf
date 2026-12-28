/**
 * PLUGGABLE GAME MODE CONTRACT
 * ============================
 * Extend BaseMode to easily port in new game modes (King of the Hill, Domination,
 * Payload, Free-For-All, etc.) without modifying the core Engine, Soldier, or Vehicle code.
 */
export class BaseMode {
  constructor(engine, config = {}) {
    this.engine = engine;
    this.config = config;
    this.scores = { blue: 0, red: 0 };
    this.winner = null;
  }

  /** Called once when a match starts. Spawn mode props (flags, zones, etc.). */
  onStart() {}

  /** Called every frame while match is running. */
  onUpdate(_dt) {}

  /** Called when a soldier is eliminated. */
  onSoldierKilled(_victim, _attacker) {}

  /** Returns a THREE.Vector3 destination for a bot to pursue. */
  getBotObjective(_soldier, _engine) {
    return null;
  }

  /** Returns HUD status summary for top bar. */
  getHUDStatus() {
    return {
      modeTitle: this.config.name || 'GAME MODE',
      blueScore: this.scores.blue,
      redScore: this.scores.red,
      blueSub: '',
      redSub: '',
      showFlags: false,
    };
  }

  /** Optional extra markers for the radar minimap: [{ x, z, color, shape }] */
  getMinimapMarkers() {
    return [];
  }

  /** Optional live deployment sites and team tickets for the player. */
  getDeploymentState(_team) {
    return null;
  }

  /** Clean up mode-specific 3D objects when ending/restarting match. */
  dispose() {}
}
