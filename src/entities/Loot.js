import * as THREE from '#three';
import { disposeModel } from '../world/disposeModel.js';

import { WEAPONS, WEAPON_LIST, buildWeaponMesh } from '../registries/weapons.js';

export function pickupModel({ weaponId }) {
  if (weaponId) return buildWeaponMesh(weaponId);
  const box = new THREE.Mesh(new THREE.BoxGeometry(.85, .45, .56),
    new THREE.MeshStandardMaterial({ color: 0x747746, roughness: .92, metalness: .05, emissiveIntensity: 0 }));
  const lid = new THREE.Mesh(new THREE.BoxGeometry(.89, .07, .6), box.material);
  lid.position.y = .21;
  box.add(lid);
  const latch = new THREE.Mesh(new THREE.BoxGeometry(.11, .13, .04),
    new THREE.MeshStandardMaterial({ color: 0x393c31, roughness: .85 }));
  latch.position.set(0, .13, .295);
  box.add(latch);
  return box;
}

export class LootManager {
  constructor(scene) {
    this.scene = scene;
    this.drops = [];
    this._time = 0;
  }

  _spawn(data, x, z, terrain, life = 60) {
    const mesh = new THREE.Group();
    const itemMesh = pickupModel(data);
    mesh.add(itemMesh);
    const baseY = (terrain.mapDef.carrier || terrain.hasBanks ? terrain.getStandingHeight(x, z, data.feet) : terrain.getHeight(x, z)) + (data.fixed ? .225 : .38);
    mesh.position.set(x, baseY, z);
    this.scene.add(mesh);
    this.drops.push({ ...data, mesh, itemMesh, pos: mesh.position, baseY, life, phase: Math.random() * 6.28 });
  }

  stockFoxholes(terrain) {
    // Roll a family first so several guns sharing a cartridge don't bias the boxes.
    const supply = new Map(WEAPON_LIST.map(w => [w.ammoType, w.magSize]));
    // Shared magazines replenish only ammunition for weapons actually carried.
    const rounds = {};
    for (const w of WEAPON_LIST) rounds[w.ammoType] = Math.max(rounds[w.ammoType] ?? 0, 3*w.magSize);
    for (const site of terrain.structureSites) for (const p of site.stashes ?? []) {
      this._spawn({kind:'ammo', fixed:true, magazine:true, rounds, label:'SIQ RESUPPLY'}, p.x,p.z,terrain,Infinity);
    }
    const families = [...supply.keys()];
    for (const { x, z } of terrain.foxholes) {
      const type = families[Math.floor(Math.random() * families.length)];
      const count = supply.get(type) * (1 + Math.floor(Math.random() * 2));
      const offsets = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-2, 0], [2, 0], [0, -2], [0, 2]];
      const spot = offsets.find(([dx, dz]) => !terrain.isInfantryBlocked(x + dx,
        terrain.getHeight(x + dx, z + dz), z + dz, .7));
      if (!spot) continue;
      this._spawn({ kind: 'ammo', fixed: true, rounds: { [type]: count }, label: '+' + count + ' ' + type.toUpperCase() },
        x + spot[0], z + spot[1], terrain, Infinity);
    }
  }

  spawnEnemyDrop(soldier, terrain) {
    const { x, z } = soldier.position;
    const rounds = { ...soldier.reserveAmmo };
    let angle = 0;
    for (const id of soldier.unlockedWeapons) {
      const w = WEAPONS[id];
      rounds[w.ammoType] = (rounds[w.ammoType] ?? 0) + (soldier.ammo[id] ?? 0);
      if (w.starter) continue;
      this._spawn({ kind: 'weapon', weaponId: id, label: w.name, feet: soldier.position.y }, x + Math.cos(angle), z + Math.sin(angle), terrain);
      angle += 2.4;
    }
    if (Object.values(rounds).some(n => n > 0)) {
      this._spawn({ kind: 'ammo', rounds, label: 'AMMUNITION', feet: soldier.position.y }, x, z, terrain);
    }
  }

  update(dt, engine) {
    this._time += dt;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.life -= dt;
      if (d.life <= 0) {
        this._remove(i);
        continue;
      }

      if (!d.fixed) d.itemMesh.rotation.y += dt * 1.4;
      const { x, z } = d.mesh.position;
      if (engine.terrain.craters.covers(x, z)) d.baseY = engine.terrain.getHeight(x, z) + (d.fixed ? .225 : .38);
      d.mesh.position.y = d.baseY + (d.fixed ? 0 : Math.sin(this._time * 2.6 + d.phase) * .12);
      if (engine.camera) {
        d.mesh.visible = engine.camera.position.distanceToSquared(d.mesh.position) < 95 * 95;
      }

      // Check pickup by living soldiers (player or bots)
      for (const s of engine.soldiers) {
        if (!s.alive || (s.vehicle && s.vehicle.type === 'helicopter')) continue;
        const dist = Math.hypot(s.position.x - d.pos.x, s.position.z - d.pos.z);
        if (dist < 2.4 && Math.abs(s.position.y - d.baseY) < 2.5) {
          const applied = this._applyLoot(d, s);
          if (applied) {
            if (s.isPlayer) engine.reportPickup(s, d.label);
            if (d.magazine) continue;
            this._remove(i);
            break;
          }
        }
      }
    }
  }

  _applyLoot(d, soldier) {
    if (d.weaponId) {
      if (soldier.unlockedWeapons.has(d.weaponId)) return false;
      soldier.unlockedWeapons.add(d.weaponId);
      soldier.ammo[d.weaponId] = 0;
      return true;
    }
    if (d.magazine) {
      let changed = false;
      for (const id of soldier.unlockedWeapons) {
        const type = WEAPONS[id].ammoType;
        if ((soldier.reserveAmmo[type] ?? 0) >= d.rounds[type]) continue;
        soldier.reserveAmmo[type] = d.rounds[type];
        changed = true;
      }
      return changed;
    }
    if (d.rounds) {
      for (const [type, count] of Object.entries(d.rounds)) {
        soldier.reserveAmmo[type] = (soldier.reserveAmmo[type] ?? 0) + count;
      }
      return true;
    }
    return false;
  }

  _remove(index) {
    const d = this.drops[index];
    if (d.mesh) disposeModel(d.mesh);
    this.drops.splice(index, 1);
  }

  clear() {
    for (let i = this.drops.length - 1; i >= 0; i--) this._remove(i);
  }
}
