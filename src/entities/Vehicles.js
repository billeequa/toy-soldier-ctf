import { verticalCommand } from './Flight.js';
import { resolveChassis } from './VehicleContacts.js';
import { batchRigidParts } from '../world/RigidParts.js';
import { batchJoints } from '../world/JointBatch.js';
import { disposeModel } from '../world/disposeModel.js';
import * as THREE from '#three';
import { getMilitaryMetalTextures } from '../world/Textures.js';
import { bevelBox } from '../world/Shapes.js';
import { airfoilBlade, bentTube, builder, heavyGun, spindle } from './VehicleParts.js';
import { HelicopterStores, HELI_STORES, MINIGUN_AMMO } from './HelicopterStores.js';

const barGeometry = new THREE.PlaneGeometry();
const barColors = [0x101827, 0x54d788, 0x5cbaff, 0xff7849].map(color =>
  new THREE.MeshBasicMaterial({ color, toneMapped: false }));

const UP = new THREE.Vector3(0, 1, 0);
// Seconds a flooded ground vehicle lasts, with a crew and once they have left it.
export const FLOOD_LIMIT = 10, ABANDONED_FLOOD_LIMIT = 2.5;

// Tiered point rewards for destroying different enemy vehicle classes (more for tanks!)
export const VEHICLE_DESTROY_POINTS = Object.freeze({
  tank: 250,
  helicopter: 200,
  gunboat: 150,
  aa_truck: 125,
  jeep: 100,
});

const VEHICLE_KILL_NAMES = Object.freeze({
  tank: 'M60 Tank',
  helicopter: 'AH-1 Cobra',
  gunboat: 'PBR Gunboat',
  aa_truck: 'SAM Truck',
  jeep: 'Technical',
});

export function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function dampAngle(current, target, lambda, dt) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export class BaseVehicle {
  constructor({ id, type, team, spawnPos, spawnYaw, maxHp, maxArmor, hitRadius, seatCount, scene }) {
    this.id = id;
    this.type = type;
    this.team = team;
    this.scene = scene;
    this.spawnPos = spawnPos.clone();
    this.spawnYaw = spawnYaw;
    this.position = spawnPos.clone();
    this.velocity = new THREE.Vector3();
    this.yaw = spawnYaw;
    this.pitch = 0;
    this.roll = 0;

    this.maxHp = maxHp;
    this.hp = maxHp;
    this.maxArmor = maxArmor;
    this.armor = maxArmor;
    this.alive = true;
    this.hitRadius = hitRadius;
    this.occupants = new Array(seatCount).fill(null);

    this.mesh = new THREE.Group();
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.yaw;
    this.scene.add(this.mesh);
    this.drownTime = 0;
    this.emptyFlood = 0;
    this._ramCooldowns = new Map();
    this._teamColorBindings = [];
  }

  _finishModel() {
    const paint = new Set(this._teamColorBindings.map(entry => entry.material));
    const moving = new Set([this.minigunBarrel, this.barrel]);
    batchRigidParts(this.mesh, moving, paint);
    batchJoints(this.mesh);
  }

  _registerTeamMaterial(material, { neutral, blue, red }) {
    this._teamColorBindings.push({ material, neutral, blue, red });
    return material;
  }

  getOccupiedTeam() {
    for (let i = 0; i < this.occupants.length; i++) {
      if (this.occupants[i]) return this.occupants[i].team;
    }
    return null;
  }

  syncTeamVisuals() {
    const activeTeam = this.getOccupiedTeam();
    for (let i = 0; i < this._teamColorBindings.length; i++) {
      const b = this._teamColorBindings[i];
      b.material.color.setHex(activeTeam === 'blue' ? b.blue : activeTeam === 'red' ? b.red : b.neutral);
    }
  }

  _checkRoadkill(dt, engine, {
    minSpeed = 5.5,
    hitRadius = 2.6,
    baseDamage = 55,
    speedDamageMult = 4.5,
    weaponName = 'Vehicle Ram',
    extraPos = null,
    extraRadius = 2.1,
  } = {}) {
    for (const [id, cd] of this._ramCooldowns) {
      if (cd - dt <= 0) this._ramCooldowns.delete(id);
      else this._ramCooldowns.set(id, cd - dt);
    }
    const driver = this.occupants[0];
    const absSpd = Math.abs(this.speed ?? 0);
    if (!driver || absSpd < minSpeed) return;

    const sign = (this.speed ?? 0) >= 0 ? 1 : -1;
    const fx = Math.sin(this.yaw) * sign;
    const fz = Math.cos(this.yaw) * sign;

    for (const s of engine.soldiers) {
      if (!s.alive || s.vehicle || s.team === driver.team) continue;
      if (this._ramCooldowns.has(s.id)) continue;

      const dy = Math.abs(s.position.y - this.position.y);
      if (dy > 3.2) continue;

      const mainDist = Math.hypot(s.position.x - this.position.x, s.position.z - this.position.z);
      const hitMain = mainDist < hitRadius;
      const hitExtra = extraPos && Math.hypot(s.position.x - extraPos.x, s.position.z - extraPos.z) < extraRadius;
      if (!hitMain && !hitExtra) continue;

      this._ramCooldowns.set(s.id, 0.55);
      const dmg = Math.round(baseDamage + Math.max(0, absSpd - minSpeed) * speedDamageMult);
      const push = Math.min(20, 9 + absSpd * 0.65);
      const kb = new THREE.Vector3(fx * push, Math.min(11, 5.5 + absSpd * 0.25), fz * push);
      const impactPt = new THREE.Vector3(s.position.x, s.position.y + 0.95, s.position.z);
      s.takeDamage(dmg, driver, weaponName, kb, engine, impactPt, false);
      engine.effects.spawnImpact(impactPt, 0xd6d3c4, 6);
      engine.sound.playWorldImpact('metal', impactPt, 0.45, 70);
      if (driver.isPlayer) engine.cameraRig.addShake(0.18);
    }
  }

  getCenter() {
    return new THREE.Vector3(this.position.x, this.position.y + 1.5, this.position.z);
  }

  hasEnemyOccupant(team) {
    return this.occupants.some((o) => o && o.team !== team);
  }

  hasOpenSeat() {
    return this.occupants.some((o) => o === null);
  }

  hasOpenRearSeat() {
    for (let i = 1; i < this.occupants.length; i++) {
      if (this.occupants[i] === null) return true;
    }
    return false;
  }

  addOccupant(soldier, preferDriver = true) {
    if (!this.alive || !soldier.alive || soldier.vehicle) return false;
    if (this.hasEnemyOccupant(soldier.team)) return false;

    let seat = -1;
    if (preferDriver && this.occupants[0] === null) {
      seat = 0;
    } else {
      for (let i = 1; i < this.occupants.length; i++) {
        if (this.occupants[i] === null) {
          seat = i;
          break;
        }
      }
      if (seat === -1 && this.occupants[0] === null) {
        seat = 0;
      }
    }

    if (seat === -1) return false;
    this.occupants[seat] = soldier;
    soldier.vehicle = this;
    soldier.seatIndex = seat;
    soldier.parachuting = false;
    soldier.velocity.set(0, 0, 0);
    this.syncTeamVisuals();
    return true;
  }

  switchSeat(soldier) {
    if (soldier.vehicle !== this) return false;
    const cur = soldier.seatIndex;
    for (let offset = 1; offset < this.occupants.length; offset++) {
      const next = (cur + offset) % this.occupants.length;
      if (this.occupants[next] === null) {
        this.occupants[cur] = null;
        this.occupants[next] = soldier;
        soldier.seatIndex = next;
        return true;
      }
    }
    return false;
  }

  removeOccupant(soldier, engine = null) {
    if (soldier.vehicle !== this) return;
    const seat = soldier.seatIndex;
    if (seat >= 0 && this.occupants[seat] === soldier) {
      this.occupants[seat] = null;
    }
    soldier.vehicle = null;
    soldier.seatIndex = -1;
    const sideAngle = this.yaw + (seat === 0 ? Math.PI / 2 : -Math.PI / 2);
    soldier.position.set(
      this.position.x + Math.sin(sideAngle) * 3.1,
      this.position.y + 1.0,
      this.position.z + Math.cos(sideAngle) * 3.1
    );
    const waterY = engine?.terrain?.getWaterLevel?.() ?? null;
    if (waterY !== null && soldier.position.y < waterY - 0.55) {
      // Exiting a submerged vehicle (e.g. underwater tank) buoys the player cleanly up to the surface!
      soldier.velocity.set(0, 5.2, 0);
      soldier.isSwimming = true;
    } else {
      soldier.velocity.set(0, 3.5, 0);
    }
    soldier.onGround = false;
    if (soldier.rig) soldier.rig.root.visible = true;
    this.syncTeamVisuals();
  }

  updateHealthBar(camera, player) {
    const distance = camera.position.distanceTo(this.position);
    const visible = this.alive && this.mesh.visible && player?.vehicle !== this &&
      distance < 155 && (distance < 40 || this.hp < this.maxHp || this.armor < this.maxArmor || this.getOccupiedTeam());
    if (!visible) {
      if (this.healthBar) this.healthBar.visible = false;
      return;
    }
    if (!this.healthBar) {
      this.healthBar = new THREE.Group();
      this.healthBar.add(...barColors.slice(0, 3).map(mat => new THREE.Mesh(barGeometry, mat)));
      this.scene.add(this.healthBar);
    }
    const bar = this.healthBar;
    bar.visible = true;
    bar.position.copy(this.mesh.position);
    bar.position.y += this.type === 'helicopter' ? 4.6 : this.type === 'jeep' ? 3 : 4.1;
    bar.quaternion.copy(camera.quaternion);
    bar.scale.setScalar(Math.max(1, distance * 0.022));
    const [bg, hull, armor] = bar.children;
    bg.scale.set(2.14, 0.29, 1);
    const hp = THREE.MathUtils.clamp(this.hp / this.maxHp, 0, 1);
    hull.material = barColors[hp < 0.3 ? 3 : 1];
    hull.scale.set(2 * hp, 0.108, 1);
    hull.position.set(hp - 1, -0.05, 0.025);
    const shield = this.armor / (this.maxArmor || 1);
    armor.visible = shield > 0;
    armor.scale.set(2 * shield, 0.065, 1);
    armor.position.set(shield - 1, 0.057, 0.025);
  }

  takeDamage(amount, attacker, weaponName, engine, isExplosive = false, extra = null) {
    if (!this.alive) return;
    if (this.type === 'helicopter' && attacker?.team) {
      const heliTeam = this.occupants[0]?.team ?? this.team;
      if (attacker.team === heliTeam) return;
    }

    const oldHp = this.hp, oldArmor = this.armor;
    let remaining = amount;
    if (this.armor > 0) {
      const effective = isExplosive ? remaining : remaining * 0.55;
      const absorbed = Math.min(this.armor, effective);
      this.armor -= absorbed;
      remaining = Math.max(0, effective - absorbed);
    }

    if (remaining > 0) {
      this.hp -= remaining;
    }

    const lost = oldHp - Math.max(0, this.hp) + oldArmor - this.armor;
    if (lost > 0) {
      this.lastDamagedAt = engine?.elapsed ?? 0;
      this.recentDamage = (this.recentDamage || 0) + lost;
    }

    const playerInside = this.occupants.some((o) => o && o.isPlayer);
    if (playerInside) {
      if (!extra?.ricochet) engine.sound.playMetalClank(this.type === 'helicopter' ? 0.55 : 0.36);
      engine.hud.flashDamage(this.armor > 0 ? 'armor' : 'red');
      engine.cameraRig.addShake(this.type === 'helicopter' ? 0.16 : 0.22);
    } else if (this.type === 'helicopter') {
      engine.sound.playWorldImpact('metal', this.position, 0.26, 85);
    }

    if (attacker?.isPlayer) {
      const impactPos = extra?.impactPos ? extra.impactPos.clone() : this.getCenter().clone();
      if (!extra?.impactPos) impactPos.y += 0.8;
      engine.reportDamageFeedback(this, attacker, {
        amount: lost > 0 ? Math.max(1, lost) : 0, remaining, hitShield: oldArmor > 0,
        shieldBroke: oldArmor > 0 && this.armor <= 0, willDie: this.hp <= 0,
        impactPos, ricochet: Boolean(extra?.ricochet),
      });
    }

    if (this.hp <= 0) {
      this.destroy(attacker, weaponName, engine);
    }
  }

  destroy(attacker, weaponName, engine) {
    if (!this.alive) return;
    this.alive = false;
    this.hp = 0;
    this.armor = 0;
    this.mesh.visible = false;

    const isTank = this.type === 'tank';
    const airborne = this.type === 'helicopter' && this.position.y > engine.terrain.getVehicleHeight(this.position.x, this.position.z) + 1.5;
    const crewTeam = this.occupants[0]?.team ?? this.team;

    // Award tiered destruction points (more for tanks!) + 100pt cross-class Tank <-> Helicopter bonuses!
    if (attacker && attacker.team !== crewTeam) {
      let pts = VEHICLE_DESTROY_POINTS[this.type] ?? 100;
      const tankVsHeli = this.type === 'helicopter' &&
        (attacker.vehicle?.type === 'tank' || /tank cannon|tank machine gun|tank crush/i.test(weaponName || ''));
      const heliVsTank = this.type === 'tank' &&
        (attacker.vehicle?.type === 'helicopter' || /^(m134 minigun|bombs|rockets|strafing rockets|napalm|air-to-surface missiles|harm anti-radiation|air-to-air missiles)$/i.test(weaponName || ''));
      const bonus = (tankVsHeli || heliVsTank) ? 100 : 0;
      pts += bonus;
      attacker.points += pts;
      attacker.score += pts;
      attacker.vehiclesDestroyed++;
      if (this.type === 'tank') attacker.tanksDestroyed++;
      if (this.type === 'helicopter') attacker.helisDestroyed++;
      const vLabel = VEHICLE_KILL_NAMES[this.type] ?? this.type;
      if (attacker.isPlayer && engine?.hud) {
        const bonusTag = tankVsHeli ? ' · TANK VS HELI +100' : heliVsTank ? ' · HELI VS TANK +100' : '';
        engine.hud.showBanner(`${vLabel.toUpperCase()} DESTROYED  +${pts} PTS${bonusTag}`, bonus ? 2.6 : 2.0, 'kill');
      }
      engine?.hud?.addKillFeed?.(attacker.name, attacker.team, `${crewTeam.toUpperCase()} ${vLabel}`, crewTeam, weaponName || 'Destroyed');
    }

    const directTankShot = this.type === 'helicopter' && /tank cannon/i.test(weaponName || '');
    for (let i = 0; i < this.occupants.length; i++) {
      const occ = this.occupants[i];
      if (!occ) continue;
      this.removeOccupant(occ, engine);
      // Direct tank-round hits on a helicopter are an instant kill for the crew; other heli losses still let you parachute!
      const blastDmg = directTankShot
        ? occ.hp + occ.shield + 100
        : this.type === 'helicopter' ? 45 : isTank ? 85 : 65;
      occ.takeDamage(blastDmg, attacker, weaponName || `${this.type} Blast`, new THREE.Vector3(0, 6, 0), engine);
    }

    if (airborne) {
      this.falling = this.uncontrolled = this.mesh.visible = true;
      this.crashAttacker = attacker;
      this.crashTeam = crewTeam;
      const center = this.getCenter();
      engine.effects.spawnExplosion(center, 11.5, 0xff6b1a, 'helicopter');
      engine.sound.playWorldExplosion(center, 11.5);
      if (engine.player) {
        const dist = center.distanceTo(engine.player.position);
        if (dist < 56) engine.cameraRig.addShake(0.95 * (1 - dist / 56));
      }
      return;
    }
    this._wreck(engine, attacker, crewTeam);
  }

  /**
   * Water over the engine deck. The crew has FLOOD_LIMIT seconds to get out,
   * then it goes down with them. Empty vehicles are lost almost at once, so a
   * drowned tank never holds a place in the motor pool.
   */
  _updateFlooding(dt, engine, submerged) {
    if (!submerged) {
      this.drownTime = Math.max(0, this.drownTime - dt * 2);
      return false;
    }
    const before = this.drownTime, crewed = this.occupants.some(Boolean);
    this.drownTime += dt;
    if (this.drownTime >= FLOOD_LIMIT || !crewed && (this.emptyFlood = (this.emptyFlood ?? 0) + dt) >= ABANDONED_FLOOD_LIMIT) {
      this.sink(engine);
      return true;
    }
    if (crewed) {
      this.emptyFlood = 0;
      const left = Math.ceil(FLOOD_LIMIT - this.drownTime);
      if (this.drownTime > .7 && left !== Math.ceil(FLOOD_LIMIT - before) && this.occupants.some(o => o?.isPlayer))
        engine.hud.showBanner(`ENGINE FLOODED · [E] GET OUT · ${left}s`, 1.2);
    }
    return false;
  }

  /** Lost to the water: no fireball, but nobody still aboard gets out. */
  sink(engine) {
    this.alive = false;
    this.hp = this.armor = this.drownTime = this.emptyFlood = 0;
    for (const occupant of [...this.occupants]) {
      if (!occupant) continue;
      this.removeOccupant(occupant, engine);
      occupant.takeDamage(occupant.hp + occupant.shield + 100, null, 'Drowned', null, engine);
    }
    const surface = engine.terrain.getWaterLevel() ?? this.position.y;
    engine.effects.spawnSurfaceEffect({ x: this.position.x, y: surface, z: this.position.z }, 'water');
    engine.sound.playWorldImpact('water', this.position, .9, 90);
    engine.terrain.spawnVehicleHulk(this, engine);
    this.mesh.visible = false;
  }

  _wreck(engine, attacker, team) {
    this.mesh.visible = false;
    const center = this.getCenter();
    const tank = this.type === 'tank', heli = this.type === 'helicopter';
    if (tank && attacker) team = attacker.team;
    const dive = heli && this.diveCrash;
    this.diveCrash = false;
    const radius = dive ? 24 : tank ? 6.5 : heli ? 12 : 9.2;
    const fxRadius = tank ? 15.5 : heli ? Math.max(17, radius) : radius;
    if (dive) engine.terrain.damageObstaclesInRadius(center, radius, 440, engine, attacker);
    engine.terrain.craters.dig(this.position, radius);
    engine.effects.spawnExplosion(center, fxRadius, 0xff6b1a, this.type);
    engine.sound.playWorldExplosion(center, tank ? 11 : Math.max(radius, heli ? 14 : 0));
    if ((tank || heli) && engine.player) {
      const dist = center.distanceTo(engine.player.position);
      if (dist < 62) engine.cameraRig.addShake(1.1 * (1 - dist / 62));
    }
    if (tank || heli) {
      for (const s of engine.soldiers) {
        if (!s.alive || (!dive && s.team === team) || (s.vehicle?.type === 'tank' && s.seatIndex === 0)) continue;
        const point = s.getEyeWorldPosition();
        const d = point.distanceTo(center);
        if (d >= radius || engine.terrain.structureBetween(center, point)) continue;
        const force = 1 - .7 * d / radius;
        s.takeDamage((dive ? 430 : tank ? 100 : 150) * force, attacker, tank ? 'Tank Explosion' : 'Helicopter crash',
          point.sub(center).normalize().multiplyScalar(11 * force), engine);
      }
      for (const v of engine.vehicles) {
        if (v === this || !v.alive || (!dive && (v.occupants[0]?.team ?? v.team) === team)) continue;
        const point = v.getCenter(), d = point.distanceTo(center);
        if (d < radius && !engine.terrain.structureBetween(center, point))
          v.takeDamage((dive ? 580 : 160) * (1 - d / radius), attacker, 'Wreck explosion', engine, true, dive);
      }
    }
    engine.terrain?.spawnVehicleHulk?.(this, engine);
  }

  respawn(terrain) {
    this.alive = true;
    this.drownTime = this.emptyFlood = 0;
    this.hp = this.maxHp;
    this.armor = this.maxArmor;
    this.position.copy(this.spawnPos);
    this.position.y = terrain.getVehicleHeight(this.spawnPos.x, this.spawnPos.z) + 0.35;
    this.velocity.set(0, 0, 0);
    this.yaw = this.spawnYaw;
    this.pitch = 0;
    this.roll = 0;
    this.mesh.visible = true;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.set(0, this.yaw, 0);
    this.syncTeamVisuals();
  }

  dispose() {
    this.healthBar?.removeFromParent();
    disposeModel(this.mesh);
  }
}

