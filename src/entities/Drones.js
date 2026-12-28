import * as THREE from 'three';

function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * SINGLE-USE 1ST-PERSON FPV STRIKE DRONES
 * =======================================
 * - Purchasable in the Point Shop (275 PTS, single-use)
 * - Operator stays in place while piloting in 1st-person FPV goggle view
 * - Shootable mid-air (35 HP, awards +75 PTS on intercept!)
 * - Used by both the player ([Q]) and enemy/ally bots!
 */
export class DroneManager {
  constructor(scene) {
    this.scene = scene;
    this.drones = [];

    // Shared drone geometries & materials (zero GPU leaks!)
    this._armGeo = new THREE.BoxGeometry(0.92, 0.04, 0.07);
    this._bodyGeo = new THREE.BoxGeometry(0.28, 0.14, 0.36);
    this._warheadGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.38, 8).rotateX(Math.PI / 2);
    this._rotorGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.02, 10);
    this._ledGeo = new THREE.SphereGeometry(0.07, 6, 6);

    this._frameMat = new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.5, metalness: 0.45 });
    this._warheadMat = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.65 });
    this._rotorMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.55 });
    this._blueLedMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    this._redLedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  }

  launchDrone(operator, yaw, pitch, isBotControlled = false) {
    if (!operator || !operator.alive || operator.activeDrone) return null;

    const startPos = operator.getEyeWorldPosition(new THREE.Vector3());
    startPos.x += Math.sin(yaw) * 1.3;
    startPos.y += 0.65;
    startPos.z += Math.cos(yaw) * 1.3;

    const group = new THREE.Group();
    const arm1 = new THREE.Mesh(this._armGeo, this._frameMat);
    arm1.rotation.y = Math.PI / 4;
    const arm2 = new THREE.Mesh(this._armGeo, this._frameMat);
    arm2.rotation.y = -Math.PI / 4;
    const body = new THREE.Mesh(this._bodyGeo, this._frameMat);
    const warhead = new THREE.Mesh(this._warheadGeo, this._warheadMat);
    warhead.position.set(0, -0.12, 0.04);
    const led = new THREE.Mesh(this._ledGeo, operator.team === 'blue' ? this._blueLedMat : this._redLedMat);
    led.position.set(0, 0.12, 0);

    const rotors = [];
    for (const [rx, rz] of [[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]]) {
      const r = new THREE.Mesh(this._rotorGeo, this._rotorMat);
      r.position.set(rx, 0.05, rz);
      group.add(r);
      rotors.push(r);
    }

    group.add(arm1, arm2, body, warhead, led);
    group.position.copy(startPos);
    this.scene.add(group);

    const drone = {
      operator,
      team: operator.team,
      isBotControlled,
      position: startPos,
      velocity: new THREE.Vector3(Math.sin(yaw) * 12, 1.5, Math.cos(yaw) * 12),
      yaw,
      pitch: Math.max(-0.8, Math.min(0.8, pitch)),
      roll: 0,
      hp: 35,
      maxHp: 35,
      hitRadius: 0.95, // generous shootable sphere so players can shoot enemy drones down!
      battery: 26.0,
      maxBattery: 26.0,
      alive: true,
      mesh: group,
      rotors,
      inputForward: 0,
      inputStrafe: 0,
      inputLift: 0,
      botTarget: null,
    };

    operator.activeDrone = drone;
    this.drones.push(drone);
    return drone;
  }

  applyPlayerLook(drone, dx, dy, lookMult = 1.0) {
    if (!drone || !drone.alive) return;
    const sens = 0.0022 * lookMult;
    drone.yaw -= dx * sens;
    drone.pitch -= dy * sens;
    drone.pitch = Math.max(-1.25, Math.min(1.15, drone.pitch));
  }

  getForward(drone, out = new THREE.Vector3()) {
    out.set(
      Math.sin(drone.yaw) * Math.cos(drone.pitch),
      Math.sin(drone.pitch),
      Math.cos(drone.yaw) * Math.cos(drone.pitch)
    ).normalize();
    return out;
  }

  damageDrone(drone, amount, attacker, weaponName, engine) {
    if (!drone || !drone.alive) return;
    drone.hp -= amount;
    if (attacker && attacker.isPlayer) {
      engine.sound.playHit(drone.hp <= 0, false);
      engine.hud.showHitmarker('hp');
    }
    if (drone.hp <= 0) {
      this._destroyDrone(drone, engine, false, attacker, weaponName);
    }
  }

  detonateDrone(drone, engine) {
    if (!drone || !drone.alive) return;
    this._destroyDrone(drone, engine, true, drone.operator, 'FPV Drone');
  }

  _destroyDrone(drone, engine, warheadDetonated, killer, weaponName) {
    if (!drone.alive) return;
    drone.alive = false;

    if (drone.operator && drone.operator.activeDrone === drone) {
      drone.operator.activeDrone = null;
      if (drone.operator.isPlayer) {
        engine.cameraRig.yaw = drone.operator.yaw;
        engine.cameraRig.pitch = -0.1;
      }
    }

    if (drone.mesh && drone.mesh.parent) {
      drone.mesh.parent.remove(drone.mesh);
    }

    if (warheadDetonated) {
      // Massive FPV warhead detonation!
      const blastRadius = 10.5;
      const blastDamage = 122;
      engine.effects.spawnExplosion(drone.position, blastRadius, 0xff7b29);
      if (engine.player) {
        const dist = drone.position.distanceTo(engine.player.position);
        if (dist < 145) engine.sound.playExplosion(0.55 * (1 - dist / 145));
        if (dist < 26) engine.cameraRig.addShake(0.65 * (1 - dist / 26));
      }

      engine.terrain.damageObstaclesInRadius(drone.position, blastRadius, blastDamage, engine, drone.operator);

      for (const s of engine.soldiers) {
        if (!s.alive) continue;
        const isSelf = s === drone.operator;
        if (!isSelf && s.team === drone.team) continue;
        const center = new THREE.Vector3(s.position.x, s.position.y + s.getCurrentHeight() * 0.5, s.position.z);
        const dist = center.distanceTo(drone.position);
        if (dist <= blastRadius) {
          if (engine.terrain.structureBetween(drone.position, center)) continue;
          const falloff = 1 - (dist / blastRadius) * 0.7;
          const kb = center.sub(drone.position).normalize().multiplyScalar(14 * falloff);
          kb.y = Math.max(kb.y, 8 * falloff);
          s.takeDamage(blastDamage * falloff * (isSelf ? 0.35 : 1.0), drone.operator, 'FPV Strike Drone', kb, engine);
        }
      }

      for (const v of engine.vehicles) {
        if (!v.alive) continue;
        const center = v.getCenter();
        const dist = center.distanceTo(drone.position);
        if (dist <= blastRadius + v.hitRadius) {
          if (engine.terrain.structureBetween(drone.position, center)) continue;
          const falloff = Math.max(0.35, 1 - dist / (blastRadius + v.hitRadius));
          v.takeDamage(blastDamage * 1.35 * falloff, drone.operator, 'FPV Strike Drone', engine, true);
        }
      }
    } else {
      // Shot down mid-air!
      engine.effects.spawnExplosion(drone.position, 3.6, 0xfacc15);
      if (engine.player && drone.position.distanceTo(engine.player.position) < 90) {
        engine.sound.playExplosion(0.28);
      }
      if (killer && killer.team !== drone.team) {
        killer.points += 75;
        if (killer.isPlayer) {
          engine.hud.showBanner('SHOT DOWN ENEMY FPV DRONE! (+75 PTS)', 2.0);
        }
        engine.hud.addKillFeed(killer.name, killer.team, `${drone.team.toUpperCase()} FPV Drone`, drone.team, weaponName || 'Intercept');
      }
    }
  }

  update(dt, engine) {
    const { terrain, soldiers, vehicles } = engine;
    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();
    const previous = new THREE.Vector3();

    for (let i = this.drones.length - 1; i >= 0; i--) {
      const d = this.drones[i];
      if (!d.alive) {
        this.drones.splice(i, 1);
        continue;
      }

      // If operator died while flying FPV drone, lose link immediately!
      if (!d.operator || !d.operator.alive) {
        this._destroyDrone(d, engine, false, null, 'Lost Link');
        this.drones.splice(i, 1);
        continue;
      }

      d.battery -= dt;
      if (d.battery <= 0) {
        this._destroyDrone(d, engine, true, d.operator, 'FPV Drone');
        this.drones.splice(i, 1);
        continue;
      }

      // Bot FPV Drone guidance!
      if (d.isBotControlled) {
        this._steerBotDrone(d, dt, engine);
      }

      // Smooth responsive 3D quadcopter flight physics
      this.getForward(d, fwd);
      right.set(-Math.cos(d.yaw), 0, Math.sin(d.yaw)).normalize();

      const cruiseSpeed = d.isBotControlled ? 24 : 30;
      const desiredVx = (fwd.x * d.inputForward + right.x * d.inputStrafe) * cruiseSpeed;
      const desiredVz = (fwd.z * d.inputForward + right.z * d.inputStrafe) * cruiseSpeed;
      const desiredVy = fwd.y * d.inputForward * cruiseSpeed + d.inputLift * 16;

      d.velocity.x = damp(d.velocity.x, desiredVx, 5.2, dt);
      d.velocity.y = damp(d.velocity.y, desiredVy, 5.2, dt);
      d.velocity.z = damp(d.velocity.z, desiredVz, 5.2, dt);

      previous.copy(d.position);
      d.position.addScaledVector(d.velocity, dt);
      terrain.clampToWorld(d.position, 6);
      const structure = terrain.structureBetween(previous, d.position, d.hitRadius * 0.35);
      if (structure) {
        const delta = d.position.sub(previous);
        delta.setLength(Math.max(0, structure.distance - 0.05)).add(previous);
      }

      // Visual mesh (hide own mesh when player is viewing 1st-person FPV camera!)
      const isPlayerView = Boolean(d.operator.isPlayer);
      d.mesh.visible = !isPlayerView;
      d.mesh.position.copy(d.position);
      d.mesh.rotation.order = 'YXZ';
      d.mesh.rotation.y = d.yaw;
      d.mesh.rotation.x = -d.pitch * 0.5 + d.inputForward * 0.25;
      d.roll = damp(d.roll, d.inputStrafe * 0.35, 8, dt);
      d.mesh.rotation.z = d.roll;

      for (const r of d.rotors) r.rotation.y += dt * 48;

      // Audible FPV drone buzz when flying near the player (so you can hear enemy drones diving at you!)
      if (engine.player) {
        const listenerPos = engine.player.activeDrone ? engine.player.activeDrone.position : engine.player.position;
        const dist = d.position.distanceTo(listenerPos);
        if (isPlayerView) {
          engine.sound.playDroneBuzz(0.08);
        } else if (dist < 48) {
          engine.sound.playDroneBuzz(0.18 * (1 - dist / 48));
        }
      }

      // Impact detection (terrain, obstacles, enemy soldiers, enemy vehicles!)
      let impacted = false;
      const groundY = terrain.getHeight(d.position.x, d.position.z) + 0.35;
      if (structure || d.position.y <= groundY || terrain.hitsObstacle(d.position)) {
        impacted = true;
      }

      if (!impacted) {
        for (const s of soldiers) {
          if (!s.alive || s === d.operator || s.team === d.team) continue;
          const sc = new THREE.Vector3(s.position.x, s.position.y + s.getCurrentHeight() * 0.5, s.position.z);
          if (d.position.distanceTo(sc) < s.modelDef.radius + 1.1) {
            impacted = true;
            break;
          }
        }
      }

      if (!impacted) {
        for (const v of vehicles) {
          if (!v.alive) continue;
          if (v.occupants.some((o) => o && o.team === d.team)) continue;
          if (!v.occupants.some(Boolean) && v.team === d.team) continue;
          if (d.position.distanceTo(v.getCenter()) < v.hitRadius + 0.9) {
            impacted = true;
            break;
          }
        }
      }

      d.inputForward = 0;
      d.inputStrafe = 0;
      d.inputLift = 0;

      if (impacted) {
        this._destroyDrone(d, engine, true, d.operator, 'FPV Strike Drone');
        this.drones.splice(i, 1);
      }
    }
  }

  _steerBotDrone(d, dt, engine) {
    // Pick the nearest living enemy.
    if (!d.botTarget || !d.botTarget.alive) {
      let best = null;
      let bestDist = 260;
      for (const s of engine.soldiers) {
        if (!s.alive || s.team === d.team) continue;
        const dist = d.position.distanceTo(s.position);
        if (dist < bestDist) {
          bestDist = dist;
          best = s;
        }
      }
      d.botTarget = best;
    }

    if (!d.botTarget) {
      d.inputForward = 0.6;
      return;
    }

    const targetPos = d.botTarget.position.clone();
    const horizDist = Math.hypot(targetPos.x - d.position.x, targetPos.z - d.position.z);
    // Cruise high at 14m above ground until close, then dive aggressively onto the target!
    const groundY = engine.terrain.getHeight(d.position.x, d.position.z);
    targetPos.y = horizDist > 26 ? Math.max(targetPos.y + 12, groundY + 14) : targetPos.y + 0.9;

    const to = new THREE.Vector3().subVectors(targetPos, d.position);
    const desiredYaw = Math.atan2(to.x, to.z);
    const desiredPitch = Math.max(-1.0, Math.min(0.8, Math.atan2(to.y, Math.max(0.5, Math.hypot(to.x, to.z)))));

    let yDiff = desiredYaw - d.yaw;
    while (yDiff > Math.PI) yDiff -= Math.PI * 2;
    while (yDiff < -Math.PI) yDiff += Math.PI * 2;
    d.yaw += yDiff * Math.min(1, dt * 4.2);
    d.pitch += (desiredPitch - d.pitch) * Math.min(1, dt * 4.2);
    d.inputForward = 1.0;
  }

  clear() {
    for (const d of this.drones) {
      if (d.operator) d.operator.activeDrone = null;
      if (d.mesh && d.mesh.parent) d.mesh.parent.remove(d.mesh);
    }
    this.drones.length = 0;
  }
}
