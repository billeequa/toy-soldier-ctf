import * as THREE from '#three';
import { BaseVehicle, damp, dampAngle } from './Vehicles.js';
import { getMilitaryMetalTextures } from '../world/Textures.js';

const UP = new THREE.Vector3(0, 1, 0);
const TRACK_RADIUS = 0.61;
const TRACK_STRAIGHT = 4.72;
const TRACK_LOOP = 2 * TRACK_STRAIGHT + Math.PI * 2 * TRACK_RADIUS;
const TREAD_COUNT = 27;

export class TankVehicle extends BaseVehicle {
  constructor({ id, team, spawnPos, spawnYaw, scene }) {
    super({
      id, type: 'tank', team, spawnPos, spawnYaw, scene,
      maxHp: 435, maxArmor: 240, hitRadius: 3.0, seatCount: 1,
    });
    this.speed = 0;
    this.trackPhase = [0, 0];
    this.driveThrottle = 0;
    this.driveSteer = 0;
    this.brake = false;
    this.turretYaw = spawnYaw;
    this.targetTurretYaw = spawnYaw;
    this.gunPitch = -0.09;
    this.targetGunPitch = this.gunPitch;
    this.cannonCooldown = 0;
    this.machineGunCooldown = 0;
    this.recoil = 0;
    this.treadSoundTimer = 0;
    this._dummy = new THREE.Object3D();
    this._normal = new THREE.Vector3();
    this._hullTilt = new THREE.Quaternion();
    this._hullYaw = new THREE.Quaternion();
    this._cannonMuzzle = new THREE.Vector3();
    this._machineGunMuzzle = new THREE.Vector3();
    this._buildMesh();
    this._finishModel();
    this._updateTracks(0, 0);
  }

