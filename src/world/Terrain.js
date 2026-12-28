import * as THREE from 'three';
import { getMap } from '../registries/maps.js';
import { Airfield } from './Airfield.js';
import { addFieldStructures, gradeBattlefield, initializeBattlefield } from './Battlefields.js';
import { InfantryNavigation } from './InfantryNavigation.js';
import { groundTuft, palmFrond, pineBranches } from './FoliageGeometry.js';
import {
  getTerrainTextures,
  getWoodCrateTexture,
  getConcreteTexture,
  getSandbagTexture,
  getRockTexture,
  getBarkTexture,
} from './Textures.js';

/**
 * Large textured rolling terrain with:
 * - Procedural ground detail CanvasTexture + slope-aware vertex shading
 * - Gradient sky dome
 * - Rich cover, 100+ trees/props, sandbags, barrels, crates, bunkers, boulders
 * - Full DESTRUCTIBLE PROPS system (crates/barrels shatter easily, trees snap,
 *   sandbags crumble, boulders have high HP!)
 */
export class Terrain {
  constructor(scene, mapId = 'rolling_hills', { conquest = false } = {}) {
    this.scene = scene;
    this.mapDef = getMap(mapId);
    this.halfSize = this.mapDef.halfSize || 200;
    const bz = this.mapDef.baseZ || 146;
    this.blueBase = new THREE.Vector3(0, 0, -bz);
    this.redBase = new THREE.Vector3(0, 0, bz);
    this.obstacles = [];
    this._cellSize = 18;
    this._obstacleGrid = new Map();
    this._tracePoint = new THREE.Vector3();
    this._structureRay = new THREE.Ray();
    this._structureHit = new THREE.Vector3();
    this._structureDirection = new THREE.Vector3();
    this._expandedBounds = new THREE.Box3();
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.airfields = Object.fromEntries(
      ['blue', 'red'].map((team) => [team, new Airfield(team, this.mapDef, bz)])
    );
    this.airfieldList = Object.values(this.airfields);
    this.battlefield = this.mapDef.battlefield;
    initializeBattlefield(this, bz);
    this.conquestPoints = this.battlefield?.objectives.map(([id, name, x, z]) => ({ id, name, x, z })) ||
      this.mapDef.conquestPoints || [
      { id: 'A', name: 'Blue Approach', x: 0, z: -bz / 2 },
      { id: 'B', name: 'Midfield', x: 0, z: -12 },
      { id: 'C', name: 'Red Approach', x: 0, z: bz / 2 },
    ];
    this.groundRoute = this.travelRoutes[0]?.[0].map(([x, z]) => ({ x, z })) ||
      [this.blueBase, ...this.conquestPoints, this.redBase];
    this.conquestRoute = conquest ? this.groundRoute : null;

    this.blueBase.y = this.getHeight(this.blueBase.x, this.blueBase.z);
    this.redBase.y = this.getHeight(this.redBase.x, this.redBase.z);

    this._waterMesh = null;
    this._buildSkyDome();
    this._buildTerrainMesh();
    this._buildWaterPlane();
    this._buildBases();
    for (const airfield of this.airfieldList) airfield.build(this);
    addFieldStructures(this);
    this._buildCoverAndProps();
    this._buildInstancedFoliage();
    this._rebuildObstacleGrid();
    this.navigation = new InfantryNavigation(this);
  }

  _gridKey(cx, cz) {
    return `${cx},${cz}`;
  }

  _rebuildObstacleGrid() {
    this._obstacleGrid.clear();
    this.navigation?.clearCache();
    const cs = this._cellSize;
    for (let i = 0; i < this.obstacles.length; i++) {
      const ob = this.obstacles[i];
      if (!ob.alive) continue;
      const extentX = (ob.halfWidth ?? ob.radius) + 3.2;
      const extentZ = (ob.halfDepth ?? ob.radius) + 3.2;
      const minX = Math.floor((ob.x - extentX) / cs);
      const maxX = Math.floor((ob.x + extentX) / cs);
      const minZ = Math.floor((ob.z - extentZ) / cs);
      const maxZ = Math.floor((ob.z + extentZ) / cs);
      for (let gx = minX; gx <= maxX; gx++) {
        for (let gz = minZ; gz <= maxZ; gz++) {
          const key = this._gridKey(gx, gz);
          let bucket = this._obstacleGrid.get(key);
          if (!bucket) {
            bucket = [];
            this._obstacleGrid.set(key, bucket);
          }
          bucket.push(ob);
        }
      }
    }
  }

  getWaterLevel() {
    return this.mapDef.waterLevel !== undefined ? this.mapDef.waterLevel : null;
  }

  update(dt) {
    if (this._waterMesh && this._waterMesh.material.map) {
      this._waterMesh.material.map.offset.x += dt * 0.035;
      this._waterMesh.material.map.offset.y += dt * 0.02;
    }
  }

  getHeight(x, z) {
    let height = this.mapDef.getHeight(x, z);
    const water = this.getWaterLevel();
    if (this.battlefield) {
      height = gradeBattlefield(this, x, z, height);
    } else if (water !== null) {
      const lane = this.groundLaneX(z);
      if (lane !== null) {
        // Grade a narrow land route for tracked vehicles while leaving the river channel open.
        const distance = Math.abs(x - lane);
        const blend = this.conquestRoute
          ? 1 - THREE.MathUtils.smoothstep(distance, 9, 20)
          : 1 - THREE.MathUtils.smoothstep(distance, 6.5, 12);
        const clearance = this.conquestRoute ? 1.9 : 1.22;
        height += Math.max(0, water + clearance - height) * blend;
      }
      if (this.conquestRoute) {
        for (const point of this.conquestPoints) {
          const blend = 1 - THREE.MathUtils.smoothstep(Math.hypot(x - point.x, z - point.z), 16, 23);
          height += Math.max(0, water + 1.9 - height) * blend;
        }
      }
    }
    for (const airfield of this.airfieldList) height = airfield.grade(x, z, height);
    return height;
  }