// Both armed pickups use the same four-wheel chassis and a separate bed mount.
export class PickupVehicle extends BaseVehicle {
  constructor({ id, team, spawnPos, spawnYaw, scene, type, maxHp, maxArmor }) {
    super({ id, type, team, spawnPos, spawnYaw, maxHp, maxArmor, hitRadius: 2.75, seatCount: 2, scene });
    this.speed = this.throttle = this.steer = this.smoothSteer = 0;
    this.brake = false;
    this.grounded = true;
    this.verticalVelocity = 0;
    this._prevFloor = null;
    this.maxWaterDepth = 1.15;
    this.waterDepth = 0;
    this.floodTimer = 0;
    this.stalled = false;
    this.floating = false;
    this.bobPhase = Math.random() * Math.PI * 2;
    this._smoothedNormal = new THREE.Vector3(0, 1, 0);
    this._normalTmp = new THREE.Vector3();
    this._yawQuat = new THREE.Quaternion();
    this._tiltQuat = new THREE.Quaternion();
    this._pitchQuat = new THREE.Quaternion();
    this.wheels = [];
    this.frontWheelPivots = [];
    this._buildPickupBody();
  }

  _buildPickupBody() {
    const textures = getMilitaryMetalTextures();
    const paint = this._registerTeamMaterial(new THREE.MeshStandardMaterial({
      color: 0x757a67, map: textures.map, roughness: 0.36, metalness: 0.36, envMapIntensity: 1.35,
    }), { neutral: 0x757a67, blue: 0x416d8c, red: 0x914d39 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x899197, roughness: 0.4, metalness: 0.68 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x22282b, roughness: 0.68, metalness: 0.33 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.94 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x263d4e, roughness: 0.12, metalness: 0.45, envMapIntensity: 1.55 });
    const headlights = new THREE.MeshBasicMaterial({ color: 0xfff5cc });
    const tailLights = new THREE.MeshBasicMaterial({ color: 0xbf3826 });
    const marker = new THREE.MeshBasicMaterial({ color: 0xc88030 });
    const box = (w, h, d, x, y, z, material) => {
      const mesh = new THREE.Mesh(bevelBox(w, h, d), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = material === paint || material === trim;
      mesh.receiveShadow = true;
      this.mesh.add(mesh);
      return mesh;
    };
    const sideProfile = (points, width, material, bevel = 0.055) => {
      const shape = new THREE.Shape();
      points.forEach(([z, y], i) => i ? shape.lineTo(z, y) : shape.moveTo(z, y));
      shape.closePath();
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: width, bevelEnabled: true, bevelSegments: 1, bevelThickness: bevel, bevelSize: bevel,
      }).rotateY(-Math.PI / 2).translate(width / 2, 0, 0);
      const panel = new THREE.Mesh(geometry, material);
      panel.castShadow = panel.receiveShadow = true;
      this.mesh.add(panel);
    };

    box(1.85, 0.28, 4.8, 0, 0.65, 0, trim);
    sideProfile([[-2.44, .76], [-2.44, 1.19], [-.51, 1.19], [-.51, 1.38], [1.18, 1.38],
      [2.32, 1.31], [2.56, 1.15], [2.56, .78]], 1.96, paint);
    sideProfile([[-.47, 1.22], [-.43, 2.13], [.68, 2.15], [1.24, 1.36], [1.19, 1.22]], 1.82, paint);
    const windshield = box(1.57, 0.67, 0.033, 0, 1.79, 1.02, glass);
    windshield.rotation.x = -.61;
    const rearWindow = box(1.50, 0.55, 0.035, 0, 1.81, -.47, glass);
    rearWindow.rotation.x = -.04;
    // Square single cab, rolled gutters, louvered grille and inset sealed beams.
    box(1.94, .09, 1.26, 0, 2.19, .105, paint);
    box(1.81, .075, 1.19, 0, 1.375, 1.83, paint).rotation.x = .055;
    box(1.97, .39, .08, 0, 1.105, 2.56, trim);
    box(1.04, .34, .07, 0, 1.095, 2.585, trim);
    box(1.97, .043, .08, 0, 1.29, 2.566, steel);
    box(.36, .145, .048, 0, .84, 2.74, trim);
    box(.18, .10, .035, 0, 1.09, 2.677, steel);
    for (let n = 0; n < 7; n++) box(.09, .045, 1.73, (n - 3) * .24, 1.243, -1.45, trim);
    const stripe = new THREE.MeshStandardMaterial({ color: 0xd7bd89, roughness: .54 });
    box(1.96, .12, .23, 0, .84, 2.61, steel);
    box(1.96, .13, .23, 0, .75, -2.48, steel);
    box(1.94, .40, .12, 0, 1.36, -2.39, paint);
    box(.55, .065, .06, 0, 1.40, -2.468, trim);
    for (let n = 0; n < 4; n++) box(.99, .026, .052, 0, .98 + n * .074, 2.628, steel);

