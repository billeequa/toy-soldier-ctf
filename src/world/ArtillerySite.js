import * as THREE from '#three';
import { combine } from './RigidParts.js';
import { Kit } from './MapDressing.js';
import { worldFinish } from './SurfaceFinish.js';

const OLIVE = 0x59613d, DARK = 0x3d4430, STEEL = 0x34393a, RUBBER = 0x202223;

function paint(kit, materials, group) {
  for (const layer of ['paint', 'metal']) if (kit[layer].length) group.add(combine(kit[layer], materials[layer]));
}

/** Build one articulated non-player artillery crewman (gunner, loader, or ammo bearer). */
function buildArtilleryCrewman(team, role) {
  const blue = team === 'blue';
  const uniformMat = new THREE.MeshStandardMaterial({ color: blue ? 0x2f5373 : 0x7c3b30, roughness: 0.8 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x3b4232, roughness: 0.72 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xd6a684, roughness: 0.72 });
  const gearMat = new THREE.MeshStandardMaterial({ color: 0x20252a, roughness: 0.56 });
  const shellOlive = new THREE.MeshStandardMaterial({ color: 0x626b3e, roughness: 0.55, metalness: 0.25 });
  const shellBrass = new THREE.MeshStandardMaterial({ color: 0xc5a24a, roughness: 0.38, metalness: 0.65 });
  const materials = [uniformMat, vestMat, skinMat, gearMat, shellOlive, shellBrass];

  const makeLimb = (w, h, d, mat) => {
    const pivot = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.y = -h * 0.5;
    mesh.castShadow = true;
    pivot.add(mesh);
    return pivot;
  };

  const root = new THREE.Group();
  const leftLeg = makeLimb(0.18, 0.78, 0.19, uniformMat);
  leftLeg.position.set(-0.12, 0.82, 0);
  const leftBoot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.14, 0.27), gearMat);
  leftBoot.position.set(0, -0.76, 0.04);
  leftLeg.add(leftBoot);

  const rightLeg = makeLimb(0.18, 0.78, 0.19, uniformMat);
  rightLeg.position.set(0.12, 0.82, 0);
  const rightBoot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.14, 0.27), gearMat);
  rightBoot.position.set(0, -0.76, 0.04);
  rightLeg.add(rightBoot);

  const torso = new THREE.Group();
  torso.position.set(0, 0.84, 0);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.28), uniformMat);
  chest.position.y = 0.29;
  chest.castShadow = true;
  const rig = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.40, 0.31), vestMat);
  rig.position.y = 0.31;

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.64, 0);
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.155, 1), skinMat);
  head.position.y = 0.13;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.185, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58), vestMat);
  helmet.position.y = 0.17;
  const earL = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 8).rotateZ(Math.PI / 2), gearMat);
  earL.position.set(-0.18, 0.13, 0);
  const earR = earL.clone();
  earR.position.x = 0.18;
  headGroup.add(head, helmet, earL, earR);

  const leftArm = makeLimb(0.14, 0.56, 0.14, uniformMat);
  leftArm.position.set(-0.30, 0.52, 0);
  const rightArm = makeLimb(0.14, 0.56, 0.14, uniformMat);
  rightArm.position.set(0.30, 0.52, 0);

  let heldShell = null;
  if (role === 'loader' || role === 'bearer') {
    heldShell = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.09, 0.52, 10).rotateX(Math.PI / 2), shellOlive);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.06, 10).rotateX(Math.PI / 2), shellBrass);
    band.position.z = -0.14;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.24, 10).rotateX(Math.PI / 2), shellOlive);
    tip.position.z = 0.37;
    heldShell.add(body, band, tip);
    heldShell.position.set(0, 0.28, 0.44);
    heldShell.visible = role === 'bearer';
    torso.add(heldShell);
  }

  torso.add(chest, rig, headGroup, leftArm, rightArm);
  root.add(leftLeg, rightLeg, torso);
  return { role, root, leftLeg, rightLeg, torso, headGroup, leftArm, rightArm, heldShell, materials };
}

/** M198-style towed howitzer: a carriage that turns, a cradle that lifts, a tube that recoils, and a 3-man crew. */
function howitzer(team = 'blue') {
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

  // 3-man scenic gun crew (Gunner, Loader, Ammo Bearer) attached to carriage — not counted in player count!
  const gunner = buildArtilleryCrewman(team, 'gunner');
  gunner.root.position.set(-1.18, 0, -0.56);
  gunner.root.rotation.y = 1.32;
  const loader = buildArtilleryCrewman(team, 'loader');
  loader.root.position.set(0.96, 0, -1.78);
  loader.root.rotation.y = -0.58;
  const bearer = buildArtilleryCrewman(team, 'bearer');
  bearer.root.position.set(2.08, 0, -2.18);
  bearer.root.rotation.y = -1.18;
  const crew = [gunner, loader, bearer];
  for (const c of crew) root.add(c.root);

  return { root, barrel, tube, crew, dispose() {
    root.removeFromParent();
    root.traverse(node => node.geometry?.dispose());
    materials.paint.dispose();
    materials.metal.dispose();
    for (const c of crew) for (const m of c.materials) m.dispose();
  } };
}

const bags = (length, rows) => k => {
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
    t.artillerySites[team] = { x, z, y: y - .06, yaw, team, buildGun: () => howitzer(team) };
    const wall = (name, length, dx, dz, turn) => d.put(name, bags(length, 4), { x: x + dx, z: z + dz }, { yaw: turn, sink: .08,
      solid: { box: [length + .3, .8], height: 1.05, hp: 900, surface: 'sand' } });
    wall('gun pit front', 9, 0, facing * 6.6, 0);
    for (const s of [-1, 1]) wall('gun pit side', 6.2, s * 6.4, facing * 2, Math.PI / 2);
    // The carriage is solid so nobody walks through it; the trails are not.
    t.obstacles.push({ x, z, baseY: y, radius: 1.9, halfWidth: 1.6, halfDepth: 1.2, height: 1.9, kind: 'wall', surface: 'metal',
      fixed: true, alive: true, hp: Infinity, maxHp: Infinity, mesh: null });
    d.put('fire control', table, { x: x - 3.7, z: z - facing * 1.6 }, { yaw: facing === 1 ? Math.PI : 0 });
    d.put('ready shells', shells, { x: x + 3.9, z: z - facing * .6 }, { yaw: Math.PI / 2 });
    d.put('charge crates', crates, { x: x + 3.9, z: z - facing * 3.4 }, { yaw: .2 });
    for (const [ox, oz] of [[0, 0], [0, -4], [4, 0], [-4, 0], [0, 4]]) t.grass?.clear(x + ox, z + oz * facing, 4.4);
  }
}
