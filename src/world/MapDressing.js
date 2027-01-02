import * as THREE from '#three';
import { combine } from './RigidParts.js';
import { finishRandom, worldFinish } from './SurfaceFinish.js';

// Kit for authored set pieces. Placement and collision run identically on the
// server and in the browser; meshes are only built where they can be seen.
const UP = new THREE.Vector3(0, 1, 0);

export class Kit {
  constructor() { this.paint = []; this.metal = []; this.glow = []; this.unit = new THREE.BoxGeometry(); this.layer = this.paint; }
  mesh(color, geometry, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geometry, { color: new THREE.Color(color) });
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = this.layer !== this.glow;
    this.layer.push(mesh);
    return mesh;
  }
  // Run drawing calls on another surface: 'metal' reflects, 'glow' is unlit.
  on(layer, draw) { const before = this.layer; this.layer = this[layer]; draw(); this.layer = before; }
  box(color, x, y, z, w, h, d, ry = 0, rz = 0, rx = 0) {
    const mesh = this.mesh(color, this.unit, x, y, z);
    mesh.scale.set(w, h, d);
    mesh.rotation.set(rx, ry, rz);
    return mesh;
  }
  drum(color, x, y, z, r, h, top = r, sides = 12) { return this.mesh(color, new THREE.CylinderGeometry(top, r, h, sides), x, y, z); }
  pipe(color, x, y, z, r, length, axis = 'z', sides = 12) {
    const mesh = this.drum(color, x, y, z, r, length, r, sides);
    mesh.rotation[axis === 'z' ? 'x' : 'z'] = Math.PI / 2;
    return mesh;
  }
  ball(color, x, y, z, r, sy = 1) { const mesh = this.mesh(color, new THREE.SphereGeometry(r, 12, 8), x, y, z); mesh.scale.y = sy; return mesh; }
  beam(color, a, b, width, sides = 0) {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), length = p.distanceTo(q);
    const mesh = sides ? this.mesh(color, new THREE.CylinderGeometry(width, width, 1, sides)) : this.mesh(color, this.unit);
    mesh.position.copy(p).lerp(q, .5);
    mesh.scale.set(sides ? 1 : width, length, sides ? 1 : width);
    mesh.quaternion.setFromUnitVectors(UP, q.sub(p).normalize());
    return mesh;
  }
  // Extruded side profile, [z, y] points, centred across `width`.
  hull(color, points, width, bevel = 0) {
    const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
    geometry.translate(0, 0, -width / 2).rotateY(-Math.PI / 2);
    return this.mesh(color, geometry);
  }
}

export class Dresser {
  constructor(terrain, seed) {
    this.terrain = terrain;
    this.random = finishRandom(seed);
    this.models = new Map();
    this.scale = terrain.mapDef.scale ?? 1;
    this.water = terrain.getWaterLevel() ?? -Infinity;
    terrain.scenery = [];
    if (terrain.headless) return;
    const cap = terrain.mapDef.groundStyle === 'snow' ? 0xeaf3fb : null;
    this.materials = {
      paint: worldFinish(0xffffff, 'concrete', 3.2, .82, 0, cap),
      metal: worldFinish(0xffffff, 'plate', 2.6, .46, 0, cap),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    };
    this.materials.paint.vertexColors = this.materials.metal.vertexColors = true;
    this.materials.metal.metalness = .3;
  }

  parts(name, draw) {
    if (this.terrain.headless) return [];
    if (!this.models.has(name)) {
      const kit = new Kit();
      draw(kit);
      this.models.set(name, ['paint', 'metal', 'glow'].filter(layer => kit[layer].length).map(layer => combine(kit[layer], this.materials[layer])));
      for (const layer of ['paint', 'metal', 'glow']) for (const part of kit[layer]) part.geometry.dispose();
    }
    return this.models.get(name);
  }

  /** Free, dry, gentle ground away from roads, buildings, flags and other props. */
  free(x, z, radius, { water = false, slope = .9, road = true } = {}) {
    const t = this.terrain;
    if (Math.max(Math.abs(x), Math.abs(z)) > t.halfSize - radius - 6) return false;
    if (t._inTrench(x, z) || t._inAirfield(x, z) || t._structureAt(x, z, radius + 3)) return false;
    if (t.conquestPoints.some(p => Math.hypot(p.x - x, p.z - z) < radius + 9)) return false;
    // Nothing in the lanes that vehicles take out of the motor pool.
    if (Math.abs(x) < 34 + radius && Math.abs(z) > t.mapDef.baseZ - 78) return false;
    if (Math.hypot(x, Math.abs(z) - t.mapDef.baseZ) < 40 + radius || (road && t._inVehicleMobilityArea(x, z, radius + 2))) return false;
    const y = t.getHeight(x, z);
    if (water ? y > this.water - .5 : y < this.water + .5 || t.getNormal(x, z).y < slope) return false;
    return !t.obstacles.some(o => o.alive && Math.hypot(o.x - x, o.z - z) < Math.max(o.radius, Math.hypot(o.halfWidth ?? 0, o.halfDepth ?? 0)) + radius);
  }

