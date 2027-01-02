import { buildCarrier, carrierFloor, carrierCeiling } from './HelicopterCarrier.js';
import { CarrierNavigation } from './CarrierNavigation.js';
import { flatten } from './RigidParts.js';
import { buildVents, SeaIce } from './GlacierOutpost.js';
import { buildSaltMine, MINE_CEILING, saltFinish } from './SaltMine.js';
import { buildBackdrop } from './Backdrop.js';
import { Undergrowth } from './Undergrowth.js';
import { dressMap } from './Dressings.js';
import { CraterField } from './CraterField.js';
import { blastDamageFactor } from '../entities/Blast.js';
import * as THREE from '#three';
import { getMap, noise2D } from '../registries/maps.js';
import { resolveAtmosphere } from './Atmosphere.js';
import { batchRigidParts, combine, mergeInstances } from './RigidParts.js';
import { galleryHeight } from './Landmarks.js';
import { Airfield } from './Airfield.js';
import { Architecture, stripSkin } from './Architecture.js';
import { cutTrenches, addFieldStructures, gradeBattlefield, initializeBattlefield } from './Battlefields.js';
import { InfantryNavigation } from './InfantryNavigation.js';
import { fieldSign, finishCanvas, finishRandom, surfaceBump, surfaceFinish, worldFinish } from './SurfaceFinish.js';
import { airTime, detailGround, GrassField, landscapeMaps, skyMaterial, waterMaterial } from './Landscape.js';
import { bambooCanopy, bambooCulms, boulderShape, CROWNS, crownCanopy, foliageMaterial, limb, palmCrown, pineCanopy } from './FoliageGeometry.js';
import {
  getWoodCrateTexture,
  getConcreteTexture,
  getSandbagTexture,
  getRockTexture,
  getBarkTexture,
  getMilitaryMetalTextures,
} from './Textures.js';

const TERRAIN_SEGMENTS = 360;
const SKY_CACHE = new Map();

// Rotate and warp the sample axes so small gullies follow the broad ridges.
// Apply relief before grading roads, buildings and runways.
function relief(x, z) {
  const u = (x * 0.8 + z * 0.6) / 23;
  const v = (z * 0.8 - x * 0.6) / 23;
  const bend = noise2D(u * 0.62, v * 0.62);
  const ridge = 1 - Math.abs(2 * noise2D(u + bend, v * 1.6 - bend) - 1);
  return (ridge * ridge - 0.44) * 2.8 + (noise2D(u * 2.7, v * 2.7) - 0.5) * 1.12;
}

/**
 * Large textured rolling terrain with:
 * - Procedural ground detail CanvasTexture + slope-aware vertex shading
 * - Gradient sky dome
 * - Rich cover, 100+ trees/props, sandbags, barrels, crates, bunkers, boulders
 * - Full DESTRUCTIBLE PROPS system (crates/barrels shatter easily, trees snap,
 *   sandbags crumble, boulders have high HP!)
 */
export class Terrain {
  constructor(scene, mapId = 'rolling_hills', { conquest = false, headless = false, timeOfDay = 'auto', weather = 'auto' } = {}) {
    this.scene = scene;
    this.mapDef = getMap(mapId);
    this.atmosphere = resolveAtmosphere(this.mapDef, timeOfDay, weather);
    this.headless = headless;
    this.halfSize = this.mapDef.halfSize || 200;
    const bz = this.mapDef.baseZ || 146;
    this.blueBase = new THREE.Vector3(0, 0, -bz);
    this.redBase = new THREE.Vector3(0, 0, bz);
    this.obstacles = [];
    this.hulks = [];
    this._hulkMat = null;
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
    if (this.mapDef.carrier) {
      this.craters = new CraterField(this, TERRAIN_SEGMENTS);
      this._waterMesh = null;
      if (!headless) {
        this._buildSkyDome();
        const stride = 513;
        const depths = new Float32Array(stride * stride);
        for (let j = 0; j < stride; j++) for (let i = 0; i < stride; i++) {
          const x = this.halfSize * (2*i/(stride-1)-1), z = this.halfSize * (2*j/(stride-1)-1);
          depths[j*stride+i] = this.mapDef.seabed(x, z);
        }
        const heightMap = new THREE.DataTexture(depths, stride, stride, THREE.RedFormat, THREE.FloatType);
        heightMap.needsUpdate = true;
        this.landscape = { stride, heightMap };
        this._buildWaterPlane();
      }
      buildCarrier(this, conquest);
      this._rebuildObstacleGrid();
      this.navigation = new CarrierNavigation(this);
      return;
    }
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
    // Scatter shelters deterministically so network clients share obstacle IDs.
    let seed = [...this.mapDef.id].reduce((s, c) => s * 31 + c.charCodeAt(0) | 0, 17);
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    for (const field of this.airfieldList) for (const side of [-1, 1]) for (const near of [true, false]) {
      for (let attempt = 0; attempt < 36; attempt++) {
        const x = side * (near ? 30 + random() * 23 : 48 + random() * 94);
        const z = field.z + field.facing * (near ? 27 + random() * 5 : 80 + random() * (bz - 95));
        const y = near ? field.y : this.mapDef.getHeight(x, z);
        if (y < (this.mapDef.waterLevel ?? -Infinity) + 1.6 ||
            Math.abs(this.mapDef.riverCenterX(z) - x) < (near ? 19 : 28) ||
            Math.abs(this.groundLaneX(z) - x) < 24 ||
            this.trenches.some(t => Math.abs(t.x - x) < 25 && Math.abs(t.z - z) < 12) ||
            this.structureSites.some(s => Math.abs(s.x - x) < s.w / 2 + 18 && Math.abs(s.z - z) < s.d / 2 + 18) ||
            this.conquestPoints.some(p => Math.hypot(p.x - x, p.z - z) < 24)) continue;
        this.structureSites.push({ plan: 'shelter', name: 'Drone bunker', x, z, y,
          w: 10, d: 7, facing: field.facing, doors: [], boxes: [] });
        break;
      }
    }

    this.ridgeHoles = (this.mapDef.ridgeHoles ?? []).map(([x,z]) =>
      new THREE.Vector3(x*this.mapDef.scale, 0, z*this.mapDef.scale));
    this.foxholes = [];
    if (!this.mapDef.underground) {
      // Survey both flanks in successive strips from one base to the other.
      for (let strip = -2; strip <= 2; strip++) for (const side of [-1, 1]) {
        for (let attempt = 0; attempt < 64; attempt++) {
          const x = side * (22 + random() * (this.halfSize * .69 - 22));
          const z = (strip + random() * .7 - .35) * bz * .36;
          const clear = [-16, 0, 16].every(dx => {
            const tx = x + dx;
            return this.mapDef.getHeight(tx, z) > (this.getWaterLevel() ?? -Infinity) + 2.4 &&
              !this._inVehicleMobilityArea(tx, z, 5) && !this._structureAt(tx, z, 18) &&
              !this._inTrench(tx, z) && !this.conquestPoints.some(p => Math.hypot(tx - p.x, z - p.z) < 15);
          });
          if (!clear) continue;
          this.trenches.push({ x, z, facing: side });
          this.foxholes.push({ x, z: z + side * 7 });
          break;
        }
      }
    }
    this.fightingPositions = [
      ...this.ridgeHoles.map(p => Object.assign(p, {ridge:true})),
      ...this.foxholes.map(({x,z}) => new THREE.Vector3(x,0,z)),
    ];
    // The client and server sample the same two triangles as the rendered
    // ground. Cache vertices lazily so headless matches only grade used cells.
    this._heights = new Float32Array((TERRAIN_SEGMENTS + 1) ** 2).fill(NaN);
    this.craters = new CraterField(this, TERRAIN_SEGMENTS);
    this.blueBase.y = this.getHeight(this.blueBase.x, this.blueBase.z);
    this.redBase.y = this.getHeight(this.redBase.x, this.redBase.z);

    this._waterMesh = null;
    if (!headless) {
      if (!this.mapDef.underground) this._buildSkyDome();
      this._buildTerrainMesh();
      this._buildWaterPlane();
    }
    if (this.mapDef.breakableIce) this.seaIce = new SeaIce(this);
    this.architecture = headless ? null : new Architecture(this);
    this._buildBases();
    if (this.mapDef.underground) buildSaltMine(this);
    else for (const airfield of this.airfieldList) airfield.build(this);
    this._standaloneWalls = this.obstacles.filter(obstacle => obstacle.halfWidth !== undefined);
    addFieldStructures(this);
    if (this.seaIce) buildVents(this);
    this._buildCoverAndProps();
    dressMap(this);
    if (!headless) {
      this.architecture.finish();
      this._batchTrees();
      this._mergeStructures();
      if (!this.mapDef.underground) this._buildInstancedFoliage();
    }
    for (const ob of [...this.obstacles, ...(this.scenery ?? [])]) {
      if (!ob.mesh || ob.fixed || ob.halfWidth !== undefined || ob.structureInstance) continue;
      const offset = ob.mesh.position.y - ob.baseY;
      this.craters.anchor(ob.x, ob.z, y => {
        if (!ob.alive) return;
        ob.baseY = y;
        ob.mesh.position.y = y + offset;
        if (ob.treeParts) this._updateTreeInstances(ob);
      });
    }
    this._rebuildObstacleGrid();
    this.navigation = new InfantryNavigation(this);
  }

  _gridKey(cx, cz) {
    return `${cx},${cz}`;
  }

