import * as THREE from 'three';

/**
 * Intentionally charming, slightly goofy / dumb bot AI:
 * - Follows active game mode objectives (CTF flags, TDM fights)
 * - Wanders slightly, has imperfect wobbly aim, occasional jumps & grenades
 * - Jumps into the back of friendly Jeeps to spin around and shoot!
 * - If the player hops into the rear gunner seat of a driverless Jeep,
 *   a nearby friendly bot runs over to chauffeur them toward the objective!
 */
export class BotAI {
  constructor(soldier) {
    this.soldier = soldier;
    this.thinkTimer = Math.random() * 0.6;
    this.wanderAngle = (Math.random() - 0.5) * 0.8;
    this.targetEnemy = null;
    this.objectivePos = new THREE.Vector3();
    this.fireBurstTimer = 0;
    this.pauseBurstTimer = 0;
    this.jumpCooldown = 1.5 + Math.random() * 2;
    this.aimNoise = new THREE.Vector3();
    this.shopTimer = 4 + Math.random() * 6;
    this.jeepDesire = Math.random() < 0.45;
  }

  update(dt, engine) {
    const s = this.soldier;
    if (!s.alive) return;

    this.thinkTimer -= dt;
    this.jumpCooldown -= dt;
    this.shopTimer -= dt;

    // Bots occasionally spend earned points on cooler guns
    if (this.shopTimer <= 0) {
      this.shopTimer = 6 + Math.random() * 6;
      if (s.points >= 350 && !s.unlockedWeapons.has('grenade_launcher') && Math.random() < 0.45) {
        s.buyWeapon('grenade_launcher');
      } else if (s.points >= 200 && !s.unlockedWeapons.has('shotgun') && Math.random() < 0.4) {
        s.buyWeapon('shotgun');
      } else if (s.points >= 150 && !s.unlockedWeapons.has('smg') && Math.random() < 0.55) {
        s.buyWeapon('smg');
      }
    }

    if (this.thinkTimer <= 0) {
      this.thinkTimer = 0.45 + Math.random() * 0.45; // sluggish, dumb reaction cadence
      this.wanderAngle = (Math.random() - 0.5) * 0.7;
      this.aimNoise.set(
        (Math.random() - 0.5) * 3.4,
        (Math.random() - 0.5) * 2.2,
        (Math.random() - 0.5) * 3.4
      );
      this._pickEnemy(engine);
      this._pickObjective(engine);
    }

    // Check vehicle behaviors
    if (s.vehicle && s.vehicle.type === 'jeep') {
      this._updateInJeep(dt, engine);
      return;
    }

    // Try boarding a friendly jeep if nearby & useful
    if (!s.carryingFlag) {
      const jeepAction = this._considerJeep(engine);
      if (jeepAction) {
        const toJeep = new THREE.Vector3().subVectors(jeepAction.jeep.position, s.position);
        const dist = Math.hypot(toJeep.x, toJeep.z);
        if (dist < 4.8) {
          jeepAction.jeep.addOccupant(s, jeepAction.preferDriver);
          return;
        }
        // Run toward the jeep!
        this._moveToward(dt, jeepAction.jeep.position, engine, true);
        return;
      }
    }

    // On-foot dumb combat & movement
    const hasEnemy = this.targetEnemy && this.targetEnemy.alive;
    const enemyDist = hasEnemy ? s.position.distanceTo(this.targetEnemy.position) : 999;

    // Move toward objective (with goofy wander)
    const moveTarget =
      hasEnemy && enemyDist < 22 && !s.carryingFlag ? this.targetEnemy.position : this.objectivePos;

    const moveInput = this._computeMoveInput(moveTarget, hasEnemy && enemyDist < 14);
    s.update(dt, moveInput, engine.terrain, engine);

    // Face & shoot enemy if within sight range
    if (hasEnemy && enemyDist < 58) {
      const aimPos = this.targetEnemy.position.clone();
      aimPos.y += this.targetEnemy.modelDef.height * 0.55;
      aimPos.addScaledVector(this.aimNoise, Math.min(1.5, enemyDist / 26));

      const toEnemy = new THREE.Vector3().subVectors(aimPos, s.position);
      const desiredYaw = Math.atan2(toEnemy.x, toEnemy.z);
      s.yaw = this._lerpAngle(s.yaw, desiredYaw, Math.min(1, dt * 5.5));
      s.pitch = Math.max(-0.5, Math.min(0.5, Math.atan2(toEnemy.y, Math.hypot(toEnemy.x, toEnemy.z))));

      this._tryDumbFire(dt, aimPos, enemyDist, engine);
    } else {
      // Face movement direction
      if (Math.hypot(moveInput.x, moveInput.z) > 0.1) {
        const moveYaw = Math.atan2(moveInput.x, moveInput.z);
        s.yaw = this._lerpAngle(s.yaw, moveYaw, Math.min(1, dt * 6));
      }
      s.pitch *= Math.max(0, 1 - dt * 5);
    }
  }

