import * as THREE from '#three';
import { surfaceFinish, worldFinish } from './SurfaceFinish.js';
import { waterMaterial } from './Landscape.js';

// Two stepped quarries and a few salt heaps, in the authored map frame.
const QUARRIES = [
  { x: -120, z: -4, rx: 40, rz: 80, depth: 5.7, side: 1 },
  { x: 112, z: 6, rx: 40, rz: 66, depth: 5.1, side: -1 },
];
const HEAPS = [[-66, 82, 17, 5.6], [-70, -92, 18, 6.2], [76, -94, 17, 5.8], [70, 96, 18, 6.3], [20, -26, 9, 3.4], [22, 22, 9, 3.2],
  [-150, 118, 24, 6], [148, -124, 24, 6]];
const step = THREE.MathUtils.smoothstep;
function quarryDepth(x, z) {
  let depth = 0;
  for (const q of QUARRIES) {
    const dx = (x - q.x) / q.rx, dz = (z - q.z) / q.rz;
    const inside = 1.02 - Math.hypot(dx, dz) + .035 * Math.sin(x * .21 + z * .13) + .02 * Math.sin(z * .37);
    if (inside <= 0) continue;
    // Three benches with walkable faces, and a smooth haul ramp facing the roads.
    const run = Math.min(1, inside * 1.55) * 3, bench = Math.min(3, Math.floor(run));
    const stepped = Math.min(1, (bench + step(run - bench, .42, .98)) / 3);
    const ramp = step(dx * q.side, .15, .5) * (1 - step(Math.abs(dz), .10, .24));
    depth = Math.max(depth, q.depth * THREE.MathUtils.lerp(stepped, Math.min(1, inside * 1.25), ramp));
  }
  return depth;
}

export const saltMine = {
  id: 'salt_mine',
  name: 'Deep Salt Mine',
  underground: true,
  disabledVehicles: ['boat', 'heli'],
  halfSize: 200,
  baseZ: 146,
  airbaseX: -32,
  waterLevel: null,
  riverCenterX: () => 10000,
  groundStyle: 'sand',
  groundFinish: 'salt',
  strata: .2,
  propStyle: 'mine',
  look: { mist: [.006, 1.5, 5], mistColor: 0x7d7480, saturation: 1.12, cool: [.90, .98, 1.12], warm: [1.08, 1.01, .90] },
  skyTop: '#0d1118',
  skyHorizon: '#252c36',
  fogColor: 0x4a444e,
  fogNear: 38,
  fogFar: 165,
  light: { position: [24, 80, 32], fill: .86, rim: .3 },
  hemiSky: 0xd6dcea,
  hemiGround: 0xb5a9b0,
  sunColor: 0xffc49a,
  sunIntensity: .5,
  colors: {
    wet: '#8fbdb6', low: '#bcb3b4', mid: '#d6cccb', high: '#f7f0f0',
    slope: '#cdb0b0', path: '#978d8c', rock: 0xf3e9ea, crate: 0x685349,
    leaf: 0xa07980, leafAlt: 0xb89292, trunk: 0x776068,
  },
  getHeight(x, z) {
    let height = 6.4 + .48 * Math.sin(x * .09) * Math.cos(z * .07) + .24 * Math.sin(x * .21 - z * .12);
    for (const [hx, hz, radius, rise] of HEAPS) {
      const reach = 1 - Math.hypot(x - hx, z - hz) / radius;
      if (reach > 0) height += rise * reach * (.72 + .28 * step(reach, 0, .5)) + .12 * Math.sin(x * 1.1 + z * .8);
    }
    return height - quarryDepth(x, z);
  },
  landmark: {
    name: 'Crusher Hall', site: [-22, 0, 6.3],
    path: [[-21, -105, 6.4], [-22, -24, 6.3], [-22, 23, 6.3], [-23, 105, 6.4]],
    spur: [[-62, -8, 6.4], [-22, 0, 6.3], [0, 16, 6.4]],
    outpost: ['West Survey Office', -57, 46, 6.4, 'post'],
    description: 'Fight under a salt-rock ceiling through extraction galleries, a crusher hall and parallel haul tunnels. Stepped quarries on both flanks hide brine pools and ore trains. Ground vehicles only.',
  },
  battlefield: {
    objectives: [['A', 'South Shaft', 0, -86, 6.4], ['B', 'Crusher Hall', -22, 0, 6.3], ['C', 'North Shaft', 0, 86, 6.4]],
    road: [[0, -99, 6.4], [0, -47, 6.4], [0, 42, 6.4], [0, 99, 6.4]],
    flank: [[43, -105, 6.4], [45, -50, 6.4], [45, 50, 6.4], [43, 105, 6.4]],
    buildings: [
      ['South Pump House', 24, -77, 6.4, 'warehouse'],
      ['West Store Room', -54, -52, 6.4, 'lodge'],
      ['East Hoist', 47, -17, 6.4, 'relay'],
      ['East Workshop', 47, 39, 6.4, 'warehouse'],
      ['North Pump House', 24, 79, 6.4, 'warehouse'],
    ],
    cover: [[-11, -76, 'crate'], [17, -44, 'sandbag'], [-32, -25, 'rock'], [18, 31, 'crate'],
      [-34, 46, 'bunker'], [14, 72, 'sandbag'], [55, 10, 'crate'], [-63, -35, 'rock']],
    wall: 0x7d7a74, roof: 0x474a50, interior: 0xa39a8e, finish: 'corrugated', accent: '#ffd59a',
  },
};

