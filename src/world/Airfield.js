import { batchRigidParts } from './RigidParts.js';
import * as THREE from '#three';
import { getWornApronTexture } from './Textures.js';
import { fieldSign, worldFinish } from './SurfaceFinish.js';

const PAD_RADIUS = 8;
const PAD2_OFFSET = 17;
const HANGAR_OFFSET = 19;

export class Airfield {
  constructor(team, map, baseZ) {
    this.team = team;
    this.facing = team === 'blue' ? 1 : -1;
    this.x = map.airbaseX ?? -32;
    this.outward = Math.sign(this.x) || -1;
    this.z = -this.facing * baseZ;
    this.y = Math.max(map.getHeight(0, this.z), (map.waterLevel ?? 0) + 3);
    this.walls = [];
    this.spawn = new THREE.Vector3(this.x, this.y + 0.35, this.z);
    this.spawn2 = new THREE.Vector3(this.x + this.outward * PAD2_OFFSET, this.y + 0.35, this.z);
    this.spawns = [this.spawn, this.spawn2];
    // Open UAV Pilot Shack positioned in the back-right of the hangar (open to hangar bay so pilot stays vulnerable!)
    this.shackPos = new THREE.Vector3(this.x + 6.45, this.y + 0.16, this.z + this.facing * -23.6);
  }

  getPadPos(slot = 0) {
    return (this.spawns[slot % this.spawns.length] ?? this.spawn).clone();
  }

  isNearPilotShack(soldier) {
    if (!soldier || !soldier.alive || soldier.vehicle || soldier.parachuting || soldier.activeDrone) return false;
    if (soldier.team !== this.team) return false;
    return soldier.position.distanceTo(this.shackPos) <= 4.6;
  }

  grade(x, z, height) {
    // Wider dual-pad flight line extends outward away from base center
    const outX = (x - this.x) * this.outward;
    const acrossOut = Math.max(-outX - 12, outX - (PAD2_OFFSET + 12));
    const along = (z - this.z) * this.facing;
    const deckDistance = Math.max(acrossOut, -along - 28, along - 10);
    const deck = 1 - THREE.MathUtils.smoothstep(deckDistance, 0, 11);
    const access = Math.abs(along - 2);
    const road = Math.abs(x) >= 6 && Math.abs(x) <= Math.abs(this.x) && x * this.x > 0
      ? (1 - THREE.MathUtils.smoothstep(access, 3, 9)) * THREE.MathUtils.smoothstep(Math.abs(x), 6, 17)
      : 0;
    return THREE.MathUtils.lerp(height, this.y, Math.max(deck, road));
  }

  contains(x, z) {
    const outX = (x - this.x) * this.outward;
    const along = (z - this.z) * this.facing;
    return (outX > -17 && outX < PAD2_OFFSET + 17 && along > -32 && along < 15) ||
      (x * this.x > 0 && Math.abs(x) < Math.abs(this.x) && Math.abs(along - 2) < 7);
  }

  isPaved(x, z) {
    const outX = (x - this.x) * this.outward;
    const along = (z - this.z) * this.facing;
    return (outX >= -11 && outX <= PAD2_OFFSET + 11 && along >= -28 && along <= 9) ||
      (x * this.x > 0 && Math.abs(x) >= 7 && Math.abs(x) <= Math.abs(this.x) && Math.abs(along - 2) <= 2.8);
  }

  isServiceArea(position) {
    const outX = (position.x - this.x) * this.outward;
    const along = (position.z - this.z) * this.facing;
    return outX >= -10 && outX <= PAD2_OFFSET + 10 && along >= -27 && along <= 9;
  }

  isPadOccupied(position, radius = 0, height = 5, slot = 0) {
    const p = this.spawns[slot % this.spawns.length] ?? this.spawn;
    return Math.abs(position.y - p.y) < height &&
      Math.hypot(position.x - p.x, position.z - p.z) < PAD_RADIUS + radius;
  }

