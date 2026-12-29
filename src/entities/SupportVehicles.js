import * as THREE from '#three';
import { BaseVehicle, PickupVehicle, damp, dampAngle } from './Vehicles.js';
import { getMilitaryMetalTextures } from '../world/Textures.js';

const UP = new THREE.Vector3(0, 1, 0);

// The launcher rides on the bed and has its own operator seat.
export class AATruckVehicle extends PickupVehicle {
  constructor(options) {
    super({ ...options, type: 'aa_truck', maxHp: 380, maxArmor: 200 });
    this.aaKind = 'sam';
    this.turretYaw = this.desiredTurretYaw = this.yaw;
    this.turretPitch = this.desiredTurretPitch = 0.25;
    this.fireCooldown = 0;
    this.samAmmo = 4;
    this.samReloadTimer = 0;
    this.lockTarget = null;
    this.lockTimer = 0;
    this.lockRequired = 4.2;
    this.losBlocked = false;
    this.turretYawGroup = new THREE.Group();
    this.turretYawGroup.position.set(0, 1.22, -1.3);
    this.turretPitchGroup = new THREE.Group();
    this.turretPitchGroup.position.y = 1.04;
    this.mesh.add(this.turretYawGroup);
    this.turretYawGroup.add(this.turretPitchGroup);
    this._buildLauncher();
    this._finishModel();
    this.syncMount();
  }