export const MINE_CEILING = 20;

/** Lamp positions shared by the fixtures and the light baked into the floor. */
export function mineLamps({ scale }) {
  const lamps = [];
  for (const x of [0, -45, 45]) for (let row = -7; row <= 7; row++) lamps.push([x * scale, row * 20 * scale, 1]);
  for (const x of [-118, 110]) for (const z of [-56, -28, 0, 28, 56]) lamps.push([x * scale, z * scale, 1.25]);
  return lamps;
}
export function mineLight(lamps, x, z) {
  let light = 0;
  for (const [lx, lz, power] of lamps) {
    const d = (x - lx) ** 2 + (z - lz) ** 2;
    if (d < 2200) light += power * Math.exp(-d / 210);
  }
  return Math.min(1.5, light);
}

// Banded rock salt. Layers follow world height, so pillars, walls and boulders line up.
export function saltFinish(color, glow = .17) {
  // The lamp spacing below is mineLamps() at this map's 1.875 scale.
  const material = worldFinish(color, 'salt', 7, .34, glow);
  const base = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'salt';
  material.onBeforeCompile = shader => {
    base(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float wave = vFinishPosition.y + sin(vFinishPosition.x * .11) * .9 + sin(vFinishPosition.z * .09) * .8 + finishGrain.g * 1.4;
      float layer = sin(wave * 2.1) * .6 + sin(wave * 5.3 + 1.) * .4;
      // Pale halite with thin rose and clay seams.
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.33))), .4);
      diffuseColor.rgb *= mix(vec3(.88, .84, .87), vec3(1.05, 1.04, 1.04), smoothstep(-.6, .5, layer));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.92, .64, .67), smoothstep(.80, .97, sin(wave * 1.55 + 2.)) * .7);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.50, .45, .48), smoothstep(.90, .99, sin(wave * 3.1)) * .5);
      // The lamp grid: warm pools near each fixture, cold shadow between them.
      vec2 lampAt = vFinishPosition.xz;
      float lampX = min(abs(lampAt.x), abs(abs(lampAt.x) - 84.375));
      float lampZ = abs(fract(lampAt.y / 37.5 + .5) - .5) * 37.5;
      float lampLight = exp(-(lampX * lampX + lampZ * lampZ) / 300.);
      diffuseColor.rgb *= mix(vec3(.60, .60, .70), vec3(1.24, 1.08, .90), lampLight);`)
      // Quartz lets light through its edges.
      .replace('totalEmissiveRadiance *= finishGrain.rgb;', `
        totalEmissiveRadiance *= finishGrain.rgb;
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .86, .88) * pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.5) * .30;`);
  };
  return material;
}

function chiselled(segments) {
  const geometry = new THREE.BoxGeometry(1, 1, 1, ...segments), { position } = geometry.attributes, v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    // Undercut machine passes, plus broken corners. Never wider than the collision box.
    const cut = .955 + .035 * Math.sin(v.y * 34) - .05 * Math.max(0, Math.abs(v.x * v.z) * 4 - .62)
      - .03 * Math.abs(Math.sin(v.x * 13 + v.y * 17) * Math.cos(v.z * 11 - v.y * 9));
    position.setXYZ(i, v.x * cut, v.y, v.z * cut);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function buildSaltMine(terrain) {
  const size = terrain.halfSize * 2;
  const headless = terrain.headless, { scale } = terrain.mapDef;
  const cube = headless ? null : new THREE.BoxGeometry(1, 1, 1), rough = headless ? null : chiselled([7, 12, 7]);
  const salt = headless ? null : saltFinish(0xf6eff0), steel = headless ? null : worldFinish(0x6a4b3c, 'corrugated', 2, .8, .1);
  const lamp = headless ? null : new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc27c).multiplyScalar(3.2) });
  const batches = new Map(), dummy = new THREE.Object3D();
  function block(x, y, z, width, height, depth, material, { solid = false, geometry = cube } = {}) {
    if (solid) terrain.obstacles.push({
      x, z, baseY: y - height / 2, height, radius: Math.hypot(width, depth) / 2,
      halfWidth: width / 2, halfDepth: depth / 2, kind: 'wall', fixed: true,
      surface: 'rock', alive: true, hp: Infinity, maxHp: Infinity,
    });
    if (headless) return;
    dummy.position.set(x, y, z);
    dummy.scale.set(width, height, depth);
    dummy.updateMatrix();
    const key = `${material.uuid}/${geometry.uuid}`;
    if (!batches.has(key)) batches.set(key, { material, geometry, list: [] });
    batches.get(key).list.push(dummy.matrix.clone());
  }
  for (const side of [-1, 1]) {
    const edge = side * (terrain.halfSize - 5);
    for (let i = -8; i <= 8; i++) {
      const along = i * size / 17, width = size / 17 + .8, bulge = 10 + 3 * Math.sin(i * 2.3 + side);
      block(edge, 12, along, bulge, 19, width, salt, { geometry: rough });
      block(along, 12, edge, width, 19, bulge, salt, { geometry: rough });
    }
    for (const column of [17, 34, 64, 92, 122, 152]) {
      for (let row = -7; row <= 7; row++) {
        if (row % 3 === 0) continue;
        const ax = side * (column + 1.9 * Math.sin(row * 2.6)), az = row * 21, x = ax * scale, z = az * scale;
        // Leave the quarry floors as open halls.
        if (quarryDepth(ax, az) > 1.6) continue;
        if (terrain.structureSites.some(site =>
          Math.abs(site.x - x) < site.w / 2 + 13 && Math.abs(site.z - z) < site.d / 2 + 13)) continue;
        const w = (column < 35 ? 5 : 10) * scale, d = 8 * scale;
        const foot = Math.min(5, ...[-1, 1].flatMap(a => [-1, 1].map(b => terrain.getHeight(x + a * w / 2, z + b * d / 2) - .6)));
        block(x, (foot + 20) / 2, z, w, 20 - foot, d, salt, { solid: true, geometry: rough });
      }
    }
  }
  if (headless) return;

  // A rippled roof with hanging folds. Collision stays level at MINE_CEILING.
  const roof = new THREE.PlaneGeometry(size, size, 110, 110).rotateX(Math.PI / 2), { position } = roof.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    const fold = Math.sin(x * .061 + Math.sin(z * .043) * 2) * Math.cos(z * .052 + Math.sin(x * .031) * 2);
    position.setY(i, MINE_CEILING + .25 - Math.max(0, fold) ** 2 * 1.5 - .35 * Math.abs(Math.sin(x * .33 + z * .21)));
  }
  roof.computeVertexNormals();
  terrain.group.add(new THREE.Mesh(roof, salt));

  const cones = [], lamps = mineLamps(terrain.mapDef);
  for (const [x, z] of lamps) {
    block(x, MINE_CEILING - 1.1, z, 7.6, .35, 1.05, steel);
    for (const dx of [-3.2, 3.2]) block(x + dx, MINE_CEILING - .4, z, .12, 1.4, .12, steel);
    block(x, MINE_CEILING - 1.32, z, 3.8, .12, .6, lamp);
    cones.push(dummy.matrix.clone().makeTranslation(x, MINE_CEILING - 1.35, z));
  }
  for (const { material, geometry, list } of batches.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.receiveShadow = true;
    terrain.group.add(mesh);
  }
  // Dusty shafts of lamplight: one additive draw, brightest at the fixture.
  const beam = new THREE.CylinderGeometry(1.6, 7.5, 12.5, 18, 1, true).translate(0, -6.25, 0);
  const shafts = new THREE.InstancedMesh(beam, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying float vDrop, vEdge, vRange;
      void main() {
        vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        vec3 n = normalize(normalMatrix * normal);
        vEdge = pow(abs(dot(n, normalize(p.xyz))), 1.8);
        vDrop = -position.y / 12.5;
        vRange = length(p.xyz);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying float vDrop, vEdge, vRange;
      void main() {
        float glow = pow(1. - vDrop, 1.7) * vEdge * .13 * smoothstep(3., 12., vRange) * smoothstep(190., 60., vRange);
        gl_FragColor = vec4(vec3(1., .68, .40) * glow, 1.);
      }`,
  }), cones.length);
  cones.forEach((matrix, i) => shafts.setMatrixAt(i, matrix));
  shafts.frustumCulled = false;
  shafts.renderOrder = 2;
  terrain.group.add(shafts);

  // Shallow brine on both quarry floors.
  for (const q of QUARRIES) {
    const level = terrain.mapDef.getHeight(q.x * scale, q.z * scale) + .42;
    const brine = waterMaterial({ halfSize: terrain.halfSize, atmosphere: terrain.atmosphere,
      mapDef: { waterLevel: level, waterColor: 0x0f7f86, waterShallow: 0x5fe0cc, waterClarity: 1.2 } }, terrain.landscape);
    brine.uniforms.zenith.value.setHex(0x2c3d48);
    brine.uniforms.horizon.value.setHex(0xd99a78);
    brine.uniforms.daylight.value = 1.15;
    brine.uniforms.sunDirection.value.set(.2, .9, .3).normalize();
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(q.rx * 2 * scale, q.rz * 2 * scale).rotateX(-Math.PI / 2), brine);
    pool.position.set(q.x * scale, level, q.z * scale);
    pool.renderOrder = 1;
    terrain.group.add(pool);
    (terrain.pools ??= []).push(brine);
  }
}

