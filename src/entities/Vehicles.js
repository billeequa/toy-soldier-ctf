import { batchRigidParts } from '../world/RigidParts.js';
import { disposeModel } from '../world/disposeModel.js';
import * as THREE from '#three';
import { getMilitaryMetalTextures } from '../world/Textures.js';
import { HelicopterStores, MINIGUN_AMMO } from './HelicopterStores.js';

const barGeometry = new THREE.PlaneGeometry();
const barColors = [0x101827, 0x54d788, 0x5cbaff, 0xff7849].map(color =>
  new THREE.MeshBasicMaterial({ color, toneMapped: false }));

const UP = new THREE.Vector3(0, 1, 0);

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
    this._ramCooldowns = new Map();
    this._teamColorBindings = [];
  }

  _finishModel() {
    const paint = new Set(this._teamColorBindings.map(entry => entry.material));
    const moving = new Set([this.minigunBarrel, this.barrel]);
    batchRigidParts(this.mesh, moving, paint);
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
    soldier.velocity.set(0, 3.5, 0);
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

  takeDamage(amount, attacker, weaponName, engine, isExplosive = false) {
    if (!this.alive) return;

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

    const playerInside = this.occupants.some((o) => o && o.isPlayer);
    if (playerInside) {
      engine.sound.playMetalClank(this.type === 'helicopter' ? 0.55 : 0.36);
      engine.hud.flashDamage(this.armor > 0 ? 'armor' : 'red');
      engine.cameraRig.addShake(this.type === 'helicopter' ? 0.16 : 0.22);
    } else if (this.type === 'helicopter') {
      engine.sound.playWorldImpact('metal', this.position, 0.26, 85);
    }

    if (attacker?.isPlayer) {
      const lost = oldHp - Math.max(0, this.hp) + oldArmor - this.armor;
      const impactPos = this.getCenter().clone();
      impactPos.y += 0.8;
      engine.reportDamageFeedback(this, attacker, {
        amount: lost > 0 ? Math.max(1, lost) : 0, remaining, hitShield: oldArmor > 0,
        shieldBroke: oldArmor > 0 && this.armor <= 0, willDie: this.hp <= 0, impactPos,
      });
    }

    if (this.hp <= 0) {
      this.destroy(attacker, weaponName, engine);
    }
  }

  destroy(attacker, weaponName, engine) {
    this.alive = false;
    this.hp = 0;
    this.armor = 0;
    this.mesh.visible = false;

    engine.effects.spawnExplosion(this.getCenter(), 9.2, 0xf97316);
    engine.sound.playWorldExplosion(this.position, 0.58, 166);

    for (let i = 0; i < this.occupants.length; i++) {
      const occ = this.occupants[i];
      if (!occ) continue;
      this.removeOccupant(occ, engine);
      // Helicopter destruction lets you survive & parachute down with heavy damage instead of guaranteed instakill!
      const blastDmg = this.type === 'helicopter' ? 45 : 65;
      occ.takeDamage(blastDmg, attacker, weaponName || `${this.type} Blast`, new THREE.Vector3(0, 6, 0), engine);
    }
  }

  respawn(terrain) {
    this.alive = true;
    this.hp = this.maxHp;
    this.armor = this.maxArmor;
    this.position.copy(this.spawnPos);
    this.position.y = terrain.getHeight(this.spawnPos.x, this.spawnPos.z) + 0.35;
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
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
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
    box(1.08, 0.28, .065, 0, 1.07, 2.585, trim);
    box(1.96, .12, .23, 0, .84, 2.61, steel);
    box(1.96, .13, .23, 0, .75, -2.48, steel);
    box(1.94, .40, .12, 0, 1.36, -2.39, paint);
    box(.55, .065, .06, 0, 1.40, -2.468, trim);
    for (let n = 0; n < 5; n++) box(.055, .22, .051, (n - 2) * .145, 1.07, 2.625, steel);

    const tireGeo = new THREE.CylinderGeometry(.50, .50, .32, 20).rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(.28, .28, .345, 12).rotateZ(Math.PI / 2);
    const treadGeo = new THREE.BoxGeometry(.31, .036, .079);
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
      box(.37, .22, .06, side * .76, 1.11, 2.575, headlights);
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
        for (let j = 0; j < 14; j++) {
          const angle = j * 2 * Math.PI / 14;
          const tread = new THREE.Mesh(treadGeo, rubber);
          tread.position.set(0, .496 * Math.cos(angle), .496 * Math.sin(angle));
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
    this._ramCooldowns.clear();
  }

  update(dt, terrain, engine) {
    if (!this.alive) return;

    const hasDriver = Boolean(this.occupants[0]);
    if (!hasDriver) {
      this.throttle = 0;
      this.steer = 0;
      this.brake = true;
    }

    this.smoothSteer = damp(this.smoothSteer, this.steer, 9.5, dt);

    const maxForward = 22;
    const maxReverse = -9;
    const accel = 19;

    if (this.brake) {
      this.speed = damp(this.speed, 0, 5.8, dt);
    } else if (Math.abs(this.throttle) > 0.05) {
      this.speed += this.throttle * accel * dt;
      this.speed = Math.max(maxReverse, Math.min(maxForward, this.speed));
    } else {
      this.speed = damp(this.speed, 0, 2.2, dt);
    }

    if (Math.abs(this.speed) > 0.4) {
      const turnDir = this.speed >= 0 ? 1 : -1;
      const steerFactor = Math.min(1, Math.abs(this.speed) / 8);
      this.yaw += this.smoothSteer * turnDir * 2.0 * steerFactor * dt;
    }

    const forwardX = Math.sin(this.yaw);
    const forwardZ = Math.cos(this.yaw);
    this.velocity.set(forwardX * this.speed, 0, forwardZ * this.speed);

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    terrain.clampToWorld(this.position, 6);

    const beforeX = this.position.x;
    const beforeZ = this.position.z;
    terrain.resolveObstacleCollision(this.position, 2.2, this.position.y + 1.0);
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

    const groundY = terrain.getHeight(this.position.x, this.position.z);
    this.position.y = damp(this.position.y, groundY + 0.04, 22, dt);
    this.mesh.position.copy(this.position);

    const normal = terrain.getNormal(this.position.x, this.position.z, new THREE.Vector3());
    const yawQuat = new THREE.Quaternion().setFromAxisAngle(UP, this.yaw);
    const tiltQuat = new THREE.Quaternion().setFromUnitVectors(UP, normal);
    this.mesh.quaternion.slerp(tiltQuat.multiply(yawQuat), 1 - Math.exp(-9.5 * dt));

    for (const w of this.wheels) w.rotation.x += this.speed * dt * 1.45;
    for (const p of this.frontWheelPivots) p.rotation.y = this.smoothSteer * 0.42;

    if (Math.abs(this.speed) > 4.2) {
      this._dustTimer = (this._dustTimer || 0) - dt;
      if (this._dustTimer <= 0) {
        this._dustTimer = 0.095;
        const intensity = Math.min(1.35, Math.abs(this.speed) / 14);
        const rx = -forwardZ * 0.92;
        const rz = forwardX * 0.92;
        for (const side of [-1, 1]) {
          engine.effects.spawnVehicleDust(
            {
              x: this.position.x - forwardX * 1.75 + rx * side,
              y: this.position.y + 0.1,
              z: this.position.z - forwardZ * 1.75 + rz * side,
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
    add(this.turretYawGroup, new THREE.CylinderGeometry(.35, .43, .14, 12), steel, 0, .08, 0);
    add(this.turretYawGroup, new THREE.CylinderGeometry(.105, .17, .96, 12), steel, 0, .53, 0);
    add(this.turretPitchGroup, new THREE.BoxGeometry(.22, .22, .55), steel, 0, 0, -.05);
    add(this.turretPitchGroup, new THREE.BoxGeometry(.23, .30, .38), paint, -.24, -.08, -.05);
    add(this.turretPitchGroup, new THREE.BoxGeometry(.19, .26, .05), steel, 0, -.02, -.49);
    add(this.turretPitchGroup, new THREE.CylinderGeometry(.045, .081, .95, 12).rotateX(Math.PI / 2), steel, 0, .02, .62);
    add(this.turretPitchGroup, new THREE.CylinderGeometry(.064, .055, .14, 12).rotateX(Math.PI / 2), steel, 0, .02, 1.12);
    this._finishModel();
  }

  getTurretEyePos(out = new THREE.Vector3()) {
    return this.turretPitchGroup.getWorldPosition(out);
  }

  setTurretAim(point) {
    const direction = point.clone().sub(this.getTurretEyePos());
    this.desiredTurretYaw = Math.atan2(direction.x, direction.z);
    this.desiredTurretPitch = Math.atan2(direction.y, Math.hypot(direction.x, direction.z));
  }

  syncMount() {
    this.turretYawGroup.rotation.y = this.turretYaw - this.yaw;
    this.turretPitchGroup.rotation.x = -this.turretPitch;
  }

  positionSeatOccupant(soldier) {
    if (soldier.seatIndex !== 1) return super.positionSeatOccupant(soldier);
    const back = new THREE.Vector3(0, .03, -.63).applyAxisAngle(UP, this.turretYaw - this.yaw);
    soldier.position.copy(this.mesh.localToWorld(back.add(this.turretYawGroup.position)));
    soldier.yaw = this.turretYaw;
  }

  fireMountedGun(operator, engine) {
    if (!this.alive || !operator?.alive || this.occupants[1] !== operator || this.machineGunCooldown > 0) return false;
    this.machineGunCooldown = 0.12;
    const origin = this.turretPitchGroup.localToWorld(new THREE.Vector3(0, .02, 1.22));
    const direction = new THREE.Vector3(0, 0, 1).applyQuaternion(
      this.turretPitchGroup.getWorldQuaternion(new THREE.Quaternion()));
    if (!operator.isPlayer) {
      const spread = engine.terrain.atmosphere?.isNight ? .075 : .038;
      direction.x += (Math.random() - .5) * spread;
      direction.y += (Math.random() - .5) * spread;
      direction.z += (Math.random() - .5) * spread;
      direction.normalize();
    }
    engine.projectiles.fireHitscan({
      origin, direction, maxRange: 240, damage: 30, vehicleDamage: 14, owner: operator,
      falloffStart: 44, falloffEnd: 190, minDamageMult: 0.48,
      weaponName: 'Technical Machine Gun', color: 0xffdc9d, engine,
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
    const yaw = this.occupants[1] ? this.desiredTurretYaw : this.yaw;
    this.turretYaw = dampAngle(this.turretYaw, yaw, 15, dt);
    const overCab = Math.cos(this.turretYaw - this.yaw) > 0.59;
    const pitch = this.occupants[1] ? this.desiredTurretPitch : 0;
    this.turretPitch = damp(this.turretPitch, THREE.MathUtils.clamp(pitch, overCab ? 0.05 : -0.38, 0.92), 15, dt);
    this.syncMount();
  }

  respawn(terrain) {
    super.respawn(terrain);
    this.desiredTurretYaw = this.turretYaw = this.yaw;
    this.desiredTurretPitch = this.turretPitch = this.machineGunCooldown = 0;
    this.syncMount();
  }
}

/**
 * Aérospatiale SA 316B Alouette III Utility/Gunship Helicopter:
 * - Iconic rounded panoramic bubble glass cabin, exposed dorsal Turbomeca turboshaft engine,
 *   open triangular steel lattice tail boom, 3-blade main & tail rotors, tricycle wheeled landing gear!
 * - Belly armor plate (strong bottom shielding for pilot) + light front/side lower trim!
 * - Underbelly M134 Minigun firing at TRUE 6000 RPM (100 rounds/sec) + accelerating 3D rockets!
 * - Flares [X] + Missile Lock / Incoming Warning + Automatic Parachute on exit/destruction!
 * - Zero-spin, zero-clipping FLIR camera positioned cleanly beneath the fuselage.
 */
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

    this._cockpitLocal = new THREE.Vector3(-0.29, 1.81, 1.26);
    this._seatLocal = new THREE.Vector3(0, 0.95, 1.25);

    this._buildAlouetteIIIMesh();
    this._finishModel();
    this._buildOrbitMarker();
    this.stores = new HelicopterStores(this, scene);
  }

  _buildAlouetteIIIMesh() {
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
      color: 0xe8f6ff,
      transparent: true,
      opacity: 0.095,
      depthWrite: false,
      roughness: 0.085,
      clearcoat: 1,
      clearcoatRoughness: 0.065,
      envMapIntensity: 2,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    const tipStripeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.32, metalness: 0.25 });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const mfdMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });

    // Recessed engine intake louvers and port/starboard running lights.
    for (const side of [-1, 1]) {
      const light = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6),
        side > 0 ? beaconMat : mfdMat);
      light.position.set(side * 0.95, 1.2, 1.57);
      this.mesh.add(light);
      for (let i = 0; i < 6; i++) {
        const vent = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.21, 0.055), armorMat);
        vent.position.set(side * 0.91, 1.17, 0.02 + i * 0.11);
        vent.rotation.x = -0.32;
        this.mesh.add(vent);
      }
    }

    // 1. Heavy Belly Armor Skid-Plate + Reinforced Front Ballistic Chin Plate!
    const bellyArmor = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.2, 3.2), armorMat);
    bellyArmor.position.set(0, 0.86, 0.92);
    bellyArmor.castShadow = true;
    const chinArmor = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.44, 0.62), armorMat);
    chinArmor.position.set(0, 1.06, 2.28);
    chinArmor.rotation.x = 0.42;
    chinArmor.castShadow = true;
    this.mesh.add(bellyArmor, chinArmor);

    // Connect the nose, belly and aft cabin with a continuous oval skin.
    const sections = [
      [-1.53, 1.41, .05, .07], [-1.24, 1.34, .51, .25], [-.62, 1.26, .85, .32],
      [.24, 1.19, .92, .34], [1.30, 1.15, .91, .32], [2.14, 1.11, .78, .26],
      [2.54, 1.12, .52, .17], [2.71, 1.14, .16, .08], [2.74, 1.14, .025, .02],
    ];
    const skinVertices = [];
    const skinUvs = [];
    const skinFaces = [];
    const sides = 28;
    for (const [i, [z, y, width, depth]] of sections.entries()) {
      for (let j = 0; j <= sides; j++) {
        const angle = j / sides * Math.PI * 2;
        skinVertices.push(width * Math.cos(angle), y + depth * Math.sin(angle), z);
        skinUvs.push(j / sides, i / (sections.length - 1));
        if (i < sections.length - 1 && j < sides) {
          const a = i * (sides + 1) + j;
          const b = a + sides + 1;
          skinFaces.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
    const skin = new THREE.BufferGeometry();
    skin.setAttribute('position', new THREE.Float32BufferAttribute(skinVertices, 3));
    skin.setAttribute('uv', new THREE.Float32BufferAttribute(skinUvs, 2));
    skin.setIndex(skinFaces);
    skin.computeVertexNormals();
    const cabinTub = new THREE.Mesh(skin, bodyMat);
    cabinTub.castShadow = cabinTub.receiveShadow = true;
    this.mesh.add(cabinTub);

    // Sleek tapered teardrop rear fuselage & streamlined dorsal fairing (no blocky cylinder!)
    const rearCabin = new THREE.Mesh(new THREE.SphereGeometry(1.04, 18, 14), bodyMat);
    rearCabin.scale.set(0.92, 0.82, 1.38);
    rearCabin.position.set(0, 1.72, -0.35);
    rearCabin.castShadow = true;
    const cabinRoof = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.16, 1.98), bodyMat);
    cabinRoof.position.set(0, 2.44, 0.65);
    this.mesh.add(rearCabin, cabinRoof);
    for (const side of [-1, 1]) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(.23, .085, .64), darkMat);
      step.position.set(side * 1.02, .88, .58);
      this.mesh.add(step);
      const rail = new THREE.Mesh(new THREE.CapsuleGeometry(.039, 1.33, 5, 10).rotateX(Math.PI / 2), accentMat);
      rail.position.set(side * .92, 1.32, .57);
      this.mesh.add(rail);
      const latch = new THREE.Mesh(new THREE.BoxGeometry(.039, .048, .19), steelMat);
      latch.position.set(side * .93, 1.50, .38);
      this.mesh.add(latch);
    }

    // Dual nose landing floodlights + dorsal red anti-collision beacon
    for (const sx of [-0.46, 0.46]) {
      const lampPod = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.18, 10).rotateX(Math.PI / 2), darkMat);
      lampPod.position.set(sx, 0.96, 2.56);
      const lampLens = new THREE.Mesh(new THREE.CircleGeometry(0.068, 10), lampMat);
      lampLens.position.set(sx, 0.96, 2.66);
      this.mesh.add(lampPod, lampLens);
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), beaconMat);
    beacon.position.set(0, 2.62, 1.38);
    this.mesh.add(beacon);

    // 2. Signature Alouette III Panoramic Rounded Bubble Canopy (glossy & reflective!)
    const bubbleNose = new THREE.Mesh(
      new THREE.SphereGeometry(0.94, 40, 24, 0, Math.PI, Math.PI * 0.13, Math.PI * 0.69),
      glassMat
    );
    bubbleNose.scale.set(0.98, 0.88, 1.44);
    bubbleNose.position.set(0, 1.66, 1.48);
    this.mesh.add(bubbleNose);

    // The thin canopy frames follow the glass instead of intersecting the cabin.
    for (const azimuth of [0.10, Math.PI / 2, Math.PI - 0.10]) {
      const points = [];
      for (let n = 0; n <= 18; n++) {
        const polar = Math.PI * (.13 + .69 * n / 18);
        points.push(new THREE.Vector3(
          -.93 * Math.cos(azimuth) * Math.sin(polar), 1.66 + .83 * Math.cos(polar),
          1.48 + 1.36 * Math.sin(azimuth) * Math.sin(polar)
        ));
      }
      const rail = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 18, .018, 7, false);
      this.mesh.add(new THREE.Mesh(rail, darkMat));
    }

    // Recessed analog instruments below the pilot's sightline.
    const dash = new THREE.Group();
    dash.position.set(0, 1.36, 1.96);
    dash.rotation.x = 0.28;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.29, 0.13), armorMat);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.43, 0.055, 0.22), darkMat);
    visor.position.set(0, 0.153, -0.027);
    dash.add(panel, visor);
    const dialFace = new THREE.CircleGeometry(0.082, 24).rotateY(Math.PI);
    const bezel = new THREE.TorusGeometry(0.086, 0.008, 6, 24);
    const dialInk = new THREE.MeshBasicMaterial({ color: 0xaad4cb });
    for (const [i, x] of [-0.54, -0.33, -0.12, 0.10, 0.33, 0.54].entries()) {
      const face = new THREE.Mesh(dialFace, darkMat);
      const rim = new THREE.Mesh(bezel, steelMat);
      face.position.set(x, 0.023, -0.071);
      rim.position.copy(face.position);
      dash.add(face, rim);
      for (let t = 0; t <= 8; t++) {
        const angle = (t - 4) * 0.52;
        const mark = new THREE.Mesh(new THREE.BoxGeometry(0.005, t % 2 ? 0.009 : 0.017, 0.003), dialInk);
        mark.position.set(x + Math.sin(angle) * 0.066, 0.023 + Math.cos(angle) * 0.066, -0.073);
        mark.rotation.z = -angle;
        dash.add(mark);
      }
      const needle = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.069, 0.003), tipStripeMat);
      const angle = i * 0.51 - 1.4;
      needle.position.set(x + Math.sin(angle) * 0.02, 0.023 + Math.cos(angle) * 0.02, -0.075);
      needle.rotation.z = -angle;
      dash.add(needle);
    }
    for (let i = 0; i < 7; i++) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.013, 0.008), i === 0 ? beaconMat : mfdMat);
      lamp.position.set(i * 0.044 - 0.132, -0.104, -0.072);
      dash.add(lamp);
    }
    batchRigidParts(dash);
    this.mesh.add(dash);

    // 3. Exposed Chrome Dorsal Turbomeca Artouste Turboshaft Engine!
    const turbine = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 1.92, 16).rotateX(Math.PI / 2), steelMat);
    turbine.position.set(0, 2.64, -1.15);
    turbine.castShadow = true;
    const engineDeck = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.32, 1.7), bodyMat);
    engineDeck.position.set(0, 2.38, -1.05);
    const intakeBell = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.32, 12).rotateX(Math.PI / 2), darkMat);
    intakeBell.position.set(0, 2.64, -0.14);
    const exhaustPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.78, 12).rotateX(Math.PI / 2), darkMat);
    exhaustPipe.position.set(0.16, 2.6, -2.34);
    exhaustPipe.rotation.y = -0.22;
    this.mesh.add(turbine, engineDeck, intakeBell, exhaustPipe);

    // 4. Iconic Alouette III Open Triangular Steel Lattice Tail Boom!
    const boomRootPts = [
      new THREE.Vector3(-0.52, 1.52, -1.05),
      new THREE.Vector3(0.52, 1.52, -1.05),
      new THREE.Vector3(0, 2.28, -1.05),
    ];
    const boomTipPts = [
      new THREE.Vector3(-0.12, 1.72, -7.25),
      new THREE.Vector3(0.12, 1.72, -7.25),
      new THREE.Vector3(0, 1.98, -7.25),
    ];

    const addStrut = (a, b, radius = 0.042, mat = bodyMat) => {
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 6), mat);
      cyl.position.copy(a).add(b).multiplyScalar(0.5);
      cyl.quaternion.setFromUnitVectors(UP, dir.normalize());
      cyl.castShadow = true;
      this.mesh.add(cyl);
    };

    for (let k = 0; k < 3; k++) {
      addStrut(boomRootPts[k], boomTipPts[k], 0.048, bodyMat);
    }
    const bays = 6;
    for (let i = 0; i <= bays; i++) {
      const f = i / bays;
      const p0 = boomRootPts[0].clone().lerp(boomTipPts[0], f);
      const p1 = boomRootPts[1].clone().lerp(boomTipPts[1], f);
      const p2 = boomRootPts[2].clone().lerp(boomTipPts[2], f);
      addStrut(p0, p1, 0.028, steelMat);
      addStrut(p1, p2, 0.028, steelMat);
      addStrut(p2, p0, 0.028, steelMat);
      if (i < bays) {
        const fNext = (i + 1) / bays;
        const n0 = boomRootPts[0].clone().lerp(boomTipPts[0], fNext);
        const n1 = boomRootPts[1].clone().lerp(boomTipPts[1], fNext);
        const n2 = boomRootPts[2].clone().lerp(boomTipPts[2], fNext);
        addStrut(p0, n2, 0.022, steelMat);
        addStrut(p1, n2, 0.022, steelMat);
        addStrut(p0, n1, 0.022, steelMat);
      }
    }

    // Mid-boom horizontal stabilizer with vertical endplate fins + ventral tail guard skid
    const hStab = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.07, 0.56), accentMat);
    hStab.position.set(0, 1.82, -5.35);
    this.mesh.add(hStab);
    for (const sx of [-1.18, 1.18]) {
      const tipFin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.58, 0.52), accentMat);
      tipFin.position.set(sx, 1.88, -5.35);
      this.mesh.add(tipFin);
    }
    addStrut(new THREE.Vector3(0, 1.65, -6.5), new THREE.Vector3(0, 1.12, -7.25), 0.032, steelMat);

    // Tall swept vertical tail fin + gearbox fairing
    const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.82, 0.98), bodyMat);
    vFin.position.set(0, 2.38, -7.25);
    vFin.rotation.x = 0.22;
    const finBand = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.88), accentMat);
    finBand.position.set(0, 2.74, -7.32);
    finBand.rotation.x = 0.22;
    this.mesh.add(vFin, finBand);

    // 5. Signature Alouette III Tricycle Wheeled Landing Gear + Oleo Struts!
    const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.16, 12).rotateZ(Math.PI / 2);
    addStrut(new THREE.Vector3(0, 0.88, 2.02), new THREE.Vector3(0, 0.26, 2.15), 0.04, steelMat);
    const noseWheel = new THREE.Mesh(wheelGeo, darkMat);
    noseWheel.position.set(0, 0.24, 2.15);
    this.mesh.add(noseWheel);
    for (const sx of [-1, 1]) {
      addStrut(new THREE.Vector3(sx * 0.78, 0.98, 0.1), new THREE.Vector3(sx * 1.48, 0.3, -0.05), 0.048, steelMat);
      addStrut(new THREE.Vector3(sx * 0.78, 1.42, -0.25), new THREE.Vector3(sx * 1.48, 0.3, -0.05), 0.036, steelMat);
      const mainW = new THREE.Mesh(wheelGeo, darkMat);
      mainW.scale.setScalar(1.18);
      mainW.position.set(sx * 1.54, 0.28, -0.05);
      this.mesh.add(mainW);
    }

    // 6. Underbelly M134 6-Barrel Rotary Minigun + Side Rocket Pods!
    const gunMount = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.22, 10), darkMat);
    gunMount.position.set(0, 0.68, 0.95);
    const gunHousing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.56), darkMat);
    gunHousing.position.set(0, 0.52, 1.05);
    this.mesh.add(gunMount, gunHousing);

    this.minigunBarrel = new THREE.Group();
    this.minigunBarrel.position.set(0, 0.5, 1.65);
    for (let b = 0; b < 6; b++) {
      const ang = (b / 6) * Math.PI * 2;
      const brl = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.15, 6).rotateX(Math.PI / 2), steelMat);
      brl.position.set(Math.cos(ang) * 0.068, Math.sin(ang) * 0.068, 0.32);
      this.minigunBarrel.add(brl);
    }
    this.mesh.add(this.minigunBarrel);

    for (const sx of [-1.42, 1.42]) {
      addStrut(new THREE.Vector3(sx * 0.58, 1.12, 0.25), new THREE.Vector3(sx, 1.12, 0.25), 0.05, darkMat);
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.38, 12).rotateX(Math.PI / 2), armorMat);
      pod.position.set(sx, 1.08, 0.38);
      const podCap = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.18, 12).rotateX(Math.PI / 2), accentMat);
      podCap.position.set(sx, 1.08, 0.72);
      this.mesh.add(pod, podCap);
    }

    // 7. Signature 3-Blade Main Rotor (with yellow safety tips!) + 3-Blade Tail Rotor!
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.72, 12), steelMat);
    mast.position.set(0, 2.86, 0.18);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.18, 14), darkMat);
    hub.position.set(0, 3.24, 0.18);
    this.mesh.add(mast, hub);

    this.mainRotor = new THREE.Group();
    this.mainRotor.position.set(0, 3.3, 0.18);
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const bladeWrap = new THREE.Group();
      bladeWrap.rotation.y = ang;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.036, 5.2), darkMat);
      blade.position.z = 2.65;
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.04, 0.42), tipStripeMat);
      tip.position.z = 4.98;
      bladeWrap.add(blade, tip);
      this.mainRotor.add(bladeWrap);
    }
    this.mesh.add(this.mainRotor);

    this.tailRotor = new THREE.Group();
    this.tailRotor.position.set(0.18, 2.38, -7.28);
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const tbWrap = new THREE.Group();
      tbWrap.rotation.x = ang;
      const tb = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.92, 0.12), darkMat);
      tb.position.y = 0.46;
      const tTip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.125), tipStripeMat);
      tTip.position.y = 0.84;
      tbWrap.add(tb, tTip);
      this.tailRotor.add(tbWrap);
    }
    this.mesh.add(this.tailRotor);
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
   * - Direct through upper panoramic glass bubble: full damage to pilot!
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

    // Decoy every active heat-seeking SAM missile currently tracking this helicopter!
    if (engine.projectiles) {
      engine.projectiles.decoyMissilesTargeting(this, this.activeFlarePos);
    }

    if (this.occupants[0] && this.occupants[0].isPlayer) {
      engine.sound.playVehicleToggle(true);
      engine.hud.showBanner('FLARES DEPLOYED! MISSILES DECOYED', 2.0);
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
    const y = terrain.getHeight(x, z) + 0.35;
    this.orbitMarker.position.set(x, y, z);
  }

  removeOccupant(soldier, engine = null) {
    const highEnough = this.altitudeAGL > 5.5;
    super.removeOccupant(soldier, engine);
    this.flightState = 'free';
    this.orbitMarker.visible = false;
    this.stores.clearMarker();
    this.scopeBlend = 0;
    this.mesh.visible = this.alive;

    // Automatically deploy 3D parachute when jumping out of or losing a helicopter in the air!
    if (highEnough && soldier.alive) {
      soldier.deployParachute(engine);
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

  applyLook(dx, dy, lookMult = 1.0, adsMult = 1.0, invertHeliY = false) {
    const yDelta = invertHeliY ? -dy : dy;
    if (this.isScopedGunnerActive()) {
      const sens = 0.0011 * lookMult * adsMult;
      this.turretYaw -= dx * sens;
      this.turretPitch -= yDelta * sens;
      this.turretPitch = Math.max(-1.35, Math.min(0.2, this.turretPitch));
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
    const muzzle = inFlir
      ? new THREE.Vector3(this.position.x, this.position.y - 1.55, this.position.z)
      : new THREE.Vector3(0, 0.5, 2.2).applyQuaternion(this.mesh.quaternion).add(this.position);

    const spread = inFlir ? 0.014 : 0.024;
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
    dir.normalize();

    engine.projectiles.fireHitscan({
      origin: muzzle,
      direction: dir,
      maxRange: 300,
      damage: 19, // 16.67 rps * 19 = ~317 DPS crisp & smooth!
      falloffStart: 100,
      falloffEnd: 260,
      minDamageMult: 0.45,
      owner: pilot,
      weaponName: 'M134 Minigun',
      color: Math.random() < 0.5 ? 0xfef08a : 0x86efac,
      lightImpact: true,
      engine,
    });

    if (this.minigunBarrel) this.minigunBarrel.rotation.z += 0.9;

    if (this.minigunSoundCooldown <= 0) {
      this.minigunSoundCooldown = 0.06;
      if (pilot.isPlayer) {
        engine.sound.playShot('minigun', 0.24);
        engine.cameraRig.addShake(inFlir ? 0.01 : 0.022);
      } else {
        engine.sound.playWorldShot('minigun', 0.19, this.position, 132);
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

  applyLoadout(ids) {
    if (!this.stores.configure(ids)) return false;
    this.minigunAmmo = MINIGUN_AMMO;
    return true;
  }

  addOccupant(soldier, preferDriver = true) {
    if (!super.addOccupant(soldier, preferDriver)) return false;
    if (!soldier.isPlayer && soldier.team === 'red' && this.team === 'red' && !this.botOutfitted &&
        this.spawnPos.distanceToSquared(this.position) < 9 ** 2) {
      this.botOutfitted = true;
      this.stores.outfitBot(soldier.id + soldier.deaths + this.sorties);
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
    this.minigunAccum = this.minigunSoundCooldown = 0;
    this.inputForward = this.inputStrafe = this.inputLift = 0;
    this.flareCooldown = this.flaresActiveTimer = this.warningBeepTimer = 0;
    this.isBeingLocked = this.incomingMissile = false;
    this.altitudeAGL = 0;
    this.orbitMarker.visible = false;
    this.botOutfitted = false;
    this.sorties++;
    this.applyLoadout(['rockets']);
  }

  update(dt, terrain, engine) {
    if (!this.alive) return;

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
    const targetRotor = piloted ? 25 : 1.5;
    this.rotorSpeed = damp(this.rotorSpeed, targetRotor, 3.2, dt);
    if (this.mainRotor) this.mainRotor.rotation.y += this.rotorSpeed * dt;
    if (this.tailRotor) this.tailRotor.rotation.x += this.rotorSpeed * 1.8 * dt;

    const targetScope = playerPiloting && this.isScopedGunnerActive() ? 1 : 0;
    this.scopeBlend = damp(this.scopeBlend, targetScope, 12, dt);

    // Hide entire helicopter mesh when player is looking through FLIR camera -> ZERO clipping ever!
    this.mesh.visible = !(playerPiloting && this.isScopedGunnerActive());

    const groundY = terrain.getHeight(this.position.x, this.position.z) + 0.14;
    this.altitudeAGL = Math.max(0, this.position.y - groundY);

    if (piloted) {
      if (this.flightState === 'orbit') {
        this.orbitRadius = Math.max(24, Math.min(64, this.orbitRadius - this.inputForward * 14 * dt));
        this.orbitAltitude = Math.max(16, Math.min(62, this.orbitAltitude + this.inputLift * 14 * dt));
        this.orbitAngle += this.orbitDirection * (15.0 / Math.max(20, this.orbitRadius)) * dt;

        const targetX = this.orbitCenter.x + Math.sin(this.orbitAngle) * this.orbitRadius;
        const targetZ = this.orbitCenter.z + Math.cos(this.orbitAngle) * this.orbitRadius;
        const targetGround = terrain.getHeight(targetX, targetZ);
        const targetY = Math.max(targetGround + 16, this.orbitCenter.y + this.orbitAltitude);

        const desiredVx = (targetX - this.position.x) * 2.0;
        const desiredVy = (targetY - this.position.y) * 2.2;
        const desiredVz = (targetZ - this.position.z) * 2.0;

        this.velocity.x = damp(this.velocity.x, Math.max(-25, Math.min(25, desiredVx)), 3.5, dt);
        this.velocity.y = damp(this.velocity.y, Math.max(-14, Math.min(14, desiredVy)), 3.8, dt);
        this.velocity.z = damp(this.velocity.z, Math.max(-25, Math.min(25, desiredVz)), 3.5, dt);

        if (Math.hypot(this.velocity.x, this.velocity.z) > 2.0) {
          this.yaw = dampAngle(this.yaw, Math.atan2(this.velocity.x, this.velocity.z), 3.0, dt);
        }
        this.pitch = damp(this.pitch, 0.05, 4.0, dt);
        this.visualPitch = damp(this.visualPitch, 0.06, 4.0, dt);
        this.orbitMarker.rotation.y += dt * 1.3;
      } else if (this.flightState === 'hover' || this.flightState === 'select_orbit') {
        if (this.flightState === 'select_orbit') {
          this.yaw = dampAngle(this.yaw, this.targetYaw, 8.0, dt);
          this.pitch = damp(this.pitch, this.targetPitch, 8.0, dt);
          this.orbitMarker.rotation.y += dt * 2.2;
        } else {
          this.hoverAltitude = Math.max(10, Math.min(62, this.hoverAltitude + this.inputLift * 14 * dt));
          this.yaw = dampAngle(this.yaw, this.turretYaw, 1.2, dt);
          this.pitch = damp(this.pitch, 0, 5.0, dt);
        }

        const desiredY = groundY + this.hoverAltitude;
        const desiredVy = (desiredY - this.position.y) * 2.4;
        const fwdX = Math.sin(this.yaw);
        const fwdZ = Math.cos(this.yaw);
        const rightX = -Math.cos(this.yaw);
        const rightZ = Math.sin(this.yaw);
        const nudge = this.flightState === 'hover' ? 8 : 4;
        this.velocity.x = damp(this.velocity.x, (fwdX * this.inputForward + rightX * this.inputStrafe) * nudge, 3.6, dt);
        this.velocity.z = damp(this.velocity.z, (fwdZ * this.inputForward + rightZ * this.inputStrafe) * nudge, 3.6, dt);
        this.velocity.y = damp(this.velocity.y, Math.max(-14, Math.min(14, desiredVy)), 4.0, dt);

        this.visualPitch = damp(this.visualPitch, this.flightState === 'select_orbit' ? this.pitch : 0.02, 5.0, dt);
      } else {
        this.yaw = dampAngle(this.yaw, this.targetYaw, 7.0, dt);
        this.pitch = damp(this.pitch, this.targetPitch, 7.0, dt);

        const fwdX = Math.sin(this.yaw);
        const fwdZ = Math.cos(this.yaw);
        const rightX = -Math.cos(this.yaw);
        const rightZ = Math.sin(this.yaw);

        const maxHoriz = 26;
        const desiredVx = (fwdX * this.inputForward + rightX * this.inputStrafe) * maxHoriz;
        const desiredVz = (fwdZ * this.inputForward + rightZ * this.inputStrafe) * maxHoriz;

        let desiredVy = this.inputLift * 16;
        if (Math.abs(this.inputForward) > 0.1) {
          desiredVy += -this.pitch * this.inputForward * 13;
          if (this.altitudeAGL < 4 && this.inputForward > 0 && desiredVy < 5) {
            desiredVy = 6.5;
          }
        }

        this.velocity.x = damp(this.velocity.x, desiredVx, 3.0, dt);
        this.velocity.z = damp(this.velocity.z, desiredVz, 3.0, dt);
        this.velocity.y = damp(this.velocity.y, desiredVy, 3.6, dt);

        this.visualPitch = damp(this.visualPitch, Math.max(-0.48, Math.min(0.45, this.pitch + this.inputForward * 0.08)), 5.0, dt);
      }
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
    const bank = piloted ? THREE.MathUtils.clamp(lateralBank - turnRate * 0.27, -0.55, 0.55) : 0;
    this.visualRoll = damp(this.visualRoll, bank, 4.6, dt);

    const previousAltitude = this.position.y;
    this.position.addScaledVector(this.velocity, dt);
    terrain.clampToWorld(this.position, 10);
    for (const airfield of terrain.airfieldList) airfield.resolveAircraftCollision(this, previousAltitude);
    terrain.resolveFieldAircraft(this, previousAltitude);

    const newGround = terrain.getHeight(this.position.x, this.position.z) + 0.14;
    if (this.position.y < newGround) {
      this.position.y = newGround;
      if (this.velocity.y < 0) this.velocity.y = 0;
    }
    const maxAlt = newGround + 78;
    if (this.position.y > maxAlt) {
      this.position.y = maxAlt;
      if (this.velocity.y > 0) this.velocity.y = 0;
    }

    this.mesh.position.copy(this.position);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.y = this.yaw;
    this.mesh.rotation.x = this.visualPitch;
    this.mesh.rotation.z = this.visualRoll;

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