  _buildLauncher() {
    const olive = new THREE.MeshStandardMaterial({ color: 0x626b4f, roughness: 0.6, metalness: .38 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x282e33, roughness: 0.58, metalness: .60 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x878f91, roughness: 0.31, metalness: .66 });
    const cap = new THREE.MeshStandardMaterial({ color: 0xb86d3f, roughness: 0.48 });
    const add = (group, geometry, material, x, y, z) => {
      const part = new THREE.Mesh(geometry, material);
      part.position.set(x, y, z);
      part.castShadow = true;
      group.add(part);
      return part;
    };

    add(this.turretYawGroup, new THREE.CylinderGeometry(.52, .58, .17, 16), steel, 0, .1, 0);
    add(this.turretYawGroup, new THREE.BoxGeometry(.82, .85, .85), dark, 0, .51, 0);
    add(this.turretPitchGroup, new THREE.BoxGeometry(1.16, .14, 1.28), dark, 0, -.26, -.10);
    const tube = new THREE.CylinderGeometry(.17, .17, 1.76, 14).rotateX(Math.PI / 2);
    const rim = new THREE.TorusGeometry(.145, .027, 8, 14);
    const closure = new THREE.CircleGeometry(.14, 14);
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * .38;
      add(this.turretPitchGroup, tube, olive, x, 0, 0);
      add(this.turretPitchGroup, rim, steel, x, 0, .88);
      add(this.turretPitchGroup, rim, dark, x, 0, -.88);
      add(this.turretPitchGroup, closure, cap, x, 0, .887);
    }
    const antenna = add(this.turretYawGroup, new THREE.BoxGeometry(.52, .37, .11), steel, .59, .76, -.42);
    antenna.rotation.x = -.30;
    add(this.turretYawGroup, new THREE.BoxGeometry(.11, .52, .12), dark, .59, .48, -.42);
  }

  getTurretEyePos(out = new THREE.Vector3()) {
    return this.turretPitchGroup.getWorldPosition(out);
  }

  getTurretForward(out = new THREE.Vector3()) {
    return out.set(0, 0, 1).applyQuaternion(this.turretPitchGroup.getWorldQuaternion(new THREE.Quaternion()));
  }

  syncMount() {
    this.turretYawGroup.rotation.y = this.turretYaw - this.yaw;
    this.turretPitchGroup.rotation.x = -this.turretPitch;
  }

  setTurretAim(yaw, pitch) {
    this.desiredTurretYaw = yaw;
    this.desiredTurretPitch = Math.max(-0.18, Math.min(1.25, pitch));
  }

  /**
   * Verifies uninterrupted direct Line-Of-Sight from the SAM radar/launcher to an airborne target.
   * Hills, ridges, buildings/hangars, and heavy cover obstacles block radar lock!
   */
  hasDirectLOS(origin, targetPos, terrain) {
    if (!terrain) return true;
    const dx = targetPos.x - origin.x;
    const dy = targetPos.y - origin.y;
    const dz = targetPos.z - origin.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 4) return true;

    // 1. Buildings, bunkers, and hangars block radar LOS
    if (terrain.structureBetween(origin, targetPos, 0.15)) return false;

    // 2. Raymarch terrain height & heavy obstacles (hills/ridges/boulders/concrete walls block LOS!)
    const inv = 1 / dist;
    const ux = dx * inv;
    const uy = dy * inv;
    const uz = dz * inv;
    const samplePt = new THREE.Vector3();
    const maxAlong = Math.max(4.5, dist - 4.0);
    for (let along = 4.0; along < maxAlong; along += 3.0) {
      const px = origin.x + ux * along;
      const py = origin.y + uy * along;
      const pz = origin.z + uz * along;
      if (py <= terrain.getHeight(px, pz) + 0.35) return false;
      samplePt.set(px, py, pz);
      const ob = terrain.findHitObstacle(samplePt);
      if (ob && ob.kind !== 'tree' && ob.kind !== 'barrel') return false;
    }
    return true;
  }

  positionSeatOccupant(soldier) {
    if (soldier.seatIndex !== 1) return super.positionSeatOccupant(soldier);
    soldier.position.copy(this.mesh.localToWorld(new THREE.Vector3(.58, 1.24, -1.90)));
    soldier.yaw = this.turretYaw;
  }

  fireAA(engine) {
    const gunner = this.occupants[1];
    if (!gunner || !gunner.alive) return false;

    if (this.samReloadTimer > 0 || this.fireCooldown > 0) return false;
    if (!this.lockTarget || !this.lockTarget.alive || this.lockTimer < this.lockRequired) {
      return false;
    }
    const turretOrigin = this.getTurretEyePos(new THREE.Vector3());
    if (!this.hasDirectLOS(turretOrigin, this.lockTarget.getCenter(), engine.terrain)) {
      this.lockTimer = 0;
      this.lockTarget = null;
      this.losBlocked = true;
      return false;
    }

    this.samAmmo--;
    this.fireCooldown = 5.5;
    if (this.samAmmo <= 0) {
      this.samReloadTimer = 11.0;
    }

    const dir = this.getTurretForward();
    const origin = turretOrigin.addScaledVector(dir, 1.08);

    // Launch active Heat-Seeking SAM Missile!
    engine.projectiles.spawnExplosive({
      origin,
      velocity: dir.multiplyScalar(28),
      acceleration: 82,
      maxSpeed: 138,
      homingTarget: this.lockTarget,
      turnRate: 3.4,
      owner: gunner,
      weaponName: 'SAM Missile',
      damage: 195,
      blastRadius: 11.0,
      fuse: 8.0,
      explodeOnImpact: true,
      gravity: 0.4,
      shape: 'missile',
    });

    this.lockTimer = 0; // require fresh lock for next missile
    if (gunner.isPlayer) {
      engine.sound.playShot('rocket', 0.42);
      engine.cameraRig.addShake(0.28);
      engine.hud.showBanner('SAM LAUNCHED! TRACKING TARGET', 1.8);
    } else {
      engine.sound.playWorldShot('rocket', 0.29, origin, 160);
    }
    return true;
  }

  update(dt, terrain, engine) {
    if (!this.alive) return;
    super.update(dt, terrain, engine);
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.samReloadTimer > 0) {
      this.samReloadTimer = Math.max(0, this.samReloadTimer - dt);
      if (this.samReloadTimer === 0) this.samAmmo = 4;
    }

    this.turretYaw = dampAngle(this.turretYaw, this.desiredTurretYaw, 5.5, dt);
    this.turretPitch = damp(this.turretPitch, this.desiredTurretPitch, 5.5, dt);
    this.syncMount();

    // 3. SAM 4.2-Second Heat-Seeking Lock Logic (STRICTLY requires direct Line-Of-Sight!)
    const gunner = this.occupants[1];
    this.losBlocked = false;
    if (gunner && gunner.alive && this.samReloadTimer <= 0 && this.fireCooldown <= 0) {
      const aimDir = this.getTurretForward();
      const turretOrigin = this.getTurretEyePos(new THREE.Vector3());
      let bestHeli = null;
      let bestDot = 0.945; // ~19° seeker cone
      let blockedInCone = false;

      for (const v of engine.vehicles) {
        if (v.type !== 'helicopter' || !v.alive) continue;
        const occTeam = v.getOccupiedTeam();
        if (!occTeam || occTeam === gunner.team) continue;

        const center = v.getCenter();
        const toHeli = new THREE.Vector3().subVectors(center, turretOrigin);
        const dist = toHeli.length();
        if (dist > 310 || dist < 10) continue;
        const dot = toHeli.normalize().dot(aimDir);
        if (dot > bestDot) {
          if (!this.hasDirectLOS(turretOrigin, center, terrain)) {
            blockedInCone = true;
            continue;
          }
          bestDot = dot;
          bestHeli = v;
        }
      }

      this.losBlocked = !bestHeli && blockedInCone;

      if (bestHeli) {
        if (this.lockTarget !== bestHeli) {
          this.lockTarget = bestHeli;
          this.lockTimer = 0;
        }
        const prevSec = Math.floor(this.lockTimer * 2.5);
        this.lockTimer = Math.min(this.lockRequired, this.lockTimer + dt);
        const progress = this.lockTimer / this.lockRequired;
        bestHeli.isBeingLocked = true;
        bestHeli.samLockProgress = Math.max(bestHeli.samLockProgress || 0, progress);
        bestHeli.samLockRemaining = Math.max(0, this.lockRequired - this.lockTimer);

        if (gunner.isPlayer && Math.floor(this.lockTimer * 2.5) > prevSec) {
          engine.sound.playVehicleToggle(this.lockTimer >= this.lockRequired);
        }
      } else {
        // Lose lock immediately if LOS is broken by a hill/building, or decay if aimed away
        this.lockTimer = this.losBlocked ? 0 : Math.max(0, this.lockTimer - dt * 1.8);
        if (this.lockTimer <= 0.01) this.lockTarget = null;
      }
    } else {
      this.lockTimer = 0;
      this.lockTarget = null;
    }

  }

  respawn(terrain) {
    super.respawn(terrain);
    this.turretYaw = this.desiredTurretYaw = this.yaw;
    this.turretPitch = this.desiredTurretPitch = .25;
    this.fireCooldown = this.samReloadTimer = this.lockTimer = 0;
    this.samAmmo = 4;
    this.lockTarget = null;
    this.losBlocked = false;
    this.syncMount();
  }
}

