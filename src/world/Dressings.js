import { dressSpawns } from './SpawnTrench.js';
import { placeArtillery } from './ArtillerySite.js';
import { dressAral } from './SandsOfAral.js';
import * as THREE from '#three';
import { Dresser } from './MapDressing.js';
import { styleOf } from './BuildingStyles.js';
import { dressGlacier } from './GlacierOutpost.js';
import { dressFlanders } from './FlandersField.js';
import { dressSaltMine } from './SaltMine.js';

const lit = (hex, power) => new THREE.Color(hex).multiplyScalar(power);
const quarter = d => Math.PI / 2 * Math.floor(d.random() * 4);

// ---- Shared pieces -------------------------------------------------------
const skiff = (paint, trim) => k => {
  k.hull(paint, [[-3.1, 1.05], [-2.3, .1], [2.1, .1], [2.7, .85]], 1.35, .12);
  k.box(trim, 0, 1, 0, 1.7, .1, 5.3); k.box(0x3c2c20, 0, 1.02, 0, 1.2, .12, 4.4);
  for (const z of [-1.2, .5]) k.box(0xb48a58, 0, 1.12, z, 1.5, .08, .4);
};
const jetty = length => k => {
  for (let z = 0; z < length; z += .62) k.box(z % 1.24 < .5 ? 0x9a7750 : 0x86663f, 0, 1.25, z, 2.3, .1, .54);
  for (let z = .5; z < length; z += 3.4) for (const x of [-1.05, 1.05]) k.drum(0x5d452e, x, .1, z, .13, 3.8, .12, 7);
};
// A house on posts over the water, with a railed deck all round and a ladder down.
function stiltHut(d, name, place, { yaw, y, stilts, height, hp, style }) {
  const entry = d.put(name, () => {}, place, { yaw, y, solid: { box: [6, 6], height, hp, surface: 'wood' } });
  if (!entry) return;
  d.terrain.architecture?.cottage(entry, { ...style, footing: false, eave: .5 }, { ...place, y: y + stilts, yaw, w: 5.4, d: 4.9, size: .78, sides: [0],
    draw: (art, owner) => {
      const [finish, color] = style.trim, foot = -(stilts + 1.6) / .78;
      for (const x of [-3.2, 0, 3.2]) for (const z of [-3.1, 0, 3.1]) art.drum('logs', 0x6b533b, x, foot / 2 - .1, z, .15, -foot, { top: .13, sides: 7, owner });
      for (let i = 0; i < 17; i++) art.box('boards', i % 3 ? 0x8d7350 : 0x7d6546, -3.6 + i * .45, -.05, 0, .43, .09, 7.4, { grain: 2, owner });
      for (const z of [-3.1, 0, 3.1]) art.box('boards', 0x6b533b, 0, -.2, z, 7.4, .2, .16, { owner });
      for (const s of [-1, 1]) {
        for (const z of [-3.6, -1.2, 1.2, 3.6]) art.box('boards', color, s * 3.6, .5, z, .1, 1, .1, { owner });
        art.box('boards', color, s * 3.6, .98, 0, .1, .08, 7.3, { owner }); art.box('boards', color, s * 3.6, .52, 0, .06, .06, 7.3, { owner });
        for (const y of [.98, .52]) art.box('boards', color, s * 2.2, y, -3.6, 2.8, .07, .07, { owner });
        art.rod([s * .42, .9, -3.66], [s * .42, foot * .55, -4.3], .05, 0x6b533b, 'boards');
      }
      for (let i = 0; i < 6; i++) art.box('boards', 0x7d6546, 0, -.3 + i * foot * .09, -3.76 - i * .09, .84, .06, .1, { owner });
    } });
}
const logs = k => {
  for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) {
    k.pipe(i % 2 ? 0x7d5a3c : 0x6b4b32, (i - (3 - row) / 2) * .78, .4 + row * .67, 0, .39, 5.2, 'z', 9);
    for (const z of [-2.61, 2.61]) k.pipe(0xd2aa75, (i - (3 - row) / 2) * .78, .4 + row * .67, z, .33, .04, 'z', 9);
  }
  for (const x of [-1.7, 1.7]) k.box(0x5a422d, x, .8, 0, .16, 1.7, .16);
};
const drystone = k => {
  for (let row = 0; row < 3; row++) for (let i = 0; i < 9; i++) {
    const s = (i * 13 + row * 7) % 10 / 10;
    k.box([0x8c8b84, 0x77766f, 0x9d9a90][(i + row) % 3], (i - 4) * .64 + (row % 2) * .2, .2 + row * .36, (s - .5) * .12, .62, .36, .74 - row * .08, (s - .5) * .3, (s - .5) * .1);
  }
};
const railFence = k => {
  for (const x of [-2.4, 0, 2.4]) k.box(0x7c6a55, x, .65, 0, .17, 1.4, .17, .2);
  for (const [y, tilt] of [[.45, .02], [.95, -.03]]) k.box(0x94806a, 0, y, 0, 5.1, .13, .09, 0, tilt);
};