  resolveAircraftCollision(helicopter, previousAltitude) {
    const position = helicopter.position;
    const along = (position.z - this.z) * this.facing;
    if (Math.abs(position.x - this.x) > 13 || along < -31 || along > -7) return;
    const rotorHeight = 3.3;
    const rotorRadius = 3.0;
    const underRoof = Math.abs(position.x - this.x) < 9.9 && along < -10.65 && along > -27.35;
    const roofBottom = this.y + 7.32;
    const roofTop = this.y + 7.78;
    if (this.hangarRoof?.alive && underRoof && position.y < roofTop && position.y + rotorHeight > roofBottom) {
      position.y = previousAltitude >= roofTop ? roofTop : roofBottom - rotorHeight;
      helicopter.velocity.y = 0;
    }
    if (position.y >= roofTop) return;
    for (const wall of this.walls) {
      if (!wall.alive) continue;
      const dx = position.x - wall.x;
      const dz = position.z - wall.z;
      const overlapX = wall.halfWidth + rotorRadius - Math.abs(dx);
      const overlapZ = wall.halfDepth + rotorRadius - Math.abs(dz);
      if (overlapX <= 0 || overlapZ <= 0) continue;
      if (overlapX < overlapZ) {
        position.x += (Math.sign(dx) || 1) * overlapX;
        helicopter.velocity.x = 0;
      } else {
        position.z += (Math.sign(dz) || 1) * overlapZ;
        helicopter.velocity.z = 0;
      }
    }
  }

  isInsideHangar(x, y, z) {
    const along = (z - this.z) * this.facing;
    return Boolean(this.hangarRoof?.alive && Math.abs(x - this.x) < 8.8 &&
      along > -26.7 && along < -11 && y >= this.y && y < this.y + 7.3);
  }

  build(terrain) {
    const group = new THREE.Group();
    group.name = `${this.team} airbase`;
    group.position.set(this.x, this.y, this.z);
    terrain.group.add(group);

    const blue = this.team === 'blue';
    const asphalt = worldFinish(0x777b78, 'apron', 7, 0.96);
    const concrete = worldFinish(0xb9afa0, 'apron', 6, 0.94);
    const apron = new THREE.MeshStandardMaterial({ color: 0x979389, map: getWornApronTexture(), roughness: 0.95, emissive: 0x6e6758, emissiveIntensity: .21 });
    const siding = worldFinish(blue ? 0x819899 : 0xa58466, 'corrugated', 4, .87, .16);
    const trim = worldFinish(blue ? 0x455c67 : 0x735648, 'corrugated', 4);
    const insignia = new THREE.MeshBasicMaterial({ color: blue ? 0x79b8df : 0xd97e5c });
    const paint = new THREE.MeshBasicMaterial({ color: 0xe7d5a3 });
    const destructible = new Set();
    const box = (w, h, d, x, y, z, mat, solid = false) => {
      if (solid && h > 7 && Math.max(w, d) > 6) {
        const count = Math.round(Math.max(w, d) / 3);
        const span = Math.max(w, d) / count;
        for (let i = 0; i < count; i++) {
          const offset = (i - (count - 1) / 2) * span;
          if (w > d) box(span, h, d, x + offset, y, z, mat, true);
          else box(w, h, span, x, y, z + offset, mat, true);
        }
        return;
      }
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, this.facing * z);
      mesh.castShadow = solid;
      mesh.receiveShadow = true;
      group.add(mesh);
      if (solid) {
        destructible.add(mesh);
        const obstacle = {
          x: this.x + x, z: this.z + this.facing * z,
          baseY: this.y + y - h / 2, height: h,
          radius: Math.hypot(w, d) / 2, halfWidth: w / 2, halfDepth: d / 2,
          kind: 'wall', surface: 'metal', alive: true, hp: 1700, maxHp: 1700, mesh, slab: y >= 7.5,
        };
        terrain.obstacles.push(obstacle);
        if (obstacle.slab) this.hangarRoof = obstacle;
        else this.walls.push(obstacle);
      }
      return mesh;
    };

