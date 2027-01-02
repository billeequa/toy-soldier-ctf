import { trenchAssault } from '../entities/TrenchAssault.js';
import * as THREE from '#three';

// The Western Front, 1917: two trench systems facing each other across a mile
// of shell holes. Everything is laid out in the authored frame (400 m square).
const smooth = THREE.MathUtils.smoothstep, clamp = THREE.MathUtils.clamp, SCALE = 1.875;
const hash = (x, z, n = 0) => {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(n, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const value = (x, z) => {
  const i = Math.floor(x), j = Math.floor(z), u = smooth(x - i, 0, 1), v = smooth(z - j, 0, 1);
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(hash(i, j), hash(i + 1, j), u), THREE.MathUtils.lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
};

const WATER = 3.4, DEEP = 2.35;
// Fire and support trenches run across the front in square traverses; the
// communication trenches tie them together. `foe` is the side facing the enemy.
const ACROSS = [], ALONG = [];
for (const side of [-1,1]) {
  for (const [distance,from,to] of [[23,-102,60],[46,-122,64],[66,-118,62],[88,-112,60],[108,-99,55]]) {
    ACROSS.push({ z: side*distance, from, to, foe: -side, wire: distance === 46 });
  }
  for (const x of [-94,-66,-46,-18,26,49]) {
    const end = x === -66 || x === 26 ? 110 : 90;
    ALONG.push({ x, from: side < 0 ? -end : 21, to: side < 0 ? -21 : end });
  }
}
const traverse = (t, phase) => clamp(Math.sin(t * .24 + phase) * 1.9, -1, 1) * 2.1;
const acrossAt = (line, x) => line.z + traverse(x, line.z);
const alongAt = (line, z) => line.x + traverse(z, line.x) * .7;
/** Shelled-in stretches every so often, where men and tanks can cross. */
const fallen = (t, seed) => smooth(Math.abs(((t + seed * 1.7 + 600) % 34) - 17), 2.4, 6);

function trenchAt(x, z) {
  let depth = 0, bank = 0, communication = 0;
  for (const line of ACROSS) {
    if (Math.abs(z - line.z) > 9 || x < line.from - 4 || x > line.to + 4) continue;
    const off = z - acrossAt(line, x), reach = smooth(x, line.from - 4, line.from + 2) * (1 - smooth(x, line.to - 2, line.to + 4));
    const open = fallen(x, line.z) * reach;
    depth = Math.max(depth, (1 - smooth(Math.abs(off), .8, 2.45)) * open);
    const front = off * line.foe;
    bank = Math.max(bank, smooth(front, 2, 3) * (1 - smooth(front, 3.6, 5.6)) * open * .5);
  }
  for (const line of ALONG) {
    if (Math.abs(x - line.x) > 6 || z < line.from - 2 || z > line.to + 2) continue;
    const width = 1 - smooth(Math.abs(x - alongAt(line, z)), .75, 2.3);
    communication = Math.max(communication, width);
    depth = Math.max(depth, width * (.3 + fallen(z, line.x) * .7));
  }
  return { depth, bank, communication };
}

/** Overlapping shell holes: a crater depth and a thrown-up rim, in metres. */
function shelling(x, z) {
  const front = 1 - smooth(Math.abs(z), 58, 112), density = .2 + front * .76;
  const cell = 7.2, ci = Math.floor(x / cell), cj = Math.floor(z / cell);
  let hole = 0, rim = 0;
  for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
    if (hash(i, j, 1) > density) continue;
    const r = 2 + hash(i, j, 2) ** 1.7 * 3.6, d = Math.hypot(x - (i + hash(i, j, 3)) * cell, z - (j + hash(i, j, 4)) * cell) / r;
    if (d > 1.5) continue;
    hole = Math.max(hole, (1 - smooth(d, .1, 1)) * Math.min(3.1, r * SCALE * .37));
    rim = Math.max(rim, smooth(d, .7, 1) * (1 - smooth(d, 1.02, 1.5)) * r * .16);
  }
  return rim * (1 - Math.min(1, hole)) - hole;
}

export const flandersField = {
  id: 'flanders_field',
  npcPackage: trenchAssault({ lanes: [-18, 26, -46, 49], lines: [23, 46, 66] }),
  name: 'Flanders Field',
  halfSize: 200, baseZ: 146, airbaseX: -33,
  // A low sun burning through smoke over wet clay.
  light: { position: [-118, 78, 84], fill: 1.3, rim: .6, cloud: .72 },
  skyTop: '#6f7f8b', skyHorizon: '#e3cda6',
  look: { mist: [.0062, 5, 7], saturation: .88, cool: [.95, 1, 1.03], warm: [1.06, 1.01, .92] },
  backdrop: { kind: 'plain', low: '#6d6a4a', high: '#7d7a5c', rock: '#5f5744', snowline: 60, accents: ['#4c4a38', '#66603f', '#57523c'] },
  fogColor: 0xc3b99f, fogNear: 82, fogFar: 330,
  hemiSky: 0xcfd6d8, hemiGround: 0x94805f, sunColor: 0xffdcae, sunIntensity: 2,
  waterLevel: WATER, waterColor: 0x4a4a38, waterShallow: 0x857a5a,
  riverCenterX: z => 88 + 5 * Math.sin(z * .02),
  groundStyle: 'mud', propStyle: 'flanders', grassHeight: .34,
  litter: { colors: [0xd3221c, 0xb9150f, 0xe23a22, 0xc81d18], count: 15000, upright: .2, size: 1.55 },
  colors: {
    wet: '#66523a', low: '#75683f', mid: '#7b7443', high: '#7f7d4c',
    slope: '#75624a', path: '#84745a', rock: 0x77736a, crate: 0x7d6a4a,
    leaf: 0x55583a, leafAlt: 0x7c7a4a, trunk: 0x4a3f34,
  },
  surf: .07, waterClarity: .55,
  /** How torn up the ground is, for painting: 0 turf, 1 bare wet clay. */
  churn(x, z) {
    const shells = shelling(x, z), { depth, bank } = trenchAt(x, z);
    return clamp(Math.max(depth * 1.2, bank * 1.3, -shells * .62, shells * 1.1, (1 - smooth(Math.abs(z), 26, 52)) * .5), 0, 1);
  },
  trenchProfile: trenchAt,
  inTrench(x, z) { return trenchAt(x, z).depth > .06; },
  getHeight(x, z) {
    // Reserve lines on slightly higher ground, a low ridge in the middle and
    // the Messines slope along the western edge.
    let land = 5.7 + (value(x / 26 + 5, z / 26) - .5) * 1.5 + smooth(Math.abs(z), 104, 132) * 1.8 +
      3 * Math.exp(-(((x + 20) / 52) ** 2) - (z / 21) ** 2) + 11 * smooth(-x, 104, 168) + 7 * smooth(x, 128, 190);
    const calm = Math.hypot(x, Math.abs(z) - 146);
    land += shelling(x, z) * smooth(calm, 16, 30);
    const { depth, bank } = trenchAt(x, z);
    land = Math.max(land + bank, land + bank * 1.2);
    // Trench floors stay just clear of the water table.
    if (depth) land = THREE.MathUtils.lerp(land, Math.max(WATER + .5, Math.min(land, 6.4) - DEEP), depth);
    const canal = Math.abs(x - this.riverCenterX(z));
    return THREE.MathUtils.lerp(.7, land, smooth(canal, 8.5, 17));
  },
  landmark: {
    name: 'Cloth Hall', site: [-34, 0, 9],
    path: [[-12, -108, 7.2], [-31, -70, 6.4], [-37, -40, 6.4], [-34, -14, 9], [-34, 14, 9], [-37, 40, 6.4], [-31, 70, 6.4], [-12, 108, 7.2]],
    spur: [[-74, -5, 7.4], [-52, -2, 8.4], [-34, 0, 9], [-19, 7, 9], [-2, 7, 9]],
    outpost: ['Messines Post', -96, 6, 9, 'post'],
    description: 'Five trench lines on each side face off over flooded shell holes. Work along the traverses, hold the ruined Cloth Hall, or bring armour through the wire.',
  },
  battlefield: {
    objectives: [['A', 'Tyne Dugouts', -9, -74, 7], ['B', 'Passchendaele Ridge', 0, 0, 9], ['C', 'Hill 60 Works', -9, 74, 7]],
    road: [[-3, -112, 7.2], [5, -60, 6.6], [10, -24, 7.6], [10, 24, 7.6], [5, 60, 6.6], [-3, 112, 7.2]],
    flank: [[34, -112, 7.2], [47, -64, 6.4], [53, -22, 6.4], [53, 22, 6.4], [47, 64, 6.4], [34, 112, 7.2]],
    buildings: [
      ['Brewery Cellars', -21, -76, 7, 'warehouse', 0x9b5a41],
      ['Menin Estaminet', -10, -12, 9, 'lodge', 0xb09a78],
      ['Dressing Station', -21, 76, 7, 'lodge', 0x8f8a78],
      ['Canal Lock House', 68, 0, 6.6, 'post', 0x9a5f48],
    ],
    cover: [[-24, -58, 'sandbag'], [14, -72, 'crate'], [22, -36, 'sandbag'], [-6, -32, 'sandbag'], [20, -8, 'sandbag'], [-52, -20, 'bunker'],
      [20, 10, 'sandbag'], [-8, 30, 'sandbag'], [24, 36, 'crate'], [-24, 58, 'sandbag'], [14, 72, 'crate'], [-52, 22, 'bunker'],
      [-86, -30, 'sandbag'], [-86, 34, 'sandbag'], [38, -4, 'bunker']],
    wall: 0xa1937a, roof: 0x5a4c3e, finish: 'masonry', accent: '#d8b25a', interior: 0x9b8768,
  },
};

// ---- Set dressing ----------------------------------------------------------
const PLANK = [0x6d5840, 0x5e4a34, 0x7a6348], BRICK = [0x86604c, 0x745141, 0x937060, 0x65493d], STONE = [0x9b9180, 0x8a8071, 0xaba18f];
const pick = (list, i) => list[Math.abs(i) % list.length];
const sack = (k, x, y, z, i, w = .36) => { const b = k.mesh(pick([0x9c8c66, 0x8d7f5c, 0xa79770, 0x7f7253], i), new THREE.SphereGeometry(w, 7, 4), x, y, z); b.scale.set(1, .48, .7); };
const breastwork = k => { for (let row = 0; row < 3; row++) for (let i = 0; i < 7 - row; i++) sack(k, (i - (6 - row) / 2) * .6, .14 + row * .28, (i * 5 % 3 - 1) * .03, i * 3 + row); };
// Planks hold back the cut face of a trench and the earth is packed in behind
// them up to the bank, so the wall is solid and its top can be walked on.
const WALL = { length: 4.1, height: 2.4, depth: 2.3, fall: .5 };
const boards = k => {
  const front = WALL.depth / 2;
  k.hull(0x604c36, [[front - .06, -.1], [front - .06, WALL.height - .03], [-front, WALL.height - WALL.fall], [-front, -.1]], WALL.length);
  // Turf and spoil thrown on top, overlapping the next length of wall.
  for (let i = 0; i < 21; i++) {
    const row = Math.floor(i / 7), x = (i % 7 - 3) * .66 + (row % 2 - .5) * .3, z = front - .3 - row * .8 - (i * 5 % 3) * .1;
    const sod = k.mesh(pick([0x6b5735, 0x6f5a40, 0x604e30, 0x75613a], i * 3 + row), new THREE.SphereGeometry(1, 7, 4), x, WALL.height - .05 - WALL.fall * (front - z) / WALL.depth, z);
    sod.scale.set(.62 + (i * 7 % 4) * .06, .09 + (i * 3 % 4) * .02, .5 + (i * 5 % 3) * .08);
    sod.rotation.y = i * 1.3;
  }
  const before = k.layer.length;
 for (let y = 0; y < 5; y++) k.box(pick(PLANK, y * 2), 0, .24 + y * .46, (y % 2) * .03, 4.3, .42, .07, 0, (y % 3 - 1) * .008); for (const x of [-1.9, 0, 1.9]) k.box(0x4a3827, x, 1.2, .08, .13, 2.7, .12);
  for (const part of k.layer.slice(before)) part.position.z += front;
};
const duckwalk = k => { for (const x of [-.42, .42]) k.box(0x4d3d2b, x, .05, 0, .09, .09, 3.8); for (let i = 0; i < 9; i++) k.box(pick(PLANK, i), 0, .12, (i - 4) * .42, 1.12, .05, .26); };
const wire = k => {
  for (const x of [-2.6, 0, 2.6]) for (const s of [-1, 1]) k.beam(0x4f3f30, [x + s * .55, -.2, -.45], [x - s * .5, 1.15, .4], .075);
  k.on('metal', () => {
    for (let i = 0; i < 9; i++) { const ring = k.mesh(0x6a5344, new THREE.TorusGeometry(.5, .014, 3, 11), (i - 4) * .66, .5, (i % 2 - .5) * .3); ring.rotation.set(0, 1.1 + (i % 3) * .35, 0); }
    for (const [y, z] of [[.4, -.4], [.85, .1], [.45, .5]]) k.beam(0x6a5344, [-3, y, z], [3, y + .06, z], .022);
  });
};
const cross = k => { k.box(0x8d7a5c, 0, .55, 0, .1, 1.25, .07); k.box(0x8d7a5c, 0, .84, 0, .62, .1, .06); k.box(0x6a5a44, 0, .06, .85, .72, .16, 1.7); k.box(0xc9b98f, 0, .84, .036, .3, .06, .01); };
const helmet = k => { cross(k); const h = k.mesh(0x5b5f45, new THREE.SphereGeometry(.17, 10, 5, 0, 7, 0, 1.5), 0, 1.14, 0); h.scale.y = .7; k.drum(0x5b5f45, 0, 1.15, 0, .25, .015, .22, 12); };
const ruin = seed => k => {
  for (let i = 0; i < 9; i++) {
    const h = 1.1 + (Math.sin(i * 1.7 + seed) + 1) * 1.35, x = (i - 4) * .8, window = (i + seed) % 4 === 1 && h > 2.3;
    for (let row = 0; row * .24 < h; row++) {
      const y = row * .24;
      if (window && y > .8 && y < 1.9) continue;
      for (let n = 0; n < 2; n++) k.box(pick(BRICK, i * 5 + row * 3 + n * 2), x + (n - .5) * .4 + (row % 2) * .1, y + .12, (row * 7 % 3 - 1) * .012, .385, .225, .48);
    }
    k.box(pick(BRICK, i + 1), x + .2, .14, .5 + (i % 3) * .28, .5, .3, .4, i);
  }
  k.beam(0x4a3a2a, [-2.6, 2.6, 0], [-.6, .1, 2.6], .2); k.beam(0x4a3a2a, [1.4, 2.4, .1], [2.8, .1, 2.2], .18);
};
const ARMOUR = 0x6f6547, ARMOUR_DARK = 0x4f4934;
// A Mark IV: the rhomboid that gave the tank its silhouette, bogged for good.
const markIV = k => {
  const side = [[-4, 1.15], [-3.1, .25], [2.4, 0], [3.4, .35], [4.05, 1.55], [3.75, 2.2], [2.6, 2.5], [-2.2, 1.95]];
  for (const s of [-1, 1]) {
    k.hull(ARMOUR_DARK, side, .62, .04).position.x = s * 1.32;
    k.hull(ARMOUR, side.map(([z, y]) => [z * .87, 1.2 + (y - 1.2) * .8]), .7, 0).position.x = s * 1.34;
    // Track plates all the way round.
    for (let i = 0; i < side.length; i++) {
      const [az, ay] = side[i], [bz, by] = side[(i + 1) % side.length], length = Math.hypot(bz - az, by - ay), n = Math.max(1, Math.round(length / .34));
      for (let j = 0; j < n; j++) { const t = (j + .5) / n; k.box(j % 2 ? 0x3d3528 : 0x574a37, s * 1.32, ay + (by - ay) * t, az + (bz - az) * t, .68, .12, .28, 0, 0, -Math.atan2(by - ay, bz - az)); }
    }
    // Sponson with its six-pounder.
    k.box(ARMOUR, s * 1.98, 1.25, .5, .75, 1.05, 1.7); k.box(ARMOUR, s * 2.02, 1.25, 1.42, .55, .9, .5, s * .5);
    k.on('metal', () => { k.pipe(0x34312a, s * 2.08, 1.3, 2.2, .085, 1.5, 'z', 9); k.pipe(0x34312a, s * 2.4, 1.3, -.1, .05, .5, 'x', 7); });
    for (let i = 0; i < 9; i++) k.ball(0x7b7152, s * 1.7, 1.75, -2.4 + i * .5, .035);
  }
  k.box(ARMOUR, 0, 1.25, -.2, 2.1, 1.3, 5.6); k.box(ARMOUR, 0, 2.2, 1.5, 1.7, .75, 1.3); k.box(0x1d1b16, 0, 2.3, 2.16, .8, .16, .02);
  k.pipe(ARMOUR_DARK, .35, 2.05, -1.2, .1, 2.6, 'z', 8); for (const z of [-2.2, .1]) k.box(ARMOUR_DARK, 0, 2.62, z, 3.3, .09, .12); k.beam(0x5c4730, [-1.6, 2.72, -1], [1.6, 2.72, -1.1], .24);
  k.box(0x7e2f22, 1.68, 1.6, -1.6, .02, .5, .7); k.box(0xd9d2bd, 1.69, 1.6, -1.6, .02, .5, .2);
};
const wheel = (k, x, y, z, r, lean = 0) => {
  const rim = k.mesh(0x5a4632, new THREE.TorusGeometry(r, .06, 5, 18), x, y, z); rim.rotation.set(0, Math.PI / 2, lean);
  for (let i = 0; i < 6; i++) k.box(0x6b543b, x, y, z, .05, r * 1.95, .06, 0, lean, i * Math.PI / 6);
  k.pipe(0x4a3b2c, x, y, z, .12, .26, 'x', 8);
};
const fieldGun = k => {
  for (const s of [-1, 1]) wheel(k, s * .8, .68, 0, .66);
  k.pipe(0x4a3b2c, 0, .68, 0, .06, 1.6, 'x', 7); k.beam(0x5c6148, [0, .75, 0], [0, .12, -2.5], .2); k.box(0x5c6148, 0, 1.15, .28, 1.35, 1.05, .05, 0, 0, -.12);
  k.on('metal', () => { k.pipe(0x565a48, 0, 1.02, .75, .1, 2.3, 'z', 12); k.pipe(0x3d4035, 0, 1.17, .5, .07, 1.3, 'z', 9); k.box(0x3d4035, 0, 1, -.4, .24, .28, .35); });
};
const limber = k => { for (const s of [-1, 1]) wheel(k, s * .8, .66, 0, .64, s > 0 ? .12 : 0); k.box(0x6a5f42, 0, 1, 0, 1.3, .65, .9); for (const s of [-1, 1]) k.beam(0x5a4632, [s * .4, .8, .4], [s * .4, .15, 3], .09); for (let i = 0; i < 4; i++) k.drum(0xb08d3f, -.45 + i * .3, 1.45, 0, .06, .4, .06, 7); };
const shellDump = k => { for (let row = 0; row < 3; row++) for (let i = 0; i < 7 - row; i++) { const x = (i - (6 - row) / 2) * .3, y = .15 + row * .25; k.pipe(0xa8853b, x, y, -.2, .13, .7, 'z', 8); k.mesh(0x5d6146, new THREE.ConeGeometry(.13, .45, 8), x, y, .37).rotation.x = Math.PI / 2; } k.box(0x6d5840, 1.6, .25, 0, .9, .5, .6, .2); k.box(0x7a6348, 1.55, .72, .05, .85, .45, .55, -.1); };
const signpost = lines => k => { k.box(0x57442f, 0, 1.2, 0, .11, 2.7, .11); lines.forEach((side, i) => { k.box(0x9c8257, side * .5, 2.25 - i * .36, .07, 1.15, .27, .05, 0, side * .04); for (let n = 0; n < 5; n++) k.box(0x2d241a, side * .5 - .4 + n * .19, 2.25 - i * .36, .1, .11, .11, .01); }); };
const stretcher = k => { for (const x of [-.27, .27]) k.box(0x6b543b, x, .22, 0, .05, .05, 2.3); k.box(0xb9ab86, 0, .22, 0, .52, .03, 1.8); k.box(0x8d3b30, 0, .29, -.5, .46, .1, .6); };
const tower = k => {
  for (let y = 0; y < 13; y += .75) {
    const n = Math.round(y / .75);
    for (const s of [-1, 1]) {
      if (y < 9.5 + s * 2) { k.box(pick(STONE, n + 1), s * 2.7, y + .37, 0, .9, .75, 6.2); }
      if (y < 7.5 - s * 3.4) { const arch = y > 1 && y < 5; for (const x of arch ? [-1.8, 1.8] : [-1.4, 0, 1.4]) k.box(pick(STONE, n + Math.round(x)), x, y + .37, s * 2.65, arch ? 1 : 1.42, .75, .9); }
    }
  }
  for (const [x, z, h] of [[-3, -3, 9], [3, -3, 12.5], [3, 3, 11.2], [-3, 3, 5.5]]) { k.box(0x857b6b, x, h / 2, z, 1.1, h, 1.1); k.box(0xa79d8b, x, h, z, 1.4, .3, 1.4); }
  k.mesh(0x857b6b, new THREE.ConeGeometry(.75, 2.6, 4), 3, 13.9, -3).rotation.y = Math.PI / 4;
  for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 3.6 + (i % 5) * .55; k.box(pick(STONE, i), Math.cos(a) * r, .2 + (i % 3) * .14, Math.sin(a) * r, .5 + (i % 4) * .2, .5, .6, i, i * .3, i * .2); }
};
const nave = k => {
  // One long wall with three lancet windows, broken down toward the far end.
  for (let i = 0; i < 16; i++) {
    const x = (i - 7.5) * .8, top = 6.4 - Math.max(0, i - 8) * .62 + Math.sin(i * 2.3) * .4, gap = i % 5 === 2 || i % 5 === 3;
    for (let y = 0; y < top; y += .8) if (!gap || y < 1.4 || y > 4.7) k.box(pick(STONE, i + Math.round(y)), x, y + .4, 0, .8, .8, .7);
    if (i % 5 === 0) k.box(0x857b6b, x, Math.min(top, 4.5) / 2, .75, .7, Math.min(top, 4.5), .9);
  }
  for (let i = 0; i < 12; i++) k.box(pick(STONE, i), (i - 6) * 1.05, .2, -1 - (i % 3) * .5, .6, .45, .5, i);
};
const balloon = k => {
  const body = k.ball(0x8b8a6d, 0, 0, 0, 4.6); body.scale.set(1, 1, 2.1);
  for (const a of [.3, 2.84, -1.57]) { const fin = k.ball(0x7d7c60, Math.cos(a) * 3.2, Math.sin(a) * 3, -8.6, 2.2); fin.scale.set(.75, .75, 1.3); }
  for (const x of [-1.6, 1.6]) for (const z of [-3, 3]) k.beam(0x4a4436, [x, -4, z], [x * .25, -13, z * .15], .05);
  k.box(0x84653f, 0, -13.6, 0, 1.3, 1.1, 1.3); k.beam(0x3d3a33, [0, -14, 0], [0, -76, 0], .06);
};

