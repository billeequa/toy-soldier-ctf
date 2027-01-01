import { verticalCommand } from './Flight.js';
import { blastDamageFactor } from './Blast.js';
import { teamSlot } from './InfantryTeam.js';
import { advancePatrol, createDroneSearchRoute } from './DronePatrol.js';
import * as THREE from '#three';
import { airfoilBlade, spindle, wingSkin } from './VehicleParts.js';
import { bevelBox, sideCut } from '../world/Shapes.js';
import { Bench } from '../registries/weaponModels.js';
import { combine } from '../world/RigidParts.js';
import { disposeModel } from '../world/disposeModel.js';

export const DELTA_DRONE_COST = 650;
export const DELTA_DRONE_COOLDOWN = 30.0;

function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function dampAngle(current, target, lambda, dt) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

/**
 * UNIFIED REMOTE AIR VEHICLES & FPV DRONE MANAGER
 * ===============================================
 * Supports shootable, remote-piloted strike drones (operator stays physically
 * in place — e.g. inside the open hangar Pilot Shack — and remains vulnerable!):
 *  1. `quad_fpv`: Single-use handheld quadcopter FPV strike drone ([Q] from shop)
 *  2. `hex_fpv`: Heavy shaped-charge hexcopter (inventory)
 *  3. `delta_kamikaze`: Shahed/Geran-style FPV delta-wing pusher-prop kamikaze drone (Pilot Shack)
 */
export class DroneManager {
  constructor(scene) {
    this.scene = scene;
    this.drones = [];
    this.deltaCooldown = { blue: 0, red: 0 };

    // Shared multicopter geometries & materials (zero GPU leaks!)
    this._airframes = new Map();
    this._frameMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .35 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(.2, .2, .004, 24)), blade = new THREE.Mesh(new THREE.BoxGeometry(.39, .008, .032));
    blade.position.y = .006;
    this._rotorGeo = combine([disc, blade], {}).geometry;
    this._ledGeo = new THREE.SphereGeometry(.03, 10, 8);

