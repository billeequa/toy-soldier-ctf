import * as THREE from '#three';
import { BaseVehicle, damp, dampAngle } from './Vehicles.js';
import { getMilitaryMetalTextures } from '../world/Textures.js';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Mobile Anti-Air Truck + Articulated Towed Trailer (2 Versions):
 * - Seat 0: 6x6 Military Prime-Mover Utility Truck Driver
 * - Seat 1: Towed AA Operator (SAM Heat-Seeking Missile OR Slow-Traversing Twin Flak Gun!)
 *
 * SAM Version: Aim at enemy helicopter for 4.0 seconds to achieve heat-seeking lock, then launch!
 * Flak Version: Heavy slow-rotating twin autocannon firing proximity airburst flak shells!
 */
export class AATruckVehicle extends BaseVehicle {
  constructor({ id, aaKind = 'sam', team, spawnPos, spawnYaw, scene }) {
    super({
      id,
      type: 'aa_truck',
      team,
      spawnPos,
      spawnYaw,
      maxHp: 380,
      maxArmor: 200,
      hitRadius: 3.1,
      seatCount: 2,
      scene,
    });
    this.aaKind = aaKind; // 'sam' | 'flak'
    this.speed = 0;
    this.throttle = 0;
    this.steer = 0;
    this.smoothSteer = 0;
    this.brake = false;

    // Articulated towed trailer state
    this.trailerYaw = spawnYaw;
    this.trailerPos = new THREE.Vector3();
    this.trailerGroup = new THREE.Group();
    this.turretYawGroup = new THREE.Group();
    this.turretPitchGroup = new THREE.Group();

    // Turret rotation state (Flak has deliberately slow, heavy rotation speed!)
    this.turretYaw = spawnYaw;
    this.turretPitch = 0.25;
    this.desiredTurretYaw = spawnYaw;
    this.desiredTurretPitch = 0.25;

    // Weapon state
    this.fireCooldown = 0;
    this.samAmmo = 4;
    this.samReloadTimer = 0;
    this.lockTarget = null;
    this.lockTimer = 0;
    this.lockRequired = 4.2; // 4.2-second heat-seeking lock!

    this.truckWheels = [];
    this.trailerWheels = [];

    this._buildTruckMesh();
    this._buildTrailerMesh();
    this.scene.add(this.trailerGroup);
    this._syncTrailerTransform(null);
  }

