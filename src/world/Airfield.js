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
    // Fixed-wing delta drone launch rail & ground-crew prep bay right in front of the Pilot Shack
    this.droneBayPos = new THREE.Vector3(this.x + 5.6, this.y + 0.16, this.z + this.facing * -15.2);
    this._dronePrep = null;
  }

  getPadPos(slot = 0) {
    return (this.spawns[slot % this.spawns.length] ?? this.spawn).clone();
  }

  isNearPilotShack(soldier) {
    if (!soldier || !soldier.alive || soldier.vehicle || soldier.parachuting || soldier.activeDrone) return false;
    if (soldier.team !== this.team) return false;
    return soldier.position.distanceTo(this.shackPos) <= 4.6 || soldier.position.distanceTo(this.droneBayPos) <= 4.6;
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
    // Extra spare fixed-wing & FPV drones sitting on the floor at the back-left of the hangar!
    this._buildBackHangarDrones(group, blue, trim, insignia);

    this._buildAccess(terrain, asphalt, paint);
    batchRigidParts(group, destructible);
    this._batchPanels(group, terrain, destructible);
    this._buildDronePrepBay(group, blue, trim, insignia, paint);
  }

  _buildBackHangarDrones(group, blue, trim, insignia) {
    const hullMat = new THREE.MeshStandardMaterial({ color: blue ? 0x4b5d6c : 0x62443a, roughness: 0.50, metalness: 0.32 });
    const accentMat = new THREE.MeshStandardMaterial({ color: blue ? 0x2563eb : 0xdc2626, roughness: 0.42, metalness: 0.25 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.56, metalness: 0.45 });
    const matRubber = new THREE.MeshStandardMaterial({ color: 0x262b30, roughness: 0.90 });
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x565c42, roughness: 0.82 });

    const placeFloorDelta = (lx, lz, yawOffset) => {
      const holder = new THREE.Group();
      holder.position.set(lx, 0.16, this.facing * lz);
      holder.rotation.y = (this.facing > 0 ? 0 : Math.PI) + yawOffset;

      for (const sx of [-0.55, 0.55]) {
        const skid = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.14, 1.85), darkMat);
        skid.position.set(sx, 0.08, -0.1);
        holder.add(skid);
      }
      for (const sz of [-0.75, 0.55]) {
        const cross = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.08, 0.10), trim);
        cross.position.set(0, 0.16, sz);
        holder.add(cross);
      }

      const drone = new THREE.Group();
      drone.position.set(0, 0.34, 0);
      drone.rotation.x = -0.05;
      const wingShape = new THREE.Shape();
      wingShape.moveTo(0, 1.55);
      wingShape.lineTo(1.75, -1.15);
      wingShape.lineTo(1.32, -1.35);
      wingShape.lineTo(-1.32, -1.35);
      wingShape.lineTo(-1.75, -1.15);
      wingShape.closePath();
      const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.12, bevelEnabled: false });
      wingGeo.rotateX(Math.PI / 2);
      const wing = new THREE.Mesh(wingGeo, hullMat);
      wing.position.set(0, 0.06, 0);
      wing.castShadow = true;
      const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.23, 2.65, 8).rotateX(Math.PI / 2), hullMat);
      spine.position.set(0, 0.08, 0.08);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.60, 8).rotateX(Math.PI / 2), darkMat);
      nose.position.set(0, 0.08, 1.70);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.15, 0.22), accentMat);
      stripe.position.set(0, 0.04, -0.58);
      const prop = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.03), darkMat);
      prop.position.set(0, 0.08, -1.58);
      prop.rotation.z = 0.45;
      drone.add(wing, spine, nose, stripe, prop);
      for (const sx of [-1.62, 1.62]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.58, 0.62), hullMat);
        fin.position.set(sx, 0.12, -1.02);
        drone.add(fin);
      }
      holder.add(drone);
      group.add(holder);
    };

    const placeFloorRotorDrone = (lx, lz, yawOffset, hex = false) => {
      const d = new THREE.Group();
      d.position.set(lx, 0.24, this.facing * lz);
      d.rotation.y = yawOffset;
      const count = hex ? 6 : 4;
      const span = hex ? 0.56 : 0.42;
      const body = new THREE.Mesh(new THREE.BoxGeometry(hex ? 0.34 : 0.24, 0.10, hex ? 0.46 : 0.36), darkMat);
      body.position.y = 0.08;
      body.castShadow = true;
      const battery = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.24), accentMat);
      battery.position.set(0, 0.16, -0.02);
      d.add(body, battery);
      for (let i = 0; i < count; i++) {
        const a = (i + 0.5) * 2 * Math.PI / count;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(span, 0.03, 0.05), darkMat);
        arm.position.set(Math.cos(a) * span * 0.5, 0.07, Math.sin(a) * span * 0.5);
        arm.rotation.y = -a;
        const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.06, 8), trim);
        motor.position.set(Math.cos(a) * span, 0.10, Math.sin(a) * span);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.015, 0.03), darkMat);
        blade.position.set(Math.cos(a) * span, 0.14, Math.sin(a) * span);
        blade.rotation.y = a + 0.4;
        d.add(arm, motor, blade);
      }
      group.add(d);
    };

    // 2 spare fixed-wing kamikaze drones parked along the back-left floor of the hangar
    placeFloorDelta(-6.2, -24.5, 0.22);
    placeFloorDelta(-2.1, -24.8, -0.14);

    // Rubber staging mat + 3 spare FPV rotor drones (2 quads + 1 heavy hex) & battery cases on the floor
    const matMesh = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.03, 2.1), matRubber);
    matMesh.position.set(-6.5, 0.175, this.facing * -21.2);
    group.add(matMesh);
    placeFloorRotorDrone(-7.4, -21.6, 0.35, false);
    placeFloorRotorDrone(-6.2, -21.4, -0.5, true);
    placeFloorRotorDrone(-5.3, -20.8, 0.9, false);

    // Spare drone battery/munitions storage crates beside the back hangar wall
    for (const [cx, cz, ry] of [[-7.9, -22.5, 0.1], [-4.1, -26.0, -0.08], [-0.4, -26.0, 0.15]]) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.48, 0.62), crateMat);
      crate.position.set(cx, 0.40, this.facing * cz);
      crate.rotation.y = ry;
      crate.castShadow = true;
      group.add(crate);
    }

    this.spareDroneCount = 5;
  }

  // Wall panels break one at a time but share a unit box and a few materials.
  _batchPanels(group, terrain, panels) {
    const batches = new Map();
    for (const obstacle of terrain.obstacles) {
      if (!panels.has(obstacle.mesh)) continue;
      const { material } = obstacle.mesh;
      if (!batches.has(material)) batches.set(material, []);
      batches.get(material).push(obstacle);
    }
    const unit = new THREE.BoxGeometry(1, 1, 1), matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
    for (const [material, obstacles] of batches) {
      const mesh = new THREE.InstancedMesh(unit, material, obstacles.length);
      mesh.castShadow = mesh.receiveShadow = true;
      obstacles.forEach((obstacle, index) => {
        const { position, quaternion, geometry: { parameters: p } } = obstacle.mesh;
        mesh.setMatrixAt(index, matrix.compose(position, quaternion, scale.set(p.width, p.height, p.depth)));
        obstacle.structureInstance = { mesh, index };
        group.remove(obstacle.mesh);
        obstacle.mesh.geometry.dispose();
      });
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }

  _buildCrewTech(blue, hasWrench = true) {
    const root = new THREE.Group();
    const coverallMat = new THREE.MeshStandardMaterial({ color: blue ? 0x2e4c66 : 0x6b3a30, roughness: 0.78 });
    const vestMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.55 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd6a684, roughness: 0.72 });
    const gearMat = new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.52, metalness: 0.45 });
    const toolMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.85 });

    const makeLimb = (w, h, d, mat) => {
      const pivot = new THREE.Group();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.y = -h * 0.5;
      mesh.castShadow = true;
      pivot.add(mesh);
      return pivot;
    };

    const leftLeg = makeLimb(0.18, 0.78, 0.19, coverallMat);
    leftLeg.position.set(-0.12, 0.82, 0);
    const leftBoot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.14, 0.27), gearMat);
    leftBoot.position.set(0, -0.76, 0.04);
    leftLeg.add(leftBoot);

    const rightLeg = makeLimb(0.18, 0.78, 0.19, coverallMat);
    rightLeg.position.set(0.12, 0.82, 0);
    const rightBoot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.14, 0.27), gearMat);
    rightBoot.position.set(0, -0.76, 0.04);
    rightLeg.add(rightBoot);

    const torso = new THREE.Group();
    torso.position.set(0, 0.84, 0);
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.28), coverallMat);
    chest.position.y = 0.29;
    chest.castShadow = true;
    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.44, 0.31), vestMat);
    vest.position.y = 0.31;
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.64, 0);
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.155, 1), skinMat);
    head.position.y = 0.13;
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), gearMat);
    helmet.position.y = 0.17;
    const earL = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 8).rotateZ(Math.PI / 2), vestMat);
    earL.position.set(-0.18, 0.13, 0);
    const earR = earL.clone();
    earR.position.x = 0.18;
    headGroup.add(head, helmet, earL, earR);

    const leftArm = makeLimb(0.14, 0.56, 0.14, coverallMat);
    leftArm.position.set(-0.30, 0.52, 0);
    const rightArm = makeLimb(0.14, 0.56, 0.14, coverallMat);
    rightArm.position.set(0.30, 0.52, 0);

    if (hasWrench) {
      const wrench = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.34), toolMat);
      wrench.position.set(0, -0.52, 0.14);
      rightArm.add(wrench);
    } else {
      const tablet = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.28), gearMat);
      tablet.position.set(0, -0.50, 0.14);
      const screen = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.22), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
      screen.position.copy(tablet.position);
      leftArm.add(tablet, screen);
      const spanner = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.28), toolMat);
      spanner.position.set(0, -0.52, 0.12);
      rightArm.add(spanner);
    }

    torso.add(chest, vest, headGroup, leftArm, rightArm);
    root.add(leftLeg, rightLeg, torso);
    return { root, leftLeg, rightLeg, torso, headGroup, leftArm, rightArm };
  }

  _buildDronePrepBay(group, blue, trim, insignia, paint) {
    const bay = new THREE.Group();
    bay.position.set(5.6, 0.16, this.facing * -15.2);
    bay.rotation.y = this.facing > 0 ? 0 : Math.PI;
    group.add(bay);

    const railMat = new THREE.MeshStandardMaterial({ color: 0x2a323b, roughness: 0.45, metalness: 0.68 });
    const hazardMat = new THREE.MeshBasicMaterial({ color: 0xeab308 });
    const hullMat = new THREE.MeshStandardMaterial({ color: blue ? 0x4b5d6c : 0x62443a, roughness: 0.42, metalness: 0.42 });
    const accentMat = new THREE.MeshStandardMaterial({ color: blue ? 0x2563eb : 0xdc2626, roughness: 0.36, metalness: 0.35 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1b222a, roughness: 0.48, metalness: 0.62 });

    // Caution perimeter border on the concrete bay floor around the launch catapult
    const borderL = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.02, 4.4), hazardMat);
    borderL.position.set(-2.35, 0.015, -0.2);
    const borderR = borderL.clone();
    borderR.position.x = 2.35;
    const borderB = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.02, 0.10), hazardMat);
    borderB.position.set(0, 0.015, -2.35);
    bay.add(borderL, borderR, borderB);

    // Inclined pneumatic launch catapult rail + support legs
    const railGroup = new THREE.Group();
    railGroup.position.set(0, 0.92, 0);
    railGroup.rotation.x = -0.22; // Nose pitched cleanly upward toward hangar exit!
    for (const sx of [-0.26, 0.26]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 3.4), railMat);
      beam.position.set(sx, 0, 0);
      beam.castShadow = true;
      railGroup.add(beam);
    }
    for (const sz of [-1.2, 0, 1.2]) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.12), railMat);
      rung.position.set(0, -0.02, sz);
      railGroup.add(rung);
    }
    bay.add(railGroup);

    for (const [lx, lh, lz] of [[-0.36, 0.66, -1.15], [0.36, 0.66, -1.15], [-0.36, 1.18, 1.15], [0.36, 1.18, 1.15]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, lh, 0.09), railMat);
      leg.position.set(lx, lh * 0.5, lz);
      leg.castShadow = true;
      bay.add(leg);
    }

    // Ground starter battery cart + status beacon lamp beside the launch rail
    const cart = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.56, 0.85), trim);
    cart.position.set(-1.35, 0.34, -1.55);
    cart.castShadow = true;
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), beaconMat);
    beacon.position.set(-1.35, 0.72, -1.55);
    bay.add(cart, beacon);

    // Staged Fixed-Wing Delta-Wing Kamikaze Drone resting on the launch catapult
    const drone = new THREE.Group();
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 1.55);
    wingShape.lineTo(1.75, -1.15);
    wingShape.lineTo(1.32, -1.35);
    wingShape.lineTo(-1.32, -1.35);
    wingShape.lineTo(-1.75, -1.15);
    wingShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.12, bevelEnabled: false });
    wingGeo.rotateX(Math.PI / 2);
    const wingMesh = new THREE.Mesh(wingGeo, hullMat);
    wingMesh.position.set(0, 0.06, 0);
    wingMesh.castShadow = true;
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.23, 2.65, 8).rotateX(Math.PI / 2), hullMat);
    spine.position.set(0, 0.08, 0.08);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.60, 8).rotateX(Math.PI / 2), darkMat);
    nose.position.set(0, 0.08, 1.70);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.15, 0.22), accentMat);
    stripe.position.set(0, 0.04, -0.58);
    drone.add(wingMesh, spine, nose, stripe);
    for (const sx of [-1.62, 1.62]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.58, 0.62), hullMat);
      fin.position.set(sx, 0.12, -1.02);
      drone.add(fin);
    }
    const prop = new THREE.Group();
    prop.position.set(0, 0.08, -1.58);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.03), darkMat);
    prop.add(blade);
    drone.add(prop);
    drone.position.set(0, 0.24, 0.05);
    railGroup.add(drone);

    // 2 Ground Crew Technician NPCs who actively work on the fixed-wing drone during cooldown & step away when ready!
    const crewDefs = [
      {
        tech: this._buildCrewTech(blue, true),
        workPos: new THREE.Vector3(-1.68, 0, 0.42),
        workYaw: 1.28,
        clearPos: new THREE.Vector3(-3.15, 0, -2.15),
        clearYaw: 0.58,
        phase: 0,
      },
      {
        tech: this._buildCrewTech(blue, false),
        workPos: new THREE.Vector3(1.58, 0, -0.88),
        workYaw: -1.22,
        clearPos: new THREE.Vector3(2.45, 0, -2.85),
        clearYaw: -0.45,
        phase: 1.8,
      },
    ];
    for (const c of crewDefs) {
      c.tech.root.position.copy(c.clearPos);
      c.tech.root.rotation.y = c.clearYaw;
      bay.add(c.tech.root);
    }

    batchRigidParts(railGroup);
    batchRigidParts(bay, new Set([prop, beacon]));
    this._dronePrep = {
      bay,
      drone,
      prop,
      beaconMat,
      crew: crewDefs,
      crewClear: 1, // Starts stepped away because drone is READY at match start
      time: 0,
    };
    this.updateDronePrep(0, 0, 45);
  }

  updateDronePrep(dt, cooldown = 0, totalCooldown = 45) {
    const prep = this._dronePrep;
    if (!prep) return;
    prep.time += dt;

    // Step away as the drone finishes arming (<= 2.5s left) and stay stepped back while READY!
    const ready = cooldown <= 0.05;
    const steppingClear = cooldown <= 2.5;
    const targetClear = steppingClear ? 1 : 0;
    const prevClear = prep.crewClear;
    if (dt > 0) {
      const step = Math.min(Math.abs(targetClear - prep.crewClear), dt * 0.85);
      prep.crewClear += Math.sign(targetClear - prep.crewClear) * step;
    } else {
      prep.crewClear = targetClear;
    }
    const isMoving = Math.abs(targetClear - prevClear) > 0.015;

    // Staged drone disappears briefly right after launch, then gets wheeled onto the rail & armed
    const justLaunched = cooldown > totalCooldown - 2.6;
    prep.drone.visible = !justLaunched;
    if (!justLaunched) {
      const loadSlide = cooldown > totalCooldown - 5.2
        ? THREE.MathUtils.clamp((totalCooldown - 2.6 - cooldown) / 2.6, 0, 1)
        : 1;
      prep.drone.position.set(0, 0.24, -1.15 * (1 - loadSlide) + 0.05);
      if (ready) {
        prep.prop.rotation.z += dt * 7.5; // Ready idle tick
      } else if (cooldown < 5.0) {
        prep.prop.rotation.z += dt * 16.0; // Pre-flight prop spin test!
      }
    }

    // Status beacon: green when ready, pulsing amber while crew is working / arming
    if (ready) {
      prep.beaconMat.color.setHex(0x4ade80);
    } else {
      const pulse = Math.sin(prep.time * 5.0) > 0;
      prep.beaconMat.color.setHex(pulse ? 0xf59e0b : 0xef4444);
    }

    const t = prep.time;
    const smoothClear = prep.crewClear * prep.crewClear * (3 - 2 * prep.crewClear);
    for (const c of prep.crew) {
      const { root, leftLeg, rightLeg, torso, headGroup, leftArm, rightArm } = c.tech;
      root.position.lerpVectors(c.workPos, c.clearPos, smoothClear);

      if (isMoving) {
        const dirX = (targetClear > prevClear ? 1 : -1) * (c.clearPos.x - c.workPos.x);
        const dirZ = (targetClear > prevClear ? 1 : -1) * (c.clearPos.z - c.workPos.z);
        const walkYaw = Math.atan2(dirX, dirZ);
        let diff = walkYaw - root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        root.rotation.y += diff * Math.min(1, dt * 12);

        const stride = Math.sin(t * 9.5 + c.phase);
        leftLeg.rotation.x = stride * 0.52;
        rightLeg.rotation.x = -stride * 0.52;
        leftArm.rotation.x = -stride * 0.42;
        rightArm.rotation.x = stride * 0.42;
        torso.rotation.x = 0.08;
        torso.position.y = 0.84 + Math.abs(Math.cos(t * 9.5 + c.phase)) * 0.035;
        headGroup.rotation.set(0, 0, 0);
      } else if (prep.crewClear < 0.1) {
        // Actively wrenching, inspecting & arming the fixed-wing drone!
        let diff = c.workYaw - root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        root.rotation.y += diff * Math.min(1, dt * 10);

        leftLeg.rotation.x = -0.08;
        rightLeg.rotation.x = 0.10;
        torso.position.y = 0.83;
        torso.rotation.x = 0.24 + Math.sin(t * 2.2 + c.phase) * 0.05;
        rightArm.rotation.x = -1.15 + Math.sin(t * 7.8 + c.phase) * 0.32;
        leftArm.rotation.x = -0.82 + Math.cos(t * 3.1 + c.phase) * 0.12;
        headGroup.rotation.x = 0.18 + Math.sin(t * 1.9 + c.phase) * 0.08;
        headGroup.rotation.y = Math.sin(t * 1.4 + c.phase) * 0.18;
      } else {
        // Stepped back at safe distance facing the armed drone, waiting for launch!
        let diff = c.clearYaw - root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        root.rotation.y += diff * Math.min(1, dt * 10);

        leftLeg.rotation.x = 0;
        rightLeg.rotation.x = 0;
        torso.position.y = 0.84;
        torso.rotation.x = 0.02;
        leftArm.rotation.x = -0.08;
        rightArm.rotation.x = c.phase === 0 ? -0.45 + Math.sin(t * 2.0) * 0.05 : -0.10;
        headGroup.rotation.set(-0.04, Math.sin(t * 0.9 + c.phase) * 0.08, 0);
      }
    }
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