    this._rotorMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.32, depthWrite: false });
    this._blueLedMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    this._redLedMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  }

  // One baked mesh per type: carbon plates and arms, motors, battery, camera and payload.
  _airframe(kind) {
    if (this._airframes.has(kind)) return this._airframes.get(kind);
    const hex = kind === 'hex_fpv', spotter = kind === 'spotter', count = hex ? 6 : 4, span = hex ? .59 : .46, w = hex ? 1.3 : 1;
    const carbon = 0x22272c, alloy = 0x9aa4ab, wire = 0xb23a2c, b = new Bench();
    for (const y of [-.03, .055]) b.box('matte', carbon, 0, y, 0, .2 * w, .014, .38 * w);
    for (const x of [-1, 1]) for (const z of [-1, 0, 1]) b.put('matte', alloy, new THREE.CylinderGeometry(.011, .011, .08, 8), x * .085 * w, .012, z * .165 * w);
    b.box('matte', 0x2f5a46, 0, .01, 0, .12 * w, .04, .13 * w);
    for (let i = 0; i < count; i++) {
      const a = (i + .5) * 2 * Math.PI / count, c = Math.cos(a), s = Math.sin(a), long = span - .05;
      b.put('matte', carbon, bevelBox(long, .026, .05), c * (long / 2 + .05), -.012, s * (long / 2 + .05), 0, -a);
      b.box('matte', wire, c * span * .55, .006, s * span * .55, .02, .012, .02);
      b.put('matte', carbon, new THREE.CylinderGeometry(.048, .05, .02, 16), c * span, -.008, s * span);
      b.put('matte', alloy, new THREE.CylinderGeometry(.036, .04, .045, 16), c * span, .02, s * span);
      b.put('matte', wire, new THREE.CylinderGeometry(.01, .014, .022, 8), c * span, .062, s * span);
      if (spotter) b.put('matte', carbon, new THREE.CylinderGeometry(.009, .009, .2, 6), c * .26, -.12, s * .26, s * .25, 0, -c * .25);
    }
    // Battery strapped on top, aerials at the back.
    b.box('matte', spotter ? 0xa9b2ad : 0x39424a, 0, .092, -.03, .1 * w, .058, .22 * w);
    for (const z of [-.09, .04]) b.box('matte', 0xd0a13a, 0, .094, z * w, .106 * w, .06, .022);
    for (const x of [-1, 1]) {
      b.put('matte', carbon, new THREE.CylinderGeometry(.006, .006, .2, 6), x * .07, .14, -.2 * w, -.5, 0, -x * .4);
      b.put('matte', 0xc9d0d2, new THREE.CapsuleGeometry(.014, .03, 3, 8), x * .112, .228, -.248 * w, -.5, 0, -x * .4);
    }
    // Tilted pilot's camera between two side plates.
    for (const x of [-1, 1]) b.put('matte', carbon, sideCut([[.12, -.02], [.24, -.02], [.22, .09], [.14, .06]], .01, .002), x * .044 * w);
    b.box('matte', 0x30383f, 0, .03, .19 * w, .06, .058, .05, -.35);
    b.put('matte', 0x0a0d10, new THREE.CylinderGeometry(.022, .026, .03, 14).rotateX(Math.PI / 2), 0, .043, .228 * w, -.35);
    if (spotter) {
      b.box('matte', 0x8d9893, 0, .06, 0, .17, .05, .3);
      b.put('matte', carbon, new THREE.CylinderGeometry(.06, .07, .05, 18), 0, -.055, .1);
      for (const x of [-1, 1]) b.box('matte', 0x59636a, x * .112, -.13, .1, .02, .14, .05);
      b.put('matte', 0x59636a, new THREE.SphereGeometry(.1, 20, 14), 0, -.17, .1);
      b.put('matte', 0x080b0e, new THREE.CylinderGeometry(.055, .06, .03, 20).rotateX(Math.PI / 2), 0, -.17, .195);
      b.put('matte', 0x4b88a6, new THREE.SphereGeometry(.042, 14, 6, 0, Math.PI * 2, 0, 1).rotateX(Math.PI / 2), 0, -.17, .185);
    } else {
      // Shaped charge: finned body, copper-ringed cone and a contact probe.
      const k = hex ? 1.55 : 1, y = hex ? -.18 : -.115, along = g => g.rotateX(Math.PI / 2);
      b.put('matte', 0x4f5e34, along(new THREE.CylinderGeometry(.074 * k, .07 * k, .22 * k, 18)), 0, y, .03);
      b.put('matte', 0x4f5e34, along(new THREE.CylinderGeometry(.018 * k, .074 * k, .15 * k, 18)), 0, y, .03 + .185 * k);
      b.put('matte', 0xb98a45, along(new THREE.CylinderGeometry(.077 * k, .077 * k, .018, 18)), 0, y, .03 + .105 * k);
      b.put('matte', 0xd8b23f, along(new THREE.CylinderGeometry(.0745 * k, .0735 * k, .02, 18)), 0, y, .03 - .03 * k);
      b.put('matte', alloy, along(new THREE.CylinderGeometry(.007, .007, .09 * k, 8)), 0, y, .03 + .3 * k);
      b.put('matte', 0x39422a, along(new THREE.CylinderGeometry(.07 * k, .035 * k, .1 * k, 18)), 0, y, .03 - .16 * k);
      for (const r of [0, Math.PI / 2]) b.put('matte', 0x39422a, new THREE.BoxGeometry(.17 * k, .007, .08 * k), 0, y, .03 - .18 * k, 0, 0, r + .785);
      for (const z of [-.05, .08]) b.box('matte', carbon, 0, y / 2 - .01, z, .07 * w, -y - .02, .02);
    }
    const geometry = combine(b.matte, this._frameMat).geometry;
    for (const part of b.matte) part.geometry.dispose();
    this._airframes.set(kind, geometry);
    return geometry;
  }

  // Loitering munition: blended delta wing, warhead nose and a boxer engine pushing at the back.
  _deltaParts(team) {
    const key = 'delta/' + team;
    if (this._airframes.has(key)) return this._airframes.get(key);
    const blue = team === 'blue', skin = blue ? 0x6b7d89 : 0x8a6a58, under = blue ? 0x4b5d6c : 0x62443a, accent = blue ? 0x2563eb : 0xdc2626;
    const dark = 0x1f262c, seam = 0x2c353c, alloy = 0x98a2a8, wood = 0x8a6238, b = new Bench();
    const put = (color, geometry, ...at) => b.put('matte', color, geometry, ...at), box = (color, ...at) => b.box('matte', color, ...at);
    const lead = x => 1.6 - x * 1.545;
    put(skin, wingSkin([-1.75, -1.72, -1.3, -.8, -.34, 0, .34, .8, 1.3, 1.72, 1.75].map(x => {
      const a = Math.abs(x);
      return [x, lead(a) - (a > 1.74 ? .06 : 0), a > 1.74 ? -1.2 : -1.24 + Math.max(0, a - 1.3) * .06, a > 1.74 ? .02 : .24 - a * .1];
    })), 0, .02, 0);
    put(skin, spindle([[0, -1.3], [.15, -1.28], [.185, -1.1], [.2, -.4], [.2, .5], [.185, 1.2], [.172, 1.36]], 22), 0, .08, 0);
    put(dark, spindle([[.176, 1.34], [.176, 1.4], [.15, 1.62], [.105, 1.84], [.05, 1.97], [0, 2.01]], 22), 0, .08, 0);
    put(0xd8b23f, spindle([[.18, 1.29], [.182, 1.3], [.18, 1.33]], 22), 0, .08, 0);
    put(alloy, new THREE.CylinderGeometry(.009, .012, .2, 8).rotateX(Math.PI / 2), 0, .08, 2.08);
    // Fuselage hatches, fuel cap, satnav domes and a carrying handle.
    for (const [z, d] of [[.86, .5], [.1, .62], [-.62, .4]]) { box(seam, 0, .278, z, .2, .006, d); box(skin, 0, .281, z, .18, .008, d - .025); }
    put(alloy, new THREE.CylinderGeometry(.04, .044, .02, 14), 0, .292, .3);
    for (const x of [-.07, .07]) put(0xd9dfdf, new THREE.SphereGeometry(.04, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), x, .27, -.62);
    for (const s of [-1, 1]) {
      // Wing panel joints, servo bays and linkages, elevons with hinge gaps.
      put(seam, bevelBox(.014, .012, 1.5), s * .62, .118, -.42);
      put(accent, bevelBox(.2, .014, .62), s * 1.02, .098, -.62, 0, 0, -s * .05);
      box(0xe7ecec, s * 1.02, .1, -.62, .06, .016, .46, 0, -s * .05);
      for (const x of [.55, 1.18]) {
        box(seam, s * x, .035, -1.235, .58, .03, .022);
        put(under, wingSkin([[-.28, 0, -.17, .05], [.28, 0, -.17, .042]]), s * x, .03, -1.245, .06 * (x < 1 ? 1 : -1));
        box(dark, s * x, .075, -1.13, .06, .035, .11);
        b.rod('matte', alloy, .006, -1.3, -1.14, .088, { x: s * x, sides: 6 });
      }
      // Swept endplates above and below the tips.
      put(skin, sideCut([[-.66, .02], [-1.28, .03], [-1.44, .5], [-1.16, .52]], .045, .012), s * 1.66);
      put(under, sideCut([[-.74, .02], [-1.28, .02], [-1.36, -.24], [-1.14, -.24]], .04, .012), s * 1.66);
      put(accent, sideCut([[-1.12, .4], [-1.4, .4], [-1.437, .5], [-1.17, .505]], .06, .008), s * 1.66);
      box(seam, s * 1.66, .25, -1.27, .05, .32, .014, .3);
      // Finned cylinders, plugs, carburettor and exhaust stubs.
      put(alloy, new THREE.CylinderGeometry(.062, .062, .17, 14).rotateZ(Math.PI / 2), s * .2, .08, -1.45);
      for (let i = 0; i < 5; i++) put(0x6e787e, new THREE.CylinderGeometry(.085, .085, .012, 14).rotateZ(Math.PI / 2), s * (.14 + i * .031), .08, -1.45);
      put(dark, new THREE.CylinderGeometry(.018, .018, .07, 8).rotateZ(Math.PI / 2), s * .315, .08, -1.45);
      put(0x6b4a36, new THREE.CylinderGeometry(.026, .026, .22, 10).rotateX(1.1), s * .19, -.05, -1.52);
      // Launch rail feet.
      box(dark, s * .16, -.13, .55, .03, .1, .16);
      box(dark, s * .16, -.13, -.6, .03, .1, .16);
    }
    put(dark, spindle([[0, -1.6], [.07, -1.6], [.09, -1.54], [.13, -1.5], [.14, -1.34], [.16, -1.26]], 18), 0, .08, 0);
    box(alloy, 0, .21, -1.42, .09, .08, .1);
    // Swept tail carrying the stabilised camera pod.
    put(skin, sideCut([[-.86, .24], [-1.3, .24], [-1.4, .5], [-1.2, .5]], .05, .014));
    put(accent, sideCut([[-1.13, .4], [-1.36, .4], [-1.395, .49], [-1.19, .49]], .062, .008));
    box(dark, 0, .53, -1.29, .13, .09, .2);
    put(0x0a0d10, new THREE.CylinderGeometry(.032, .038, .05, 16).rotateX(Math.PI / 2), 0, .53, -1.18);
    b.rod('matte', dark, .005, -1.36, -1.35, .7);
    put(dark, new THREE.CylinderGeometry(.005, .007, .3, 6), 0, .7, -1.36, -.3);
    const airframe = combine(b.matte, this._frameMat).geometry, spin = new Bench();
    spin.put('matte', dark, spindle([[0, -.17], [.045, -.12], [.072, -.03], [.075, .04]], 16));
    for (const s of [-1, 1]) {
      // Pitched wooden blades with brass tips.
      spin.put('matte', wood, airfoilBlade(.42, .1, .022).rotateX(-Math.PI / 2 + s * .5), s * .26);
      spin.put('matte', 0xc9a24a, airfoilBlade(.05, .101, .026).rotateX(-Math.PI / 2 + s * .5), s * .475);
    }
    const parts = { airframe, propeller: combine(spin.matte, this._frameMat).geometry };
    for (const mesh of [...b.matte, ...spin.matte]) mesh.geometry.dispose();
    this._airframes.set(key, parts);
    return parts;
  }

  startBoost(drone) {
    const cost = drone.maxBattery * .2;
    if (!drone.alive || drone.throwTime || drone.boostUsed || drone.battery <= cost) return false;
    drone.boostUsed = true;
    drone.boostRemaining = 10;
    drone.battery -= cost;
    return true;
  }

  launchDrone(operator, yaw, pitch, isBotControlled = false, kind = 'quad_fpv') {
    const hex = kind === 'hex_fpv', spotter = kind === 'spotter';
    if (!operator || !operator.alive || operator.activeDrone) return null;

    const startPos = operator.getEyeWorldPosition(new THREE.Vector3());
    startPos.x += Math.sin(yaw) * 1.3;
    startPos.y += 0.65;
    startPos.z += Math.cos(yaw) * 1.3;

    const group = new THREE.Group();
    const body = new THREE.Mesh(this._airframe(kind), this._frameMat);
    body.castShadow = true;
    const led = new THREE.Mesh(this._ledGeo, operator.team === 'blue' ? this._blueLedMat : this._redLedMat);
    led.position.set(0, .13, -.15);

    const rotors = [];
    const count = hex ? 6 : 4;
    const span = hex ? 0.59 : 0.46;
    for (let i = 0; i < count; i++) {
      const angle = (i + 0.5) * 2 * Math.PI / count;
      const rx = span * Math.cos(angle), rz = span * Math.sin(angle);
      const r = new THREE.Mesh(this._rotorGeo, this._rotorMat);
      r.position.set(rx, 0.062, rz);
      group.add(r);
      rotors.push(r);
    }

    group.add(body, led);
    group.position.copy(startPos);
    this.scene.add(group);

    const drone = {
      kind,
      overhead: false,
      gimbal: -Math.PI / 2,
      altitudeAGL: 2,
      operator,
      team: operator.team,
      isBotControlled,
      position: startPos,
      velocity: new THREE.Vector3(Math.sin(yaw) * 12, 1.5, Math.cos(yaw) * 12),
      yaw,
      previousYaw: yaw,
      pitch: Math.max(-0.8, Math.min(0.8, pitch)),
      roll: 0,
      hp: 35,
      maxHp: 35,
      hitRadius: 0.95,
      battery: spotter ? 240 : 120,
      maxBattery: spotter ? 240 : 120,
      boostRemaining: 0,
      boostUsed: false,
      alive: true,
      mesh: group,
      rotors,
      propeller: null,
      inputForward: 0,
      inputStrafe: 0,
      inputLift: 0,
      botTarget: null,
    };

    if (hex) drone.velocity.multiplyScalar(0.7);
    operator.activeDrone = drone;
    this.drones.push(drone);
    return drone;
  }

  /**
   * Launches an FPV Delta-Wing Pusher-Prop Kamikaze Drone (Shahed/Geran style) from the hangar airbase!
   * - 45s team cooldown, slower controllable/shootable flight speed, tail-top camera mount!
   */
  launchDeltaKamikaze(operator, airfield, isBotControlled = false) {
    if (!operator || !operator.alive || operator.activeDrone || !airfield) return null;
    if (isBotControlled && airfield.isAtPilotControlStation && !airfield.isAtPilotControlStation(operator)) return null;
    const team = operator.team;
    if (this.deltaCooldown[team] > 0) return null;
    if ((operator.points ?? 0) < DELTA_DRONE_COST) return null;
    operator.points -= DELTA_DRONE_COST;

    const facingYaw = team === 'blue' ? 0 : Math.PI;
    const bay = airfield.droneBayPos ?? new THREE.Vector3(airfield.x, airfield.y + 0.16, airfield.z + airfield.facing * -15.2);
    const startPos = new THREE.Vector3(bay.x, bay.y + 1.25, bay.z);

    const group = new THREE.Group(), propeller = new THREE.Group(), parts = this._deltaParts(team);
    // Each aircraft disposes its own copy when it is destroyed.
    const skin = new THREE.Mesh(parts.airframe.clone(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .52, metalness: .22, envMapIntensity: 1.2 }));
    const blades = new THREE.Mesh(parts.propeller.clone(), skin.material);
    skin.castShadow = skin.receiveShadow = blades.castShadow = true;
    propeller.position.set(0, .08, -1.68);
    propeller.add(blades);
    group.add(skin, propeller);

    group.position.copy(startPos);
    group.rotation.order = 'YXZ';
    group.rotation.set(-0.22, facingYaw, 0);
    this.scene.add(group);

    this.deltaCooldown[team] = DELTA_DRONE_COOLDOWN;

    const drone = {
      kind: 'delta_kamikaze',
      operator,
      team,
      isBotControlled,
      position: startPos,
      velocity: new THREE.Vector3(0, 0, 0),
      yaw: facingYaw,
      previousYaw: facingYaw,
      pitch: 0.22,
      roll: 0,
      hp: 65,
      maxHp: 65,
      hitRadius: 1.6,
      battery: 120,
      maxBattery: 120,
      boostRemaining: 0,
      boostUsed: false,
      speed: isBotControlled ? 25 : 28,
      preLaunchTime: 1.0,
      launchTime: 1.6,
      launchDuration: 1.6,
      alive: true,
      mesh: group,
      rotors: [],
      propeller,
      inputForward: 0,
      inputStrafe: 0,
      inputLift: 0,
      altitudeAGL: 1.4,
      botTarget: null,
    };

    operator.activeDrone = drone;
    this.drones.push(drone);
    return drone;
  }

  applyPlayerLook(drone, dx, dy, lookMult = 1.0) {
    if (!drone || !drone.alive) return;
    const sens = (drone.kind === 'delta_kamikaze' ? 0.0018 : 0.0022) * lookMult;
    drone.lookX = (drone.lookX || 0) - dx * sens * .82;
    drone.lookY = (drone.lookY || 0) - dy * sens * .82;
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
      engine.reportDamageFeedback(drone, attacker, {
        amount: amount + Math.min(0, drone.hp), remaining: amount,
        impactPos: drone.position.clone(), willDie: drone.hp <= 0,
      });
    }
    if (drone.hp <= 0) {
      this._destroyDrone(drone, engine, 'intercept', attacker, weaponName);
    }
  }

  _releaseOperator(drone, engine) {
    const op = drone.operator;
    if (op?.activeDrone !== drone) return;
    op.activeDrone = null;
    if (op.isPlayer) {
      const rig = engine.cameraFor(op);
      rig.yaw = op.yaw;
      rig.pitch = -0.1;
    }
  }

  detonateDrone(drone, engine) {
    if (!drone || !drone.alive) return;
    const label = drone.kind === 'delta_kamikaze' ? 'Delta Kamikaze Drone' : 'FPV Drone';
    this._destroyDrone(drone, engine, 'detonate', drone.operator, label);
  }

  loseLink(drone, engine) {
    this._destroyDrone(drone, engine, 'lost', null, 'Lost Link');
  }

  /** Bring an unarmed drone home without a blast. */
  recallDrone(drone, engine) {
    if (!drone.alive) return;
    drone.alive = false;
    this._releaseOperator(drone, engine);
    this.removeModel(drone);
  }

  _destroyDrone(drone, engine, reason, killer, weaponName) {
    if (!drone.alive) return;
    drone.alive = false;
    if (drone.kind === 'spotter') {
      if (drone.operator?.isPlayer && !drone.isBotControlled) {
        const text = killer && killer.team !== drone.team ? 'SPOTTER DRONE SHOT DOWN' : 'SPOTTER DRONE LOST';
        if (engine.contextFor) {
          const ctx = engine.contextFor(drone.operator);
          if (ctx) engine.withPlayer(ctx, () => engine.hud.showBanner(text, 2));
        } else engine.hud.showBanner(text, 2);
      }
    }

    this._releaseOperator(drone, engine);
    this.removeModel(drone);

    if (drone.kind !== 'spotter' && reason !== 'lost') {
      const isDelta = drone.kind === 'delta_kamikaze';
      const hex = drone.kind === 'hex_fpv';
      const blastRadius = isDelta ? 13.5 : hex ? 7 : 10.5;
      const blastDamage = isDelta ? 165 : 122;
      const vehDamage = isDelta ? 340 : blastDamage * 1.35;
      const label = isDelta ? 'Delta Kamikaze Drone' : hex ? 'Shaped Charge FPV' : 'FPV Quad';

      engine.terrain.craters.dig(drone.position, blastRadius);
      engine.effects.spawnExplosion(drone.position, blastRadius, 0xff7b29, 'drone_kill');
      engine.sound.playWorldExplosion(drone.position, blastRadius);
      if (engine.player) {
        const dist = drone.position.distanceTo(engine.player.position);
        if (dist < 32) engine.cameraRig.addShake((isDelta ? 0.85 : 0.65) * (1 - dist / 32));
      }

      engine.terrain.damageObstaclesInRadius(drone.position, blastRadius, blastDamage, engine, drone.operator);

      // FPV drones deal friendly fire to nearby allies & friendly vehicles as well!
      for (const s of engine.soldiers) {
        if (!s.alive || (s.vehicle?.type === 'tank' && s.seatIndex === 0)) continue;
        const isSelf = s === drone.operator;
        const center = new THREE.Vector3(s.position.x, s.position.y + s.getCurrentHeight() * 0.5, s.position.z);
        const dist = center.distanceTo(drone.position);
        if (dist <= blastRadius) {
          if (engine.terrain.structureBetween(drone.position, center)) continue;
          const falloff = 1 - (dist / blastRadius) * 0.7;
          const kb = center.sub(drone.position).normalize().multiplyScalar(14 * falloff);
          kb.y = Math.max(kb.y, 8 * falloff);
          s.takeDamage(blastDamage * blastDamageFactor(falloff) * (isSelf ? 0.35 : 1.0), drone.operator, label, kb, engine);
        }
      }

      for (const v of engine.vehicles) {
        if (!v.alive) continue;
        const center = v.getCenter();
        const dist = center.distanceTo(drone.position);
        if (dist <= blastRadius + v.hitRadius) {
          if (engine.terrain.structureBetween(drone.position, center)) continue;
          const falloff = Math.max(0.35, 1 - dist / (blastRadius + v.hitRadius));
          const direct = (hex || isDelta) && dist <= v.hitRadius + drone.hitRadius * 0.7;
          const damage = direct ? (isDelta ? 840 : 610) : vehDamage * blastDamageFactor(falloff);
          v.takeDamage(damage, drone.operator, label, engine, true, isDelta || direct);
        }
      }
    } else {
      // It burns in the air. Big enough to see across the map, but a small
      // drone is not an artillery shell.
      const burst = drone.kind === 'delta_kamikaze' ? 12 : drone.kind === 'hex_fpv' ? 8 : 6.5;
      engine.effects.spawnExplosion(drone.position, burst, 0xff7b29, 'drone_kill');
      engine.sound.playWorldExplosion(drone.position, burst);
      if (engine.player) {
        const dist = drone.position.distanceTo(engine.player.position);
        if (dist < burst * 3) engine.cameraRig.addShake(.7 * (1 - dist / (burst * 3)));
      }
    }
    if (reason === 'intercept' && killer && killer.team !== drone.team) {
      const pts = drone.kind === 'delta_kamikaze' ? 120 : 75;
      const targetLabel = drone.kind === 'delta_kamikaze' ? 'Delta Drone' : drone.kind === 'spotter' ? 'Spotter Drone' : 'FPV Drone';
      killer.points += pts;
      killer.score += pts;
      killer.dronesDestroyed++;
      if (killer.isPlayer) {
        engine.hud.showBanner(`SHOT DOWN ENEMY ${targetLabel.toUpperCase()}! (+${pts} PTS)`, 2.2);
      }
      engine.hud.addKillFeed(killer.name, killer.team, `${drone.team.toUpperCase()} ${targetLabel}`, drone.team, weaponName || 'Intercept');
    }
  }

  update(dt, engine) {
    this.deltaCooldown.blue = Math.max(0, this.deltaCooldown.blue - dt);
    this.deltaCooldown.red = Math.max(0, this.deltaCooldown.red - dt);
    if (engine.terrain?.airfields) {
      engine.terrain.airfields.blue?.updateDronePrep?.(dt, this.deltaCooldown.blue, DELTA_DRONE_COOLDOWN, engine.camera?.position);
      engine.terrain.airfields.red?.updateDronePrep?.(dt, this.deltaCooldown.red, DELTA_DRONE_COOLDOWN, engine.camera?.position);
    }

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

      // If operator is killed while sitting in the open Pilot Shack (or field), link drops!
      if (d.operator && !d.operator.alive) {
        this.loseLink(d, engine);
        this.drones.splice(i, 1);
        continue;
      }

      d.battery -= dt;
      d.boostRemaining = Math.max(0, d.boostRemaining - dt);
      const speedMultiplier = d.boostRemaining > 0 ? 2 : 1;
      if (d.battery <= 0) {
        this._destroyDrone(d, engine, 'detonate', d.operator, d.kind === 'delta_kamikaze' ? 'Delta Kamikaze Drone' : 'FPV Drone');
        this.drones.splice(i, 1);
        continue;
      }

      const fixedWing = d.kind === 'delta_kamikaze';
      if (fixedWing && d.preLaunchTime > 0) {
        d.preLaunchTime = Math.max(0, d.preLaunchTime - dt);
        (d.frameStart ??= new THREE.Vector3()).copy(d.position);
        d.velocity.set(0, 0, 0);
        d.mesh.visible = true;
        d.mesh.position.copy(d.position);
        d.mesh.rotation.order = 'YXZ';
        d.mesh.rotation.set(-d.pitch, d.yaw, 0);
        if (d.propeller) d.propeller.rotation.z += dt * (22 + (1 - d.preLaunchTime) * 48);
        if (d.preLaunchTime === 0) {
          d.velocity.set(Math.sin(d.yaw) * 18, 4.0, Math.cos(d.yaw) * 18);
        }
        continue;
      }
      if (d.isBotControlled && !(d.throwTime > 0)) {
        this._steerBotDrone(d, dt, engine);
        if (!d.alive) { this.drones.splice(i, 1); continue; }
      }

      if (d.throwTime > 0) {
        d.throwTime = Math.max(0, d.throwTime - dt);
        d.velocity.y = d.underRoof ? .4 : 2 + d.throwTime * 12;
      }
      if (d.launchTime > 0) {
        d.launchTime = Math.max(0, d.launchTime - dt);
      }
      if (!d.isBotControlled) {
        const blend = -Math.expm1(-dt * (fixedWing ? 9 : 13));
        const dx = (d.lookX || 0) * blend, dy = (d.lookY || 0) * blend;
        d.lookX = (d.lookX || 0) - dx;
        d.lookY = (d.lookY || 0) - dy;
        if (d.autoAim && Math.hypot(d.lookX, d.lookY) > .03) d.autoAim = false;
        d.yaw += dx;
        // Overhead, the mouse tips the camera while the airframe stays level.
        if (d.overhead) {
          d.gimbal = THREE.MathUtils.clamp(d.gimbal + dy, -Math.PI / 2, 0);
          d.pitch = damp(d.pitch, 0, 6, dt);
        } else d.pitch = THREE.MathUtils.clamp(d.pitch + dy, -1.25, 1.15);
        const rate = fixedWing ? 5 : d.kind === 'hex_fpv' ? 8 : 11;
        d.inputForward = d.forwardBlend = damp(d.forwardBlend || 0, d.inputForward, rate, dt);
        d.inputStrafe = d.strafeBlend = damp(d.strafeBlend || 0, d.inputStrafe, rate, dt);
        d.inputLift = d.liftBlend = damp(d.liftBlend || 0, d.inputLift, rate, dt);
      }
      if (fixedWing) d.yaw -= d.inputStrafe * 1.35 * dt;
      const yawDelta = d.yaw - d.previousYaw;
      const yawRate = Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta)) / dt;
      d.previousYaw = d.yaw;
      const bank = fixedWing ? -yawRate * 0.40 : -yawRate * 0.20 + d.inputStrafe * 0.31;
      d.roll = damp(d.roll, THREE.MathUtils.clamp(bank, -0.68, 0.68), fixedWing ? 5 : 7, dt);

      this.getForward(d, fwd);
      right.set(-Math.cos(d.yaw), 0, Math.sin(d.yaw)).normalize();

      if (fixedWing) {
        // Fixed-wing pusher-prop kamikaze drone: catapult boost off the hangar rail, then smooth controllable flight!
        const launching = d.launchTime > 0;
        const launchFrac = launching ? d.launchTime / (d.launchDuration || 1.6) : 0;
        const targetSpeed = launching
          ? THREE.MathUtils.lerp(36, 18, launchFrac)
          : d.isBotControlled
            ? 31.5
            : 36 + d.inputForward * (d.inputForward > 0 ? 11.5 : 13);
        d.speed = damp(d.speed, targetSpeed * speedMultiplier, launching ? 6.5 : 3.0, dt);
        const desiredVx = fwd.x * d.speed;
        const desiredVy = fwd.y * d.speed + d.inputLift * 6.5 + (launching ? 5.6 * (1 - launchFrac * 0.45) : 0);
        const desiredVz = fwd.z * d.speed;
        d.velocity.x = damp(d.velocity.x, desiredVx, launching ? 7.0 : 6.4, dt);
        d.velocity.y = damp(d.velocity.y, verticalCommand(desiredVy), launching ? 6.5 : 6.4, dt);
        d.velocity.z = damp(d.velocity.z, desiredVz, launching ? 7.0 : 6.4, dt);
      } else {
        const heavy = d.kind === 'hex_fpv';
        const response = heavy ? 3.6 : 5.2;
        const cruiseSpeed = (heavy ? 21 : d.overhead ? 19 : d.isBotControlled ? 24 : 30) * speedMultiplier;
        const desiredVx = (fwd.x * d.inputForward + right.x * d.inputStrafe) * cruiseSpeed;
        const desiredVz = (fwd.z * d.inputForward + right.z * d.inputStrafe) * cruiseSpeed;
        const desiredVy = fwd.y * d.inputForward * cruiseSpeed + d.inputLift * (heavy ? 11 : 16) * speedMultiplier;
        d.velocity.x = damp(d.velocity.x, desiredVx, response, dt);
        d.velocity.y = damp(d.velocity.y, verticalCommand(desiredVy), response, dt);
        d.velocity.z = damp(d.velocity.z, desiredVz, response, dt);
      }

      previous.copy(d.position);
      (d.frameStart ??= new THREE.Vector3()).copy(previous);
      d.position.addScaledVector(d.velocity, dt);
      terrain.clampToWorld(d.position, 6);
      const structure = d.launchTime > 0 ? null : terrain.structureBetween(previous, d.position, d.hitRadius * 0.35);
      if (structure) {
        const delta = d.position.sub(previous);
        delta.setLength(Math.max(0, structure.distance - 0.05)).add(previous);
      }

      const isPlayerView = Boolean(d.operator?.isPlayer);
      d.mesh.visible = fixedWing || !isPlayerView || d.throwTime > 0;
      d.mesh.position.copy(d.position);
      d.mesh.rotation.order = 'YXZ';
      d.mesh.rotation.y = d.yaw;
      d.mesh.rotation.x = d.kind === 'delta_kamikaze' ? -d.pitch : -d.pitch * 0.5 + d.inputForward * 0.25;
      d.mesh.rotation.z = d.roll;

      for (const r of d.rotors) r.rotation.y += dt * 48;
      if (d.propeller) d.propeller.rotation.z += dt * 65;

      const groundY = terrain.getHeight(d.position.x, d.position.z) + 0.35;
      d.altitudeAGL = Math.max(0, d.position.y - groundY);

      // Drone inbound warning only fires 1.5s after an alive teammate has direct LOS to the enemy drone!
      if (engine.player && d.team !== engine.player.team && !d.alertShown) {
        if (d.spottedElapsed !== undefined) {
          d.spottedElapsed += dt;
          if (d.spottedElapsed >= 1.5) {
            d.alertShown = true;
            const fixed = d.kind === 'delta_kamikaze';
            engine.hud.showBanner(
              fixed ? '⚠ FIXED-WING DRONE INBOUND' : '⚠ ENEMY FPV DRONE INBOUND',
              fixed ? 3.0 : 2.6,
              'drone'
            );
          }
        } else {
          d.spotCheckTimer = (d.spotCheckTimer ?? 0) - dt;
          if (d.spotCheckTimer <= 0) {
            d.spotCheckTimer = 0.2;
            const maxSpotDistSq = (d.kind === 'delta_kamikaze' ? 210 : 145) ** 2;
            for (const ally of soldiers) {
              if (!ally.alive || ally.team !== engine.player.team) continue;
              if (ally.position.distanceToSquared(d.position) > maxSpotDistSq) continue;
              if (terrain.hasLineOfSight(ally.getEyeWorldPosition(), d.position)) {
                d.spottedElapsed = 0;
                break;
              }
            }
          }
        }
      }

      // Impact detection (skip hangar rail / cover self-collision during catapult or hand-toss launch!)
      let impacted = Boolean(
        structure ||
        d.position.y <= groundY ||
        (!(d.launchTime > 0) && !(d.throwTime > 0) && terrain.hitsObstacle(d.position))
      );

      if (!impacted) {
        for (const s of soldiers) {
          if (!s.alive || s === d.operator || s.team === d.team) continue;
          const sc = new THREE.Vector3(s.position.x, s.position.y + s.getCurrentHeight() * 0.5, s.position.z);
          if (d.position.distanceTo(sc) < s.modelDef.radius + d.hitRadius * 0.9) {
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
          const hitMain = d.position.distanceTo(v.getCenter()) < v.hitRadius + d.hitRadius * 0.7;
          if (hitMain) {
            impacted = true;
            break;
          }
        }
      }

      d.inputForward = 0;
      d.inputStrafe = 0;
      d.inputLift = 0;

      if (impacted) {
        this._destroyDrone(d, engine, 'detonate', d.operator, d.kind === 'delta_kamikaze' ? 'Delta Kamikaze Drone' : 'FPV Strike Drone');
        this.drones.splice(i, 1);
      }
    }

    // Sweep relative motion so fast opposing aircraft cannot cross between ticks.
    for (let i = this.drones.length - 1; i > 0; i--) {
      const a = this.drones[i];
      for (let j = i - 1; j >= 0; j--) {
        const b = this.drones[j];
        const offset = previous.subVectors(a.frameStart, b.frameStart);
        const travel = fwd.subVectors(a.position, b.position).sub(offset);
        const t = THREE.MathUtils.clamp(-offset.dot(travel) / (travel.lengthSq() || 1), 0, 1);
        if (offset.addScaledVector(travel, t).lengthSq() > (a.hitRadius + b.hitRadius) ** 2) continue;
        a.position.lerpVectors(a.frameStart, a.position, t);
        b.position.lerpVectors(b.frameStart, b.position, t);
        this._destroyDrone(a, engine, 'detonate', a.operator, 'Drone collision');
        this._destroyDrone(b, engine, 'detonate', b.operator, 'Drone collision');
        this.drones.splice(i, 1);
        this.drones.splice(j, 1);
        i--;
        break;
      }
    }
  }

  // Fly to where the enemy will be thickest when a shell can land, and keep the
  // camera on that ground. The battery works the target out; see bestTarget().
  _steerBotDrone(d, dt, engine) {
    if (d.kind === 'spotter') {
      engine.artillery?.steerBotSpotter?.(d, dt);
      return;
    }
    const isDelta = d.kind === 'delta_kamikaze';
    const targetCenter = unit => unit.getCenter?.() ?? unit.getEyeWorldPosition();
    const isVehicleTarget = unit => Boolean(unit && typeof unit.getCenter === 'function');
    if (d.botTarget && !d.botTarget.alive) d.botTarget = null;
    if (d.botTarget && !engine.terrain.hasLineOfSight(d.position, targetCenter(d.botTarget))) {
      d.botTarget = null;
    }
    // For fixed-wing kamikaze drones, re-scan periodically if currently on infantry so we immediately switch to enemy vehicles!
    d.targetScanTimer = Math.max(0, (d.targetScanTimer ?? 0) - dt);
    if ((!d.botTarget || (isDelta && !isVehicleTarget(d.botTarget))) && d.targetScanTimer <= 0) {
      d.targetScanTimer = 0.35;
      let best = null;
      if (isDelta && engine.vehicles) {
        // Fixed-wing kamikaze CPUs STRICTLY prioritize enemy vehicles over infantry!
        const typeWeight = { tank: 0.45, helicopter: 0.52, gunboat: 0.65, aa_truck: 0.72, jeep: 0.80 };
        let bestVehScore = 520;
        for (const v of engine.vehicles) {
          if (!v.alive) continue;
          const occTeam = v.getOccupiedTeam?.();
          // Skip friendly-occupied vehicles or empty friendly-side vehicles
          if (occTeam === d.team || (!occTeam && v.team === d.team)) continue;
          const rawDist = d.position.distanceTo(v.position);
          if (rawDist > 520) continue;
          const occMult = occTeam ? 0.68 : 1.05;
          const score = rawDist * (typeWeight[v.type] ?? 0.85) * occMult;
          if (score < bestVehScore && engine.terrain.hasLineOfSight(d.position, targetCenter(v))) {
            bestVehScore = score;
            best = v;
          }
        }
      }
      if (!best) {
        let bestDist = isDelta ? 420 : d.patrol ? 135 : 260;
        for (const s of engine.soldiers) {
          if (!s.alive || s.team === d.team) continue;
          const dist = d.position.distanceTo(s.position);
          if (d.patrol && dist > 45) {
            const bearing = Math.atan2(s.position.x - d.position.x, s.position.z - d.position.z);
            if (Math.cos(bearing - d.yaw) < -.25) continue;
          }
          if (dist < bestDist && engine.terrain.hasLineOfSight(d.position, targetCenter(s))) {
            bestDist = dist;
            best = s;
          }
        }
      }
      if (!best && !isDelta && engine.vehicles) {
        // Roaming FPV drones also opportunistically hunt exposed enemy vehicles when no infantry is closer!
        let bestVehDist = d.patrol ? 125 : 220;
        for (const v of engine.vehicles) {
          if (!v.alive) continue;
          const occTeam = v.getOccupiedTeam?.();
          if (!occTeam || occTeam === d.team) continue;
          const dist = d.position.distanceTo(v.position);
          if (dist < bestVehDist && engine.terrain.hasLineOfSight(d.position, targetCenter(v))) {
            bestVehDist = dist;
            best = v;
          }
        }
      }
      if (best) d.botTarget = best;
    }

    if (!d.botTarget) {
      if (!d.patrol) d.patrol = createDroneSearchRoute(d.operator, engine);
      const point = advancePatrol(d.patrol, d.position, engine.elapsed, isDelta ? 24 : 12, 18);
      const dx = point.x - d.position.x, dz = point.z - d.position.z;
      const sweep = Math.sin(engine.elapsed * 0.95 + d.operator.id) * (isDelta ? .28 : .65);
      const angle = Math.atan2(dx, dz) + sweep - d.yaw;
      d.yaw += Math.atan2(Math.sin(angle), Math.cos(angle)) * Math.min(1, dt * (isDelta ? 2.4 : 3.4));
      const floor = engine.terrain.getHeight(d.position.x, d.position.z);
      const ceiling = engine.terrain.getCeiling(d.position.x, d.position.z, floor, .5, .5);
      const cruiseAlt = isDelta ? 30 : 15 + Math.sin(engine.elapsed * 0.6 + d.operator.id) * 4;
      const desiredY = Math.min(ceiling - 2, Math.max(point.y, floor) + cruiseAlt);
      d.inputLift = THREE.MathUtils.clamp((desiredY - d.position.y) * .36, -1, 1);
      d.pitch = damp(d.pitch, isDelta ? THREE.MathUtils.clamp((desiredY - d.position.y) * .025, -.25, .28) : .02, 3, dt);
      d.inputForward = isDelta ? 0.85 : (d.altitudeAGL < 4 ? .35 : .88);
      return;
    }

    d.inputLift = 0;
    if (d.patrol && !isVehicleTarget(d.botTarget) && !(d.reportAfter > engine.elapsed)) {
      // Squadmates receive the last visible location; individual firing decisions still use their own LOS.
      const report = { enemy: d.botTarget, generation: d.botTarget.spawnGeneration,
        point: d.botTarget.position.clone(), until: engine.elapsed + 2.5, hitUntil: 0 };
      const group = Math.floor(teamSlot(d.operator, engine) / 4);
      for (const bot of engine.bots) {
        if (bot.soldier.alive && bot.soldier.team === d.team && Math.floor(teamSlot(bot.soldier, engine) / 4) === group) {
          bot.droneReport = report;
        }
      }
      d.reportAfter = engine.elapsed + .6;
    }
    const targetPos = targetCenter(d.botTarget).clone();
    const horizDist = Math.hypot(targetPos.x - d.position.x, targetPos.z - d.position.z);
    const groundY = engine.terrain.getHeight(d.position.x, d.position.z);
    const isAirTarget = d.botTarget.type === 'helicopter';
    const cruiseClearance = isDelta ? 26 : 14;
    const diveDist = isDelta ? 62 : 26;
    if (!isAirTarget) {
      targetPos.y = horizDist > diveDist ? Math.max(targetPos.y + cruiseClearance - 2, groundY + cruiseClearance) : targetPos.y + 0.9;
    }

    const to = new THREE.Vector3().subVectors(targetPos, d.position);
    const desiredYaw = Math.atan2(to.x, to.z);
    const desiredPitch = Math.max(-1.0, Math.min(0.8, Math.atan2(to.y, Math.max(0.5, Math.hypot(to.x, to.z)))));

    let yDiff = desiredYaw - d.yaw;
    while (yDiff > Math.PI) yDiff -= Math.PI * 2;
    while (yDiff < -Math.PI) yDiff += Math.PI * 2;
    const turnRate = isDelta ? 3.7 : 4.2;
    d.yaw += yDiff * Math.min(1, dt * turnRate);
    d.pitch += (desiredPitch - d.pitch) * Math.min(1, dt * turnRate);
    d.inputForward = 1.0;
  }

  clear() {
    for (const d of this.drones) {
      if (d.operator) d.operator.activeDrone = null;
      this.removeModel(d);
    }
    this.drones.length = 0;
    this.deltaCooldown.blue = this.deltaCooldown.red = 0;
  }

  removeModel(drone) {
    if (drone.kind === 'delta_kamikaze') disposeModel(drone.mesh);
    else drone.mesh.removeFromParent();
  }
}