  groundLaneX(z) {
    for (let i = 1; i < this.groundRoute.length; i++) {
      const from = this.groundRoute[i - 1];
      const to = this.groundRoute[i];
      if (z >= from.z && z <= to.z) return THREE.MathUtils.lerp(from.x, to.x, (z - from.z) / (to.z - from.z));
    }
    return null;
  }

  _structureAt(x, z, extra = 0) {
    return this.structureSites.find((site) =>
      Math.abs(site.x - x) <= site.w / 2 + extra && Math.abs(site.z - z) <= site.d / 2 + extra);
  }

  getStandingHeight(x, z, previousY = -Infinity) {
    const terrain = this.getHeight(x, z);
    const site = this._structureAt(x, z, 0.43);
    if (!site) return terrain;
    if (previousY >= site.y + 4.03) return Math.max(terrain, site.y + 4.05);
    if (Math.abs(site.x - x) <= site.w / 2 + 0.2 && Math.abs(site.z - z) <= site.d / 2 + 0.2) {
      return Math.max(terrain, site.y + 0.12);
    }
    return terrain;
  }

  resolveFieldAircraft(aircraft, previousAltitude) {
    const { position, velocity } = aircraft;
    const rotorRadius = 3;
    const site = this._structureAt(position.x, position.z, rotorRadius + 0.43);
    if (!site || position.y >= site.y + 4.05) return;
    if (previousAltitude >= site.y + 4.05) {
      position.y = site.y + 4.05;
      velocity.y = Math.max(0, velocity.y);
      return;
    }
    const x = position.x;
    const z = position.z;
    this._resolveBoxCollision(position, rotorRadius, {
      x: site.x, z: site.z, halfWidth: site.w / 2 + 0.43, halfDepth: site.d / 2 + 0.43,
    });
    if (x !== position.x) velocity.x = 0;
    if (z !== position.z) velocity.z = 0;
  }

  getSurfaceAt({ x, z }) {
    if (this.getHeight(x, z) < (this.getWaterLevel() ?? -Infinity)) return 'water';
    if (this._structureAt(x, z) || this.airfieldList.some((field) => field.isPaved(x, z))) return 'concrete';
    if (this.mapDef.propStyle === 'snow_pine') return 'snow';
    if (this.mapDef.propStyle === 'desert') return 'sand';
    return 'dirt';
  }

  getNormal(x, z, out = new THREE.Vector3()) {
    const eps = 0.7;
    const hL = this.getHeight(x - eps, z);
    const hR = this.getHeight(x + eps, z);
    const hD = this.getHeight(x, z - eps);
    const hU = this.getHeight(x, z + eps);
    out.set(hL - hR, 2 * eps, hD - hU).normalize();
    return out;
  }

  clampToWorld(pos, margin = 5) {
    const limit = this.halfSize - margin;
    pos.x = Math.max(-limit, Math.min(limit, pos.x));
    pos.z = Math.max(-limit, Math.min(limit, pos.z));
  }

