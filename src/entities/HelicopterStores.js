import * as THREE from 'three';

export const MINIGUN_AMMO = 1000;
export const HELI_STORES = {
  bombs: { name: 'Bombs', ammo: 3, cooldown: 2.6, description: 'Drop a heavy blast directly beneath your flight path.' },
  rockets: { name: 'Rockets', ammo: 6, cooldown: 1.5, description: 'Fire pairs at the crosshair. Ammo counts salvos.' },
  napalm: { name: 'Napalm', ammo: 3, cooldown: 3.2, description: 'Drop a canister that leaves a brief damage zone.' },
  missiles: { name: 'Air-to-surface missiles', ammo: 2, cooldown: 3.4, description: 'Use FLIR to lock a fixed ground marker before firing.' },
};

const NPC_LOADOUTS = [
  ['rockets', 'bombs'], ['napalm', 'missiles'], ['bombs', 'missiles'], ['rockets', 'napalm'],
];
const MARKER_RANGE = 190;

export class HelicopterStores {
  constructor(helicopter, scene) {
    this.helicopter = helicopter;
    this.loadout = [];
    this.mounts = [];
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(1.2, 1.5, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x66fdf1, side: THREE.DoubleSide, depthWrite: false })
    );
    this.marker.visible = false;
    scene.add(this.marker);
    this.configure(['rockets']);
  }

  configure(ids) {
    const unique = [...new Set(ids)];
    if (unique.length > 2 || unique.some((id) => !Object.hasOwn(HELI_STORES, id))) return false;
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
    return this.helicopter.position.distanceToSquared(point) <= MARKER_RANGE ** 2 &&
      point.y >= (terrain.getWaterLevel() ?? -Infinity);
  }

  updateMarker(point, terrain, toggle) {
    if (this.selected !== 'missiles' || !this.helicopter.isScopedGunnerActive() || !this.ammo.missiles) {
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

  fire(engine, aim, id = this.selected) {
    const heli = this.helicopter;
    const pilot = heli.occupants[0];
    if (!pilot || !this.ammo[id] || this.cooldown > 0) return false;
    if ((id === 'bombs' || id === 'napalm') && heli.altitudeAGL < 7) return false;
    let target;
    if (id === 'missiles') {
      if (pilot.isPlayer) {
        if (!heli.isScopedGunnerActive() || !this.marker.visible) return false;
        target = this.marker.position.clone();
      } else {
        target = aim.clone();
        target.y = engine.terrain.getHeight(target.x, target.z) + 0.2;
      }
      if (!this.isValidMarker(target, engine.terrain)) return false;
    }

    const slot = this.loadout.indexOf(id);
    const arm = slot === 0 ? -1.9 : 1.9;
    const store = HELI_STORES[id];
    const origin = new THREE.Vector3(arm, 0.72, 0.8).applyQuaternion(heli.mesh.quaternion).add(heli.position);
    const spawn = (options) => engine.projectiles.spawnExplosive({
      origin, owner: pilot, weaponName: store.name, explodeOnImpact: true, ...options,
    });

    if (id === 'rockets') {
      for (const offset of [-0.24, 0.24]) {
        const start = origin.clone().add(new THREE.Vector3(offset, 0, 0).applyQuaternion(heli.mesh.quaternion));
        const direction = aim.clone().sub(start).normalize();
        if (direction.lengthSq() === 0) direction.set(0, 0, 1).applyQuaternion(heli.mesh.quaternion);
        spawn({
          origin: start, velocity: direction.multiplyScalar(25), acceleration: 92,
          maxSpeed: 145, gravity: 1.0, damage: 53, blastRadius: 6.8, fuse: 3.8, shape: 'missile',
        });
      }
    } else if (id === 'missiles') {
      spawn({
        velocity: new THREE.Vector3(), markerTarget: target, color: 0x67e8f9,
        damage: 125, blastRadius: 9.5, fuse: 1.1, shape: 'missile',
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

    this.ammo[id]--;
    this.mounts[slot].visible = this.ammo[id] > 0;
    this.cooldown = store.cooldown;
    if (pilot.isPlayer) {
      engine.sound.playShot('rocket', 0.32);
      engine.cameraRig.addShake(0.11);
    } else if (engine.player && heli.position.distanceTo(engine.player.position) < 120) {
      engine.sound.playShot('rocket', 0.14);
    }
    return true;
  }

  _addMount(id, slot) {
    const mount = new THREE.Group();
    mount.name = `store-${id}`;
    const side = slot === 0 ? -1 : 1;
    mount.position.set(side * 1.84, 0.86, 0.55);
    const rack = new THREE.MeshStandardMaterial({ color: 0x252f39, metalness: 0.5, roughness: 0.6 });
    const accent = new THREE.MeshStandardMaterial({
      color: { bombs: 0x697e48, rockets: 0x7d8b9a, napalm: 0xf27e30, missiles: 0xd5e6ec }[id],
      metalness: 0.23, roughness: 0.53,
    });
    const add = (geometry, material, x, y, z) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mount.add(mesh);
    };
    const barrel = (front, back, length) =>
      new THREE.CylinderGeometry(front, back, length, 10).rotateX(Math.PI / 2);
    add(new THREE.BoxGeometry(1.42, 0.16, 0.40), rack, -side * 0.40, 0.36, 0);
    if (id === 'rockets') {
      add(barrel(0.34, 0.28, 1.55), accent, 0, 0, 0);
      for (const [x, y] of [[0, 0.12], [-0.14, -0.10], [0.14, -0.10]]) {
        add(barrel(0.075, 0.075, 0.04), rack, x, y, 0.78);
      }
    } else if (id === 'napalm') {
      add(barrel(0.32, 0.32, 1.56), accent, 0, 0, 0);
      for (const z of [-0.59, 0.59]) add(barrel(0.335, 0.335, 0.16), rack, 0, 0, z);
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
