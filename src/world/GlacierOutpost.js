import * as THREE from '#three';
import { finishCanvas, finishRandom, worldFinish } from './SurfaceFinish.js';

// Crevasses in the authored frame: [west end, east end, z, bend]. Roads and
// objectives are graded afterwards, which leaves natural snow bridges.
const CREVASSES = [[-30, 24, -27, 3], [-29, 24, 27, 4], [-24, 25, -62, 3], [-24, 25, 63, 3]];
function crevasse(x, z) {
  let depth = 0;
  for (const [west, east, line, bend] of CREVASSES) {
    if (x < west || x > east) continue;
    const across = Math.abs(z - line - Math.sin(x * .19 + line) * bend);
    const taper = THREE.MathUtils.smoothstep(x, west, west + 6) * (1 - THREE.MathUtils.smoothstep(x, east - 6, east));
    depth = Math.max(depth, taper * 3.5 * (1 - THREE.MathUtils.smoothstep(across, 1.3, 3.9)));
  }
  return depth;
}

export const glacierOutpost = {
  id: 'glacier_outpost',
  name: 'Glacier Outpost',
  halfSize: 200,
  baseZ: 146,
  airbaseX: -33,
  // Polar twilight: a low sun, long blue shadows and an aurora overhead.
  light: { position: [-128, 44, 66], fill: 1.02, rim: .62, cloud: .1 },
  skyTop: '#1c3768', skyHorizon: '#f0c3ae', aurora: .5,
  look: { mist: [.0024, 5, 6], saturation: 1.16, cool: [.92, .98, 1.12], warm: [1.05, 1, .97] },
  backdrop: { kind: 'icecap', low: '#cfe2f2', high: '#f4f8ff', rock: '#a4bdd8', snowline: 10 },
  strata: .22, groves: 90,
  fogColor: 0xb4bfd6, fogNear: 120, fogFar: 390,
  hemiSky: 0xb9cdf5, hemiGround: 0xa3b5d6, sunColor: 0xffc096, sunIntensity: 1.75,
  waterLevel: 4, waterColor: 0x123d58, waterShallow: 0x549cb3,
  riverCenterX: z => 71 + Math.sin(z * .016) * 7,
  groundStyle: 'snow', propStyle: 'snow_pine', breakableIce: true,
  colors: {
    wet: '#6fb3cb', low: '#c4d9ea', mid: '#e6eef6', high: '#f3f7ff',
    slope: '#b4d4e8', path: '#899aa9', rock: 0x8199b7, crate: 0x728590,
    leaf: 0x415e6b, leafAlt: 0x7892a1, trunk: 0x515465,
  },
  getHeight(x, z) {
    const channel = Math.abs(x - this.riverCenterX(z));
    const shape = THREE.MathUtils.smoothstep(channel, 17, 34);
    const cliffs = 29 * Math.exp(-((x + 77 + Math.sin(z * .018) * 14) ** 2) / 1200) +
      23 * Math.exp(-((x - 133) ** 2) / 950);
    const ridges = (Math.sin(x * .043 + z * .032) + Math.cos(z * .055) * .45) * 1.9;
    return THREE.MathUtils.lerp(-6.5 + Math.sin(z * .041), 7.2 + cliffs + ridges, shape) - crevasse(x, z) * shape;
  },
  landmark: {
    name: 'Aurora Research Station', site: [-30, -1, 12],
    path: [[-41, -102, 14], [-44, -57, 18], [-30, -12, 12], [-30, 10, 12], [-45, 56, 18], [-43, 105, 14]],
    spur: [[-70, -4, 24], [-50, -4, 18], [-30, -1, 12], [0, 0, 8]],
    outpost: ['East Shore Beacon', 121, 73, 22, 'post'],
    description: 'Take the geothermal vents, flank through cliff ice caves, move unseen along the crevasses, or cross breakable shelf ice around the trapped icebreaker.',
  },
  battlefield: {
    objectives: [['A', 'South Steam Vent', 11, -83, 8], ['B', 'Geothermal Field', 12, 0, 8], ['C', 'North Steam Vent', 12, 82, 8]],
    road: [[-2, -109, 8], [-7, -57, 8.6], [-4, -10, 8], [-5, 37, 8], [-3, 104, 8]],
    flank: [[28, -111, 8], [29, -52, 8], [28, 0, 8], [29, 52, 8], [28, 109, 8]],
    buildings: [
      ['South Ice Cavern', -50, -60, 18, 'ice_cave', 0xa9d2e9],
      ['North Ice Cavern', -51, 59, 18, 'ice_cave', 0xb6dce9],
      ['Vent Pump House', 26, -42, 8, 'warehouse', 0x98aebf],
      ['Satellite Control', -18, 42, 9, 'relay', 0xa7b8c2],
      ['Fjord Landing', 111, -57, 10, 'post', 0x8caac1],
    ],
    cover: [[12, -113, 'rock'], [23, -69, 'crate'], [-19, -43, 'sandbag'], [4, -18, 'rock'],
      [22, 13, 'sandbag'], [-17, 27, 'rock'], [23, 67, 'crate'], [9, 104, 'rock']],
    wall: 0xbed9e7, roof: 0x4e708e, interior: 0xa7c1d7, finish: 'corrugated', accent: '#90dce7',
  },
};