// ---- Mekong Valley -------------------------------------------------------
function mekong(d) {
  const { terrain } = d, river = z => terrain.mapDef.riverCenterX(z);
  // A fishing hamlet lines the west bank.
  for (const [i, z] of [-138, -86, -26, 40, 96, 168].entries()) {
    let x = river(z) - 20;
    while (x > river(z) - 90 && terrain.getHeight(x, z) < d.water - .7) x -= 2;
    if (d.free(x - 4, z, 4, { slope: .72, road: true })) {
      stiltHut(d, 'stilt hut', { x: x - 4, z }, { yaw: -Math.PI / 2, y: Math.max(d.water, terrain.getHeight(x - 4, z)) - .6, stilts: 2.2, height: 5.6, hp: 900, style: { ...styleOf(terrain, { name: 'Farmhouse' }), roof: i % 3 === 1 ? ['steel', 0x86796a] : ['thatch', 0x8f7f55] } });
      d.put('jetty', jetty(13), { x: x - 1, z: z + 4.6 }, { yaw: Math.PI / 2, y: d.water - .75 });
      d.put(`sampan ${i % 2}`, skiff(i % 2 ? 0x3f6b63 : 0x7a4a30, 0xc79a5c), { x: x + 6, z: z + 7.5 }, { yaw: 1.7 + i, y: d.water - .5 });
    }
  }
  const haystack = k => {
    k.mesh(0xc9a552, new THREE.SphereGeometry(1.7, 12, 8, 0, 7, 0, 1.6), 0, .5, 0).scale.y = 1.5; k.drum(0xb58f42, 0, .5, 0, 1.75, 1.1, 1.7, 12); k.drum(0x6d5231, 0, 3.3, 0, .06, 1);
  };
  for (const [x, z] of [[-50, 88], [-30, 92], [-54, 70], [-30, 66], [-58, 60], [-36, -100], [-24, -90], [2, 80], [6, 66]])
    d.put('haystack', haystack, d.spot(x, z, 2.4), { yaw: d.random() * 6, solid: { radius: 1.6, height: 2.9, hp: 420, surface: 'dirt' } });
  const lantern = k => {
    k.box(0x8f938b, 0, .15, 0, .9, .3, .9); k.drum(0xa0a49a, 0, .85, 0, .2, 1.2, .16, 8); k.box(0x979b92, 0, 1.5, 0, .72, .16, .72);
    k.mesh(0x7f847c, new THREE.ConeGeometry(.72, .5, 4), 0, 2.2, 0).rotation.y = Math.PI / 4;
    for (const x of [-.26, .26]) for (const z of [-.26, .26]) k.box(0x979b92, x, 1.76, z, .1, .42, .1);
    k.on('glow', () => k.box(lit(0xffb04e, 2.4), 0, 1.76, 0, .34, .34, .34));
  };
  d.along(2, 15, 4, p => { if (!terrain._structureAt(p.x, p.z, 2) && terrain.getHeight(p.x, p.z) > d.water + .4) d.put('lantern', lantern, p); });
  const buddha = k => {
    k.drum(0x8d9189, 0, .5, 0, 2.6, 1, 2.4, 8); k.drum(0xa2a69c, 0, 1.2, 0, 2, .5, 1.8, 14);
    const lap = k.ball(0x9aa095, 0, 1.9, -.2, 1.55, .42); lap.scale.z = .9;
    k.drum(0xa2a89c, 0, 2.9, .1, .98, 1.8, .7, 12); for (const x of [-.95, .95]) k.beam(0x9aa095, [x, 3.5, .1], [x * .45, 2.2, -.9], .36);
    k.ball(0xa6aca0, 0, 4.35, 0, .62, 1.12); k.ball(0x868c82, 0, 4.9, .05, .34); k.box(0xb3452f, 0, 3.1, -.72, .5, 1.5, .1, 0, .5);
  };
  d.put('stone buddha', buddha, d.spot(-52, 20, 3.2, { slope: .8 }), { yaw: Math.PI / 2, solid: { radius: 2.3, height: 5.2, hp: 2600, surface: 'rock' } });
  if (terrain.headless) return;
  // Lily pads in the slack water along the banks.
  const pads = [];
  for (let i = 0; i < 2600 && pads.length < 700; i++) {
    const z = (d.random() * 2 - 1) * (terrain.halfSize - 10), x = river(z) + (d.random() < .5 ? -1 : 1) * (12 + d.random() * 42), depth = d.water - terrain.getHeight(x, z);
    if (depth > .3 && depth < 1.5 && Math.sin(x * .13) + Math.sin(z * .11) > .2) pads.push([x, z]);
  }
  const lily = new THREE.InstancedMesh(new THREE.CircleGeometry(.5, 9, .3, 5.8).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x5f9a48 }), pads.length);
  const at = new THREE.Object3D();
  pads.forEach(([x, z], i) => { at.position.set(x, d.water + .035, z); at.rotation.y = i * 2.4; at.scale.setScalar(.6 + (i * 7 % 10) / 10); at.updateMatrix(); lily.setMatrixAt(i, at.matrix); });
  lily.renderOrder = 2;
  terrain.group.add(lily);
}

