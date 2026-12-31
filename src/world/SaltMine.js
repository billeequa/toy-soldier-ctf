import * as THREE from '#three';
import { worldFinish } from './SurfaceFinish.js';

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
  propStyle: 'mine',
  skyTop: '#151016',
  skyHorizon: '#322530',
  fogColor: 0x33262c,
  fogNear: 32,
  fogFar: 125,
  light: { position: [24, 80, 32], fill: 1.05, rim: .48 },
  hemiSky: 0xffddc6,
  hemiGround: 0x8c6870,
  sunColor: 0xffbd91,
  sunIntensity: .32,
  colors: {
    wet: '#72555c', low: '#a3827e', mid: '#ceb0a2', high: '#e6c8ba',
    slope: '#765b65', path: '#75666b', rock: 0xaf8690, crate: 0x685349,
    leaf: 0xa07980, leafAlt: 0xb89292, trunk: 0x776068,
  },
  getHeight(x, z) {
    return 6.4 + .48 * Math.sin(x * .09) * Math.cos(z * .07) +
      .24 * Math.sin(x * .21 - z * .12);
  },
  landmark: {
    name: 'Crusher Hall', site: [-22, 0, 6.3],
    path: [[-21, -105, 6.4], [-22, -24, 6.3], [-22, 23, 6.3], [-23, 105, 6.4]],
    spur: [[-62, -8, 6.4], [-22, 0, 6.3], [0, 16, 6.4]],
    outpost: ['West Survey Office', -57, 46, 6.4, 'post'],
    description: 'Fight under a salt-rock ceiling through extraction galleries, a crusher hall and parallel haul tunnels. Ground vehicles only.',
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
    wall: 0x986f64, roof: 0x4f4246, interior: 0xb08575, finish: 'corrugated', accent: '#ffd59a',
  },
};

export const MINE_CEILING = 20;

export function buildSaltMine(terrain) {
  const size = terrain.halfSize * 2;
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const salt = worldFinish(0xb0868c, 'stone', 6, .95, .5);
  const seam = worldFinish(0xe8bfd1, 'stone', 9, .88, .16);
  const steel = worldFinish(0x4a3637, 'corrugated', 2, .88, .12);
  const lamp = new THREE.MeshBasicMaterial({ color: 0xffd3a0 });
  const scale = terrain.mapDef.scale;
  const batches = new Map();
  const dummy = new THREE.Object3D();
  function block(x, y, z, width, height, depth, material, solid = false) {
    if (solid) terrain.obstacles.push({
      x, z, baseY: y - height / 2, height, radius: Math.hypot(width, depth) / 2,
      halfWidth: width / 2, halfDepth: depth / 2, kind: 'wall', fixed: true,
      surface: 'rock', alive: true, hp: Infinity, maxHp: Infinity,
    });
    if (terrain.headless) return;
    dummy.position.set(x, y, z);
    dummy.scale.set(width, height, depth);
    dummy.updateMatrix();
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material).push(dummy.matrix.clone());
  }
  block(0, MINE_CEILING + .6, 0, size, 1.2, size, salt);
  for (const side of [-1, 1]) {
    const edge = side * (terrain.halfSize - 5);
    block(edge, 12, 0, 10, 17, size, salt);
    block(0, 12, edge, size, 17, 10, salt);
    for (const column of [17, 34, 64, 92, 122]) {
      for (let row = -7; row <= 7; row++) {
        if (row % 3 === 0) continue;
        const x = side * (column + 1.9 * Math.sin(row * 2.6)) * scale;
        const z = row * 21 * scale;
        if (terrain.structureSites.some(site =>
          Math.abs(site.x - x) < site.w / 2 + 13 && Math.abs(site.z - z) < site.d / 2 + 13)) continue;
        const w = (column < 35 ? 5 : 10) * scale;
        block(x, 12.5, z, w, 15, 8 * scale, salt, true);
        block(x, 10.8 + Math.sin(row) * .65, z, w + .02, .7, 8 * scale + .02, seam);
        block(x, 15.4, z, w + .025, .42, 8 * scale + .025, seam);
      }
    }
  }
  for (const x of [0, -45 * scale, 45 * scale]) for (let row = -7; row <= 7; row++) {
    const z = row * 20 * scale;
    block(x, MINE_CEILING - .3, z, 7.6, .65, 1.05, steel);
    block(x, MINE_CEILING - .67, z, 3.6, .11, .64, lamp);
    block(x, 6.48, z, 1.22, .04, .28, seam);
  }
  for (const [material, transforms] of batches) {
    const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
    transforms.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.receiveShadow = true;
    terrain.group.add(mesh);
  }
}