  _buildMesh() {
    const surface = getMilitaryMetalTextures();
    // Cast-steel military Sherman armor (neutral drab when unoccupied, team-colored when crewed!)
    const paint = this._registerTeamMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x626660,
        map: surface.map,
        bumpMap: surface.bump,
        bumpScale: 0.12,
        roughness: 0.42,
        metalness: 0.44,
        envMapIntensity: 1.35,
      }),
      { neutral: 0x626660, blue: 0x3b6380, red: 0x874a3c }
    );
    const fittings = new THREE.MeshStandardMaterial({ color: 0x2e332c, map: surface.map, roughness: 0.48, metalness: 0.58, envMapIntensity: 1.25 });
    const tread = new THREE.MeshStandardMaterial({ color: 0x262824, roughness: 0.82, metalness: 0.35 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x1d2228, roughness: 0.28, metalness: 0.84, envMapIntensity: 1.5 });
    const marking = this._registerTeamMaterial(
      new THREE.MeshStandardMaterial({ color: 0x9ca3a8, roughness: 0.38, metalness: 0.3 }),
      { neutral: 0x9ca3a8, blue: 0x38bdf8, red: 0xf97316 }
    );
    const starPaint = new THREE.MeshStandardMaterial({ color: 0xeae5cf, roughness: 0.65 });
    const lampGlow = new THREE.MeshBasicMaterial({ color: 0xfef3c7 });
    const mesh = (parent, geo, material, x, y, z) => {
      const part = new THREE.Mesh(geo, material);
      part.position.set(x, y, z);
      part.castShadow = true;
      part.receiveShadow = true;
      parent.add(part);
      return part;
    };
    const box = (parent, material, w, h, l, x, y, z) =>
      mesh(parent, new THREE.BoxGeometry(w, h, l), material, x, y, z);
    box(this.mesh, fittings, 2.95, 0.72, 5.62, 0, 0.87, -0.06);

    // The angled prow, high hull, paired bogies and rounded turret define the silhouette.
    const hullOutline = new THREE.Shape();
    hullOutline.moveTo(-3.03, 1.11);
    hullOutline.lineTo(2.92, 1.11);
    hullOutline.lineTo(2.94, 1.68);
    hullOutline.lineTo(1.76, 2.25);
    hullOutline.lineTo(-2.84, 2.25);
    hullOutline.closePath();
    const upperHull = new THREE.ExtrudeGeometry(hullOutline, { depth: 3.15, bevelSize: 0.13, bevelThickness: 0.13, bevelSegments: 2 });
    upperHull.rotateY(-Math.PI / 2);
    mesh(this.mesh, upperHull, paint, 1.575, 0, 0);

    for (const side of [-1, 1]) {
      const trackFrame = box(this.mesh, steel, 0.60, 0.83, 4.85, side * 1.79, 0.77, 0);
      trackFrame.castShadow = false;
      box(this.mesh, paint, 0.49, 0.12, 5.09, side * 1.82, 1.51, -0.08);
      for (let bogie = 0; bogie < 3; bogie++) {
        box(this.mesh, fittings, 0.28, 0.28, 0.65, side * 2.07, 0.85, -1.35 + bogie * 1.35);
      }
      box(this.mesh, marking, 0.025, 0.17, 0.87, side * 1.711, 1.91, -1.46);
      box(this.mesh, steel, 0.32, 0.17, 0.27, side * 1.18, 1.73, 2.45);
    }

    const wheelGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.29, 14).rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.045, 10).rotateZ(Math.PI / 2);
    const wheels = new THREE.InstancedMesh(wheelGeo, fittings, 16);
    const hubs = new THREE.InstancedMesh(hubGeo, paint, 16);
    let index = 0;
    for (const side of [-1, 1]) {
      for (const z of [-2.36, -1.67, -1.09, -0.29, 0.29, 1.09, 1.67, 2.36]) {
        const sprocket = Math.abs(z) > 2;
        this._dummy.scale.set(1, sprocket ? 1.2 : 1, sprocket ? 1.2 : 1);
        this._dummy.position.set(side * 1.96, sprocket ? 0.75 : 0.52, z);
        this._dummy.updateMatrix();
        wheels.setMatrixAt(index, this._dummy.matrix);
        this._dummy.scale.setScalar(1);
        this._dummy.position.x = side * 2.125;
        this._dummy.updateMatrix();
        hubs.setMatrixAt(index++, this._dummy.matrix);
      }
    }
    wheels.castShadow = true;
    wheels.instanceMatrix.needsUpdate = hubs.instanceMatrix.needsUpdate = true;
    this.mesh.add(wheels, hubs);
    this.treads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.72, 0.13, 0.40), tread, TREAD_COUNT * 2);
    this.treads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.treads.castShadow = true;
    this.treads.frustumCulled = false;
    this.mesh.add(this.treads);

    // Cast rounded Sherman transmission nose cover, tow shackles, armored visors, headlamp guards & engine deck grilles!
    const transNose = mesh(this.mesh, new THREE.CylinderGeometry(0.46, 0.46, 3.12, 14).rotateZ(Math.PI / 2), fittings, 0, 1.24, 2.86);
    transNose.scale.set(1, 0.85, 0.9);
    for (const side of [-1, 1]) {
      box(this.mesh, steel, 0.14, 0.22, 0.36, side * 1.15, 1.32, 3.18); // heavy front tow shackles
      mesh(this.mesh, new THREE.CylinderGeometry(0.11, 0.11, 0.14, 10).rotateX(Math.PI / 2), steel, side * 1.18, 1.88, 2.48);
      mesh(this.mesh, new THREE.CylinderGeometry(0.08, 0.08, 0.04, 10).rotateX(Math.PI / 2), lampGlow, side * 1.18, 1.88, 2.56);
      // Side armored stowage boxes & spare track links bolted onto hull flanks
      box(this.mesh, fittings, 0.28, 0.34, 1.15, side * 1.72, 1.92, -1.65);
      box(this.mesh, tread, 0.1, 0.48, 0.95, side * 1.66, 1.84, 1.05);
    }
    // Armored driver & bow-gunner hatches + engine deck cooling louvers + twin rear exhaust pipes
    for (const sx of [-0.62, 0.62]) {
      mesh(this.mesh, new THREE.CylinderGeometry(0.32, 0.34, 0.12, 12), fittings, sx, 2.31, 1.32);
      mesh(this.mesh, new THREE.CylinderGeometry(0.09, 0.09, 0.72, 10).rotateX(Math.PI / 2), steel, sx * 1.1, 1.72, -3.05);
    }
    box(this.mesh, steel, 2.2, 0.08, 1.25, 0, 2.28, -1.95);

    for (let i = 0; i < 9; i++) box(this.mesh, tread, 1.94, 0.056, 0.062, 0, 2.342, -2.45 + 0.125 * i);
    // Spare recovery log strapped across the rear plate.
    const log = new THREE.MeshStandardMaterial({ color: 0x795537, roughness: 0.96 });
    mesh(this.mesh, new THREE.CylinderGeometry(0.145, 0.16, 3.14, 10).rotateZ(Math.PI / 2), log, 0, 1.21, -3.14);
    for (const side of [-1, 1]) {
      mesh(this.mesh, new THREE.CylinderGeometry(0.166, 0.166, 0.11, 10).rotateZ(Math.PI / 2), steel, side * 1.04, 1.21, -3.14);
    }

    this.turret = new THREE.Group();
    this.turret.position.set(0, 2.32, -0.33);
    this.mesh.add(this.turret);
    mesh(this.turret, new THREE.CylinderGeometry(1.24, 1.34, 0.25, 24), fittings, 0, -0.03, 0);
    const crown = mesh(this.turret, new THREE.SphereGeometry(1, 24, 16), paint, 0, 0.56, -0.02);
    crown.scale.set(1.39, 0.76, 1.63);
    box(this.turret, paint, 1.58, 0.49, 0.87, 0, 0.51, -1.20);
    mesh(this.turret, new THREE.CylinderGeometry(0.45, 0.49, 0.29, 16), fittings, 0.57, 1.17, -0.50);
    mesh(this.turret, new THREE.CylinderGeometry(0.43, 0.45, 0.08, 14), paint, 0.57, 1.345, -0.50);
    // Pintle-mounted M2 .50-cal AA Machine Gun + ammo box + whip radio antenna on turret!
    mesh(this.turret, new THREE.CylinderGeometry(0.032, 0.04, 0.34, 8), steel, 0.22, 1.36, -0.82);
    box(this.turret, steel, 0.14, 0.16, 0.52, 0.22, 1.54, -0.66);
    mesh(this.turret, new THREE.CylinderGeometry(0.026, 0.032, 0.82, 8).rotateX(Math.PI / 2), steel, 0.22, 1.56, -0.08);
    box(this.turret, fittings, 0.14, 0.16, 0.22, 0.36, 1.52, -0.68);
    mesh(this.turret, new THREE.CylinderGeometry(0.01, 0.02, 2.35, 6), steel, -0.82, 2.15, -1.25);
    box(this.mesh, fittings, 0.62, 0.31, 0.81, -0.76, 2.36, -1.49);
    box(this.mesh, fittings, 0.62, 0.31, 0.81, 0.75, 2.36, -1.49);

    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const angle = i * Math.PI / 5 + Math.PI / 2;
      const radius = i % 2 === 0 ? 0.44 : 0.18;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0) star.moveTo(x, y);
      else star.lineTo(x, y);
    }
    star.closePath();
    const emblem = new THREE.ShapeGeometry(star);
    const prowStar = new THREE.Mesh(emblem, starPaint);
    prowStar.position.set(0, 2.02, 2.48);
    prowStar.rotation.x = -1.05;
    this.mesh.add(prowStar);
    for (const side of [-1, 1]) {
      const sideStar = new THREE.Mesh(emblem, starPaint);
      sideStar.position.set(side * 1.72, 1.85, 0.39);
      sideStar.rotation.y = side * Math.PI / 2;
      sideStar.scale.setScalar(0.76);
      this.mesh.add(sideStar);
    }
    const turretStar = new THREE.Mesh(emblem, starPaint);
    turretStar.rotation.x = -Math.PI / 2;
    turretStar.position.set(-0.40, 1.26, -0.25);
    this.turret.add(turretStar);

    this.gunPivot = new THREE.Group();
    this.gunPivot.position.set(0, 0.53, 1.19);
    this.turret.add(this.gunPivot);
    box(this.gunPivot, fittings, 1.47, 0.66, 0.41, 0, 0, 0.13);
    this.barrel = new THREE.Group();
    this.gunPivot.add(this.barrel);
    mesh(this.barrel, new THREE.CylinderGeometry(0.11, 0.185, 2.25, 14).rotateX(Math.PI / 2), paint, 0, 0, 1.3);
    // Heavy baffled steel muzzle brake!
    box(this.barrel, steel, 0.28, 0.26, 0.36, 0, 0, 2.52);
    mesh(this.gunPivot, new THREE.CylinderGeometry(0.041, 0.055, 0.72, 10).rotateX(Math.PI / 2), steel, -0.45, 0.04, 0.5);
    this.flagMount = new THREE.Group();
    this.flagMount.position.set(-0.65, 1.08, -0.76);
    this.turret.add(this.flagMount);
    this._syncMesh();
  }

  _updateTracks(distance, turnDistance) {
    const half = TRACK_STRAIGHT / 2;
    for (let track = 0; track < 2; track++) {
      this.trackPhase[track] = (this.trackPhase[track] + distance + (track ? -turnDistance : turnDistance)) % TRACK_LOOP;
      for (let i = 0; i < TREAD_COUNT; i++) {
        let t = (i * TRACK_LOOP / TREAD_COUNT + this.trackPhase[track] + TRACK_LOOP) % TRACK_LOOP;
        let y, z, angle;
        const arc = Math.PI * TRACK_RADIUS;
        if (t < TRACK_STRAIGHT) {
          y = 0.72 + TRACK_RADIUS;
          z = -half + t;
          angle = 0;
        } else if ((t -= TRACK_STRAIGHT) < arc) {
          angle = t / TRACK_RADIUS;
          y = 0.72 + Math.cos(angle) * TRACK_RADIUS;
          z = half + Math.sin(angle) * TRACK_RADIUS;
        } else if ((t -= arc) < TRACK_STRAIGHT) {
          y = 0.72 - TRACK_RADIUS;
          z = half - t;
          angle = Math.PI;
        } else {
          angle = Math.PI + (t - TRACK_STRAIGHT) / TRACK_RADIUS;
          y = 0.72 + Math.cos(angle) * TRACK_RADIUS;
          z = -half + Math.sin(angle) * TRACK_RADIUS;
        }
        this._dummy.position.set(track === 0 ? -1.82 : 1.82, y, z);
        this._dummy.rotation.x = -angle;
        this._dummy.updateMatrix();
        this.treads.setMatrixAt(track * TREAD_COUNT + i, this._dummy.matrix);
      }
    }
    this.treads.instanceMatrix.needsUpdate = true;
  }

  getCenter() {
    return new THREE.Vector3(this.position.x, this.position.y + 1.49, this.position.z);
  }

  setDriveInput(throttle, steer, brake = false) {
    this.driveThrottle = throttle;
    this.driveSteer = steer;
    this.brake = brake;
  }

  setTurretAim(yaw, pitch) {
    this.targetTurretYaw = yaw;
    this.targetGunPitch = THREE.MathUtils.clamp(pitch, -0.43, 0.33);
  }

  getAimDirection(out = new THREE.Vector3()) {
    const cos = Math.cos(this.gunPitch);
    return out.set(Math.sin(this.turretYaw) * cos, Math.sin(this.gunPitch), Math.cos(this.turretYaw) * cos);
  }

  positionSeatOccupant(soldier) {
    soldier.position.copy(this.position);
    soldier.position.y += 1.52;
    soldier.yaw = this.turretYaw;
    const flag = soldier.carryingFlag;
    if (flag && flag.mesh.parent !== this.flagMount) this.flagMount.add(flag.mesh);
  }

  removeOccupant(soldier, engine = null) {
    if (soldier.vehicle !== this) return;
    super.removeOccupant(soldier, engine);
    const flag = soldier.carryingFlag;
    if (flag?.mesh.parent === this.flagMount && soldier.rig) soldier.rig.flagMount.add(flag.mesh);
  }

  getStickyMount(point) {
    const local = this.mesh.worldToLocal(point.clone());
    local.x = THREE.MathUtils.clamp(local.x, -2.14, 2.14);
    local.y = THREE.MathUtils.clamp(local.y, 0.25, 2.55);
    local.z = THREE.MathUtils.clamp(local.z, -2.94, 2.93);
    return local;
  }

  takeDamage(amount, attacker, weaponName, engine, isExplosive = false, antiArmor = false) {
    if (engine && this.alive && amount > 4) {
      engine.sound.playWorldImpact('metal', this.getCenter(), antiArmor || isExplosive ? 0.82 : 0.56, 110);
    }
    super.takeDamage(amount * (antiArmor ? 1 : isExplosive ? 0.40 : 0.12), attacker, weaponName, engine, isExplosive || antiArmor);
  }

  respawn(terrain) {
    super.respawn(terrain);
    this.speed = 0;
    this.cannonCooldown = this.machineGunCooldown = this.recoil = 0;
    this.turretYaw = this.targetTurretYaw = this.spawnYaw;
    this.gunPitch = this.targetGunPitch = -0.09;
    this._syncMesh();
  }

  fireCannon(engine, aimPoint) {
    const driver = this.occupants[0];
    if (!this.alive || !driver || this.cannonCooldown > 0) return false;
    this.cannonCooldown = 2.7;
    this.recoil = 0.46;
    const origin = this.barrel.localToWorld(this._cannonMuzzle.set(0, 0, 2.42));
    const direction = aimPoint.clone().sub(origin).normalize();
    engine.projectiles.spawnExplosive({
      origin, velocity: direction.clone().multiplyScalar(91), owner: driver,
      weaponName: 'Tank Cannon', damage: 100, vehicleDamage: 282, antiArmor: true,
      blastRadius: 6.7, gravity: 2.2, fuse: 3.8, explodeOnImpact: true, shape: 'shell', radius: 0.17,
    });
    engine.effects.spawnMuzzleFlash(origin, direction, true);
    if (driver.isPlayer) {
      engine.sound.playShot('tank_cannon', 0.88);
      engine.cameraRig.addShake(0.54);
    } else {
      engine.sound.playWorldShot('tank_cannon', 0.68, origin, 210);
    }
    return true;
  }

  fireMachineGun(engine, aimPoint) {
    const driver = this.occupants[0];
    if (!this.alive || !driver || this.machineGunCooldown > 0) return false;
    this.machineGunCooldown = 0.117;
    const origin = this.gunPivot.localToWorld(this._machineGunMuzzle.set(-0.45, 0.04, 0.86));
    const direction = aimPoint.clone().sub(origin).normalize();
    direction.x += (Math.random() - 0.5) * 0.014;
    direction.y += (Math.random() - 0.5) * 0.011;
    engine.projectiles.fireHitscan({
      origin, direction, maxRange: 155, owner: driver, engine, weaponName: 'Tank Machine Gun',
      damage: 16, falloffStart: 60, falloffEnd: 140, lightImpact: true, infantryShot: true,
    });
    engine.effects.spawnMuzzleFlash(origin, direction);
    if (driver.isPlayer) engine.sound.playShot('minigun', 0.27);
    else engine.sound.playWorldShot('minigun', 0.19, origin, 105);
    return true;
  }

  _syncMesh() {
    let yaw = this.turretYaw - this.yaw;
    yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    this.turret.rotation.y = yaw;
    this.gunPivot.rotation.x = -this.gunPitch;
    this.barrel.position.z = -this.recoil;
  }

  update(dt, terrain, engine) {
    if (!this.alive) return;

    const hasDriver = Boolean(this.occupants[0]);
    const throttle = hasDriver ? this.driveThrottle : 0;
    const steer = hasDriver ? this.driveSteer : 0;
    const turn = steer * (2.1 - Math.min(0.92, Math.abs(this.speed) * 0.057)) * dt;
    this.yaw += turn;
    const targetSpeed = this.brake ? 0 : throttle * (throttle >= 0 ? 16.5 : 8.2);
    this.speed = damp(this.speed, targetSpeed, this.brake || !hasDriver ? 6.3 : 2.35, dt);

    const oldX = this.position.x;
    const oldZ = this.position.z;
    const x = oldX + Math.sin(this.yaw) * this.speed * dt;
    const z = oldZ + Math.cos(this.yaw) * this.speed * dt;
    this.position.set(x, this.position.y, z);
    terrain.clampToWorld(this.position, 6);
    // Sherman tanks smash right through light destructible props (crates, barrels, small trees) when rolling!
    if (Math.abs(this.speed) > 3.2) {
      const hitOb = terrain.findHitObstacle(new THREE.Vector3(this.position.x, this.position.y + 1.0, this.position.z), 2.3);
      if (hitOb && !hitOb.fixed && (hitOb.kind === 'crate' || hitOb.kind === 'barrel' || hitOb.kind === 'tree')) {
        terrain.damageObstacle(hitOb, hitOb.hp + 10, this.position, engine, this.occupants[0]);
      }
    }
    terrain.resolveObstacleCollision(this.position, 2.4, this.position.y + 1.0);
    const water = terrain.getWaterLevel() ?? -Infinity;
    const ground = terrain.getHeight(this.position.x, this.position.z);
    const oldGround = terrain.getHeight(oldX, oldZ);
    const blocked = engine.vehicles.some((vehicle) => vehicle !== this && vehicle.alive &&
      Math.abs(vehicle.position.y - this.position.y) < 3 &&
      Math.hypot(vehicle.position.x - this.position.x, vehicle.position.z - this.position.z) < vehicle.hitRadius + 2.4 &&
      Math.hypot(vehicle.position.x - oldX, vehicle.position.z - oldZ) >
        Math.hypot(vehicle.position.x - this.position.x, vehicle.position.z - this.position.z));
    if (blocked || (ground < water - 0.85 && ground < oldGround)) {
      this.position.x = oldX;
      this.position.z = oldZ;
      this.speed = 0;
    } else if (Math.hypot(this.position.x - x, this.position.z - z) > 0.08) {
      this.speed *= 0.45;
    }

    const floor = terrain.getHeight(this.position.x, this.position.z);
    this.position.y = damp(this.position.y, floor + 0.05, 21, dt);
    this._checkRoadkill(dt, engine, {
      minSpeed: 2.2,
      hitRadius: 3.35,
      baseDamage: 145,
      speedDamageMult: 6.0,
      weaponName: 'Tank Crush',
    });
    const deltaX = this.position.x - oldX;
    const deltaZ = this.position.z - oldZ;
    this.velocity.set(deltaX / dt, 0, deltaZ / dt);
    this.mesh.position.copy(this.position);
    this._hullTilt.setFromUnitVectors(UP, terrain.getNormal(this.position.x, this.position.z, this._normal));
    this._hullYaw.setFromAxisAngle(UP, this.yaw);
    this.mesh.quaternion.slerp(this._hullTilt.multiply(this._hullYaw), 1 - Math.exp(-13 * dt));
    if (Math.abs(turn) > 0.0002 || Math.hypot(deltaX, deltaZ) > 0.001) {
      this._updateTracks(Math.hypot(deltaX, deltaZ) * Math.sign(throttle || this.speed), turn * 1.8);
      // Metallic steel track-link clanking, sprocket rattle & diesel rumble while rolling or pivoting
      const moveIntensity = Math.min(1.4, Math.abs(this.speed) / 8 + Math.abs(turn) * 16);
      this.treadSoundTimer -= dt * (0.8 + moveIntensity);
      if (this.treadSoundTimer <= 0 && moveIntensity > 0.06) {
        this.treadSoundTimer = 0.24;
        if (this.occupants[0]?.isPlayer) {
          engine.sound.playTankTread(0.45 + Math.min(0.18, moveIntensity * 0.12));
        } else {
          engine.sound.playWorldTankTread(this.position, 0.42);
        }
      }
      // Heavy billowing tread dust kicked up behind moving tank tracks!
      if (Math.abs(this.speed) > 2.4) {
        this._dustTimer = (this._dustTimer || 0) - dt;
        if (this._dustTimer <= 0) {
          this._dustTimer = 0.09;
          const fx = Math.sin(this.yaw);
          const fz = Math.cos(this.yaw);
          const rx = -fz * 1.45;
          const rz = fx * 1.45;
          const dustPower = Math.min(1.65, 0.65 + Math.abs(this.speed) / 11);
          for (const side of [-1, 1]) {
            engine.effects.spawnVehicleDust(
              {
                x: this.position.x - fx * 2.55 + rx * side,
                y: this.position.y + 0.14,
                z: this.position.z - fz * 2.55 + rz * side,
              },
              dustPower
            );
          }
        }
      }
    }
    this.turretYaw = dampAngle(this.turretYaw, this.targetTurretYaw, 6.5, dt);
    this.gunPitch = damp(this.gunPitch, this.targetGunPitch, 8.5, dt);
    this.recoil = damp(this.recoil, 0, 11, dt);
    this.cannonCooldown = Math.max(0, this.cannonCooldown - dt);
    this.machineGunCooldown = Math.max(0, this.machineGunCooldown - dt);
    this._syncMesh();
    this.driveThrottle = this.driveSteer = 0;
    this.brake = false;
  }

  dispose() {
    this.flagMount.clear();
    const geometries = new Set();
    const materials = new Set();
    this.mesh.traverse((part) => {
      if (part.geometry) geometries.add(part.geometry);
      if (part.material) materials.add(part.material);
      if (part.isInstancedMesh) part.dispose();
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    super.dispose();
  }
}
