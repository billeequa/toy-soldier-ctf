import * as THREE from '#three';
import { bevelBox, sideCut } from '../world/Shapes.js';

/** Returns helpers that add shadowed parts to `group`. */
export function builder(group) {
  const put = (geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  return {
    put,
    box: (material, w, h, d, x, y, z, rx, ry, rz) => put(bevelBox(w, h, d), material, x, y, z, rx, ry, rz),
    tube: (material, r, length, x, y, z, r2 = r, sides = 14) => put(new THREE.CylinderGeometry(r2, r, length, sides).rotateX(Math.PI / 2), material, x, y, z),
    drum: (material, r, h, x, y, z, r2 = r, sides = 16) => put(new THREE.CylinderGeometry(r2, r, h, sides), material, x, y, z),
    cut: (material, width, points, x = 0, y = 0, z = 0, bevel = .015) => put(sideCut(points, width, bevel), material, x, y, z),
    rod: (material, r, a, b, sides = 8) => {
      const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b), length = p.distanceTo(q);
      const mesh = put(new THREE.CylinderGeometry(r, r, length, sides), material);
      mesh.position.copy(p).lerp(q, .5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize());
      return mesh;
    },
  };
}

/** An M2 heavy machine gun whose bore runs along +Z at (x, y); `muzzle` is the barrel tip. */
export function heavyGun(group, { steel, dark, olive }, x, y, muzzle, feed = 1) {
  const { box, tube, put } = builder(group);
  box(steel, .13, .17, .62, x, y - .02, -.02);
  box(dark, .115, .035, .5, x, y + .08, -.02);
  tube(dark, .05, .4, x, y, .48);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) box(steel, .014, .022, .05, x + s * .047, y, .34 + i * .085);
  tube(steel, .031, muzzle - .66, x, y, (muzzle + .6) / 2, .025);
  tube(dark, .038, .13, x, y, muzzle - .05, .046);
  box(dark, .015, .06, .02, x, y + .12, .3);
  box(dark, .09, .12, .03, x, y - .02, -.36);
  for (const s of [-1, 1]) {
    put(new THREE.CapsuleGeometry(.017, .09, 3, 8), dark, x + s * .055, y, -.43);
    box(dark, .02, .02, .09, x + s * .055, y + .065, -.39);
  }
  box(olive, .15, .22, .3, x + feed * .17, y - .1, .02);
  box(dark, .155, .02, .305, x + feed * .17, y + .02, .02);
  for (let i = 0; i < 5; i++) tube(olive, .012, .13, x + feed * (.075 + i * .02), y + .035 - Math.abs(i - 2) * .006, .02, .006, 6);
}

/**
 * Boat hull lofted through stations [z, sheer half-width, sheer y, chine half-width,
 * chine y, keel y]. Strips are smooth along the boat and hard across the chine.
 */
export function loftHull(stations) {
  const strip = (from, to) => {
    const position = [], uv = [], index = [];
    stations.forEach((s, i) => {
      const a = from(s), b = to(s);
      position.push(...a, ...b);
      uv.push(s[0] * .25, 0, s[0] * .25, Math.hypot(a[0] - b[0], a[1] - b[1]) * .5);
      if (i) index.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2, i * 2 + 1, i * 2 - 1);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
  };
  const sheer = (side, inset = 0, y = null) => s => [side * Math.max(0, s[1] - inset), y ? y(s) : s[2], s[0]];
  const chine = side => s => [side * s[3], s[4], s[0]];
  const keel = s => [0, s[5], s[0]];
  const topside = (t, out) => side => s => [side * (s[3] + (s[1] - s[3]) * t + out), s[4] + (s[2] - s[4]) * t, s[0]];
  const pair = (from, to) => [strip(from(1), to(1)), strip(to(-1), from(-1))];
  const deckY = s => s[2] - .17;
  const stern = stations[0], shape = new THREE.Shape([[-stern[1], stern[2]], [-stern[3], stern[4]], [0, stern[5]], [stern[3], stern[4]], [stern[1], stern[2]]].map(p => new THREE.Vector2(...p)));
  return {
    hull: [...pair(sheer, chine), ...pair(chine, () => keel), new THREE.ShapeGeometry(shape).rotateY(Math.PI).translate(0, 0, stern[0])],
    bulwark: [...pair(side => sheer(side, .08), side => sheer(side, 0)), ...pair(side => sheer(side, .08, deckY), side => sheer(side, .08))],
    deck: strip(sheer(-1, .07, deckY), sheer(1, .07, deckY)),
    stripe: pair(topside(.86, .03), topside(.66, .03)),
  };
}