// ---- Alpine Fjord --------------------------------------------------------
function alpine(d) {
  const { terrain } = d;
  for (const [x, z, turn] of [[8, -76, 1], [4, -60, 1], [6, 72, 1], [52, 74, 0], [58, -100, 0], [-84, -40, 1], [-92, 34, 0]]) {
    const place = d.spot(x, z, 6.2, { slope: .82 }), yaw = turn * Math.PI / 2;
    const entry = d.put('chalet', () => {}, place, { yaw, solid: { box: [8.4, 7.6], height: 5.6, hp: 1900, surface: 'wood' } });
    if (!entry) continue;
    const style = styleOf(terrain, { name: Math.abs(x) % 4 ? '' : 'Fjord Rescue' });
    terrain.architecture?.cottage(entry, style, { ...place, y: entry.baseY + .75, yaw, w: 7.4, d: 6.6, openings: [[-2.5, 1.3], [2.5, 1.3]], draw: (art, owner) => {
      const [, color] = style.trim;
      art.chimney(-2.2, 1, { finish: 'rubble', color: 0x8d8d8a, size: 1, top: .5 });
      // A balcony under the gable, with sawn balusters and stacked firewood below.
      for (let i = 0; i < 4; i++) art.box('boards', 0x7d6142, 0, 3.05, -3.72 - i * .32, 6.6, .09, .3, { owner });
      art.box('boards', color, 0, 3.98, -4.8, 6.7, .1, .14, { owner });
      for (let i = 0; i < 17; i++) art.box('boards', color, -3.2 + i * .4, 3.5, -4.8, .2, .84, .05, { owner, grain: 1 });
      for (const s of [-1, 1]) { art.bar('boards', color, [s * 2.9, 2.2, -3.6], [s * 2.9, 3, -4.75], .14, .14, { owner }); art.box('boards', color, s * 3.3, 3.5, -4.2, .1, 1, 1.2, { owner }); }
      for (let i = 0; i < 26; i++) art.drum('logs', i % 3 ? 0x8a6a48 : 0xa78a62, 4.05 + i % 2 * .03, .14 + Math.floor(i / 9) * .24, -1.9 + i % 9 * .25, .12, .5, { rz: Math.PI / 2, sides: 7, owner });
    } });
  }
  for (const [x, z] of [[14, -56], [40, -34], [26, 32], [10, 44], [40, 62], [60, 36], [70, -66], [92, 26], [30, -70], [-80, -20]])
    d.put('logs', logs, d.spot(x, z, 3.2, { slope: .86 }), { yaw: quarter(d), solid: { box: [3.4, 5.4], height: 2, hp: 900, surface: 'wood' } });
  const snowFence = k => { for (const x of [-3, 0, 3]) { k.box(0x5b4330, x, 1, 0, .18, 2.4, .18); k.beam(0x5b4330, [x, 1.7, 0], [x, 0, 1.3], .13); } for (let y = .5; y < 2.1; y += .38) k.box(0x8b6b4c, 0, y, -.1, 6.6, .2, .07); };
  d.scatter(24, 3.4, p => d.put('snow fence', snowFence, p, { yaw: 0, solid: { box: [6.6, .7], height: 2.1, hp: 480, surface: 'wood' } }), { slope: .84 });
  const pole = k => { k.drum(0xd23f2f, 0, 1.3, 0, .06, 2.8, .06, 6); k.box(0xf4f4f0, 0, 2.3, 0, .15, .36, .15); };
  for (const route of [0, 1]) d.along(route, 16, route ? 5 : 7, p => { if (!terrain._structureAt(p.x, p.z, 1)) d.put('road pole', pole, p); });
  const groomer = k => k.on('metal', () => {
    for (const x of [-1.3, 1.3]) k.hull(0x24282d, [[-2.6, .4], [-2, 0], [2, 0], [2.6, .4], [2.3, 1.05], [-2.3, 1.05]], .9).position.x = x;
    k.box(0xc8322b, 0, 1.7, .5, 2.5, 1.1, 3.6); k.box(0xc8322b, 0, 2.7, -.4, 2.3, 1.2, 1.8); k.box(0x1c2c38, 0, 2.75, -.4, 2.36, .7, 1.5); k.box(0xd9dde0, 0, .8, -3.1, 3.8, 1.2, .2);
  });
  for (const [x, z] of [[20, -98], [62, 4], [44, 90]]) d.put('groomer', groomer, d.spot(x, z, 3.2), { yaw: quarter(d), solid: { box: [3.6, 5.6], height: 3, hp: 1500 } });
}

