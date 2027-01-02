import { batchRigidParts } from '../world/RigidParts.js';
import * as THREE from '#three';
import { bevelBox } from '../world/Shapes.js';
import { ogive } from './VehicleParts.js';

export const MINIGUN_AMMO = 1000;
export const HELI_STORES = {
  bombs: { name: 'Bombs', ammo: 3, cooldown: 2.6, description: 'Drop a heavy blast directly beneath your flight path.' },
  rockets: { name: 'Rockets', ammo: 6, cooldown: 1.5, description: 'Fire pairs at the crosshair. Ammo counts salvos.' },
  strafe_rockets: { name: 'Strafing rockets', ammo: 24, cooldown: 0.85, salvo: 3, cockpitOnly: true,
    description: 'Launch three spread rockets at the crosshair from the cockpit. Ammo counts rockets.' },
  napalm: { name: 'Napalm', ammo: 3, cooldown: 3.2, description: 'Drop a canister that leaves a brief damage zone.' },
  missiles: { name: 'Air-to-surface missiles', ammo: 2, cooldown: 3.4, description: 'Use FLIR to lock a fixed ground marker before firing.' },
  harm: { name: 'HARM Anti-Radiation', ammo: 2, cooldown: 3.6, description: 'Supersonic anti-radar missile that automatically locks onto enemy SAM & AA sites.' },
  aam: { name: 'Air-to-air missiles', ammo: 3, cooldown: 3.0, description: 'Heat-seeking AIM-9X missiles (x3) that lock onto enemy helicopters & drones.' },
};

const NPC_LOADOUTS = [
  ['rockets', 'bombs'], ['napalm', 'missiles'], ['bombs', 'missiles'], ['rockets', 'harm'],
];
const MARKER_RANGE = 310;