    // Wider dual-helipad asphalt apron extending outward for Pad 1 & Pad 2!
    const apronWidth = 22 + PAD2_OFFSET;
    const apronCenterX = (this.outward * PAD2_OFFSET) / 2;
    box(apronWidth, 0.14, 37, apronCenterX, 0.02, -9.5, asphalt);
    box(19, 0.12, 16, 0, 0.09, -HANGAR_OFFSET, apron);
    // Secondary outdoor servicing bay slab behind Pad 2
    box(15.5, 0.10, 15, this.outward * PAD2_OFFSET, 0.08, -HANGAR_OFFSET, apron);
    for (const padX of [0, this.outward * PAD2_OFFSET]) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(7.8, 7.8, 0.10, 32), concrete);
      pad.position.set(padX, 0.12, 0);
      pad.receiveShadow = true;
      group.add(pad);
      const ring = new THREE.Mesh(new THREE.RingGeometry(6.6, 6.85, 40).rotateX(-Math.PI / 2), paint);
      ring.position.set(padX, 0.18, 0);
      group.add(ring);
      box(0.65, 0.04, 4.6, padX - 1.65, 0.18, 0, paint);
      box(0.65, 0.04, 4.6, padX + 1.65, 0.18, 0, paint);
      box(3.4, 0.04, 0.65, padX, 0.18, 0, paint);
    }
    for (const x of [-8, 8]) {
      box(0.26, 0.04, 10, x, 0.16, -6, paint);
      box(0.7, 7.4, 16, x * 1.14, 3.7, -HANGAR_OFFSET, siding, true);
      box(1.1, 7.4, 0.8, x * 1.14, 3.7, -11, trim, true);
    }
    box(18.7, 7.4, 0.65, 0, 3.7, -27, siding, true);
    box(19.8, 0.45, 16.7, 0, 7.55, -HANGAR_OFFSET, siding, true);
    box(19.8, 1.10, 0.4, 0, 7.16, -10.6, trim);
    box(4.8, 0.12, 0.42, 0, 6.78, -10.35, paint);
    box(2.0, 0.44, 0.43, 0, 7.10, -10.33, insignia);
    for (const x of [-8.1, 8.1]) {
      box(0.43, 1.2, 0.21, x, 1.8, -10.68, insignia);
    }
    box(4.8, 0.13, 0.42, 0, 7.42, -10.35, paint);
    const sign = fieldSign(blue ? 'Blue air service' : 'Red air service',
      'Flight line · Bay 01', blue ? '#77baea' : '#e49572', 4.0);
    sign.position.set(0, 6.93, this.facing * -10.11);
    sign.rotation.y = blue ? 0 : Math.PI;
    group.add(sign);
    const board = fieldSign('Ground crew', 'Park inside the painted lines', '#e5bf66', 3.5);
    board.position.set(0, 3.15, this.facing * -26.66);
    board.rotation.y = sign.rotation.y;
    group.add(board);
    const fixtures = new THREE.MeshBasicMaterial({ color: 0xffedd2 });
    for (const x of [-3.15, 3.15]) {
      box(0.14, 0.015, 13.2, x, 0.165, -HANGAR_OFFSET, paint);
      box(0.22, 0.12, 6.2, x, 7.22, -HANGAR_OFFSET, fixtures);
    }

    // Open UAV Pilot Shack tucked into the back-right corner of the hangar:
    // Front & side observation bay stay WIDE OPEN to the hangar so pilots operating drones remain vulnerable!
    this._buildPilotShack(group, terrain, box, blue, trim, insignia, paint);

    this._buildAccess(terrain, asphalt, paint);
    batchRigidParts(group, destructible);
  }

  _buildPilotShack(group, terrain, box, blue, trim, insignia, paint) {
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x3f4750, roughness: 0.78, metalness: 0.25 });
    const deskMat = new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.55, metalness: 0.45 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1d242c, roughness: 0.5, metalness: 0.65 });
    const screenGreen = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
    const screenCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const ledRed = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const dishMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.62 });

    const sx = 6.45;
    const sz = -24.1;

    // Low concrete/steel floor platform (walk right up, zero door blocking entrance!)
    box(4.6, 0.16, 4.9, sx, 0.16, sz, deckMat);
    // Overhead shack canopy roof (open front & open left doorway into hangar!)
    box(4.7, 0.22, 5.1, sx, 3.15, sz, trim);
    // Low knee-wall on left hangar-facing side with open walk-in doorway + open waist-high firing line!
    box(0.22, 1.05, 2.3, sx - 2.25, 0.7, sz - 1.25, trim, true);
    // Corner support posts only — leaves front & side completely open to hangar sightlines & fire!
    box(0.2, 3.05, 0.2, sx - 2.25, 1.65, sz + 2.35, frameMat);
    box(0.2, 3.05, 0.2, sx - 2.25, 1.65, sz - 2.35, frameMat);
    box(0.2, 3.05, 0.2, sx + 2.2, 1.65, sz + 2.35, frameMat);

    // UAV Ground Control Station (GCS) desk against back hangar wall
    box(3.2, 0.92, 0.95, sx, 0.68, sz - 1.85, deskMat, true);
    // Dual tactical FLIR/radar monitors + rugged flight stick & keyboard
    box(1.15, 0.68, 0.09, sx - 0.75, 1.52, sz - 2.08, frameMat);
    box(1.02, 0.56, 0.04, sx - 0.75, 1.52, sz - 2.02, screenGreen);
    box(1.15, 0.68, 0.09, sx + 0.62, 1.52, sz - 2.08, frameMat);
    box(1.02, 0.56, 0.04, sx + 0.62, 1.52, sz - 2.02, screenCyan);
    box(0.12, 0.34, 0.12, sx + 0.22, 1.28, sz - 1.55, frameMat); // flight joystick
    box(0.58, 0.06, 0.26, sx - 0.42, 1.17, sz - 1.55, frameMat); // keyboard
    // Radio telemetry tower rack beside desk
    box(0.75, 2.1, 0.78, sx + 1.75, 1.28, sz - 1.85, frameMat);
    box(0.12, 0.12, 0.06, sx + 1.6, 2.05, sz - 1.44, ledRed);
    box(0.12, 0.12, 0.06, sx + 1.82, 2.05, sz - 1.44, screenGreen);
    // Team accent stripe on shack header
    box(4.5, 0.14, 0.16, sx, 3.02, sz + 2.48, insignia);

    // Overhead UAV Pilot Shack sign facing right down the open hangar bay!
    const shackSign = fieldSign('UAV PILOT SHACK', '[E] Delta-Wing Kamikaze Drone', blue ? '#7dd3fc' : '#fca5a5', 3.4);
    shackSign.position.set(sx, 3.48, this.facing * (sz + 2.58));
    shackSign.rotation.y = blue ? 0 : Math.PI;
    group.add(shackSign);

    // Satellite uplink antenna dish mounted on the hangar roof directly above the pilot shack!
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.45, 8), frameMat);
    mast.position.set(sx, 8.45, this.facing * sz);
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.28, 0.34, 16), dishMat);
    dish.position.set(sx, 9.25, this.facing * sz);
    dish.rotation.x = this.facing * 0.55;
    group.add(mast, dish);
  }

  _buildAccess(terrain, asphalt, paint) {
    const z = this.z + this.facing * 2;
    const from = Math.sign(this.x) * 7;
    const to = this.x - Math.sign(this.x) * 10;
    const buildStrip = (width, bump, material) => {
      const geo = new THREE.PlaneGeometry(Math.abs(to - from), width, 16, 6).rotateX(-Math.PI / 2);
      const vertices = geo.attributes.position;
      for (let i = 0; i < vertices.count; i++) {
        const x = vertices.getX(i) + (from + to) / 2;
        const worldZ = vertices.getZ(i) + z;
        vertices.setXYZ(i, x, terrain.getHeight(x, worldZ) + bump, worldZ);
      }
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      terrain.group.add(mesh);
    };
    buildStrip(5.6, 0.20, asphalt);
    buildStrip(0.18, 0.22, paint);
  }
}
