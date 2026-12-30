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
    // Spread TDM bots across distinct enemy targets & battlefield landmarks instead of swamping one soldier!
    const enemies = engine.soldiers.filter((o) => o.alive && o.team !== soldier.team);
    if (!enemies.length) return new THREE.Vector3(0, 0, 0);

    // Every 4th bot creatively contests high-value landmarks/structures to control flanks
    if (soldier.id % 4 === 0 && engine.terrain?.structureSites?.length) {
      const sites = engine.terrain.structureSites.filter((st) => st.plan !== 'armory');
      if (sites.length) {
        const site = sites[Math.floor((soldier.id + Math.floor((engine.elapsed || 0) / 22)) % sites.length)];
        const dSite = Math.hypot(soldier.position.x - site.x, soldier.position.z - site.z);
        if (dSite > 14) return new THREE.Vector3(site.x, site.y, site.z);
      }
    }

    // Score enemies with strong per-bot diversity + armor threat priority
    let best = null;
    let bestScore = Infinity;
    for (const other of enemies) {
      const d = soldier.position.distanceTo(other.position);
      const armorBonus = other.vehicle?.type === 'tank' ? -45 : 0;
      const spreadBias = ((soldier.id * 17 + other.id * 31) % 37) * 1.4;
      const score = d + armorBonus + spreadBias;
      if (score < bestScore) {
        bestScore = score;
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