const CELL = 11;

export class SeaIce {
  constructor(terrain) {
    this.terrain = terrain;
    this.surface = terrain.getWaterLevel() + .085;
    this.tiles = new Map();
    this.broken = new Set();
    this.revision = 0;
    const def = terrain.mapDef;
    for (let row = -Math.floor(terrain.halfSize / CELL) + 1; row < Math.floor(terrain.halfSize / CELL) - 1; row++) {
      const z = (row + .5) * CELL;
      const center = def.riverCenterX(z);
      const channelHalf = 10 + (Math.sin(row * .66) + 1) * 4;
      for (let column = Math.floor((center - 70) / CELL); column <= Math.ceil((center + 70) / CELL); column++) {
        const x = (column + .5) * CELL;
        if (Math.abs(x - center) < channelHalf + CELL / 2 ||
            this.terrain.getHeight(x, z) >= this.surface - .65) continue;
        const edge = Math.abs(x - center);
        // A wide central lead stays open for boats. Breaks in the shelves give both shores access.
        if (edge < 29 && Math.sin(row * 2.41 + column * .47) < -.72) continue;
        const key = this.key(x, z);
        this.tiles.set(key, { x, z, index: this.tiles.size });
      }
    }
    if (!terrain.headless) this.buildMesh();
  }

  key(x, z) { return Math.floor(z / CELL) * 512 + Math.floor(x / CELL); }

  supports(x, z) {
    const key = this.key(x, z);
    return this.tiles.has(key) && !this.broken.has(key);
  }