const wagon = k => {
  k.on('metal', () => {
    k.hull(0x8c4a2f, [[-2.3, .75], [2.3, .75], [2.75, 2.25], [-2.75, 2.25]], 2.3);
    k.box(0x3a3130, 0, .62, 0, 1.5, .22, 5);
    for (const z of [-1.6, 1.6]) for (const x of [-.78, .78]) k.pipe(0x2b2829, x, .42, z, .42, .16, 'x', 14);
    for (const z of [-2.1, 0, 2.1]) for (const x of [-1, 1]) k.box(0x6d3825, x * 1.18, 1.5, z, .12, 1.5, .16);
  });
  for (let i = 0; i < 9; i++) k.ball(i % 3 ? 0xe9e2dc : 0xffffff, ((i * 37) % 17 / 17 - .5) * 1.6, 2.2 + (i % 3) * .12, (i / 8 - .5) * 4.3, .55 + (i * 7 % 5) * .06, .7);
};
const locomotive = k => {
  k.on('metal', () => {
    k.box(0xe0a02c, 0, 1.35, -.6, 2.1, 1.3, 3.6);
    k.box(0xe0a02c, 0, 1.75, 1.9, 2.2, 2.1, 1.7);
    k.box(0x2c2b2e, 0, .6, 0, 1.7, .4, 5.4);
    k.box(0x26303a, 0, 2.2, 1.9, 2.26, .7, 1.2);
    k.box(0x3b3634, 0, 2.86, 1.9, 2.4, .12, 1.9);
    for (const z of [-1.7, 0, 1.7]) for (const x of [-.8, .8]) k.pipe(0x232225, x, .42, z, .44, .18, 'x', 14);
    for (let i = 0; i < 5; i++) k.box(0x37332f, 0, 2.02, -2 + i * .6, 1.5, .06, .3);
  });
  k.on('glow', () => { for (const x of [-.6, .6]) k.pipe(new THREE.Color(0xffd9a0).multiplyScalar(4), x, 1.5, -2.44, .2, .08, 'z', 12); });
};
const crystals = hue => k => {
  const color = new THREE.Color(hue);
  k.on('glow', () => {
    for (let i = 0; i < 9; i++) {
      const lean = i ? .25 + (i * 7 % 5) * .11 : .04, angle = i * 2.4, height = (i ? 1.1 + (i * 13 % 7) * .24 : 3.3);
      const mesh = k.drum(color.clone().multiplyScalar(.55 + (i % 4) * .17), Math.cos(angle) * lean * 1.1, height * .42, Math.sin(angle) * lean * 1.1, .26 + (i % 3) * .06, height, .19, 6);
      mesh.rotation.set(Math.sin(angle) * lean, 0, -Math.cos(angle) * lean);
      const tip = k.drum(color.clone().multiplyScalar(1.25), 0, height / 2 + .16, 0, .19, .34, .01, 6);
      tip.position.applyEuler(mesh.rotation).add(mesh.position);
      tip.rotation.copy(mesh.rotation);
    }
  });
};
const excavator = k => {
  k.on('metal', () => {
    for (const x of [-2.1, 2.1]) { k.box(0x35302f, x, .75, 0, 1.1, 1.5, 7.4); k.box(0x4a4341, x, 1.55, 0, 1.2, .14, 7.6); }
    k.box(0xe39a26, 0, 2.6, .6, 4.2, 1.9, 6);
    k.box(0xe39a26, -1.1, 4.2, 1.6, 1.9, 1.5, 2.4);
    k.box(0x223240, -1.1, 4.35, .36, 1.7, .9, .1);
    k.beam(0xe39a26, [.9, 3.2, -1], [.9, 5, -8], .9);
    k.beam(0x2f2b2b, [.9, 5.6, .5], [.9, 5.2, -7.6], .14);
    k.pipe(0xc9822a, .9, 4.7, -8.3, 2, 1.1, 'x', 20);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      k.box(0x6d6a68, .9, 4.7 + Math.cos(a) * 2.15, -8.3 + Math.sin(a) * 2.15, 1.3, .5, .34, 0, 0, a);
    }
    k.beam(0x57514e, [1.2, 3.3, 3], [1.2, 5.6, 8], .7);
  });
  k.on('glow', () => { for (const x of [-1.7, 1.7]) k.ball(new THREE.Color(0xffe2b0).multiplyScalar(4), x, 3.7, -2.45, .2); });
};
const arch = k => {
  for (const x of [-8.3, 8.3]) { k.box(0x7a5238, x, 5.5, 0, .72, 13, .72); k.box(0x5b3b28, x * .95, 9.9, 0, .5, 4.4, .5, 0, Math.sign(x) * .72); }
  k.box(0x8a5e40, 0, 12, 0, 18.4, .85, .85);
  k.on('metal', () => { for (const x of [-8.3, 8.3]) k.box(0x4b4340, x, 11.5, 0, 1, .6, 1); });
  k.on('glow', () => { for (const x of [-5, 0, 5]) k.ball(new THREE.Color(0xffb560).multiplyScalar(3.4), x, 11.2, 0, .22); });
};
const pallet = k => {
  k.box(0x8b6242, 0, .1, 0, 3.4, .2, 2.2);
  for (let row = 0; row < 3; row++) for (let i = 0; i < 3 - (row === 2); i++) for (const z of [-.52, .52]) {
    const sack = k.ball(i % 2 ? 0xf0e4d8 : 0xe2d2c4, (i - (row === 2 ? .5 : 1)) * 1.08, .45 + row * .46, z, .58, .48);
    sack.scale.x = 1.05;
  }
};
const conveyor = k => {
  k.on('metal', () => {
    k.beam(0xc7882f, [0, .8, 12], [0, 8, -10], 1.5);
    k.beam(0x2b2828, [0, 1.62, 12], [0, 8.82, -10], .3);
    for (const [z, y] of [[8, 2], [0, 4.6], [-8, 7.2]]) for (const x of [-1.2, 1.2]) k.beam(0x5b514c, [x * 1.5, 0, z], [x * .5, y, z], .22);
    k.box(0x7a6e68, 0, 8.7, -10.6, 2.6, 1.8, 2.2);
  });
  k.mesh(0xf2ece6, new THREE.ConeGeometry(4.6, 4.4, 14), 0, 2.2, -11.6);
};
const chandelier = k => {
  k.on('metal', () => { k.drum(0xd6a656, 0, 3.6, 0, .09, 5); for (const r of [1.4, 2.7]) k.mesh(0xd6a656, new THREE.TorusGeometry(r, .1, 6, 28), 0, r > 2 ? .9 : 2.1, 0).rotation.x = Math.PI / 2; });
  k.on('glow', () => {
    for (const [r, y, n] of [[2.7, 1.1, 14], [1.4, 2.3, 8]]) for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      k.ball(new THREE.Color(0xffc98a).multiplyScalar(4), Math.cos(a) * r, y, Math.sin(a) * r, .15);
      k.drum(new THREE.Color(0xffe3da).multiplyScalar(.95), Math.cos(a) * r, y - .8, Math.sin(a) * r, .02, .95, .1, 5);
    }
  });
};
const saltSoldier = k => {
  const salt = 0xf4efea;
  k.box(0xb9b0aa, 0, .6, 0, 3, 1.2, 3); k.box(0xd6cdc6, 0, 1.35, 0, 2.5, .3, 2.5);
  for (const x of [-.34, .34]) { k.drum(salt, x, 2.35, 0, .3, 1.8, .26, 9); k.box(salt, x, 1.62, -.14, .46, .26, .85); }
  k.drum(salt, 0, 3.9, 0, .56, 1.5, .72, 10); k.ball(salt, 0, 5.05, 0, .4); k.ball(salt, 0, 5.2, .02, .52, .74);
  k.beam(salt, [-.7, 4.4, 0], [-.45, 3.6, -.8], .3); k.beam(salt, [.7, 4.4, 0], [.35, 3.9, -.75], .3);
  k.beam(0xe6ddd6, [-.75, 3.35, -.85], [.85, 4.35, -.7], .17);
};