    box(1.79, .095, .095, 0, 2.15, -.58, trim);
    const parts = builder(this.mesh);
    // Bull bar, winch, bonnet vents, wipers, snorkel, roof rack and lamps.
    for (const side of [-1, 1]) {
      parts.rod(trim, .035, [side * .56, .72, 2.72], [side * .5, 1.38, 2.8]);
      parts.rod(trim, .035, [side * .5, 1.38, 2.8], [side * .94, 1.26, 2.7]);
      parts.rod(trim, .035, [side * .94, 1.26, 2.7], [side * .96, .8, 2.66]);
      parts.put(new THREE.TorusGeometry(.05, .016, 6, 12), marker, side * .74, .8, 2.76);
      box(.34, .03, .3, side * .48, 1.435, 1.72, trim).rotation.x = .055;
      parts.rod(trim, .012, [side * .5, 1.5, 1.24], [side * .12, 1.66, 1.13], 5);
      parts.rod(trim, .02, [side * .82, 2.32, -.42], [side * .82, 2.32, .58], 6);
      for (const z of [-.4, .08, .56]) parts.rod(trim, .018, [side * .82, 2.22, z], [side * .82, 2.32, z], 6);
      for (const x of [.24, .62]) {
        parts.tube(trim, .085, .1, side * x, 2.33, .66, .095, 16);
        parts.tube(headlights, .075, .012, side * x, 2.33, .716, .075, 16);
      }
      // Door shut lines and a step.
      box(.02, .6, .02, side * 1.04, 1.1, .82, trim);
      box(.02, .02, 1.26, side * 1.04, .82, .19, trim);
    }
    for (const z of [-.4, .08, .56]) parts.rod(trim, .018, [-.82, 2.32, z], [.82, 2.32, z], 6);
    parts.rod(trim, .035, [-.5, 1.38, 2.8], [.5, 1.38, 2.8]);
    parts.put(new THREE.CylinderGeometry(.075, .075, .4, 14).rotateZ(Math.PI / 2), steel, 0, .84, 2.76);
    parts.rod(trim, .045, [.93, 1.42, 1.1], [.93, 1.5, 1.02], 10);
    parts.rod(trim, .045, [.93, 1.5, 1.02], [.93, 2.28, .62], 10);
    box(.13, .14, .16, .93, 2.32, .64, trim);
    // Spare wheel, bedroll and a jerrycan on the rack.
    const canvas = new THREE.MeshStandardMaterial({ userData: { surface: 'cloth' }, color: 0x77714f, roughness: .92 }), can = new THREE.MeshStandardMaterial({ color: 0x515a3c, roughness: .6 });
    parts.put(new THREE.TorusGeometry(.27, .1, 8, 22).rotateX(Math.PI / 2), rubber, -.3, 2.42, .02);
    parts.drum(steel, .19, .1, -.3, 2.42, .02);
    parts.put(new THREE.CapsuleGeometry(.1, .62, 4, 12).rotateX(Math.PI / 2), canvas, .28, 2.43, .06);
    for (const z of [-.16, .26]) parts.put(new THREE.TorusGeometry(.102, .012, 5, 16), trim, .28, 2.43, z);
    box(.17, .36, .28, .62, 2.5, .04, can);
    parts.rod(can, .015, [.62, 2.72, -.04], [.62, 2.72, .1], 6);
    parts.rod(trim, .009, [-.9, 1.4, -.5], [-.98, 3.5, -.72], 5);

    // Rounded shoulders, a dished steel rim with lugs, and staggered tread blocks.
    const lathe = points => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 24).rotateZ(Math.PI / 2);
    const tireGeo = lathe([[.29, -.15], [.42, -.17], [.475, -.145], [.488, -.08], [.488, .08], [.475, .145], [.42, .17], [.29, .15]]);
    const hubGeo = lathe([[0, -.1], [.13, -.12], [.22, -.09], [.27, -.16], [.3, -.165], [.3, .165], [.27, .16], [.22, .09], [.13, .12], [0, .1]]);
    const treadGeo = new THREE.BoxGeometry(.14, .036, .085);
    for (const side of [-1, 1]) {
      const sideWindow = new THREE.Shape();
      sideWindow.moveTo(-.27, 1.59);
      sideWindow.lineTo(-.28, 2.04);
      sideWindow.lineTo(.61, 2.04);
      sideWindow.lineTo(.93, 1.59);
      sideWindow.closePath();
      const pane = new THREE.Mesh(new THREE.ShapeGeometry(sideWindow).rotateY(-Math.PI / 2), glass);
      pane.geometry.translate(side * .976, 0, 0);
      pane.material.side = THREE.DoubleSide;
      this.mesh.add(pane);
      box(.051, .077, .23, side * 1.021, 1.45, -.14, steel);
      box(.27, .14, .31, side * 1.06, 1.68, .86, trim);
      box(.047, .39, 1.83, side * 1.00, 1.37, -1.45, paint);
      box(.099, .047, 1.91, side * 1.00, 1.59, -1.45, trim);
      box(.13, .08, 1.42, side * .96, .75, .34, trim);
      box(.41, .28, .05, side * .73, 1.105, 2.61, steel);
      box(.35, .21, .06, side * .73, 1.11, 2.63, headlights);
      box(.19, .07, .055, side * .78, .95, 2.63, marker);
      box(.055, .58, .08, side * .995, 1.82, -.33, trim);
      box(.045, .52, .038, side * .99, 1.81, .57, trim);
      box(.05, .085, 1.28, side * .974, 2.145, .10, trim);
      box(.026, .62, .027, side * 1.045, 1.11, -.44, trim);
      box(.035, .09, 1.5, side * 1.043, 1.15, .31, stripe);
      box(.035, .095, 1.88, side * 1.042, 1.265, -1.43, stripe).rotation.x = .12;
      box(.035, .038, 1.88, side * 1.043, 1.365, -1.43, steel).rotation.x = .12;
      box(.26, .052, 1.97, side * 1.083, .65, 0, steel);
      box(.085, .59, .09, side * .85, 1.87, -.58, trim);
      box(.31, .43, .047, side * 1.0, .46, -2.16, rubber);
      box(.125, .12, .052, side * .96, 1.12, 2.548, marker);
      box(.19, .23, .055, side * .87, 1.28, -2.471, tailLights);

      for (const axle of [1.58, -1.62]) {
        const arch = new THREE.Mesh(new THREE.TorusGeometry(.52, .052, 6, 16, Math.PI).rotateY(side * Math.PI / 2), trim);
        arch.position.set(side * 1.045, .58, axle);
        this.mesh.add(arch);
        const pivot = new THREE.Group();
        pivot.position.set(side * 1.02, .50, axle);
        const wheel = new THREE.Group();
        const tire = new THREE.Mesh(tireGeo, rubber);
        tire.castShadow = true;
        wheel.add(tire, new THREE.Mesh(hubGeo, steel));
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(.075, .085, .07, 12).rotateZ(Math.PI / 2), trim);
        cap.position.x = side * .14;
        wheel.add(cap);
        for (let j = 0; j < 6; j++) {
          const lug = new THREE.Mesh(new THREE.CylinderGeometry(.018, .018, .03, 6).rotateZ(Math.PI / 2), trim);
          lug.position.set(side * .125, Math.cos(j * Math.PI / 3) * .135, Math.sin(j * Math.PI / 3) * .135);
          wheel.add(lug);
        }
        for (let j = 0; j < 40; j++) {
          const angle = j * 2 * Math.PI / 40;
          const tread = new THREE.Mesh(treadGeo, rubber);
          tread.position.set(j % 2 ? .078 : -.078, .484 * Math.cos(angle), .484 * Math.sin(angle));
          tread.rotation.x = angle;
          wheel.add(tread);
        }
        this.mesh.add(pivot);
        pivot.add(wheel);
        this.wheels.push(wheel);
        if (axle > 0) this.frontWheelPivots.push(pivot);
      }
    }
  }

  setDriveInput(throttle, steer, brake) {
    this.throttle = throttle;
    this.steer = steer;
    this.brake = brake;
  }

  isNearRearBed(worldPos) {
    const local = worldPos.clone().sub(this.position);
    local.applyAxisAngle(UP, -this.yaw);
    return local.z < -0.2;
  }

  positionSeatOccupant(soldier) {
    const offset = new THREE.Vector3(-0.49, 0.79, 0.29);
    soldier.position.copy(offset.applyQuaternion(this.mesh.quaternion).add(this.position));
    soldier.yaw = this.yaw;
  }

  respawn(terrain) {
    super.respawn(terrain);
    this.speed = this.throttle = this.steer = this.smoothSteer = 0;
    this.brake = false;
    this.grounded = true;
    this.verticalVelocity = 0;
    this._prevFloor = null;
    this.waterDepth = 0;
    this.floodTimer = 0;
    this.stalled = false;
    this.floating = false;
    this._smoothedNormal.set(0, 1, 0);
    this._ramCooldowns.clear();
  }

  update(dt, terrain, engine) {
    if (!this.alive) return;

    this.bobPhase += dt * 2.6;
    const hasDriver = Boolean(this.occupants[0]);
    if (!hasDriver) {
      this.throttle = 0;
      this.steer = 0;
      this.brake = !this.floating;
    }

    this.smoothSteer = damp(this.smoothSteer, this.grounded ? this.steer : 0, 9.5, dt);

    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    const prevGroundY = terrain.getVehicleHeight(this.position.x, this.position.z);
    const aheadY = terrain.getVehicleHeight(this.position.x + forwardX * 2.4, this.position.z + forwardZ * 2.4);
    const forwardGrade = (aheadY - prevGroundY) / 2.4;
    const effThrottle = this.stalled ? 0 : this.throttle;
    const climbGrade = effThrottle >= 0 ? forwardGrade : -forwardGrade;
    const slopeMult = climbGrade > 0.03
      ? Math.max(0.42, 1 - (climbGrade - 0.03) * 1.65)
      : climbGrade < -0.05
        ? Math.min(1.18, 1 + (-climbGrade - 0.05) * 0.4)
        : 1;

    const waterY = terrain.getWaterLevel();
    const curDepth = waterY !== null ? Math.max(0, waterY - prevGroundY) : 0;
    this.waterDepth = curDepth;
    if (curDepth >= this.maxWaterDepth) {
      this.floodTimer += dt;
      if (!this.stalled && (this.floodTimer >= 0.65 || curDepth >= this.maxWaterDepth + 0.35)) {
        this.stalled = true;
      }
    } else if (curDepth < this.maxWaterDepth * 0.75) {
      this.floodTimer = Math.max(0, this.floodTimer - dt * 1.4);
      if (this.floodTimer <= 0) this.stalled = false;
    }
    if (this._updateFlooding(dt, engine, this.stalled && curDepth >= this.maxWaterDepth)) return;

    const inWater = curDepth > 0.14;
    const waterMult = inWater ? Math.max(0.16, 1 - (curDepth / this.maxWaterDepth) * 0.86) : 1;

    const maxForward = 22 * slopeMult * waterMult;
    const maxReverse = -9 * slopeMult * waterMult;
    const accel = 19 * (climbGrade > 0.04 ? 0.76 : 1) * (inWater ? 0.65 : 1);

    if (!this.grounded && !this.floating) {
      // Airborne momentum — retain speed through the jump!
      this.speed = damp(this.speed, 0, 0.12, dt);
    } else if (this.stalled || this.floating) {
      this.speed = damp(this.speed, 0, 2.4, dt);
    } else if (this.brake) {
      this.speed = damp(this.speed, 0, 5.8, dt);
    } else if (Math.abs(effThrottle) > 0.05) {
      const targetSpd = effThrottle > 0 ? effThrottle * maxForward : -effThrottle * maxReverse;
      if ((effThrottle > 0 && this.speed > targetSpd) || (effThrottle < 0 && this.speed < targetSpd)) {
        // Carry real entry momentum up hills instead of snapping down in one frame!
        this.speed = damp(this.speed, targetSpd, inWater ? 3.4 : 1.85, dt);
      } else {
        this.speed += effThrottle * accel * dt;
        if (effThrottle > 0) this.speed = Math.min(targetSpd, this.speed);
        else this.speed = Math.max(targetSpd, this.speed);
      }
    } else {
      this.speed = damp(this.speed, 0, inWater ? 3.2 : 1.35, dt);
    }

    // Slope gravity pulls pickup back uphill / speeds downhill when grounded
    if (this.grounded && !this.floating && !this.brake && !this.stalled && Math.abs(forwardGrade) > 0.035) {
      this.speed = THREE.MathUtils.clamp(this.speed - forwardGrade * 8.5 * dt, -14, 26);
    }

    if (this.grounded && !this.floating && Math.abs(this.speed) > 0.4) {
      const turnDir = this.speed >= 0 ? 1 : -1;
      const steerFactor = Math.min(1, Math.abs(this.speed) / 8);
      this.yaw += this.smoothSteer * turnDir * 2.0 * steerFactor * dt;
    }

    const moveX = Math.sin(this.yaw);
    const moveZ = Math.cos(this.yaw);
    this.position.x += moveX * this.speed * dt;
    this.position.z += moveZ * this.speed * dt;
    terrain.clampToWorld(this.position, 6);

    const beforeX = this.position.x;
    const beforeZ = this.position.z;
    resolveChassis(this, terrain);
    if (Math.hypot(this.position.x - beforeX, this.position.z - beforeZ) > 0.05) {
      this.speed *= 0.45;
    }

    this._checkRoadkill(dt, engine, {
      minSpeed: 6.2,
      hitRadius: 2.55,
      baseDamage: 56,
      speedDamageMult: 5.4,
      weaponName: 'Pickup Roadkill',
    });

    // Gravity, crest jumping, suspension & buoyant floating in deep water (consistent floor sampling prevents jumping!)
    const rightX = -moveZ;
    const rightZ = moveX;
    const sampleWheelFloor = (px, pz) => {
      const cH = terrain.getVehicleHeight(px, pz);
      const flH = terrain.getVehicleHeight(px + moveX * 1.55 + rightX * 1.0, pz + moveZ * 1.55 + rightZ * 1.0);
      const frH = terrain.getVehicleHeight(px + moveX * 1.55 - rightX * 1.0, pz + moveZ * 1.55 - rightZ * 1.0);
      const rlH = terrain.getVehicleHeight(px - moveX * 1.60 + rightX * 1.0, pz - moveZ * 1.60 + rightZ * 1.0);
      const rrH = terrain.getVehicleHeight(px - moveX * 1.60 - rightX * 1.0, pz - moveZ * 1.60 - rightZ * 1.0);
      return Math.max(cH, (flH + frH + rlH + rrH) * 0.25 + 0.04);
    };
    const cH = terrain.getVehicleHeight(this.position.x, this.position.z);
    const wheelFloor = sampleWheelFloor(this.position.x, this.position.z);
    const prevFloor = this._prevFloor ?? wheelFloor;
    this._prevFloor = wheelFloor;
    const newDepth = waterY !== null ? Math.max(0, waterY - cH) : 0;
    const floatY = waterY !== null ? waterY - 0.52 + Math.sin(this.bobPhase) * 0.09 : -Infinity;
    this.floating = waterY !== null && newDepth >= this.maxWaterDepth;
    const supportY = this.floating ? Math.max(wheelFloor + 0.14, floatY) : wheelFloor + 0.14;

    const slopeVy = THREE.MathUtils.clamp((wheelFloor - prevFloor) / Math.max(0.008, dt), -10, 7.5);
    if (this.grounded && !this.floating && Math.abs(this.speed) > 4.5 && slopeVy > 0.25 && slopeVy > this.verticalVelocity) {
      this.verticalVelocity = damp(this.verticalVelocity, slopeVy, 12, dt);
    }
    // Launch cleanly into the air ONLY when cresting a steep drop-off at speed!
    if (this.grounded && !this.floating && Math.abs(this.speed) > 7.0 && slopeVy < -1.4 && this.verticalVelocity > slopeVy + 2.8) {
      this.grounded = false;
    }

    let rem = Math.min(dt, 0.25);
    let steps = 0;
    while (rem > 1e-5 && ++steps <= 12) {
      const sub = Math.min(rem, 0.025);
      rem -= sub;
      if (this.floating) {
        // Buoyant bobbing on water surface
        const spring = (supportY - this.position.y) * 18 - this.verticalVelocity * 4.8;
        this.verticalVelocity += spring * sub;
        this.position.y += this.verticalVelocity * sub;
        this.grounded = false;
      } else {
        const gap = this.position.y - supportY;
        if (!this.grounded || gap > 0.35) {
          this.grounded = false;
          this.verticalVelocity -= 21.0 * sub;
          this.position.y += this.verticalVelocity * sub;
          if (this.position.y <= supportY) {
            const impactVy = -this.verticalVelocity;
            this.position.y = supportY;
            this.grounded = true;
            this.verticalVelocity = 0;
            if (impactVy > 5.0 && this.occupants[0]?.isPlayer) {
              engine.cameraRig.addShake(Math.min(0.24, impactVy * 0.025));
            }
          }
        } else {
          const spring = (supportY - this.position.y) * 44 - this.verticalVelocity * 14.0;
          this.verticalVelocity += spring * sub;
          this.position.y += this.verticalVelocity * sub;
          if (this.position.y < supportY - 0.04) {
            this.position.y = supportY - 0.04;
            if (this.verticalVelocity < 0) this.verticalVelocity = 0;
          }
        }
      }
    }

    this.velocity.set(moveX * this.speed, this.verticalVelocity, moveZ * this.speed);
    this.mesh.position.copy(this.position);

    const rawNormal = this.floating || !this.grounded
      ? this._normalTmp.set(0, 1, 0)
      : terrain.getNormal(this.position.x, this.position.z, this._normalTmp);
    this._smoothedNormal.lerp(rawNormal, 1 - Math.exp(-(this.grounded ? 6.5 : 2.2) * dt)).normalize();
    this._yawQuat.setFromAxisAngle(UP, this.yaw);
    this._tiltQuat.setFromUnitVectors(UP, this._smoothedNormal);
    if (this.floating) {
      this._pitchQuat.setFromEuler(new THREE.Euler(Math.sin(this.bobPhase * 0.9) * 0.05, 0, Math.cos(this.bobPhase * 0.75) * 0.07));
      this._tiltQuat.multiply(this._yawQuat).multiply(this._pitchQuat);
    } else if (!this.grounded) {
      const airPitch = THREE.MathUtils.clamp(-Math.atan2(this.verticalVelocity, Math.max(6, Math.abs(this.speed))) * 0.65, -0.45, 0.45);
      this._pitchQuat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), airPitch);
      this._tiltQuat.multiply(this._yawQuat).multiply(this._pitchQuat);
    } else {
      this._tiltQuat.multiply(this._yawQuat);
    }
    this.mesh.quaternion.slerp(this._tiltQuat, 1 - Math.exp(-8.5 * dt));

    for (const w of this.wheels) w.rotation.x += this.speed * dt * 1.45;
    for (const p of this.frontWheelPivots) p.rotation.y = this.smoothSteer * 0.42;

    if (inWater && Math.abs(this.speed) > 0.7) {
      this._waterWakeTimer = (this._waterWakeTimer || 0) - dt;
      if (this._waterWakeTimer <= 0) {
        this._waterWakeTimer = 0.11;
        engine.effects.spawnWaterWake(
          { x: this.position.x, y: waterY + 0.06, z: this.position.z },
          { x: moveX, z: moveZ },
          Math.abs(this.speed) * 1.5
        );
      }
    } else if (this.grounded && !inWater && Math.abs(this.speed) > 4.2) {
      this._dustTimer = (this._dustTimer || 0) - dt;
      if (this._dustTimer <= 0) {
        this._dustTimer = 0.095;
        const intensity = Math.min(1.35, Math.abs(this.speed) / 14);
        const rx = -moveZ * 0.92;
        const rz = moveX * 0.92;
        for (const side of [-1, 1]) {
          engine.effects.spawnVehicleDust(
            {
              x: this.position.x - moveX * 1.75 + rx * side,
              y: this.position.y + 0.1,
              z: this.position.z - moveZ * 1.75 + rz * side,
            },
            intensity
          );
        }
      }
    }

    this.throttle = 0;
    this.steer = 0;
    this.brake = false;
  }
}

