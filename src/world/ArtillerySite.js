import * as THREE from '#three';
import { combine } from './RigidParts.js';
import { Kit } from './MapDressing.js';
import { worldFinish } from './SurfaceFinish.js';

const OLIVE = 0x59613d, DARK = 0x3d4430, STEEL = 0x34393a, RUBBER = 0x202223;

function paint(kit, materials, group) {
  for (const layer of ['paint', 'metal']) if (kit[layer].length) group.add(combine(kit[layer], materials[layer]));
}

/** M198-style towed howitzer: a carriage that turns, a cradle that lifts and a tube that recoils. */
export function howitzer() {
  const materials = { paint: worldFinish(0xffffff, 'concrete', 2.2, .7), metal: worldFinish(0xffffff, 'concrete', 1.8, .38) };
  materials.paint.vertexColors = materials.metal.vertexColors = true;
  materials.metal.metalness = .75;
  const root = new THREE.Group(), barrel = new THREE.Group(), tube = new THREE.Group();
  barrel.position.set(0, 1.7, 0);
  root.add(barrel);
  barrel.add(tube);

  let k = new Kit();
  // Split trails with spades dug in behind the gun.
  for (const s of [-1, 1]) {
    k.beam(OLIVE, [s * .5, .72, -.4], [s * 2.15, .26, -5.3], .34);
    k.beam(DARK, [s * .5, .92, -.6], [s * 1.9, .46, -4.6], .1);
    k.box(DARK, s * 2.2, .22, -5.5, 1.05, .62, .16, s * .3);
    k.box(OLIVE, s * 1.55, .62, -3.4, .3, .3, .7, s * .33);
    // Wheels, hubs and mudguards.
    k.pipe(RUBBER, s * 1.36, .62, .25, .62, .38, 'x', 24);
    k.pipe(OLIVE, s * 1.57, .62, .25, .34, .05, 'x', 16);
    k.pipe(STEEL, s * 1.61, .62, .25, .12, .08, 'x', 10);
    for (let i = 0; i < 6; i++) k.pipe(STEEL, s * 1.6, .62 + Math.sin(i * 1.047) * .22, .25 + Math.cos(i * 1.047) * .22, .03, .05, 'x', 6);
    // Saddle cheeks carrying the trunnions, and the gunner's shields.
    k.hull(OLIVE, [[-.75, .6], [.7, .6], [.42, 1.95], [-.3, 1.95]], .13).position.x = s * .5;
    k.pipe(STEEL, s * .58, 1.7, 0, .16, .12, 'x', 14);
    k.box(OLIVE, s * 1.02, 1.42, .72, .84, 1.15, .06, s * -.16, 0, -.1);
    k.box(DARK, s * 1.02, .98, .78, .84, .05, .05, s * -.16);
  }
  k.box(OLIVE, 0, .62, 0, 2.3, .26, 1.1);
  k.drum(DARK, 0, .24, .1, .95, .34, .8, 24);
  k.box(DARK, 0, .9, -.35, .9, .3, .7);
  // Elevation handwheel, panoramic sight and shell tray.
  k.mesh(STEEL, new THREE.TorusGeometry(.19, .025, 6, 18), -.8, 1.3, -.42).rotation.y = Math.PI / 2;
  k.box(STEEL, -.72, 1.95, -.1, .13, .34, .16);
  k.box(0x8fb2b8, -.72, 2.03, -.19, .08, .08, .03);
  paint(k, materials, root);

  k = new Kit();
  k.box(OLIVE, 0, -.24, .55, .5, .26, 3.1);
  for (const s of [-1, 1]) k.pipe(STEEL, s * .19, .31, .7, .1, 2.5, 'z', 12);
  k.box(DARK, 0, .3, -.4, .58, .2, .34);
  k.box(DARK, 0, .3, 1.8, .58, .2, .24);
  paint(k, materials, barrel);

  k = new Kit();
  k.box(DARK, 0, .04, -.95, .52, .52, .72);
  k.box(STEEL, .3, .04, -1.0, .12, .3, .3);
  k.drum(OLIVE, 0, .04, .6, .225, 2.6, .19, 20).rotation.x = Math.PI / 2;
  k.drum(OLIVE, 0, .04, 3.2, .17, 2.8, .125, 20).rotation.x = Math.PI / 2;
  for (const z of [1.95, 3.1]) k.pipe(DARK, 0, .04, z, .2, .12, 'z', 20);
  k.pipe(DARK, 0, .04, 4.86, .2, .62, 'z', 16);
  for (const z of [4.72, 4.98]) k.box(RUBBER, 0, .04, z, .46, .22, .1);
  k.pipe(0x090a0a, 0, .04, 5.18, .085, .02, 'z', 16);
  paint(k, materials, tube);

  return { root, barrel, tube, dispose() {
    root.removeFromParent();
    // Crew geometry is shared between guns and kept.
    root.traverse(node => { if (node.material === materials.paint || node.material === materials.metal) node.geometry.dispose(); });
    materials.paint.dispose();
    materials.metal.dispose();
  } };
}

export const bags = (length, rows) => k => {
  for (let row = 0; row < rows; row++) for (let i = 0; i < length / .62; i++) {
    const x = (i - (length / .62 - 1) / 2) * .62 + (row % 2) * .2;
    const bag = k.ball([0x9c8c66, 0x8d7f5c, 0xa79770][(i * 7 + row * 3) % 3], x, .17 + row * .27, (i * 5 % 3 - 1) * .03, .36, .5);
    bag.scale.z = .72;
  }
};