// ---- Redrock Oasis -------------------------------------------------------
function redrock(d) {
  const { terrain } = d, shades = [0xc97f55, 0xb7694a, 0xd99a6c, 0xa95c42];
  // Natural arches: only the feet collide, so tanks can drive through.
  const arch = k => {
    // One continuous span, eroded and banded by height, with feet sunk into the sand.
    const rows = 40, sides = 14, geometry = new THREE.CylinderGeometry(1, 1, 1, sides, rows, true), at = geometry.attributes.position;
    const tint = new Float32Array(at.count * 3), band = new THREE.Color(), next = new THREE.Color();
    for (let n = 0; n < at.count; n++) {
      const t = at.getY(n) + .5, a = Math.atan2(at.getZ(n), at.getX(n)), turn = THREE.MathUtils.clamp((t - .16) / .68, 0, 1) * Math.PI;
      const drop = Math.max(0, .16 - t) + Math.max(0, t - .84), cx = Math.cos(turn) * 10, cy = Math.sin(turn) * 10.5 - drop * 42;
      const r = 2.7 - Math.sin(turn) * 1.1 + drop * 5 + .35 * Math.sin(a * 3 + t * 21) + .28 * Math.sin(a * 5 - t * 33);
      const out = Math.cos(a) * r, x = cx + Math.cos(turn) * out, y = cy + Math.sin(turn) * out, z = Math.sin(a) * r * 1.2;
      at.setXYZ(n, x, y, z);
      const layer = (y * .62 + Math.sin(x * .4) * .3 + 40) % 4;
      band.setHex(shades[Math.floor(layer)]).lerp(next.setHex(shades[(Math.floor(layer) + 1) % 4]), THREE.MathUtils.smoothstep(layer % 1, .6, 1));
      band.toArray(tint, n * 3);
    }
    geometry.computeVertexNormals();
    k.mesh(0xffffff, geometry, 0, 0, 0);
    geometry.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    geometry.userData.tinted = true;
  };
  for (const [x, z, yaw] of [[-66, -58, .5], [30, 10, -.3], [44, -58, .9], [-94, 60, 1.2]]) {
    // Both feet need ground level with the middle.
    const foot = (p, side) => terrain.getHeight(p.x + Math.cos(yaw) * 10 * side, p.z - Math.sin(yaw) * 10 * side);
    let p = null;
    for (let i = 0; i < 260 && !p; i++) {
      const at = { x: x * d.scale + Math.cos(i * 2.4) * Math.sqrt(i) * 5, z: z * d.scale + Math.sin(i * 2.4) * Math.sqrt(i) * 5 };
      if (d.free(at.x, at.z, 13) && [-1, 1].every(side => Math.abs(foot(at, side) - terrain.getHeight(at.x, at.z)) < 2)) p = at;
    }
    const entry = d.put('rock arch', arch, p, { yaw, sink: 1.4 });
    if (entry) for (const side of [-1, 1]) terrain.obstacles.push({ x: p.x + Math.cos(yaw) * 10 * side, z: p.z - Math.sin(yaw) * 10 * side, baseY: entry.baseY,
      height: 8, radius: 3, kind: 'rock', surface: 'rock', fixed: true, alive: true, hp: Infinity, maxHp: Infinity });
  }
  const butte = k => {
    for (const [i, [r, h, y]] of [[8.6, 5, 1.6], [7.3, 5.4, 6.4], [6.1, 3.2, 10.6], [6.5, 2, 13]].entries()) {
      const mesh = k.mesh(shades[i], new THREE.CylinderGeometry(r * .93, r * 1.07, h, 13, 2), 0, y, 0), at = mesh.geometry.attributes.position;
      for (let n = 0; n < at.count; n++) { const a = Math.atan2(at.getZ(n), at.getX(n)), s = 1 + .09 * Math.sin(a * 3 + i * .3) + .05 * Math.sin(a * 7); at.setX(n, at.getX(n) * s); at.setZ(n, at.getZ(n) * s); }
      mesh.geometry.computeVertexNormals();
    }
  };
  for (const [x, z] of [[-110, -76], [60, -104], [78, -20], [66, 60], [-112, 20], [108, -70], [116, 34]])
    d.put('butte', butte, d.spot(x, z, 9.5, { slope: .74 }), { yaw: d.random() * 6, sink: 1, solid: { radius: 7.6, height: 14, kind: 'rock', surface: 'rock', fixed: true } });
  for (const [i, [x, z]] of [[-38, 60], [-34, 82], [-58, 62], [-60, 84], [-40, 92], [-28, 64], [-34, 100]].entries()) {
    const cloth = [0xb8402f, 0x2c7f86, 0xd9a03a][i % 3];
    d.put(`stall ${i % 3}`, k => {
      for (const px of [-1.8, 1.8]) for (const pz of [-1.2, 1.2]) k.drum(0x6f5236, px, 1.3, pz, .07, 2.7, .06, 6);
      for (let n = 0; n < 6; n++) k.box(n % 2 ? 0xf0dfbf : cloth, (n - 2.5) * .7, 2.7, 0, .7, .06, 3, 0, 0, .12);
      k.box(0x8b6644, 0, .5, -.3, 3.4, 1, 1.2);
      for (let n = 0; n < 7; n++) k.ball([0xd9622b, 0xe8b23c, 0x7f9b3c][n % 3], (n - 3) * .46, 1.08, -.3 + (n % 2) * .3, .2);
      k.drum(0xb5714a, 2.2, .45, .9, .32, .9, .2, 10); k.drum(0xa8623d, -2.2, .4, .8, .3, .8, .2, 10);
    }, d.spot(x, z, 2.8), { yaw: quarter(d), solid: { box: [3.6, 2.6], height: 1.4, hp: 360, surface: 'wood' } });
  }
  const ruin = k => {
    for (let i = 0; i < 7; i++) { const h = 1.5 + Math.abs(Math.sin(i * 1.9)) * 2.2; k.box(i % 2 ? 0xd3a176 : 0xc79068, (i - 3) * 1.02, h / 2, 0, 1.04, h, .8); }
    for (const z of [1, 2]) k.box(0xcb966d, -3.06, .9 - z * .15, z * .9, .8, 1.8 - z * .4, .95);
  };
  for (const [x, z] of [[-6, -60], [-34, -44], [8, -10], [-36, 6], [4, 40], [-4, 66], [-60, -28], [-66, 40], [22, 70], [-10, 20], [24, -80]])
    d.put('adobe ruin', ruin, d.spot(x, z, 3.8), { yaw: Math.PI / 2 * Math.floor(d.random() * 2) * 2, solid: { box: [7.2, 1.2], height: 2.2, hp: 1300, surface: 'concrete' } });
  const pump = k => k.on('metal', () => {
    k.box(0x4a4038, 0, .3, 0, 2, .6, 7); for (const x of [-.6, .6]) k.beam(0xb8482e, [x, .5, .2], [0, 4.6, -.2], .24); for (const x of [-.6, .6]) k.beam(0xb8482e, [x, .5, -1.4], [0, 4.6, -.2], .2);
    k.beam(0xd0952f, [0, 4.9, 3], [0, 4.5, -3.4], .45); k.box(0xd0952f, 0, 4.2, -3.5, .6, 1.9, .5); k.beam(0x2d2b2a, [0, 3.6, -3.7], [0, .4, -3.7], .07); k.pipe(0x57504a, .7, 1.5, 2.6, 1, .4, 'x', 14); k.box(0x3c5560, 0, 1.2, 2.8, 1, 1.4, 1.4);
  });
  for (const [x, z] of [[68, -56], [86, 30], [96, -6], [72, 90], [-120, -40], [104, 76]]) d.put('pumpjack', pump, d.spot(x, z, 4), { solid: { box: [2.2, 7.4], height: 4.4, hp: 1200 } });
  const bones = k => { for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { const g = new THREE.TorusGeometry(1.1 - Math.abs(i - 2) * .11, .07, 5, 9, 1.9); const m = k.mesh(0xeadfc8, g, 0, .25, i * .55 - 1.4); m.rotation.y = s > 0 ? 0 : Math.PI; } k.beam(0xeadfc8, [0, 1.25, -1.7], [0, 1.15, 1.7], .14); k.ball(0xeadfc8, 0, .5, -2.6, .42, .8); for (const s of [-1, 1]) k.beam(0xd8c9aa, [s * .3, .7, -2.6], [s * 1, 1.3, -2.9], .08); };
  d.scatter(7, 2, p => d.put('bones', bones, p, { yaw: d.random() * 6 }));
}