// Keep the existing vehicle identifier for saved match options and multiplayer.
export class JeepVehicle extends PickupVehicle {
  constructor(options) {
    super({ ...options, type: 'jeep', maxHp: 320, maxArmor: 150 });
    this.turretYaw = this.desiredTurretYaw = this.yaw;
    this.turretPitch = this.desiredTurretPitch = 0;
    this.machineGunAmmo = 120;
    this.machineGunCooldown = 0;
    this.turretYawGroup = new THREE.Group();
    this.turretYawGroup.position.set(0, 1.24, -1.30);
    this.turretPitchGroup = new THREE.Group();
    this.turretPitchGroup.position.y = 1.04;
    this.mesh.add(this.turretYawGroup);
    this.turretYawGroup.add(this.turretPitchGroup);

    const steel = new THREE.MeshStandardMaterial({ color: 0x333b42, metalness: .72, roughness: .32 });
    const paint = new THREE.MeshStandardMaterial({ color: 0x62694c, metalness: .28, roughness: .64 });
    const add = (group, geometry, material, x, y, z) => {
      const part = new THREE.Mesh(geometry, material);
      part.position.set(x, y, z);
      part.castShadow = true;
      group.add(part);
    };
    add(this.turretYawGroup, new THREE.CylinderGeometry(.36, .4, .07, 24), steel, 0, .05, 0);
    add(this.turretYawGroup, new THREE.CylinderGeometry(.085, .15, .9, 16), steel, 0, .5, 0);
    const mount = builder(this.turretYawGroup), gun = builder(this.turretPitchGroup);
    for (let i = 0; i < 4; i++) mount.rod(steel, .022, [Math.sin(i * 1.571 + .785) * .32, .08, Math.cos(i * 1.571 + .785) * .32], [0, .52, 0], 6);
    for (const side of [-1, 1]) mount.box(steel, .035, .22, .16, side * .1, 1.0, 0);
    const dark = new THREE.MeshStandardMaterial({ color: 0x22272b, metalness: .6, roughness: .45 });
    heavyGun(this.turretPitchGroup, { steel, dark, olive: paint }, 0, .02, 1.19, -1);
    // Gun shield in two raked plates with a sight gap, clear of the gunner's line.
    for (const side of [-1, 1]) {
      gun.cut(paint, .03, [[-.26, -.22], [.2, -.22], [.16, .16], [-.2, .16]], 0, 0, 0, .006).position.set(side * .34, -.04, .3);
      this.turretPitchGroup.children.at(-1).rotation.y = Math.PI / 2 - side * .35;
    }
    this._finishModel();
  }

  getTurretEyePos(out = new THREE.Vector3()) {
    return this.turretPitchGroup.getWorldPosition(out);
  }

  setTurretAim(point) {
    const direction = point.clone().sub(this.getTurretEyePos());
    this.desiredTurretYaw = Math.atan2(direction.x, direction.z);
    this.desiredTurretPitch = THREE.MathUtils.clamp(Math.atan2(direction.y, Math.hypot(direction.x, direction.z)), -.38, Math.PI / 6);
    if (this.occupants[1]?.isPlayer) {
      this.turretYaw = this.desiredTurretYaw;
      this.turretPitch = this.desiredTurretPitch;
      this.aimPoint = point;
      this.syncMount();
    }
  }

  syncMount() {
    // Convert world aim to chassis space, including slope and suspension tilt.
    const local = this._localAim ??= new THREE.Vector3();
    const inverse = this._inverseBody ??= new THREE.Quaternion();
    const c = Math.cos(this.turretPitch);
    local.set(Math.sin(this.turretYaw) * c, Math.sin(this.turretPitch), Math.cos(this.turretYaw) * c)
      .applyQuaternion(inverse.copy(this.mesh.quaternion).invert());
    this.turretYawGroup.rotation.y = Math.atan2(local.x, local.z);
    this.turretPitchGroup.rotation.x = -Math.atan2(local.y, Math.hypot(local.x, local.z));
  }

  positionSeatOccupant(soldier) {
    if (soldier.seatIndex !== 1) return super.positionSeatOccupant(soldier);
    const back = new THREE.Vector3(0, .03, -.63).applyAxisAngle(UP, this.turretYaw - this.yaw);
    soldier.position.copy(this.mesh.localToWorld(back.add(this.turretYawGroup.position)));
    soldier.yaw = this.turretYaw;
  }

  fireMountedGun(operator, engine) {
    if (!this.alive || !operator?.alive || this.occupants[1] !== operator || this.machineGunCooldown > 0) return false;
    this.machineGunCooldown = --this.machineGunAmmo ? 0.12 : 3.5;
    const origin = this.turretPitchGroup.localToWorld(new THREE.Vector3(0, .02, 1.22));
    const direction = new THREE.Vector3(0, 0, 1).applyQuaternion(
      this.turretPitchGroup.getWorldQuaternion(new THREE.Quaternion()));
    if (operator.isPlayer && this.aimPoint) {
      const aim = this.aimPoint.clone().sub(origin);
      if (aim.dot(direction) > 0) {
        const pitch = THREE.MathUtils.clamp(Math.atan2(aim.y, Math.hypot(aim.x, aim.z)), -.38, Math.PI / 6);
        const yaw = Math.atan2(aim.x, aim.z);
        direction.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      }
    }
    if (!operator.isPlayer) {
      const spread = engine.terrain.atmosphere?.isNight ? .075 : .038;
      direction.x += (Math.random() - .5) * spread;
      direction.y += (Math.random() - .5) * spread;
      direction.z += (Math.random() - .5) * spread;
      direction.normalize();
    }
    engine.projectiles.fireHitscan({
      origin, direction, maxRange: 300, damage: 30, vehicleDamage: 14, owner: operator,
      falloffStart: 55, falloffEnd: 238, minDamageMult: 0.61,
      weaponName: 'Technical Machine Gun', smallArms: true, preciseCover: true, color: 0xffdc9d, engine,
    });
    engine.effects.spawnMuzzleFlash(origin, direction, true);
    if (operator.isPlayer) {
      engine.sound.playShot('minigun', 0.28);
      engine.cameraRig.addShake(0.035);
    } else {
      engine.sound.playWorldShot('minigun', 0.30, origin, 122);
    }
    return true;
  }

  update(dt, terrain, engine) {
    if (!this.alive) return;
    super.update(dt, terrain, engine);
    this.machineGunCooldown = Math.max(0, this.machineGunCooldown - dt);
    if (!this.machineGunCooldown && !this.machineGunAmmo) this.machineGunAmmo = 120;
    const yaw = this.occupants[1] ? this.desiredTurretYaw : this.yaw;
    this.turretYaw = dampAngle(this.turretYaw, yaw, 15, dt);
    const pitch = this.occupants[1] ? this.desiredTurretPitch : 0;
    this.turretPitch = damp(this.turretPitch, THREE.MathUtils.clamp(pitch, -0.38, Math.PI / 6), 15, dt);
    this.syncMount();
  }

