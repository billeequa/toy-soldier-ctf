import { TeamDeathmatchMode } from './TeamDeathmatch.js';

export class HardcoreMode extends TeamDeathmatchMode {
  // Limited lives make every wound count.
  allowRecovery = false;

  onStart() {
    this.lives = this.engine.matchOptions.hardcoreLives;
  }

  onSoldierKilled(victim) {
    if (this.winner) return;
    victim.eliminated = victim.deaths >= this.lives;
    const opposition = this.engine.soldiers.filter(s => s.team === victim.team);
    if (opposition.every(s => s.eliminated)) {
      this.winner = victim.team === 'blue' ? 'red' : 'blue';
      this.engine.endMatch(this.winner);
    }
  }

  getHUDStatus() {
    const remaining = { blue: 0, red: 0 };
    for (const soldier of this.engine.soldiers) {
      remaining[soldier.team] += Math.max(0, this.lives - soldier.deaths);
    }
    return {
      modeTitle: 'HARDCORE',
      blueScore: remaining.blue,
      redScore: remaining.red,
      blueSub: 'BLUE LIVES',
      redSub: 'RED LIVES',
      showFlags: true,
    };
  }
}