  _indexObstacle(ob) {
    const cs = this._cellSize;
    const turned = ob.bank !== undefined;
    const extentX = (turned ? ob.radius : ob.halfWidth ?? ob.radius) + 3.2;
    const extentZ = (turned ? ob.radius : ob.halfDepth ?? ob.radius) + 3.2;
    if (turned) this.hasBanks = true;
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

  // Soldiers may now walk where this stood, or have to go around it.
  _forgetRoutes({ x, z, radius = 0, halfWidth = radius, halfDepth = radius }) {
    this.navigation?.clearCache(x, z, Math.max(radius, halfWidth, halfDepth) + 2);
  }

  _rebuildObstacleGrid() {
    this._obstacleGrid.clear();
    this.navigation?.clearCache();
    for (let i = 0; i < this.obstacles.length; i++) {
      const ob = this.obstacles[i];
      if (!ob.alive) continue;
      this._indexObstacle(ob);
    }
  }

  getWaterLevel() {
    return this.mapDef.waterLevel !== undefined ? this.mapDef.waterLevel : null;
  }

  update(dt) {
    this.landmarkMotion?.(dt);
    if (this.groundMesh) airTime.value += dt;
    for (const pool of this.pools ?? []) pool.uniforms.time.value += dt;
    if (this._waterMesh) this._waterMesh.material.uniforms.time.value += dt;
    if (this.sky) this.sky.material.uniforms.time.value += dt;
  }

  _vertexHeight(ix, iz) {
    const index = iz * (TERRAIN_SEGMENTS + 1) + ix;
    const old = this._heights[index];
    if (!Number.isNaN(old)) return old;
    const spacing = this.halfSize * 2 / TERRAIN_SEGMENTS;
    this._heights[index] = this._grade(ix * spacing - this.halfSize, iz * spacing - this.halfSize);
    return this._heights[index];
  }

  /** Painted soil colour at a point, before texture and light. */
  getGroundColor(x, z, out) {
    const color = this.groundMesh?.geometry.attributes.color;
    if (!color) return null;
    const i = THREE.MathUtils.clamp(Math.round((x + this.halfSize) / this.craters.step), 0, TERRAIN_SEGMENTS);
    const j = THREE.MathUtils.clamp(Math.round((z + this.halfSize) / this.craters.step), 0, TERRAIN_SEGMENTS);
    return out.fromBufferAttribute(color, j * (TERRAIN_SEGMENTS + 1) + i);
  }

  // Cosmetic soil compression only. Keep physics and network height samples stable.
  wearTrack(x, z) {
    const attr = this.groundMesh?.geometry.attributes;
    if (!attr || this.getSurfaceAt({ x, z }) === 'concrete') return;
    const step = this.craters.step;
    const i = Math.round((x + this.halfSize) / step);
    const j = Math.round((z + this.halfSize) / step);
    const k = j * (TERRAIN_SEGMENTS + 1) + i;
    if (i < 0 || j < 0 || i > TERRAIN_SEGMENTS || j > TERRAIN_SEGMENTS) return;
    const y = attr.position.getY(k);
    if (y <= this._heights[k] - .065) return;
    if (this.landscape) {
      // Crushed grass thins out with each pass.
      this.landscape.tintMap.image.data[k * 4 + 3] *= .4;
      this.landscape.tintMap.needsUpdate = true;
    }
    attr.position.setY(k, y - .024);
    const color = attr.color;
    color.setXYZ(k, color.getX(k) * .89, color.getY(k) * .82, color.getZ(k) * .8);
    for (const buffer of [attr.position, color]) {
      buffer.addUpdateRange(k * 3, 3);
      buffer.needsUpdate = true;
    }
  }

  /** Decks are flat, whatever the height of the hull or seabed beneath them. */
  isDeck(x, z) {
    return Boolean(this.mapDef.onDeck?.(x, z));
  }

  getVehicleHeight(x, z) {
    return this.mapDef.vehicleHeight?.(x, z) ?? this.getHeight(x, z);
  }

  getHeight(x, z) {
    if (this.mapDef.carrier) return this.mapDef.getHeight(x, z);
    if (this.seaIce?.supports(x, z)) return this.seaIce.surface;
    const factor = TERRAIN_SEGMENTS / (2 * this.halfSize);
    const u = (x + this.halfSize) * factor, v = (z + this.halfSize) * factor;
    const i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || j < 0 || i >= TERRAIN_SEGMENTS || j >= TERRAIN_SEGMENTS) return this._grade(x, z);
    const fx = u - i, fz = v - j;
    const slot = this.craters.slots[j * TERRAIN_SEGMENTS + i];
    if (slot) return this.craters.height(slot, fx, fz);
    const b = this._vertexHeight(i + 1, j), c = this._vertexHeight(i, j + 1);
    if (fx + fz <= 1) {
      const a = this._vertexHeight(i, j);
      return a + (b - a) * fx + (c - a) * fz;
    }
    const d = this._vertexHeight(i + 1, j + 1);
    return d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  _grade(x, z) {
    let height = this.mapDef.getHeight(x, z);
    const water = this.getWaterLevel();
    if (this.battlefield) {
      const base = Math.abs(z) - this.mapDef.baseZ;
      const inland = THREE.MathUtils.smoothstep(height - (water ?? -10), 0.4, 4.5);
      const strength = inland * THREE.MathUtils.smoothstep(x * x + base * base, 500, 1750);
      height = gradeBattlefield(this, x, z, height + strength * relief(x, z));
      // Flatten the tank hardstand independently from the route slope.
      const pad = Math.max(Math.abs(x) - 3.2, Math.abs(base + 12) - 4.2);
      if (pad < 5) {
        const level = z < 0 ? this.airfields.blue.y : this.airfields.red.y;
        height = THREE.MathUtils.lerp(level, height, THREE.MathUtils.smoothstep(pad, 1.6, 5));
      }
      // Keep the flag pad dry and flush even where a river passes the base.
      if (x * x + base * base < 90) {
        const level = (z < 0 ? this.airfields.blue : this.airfields.red).y;
        height = THREE.MathUtils.lerp(level, height,
          THREE.MathUtils.smoothstep(x * x + base * base, 34, 90));
      }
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
    for (const hole of this.foxholes) {
      if (Math.abs(hole.x - x) > 5 || Math.abs(hole.z - z) > 5) continue;
      const depth = 1.65 * (1 - THREE.MathUtils.smoothstep(Math.hypot(x - hole.x, z - hole.z), 2, 5));
      height -= Math.min(depth, Math.max(0, height - (water ?? -Infinity) - .4));
    }
    return cutTrenches(this, x, z, height, water);
  }

  groundLaneX(z) {
    for (let i = 1; i < this.groundRoute.length; i++) {
      const from = this.groundRoute[i - 1];
      const to = this.groundRoute[i];
      if (z >= from.z && z <= to.z) return THREE.MathUtils.lerp(from.x, to.x, (z - from.z) / (to.z - from.z));
    }
    return null;
  }

  // Keep the tank corridor open even at a bend. Move nearby walls to the
  // closer shoulder, then apply the usual slope, building and water checks.
  _coverX(x, z) {
    const lane = this.groundLaneX(z);
    if (lane === null || Math.abs(x - lane) >= 7.5) return x;
    return lane + (x < lane ? -7.5 : 7.5);
  }

  _inTrench(x, z) {
    if (this.mapDef.inTrench?.(x, z)) return true;
    return this.trenches.some(line => {
      const u = (z - line.z) * line.facing;
      return Math.abs(line.x - x) < 23 && u > -8 && u < (line.plan === 'armory' ? 20 : 8);
    });
  }

  _inVehicleMobilityArea(x, z, extraClearance = 5.5) {
    if (this._inAirfield(x, z)) return true;
    const bz = this.mapDef.baseZ || 146;
    if (Math.hypot(x, z + bz) < 40 || Math.hypot(x, z - bz) < 40) return true;
    const lane = this.groundLaneX(z);
    if (lane !== null && Math.abs(x - lane) < 6.5 + extraClearance) return true;
    // Check main armor road (route 0) and vehicle flank corridor (route 1)
    const vehicleRoutes = this.travelRoutes.slice(0, 2);
    for (const [route, width] of vehicleRoutes) {
      const limit = width + extraClearance;
      for (let i = 1; i < route.length; i++) {
        const [ax, az] = route[i - 1], [bx, bz2] = route[i];
        if (z < Math.min(az, bz2) - limit || z > Math.max(az, bz2) + limit ||
            x < Math.min(ax, bx) - limit || x > Math.max(ax, bx) + limit) continue;
        const dx = bx - ax, dz = bz2 - az;
        const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const dist = Math.hypot(x - ax - t * dx, z - az - t * dz);
        if (dist < limit) return true;
      }
    }
    return false;
  }

  _structureAt(x, z, extra = 0) {
    return this.structureSites.find((site) =>
      Math.abs(site.x - x) <= site.w / 2 + extra && Math.abs(site.z - z) <= site.d / 2 + extra);
  }

  getStandingHeight(x, z, previousY = -Infinity) {
    if (this.mapDef.carrier) return carrierFloor(this, x, z, previousY);
    const terrain = this.hasBanks ? this._bankHeight(x, z, previousY) : this.getHeight(x, z);
    const site = this._structureAt(x, z, 0.43);
    if (!site) {
      for (const field of this.airfieldList) {
        const roof = field.hangarRoof;
        if (roof?.alive && previousY >= roof.baseY + .12 &&
            Math.abs(roof.x - x) <= roof.halfWidth && Math.abs(roof.z - z) <= roof.halfDepth) {
          return Math.max(terrain, roof.baseY + roof.height + roof.rise * (1 - ((x - roof.x) / roof.halfWidth) ** 2));
        }
      }
      return terrain;
    }
    if (site.plan === 'gallery') {
      const previous = site.roof.alive ? previousY - site.y : -Infinity;
      return Math.max(terrain, site.y + galleryHeight(x - site.x, z - site.z, previous));
    }
    let height = terrain;
    for (const slab of site.boxes) {
      if (!slab.alive || !slab.slab || slab.course) continue;
      const top = slab.baseY + slab.height;
      if (slab !== site.floor && previousY < slab.baseY + slab.height * 0.35) continue;
      if (Math.abs(x - slab.x) <= slab.halfWidth && Math.abs(z - slab.z) <= slab.halfDepth) {
        height = Math.max(height, top);
      }
    }
    if (site.pitch && site.roof.alive) {
      const { rise, hip } = site.pitch, run = site.w / 2 + .43;
      let inward = run - Math.abs(x - site.x);
      const end = site.d / 2 + .43 - Math.abs(z - site.z);
      if (hip) inward = Math.min(inward, end);
      const slope = site.y + 4.05 + rise * inward / run;
      if (inward >= 0 && end >= 0 && previousY >= slope - .7) height = Math.max(height, slope);
    }
    return height;
  }

  /** Ground including the earth packed behind trench walls, unless `feet` are below its top. */
  _bankHeight(x, z, feet) {
    let height = this.getHeight(x, z);
    for (const ob of this._obstacleGrid.get(this._gridKey(Math.floor(x / this._cellSize), Math.floor(z / this._cellSize))) ?? []) {
      if (ob.bank === undefined || !ob.alive) continue;
      const p = bankFrame(ob, x, z);
      if (Math.abs(p.x) > ob.halfWidth || Math.abs(p.z) > ob.halfDepth) continue;
      if (feet === -Infinity || feet >= p.top - BANK_STEP) height = Math.max(height, p.top);
    }
    return height;
  }

  getFootSupport(x, z, feet) {
    const floor = this.getStandingHeight(x, z, feet + .25);
    // On a deck edge use the character's current support until the foot
    // transfers its weight. Let the root fall first when walking off a ledge.
    return floor < feet - .35 ? feet : floor;
  }

  resolveFieldAircraft(aircraft, previousAltitude) {
    if (this.mapDef.carrier) return this.resolveObstacleCollision(aircraft.position, 2, aircraft.position.y, 3);
    const { position, velocity } = aircraft;
    const rotorRadius = 3;
    const site = this._structureAt(position.x, position.z, rotorRadius + 0.43);
    if (!site) return;
    const tower = site.tower;
    if (tower?.alive && position.y < tower.baseY + tower.height &&
        Math.abs(position.x - tower.x) < tower.halfWidth + rotorRadius &&
        Math.abs(position.z - tower.z) < tower.halfDepth + rotorRadius) {
      if (previousAltitude >= tower.baseY + tower.height) {
        position.y = tower.baseY + tower.height;
        velocity.y = Math.max(0, velocity.y);
      } else {
        this._resolveBoxCollision(position, rotorRadius, tower);
      }
    }
    const roof = site.roof.alive ? Math.max(site.y + 4.05, this.getStandingHeight(position.x, position.z, Infinity)) : site.y + 3.65;
    if (position.y >= roof) return;
    if (site.roof.alive && previousAltitude >= roof) {
      position.y = roof;
      velocity.y = Math.max(0, velocity.y);
      return;
    }
    if (!site.roof.alive && !site.boxes.some(box => box.alive && !box.slab)) return;
    const x = position.x;
    const z = position.z;
    this._resolveBoxCollision(position, rotorRadius, {
      x: site.x, z: site.z, halfWidth: site.w / 2 + 0.43, halfDepth: site.d / 2 + 0.43,
    });
    if (x !== position.x) velocity.x = 0;
    if (z !== position.z) velocity.z = 0;
  }

  isSheltered({ x, y, z }) {
    if (this.mapDef.carrier) return carrierCeiling(this, x, z, y, 0, 0) < Infinity;
    const site = this._structureAt(x, z);
    if (site?.roof.alive && y >= site.y && y < site.y + 3.65 && (site.plan !== 'gallery' || Math.abs(x - site.x) <= 5.5)) return true;
    return this.airfieldList.some((airfield) => airfield.isInsideHangar(x, y, z));
  }

  getArmoryRoom(team) {
    const targetName = team === 'blue' ? 'Blue Armory' : 'Red Armory';
    return this.structureSites.find((site) => site.plan === 'armory' && site.name === targetName) || null;
  }

  isInsideArmory(soldier) {
    if (!soldier) return false;
    const room = this.getArmoryRoom(soldier.team);
    if (!room || (this.mapDef.carrier && Math.abs(room.y - soldier.position.y) > 2.5)) return false;
    return Math.abs(soldier.position.x - room.x) <= room.w / 2 + 1.2 &&
      Math.abs(soldier.position.z - room.z) <= room.d / 2 + 1.2;
  }

  isAtSpawnBunker(soldier) {
    return this.isInsideArmory(soldier);
  }

  getSurfaceAt({ x, z }) {
    if (this.seaIce?.supports(x, z)) return 'ice';
    if (this.getHeight(x, z) < (this.getWaterLevel() ?? -Infinity)) return 'water';
    if (this.mapDef.carrier || this._structureAt(x, z) || this.airfieldList.some((field) => field.isPaved(x, z))) return 'concrete';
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

  resolveObstacleCollision(pos, entityRadius, entityY = null, bodyHeight = 0, previousY = entityY, infantry = false) {
    const cx = Math.floor(pos.x / this._cellSize);
    const cz = Math.floor(pos.z / this._cellSize);
    const bucket = this._obstacleGrid.get(this._gridKey(cx, cz));
    if (!bucket) return;
    for (const ob of bucket) {
      if (!ob.alive) continue;
      if (ob.course && infantry) continue;
      if (ob.bank !== undefined) {
        // Tracks and wheels ride over a trench wall. Boots step onto its top or stop at its face.
        if (!infantry) continue;
        const p = bankFrame(ob, pos.x, pos.z);
        if (Math.max(entityY, previousY) >= p.top - BANK_STEP) continue;
        const { x, z } = p;
        this._resolveBoxCollision(p, entityRadius, { x: 0, z: 0, halfWidth: ob.halfWidth, halfDepth: ob.halfDepth });
        pos.x += (p.x - x) * ob.cos + (p.z - z) * ob.sin;
        pos.z += (p.z - z) * ob.cos - (p.x - x) * ob.sin;
        continue;
      }
      if (ob.slab) {
        // Roof edges have thickness. A soldier walking into the side of
        // a raised platform cannot move through it with their head or chest.
        if (infantry && !ob.fixed && previousY < ob.baseY + ob.height - .32 &&
            previousY + bodyHeight > ob.baseY && entityY + bodyHeight > ob.baseY) {
          this._resolveBoxCollision(pos, entityRadius, ob);
        }
        continue;
      }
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
    if (this.mapDef.carrier) return carrierCeiling(this, x, z, feet, radius, bodyHeight);
    const site = this._structureAt(x, z, radius + 0.45);
    let ceiling = this.mapDef.underground && feet < MINE_CEILING ? MINE_CEILING : Infinity;
    if (!site) {
      for (const field of this.airfieldList) {
        const roof = field.hangarRoof;
        if (roof?.alive && roof.baseY >= feet + bodyHeight - .01 &&
            Math.abs(roof.x - x) < roof.halfWidth + radius &&
            Math.abs(roof.z - z) < roof.halfDepth + radius) ceiling = Math.min(ceiling, roof.baseY);
      }
      return ceiling;
    }
    for (const ob of site.boxes) {
      if (!ob.alive || ob.baseY < feet + bodyHeight - 0.01 || ob.baseY >= ceiling) continue;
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
      if (obstacle.bank !== undefined) {
        const p = bankFrame(obstacle, x, z);
        if (y < p.top - BANK_STEP && Math.abs(p.x) < obstacle.halfWidth + radius && Math.abs(p.z) < obstacle.halfDepth + radius) return true;
        continue;
      }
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

  // `openMesh` lets the query pass through chain-link, as shots and sight do.
  findHitObstacle(point, clearance = 0, openMesh = false, without = null) {
    const cx = Math.floor(point.x / this._cellSize);
    const cz = Math.floor(point.z / this._cellSize);
    const bucket = this._obstacleGrid.get(this._gridKey(cx, cz));
    if (!bucket) return null;
    for (let i = 0; i < bucket.length; i++) {
      const ob = bucket[i];
      if (!ob.alive || (openMesh && ob.seeThrough) || isPartOf(ob, without)) continue;
      if (point.y < ob.baseY - clearance || point.y > ob.baseY + ob.height + clearance) continue;
      if (ob.bank !== undefined) {
        if (clearance > 1) continue; // A vehicle looking for room drives over it.
        const p = bankFrame(ob, point.x, point.z);
        if (point.y <= p.top + clearance && Math.abs(p.x) <= ob.halfWidth + clearance && Math.abs(p.z) <= ob.halfDepth + clearance) return ob;
        continue;
      }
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

  // `without` leaves out a roof that a shell has already gone through.
  traceStructures(origin, direction, distance, clearance = 0, openMesh = true, without = null) {
    const ray = this._structureRay.set(origin, direction);
    let nearest = distance;
    let hit = null;
    const test = (obstacle) => {
      if (!obstacle.alive || (openMesh && obstacle.seeThrough) || isPartOf(obstacle, without)) return;
      const bounds = this._expandedBounds;
      if (obstacle.bounds) bounds.copy(obstacle.bounds);
      else {
        bounds.min.set(obstacle.x - obstacle.halfWidth, obstacle.baseY, obstacle.z - obstacle.halfDepth);
        bounds.max.set(obstacle.x + obstacle.halfWidth, obstacle.baseY + obstacle.height, obstacle.z + obstacle.halfDepth);
      }
      bounds.expandByScalar(clearance);
      const point = ray.intersectBox(bounds, this._structureHit);
      if (!point) return;
      const along = bounds.containsPoint(origin) ? 0 : origin.distanceTo(point);
      if (along <= nearest) {
        nearest = along;
        hit = obstacle;
      }
    };
    for (const site of this.traceGroups ?? this.structureSites) {
      const bounds = this._expandedBounds.copy(site.bounds).expandByScalar(clearance);
      if (!bounds.containsPoint(origin)) {
        const point = ray.intersectBox(bounds, this._structureHit);
        if (!point || origin.distanceToSquared(point) > nearest * nearest) continue;
      }
      for (const obstacle of site.boxes) test(obstacle);
    }
    for (const obstacle of this._standaloneWalls) test(obstacle);
    return hit ? { distance: nearest, obstacle: hit } : null;
  }

  structureBetween(start, end, clearance = 0, without = null) {
    const direction = this._structureDirection.subVectors(end, start);
    const distance = direction.length();
    return distance > 0 ? this.traceStructures(start, direction.divideScalar(distance), distance, clearance, true, without) : null;
  }

  hasLineOfSight(start, end) {
    const direction = this._structureDirection.subVectors(end, start);
    const distance = direction.length();
    return distance === 0 || !this.traceCover(start, direction.divideScalar(distance), distance);
  }

  traceCover(origin, direction, distance, { step = 1.5, nearStep = 0.25, clearance = 0, openMesh = true, without = null } = {}) {
    const structureHit = this.traceStructures(origin, direction, distance, clearance, openMesh, without);
    const roof = this.mapDef.underground && direction.y > 0
      ? Math.max(0, (MINE_CEILING - origin.y - clearance) / direction.y) : Infinity;
    const structure = roof <= (structureHit?.distance ?? distance)
      ? { distance: roof, obstacle: null } : structureHit;
    const limit = structure?.distance ?? distance;
    for (let along = 0; ;) {
      const p = this._tracePoint.copy(origin).addScaledVector(direction, along);
      const obstacle = this.findHitObstacle(p, clearance, openMesh, without);
      const gap = p.y - this.getHeight(p.x, p.z) - clearance;
      if (obstacle || gap <= 0) return { distance: along, obstacle };
      if (along >= limit) return structure;
      let stride = along < 8 ? nearStep : step;
      // A distant shot can otherwise step straight over a narrow raised lip.
      if (stride > .25 && gap < 3 && this.craters.revision) {
        const i = Math.floor((p.x + this.halfSize) / this.craters.step);
        const j = Math.floor((p.z + this.halfSize) / this.craters.step);
        if (this.craters.slots[j * TERRAIN_SEGMENTS + i]) stride = .2;
      }
      along = Math.min(limit, along + stride);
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
    // The raised part of a roof is the roof: hits anywhere wear down the same health.
    ob = ob?.raisedOn ?? ob;
    if (!ob || !ob.alive || ob.fixed) return;
    ob.hp = Math.max(0, ob.hp - damage);

    // Impact chips/sparks
    const chipColor =
      ob.kind === 'rock' || ob.kind === 'wall'
        ? 0x94a3b8
        : ob.kind === 'hulk'
          ? 0xf59e0b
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
      const wobble = ob.kind === 'rock' || ob.kind === 'wall' || ob.kind === 'hulk' ? 0.045 : 0.12;
      ob.mesh.rotation.z = (ob.baseRoll || 0) + Math.sin(ob.hp * 0.7) * dmgFrac * wobble;
      if (ob.treeParts) this._updateTreeInstances(ob);
    }

    if (ob.hp <= 0) {
      ob.alive = false;
      this._forgetRoutes(ob);
      if (ob.treeParts) this._updateTreeInstances(ob);
      if (ob.structureInstance) {
        const { mesh, index } = ob.structureInstance;
        mesh.setMatrixAt(index, new THREE.Matrix4().makeScale(0, 0, 0));
        mesh.instanceMatrix.needsUpdate = true;
      }
      if (ob.skin) stripSkin(ob);
      for (const { mesh, index } of ob.trimInstances ?? []) {
        mesh.setMatrixAt(index, new THREE.Matrix4().makeScale(0, 0, 0));
        mesh.instanceMatrix.needsUpdate = true;
      }
      for (const part of ob.dependents ?? []) {
        part.raisedOn = null;
        this.damageObstacle(part, part.hp);
      }
      const center = new THREE.Vector3(ob.x, ob.baseY + ob.height * 0.45, ob.z);
      if (ob.mesh) ob.mesh.visible = false;

      if (engine) {
        if (ob.kind === 'barrel') {
          // Explosive fuel barrel chain blast!
          this.craters.dig(center, 7.5);
          engine.effects.spawnExplosion(center, 7.5, 0xf97316);
          engine.sound.playWorldExplosion(center, 7.6);
          // Hurt nearby soldiers & props
          for (const s of engine.soldiers) {
            if (!s.alive) continue;
            const d = s.position.distanceTo(center);
            if (d < 8.5) {
              const f = 1 - d / 8.5;
              const kb = s.position.clone().sub(center).normalize().multiplyScalar(12 * f);
              kb.y = 7 * f;
              s.takeDamage(78 * blastDamageFactor(f), attacker, 'Fuel Barrel', kb, engine);
            }
          }
        } else if (ob.kind === 'hulk') {
          engine.effects.spawnExplosion(center, 6.2, 0xf97316);
          engine.sound.playWorldExplosion(center, 6.2);
          this._removeHulk(ob);
        } else {
          engine.effects.spawnImpact(center, chipColor, ob.kind === 'rock' ? 16 : 12);
          engine.sound.playWorldBreak(ob.kind, center, 0.38);
        }
      } else if (ob.kind === 'hulk') {
        this._removeHulk(ob);
      }
    }
  }

  getHulkMaterial() {
    return this._hulkMat ??= new THREE.MeshStandardMaterial({
      color: 0x22201e,
      roughness: 0.94,
      metalness: 0.38,
      emissive: 0x3b1204,
      emissiveIntensity: 0.32,
    });
  }

  /**
   * Leaves a charred, smoking destructible wreck hulk on the battlefield when a vehicle is destroyed.
   * Hulks act as hard cover and can be shattered completely by shooting/blasting them further!
   */
  spawnVehicleHulk(vehicle, _engine) {
    if (!vehicle || !vehicle.mesh) return null;
    const MAX_HULKS = 12;
    while (this.hulks.length >= MAX_HULKS) {
      this._removeHulk(this.hulks[0]);
    }

    this.getHulkMaterial();
    const x = vehicle.position.x;
    const z = vehicle.position.z;
    const waterY = this.getWaterLevel();
    let groundY = this.getVehicleHeight(x, z);
    if (vehicle.type === 'gunboat' && waterY !== null) {
      groundY = Math.max(this.getHeight(x, z), waterY - 0.55);
    }

    const hulkGroup = new THREE.Group();
    hulkGroup.name = `${vehicle.type}_hulk`;
    hulkGroup.userData.isHulk = true;
    hulkGroup.position.set(x, groundY + (vehicle.type === 'helicopter' ? 0.12 : 0.02), z);

    // Clone visual silhouette (skipping InstancedMesh/Sprite/flag mounts) with scorched metal material.
    // For crashed helicopters on the ground, replace intact blades & minigun with heat-wilted wreckage!
    const isHeli = vehicle.type === 'helicopter';
    const cloneParts = (src, dst) => {
      for (const child of src.children) {
        if (!child.visible || child.isSprite || child.isInstancedMesh || child.isSkinnedMesh) continue;
        if (child === vehicle.healthBar || child === vehicle.flagMount) continue;
        if (isHeli && (child === vehicle.mainRotor || child === vehicle.tailRotor || child === vehicle.minigunBarrel)) continue;
        let copy;
        if (child.isMesh) {
          copy = new THREE.Mesh(child.geometry, this._hulkMat);
          copy.castShadow = true;
          copy.receiveShadow = true;
        } else {
          copy = new THREE.Group();
        }
        copy.position.copy(child.position);
        copy.quaternion.copy(child.quaternion);
        copy.scale.copy(child.scale);
        dst.add(copy);
        if (child.children?.length) cloneParts(child, copy);
      }
    };
    cloneParts(vehicle.mesh, hulkGroup);
    if (isHeli) {
      this._addWiltedHeliParts(hulkGroup, vehicle, this._hulkMat);
      hulkGroup.userData.wiltedHeliHulk = true;
    }
    // A wreck is one material that never animates. Draw it as one mesh.
    flatten(hulkGroup, this._hulkMat);

    const baseRoll = (vehicle.type === 'helicopter' ? 0.24 : 0.07) * (((Math.round(x + z) & 1) === 0) ? 1 : -1);
    const basePitch = vehicle.type === 'helicopter' ? -0.14 : 0.05;
    hulkGroup.rotation.order = 'YXZ';
    hulkGroup.rotation.set(basePitch, vehicle.yaw || 0, baseRoll);
    this.group.add(hulkGroup);

    const hpByType = { tank: 520, helicopter: 320, gunboat: 280, aa_truck: 260, jeep: 240 };
    const heightByType = { tank: 2.7, helicopter: 2.6, gunboat: 2.3, aa_truck: 2.5, jeep: 2.1 };
    const radiusByType = { tank: 2.85, helicopter: 2.7, gunboat: 2.65, aa_truck: 2.45, jeep: 2.3 };
    const hp = hpByType[vehicle.type] ?? 260;

    const ob = {
      x,
      z,
      baseY: groundY,
      height: heightByType[vehicle.type] ?? 2.3,
      radius: radiusByType[vehicle.type] ?? 2.4,
      kind: 'hulk',
      vehicleType: vehicle.type,
      wiltedHeliHulk: isHeli,
      surface: 'metal',
      hp,
      maxHp: hp,
      mesh: hulkGroup,
      baseRoll,
      smokeTimer: 0.2,
      alive: true,
    };
    this.obstacles.push(ob);
    this.hulks.push(ob);
    this._indexObstacle(ob);
    this._forgetRoutes(ob);
    return ob;
  }

  /**
   * Builds visibly heat-wilted, bent main rotor blades, crooked tail rotor, and a sagging
   * drooping chin minigun barrel for crashed helicopter hulks on the ground.
   */
  _addWiltedHeliParts(hulkGroup, vehicle, mat) {
    // 1. Wilted Main Rotor: central hub + two drooping, asymmetrically kinked blades curving down toward the dirt!
    const rotorRoot = new THREE.Group();
    if (vehicle.mainRotor) {
      rotorRoot.position.copy(vehicle.mainRotor.position);
      rotorRoot.rotation.y = vehicle.mainRotor.rotation.y;
    } else {
      rotorRoot.position.set(0, 3.19, -0.4);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.24, 12), mat);
    rotorRoot.add(hub);

    const bladeSegs = 5;
    const segLen = 1.12;
    for (const side of [-1, 1]) {
      let curX = side * 0.36;
      let curY = 0.0;
      let curZ = 0.0;
      // Each blade droops dramatically downward (more severe sag on blade +1, slight bent twist on -1)
      const droopScale = side > 0 ? 1.0 : 0.82;
      const sweepTwist = side > 0 ? 0.06 : -0.11;
      for (let i = 0; i < bladeSegs; i++) {
        const frac = (i + 0.5) / bladeSegs;
        const droopAngle = (0.14 + frac * frac * 0.78) * droopScale; // bends down from ~8° to ~52°!
        const nextX = curX + side * Math.cos(droopAngle) * segLen;
        const nextY = curY - Math.sin(droopAngle) * segLen;
        const nextZ = curZ + sweepTwist * segLen * frac;
        const seg = new THREE.Mesh(new THREE.BoxGeometry(segLen + 0.06, 0.065, 0.38), mat);
        seg.position.set((curX + nextX) * 0.5, (curY + nextY) * 0.5, (curZ + nextZ) * 0.5);
        seg.rotation.order = 'YXZ';
        seg.rotation.z = -side * droopAngle;
        seg.rotation.y = sweepTwist * frac * 0.8;
        seg.rotation.x = side * 0.14 * frac; // subtle heat-warp twist along chord
        rotorRoot.add(seg);
        curX = nextX;
        curY = nextY;
        curZ = nextZ;
      }
    }
    hulkGroup.add(rotorRoot);

    // 2. Wilted Tail Rotor: bent / kinked tail blades drooping outward & downward
    const tailRoot = new THREE.Group();
    if (vehicle.tailRotor) {
      tailRoot.position.copy(vehicle.tailRotor.position);
      tailRoot.rotation.x = vehicle.tailRotor.rotation.x;
    } else {
      tailRoot.position.set(0.22, 2.56, -7.35);
    }
    const tailHub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.14, 10).rotateZ(Math.PI / 2), mat);
    tailRoot.add(tailHub);
    for (const side of [-1, 1]) {
      const tb1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.52, 0.18), mat);
      tb1.position.set(0.04, side * 0.28, 0);
      tb1.rotation.z = side * -0.22;
      const tb2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.55, 0.17), mat);
      tb2.position.set(0.18, side * 0.72, -0.08);
      tb2.rotation.z = side * -0.68;
      tb2.rotation.x = side * 0.24;
      tailRoot.add(tb1, tb2);
    }
    hulkGroup.add(tailRoot);

    // 3. Wilted Chin Minigun Barrel: 6-barrel cluster curving / drooping sharply downward toward the ground!
    const gunRoot = new THREE.Group();
    if (vehicle.minigunBarrel) {
      gunRoot.position.copy(vehicle.minigunBarrel.position);
    } else {
      gunRoot.position.set(0, 0.57, 3.06);
    }
    const gunSegs = 4;
    const gunSegLen = 0.24;
    let gy = 0;
    let gz = 0;
    for (let s = 0; s < gunSegs; s++) {
      const frac = (s + 0.5) / gunSegs;
      const droopPitch = 0.16 + frac * frac * 0.74; // sags downward up to ~51° at muzzle tip!
      const ny = gy - Math.sin(droopPitch) * gunSegLen;
      const nz = gz + Math.cos(droopPitch) * gunSegLen;
      const segGroup = new THREE.Group();
      segGroup.position.set(0, (gy + ny) * 0.5, (gz + nz) * 0.5);
      segGroup.rotation.x = droopPitch;
      for (let b = 0; b < 6; b++) {
        const bx = Math.cos(b * Math.PI / 3) * 0.062;
        const by = Math.sin(b * Math.PI / 3) * 0.062;
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, gunSegLen + 0.02, 6).rotateX(Math.PI / 2), mat);
        tube.position.set(bx, by, 0);
        segGroup.add(tube);
      }
      if (s === 0 || s === 2 || s === 3) {
        const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.06, 10).rotateX(Math.PI / 2), mat);
        segGroup.add(clamp);
      }
      gunRoot.add(segGroup);
      gy = ny;
      gz = nz;
    }
    hulkGroup.add(gunRoot);
  }

  _removeHulk(ob) {
    if (!ob) return;
    ob.alive = false;
    ob.mesh?.removeFromParent();
    ob.mesh?.children[0]?.geometry.dispose();
    const idx = this.hulks.indexOf(ob);
    if (idx !== -1) this.hulks.splice(idx, 1);
    this._forgetRoutes(ob);
  }

  clearHulksNear(pos, radius = 5.5) {
    for (let i = this.hulks.length - 1; i >= 0; i--) {
      const h = this.hulks[i];
      if (Math.hypot(h.x - pos.x, h.z - pos.z) <= radius) {
        this._removeHulk(h);
      }
    }
  }

  updateHulks(dt, engine) {
    if (this.headless || !this.hulks.length || !engine?.effects) return;
    for (const h of this.hulks) {
      if (!h.alive) continue;
      h.smokeTimer -= dt;
      if (h.smokeTimer <= 0) {
        h.smokeTimer = 0.75 + Math.random() * 0.45;
        engine.effects.spawnVehicleDust(
          { x: h.x + (Math.random() - 0.5) * 1.2, y: h.baseY + h.height * 0.75, z: h.z + (Math.random() - 0.5) * 1.2 },
          1.15
        );
      }
    }
  }

  // Match the leading collision disc of the tank, including when reversing.
  // Only inspect the local grid bucket, and apply one speed penalty per impact.
  ramCover(x, y, z, speed, engine, driver) {
    const bucket = this._obstacleGrid.get(this._gridKey(Math.floor(x / this._cellSize), Math.floor(z / this._cellSize)));
    let smashed = null;
    for (const ob of bucket ?? []) {
      if (!ob.alive || ob.fixed || ob.slab || ob.bank !== undefined || ob.kind === 'rock' || ob.kind === 'hulk' ||
          ob.baseY > y + 2.75 || ob.baseY + ob.height < y + .18) continue;
      const heavy = ob.kind === 'wall' && ob.surface !== 'dirt' && ob.surface !== 'wood';
      if (heavy && speed < (ob.height > 2.75 ? 7 : 5)) continue;
      if (distanceToFootprint(ob, x, z) > 2) continue;
      this.damageObstacle(ob, ob.hp, null, engine, driver);
      if (heavy || !smashed) smashed = heavy ? 'heavy' : 'light';
    }
    return smashed;
  }

  damageObstaclesInRadius(center, radius, damage, engine, attacker = null, shell = false) {
    this.seaIce?.breakFromBlast(center, radius, damage, engine, shell);
    for (let i = 0; i < this.obstacles.length; i++) {
      const ob = this.obstacles[i];
      // One blast hurts a roof once, at its nearest point.
      if (!ob.alive || ob.raisedOn) continue;
      const dy = Math.max(0, ob.baseY - center.y, center.y - ob.baseY - (ob.crown ?? ob.height));
      // The shell's destructive core uses distance to the actual wall face.
      // Outside it, preserve the normal blast falloff for nearby structures.
      if (shell && !ob.fixed && !ob.slab && ob.kind !== 'rock' && dy <= 1.55 &&
          Math.hypot(distanceToFootprint(ob, center.x, center.z), dy) <= 1.55) {
        this.damageObstacle(ob, ob.hp, null, engine, attacker);
        continue;
      }
      const d = Math.hypot(ob.x - center.x, dy, ob.z - center.z);
      if (d <= radius + ob.radius) {
        const falloff = Math.max(0.3, 1 - d / (radius + ob.radius + 1));
        this.damageObstacle(
          ob,
          damage * blastDamageFactor(falloff) * 1.35,
          new THREE.Vector3(ob.x, ob.baseY + 1.0, ob.z),
          engine,
          attacker
        );
      }
    }
  }

  _buildSkyDome() {
    const def = this.mapDef;
    const atmo = this.atmosphere;
    const skyKey = `${def.groundStyle || 'loam'}|${atmo.timeOfDay}|${atmo.weather}|${atmo.skyTop}|${atmo.skyHorizon}`;
    let skyTex = SKY_CACHE.get(skyKey);
    if (!skyTex) {
      skyTex = finishCanvas(1024, 512, (ctx, width, height) => {
        const gradient = ctx.createLinearGradient(0, 0, 0, height);
        gradient.addColorStop(0, atmo.skyTop);
        gradient.addColorStop(0.36, atmo.skyTop);
        gradient.addColorStop(0.54, atmo.skyHorizon);
        gradient.addColorStop(1, atmo.skyHorizon);
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);

        const random = finishRandom(109 + (def.groundStyle || 'loam').charCodeAt(1));
        const sun = new THREE.Vector3(...atmo.sunPosition).normalize();
        const sunX = (Math.atan2(sun.z, -sun.x) / (Math.PI * 2) + 1) % 1 * width;
        const sunY = Math.acos(sun.y) / Math.PI * height;
        const glow = (x, y, rx, ry, center, mid) => {
          const shifts = x - rx < 0 ? [0, width] : x + rx > width ? [-width, 0] : [0];
          for (const shift of shifts) {
            ctx.save();
            ctx.translate(x + shift, y);
            ctx.scale(rx, ry);
            const cloud = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
            cloud.addColorStop(0, center);
            cloud.addColorStop(0.52, mid);
            cloud.addColorStop(1, '#ffffff00');
            ctx.fillStyle = cloud;
            ctx.fillRect(-1, -1, 2, 2);
            ctx.restore();
          }
        };

        // Starfield during Night Ops!
        if (atmo.isNight) {
          for (let s = 0; s < 220; s++) {
            const sx = random() * width;
            const sy = random() * height * 0.48;
            const alpha = (0.25 + random() * 0.65) * Math.max(0.15, 1 - atmo.weatherIntensity * 0.55);
            ctx.fillStyle = `rgba(220,235,255,${alpha.toFixed(2)})`;
            ctx.fillRect(sx, sy, 1.5, 1.5);
          }
        }

        const sunCore = atmo.isNight ? '#dbeafeaa' : atmo.timeOfDay === 'dusk' || atmo.timeOfDay === 'dawn' ? '#ff9d5ccc' : '#fff3cbbc';
        const sunHalo = atmo.isNight ? '#60a5fa33' : atmo.timeOfDay === 'dusk' || atmo.timeOfDay === 'dawn' ? '#ff7b3b44' : '#fff3cb4a';
        glow(sunX, sunY, 165, 95, sunCore, sunHalo);

        const density = atmo.cloudDensity;
        const cloudCount = atmo.weatherIntensity >= 1.0 ? 36 : 26;
        const cloudRgb = atmo.isNight ? '36,48,68' : atmo.weatherIntensity >= 1.0 ? '112,124,136' : atmo.timeOfDay === 'dusk' || atmo.timeOfDay === 'dawn' ? '235,176,145' : '246,250,255';
        for (let i = 0; i < cloudCount; i++) {
          const x = random() * width, y = 78 + random() * 175;
          const spread = 16 + random() * 37;
          for (let puff = 0; puff < 11; puff++) {
            const peak = Math.min(0.82, (0.22 + random() * 0.44) * density);
            const px = x + (random() - 0.5) * spread * 3;
            const py = y + (random() - 0.5) * 18;
            glow(px, py, spread * (0.27 + random() * 0.55), 3 + random() * 10,
              `rgba(${cloudRgb},${peak.toFixed(2)})`, `rgba(${cloudRgb},${(peak * 0.6).toFixed(2)})`);
          }
        }
        if (atmo.weatherIntensity < 1.15) {
          glow(sunX, sunY, atmo.isNight ? 10 : 13, atmo.isNight ? 10 : 13, atmo.isNight ? '#e0f2fe' : '#fffcee', atmo.isNight ? '#93c5fd88' : '#fffbe5df');
          const radius = atmo.isNight ? 4.4 : 3.7;
          const longitudeScale = 1 / Math.max(0.27, Math.hypot(sun.x, sun.z));
          ctx.fillStyle = atmo.isNight ? '#d6e6ff' : '#fff8de';
          for (const shift of [-width, 0, width]) {
            ctx.beginPath();
            ctx.ellipse(sunX + shift, sunY, radius * longitudeScale, radius, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      });
      skyTex.wrapT = THREE.ClampToEdgeWrapping;
      SKY_CACHE.set(skyKey, skyTex);
    }
    this._skyTexture = skyTex;
    // The painted panorama lights reflections; the visible sky is shaded per pixel.
    const material = skyMaterial(atmo, def.aurora ?? 0);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 36, 24), material);
    this.sky = sky;
    sky.renderOrder = 100;
    this.group.add(sky);
  }

  _travelWear(x, z) {
    if (!this.travelRoutes.length) {
      const lane = this.groundLaneX(z);
      return lane === null ? 0 : 0.65 * (1 - THREE.MathUtils.smoothstep(Math.abs(x - lane), 1, 6));
    }
    let wear = 0;
    for (const [route, width] of this.travelRoutes) {
      for (let i = 1; i < route.length; i++) {
        const [ax, az] = route[i - 1], [bx, bz] = route[i];
        if (z < Math.min(az, bz) - width - 2 || z > Math.max(az, bz) + width + 2 ||
            x < Math.min(ax, bx) - width - 2 || x > Math.max(ax, bx) + width + 2) continue;
        const dx = bx - ax, dz = bz - az;
        const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
        const offset = Math.hypot(x - ax - t * dx, z - az - t * dz);
        const shoulder = 1 - THREE.MathUtils.smoothstep(offset, width * 0.68, width + 1.7);
        // Two broad bands of compacted ground fade into the graded shoulder.
        const track = 1 - THREE.MathUtils.smoothstep(Math.abs(offset - width * 0.52), 0.25, 1.5);
        wear = Math.max(wear, shoulder * (0.66 + track * 0.32));
      }
    }
    return wear;
  }

  _buildTerrainMesh() {
    const size = this.halfSize * 2;
    const geo = new THREE.PlaneGeometry(size, size, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const pal = this.mapDef.colors;
    const cLow = new THREE.Color(pal.low);
    const cMid = new THREE.Color(pal.mid);
    const cHigh = new THREE.Color(pal.high);
    const cSlope = new THREE.Color(pal.slope || '#6e7068');
    const cWetMud = new THREE.Color(pal.wet ?? pal.slope);
    const cPath = new THREE.Color(pal.path);
    const cWear = new THREE.Color(pal.slope);
    // The palettes were tuned for flat lighting. Ease the reds and greens
    // toward their own brightness so lit ground stays earthy, not neon.
    for (const [color, chroma, gain] of [[cLow, .8, 1.06], [cMid, .8, 1.06], [cHigh, .8, 1.06], [cSlope, .62, 1.12],
      [cWear, .62, 1.12], [cPath, .62, 1.05], [cWetMud, .62, 1]]) {
      const grey = color.r * .2126 + color.g * .7152 + color.b * .0722;
      color.lerp(new THREE.Color(grey, grey, grey), 1 - chroma).multiplyScalar(gain);
    }
    const tmp = new THREE.Color();
    const norm = new THREE.Vector3();
    const bz = this.mapDef.baseZ || 146;
    const waterY = this.getWaterLevel();
    const stride = TERRAIN_SEGMENTS + 1;
    const step = size / TERRAIN_SEGMENTS;
    const twoStep = step * 2;
    const heights = this._heights;
    const cover = new Float32Array(pos.count);
    const lush = this.mapDef.underground ? 0 : { loam: 1, mud: .62, coral: .92, snow: .08, sand: .36 }[this.mapDef.groundStyle] ?? .6;


    // Pass 1: Pre-compute every terrain grid vertex height once!
    for (let iz = 0; iz <= TERRAIN_SEGMENTS; iz++) {
      const z = iz * step - this.halfSize;
      const rowOff = iz * stride;
      for (let ix = 0; ix <= TERRAIN_SEGMENTS; ix++) {
        const idx = rowOff + ix;
        let y = heights[idx];
        if (Number.isNaN(y)) {
          y = this._grade(ix * step - this.halfSize, z);
          heights[idx] = y;
        }
        pos.setY(idx, y);
      }
    }

    // Pass 2: Shade vertices with O(1) direct-grid finite-difference normals (no 4x getHeight overhead!)
    for (let i = 0; i < pos.count; i++) {
      const ix = i % stride;
      const iz = (i - ix) / stride;
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = heights[i];

      const t = Math.max(0, Math.min(1, (y - 2.2) / 15.5));
      if (t < 0.45) {
        tmp.lerpColors(cLow, cMid, t / 0.45);
      } else {
        tmp.lerpColors(cMid, cHigh, (t - 0.45) / 0.55);
      }

      // Natural organic hillside mottling so terrain never looks flat/uniform
      const mottle = noise2D((x + y) / 17, (z - y) / 21) * 2 - 1;
      const patch = noise2D((x + z * 0.35) / 6, (z - x * 0.35) / 7) * 2 - 1;
      // Break up the regular repeat of the ground tile.
      geo.attributes.uv.setXY(i, x / size + mottle * 0.004, z / size + y * 0.0007);
      tmp.multiplyScalar(1 + mottle * 0.10 + patch * 0.05);
      if (patch < -0.3) tmp.lerp(cWear, (-0.3 - patch) * 0.3);

      // Wet dark shoreline mud right along river & lagoon edges!
      if (waterY !== null && y < waterY + 1.05) {
        const wet = Math.max(0, Math.min(1, 1 - (y - (waterY - 0.3)) / 1.35));
        tmp.lerp(cWetMud, wet * 0.58);
      }

      // Fast O(1) slope normal directly from pre-filled height grid!
      const hL = heights[iz * stride + (ix > 0 ? ix - 1 : 0)];
      const hR = heights[iz * stride + (ix < TERRAIN_SEGMENTS ? ix + 1 : TERRAIN_SEGMENTS)];
      const hD = heights[(iz > 0 ? iz - 1 : 0) * stride + ix];
      const hU = heights[(iz < TERRAIN_SEGMENTS ? iz + 1 : TERRAIN_SEGMENTS) * stride + ix];
      const nx = hL - hR;
      const nz = hD - hU;
      const normY = twoStep / Math.hypot(nx, twoStep, nz);
      const steepness = 1 - normY;
      tmp.lerp(cSlope, THREE.MathUtils.smoothstep(steepness + patch * .025, .07, .26) * .88);

      // Freshly turned, waterlogged soil: trenches and old shell holes.
      const churn = this.mapDef.churn?.(x, z) ?? 0;
      if (churn) tmp.lerp(cWetMud, churn * .82);

      const wear = this._travelWear(x, z) * (1 - churn * .5);
      tmp.lerp(cPath, wear * (0.93 + patch * 0.05));
      tmp.multiplyScalar(1 - wear * 0.12);

      const baseDistance = Math.min(Math.hypot(x, z + bz), Math.hypot(x, z - bz));
      if (baseDistance < 19) tmp.lerp(cPath, (1 - baseDistance / 19) * 0.35);

      if (lush && steepness < .3 && (waterY === null || y > waterY + .55) &&
          baseDistance > 17 && !this._structureAt(x, z, 1.5) && !this._inAirfield(x, z) && !this._inTrench(x, z)) {
        cover[i] = lush * (1 - Math.min(1, churn * 1.6)) * (1 - THREE.MathUtils.smoothstep(steepness, .09, .24)) *
          (1 - THREE.MathUtils.smoothstep(wear, .12, .5)) * THREE.MathUtils.clamp(.82 + mottle * .45 + patch * .3, 0, 1);
      }

      if (this.mapDef.underground) tmp.multiplyScalar(1.7);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const style = this.mapDef.groundFinish ?? this.mapDef.groundStyle ?? 'loam';
    const groundMap = surfaceFinish(style);
    groundMap.repeat.set(44, 44);
    groundMap.anisotropy = 8;
    const mat = detailGround(new THREE.MeshStandardMaterial({
      roughness: this.mapDef.groundStyle === 'snow' ? .78 : .96,
      vertexColors: true,
      map: groundMap,
    }), this);
    this.landscape = landscapeMaps(heights, colors, cover, stride);
    if (lush) {
      this.grass = new GrassField(this, this.landscape);
      this.group.add(this.grass.mesh);
    }

    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.groundMesh = mesh;
    this.craters.createMesh();
    this.group.add(mesh);
    const horizon = buildBackdrop(this, mat);
    if (horizon) this.group.add(horizon);
    return pos;
  }

  _buildWaterPlane() {
    if (this.mapDef.waterLevel === null || this.mapDef.waterLevel === undefined) return;
    const size = this.halfSize * 2;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(size * 2.7, size * 2.7), waterMaterial(this, this.landscape));
    water.rotation.x = -Math.PI / 2;
    water.position.y = this.mapDef.waterLevel;
    water.renderOrder = 1;
    this.group.add(water);
    this._waterMesh = water;
    if (this.craters.geo) this.craters.flood(water);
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
    const teamMat = new THREE.MeshStandardMaterial({ color: mainHex, roughness: 0.5, userData: { surface: 'polymer' } });
    const padMat = worldFinish(0x545a60, 'concrete', 3.4, .88);
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.6 });

    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4.3, 0.12, 32), padMat);
    pedestal.position.set(center.x, center.y - 0.045, center.z);
    pedestal.receiveShadow = true;
    this.group.add(pedestal);
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.1, 3.52, 48).rotateX(-Math.PI / 2), teamMat);
    ring.position.copy(pedestal.position).y += 0.064;
    this.group.add(ring);

    // Destructible fortified base concrete bunkers (high HP)
    const wallSpecs = [
      { ox: -13, oz: facingDir * 11, w: 9, h: 2.8, d: 2.2 },
      { ox: 13, oz: facingDir * 11, w: 9, h: 2.8, d: 2.2 },
    ];
    for (const w of wallSpecs) {
      const wx = center.x + w.ox;
      const wz = center.z + w.oz;
      const wy = this.getHeight(wx, wz);
      const wall = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(w.w, w.h, w.d), concreteMat);
      body.castShadow = body.receiveShadow = true;
      wall.add(body);
      const beam = (x, y, width, height, depth, material) => {
        const part = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
        part.position.set(x, y, 0);
        part.receiveShadow = true;
        wall.add(part);
      };
      beam(0, w.h / 2, w.w + 0.14, 0.19, w.d + 0.16, padMat);
      beam(0, w.h * 0.25, w.w + 0.02, 0.23, w.d + 0.03, teamMat);
      beam(0, -w.h / 2, w.w + 0.08, 0.44, w.d + 0.23, padMat);
      for (const side of [-1, 1]) {
        beam(side * (w.w / 2 - 0.37), 0, 0.37, w.h, w.d + 0.12, padMat);
        beam(side * (w.w / 2 - 0.37), 0.38, 0.39, 0.26, w.d + 0.14, stripeMat);
      }
      batchRigidParts(wall);
      wall.position.set(wx, wy + w.h / 2 - 0.1, wz);
      wall.castShadow = true;
      wall.receiveShadow = true;
      this.group.add(wall);

      this.obstacles.push({
        x: wx,
        z: wz,
        radius: Math.hypot(w.w, w.d) / 2,
        halfWidth: w.w / 2, halfDepth: w.d / 2,
        height: w.h,
        baseY: wy,
        kind: 'wall',
        hp: 360,
        maxHp: 360,
        mesh: wall,
        alive: true,
      });
    }

    const teamId = facingDir === 1 ? 'blue' : 'red';
    // Dual Jeep / Technical spawn pads
    for (let slot = 0; slot < 2; slot++) {
      const jp = this.getJeepPadPos(teamId, slot);
      const jPad = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.25, 10.5), padMat);
      jPad.position.set(jp.x, jp.y - 0.22, jp.z);
      jPad.receiveShadow = true;
      this.group.add(jPad);
      for (const dz of [-3, 0, 3]) this.grass?.clear(jp.x, jp.z + dz, 4.2);
    }

    // Dual M60 Tank concrete spawn pads (Pad 0 & Pad 1)
    for (let slot = 0; slot < 2; slot++) {
      const tankSpot = this.getTankPadPos(teamId, slot);
      const tankPad = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.12, 8.4), concreteMat);
      tankPad.position.set(tankSpot.x, tankSpot.y - 0.13, tankSpot.z);
      tankPad.receiveShadow = true;
      this.group.add(tankPad);
      for (const dz of [-2, 2]) this.grass?.clear(tankSpot.x, tankSpot.z + dz, 3.6);
    }

    // Tall team beacon tower
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 18, 10), teamMat);
    spire.position.set(center.x + 12, center.y + 8.6, center.z - facingDir * 29);
    this.group.add(spire);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(1.25, 12, 10),
      new THREE.MeshBasicMaterial({ color: glowHex })
    );
    beacon.position.set(center.x + 12, center.y + 18.1, center.z - facingDir * 29);
    this.group.add(beacon);
  }

  getHelipadPos(team, slot = 0) {
    return this.airfields[team].getPadPos(slot);
  }

  _inAirfield(x, z) {
    return this.airfieldList.some((airfield) => airfield.contains(x, z));
  }

  _nearConquestPoint(x, z) {
    return this.conquestRoute && this.conquestPoints.some((point) => Math.hypot(x - point.x, z - point.z) < 9);
  }

  getJeepPadPos(team, slot = 0) {
    if (this.mapDef.carrier) return new THREE.Vector3(slot ? 5 : -5, 18.35, team === 'blue' ? -108 : 108);
    const center = team === 'blue' ? this.blueBase : this.redBase;
    const dir = team === 'blue' ? 1 : -1;
    const x = center.x + dir * 20;
    const z = center.z + dir * (slot === 0 ? 4 : -8);
    return new THREE.Vector3(x, this.getHeight(x, z) + 0.3, z);
  }

  getTankPadPos(team, slot = 0) {
    const dir = team === 'blue' ? 1 : -1;
    const center = team === 'blue' ? this.blueBase : this.redBase;
    // Pad 0: front central apron; Pad 1: staggered forward-flank pad (clear of both base walls, jeep, and SAM!)
    const x = slot === 0 ? center.x : center.x + dir * 9.5;
    const z = center.z + dir * (slot === 0 ? 12 : 21);
    return new THREE.Vector3(x, this.getHeight(x, z) + 0.14, z);
  }

  getAASpawnPos(team, kind = 'sam', slot = 0) {
    const center = team === 'blue' ? this.blueBase : this.redBase;
    const dir = team === 'blue' ? 1 : -1;
    // Park SAM trucks cleanly off the central tank exit corridor so tanks roll straight out!
    const ox = kind === 'sam' ? -dir * 20 : dir * 20;
    const oz = dir * (slot === 0 ? 18 : 28);
    const x = center.x + ox;
    const z = center.z + oz;
    return new THREE.Vector3(x, this.getHeight(x, z) + 0.3, z);
  }

  getBoatSpawnPos(team, slot = 0) {
    if (this.mapDef.carrier) return new THREE.Vector3(-22, -.15, team === 'blue' ? -104 : 104);
    const bz = this.mapDef.baseZ || 146;
    const baseOffset = Math.min(112 * (this.mapDef.scale ?? 1), bz - 22);
    const zOffset = Math.max(24, baseOffset - slot * 14);
    const z = team === 'blue' ? -zOffset : zOffset;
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
    const snowy = this.mapDef.propStyle === 'snow_pine';
    const cap = snowy ? 0xeef5fc : this.mapDef.rockCap ?? null;
    const rockMat = this.mapDef.underground ? saltFinish(pal.rock) : worldFinish(pal.rock, 'stone', 4.2, .9, 0, cap);
    rockMat.flatShading = true;
    const steelRustMat = new THREE.MeshStandardMaterial({
      color: 0x4f4742, map: getMilitaryMetalTextures().map, bumpMap: getMilitaryMetalTextures().bump, bumpScale: 0.14, roughness: 0.72, metalness: 0.58,
    });
    const concreteMat = new THREE.MeshStandardMaterial({
      userData: { surface: 'polymer' }, color: 0x9fa3a0, map: getConcreteTexture(), bumpMap: surfaceBump('stone'), bumpScale: 0.25, roughness: 0.92,
    });
    const crateMat = new THREE.MeshStandardMaterial({ userData: { surface: 'wood' }, color: 0xd6b896, map: getWoodCrateTexture(), roughness: 0.84 });
    const crateTrimMat = new THREE.MeshStandardMaterial({ userData: { surface: 'wood' }, color: 0x5c3c1e, roughness: 0.86 });
    const sandbagMat = new THREE.MeshStandardMaterial({ userData: { surface: 'cloth' }, color: 0xd8cba8, map: getSandbagTexture(), roughness: 0.94 });
    const barrelMat = new THREE.MeshStandardMaterial({ color: 0xc55732, map: getMilitaryMetalTextures().map, roughness: 0.66, metalness: 0.20 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: this.mapDef.propStyle === 'flanders' ? 0x6d6156 : 0xbca080, map: getBarkTexture(), roughness: 0.94 });
    const needles = { spray: 'needle', snow: snowy ? 1 : 0 };
    const leafMat = foliageMaterial(pal.leaf);
    const leafAltMat = foliageMaterial(pal.leafAlt || pal.leaf);
    const needleMats = [foliageMaterial(pal.leaf, needles), foliageMaterial(new THREE.Color(pal.leaf).lerp(new THREE.Color(pal.leafAlt ?? pal.leaf), .5), needles)];
    const autumnLeaves = this.mapDef.autumn
      ? [0xbd4332, 0xda792d, 0xd7a13b, 0xaa592a, 0x879242].map(color => foliageMaterial(color))
      : null;
    const shapes = new Map();
    const treeShape = (key, create) => {
      if (!shapes.has(key)) shapes.set(key, create());
      return shapes.get(key);
    };
    const headless = this.headless;
    const palms = this.mapDef.propStyle === 'palm';
    const trunkFor = (key, limbs, mat = trunkMat) => treeShape(key, () => combine(limbs().map(g => new THREE.Mesh(g, mat)), mat).geometry);
    const trees = {
      pine: i => [trunkFor('pine trunk', () => [limb([[0, -.6, 0], [.05, 3.5, 0], [0, 7.9, 0]], .36, .05)]), trunkMat,
        treeShape(`pine ${i % 4}`, () => pineCanopy(i % 4 + 1)), needleMats[i % 2]],
      broadleaf: (i, leaves) => [trunkFor('broad trunk', () => [limb([[0, -.5, 0], [.1, 1.8, 0], [0, 4.2, .1]], .48, .24),
        limb([[.05, 2, 0], [.7, 3, .4], [1.4, 4, .8]], .2, .08), limb([[.05, 2.3, 0], [-.7, 3.1, -.3], [-1.3, 4, -.7]], .19, .08)]), trunkMat,
        treeShape(`broad ${i % 2}`, () => crownCanopy(CROWNS.broadleaf[i % 2], 5 + i % 2 * 40, 30)), leaves],
      jungle: (i, leaves) => [trunkFor('jungle trunk', () => [limb([[0, -.6, 0], [.15, 3, .1], [0, 6.6, 0]], .52, .2),
        ...[0, 2.1, 4.2].map(a => limb([[Math.cos(a) * 1.1, -.4, Math.sin(a) * 1.1], [Math.cos(a) * .4, .6, Math.sin(a) * .4], [0, 1.7, 0]], .16, .1)),
        limb([[.1, 4, 0], [1, 5.2, .5], [1.9, 6.1, 1]], .16, .06), limb([[.1, 4.3, 0], [-1, 5.4, -.5], [-1.8, 6.2, -1]], .16, .06)]), trunkMat,
        treeShape(`jungle ${i % 2}`, () => crownCanopy(CROWNS.jungle[i % 2], 3 + i % 2 * 30, 32)), leaves],
      birch: (i, leaves) => [trunkFor('birch trunk', () => [limb([[0, -.5, 0], [.08, 3, 0], [-.05, 7.4, 0]], .2, .06)], birchMat), birchMat,
        treeShape(`birch ${i % 2}`, () => crownCanopy(CROWNS.birch[i % 2], 9 + i % 2 * 20, 26)), leaves],
      bamboo: i => [trunkFor(`bamboo ${i % 2}`, () => bambooCulms(i % 2 + 1).map(({ x, z, dx, dz, height }) =>
        limb([[x, -.3, z], [x + dx * .25, height * .5, z + dz * .25], [x + dx, height, z + dz]], .075, .035, 5, 5)), bambooMat), bambooMat,
        treeShape(`bamboo leaves ${i % 2}`, () => bambooCanopy(i % 2 + 1)), leafAltMat],
      palm: i => [trunkFor('palm trunk', () => [limb([[-.15, -.5, 0], [-.05, 1.8, 0], [.2, 3.9, 0], [.55, 5.65, 0]], .3, .15, 8, 9),
        ...[0, 2.1, 4.2].map(a => new THREE.SphereGeometry(.15, 7, 5).translate(.55 + Math.cos(a) * .2, 5.45, Math.sin(a) * .2))]), trunkMat,
        treeShape(`palm ${i % 3}`, () => palmCrown(i % 3 + 1)), i % 2 ? leafMat : leafAltMat],
    };
    const cactusMat = new THREE.MeshStandardMaterial({ userData: { surface: 'leather' }, color: pal.leaf, roughness: .85 });
    const birchMat = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, map: getBarkTexture(), roughness: .85 });
    const bambooMat = new THREE.MeshStandardMaterial({ color: 0x8ea653, roughness: .7 });
    const plant = (prop, kind, i, scale, leaves) => {
      if (headless) return;
      const [trunkShape, bark, canopyShape, foliage] = trees[kind](i, leaves);
      for (const [shape, mat] of [[trunkShape, bark], [canopyShape, foliage]]) {
        const mesh = new THREE.Mesh(shape, mat);
        mesh.scale.setScalar(scale);
        mesh.castShadow = mesh.receiveShadow = true;
        prop.add(mesh);
      }
    };

    const bz = this.mapDef.baseZ || 146;

    // Shared reusable geometries for abundant, high-durability tactical cover (batched into InstancedMesh!)
    const jerseyBaseGeo = new THREE.BoxGeometry(4.6, 0.52, 1.05);
    const jerseyWallGeo = new THREE.BoxGeometry(4.5, 1.48, 0.62);
    const jerseyCapGeo = new THREE.BoxGeometry(4.65, 0.22, 0.72);
    const jerseyPillarGeo = new THREE.BoxGeometry(0.95, 2.25, 0.96);
    const sandbagGeo = new THREE.CapsuleGeometry(0.32, 0.72, 2, 6).rotateZ(Math.PI / 2);
    const timberGeo = new THREE.BoxGeometry(0.24, 1.75, 0.24);
    const crateMainGeo = new THREE.BoxGeometry(2.5, 1.9, 2.5);
    const crateBandGeo = new THREE.BoxGeometry(2.58, 0.24, 2.58);
    const crateSmallGeo = new THREE.BoxGeometry(1.45, 1.2, 1.45);
    const hedgehogBeamGeo = new THREE.BoxGeometry(0.26, 3.1, 0.26);
    const barrelGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.45, 10);
    const boulders = headless ? [null] : [1, 2, 3, 4].map(seed => boulderShape(seed, this.mapDef.propStyle === 'desert' || this.mapDef.underground ? 3 : 0));
    let rockCount = 0;
    const boulderGeo = () => boulders[rockCount++ % boulders.length] ?? undefined;

    const buildConcreteBarricade = (group) => {
      const base = new THREE.Mesh(jerseyBaseGeo, concreteMat);
      base.position.y = 0.26;
      const wall = new THREE.Mesh(jerseyWallGeo, concreteMat);
      wall.position.y = 1.08;
      const cap = new THREE.Mesh(jerseyCapGeo, concreteMat);
      cap.position.y = 1.88;
      const pL = new THREE.Mesh(jerseyPillarGeo, concreteMat);
      pL.position.set(-2.05, 1.12, 0);
      const pR = new THREE.Mesh(jerseyPillarGeo, concreteMat);
      pR.position.set(2.05, 1.12, 0);
      for (const m of [base, wall, cap, pL, pR]) {
        m.castShadow = m.receiveShadow = true;
        group.add(m);
      }
    };

    const buildSandbagFort = (group, fortified = false) => {
      const cols = fortified ? 3 : 2;
      for (let row = 0; row < 3; row++) {
        for (let col = -cols; col <= cols; col++) {
          const bag = new THREE.Mesh(sandbagGeo, sandbagMat);
          bag.position.set(col * 0.92 + (row % 2) * 0.26, 0.3 + row * 0.52, 0);
          bag.castShadow = bag.receiveShadow = true;
          group.add(bag);
        }
      }
      if (fortified) {
        // Protective side wings & timber brace posts so soldiers have wrap-around cover!
        for (const side of [-1, 1]) {
          const post = new THREE.Mesh(timberGeo, crateTrimMat);
          post.position.set(side * 2.85, 0.88, -0.35);
          post.castShadow = true;
          group.add(post);
          for (let row = 0; row < 3; row++) {
            const wingBag = new THREE.Mesh(sandbagGeo, sandbagMat);
            wingBag.rotation.y = Math.PI / 2;
            wingBag.position.set(side * 2.85, 0.3 + row * 0.52, -0.95);
            wingBag.castShadow = wingBag.receiveShadow = true;
            group.add(wingBag);
          }
        }
      }
    };

    const buildHedgehog = (group) => {
      for (const [rx, ry, rz] of [[0.65, 0, 0.55], [-0.65, 2.1, 0.55], [0.55, 4.2, -0.65]]) {
        const beam = new THREE.Mesh(hedgehogBeamGeo, steelRustMat);
        beam.position.y = 1.08;
        beam.rotation.set(rx, ry, rz);
        beam.castShadow = beam.receiveShadow = true;
        group.add(beam);
      }
    };

    // 1. Strategic midfield fortifications (very durable: boulders 2000 HP, concrete 1500 HP, hedgehogs 1500 HP, sandbag bunkers 1100 HP!)
    const tacticalSpots = this.battlefield?.cover.map(([x, z, kind]) =>
      [x, z, kind === 'crate' ? 'crate_cluster' : kind]) || [
      [0, 0, 'bunker'],
      [-24, 0, 'concrete'],
      [24, 0, 'concrete'],
      [-58, -32, 'rock'],
      [58, 32, 'rock'],
      [58, -32, 'rock'],
      [-58, 32, 'rock'],
      [-22, -62, 'bunker'],
      [22, 62, 'bunker'],
      [22, -62, 'concrete'],
      [-22, 62, 'concrete'],
      [-86, 0, 'rock'],
      [86, 0, 'rock'],
      [0, -88, 'concrete'],
      [0, 88, 'concrete'],
      [-45, -95, 'bunker'],
      [45, 95, 'bunker'],
      [45, -95, 'concrete'],
      [-45, 95, 'concrete'],
      [-105, -60, 'rock'],
      [105, 60, 'rock'],
    ];

    for (const [plannedX, z, kind] of tacticalSpots) {
      const x = this._coverX(plannedX, z);
      const isWallCover = kind === 'concrete' || kind === 'hedgehog' || kind === 'sandbag' || kind === 'bunker';
      if (this._inTrench(x, z) || this._inAirfield(x, z) || this._nearConquestPoint(x, z) || this._structureAt(x, z, 4)) continue;
      if (this._inVehicleMobilityArea(x, z, isWallCover ? 5.5 : 3.0)) continue;
      const y = this.getHeight(x, z);
      if (this.mapDef.waterLevel !== null && y < this.mapDef.waterLevel + 0.4) continue;

      if (kind !== 'rock' && this.getNormal(x, z).y < 0.88) continue;
      if (kind === 'crate_cluster') {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.rotation.y = rand() * Math.PI;
        const c1 = new THREE.Mesh(crateMainGeo, crateMat);
        c1.position.y = 0.95;
        c1.castShadow = c1.receiveShadow = true;
        const band = new THREE.Mesh(crateBandGeo, crateTrimMat);
        band.position.y = 0.95;
        const c2 = new THREE.Mesh(crateSmallGeo, crateMat);
        c2.position.set(0.35, 2.45, -0.2);
        c2.rotation.y = 0.4;
        c2.castShadow = true;
        g.add(c1, band, c2);
        this.group.add(g);
        this.obstacles.push({ x, z, radius: 1.75, height: 2.8, baseY: y, kind: 'crate', hp: 420, maxHp: 420, mesh: g, alive: true });

        // Offset explosive red fuel barrel
        const bx = x + 3.0;
        const bz2 = z + 1.2;
        const by = this.getHeight(bx, bz2);
        const barrel = new THREE.Mesh(barrelGeo, barrelMat);
        barrel.position.set(bx, by + 0.72, bz2);
        barrel.castShadow = true;
        this.group.add(barrel);
        this.obstacles.push({ x: bx, z: bz2, radius: 0.7, height: 1.5, baseY: by, kind: 'barrel', hp: 85, maxHp: 85, mesh: barrel, alive: true });
      } else if (kind === 'concrete') {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.rotation.y = (rand() - 0.5) * 0.7;
        buildConcreteBarricade(g);
        this.group.add(g);
        this.obstacles.push({ x, z, radius: 2.35, height: 2.25, baseY: y, kind: 'wall', surface: 'concrete', hp: 1500, maxHp: 1500, mesh: g, alive: true });
      } else if (kind === 'hedgehog') {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.rotation.y = rand() * Math.PI;
        buildHedgehog(g);
        this.group.add(g);
        this.obstacles.push({ x, z, radius: 1.45, height: 2.15, baseY: y, kind: 'wall', surface: 'metal', hp: 1500, maxHp: 1500, mesh: g, alive: true });
      } else if (kind === 'sandbag' || kind === 'bunker') {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        g.rotation.y = (rand() - 0.5) * 0.8;
        const fortified = kind === 'bunker';
        buildSandbagFort(g, fortified);
        this.group.add(g);
        const hp = fortified ? 1150 : 950;
        this.obstacles.push({ x, z, radius: fortified ? 2.65 : 2.3, height: 1.95, baseY: y, kind: 'wall', surface: 'dirt', hp, maxHp: hp, mesh: g, alive: true });
      } else {
        // Massive high-durability granite boulder / desert mesa (2000 HP!)
        const size = 2.8 + rand() * 1.4;
        const mesh = new THREE.Mesh(boulderGeo(), rockMat);
        mesh.scale.set(size * 1.22, size * 0.88, size * 1.08);
        mesh.position.set(x, y + size * 0.6, z);
        mesh.rotation.set(rand() * 0.35, rand() * Math.PI, rand() * 0.35);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        this.obstacles.push({ x, z, radius: size * 1.12, height: size * 1.7, baseY: y, kind: 'rock', hp: 2000, maxHp: 2000, mesh, alive: true });
      }
    }

    // 2. Dense battlefield scatter of durable concrete barriers, sandbag walls, boulders, hedgehogs, crates & trees!
    const density = this.mapDef.scale ?? 1;
    const propCount = Math.round((this.mapDef.scatterCount ?? (autumnLeaves ? 530 : this.mapDef.propStyle === 'desert' ? 175 : 235)) * density ** 2);
    const ww1 = this.mapDef.propStyle === 'flanders';
    this._buildFightCover(sandbagMat, crateTrimMat, ww1 ? sandbagMat : concreteMat);
    // Extra trees gather in groves, leaving clear fields of fire between them.
    const groves = Math.round((this.mapDef.groves ?? 0) * density ** 2);
    for (let i = 0; i < propCount + groves; i++) {
      const grove = i >= propCount;
      const x = (rand() * 2 - 1) * (this.halfSize - 22);
      const z = (rand() * 2 - 1) * (this.halfSize - 24);
      if (this._inTrench(x, z) || this._inAirfield(x, z) || this._nearConquestPoint(x, z) || this._structureAt(x, z, 4.5)) continue;
      if (this.fightCover.some((obstacle) => Math.hypot(x - obstacle.x, z - obstacle.z) < 5.5)) continue;
      if (Math.hypot(x, z + bz) < 35 || Math.hypot(x, z - bz) < 35) continue;
      const lane = this.groundLaneX(z);
      if (lane !== null && Math.abs(x - lane) < 8.5) continue;
      if (this._travelWear(x, z) > 0.08) continue;
      if (this._inVehicleMobilityArea(x, z, 4.5)) continue;
      if (autumnLeaves && x > -46 && x < 34 && Math.abs(z) < 37 && i % 4 !== 0) continue;

      if (grove && noise2D(x / 31 + 60, z / 31) < .53) continue;

      const y = this.getHeight(x, z);
      if (this.mapDef.waterLevel !== null && y < this.mapDef.waterLevel + 0.65) continue;

      // Keep rigid fortifications on ground that supports both ends.
      if (!autumnLeaves && !grove && i % 6 !== 0 && this.getNormal(x, z).y < 0.91) continue;
      const inBroadMobilityCorridor = grove || this._inVehicleMobilityArea(x, z, 11.5);
      const scale = 0.85 + rand() * 0.85;
      const prop = new THREE.Group();
      prop.position.set(x, y, z);

      // Abundant heavy cover boulders (~1 in 6)
      if (!ww1 && !grove && i % (autumnLeaves ? 21 : 6) === 0) {
        const rs = 2.0 + rand() * 1.45;
        const boulder = new THREE.Mesh(boulderGeo(), rockMat);
        boulder.scale.set(rs * 1.28, rs * 0.82, rs * 1.05);
        boulder.position.y = rs * 0.54;
        boulder.rotation.set(rand(), rand(), rand());
        boulder.castShadow = true;
        boulder.receiveShadow = true;
        prop.add(boulder);
        this.group.add(prop);
        this.obstacles.push({ x, z, radius: rs * 1.08, height: rs * 1.45, baseY: y, kind: 'rock', hp: 1850, maxHp: 1850, mesh: prop, alive: true });
        continue;
      }

      // Reinforced Concrete Jersey Barricades — never drop random walls on vehicle mobility areas!
      if (!ww1 && !autumnLeaves && !inBroadMobilityCorridor && i % 7 === 1) {
        buildConcreteBarricade(prop);
        prop.rotation.y = rand() * Math.PI;
        this.group.add(prop);
        this.obstacles.push({ x, z, radius: 2.3, height: 2.25, baseY: y, kind: 'wall', surface: 'concrete', hp: 1450, maxHp: 1450, mesh: prop, alive: true });
        continue;
      }

      // Fortified Sandbag Breastworks — never drop random walls on vehicle mobility areas!
      if (!autumnLeaves && !inBroadMobilityCorridor && i % 8 === 2) {
        const fortified = i % 16 === 2;
        buildSandbagFort(prop, fortified);
        prop.rotation.y = rand() * Math.PI;
        this.group.add(prop);
        const hp = fortified ? 1100 : 900;
        this.obstacles.push({ x, z, radius: fortified ? 2.55 : 2.25, height: 1.9, baseY: y, kind: 'wall', surface: 'dirt', hp, maxHp: hp, mesh: prop, alive: true });
        continue;
      }

      // Heavy Steel Anti-Tank Czech Hedgehogs — never drop random walls on vehicle mobility areas!
      if (!ww1 && !autumnLeaves && !inBroadMobilityCorridor && i % (this.mapDef.ww2Beach ? 5 : 11) === 3) {
        buildHedgehog(prop);
        prop.rotation.y = rand() * Math.PI;
        this.group.add(prop);
        this.obstacles.push({ x, z, radius: 1.4, height: 2.1, baseY: y, kind: 'wall', surface: 'metal', hp: 1500, maxHp: 1500, mesh: prop, alive: true });
        continue;
      }

      // Stacked heavy military supply crates (~1 in 11)
      if (!autumnLeaves && i % 11 === 4) {
        const cr = new THREE.Mesh(crateMainGeo, crateMat);
        cr.position.y = 0.95;
        cr.rotation.y = rand() * Math.PI;
        cr.castShadow = true;
        cr.receiveShadow = true;
        const cr2 = new THREE.Mesh(crateSmallGeo, crateMat);
        cr2.position.set(0.25, 2.45, -0.15);
        cr2.rotation.y = rand() * Math.PI;
        cr2.castShadow = true;
        prop.add(cr, cr2);
        this.group.add(prop);
        this.obstacles.push({ x, z, radius: 1.65, height: 2.8, baseY: y, kind: 'crate', hp: 380, maxHp: 380, mesh: prop, alive: true });
        continue;
      }

      const wet = this.mapDef.waterLevel !== null && y < this.mapDef.waterLevel + 4;
      const tree = (radius, height, hp) => this.obstacles.push({ x, z, radius: radius * scale, height: height * scale, baseY: y, kind: 'tree', hp, maxHp: hp, mesh: prop, alive: true });
      if (ww1) {
        // Whatever stood here is a splintered trunk now.
        if (!headless) {
          const mesh = new THREE.Mesh(treeShape(`shattered ${i % 4}`, () => combine([
            limb([[0, -.6, 0], [.12, 1.6, .05], [.3 - i % 4 * .2, 3.6 + i % 3, .1]], .34, .17, 8, 7),
            ...[0, 1, 2].map(n => limb([[.2 - i % 4 * .1, 3 + i % 3, .1], [(n - 1) * .16 + .1, 4 + i % 3, n * .1], [(n - 1) * .3, 4.6 + i % 3 + n * .35, n * .14]], .1, .015, 4, 5)),
            ...(i % 4 < 3 ? [limb([[.1, 2.2, 0], [.8, 2.8, .3], [1.5, 2.7 + i % 2, .5]], .12, .03, 5, 5)] : []),
          ].map(g => new THREE.Mesh(g, trunkMat)), trunkMat).geometry), trunkMat);
          mesh.scale.setScalar(scale);
          mesh.castShadow = mesh.receiveShadow = true;
          prop.add(mesh);
        }
        prop.rotation.set(Math.sin(i) * .09, i * 2.4, Math.cos(i * 1.7) * .12);
        tree(.55, 4.6, 260);
      } else if (palms) {
        const lean = rand() * Math.PI * 2;
        plant(prop, i % 5 === 0 ? 'jungle' : 'palm', i, scale, i % 2 ? leafMat : leafAltMat);
        prop.rotation.y = lean;
        tree(.72, 6.2, 340);
      } else if (this.mapDef.underground) {
        const rock = new THREE.Mesh(boulderGeo(), rockMat);
        rock.scale.set(scale * 1.45, scale * .95, scale * 1.2);
        rock.position.y = scale * .45;
        rock.rotation.y = rand() * Math.PI * 2;
        rock.castShadow = rock.receiveShadow = true;
        prop.add(rock);
        this.obstacles.push({ x, z, radius: scale * 1.15, height: scale * 1.2, baseY: y,
          kind: 'rock', hp: 870, maxHp: 870, mesh: prop, alive: true });
      } else if (this.mapDef.propStyle === 'desert') {
        if (wet && i % 3) {
          plant(prop, 'palm', i, scale);
          prop.rotation.y = i * 2.4;
          tree(.72, 6.2, 340);
        } else if (i % 2 === 0) {
          const rock = new THREE.Mesh(boulderGeo(), rockMat);
          rock.scale.set(scale * 2.2, scale * 2.7, scale * 2.1);
          rock.position.y = 1.2 * scale;
          rock.rotation.y = i;
          rock.castShadow = rock.receiveShadow = true;
          prop.add(rock);
          this.obstacles.push({ x, z, radius: 2.2 * scale, height: 4.2 * scale, baseY: y, kind: 'rock', hp: 2100, maxHp: 2100, mesh: prop, alive: true });
        } else {
          if (!headless) {
            const saguaro = new THREE.Mesh(treeShape(`saguaro ${i % 4 > 1}`, () => combine([
              limb([[0, -.4, 0], [0, 2, 0], [0, 4.1, 0]], .36, .27, 10, 6), new THREE.SphereGeometry(.27, 10, 6).translate(0, 4.1, 0),
              limb([[0, 1.5, 0], [.75, 1.55, 0], [.95, 2.2, 0], [.95, 3.3, 0]], .22, .19, 9, 9), new THREE.SphereGeometry(.19, 9, 6).translate(.95, 3.3, 0),
              ...(i % 4 > 1 ? [limb([[0, 2.1, 0], [-.6, 2.1, .1], [-.8, 2.7, .1], [-.8, 3.4, .1]], .19, .16, 9, 9), new THREE.SphereGeometry(.16, 9, 6).translate(-.8, 3.4, .1)] : []),
            ].map(g => new THREE.Mesh(g, cactusMat)), cactusMat).geometry), cactusMat);
            saguaro.scale.setScalar(scale);
            saguaro.castShadow = saguaro.receiveShadow = true;
            prop.add(saguaro);
          }
          prop.rotation.y = rand() * Math.PI * 2;
          tree(.7, 3.4, 260);
        }
      } else if (this.mapDef.propStyle === 'forest' && (autumnLeaves ? i % 4 !== 0 : i % 3 === 0)) {
        const leaves = autumnLeaves?.[Math.floor(noise2D(x * 0.082 + 13, z * 0.082) * 4.99)] ?? (i % 2 === 0 ? leafMat : leafAltMat);
        const birch = autumnLeaves && i % 7 === 2;
        plant(prop, birch ? 'birch' : autumnLeaves ? 'broadleaf' : 'jungle', i, scale, birch ? autumnLeaves[2] : leaves);
        prop.rotation.y = i * 2.39996;
        tree(.82, 6.2, 400);
      } else {
        // The Mekong grows bamboo and palms where the northern maps grow conifers.
        const tropical = this.mapDef.propStyle === 'forest' && !autumnLeaves;
        plant(prop, tropical ? (i % 2 ? 'bamboo' : wet ? 'palm' : 'jungle') : 'pine', i, scale, leafMat);
        prop.rotation.y = i * 1.7;
        tree(.8, 8.2, 380);
      }

      this.group.add(prop);
    }
  }

  _batchTrees() {
    const batches = new Map();
    const unitBox = new THREE.BoxGeometry();
    this._treeMatrix = new THREE.Matrix4();
    this._hiddenTreeMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
    const add = (obstacle, part, local) => {
      let { geometry } = part;
      const { width, height, depth, widthSegments, heightSegments, depthSegments } = geometry.parameters ?? {};
      if (geometry.type === 'BoxGeometry' && widthSegments * heightSegments * depthSegments === 1) {
        // Crates and walls of every size are one scaled box to the GPU.
        geometry = unitBox;
        local = local.clone().scale(this._treeScale.set(width, height, depth));
      }
      const key = [geometry.id, part.material.id, part.castShadow, part.receiveShadow].join('/');
      if (!batches.has(key)) batches.set(key, []);
      batches.get(key).push({ obstacle, part, geometry, local });
    };
    this._treeScale = new THREE.Vector3();
    for (const obstacle of [...this.obstacles, ...(this.scenery ?? [])]) {
      // Hangar walls are already drawn by their own airfield's batch.
      if (obstacle.fixed || !obstacle.mesh || obstacle.structureInstance) continue;
      const root = obstacle.mesh;
      obstacle.treeParts = [];
      root.updateMatrix();
      if (root.isMesh) add(obstacle, root, new THREE.Matrix4());
      else {
        for (const part of root.children) {
          if (!part.isMesh) continue;
          if (part.matrixAutoUpdate) part.updateMatrix();
          add(obstacle, part, part.matrix);
        }
      }
      this.group.remove(root);
    }
    for (const batch of batches.values()) {
      const { part: first, geometry } = batch[0];
      const mesh = new THREE.InstancedMesh(geometry, first.material, batch.length);
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      batch.forEach(({ obstacle, local }, index) => {
        mesh.setMatrixAt(index, this._treeMatrix.multiplyMatrices(obstacle.mesh.matrix, local));
        obstacle.treeParts.push({ mesh, index, local });
      });
      mesh.computeBoundingSphere();
      // Damage can tilt a prop slightly beyond its original bounds.
      mesh.boundingSphere.radius += 2.5;
      this.group.add(mesh);
    }
  }

  // Every building brings its own batch of wall, trim and floor boxes in the
  // same few finishes. Draw each finish once for the whole map.
  _mergeStructures() {
    const obstacles = [...this.obstacles, ...(this.scenery ?? [])];
    const keep = new Set(obstacles.flatMap(obstacle => (obstacle.treeParts ?? []).map(part => part.mesh)));
    if (this.seaIce?.mesh) keep.add(this.seaIce.mesh);
    const moved = mergeInstances(this.group, keep);
    for (const { structureInstance, trimInstances } of obstacles) {
      for (const part of [structureInstance, ...(trimInstances ?? [])]) {
        const batch = part && moved.get(part.mesh);
        if (!batch) continue;
        part.mesh = batch.mesh;
        part.index += batch.offset;
      }
    }
  }

  _updateTreeInstances(obstacle) {
    obstacle.mesh.updateMatrix();
    for (const { mesh, index, local } of obstacle.treeParts) {
      const matrix = obstacle.alive
        ? this._treeMatrix.multiplyMatrices(obstacle.mesh.matrix, local)
        : this._hiddenTreeMatrix;
      mesh.setMatrixAt(index, matrix);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  _buildFightCover(sandbagMat, trimMat, concreteMat = sandbagMat) {
    this.fightCover = [];
    const shell = new THREE.BoxGeometry(5.2, 1.48, 1.05);
    const cap = new THREE.CapsuleGeometry(0.3, 4.5, 4, 8).rotateZ(Math.PI / 2);
    const toe = new THREE.BoxGeometry(5.45, 0.28, 1.35);
    for (const point of this.conquestPoints) {
      for (const approach of [-1, 1]) {
        for (const flank of [-approach, approach]) {
          const z = point.z + approach * 13.5;
          const x = this._coverX(point.x + flank * 11.5, z);
          const y = this.getHeight(x, z);
          if (this._inTrench(x, z) || this._inAirfield(x, z) || this._structureAt(x, z, 4) || y < (this.getWaterLevel() ?? -Infinity) + 0.65 ||
              this.getNormal(x, z).y < 0.85 ||
              this.obstacles.some((obstacle) => Math.hypot(obstacle.x - x, obstacle.z - z) < obstacle.radius + 3.8)) continue;
          const isConcrete = flank > 0;
          const wallMat = isConcrete ? concreteMat : sandbagMat;
          const group = new THREE.Group();
          group.name = 'infantry cover';
          group.position.set(x, y, z);
          const face = new THREE.Mesh(shell, wallMat);
          face.position.y = 0.68;
          const top = new THREE.Mesh(cap, wallMat);
          top.position.y = 1.38;
          const base = new THREE.Mesh(toe, trimMat);
          base.position.y = 0.08;
          for (const mesh of [face, top, base]) {
            mesh.castShadow = mesh.receiveShadow = true;
            group.add(mesh);
          }
          this.group.add(group);
          const hp = isConcrete ? 1400 : 1050;
          const obstacle = { x, z, baseY: y - 0.1, height: 1.72, radius: 2.7, halfWidth: 2.65, halfDepth: 0.6,
            kind: 'wall', surface: isConcrete ? 'concrete' : 'dirt', hp, maxHp: hp, mesh: group, alive: true };
          this.obstacles.push(obstacle);
          this.fightCover.push(obstacle);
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
   * Scatters composed undergrowth and loose stones. Each kind is one draw call.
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

    // Clumps of plants, stones and snow. Only the browser draws them.
    if (typeof document !== 'undefined') {
      this.undergrowth = new Undergrowth(this);
      this.group.add(this.undergrowth.group);
    }

    // Small ground stones & riverbank rocks (1 draw call!)
    const stoneCount = Math.round(320 * (this.mapDef.scale ?? 1) ** 2);
    const stoneGeo = boulderShape(6).scale(.55, .55, .55);
    const stoneMat = worldFinish(this.mapDef.colors.rock, 'stone', 2.4, .92, 0, this.mapDef.propStyle === 'snow_pine' ? 0xeef5fc : null);
    stoneMat.flatShading = true;
    const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, stoneCount);
    let sPlaced = 0;
    for (let attempt = 0; attempt < stoneCount * 2 && sPlaced < stoneCount; attempt++) {
      const x = (rand() * 2 - 1) * (this.halfSize - 16);
      const z = (rand() * 2 - 1) * (this.halfSize - 16);
      if (this._inTrench(x, z) || this._inAirfield(x, z) || this._nearConquestPoint(x, z) || this._structureAt(x, z, 4)) continue;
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
    this._buildLitter(rand, dummy, waterY);
    for (const mesh of [stones]) {
      const matrix = mesh.instanceMatrix, offset = .12;
      for (let i = 0; i < mesh.count; i++) {
        const n = i * 16;
        this.craters.anchor(matrix.array[n + 12], matrix.array[n + 14], y => {
          matrix.array[n + 13] = y + offset;
          if (mesh.visible) matrix.addUpdateRange(n, 16);
          matrix.needsUpdate = true;
        });
      }
    }
  }

  // Flowers, fallen leaves or shells: small flat petals in one draw call.
  _buildLitter(rand, dummy, waterY) {
    const { colors, count, upright = 0, near = 60, size = 1 } = this.mapDef.litter ?? {};
    if (!colors) return;
    const petals = 5, position = [0, .02, 0], index = [];
    for (let i = 0; i < petals * 2; i++) {
      const a = i / petals * Math.PI, r = i % 2 ? .45 : 1;
      position.push(Math.cos(a) * r, .06 + (i % 2 ? 0 : .12), Math.sin(a) * r);
      index.push(0, 1 + (i + 1) % (petals * 2), 1 + i);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
    geometry.setIndex(index);
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), count);
    const tints = colors.map(color => new THREE.Color(color));
    let placed = 0;
    for (let attempt = 0; attempt < count * 5 && placed < count; attempt++) {
      const x = (rand() * 2 - 1) * (this.halfSize - 14), z = (rand() * 2 - 1) * (this.halfSize - 14);
      // Clump into drifts instead of an even sprinkle.
      if (noise2D(x / 19 + 40, z / 19) < .5 || this._travelWear(x, z) > .3 || this._inAirfield(x, z) || this._structureAt(x, z, 1)) continue;
      const y = this.getHeight(x, z);
      if (waterY !== null && (y < waterY + .3 || y > waterY + near)) continue;
      dummy.position.set(x, y + .03 + upright * (.6 + rand() * .5), z);
      dummy.rotation.set((rand() - .5) * .8, rand() * 6.28, (rand() - .5) * .8);
      dummy.scale.setScalar((.07 + rand() * .07) * size);
      dummy.updateMatrix();
      mesh.setMatrixAt(placed, dummy.matrix);
      mesh.setColorAt(placed++, tints[Math.floor(rand() * tints.length)]);
    }
    mesh.count = placed;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  setFoliageDensity(level = 'high') {
    // Hidden batches can miss partial uploads while the terrain changes.
    for (const mesh of [this._stoneMesh]) {
      if (mesh && !mesh.visible && level !== 'off') {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, mesh.instanceMatrix.array.length);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    const mult = level === 'off' ? 0 : level === 'low' ? 0.25 : level === 'medium' ? 0.6 : 1.0;
    this.grass?.setDensity(mult);
    this.undergrowth?.setDensity(mult);
    if (this._stoneMesh) {
      this._stoneMesh.count = Math.round(this._maxStones * mult);
      this._stoneMesh.visible = this._stoneMesh.count > 0;
    }
  }

  dispose() {
    // Detach hulks before traversing so shared vehicle geometries are never prematurely disposed
    for (const h of [...this.hulks]) this._removeHulk(h);
    this.hulks.length = 0;
    this._hulkMat?.dispose();
    this._hulkMat = null;
    this.scene.remove(this.group);
    const geometries = new Set();
    const materials = new Set();
    this.group.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) materials.add(object.material);
      if (object.isInstancedMesh) object.dispose();
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) {
      if (material.userData.ownedMap) material.map.dispose();
      material.dispose();
    }
    this.landscape?.heightMap.dispose();
    this.landscape?.tintMap?.dispose();
    this.craters.mask?.dispose();
  }
}

const isPartOf = (ob, roof) => roof !== null && (ob === roof || ob.raisedOn === roof);

// Feet this close to the top of a packed trench wall step onto it.
const BANK_STEP = .3;

/** A point in the frame of a trench wall, and the height of its sloping top there. */
function bankFrame(ob, x, z) {
  const dx = x - ob.x, dz = z - ob.z, out = dx * ob.sin + dz * ob.cos;
  const back = THREE.MathUtils.clamp((ob.halfDepth - out) / (2 * ob.halfDepth), 0, 1);
  return { x: dx * ob.cos - dz * ob.sin, z: out, top: ob.baseY + ob.height - ob.bank * back };
}

function distanceToFootprint(ob, x, z) {
  if (ob.bank !== undefined) {
    const p = bankFrame(ob, x, z);
    return Math.hypot(Math.max(0, Math.abs(p.x) - ob.halfWidth), Math.max(0, Math.abs(p.z) - ob.halfDepth));
  }
  const dx = Math.abs(ob.x - x), dz = Math.abs(ob.z - z);
  if (ob.halfWidth === undefined) return Math.max(0, Math.hypot(dx, dz) - ob.radius);
  return Math.hypot(Math.max(0, dx - ob.halfWidth), Math.max(0, dz - ob.halfDepth));
}
