import { resolveChassis } from './VehicleContacts.js';
import * as THREE from '#three';
import { BaseVehicle, damp, dampAngle } from './Vehicles.js';
import { bevelBox } from '../world/Shapes.js';
import { builder } from './VehicleParts.js';
import { getMilitaryMetalTextures } from '../world/Textures.js';

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const MIN_ELEVATION = -0.43;
export const MAX_ELEVATION = 0.33;
export const TANK_TURRET_SLEW_RATE = (Math.PI / 4) * 1.5; // 67.5 deg/s responsive turret traverse rate (1.5x faster)
const GUN_PITCH_SLEW_RATE = THREE.MathUtils.degToRad(51);
const MAX_CLIMB_GRADE = Math.tan(THREE.MathUtils.degToRad(55));
const TRACK_RADIUS = 0.61;
const TRACK_STRAIGHT = 4.72;
const TRACK_LOOP = 2 * TRACK_STRAIGHT + Math.PI * 2 * TRACK_RADIUS;
const TREAD_COUNT = 27;

// Road-wheel stations along each track, and half the distance between tracks.
const WHEELS = [-2.9, -1.5, 0, 1.5, 2.9], GAUGE = 1.45;

/**
 * Where a rigid pair of tracks comes to rest at a spot. The tracks span dips:
 * each lies on the highest line between a wheel ahead and a wheel behind, or on
 * a crest under the middle. So a tank bridges small craters and pitches gently
 * through large ones, and its nose never drops down a hole it is longer than.
 */
export function trackSupport(terrain, x, z, fx, fz, out) {
  let y = 0, pitch = 0, left = 0;
  for (const side of [-1, 1]) {
    const h = WHEELS.map(o => terrain.getHeight(x + fx * o - fz * GAUGE * side, z + fz * o + fx * GAUGE * side));
    let rest = h[2], slope = (h[4] - h[0]) / (WHEELS[4] - WHEELS[0]);
    for (let i = 0; i < 2; i++) for (let j = 3; j < 5; j++) {
      const line = (h[j] - h[i]) / (WHEELS[j] - WHEELS[i]), middle = h[i] - line * WHEELS[i];
      if (middle > rest) { rest = middle; slope = line; }
    }
    y += rest / 2;
    pitch += slope / 2;
    left -= rest * side;
  }
  out.y = Math.max(y, terrain.getHeight(x, z) - .2) + .04;
  out.pitch = pitch;
  out.roll = left / (2 * GAUGE);
  return out;
}

export class TankVehicle extends BaseVehicle {
  constructor({ id, team, spawnPos, spawnYaw, scene }) {
    super({
      id, type: 'tank', team, spawnPos, spawnYaw, scene,
      maxHp: 600, maxArmor: 300, hitRadius: 3.0, seatCount: 3,
    });
    this.speed = 0;
    this.turnRate = 0;
    this.verticalVelocity = 0;
    this.grounded = true;
    this.maxWaterDepth = 1.95;
    this.waterDepth = 0;
    this.floodTimer = 0;
    this.stalled = false;
    this.floating = false;
    this.suspensionPitch = 0;
    this._prevFloor = null;
    this._support = { y: 0, pitch: 0, roll: 0 };
    this.trackPhase = [0, 0];
    this.driveThrottle = 0;
    this.driveSteer = 0;
    this.brake = false;
    this.turretYaw = spawnYaw;
    this.targetTurretYaw = spawnYaw;
    this.gunPitch = -0.09;
    this.targetGunPitch = this.gunPitch;
    this.sightRange = 120;
    this.sightLimited = false;
    this.cannonAmmo = 32;
    this.machineGunAmmo = 200;
    this.machineGunYaw = this.machineGunPitch = 0;
    this.cannonCooldown = 0;
    this.machineGunCooldown = 0;
    this.recoil = 0;
    this._dummy = new THREE.Object3D();
    this._normal = new THREE.Vector3();
    this._smoothedNormal = new THREE.Vector3(0, 1, 0);
    this._inverseHull = new THREE.Quaternion();
    this._hullTilt = new THREE.Quaternion();
    this._hullYaw = new THREE.Quaternion();
    this._pitchQuat = new THREE.Quaternion();
    this._cannonMuzzle = new THREE.Vector3();
    this._machineGunMuzzle = new THREE.Vector3();
    this._cupolaDirection = new THREE.Vector3();
    this._cupolaInverse = new THREE.Quaternion();
    this._buildMesh();
    this._finishModel();
    this._updateTracks(0, 0);
  }

