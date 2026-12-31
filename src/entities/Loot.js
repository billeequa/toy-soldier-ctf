import * as THREE from '#three';
import { disposeModel } from '../world/disposeModel.js';

/**
 * Fortnite-style glowing loot drops spawned when enemies are eliminated:
 * - Shield Potion (+40 Shield)
 * - Medkit (+40 HP)
 * - Ammo & Grenade Pack (+1 Grenade + full mag)
 * - Bounty Core (+60 Points)
 */
export class LootManager {
  constructor(scene) {
    this.scene = scene;
    this.drops = [];
    this._time = 0;
  }

  spawnEnemyDrop(pos, terrain) {
    const table = [
      { kind: 'shield', label: '+40 SHIELD', color: 0x38bdf8 },
      { kind: 'medkit', label: '+40 HEALTH', color: 0x22c55e },
      { kind: 'ammo', label: '+1 GRENADE & AMMO', color: 0xfacc15 },
      { kind: 'points', label: '+60 BONUS PTS', color: 0xf97316 },
    ];

    // Drop 1 guaranteed pickup + 40% chance of a second drop!
    const count = Math.random() < 0.4 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const pick = table[Math.floor(Math.random() * table.length)];
      const angle = Math.random() * Math.PI * 2;
      const dist = i === 0 ? 0.6 : 1.9;
      const x = pos.x + Math.cos(angle) * dist;
      const z = pos.z + Math.sin(angle) * dist;
      const y = terrain.getHeight(x, z) + 0.65;

      const group = new THREE.Group();
      group.position.set(x, y, z);

      // Clean matte pickup mesh (no beacons/markers and no bright specular/emissive sparkle from afar!)
      let itemMesh;
      const mat = new THREE.MeshStandardMaterial({
        color: pick.color,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.84,
        metalness: 0.04,
        envMapIntensity: 0.3,
      });

      if (pick.kind === 'shield') {
        itemMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.52, 10), mat);
      } else if (pick.kind === 'medkit') {
        itemMesh = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.38, 0.44), mat);
      } else if (pick.kind === 'ammo') {
        itemMesh = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.34, 0.36), mat);
      } else {
        itemMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), mat);
      }
      group.add(itemMesh);

      this.scene.add(group);
      this.drops.push({
        kind: pick.kind,
        label: pick.label,
        baseY: y,
        pos: new THREE.Vector3(x, y, z),
        mesh: group,
        itemMesh,
        life: 32,
        phase: Math.random() * Math.PI * 2,
      });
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

      d.itemMesh.rotation.y += dt * 1.4;
      const { x, z } = d.mesh.position;
      if (engine.terrain.craters.covers(x, z)) d.baseY = engine.terrain.getHeight(x, z) + .65;
      d.mesh.position.y = d.baseY + Math.sin(this._time * 2.6 + d.phase) * 0.12;
      if (engine.camera) {
        d.mesh.visible = engine.camera.position.distanceToSquared(d.mesh.position) < 95 * 95;
      }

      // Check pickup by living soldiers (player or bots)
      for (const s of engine.soldiers) {
        if (!s.alive || (s.vehicle && s.vehicle.type === 'helicopter')) continue;
        const dist = Math.hypot(s.position.x - d.pos.x, s.position.z - d.pos.z);
        if (dist < 2.4) {
          const applied = this._applyLoot(d, s);
          if (applied) {
            if (s.isPlayer) {
              engine.sound.playLootPickup();
              engine.hud.showBanner(`LOOT PICKED UP: ${d.label}`, 1.5);
            }
            this._remove(i);
            break;
          }
        }
      }
    }
  }

  _applyLoot(d, soldier) {
    if (d.kind === 'shield') {
      if (soldier.shield >= soldier.maxShield) return false;
      soldier.shield = Math.min(soldier.maxShield, soldier.shield + 40);
      return true;
    }
    if (d.kind === 'medkit') {
      if (soldier.hp >= soldier.maxHp) return false;
      soldier.hp = Math.min(soldier.maxHp, soldier.hp + 40);
      return true;
    }
    if (d.kind === 'ammo') {
      const w = soldier.getActiveWeapon();
      soldier.ammo[w.id] = w.magSize;
      soldier.grenades = Math.min(9, soldier.grenades + 1);
      return true;
    }
    if (d.kind === 'points') {
      soldier.points += 60;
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