/**
 * Vietnam-Era River Patrol Gunboat (PBR Mk II):
 * - Low-profile fiberglass V-hull, angled bow deck, armored twin .50-cal bow gun tub,
 *   open helm console with radar arch, aft 360° gunner ring, and twin jet-drive wake!
 * - Seat 0: Helmsman + Bow Twin .50-Cal Gun (steer AND shoot!)
 * - Seat 1: Aft 360° Heavy Turret Gunner (ride & shoot while someone else drives!)
 */
export class GunboatVehicle extends BaseVehicle {
  constructor({ id, team, spawnPos, spawnYaw, scene }) {
    super({
      id,
      type: 'gunboat',
      team,
      spawnPos,
      spawnYaw,
      maxHp: 360,
      maxArmor: 140,
      hitRadius: 3.1,
      seatCount: 2,
      scene,
    });
    this.speed = 0;
    this.throttle = 0;
    this.steer = 0;
    this.smoothSteer = 0;
    this.bowGunCooldown = 0;
    this.aftGunCooldown = 0;
    this.wakeTimer = 0;
    this.bobPhase = Math.random() * Math.PI * 2;

    this.bowTurret = new THREE.Group();
    this.aftTurret = new THREE.Group();
    this._buildPBRMesh();
    this._finishModel();
  }

