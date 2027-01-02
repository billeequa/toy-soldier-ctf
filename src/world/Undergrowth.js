import * as THREE from '#three';
import { noise2D } from '../registries/maps.js';
import { airTime } from './Landscape.js';
import { bushCanopy, foliageMaterial, groundTuft, pineCanopy } from './FoliageGeometry.js';
import { finishRandom, worldFinish } from './SurfaceFinish.js';

// Small plants, stones and snow in composed clumps, with open ground between
// them. Clumps gather around trees, boulders and banks, where things grow.
// It is scenery only: nothing here blocks a soldier or a shot.
//
// Every kind is one draw call, holding just the plants near the camera.
const SETTLE = 5;
const TAU = Math.PI * 2;
const { smoothstep, lerp } = THREE.MathUtils;

// Curved blades that fade from a dark root to a light tip.
function blades(seed, { count, height, lean, width, spread = .12, heads = 0 }) {
  const random = finishRandom(seed), position = [], normal = [], color = [], index = [];
  const vertex = (x, y, z, n, shade) => {
    position.push(x, y, z);
    normal.push(n[0], n[1], n[2]);
    color.push(shade, shade, shade * .94);
  };
  for (let i = 0; i < count; i++) {
    const angle = i * 2.4 + random() * .7, c = Math.cos(angle), s = Math.sin(angle), tall = height * (.55 + random() * .5);
    const out = lean * (.35 + random() * .8), from = Math.sqrt(i / count) * spread, n = [c * .35, .9, s * .35], base = position.length / 3;
    const spine = t => [c * (from + out * t * t), tall * t * (1 - t * out * .22), s * (from + out * t * t)];
    for (const [t, w, shade] of [[0, width, .34], [.5, width * .8, .78]]) {
      const [x, y, z] = spine(t);
      for (const side of [-1, 1]) vertex(x - s * w * side, y, z + c * w * side, n, shade);
    }
    vertex(...spine(1), n, 1.18);
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
    if (i < heads) {
      // A seed head near the top of the stalk.
      const [x, y, z] = spine(.9), r = .032, h = .26, at = position.length / 3;
      for (const [dx, dz] of [[r, 0], [-r * .5, r * .87], [-r * .5, -r * .87]]) for (const dy of [-h / 2, h / 2]) vertex(x + dx, y + dy, z + dz, [dx / r, .3, dz / r], .26);
      for (let k = 0; k < 3; k++) { const a = at + k * 2, b = at + (k + 1) % 3 * 2; index.push(a, a + 1, b, b, a + 1, b + 1); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, values] of Object.entries({ position, normal, color })) geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
  geometry.setIndex(index);
  return geometry;
}

function bladeMaterial() {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true });
  material.onBeforeCompile = shader => {
    shader.uniforms.airTime = airTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float airTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float gust = sin(airTime * 1.7 + instanceMatrix[3].x * .21 + instanceMatrix[3].z * .13) * .6 + sin(airTime * 3.9 + instanceMatrix[3].x * .9) * .3;
          transformed.xz += vec2(.085, .05) * gust * position.y * position.y;
        #endif`);
    // Both sides of a blade share the light of the ground they stand on.
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  material.customProgramCacheKey = () => 'undergrowth blades';
  return material;
}

