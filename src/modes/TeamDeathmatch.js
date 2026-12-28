import * as THREE from '#three';
import { BaseMode } from './BaseMode.js';

/**
 * Example 2nd pluggable game mode demonstrating how easy it is
 * to swap in completely different game rules using BaseMode.
 */
export class TeamDeathmatchMode extends BaseMode {
  constructor(engine, config = {}) {
    super(engine, { name: 'TEAM DEATHMATCH', killsToWin: 20, ...config });
  }

  onStart() {
    // Generous kill target scaled by team size (25 up to 200 for 20v20)
    const perTeam = this.engine.teamSize || 5;
    this.config.killsToWin = Math.max(25, perTeam * 10);
  }

  onSoldierKilled(victim, attacker) {
    if (this.winner) return;
    if (attacker && attacker.team !== victim.team) {
      this.scores[attacker.team]++;
      if (this.scores[attacker.team] >= this.config.killsToWin) {
        this.winner = attacker.team;
        this.engine.endMatch(attacker.team);
      }
    }
  }

  getBotObjective(soldier, engine) {
    // Head toward the rolling hill center or nearest enemy
    let best = null;
    let bestD = Infinity;
    for (const other of engine.soldiers) {
      if (!other.alive || other.team === soldier.team) continue;
      const d = soldier.position.distanceTo(other.position);
      if (d < bestD) {
        bestD = d;
        best = other;
      }
    }
    return best ? best.position : new THREE.Vector3(0, 0, 0);
  }

  getHUDStatus() {
    return {
      modeTitle: `TEAM DEATHMATCH (FIRST TO ${this.config.killsToWin})`,
      blueScore: this.scores.blue,
      redScore: this.scores.red,
      blueSub: `BLUE KILLS: ${this.scores.blue}/${this.config.killsToWin}`,
      redSub: `RED KILLS: ${this.scores.red}/${this.config.killsToWin}`,
      showFlags: true,
    };
  }
}