const table = k => {
  k.box(0x4b5236, 0, .84, 0, 1.7, .07, .8);
  for (const x of [-.75, .75]) for (const z of [-.3, .3]) k.box(0x33382a, x, .42, z, .06, .84, .06);
  k.box(0x23282a, -.35, 1.18, -.12, .78, .52, .08, 0, 0, -.12);
  k.box(0x2c3233, .46, .97, 0, .46, .22, .5);
  k.beam(0x23282a, [.6, 1.05, -.2], [.6, 3.4, -.2], .035);
  k.on('glow', () => {
    k.box(0x2e5f58, -.35, 1.18, -.075, .68, .42, .02, 0, 0, -.12);
    for (const [x, y] of [[-.35, 1.18], [-.2, 1.26], [-.5, 1.1]]) k.box(0x9dffd6, x, y, -.06, .06, .06, .01, .78, 0, -.12);
  });
};

const shells = k => {
  k.box(0x75603c, 0, .14, 0, 1.9, .12, .9);
  k.box(0x5d4c30, 0, .05, 0, 1.9, .1, .12);
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * .3;
    k.drum(0x6b7045, x, .52, 0, .115, .64, .115, 14);
    k.drum(0xc3a24a, x, .3, 0, .122, .06, .122, 14);
    k.mesh(0x6b7045, new THREE.ConeGeometry(.115, .34, 14), x, 1.01, 0);
    k.mesh(0xb8b9ad, new THREE.ConeGeometry(.045, .1, 10), x, 1.17, 0);
  }
};

const crates = k => {
  for (const [x, y, z, a] of [[0, .3, 0, 0], [.1, .88, .05, .12]]) {
    k.box(0x6d6440, x, y, z, 1.3, .54, .7, a);
    for (const dx of [-.45, .45]) k.box(0x4d472e, x + dx, y, z, .09, .57, .74, a);
  }
};

/** Level, dry ground behind each base with an open sky. */
export function placeArtillery(d) {
  const t = d.terrain;
  t.artillerySites = {};
  if (t.mapDef.underground) return; // No room for a high arc under a rock ceiling.
  for (const team of ['blue', 'red']) {
    const facing = team === 'blue' ? 1 : -1, field = t.airfields[team];
    let best = null;
    for (let back = 24; back < t.halfSize - t.mapDef.baseZ - 16; back += 4) for (let side = -76; side <= 76; side += 4) {
      const x = side, z = -facing * (t.mapDef.baseZ + back), y = t.getHeight(x, z);
      if (y < d.water + .8 || t._inTrench(x, z) || t._inAirfield(x, z) || t._structureAt(x, z, 10)) continue;
      if (Math.hypot(x - field.x, z - field.z) < 26) continue;
      let rough = 0;
      for (let i = 0; i < 8; i++) {
        const h = t.getHeight(x + Math.cos(i * .785) * 5.5, z + Math.sin(i * .785) * 5.5);
        rough = Math.max(rough, h < d.water + .4 ? 99 : Math.abs(h - y));
      }
      if (rough > 1.7 || t.obstacles.some(o => o.alive && Math.hypot(o.x - x, o.z - z) < Math.max(o.radius ?? 0, Math.hypot(o.halfWidth ?? 0, o.halfDepth ?? 0)) + 7.2)) continue;
      // Sitting well back keeps the middle of the map beyond the minimum range.
      const score = rough * 9 + Math.abs(x) * .3 + Math.abs(back - 40) * .8;
      if (!best || score < best.score) best = { x, z, y, score };
    }
    if (!best) continue;
    const { x, z } = best, yaw = facing === 1 ? 0 : Math.PI;
    let y = -Infinity;
    for (const [dx, dz] of [[0, 0], [1.4, 0], [-1.4, 0], [0, -2], [0, 1]]) y = Math.max(y, t.getHeight(x + dx, z + dz));
    const computer = { x: x - 3.7, z: z - facing * 1.6 };
    t.artillerySites[team] = { x, z, y: y - .06, yaw, computer, buildGun: howitzer };
    const wall = (name, length, dx, dz, turn) => d.put(name, bags(length, 4), { x: x + dx, z: z + dz }, { yaw: turn, sink: .08,
      solid: { box: [length + .3, .8], height: 1.05, hp: 900, surface: 'sand' } });
    wall('gun pit front', 9, 0, facing * 6.6, 0);
    for (const s of [-1, 1]) wall('gun pit side', 6.2, s * 6.4, facing * 2, Math.PI / 2);
    // The carriage is solid so nobody walks through it; the trails are not.
    t.obstacles.push({ x, z, baseY: y, radius: 1.9, halfWidth: 1.6, halfDepth: 1.2, height: 1.9, kind: 'wall', surface: 'metal',
      fixed: true, alive: true, hp: Infinity, maxHp: Infinity, mesh: null });
    d.put('fire control', table, computer, { yaw: facing === 1 ? Math.PI : 0 });
    d.put('ready shells', shells, { x: x + 3.9, z: z - facing * .6 }, { yaw: Math.PI / 2 });
    d.put('charge crates', crates, { x: x + 3.9, z: z - facing * 3.4 }, { yaw: .2 });
    for (const [ox, oz] of [[0, 0], [0, -4], [4, 0], [-4, 0], [0, 4]]) t.grass?.clear(x + ox, z + oz * facing, 4.4);
  }
}
