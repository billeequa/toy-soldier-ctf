import * as THREE from '#three';
import { BaseVehicle, PickupVehicle, damp, dampAngle } from './Vehicles.js';
import { getMilitaryMetalTextures } from '../world/Textures.js';
import { builder, heavyGun, loftHull } from './VehicleParts.js';

const UP = new THREE.Vector3(0, 1, 0);
const SAM_LOCK_RANGE = 200;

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
    const base = builder(this.turretYawGroup), arm = builder(this.turretPitchGroup);
    // Slewing ring, pedestal with an electronics box, and two trunnion arms.
    base.drum(steel, .58, .1, 0, .06, 0, .56, 24);
    base.drum(dark, .5, .12, 0, .16, 0, .44, 24);
    for (let i = 0; i < 12; i++) base.drum(dark, .022, .03, Math.cos(i * Math.PI / 6) * .53, .12, Math.sin(i * Math.PI / 6) * .53, .022, 6);
    base.cut(olive, .56, [[-.4, .2], [.36, .2], [.26, .74], [-.3, .74]]);
    for (const s of [-1, 1]) {
      base.cut(dark, .09, [[-.32, .2], [.32, .2], [.14, 1.14], [-.14, 1.14]], s * .35);
      base.put(new THREE.CylinderGeometry(.11, .11, .07, 16).rotateZ(Math.PI / 2), steel, s * .42, 1.04, 0);
      base.rod(steel, .032, [s * .2, .36, .4], [s * .2, .84, .44]);
    }
    // Two sealed twin-tube canisters, ribbed, with hinged caps.
    arm.box(dark, 1.36, .1, 1.1, 0, -.25, -.08);
    arm.box(dark, .14, .4, 1.0, 0, 0, -.08);
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * .37 + Math.sign(i - 1.5) * .05;
      arm.tube(olive, .155, 1.76, x, 0, 0, .155, 20);
      for (const z of [-.78, -.36, .06, .48, .8]) arm.box(olive, .345, .345, .05, x, 0, z);
      arm.tube(cap, .135, .03, x, 0, .89, .12, 20);
      arm.tube(steel, .035, .02, x, 0, .91, .03, 10);
      arm.tube(dark, .14, .05, x, 0, -.9, .14, 20);
      arm.box(steel, .1, .03, .09, x, .18, .8);
      arm.box(cap, .24, .012, .06, x, .176, .27);
    }
    // Tracking radar dish on the left, optical sight on the right.
    base.rod(dark, .045, [.68, .3, -.36], [.68, .98, -.36]);
    base.rod(dark, .04, [.3, .34, -.3], [.68, .34, -.36]);
    const dish = base.put(new THREE.SphereGeometry(.34, 20, 6, 0, Math.PI * 2, 0, .85), steel, .68, 1.32, -.44);
    dish.rotation.x = -Math.PI / 2 - .2;
    dish.scale.y = -.8;
    base.put(new THREE.TorusGeometry(.256, .016, 6, 24), dark, .68, 1.06, -.26, -.2);
    base.box(dark, .13, .13, .2, .68, 1.08, -.5);
    base.rod(steel, .01, [.68, 1.1, -.4], [.68, 1.06, -.16]);
    base.box(steel, .06, .06, .06, .68, 1.06, -.14);
    base.box(dark, .17, .2, .32, -.66, 1.06, -.1);
    base.rod(dark, .035, [-.38, .8, -.1], [-.66, .98, -.1]);
    base.tube(cap, .06, .02, -.66, 1.07, .07);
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

  get lockRange() { return SAM_LOCK_RANGE; }

  hasDirectLOS(origin, targetPos, terrain) {
    return terrain.hasLineOfSight(origin, targetPos);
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
    const target = this.lockTarget.getCenter();
    if (turretOrigin.distanceToSquared(target) > this.lockRange ** 2 ||
        !this.hasDirectLOS(turretOrigin, target, engine.terrain)) {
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
        if (dist > this.lockRange || dist < 10) continue;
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
        this.lockTimer = 0;
        this.lockTarget = null;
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
    const oliveMat = new THREE.MeshStandardMaterial({ color: 0x59613f, roughness: 0.72 });
    const canvasMat = new THREE.MeshStandardMaterial({ userData: { surface: 'cloth' }, color: 0x6d6b4c, roughness: 0.92 });
    const safety = new THREE.MeshStandardMaterial({ color: 0xec672b, roughness: 0.68 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x17191b, roughness: 0.92 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xbfe3ff, transparent: true, opacity: 0.3, roughness: .08 });
    const { put, box, tube, drum, cut, rod } = builder(this.mesh);

    // V-bottomed hull with a flared, rising bow.
    const stations = [[-3.35, 1.4, 1.22, 1.24, .34, .1], [-1.6, 1.46, 1.22, 1.3, .33, .06], [.3, 1.47, 1.23, 1.3, .34, .04], [1.7, 1.42, 1.27, 1.16, .39, .05],
      [2.8, 1.24, 1.34, .88, .5, .1], [3.7, .94, 1.42, .55, .65, .22], [4.45, .56, 1.5, .27, .84, .46], [5.0, .24, 1.56, .1, 1.05, .78], [5.3, .02, 1.6, .02, 1.24, 1.14]];
    const boat = loftHull(stations);
    for (const geometry of [...boat.hull, ...boat.bulwark]) put(geometry, hullMat);
    put(boat.deck, deckMat);
    for (const geometry of boat.stripe) put(geometry, accentMat);
    box(hullMat, 2.7, .22, .1, 0, 1.13, -3.32);
    // Rubbing strake, bow rails, cleats, tyres hung as fenders.
    for (const side of [-1, 1]) {
      for (let i = 1; i < stations.length; i++) {
        const [z0, w0, y0] = stations[i - 1], [z1, w1, y1] = stations[i];
        rod(rubber, .042, [side * w0, y0 - .02, z0], [side * w1, y1 - .02, z1], 7);
        if (i > 4 && i < 8) {
          rod(steelMat, .018, [side * (w0 - .07), y0 + .36, z0], [side * (w1 - .07), y1 + .36, z1], 6);
          rod(steelMat, .018, [side * (w0 - .07), y0, z0], [side * (w0 - .07), y0 + .36, z0], 6);
        }
      }
      for (const z of [-2.4, -.9]) put(new THREE.TorusGeometry(.2, .075, 8, 18).rotateY(Math.PI / 2), rubber, side * 1.52, .84, z);
      for (const z of [2.2, -2.95]) { box(steelMat, .07, .05, .26, side * 1.28, 1.31, z); box(steelMat, .06, .08, .08, side * 1.28, 1.27, z); }
      // Ceramic armour panels around the coxswain.
      cut(hullMat, .06, [[-.55, 1.06], [1.05, 1.06], [1.3, 1.72], [1.02, 1.98], [-.55, 1.98]], side * 1.13);
      box(darkMat, .03, .05, 1.4, side * 1.165, 1.52, .22);
      for (const z of [-.5, 1.0]) rod(darkMat, .036, [side * 1.08, 1.9, z], [side * 1.02, 3.06, z * .9], 8);
      // Exhausts, jet nozzles and ready ammunition aft.
      tube(darkMat, .22, .5, side * .62, .5, -3.52, .26, 18);
      tube(steelMat, .17, .06, side * .62, .5, -3.76, .19, 18);
      tube(rubber, .07, .16, side * 1.1, .74, -3.4, .07, 12);
      box(oliveMat, .3, .24, .5, side * 1.12, 1.18, -1.2);
      box(oliveMat, .3, .2, .42, side * 1.12, 1.16, -2.75);
      box(accentMat, .31, .035, .1, side * 1.12, 1.25, -1.2);
      box(darkMat, .13, .1, .16, side * .92, 3.18, .85);
    }
    put(new THREE.TorusGeometry(.24, .062, 8, 24).rotateY(Math.PI / 2), safety, 1.2, 1.5, -.05);
    // Engine covers with louvres, and a hatch and anchor on the foredeck.
    cut(deckMat, 1.5, [[-3.1, 1.05], [-3.1, 1.34], [-2.75, 1.42], [-2.72, 1.05]]);
    for (let i = 0; i < 5; i++) box(darkMat, .2, .03, .2, (i - 2) * .27, 1.405, -2.93, -.2);
    box(darkMat, .56, .06, .5, 0, 1.24, 3.55, -.07);
    rod(steelMat, .025, [-.18, 1.36, 4.3], [.18, 1.36, 4.3]); rod(steelMat, .025, [0, 1.36, 4.1], [0, 1.38, 4.66]);
    drum(darkMat, .08, .14, 0, 1.42, 4.0);
    put(new THREE.TorusGeometry(.15, .035, 6, 18).rotateX(Math.PI / 2), canvasMat, .34, 1.3, 3.72);

    // Helm: sloped console, instrument hood, wheel, throttles and seat back.
    cut(hullMat, 1.7, [[.42, 1.05], [1.24, 1.05], [1.24, 1.9], [.86, 2.0], [.42, 1.78]], 0, 0, 0, .03);
    box(darkMat, 1.4, .03, .4, 0, 1.92, .66, .46);
    for (const x of [-.42, -.2, .38]) drum(steelMat, .07, .02, x, 1.955, .68).rotation.x = .46;
    box(accentMat, .2, .02, .14, .1, 1.96, .72, .46);
    put(new THREE.TorusGeometry(.17, .017, 6, 22), darkMat, 0, 1.82, .34, -.35);
    for (const a of [0, 2.1, 4.2]) rod(steelMat, .01, [0, 1.82, .34], [Math.sin(a) * .17, 1.82 + Math.cos(a) * .16, .34 - Math.cos(a) * .06], 5);
    for (const x of [.52, .6]) { rod(steelMat, .012, [x, 1.86, .46], [x, 2.04, .4], 5); put(new THREE.SphereGeometry(.028, 8, 6), safety, x, 2.05, .4); }
    const screen = box(glassMat, 1.8, .52, .03, 0, 2.2, 1.12, -.3);
    screen.castShadow = false;
    for (const x of [-.9, 0, .9]) box(darkMat, .035, .54, .05, x, 2.2, 1.12, -.3);
    box(darkMat, 1.86, .035, .05, 0, 2.45, 1.04, -.3);
    // Canvas top with radar, whip aerials, searchlight and ensign.
    cut(canvasMat, 2.24, [[-.66, 3.03], [1.02, 3.03], [1.02, 3.08], [.8, 3.13], [-.5, 3.13], [-.66, 3.08]]);
    for (const z of [-.45, .15, .8]) box(darkMat, 2.27, .035, .04, 0, 3.12, z);
    drum(steelMat, .1, .16, 0, 3.2, -.1);
    put(new THREE.CylinderGeometry(.4, .42, .2, 24), new THREE.MeshStandardMaterial({ color: 0xdfe5e6, roughness: .5 }), 0, 3.36, -.1);
    put(new THREE.SphereGeometry(.4, 24, 5, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xdfe5e6, roughness: .5 }), 0, 3.46, -.1).scale.y = .3;
    for (const x of [-.98, .98]) rod(darkMat, .011, [x, 3.1, -.55], [x * 1.05, 4.7, -.95], 5);
    tube(darkMat, .11, .14, -.55, 3.25, .8, .13, 16);
    tube(new THREE.MeshBasicMaterial({ color: 0xfff3cf }), .1, .012, -.55, 3.25, .876, .1, 16);

    // Armoured bow tub and its twin fifties.
    drum(hullMat, .74, .5, 0, 1.38, 2.55, .8, 24);
    put(new THREE.TorusGeometry(.77, .045, 8, 28).rotateX(Math.PI / 2), darkMat, 0, 1.64, 2.55);
    const guns = { steel: steelMat, dark: darkMat, olive: oliveMat };
    this.bowTurret.position.set(0, 1.68, 2.55);
    const bow = builder(this.bowTurret);
    bow.drum(darkMat, .16, .3, 0, -.08, 0);
    bow.box(darkMat, .42, .06, .4, 0, .04, 0);
    for (const s of [-1, 1]) {
      heavyGun(this.bowTurret, guns, s * .14, .16, 1.62, s);
      bow.box(hullMat, .34, .56, .045, s * .5, .16, .36, 0, s * .45);
    }
    bow.box(hullMat, .66, .2, .045, 0, -.04, .43);
    bow.box(hullMat, .66, .13, .045, 0, .38, .43);
    this.mesh.add(this.bowTurret);

    // Pedestal fifty aft.
    drum(darkMat, .3, .06, 0, 1.09, -1.95, .3, 20);
    drum(steelMat, .16, .8, 0, 1.5, -1.95, .09);
    for (let i = 0; i < 3; i++) rod(darkMat, .025, [Math.sin(i * 2.1) * .28, 1.1, -1.95 + Math.cos(i * 2.1) * .28], [0, 1.6, -1.95], 6);
    this.aftTurret.position.set(0, 1.98, -1.95);
    const aft = builder(this.aftTurret);
    aft.box(darkMat, .2, .12, .26, 0, -.1, 0);
    heavyGun(this.aftTurret, guns, 0, .04, 1.74);
    for (const s of [-1, 1]) aft.box(accentMat, .36, .6, .04, s * .27, .1, .33, 0, s * .32);
    this.mesh.add(this.aftTurret);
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
    const pitch = THREE.MathUtils.clamp(soldier.pitch || 0, -0.35, 1.35);
    if (soldier.seatIndex === 0) {
      this.bowTurret.rotation.order = 'YXZ';
      this.bowTurret.rotation.y = soldier.yaw - this.yaw;
      this.bowTurret.rotation.x = -pitch;
    } else {
      this.aftTurret.rotation.order = 'YXZ';
      this.aftTurret.rotation.y = soldier.yaw - this.yaw;
      this.aftTurret.rotation.x = -pitch;
    }
  }

  fireBoatGun(seatIndex, aimPoint, engine) {
    const gunner = this.occupants[seatIndex];
    if (!gunner || !gunner.alive) return false;

    if (seatIndex === 0) {
      if (this.bowGunCooldown > 0) return false;
      this.bowGunCooldown = 0.095; // Twin .50-cal rapid fire (anti-air & anti-shore!)
      this.mesh.updateMatrixWorld(true);
      const muzzle = new THREE.Vector3(0, 1.82, 3.6).applyQuaternion(this.mesh.quaternion).add(this.position);
      const dir = new THREE.Vector3().subVectors(aimPoint, muzzle).normalize();
      this.bowTurret.rotation.order = 'YXZ';
      this.bowTurret.rotation.y = Math.atan2(dir.x, dir.z) - this.yaw;
      this.bowTurret.rotation.x = -THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -0.95, 0.98)), -0.35, 1.35);
      dir.x += (Math.random() - 0.5) * 0.018;
      dir.y += (Math.random() - 0.5) * 0.018;
      dir.z += (Math.random() - 0.5) * 0.018;
      dir.normalize();

      engine.projectiles.fireHitscan({
        origin: muzzle,
        direction: dir,
        maxRange: 380,
        damage: 25,
        vehicleDamage: 28,
        falloffStart: 145,
        falloffEnd: 340,
        minDamageMult: 0.72,
        owner: gunner,
        weaponName: 'PBR Twin .50',
        smallArms: true,
        color: 0xfef08a,
        engine,
      });
      if (gunner.isPlayer) {
        engine.sound.playShot('rifle', 0.34);
        engine.cameraRig.addShake(0.05);
      } else {
        engine.sound.playWorldShot('rifle', 0.19, this.position, 145);
      }
      return true;
    } else {
      if (this.aftGunCooldown > 0) return false;
      this.aftGunCooldown = 0.08; // Heavy 360° aft .50-cal anti-air & shore turret!
      this.mesh.updateMatrixWorld(true);
      const turretBase = new THREE.Vector3(0, 2.05, -1.95).applyQuaternion(this.mesh.quaternion).add(this.position);
      const rawDir = new THREE.Vector3().subVectors(aimPoint, turretBase).normalize();
      this.aftTurret.rotation.order = 'YXZ';
      this.aftTurret.rotation.y = Math.atan2(rawDir.x, rawDir.z) - this.yaw;
      this.aftTurret.rotation.x = -THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(rawDir.y, -0.95, 0.98)), -0.35, 1.35);
      const muzzle = turretBase.addScaledVector(rawDir, 1.45);
      const dir = rawDir.clone();
      dir.x += (Math.random() - 0.5) * 0.016;
      dir.y += (Math.random() - 0.5) * 0.016;
      dir.z += (Math.random() - 0.5) * 0.016;
      dir.normalize();

      engine.projectiles.fireHitscan({
        origin: muzzle,
        direction: dir,
        maxRange: 380,
        damage: 24,
        vehicleDamage: 26,
        falloffStart: 145,
        falloffEnd: 340,
        minDamageMult: 0.72,
        owner: gunner,
        weaponName: 'PBR Aft .50',
        smallArms: true,
        color: 0xfef08a,
        engine,
      });
      if (gunner.isPlayer) {
        engine.sound.playShot('rifle', 0.32);
        engine.cameraRig.addShake(0.04);
      } else {
        engine.sound.playWorldShot('rifle', 0.18, this.position, 145);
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

    const bowPos = new THREE.Vector3(this.position.x + fx * 2.75, this.position.y, this.position.z + fz * 2.75);
    this._checkRoadkill(dt, engine, {
      minSpeed: 2.2,
      hitRadius: 3.1,
      baseDamage: 76,
      speedDamageMult: 5.2,
      weaponName: 'Gunboat Ram',
      extraPos: bowPos,
      extraRadius: 2.4,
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
