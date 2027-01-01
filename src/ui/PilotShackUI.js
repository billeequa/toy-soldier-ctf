import { DELTA_DRONE_COST } from '../entities/Drones.js';

export class PilotShackUI {
  constructor(engine) {
    this.engine = engine;
    this.overlay = document.getElementById('pilot-shack-overlay');
    this.deltaBtn = document.getElementById('btn-launch-delta');
    this.deltaStatus = document.getElementById('delta-shack-status');

    this.deltaBtn?.addEventListener('click', () => {
      engine.launchFromPilotShack('delta_kamikaze');
    });
    document.getElementById('btn-close-pilot-shack')?.addEventListener('click', () => {
      engine.closePilotShack();
    });
  }

  open(team) {
    if (!this.overlay) return;
    this._updateUI(team);
    this.overlay.classList.remove('hidden');
  }

  close() {
    this.overlay?.classList.add('hidden');
  }

  _updateUI(team = this.engine.player?.team || 'blue') {
    const drones = this.engine.drones;
    const deltaCd = drones?.deltaCooldown?.[team] ?? 0;
    const pts = this.engine.player?.points ?? 0;
    const canAfford = pts >= DELTA_DRONE_COST;

    if (this.deltaBtn) {
      this.deltaBtn.disabled = deltaCd > 0 || !canAfford;
      this.deltaBtn.textContent = deltaCd > 0
        ? `PREPARING (${Math.ceil(deltaCd)}s)`
        : canAfford
          ? `BUY & LAUNCH DELTA-WING (${DELTA_DRONE_COST} PTS)`
          : `NEED ${DELTA_DRONE_COST} PTS`;
    }
    if (this.deltaStatus) {
      this.deltaStatus.textContent = deltaCd > 0
        ? `Launch rail reloading: ${deltaCd.toFixed(1)}s`
        : `Pusher-prop fixed-wing kamikaze · Heavy anti-armor warhead · Costs ${DELTA_DRONE_COST} PTS`;
    }
  }
}