  _buildPBRMesh() {
    const metalTex = getMilitaryMetalTextures();
    const hullMat = this._registerTeamMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x5b6368,
        map: metalTex.map,
        bumpMap: metalTex.bump,
        bumpScale: 0.07,
        roughness: 0.58,
        metalness: 0.18,
      }),
      { neutral: 0x5b6368, blue: 0x2f4b5e, red: 0x5c3632 }
    );
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.78 });
    const accentMat = this._registerTeamMaterial(
      new THREE.MeshStandardMaterial({ color: 0x8c969e, roughness: 0.45 }),
      { neutral: 0x8c969e, blue: 0x2563eb, red: 0xdc2626 }
    );
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.65, metalness: 0.4 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x8594a3, roughness: 0.35, metalness: 0.72 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xbfe3ff, transparent: true, opacity: 0.35 });

    // Main PBR fiberglass hull + pointed bow
    const mainHull = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.95, 6.2), hullMat);
    mainHull.position.set(0, 0.52, -0.2);
    mainHull.castShadow = true;
    mainHull.receiveShadow = true;
    this.mesh.add(mainHull);

    const bowWedge = new THREE.Mesh(new THREE.ConeGeometry(2.02, 2.75, 4).rotateY(Math.PI / 4).rotateX(Math.PI / 2), hullMat);
    bowWedge.scale.set(1.0, 0.48, 1.0);
    bowWedge.position.set(0, 0.62, 4.1);
    bowWedge.castShadow = true;
    this.mesh.add(bowWedge);

    // Side gunwales & deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.12, 5.9), deckMat);
    deck.position.set(0, 1.02, -0.15);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.92, 0.16, 5.8), accentMat);
    stripe.position.set(0, 0.78, -0.2);
    this.mesh.add(deck, stripe);
    const safety = new THREE.MeshStandardMaterial({ color: 0xec672b, roughness: 0.68 });
    for (const side of [-1, 1]) {
      const buoy = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.078, 7, 20), safety);
      buoy.rotation.y = Math.PI / 2;
      buoy.position.set(side * 1.49, 0.76, -1.6);
      this.mesh.add(buoy);
      for (const z of [2.36, -2.76]) {
        const cleat = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.32), steelMat);
        cleat.position.set(side * 1.18, 1.12, z);
        this.mesh.add(cleat);
      }
    }

    // Open Vietnam PBR Helm Console + Armored Shield + Radar Arch!
    const helmConsole = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.05, 1.15), hullMat);
    helmConsole.position.set(0, 1.5, 0.65);
    const helmWS = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.55, 0.08), glassMat);
    helmWS.position.set(0, 2.2, 1.15);
    helmWS.rotation.x = -0.28;
    const archTop = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 0.16), darkMat);
    archTop.position.set(0, 3.05, -0.1);
    const radarBar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 0.18), steelMat);
    radarBar.position.set(0, 3.25, -0.1);
    for (const sx of [-1.12, 1.12]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.05, 8), darkMat);
      post.position.set(sx, 2.04, -0.1);
      this.mesh.add(post);
    }
    this.mesh.add(helmConsole, helmWS, archTop, radarBar);

    // Bow Armored Twin .50-Cal Gun Tub (controlled by Helmsman!)
    const bowTub = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.82, 0.68, 12), darkMat);
    bowTub.position.set(0, 1.32, 2.55);
    this.mesh.add(bowTub);

    this.bowTurret.position.set(0, 1.68, 2.55);
    const bowShield = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.58, 0.09), hullMat);
    bowShield.position.set(0, 0.14, 0.34);
    for (const bx of [-0.14, 0.14]) {
      const brl = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 1.55, 8).rotateX(Math.PI / 2), steelMat);
      brl.position.set(bx, 0.16, 0.85);
      this.bowTurret.add(brl);
    }
    this.bowTurret.add(bowShield);
    this.mesh.add(this.bowTurret);

    // Aft 360° Pedestal Heavy Machine Gun (for dedicated Gunner Seat 1!)
    const aftPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.95, 8), darkMat);
    aftPedestal.position.set(0, 1.48, -1.95);
    this.mesh.add(aftPedestal);

    this.aftTurret.position.set(0, 1.98, -1.95);
    const aftBody = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.72), darkMat);
    const aftBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.046, 1.65, 8).rotateX(Math.PI / 2), steelMat);
    aftBarrel.position.set(0, 0.04, 0.92);
    const aftShield = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.55, 0.08), accentMat);
    aftShield.position.set(0, 0.08, 0.35);
    this.aftTurret.add(aftBody, aftBarrel, aftShield);
    this.mesh.add(this.aftTurret);

    // Dual Aft Water-Jet Nozzles
    for (const sx of [-0.65, 0.65]) {
      const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.65, 10).rotateX(Math.PI / 2), darkMat);
      jet.position.set(sx, 0.56, -3.45);
      this.mesh.add(jet);
    }
  }

  isNearAftGun(worldPos) {
    const local = worldPos.clone().sub(this.position);
    local.applyAxisAngle(UP, -this.yaw);
    return local.z < -0.5;
  }

  setDriveInput(throttle, steer) {
    this.throttle = throttle;
    this.steer = steer;
  }

  positionSeatOccupant(soldier) {
    const offset =
      soldier.seatIndex === 0
        ? new THREE.Vector3(0, 1.08, -0.05) // Standing at helm
        : new THREE.Vector3(0, 1.08, -2.5); // Standing behind aft 360° turret
    soldier.position.copy(offset.applyQuaternion(this.mesh.quaternion).add(this.position));
    if (soldier.seatIndex === 0) {
      this.bowTurret.rotation.y = soldier.yaw - this.yaw;
    } else {
      this.aftTurret.rotation.y = soldier.yaw - this.yaw;
    }
  }

  fireBoatGun(seatIndex, aimPoint, engine) {
    const gunner = this.occupants[seatIndex];
    if (!gunner || !gunner.alive) return false;

    if (seatIndex === 0) {
      if (this.bowGunCooldown > 0) return false;
      this.bowGunCooldown = 0.095; // Twin .50-cal rapid fire!
      this.mesh.updateMatrixWorld(true);
      const muzzle = new THREE.Vector3(0, 1.82, 3.6).applyQuaternion(this.mesh.quaternion).add(this.position);
      const dir = new THREE.Vector3().subVectors(aimPoint, muzzle).normalize();
      dir.x += (Math.random() - 0.5) * 0.022;
      dir.y += (Math.random() - 0.5) * 0.022;
      dir.z += (Math.random() - 0.5) * 0.022;
      dir.normalize();

      engine.projectiles.fireHitscan({
        origin: muzzle,
        direction: dir,
        maxRange: 313,
        damage: 24,
        falloffStart: 106,
        falloffEnd: 250,
        minDamageMult: 0.6,
        owner: gunner,
        weaponName: 'PBR Twin .50',
        color: 0xfef08a,
        engine,
      });
      if (gunner.isPlayer) {
        engine.sound.playShot('rifle', 0.34);
        engine.cameraRig.addShake(0.05);
      } else {
        engine.sound.playWorldShot('rifle', 0.19, this.position, 120);
      }
      return true;
    } else {
      if (this.aftGunCooldown > 0) return false;
      this.aftGunCooldown = 0.08; // Heavy 360° aft .50-cal turret!
      this.mesh.updateMatrixWorld(true);
      const muzzle = new THREE.Vector3(0, 2.05, -1.95)
        .applyQuaternion(this.mesh.quaternion)
        .add(this.position)
        .add(new THREE.Vector3(Math.sin(gunner.yaw) * 1.5, 0, Math.cos(gunner.yaw) * 1.5));
      const dir = new THREE.Vector3().subVectors(aimPoint, muzzle).normalize();
      dir.x += (Math.random() - 0.5) * 0.02;
      dir.y += (Math.random() - 0.5) * 0.02;
      dir.z += (Math.random() - 0.5) * 0.02;
      dir.normalize();

      engine.projectiles.fireHitscan({
        origin: muzzle,
        direction: dir,
        maxRange: 325,
        damage: 26,
        falloffStart: 113,
        falloffEnd: 263,
        minDamageMult: 0.6,
        owner: gunner,
        weaponName: 'PBR Heavy Turret',
        color: 0xfde047,
        engine,
      });
      if (gunner.isPlayer) {
        engine.sound.playShot('rifle', 0.34);
        engine.cameraRig.addShake(0.045);
      } else {
        engine.sound.playWorldShot('rifle', 0.19, this.position, 120);
      }
      return true;
    }
  }

  update(dt, terrain, engine) {
    if (!this.alive) return;

    this.bowGunCooldown = Math.max(0, this.bowGunCooldown - dt);
    this.aftGunCooldown = Math.max(0, this.aftGunCooldown - dt);
    this.bobPhase += dt * 2.4;

    const hasDriver = Boolean(this.occupants[0]);
    if (!hasDriver) {
      this.throttle = 0;
      this.steer = 0;
    }
    this.smoothSteer = damp(this.smoothSteer, this.steer, 6.0, dt);

    if (Math.abs(this.throttle) > 0.05) {
      this.speed = Math.max(-7, Math.min(20, this.speed + this.throttle * 14 * dt));
    } else {
      this.speed = damp(this.speed, 0, 1.8, dt);
    }

    // Jet-drive boats steer smoothly even at low speed!
    this.yaw += this.smoothSteer * 1.45 * dt * (this.speed >= -0.5 ? 1 : -1);

    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    this.velocity.set(fx * this.speed, 0, fz * this.speed);

    const nextX = this.position.x + this.velocity.x * dt;
    const nextZ = this.position.z + this.velocity.z * dt;

    const waterY = terrain.getWaterLevel();
    const nextGround = terrain.getHeight(nextX, nextZ);

    // Keep gunboat gliding smoothly inside navigable water (shallow banks push back gently!)
    if (waterY !== null && nextGround <= waterY + 0.35) {
      this.position.x = nextX;
      this.position.z = nextZ;
    } else {
      this.speed *= -0.25;
    }

    terrain.clampToWorld(this.position, 10);
    const bob = Math.sin(this.bobPhase) * 0.09;
    this.position.y = (waterY !== null ? waterY - 0.15 : terrain.getHeight(this.position.x, this.position.z)) + bob;

    this.mesh.position.copy(this.position);
    this.mesh.rotation.order = 'YXZ';
    this.mesh.rotation.y = this.yaw;
    // Slight bow planing lift at speed + gentle water roll
    this.mesh.rotation.x = -Math.max(0, this.speed) * 0.008;
    this.mesh.rotation.z = this.smoothSteer * Math.min(1, Math.abs(this.speed) / 10) * 0.12 + Math.sin(this.bobPhase * 0.8) * 0.03;

    this._checkRoadkill(dt, engine, {
      minSpeed: 5.0,
      hitRadius: 2.95,
      baseDamage: 68,
      speedDamageMult: 4.8,
      weaponName: 'Gunboat Ram',
    });

    // Foaming twin V-wake & spray behind river gunboat!
    if (Math.abs(this.speed) > 2.2) {
      this.wakeTimer -= dt;
      if (this.wakeTimer <= 0) {
        this.wakeTimer = 0.055;
        const wakePos = new THREE.Vector3(this.position.x - fx * 3.55, this.position.y + 0.16, this.position.z - fz * 3.55);
        engine.effects.spawnWaterWake(wakePos, { x: fx, z: fz }, Math.abs(this.speed));
      }
    }

    this.throttle = 0;
    this.steer = 0;
  }

  respawn(terrain) {
    super.respawn(terrain);
    const waterY = terrain.getWaterLevel();
    if (waterY !== null) this.position.y = waterY - 0.15;
    this.mesh.position.copy(this.position);
  }
}