export function dressSaltMine(d) {
  const { terrain } = d;
  // Haul lines beside both quarries. Parked ore trains break the long sight lines.
  for (const [line, ax] of [-78, 56].entries()) {
    const x = ax * d.scale;
    if (!terrain.headless) for (let z = -205; z <= 205; z += 6) {
      const y = terrain.getHeight(x, z), next = terrain.getHeight(x, z + 6);
      d.put('track', k => {
        k.on('metal', () => { for (const dx of [-.72, .72]) k.box(0x9a8f88, dx, .22, 3, .1, .14, 6.1); });
        for (let i = 0; i < 6; i++) k.box(0x5b4232, 0, .08, i + .5, 2.3, .16, .34);
      }, { x, z }, { y, tilt: -Math.atan2(next - y, 6) });
    }
    for (const start of line ? [-128, -34, 62, 150] : [-150, -62, 40, 128]) {
      for (let i = 0; i < 4; i++) {
        const z = start + i * 6.1;
        if (!d.free(x, z, 2.4, { slope: .8 })) continue;
        d.put(i ? 'wagon' : 'locomotive', i ? wagon : locomotive, { x, z }, { solid: { box: [2.4, 5.6], height: 2.6, hp: 1500 } });
      }
    }
  }
  d.along(0, 46, 0, (p, yaw) => {
    if (Math.abs(p.z) > terrain.mapDef.baseZ - 46 || terrain._structureAt(p.x, p.z, 12) || terrain.conquestPoints.some(o => Math.hypot(o.x - p.x, o.z - p.z) < 17)) return;
    d.put('arch', arch, p, { yaw, sink: .8 });
    for (const side of [-1, 1]) terrain.obstacles.push({ x: p.x + Math.cos(yaw) * 8.3 * side, z: p.z - Math.sin(yaw) * 8.3 * side,
      baseY: terrain.getHeight(p.x, p.z) - .8, height: 12.6, radius: .5, kind: 'wall', surface: 'wood', fixed: true, alive: true, hp: Infinity, maxHp: Infinity });
  });
  for (const [x, z, yaw] of [[-122, -30, .4], [114, 34, 3.6]]) d.put('excavator', excavator, d.spot(x, z, 7, { slope: .85 }), { yaw, solid: { radius: 4.2, height: 5.2, hp: 2600 } });
  for (const [x, z] of [[-92, 30], [88, -30], [-60, 104], [72, 74]]) d.put('conveyor', conveyor, d.spot(x, z, 9, { slope: .8 }), { solid: { box: [4.4, 9], height: 3.4, hp: 2200 } });
  for (const side of [-1, 1]) d.put('salt soldier', saltSoldier, d.spot(-22 + side * 11, side * 13, 2.4), { yaw: side > 0 ? 0 : Math.PI, solid: { radius: 1.7, height: 5.4, hp: 1800, surface: 'rock' } });
  for (const [x, z] of [[-22, -22], [-22, 22], [0, -86], [0, 86], [24, 0]]) d.put('chandelier', chandelier, { x: x * d.scale, z: z * d.scale }, { y: MINE_CEILING - 6.4 });
  const hues = [0xff8f7a, 0xffb066, 0x6fe6dc];
  d.scatter(62, 2, (p, i) => {
    const deep = terrain.getHeight(p.x, p.z) < 4.6;
    d.put(`crystal ${deep ? 2 : i % 2}`, crystals(hues[deep ? 2 : i % 2]), p, { yaw: d.random() * 6.28, size: .75 + d.random() * .75, sink: .15,
      solid: { radius: 1, height: 2.6, hp: 520, kind: 'rock', surface: 'rock' } });
  }, { slope: .8 });
  d.scatter(26, 2.6, p => d.put('salt sacks', pallet, p, { yaw: d.random() < .5 ? 0 : Math.PI / 2, solid: { box: [3.4, 2.2], height: 1.7, hp: 700, surface: 'dirt' } }));
  if (terrain.headless) return;
  for (let i = 0; i < 260; i++) {
    const x = (d.random() * 2 - 1) * (terrain.halfSize - 14), z = (d.random() * 2 - 1) * (terrain.halfSize - 14);
    d.put('stalactites', k => {
      for (let j = 0; j < 5; j++) {
        const a = j * 2.4, h = 1.1 + (j * 7 % 5) * .62;
        k.drum(j % 2 ? 0xf6f1ec : 0xd9c4bc, Math.cos(a) * j * .32, -h / 2, Math.sin(a) * j * .32, .02, h, .26 + (j % 3) * .08, 6);
      }
    }, { x, z }, { y: MINE_CEILING - .2, size: .7 + d.random() * .9, yaw: d.random() * 6 });
  }
}