// A few faceted stones leaning on each other.
function stones(seed) {
  const random = finishRandom(seed), position = [], normal = [];
  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const [x, z, size] of [[0, 0, .62], [.72, .22, .36], [-.35, .62, .27], [.2, -.66, .2]]) {
    const shape = new THREE.IcosahedronGeometry(1, size > .3 ? 1 : 0), at = shape.attributes.position, turn = random() * TAU, lift = random() * 9;
    const corner = i => {
      v.fromBufferAttribute(at, i);
      v.multiplyScalar(.78 + noise2D(v.x * 1.7 + lift + v.y, v.z * 1.7 - v.y) * .5).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn);
      return [x + v.x * size * 1.15, Math.max(-.2, v.y * size * .82 + size * .28), z + v.z * size];
    };
    for (let i = 0; i < at.count; i += 3) {
      const face = [corner(i), corner(i + 1), corner(i + 2)];
      a.fromArray(face[0]); b.fromArray(face[1]).sub(a); c.fromArray(face[2]).sub(a);
      b.cross(c).normalize();
      for (const p of face) { position.push(...p); normal.push(b.x, b.y, b.z); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  return geometry;
}

// A wind-packed drift that runs out level with the snow around it.
function drift() {
  const rings = 6, sides = 18, position = [], index = [];
  for (let ring = 0; ring <= rings; ring++) for (let i = 0; i < sides; i++) {
    const r = ring / rings, angle = i / sides * TAU, x = Math.cos(angle) * r, z = Math.sin(angle) * r;
    const crest = (1 - r * r) ** 2 * (.34 + noise2D(x * 2 + 5, z * 2) * .2);
    position.push(x < 0 ? x * .9 : x * 1.9, crest - .03, z * (x > 0 ? 1 - x * .3 : 1));
    if (ring < rings) {
      const a = ring * sides + i, b = ring * sides + (i + 1) % sides;
      index.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const mound = new THREE.BufferGeometry();
  mound.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  mound.setIndex(index);
  mound.computeVertexNormals();
  return mound;
}

const SAPLING = {
  forest: () => bushCanopy([[0, .75, 0, .62, .58, .6], [.3, .3, .2, .46, .36, .46], [-.26, .4, -.16, .42, .34, .42]], 5, .8),
  snow: () => pineCanopy(4).scale(.27, .27, .27),
};
const BUSH = () => bushCanopy([[0, .4, 0, .62, .46, .6], [.5, .28, .25, .42, .32, .42], [-.38, .26, -.3, .4, .3, .42]], 31);

// How each kind of country grows. `mix` is the chance of each clump.
const COUNTRY = {
  green: { spacing: 10, mix: { meadow: .36, thicket: .44, rockery: .20 } },
  snow: { spacing: 10, mix: { drifts: .44, pines: .26, rockery: .30 } },
  sand: { spacing: 9, mix: { scrub: .58, rockery: .42 } },
};

export class Undergrowth {
  constructor(terrain) {
    const { mapDef } = terrain, { colors } = mapDef;
    this.terrain = terrain;
    this.group = new THREE.Group();
    this.group.name = 'undergrowth';
    this.density = 1;
    this.at = new THREE.Vector3(Infinity, 0, 0);
    this.due = [];
    this.country = mapDef.groundStyle === 'snow' ? 'snow' : mapDef.groundStyle === 'sand' ? 'sand' : 'green';
    const snow = this.country === 'snow', sand = this.country === 'sand';
    const leaf = new THREE.Color(colors.leaf), light = new THREE.Color(colors.leafAlt ?? colors.leaf);
    this.straw = new THREE.Color(snow ? 0xb5a47c : 0xc2a763);
    this.tip = sand ? this.straw.clone() : snow ? this.straw.clone() : light.clone().lerp(leaf, .25);
    this.reed = new THREE.Color(sand ? 0x8c9a55 : snow ? 0xa9986d : 0x7f9440);
    const kind = (geometry, material, reach, shadow = false) => ({ geometry, material, reach, shadow, items: [] });
    const blade = bladeMaterial(), leaves = foliageMaterial(snow ? 0x6d7f6c : sand ? 0x8d8a55 : leaf.clone().lerp(light, .5).multiply(new THREE.Color(1.05, .88, .55)), { snow: snow ? .85 : 0, sway: .8 });
    this.kinds = {
      grass: kind(blades(11, { count: 15, height: .78, lean: .46, width: .026 }), blade, 70),
      reeds: kind(blades(23, { count: 11, height: 1.9, lean: .26, width: .022, spread: .36, heads: 5 }), blade, 130),
      bush: kind(BUSH(), leaves, 130, true),
      stones: kind(stones(7), worldFinish(colors.rock, 'stone', 2.2, .92, 0, snow ? 0xeef5fc : null), 120, true),
    };
    if (!sand) this.kinds.sapling = kind((SAPLING[snow ? 'snow' : 'forest'])(), snow ? foliageMaterial(leaf, { spray: 'needle', snow: .8, sway: .5 }) : leaves, 170, true);
    if (sand) this.kinds.agave = kind(groundTuft('agave'), foliageMaterial(0x7d8f5a, { sway: .3 }), 90);
    if (snow) this.kinds.drift = kind(drift(), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8, userData: { surface: 'none' } }), 110);
    this._scatter(finishRandom(4177 + mapDef.id.length * 53));
    this._build();
  }

  _open(x, z, margin) {
    const t = this.terrain, half = t.halfSize - 10;
    return Math.abs(x) < half && Math.abs(z) < half && !t._inTrench(x, z) && !t._inAirfield(x, z) && !t._nearConquestPoint(x, z) &&
      !t._structureAt(x, z, margin) && [t.blueBase, t.redBase].every(b => !b || Math.hypot(x - b.x, z - b.z) > 24);
  }

  _add(name, x, z, scale, { color = null, squash = 1, tilt = .1, sink = .03, turn = null } = {}) {
    const kind = this.kinds[name], t = this.terrain;
    if (!kind || !this._open(x, z, .8) || t._travelWear(x, z) > (name === 'grass' || name === 'drift' ? .62 : .45)) return;
    if (name === 'drift') color = t.getGroundColor(x, z, new THREE.Color())?.lerp(new THREE.Color(0xe9f1f8), .4) ?? null;
    const y = t.getHeight(x, z), water = t.getWaterLevel();
    if (water !== null && y < water + (name === 'reeds' ? -.35 : .2)) return;
    kind.items.push({ x, y: y - sink * scale, z, scale, squash, color, sink: sink * scale, turn: turn ?? this.random() * TAU,
      tiltX: (this.random() - .5) * tilt * 2, tiltZ: (this.random() - .5) * tilt * 2, rank: this.random() });
  }

  // Grass takes its root color from the soil, so a clump belongs to its ground.
  _grassColor(x, z, dry = .15) {
    const soil = this.terrain.getGroundColor(x, z, new THREE.Color()) ?? this.tip.clone();
    return soil.lerp(this.tip, .62).lerp(this.straw, dry * this.random()).multiplyScalar(.92 + this.random() * .34);
  }

  _ring(count, x, z, from, to, place) {
    const turn = this.random() * TAU;
    for (let i = 0; i < count; i++) {
      const angle = turn + i * 2.4 + this.random() * .6, r = lerp(from, to, Math.sqrt((i + .5) / count));
      place(x + Math.cos(angle) * r, z + Math.sin(angle) * r, i);
    }
  }

  _clump(type, x, z, size = 1) {
    const r = this.random, grass = (n, from, to, tall = 1, dry = .15) => this._ring(n, x, z, from, to, (a, b) =>
      this._add('grass', a, b, tall * (.7 + r() * .6), { color: this._grassColor(a, b, dry), tilt: .14 }));
    // Some growth has turned, so a field never shows one flat green.
    const shade = () => { const v = .8 + r() * .4, turned = r() ** 2 * .7; return new THREE.Color(v * (1 + turned * .55), v, v * (1 - turned * .5)); };
    if (type === 'meadow') grass(Math.round(13 * size), .1, 3.4 * size, 1.05, .5);
    else if (type === 'thicket') {
      this._ring(2 + Math.floor(r() * 3), x, z, .2, 1.9 * size, (a, b, i) => this._add('bush', a, b, (i ? .7 : 1.15) + r() * .5, { color: shade(), squash: .85 + r() * .3, tilt: .08 }));
      if (r() < .5) this._add('sapling', x + r() * 2 - 1, z + 1.6, .8 + r() * .6, { color: shade() });
      grass(8, 1.3, 3.1 * size, .85);
    } else if (type === 'rockery') {
      this._add('stones', x, z, (.8 + r() * .9) * size, { sink: .12, tilt: .12 });
      if (r() < .55) this._add('stones', x + 1.9, z - 1.1 + r() * 2, .4 + r() * .4, { sink: .12 });
      if (this.country === 'snow') this._add('drift', x + 1.1, z + .3, 1.3 + r(), { sink: 0, tilt: 0, turn: .35 });
      if (this.country === 'green' && r() < .6) this._add('bush', x - 1.3, z + .8, .7 + r() * .4, { color: shade() });
      if (this.country === 'sand' && r() < .5) this._add('agave', x - 1.2, z + .7, .9 + r() * .5);
      grass(9, .8, 2.3, .95, .5);
    } else if (type === 'scrub') {
      if (r() < .6) this._ring(1 + Math.floor(r() * 3), x, z, .1, 1.8, (a, b) => this._add('bush', a, b, .7 + r() * .6, { color: shade(), squash: .75 }));
      else this._ring(3, x, z, .2, 1.9, (a, b) => this._add('agave', a, b, 1 + r() * .9));
      if (r() < .4) this._add('stones', x + 2.1, z - .6, .4 + r() * .5, { sink: .12 });
      grass(10, .5, 3, 1, .9);
    } else if (type === 'drifts') {
      // The wind lays every drift the same way.
      this._ring(2 + Math.floor(r() * 3), x, z, .1, 3.6, (a, b) => this._add('drift', a, b, .9 + r() * 1.7, { sink: 0, tilt: 0, turn: .35 + r() * .3 }));
      grass(6, .6, 3, .85, .6);
    } else if (type === 'pines') {
      this._ring(1 + Math.floor(r() * 3), x, z, .2, 2.2, (a, b) => this._add('sapling', a, b, .7 + r() * .8, { color: shade() }));
      this._add('bush', x + 1.4, z - 1, .6 + r() * .4, { color: shade() });
      this._add('drift', x + .8, z + .6, 1.1 + r() * .8, { sink: 0, tilt: 0, turn: .35 });
      grass(6, .8, 2.6, .85, .6);
    } else if (type === 'reeds') {
      this._ring(7, x, z, .1, 2.2, (a, b) => this._add('reeds', a, b, .75 + r() * .5, { color: this.reed.clone().multiplyScalar(.8 + r() * .45), tilt: .07 }));
      grass(5, 1.2, 3, .9);
    }
  }

  _pick() {
    let roll = this.random();
    for (const [type, chance] of Object.entries(COUNTRY[this.country].mix)) if ((roll -= chance) <= 0) return type;
    return 'rockery';
  }

  _scatter(random) {
    this.random = random;
    const t = this.terrain, { spacing } = COUNTRY[this.country], half = t.halfSize - 12, water = t.getWaterLevel();
    const normal = new THREE.Vector3();
    for (let gx = -half; gx < half; gx += spacing) for (let gz = -half; gz < half; gz += spacing) {
      const x = gx + random() * spacing, z = gz + random() * spacing, y = t.getHeight(x, z);
      if (water !== null && y < water + 1.1) {
        if (y > water - .35 && noise2D(x / 26 + 3, z / 26) > .42) this._clump('reeds', x, z);
        continue;
      }
      // Broad noise keeps whole fields open and lets others grow over.
      const lush = smoothstep(noise2D(x / 62 + 17, z / 62 - 4), .36, .64);
      if (random() > .26 + lush * .6 || !this._open(x, z, 2.5)) continue;
      // Only grass and stones hold on to a steep bank.
      const steep = t.getNormal(x, z, normal).y < .84;
      this._clump(steep ? (random() < .5 ? 'rockery' : 'meadow') : this._pick(), x, z, .8 + random() * .5);
    }
    // Banks: walk the shore between the sparse grid points.
    if (water !== null) for (let i = 0; i < half * 5; i++) {
      const x = (random() * 2 - 1) * half, z = (random() * 2 - 1) * half, y = t.getHeight(x, z);
      if (y > water - .3 && y < water + .55 && noise2D(x / 26 + 3, z / 26) > .45) this._clump('reeds', x, z);
    }
    for (const ob of [...t.obstacles]) {
      if (ob.kind !== 'tree' && ob.kind !== 'rock' || random() > .62) continue;
      const angle = random() * TAU, r = ob.kind === 'tree' ? .9 : ob.radius * .95, x = ob.x + Math.cos(angle) * r, z = ob.z + Math.sin(angle) * r;
      this._ring(6, x, z, .1, 1.7, (a, b) => this._add('grass', a, b, .75 + random() * .5, { color: this._grassColor(a, b) }));
      if (random() < .45) this._add(random() < .55 ? 'bush' : 'stones', x + Math.cos(angle) * .7, z + Math.sin(angle) * .7, .55 + random() * .4, { sink: .08 });
      if (this.country === 'snow') this._add('drift', x, z, 1 + random(), { sink: 0, tilt: 0, turn: .35 });
    }
  }

  _build() {
    const object = new THREE.Object3D(), white = new THREE.Color(1, 1, 1);
    // A blast that moves the ground takes the plant with it.
    const uproot = (y, item) => {
      if (Math.abs(y - item.sink - item.y) > .3) { item.rank = 2; this.due = Object.values(this.kinds); }
    };
    for (const [name, kind] of Object.entries(this.kinds)) {
      const { items, geometry, material } = kind, count = items.length;
      if (!count) { geometry.dispose(); delete this.kinds[name]; continue; }
      kind.matrices = new Float32Array(count * 16);
      kind.colors = new Float32Array(count * 3);
      items.forEach((item, i) => {
        object.position.set(item.x, item.y, item.z);
        object.rotation.set(item.tiltX, item.turn, item.tiltZ);
        object.scale.set(item.scale, item.scale * item.squash, item.scale);
        object.updateMatrix();
        object.matrix.toArray(kind.matrices, i * 16);
        (item.color ?? white).toArray(kind.colors, i * 3);
        this.terrain.craters.anchor(item.x, item.z, uproot, item);
      });
      const mesh = kind.mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.name = name;
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.castShadow = kind.shadow;
      mesh.receiveShadow = true;
      mesh.count = 0;
      this.group.add(mesh);
    }
  }

  setDensity(fraction) {
    this.density = fraction;
    this.at.x = Infinity;
  }

  /** Refill the draw calls with what is near, whenever the camera has moved on. */
  update(camera) {
    const { x, y, z } = camera.position;
    // A scope or the gunner's camera sees further.
    const zoom = THREE.MathUtils.clamp(70 / camera.fov, 1, 2.4), jump = Math.hypot(x - this.at.x, z - this.at.z);
    const moved = jump > SETTLE * 4;
    if (moved || !this.due.length && (jump >= SETTLE || Math.abs(y - this.at.y) >= 12 || Math.abs(zoom - this.zoom) >= .15)) {
      this.at.copy(camera.position);
      this.zoom = zoom;
      this.due = Object.values(this.kinds);
    }
    // Walking refills one kind per frame. A new view needs them all at once.
    for (const { mesh, items, matrices, colors, reach } of this.due.splice(0, moved ? this.due.length : 1)) {
      const to = mesh.instanceMatrix.array, tint = mesh.instanceColor.array, far = reach * zoom;
      let n = 0;
      for (let i = 0; i < items.length; i++) {
        const item = items[i], dx = item.x - x, dz = item.z - z, distance = dx * dx + dz * dz;
        if (item.rank >= this.density || distance > far * far) continue;
        const a = i * 16, b = n * 16;
        for (let k = 0; k < 16; k++) to[b + k] = matrices[a + k];
        // Plants grow in at the edge instead of appearing.
        const grown = 1 - smoothstep(Math.sqrt(distance), far * .8, far);
        if (grown < 1) for (let k = 0; k < 11; k++) to[b + k] *= grown;
        for (let k = 0; k < 3; k++) tint[n * 3 + k] = colors[i * 3 + k];
        n++;
      }
      mesh.count = n;
      mesh.visible = n > 0;
      for (const [attribute, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, n * size);
        attribute.needsUpdate = true;
      }
    }
  }
}