  _updateInJeep(dt, engine) {
    const s = this.soldier;
    const jeep = s.vehicle;
    s.update(dt, { x: 0, z: 0, jump: false, sprint: false }, engine.terrain, engine);

    if (s.seatIndex === 0) {
      // Bot driving Jeep toward objective!
      const toObj = new THREE.Vector3().subVectors(this.objectivePos, jeep.position);
      const dist = Math.hypot(toObj.x, toObj.z);

      // Exit if reached enemy flag/base and player isn't riding gunner
      const playerInBack = jeep.occupants.some((o, idx) => idx > 0 && o && o.isPlayer);
      if (dist < 10 && !playerInBack) {
        jeep.removeOccupant(s);
        return;
      }

      const desiredYaw = Math.atan2(toObj.x, toObj.z);
      let angleDiff = desiredYaw - jeep.yaw;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

      const steer = Math.max(-1, Math.min(1, angleDiff * 1.4));
      const throttle = dist < 12 ? 0.35 : Math.abs(angleDiff) > 1.4 ? -0.4 : 0.85;
      jeep.setDriveInput(throttle, steer, false);
    } else {
      // Bot in rear bed: SPIN AROUND 360° AND SHOOT ENEMIES!
      const hasEnemy = this.targetEnemy && this.targetEnemy.alive;
      if (hasEnemy && s.position.distanceTo(this.targetEnemy.position) < 68) {
        const aimPos = this.targetEnemy.position.clone();
        aimPos.y += this.targetEnemy.modelDef.height * 0.55;
        aimPos.addScaledVector(this.aimNoise, 0.85);
        const toEnemy = new THREE.Vector3().subVectors(aimPos, s.position);
        const desiredYaw = Math.atan2(toEnemy.x, toEnemy.z);
        s.yaw = this._lerpAngle(s.yaw, desiredYaw, Math.min(1, dt * 8));
        this._tryDumbFire(dt, aimPos, s.position.distanceTo(aimPos), engine);
      } else {
        // Look around excitedly in the back of the jeep
        s.yaw += dt * 1.1;
      }

      // If jeep is abandoned without a driver and player isn't in it, hop out after a bit
      if (!jeep.occupants[0] && !jeep.occupants.some((o) => o && o.isPlayer) && Math.random() < dt * 0.4) {
        jeep.removeOccupant(s);
      }
    }
  }