// ---- Coral Lagoon --------------------------------------------------------
function lagoon(d) {
  const { terrain } = d;
  // Overwater bungalows follow the inner reef.
  for (const [ax, az] of [[-112, -44], [-116, -22], [-118, 2], [-114, 26], [18, -96], [16, 98], [58, -34], [60, 30], [-108, 54]]) {
    let best = null;
    for (let i = 0; i < 150; i++) { const a = i * 2.4, r = Math.sqrt(i) * 3, x = ax * d.scale + Math.cos(a) * r, z = az * d.scale + Math.sin(a) * r; const depth = d.water - terrain.getHeight(x, z);
      if (depth > .5 && depth < 1.7 && Math.abs(x - terrain.mapDef.riverCenterX(z)) > 21 && d.free(x, z, 4.5, { water: true })) { best = { x, z }; break; } }
    if (!best) continue;
    stiltHut(d, 'bungalow', best, { yaw: quarter(d), y: d.water - 1, stilts: 2.6, height: 6, hp: 1000, style: styleOf(terrain, {}) });
    d.put('walkway', jetty(12), { x: best.x, z: best.z + 3 }, { y: d.water - .9 });
  }
  for (let i = 0; i < 9; i++) { const hull = [0xe9efe9, 0x2f8f95, 0xd8623c][i % 3];
    d.put(`beached boat ${i % 3}`, k => { skiff(hull, 0xf0d9a8)(k); k.beam(0x9a7a50, [1.9, 1.2, -1.6], [1.9, 1.2, 1.6], .1); for (const z of [-1.4, 1.4]) k.beam(0x9a7a50, [0, 1.1, z], [1.9, 1.2, z], .07); },
      d.spot(-60 + (i % 3) * 34, -92 + i * 22, 2.6), { yaw: quarter(d), roll: .1, solid: { box: [1.8, 6], height: 1.2, hp: 520, surface: 'wood' } }); }
  for (let i = 0; i < 3; i++) d.scatter(9, 1.7, p => d.put(`parasol ${i}`, k => {
    k.drum(0xf2ead6, 0, 1.3, 0, .05, 2.8, .05, 6);
    const c = [0xe2503c, 0x23a3a6, 0xf0b73d][i];
    for (let n = 0; n < 10; n++) k.mesh(n % 2 ? 0xfff6e2 : c, new THREE.ConeGeometry(1.6, .65, 1, 1, true, n * Math.PI / 5, Math.PI / 5), 0, 2.6, 0);
    k.box(0xf4e9d0, 1.1, .35, .5, .75, .1, 1.9); k.box(c, 1.1, .55, 1.3, .75, .5, .1, 0, 0, -.5);
  }, p, { yaw: d.random() * 6 }), { where: (x, z, y) => y < d.water + 2.6 });
  const surf = k => { k.box(0x7a5b3a, 0, 1, 0, 3.2, .12, .12); for (const x of [-1.5, 1.5]) k.box(0x7a5b3a, x, .6, 0, .12, 1.3, .12); for (let i = 0; i < 4; i++) { const b = k.ball([0xf0b73d, 0x23a3a6, 0xe2503c, 0xf6f0e0][i], (i - 1.5) * .72, 1.15, .1, .3); b.scale.set(1, 4, .22); } };
  d.scatter(6, 1.8, p => d.put('surf rack', surf, p, { yaw: d.random() * 6 }), { where: (x, z, y) => y < d.water + 3 });
  const tikiTorch = k => { k.drum(0x7f5f3a, 0, 1, 0, .06, 2.1, .05, 6); k.drum(0xa98248, 0, 2.15, 0, .1, .4, .17, 7); k.on('glow', () => k.mesh(lit(0xff8a2e, 3), new THREE.ConeGeometry(.12, .42, 6), 0, 2.5, 0)); };
  d.along(2, 14, 3.8, p => { if (!terrain._structureAt(p.x, p.z, 2) && terrain.getHeight(p.x, p.z) > d.water + .3) d.put('tiki torch', tikiTorch, p); });
  if (terrain.headless) return;
  // Reef heads on the shallow floor, visible through the clear water.
  const coral = [0xf0705f, 0xf2a65a, 0xb86fc6, 0xf4d35e, 0x5fc7c0].map((c, i) => k => {
    for (let n = 0; n < 7; n++) { const a = n * 2.4, r = n * .16; if (i % 2) k.beam(c, [Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(a) * r * 2, .7 + (n % 3) * .2, Math.sin(a) * r * 2], .09, 5); else k.ball(c, Math.cos(a) * r, .2, Math.sin(a) * r, .2 + (n % 3) * .1, .8); }
  });
  for (let i = 0, made = 0; i < 6000 && made < 420; i++) { const x = (d.random() * 2 - 1) * (terrain.halfSize - 8), z = (d.random() * 2 - 1) * (terrain.halfSize - 8), depth = d.water - terrain.getHeight(x, z);
    if (depth < .9 || depth > 2.4 || Math.sin(x * .07) + Math.cos(z * .06) < .1) continue; const n = made++ % 5; d.put(`coral ${n}`, coral[n], { x, z }, { yaw: i, size: .8 + d.random() * 1.1 }); }
}

