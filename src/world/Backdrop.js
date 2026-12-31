import * as THREE from '#three';
import { noise2D } from '../registries/maps.js';

// Scenery beyond the playable square. It continues the real terrain edge
// outward, so there is no visible border, and costs a single draw call.
const RINGS = [0, .02, .05, .09, .14, .2, .27, .35, .44, .54, .65, .78, .92, 1.08, 1.26, 1.46, 1.7];
const smooth = THREE.MathUtils.smoothstep;

const ridged = (x, z) => {
  let sum = 0, amplitude = .55, scale = 1;
  for (let i = 0; i < 4; i++) {
    const ridge = 1 - Math.abs(noise2D(x * scale + i * 7.1, z * scale - i * 3.7) * 2 - 1);
    sum += ridge * ridge * amplitude;
    amplitude *= .48;
    scale *= 2.1;
  }
  return sum;
};

// Height in metres above the terrain edge. `out` runs from 0 at the edge to 1.7.
const SHAPES = {
  karst(x, z, out) {
    // Steep limestone towers rising from low jungle.
    const tower = smooth(noise2D(x / 58 + 4, z / 58 - 9), .55, .74);
    const crown = 52 + noise2D(x / 160, z / 160 + 5) * 95 + noise2D(x / 17, z / 17) * 13;
    return 4 + noise2D(x / 60, z / 60) * 14 + tower * crown * smooth(out, .1, .4);
  },
  peaks(x, z, out) { return ridged(x / 330 + 2, z / 330) * 250 * smooth(out, .02, .85) + noise2D(x / 30, z / 30) * 7; },
  mesas(x, z, out) {
    const n = noise2D(x / 170 + 11, z / 170) + noise2D(x / 55, z / 55 + 3) * .14;
    return (smooth(n, .54, .575) * 42 + smooth(n, .67, .70) * 32 + smooth(n, .8, .83) * 22) * smooth(out, .08, .3)
      + noise2D(x / 48, z / 48) * 9;
  },
  hills(x, z, out) { return (noise2D(x / 210, z / 210 + 6) * 74 + noise2D(x / 70, z / 70) * 20 + noise2D(x / 11, z / 11) * 6) * smooth(out, 0, .55); },
  plain(x, z, out) { return (noise2D(x / 260, z / 260 + 3) * 15 + noise2D(x / 40, z / 40) * 4) * smooth(out, .05, .8); },
  isles(x, z, out) {
    const island = smooth(noise2D(x / 210 + 3.3, z / 210 + 8.2), .62, .86);
    return -14 + (island * 118 + island * noise2D(x / 24, z / 24) * 26) * smooth(out, .4, .75);
  },
  icecap(x, z, out) {
    const wall = smooth(noise2D(x / 260 + 1, z / 260 + 7) + noise2D(x / 34, z / 34) * .08, .40, .46);
    return wall * 38 * smooth(out, .05, .3) + ridged(x / 380, z / 380 + 4) * 165 * smooth(out, .3, 1.2);
  },
};

export function buildBackdrop(terrain, material) {
  const { backdrop, colors, waterLevel } = terrain.mapDef;
  const shape = SHAPES[backdrop?.kind];
  if (!shape) return null;
  const half = terrain.halfSize, water = waterLevel ?? -50;
  const perSide = 128, count = perSide * 4, rows = RINGS.length;
  const position = new Float32Array((count + 1) * rows * 3), color = new Float32Array(position.length);
  const uv = new Float32Array((count + 1) * rows * 2), index = [];
  const low = new THREE.Color(backdrop.low ?? colors.mid), high = new THREE.Color(backdrop.high ?? colors.high);
  const rock = new THREE.Color(backdrop.rock ?? colors.slope), shore = new THREE.Color(colors.low);
  const accents = backdrop.accents?.map(c => new THREE.Color(c));
  for (let k = 0; k <= count; k++) {
    const side = Math.floor(k / perSide) % 4, t = (k % perSide) / perSide * 2 - 1;
    const [ex, ez] = [[t, -1], [1, t], [-t, 1], [-1, -t]][side].map(v => v * half);
    const edge = terrain.getHeight(THREE.MathUtils.clamp(ex, -half + .01, half - .01), THREE.MathUtils.clamp(ez, -half + .01, half - .01));
    // Rivers leave the map through an open valley before the far range closes it.
    const wet = 1 - smooth(edge, water + .2, water + 3);
    for (let r = 0; r < rows; r++) {
      const out = RINGS[r], i = k * rows + r, x = ex * (1 + out), z = ez * (1 + out);
      let rise = shape(x, z, out);
      if (backdrop.kind !== 'isles') rise *= 1 - wet * (1 - smooth(out, .5, 1.15));
      const sink = backdrop.kind === 'isles' ? 1 : wet * smooth(out, 0, .3) * (1 - smooth(out, .5, 1.1));
      const blend = smooth(out, 0, .16);
      const y = r === 0 ? edge : THREE.MathUtils.lerp(edge, Math.max(edge * (1 - blend), 0) + rise - sink * 3, blend);
      position.set([x, y, z], i * 3);
      uv.set([x / (half * 2) + .5, .5 - z / (half * 2)], i * 2);
      if (k < count && r < rows - 1) {
        const a = i, b = i + 1, c = i + rows, d = c + 1;
        index.push(a, b, c, b, d, c);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const normal = geometry.attributes.normal, tint = new THREE.Color();
  for (let i = 0; i < normal.count; i++) {
    const x = position[i * 3], y = position[i * 3 + 1], z = position[i * 3 + 2];
    tint.copy(low).lerp(high, smooth(y, backdrop.snowline ?? 18, (backdrop.snowline ?? 18) + 45));
    if (accents) tint.lerp(accents[Math.floor(noise2D(x / 9, z / 9) * accents.length * .999)], .72);
    tint.lerp(rock, smooth(1 - normal.getY(i), .26, .6) * (backdrop.kind === 'isles' ? .35 : .75));
    if (y < water + 2) tint.lerp(shore, .7);
    tint.multiplyScalar(.88 + noise2D(x / 27, z / 27) * .24);
    color.set([tint.r, tint.g, tint.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'backdrop';
  mesh.receiveShadow = false;
  return mesh;
}