  _buildMesh() {
    const surface = getMilitaryMetalTextures();
    // Cast-steel military M60 Patton armor (neutral drab when unoccupied, team-colored when crewed!)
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
    const fittings = new THREE.MeshStandardMaterial({ color: 0x2e332c, map: surface.map, roughness: 0.56, metalness: 0.44, envMapIntensity: 0.85 });
    const tread = new THREE.MeshStandardMaterial({ color: 0x262824, roughness: 0.95, metalness: 0.05, envMapIntensity: 0.25 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x1d2228, roughness: 0.44, metalness: 0.65, envMapIntensity: 0.9 });
    const marking = this._registerTeamMaterial(
      new THREE.MeshStandardMaterial({ color: 0x9ca3a8, roughness: 0.38, metalness: 0.3 }),
      { neutral: 0x9ca3a8, blue: 0x38bdf8, red: 0xf97316 }
    );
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
      mesh(parent, bevelBox(w, h, l), material, x, y, z);
    this.mesh.name = 'M60 Patton';
    const hull = this.mesh;
    const lens = new THREE.MeshStandardMaterial({ color: 0x496879, metalness: 0.34, roughness: 0.17 });
    const tube = (parent, mat, radius, length, x, y, z) =>
      mesh(parent, new THREE.CylinderGeometry(radius, radius, length, 14).rotateX(Math.PI / 2), mat, x, y, z);
    // Low, straight glacis with a pronounced lower return and central driver's hatch.
    const profile = new THREE.Shape();
    profile.moveTo(-3.12, 0.86);
    for (const [z, y] of [[-2.74, 0.49], [2.55, 0.49], [3.35, 1.14], [1.67, 1.87], [-2.98, 1.87]]) {
      profile.lineTo(z, y);
    }
    profile.closePath();
    const upperHull = new THREE.ExtrudeGeometry(profile, {
      depth: 2.86, bevelSize: 0.075, bevelThickness: 0.075, bevelSegments: 2,
    }).rotateY(-Math.PI / 2);
    mesh(hull, upperHull, paint, 1.43, 0, 0);
    mesh(hull, new THREE.CylinderGeometry(0.39, 0.41, 0.12, 16), fittings, 0, 1.92, 1.61);
    for (const x of [-0.22, 0, 0.22]) box(hull, steel, 0.16, 0.10, 0.12, x, 2, 1.85);
    for (const side of [-1, 1]) {
      box(hull, steel, 0.5, 0.55, 4.9, side * 1.69, 0.79, 0);
      box(hull, paint, 0.86, 0.105, 5.58, side * 1.81, 1.47, 0);
      for (const z of [-2.17, -1.07, 0.03, 1.13]) {
        box(hull, paint, 0.64, 0.31, 1.055, side * 1.81, 1.68, z);
        box(hull, fittings, 0.675, 0.04, 1.06, side * 1.81, 1.83, z);
        box(hull, steel, 0.04, 0.095, 0.14, side * 2.14, 1.77, z);
      }
      box(hull, marking, 0.034, 0.12, 0.8, side * 2.14, 1.63, 1.13);
      box(hull, fittings, 0.75, 0.12, 0.65, side * 1.8, 1.35, 2.94).rotation.x = 0.44;
      for (const x of [1.65, 1.92]) {
        tube(hull, steel, 0.127, 0.23, side * x, 1.62, 2.56);
        tube(hull, lampGlow, 0.096, 0.025, side * x, 1.62, 2.68);
      }
      box(hull, fittings, 0.68, 0.056, 0.38, side * 1.79, 1.76, 2.59);
      box(hull, steel, 0.15, 0.18, 0.33, side * 1.19, 1.15, 3.32);
      box(hull, steel, 1.29, 0.82, 0.16, side * 0.71, 1.35, -3.095);
      for (let i = 0; i < 9; i++) {
        box(hull, fittings, 1.27, 0.041, 0.08, side * 0.71, 1.03 + 0.085 * i, -3.19);
        box(hull, fittings, 1.1, 0.07, 0.06, side * 0.68, 1.96, -2.84 + 0.13 * i);
      }
    }
    // Six evenly spaced road wheels between the raised sprocket and idler.
    for (const side of [-1, 1]) {
      for (const z of [-2.36, -1.7, -1.02, -0.34, 0.34, 1.02, 1.7, 2.36]) {
        const end = Math.abs(z) > 2, y = end ? 0.78 : 0.515;
        const radius = end ? 0.385 : 0.331;
        for (const [r, depth, x, mat] of [[radius, 0.5, 1.83, tread], [radius * 0.81, 0.075, 2.1, paint],
          [radius * 0.57, 0.048, 2.14, fittings], [radius * 0.31, 0.066, 2.18, paint]]) {
          mesh(hull, new THREE.CylinderGeometry(r, r, depth, 16).rotateZ(Math.PI / 2), mat, side * x, y, z);
        }
      }
      for (const z of [-1.38, 0, 1.38]) {
        mesh(hull, new THREE.CylinderGeometry(0.15, 0.15, 0.36, 12).rotateZ(Math.PI / 2), fittings, side * 1.9, 1.12, z);
      }
    }
    this.treads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.72, 0.13, TRACK_LOOP / TREAD_COUNT + 0.004), tread, TREAD_COUNT * 2);
    this.treads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.treads.castShadow = true;
    this.treads.frustumCulled = false;
    hull.add(this.treads);

    const turret = this.turret = new THREE.Group();
    turret.position.set(0, 2, 0.08);
    hull.add(turret);
    mesh(turret, new THREE.CylinderGeometry(1.27, 1.34, 0.19, 24), fittings, 0, 0.03, 0);
    // Cast cheeks taper toward the mantlet. Broaden the rear into a bustle.
    const casting = new THREE.LatheGeometry([[0, 0], [1.22, 0], [1.46, 0.23], [1.5, 0.52],
      [1.37, 0.81], [1.08, 1.04], [0.74, 1.12], [0, 1.12]].map(([r, y]) => new THREE.Vector2(r, y)), 32);
    const pos = casting.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      pos.setXYZ(i, pos.getX(i) * (1 - 0.19 * Math.max(0, z)), pos.getY(i), z * 1.26 - 0.15);
    }
    casting.computeVertexNormals();
    mesh(turret, casting, paint, 0, 0, 0);
    for (const side of [-1, 1]) {
      mesh(turret, new THREE.CylinderGeometry(0.18, 0.18, 0.46, 12).rotateZ(Math.PI / 2), paint, side * 1.33, 0.71, 0);
      tube(turret, lens, 0.103, 0.12, side * 1.47, 0.71, 0.16);
      box(turret, marking, 0.045, 0.18, 0.55, side * 1.46, 0.46, -0.58);
      box(turret, steel, 0.045, 0.54, 0.045, side * 1.07, 0.53, -2.1);
      box(turret, steel, 0.05, 0.05, 0.94, side * 1.07, 0.79, -1.64);
      box(turret, fittings, 0.68, 0.38, 0.42, side * 0.66, 0.5, -1.81);
    }
    for (const y of [0.29, 0.55, 0.79]) box(turret, steel, 2.19, 0.045, 0.045, 0, y, -2.1);
    mesh(turret, new THREE.CylinderGeometry(0.011, 0.024, 2.05, 6), steel, 0.95, 1.76, -1.17);
    // Loader hatch and the tall enclosed commander's machine gun cupola.
    mesh(turret, new THREE.CylinderGeometry(0.34, 0.38, 0.095, 16), fittings, 0.53, 1.13, -0.38);
    for (const [y, r, h, mat] of [[1.1, 0.49, 0.19, fittings], [1.25, 0.43, 0.15, lens], [1.38, 0.46, 0.16, paint]]) {
      mesh(turret, new THREE.CylinderGeometry(r, r, h, 16), mat, -0.53, y, -0.46);
    }
    mesh(turret, new THREE.SphereGeometry(0.45, 16, 10), paint, -0.53, 1.44, -0.46).scale.y = 0.46;
    // Working clutter: tow cable, tools, smoke launchers, stowage and spare track.
    const canvas = new THREE.MeshStandardMaterial({ userData: { surface: 'cloth' }, color: 0x6f6a4a, roughness: .93 }), wood = new THREE.MeshStandardMaterial({ userData: { surface: 'wood' }, color: 0x7a5a38, roughness: .8 });
    const deck = builder(hull), top = builder(turret);
    for (const side of [-1, 1]) {
      const cable = [[1.24, 1.92, 1.4], [1.33, 1.93, .4], [1.33, 1.93, -.9], [1.2, 1.93, -1.5]];
      for (let i = 1; i < cable.length; i++) deck.rod(steel, .024, cable[i - 1].map((v, k) => k ? v : v * side), cable[i].map((v, k) => k ? v : v * side), 6);
      deck.put(new THREE.TorusGeometry(.075, .022, 6, 14).rotateX(Math.PI / 2), steel, side * 1.22, 1.93, 1.5);
      // Lamp guards, towing shackles and lifting eyes.
      deck.rod(steel, .016, [side * 1.5, 1.72, 2.76], [side * 1.5, 1.86, 2.5], 6);
      deck.rod(steel, .016, [side * 2.07, 1.72, 2.76], [side * 2.07, 1.86, 2.5], 6);
      deck.rod(steel, .016, [side * 1.5, 1.72, 2.76], [side * 2.07, 1.72, 2.76], 6);
      deck.put(new THREE.TorusGeometry(.085, .026, 6, 14), steel, side * 1.19, 1.02, 3.44, .3);
      for (const z of [.95, -.95]) top.put(new THREE.TorusGeometry(.055, .017, 6, 12).rotateY(Math.PI / 2), steel, side * 1.0, .96, z * .8 - .15);
      // Four-barrel smoke launchers on the turret cheeks.
      for (let i = 0; i < 4; i++) top.put(new THREE.CylinderGeometry(.045, .045, .26, 10).rotateX(Math.PI / 2 - .4), steel, side * (1.24 + (i % 2) * .11), .42 + (i > 1 ? .12 : 0), .74, 0, side * .4);
      top.box(fittings, .3, .06, .1, side * 1.27, .38, .62, 0, side * .4);
      // Wheel-hub bolts.
      for (const z of [-1.7, -1.02, -.34, .34, 1.02, 1.7]) for (let i = 0; i < 6; i++) {
        deck.put(new THREE.CylinderGeometry(.018, .018, .03, 6).rotateZ(Math.PI / 2), steel, side * 2.17, .515 + Math.cos(i * 1.047) * .145, z + Math.sin(i * 1.047) * .145);
      }
    }
    deck.rod(wood, .022, [2.0, 1.88, -2.3], [2.0, 1.88, -1.1], 8);
    deck.box(steel, .2, .03, .26, 2.0, 1.88, -1.0);
    deck.rod(wood, .022, [-2.0, 1.88, -2.2], [-2.0, 1.88, -1.2], 8);
    deck.box(steel, .24, .05, .07, -2.0, 1.88, -1.2);
    for (let i = 0; i < 4; i++) deck.box(tread, .5, .15, .07, 0, 1.13 + i * .165, 3.28 - i * .37 + .06, -.99);
    for (const [x, z, l] of [[-.42, -1.86, .7], [.5, -1.9, .5]]) top.put(new THREE.CapsuleGeometry(.13, l, 4, 12).rotateZ(Math.PI / 2), canvas, x, .84, z);
    for (const x of [-.62, -.22, .38, .64]) top.put(new THREE.TorusGeometry(.132, .013, 5, 16).rotateY(Math.PI / 2), steel, x, .84, x < 0 ? -1.86 : -1.9);
    top.rod(steel, .02, [.3, 1.2, -.38], [.76, 1.2, -.38], 6);
    top.cut(fittings, .3, [[-.12, 0], [.12, 0], [.08, .16], [-.12, .16]], .2, 1.08, .34);
    top.drum(steel, .05, .12, .95, .78, -1.17);
    this.cupolaGun = new THREE.Group();
    this.cupolaGun.position.set(-0.53, 1.44, -0.46);
    this.cupolaGun.rotation.order = 'YXZ';
    turret.add(this.cupolaGun);
    box(this.cupolaGun, fittings, .28, .24, .48, 0, 0, .425);
    tube(this.cupolaGun, steel, .04, 1, 0, 0, 1.15);
    this.gunPivot = new THREE.Group();
    this.gunPivot.position.set(0, 0.53, 1.24);
    turret.add(this.gunPivot);
    const pivot = this.gunPivot;
    box(pivot, fittings, 1.18, 0.7, 0.64, 0, 0, 0.27);
    tube(pivot, paint, 0.28, 0.56, 0, 0, 0.63);
    tube(pivot, steel, 0.049, 0.72, -0.45, 0.04, 0.5);
    box(pivot, paint, 0.67, 0.42, 0.42, 0, 0.57, 0.46);
    box(pivot, lens, 0.57, 0.32, 0.04, 0, 0.57, 0.685);
    this.barrel = new THREE.Group();
    pivot.add(this.barrel);
    mesh(this.barrel, new THREE.CylinderGeometry(0.088, 0.145, 3.66, 16).rotateX(Math.PI / 2), paint, 0, 0, 2.49);
    tube(this.barrel, fittings, 0.17, 0.65, 0, 0, 2.4);
    for (const z of [2.05, 2.75]) tube(this.barrel, steel, 0.178, 0.045, 0, 0, z);
    for (const z of [1.15, 1.7, 3.3]) tube(this.barrel, steel, 0.137 - z * .009, 0.03, 0, 0, z);
    tube(this.barrel, steel, 0.103, 0.14, 0, 0, 4.27);
    tube(this.barrel, tread, 0.067, 0.018, 0, 0, 4.345);
    this.flagMount = new THREE.Group();
    this.flagMount.position.set(0.75, 1.08, -1.05);
    turret.add(this.flagMount);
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
        this._dummy.rotation.x = angle;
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

  // Pitch is relative to the deck. The player aims in this frame, while
  // AI targets and crosshair convergence points arrive in world space.
  setTurretAim(yaw, pitch) {
    this.targetTurretYaw = yaw;
    this.targetGunPitch = THREE.MathUtils.clamp(pitch, MIN_ELEVATION, MAX_ELEVATION);
    return this.targetGunPitch;
  }

  getAimDirection(out = new THREE.Vector3()) {
    return this.gunPivot.getWorldDirection(out);
  }

  getGunPivotWorldPos(out = new THREE.Vector3()) {
    return this.gunPivot.getWorldPosition(out);
  }

  /** First thing the cannon would hit along its current barrel line. */
  getImpactPoint(engine, maxRange = 400) {
    return engine.projectiles.traceShot({
      origin: this.getGunPivotWorldPos(), direction: this.getAimDirection(), maxRange,
      owner: this.occupants[0], rewind: false, engine,
    }).hitPoint;
  }

  isTurretAligned(toleranceRad = 0.045) {
    let yawDiff = this.targetTurretYaw - this.turretYaw;
    yawDiff = Math.atan2(Math.sin(yawDiff), Math.cos(yawDiff));
    return Math.abs(yawDiff) <= toleranceRad && Math.abs(this.targetGunPitch - this.gunPitch) <= toleranceRad;
  }

  aimAtPoint(worldPoint) {
    const pivotPos = this.getGunPivotWorldPos(this._cannonMuzzle);
    const dir = this._machineGunMuzzle.subVectors(worldPoint, pivotPos);
    if (dir.lengthSq() < 1e-4) return false;
    return this.aimAtDirection(dir.normalize());
  }

  // Distance along the gun line to the range the sight is set to.
  getSightReach(camera) {
    const point = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(this.sightRange).add(camera.position);
    return Math.max(4, point.distanceTo(this.getGunPivotWorldPos()));
  }

  // The sight rides well above the gun, so both only meet at one distance.
  // Follow the range under the crosshair. Easing 1 / range eases the gun's
  // actual angle, which keeps it steady as the sight crosses a skyline.
  aimWithSight(camera, sight, point, dt) {
    const range = point.distanceTo(camera.position);
    const gun = this.getGunPivotWorldPos(this._cannonMuzzle);
    // Ground beside the hull says nothing about where the gun should point.
    if (range > gun.distanceTo(camera.position) + 6) {
      const inverse = THREE.MathUtils.lerp(1 / this.sightRange, 1 / range, 1 - Math.exp(-12 * dt));
      this.sightRange = 1 / inverse;
    }
    this.sightLimited = !this.aimAtPoint(new THREE.Vector3().copy(camera.position).addScaledVector(sight, this.sightRange));
  }

  aimAtDirection(direction) {
    const local = this._normal.copy(direction).applyQuaternion(this._inverseHull.copy(this.mesh.quaternion).invert());
    const yaw = this.yaw + Math.atan2(local.x, local.z);
    const pitch = Math.atan2(local.y, Math.hypot(local.x, local.z));
    this.setTurretAim(yaw, pitch);
    return Math.abs(pitch - this.targetGunPitch) < .01;
  }

  _limitShot(direction) {
    const rotation = this.mesh.quaternion;
    direction.applyQuaternion(this._inverseHull.copy(rotation).invert());
    const horizontal = Math.hypot(direction.x, direction.z);
    const elevation = THREE.MathUtils.clamp(Math.atan2(direction.y, horizontal), MIN_ELEVATION, MAX_ELEVATION);
    const yaw = horizontal > 1e-6 ? Math.atan2(direction.x, direction.z) : this.turret.rotation.y;
    return direction.setFromSphericalCoords(1, Math.PI / 2 - elevation, yaw).applyQuaternion(rotation);
  }

  canReplaceBot(soldier) {
    return soldier.isPlayer && !this.hasEnemyOccupant(soldier.team) &&
      this.occupants.some(o => o && !o.isPlayer);
  }

  addOccupant(soldier, preferDriver = true) {
    if (!this.alive || !soldier.alive || soldier.vehicle) return false;
    if (this.canReplaceBot(soldier)) {
      const driver = this.occupants[0];
      const displaced = preferDriver && driver && !driver.isPlayer ? driver :
        !this.hasOpenSeat() ? this.occupants.find(o => !o.isPlayer) : null;
      if (displaced) {
        this.removeOccupant(displaced);
        if (displaced === driver && this.hasOpenRearSeat()) super.addOccupant(displaced, false);
      }
    }
    return super.addOccupant(soldier, preferDriver);
  }

  positionSeatOccupant(soldier) {
    if (soldier.seatIndex > 0) {
      const side = soldier.seatIndex === 1 ? -1 : 1;
      soldier.position.set(side * 1.18, .91, -2.38);
      this.mesh.localToWorld(soldier.position);
      soldier.yaw = this.yaw + side * 2.35;
      soldier.velocity.copy(this.velocity);
      return;
    }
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

  /**
   * Sloped heavy frontal glacis armor: small arms (including Bazooka, AT Rifle,
   * infantry grenades, and light MGs) hitting within the front arc deal heavily
   * reduced damage; flanking sides/rear or plunging roof shots deal full damage.
   * Heavy ordnance (tank cannon, artillery, helicopter weapons, drones) ignores this.
   */
  getArmorDamageMultiplier(hitInfo) {
    if (!hitInfo?.smallArms) return { mult: 1.0, hitFront: false };
    let ux, uy, uz;
    if (hitInfo.hitDir) {
      ux = -hitInfo.hitDir.x;
      uy = -hitInfo.hitDir.y;
      uz = -hitInfo.hitDir.z;
    } else if (hitInfo.hitPoint) {
      const center = this.getCenter();
      ux = hitInfo.hitPoint.x - center.x;
      uy = hitInfo.hitPoint.y - center.y;
      uz = hitInfo.hitPoint.z - center.z;
    } else {
      return { mult: 1.0, hitFront: false };
    }
    const len = Math.hypot(ux, uy, uz);
    const horiz = Math.hypot(ux, uz);
    if (len < 1e-4 || horiz < 1e-4) return { mult: 1.0, hitFront: false };
    // Steep top-down shots onto the thin turret roof bypass the front glacis plate.
    if (uy / len > 0.65) return { mult: 1.0, hitFront: false };
    const frontDot = (ux * Math.sin(this.yaw) + uz * Math.cos(this.yaw)) / horiz;
    if (frontDot >= 0.52) return { mult: 0.42, hitFront: true };
    return { mult: 1.0, hitFront: false };
  }

  takeDamage(amount, attacker, weaponName, engine, isExplosive = false, antiArmor = false, hitInfo = null) {
    const directional = this.getArmorDamageMultiplier(hitInfo);
    const hitPos = hitInfo?.hitPoint || this.getCenter();
    if (engine && this.alive && amount > 4) {
      if (directional.hitFront) {
        const direct = Boolean(attacker?.isPlayer || this.occupants.some((o) => o && o.isPlayer));
        engine.sound.playArmorRicochet?.(hitPos, antiArmor || isExplosive, direct);
        engine.effects?.spawnRicochetSparks?.(hitPos, hitInfo?.hitDir, antiArmor || isExplosive);
      } else {
        engine.sound.playWorldImpact('metal', hitPos, antiArmor || isExplosive ? 0.82 : 0.56, 115);
      }
    }
    // Anti-tank weapons scale +15% higher against tank hulls/armor!
    const base = amount * (antiArmor ? 1.15 : isExplosive ? 0.45 : 0.055) * directional.mult;
    super.takeDamage(base, attacker, weaponName, engine, isExplosive || antiArmor, {
      ricochet: directional.hitFront,
      impactPos: hitInfo?.hitPoint ? hitInfo.hitPoint.clone() : null,
    });
  }

  respawn(terrain) {
    super.respawn(terrain);
    this.speed = 0;
    this.turnRate = 0;
    this.verticalVelocity = 0;
    this.grounded = true;
    this.waterDepth = 0;
    this.floodTimer = 0;
    this.stalled = false;
    this.suspensionPitch = 0;
    this._prevFloor = null;
    this._smoothedNormal.set(0, 1, 0);
    this.cannonAmmo = 32;
    this.machineGunAmmo = 200;
    this.machineGunYaw = this.machineGunPitch = 0;
    this.cannonCooldown = this.machineGunCooldown = this.recoil = 0;
    this.turretYaw = this.targetTurretYaw = this.spawnYaw;
    this.gunPitch = this.targetGunPitch = -0.09;
    this.sightRange = 120;
    this._syncMesh();
  }

  fireCannon(engine, aimPoint) {
    const driver = this.occupants[0];
    if (!this.alive || !driver || this.cannonCooldown > 0) return false;
    this.cannonCooldown = --this.cannonAmmo ? 2.7 : 8;
    this.recoil = 0.46;
    const barrelDir = this.getAimDirection(new THREE.Vector3());
    const origin = this.barrel.localToWorld(this._cannonMuzzle.set(0, 0, 4.36));
    let direction = barrelDir.clone();
    if (aimPoint && this.isTurretAligned(0.055)) {
      const toAim = aimPoint.clone().sub(origin).normalize();
      if (toAim.dot(barrelDir) > 0.996) direction = toAim;
    }
    this._limitShot(direction);
    engine.projectiles.spawnExplosive({
      origin, velocity: direction.clone().multiplyScalar(1500), owner: driver,
      weaponName: 'Tank Cannon', damage: 135, vehicleDamage: 350, antiArmor: true,
      blastRadius: 10.5, gravity: 9.81, fuse: 3.2, explodeOnImpact: true, shape: 'shell', radius: 0.17,
    });
    engine.effects.spawnMuzzleFlash(origin, direction, true);
    if (driver.isPlayer) {
      engine.sound.playShot('tank_cannon', 0.88);
      engine.cameraRig.addShake(0.54);
    } else {
      engine.sound.playWorldShot('tank_cannon', 0.9, origin, 480);
    }
    return true;
  }

  aimMachineGun(point, fallback = null) {
    const pivot = this.cupolaGun.getWorldPosition(this._machineGunMuzzle);
    const direction = this._cupolaDirection.subVectors(point, pivot);
    if (fallback && direction.dot(fallback) < 2) direction.copy(fallback);
    this.turret.getWorldQuaternion(this._cupolaInverse).invert();
    direction.applyQuaternion(this._cupolaInverse);
    this.machineGunYaw = Math.atan2(direction.x, direction.z);
    this.machineGunPitch = THREE.MathUtils.clamp(
      Math.atan2(direction.y, Math.hypot(direction.x, direction.z)), -.55, 1.22);
    this.cupolaGun.rotation.set(-this.machineGunPitch, this.machineGunYaw, 0, 'YXZ');
  }

  fireMachineGun(engine, aimPoint, fallback = null) {
    const driver = this.occupants[0];
    if (!this.alive || !driver || this.machineGunCooldown > 0) return false;
    this.machineGunCooldown = --this.machineGunAmmo ? 0.117 : 4;
    if (aimPoint) this.aimMachineGun(aimPoint, fallback);
    const origin = this.cupolaGun.localToWorld(this._machineGunMuzzle.set(0, 0, 1.65));
    const direction = this.cupolaGun.getWorldDirection(new THREE.Vector3());
    direction.x += (Math.random() - 0.5) * .003;
    direction.y += (Math.random() - 0.5) * .003;
    engine.projectiles.fireHitscan({
      origin, direction, maxRange: 260, owner: driver, engine, weaponName: 'Tank Machine Gun',
      damage: 16, falloffStart: 75, falloffEnd: 175, minDamageMult: 0.6, lightImpact: true, infantryShot: true,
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
    this.cupolaGun.rotation.set(-this.machineGunPitch, this.machineGunYaw, 0, 'YXZ');
    this.barrel.position.z = -this.recoil;
  }

  update(dt, terrain, engine) {
    if (!this.alive) return;

    const hasDriver = Boolean(this.occupants[0]);
    const rawThrottle = hasDriver ? this.driveThrottle : 0;
    const throttle = this.stalled ? 0 : rawThrottle;
    const steer = hasDriver && this.grounded ? this.driveSteer : 0;

    // Rotational inertia: heavy 50-ton hull builds and carries turn momentum
    const onIce = terrain.seaIce?.supports(this.position.x, this.position.z);
    const targetTurnRate = steer * (onIce ? .55 : 1) * (2.25 - Math.min(0.95, Math.abs(this.speed) * 0.068));
    this.turnRate = damp(this.turnRate, targetTurnRate, Math.abs(steer) > 0.05 ? 11.5 : 4.8, dt);
    const turn = this.turnRate * dt;
    this.yaw += turn;

    // Measure terrain grade & water wading depth along hull heading
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const hHere = terrain.getHeight(this.position.x, this.position.z);
    const forwardGrade = trackSupport(terrain, this.position.x, this.position.z, fx, fz, this._support).pitch;
    const climbGrade = throttle >= 0 ? forwardGrade : -forwardGrade;
    const slopeMult = climbGrade > 0.025
      ? Math.max(0.50, 1 - (climbGrade - 0.025) * 1.45)
      : climbGrade < -0.05
        ? Math.min(1.15, 1 + (-climbGrade - 0.05) * 0.35)
        : 1;

    const water = terrain.getWaterLevel();
    const curDepth = water !== null ? Math.max(0, water - hHere) : 0;
    this.waterDepth = curDepth;
    if (curDepth >= this.maxWaterDepth) {
      this.floodTimer += dt;
      if (!this.stalled && (this.floodTimer >= 0.75 || curDepth >= this.maxWaterDepth + 0.4)) {
        this.stalled = true;
      }
    } else if (curDepth < this.maxWaterDepth * 0.78) {
      this.floodTimer = Math.max(0, this.floodTimer - dt * 1.4);
      if (this.floodTimer <= 0) this.stalled = false;
    }
    if (this._updateFlooding(dt, engine, this.stalled && curDepth >= this.maxWaterDepth)) return;

    if (!onIce && this._wasOnIce && curDepth >= this.maxWaterDepth) {
      this.grounded = false;
      this.verticalVelocity = Math.min(this.verticalVelocity, -13);
    }
    this._wasOnIce = onIce;
    const inWater = curDepth > 0.14;
    const waterMult = inWater ? Math.max(0.18, 1 - (curDepth / this.maxWaterDepth) * 0.84) : 1;

    const prevSpeed = this.speed;
    const targetSpeed = (this.brake || this.stalled) ? 0 : throttle * (throttle >= 0 ? 14.2 : 7.4) * slopeMult * waterMult;
    let accelRate;
    if (!this.grounded) {
      // Airborne momentum: no track traction in midair, only slight air drag
      accelRate = 0.12;
    } else if (this.stalled) {
      accelRate = 2.8;
    } else if (this.brake) {
      accelRate = 4.2;
    } else if (!hasDriver) {
      accelRate = 1.6;
    } else if (Math.abs(throttle) < 0.05) {
      accelRate = inWater ? 2.4 : 0.68;
    } else if (Math.sign(throttle) !== Math.sign(this.speed) && Math.abs(this.speed) > 0.6) {
      accelRate = 3.2;
    } else {
      accelRate = (climbGrade > 0.05 ? 1.3 : 1.75) * (inWater ? 1.25 : 1);
    }
    this.speed = damp(this.speed, targetSpeed, accelRate, dt);
    if (this.grounded && !this.brake && !this.stalled && Math.abs(throttle) < 0.05 && Math.abs(forwardGrade) > 0.04) {
      this.speed = THREE.MathUtils.clamp(this.speed - forwardGrade * 5.2 * dt, -11, 14);
    }

    // Use both track axes so traversing diagonally cannot bypass the limit.
    // Check actual momentum, including reverse, and leave downhill escape open.
    if (this.grounded && this.speed * forwardGrade > 0 &&
        Math.hypot(forwardGrade, this._support.roll) > MAX_CLIMB_GRADE) {
      this.speed = 0;
    }

    const oldX = this.position.x;
    const oldZ = this.position.z;
    const prevFloor = this._prevFloor ?? this._support.y;
    const x = oldX + fx * this.speed * dt;
    const z = oldZ + fz * this.speed * dt;
    this.position.set(x, this.position.y, z);
    terrain.clampToWorld(this.position, 6);
    if (Math.abs(this.speed) >= 2.5) {
      const end = Math.sign(this.speed) * 1.55;
      const smashed = terrain.ramCover(x + fx * end, this.position.y,
        z + fz * end, Math.abs(this.speed), engine, this.occupants[0]);
      if (smashed) this.speed *= smashed === 'heavy' ? .62 : .9;
    }
    resolveChassis(this, terrain);
    if (Math.hypot(this.position.x - x, this.position.z - z) > 0.08) {
      this.speed *= 0.45;
    }

    // Gravity, crest jumping, & heavy torsion-bar suspension (consistent prev/curr floor sampling prevents jumping!)
    const support = trackSupport(terrain, this.position.x, this.position.z, fx, fz, this._support);
    const floor = support.y;
    this._prevFloor = floor;
    const targetY = floor + 0.14;
    const slopeVy = THREE.MathUtils.clamp((floor - prevFloor) / Math.max(0.008, dt), -10, 6.5);
    if (this.grounded && Math.abs(this.speed) > 4.5 && slopeVy > 0.25 && slopeVy > this.verticalVelocity) {
      this.verticalVelocity = damp(this.verticalVelocity, slopeVy, 12, dt);
    }
    if (this.grounded && Math.abs(this.speed) > 6.5 && slopeVy < -1.2 && this.verticalVelocity > slopeVy + 2.8) {
      this.grounded = false;
    }
    let rem = Math.min(dt, 0.25);
    let steps = 0;
    while (rem > 1e-5 && ++steps <= 12) {
      const sub = Math.min(rem, 0.025);
      rem -= sub;
      const gap = this.position.y - targetY;
      if (!this.grounded || gap > 0.35) {
        this.grounded = false;
        this.verticalVelocity -= 20.0 * sub;
        this.position.y += this.verticalVelocity * sub;
        if (this.position.y <= targetY) {
          const impactVy = -this.verticalVelocity;
          this.position.y = targetY;
          this.grounded = true;
          this.verticalVelocity = 0;
          if (impactVy > 4.5 && this.occupants[0]?.isPlayer) {
            engine.cameraRig.addShake(Math.min(0.28, impactVy * 0.03));
          }
        }
      } else {
        const springAccel = (targetY - this.position.y) * 42 - this.verticalVelocity * 13.5;
        this.verticalVelocity += springAccel * sub;
        this.position.y += this.verticalVelocity * sub;
        if (this.position.y < targetY - 0.04) {
          this.position.y = targetY - 0.04;
          if (this.verticalVelocity < 0) this.verticalVelocity = 0;
        }
      }
    }

    this._checkRoadkill(dt, engine, {
      minSpeed: 2.2,
      hitRadius: 3.35,
      baseDamage: 145,
      speedDamageMult: 6.0,
      weaponName: 'Tank Crush',
    });
    const deltaX = this.position.x - oldX;
    const deltaZ = this.position.z - oldZ;
    this.velocity.set(deltaX / dt, this.verticalVelocity, deltaZ / dt);
    this.mesh.position.copy(this.position);

    // Weighted hull suspension pitch/roll (or flight arc pitch while jumping airborne!)
    const rawNormal = this.grounded
      ? this._normal.set(-fx * support.pitch - fz * support.roll, 1, -fz * support.pitch + fx * support.roll).normalize()
      : this._normal.set(0, 1, 0);
    this._smoothedNormal.lerp(rawNormal, 1 - Math.exp(-(this.grounded ? 3.4 : 1.6) * dt)).normalize();
    const longAccel = (this.speed - prevSpeed) / Math.max(0.008, dt);
    const targetDynPitch = this.grounded
      ? THREE.MathUtils.clamp(-longAccel * 0.009, -0.065, 0.065)
      : THREE.MathUtils.clamp(-Math.atan2(this.verticalVelocity, Math.max(5, Math.abs(this.speed))) * 0.65, -0.32, 0.32);
    this.suspensionPitch = damp(this.suspensionPitch, targetDynPitch, 5.5, dt);

    this._hullTilt.setFromUnitVectors(UP, this._smoothedNormal);
    this._hullYaw.setFromAxisAngle(UP, this.yaw);
    this._pitchQuat.setFromAxisAngle(RIGHT, this.suspensionPitch);
    this._hullTilt.multiply(this._hullYaw).multiply(this._pitchQuat);
    this.mesh.quaternion.slerp(this._hullTilt, 1 - Math.exp(-4.6 * dt));

    // Water wake/splash when wading through river/water
    if (inWater && Math.abs(this.speed) > 0.8) {
      this._waterWakeTimer = (this._waterWakeTimer || 0) - dt;
      if (this._waterWakeTimer <= 0) {
        this._waterWakeTimer = 0.14;
        engine.effects.spawnWaterWake(
          { x: this.position.x, y: water + 0.06, z: this.position.z },
          { x: fx, z: fz },
          Math.abs(this.speed) * 1.4
        );
      }
    }
    if (Math.abs(turn) > 0.0002 || Math.hypot(deltaX, deltaZ) > 0.001) {
      this._updateTracks(Math.hypot(deltaX, deltaZ) * Math.sign(throttle || this.speed), turn * 1.8);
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
    // Fixed medium turret traverse rate (45 deg/s) and smooth gun elevation toward crosshair target
    let yawDiff = this.targetTurretYaw - this.turretYaw;
    yawDiff = Math.atan2(Math.sin(yawDiff), Math.cos(yawDiff));
    const maxYawStep = TANK_TURRET_SLEW_RATE * dt;
    this.turretYaw += THREE.MathUtils.clamp(yawDiff, -maxYawStep, maxYawStep);
    const pitchDiff = this.targetGunPitch - this.gunPitch;
    const maxPitchStep = GUN_PITCH_SLEW_RATE * dt;
    this.gunPitch += THREE.MathUtils.clamp(pitchDiff, -maxPitchStep, maxPitchStep);
    this.recoil = damp(this.recoil, 0, 11, dt);
    this.cannonCooldown = Math.max(0, this.cannonCooldown - dt);
    this.machineGunCooldown = Math.max(0, this.machineGunCooldown - dt);
    if (!this.cannonCooldown && !this.cannonAmmo) this.cannonAmmo = 32;
    if (!this.machineGunCooldown && !this.machineGunAmmo) this.machineGunAmmo = 200;
    this._syncMesh();
    this.driveThrottle = this.driveSteer = 0;
    this.brake = false;
  }

  dispose() {
    this.flagMount.clear();
    super.dispose();
  }
}