  respawn(terrain) {
    super.respawn(terrain);
    this.desiredTurretYaw = this.turretYaw = this.yaw;
    this.desiredTurretPitch = this.turretPitch = this.machineGunCooldown = 0;
    this.machineGunAmmo = 120;
    this.aimPoint = null;
    this.syncMount();
  }
}

// Single-player controls combine the pilot and gunner stations.
export class HelicopterVehicle extends BaseVehicle {
  constructor({ id, team, spawnPos, spawnYaw, scene }) {
    super({
      id,
      type: 'helicopter',
      team,
      spawnPos,
      spawnYaw,
      maxHp: 380,
      maxArmor: 340,
      hitRadius: 3.4,
      seatCount: 1,
      scene,
    });

    this.rotorSpeed = 2.0;
    this.mainRotor = null;
    this.tailRotor = null;
    this.minigunBarrel = null;

    this.minigunAccum = 0;
    this.minigunSoundCooldown = 0;
    this.rearmTime = 0;
    this.minigunAmmo = MINIGUN_AMMO;
    this.botOutfitted = false;
    this.sorties = 0;
    this.altitudeAGL = 0;

    // Countermeasure Flares & SAM Warning state
    this.flareCooldown = 0;
    this.flaresActiveTimer = 0;
    this.activeFlarePos = new THREE.Vector3();
    this.isBeingLocked = false;
    this.samLockProgress = 0;
    this.samLockRemaining = 0;
    this.lockWarningPulse = 0;
    this.incomingMissile = false;
    this.warningBeepTimer = 0;

    this.flightState = 'free'; // 'free' | 'select_orbit' | 'hover' | 'orbit'
    this.gunnerModePref = 'hover';
    this.targetYaw = spawnYaw;
    this.targetPitch = 0;
    this.visualPitch = 0;
    this.visualRoll = 0;
    this.hoverAltitude = 28;

    this.orbitCenter = new THREE.Vector3();
    this.orbitRadius = 42;
    this.orbitAltitude = 32;
    this.orbitAngle = 0;
    this.orbitDirection = 1;

    this.turretYaw = spawnYaw;
    this.turretPitch = -0.35;
    this.scopeBlend = 0;

    this.inputForward = 0;
    this.inputStrafe = 0;
    this.inputLift = 0;

    this._cockpitLocal = new THREE.Vector3(0, 1.94, 1.88);
    this._seatLocal = new THREE.Vector3(0, 0.43, 1.79);

    this._buildCobraMesh();
    this._finishModel();
    this._buildOrbitMarker();
    this.stores = new HelicopterStores(this, scene);
  }