  _buildTruckMesh() {
    const metalTex = getMilitaryMetalTextures();
    const paintHex = this.team === 'blue' ? 0x36506c : 0x6b3835;
    const accentHex = this.team === 'blue' ? 0x2563eb : 0xdc2626;
    const paintMat = new THREE.MeshStandardMaterial({
      color: paintHex,
      map: metalTex.map,
      bumpMap: metalTex.bump,
      bumpScale: 0.08,
      roughness: 0.65,
      metalness: 0.24,
    });
    const accentMat = new THREE.MeshStandardMaterial({ color: accentHex, map: metalTex.map, roughness: 0.5 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1d232a, roughness: 0.72, metalness: 0.32 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x738290, roughness: 0.4, metalness: 0.65 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.92 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xbfe3ff, transparent: true, opacity: 0.36 });

    // 6x6 chassis frame
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.34, 6.2), darkMat);
    frame.position.set(0, 0.72, 0);
    this.mesh.add(frame);

    // Armored Truck Cab (+Z front)
    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.85, 1.55), paintMat);
    hood.position.set(0, 1.32, 2.15);
    hood.castShadow = true;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.48, 1.75), paintMat);
    cab.position.set(0, 1.72, 0.72);
    cab.castShadow = true;
    const ws = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.62, 0.08), glassMat);
    ws.position.set(0, 2.02, 1.61);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.14, 1.72), accentMat);
    stripe.position.set(0, 1.45, 0.72);
    this.mesh.add(hood, cab, ws, stripe);

    // Rear Utility Cargo Bed + Tow Hitch Bar
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.88, 3.05), paintMat);
    bed.position.set(0, 1.38, -1.65);
    bed.castShadow = true;
    const hitch = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.75), darkMat);
    hitch.position.set(0, 0.78, -3.35);
    this.mesh.add(bed, hitch);

    // 6 Heavy Military Truck Wheels (3 axles)
    const wheelGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.42, 16).rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.45, 10).rotateZ(Math.PI / 2);
    for (const wz of [2.15, -1.15, -2.55]) {
      for (const sx of [-1.22, 1.22]) {
        const wg = new THREE.Group();
        wg.position.set(sx, 0.62, wz);
        const t = new THREE.Mesh(wheelGeo, tireMat);
        t.castShadow = true;
        const r = new THREE.Mesh(rimGeo, steelMat);
        wg.add(t, r);
        this.mesh.add(wg);
        this.truckWheels.push(wg);
      }
    }
  }

  _buildTrailerMesh() {
    const paintHex = this.team === 'blue' ? 0x3b5878 : 0x6e3a36;
    const accentHex = this.team === 'blue' ? 0x3b82f6 : 0xef4444;
    const paintMat = new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.58, metalness: 0.25 });
    const accentMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.45 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.68, metalness: 0.4 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x8795a2, roughness: 0.32, metalness: 0.75 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.92 });

    // Tow tongue bar connecting forward to truck hitch
    const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 2.55), darkMat);
    tongue.position.set(0, 0.72, 1.9);
    this.trailerGroup.add(tongue);

    // Wheeled AA Gun Carriage Platform
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.36, 2.55), paintMat);
    base.position.set(0, 0.76, 0);
    base.castShadow = true;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.96, 0.24, 16), darkMat);
    ring.position.set(0, 1.05, 0);
    this.trailerGroup.add(base, ring);

    // 2 Trailer Wheels
    const wheelGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.36, 16).rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.39, 10).rotateZ(Math.PI / 2);
    for (const sx of [-1.24, 1.24]) {
      const wg = new THREE.Group();
      wg.position.set(sx, 0.56, 0);
      wg.add(new THREE.Mesh(wheelGeo, tireMat), new THREE.Mesh(rimGeo, steelMat));
      this.trailerGroup.add(wg);
      this.trailerWheels.push(wg);
    }

    // Rotating Turret Mount
    this.turretYawGroup.position.set(0, 1.18, 0);
    this.trailerGroup.add(this.turretYawGroup);

    const cradle = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.52, 1.05), darkMat);
    cradle.position.set(0, 0.28, 0);
    this.turretYawGroup.add(cradle);

    this.turretPitchGroup.position.set(0, 0.65, 0);
    this.turretYawGroup.add(this.turretPitchGroup);

    if (this.aaKind === 'sam') {
      // 4-Tube Heat-Seeking SAM Missile Launcher Box + Tracking Radar Dish!
      const podMat = new THREE.MeshStandardMaterial({ color: 0x3f5e36, roughness: 0.55, metalness: 0.25 });
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.95, 2.15), podMat);
      rack.position.set(0, 0.22, 0.15);
      rack.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.16, 1.95), accentMat);
      stripe.position.set(0, 0.22, 0.15);
      this.turretPitchGroup.add(rack, stripe);

      // 4 visible missile tube mouths + warhead tips
      const noseMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35 });
      for (const tx of [-0.36, 0.36]) {
        for (const ty of [0.0, 0.44]) {
          const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 2.25, 10).rotateX(Math.PI / 2), darkMat);
          tube.position.set(tx, ty, 0.18);
          const tip = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.32, 8).rotateX(Math.PI / 2), noseMat);
          tip.position.set(tx, ty, 1.32);
          this.turretPitchGroup.add(tube, tip);
        }
      }

      // Tracking radar dish atop SAM turret
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.12, 0.18, 12).rotateX(Math.PI / 2), steelMat);
      dish.position.set(0, 0.96, -0.35);
      this.turretPitchGroup.add(dish);
    } else {
      // Serious Military Twin 40mm Bofors / ZSU-Style Armored AA Carriage!
      const shieldMat = new THREE.MeshStandardMaterial({
        color: paintHex,
        map: getMilitaryMetalTextures().map,
        bumpMap: getMilitaryMetalTextures().bump,
        bumpScale: 0.09,
        roughness: 0.44,
        metalness: 0.48,
        envMapIntensity: 1.3,
      });
      const brassMat = new THREE.MeshStandardMaterial({ color: 0xb5913b, roughness: 0.35, metalness: 0.8 });

      // Cruciform heavy steel outrigger stabilizer legs bolted to carriage base
      for (const ang of [Math.PI * 0.25, -Math.PI * 0.25, Math.PI * 0.75, -Math.PI * 0.75]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 1.45), darkMat);
        leg.position.set(Math.sin(ang) * 1.15, 0.38, Math.cos(ang) * 1.15);
        leg.rotation.y = ang;
        leg.rotation.x = 0.28;
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.1, 8), darkMat);
        pad.position.set(Math.sin(ang) * 1.65, 0.16, Math.cos(ang) * 1.65);
        this.trailerGroup.add(leg, pad);
      }

      // Faceted welded-steel armored gun shield (center + angled left & right flank wings!)
      const shieldCenter = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.24, 0.12), shieldMat);
      shieldCenter.position.set(0, 0.28, 0.62);
      shieldCenter.rotation.x = -0.26;
      shieldCenter.castShadow = true;
      this.turretPitchGroup.add(shieldCenter);

      for (const side of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.18, 0.12), shieldMat);
        wing.position.set(side * 0.78, 0.26, 0.48);
        wing.rotation.set(-0.22, side * -0.45, 0);
        wing.castShadow = true;
        // Side geared elevation drum + traverse handwheel
        const gearDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 12).rotateZ(Math.PI / 2), darkMat);
        gearDrum.position.set(side * 0.62, 0.05, -0.05);
        const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 6, 12).rotateY(Math.PI / 2), steelMat);
        wheel.position.set(side * 0.72, -0.05, -0.35);
        this.turretPitchGroup.add(wing, gearDrum, wheel);
      }

      const band = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.14, 0.14), accentMat);
      band.position.set(0, 0.68, 0.52);
      band.rotation.x = -0.26;
      this.turretPitchGroup.add(band);

      // Twin heavy 40mm autocannon receivers, recoil jackets, fluted barrels, overhead ammo hoppers & conical flash suppressors!
      for (const bx of [-0.26, 0.26]) {
        const breech = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 1.22), darkMat);
        breech.position.set(bx, 0.22, -0.02);
        breech.castShadow = true;
        const jacket = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.13, 1.15, 12).rotateX(Math.PI / 2), darkMat);
        jacket.position.set(bx, 0.26, 1.02);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.088, 3.05, 12).rotateX(Math.PI / 2), steelMat);
        barrel.position.set(bx, 0.26, 2.08);
        barrel.castShadow = true;
        const flashHider = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.068, 0.36, 10).rotateX(Math.PI / 2), darkMat);
        flashHider.position.set(bx, 0.26, 3.68);
        // Overhead clip-fed ammo hopper with visible brass 40mm shell clip!
        const hopper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.36), shieldMat);
        hopper.position.set(bx, 0.6, 0.06);
        const clip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.28), brassMat);
        clip.position.set(bx, 0.84, 0.06);
        this.turretPitchGroup.add(breech, jacket, barrel, flashHider, hopper, clip);
      }

      // Reflex spider-web AA iron ring sight mounted above center breech
      const sightPost = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.38, 6), steelMat);
      sightPost.position.set(0, 0.68, 0.22);
      const sightRing = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.018, 6, 16), steelMat);
      sightRing.position.set(0, 0.92, 0.22);
      this.turretPitchGroup.add(sightPost, sightRing);
    }
  }

  isNearTrailer(worldPos) {
    return worldPos.distanceTo(this.trailerPos) < worldPos.distanceTo(this.position);
  }

  getTurretEyePos(out = new THREE.Vector3()) {
    out.copy(this.trailerPos);
    out.y += 2.35;
    return out;
  }

  getTurretForward(out = new THREE.Vector3()) {
    out.set(
      Math.sin(this.turretYaw) * Math.cos(this.turretPitch),
      Math.sin(this.turretPitch),
      Math.cos(this.turretYaw) * Math.cos(this.turretPitch)
    ).normalize();
    return out;
  }

  setDriveInput(throttle, steer, brake) {
    this.throttle = throttle;
    this.steer = steer;
    this.brake = brake;
  }

  setTurretAim(yaw, pitch) {
    this.desiredTurretYaw = yaw;
    this.desiredTurretPitch = Math.max(-0.18, Math.min(1.25, pitch));
  }

  positionSeatOccupant(soldier) {
    if (soldier.seatIndex === 0) {
      const offset = new THREE.Vector3(-0.55, 1.15, 0.72);
      soldier.position.copy(offset.applyQuaternion(this.mesh.quaternion).add(this.position));
      soldier.yaw = this.yaw;
    } else {
      // Sitting on the towed AA gun carriage!
      const backX = -Math.sin(this.turretYaw) * 0.78;
      const backZ = -Math.cos(this.turretYaw) * 0.78;
      soldier.position.set(this.trailerPos.x + backX, this.trailerPos.y + 1.15, this.trailerPos.z + backZ);
      soldier.yaw = this.turretYaw;
    }
  }

  fireAA(engine) {
    const gunner = this.occupants[1];
    if (!gunner || !gunner.alive) return false;

    if (this.aaKind === 'sam') {
      if (this.samReloadTimer > 0 || this.fireCooldown > 0) return false;
      if (!this.lockTarget || !this.lockTarget.alive || this.lockTimer < this.lockRequired) {
        return false;
      }

      this.samAmmo--;
      this.fireCooldown = 5.5;
      if (this.samAmmo <= 0) {
        this.samReloadTimer = 11.0;
      }

      const origin = this.getTurretEyePos(new THREE.Vector3()).addScaledVector(this.getTurretForward(), 1.6);
      const dir = this.getTurretForward();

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
        engine.sound.playWorldShot('rocket', 0.29, this.trailerPos, 160);
      }
      return true;
    } else {
      // Heavy Twin Flak Autocannon firing proximity-airburst flak shells!
      if (this.fireCooldown > 0) return false;
      this.fireCooldown = 0.24;

      const dir = this.getTurretForward();
      dir.x += (Math.random() - 0.5) * 0.018;
      dir.y += (Math.random() - 0.5) * 0.018;
      dir.z += (Math.random() - 0.5) * 0.018;
      dir.normalize();

      const origin = this.getTurretEyePos(new THREE.Vector3()).addScaledVector(dir, 3.3);
      engine.projectiles.spawnExplosive({
        origin,
        velocity: dir.multiplyScalar(148),
        owner: gunner,
        weaponName: 'Flak Cannon',
        damage: 58,
        blastRadius: 10.5,
        proximityRadius: 9.0, // Airburst flak explodes near helicopters!
        fuse: 2.8,
        explodeOnImpact: true,
        gravity: 3.2,
        color: 0x1e293b,
        radius: 0.22,
        shape: 'flak',
      });

      if (gunner.isPlayer) {
        engine.sound.playShot('grenade_launcher', 0.36);
        engine.cameraRig.addShake(0.14);
      } else {
        engine.sound.playWorldShot('grenade_launcher', 0.25, this.trailerPos, 150);
      }
      return true;
    }
  }

  _syncTrailerTransform(terrain) {
    // Hitch sits 3.3m behind truck center; trailer axle sits 3.1m behind hitch
    const hitchX = this.position.x - Math.sin(this.yaw) * 3.3;
    const hitchZ = this.position.z - Math.cos(this.yaw) * 3.3;
    this.trailerPos.set(
      hitchX - Math.sin(this.trailerYaw) * 3.1,
      terrain ? terrain.getHeight(hitchX - Math.sin(this.trailerYaw) * 3.1, hitchZ - Math.cos(this.trailerYaw) * 3.1) + 0.04 : this.position.y,
      hitchZ - Math.cos(this.trailerYaw) * 3.1
    );
    this.trailerGroup.position.copy(this.trailerPos);
    this.trailerGroup.rotation.y = this.trailerYaw;
  }

  update(dt, terrain, engine) {
    if (!this.alive) {
      this.trailerGroup.visible = false;
      return;
    }
    this.trailerGroup.visible = true;

    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (this.samReloadTimer > 0) {
      this.samReloadTimer -= dt;
      if (this.samReloadTimer <= 0) this.samAmmo = 4;
    }

    // 1. Truck driving physics
    const hasDriver = Boolean(this.occupants[0]);
    if (!hasDriver) {
      this.throttle = 0;
      this.steer = 0;
      this.brake = true;
    }
    this.smoothSteer = damp(this.smoothSteer, this.steer, 8.0, dt);

    if (this.brake) {
      this.speed = damp(this.speed, 0, 5.2, dt);
    } else if (Math.abs(this.throttle) > 0.05) {
      this.speed = Math.max(-7, Math.min(18, this.speed + this.throttle * 14 * dt));
    } else {
      this.speed = damp(this.speed, 0, 2.4, dt);
    }

    if (Math.abs(this.speed) > 0.35) {
      const turnDir = this.speed >= 0 ? 1 : -1;
      this.yaw += this.smoothSteer * turnDir * 1.45 * Math.min(1, Math.abs(this.speed) / 6) * dt;
      // Articulated trailer follows hitch smoothly!
      this.trailerYaw = dampAngle(this.trailerYaw, this.yaw, Math.abs(this.speed) * 0.24, dt);
    }

    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    this.velocity.set(fx * this.speed, 0, fz * this.speed);
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    terrain.clampToWorld(this.position, 9);
    terrain.resolveObstacleCollision(this.position, 2.5, this.position.y + 1.0);

    const groundY = terrain.getHeight(this.position.x, this.position.z);
    this.position.y = damp(this.position.y, groundY + 0.04, 20, dt);
    this.mesh.position.copy(this.position);

    const normal = terrain.getNormal(this.position.x, this.position.z, new THREE.Vector3());
    const yawQuat = new THREE.Quaternion().setFromAxisAngle(UP, this.yaw);
    const tiltQuat = new THREE.Quaternion().setFromUnitVectors(UP, normal);
    this.mesh.quaternion.slerp(tiltQuat.multiply(yawQuat), 1 - Math.exp(-8 * dt));

    this._syncTrailerTransform(terrain);

    for (const w of this.truckWheels) w.rotation.x += this.speed * dt * 1.25;
    for (const w of this.trailerWheels) w.rotation.x += this.speed * dt * 1.35;

    if (Math.abs(this.speed) > 3.5) {
      this._dustTimer = (this._dustTimer || 0) - dt;
      if (this._dustTimer <= 0) {
        this._dustTimer = 0.11;
        const dustIntensity = Math.min(1.4, Math.abs(this.speed) / 13);
        const rx = -fz * 1.1;
        const rz = fx * 1.1;
        for (const side of [-1, 1]) {
          engine.effects.spawnVehicleDust(
            {
              x: this.position.x - fx * 2.4 + rx * side,
              y: this.position.y + 0.12,
              z: this.position.z - fz * 2.4 + rz * side,
            },
            dustIntensity
          );
        }
      }
    }

    // 2. AA Turret Rotation (Flak has deliberately slow, heavy traverse speed!)
    if (this.aaKind === 'flak') {
      const maxYawStep = 0.82 * dt; // deliberately slow heavy flak traverse!
      const maxPitchStep = 0.72 * dt;
      let yDiff = this.desiredTurretYaw - this.turretYaw;
      while (yDiff > Math.PI) yDiff -= Math.PI * 2;
      while (yDiff < -Math.PI) yDiff += Math.PI * 2;
      this.turretYaw += Math.max(-maxYawStep, Math.min(maxYawStep, yDiff));
      const pDiff = this.desiredTurretPitch - this.turretPitch;
      this.turretPitch += Math.max(-maxPitchStep, Math.min(maxPitchStep, pDiff));
    } else {
      this.turretYaw = dampAngle(this.turretYaw, this.desiredTurretYaw, 5.5, dt);
      this.turretPitch = damp(this.turretPitch, this.desiredTurretPitch, 5.5, dt);
    }

    this.turretYawGroup.rotation.y = this.turretYaw - this.trailerYaw;
    this.turretPitchGroup.rotation.x = -this.turretPitch;

    // 3. SAM 4.2-Second Heat-Seeking Lock Logic (only locks when ready to fire — no perpetual SAM spam!)
    const gunner = this.occupants[1];
    if (this.aaKind === 'sam' && gunner && gunner.alive && this.samReloadTimer <= 0 && this.fireCooldown <= 0) {
      const aimDir = this.getTurretForward();
      const turretOrigin = this.getTurretEyePos(new THREE.Vector3());
      let bestHeli = null;
      let bestDot = 0.945; // ~19° seeker cone

      for (const v of engine.vehicles) {
        if (v.type !== 'helicopter' || !v.alive) continue;
        const occupiedByEnemy = v.occupants[0] && v.occupants[0].team !== gunner.team;
        const enemyBaseHeli = v.team !== gunner.team && !v.occupants[0];
        if (!occupiedByEnemy && !enemyBaseHeli) continue;

        const toHeli = new THREE.Vector3().subVectors(v.getCenter(), turretOrigin);
        const dist = toHeli.length();
        if (dist > 310 || dist < 10) continue;
        const dot = toHeli.normalize().dot(aimDir);
        if (dot > bestDot) {
          bestDot = dot;
          bestHeli = v;
        }
      }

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
        this.lockTimer = Math.max(0, this.lockTimer - dt * 1.8);
        if (this.lockTimer <= 0.01) this.lockTarget = null;
      }
    } else {
      this.lockTimer = 0;
      this.lockTarget = null;
    }

    this.throttle = 0;
    this.steer = 0;
    this.brake = false;
  }

  respawn(terrain) {
    super.respawn(terrain);
    this.trailerYaw = this.spawnYaw;
    this.speed = this.throttle = this.steer = this.smoothSteer = this.fireCooldown = 0;
    this.brake = false;
    this.samAmmo = 4;
    this.samReloadTimer = 0;
    this.lockTimer = 0;
    this.lockTarget = null;
    this.trailerGroup.visible = true;
    this._syncTrailerTransform(terrain);
  }

  dispose() {
    super.dispose();
    this.scene.remove(this.trailerGroup);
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
  }

  _buildPBRMesh() {
    const metalTex = getMilitaryMetalTextures();
    const hullHex = this.team === 'blue' ? 0x2f4b5e : 0x5c3632;
    const accentHex = this.team === 'blue' ? 0x2563eb : 0xdc2626;
    const hullMat = new THREE.MeshStandardMaterial({
      color: hullHex,
      map: metalTex.map,
      bumpMap: metalTex.bump,
      bumpScale: 0.07,
      roughness: 0.58,
      metalness: 0.18,
    });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.78 });
    const accentMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.45 });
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
        maxRange: 250,
        damage: 24,
        falloffStart: 85,
        falloffEnd: 200,
        minDamageMult: 0.45,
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
        maxRange: 260,
        damage: 26,
        falloffStart: 90,
        falloffEnd: 210,
        minDamageMult: 0.45,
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
