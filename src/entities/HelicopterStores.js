import * as THREE from '#three';

export const MINIGUN_AMMO = 1000;
export const HELI_STORES = {
  bombs: { name: 'Bombs', ammo: 3, cooldown: 2.6, description: 'Drop a heavy blast directly beneath your flight path.' },
  rockets: { name: 'Rockets', ammo: 6, cooldown: 1.5, description: 'Fire pairs at the crosshair. Ammo counts salvos.' },
  napalm: { name: 'Napalm', ammo: 3, cooldown: 3.2, description: 'Drop a canister that leaves a brief damage zone.' },
  missiles: { name: 'Air-to-surface missiles', ammo: 2, cooldown: 3.4, description: 'Use FLIR to lock a fixed ground marker before firing.' },
  harm: { name: 'HARM Anti-Radiation', ammo: 2, cooldown: 3.6, description: 'Supersonic anti-radar missile that automatically locks onto enemy SAM & AA sites.' },
  aam: { name: 'Air-to-air missiles', ammo: 2, cooldown: 3.0, description: 'Heat-seeking AIM-9X missiles (x2) that lock onto enemy helicopters & drones.' },
};

const NPC_LOADOUTS = [
  ['rockets', 'bombs'], ['napalm', 'missiles'], ['bombs', 'missiles'], ['rockets', 'harm'],
];
const MARKER_RANGE = 220;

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
    this.configure(maxSlots >= 4 ? ['harm', 'missiles', 'rockets', 'bombs'] : ['rockets']);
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
  }

  findHarmTarget(engine, pilot) {
    const origin = this.helicopter.position;
    let best = null;
    let bestScore = Infinity;
    for (const v of engine.vehicles) {
      if (!v.alive || v.type !== 'aa_truck') continue;
      const vTeam = v.occupants[1]?.team ?? v.occupants[0]?.team ?? v.team;
      if (vTeam === pilot.team) continue;
      const pos = v.trailerPos ?? v.position;
      const dist = origin.distanceTo(pos);
      if (dist > 440) continue;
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

  findAirTarget(engine, pilot, aim = null) {
    const origin = this.helicopter.position;
    const aimDir = aim ? aim.clone().sub(origin).normalize() : null;
    let best = null;
    let bestScore = Infinity;

    const consider = (unit, pos, airborne) => {
      const dist = origin.distanceTo(pos);
      if (dist < 10 || dist > 440) return;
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

  fire(engine, aim, id = this.selected) {
    const heli = this.helicopter;
    const pilot = this.isDrone ? heli.operator : heli.occupants?.[0];
    if (!pilot || !this.ammo[id] || this.cooldown > 0) return false;
    if ((id === 'bombs' || id === 'napalm') && (heli.altitudeAGL ?? 30) < 7) return false;

    let target;
    if (id === 'missiles') {
      if (pilot.isPlayer) {
        if (!this._isScopedActive() || !this.marker.visible) return false;
        target = this.marker.position.clone();
      } else if (id === 'aam') {
      // Twin AIM-9X Sidewinder-style Air-to-Air Missiles with dark IR seeker nose domes & sharp fins!
      const seekerMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.85 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.3 });
      for (const x of [-0.22, 0.22]) {
        add(barrel(0.085, 0.085, 1.95), accent, x, 0, 0.05);
        add(new THREE.SphereGeometry(0.085, 8, 8), seekerMat, x, 0, 1.04);
        add(barrel(0.09, 0.09, 0.12), stripeMat, x, 0, 0.72);
        add(new THREE.BoxGeometry(0.32, 0.025, 0.22), rack, x, 0, 0.62);
        add(new THREE.BoxGeometry(0.025, 0.32, 0.22), rack, x, 0, 0.62);
        add(new THREE.BoxGeometry(0.42, 0.03, 0.34), rack, x, 0, -0.78);
        add(new THREE.BoxGeometry(0.03, 0.42, 0.34), rack, x, 0, -0.78);
      }
    } else {
        target = aim.clone();
        target.y = engine.terrain.getHeight(target.x, target.z) + 0.2;
      }
      if (!this.isValidMarker(target, engine.terrain)) return false;
    }

    const slot = this.loadout.indexOf(id);
    const pylon = this.pylonOffsets[slot] || this.pylonOffsets[0];
    const store = HELI_STORES[id];
    const quat = heli.mesh.quaternion;
    const origin = new THREE.Vector3(pylon[0], pylon[1] - 0.14, pylon[2] + 0.35).applyQuaternion(quat).add(heli.position);
    const spawn = (options) => engine.projectiles.spawnExplosive({
      origin, owner: pilot, weaponName: store.name, explodeOnImpact: true, ...options,
    });

    if (id === 'harm') {
      const radar = this.findHarmTarget(engine, pilot);
      const aimPos = radar
        ? (radar.trailerPos ? radar.trailerPos.clone().add(new THREE.Vector3(0, 1.8, 0)) : radar.getCenter())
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
    } else if (id === 'rockets') {
      for (const offset of [-0.24, 0.24]) {
        const start = origin.clone().add(new THREE.Vector3(offset, 0, 0).applyQuaternion(quat));
        const direction = aim.clone().sub(start).normalize();
        if (direction.lengthSq() === 0) direction.set(0, 0, 1).applyQuaternion(quat);
        spawn({
          origin: start, velocity: direction.multiplyScalar(54), acceleration: 135,
          maxSpeed: 175, gravity: 0, damage: 53, blastRadius: 6.8, fuse: 4.2, shape: 'missile',
        });
      }
    } else if (id === 'missiles') {
      spawn({
        velocity: new THREE.Vector3(), markerTarget: target, color: 0x67e8f9,
        damage: 125, blastRadius: 9.5, fuse: 1.15, shape: 'missile',
      });
      this.clearMarker();
    } else if (id === 'aam') {
      // Twin AIM-9X Sidewinder-style Air-to-Air Missiles with dark IR seeker nose domes & sharp fins!
      const seekerMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.85 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.3 });
      for (const x of [-0.22, 0.22]) {
        add(barrel(0.085, 0.085, 1.95), accent, x, 0, 0.05);
        add(new THREE.SphereGeometry(0.085, 8, 8), seekerMat, x, 0, 1.04);
        add(barrel(0.09, 0.09, 0.12), stripeMat, x, 0, 0.72);
        add(new THREE.BoxGeometry(0.32, 0.025, 0.22), rack, x, 0, 0.62);
        add(new THREE.BoxGeometry(0.025, 0.32, 0.22), rack, x, 0, 0.62);
        add(new THREE.BoxGeometry(0.42, 0.03, 0.34), rack, x, 0, -0.78);
        add(new THREE.BoxGeometry(0.03, 0.42, 0.34), rack, x, 0, -0.78);
      }
    } else {
      const napalm = id === 'napalm';
      const velocity = new THREE.Vector3(heli.velocity.x * 0.7, -5, heli.velocity.z * 0.7);
      spawn({
        velocity, radius: napalm ? 0.32 : 0.4, damage: napalm ? 34 : 112,
        blastRadius: napalm ? 8.5 : 11, fuse: 5, napalm,
      });
    }

    this.ammo[id]--;
    if (this.mounts[slot]) this.mounts[slot].visible = this.ammo[id] > 0;
    this.cooldown = store.cooldown;
    if (pilot.isPlayer) {
      engine.sound.playShot('rocket', 0.34);
      engine.cameraRig.addShake(0.09);
    } else if (id === 'aam') {
      // Twin AIM-9X Sidewinder-style Air-to-Air Missiles with dark IR seeker nose domes & sharp fins!
      const seekerMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.85 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.3 });
      for (const x of [-0.22, 0.22]) {
        add(barrel(0.085, 0.085, 1.95), accent, x, 0, 0.05);
        add(new THREE.SphereGeometry(0.085, 8, 8), seekerMat, x, 0, 1.04);
        add(barrel(0.09, 0.09, 0.12), stripeMat, x, 0, 0.72);
        add(new THREE.BoxGeometry(0.32, 0.025, 0.22), rack, x, 0, 0.62);
        add(new THREE.BoxGeometry(0.025, 0.32, 0.22), rack, x, 0, 0.62);
        add(new THREE.BoxGeometry(0.42, 0.03, 0.34), rack, x, 0, -0.78);
        add(new THREE.BoxGeometry(0.03, 0.42, 0.34), rack, x, 0, -0.78);
      }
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
      color: { bombs: 0x697e48, rockets: 0x7d8b9a, napalm: 0xf27e30, missiles: 0xd5e6ec, harm: 0xf1f5f9, aam: 0xe2e8f0 }[id],
      metalness: 0.28, roughness: 0.38,
    });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.25 });
    const add = (geometry, material, x, y, z) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mount.add(mesh);
    };
    const barrel = (front, back, length) =>
      new THREE.CylinderGeometry(front, back, length, 10).rotateX(Math.PI / 2);

    if (!this.isDrone) {
      add(new THREE.BoxGeometry(1.42, 0.16, 0.40), rack, -side * 0.40, 0.36, 0);
    } else if (id === 'aam') {
      // Twin AIM-9X Sidewinder-style Air-to-Air Missiles with dark IR seeker nose domes & sharp fins!
      const seekerMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.85 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.3 });
      for (const x of [-0.22, 0.22]) {
        add(barrel(0.085, 0.085, 1.95), accent, x, 0, 0.05);
        add(new THREE.SphereGeometry(0.085, 8, 8), seekerMat, x, 0, 1.04);
        add(barrel(0.09, 0.09, 0.12), stripeMat, x, 0, 0.72);
        add(new THREE.BoxGeometry(0.32, 0.025, 0.22), rack, x, 0, 0.62);
        add(new THREE.BoxGeometry(0.025, 0.32, 0.22), rack, x, 0, 0.62);
        add(new THREE.BoxGeometry(0.42, 0.03, 0.34), rack, x, 0, -0.78);
        add(new THREE.BoxGeometry(0.03, 0.42, 0.34), rack, x, 0, -0.78);
      }
    } else {
      add(new THREE.BoxGeometry(0.14, 0.32, 0.85), rack, 0, 0.2, 0);
    }

    if (id === 'rockets') {
      add(barrel(0.34, 0.28, 1.55), accent, 0, 0, 0);
      for (const [x, y] of [[0, 0.12], [-0.14, -0.10], [0.14, -0.10]]) {
        add(barrel(0.075, 0.075, 0.04), rack, x, y, 0.78);
      }
    } else if (id === 'napalm') {
      add(barrel(0.32, 0.32, 1.56), accent, 0, 0, 0);
      for (const z of [-0.59, 0.59]) add(barrel(0.335, 0.335, 0.16), rack, 0, 0, z);
    } else if (id === 'harm') {
      // Sleek white AGM-88 HARM anti-radiation missiles with yellow warhead bands & dark cruciform fins!
      for (const x of [-0.2, 0.2]) {
        add(barrel(0.11, 0.11, 2.05), accent, x, 0, 0.1);
        add(barrel(0, 0.11, 0.48), accent, x, 0, 1.35);
        add(barrel(0.115, 0.115, 0.14), bandMat, x, 0, 0.82);
        add(new THREE.BoxGeometry(0.42, 0.03, 0.44), rack, x, 0, -0.1);
        add(new THREE.BoxGeometry(0.03, 0.42, 0.44), rack, x, 0, -0.1);
        add(new THREE.BoxGeometry(0.34, 0.03, 0.26), rack, x, 0, -0.82);
        add(new THREE.BoxGeometry(0.03, 0.34, 0.26), rack, x, 0, -0.82);
      }
    } else if (id === 'aam') {
      // Twin AIM-9X Sidewinder-style Air-to-Air Missiles with dark IR seeker nose domes & sharp fins!
      const seekerMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.85 });
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.3 });
      for (const x of [-0.22, 0.22]) {
        add(barrel(0.085, 0.085, 1.95), accent, x, 0, 0.05);
        add(new THREE.SphereGeometry(0.085, 8, 8), seekerMat, x, 0, 1.04);
        add(barrel(0.09, 0.09, 0.12), stripeMat, x, 0, 0.72);
        add(new THREE.BoxGeometry(0.32, 0.025, 0.22), rack, x, 0, 0.62);
        add(new THREE.BoxGeometry(0.025, 0.32, 0.22), rack, x, 0, 0.62);
        add(new THREE.BoxGeometry(0.42, 0.03, 0.34), rack, x, 0, -0.78);
        add(new THREE.BoxGeometry(0.03, 0.42, 0.34), rack, x, 0, -0.78);
      }
    } else {
      const missile = id === 'missiles';
      for (const x of [-0.24, 0.24]) {
        add(barrel(missile ? 0.13 : 0.22, 0.16, missile ? 1.75 : 1.14), accent, x, 0, 0);
        add(barrel(0, missile ? 0.13 : 0.22, 0.42), accent, x, 0, missile ? 1.07 : 0.78);
        add(new THREE.BoxGeometry(0.38, 0.035, 0.34), accent, x, 0, -0.58);
        add(new THREE.BoxGeometry(0.035, 0.42, 0.34), accent, x, 0, -0.58);
      }
    }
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
    this.marker.removeFromParent();
    this.marker.geometry.dispose();
    this.marker.material.dispose();
  }
}