  _buildCobraMesh() {
    const metalTex = getMilitaryMetalTextures();
    const bodyMat = this._registerTeamMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x636b70,
        map: metalTex.map,
        bumpMap: metalTex.bump,
        bumpScale: 0.06,
        roughness: 0.28,
        metalness: 0.56,
        envMapIntensity: 1.55,
      }),
      { neutral: 0x636b70, blue: 0x356185, red: 0x853b32 }
    );
    const accentMat = this._registerTeamMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x939ba2,
        map: metalTex.map,
        roughness: 0.26,
        metalness: 0.44,
        envMapIntensity: 1.45,
      }),
      { neutral: 0x939ba2, blue: 0x2563eb, red: 0xdc2626 }
    );
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xbcc7d4,
      roughness: 0.16,
      metalness: 0.9,
      envMapIntensity: 1.85,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x192028,
      roughness: 0.36,
      metalness: 0.64,
      envMapIntensity: 1.35,
    });
    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x26303b,
      map: metalTex.map,
      roughness: 0.32,
      metalness: 0.72,
      envMapIntensity: 1.5,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x609abb,
      transparent: true,
      opacity: 0.21,
      depthWrite: false,
      roughness: 0.085,
      clearcoat: 1,
      clearcoatRoughness: 0.065,
      envMapIntensity: 2,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    const tipStripeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.32, metalness: 0.25 });
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const mfdMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });

    const body = this.mesh;
    body.name = 'AH-1 Cobra';
    const part = (geo, mat, x, y, z, parent = body) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = !mat.transparent;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    const box = (mat, x, y, z, w, h, d, parent) =>
      part(bevelBox(w, h, d), mat, x, y, z, parent);
    const tube = (mat, radius, from, to, parent) => {
      const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
      const geo = new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), 10);
      const m = part(geo, mat, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, parent);
      m.quaternion.setFromUnitVectors(UP, b.sub(a).normalize());
      return m;
    };
    // Sections run aft to forward. Taper the belly and the enclosed boom
    // independently of the two stepped canopy roofs.
    const shell = (mat, sections, glass = false) => {
      if (!glass) {
        // Ease between the authored frames so the skin curves instead of creasing.
        const curve = [0, 1, 2, 3].map(k => i => sections[Math.max(0, Math.min(sections.length - 1, i))][k]);
        sections = sections.flatMap((s, i) => i === sections.length - 1 ? [s] : [0, 1 / 3, 2 / 3].map(t => curve.map((at, k) => {
          const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
          if (!k) return b + (c - b) * t;
          const value = b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
          return Math.max(Math.min(b, c) - .02, Math.min(Math.max(b, c) + .02, value));
        })));
      }
      const points = [], uv = [], indices = [];
      for (const [i, [z, base, top, w]] of sections.entries()) {
        const h = top - base;
        const ring = glass
          ? [[-w, base], [w, base], [w * 0.73, top], [-w * 0.73, top]]
          : Array.from({ length: 18 }, (_, k) => {
            // Slab-sided oval, pinched toward the keel.
            const a = (k + .5) / 18 * Math.PI * 2 - Math.PI * .75, up = Math.sin(a), out = Math.cos(a);
            const y = Math.sign(up) * Math.abs(up) ** .62;
            return [w * Math.sign(out) * Math.abs(out) ** .55 * (y < 0 ? 1 + y * .28 : 1), base + h * (y + 1) / 2];
          });
        const n = ring.length;
        for (const [j, [x, y]] of ring.entries()) {
          points.push(x, y, z);
          uv.push(j / n, (z + 8) / 12);
          const a = i * n + j, b = i * n + (j + 1)%n;
          if (i) indices.push(a - n, b - n, a, b - n, b, a);
          if (j > 0 && j < n - 1) {
            if (!i) indices.push(0, j + 1, j);
            if (i === sections.length - 1) indices.push(i * n, a, a + 1);
          }
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      part(geo, mat, 0, 0, 0);
    };
    shell(bodyMat, [
      [-7.24, 1.33, 1.68, 0.105], [-5.55, 1.22, 1.76, 0.18], [-2.5, 0.96, 1.91, 0.38],
      [-1.52, 0.62, 2.13, 0.54], [-0.4, 0.43, 2.05, 0.59], [0.12, 0.42, 1.61, 0.56],
      [1.48, 0.45, 1.4, 0.52], [2.82, 0.61, 1.28, 0.43], [3.49, 0.86, 1.15, 0.24],
      [3.61, 0.96, 1.09, 0.14],
    ]);
    // Single engine fairing, exhaust and transmission hump.
    shell(bodyMat, [[-2.54, 1.64, 2.24, 0.38], [-1.44, 1.61, 2.54, 0.58],
      [-0.49, 1.88, 2.71, 0.46], [0.12, 1.7, 2.56, 0.4]]);
    // Flared jet pipe with a dark throat and a heat-stained shroud.
    const pipe = part(spindle([[.2, -.36], [.27, -.62], [.3, -.66], [.315, -.6], [.31, -.3], [.34, .1]], 24), steelMat, 0, 1.99, -2.36);
    pipe.rotation.x = .15;
    part(new THREE.CircleGeometry(.262, 24).rotateY(Math.PI), darkMat, 0, 2.076, -2.93).rotation.x = .15;
    part(spindle([[.02, -.2], [.13, 0]], 14), armorMat, 0, 2.06, -2.86);
    part(new THREE.TorusGeometry(.345, .022, 6, 24), darkMat, 0, 1.98, -2.32);
    const fit = builder(body);
    const canopy = [[0.96, 1.43, 2.11, 0.53], [1.53, 1.36, 2.125, 0.505], [2.22, 1.29, 2.09, 0.48], [3.13, 1.17, 1.22, 0.34]];
    shell(glassMat, canopy, true);
    for (const [i, [z, base, top, w]] of canopy.entries()) {
      tube(armorMat, 0.022, [-w * 0.73, top, z], [w * 0.73, top, z]);
      for (const side of [-1, 1]) {
        const sill = [side * w, base, z], roof = [side * w * 0.73, top, z];
        tube(armorMat, 0.021, sill, roof);
        if (i) {
          const [pz, pb, pt, pw] = canopy[i - 1];
          tube(darkMat, 0.026, [side * pw, pb, pz], sill);
          tube(armorMat, 0.02, [side * pw * 0.73, pt, pz], roof);
        }
      }
    }
    shell(bodyMat, [[-0.49, 1.52, 2.36, .58], [.32, 1.46, 2.27, .55], [.96, 1.43, 2.11, .53]]);
    for (const [z, y] of [[1.48, 1.58]]) {
      box(darkMat, 0, y, z, 0.59, 0.64, 0.15).rotation.x = -0.12;
      box(armorMat, 0, y + 0.33, z, 0.36, 0.18, 0.17);
      for (const side of [-1, 1]) {
        fit.box(armorMat, .05, .5, .3, side * .33, y - .02, z + .1);
        fit.rod(accentMat, .016, [side * .12, y + .28, z + .085], [side * .07, y - .26, z + .1], 5);
      }
    }
    // Swept tail fin, horizontal stabilizer and stripe.
    const fin = new THREE.Shape();
    fin.moveTo(-6.47, 1.44);
    fin.lineTo(-7.36, 2.98);
    fin.lineTo(-7.86, 2.98);
    fin.lineTo(-7.21, 1.35);
    fin.closePath();
    part(new THREE.ExtrudeGeometry(fin, {depth:0.12, bevelEnabled:false}).rotateY(-Math.PI / 2),
      bodyMat, 0.06, 0, 0);
    box(accentMat, 0, 2.78, -7.51, 0.14, 0.16, 0.55).rotation.x = -0.43;
    box(bodyMat, 0, 1.44, -5.22, 2.54, 0.083, 0.5);
    part(new THREE.SphereGeometry(0.074, 8, 6), beaconMat, 0, 3, -7.57);
    // Drive shaft cover along the boom, its bearings, and the two gearboxes.
    fit.rod(armorMat, .062, [0, 1.9, -2.5], [0, 1.69, -6.62], 10);
    for (let i = 0; i < 5; i++) fit.box(darkMat, .17, .06, .09, 0, 1.885 - i * .048, -2.95 - i * .82);
    fit.rod(armorMat, .058, [0, 1.69, -6.62], [0, 2.56, -7.2], 10);
    fit.put(new THREE.SphereGeometry(.13, 12, 8), armorMat, 0, 1.68, -6.62);
    fit.put(new THREE.SphereGeometry(.15, 14, 10), armorMat, 0, 2.56, -7.33).scale.set(.95, 1, 1.4);
    fit.put(bentTube([[0, 1.36, -6.7], [0, 1.08, -7.05], [0, 1.0, -7.45], [0, 1.02, -7.6]], .026, 10, 7), darkMat);
    // Stabilizer endplates, blade aerials and the strobe on the spine.
    for (const side of [-1, 1]) fit.cut(bodyMat, .05, [[-5.55, 1.2], [-5.0, 1.3], [-4.94, 1.56], [-5.24, 1.78], [-5.58, 1.74]], side * 1.27);
    for (const [z, y, h] of [[-3.6, 1.0, -.2], [-4.4, 1.05, -.16], [-1.9, 2.5, .2]]) fit.cut(darkMat, .025, [[z - .1, y], [z + .08, y], [z - .02, y + h], [z - .11, y + h]], 0, 0, 0, .004);
    fit.put(new THREE.SphereGeometry(.05, 10, 6), beaconMat, 0, 2.77, -.98);
    fit.drum(darkMat, .06, .05, 0, 2.735, -.98);
    // Nose sight turret, pitot tubes, wire cutters above and below.
    fit.put(new THREE.SphereGeometry(.17, 18, 12), armorMat, 0, .98, 3.6);
    fit.box(darkMat, .3, .19, .1, 0, .98, 3.72);
    for (const [x, r] of [[-.075, .058], [.07, .044]]) {
      fit.tube(steelMat, r, .03, x, .98, 3.78, r, 16);
      fit.tube(darkMat, r * .8, .034, x, .98, 3.783, r * .8, 16);
    }
    fit.cut(armorMat, .03, [[1.0, 2.11], [1.34, 2.12], [1.22, 2.42], [1.17, 2.42]], 0, 0, 0, .005);
    fit.cut(armorMat, .03, [[1.9, .48], [2.24, .54], [2.14, .3], [2.08, .3]], 0, 0, 0, .005);
    // Belly lamp and a louvred oil cooler under the engine.
    fit.drum(steelMat, .11, .06, 0, .43, .9);
    for (let i = 0; i < 5; i++) fit.box(darkMat, .5, .02, .06, 0, .7 + i * .045, -1.62 - i * .1, .5);
    for (const side of [-1, 1]) {
      const x = side * 0.94;
      // Paired tubular skids with kicked-up toes and spreader struts.
      fit.put(bentTube([[x, .03, -1.7], [x, .03, -.6], [x, .03, .7], [x, .03, 1.75], [x, .08, 2.08], [x, .23, 2.34]], .068, 22, 10), darkMat);
      for (const z of [-1.7, 2.34]) fit.put(new THREE.SphereGeometry(.068, 10, 6), darkMat, x, z < 0 ? .03 : .23, z);
      for (const z of [-1.03, 1.23]) {
        fit.put(bentTube([[x, .04, z], [side * .86, .28, z - .05], [side * .66, .6, z - .13], [side * .36, .76, z - .19]], .058, 10, 9), bodyMat);
        tube(steelMat, 0.084, [x, .03, z - 0.11], [x, .03, z + 0.11]);
      }
      // Boarding step, handholds, access doors with hinges and latches.
      fit.box(darkMat, .2, .03, .28, side * .6, .62, 1.75);
      fit.put(bentTube([[side * .56, 1.62, .5], [side * .63, 1.66, .5], [side * .63, 1.66, .8], [side * .56, 1.62, .8]], .012, 10, 6), steelMat);
      for (const [y, z, h, d] of [[1.02, .35, .46, .7], [1.0, -.62, .5, .74], [1.02, 1.36, .4, .62]]) {
        fit.box(armorMat, .024, h, d, side * (z > 1 ? .522 : .578), y, z);
        for (const k of [-.3, .3]) fit.box(steelMat, .034, .05, .03, side * (z > 1 ? .526 : .582), y + h * .5, z + d * k);
        fit.box(steelMat, .034, .03, .08, side * (z > 1 ? .526 : .582), y - h * .38, z);
      }
      // Engine intake: deep oval mouth behind a mesh and a raised lip.
      const lip = fit.put(new THREE.TorusGeometry(.2, .04, 8, 22), bodyMat, side * .5, 2.17, -.44, -.1, side * .5);
      lip.scale.set(.75, 1.05, 1);
      const mouth = fit.put(new THREE.CircleGeometry(.2, 22), darkMat, side * .5, 2.17, -.44, -.1, side * .5);
      mouth.scale.set(.75, 1.05, 1);
      for (let i = -2; i < 3; i++) fit.rod(steelMat, .007, [side * .5 + i * .05, 2.17 - .19, -.42 - side * i * .027], [side * .5 + i * .05, 2.17 + .19, -.42 - side * i * .027], 5);
      // Flare dispenser on the boom.
      fit.box(darkMat, .1, .2, .3, side * .31, 1.5, -3.5);
      for (let i = 0; i < 6; i++) fit.box(steelMat, .012, .05, .06, side * .365, 1.455 + (i % 2) * .085, -3.6 + Math.floor(i / 2) * .1);
      const wing = part(airfoilBlade(2.07, .98, .17), bodyMat, side * 1.46, 1.25, .52);
      wing.rotation.z = -side * .055;
      fit.box(darkMat, 1.3, .015, .03, side * 1.5, 1.33, .24, 0, 0, -side * .055);
      box(accentMat, side * 2.43, 1.2, 0.52, 0.16, 0.15, 0.96);
      part(new THREE.SphereGeometry(0.074, 8, 6), side > 0 ? beaconMat : mfdMat, side * 2.45, 1.2, 1.02);
      box(armorMat, side * 1.84, 1.04, 0.55, 0.17, 0.33, 0.62);
      box(darkMat, side * 0.537, 2.15, -1.14, 0.09, 0.4, 0.68).rotation.z = side * 0.2;
      for (let i = 0; i < 6; i++) {
        box(steelMat, side * 0.59, 2.15, -1.44 + i * 0.11, 0.026, 0.37, 0.033).rotation.x = -0.25;
      }
      box(accentMat, side * 0.57, 1.52, -0.52, 0.045, 0.19, 0.68);
      tube(darkMat, 0.011, [side * 0.25, 1.1, 3.2], [side * 0.27, 1.1, 3.8]);
    }

    // Instrument panel across the front of the cockpit, tilted up at the pilot.
    // The screen is live while the player flies; see CockpitPanel.
    const dash = new THREE.Group();
    dash.position.set(0, 1.6, 2.49);
    dash.scale.setScalar(.9);
    dash.rotation.set(.42, Math.PI, 0, 'YXZ');
    dash.rotation.x = -.42;
    box(armorMat, 0, 0, -.035, .8, .325, .05, dash);
    box(darkMat, 0, .168, .02, .83, .022, .15, dash);
    box(darkMat, 0, -.17, 0, .82, .03, .07, dash);
    for (const s of [-1, 1]) {
      box(darkMat, s * .405, 0, 0, .025, .33, .06, dash);
      for (const y of [-.14, .14]) part(new THREE.CylinderGeometry(.008, .008, .01, 8).rotateX(Math.PI / 2), steelMat, s * .386, y, -.005, dash);
    }
    // Pull switches and warning lamps on the coaming lip under the screens.
    for (let i = 0; i < 12; i++) box(steelMat, -.33 + i * .06, -.166, .04, .009, .012, .02, dash);
    for (const [i, x] of [-.02, 0, .02].entries()) box(i ? tipStripeMat : beaconMat, x, .168, .1, .012, .009, .006, dash);
    batchRigidParts(dash);
    const off = new THREE.MeshBasicMaterial({ color: 0x0b1f16 });
    this.cockpitScreen = new THREE.Mesh(new THREE.PlaneGeometry(.77, .289), off);
    this.cockpitScreen.position.set(0, .006, -.004);
    this.cockpitScreen.userData.off = off;
    dash.add(this.cockpitScreen);
    this.mesh.add(dash);

    // Chin turret and six rotating barrels.
    part(new THREE.SphereGeometry(0.32, 16, 10), armorMat, 0, 0.63, 2.9).scale.y = 0.85;
    fit.drum(darkMat, .3, .08, 0, .84, 2.88, .33, 22);
    for (const side of [-1, 1]) fit.box(armorMat, .07, .26, .36, side * .2, .58, 3.04);
    fit.box(darkMat, .3, .2, .22, 0, .56, 2.98);
    fit.put(bentTube([[.16, .64, 2.98], [.27, .6, 2.9], [.29, .74, 2.74], [.2, .86, 2.66]], .045, 12, 8), darkMat);
    this.minigunBarrel = new THREE.Group();
    this.minigunBarrel.position.set(0, 0.57, 3.06);
    for (let i = 0; i < 6; i++) {
      const x = Math.cos(i * Math.PI / 3) * 0.061, y = Math.sin(i * Math.PI / 3) * 0.061;
      tube(steelMat, 0.022, [x, y, 0], [x, y, 0.78], this.minigunBarrel);
    }
    tube(steelMat, .034, [0, 0, 0], [0, 0, .7], this.minigunBarrel);
    for (const z of [0.02, 0.16, 0.65]) tube(darkMat, 0.092, [0, 0, z], [0, 0, z + 0.076], this.minigunBarrel);
    body.add(this.minigunBarrel);
    tube(steelMat, 0.095, [0, 2.55, -0.4], [0, 3.26, -0.4]);
    tube(armorMat, 0.24, [0, 2.71, -0.4], [0, 2.8, -0.4]);
    this.mainRotor = new THREE.Group();
    this.mainRotor.position.set(0, 3.19, -0.4);
    this.tailRotor = new THREE.Group();
    this.tailRotor.position.set(0.22, 2.56, -7.35);
    tube(steelMat, 0.088, [-0.14, 2.56, -7.35], [0.29, 2.56, -7.35]);
    // Swashplate and fairing on the fixed mast; teetering hub, grips and links turn.
    fit.drum(darkMat, .34, .12, 0, 2.72, -.4, .22, 22);
    fit.drum(steelMat, .2, .05, 0, 2.95, -.4, .2, 20);
    fit.drum(darkMat, .17, .05, 0, 3.0, -.4, .17, 20);
    const main = builder(this.mainRotor), tail = builder(this.tailRotor);
    main.drum(darkMat, .13, .2, 0, .03, 0, .11, 16);
    main.drum(steelMat, .07, .1, 0, .17, 0, .05, 12);
    main.box(steelMat, .5, .1, .24, 0, 0, 0);
    tail.put(new THREE.CylinderGeometry(.075, .09, .12, 14).rotateZ(Math.PI / 2), steelMat);
    for (const side of [-1, 1]) {
      // Leading edges face the way each rotor turns.
      const face = side > 0 ? Math.PI : 0;
      main.put(new THREE.CylinderGeometry(.075, .095, .5, 12).rotateZ(-side * Math.PI / 2), steelMat, side * .46);
      main.box(darkMat, .3, .075, .26, side * .78, 0, 0);
      for (const z of [-.08, .08]) main.drum(steelMat, .022, .12, side * .82, 0, z, .022, 8);
      main.rod(steelMat, .016, [side * .16, -.22, -side * .2], [side * .5, -.02, -side * .2], 6);
      main.box(steelMat, .06, .05, .2, side * .5, -.01, -side * .12);
      main.put(airfoilBlade(5.2, .4, .065), darkMat, side * 3.5, 0, 0, 0, face);
      main.box(steelMat, 5.2, .02, .02, side * 3.5, .004, -side * .195);
      main.put(airfoilBlade(.22, .41, .07), tipStripeMat, side * 6.11, 0, 0, 0, face);
      main.box(steelMat, .5, .012, .12, side * 4.6, .002, side * .23);
      const blade = airfoilBlade(.92, .19, .036).rotateZ(Math.PI / 2), tip = airfoilBlade(.1, .195, .04).rotateZ(Math.PI / 2);
      tail.put(blade, darkMat, 0, side * .6, 0, side > 0 ? 0 : Math.PI);
      tail.put(tip, tipStripeMat, 0, side * 1.06, 0, side > 0 ? 0 : Math.PI);
      tail.box(steelMat, .07, .2, .1, 0, side * .14, 0);
      tail.rod(steelMat, .011, [.1, 0, side * .07], [.03, side * .2, side * .07], 5);
    }
    body.add(this.mainRotor, this.tailRotor);
  }

  _buildOrbitMarker() {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4.8, 6.2, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    const inner = new THREE.Mesh(
      new THREE.RingGeometry(1.2, 1.8, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 55, 10),
      new THREE.MeshBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.22 })
    );
    beam.position.y = 27.5;
    g.add(ring, inner, beam);
    g.visible = false;
    this.scene.add(g);
    this.orbitMarker = g;
  }

  getCockpitWorldPos(out = new THREE.Vector3()) {
    this.mesh.updateMatrixWorld(true);
    out.copy(this._cockpitLocal);
    this.mesh.localToWorld(out);
    return out;
  }

  /**
   * Clean unobstructed FLIR camera position directly beneath helicopter belly.
   * Because the camera is strictly below the hull AND heli mesh hides in FLIR view,
   * NOTHING can ever clip in front of the FLIR screen!
   */
  getGunnerCamWorldPos(out = new THREE.Vector3()) {
    out.set(this.position.x, this.position.y - 1.2, this.position.z);
    return out;
  }

  /**
   * Computes directional pilot shielding for bullets hitting the helicopter pilot directly:
   * - From underneath (belly armor plate): blocks 85% of damage (deflects into hull with clank!)
   * - From front/sides low: light 30% shielding
   * - Direct through upper canopy: full damage to pilot!
   */
  getPilotDamageMultiplier(rayDirWorld) {
    const invQ = this.mesh.quaternion.clone().invert();
    const localDir = rayDirWorld.clone().applyQuaternion(invQ).normalize();
    // Shot travelling UPWARD into the armored belly plate!
    if (localDir.y > 0.32) {
      return { pilotMult: 0.12, deflectedToHull: 0.88, hitBelly: true };
    }
    // Reinforced frontal armored nose & chin plate deflects head-on fire!
    if (localDir.z < -0.45 && localDir.y > -0.35) {
      return { pilotMult: 0.35, deflectedToHull: 0.65, hitBelly: true };
    }
    // Lower side ballistic sills
    if (localDir.y > -0.15) {
      return { pilotMult: 0.65, deflectedToHull: 0.35, hitBelly: false };
    }
    return { pilotMult: 1.0, deflectedToHull: 0.0, hitBelly: false };
  }

  isScopedGunnerActive() {
    return this.flightState === 'hover' || this.flightState === 'orbit';
  }

  deployFlares(engine) {
    if (this.flareCooldown > 0) return false;
    this.flareCooldown = 7.5;
    this.flaresActiveTimer = 3.2;
    this.activeFlarePos.copy(this.position).add(new THREE.Vector3(0, -2, 0));

    // Burst 8 bright decoy flare canisters with thick smoke trails!
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const spread = new THREE.Vector3(
        side * (4 + Math.random() * 5),
        -3 - Math.random() * 3,
        -6 - Math.random() * 6
      ).applyQuaternion(this.mesh.quaternion);
      engine.effects.spawnImpact(this.position.clone().addScaledVector(spread, 0.3), 0xfff3b0, 4);
      engine.effects.spawnHopDust(this.position.clone().addScaledVector(spread, 0.2));
    }

    const { decoyed = 0, tracking = 0 } = engine.projectiles?.decoyMissilesTargeting(this, this.activeFlarePos) ?? {};

    if (this.occupants[0] && this.occupants[0].isPlayer) {
      engine.sound.playVehicleToggle(true);
      engine.hud.showBanner(tracking ? 'FLARES FAILED · MISSILE STILL TRACKING' : decoyed ? 'FLARES DEPLOYED · MISSILE DECOYED' : 'FLARES DEPLOYED', 2.0);
    }
    return true;
  }

  toggleGunnerModePref(engine) {
    this.gunnerModePref = this.gunnerModePref === 'hover' ? 'orbit' : 'hover';
    if (engine) engine.sound.playVehicleToggle(this.gunnerModePref === 'orbit');

    if (this.flightState === 'hover' && this.gunnerModePref === 'orbit') {
      this.flightState = 'select_orbit';
      this.orbitMarker.visible = true;
    } else if ((this.flightState === 'orbit' || this.flightState === 'select_orbit') && this.gunnerModePref === 'hover') {
      this.orbitMarker.visible = false;
      this.enterHover();
    }
    return this.gunnerModePref;
  }

  handleGunnerCamToggle(terrain, engine) {
    if (this.flightState === 'free') {
      if (this.gunnerModePref === 'hover') {
        this.enterHover();
        if (engine) engine.sound.playVehicleToggle(true);
        return 'FLIR 1000 RPM MINIGUN (HOVER) — [V] EXIT | [H] ORBIT | [R] FLARES';
      } else {
        this.flightState = 'select_orbit';
        this.hoverAltitude = Math.max(18, this.altitudeAGL);
        this.orbitMarker.visible = true;
        if (engine) engine.sound.playVehicleToggle(true);
        return 'SELECT ORBIT TARGET: AIM & CLICK (OR [V]) TO LOCK ORBIT';
      }
    }
    if (this.flightState === 'select_orbit') {
      return this.confirmOrbitTarget(terrain, engine);
    }
    this.exitGunnerMode(engine);
    return 'FREE FLIGHT — [SPACE/CTRL] ALT | [V] FLIR ' + this.gunnerModePref.toUpperCase() + ' | [R] FLARES';
  }

  enterHover() {
    this.flightState = 'hover';
    this.orbitMarker.visible = false;
    this.hoverAltitude = Math.max(15, this.altitudeAGL);
    this.turretYaw = this.yaw;
    this.turretPitch = -0.38;
  }

  confirmOrbitTarget(terrain, engine) {
    this.orbitCenter.copy(this.orbitMarker.position);
    this.orbitMarker.visible = true;
    this.orbitRadius = 42;
    this.orbitAltitude = Math.max(28, this.altitudeAGL);
    this.orbitAngle = Math.atan2(
      this.position.x - this.orbitCenter.x,
      this.position.z - this.orbitCenter.z
    );
    this.flightState = 'orbit';

    const toTarget = new THREE.Vector3().subVectors(this.orbitCenter, this.position);
    this.turretYaw = Math.atan2(toTarget.x, toTarget.z);
    this.turretPitch = Math.max(-1.1, Math.min(-0.1, Math.atan2(toTarget.y, Math.hypot(toTarget.x, toTarget.z))));
    if (engine) engine.sound.playVehicleToggle(true);
    return 'ORBIT AUTOPILOT LOCKED — 1000 RPM FLIR MINIGUN ONLINE!';
  }

  cancelOrbitSelect(engine) {
    if (this.flightState !== 'select_orbit') return;
    this.orbitMarker.visible = false;
    this.flightState = 'free';
    if (engine) engine.sound.playVehicleToggle(false);
  }

  exitGunnerMode(engine) {
    this.flightState = 'free';
    this.orbitMarker.visible = false;
    this.stores.clearMarker();
    this.targetYaw = this.yaw;
    this.targetPitch = 0;
    this.mesh.visible = this.alive;
    if (engine) engine.sound.playVehicleToggle(false);
  }

  updateOrbitMarkerAim(aimPoint, terrain) {
    if (this.flightState !== 'select_orbit') return;
    const x = Math.max(-terrain.halfSize + 18, Math.min(terrain.halfSize - 18, aimPoint.x));
    const z = Math.max(-terrain.halfSize + 18, Math.min(terrain.halfSize - 18, aimPoint.z));
    const y = terrain.getVehicleHeight(x, z) + 0.35;
    this.orbitMarker.position.set(x, y, z);
  }

  removeOccupant(soldier, engine = null, { bailOut = false } = {}) {
    if (soldier.vehicle !== this) return;
    const highEnough = this.altitudeAGL > 5.5;
    const deliberateDive = this.alive && soldier.alive && bailOut && highEnough;
    this.uncontrolled = this.alive && (!soldier.alive || deliberateDive) && this.altitudeAGL > 1.5;
    if (deliberateDive) {
      this.crashAttacker = soldier;
      this.crashTeam = soldier.team;
      this.diveCrash = true;
    }
    super.removeOccupant(soldier, engine);
    this.flightState = 'free';
    this.orbitMarker.visible = false;
    this.stores.clearMarker();
    this.stores.clearAirLock();
    this.scopeBlend = 0;
    this.mesh.visible = this.alive;

    // Automatically deploy 3D parachute when jumping out of or losing a helicopter in the air!
    if (highEnough && soldier.alive) {
      soldier.velocity.copy(this.velocity);
      if (deliberateDive) soldier.canOpenChute = true;
      else soldier.deployParachute(engine);
    }
  }

  positionSeatOccupant(soldier) {
    const worldPos = this._seatLocal.clone().applyQuaternion(this.mesh.quaternion).add(this.position);
    soldier.position.copy(worldPos);
    soldier.yaw = this.yaw;
  }

  setFlightInput(forward, strafe, lift) {
    this.inputForward = forward;
    this.inputStrafe = strafe;
    this.inputLift = lift;
  }

  getFlirMaxPitch() {
    // Under-chin FLIR is limited to +10 deg above the helicopter's nose line.
    // Backpedaling [S] pitches the helicopter nose UP (negative visualPitch), unlocking higher forward look angles!
    const baseUp = THREE.MathUtils.degToRad(10);
    const yawDelta = this.turretYaw - this.yaw;
    const noseUpBoost = -this.visualPitch * Math.cos(yawDelta);
    return THREE.MathUtils.clamp(baseUp + noseUpBoost, -0.35, 0.85);
  }

  applyLook(dx, dy, lookMult = 1.0, adsMult = 1.0, invertHeliY = false) {
    const yDelta = invertHeliY ? -dy : dy;
    if (this.isScopedGunnerActive()) {
      const sens = 0.0011 * lookMult * adsMult;
      this.turretYaw -= dx * sens;
      this.turretPitch -= yDelta * sens;
      const maxUp = this.getFlirMaxPitch();
      this.turretPitch = Math.max(-1.35, Math.min(maxUp, this.turretPitch));
    } else {
      const sens = 0.0018 * lookMult;
      this.targetYaw -= dx * sens;
      this.targetPitch = Math.max(-0.5, Math.min(0.45, this.targetPitch + yDelta * sens * 0.85));
    }
  }

  getTurretForward(out = new THREE.Vector3()) {
    out.set(
      Math.sin(this.turretYaw) * Math.cos(this.turretPitch),
      Math.sin(this.turretPitch),
      Math.cos(this.turretYaw) * Math.cos(this.turretPitch)
    ).normalize();
    return out;
  }

  /**
   * 1000 RPM (~16.7 rounds/sec) M134 Minigun — punchy, crisp, zero lag!
   */
  fireMinigun(dt, engine, aimPoint = null) {
    if (!this.occupants[0] || this.minigunAmmo <= 0) return;
    const pilot = this.occupants[0];
    this.minigunAccum = Math.min(1.5, this.minigunAccum + dt * 16.67); // 1000 RPM!
    if (this.minigunAccum < 1) return;
    this.minigunAccum -= 1;
    this.minigunAmmo--;

    this.mesh.updateMatrixWorld(true);
    const inFlir = pilot.isPlayer && this.isScopedGunnerActive();
    if (!aimPoint && pilot.isPlayer) aimPoint = engine.projectiles.aimInfantry(engine.camera, pilot, engine, 375, false);
    const muzzle = new THREE.Vector3(0, 0.57, 3.84).applyQuaternion(this.mesh.quaternion).add(this.position);

    const spread = pilot.isPlayer ? (inFlir ? .0018 : .003) : .012;
    let dir;
    if (aimPoint) {
      dir = new THREE.Vector3().subVectors(aimPoint, muzzle).normalize();
    } else if (this.isScopedGunnerActive()) {
      dir = this.getTurretForward();
    } else {
      dir = new THREE.Vector3(0, 0, 1).applyQuaternion(this.mesh.quaternion).normalize();
    }
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread;
    if (!pilot.isPlayer) {
      // Limit the final shot, including spread, in the banked airframe's local coordinates.
      dir.applyQuaternion(this.mesh.quaternion.clone().invert());
      dir.y = Math.min(0, dir.y);
      if (dir.lengthSq() < 1e-10) dir.set(0, 0, 1);
      dir.applyQuaternion(this.mesh.quaternion);
    }
    dir.normalize();

    engine.projectiles.fireHitscan({
      origin: muzzle,
      direction: dir,
      maxRange: 375,
      damage: 19,
      tankDamage: 78,
      falloffStart: 125,
      falloffEnd: 325,
      minDamageMult: 0.6,
      owner: pilot,
      weaponName: 'M134 Minigun',
      color: Math.random() < 0.5 ? 0xfef08a : 0x86efac,
      lightImpact: true,
      preciseCover: true,
      engine,
    });

    if (this.minigunBarrel) this.minigunBarrel.rotation.z += 0.9;

    if (this.minigunSoundCooldown <= 0) {
      this.minigunSoundCooldown = 0.06;
      if (pilot.isPlayer) {
        engine.sound.playShot('heli_minigun', 0.24);
        engine.cameraRig.addShake(inFlir ? 0.01 : 0.022);
      } else {
        engine.sound.playWorldShot('heli_minigun', 0.48, this.position, 235, this.id);
      }
    }
  }

  canService(soldier, terrain) {
    const airfield = terrain.airfields[soldier.team];
    return Boolean(airfield) && this.alive && this.hasOpenSeat() && !this.hasEnemyOccupant(soldier.team) &&
      soldier.alive && !soldier.vehicle && !soldier.parachuting && !soldier.activeDrone &&
      airfield.isServiceArea(this.position) && this.altitudeAGL < 1.3 &&
      this.velocity.lengthSq() < 2.25 && this.position.distanceToSquared(soldier.position) < 7 ** 2;
  }

  _rearm(dt, terrain, ground) {
    const pilot = this.occupants[0];
    const team = pilot?.team;
    const base = team === 'blue' ? terrain.blueBase : terrain.redBase;
    const stores = this.stores;
    const atBase = Boolean(pilot && (terrain.airfields[team]?.isServiceArea(this.position) || this.position.distanceToSquared(base) <= 25 ** 2));
    // Gentle field repair when resting on or hovering low over the home airfield pad.
    if (atBase && this.position.y <= ground + 1.2 && this.velocity.lengthSq() <= 9 && (this.hp < this.maxHp || this.armor < this.maxArmor)) {
      this.hp = Math.min(this.maxHp, this.hp + dt * 26);
      this.armor = Math.min(this.maxArmor, this.armor + dt * 18);
    }
    if (!pilot || this.position.y > ground + .12 || this.velocity.lengthSq() > 2.25 ||
        !atBase ||
        (this.minigunAmmo >= MINIGUN_AMMO && stores.aamAmmo >= stores.aamMax &&
          stores.loadout.every(id => stores.ammo[id] >= HELI_STORES[id].ammo))) {
      this.rearmTime = 0;
      return;
    }
    this.rearmTime += dt;
    if (this.rearmTime >= 2) {
      const slot = stores.activeSlot;
      this.applyLoadout(stores.loadout);
      stores.activeSlot = slot;
      this.rearmTime = 0;
    }
  }

  applyLoadout(ids) {
    if (!this.stores.configure(ids)) return false;
    this.stores.rearmBuiltInAAM();
    this.minigunAmmo = MINIGUN_AMMO;
    return true;
  }

  addOccupant(soldier, preferDriver = true) {
    if (this.uncontrolled || !super.addOccupant(soldier, preferDriver)) return false;
    if (!soldier.isPlayer && soldier.team === this.team && !this.botOutfitted &&
        this.spawnPos.distanceToSquared(this.position) < 9 ** 2) {
      this.botOutfitted = true;
      this.stores.outfitBot(soldier.slot + soldier.deaths + this.sorties);
    }
    return true;
  }

  respawn(terrain) {
    super.respawn(terrain);
    this.flightState = 'free';
    this.gunnerModePref = 'hover';
    this.targetYaw = this.spawnYaw;
    this.turretYaw = this.spawnYaw;
    this.targetPitch = 0;
    this.turretPitch = -0.35;
    this.visualPitch = this.visualRoll = this.scopeBlend = 0;
    this.uncontrolled = false;
    this.diveCrash = false;
    this.crashAttacker = null;
    this.minigunAccum = this.minigunSoundCooldown = 0;
    this.inputForward = this.inputStrafe = this.inputLift = 0;
    this.flareCooldown = this.flaresActiveTimer = this.warningBeepTimer = 0;
    this.isBeingLocked = this.incomingMissile = false;
    this.recentDamage = 0;
    this.lastDamagedAt = -999;
    this.altitudeAGL = 0;
    this.orbitMarker.visible = false;
    this.botOutfitted = false;
    this.sorties++;
    this.applyLoadout(['rockets', 'strafe_rockets']);
  }

  update(dt, terrain, engine) {
    if (!this.alive && !this.falling) return;

    this.minigunSoundCooldown = Math.max(0, this.minigunSoundCooldown - dt);
    this.stores.update(dt);
    this.flareCooldown = Math.max(0, this.flareCooldown - dt);
    this.flaresActiveTimer = Math.max(0, this.flaresActiveTimer - dt);
    this.warningBeepTimer = Math.max(0, this.warningBeepTimer - dt);

    // Cockpit RWR radar warning audio ONLY during active missile flight or sustained lock!
    const playerPiloting = Boolean(this.occupants[0] && this.occupants[0].isPlayer);
    if (playerPiloting && (this.incomingMissile || (this.isBeingLocked && this.samLockProgress > 0.18))) {
      if (this.warningBeepTimer <= 0) {
        const urgent = this.incomingMissile || this.samLockProgress > 0.78;
        this.warningBeepTimer = this.incomingMissile ? 0.24 : Math.max(0.32, 0.85 - this.samLockProgress * 0.5);
        engine.sound.playRWRWarning(urgent);
      }
    }

    const piloted = Boolean(this.occupants[0]);
    const previousYaw = this.yaw;
    if (piloted) this.uncontrolled = false;
    if (!this.uncontrolled) this.fallAcceleration = 0;
    const targetRotor = piloted ? 25 : this.uncontrolled ? 13 : 1.5;
    this.rotorSpeed = damp(this.rotorSpeed, targetRotor, 3.2, dt);
    if (this.mainRotor) this.mainRotor.rotation.y += this.rotorSpeed * dt;
    if (this.tailRotor) this.tailRotor.rotation.x += this.rotorSpeed * 1.8 * dt;

    const targetScope = playerPiloting && this.isScopedGunnerActive() ? 1 : 0;
    this.scopeBlend = damp(this.scopeBlend, targetScope, 12, dt);

    // Hide entire helicopter mesh when player is looking through FLIR camera -> ZERO clipping ever!
    this.mesh.visible = !(playerPiloting && this.isScopedGunnerActive());

    const rawGroundY = terrain.getVehicleHeight(this.position.x, this.position.z) + 0.14;
    const waterY = terrain.getWaterLevel();
    const bob = Math.sin((this._floatPhase = (this._floatPhase || 0) + dt * 2.2)) * 0.07;
    const groundY = waterY !== null ? Math.max(rawGroundY, waterY - 0.14 + bob) : rawGroundY;
    this.altitudeAGL = Math.max(0, this.position.y - groundY);

    this.recentDamage = Math.max(0, (this.recentDamage || 0) - dt * 28);
    if (piloted) {
      if (this.flightState === 'orbit') {
        this.orbitRadius = Math.max(24, Math.min(120, this.orbitRadius - this.inputForward * 14 * dt));
        this.orbitAltitude = Math.max(16, Math.min(155, this.orbitAltitude + verticalCommand(this.inputLift * 18) * dt));
        this.orbitAngle += this.orbitDirection * (19 / Math.max(20, this.orbitRadius)) * dt;

        const targetX = this.orbitCenter.x + Math.sin(this.orbitAngle) * this.orbitRadius;
        const targetZ = this.orbitCenter.z + Math.cos(this.orbitAngle) * this.orbitRadius;
        const targetGround = terrain.getVehicleHeight(targetX, targetZ);
        const targetY = Math.max(targetGround + 16, this.orbitCenter.y + this.orbitAltitude);

        const desiredVx = (targetX - this.position.x) * 2.0;
        const desiredVy = (targetY - this.position.y) * 2.2;
        const desiredVz = (targetZ - this.position.z) * 2.0;

        this.velocity.x = damp(this.velocity.x, Math.max(-30.5, Math.min(30.5, desiredVx)), 3.5, dt);
        this.velocity.y = damp(this.velocity.y, verticalCommand(THREE.MathUtils.clamp(desiredVy, -14, 14)), 3.8, dt);
        this.velocity.z = damp(this.velocity.z, Math.max(-30.5, Math.min(30.5, desiredVz)), 3.5, dt);

        if (Math.hypot(this.velocity.x, this.velocity.z) > 2.0) {
          this.yaw = dampAngle(this.yaw, Math.atan2(this.velocity.x, this.velocity.z), 3.0, dt);
        }
        // Backpedaling [S] flares the helicopter nose UP to increase forward FLIR upward elevation!
        const orbitPitchTarget = this.inputForward < -0.1 ? -0.46 : this.inputForward > 0.1 ? 0.16 : 0.04;
        this.pitch = damp(this.pitch, orbitPitchTarget, 4.2, dt);
        this.visualPitch = damp(this.visualPitch, orbitPitchTarget, 4.2, dt);
        this.orbitMarker.rotation.y += dt * 1.3;
      } else if (this.flightState === 'hover' || this.flightState === 'select_orbit') {
        if (this.flightState === 'select_orbit') {
          this.yaw = dampAngle(this.yaw, this.targetYaw, 8.0, dt);
          this.pitch = damp(this.pitch, this.targetPitch, 8.0, dt);
          this.orbitMarker.rotation.y += dt * 2.2;
        } else {
          this.hoverAltitude = Math.max(10, Math.min(155, this.hoverAltitude + verticalCommand(this.inputLift * 18) * dt));
          this.yaw = dampAngle(this.yaw, this.turretYaw, 1.8, dt);
          // Backpedaling [S] pitches nose UP aggressively (-0.54 rad ~ +31° nose up) so FLIR can look way up!
          const hoverPitchTarget = this.inputForward < -0.1 ? -0.54 : this.inputForward > 0.1 ? 0.25 : 0.0;
          this.pitch = damp(this.pitch, hoverPitchTarget, 4.5, dt);
        }

        const desiredY = groundY + this.hoverAltitude;
        const desiredVy = (desiredY - this.position.y) * 2.4;
        const fwdX = Math.sin(this.yaw);
        const fwdZ = Math.cos(this.yaw);
        const rightX = -Math.cos(this.yaw);
        const rightZ = Math.sin(this.yaw);
        const nudge = this.flightState === 'hover' ? (this.inputForward < -0.1 ? 14.75 : 11.25) : 5;
        this.velocity.x = damp(this.velocity.x, (fwdX * this.inputForward + rightX * this.inputStrafe) * nudge, 3.6, dt);
        this.velocity.z = damp(this.velocity.z, (fwdZ * this.inputForward + rightZ * this.inputStrafe) * nudge, 3.6, dt);
        this.velocity.y = damp(this.velocity.y, verticalCommand(THREE.MathUtils.clamp(desiredVy, -14, 14)), 4.0, dt);

        this.visualPitch = damp(this.visualPitch, this.pitch, 4.8, dt);
      } else {
        this.yaw = dampAngle(this.yaw, this.targetYaw, 7.0, dt);
        this.pitch = damp(this.pitch, this.targetPitch, 7.0, dt);

        const fwdX = Math.sin(this.yaw);
        const fwdZ = Math.cos(this.yaw);
        const rightX = -Math.cos(this.yaw);
        const rightZ = Math.sin(this.yaw);

        const maxHoriz = 33;
        const desiredVx = (fwdX * this.inputForward + rightX * this.inputStrafe) * maxHoriz;
        const desiredVz = (fwdZ * this.inputForward + rightZ * this.inputStrafe) * maxHoriz;

        let desiredVy = this.inputLift * 18;
        if (Math.abs(this.inputForward) > 0.1) {
          desiredVy += -this.pitch * this.inputForward * 13;
          if (this.altitudeAGL < 4 && this.inputForward > 0 && desiredVy < 5) {
            desiredVy = 6.5;
          }
        }

        this.velocity.x = damp(this.velocity.x, desiredVx, 3.0, dt);
        this.velocity.z = damp(this.velocity.z, desiredVz, 3.0, dt);
        this.velocity.y = damp(this.velocity.y, verticalCommand(desiredVy), 3.6, dt);

        this.visualPitch = damp(this.visualPitch, Math.max(-0.56, Math.min(0.53, this.pitch + this.inputForward * 0.16)), 5.0, dt);
      }
    } else if (this.uncontrolled) {
      this.yaw += (this.diveCrash ? 1.2 : 2.6) * dt;
      // Keep the horizontal velocity the aircraft had when it lost the pilot.
      // Residual rotor lift decays over the first half second.
      this.fallAcceleration = Math.min(9.8, (this.fallAcceleration || 0) + 19.6 * dt);
      this.velocity.y = Math.max(-64, this.velocity.y - this.fallAcceleration * dt);
      this.visualPitch = damp(this.visualPitch, .34 + .19 * Math.sin(this.yaw), 3, dt);
    } else {
      this.orbitMarker.visible = false;
      this.velocity.x = damp(this.velocity.x, 0, 2.8, dt);
      this.velocity.z = damp(this.velocity.z, 0, 2.8, dt);
      this.velocity.y = this.position.y > groundY + 0.06 ? damp(this.velocity.y, -7.0, 2.5, dt) : 0;
      this.pitch = damp(this.pitch, 0, 4.0, dt);
      this.visualPitch = damp(this.visualPitch, 0, 4.0, dt);
    }

    const yawChange = this.yaw - previousYaw;
    const turnRate = Math.atan2(Math.sin(yawChange), Math.cos(yawChange)) / dt;
    const lateralBank = this.flightState === 'orbit' ? 0 : this.inputStrafe * 0.24;
    const bank = this.uncontrolled ? -.52 + .2 * Math.cos(this.yaw) : piloted ? THREE.MathUtils.clamp(lateralBank - turnRate * 0.27, -0.55, 0.55) : 0;
    this.visualRoll = damp(this.visualRoll, bank, 4.6, dt);

    const fallSpeed = -this.velocity.y;
    const previousAltitude = this.position.y;
    this.position.addScaledVector(this.velocity, dt);
    terrain.clampToWorld(this.position, 10);
    for (const airfield of terrain.airfieldList) airfield.resolveAircraftCollision(this, previousAltitude);
    terrain.resolveFieldAircraft(this, previousAltitude);

    const rawNewGround = terrain.getVehicleHeight(this.position.x, this.position.z) + 0.14;
    const newGround = waterY !== null ? Math.max(rawNewGround, waterY - 0.14 + bob) : rawNewGround;
    this.floating = waterY !== null && rawNewGround < waterY - 0.25 && this.position.y <= newGround + 0.22;
    if (this.position.y < newGround) {
      this.position.y = newGround;
      if (this.velocity.y < 0) this.velocity.y = 0;
    }
    if (this.uncontrolled && (this.position.y <= newGround || (fallSpeed > 0 && this.velocity.y >= 0))) {
      this.uncontrolled = false;
      this.velocity.set(0, 0, 0);
      this.visualPitch = this.visualRoll = 0;
      engine.effects.spawnSurfaceEffect(this.position, 'crash');
      if (this.falling || this.diveCrash) {
        this.alive = this.falling = false;
        this.hp = this.armor = 0;
        this.mesh.position.copy(this.position);
        this._wreck(engine, this.crashAttacker, this.crashTeam);
        this.crashAttacker = null;
        return;
      }
      this.takeDamage(Math.min(290, 85 + fallSpeed * 5), null, 'Crash landing', engine, true);
      if (this.alive) engine.sound.playWorldExplosion(this.position, 9);
    }
    this._rearm(dt, terrain, newGround);
    const maxAlt = newGround + 280;
    if (this.position.y > maxAlt) {
      this.position.y = maxAlt;
      if (this.velocity.y > 0) this.velocity.y = 0;
    }

    this.mesh.position.copy(this.position);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.y = this.yaw;
    this.mesh.rotation.x = this.visualPitch;
    this.mesh.rotation.z = this.visualRoll;

    // Enforce helicopter airframe FLIR gimbal up-limit (+10 deg relative to heli pitch!)
    if (this.isScopedGunnerActive()) {
      const maxFlir = this.getFlirMaxPitch();
      this.flirAtUpLimit = this.turretPitch >= maxFlir - 0.015;
      if (this.turretPitch > maxFlir) this.turretPitch = maxFlir;
    } else {
      this.flirAtUpLimit = false;
    }

    // Reset per-frame warning flags (set fresh each frame by enemy SAM trailers & live missiles)
    this.isBeingLocked = false;
    this.samLockProgress = 0;
    this.samLockRemaining = 0;
    this.incomingMissile = false;

    this.inputForward = 0;
    this.inputStrafe = 0;
    this.inputLift = 0;
  }

  dispose() {
    this.stores.dispose();
    disposeModel(this.orbitMarker);
    super.dispose();
  }
}
