import * as THREE from '#three';
import { BaseMode } from './BaseMode.js';

export class CaptureTheFlagMode extends BaseMode {
  constructor(engine, config = {}) {
    super(engine, { name: 'CAPTURE THE FLAG', capturesToWin: 3, ...config });
    this.flags = {};
    this._waveTime = 0;
  }

  onStart() {
    this.flags.blue = this._createFlag('blue', this.engine.terrain.blueBase, 0x3b82f6);
    this.flags.red = this._createFlag('red', this.engine.terrain.redBase, 0xef4444);
  }

  _createFlag(team, homePos, hexColor) {
    const group = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.6, roughness: 0.35 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.4, 8), poleMat);
    pole.position.y = 2.2;
    pole.castShadow = true;
    group.add(pole);

    const clothMat = new THREE.MeshStandardMaterial({
      userData: { surface: 'cloth' },
      color: hexColor,
      emissive: hexColor,
      emissiveIntensity: 0.22,
      roughness: 0.6,
      side: THREE.DoubleSide,
    });
    const cloth = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.15, 0.08), clothMat);
    cloth.position.set(1.0, 3.7, 0);
    cloth.castShadow = true;
    group.add(cloth);

    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    orb.position.y = 4.45;
    group.add(orb);

    const pos = homePos.clone();
    pos.y += 0.45;
    group.position.copy(pos);
    this.engine.scene.add(group);

    return {
      team,
      homePos: pos.clone(),
      position: pos.clone(),
      state: 'home', // 'home' | 'carried' | 'dropped'
      carrier: null,
      dropTimer: 0,
      mesh: group,
      cloth,
    };
  }

  onUpdate(dt) {
    if (this.winner) return;
    this._waveTime += dt;

    for (const flag of Object.values(this.flags)) {
      // Gentle waving animation
      flag.cloth.rotation.y = Math.sin(this._waveTime * 5.2) * 0.25;

      if (flag.state === 'carried') {
        if (!flag.carrier || !flag.carrier.alive) {
          this._dropFlag(flag);
        } else {
          flag.position.copy(flag.carrier.position);
        }
      } else if (flag.state === 'dropped') {
        flag.dropTimer -= dt;
        flag.mesh.position.y = flag.position.y + Math.sin(this._waveTime * 4) * 0.15;
        if (flag.dropTimer <= 0) {
          this._returnFlag(flag, null);
        }
      } else {
        flag.mesh.position.y = flag.homePos.y + Math.sin(this._waveTime * 2.8) * 0.1;
      }
    }

    // Check soldier interactions with flags
    for (const s of this.engine.soldiers) {
      if (!s.alive) continue;
      // Helicopter pilots must land and exit. Infantry and ground vehicle crews can capture flags.
      if (s.vehicle && s.vehicle.type === 'helicopter') continue;

      const enemyTeam = s.team === 'blue' ? 'red' : 'blue';
      const ownFlag = this.flags[s.team];
      const enemyFlag = this.flags[enemyTeam];

      // 1. Pick up enemy flag if home or dropped
      if (enemyFlag.state !== 'carried' && !s.carryingFlag) {
        if (this._flatDist(s.position, enemyFlag.position) < 3.4) {
          this._pickupFlag(enemyFlag, s);
        }
      }

      // 2. Return own dropped flag on touch
      if (ownFlag.state === 'dropped') {
        if (this._flatDist(s.position, ownFlag.position) < 3.4) {
          this._returnFlag(ownFlag, s);
        }
      }

      // 3. Score capture if carrying enemy flag back to own home pedestal while own flag is home
      if (s.carryingFlag === enemyFlag && ownFlag.state === 'home') {
        if (this._flatDist(s.position, ownFlag.homePos) < 4.5) {
          this._captureFlag(enemyFlag, s);
        }
      }
    }
  }

  onSoldierKilled(victim) {
    if (victim.carryingFlag) {
      this._dropFlag(victim.carryingFlag);
    }
  }

  _pickupFlag(flag, soldier) {
    flag.state = 'carried';
    flag.carrier = soldier;
    soldier.carryingFlag = flag;

    this.engine.scene.remove(flag.mesh);
    flag.mesh.position.set(0, 0, 0);
    flag.mesh.scale.setScalar(0.65);
    soldier.rig.flagMount.add(flag.mesh);

    soldier.points += 50;
    soldier.score += 50;
    this.engine.sound.playChime(true);
    this.engine.hud.showBanner(
      `${soldier.name} TOOK THE ${flag.team.toUpperCase()} FLAG!`,
      2.4
    );
  }

  _dropFlag(flag) {
    const carrier = flag.carrier;
    if (carrier) {
      if (carrier.rig) carrier.rig.flagMount.remove(flag.mesh);
      carrier.carryingFlag = null;
      flag.position.copy(carrier.position);
      flag.position.y = this.engine.terrain.getStandingHeight(flag.position.x, flag.position.z, flag.position.y) + 0.35;
    }
    flag.carrier = null;
    flag.state = 'dropped';
    flag.dropTimer = 20;

    flag.mesh.scale.setScalar(1);
    flag.mesh.position.copy(flag.position);
    this.engine.scene.add(flag.mesh);
    this.engine.hud.showBanner(`${flag.team.toUpperCase()} FLAG DROPPED!`, 1.8);
  }

  _returnFlag(flag, soldier) {
    if (flag.carrier && flag.carrier.rig) {
      flag.carrier.rig.flagMount.remove(flag.mesh);
      flag.carrier.carryingFlag = null;
    }
    flag.carrier = null;
    flag.state = 'home';
    flag.position.copy(flag.homePos);
    flag.mesh.scale.setScalar(1);
    flag.mesh.position.copy(flag.homePos);
    if (flag.mesh.parent !== this.engine.scene) {
      this.engine.scene.add(flag.mesh);
    }

    if (soldier) {
      soldier.points += 75;
      soldier.score += 75;
      this.engine.sound.playChime(true);
      this.engine.hud.showBanner(`${soldier.name} RETURNED ${flag.team.toUpperCase()} FLAG! (+75)`, 2.0);
    } else {
      this.engine.hud.showBanner(`${flag.team.toUpperCase()} FLAG RETURNED HOME`, 1.8);
    }
  }

  _captureFlag(enemyFlag, soldier) {
    this._returnFlag(enemyFlag, null);
    this.scores[soldier.team]++;
    soldier.points += 250;
    soldier.score += 250;
    soldier.objectivesCaptured++;
    this.engine.sound.playChime(true);
    this.engine.hud.showBanner(
      `${soldier.team.toUpperCase()} TEAM SCORES! (${soldier.name} +250 PTS)`,
      3.0
    );

    if (this.scores[soldier.team] >= this.config.capturesToWin) {
      this.winner = soldier.team;
      this.engine.endMatch(soldier.team);
    }
  }

  /** Three in five go for the flag, one holds the base and one fights in the middle. */
  isRunner(soldier) {
    if (soldier.carryingFlag) return true;
    return soldier.slot % 5 < 3 && this.flags[soldier.team === 'blue' ? 'red' : 'blue'].state !== 'carried';
  }

  /**
   * Fallen attackers rejoin at a rally post that moves with the front: the
   * furthest one their side holds with no enemy close by. Posts stop short of
   * the enemy base, and an overrun team falls back to its own.
   */
  getForwardSpawn(soldier) {
    if (soldier.slot % 5 === 3) return null;
    const { terrain, soldiers } = this.engine, side = soldier.team === 'blue' ? -1 : 1;
    for (const reach of [-.5, -.25, 0, .25, .45]) {
      const z = side * terrain.mapDef.baseZ * reach, x = terrain.groundLaneX(z) ?? 0;
      let held = reach === .45, overrun = false;
      for (const o of soldiers) {
        if (!o.alive || o === soldier) continue;
        const distance = Math.hypot(o.position.x - x, o.position.z - z);
        if (o.team !== soldier.team && distance < 50) { overrun = true; break; }
        if (o.team === soldier.team && !o.vehicle && distance < 60) held = true;
      }
      if (held && !overrun) return { x, z };
    }
    return null;
  }

  /** Attackers fan out over the road, the flank route and the footpath. */
  _approach(soldier, goal) {
    const { travelRoutes, mapDef } = this.engine.terrain;
    const lane = travelRoutes[soldier.slot % (mapDef.carrier ? travelRoutes.length : 3)]?.[0];
    const { x, z } = soldier.position, ahead = Math.sign(goal.z - z);
    if (!lane || Math.abs(goal.z - z) < 95) return goal;
    const next = lane.filter(p => (p[1] - z) * ahead > 14 && (goal.z - p[1]) * ahead > 0).sort((a, b) => Math.abs(a[1] - z) - Math.abs(b[1] - z))[0];
    return next ? new THREE.Vector3(next[0], next[2], next[1]) : goal;
  }

  getBotObjective(soldier) {
    const enemyTeam = soldier.team === 'blue' ? 'red' : 'blue';
    const ownFlag = this.flags[soldier.team];
    const enemyFlag = this.flags[enemyTeam];

    // Carrying enemy flag -> sprint home!
    if (soldier.carryingFlag) {
      return this._approach(soldier, ownFlag.homePos);
    }
    const carrier = enemyFlag.state === 'carried' ? enemyFlag.carrier : null;
    const escort = carrier && soldier.slot % 4 === 1;
    // A carrier cannot score while our own flag is out. Everyone but a small
    // escort hunts it, instead of the whole team waiting beside the carrier.
    if (ownFlag.state !== 'home' && (carrier ? !escort : soldier.slot % 2 === 0)) return ownFlag.position;
    if (escort) return carrier.position;
    if (carrier) {
      // The rest screen the run home by pressing the nearest opponent.
      let nearest = null, best = Infinity;
      for (const other of this.engine.soldiers) {
        if (!other.alive || other.team === soldier.team) continue;
        const distance = soldier.position.distanceToSquared(other.position);
        if (distance < best) { best = distance; nearest = other; }
      }
      return nearest?.position ?? carrier.position;
    }
    if (ownFlag.state === 'home' && soldier.slot % 5 === 3) {
      // Sentries walk a ring round their own flag.
      const angle = this._waveTime * .05 + soldier.slot * 2.4;
      return new THREE.Vector3(ownFlag.homePos.x + Math.cos(angle) * 17, ownFlag.homePos.y, ownFlag.homePos.z + Math.sin(angle) * 17);
    }
    return this._approach(soldier, enemyFlag.position);
  }

  getHUDStatus() {
    const fmt = (f) =>
      f.state === 'home' ? 'HOME' : f.state === 'carried' ? 'STOLEN!' : `DROPPED (${Math.ceil(f.dropTimer)}s)`;
    return {
      modeTitle: `CAPTURE THE FLAG (FIRST TO ${this.config.capturesToWin})`,
      blueScore: this.scores.blue,
      redScore: this.scores.red,
      blueSub: `BLUE FLAG: ${fmt(this.flags.blue)}`,
      redSub: `RED FLAG: ${fmt(this.flags.red)}`,
      showFlags: true,
    };
  }

  getMinimapMarkers() {
    return [
      { x: this.flags.blue.position.x, z: this.flags.blue.position.z, color: '#60a5fa', shape: 'flag', label: 'B' },
      { x: this.flags.red.position.x, z: this.flags.red.position.z, color: '#f87171', shape: 'flag', label: 'R' },
    ];
  }

  _flatDist(a, b) {
    if (this.engine.terrain.mapDef.carrier && Math.abs(a.y - b.y) > 3) return Infinity;
    return Math.hypot(a.x - b.x, a.z - b.z);
  }

  dispose() {
    for (const f of Object.values(this.flags)) {
      if (f.mesh && f.mesh.parent) f.mesh.parent.remove(f.mesh);
    }
  }
}
