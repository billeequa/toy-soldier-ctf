import * as THREE from '#three';

/**
 * A box with chamfered edges for the cost of 24 vertices. Each face keeps its
 * own flat normals and the chamfers blend between them, so edges catch light
 * the way machined or cast parts do instead of meeting in a paper-sharp line.
 */
export function bevelBox(w, h, d, bevel) {
  // Chamfers on thin slats and small fittings are under a pixel wide.
  if (bevel === undefined && Math.min(w, h, d) < .045) return new THREE.BoxGeometry(w, h, d);
  bevel ??= Math.min(w, h, d) * .16;
  const half = [w / 2, h / 2, d / 2], b = Math.min(bevel, half[0] * .98, half[1] * .98, half[2] * .98);
  const position = [], normal = [], uv = [], index = [], corner = {};
  const add = (axis, sign, u, v) => {
    const a1 = (axis + 1) % 3, a2 = (axis + 2) % 3, p = [0, 0, 0], n = [0, 0, 0];
    p[axis] = sign * half[axis];
    p[a1] = u * (half[a1] - b);
    p[a2] = v * (half[a2] - b);
    n[axis] = sign;
    const s = [0, 0, 0];
    s[axis] = sign; s[a1] = u; s[a2] = v;
    corner[`${s}/${axis}`] = position.length / 3;
    position.push(...p);
    normal.push(...n);
    uv.push((u + 1) / 2, (v + 1) / 2);
    return position.length / 3 - 1;
  };
  // Wind every polygon outwards, whichever way it was listed.
  const face = (...ids) => {
    const at = i => new THREE.Vector3().fromArray(position, i * 3), a = at(ids[0]), c = at(ids[1]), e = at(ids[2]);
    const out = c.clone().sub(a).cross(e.clone().sub(a)), middle = a.clone().add(c).add(e);
    if (out.dot(middle) < 0) ids.reverse();
    for (let i = 2; i < ids.length; i++) index.push(ids[0], ids[i - 1], ids[i]);
  };
  for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) face(add(axis, sign, -1, -1), add(axis, sign, 1, -1), add(axis, sign, 1, 1), add(axis, sign, -1, 1));
  for (let axis = 0; axis < 3; axis++) {
    const a1 = (axis + 1) % 3, a2 = (axis + 2) % 3;
    for (const u of [-1, 1]) for (const v of [-1, 1]) {
      const end = t => { const s = [0, 0, 0]; s[axis] = t; s[a1] = u; s[a2] = v; return s; };
      face(corner[`${end(-1)}/${a1}`], corner[`${end(1)}/${a1}`], corner[`${end(1)}/${a2}`], corner[`${end(-1)}/${a2}`]);
    }
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) face(corner[`${[x, y, z]}/0`], corner[`${[x, y, z]}/1`], corner[`${[x, y, z]}/2`]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/** Side silhouette given as [z, y] points, extruded across x and chamfered. */
export function sideCut(points, width, bevel = .006, segments = 1) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  return new THREE.ExtrudeGeometry(shape, { depth: Math.max(.001, width - bevel * 2), bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel,
    bevelThickness: bevel, bevelSegments: segments, curveSegments: 6 }).translate(0, 0, -Math.max(.001, width - bevel * 2) / 2).rotateY(-Math.PI / 2);
}