  resolveObstacleCollision(pos, entityRadius, entityY = null, bodyHeight = 0, previousY = entityY) {
    const cx = Math.floor(pos.x / this._cellSize);
    const cz = Math.floor(pos.z / this._cellSize);
    const bucket = this._obstacleGrid.get(this._gridKey(cx, cz));
    if (!bucket) return;
    for (const ob of bucket) {
      if (!ob.alive || ob.slab) continue;
      if (entityY !== null && entityY >= ob.baseY + ob.height) continue;
      if (ob.halfWidth !== undefined) {
        if (ob.bounds) {
          // Check the full body against window sills and headers.
          if (entityY !== null && Math.max(entityY, previousY) + bodyHeight <= ob.baseY) continue;
        } else if (entityY !== null && entityY + bodyHeight < ob.baseY - 0.25) continue;
        this._resolveBoxCollision(pos, entityRadius, ob);
        continue;
      }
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

  getCeiling(x, z, feet, radius, bodyHeight) {
    const site = this._structureAt(x, z, radius + 0.45);
    if (!site) return Infinity;
    let ceiling = Infinity;
    for (const ob of site.boxes) {
      if (ob.baseY < feet + bodyHeight - 0.01 || ob.baseY >= ceiling) continue;
      if (Math.abs(ob.x - x) < ob.halfWidth + radius && Math.abs(ob.z - z) < ob.halfDepth + radius) ceiling = ob.baseY;
    }
    return ceiling;
  }

  isInfantryBlocked(x, y, z, radius) {
    const bucket = this._obstacleGrid.get(this._gridKey(Math.floor(x / this._cellSize), Math.floor(z / this._cellSize)));
    if (!bucket) return false;
    for (const obstacle of bucket) {
      if (!obstacle.alive || obstacle.slab || y >= obstacle.baseY + obstacle.height ||
          y + 1.86 <= obstacle.baseY) continue;
      const dx = Math.abs(x - obstacle.x);
      const dz = Math.abs(z - obstacle.z);
      if (obstacle.halfWidth !== undefined) {
        if (dx < obstacle.halfWidth + radius && dz < obstacle.halfDepth + radius) return true;
      } else if (dx * dx + dz * dz < (obstacle.radius + radius) ** 2) return true;
    }
    return false;
  }

  _resolveBoxCollision(pos, entityRadius, obstacle) {
    const dx = pos.x - obstacle.x;
    const dz = pos.z - obstacle.z;
    const overlapX = obstacle.halfWidth + entityRadius - Math.abs(dx);
    const overlapZ = obstacle.halfDepth + entityRadius - Math.abs(dz);
    if (overlapX <= 0 || overlapZ <= 0) return;
    if (overlapX < overlapZ) pos.x += (Math.sign(dx) || 1) * overlapX;
    else pos.z += (Math.sign(dz) || 1) * overlapZ;
  }

  findHitObstacle(point, clearance = 0) {
    const cx = Math.floor(point.x / this._cellSize);
    const cz = Math.floor(point.z / this._cellSize);
    const bucket = this._obstacleGrid.get(this._gridKey(cx, cz));
    if (!bucket) return null;
    for (let i = 0; i < bucket.length; i++) {
      const ob = bucket[i];
      if (!ob.alive) continue;
      if (point.y < ob.baseY - clearance || point.y > ob.baseY + ob.height + clearance) continue;
      const dx = point.x - ob.x;
      const dz = point.z - ob.z;
      if (ob.halfWidth !== undefined) {
        if (Math.abs(dx) <= ob.halfWidth + clearance && Math.abs(dz) <= ob.halfDepth + clearance) return ob;
      } else if (dx * dx + dz * dz <= (ob.radius + clearance) ** 2) {
        return ob;
      }
    }
    return null;
  }

  traceStructures(origin, direction, distance, clearance = 0) {
    const ray = this._structureRay.set(origin, direction);
    let nearest = distance;
    let hit = null;
    for (const site of this.structureSites) {
      const bounds = this._expandedBounds.copy(site.bounds).expandByScalar(clearance);
      if (!bounds.containsPoint(origin)) {
        const point = ray.intersectBox(bounds, this._structureHit);
        if (!point || origin.distanceToSquared(point) > nearest * nearest) continue;
      }
      for (const obstacle of site.boxes) {
        bounds.copy(obstacle.bounds).expandByScalar(clearance);
        const point = ray.intersectBox(bounds, this._structureHit);
        if (!point) continue;
        const along = bounds.containsPoint(origin) ? 0 : origin.distanceTo(point);
        if (along <= nearest) {
          nearest = along;
          hit = obstacle;
        }
      }
    }
    return hit ? { distance: nearest, obstacle: hit } : null;
  }

  structureBetween(start, end, clearance = 0) {
    const direction = this._structureDirection.subVectors(end, start);
    const distance = direction.length();
    return distance > 0 ? this.traceStructures(start, direction.divideScalar(distance), distance, clearance) : null;
  }

  traceCover(origin, direction, distance, { step = 1.5, nearStep = 0.25, clearance = 0 } = {}) {
    const structure = this.traceStructures(origin, direction, distance, clearance);
    const limit = structure?.distance ?? distance;
    for (let along = 0; ; along = Math.min(limit, along + (along < 8 ? nearStep : step))) {
      const p = this._tracePoint.copy(origin).addScaledVector(direction, along);
      const obstacle = this.findHitObstacle(p, clearance);
      if (obstacle || p.y <= this.getHeight(p.x, p.z) + clearance) return { distance: along, obstacle };
      if (along >= limit) return structure;
    }
  }

  hitsObstacle(point) {
    return this.findHitObstacle(point) !== null;
  }

  /**
   * Damages a destructible prop (tree, crate, barrel, sandbag, boulder).
   * Rocks have high HP (~450), crates/barrels break fast (~70), red fuel barrels explode!
   */
  damageObstacle(ob, damage, hitPos, engine, attacker = null) {
    if (!ob || !ob.alive || ob.fixed) return;
    ob.hp -= damage;

    // Impact chips/sparks
    const chipColor =
      ob.kind === 'rock' || ob.kind === 'wall'
        ? 0x94a3b8
        : ob.kind === 'barrel'
          ? 0xf97316
          : ob.kind === 'tree'
            ? 0x4d7c3f
            : 0xc2935b;
    if (hitPos && engine && engine.effects) {
      engine.effects.spawnImpact(hitPos, chipColor, 4);
    }

    // Visual stress tilt/scale feedback when damaged
    if (ob.mesh && ob.hp > 0) {
      const dmgFrac = 1 - Math.max(0, ob.hp / ob.maxHp);
      ob.mesh.rotation.z = Math.sin(ob.hp * 0.7) * dmgFrac * 0.14;
    }

    if (ob.hp <= 0) {
      ob.alive = false;
      this.navigation?.clearCache();
      const center = new THREE.Vector3(ob.x, ob.baseY + ob.height * 0.45, ob.z);
      if (ob.mesh && ob.mesh.parent) {
        ob.mesh.parent.remove(ob.mesh);
      }

      if (engine) {
        if (ob.kind === 'barrel') {
          // Explosive fuel barrel chain blast!
          engine.effects.spawnExplosion(center, 7.5, 0xf97316);
          if (engine.player && center.distanceTo(engine.player.position) < 95) {
            engine.sound.playExplosion(0.42 * (1 - center.distanceTo(engine.player.position) / 95));
          }
          // Hurt nearby soldiers & props
          for (const s of engine.soldiers) {
            if (!s.alive) continue;
            const d = s.position.distanceTo(center);
            if (d < 8.5) {
              const f = 1 - d / 8.5;
              const kb = s.position.clone().sub(center).normalize().multiplyScalar(12 * f);
              kb.y = 7 * f;
              s.takeDamage(78 * f, attacker, 'Fuel Barrel', kb, engine);
            }
          }
        } else {
          engine.effects.spawnImpact(center, chipColor, ob.kind === 'rock' ? 16 : 12);
          if (engine.player && center.distanceTo(engine.player.position) < 85) {
            engine.sound.playPropBreak(
              ob.kind,
              0.38 * (1 - center.distanceTo(engine.player.position) / 85)
            );
          }
        }
      }
    }
  }

  damageObstaclesInRadius(center, radius, damage, engine, attacker = null) {
    for (let i = 0; i < this.obstacles.length; i++) {
      const ob = this.obstacles[i];
      if (!ob.alive) continue;
      const d = Math.hypot(ob.x - center.x, ob.z - center.z);
      if (d <= radius + ob.radius) {
        const falloff = Math.max(0.3, 1 - d / (radius + ob.radius + 1));
        this.damageObstacle(
          ob,
          damage * falloff * 1.35,
          new THREE.Vector3(ob.x, ob.baseY + 1.0, ob.z),
          engine,
          attacker
        );
      }
    }
  }

  _createGroundDetailTexture() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(0, 0, size, size);

    // Subtle multi-scale organic grass/soil grain
    for (let i = 0; i < 4200; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const shade = 212 + Math.floor((Math.random() - 0.5) * 44);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(x, y, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(42, 42);
    return tex;
  }

  _buildSkyDome() {
    const canvas = document.createElement('canvas');
    canvas.width = 384;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, this.mapDef.skyTop || '#67828d');
    grad.addColorStop(0.57, this.mapDef.skyHorizon || '#c6c5b6');
    grad.addColorStop(1, this.mapDef.skyHorizon || '#c6c5b6');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const cloud = this.mapDef.light?.cloud ?? 0.6;
    for (let i = 0; i < 14; i++) {
      const x = i * 83 % canvas.width;
      const y = 35 + i * 29 % 84;
      for (const shift of [-canvas.width, 0, canvas.width]) {
        ctx.save();
        ctx.translate(x + shift, y);
        ctx.scale(4.9, 0.49);
        const bank = ctx.createRadialGradient(0, 0, 0, 0, 0, 22);
        bank.addColorStop(0, `rgba(223,226,218,${cloud * (0.22 + i % 4 * 0.095)})`);
        bank.addColorStop(1, 'rgba(223,226,218,0)');
        ctx.fillStyle = bank;
        ctx.fillRect(-22, -22, 44, 44);
        ctx.restore();
      }
    }
    const skyTex = new THREE.CanvasTexture(canvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    this._skyTexture = skyTex;
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(420, 28, 18),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false })
    );
    this.group.add(sky);
  }