  buildMesh() {
    const texture = finishCanvas(256, 256, (ctx, size) => {
      const ramp = ctx.createLinearGradient(0, 0, size, size);
      ramp.addColorStop(0, '#b8d7e6');
      ramp.addColorStop(.55, '#7dabbf');
      ramp.addColorStop(1, '#a6cadb');
      ctx.fillStyle = ramp;
      ctx.fillRect(0, 0, size, size);
      const random = finishRandom(3901);
      for (let i = 0; i < 32; i++) {
        ctx.strokeStyle = i % 3 ? '#e1f6fff0' : '#2b6d92a0';
        ctx.lineWidth = i % 4 === 0 ? 2.2 : .8;
        ctx.beginPath();
        const x = random() * size, y = random() * size;
        ctx.moveTo(x, y);
        ctx.lineTo(x + 12 + random() * 28, y - random() * 16);
        ctx.lineTo(x + 35 + random() * 38, y + random() * 24);
        ctx.stroke();
      }
    });
    const material = new THREE.MeshStandardMaterial({ map: texture, roughness: .48, metalness: .09 });
    material.userData.ownedMap = true;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL + .025, .24, CELL + .025), material, this.tiles.size);
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const matrix = new THREE.Matrix4();
    const tint = new THREE.Color();
    for (const tile of this.tiles.values()) {
      this.mesh.setMatrixAt(tile.index, matrix.makeTranslation(tile.x, this.surface - .12, tile.z));
      const shade = .88 + .12 * Math.sin(tile.x * .35 + tile.z * .11);
      this.mesh.setColorAt(tile.index, tint.setRGB(shade, shade, 1));
    }
    this.terrain.group.add(this.mesh);
  }

  breakTile(key) {
    const tile = this.tiles.get(key);
    if (!tile || this.broken.has(key)) return false;
    this.broken.add(key);
    if (this.mesh) {
      this.mesh.setMatrixAt(tile.index, new THREE.Matrix4().makeScale(0, 0, 0));
      this.mesh.instanceMatrix.addUpdateRange(tile.index * 16, 16);
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    return true;
  }

  breakFromBlast(center, radius, damage, engine, shell) {
    const reach = Math.min(17, radius * (shell ? 1.05 : .7));
    if (damage < 45 || Math.abs(center.y - this.surface) > reach * .8) return;
    let changed = false;
    for (let row = Math.floor((center.z - reach) / CELL); row <= Math.floor((center.z + reach) / CELL); row++) {
      for (let col = Math.floor((center.x - reach) / CELL); col <= Math.floor((center.x + reach) / CELL); col++) {
        const tile = this.tiles.get(row * 512 + col);
        if (!tile || Math.hypot(Math.max(0, Math.abs(tile.x - center.x) - CELL * .5),
          Math.max(0, Math.abs(tile.z - center.z) - CELL * .5)) > reach) continue;
        if (this.breakTile(row * 512 + col)) {
          changed = true;
          engine?.effects.spawnWaterWake({ x: tile.x, y: this.surface, z: tile.z }, { x: .75, z: .25 }, 13);
        }
      }
    }
    if (changed) {
      this.revision++;
      this.terrain.navigation?.clearCache();
    }
  }

  sync(revision, broken) {
    if (revision === this.revision) return;
    for (const key of broken) this.breakTile(key);
    this.revision = revision;
    this.terrain.navigation?.clearCache();
  }
}

export function buildVents(terrain) {
  terrain.steamVents = [];
  const { scale } = terrain.mapDef;
  const springs = terrain.conquestPoints.map(p => [p.x + 5, p.z - 3, 4.6]);
  for (const [x, z, r] of [[1, -13, 5], [22, 9, 5.5], [2, 14, 4.4], [20, -70, 4.6], [20, 71, 4.6]]) springs.push([x * scale, z * scale, r]);
  for (const [x, z, radius] of springs) {
    if (terrain._structureAt(x, z, 6)) continue;
    const y = terrain.getHeight(x, z);
    terrain.steamVents.push({ x, y: y + .28, z });
    if (terrain.headless) continue;
    // A hot spring: turquoise water inside mineral terraces, draped over the ground.
    const geometry = new THREE.RingGeometry(.05, radius, 40, 12).rotateX(-Math.PI / 2), { position } = geometry.attributes;
    const color = new Float32Array(position.count * 3), tint = new THREE.Color();
    const rings = [[0, 0x07495f], [.42, 0x14a3b4], [.60, 0x7fe3cf], [.68, 0xe7d9a0], [.80, 0xc98a4a], [.92, 0xb9a99a], [1, 0xdfe9f2]];
    for (let i = 0; i < position.count; i++) {
      const px = position.getX(i), pz = position.getZ(i), angle = Math.atan2(pz, px);
      const wobble = 1 + .13 * Math.sin(angle * 3 + x) + .07 * Math.sin(angle * 7 + z);
      const t = Math.hypot(px, pz) / radius, k = Math.max(1, rings.findIndex(([at]) => at >= t));
      tint.setHex(rings[k - 1][1]).lerp(new THREE.Color(rings[k][1]), (t - rings[k - 1][0]) / (rings[k][0] - rings[k - 1][0]));
      color.set([tint.r, tint.g, tint.b], i * 3);
      position.setXYZ(i, px * wobble, terrain.getHeight(x + px * wobble, z + pz * wobble) - y + .05, pz * wobble);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    const spring = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .16, metalness: .1,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 }));
    spring.position.set(x, y, z);
    spring.receiveShadow = true;
    terrain.group.add(spring);
  }
}

