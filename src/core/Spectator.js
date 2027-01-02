import * as THREE from '#three';

const DEATH_VIEW = 1.2;  // seconds on your own body before the view moves on
const LOST_VIEW = 1;     // seconds on a teammate who has just fallen
const damp = (speed, dt) => -Math.expm1(-speed * dt);
const turnTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const DISTANCE = { helicopter: 15, gunboat: 11, tank: 10, aa_truck: 9.5, jeep: 8.5 };

/**
 * Follows living teammates while the local player is dead. Presentation only:
 * it reads the input and moves the camera, and changes nothing in the match.
 */
export class Spectator {
  constructor(engine) {
    this.engine = engine;
    this.target = null;
    // Conquest covers the screen with its map. The player can leave it to watch.
    this.leftMap = false;
    this.reset();
  }

  reset() {
    this.target = null;
    this.leftMap = false;
    this.wait = DEATH_VIEW;
    this.look = null;
    this.skip = false;
  }

  get active() {
    const e = this.engine, p = e.player;
    return Boolean(e.running && p && !p.alive && !e.paused && !e.matchEnded && !e.shopOpen &&
      !e.battlefieldMapOpen && (!e.deployment || this.leftMap));
  }

  get candidates() {
    const p = this.engine.player;
    return this.engine.soldiers.filter(s => s !== p && s.alive && s.team === p.team);
  }

  watchFromMap() {
    const e = this.engine;
    if (!e.deployment || e.paused || e.shopOpen) return;
    this.leftMap = true;
    this.wait = 0;
    document.activeElement?.blur?.();
    e.deploymentUI.close();
    e.input.pointerLockEnabled = true;
    e.input.requestPointerLock();
  }

  returnToMap() {
    const e = this.engine;
    if (!this.leftMap) return;
    this.leftMap = false;
    if (!e.deployment) return;
    e.input.pointerLockEnabled = false;
    e.input.exitPointerLock();
    if (!e.paused && !e.shopOpen) e.deploymentUI.open(e.mode.getDeploymentState(e.player.team));
  }

  /** Call before the step, which clears key presses and mouse movement. */
  readInput(dt) {
    const { input, settings, cameraRig, player } = this.engine;
    if (player?.alive) { if (this.target || this.leftMap || this.wait !== DEATH_VIEW) this.reset(); return; }
    if (this.leftMap && (this.engine.paused || this.engine.shopOpen || !this.engine.deployment)) this.returnToMap();
    if (!this.active) return;
    if (input.wasPressed('Space') || (input.isPointerLocked && input.wasMousePressed(0))) this.skip = true;
    if (this.look && input.isPointerLocked && (input.mouseDeltaX || input.mouseDeltaY)) {
      const turn = cameraRig.sensitivity * settings.lookSensitivity;
      this.look.yaw -= input.mouseDeltaX * turn;
      this.look.pitch = THREE.MathUtils.clamp(this.look.pitch - (settings.invertY ? -1 : 1) * input.mouseDeltaY * turn, -1.1, .5);
      this.look.free = 2.5;
    } else if (this.look) this.look.free = Math.max(0, this.look.free - dt);
  }

  next() {
    const list = this.candidates;
    if (!list.length) return null;
    if (this.target) {
      // Keep a fixed order, so repeated presses visit everyone.
      const ids = list.sort((a, b) => a.id - b.id);
      return ids.find(s => s.id > this.target.id) ?? ids[0];
    }
    const from = this.engine.player.position;
    return list.reduce((a, b) => a.position.distanceToSquared(from) <= b.position.distanceToSquared(from) ? a : b);
  }

  /** Call after the step, before drawing. */
  update(dt) {
    if (!this.active) return;
    const e = this.engine;
    // The network client may replace a soldier object when a player joins or leaves.
    if (this.target && !e.soldiers.includes(this.target)) this.target = e.soldiers.find(s => s.id === this.target.id) ?? null;
    const lost = !this.target?.alive || this.target.team !== e.player.team;
    if (lost) this.wait -= dt;
    if (this.skip || (lost && this.wait <= 0)) {
      const next = this.next();
      if (next && next !== this.target) {
        this.target = next;
        this.look = { yaw: next.vehicle?.yaw ?? next.yaw, pitch: -.16, free: 0 };
      }
      this.wait = LOST_VIEW;
    }
    this.skip = false;
    if (this.target?.alive) this.follow(this.target, dt);
  }

  follow(soldier, dt) {
    const { camera, terrain, cameraRig } = this.engine, { vehicle } = soldier, look = this.look;
    if (!look.free) {
      look.yaw += turnTo(look.yaw, vehicle?.yaw ?? soldier.yaw) * damp(3.5, dt);
      look.pitch += (-.16 - look.pitch) * damp(3, dt);
    }
    const forward = cameraRig.getForwardVector(this._forward ??= new THREE.Vector3(), look.pitch, look.yaw);
    const pivot = (this._pivot ??= new THREE.Vector3()).copy(vehicle ? vehicle.mesh.position : soldier.rig.root.position);
    pivot.y += vehicle ? 2.4 : soldier.isCrouching ? 1.25 : 1.7;
    const back = (this._back ??= new THREE.Vector3()).copy(forward).multiplyScalar(-(DISTANCE[vehicle?.type] ?? 4));
    if (!vehicle) {
      back.x -= Math.cos(look.yaw) * .6;
      back.z += Math.sin(look.yaw) * .6;
    }
    back.y += vehicle ? 1 : .25;
    const length = back.length();
    const wall = terrain.traceCover(pivot, back.divideScalar(length), length, { clearance: .25 });
    camera.position.copy(pivot).addScaledVector(back, wall ? Math.max(.1, wall.distance - .2) : length);
    camera.position.y = Math.max(camera.position.y, terrain.getHeight(camera.position.x, camera.position.z) + .35);
    camera.up.set(0, 1, 0);
    camera.lookAt((this._at ??= new THREE.Vector3()).copy(camera.position).addScaledVector(forward, 50));
    if (Math.abs(camera.fov - cameraRig.baseFov) > .01) {
      camera.fov = cameraRig.baseFov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
  }
}
