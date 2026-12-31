import * as THREE from '#three';
import { bags } from './ArtillerySite.js';

// The assembly trench around each field armory. `u` runs from the middle of the
// dugout toward the front, `dx` is the distance from its centre line.
const smooth = THREE.MathUtils.smoothstep, clamp = THREE.MathUtils.clamp;
export const SPAWN_TRENCH = { depth: 3.05, back: 21, front: 19.5 };
const YARD = 8.2, TOP = 19, SIDE = 10.6;

/** 0 is untouched ground, 1 the trench floor. Three ramps lead up and out. */
export function spawnTrenchDepth(dx, u) {
  const yard = (1 - smooth(dx, 12.3, 14.5)) * (1 - smooth(u, YARD, YARD + 2.2)) * smooth(u, -6.8, -4.6);
  const climb = clamp((TOP - u) / (TOP - YARD), 0, 1) * smooth(u, -6.8, -4.6);
  const middle = (1 - smooth(dx, 3.4, 5.6)) * climb, sides = (1 - smooth(Math.abs(dx - SIDE), 1.7, 3.9)) * climb;
  return Math.max(yard, middle, sides);
}

const PLANKS = [0x7d6040, 0x6d5236, 0x8a6b48, 0x735a3c];
const revetment = length => k => {
  for (let row = 0; row < 7; row++) {
    const y = .18 + row * .36;
    k.box(PLANKS[(row * 3 + 1) % 4], (row % 2 ? .04 : -.04), y, 0, length, .33, .09, 0, (row % 3 - 1) * .006);
  }
  for (let x = -length / 2 + .2; x <= length / 2; x += (length - .4) / Math.max(1, Math.round(length / 1.7))) k.drum(0x57412b, x, 1.35, .11, .085, 2.8, .075, 7);
};
const duckboard = k => {
  for (const x of [-.52, .52]) k.box(0x5d472f, x, .05, 0, .1, .1, 2.5);
  for (let i = 0; i < 9; i++) k.box(PLANKS[i % 4], 0, .12, (i - 4) * .275, 1.35, .05, .19, (i * 7 % 3 - 1) * .02);
};
const rung = k => {
  k.pipe(0x6b5136, 0, .05, 0, .11, 5.4, 'x', 8);
  for (const x of [-2.3, 2.3]) k.drum(0x57412b, x, .05, .13, .06, .6, .05, 6);
};
const lamp = k => {
  k.beam(0x57412b, [0, 0, 0], [0, 2.7, 0], .09);
  k.beam(0x57412b, [0, 2.6, 0], [0, 2.75, .5], .06);
  k.on('metal', () => { k.drum(0x33382f, 0, 2.5, .5, .1, .05); k.drum(0x33382f, 0, 2.16, .5, .1, .06); });
  k.on('glow', () => k.drum(new THREE.Color(0xffc475).multiplyScalar(2.3), 0, 2.33, .5, .075, .26, .075, 8));
};
const stores = k => {
  for (const [x, y, z, a, c] of [[0, .26, 0, 0, 0x5c6240], [.1, .78, .04, .16, 0x666c48], [1.05, .26, .1, -.1, 0x545a3b]]) {
    k.box(c, x, y, z, .95, .5, .58, a);
    for (const s of [-.3, .3]) k.box(0x3d422b, x + s, y, z, .07, .53, .61, a);
  }
  k.drum(0x59613f, -1, .45, .05, .3, .9, .3, 14);
  for (const y of [.2, .7]) k.drum(0x454c31, -1, y, .05, .315, .05, .315, 14);
};

export function dressSpawns(d) {
  const t = d.terrain;
  for (const { x: cx, z: cz, y, facing: f, plan } of t.structureSites) {
    if (plan !== 'armory') continue;
    const at = (x, u) => ({ x: cx + x, z: cz + u * f }), front = f > 0 ? Math.PI : 0;
    const wall = (length, x, u, yaw) => d.put(`revetment ${length}`, revetment(length), at(x, u), { yaw, y: y - .05,
      solid: { box: [length, .34], height: 2.55, surface: 'wood', fixed: true } });
    for (const s of [-1, 1]) {
      wall(3.4, s * 6.1, YARD + .75, front);
      for (const u of [-2.6, 1.6, 5.8]) wall(4.2, s * 12.75, u, -s * Math.PI / 2);
      // Firing line on the island between the ramps, open toward the field.
      const rise = at(s * 6.4, 14.6);
      d.put('trench parapet', bags(3.2, 4), rise, { sink: .12, solid: { box: [3.4, .8], height: 1, hp: 900, surface: 'sand' } });
      d.put('trench lamp', lamp, at(s * 4.3, YARD + .5), { yaw: front, y });
      d.put('trench stores', stores, at(s * 10.7, -2.6), { yaw: s * Math.PI / 2, y, solid: { box: [2.6, .7], height: 1, hp: 500, surface: 'wood' } });
      for (const u of [5.6, 8]) d.put('duckboard', duckboard, at(s * SIDE, u), { y });
      d.put('duckboard', duckboard, at(s * 2.6, 6.1), { y, yaw: Math.PI / 2 });
      d.put('duckboard', duckboard, at(s * 5.6, 6.1), { y, yaw: Math.PI / 2 });
      d.put('dugout bags', bags(7.4, 2), at(s * 3.9, 4.2), { y: y + 4.04 });
    }
    for (let u = YARD + 1.2; u < TOP; u += 1.7) d.put('ramp log', rung, at(0, u), { sink: .02, yaw: front });
    for (let u = -4; u < TOP; u += 3) for (const x of [-11, -5, 0, 5, 11]) t.grass?.clear(cx + x, cz + u * f, u < YARD || x === 0 || Math.abs(x) > 9 ? 3 : .1);
  }
}