const red = 0xd8472f, orange = 0xe8872c, navy = 0x29445f, hullWhite = 0xe9eef2;
const lit = (hex, power) => new THREE.Color(hex).multiplyScalar(power);

// Blue glacier ice, brighter where it is thin.
let iceSkin = null;
function spire(seed) {
  const geometry = new THREE.ConeGeometry(1, 3.4, 7, 5), { position } = geometry.attributes, random = finishRandom(seed);
  const lean = [(random() - .5) * .9, (random() - .5) * .9], turn = random() * 6;
  for (let i = 0; i < position.count; i++) {
    const y = (position.getY(i) + 1.7) / 3.4, a = Math.atan2(position.getZ(i), position.getX(i)), r = Math.hypot(position.getX(i), position.getZ(i));
    const jag = 1 + .34 * Math.sin(a * 2 + turn + y * 3) + .18 * Math.sin(a * 5 - turn);
    position.setXYZ(i, Math.cos(a) * r * jag + lean[0] * y * y, y * 3.4 - .4, Math.sin(a) * r * jag + lean[1] * y * y);
  }
  const flat = geometry.toNonIndexed();
  flat.computeVertexNormals();
  geometry.dispose();
  return flat;
}

const icebreaker = k => {
  k.on('metal', () => {
    k.hull(red, [[-24, 5.8], [-19, -1.5], [20, -1.5], [22, 5.2]], 8.4, .5);
    k.hull(0x2a2f38, [[-20.5, .2], [-19.4, -1.6], [20.4, -1.6], [20.8, .2]], 8.8, .5);
    k.box(0x7d5a43, 0, 5.75, 0, 8.6, .3, 43);
    for (const x of [-4.5, 4.5]) { k.box(hullWhite, x, 6.7, 0, .1, .1, 42); for (let z = -20; z <= 20; z += 4) k.box(hullWhite, x, 6.3, z, .1, .9, .1); }
    k.box(hullWhite, 0, 8.1, 6, 7.6, 4.5, 13);
    k.box(hullWhite, 0, 11.7, 4.4, 7.2, 2.8, 8);
    k.box(hullWhite, 0, 14.3, 3, 8.8, 2.5, 4.6);
    k.box(0x1d3346, 0, 14.6, .66, 8.2, 1.1, .1);
    for (const x of [-4.42, 4.42]) k.box(0x1d3346, x, 14.6, 3, .1, 1.1, 3.8);
    k.box(orange, 0, 14.4, 11, 3.2, 5.4, 4); k.box(0x22262d, 0, 17.2, 11, 3.3, .5, 4.1);
    k.drum(hullWhite, 0, 18, 3, .2, 5); k.box(hullWhite, 0, 19.2, 3, 4.6, .14, .14); k.ball(hullWhite, 0, 16.2, 4.4, .9);
    k.beam(orange, [0, 6, -10], [0, 14, -10], .7); k.beam(orange, [0, 13.6, -10], [0, 11, -21], .45); k.beam(0x3a3f47, [0, 11, -21], [0, 7, -21], .08);
    for (const x of [-2.4, 2.4]) k.box(x < 0 ? 0x3d7f96 : orange, x, 7, -14.5, 2.4, 2.4, 6);
    for (const x of [-4.1, 4.1]) k.pipe(orange, x, 10.9, 10.5, .75, 4.6, 'z', 10);
  });
  k.on('glow', () => {
    for (const x of [-3.83, 3.83]) for (let z = 1; z <= 11; z += 2) { k.box(lit(0xffd58c, 1.9), x, 8.8, z, .06, .55, .7); k.box(lit(0xffd58c, 1.5), x, 7, z, .06, .5, .6); }
    k.ball(lit(0xff4a38, 4), 0, 20.6, 3, .2); k.box(lit(0xffffff, 3), 0, 13.2, .6, 1.6, .3, .1);
  });
};
const fuselage = k => k.on('metal', () => {
  k.pipe(0xc9d2d8, 0, 1.9, 0, 2.1, 13, 'z', 16);
  k.pipe(orange, 0, 1.9, -3.4, 2.13, 1.3, 'z', 16);
  const nose = k.ball(0xc9d2d8, 0, 1.9, -6.4, 2.09); nose.scale.z = 1.25;
  k.box(0x1d2b38, 0, 2.9, -7.7, 2.3, .7, 1.1, 0, 0, .5);
  k.box(0x2a2624, 0, 1.9, 6.5, 3.2, 3.2, .12);
  for (const x of [-2.06, 2.06]) for (let z = -4; z < 6; z += 1.7) k.box(0x1b2a36, x, 2.4, z, .12, .5, .5);
  k.box(0xb7c1c8, 5.8, 2.8, 0, 8.6, .32, 3.2, 0, -.07); k.pipe(0x8e999f, 5.4, 2.2, -1.2, .75, 3, 'z', 12);
  for (const a of [.4, 2.5, 4.6]) k.box(0x343a3f, 5.4 + Math.cos(a) * .9, 2.2 + Math.sin(a) * .9, -2.75, .24, 1.9, .1, 0, a + Math.PI / 2);
});
const tailplane = k => k.on('metal', () => {
  k.pipe(0xc9d2d8, 0, 1.6, 0, 1.6, 6, 'z', 14).geometry.scale(1, 1, 1);
  k.box(orange, 0, 4.6, 2, .3, 4.4, 2.6, 0, 0, -.22); k.box(0xb7c1c8, 0, 2.4, 2.4, 8.4, .24, 1.9);
  k.box(0x2a2624, 0, 1.6, -3.02, 2.3, 2.3, .1);
});
const module = color => k => {
  k.on('metal', () => {
    k.hull(color, [[-5, 1.4], [5, 1.4], [5.5, 2.6], [5, 4.3], [-5, 4.3], [-5.5, 2.6]], 4.2, .2);
    k.box(hullWhite, 0, 2.85, 0, 4.7, .5, 10.3);
    for (const x of [-1.7, 1.7]) for (const z of [-4, 0, 4]) k.box(0x5a6670, x, .5, z, .32, 2.2, .32);
    k.box(0x46525c, 0, .85, -6.3, 1.7, .16, 1.8); k.box(0x46525c, 0, .35, -7.3, 1.7, .16, 1);
    k.drum(0x75828c, 1.2, 5.3, 3, .14, 1.8);
  });
  k.on('glow', () => { for (const x of [-2.42, 2.42]) for (const z of [-3, 0, 3]) k.box(lit(0xffcf82, 2.1), x, 3.1, z, .06, .8, 1.3); });
};
const dome = k => {
  k.on('metal', () => {
    k.drum(navy, 0, .5, 0, 4.4, 1.4, 4.4, 20);
    const shell = k.mesh(hullWhite, new THREE.IcosahedronGeometry(4.3, 2).toNonIndexed(), 0, 1.1, 0); shell.geometry.computeVertexNormals();
  });
  k.on('glow', () => k.box(lit(0xffcf82, 1.8), 0, 1.9, -4.32, 1.3, 1.7, .1));
};
const tanks = k => k.on('metal', () => {
  for (const x of [-1.6, 1.6]) { k.pipe(x < 0 ? 0xd8dee2 : orange, x, 1.75, 0, 1.35, 6.4, 'z', 16); for (const z of [-2.2, 2.2]) k.box(0x4a545d, x, .5, z, 2.2, 1.1, .4); }
  k.beam(0x6a757d, [-1.6, 3.2, 0], [1.6, 3.2, 0], .1, 6);
});
const snowcat = k => k.on('metal', () => {
  for (const x of [-1.25, 1.25]) { k.hull(0x25292e, [[-2.4, .3], [-1.9, 0], [1.9, 0], [2.4, .3], [2.2, .95], [-2.2, .95]], .8).position.x = x; }
  k.box(orange, 0, 1.6, -.5, 2.3, 1, 3.4); k.box(orange, 0, 2.5, .2, 2.2, 1.1, 1.8); k.box(0x1c2c38, 0, 2.55, .2, 2.26, .65, 1.5);
  k.box(0xe8c13a, 0, .75, -2.9, 3.4, 1.1, .2);
});
const turbine = k => k.on('metal', () => { k.drum(hullWhite, 0, 9, 0, .55, 18, .3, 14); k.box(hullWhite, 0, 18.1, .3, .9, .9, 2.4); });
const marker = k => { k.drum(0x2b2f35, 0, 1.2, 0, .045, 2.6, .045, 6); k.box(red, .34, 2.2, 0, .66, .42, .03); };
const mast = k => {
  k.on('metal', () => {
    for (let i = 0; i < 9; i++) for (const [x, z] of [[-.45, -.3], [.45, -.3], [0, .5]]) k.box(i % 2 ? hullWhite : red, x, 1 + i * 2, z, .09, 2, .09);
    for (const a of [0, 2.1, 4.2]) k.beam(0x39424a, [0, 16, 0], [Math.cos(a) * 7, .1, Math.sin(a) * 7], .035, 4);
  });
  k.on('glow', () => { for (const y of [10, 19]) k.ball(lit(0xff3b2e, 4), 0, y, 0, .2); });
};