  _buildTerrainMesh() {
    const size = this.halfSize * 2;
    const segs = 168;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const pal = this.mapDef.colors;
    const cLow = new THREE.Color(pal.low);
    const cMid = new THREE.Color(pal.mid);
    const cHigh = new THREE.Color(pal.high);
    const cSlope = new THREE.Color(pal.slope || '#6e7068');
    const cWetMud = new THREE.Color('#5a4e3c');
    const cPath = new THREE.Color(pal.path);
    const cWear = new THREE.Color(pal.slope);
    const tmp = new THREE.Color();
    const norm = new THREE.Vector3();
    const bz = this.mapDef.baseZ || 146;
    const waterY = this.getWaterLevel();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = this.getHeight(x, z);
      pos.setY(i, y);

      const t = Math.max(0, Math.min(1, (y - 2.2) / 15.5));
      if (t < 0.45) {
        tmp.lerpColors(cLow, cMid, t / 0.45);
      } else {
        tmp.lerpColors(cMid, cHigh, (t - 0.45) / 0.55);
      }

      // Natural organic hillside mottling so terrain never looks flat/uniform
      const mottle = Math.sin(x * 0.085 + 0.5) * Math.cos(z * 0.078 - 0.4);
      const patch = Math.sin(x * 0.21 + z * 0.13) * Math.cos(z * 0.18);
      tmp.multiplyScalar(1 + mottle * 0.12 + patch * 0.063);
      if (patch < -0.58) tmp.lerp(cWear, (0.58 + patch) * -0.36);

      // Wet dark shoreline mud right along river & lagoon edges!
      if (waterY !== null && y < waterY + 1.05) {
        const wet = Math.max(0, Math.min(1, 1 - (y - (waterY - 0.3)) / 1.35));
        tmp.lerp(cWetMud, wet * 0.58);
      }

      // Steep slopes expose realistic rocky cliff shading!
      this.getNormal(x, z, norm);
      const steepness = 1 - norm.y;
      if (steepness > 0.045) {
        tmp.lerp(cSlope, Math.min(0.84, (steepness - 0.045) * 5.2));
      }

      // Winding dirt supply road between bases
      const lane = this.groundLaneX(z);
      const roadDist = lane === null ? Infinity : Math.abs(x - lane + Math.sin(z * 0.13) * 0.76);
      if (roadDist < 6.0 && Math.abs(z) < bz + 4) {
        const edge = 1 - THREE.MathUtils.smoothstep(roadDist, 1.0, 6.0);
        tmp.lerp(cPath, edge * (0.59 + patch * 0.17));
      }

      const baseDistance = Math.min(Math.hypot(x, z + bz), Math.hypot(x, z - bz));
      if (baseDistance < 19) tmp.lerp(cPath, (1 - baseDistance / 19) * 0.35);

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const tTex = getTerrainTextures(44);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: tTex.map,
      bumpMap: tTex.bump,
      bumpScale: 0.36,
      roughness: 0.94,
      metalness: 0.02,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  _buildWaterPlane() {
    if (this.mapDef.waterLevel === null || this.mapDef.waterLevel === undefined) return;
    // Procedural shimmering water normal/albedo canvas texture
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 420; i++) {
      const a = 0.06 + Math.random() * 0.14;
      ctx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${a})` : `rgba(180,235,255,${a})`;
      ctx.fillRect(Math.random() * 128, Math.random() * 128, 10 + Math.random() * 18, 2);
    }
    const wTex = new THREE.CanvasTexture(c);
    wTex.wrapS = THREE.RepeatWrapping;
    wTex.wrapT = THREE.RepeatWrapping;
    wTex.repeat.set(28, 28);

    const size = this.halfSize * 2.05;
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshStandardMaterial({
        color: this.mapDef.waterColor || 0x18b4d6,
        map: wTex,
        transparent: true,
        opacity: 0.88,
        roughness: 0.33,
        metalness: 0.13,
      })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = this.mapDef.waterLevel;
    water.receiveShadow = true;
    this.group.add(water);
    this._waterMesh = water;
  }

  _buildBases() {
    this._buildSingleBase(this.blueBase, 0x2563eb, 0x60a5fa, 1);
    this._buildSingleBase(this.redBase, 0xdc2626, 0xf87171, -1);
  }

  _buildSingleBase(center, mainHex, glowHex, facingDir) {
    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0xd0d4d2,
      map: getConcreteTexture(),
      roughness: 0.88,
    });
    const teamMat = new THREE.MeshStandardMaterial({ color: mainHex, roughness: 0.5 });
    const padMat = new THREE.MeshStandardMaterial({ color: 0x3b4552, roughness: 0.88 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.6 });

    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4.3, 0.55, 20), teamMat);
    pedestal.position.set(center.x, center.y + 0.22, center.z);
    pedestal.receiveShadow = true;
    this.group.add(pedestal);

    // Destructible fortified base concrete bunkers (high HP)
    const wallSpecs = [
      { ox: -13, oz: facingDir * 11, w: 9, h: 2.8, d: 2.2 },
      { ox: 13, oz: facingDir * 11, w: 9, h: 2.8, d: 2.2 },
      { ox: 0, oz: -facingDir * 14, w: 14, h: 3.2, d: 2.4 },
    ];
    for (const w of wallSpecs) {
      const wx = center.x + w.ox;
      const wz = center.z + w.oz;
      const wy = this.getHeight(wx, wz);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w.w, w.h, w.d), concreteMat);
      wall.position.set(wx, wy + w.h / 2 - 0.1, wz);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.group.add(wall);

      this.obstacles.push({
        x: wx,
        z: wz,
        radius: Math.max(w.w, w.d) * 0.42,
        height: w.h,
        baseY: wy,
        kind: 'wall',
        hp: 360,
        maxHp: 360,
        mesh: wall,
        alive: true,
      });
    }

    // Jeep spawn pad
    const jeepX = center.x + facingDir * 20;
    const jeepZ = center.z + facingDir * 4;
    const jeepY = this.getHeight(jeepX, jeepZ);
    const jPad = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.25, 10.5), padMat);
    jPad.position.set(jeepX, jeepY + 0.08, jeepZ);
    jPad.receiveShadow = true;
    this.group.add(jPad);

    const tankSpot = this.getTankPadPos(facingDir === 1 ? 'blue' : 'red');
    const tankPad = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.12, 8.4), concreteMat);
    tankPad.position.set(tankSpot.x, tankSpot.y - 0.08, tankSpot.z);
    tankPad.receiveShadow = true;
    this.group.add(tankPad);

    // Tall team beacon tower
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.62, 18, 10), teamMat);
    spire.position.set(center.x, center.y + 9.0, center.z - facingDir * 14);
    this.group.add(spire);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(1.25, 12, 10),
      new THREE.MeshBasicMaterial({ color: glowHex })
    );
    beacon.position.set(center.x, center.y + 18.5, center.z - facingDir * 14);
    this.group.add(beacon);
  }

  getHelipadPos(team) {
    return this.airfields[team].spawn.clone();
  }

  _inAirfield(x, z) {
    return this.airfieldList.some((airfield) => airfield.contains(x, z));
  }

  _nearConquestPoint(x, z) {
    return this.conquestRoute && this.conquestPoints.some((point) => Math.hypot(x - point.x, z - point.z) < 9);
  }

  getJeepPadPos(team) {
    const center = team === 'blue' ? this.blueBase : this.redBase;
    const dir = team === 'blue' ? 1 : -1;
    const x = center.x + dir * 20;
    const z = center.z + dir * 4;
    return new THREE.Vector3(x, this.getHeight(x, z) + 0.3, z);
  }

  getTankPadPos(team) {
    const dir = team === 'blue' ? 1 : -1;
    const center = team === 'blue' ? this.blueBase : this.redBase;
    const z = center.z + dir * 12;
    return new THREE.Vector3(center.x, this.getHeight(center.x, z) + 0.09, z);
  }

  getAASpawnPos(team, kind = 'sam') {
    const center = team === 'blue' ? this.blueBase : this.redBase;
    const dir = team === 'blue' ? 1 : -1;
    // Park SAM truck on one flank of base and Flak truck on the other!
    const ox = kind === 'sam' ? -dir * 12 : dir * 10;
    const oz = dir * 22;
    const x = center.x + ox;
    const z = center.z + oz;
    return new THREE.Vector3(x, this.getHeight(x, z) + 0.3, z);
  }

  getBoatSpawnPos(team) {
    const z = team === 'blue' ? -112 : 112;
    const rx = typeof this.mapDef.riverCenterX === 'function' ? this.mapDef.riverCenterX(z) : 44;
    const wy = this.getWaterLevel() ?? 2.3;
    return new THREE.Vector3(rx, wy - 0.15, z);
  }

  _buildCoverAndProps() {
    let seed = 2049 + this.mapDef.id.length * 131;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const pal = this.mapDef.colors;
    const rockMat = new THREE.MeshStandardMaterial({ color: pal.rock, map: getRockTexture(), roughness: 0.92, flatShading: true });
    const crateMat = new THREE.MeshStandardMaterial({ color: 0xd6b896, map: getWoodCrateTexture(), roughness: 0.84 });
    const crateTrimMat = new THREE.MeshStandardMaterial({ color: 0x5c3c1e, roughness: 0.86 });
    const sandbagMat = new THREE.MeshStandardMaterial({ color: 0xd8cba8, map: getSandbagTexture(), roughness: 0.94 });
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0xb92626, roughness: 0.48, metalness: 0.35 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0xbca080, map: getBarkTexture(), roughness: 0.94 });
    const leafMat = new THREE.MeshStandardMaterial({ color: pal.leaf, roughness: 0.86 });
    const leafAltMat = new THREE.MeshStandardMaterial({ color: pal.leafAlt || pal.leaf, roughness: 0.86 });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xc5ceca, roughness: 0.88 });
    const pineVariants = [pineBranches(1), pineBranches(5), pineBranches(10)];
    const palmGeo = palmFrond();
    if (this.mapDef.propStyle === 'palm') {
      leafMat.side = THREE.DoubleSide;
      leafAltMat.side = THREE.DoubleSide;
    }

    const bz = this.mapDef.baseZ || 146;

    // 1. Tactical midfield clusters: rocks (high HP 450), crates (75 HP), sandbags (220 HP), explosive barrels (45 HP)!
    const tacticalSpots = this.battlefield?.cover.map(([x, z, kind]) =>
      [x, z, kind === 'crate' ? 'crate_cluster' : kind]) || [
      [0, 0, 'bunker'],
      [-24, 0, 'crate_cluster'],
      [24, 0, 'crate_cluster'],
      [-58, -32, 'rock'],
      [58, 32, 'rock'],
      [58, -32, 'rock'],
      [-58, 32, 'rock'],
      [-22, -62, 'sandbag'],
      [22, 62, 'sandbag'],
      [22, -62, 'sandbag'],
      [-22, 62, 'sandbag'],
      [-86, 0, 'rock'],
      [86, 0, 'rock'],
      [0, -88, 'crate_cluster'],
      [0, 88, 'crate_cluster'],
      [-45, -95, 'sandbag'],
      [45, 95, 'sandbag'],
      [45, -95, 'crate_cluster'],
      [-45, 95, 'crate_cluster'],
      [-105, -60, 'rock'],
      [105, 60, 'rock'],
    ];

    for (const [x, z, kind] of tacticalSpots) {
      if (this._inAirfield(x, z) || this._nearConquestPoint(x, z) || this._structureAt(x, z, 4)) continue;
      const y = this.getHeight(x, z);
      if (this.mapDef.waterLevel !== null && y < this.mapDef.waterLevel + 0.4) continue;

      if (kind === 'crate_cluster') {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.rotation.y = rand() * Math.PI;
        const c1 = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.9, 2.5), crateMat);
        c1.position.y = 0.95;
        c1.castShadow = true;
        c1.receiveShadow = true;
        const band = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.24, 2.58), crateTrimMat);
        band.position.y = 0.95;
        g.add(c1, band);
        this.group.add(g);
        this.obstacles.push({ x, z, radius: 1.65, height: 2.0, baseY: y, kind: 'crate', hp: 75, maxHp: 75, mesh: g, alive: true });

        // Nearby explosive red fuel barrel!
        const bx = x + 2.4;
        const bz2 = z + 0.8;
        const by = this.getHeight(bx, bz2);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.45, 12), barrelMat);
        barrel.position.set(bx, by + 0.72, bz2);
        barrel.castShadow = true;
        this.group.add(barrel);
        this.obstacles.push({ x: bx, z: bz2, radius: 0.7, height: 1.5, baseY: by, kind: 'barrel', hp: 45, maxHp: 45, mesh: barrel, alive: true });
      } else if (kind === 'sandbag' || kind === 'bunker') {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.rotation.y = (rand() - 0.5) * 0.8;
        for (let row = 0; row < 3; row++) {
          for (let col = -2; col <= 2; col++) {
            const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.72, 4, 8).rotateZ(Math.PI / 2), sandbagMat);
            bag.position.set(col * 0.95 + (row % 2) * 0.3, 0.3 + row * 0.5, 0);
            bag.castShadow = true;
            bag.receiveShadow = true;
            g.add(bag);
          }
        }
        this.group.add(g);
        this.obstacles.push({ x, z, radius: 2.2, height: 1.9, baseY: y, kind: 'wall', hp: 220, maxHp: 220, mesh: g, alive: true });
      } else {
        // High-health destructible boulder / desert mesa (450 HP!)
        const size = 2.6 + rand() * 1.3;
        const mesh =
          this.mapDef.propStyle === 'desert'
            ? new THREE.Mesh(new THREE.CylinderGeometry(size * 0.85, size * 1.35, size * 1.85, 8), rockMat)
            : new THREE.Mesh(new THREE.DodecahedronGeometry(size, 1), rockMat);
        mesh.scale.set(1.2, 0.86, 1.05);
        mesh.position.set(x, y + size * 0.58, z);
        mesh.rotation.set(rand() * 0.4, rand() * Math.PI, rand() * 0.4);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        this.obstacles.push({ x, z, radius: size * 1.1, height: size * 1.6, baseY: y, kind: 'rock', hp: 450, maxHp: 450, mesh, alive: true });
      }
    }

    // 2. Rich scatter of 105+ destructible Trees, Cacti, Rocks & Crates across the 400x400 map!
    const propCount = this.mapDef.propStyle === 'desert' ? 78 : 112;
    this._buildFightCover(sandbagMat, crateTrimMat);
    for (let i = 0; i < propCount; i++) {
      const x = (rand() * 2 - 1) * (this.halfSize - 24);
      const z = (rand() * 2 - 1) * (this.halfSize - 26);
      if (this._inAirfield(x, z) || this._nearConquestPoint(x, z) || this._structureAt(x, z, 4)) continue;
      if (this.fightCover.some((obstacle) => Math.hypot(x - obstacle.x, z - obstacle.z) < 5)) continue;
      if (Math.hypot(x, z + bz) < 40 || Math.hypot(x, z - bz) < 40) continue;
      const lane = this.groundLaneX(z);
      if (lane !== null && Math.abs(x - lane) < 6.5) continue;

      const y = this.getHeight(x, z);
      if (this.mapDef.waterLevel !== null && y < this.mapDef.waterLevel + 0.65) continue;

      const scale = 0.85 + rand() * 0.85;
      const prop = new THREE.Group();
      prop.position.set(x, y, z);

      // Scatter extra boulders & crates among the trees
      if (i % 9 === 0) {
        const rs = 1.6 + rand() * 1.4;
        const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(rs, 1), rockMat);
        boulder.scale.set(1.25, 0.78, 1.0);
        boulder.position.y = rs * 0.5;
        boulder.rotation.set(rand(), rand(), rand());
        boulder.castShadow = true;
        boulder.receiveShadow = true;
        prop.add(boulder);
        this.group.add(prop);
        this.obstacles.push({ x, z, radius: rs * 1.05, height: rs * 1.3, baseY: y, kind: 'rock', hp: 420, maxHp: 420, mesh: prop, alive: true });
        continue;
      }

      if (i % 13 === 0) {
        const cr = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.7, 2.1), crateMat);
        cr.position.y = 0.85;
        cr.rotation.y = rand() * Math.PI;
        cr.castShadow = true;
        cr.receiveShadow = true;
        prop.add(cr);
        this.group.add(prop);
        this.obstacles.push({ x, z, radius: 1.4, height: 1.8, baseY: y, kind: 'crate', hp: 70, maxHp: 70, mesh: prop, alive: true });
        continue;
      }

      if (this.mapDef.propStyle === 'palm') {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * scale, 0.36 * scale, 6.0 * scale, 8), trunkMat);
        trunk.position.y = 2.9 * scale;
        trunk.rotation.z = (rand() - 0.5) * 0.28;
        trunk.castShadow = true;
        prop.add(trunk);
        for (let f = 0; f < 6; f++) {
          const frond = new THREE.Mesh(palmGeo, f % 2 === 0 ? leafMat : leafAltMat);
          const ang = (f / 6) * Math.PI * 2 + i;
          frond.position.set(0, (5.5 + 0.1 * (f % 3)) * scale, 0);
          frond.scale.set(scale * (0.83 + f % 3 * 0.11), scale, scale);
          frond.rotation.y = ang;
          frond.rotation.z = (f % 3 - 1) * 0.23;
          frond.castShadow = true;
          prop.add(frond);
        }
        this.obstacles.push({ x, z, radius: 0.72 * scale, height: 6.2 * scale, baseY: y, kind: 'tree', hp: 120, maxHp: 120, mesh: prop, alive: true });
      } else if (this.mapDef.propStyle === 'desert') {
        if (i % 3 === 0) {
          const mesa = new THREE.Mesh(new THREE.CylinderGeometry(1.6 * scale, 2.5 * scale, 4.0 * scale, 7), rockMat);
          mesa.position.y = 1.9 * scale;
          mesa.castShadow = true;
          prop.add(mesa);
          this.obstacles.push({ x, z, radius: 2.1 * scale, height: 4.0 * scale, baseY: y, kind: 'rock', hp: 460, maxHp: 460, mesh: prop, alive: true });
        } else {
          const stem = new THREE.Mesh(new THREE.CapsuleGeometry(0.34 * scale, 2.8 * scale, 5, 8), leafMat);
          stem.position.y = 1.7 * scale;
          stem.castShadow = true;
          const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.22 * scale, 1.1 * scale, 4, 6), leafMat);
          armL.position.set(-0.66 * scale, 2.0 * scale, 0);
          armL.rotation.z = 0.45;
          const armR = new THREE.Mesh(new THREE.CapsuleGeometry(0.22 * scale, 0.95 * scale, 4, 6), leafMat);
          armR.position.set(0.62 * scale, 1.6 * scale, 0);
          armR.rotation.z = -0.45;
          prop.add(stem, armL, armR);
          prop.rotation.y = rand() * Math.PI * 2;
          this.obstacles.push({ x, z, radius: 0.7 * scale, height: 3.4 * scale, baseY: y, kind: 'tree', hp: 90, maxHp: 90, mesh: prop, alive: true });
        }
      } else if (this.mapDef.propStyle === 'forest' && i % 3 === 0) {
        // Stylized Fortnite-like rounded broadleaf oak tree!
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32 * scale, 0.5 * scale, 3.2 * scale, 8), trunkMat);
        trunk.position.y = 1.5 * scale;
        trunk.castShadow = true;
        prop.add(trunk);
        const foliageMat = i % 2 === 0 ? leafMat : leafAltMat;
        const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1 * scale, 1), foliageMat);
        c1.position.set(0, 4.3 * scale, 0);
        c1.castShadow = true;
        c1.scale.set(1.24, 0.82, 1.06);
        c1.rotation.y = i * 0.44;
        const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.45 * scale, 1), foliageMat);
        c2.position.set(1.1 * scale, 3.8 * scale, 0.7 * scale);
        const c3 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.4 * scale, 1), foliageMat);
        c3.position.set(-1.0 * scale, 3.9 * scale, -0.6 * scale);
        c2.scale.set(1.16, 0.66, 1.13);
        c3.scale.set(0.98, 0.79, 1.22);
        c2.castShadow = c3.castShadow = true;
        prop.add(c1, c2, c3);
        this.obstacles.push({ x, z, radius: 0.82 * scale, height: 6.2 * scale, baseY: y, kind: 'tree', hp: 140, maxHp: 140, mesh: prop, alive: true });
      } else {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.41, 4.8, 7), trunkMat);
        trunk.scale.setScalar(scale);
        trunk.position.y = 2.32 * scale;
        trunk.castShadow = true;
        prop.add(trunk);

        for (const [tier, [y, width, rise]] of [[1.65, 2.18, 1.30], [3.65, 1.63, 1.17], [5.6, 1.02, 0.97]].entries()) {
          const layer = new THREE.Mesh(pineVariants[(i + tier) % 3], tier % 2 === 0 ? leafMat : leafAltMat);
          layer.position.set((tier - 1) * 0.11 * scale, y * scale, 0);
          layer.scale.set(width * scale, rise * scale, width * scale * 0.93);
          layer.rotation.y = i * 0.42 + tier * 0.97;
          layer.castShadow = true;
          prop.add(layer);
          if (this.mapDef.propStyle === 'snow_pine' && (i + tier) % 3 !== 0) {
            const snow = new THREE.Mesh(layer.geometry, snowMat);
            snow.position.copy(layer.position);
            snow.position.y += (0.71 + tier * 0.06) * scale;
            snow.scale.copy(layer.scale).multiplyScalar(0.72);
            snow.rotation.copy(layer.rotation);
            prop.add(snow);
          }
        }
        this.obstacles.push({ x, z, radius: 0.8 * scale, height: 8.2 * scale, baseY: y, kind: 'tree', hp: 135, maxHp: 135, mesh: prop, alive: true });
      }

      this.group.add(prop);
    }
  }

  _buildFightCover(sandbagMat, trimMat) {
    this.fightCover = [];
    const shell = new THREE.BoxGeometry(4.8, 1.25, 0.95);
    const cap = new THREE.CapsuleGeometry(0.27, 4.17, 4, 8).rotateZ(Math.PI / 2);
    const toe = new THREE.BoxGeometry(5.0, 0.24, 1.25);
    for (const point of this.conquestPoints) {
      for (const approach of [-1, 1]) {
        for (const flank of [-approach, approach]) {
          const x = point.x + flank * 11;
          const z = point.z + approach * 13;
          const y = this.getHeight(x, z);
          if (this._inAirfield(x, z) || this._structureAt(x, z, 4) || y < (this.getWaterLevel() ?? -Infinity) + 0.65 ||
              this.getNormal(x, z).y < 0.94 ||
              this.obstacles.some((obstacle) => Math.hypot(obstacle.x - x, obstacle.z - z) < obstacle.radius + 3.9)) continue;
          const group = new THREE.Group();
          group.name = 'infantry cover';
          group.position.set(x, y, z);
          const face = new THREE.Mesh(shell, sandbagMat);
          face.position.y = 0.56;
          const top = new THREE.Mesh(cap, sandbagMat);
          top.position.y = 1.12;
          const base = new THREE.Mesh(toe, trimMat);
          base.position.y = 0.06;
          for (const mesh of [face, top, base]) {
            mesh.castShadow = mesh.receiveShadow = true;
            group.add(mesh);
          }
          this.group.add(group);
          const obstacle = { x, z, baseY: y - 0.1, height: 1.48, radius: 2.5, halfWidth: 2.45, halfDepth: 0.55,
            kind: 'wall', surface: 'dirt', hp: 210, maxHp: 210, mesh: group, alive: true };
          this.obstacles.push(obstacle);
          this.fightCover.push(obstacle);
          break;
        }
      }
    }
    if (!this.fightCover.length) {
      shell.dispose();
      cap.dispose();
      toe.dispose();
    }
  }

  /**
   * Adds 500+ grass/bush clumps & 180 scattered stones in just 2 InstancedMesh draw calls
   * so hillsides & riverbanks look rich and grounded with zero FPS cost!
   */
  _buildInstancedFoliage() {
    let seed = 8821 + this.mapDef.id.length * 41;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const dummy = new THREE.Object3D();
    const waterY = this.getWaterLevel();
    const bz = this.mapDef.baseZ || 146;

    // 1. Grass tufts / desert shrubs / shoreline reeds (1 draw call!)
    const bushCount = 520;
    const bushGeo = groundTuft();
    const bushMat = new THREE.MeshStandardMaterial({
      color: this.mapDef.colors.leafAlt || this.mapDef.colors.leaf,
      roughness: 0.92,
      side: THREE.DoubleSide,
    });
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
    let placed = 0;
    for (let attempt = 0; attempt < bushCount * 2 && placed < bushCount; attempt++) {
      const x = (rand() * 2 - 1) * (this.halfSize - 18);
      const z = (rand() * 2 - 1) * (this.halfSize - 18);
      if (this._inAirfield(x, z) || this._nearConquestPoint(x, z) || this._structureAt(x, z, 4)) continue;
      if (Math.hypot(x, z + bz) < 28 || Math.hypot(x, z - bz) < 28) continue;
      const y = this.getHeight(x, z);
      if (waterY !== null && y < waterY + 0.15) continue;

      dummy.position.set(x, y - 0.025, z);
      dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25);
      const s = 0.65 + rand() * 1.15;
      dummy.scale.set(s * 1.25, s * (0.7 + rand() * 0.6), s * 1.25);
      dummy.updateMatrix();
      bushes.setMatrixAt(placed++, dummy.matrix);
    }
    bushes.count = placed;
    bushes.instanceMatrix.needsUpdate = true;
    this._bushMesh = bushes;
    this._maxBushes = placed;
    this.group.add(bushes);

    // 2. Small ground stones & riverbank rocks (1 draw call!)
    const stoneCount = 190;
    const stoneGeo = new THREE.DodecahedronGeometry(0.55, 0);
    const stoneMat = new THREE.MeshStandardMaterial({
      color: this.mapDef.colors.rock,
      map: getRockTexture(),
      roughness: 0.94,
      flatShading: true,
    });
    const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, stoneCount);
    let sPlaced = 0;
    for (let attempt = 0; attempt < stoneCount * 2 && sPlaced < stoneCount; attempt++) {
      const x = (rand() * 2 - 1) * (this.halfSize - 16);
      const z = (rand() * 2 - 1) * (this.halfSize - 16);
      if (this._inAirfield(x, z) || this._nearConquestPoint(x, z) || this._structureAt(x, z, 4)) continue;
      if (Math.hypot(x, z + bz) < 24 || Math.hypot(x, z - bz) < 24) continue;
      const y = this.getHeight(x, z);
      if (waterY !== null && y < waterY - 0.3) continue;

      dummy.position.set(x, y + 0.12, z);
      dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      const s = 0.5 + rand() * 1.15;
      dummy.scale.set(s * 1.3, s * 0.6, s);
      dummy.updateMatrix();
      stones.setMatrixAt(sPlaced++, dummy.matrix);
    }
    stones.count = sPlaced;
    stones.instanceMatrix.needsUpdate = true;
    this._stoneMesh = stones;
    this._maxStones = sPlaced;
    this.group.add(stones);
  }

  setFoliageDensity(level = 'high') {
    const mult = level === 'off' ? 0 : level === 'low' ? 0.25 : level === 'medium' ? 0.6 : 1.0;
    if (this._bushMesh) {
      this._bushMesh.count = Math.round(this._maxBushes * mult);
      this._bushMesh.visible = this._bushMesh.count > 0;
    }
    if (this._stoneMesh) {
      this._stoneMesh.count = Math.round(this._maxStones * mult);
      this._stoneMesh.visible = this._stoneMesh.count > 0;
    }
  }

  dispose() {
    this.scene.remove(this.group);
    const geometries = new Set();
    const materials = new Set();
    this.group.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) materials.add(object.material);
      if (object.isInstancedMesh) object.dispose();
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    this._waterMesh?.material.map.dispose();
    this._skyTexture?.dispose();
  }
}