// ---- Pacific Island ------------------------------------------------------
function pacific(d) {
  const { terrain } = d, river = z => terrain.mapDef.riverCenterX(z);
  const landing = k => k.on('metal', () => {
    k.box(0x5f6b62, 0, .5, 0, 3.4, .5, 10); for (const x of [-1.75, 1.75]) k.box(0x6c786e, x, 1.4, 0, .22, 2, 10.4); k.box(0x6c786e, 0, 1.4, 5.1, 3.5, 2, .25);
    k.box(0x59645c, 0, .35, -6.3, 3.3, .16, 2.7, 0, 0, .16); k.box(0x4f5a53, 1, 2.5, 3.7, 1.1, 1.3, 1.5); for (let z = -4; z < 4; z += 1.3) for (const x of [-1.9, 1.9]) k.box(0x4a544d, x, 1.4, z, .1, 1.9, .16);
    k.box(0xe5e4d8, -1.88, 1.7, 2.2, .04, .7, 1.4);
  });
  for (const z of [-112, -72, -30, 14, 62, 108]) { let x = river(z) - 24; while (x > river(z) - 110 && terrain.getHeight(x, z) < d.water - .25) x -= 1.5;
    if (d.free(x, z, 2.5, { slope: .7, road: true })) d.put('landing craft', landing, { x, z }, { yaw: Math.PI / 2, y: Math.max(terrain.getHeight(x, z), d.water - .5) - .15, solid: { box: [3.9, 11], height: 2.4, hp: 2200 } }); }
  // Beach obstacles in the surf.
  const stakes = k => { for (let i = 0; i < 5; i++) k.beam(0x5a4a38, [(i - 2) * 1.3, -.4, 0], [(i - 2) * 1.3 + .1, 1.9, -1.1], .15, 6); };
  for (let z = -280; z < 280; z += 9) { let x = river(z) - 30; while (x > river(z) - 110 && terrain.getHeight(x, z) < d.water - .9) x -= 1.5; if (d.free(x, z, 2, { water: true })) d.put('beach stakes', stakes, { x, z }, { yaw: Math.PI / 2 }); }
  const wire = k => { for (const x of [-2.6, 0, 2.6]) { k.beam(0x5c5146, [x - .4, 0, 0], [x + .4, 1.3, 0], .08); k.beam(0x5c5146, [x + .4, 0, 0], [x - .4, 1.3, 0], .08); } for (let i = 0; i < 9; i++) k.mesh(0x777c7d, new THREE.TorusGeometry(.52, .018, 3, 14), (i - 4) * .66, .62, 0).rotation.y = 1.2; };
  d.scatter(34, 3, (p, i) => d.put('barbed wire', wire, p, { yaw: i % 3 * .5 }), { where: (x, z, y) => y < d.water + 7 });
  const zero = k => k.on('metal', () => { k.pipe(0x77856f, 0, 1.3, 0, .7, 6.5, 'z', 12); k.box(0x6b7964, 2.2, 1, -.6, 5.6, .18, 1.9, 0, .14); k.box(0x6b7964, -1.6, .9, -.6, 2.6, .18, 1.9, 0, -.25); k.box(0x6b7964, 0, 2.1, 3, .14, 1.6, 1.2); k.box(0x6b7964, 0, 1.5, 3, 3, .12, .9); const nose = k.ball(0x2b2c2b, 0, 1.3, -3.3, .72); nose.scale.z = .7; k.pipe(0xb9322a, 3.4, 1.27, -.6, .62, .03, 'y', 16).rotation.set(0, 0, .14); k.box(0x1f2a2e, 0, 2, -.5, .8, .6, 1.6); });
  for (const [x, z] of [[18, -38], [-32, 34], [20, 50]]) d.put('downed fighter', zero, d.spot(x, z, 4.2, { slope: .84 }), { yaw: quarter(d), roll: .06, sink: .3, solid: { box: [2.6, 7.4], height: 1.9, hp: 1100 } });
  for (let i = 0; i < 2; i++) d.scatter(16, 1.5, p => d.put('ammo stack', k => { for (let n = 0; n < 6; n++) k.box(n % 2 ? 0x5e6a42 : 0x6d774c, (n % 3 - 1) * .95, .32 + Math.floor(n / 3) * .62, (n % 2) * .1, .9, .6, 1.3); k.box(0xe3d9b2, 0, .4, -.67, .5, .16, .02); }, p, { yaw: i * Math.PI / 2, solid: { box: [2.9, 1.4], height: 1.25, hp: 420, surface: 'wood' } }));
  if (terrain.headless) return;
  // The invasion fleet holds offshore.
  const warship = k => k.on('metal', () => { k.hull(0x5d6a72, [[-60, 9], [-50, -3], [55, -3], [60, 7]], 13, .6); k.box(0x68757d, 0, 11, 5, 9, 6, 34); k.box(0x6f7c84, 0, 18, -4, 6, 10, 9); k.drum(0x59656c, 0, 19, 12, 2.6, 11, 2.3); k.drum(0x4d585f, 0, 28, -4, .5, 14);
    for (const [z, y] of [[-34, 10], [-24, 13], [36, 10]]) { k.box(0x647179, 0, y, z, 7, 3.4, 8); for (const x of [-1.8, 0, 1.8]) k.beam(0x525e65, [x, y + .4, z + (z < 0 ? -3 : 3)], [x, y + 2.4, z + (z < 0 ? -14 : 14)], .7); } });
  for (const [x, z, yaw, size] of [[470, -150, .2, 1], [540, 90, -.1, 1.1], [430, 260, .5, .8], [600, -30, 0, 1.2], [-480, 330, 1.4, .9]]) d.put('warship', warship, { x, z }, { yaw, size, y: d.water });
  terrain.steamVents = [{ x: -58 * d.scale, y: terrain.getHeight(-58 * d.scale, 4 * d.scale) + 6, z: -14 * d.scale }];
}