export function dressGlacier(d) {
  const { terrain } = d, { scale } = d;
  const river = z => terrain.mapDef.riverCenterX(z);
  // The icebreaker is held in the western shelf, clear of the boat channel.
  const z = 22 * scale, x = river(z) - 40;
  terrain.seaIce && d.put('icebreaker', icebreaker, { x, z }, { y: terrain.seaIce.surface + .4, roll: .045,
    solid: { box: [9.4, 44], height: 7.5, fixed: true } });
  const wreck = d.spot(2, -40, 7.5, { slope: .82 });
  d.put('fuselage', fuselage, wreck, { yaw: 0, sink: .35, roll: -.05, solid: { box: [4.6, 14.5], height: 3.7, hp: 3200 } });
  if (wreck) d.put('tailplane', tailplane, d.spot(wreck.x / scale + 7, wreck.z / scale + 11, 3.6, { slope: .8 }), { yaw: Math.PI, sink: .3, solid: { box: [3.4, 6], height: 3.1, hp: 1900 } });

  // Research camp around the station, with a second cluster by each vent field.
  for (const [i, [mx, mz, turn]] of [[-17, -16, 0], [-15, 16, 1], [-22, 62, 0], [-19, -78, 1], [20, 32, 0], [19, -23, 1], [115, 20, 0], [118, -24, 1]].entries()) {
    const color = [red, orange, 0x2f7f97][i % 3];
    d.put(`module ${i % 3}`, module(color), d.spot(mx, mz, 6.5, { slope: .86 }), { yaw: turn * Math.PI / 2, solid: { box: [4.7, 11], height: 4.4, hp: 2100 } });
  }
  for (const [mx, mz] of [[-20, -30], [-14, 82], [122, 44], [-30, 24]]) d.put('dome', dome, d.spot(mx, mz, 5, { slope: .84 }), { solid: { radius: 4.3, height: 5, hp: 2300 } });
  for (const [mx, mz] of [[20, -50], [-14, -52], [21, 48], [-13, 34], [112, -40]]) d.put('tanks', tanks, d.spot(mx, mz, 4.2), { solid: { box: [6, 6.6], height: 3.1, hp: 1300 } });
  for (const [mx, mz] of [[6, -58], [-12, 5], [21, 88], [5, 52], [-15, -94], [108, 4]]) d.put('snowcat', snowcat, d.spot(mx, mz, 3), { yaw: Math.PI / 2 * Math.round(d.random() * 3), solid: { box: [3.4, 5.4], height: 2.9, hp: 1400 } });
  for (const [mx, mz] of [[-34, 14], [20, -96], [126, 58]]) d.put('mast', mast, d.spot(mx, mz, 2, { slope: .7 }), { solid: { radius: .7, height: 18, fixed: true } });
  for (const route of [0, 1]) d.along(route, 17, route ? 5.4 : 7.2, p => {
    if (!terrain._structureAt(p.x, p.z, 1) && terrain.getHeight(p.x, p.z) > d.water + .3) d.put('marker', marker, p, { yaw: .5 });
  });

  // Ice spires crowd the crevasse lips and the foot of the cliffs.
  const spires = [];
  const ice = (p, size) => {
    const variant = Math.floor(d.random() * 4);
    const entry = d.put('ice anchor', () => {}, p, { yaw: d.random() * 6.28, size, sink: .3, solid: { radius: 1.05, height: 2.6, hp: 1700, kind: 'rock', surface: 'rock' } });
    if (entry && !terrain.headless) spires.push({ entry, variant });
  };
  for (const [west, east, line] of CREVASSES) for (let i = 0; i < 15; i++) {
    const px = THREE.MathUtils.lerp(west, east, i / 14) * scale, pz = (line + (i % 2 ? 6.6 : -6.6) + d.random() * 2) * scale;
    if (d.free(px, pz, 1.6, { slope: .75 })) ice({ x: px, z: pz }, 1 + d.random() * 1.5);
  }
  d.scatter(74, 2.2, p => ice(p, 1.2 + d.random() ** 2 * 2.8), { slope: .55, where: (px, pz, y) => y > 13 || Math.abs(px - river(pz)) < 62 });
  if (terrain.seaIce) for (let i = 0; i < 26; i++) {
    const pz = (i / 25 * 2 - 1) * (terrain.halfSize - 40), side = i % 2 ? 1 : -1, px = river(pz) + side * (36 + d.random() * 20);
    if (Math.abs(pz - z) < 34 && side < 0 || !terrain.seaIce.supports(px, pz)) continue;
    ice({ x: px, z: pz }, 1.4 + d.random() * 1.9);
  }
  if (terrain.headless) return;
  iceSkin = worldFinish(0xa9dcf5, 'stone', 5, .24, .2, 0xf2f8ff);
  const shapes = [spire(3), spire(8), spire(21), spire(40)];
  for (const { entry, variant } of spires) {
    const mesh = new THREE.Mesh(shapes[variant], iceSkin);
    mesh.castShadow = mesh.receiveShadow = true;
    entry.mesh.add(mesh);
  }

  // Wind turbines on the western cliff turn slowly in the katabatic wind.
  const rotors = [];
  for (const [mx, mz] of [[-78, -48], [-82, -6], [-76, 40]]) {
    const p = { x: mx * scale, z: mz * scale };
    d.put('turbine', turbine, p, { sink: .5 });
    const rotor = new THREE.Group(), blade = new THREE.BoxGeometry(.5, 8, .12).translate(0, 4, 0);
    for (let i = 0; i < 3; i++) {
      const mesh = new THREE.Mesh(blade, d.materials.metal);
      if (!blade.attributes.color) blade.setAttribute('color', new THREE.Float32BufferAttribute(new Array(blade.attributes.position.count * 3).fill(.86), 3));
      mesh.rotation.z = i * Math.PI * 2 / 3;
      mesh.castShadow = true;
      rotor.add(mesh);
    }
    rotor.position.set(p.x, terrain.getHeight(p.x, p.z) + 17.6, p.z - 1.05);
    rotor.rotation.z = mz;
    terrain.group.add(rotor);
    rotors.push(rotor);
  }
  d.chainMotion(dt => { for (const rotor of rotors) rotor.rotation.z += dt * .9; });
}