  /** Nearest usable place to an authored coordinate. */
  spot(ax, az, radius, options = {}) {
    const x = ax * this.scale, z = az * this.scale;
    for (let i = 0; i < (options.tries ?? 90); i++) {
      const reach = Math.sqrt(i) * 3.4, angle = i * 2.39996;
      const px = x + Math.cos(angle) * reach, pz = z + Math.sin(angle) * reach;
      if (this.free(px, pz, radius, options)) return { x: px, z: pz };
    }
    return null;
  }

  /**
   * Put a model down. `solid` describes its collision; without it the model is
   * scenery. Boxes keep to quarter turns because collision boxes are axis aligned,
   * except a `bank`: packed earth at any angle that only stops people and shots.
   * Its top falls away by `bank` metres toward local -z and can be walked on.
   */
  put(name, draw, place, { yaw = 0, size = 1, y = null, sink = 0, tilt = 0, roll = 0, solid = null } = {}) {
    if (!place) return null;
    const { x, z } = place, base = y ?? this.terrain.getHeight(x, z) - sink;
    const mesh = new THREE.Group();
    mesh.position.set(x, base, z);
    mesh.rotation.set(tilt, yaw, roll, 'YXZ');
    mesh.scale.setScalar(size);
    for (const part of this.parts(name, draw)) {
      const copy = new THREE.Mesh(part.geometry, part.material);
      copy.castShadow = part.castShadow;
      copy.receiveShadow = part.receiveShadow;
      mesh.add(copy);
    }
    const entry = { x, z, baseY: base, mesh, alive: true };
    if (!solid) { if (!this.terrain.headless) this.terrain.scenery.push(entry); return entry; }
    const { box, radius, height, hp = 1200, kind = 'wall', surface = 'metal', fixed = false, bank } = solid;
    Object.assign(entry, { kind, surface, hp, maxHp: hp, height: height * size, baseRoll: roll });
    if (bank !== undefined) {
      Object.assign(entry, { bank, sin: Math.sin(yaw), cos: Math.cos(yaw), halfWidth: box[0] / 2, halfDepth: box[1] / 2, radius: Math.hypot(...box) / 2 });
    } else if (box) {
      const quarter = Math.abs(Math.sin(yaw)) > .7;
      entry.halfWidth = (quarter ? box[1] : box[0]) / 2 * size;
      entry.halfDepth = (quarter ? box[0] : box[1]) / 2 * size;
      entry.radius = Math.hypot(entry.halfWidth, entry.halfDepth);
    } else entry.radius = radius * size;
    if (fixed) {
      if (!this.terrain.headless) this.terrain.scenery.push({ x, z, baseY: base, mesh, alive: true });
      Object.assign(entry, { fixed: true, mesh: null, hp: Infinity, maxHp: Infinity });
    }
    this.terrain.obstacles.push(entry);
    return entry;
  }

  /** Scatter up to `count` copies by calling make(place, index). */
  scatter(count, radius, make, options = {}) {
    const reach = this.terrain.halfSize - 24;
    for (let i = 0, made = 0; i < count * 7 && made < count; i++) {
      const x = (this.random() * 2 - 1) * reach, z = (this.random() * 2 - 1) * reach;
      if (options.where && !options.where(x, z, this.terrain.getHeight(x, z))) continue;
      if (this.free(x, z, radius, options)) make({ x, z }, made++);
    }
  }

  /** Points every `gap` metres along a travel route, pushed `side` metres off its centre. */
  along(route, gap, side, make) {
    const points = this.terrain.travelRoutes[route]?.[0] ?? [];
    let carry = gap / 2, index = 0;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i], length = Math.hypot(bx - ax, bz - az);
      for (; carry < length; carry += gap) {
        const t = carry / length, dx = (bx - ax) / length, dz = (bz - az) / length;
        make({ x: ax + (bx - ax) * t - dz * side, z: az + (bz - az) * t + dx * side }, Math.atan2(dx, dz), index++);
      }
      carry -= length;
    }
  }

  chainMotion(step) {
    const before = this.terrain.landmarkMotion;
    this.terrain.landmarkMotion = dt => { before?.(dt); step(dt); };
  }
}