export function dressFlanders(d) {
  const { terrain } = d, s = d.scale, world = (x, z) => ({ x: x * s, z: z * s });
  const height = (x, z) => terrain.getHeight(x, z), clear = (p, r = 2) => !terrain._structureAt(p.x, p.z, r) && !terrain._inAirfield(p.x, p.z);

  // Line the trenches wherever grading for roads and buildings left them open.
  const lineTrench = (centre, from, to, foe) => {
    const step = 4.1 / s;
    for (let t = from, i = 0; t < to; t += step, i++) {
      const [ax, az] = centre(t), [bx, bz] = centre(t + step), a = world(ax, az), b = world(bx, bz);
      const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz), yaw = Math.atan2(-dz, dx);
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, nx = -dz / length, nz = dx / length, floor = height(mid.x, mid.z);
      const deep = [-1, 1].every(side => height(mid.x + nx * side * 5, mid.z + nz * side * 5) - floor > 1.5) && Math.abs(height(a.x, a.z) - height(b.x, b.z)) < .5;
      if (!deep || !clear(mid) || terrain.trenches.some(l => Math.hypot(l.x - mid.x, l.z - mid.z) < 26)) continue;
      for (const side of [-1, 1]) {
        const at = (out, along) => ({ x: mid.x + nx * side * out + dx / length * along, z: mid.z + nz * side * out + dz / length * along });
        // Meet the bank behind, and leave the mouths of other trenches open.
        const bank = [-.4, 0, .4].map(along => { const p = at(2.05 + WALL.depth + .2, along * length); return height(p.x, p.z) - floor; });
        const tall = (bank[0] + bank[1] + bank[2]) / 3 + .25;
        if (tall < 1.9 || Math.min(...bank) < 1.2) continue;
        const wall = d.put('trench boards', boards, at(2.05 + WALL.depth / 2, 0), { y: floor - .1, yaw: yaw + (side > 0 ? Math.PI : 0),
          solid: { box: [length, WALL.depth], height: tall, hp: 2400, surface: 'wood', bank: WALL.fall } });
        wall.mesh.scale.set(length / WALL.length, tall / WALL.height, 1);
      }
      if (i % 2) d.put('duckwalk', duckwalk, mid, { y: floor, yaw: yaw + Math.PI / 2 });
      if (foe && i % 3 !== 1) {
        const p = { x: mid.x + nx * 4.7 * Math.sign(nz * foe || 1), z: mid.z + nz * 4.7 * Math.sign(nz * foe || 1) };
        d.put('breastwork', breastwork, p, { sink: .1, yaw: 0, solid: { box: [4.1, .75], height: .85, hp: 700, surface: 'sand' } });
      }
    }
  };
  for (const line of ACROSS) lineTrench(x => [x, acrossAt(line, x)], line.from, line.to, line.foe);
  for (const line of ALONG) lineTrench(z => [alongAt(line, z), z], line.from + 5, line.to - 5, 0);

  // Belts of wire in front of each fire trench, with lanes cut through.
  for (const line of ACROSS) if (line.wire) for (const [row, ahead] of [[0, 9], [1, 14]]) for (let x = line.from + 4 + row * 2, i = row; x < line.to; x += 6.4 / s, i++) {
    if (i % 5 === 4) continue;
    const p = world(x, line.z + line.foe * (ahead / s + 3));
    if (d.free(p.x, p.z, 1.6, { slope: .8 })) d.put('barbed wire', wire, p, { solid: { box: [6, 1], height: 1.05, hp: 260 } });
  }

  // The church of the vanished village, and what is left of its streets.
  const church = d.spot(30, -14, 6, { slope: .7 }) ?? d.spot(34, 14, 6, { slope: .6 });
  d.put('church tower', tower, church, { sink: .4, solid: { box: [6.6, 6.6], height: 11, fixed: true, surface: 'rock' } });
  for (const [x, z] of [[30, -6], [31, 6]]) d.put('church nave', nave, d.spot(x, z, 4.5, { slope: .7 }), { sink: .3, solid: { box: [12.8, .9], height: 5, hp: 2600, surface: 'rock' } });
  for (const [i, [x, z]] of [[-46, -28], [-56, -12], [-50, 16], [-44, 30], [-18, 22], [-20, -34], [24, -24], [36, 24], [22, 22], [-70, -26], [-72, 22], [40, -34], [-14, -56], [18, 54], [-46, -66], [-44, 66], [38, 74], [38, -76]].entries())
    d.put(`brick ruin ${i % 3}`, ruin(i % 3), d.spot(x, z, 3.6, { slope: .78 }), { yaw: (i % 2) * Math.PI / 2, sink: .15, solid: { box: [7.2, .8], height: 2.4, hp: 1300, surface: 'concrete' } });

  for (const [i, [x, z, tilt, roll]] of [[22, -22, .16, .1], [-40, 27, -.12, -.14], [36, 14, .2, 0], [-80, -12, .08, .16], [-22, -28, -.18, .06], [30, 40, .1, -.12]].entries())
    d.put('Mark IV', markIV, d.spot(x, z, 4.4, { slope: .72 }), { yaw: i % 2 ? Math.PI : 0, sink: .55, tilt, roll, solid: { box: [4.4, 8], height: 2.4, hp: 3200 } });
  for (const [x, z, turn] of [[-30, -100, 0], [22, -100, 0], [-52, -98, 0], [40, -96, 0], [-30, 100, 2], [22, 100, 2], [-52, 98, 2], [40, 96, 2], [-10, -40, 1]]) {
    const p = d.spot(x, z, 2.4, { slope: .84 });
    d.put('field gun', fieldGun, p, { yaw: turn * Math.PI / 2, solid: { box: [1.9, 3], height: 1.6, hp: 700 } });
    if (p) { d.put('shell dump', shellDump, d.spot((p.x + 6) / s, p.z / s, 1.5), { yaw: 0, solid: { box: [3.4, 1.2], height: .9, hp: 420 } }); d.put('limber', limber, d.spot((p.x - 5) / s, (p.z + 4) / s, 1.7), { yaw: Math.PI / 2 * (turn + 1), solid: { box: [1.9, 1.6], height: 1.5, hp: 380, surface: 'wood' } }); }
  }
  // Rows of crosses among the poppies, a field cemetery behind each line.
  for (const [cx, cz] of [[-44, -112], [-44, 112], [-92, -58], [-92, 58]]) for (let i = 0; i < 40; i++) {
    const p = { x: cx * s + (i % 8) * 3 - 10, z: cz * s + Math.floor(i / 8) * 4.4 - 9 };
    if (d.free(p.x, p.z, .8, { slope: .88 })) d.put(i % 5 ? 'grave' : 'grave helmet', i % 5 ? cross : helmet, p, { yaw: (d.random() - .5) * .16, roll: (d.random() - .5) * .14 });
  }
  d.scatter(26, 1.4, p => d.put('stretcher', stretcher, p, { yaw: d.random() * 6 }), { slope: .9 });
  for (const route of [0, 1, 2]) d.along(route, 44, route ? 5 : 7.4, (p, yaw, i) => { if (clear(p) && d.free(p.x, p.z, .5, { slope: .7, road: false })) d.put(`signpost ${i % 2}`, signpost(i % 2 ? [1, -1, 1] : [-1, 1]), p, { yaw }); });
  // Plank road for the guns.
  d.along(0, 3.9, 0, (p, yaw, i) => { if (i % 7 < 4 && Math.abs(p.z) < 128 * s && Math.abs(p.z) > 30) d.put('plank road', k => { for (let n = 0; n < 7; n++) k.box(pick(PLANK, n * 2), (n % 3 - 1) * .1, .03, (n - 3) * .54, 4.4, .09, .47, (n % 3 - 1) * .02); }, p, { yaw }); });
  for (const side of [-1, 1]) for (const x of [-88, 36]) d.put('observation balloon', balloon, world(x, side * 126), { y: 88, yaw: .5 * side });
}