  _considerJeep(engine) {
    const s = this.soldier;
    for (const v of engine.vehicles) {
      if (v.type !== 'jeep' || !v.alive) continue;
      if (v.hasEnemyOccupant(s.team)) continue;
      const dist = s.position.distanceTo(v.position);

      // Priority 1: Player is sitting in the rear bed waiting for a chauffeur!
      const playerInRear = v.occupants.some((o, idx) => idx > 0 && o && o.isPlayer && o.team === s.team);
      if (playerInRear && !v.occupants[0] && dist < 55) {
        return { jeep: v, preferDriver: true };
      }

      // Priority 2: Friendly driver (like the player!) is driving nearby -> hop in the back to spin & shoot!
      const friendlyDriver = v.occupants[0] && v.occupants[0].team === s.team;
      if (friendlyDriver && v.hasOpenRearSeat() && dist < 24) {
        return { jeep: v, preferDriver: false };
      }

      // Priority 3: Team jeep sitting at base & bot feels like driving
      if (this.jeepDesire && v.team === s.team && !v.occupants[0] && dist < 22) {
        return { jeep: v, preferDriver: true };
      }
    }
    return null;
  }

  _pickEnemy(engine) {
    const s = this.soldier;
    let best = null;
    let bestScore = Infinity;
    for (const other of engine.soldiers) {
      if (!other.alive || other.team === s.team) continue;
      const d = s.position.distanceTo(other.position);
      if (d > 75) continue;
      // Slight bias toward flag carriers, otherwise closest
      const score = d - (other.carryingFlag ? 16 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = other;
      }
    }
    this.targetEnemy = best;
  }

  _pickObjective(engine) {
    if (engine.mode && typeof engine.mode.getBotObjective === 'function') {
      const pos = engine.mode.getBotObjective(this.soldier, engine);
      if (pos) {
        this.objectivePos.copy(pos);
        return;
      }
    }
    // Fallback: enemy base
    const fallback = this.soldier.team === 'blue' ? engine.terrain.redBase : engine.terrain.blueBase;
    this.objectivePos.copy(fallback);
  }

  _computeMoveInput(target, strafeMode) {
    const s = this.soldier;
    const dx = target.x - s.position.x;
    const dz = target.z - s.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 2.2) {
      return { x: 0, z: 0, jump: false, sprint: false };
    }

    let angle = Math.atan2(dx, dz) + this.wanderAngle * 0.45;
    if (strafeMode) {
      angle += Math.sin(s.animPhase * 0.4) * 1.1;
    }

    let jump = false;
    if (this.jumpCooldown <= 0 && Math.random() < 0.08) {
      jump = true;
      this.jumpCooldown = 2.0 + Math.random() * 3.0;
    }

    return {
      x: Math.sin(angle),
      z: Math.cos(angle),
      jump,
      sprint: dist > 18 || Boolean(s.carryingFlag),
    };
  }

  _moveToward(dt, target, engine, sprint) {
    const s = this.soldier;
    const dx = target.x - s.position.x;
    const dz = target.z - s.position.z;
    const dist = Math.hypot(dx, dz) || 1;
    const input = { x: dx / dist, z: dz / dist, jump: false, sprint };
    s.update(dt, input, engine.terrain, engine);
    s.yaw = this._lerpAngle(s.yaw, Math.atan2(dx, dz), Math.min(1, dt * 7));
  }

  _tryDumbFire(dt, aimPos, dist, engine) {
    const s = this.soldier;
    if (this.pauseBurstTimer > 0) {
      this.pauseBurstTimer -= dt;
      return;
    }

    // Occasional goofy grenade toss at medium range
    if (dist > 14 && dist < 34 && s.grenades > 0 && Math.random() < dt * 0.12) {
      const dir = new THREE.Vector3().subVectors(aimPos, s.position).normalize();
      s.throwGrenade(dir, engine);
      return;
    }

    // Burst fire with intentional pauses & extra dumb spread
    if (this.fireBurstTimer <= 0) {
      this.fireBurstTimer = 0.45 + Math.random() * 0.65;
      this.pauseBurstTimer = 0.55 + Math.random() * 0.8;
    }
    this.fireBurstTimer -= dt;
    s.fireAt(aimPos, engine, false, 0.065);
  }

  _lerpAngle(a, b, t) {
    let diff = b - a;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }
}
