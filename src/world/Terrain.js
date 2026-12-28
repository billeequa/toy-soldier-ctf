import * as THREE from 'three';
import { getMap } from '../registries/maps.js';

/**
 * Multi-map analytical terrain with flat team bases, cover, helipads,
 * optional lagoon water plane, and fast exact height/normal queries.
 */
export class Terrain {
  constructor(scene, mapId = 'rolling_hills') {
    this.scene = scene;
    this.mapDef = getMap(mapId);
    this.halfSize = this.mapDef.halfSize || 130;
    this.blueBase = new THREE.Vector3(0, 0, -92);
    this.redBase = new THREE.Vector3(0, 0, 92);
    this.obstacles = [];
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.blueBase.y = this.getHeight(this.blueBase.x, this.blueBase.z);
    this.redBase.y = this.getHeight(this.redBase.x, this.redBase.z);

    this._buildTerrainMesh();
    this._buildWaterPlane();
    this._buildBases();
    this._buildCoverAndProps();
  }

  getHeight(x, z) {
    return this.mapDef.getHeight(x, z);
  }

  getNormal(x, z, out = new THREE.Vector3()) {
    const eps = 0.65;
    const hL = this.getHeight(x - eps, z);
    const hR = this.getHeight(x + eps, z);
    const hD = this.getHeight(x, z - eps);
    const hU = this.getHeight(x, z + eps);
    out.set(hL - hR, 2 * eps, hD - hU).normalize();
    return out;
  }

  clampToWorld(pos, margin = 4) {
    const limit = this.halfSize - margin;
    pos.x = Math.max(-limit, Math.min(limit, pos.x));
    pos.z = Math.max(-limit, Math.min(limit, pos.z));
  }

