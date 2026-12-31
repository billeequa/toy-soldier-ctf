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
    const { terrain } = engine;
    const enemyBase = soldier.team === 'blue' ? terrain.redBase : terrain.blueBase;
    const sites = terrain.conquestPoints;
    if (!sites?.length) return enemyBase;
    // Patrol public map objectives; only perception can supply an enemy contact.
    const sign = soldier.team === 'blue' ? 1 : -1;
    const forward = sites.filter(site => (site.z - soldier.position.z) * sign > 12);
    if (!forward.length) return enemyBase;
    const site = forward.reduce((a, b) => (a.z - b.z) * sign < 0 ? a : b);
    return new THREE.Vector3(site.x, terrain.getStandingHeight(site.x, site.z), site.z);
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