// ---- Maple Hollow --------------------------------------------------------
function maple(d) {
  const { terrain } = d;
  const green = d.spot(-2, -34, 9, { slope: .84 }) ?? d.spot(24, 40, 9, { slope: .8 });
  const church = d.put('church', () => {}, green, { yaw: Math.PI, solid: { box: [8.8, 14], height: 7, fixed: true, surface: 'wood' } });
  const white = { ...styleOf(terrain, {}), wall: ['siding', 0xe9e5d8], trim: ['boards', 0xf0ece0], shutters: false, pitch: 1.02, attic: 'none', leafColor: 0x6e3425 };
  if (church) terrain.architecture?.cottage(church, white, { ...green, y: church.baseY + 1, yaw: Math.PI, w: 7.4, d: 11.6, openings: [], sides: null, draw: (art, owner) => {
    const front = -5.3, half = 1.65, top = 4.05 + art.site.pitch.rise;
    for (const s of [-1, 1]) for (let z = -3; z <= 4.6; z += 2.5) {
      // Tall lancets down both sides.
      art.box('glass', 0x2f3f47, s * 3.95, 2, z, .03, 2.3, .95, { owner });
      for (const e of [-1, 1]) { art.box('boards', 0xf0ece0, s * 3.98, 2, z + e * .53, .1, 2.4, .14, { owner }); art.box('boards', 0xf0ece0, s * 3.98, 2 + e * 1.2, z, .12, .14, 1.3, { owner }); }
      for (const e of [-1, 1]) art.box('boards', 0xf0ece0, s * 3.98, 3.36, z + e * .28, .1, .13, .72, { owner, rx: e * .6 });
      for (const y of [1.3, 2, 2.7]) art.box('boards', 0xf0ece0, s * 3.97, y, z, .04, .045, .95, { owner }); art.box('boards', 0xf0ece0, s * 3.97, 2, z, .04, 2.3, .045, { owner });
    }
    art.box('siding', 0xe9e5d8, 0, top / 2, front, half * 2, top + .4, half * 2, { owner, grain: 0 });
    for (const a of [-1, 1]) for (const b of [-1, 1]) art.box('boards', 0xf0ece0, a * half, top / 2, front + b * half, .2, top + .4, .2, { owner, grain: 1 });
    art.box('rubble', 0x8e887c, 0, -.6, front, half * 2 + .3, 1.5, half * 2 + .3, { owner });
    for (let i = 0; i < 4; i++) art.box('rubble', 0x9b9588, 0, -.12 - i * .2, front - half - .35 - i * .32, 2.6, .22, .7, { owner });
    const face = front - half - .03;
    for (const s of [-1, 1]) { art.box('boards', 0x6e3425, s * .5, 1.2, face, .96, 2.3, .08, { owner, grain: 1 }); for (const y of [.6, 1.7]) art.box('boards', 0x5b2a1e, s * .5, y, face - .04, .6, .8, .04, { owner, grain: 1 }); art.box('boards', 0xf0ece0, s * 1.1, 1.3, face - .03, .22, 2.6, .12, { owner, grain: 1 }); art.box('boards', 0xf0ece0, s * .62, 2.95, face - .04, 1.5, .16, .14, { owner, rz: -s * .5 }); }
    art.box('boards', 0xf0ece0, 0, 2.55, face - .03, 2.4, .18, .14, { owner });
    art.drum('boards', 0xf0ece0, 0, 5.3, face, .78, .12, { owner, sides: 24, rx: Math.PI / 2 }); art.drum('glass', 0x2f3f47, 0, 5.3, face - .04, .6, .12, { owner, sides: 24, rx: Math.PI / 2 });
    art.cupola(front, { size: 3, spire: 5.4, clock: true });
  } });
  for (let turn = 0; turn < 2; turn++) d.scatter(30, 3.2, p => d.put('stone wall', drystone, p, { yaw: turn * Math.PI / 2, solid: { box: [6, .85], height: 1.25, hp: 1300, surface: 'rock' } }), { slope: .86 });
  const bale = k => { k.pipe(0xcda955, 0, .82, 0, .82, 1.5, 'z', 16); for (const z of [-.76, .76]) for (const r of [.7, .45, .2]) k.mesh(0xb18e42, new THREE.TorusGeometry(r, .035, 4, 18), 0, .82, z); };
  for (const [x, z] of [[44, -46], [40, -64], [52, -44], [30, -56], [54, -66], [38, 36], [44, 30], [-22, 40], [-30, -56], [26, 22], [60, 10], [52, -10], [-24, 54]]) for (let i = 0; i < 2; i++)
    d.put('hay bale', bale, d.spot(x + i * 3, z + i * 2, 1.5), { yaw: quarter(d), solid: { box: [1.7, 1.6], height: 1.6, hp: 420, surface: 'dirt' } });
  // Dry corn stands tall enough to hide an infantry advance.
  if (!terrain.headless) {
    const stalk = k => { for (let i = 0; i < 7; i++) { const x = (i * 37 % 10 / 10 - .5) * 1.9, z = (i * 53 % 10 / 10 - .5) * 1.9, h = 2 + (i % 3) * .25; k.beam(0xb99a52, [x, 0, z], [x + .1, h, z], .05); for (let n = 1; n < 5; n++) { const a = n * 2.2 + i; k.beam(n % 2 ? 0xc9ab61 : 0xa98b45, [x, n * .42, z], [x + Math.cos(a) * .6, n * .42 + .12, z + Math.sin(a) * .6], .06); } k.box(0xe0b545, x + .1, 1.25, z, .11, .32, .11); } };
    for (const [ax, az, w, l] of [[60, -78, 22, 30], [58, 26, 20, 34], [-6, 92, 18, 22]]) for (let x = -w; x <= w; x += 2.2) for (let z = -l; z <= l; z += 2.2) { const p = { x: ax * d.scale + x, z: az * d.scale + z }; if (d.free(p.x, p.z, .6, { slope: .82 })) d.put('corn', stalk, p, { yaw: x * z, size: .92 + d.random() * .2 }); }
  }
  const pumpkin = k => { for (let i = 0; i < 6; i++) k.ball(i % 2 ? 0xe07b24 : 0xd0691a, Math.cos(i * 1.05) * .14, .26, Math.sin(i * 1.05) * .14, .26, .85); k.drum(0x5f7a35, 0, .54, 0, .05, .16); };
  d.scatter(90, .6, p => d.put('pumpkin', pumpkin, p, { yaw: d.random() * 6, size: .8 + d.random() * .9 }), { where: (x, z) => Math.sin(x * .05) * Math.cos(z * .047) > .45 });
  for (const route of [0, 2]) for (const side of [-1, 1]) d.along(route, 5.2, side * (route ? 5.6 : 8.2), (p, yaw, i) => { if (i % 9 < 6 && d.free(p.x, p.z, .4, { slope: .8, road: false })) d.put('rail fence', railFence, p, { yaw: yaw + Math.PI / 2 }); });
  const wagon = k => { k.box(0x8c5a35, 0, 1.15, 0, 1.9, .16, 3.8); for (const x of [-.95, .95]) k.box(0xa56b3e, x, 1.55, 0, .1, .7, 3.8); for (const z of [-1.3, 1.3]) for (const x of [-1.15, 1.15]) { k.mesh(0x5b3a24, new THREE.TorusGeometry(.62, .07, 5, 18), x, .66, z).rotation.y = Math.PI / 2; for (let a = 0; a < 4; a++) k.box(0x5b3a24, x, .66, z, .05, 1.2, .06, 0, 0, a * .785); } for (let i = 0; i < 9; i++) k.ball(0xdd7422, (i % 3 - 1) * .5, 1.5, (Math.floor(i / 3) - 1) * .95, .3, .85); };
  for (const [x, z] of [[-30, -90], [12, 8], [-44, 58], [30, -40], [24, 60]]) d.put('farm wagon', wagon, d.spot(x, z, 2.6), { yaw: quarter(d), solid: { box: [2.4, 4], height: 1.8, hp: 520, surface: 'wood' } });
  for (const [x, z] of [[-54, -60], [-60, 60], [-36, -100], [30, 80], [-70, -60]]) d.put('logs', logs, d.spot(x, z, 3.2, { slope: .84 }), { yaw: quarter(d), solid: { box: [3.4, 5.4], height: 2, hp: 900, surface: 'wood' } });
}

const PLANS = { rolling_hills: mekong, alpine_peaks: alpine, desert_dunes: redrock, lagoon_islands: lagoon, pacific_island: pacific,
  maple_hollow: maple, salt_mine: dressSaltMine, glacier_outpost: dressGlacier, flanders_field: dressFlanders, sands_of_aral: dressAral };

export function dressMap(terrain) {
  const plan = PLANS[terrain.mapDef.id];
  const dresser = new Dresser(terrain, 4051 + terrain.mapDef.id.length * 197);
  dressSpawns(dresser);
  // Gun pits claim their ground before anything decorative does.
  placeArtillery(dresser);
  plan?.(dresser);
}