  resolveObstacleCollision(pos, entityRadius, entityY = null) {
    for (let i = 0; i < this.obstacles.length; i++) {
      const ob = this.obstacles[i];
      if (entityY !== null && entityY > ob.baseY + ob.height) continue;
      const dx = pos.x - ob.x;
      const dz = pos.z - ob.z;
      const minDist = entityRadius + ob.radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minDist * minDist && distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = minDist - dist;
        pos.x += (dx / dist) * push;
        pos.z += (dz / dist) * push;
      }
    }
  }

  hitsObstacle(point) {
    for (let i = 0; i < this.obstacles.length; i++) {
      const ob = this.obstacles[i];
      if (point.y < ob.baseY || point.y > ob.baseY + ob.height) continue;
      const dx = point.x - ob.x;
      const dz = point.z - ob.z;
      if (dx * dx + dz * dz <= ob.radius * ob.radius) {
        return true;
      }
    }
    return false;
  }

  _buildTerrainMesh() {
    const size = this.halfSize * 2;
    const segs = 104;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const pal = this.mapDef.colors;
    const cLow = new THREE.Color(pal.low);
    const cMid = new THREE.Color(pal.mid);
    const cHigh = new THREE.Color(pal.high);
    const cPath = new THREE.Color(pal.path);
    const cBlue = new THREE.Color('#4b79b8');
    const cRed = new THREE.Color('#b8504b');
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this.getHeight(x, z);
      pos.setY(i, y);

      const t = Math.max(0, Math.min(1, (y - 2.0) / 12.5));
      if (t < 0.45) {
        tmp.lerpColors(cLow, cMid, t / 0.45);
      } else {
        tmp.lerpColors(cMid, cHigh, (t - 0.45) / 0.55);
      }

      // Subtle center track
      const roadDist = Math.abs(x - Math.sin(z * 0.03) * 9);
      if (roadDist < 5.2 && Math.abs(z) < 95) {
        tmp.lerp(cPath, (1 - roadDist / 5.2) * 0.4);
      }

      // Team base tinting
      const bd = Math.hypot(x, z + 92);
      if (bd < 18) tmp.lerp(cBlue, (1 - bd / 18) * 0.42);
      const rd = Math.hypot(x, z - 92);
      if (rd < 18) tmp.lerp(cRed, (1 - rd / 18) * 0.42);

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.03,
      flatShading: true,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  _buildWaterPlane() {
    if (this.mapDef.waterLevel === null || this.mapDef.waterLevel === undefined) return;
    const size = this.halfSize * 2.05;
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({
        color: 0x1cb5d8,
        transparent: true,
        opacity: 0.68,
        roughness: 0.18,
        metalness: 0.15,
      })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = this.mapDef.waterLevel;
    water.receiveShadow = true;
    this.group.add(water);
  }

  _buildBases() {
    this._buildSingleBase(this.blueBase, 0x2563eb, 0x60a5fa, 1);
    this._buildSingleBase(this.redBase, 0xdc2626, 0xf87171, -1);
  }

  _buildSingleBase(center, mainHex, glowHex, facingDir) {
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0xd6d3c9,
      roughness: 0.85,
      flatShading: true,
    });
    const teamMat = new THREE.MeshStandardMaterial({
      color: mainHex,
      roughness: 0.55,
      flatShading: true,
    });
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.9,
      flatShading: true,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.65,
    });

    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 4.0, 0.55, 16), teamMat);
    pedestal.position.set(center.x, center.y + 0.22, center.z);
    pedestal.receiveShadow = true;
    this.group.add(pedestal);

    const wallSpecs = [
      { ox: -12, oz: facingDir * 10, w: 8, h: 2.6, d: 2.2 },
      { ox: 12, oz: facingDir * 10, w: 8, h: 2.6, d: 2.2 },
      { ox: 0, oz: -facingDir * 13, w: 12, h: 3.0, d: 2.4 },
    ];
    for (const w of wallSpecs) {
      const wx = center.x + w.ox;
      const wz = center.z + w.oz;
      const wy = this.getHeight(wx, wz);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w.w, w.h, w.d), baseMat);
      wall.position.set(wx, wy + w.h / 2 - 0.1, wz);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.group.add(wall);

      const steps = Math.max(1, Math.round(w.w / 3.5));
      for (let s = 0; s < steps; s++) {
        const frac = steps === 1 ? 0 : (s / (steps - 1) - 0.5) * (w.w - 2.4);
        this.obstacles.push({
          x: wx + frac,
          z: wz,
          radius: 1.45,
          height: w.h,
          baseY: wy,
          kind: 'wall',
        });
      }
    }

    // Helipad
    const heliX = center.x - facingDir * 20;
    const heliZ = center.z - facingDir * 4;
    const heliY = this.getHeight(heliX, heliZ);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.8, 0.35, 20), padMat);
    pad.position.set(heliX, heliY + 0.12, heliZ);
    pad.receiveShadow = true;
    this.group.add(pad);

    const hLeft = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.08, 4.2), stripeMat);
    hLeft.position.set(heliX - 1.5, heliY + 0.32, heliZ);
    const hRight = hLeft.clone();
    hRight.position.x = heliX + 1.5;
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.6), stripeMat);
    hBar.position.set(heliX, heliY + 0.32, heliZ);
    this.group.add(hLeft, hRight, hBar);

    // Jeep spawn pad
    const jeepX = center.x + facingDir * 17;
    const jeepZ = center.z + facingDir * 4;
    const jeepY = this.getHeight(jeepX, jeepZ);
    const jPad = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.25, 9.8), padMat);
    jPad.position.set(jeepX, jeepY + 0.08, jeepZ);
    jPad.receiveShadow = true;
    this.group.add(jPad);

    // Tall team beacon spire
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.55, 15, 8), teamMat);
    spire.position.set(center.x, center.y + 7.5, center.z - facingDir * 13);
    this.group.add(spire);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(1.1, 10, 10),
      new THREE.MeshBasicMaterial({ color: glowHex })
    );
    beacon.position.set(center.x, center.y + 15.5, center.z - facingDir * 13);
    this.group.add(beacon);
  }

  getHelipadPos(team) {
    const center = team === 'blue' ? this.blueBase : this.redBase;
    const dir = team === 'blue' ? 1 : -1;
    const x = center.x - dir * 20;
    const z = center.z - dir * 4;
    return new THREE.Vector3(x, this.getHeight(x, z) + 0.35, z);
  }

  getJeepPadPos(team) {
    const center = team === 'blue' ? this.blueBase : this.redBase;
    const dir = team === 'blue' ? 1 : -1;
    const x = center.x + dir * 17;
    const z = center.z + dir * 4;
    return new THREE.Vector3(x, this.getHeight(x, z) + 0.3, z);
  }

  _buildCoverAndProps() {
    let seed = 1337 + this.mapDef.id.length * 97;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const pal = this.mapDef.colors;
    const rockMat = new THREE.MeshStandardMaterial({ color: pal.rock, roughness: 0.9, flatShading: true });
    const crateMat = new THREE.MeshStandardMaterial({ color: pal.crate, roughness: 0.82, flatShading: true });
    const trunkMat = new THREE.MeshStandardMaterial({ color: pal.trunk, roughness: 0.9, flatShading: true });
    const leafMat = new THREE.MeshStandardMaterial({ color: pal.leaf, roughness: 0.82, flatShading: true });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.85, flatShading: true });

    const midCover = [
      [0, 0, 'rock', 2.4],
      [-18, 0, 'crate', 2.1],
      [18, 0, 'crate', 2.1],
      [-36, -24, 'rock', 2.7],
      [36, 24, 'rock', 2.7],
      [36, -24, 'rock', 2.7],
      [-36, 24, 'rock', 2.7],
      [-14, -46, 'crate', 2.0],
      [14, 46, 'crate', 2.0],
      [14, -46, 'crate', 2.0],
      [-14, 46, 'crate', 2.0],
      [-55, 0, 'rock', 3.2],
      [55, 0, 'rock', 3.2],
    ];

    for (const [x, z, kind, size] of midCover) {
      const y = this.getHeight(x, z);
      if (this.mapDef.waterLevel !== null && y < this.mapDef.waterLevel + 0.3) continue;

      if (kind === 'crate') {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(size * 1.6, size * 1.1, size * 1.6), crateMat);
        mesh.position.set(x, y + size * 0.52, z);
        mesh.rotation.y = rand() * Math.PI;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        this.obstacles.push({ x, z, radius: size * 1.05, height: size * 1.2, baseY: y, kind });
      } else if (this.mapDef.propStyle === 'desert') {
        // Desert mesa/butte rock
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.85, size * 1.35, size * 1.7, 7), rockMat);
        mesh.position.set(x, y + size * 0.8, z);
        mesh.rotation.y = rand() * Math.PI;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        this.obstacles.push({ x, z, radius: size * 1.2, height: size * 1.7, baseY: y, kind });
      } else {
        const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), rockMat);
        mesh.scale.set(1.2, 0.82, 1.0);
        mesh.position.set(x, y + size * 0.55, z);
        mesh.rotation.set(rand(), rand(), rand());
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        this.obstacles.push({ x, z, radius: size * 1.0, height: size * 1.35, baseY: y, kind });
      }
    }

    // Map-themed flora / landmarks
    const propCount = this.mapDef.propStyle === 'desert' ? 28 : 42;
    for (let i = 0; i < propCount; i++) {
      const x = (rand() * 2 - 1) * 112;
      const z = (rand() * 2 - 1) * 108;
      if (Math.hypot(x, z + 92) < 34 || Math.hypot(x, z - 92) < 34) continue;
      if (Math.abs(x) < 12 && Math.abs(z) < 88) continue;

      const y = this.getHeight(x, z);
      if (this.mapDef.waterLevel !== null && y < this.mapDef.waterLevel + 0.7) continue;

      const scale = 0.85 + rand() * 0.65;
      const prop = new THREE.Group();
      prop.position.set(x, y, z);

      if (this.mapDef.propStyle === 'palm') {
        // Curved tropical palm tree
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * scale, 0.34 * scale, 5.2 * scale, 7), trunkMat);
        trunk.position.y = 2.5 * scale;
        trunk.rotation.z = (rand() - 0.5) * 0.25;
        trunk.castShadow = true;
        prop.add(trunk);
        for (let f = 0; f < 5; f++) {
          const frond = new THREE.Mesh(new THREE.ConeGeometry(0.65 * scale, 3.0 * scale, 5), leafMat);
          const ang = (f / 5) * Math.PI * 2;
          frond.position.set(Math.cos(ang) * 1.1 * scale, 5.0 * scale, Math.sin(ang) * 1.1 * scale);
          frond.rotation.z = -Math.PI * 0.38;
          frond.rotation.y = -ang;
          frond.castShadow = true;
          prop.add(frond);
        }
        this.obstacles.push({ x, z, radius: 0.65 * scale, height: 5.5 * scale, baseY: y, kind: 'tree' });
      } else if (this.mapDef.propStyle === 'desert') {
        // Stylized saguaro cactus / rock pillar
        if (i % 3 === 0) {
          const mesa = new THREE.Mesh(new THREE.CylinderGeometry(1.4 * scale, 2.2 * scale, 3.4 * scale, 6), rockMat);
          mesa.position.y = 1.6 * scale;
          mesa.castShadow = true;
          prop.add(mesa);
          this.obstacles.push({ x, z, radius: 1.9 * scale, height: 3.4 * scale, baseY: y, kind: 'rock' });
        } else {
          const stem = new THREE.Mesh(new THREE.CapsuleGeometry(0.32 * scale, 2.6 * scale, 4, 8), leafMat);
          stem.position.y = 1.6 * scale;
          stem.castShadow = true;
          prop.add(stem);
          const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.22 * scale, 1.0 * scale, 4, 6), leafMat);
          armL.position.set(-0.62 * scale, 1.9 * scale, 0);
          armL.rotation.z = 0.45;
          const armR = new THREE.Mesh(new THREE.CapsuleGeometry(0.22 * scale, 0.9 * scale, 4, 6), leafMat);
          armR.position.set(0.6 * scale, 1.5 * scale, 0);
          armR.rotation.z = -0.45;
          prop.add(armL, armR);
          prop.rotation.y = rand() * Math.PI * 2;
          this.obstacles.push({ x, z, radius: 0.65 * scale, height: 3.2 * scale, baseY: y, kind: 'tree' });
        }
      } else {
        // Pine or Snow Pine
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28 * scale, 0.44 * scale, 2.2 * scale, 6), trunkMat);
        trunk.position.y = 1.0 * scale;
        trunk.castShadow = true;
        prop.add(trunk);

        const cone1 = new THREE.Mesh(new THREE.ConeGeometry(2.2 * scale, 4.2 * scale, 7), leafMat);
        cone1.position.y = 3.5 * scale;
        cone1.castShadow = true;
        prop.add(cone1);

        const cone2 = new THREE.Mesh(new THREE.ConeGeometry(1.55 * scale, 3.2 * scale, 7), leafMat);
        cone2.position.y = 5.4 * scale;
        cone2.castShadow = true;
        prop.add(cone2);

        if (this.mapDef.propStyle === 'snow_pine') {
          const snowCap = new THREE.Mesh(new THREE.ConeGeometry(1.15 * scale, 1.8 * scale, 7), snowMat);
          snowCap.position.y = 6.25 * scale;
          prop.add(snowCap);
        }
        this.obstacles.push({ x, z, radius: 0.72 * scale, height: 6.5 * scale, baseY: y, kind: 'tree' });
      }

      this.group.add(prop);
    }
  }

  dispose() {
    this.scene.remove(this.group);
  }
}