export class HelicopterStores {
  constructor(aircraft, scene, { maxSlots = 2, pylonOffsets = null, isDrone = false } = {}) {
    this.helicopter = aircraft;
    this.maxSlots = maxSlots;
    this.pylonOffsets = pylonOffsets || (maxSlots === 4
      ? [[-3.1, -0.18, 0.3], [-1.75, -0.18, 0.3], [1.75, -0.18, 0.3], [3.1, -0.18, 0.3]]
      : [[-1.84, 0.86, 0.55], [1.84, 0.86, 0.55]]);
    this.isDrone = isDrone;
    this.loadout = [];
    this.mounts = [];
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(1.2, 1.5, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x66fdf1, side: THREE.DoubleSide, depthWrite: false })
    );
    this.marker.visible = false;
    scene.add(this.marker);
    // Dedicated built-in wingtip Air-to-Air Missiles (3x AIM-9X launched with [SHIFT]!)
    this.aamMax = isDrone ? 0 : 3;
    this.clearAirLock();
    this.aamAmmo = this.aamMax;
    this.aamCooldown = 0;
    this.wingtipAamMeshes = [];
    if (!isDrone) this._buildWingtipAAMs();
    this.configure(maxSlots >= 4 ? ['harm', 'missiles', 'rockets', 'bombs'] : ['rockets', 'strafe_rockets']);
  }

  _buildWingtipAAMs() {
    const rack = new THREE.MeshStandardMaterial({ color: 0x252f39, metalness: 0.55, roughness: 0.48 });
    const body = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.28, roughness: 0.36 });
    const seeker = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.85 });
    const stripe = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.3 });
    const cyl = (r, len) => new THREE.CylinderGeometry(r, r, len, 14).rotateX(Math.PI / 2);

    for (const side of [-1, 1, -1]) {
      const m = new THREE.Group();
      m.name = side < 0 ? 'wingtip-aam-left' : 'wingtip-aam-right';
      // The third rides on top of the left wing, clear of the stores below it.
      const over = this.wingtipAamMeshes.length === 2;
      m.position.set(side * (over ? 1.6 : 2.65), over ? 1.45 : 1.13, 0.44);
      if (over) m.rotation.z = Math.PI;
      const rail = new THREE.Mesh(bevelBox(0.14, 0.08, 1.4), rack);
      rail.position.set(-side * 0.1, 0.08, 0);
      const tube = new THREE.Mesh(cyl(0.075, 1.85), body);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), seeker);
      dome.position.z = 0.94;
      const band = new THREE.Mesh(cyl(0.08, 0.12), stripe);
      band.position.z = 0.62;
      const finF1 = new THREE.Mesh(bevelBox(0.28, 0.025, 0.2), rack);
      finF1.position.z = 0.52;
      const finF2 = new THREE.Mesh(bevelBox(0.025, 0.28, 0.2), rack);
      finF2.position.z = 0.52;
      const finR1 = new THREE.Mesh(bevelBox(0.38, 0.028, 0.3), rack);
      finR1.position.z = -0.74;
      const finR2 = new THREE.Mesh(bevelBox(0.028, 0.38, 0.3), rack);
      finR2.position.z = -0.74;
      m.add(rail, tube, dome, band, finF1, finF2, finR1, finR2);
      batchRigidParts(m);
      this.helicopter.mesh.add(m);
      this.wingtipAamMeshes.push(m);
    }
  }

  rearmBuiltInAAM() {
    this.aamAmmo = this.aamMax;
    this.aamCooldown = 0;
    this._syncWingtipAAMs();
  }

  _syncWingtipAAMs() {
    for (let i = 0; i < this.wingtipAamMeshes.length; i++) {
      this.wingtipAamMeshes[i].visible = i < this.aamAmmo;
    }
  }

  get totalAamAmmo() {
    return this.aamAmmo + (this.ammo?.aam ?? 0);
  }

  configure(ids) {
    const unique = [...new Set(ids)];
    if (unique.length > this.maxSlots || unique.some((id) => !Object.hasOwn(HELI_STORES, id))) return false;
    if (this.loadout.join(',') !== unique.join(',')) {
      this._clearMounts();
      this.loadout = unique;
      this.mounts = unique.map((id, slot) => this._addMount(id, slot));
    }
    this.ammo = Object.fromEntries(unique.map((id) => [id, HELI_STORES[id].ammo]));
    this.activeSlot = 0;
    this.cooldown = 0;
    this.clearMarker();
    for (const mount of this.mounts) mount.visible = true;
    return true;
  }

  outfitBot(sortie) {
    this.configure(NPC_LOADOUTS[sortie % NPC_LOADOUTS.length]);
  }

  get selected() {
    return this.loadout[this.activeSlot];
  }

  select(slot) {
    if (!this.loadout[slot] || slot === this.activeSlot) return;
    this.activeSlot = slot;
    this.clearMarker();
  }

  clearMarker() {
    this.marker.visible = false;
    this.markerCandidate = false;
  }

  isValidMarker(point, terrain) {
    if (!point || Math.max(Math.abs(point.x), Math.abs(point.z)) > terrain.halfSize - 4) return false;
    const range = this.isDrone ? 290 : MARKER_RANGE;
    return this.helicopter.position.distanceToSquared(point) <= range ** 2 &&
      point.y >= (terrain.getWaterLevel() ?? -Infinity);
  }

  _isScopedActive() {
    if (typeof this.helicopter.isScopedGunnerActive === 'function') {
      return this.helicopter.isScopedGunnerActive();
    }
    return Boolean(this.helicopter.flirMode);
  }

  updateMarker(point, terrain, toggle) {
    if (this.selected !== 'missiles' || !this._isScopedActive() || !this.ammo.missiles) {
      this.clearMarker();
      return;
    }
    if (this.marker.visible && !this.isValidMarker(this.marker.position, terrain)) this.clearMarker();
    this.markerCandidate = this.isValidMarker(point, terrain);
    if (!toggle) return;
    if (this.marker.visible) this.marker.visible = false;
    else if (this.markerCandidate) {
      this.marker.position.copy(point);
      this.marker.position.y += 0.22;
      this.marker.visible = true;
    }
  }

  update(dt) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.aamCooldown = Math.max(0, this.aamCooldown - dt);
  }

  findHarmTarget(engine, pilot) {
    const origin = this.helicopter.position;
    let best = null;
    let bestScore = Infinity;
    for (const v of engine.vehicles) {
      if (!v.alive || v.type !== 'aa_truck') continue;
      const vTeam = v.occupants[1]?.team ?? v.occupants[0]?.team ?? v.team;
      if (vTeam === pilot.team) continue;
      const pos = v.getTurretEyePos();
      const dist = origin.distanceTo(pos);
      if (dist > 440 || !engine.terrain.hasLineOfSight(origin, pos)) continue;
      // Strongly prioritize SAM launchers currently locking onto us, then any SAM, then Flak AA!
      const lockingUs = v.lockTarget === this.helicopter && v.lockTimer > 0.1;
      const bonus = lockingUs ? -240 : v.aaKind === 'sam' ? -120 : 0;
      const score = dist + bonus;
      if (score < bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  clearAirLock() {
    this.airLock = null;
    this.airCandidate = null;
    this.airCandidateTime = 0;
  }

  updateAirLock(dt, engine, pilot) {
    if (!this.totalAamAmmo) { this.clearAirLock(); return; }
    const camera = engine.camera;
    camera.updateMatrixWorld();
    const projected = this._airProjection ??= new THREE.Vector3();
    let best = null, bestScore = Infinity, oldVisible = false;
    const consider = (unit, pos) => {
      const range = camera.position.distanceToSquared(pos);
      if (range < 10 ** 2 || range > 440 ** 2) return;
      projected.copy(pos).project(camera);
      if (projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) return;
      const score = (projected.x * camera.aspect) ** 2 + projected.y ** 2;
      if (score >= bestScore && unit !== this.airLock) return;
      if (!engine.terrain.hasLineOfSight(camera.position, pos)) return;
      if (unit === this.airLock) oldVisible = true;
      if (score < bestScore) { bestScore = score; best = unit; }
    };
    for (const v of engine.vehicles) {
      if (v.alive && v.type === 'helicopter' && v !== this.helicopter &&
          (v.occupants[0]?.team ?? v.team) !== pilot.team) consider(v, v.getCenter());
    }
    for (const d of engine.drones?.drones ?? []) {
      if (d.alive && d.team !== pilot.team) consider(d, d.position);
    }
    if (!oldVisible) this.airLock = null;
    if (best !== this.airCandidate) {
      this.airCandidate = best;
      this.airCandidateTime = 0;
    }
    if (best && best !== this.airLock) {
      this.airCandidateTime += dt;
      if (this.airCandidateTime + 1e-6 >= .5) this.airLock = best;
    }
  }

  findAirTarget(engine, pilot, aim = null) {
    if (pilot.isPlayer && !this.isDrone) return this.airLock?.alive ? this.airLock : null;
    const origin = this.helicopter.position;
    const aimDir = aim ? aim.clone().sub(origin).normalize() : null;
    let best = null;
    let bestScore = Infinity;

    const consider = (unit, pos, airborne) => {
      const dist = origin.distanceTo(pos);
      if (dist < 10 || dist > 440 || (!pilot.isPlayer && !engine.terrain.hasLineOfSight(origin, pos))) return;
      let alignPenalty = 0;
      if (aimDir && aimDir.lengthSq() > 0.5) {
        const dot = pos.clone().sub(origin).normalize().dot(aimDir);
        alignPenalty = (1 - dot) * 140;
      }
      const score = dist + alignPenalty - (airborne ? 75 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = unit;
      }
    };

    for (const v of engine.vehicles) {
      if (!v.alive || v.type !== 'helicopter' || v === this.helicopter) continue;
      const vTeam = v.occupants[0]?.team ?? v.team;
      if (vTeam === pilot.team) continue;
      consider(v, v.getCenter(), (v.altitudeAGL ?? 0) > 4);
    }

    if (engine.drones) {
      for (const dr of engine.drones.drones) {
        if (!dr.alive || dr === this.helicopter || dr.team === pilot.team) continue;
        consider(dr, dr.position, true);
      }
    }
    return best;
  }

  /**
   * Fires a built-in wingtip Air-to-Air Missile ([SHIFT] shortcut), falling back to pylon AAMs if fitted.
   */
  fireAAM(engine, aim) {
    const heli = this.helicopter;
    const pilot = this.isDrone ? heli.operator : heli.occupants?.[0];
    if (!pilot) return false;
    if (this.aamAmmo <= 0) {
      if ((this.ammo?.aam ?? 0) > 0 && this.cooldown <= 0) {
        return this.fire(engine, aim, 'aam');
      }
      return false;
    }
    if (this.aamCooldown > 0) return false;

    const mount = this.wingtipAamMeshes[this.aamAmmo - 1];
    const quat = heli.mesh.quaternion;
    const origin = mount.getWorldPosition(new THREE.Vector3())
      .add(new THREE.Vector3(0, 0, .51).applyQuaternion(quat));
    const airTarget = this.findAirTarget(engine, pilot, aim);
    const aimPos = airTarget
      ? (typeof airTarget.getCenter === 'function' ? airTarget.getCenter() : airTarget.position)
      : aim;
    const direction = aimPos.clone().sub(origin).normalize();
    if (direction.lengthSq() === 0) direction.set(0, 0, 1).applyQuaternion(quat).normalize();

    engine.projectiles.spawnExplosive({
      origin,
      owner: pilot,
      weaponName: HELI_STORES.aam.name,
      explodeOnImpact: true,
      velocity: direction.multiplyScalar(48),
      acceleration: 125,
      maxSpeed: 178,
      homingTarget: airTarget,
      turnRate: 6.2,
      gravity: 0.2,
      damage: 160,
      vehicleDamage: 290,
      blastRadius: 10.5,
      proximityRadius: 6.8,
      fuse: 7.5,
      color: 0x38bdf8,
      shape: 'missile',
    });

    this.aamAmmo--;
    this.aamCooldown = HELI_STORES.aam.cooldown;
    this._syncWingtipAAMs();

    if (pilot.isPlayer) {
      const label = !airTarget
        ? 'FOX-2 DUMB-FIRED (NO ENEMY AIRCRAFT IN RANGE)'
        : airTarget.type === 'helicopter'
          ? 'FOX-2! AAM LAUNCHED — TRACKING ENEMY HELICOPTER!'
          : 'FOX-2! AAM LAUNCHED — TRACKING ENEMY DRONE!';
      engine.hud.showBanner(label, 2.2);
      engine.sound.playShot('rocket', 0.34);
      engine.cameraRig.addShake(0.09);
    } else {
      engine.sound.playWorldShot('rocket', 0.24, heli.position, 144);
    }
    return true;
  }

  fire(engine, aim, id = this.selected) {
    const heli = this.helicopter;
    const pilot = this.isDrone ? heli.operator : heli.occupants?.[0];
    if (!pilot || !this.ammo[id] || this.cooldown > 0) return false;
    const store = HELI_STORES[id];
    if (store.cockpitOnly && this._isScopedActive()) return false;
    if ((id === 'bombs' || id === 'napalm') && (heli.altitudeAGL ?? 30) < 7) return false;

    let target;
    if (id === 'missiles') {
      if (pilot.isPlayer) {
        if (!this._isScopedActive() || !this.marker.visible) return false;
        target = this.marker.position.clone();
      } else {
        target = aim.clone();
        target.y = engine.terrain.getHeight(target.x, target.z) + 0.2;
      }
      if (!this.isValidMarker(target, engine.terrain)) return false;
    }

    const slot = this.loadout.indexOf(id);
    const pylon = this.pylonOffsets[slot] || this.pylonOffsets[0];
    const quat = heli.mesh.quaternion;
    const origin = new THREE.Vector3(pylon[0], pylon[1] - 0.14, pylon[2] + 0.35).applyQuaternion(quat).add(heli.position);
    const spawn = (options) => engine.projectiles.spawnExplosive({
      origin, owner: pilot, weaponName: store.name, explodeOnImpact: true, ...options,
    });

    if (id === 'harm') {
      const radar = this.findHarmTarget(engine, pilot);
      const aimPos = radar
        ? radar.getTurretEyePos()
        : aim;
      const direction = aimPos.clone().sub(origin).normalize();
      if (direction.lengthSq() === 0) direction.set(0, -0.2, 1).applyQuaternion(quat).normalize();
      spawn({
        velocity: direction.multiplyScalar(54),
        acceleration: 135,
        maxSpeed: 195,
        homingTarget: radar,
        turnRate: 5.4,
        gravity: 0.3,
        damage: 165,
        vehicleDamage: 420,
        antiArmor: true,
        blastRadius: 11.5,
        fuse: 8.0,
        color: 0xfef08a,
        shape: 'missile',
      });
      if (pilot.isPlayer) {
        engine.hud.showBanner(
          radar
            ? `HARM LAUNCHED — HOMING ON ENEMY ${radar.aaKind.toUpperCase()} RADAR!`
            : 'HARM DUMB-FIRED (NO ENEMY AA RADAR DETECTED)',
          2.2
        );
      }
    } else if (id === 'aam') {
      const airTarget = this.findAirTarget(engine, pilot, aim);
      const aimPos = airTarget
        ? (typeof airTarget.getCenter === 'function' ? airTarget.getCenter() : airTarget.position)
        : aim;
      const direction = aimPos.clone().sub(origin).normalize();
      if (direction.lengthSq() === 0) direction.set(0, 0, 1).applyQuaternion(quat).normalize();
      spawn({
        velocity: direction.multiplyScalar(48),
        acceleration: 125,
        maxSpeed: 178,
        homingTarget: airTarget,
        turnRate: 6.2,
        gravity: 0.2,
        damage: 160,
        vehicleDamage: 290,
        blastRadius: 10.5,
        proximityRadius: 6.8,
        fuse: 7.5,
        color: 0x38bdf8,
        shape: 'missile',
      });
      if (pilot.isPlayer) {
        const label = !airTarget
          ? 'FOX-2 DUMB-FIRED (NO ENEMY AIRCRAFT IN RANGE)'
          : airTarget.type === 'helicopter'
            ? 'FOX-2! AAM LAUNCHED — TRACKING ENEMY HELICOPTER!'
            : 'FOX-2! AAM LAUNCHED — TRACKING ENEMY DRONE!';
        engine.hud.showBanner(label, 2.2);
      }
    } else if (id === 'rockets' || id === 'strafe_rockets') {
      const strafing = id === 'strafe_rockets';
      const offsets = strafing ? [-0.26, 0, 0.26] : [-0.24, 0.24];
      for (const offset of offsets) {
        const start = origin.clone().add(new THREE.Vector3(offset, 0, 0).applyQuaternion(quat));
        const direction = aim.clone().sub(start).normalize();
        if (direction.lengthSq() === 0) direction.set(0, 0, 1).applyQuaternion(quat);
        if (strafing) {
          direction.x += (Math.random() - 0.5) * 0.10;
          direction.y += (Math.random() - 0.5) * 0.08;
          direction.z += (Math.random() - 0.5) * 0.10;
          direction.normalize();
        }
        spawn({
          origin: start, velocity: direction.multiplyScalar(strafing ? 47 + Math.random() * 12 : 54),
          acceleration: 1050, maxSpeed: 480, gravity: strafing ? 2 : 0,
          damage: strafing ? 74 : 98,
          vehicleDamage: strafing ? 118 : 165,
          antiArmor: true,
          friendlyFire: true,
          blastRadius: strafing ? 6.8 : 8.4, fuse: 4.2, shape: 'missile',
        });
      }
    } else if (id === 'missiles') {
      spawn({
        velocity: new THREE.Vector3(), markerTarget: target, color: 0x67e8f9,
        damage: 125, blastRadius: 9.5, fuse: 1.15, shape: 'missile',
      });
      this.clearMarker();
    } else {
      const napalm = id === 'napalm';
      const velocity = new THREE.Vector3(heli.velocity.x * 0.7, -5, heli.velocity.z * 0.7);
      spawn({
        velocity, radius: napalm ? 0.32 : 0.4, damage: napalm ? 34 : 112,
        blastRadius: napalm ? 8.5 : 11, fuse: 5, napalm,
      });
    }

    this.ammo[id] -= store.salvo ?? 1;
    if (this.mounts[slot]) this.mounts[slot].visible = this.ammo[id] > 0;
    this.cooldown = store.cooldown;
    if (pilot.isPlayer) {
      engine.sound.playShot('rocket', 0.34);
      engine.cameraRig.addShake(0.09);
    } else {
      engine.sound.playWorldShot('rocket', 0.24, heli.position, 144);
    }
    return true;
  }

  _addMount(id, slot) {
    const mount = new THREE.Group();
    mount.name = `store-${id}`;
    const pylon = this.pylonOffsets[slot] || this.pylonOffsets[0];
    const side = pylon[0] < 0 ? -1 : 1;
    mount.position.set(pylon[0], pylon[1], pylon[2]);
    const rack = new THREE.MeshStandardMaterial({ color: 0x252f39, metalness: 0.55, roughness: 0.48 });
    const accent = new THREE.MeshStandardMaterial({
      color: { bombs: 0x697e48, rockets: 0x7d8b9a, strafe_rockets: 0x72815e, napalm: 0xf27e30,
        missiles: 0xd5e6ec, harm: 0xf1f5f9, aam: 0xe2e8f0 }[id],
      metalness: 0.28, roughness: 0.38,
    });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.25 });
    const add = (geometry, material, x, y, z) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mount.add(mesh);
    };
    const barrel = (front, back, length) =>
      new THREE.CylinderGeometry(front, back, length, 16).rotateX(Math.PI / 2);

    if (!this.isDrone) {
      add(bevelBox(1.42, 0.16, 0.40), rack, -side * 0.40, 0.36, 0);
    } else if (id === 'aam') {
      // Twin AIM-9X Sidewinder-style Air-to-Air Missiles with dark IR seeker nose domes & sharp fins!
      const seekerMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.85 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.3 });
      for (const x of [-0.22, 0.22]) {
        add(barrel(0.085, 0.085, 1.95), accent, x, 0, 0.05);
        add(new THREE.SphereGeometry(0.085, 8, 8), seekerMat, x, 0, 1.04);
        add(barrel(0.09, 0.09, 0.12), stripeMat, x, 0, 0.72);
        add(bevelBox(0.32, 0.025, 0.22), rack, x, 0, 0.62);
        add(bevelBox(0.025, 0.32, 0.22), rack, x, 0, 0.62);
        add(bevelBox(0.42, 0.03, 0.34), rack, x, 0, -0.78);
        add(bevelBox(0.03, 0.42, 0.34), rack, x, 0, -0.78);
      }
    } else {
      add(bevelBox(0.14, 0.32, 0.85), rack, 0, 0.2, 0);
    }

    if (id === 'rockets' || id === 'strafe_rockets') {
      // Seven-tube pod: frangible front rim, open tubes, straps and suspension lugs.
      add(barrel(0.31, 0.31, 1.3), accent, 0, 0, 0.03);
      add(barrel(0.31, 0.2, 0.26), accent, 0, 0, -0.75);
      add(barrel(0.325, 0.325, 0.05), rack, 0, 0, 0.67);
      for (const z of [-0.38, 0.3]) add(barrel(0.318, 0.318, 0.045), bandMat, 0, 0, z);
      for (let i = 0; i < 7; i++) {
        const a = i * Math.PI / 3, r = i < 6 ? 0.19 : 0;
        add(barrel(0.08, 0.08, 0.05), accent, Math.cos(a) * r, Math.sin(a) * r, 0.69);
        add(barrel(0.066, 0.066, 0.056), rack, Math.cos(a) * r, Math.sin(a) * r, 0.69);
      }
    } else if (id === 'napalm') {
      add(barrel(0.3, 0.3, 1.2), accent, 0, 0, 0);
      add(ogive(0.3, 0.55), accent, 0, 0, 0.6);
      add(ogive(0.3, 0.6).rotateY(Math.PI), accent, 0, 0, -0.6);
      for (const r of [0, Math.PI / 2]) add(new THREE.BoxGeometry(0.62, 0.02, 0.26).rotateZ(r + Math.PI / 4), rack, 0, 0, -0.98);
      for (const z of [-0.5, 0.5]) add(barrel(0.312, 0.312, 0.07), rack, 0, 0, z);
    } else if (id === 'harm') {
      // Sleek white AGM-88 HARM anti-radiation missiles with yellow warhead bands & dark cruciform fins!
      for (const x of [-0.2, 0.2]) {
        add(barrel(0.11, 0.11, 2.05), accent, x, 0, 0.1);
        add(ogive(0.11, 0.48), accent, x, 0, 1.12);
        add(barrel(0.115, 0.115, 0.14), bandMat, x, 0, 0.82);
        add(bevelBox(0.42, 0.03, 0.44), rack, x, 0, -0.1);
        add(bevelBox(0.03, 0.42, 0.44), rack, x, 0, -0.1);
        add(bevelBox(0.34, 0.03, 0.26), rack, x, 0, -0.82);
        add(bevelBox(0.03, 0.34, 0.26), rack, x, 0, -0.82);
      }
    } else if (id === 'aam') {
      // Twin AIM-9X Sidewinder-style Air-to-Air Missiles with dark IR seeker nose domes & sharp fins!
      const seekerMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.85 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.3 });
      for (const x of [-0.22, 0.22]) {
        add(barrel(0.085, 0.085, 1.95), accent, x, 0, 0.05);
        add(new THREE.SphereGeometry(0.085, 8, 8), seekerMat, x, 0, 1.04);
        add(barrel(0.09, 0.09, 0.12), stripeMat, x, 0, 0.72);
        add(bevelBox(0.32, 0.025, 0.22), rack, x, 0, 0.62);
        add(bevelBox(0.025, 0.32, 0.22), rack, x, 0, 0.62);
        add(bevelBox(0.42, 0.03, 0.34), rack, x, 0, -0.78);
        add(bevelBox(0.03, 0.42, 0.34), rack, x, 0, -0.78);
      }
    } else {
      const missile = id === 'missiles';
      for (const x of [-0.24, 0.24]) {
        add(barrel(missile ? 0.13 : 0.22, 0.16, missile ? 1.75 : 1.14), accent, x, 0, 0);
        add(ogive(missile ? 0.13 : 0.22, 0.42), missile ? rack : accent, x, 0, missile ? 0.87 : 0.57);
        add(barrel(missile ? 0.135 : 0.224, missile ? 0.135 : 0.224, 0.05), bandMat, x, 0, missile ? 0.7 : 0.5);
        add(bevelBox(0.38, 0.035, 0.34), accent, x, 0, -0.58);
        add(bevelBox(0.035, 0.42, 0.34), accent, x, 0, -0.58);
      }
    }
    batchRigidParts(mount);
    this.helicopter.mesh.add(mount);
    return mount;
  }

  _clearMounts() {
    for (const mount of this.mounts) {
      const materials = new Set();
      mount.traverse((child) => {
        child.geometry?.dispose();
        if (child.material) materials.add(child.material);
      });
      for (const material of materials) material.dispose();
      mount.removeFromParent();
    }
  }

  dispose() {
    this._clearMounts();
    for (const m of this.wingtipAamMeshes) {
      const materials = new Set();
      m.traverse((child) => {
        child.geometry?.dispose();
        if (child.material) materials.add(child.material);
      });
      for (const material of materials) material.dispose();
      m.removeFromParent();
    }
    this.wingtipAamMeshes = [];
    this.marker.removeFromParent();
    this.marker.geometry.dispose();
    this.marker.material.dispose();
  }
}
