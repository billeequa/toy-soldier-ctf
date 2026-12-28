import * as THREE from 'three';
import { getConcreteTexture, getMilitaryMetalTextures, getWoodCrateTexture } from './Textures.js';

// Main roads are wide enough for armor. Narrower flank routes trade travel time for cover and height.
export const BATTLEFIELDS = {
  rolling_hills: {
    objectives: [['A', 'Supply Depot', -32, -85, 8], ['B', 'Signal Hill', -7, -5, 13], ['C', 'Terrace Farm', -37, 79, 9]],
    road: [[-19, -117, 8], [-17, -52, 9], [1, -8, 12], [-17, 43, 8], [-21, 97, 8]],
    flank: [[-53, -110, 8], [-71, -66, 12], [-61, -15, 18], [-68, 26, 15], [-69, 73, 13], [-50, 112, 9]],
    buildings: [
      ['Supply Depot', -39, -86, 8, 'warehouse'], ['Signal Station', -16, -5, 13, 'relay'],
      ['Farmhouse', -43, 79, 9, 'lodge'], ['West Bluff Post', -71, 3, 19, 'post'],
    ],
    cover: [[-24,-70,'crate'],[-39,-58,'sandbag'],[-25,-26,'rock'],[10,-26,'sandbag'],[12,17,'crate'],
      [-31,19,'sandbag'],[-27,53,'rock'],[-25,73,'crate'],[-51,99,'sandbag'],[-56,-38,'rock'],[-56,51,'crate']],
    wall: 0x8b785f, roof: 0x525f4d,
  },
  alpine_peaks: {
    objectives: [['A', 'Avalanche Gate', 27, -87, 12], ['B', 'Weather Station', 47, 0, 20], ['C', 'Glacier Depot', 24, 80, 13]],
    road: [[14,-118,9],[27,-47,13],[37,-13,18],[38,14,18],[24,51,13],[16,107,10]],
    flank: [[49,-119,11],[62,-80,15],[84,-47,20],[88,-4,26],[83,36,22],[64,78,18],[50,111,12]],
    buildings: [
      ['Gate Lodge', 32, -89, 12, 'lodge'], ['Weather Station', 52, 0, 20, 'relay'],
      ['Glacier Depot', 29, 83, 13, 'warehouse'], ['Pine Ridge Post', 94, 8, 27, 'post'],
    ],
    cover: [[16,-69,'rock'],[44,-69,'crate'],[24,-33,'rock'],[55,-24,'sandbag'],[63,21,'rock'],
      [30,29,'sandbag'],[11,61,'rock'],[37,65,'crate'],[28,103,'sandbag'],[73,-21,'rock'],[70,54,'rock']],
    wall: 0x879290, roof: 0x414f56,
  },
  desert_dunes: {
    objectives: [['A', 'Wash Crossing', -38, -82, 8], ['B', 'Mesa Yard', -12, 0, 15], ['C', 'Oasis Market', -47, 73, 9]],
    road: [[-16,-116,8],[-26,-69,8],[-19,-35,10],[-2,-3,13],[-16,34,9],[-33,72,9],[-20,107,8]],
    flank: [[-52,-114,8],[-75,-81,12],[-88,-43,18],[-79,4,22],[-76,46,17],[-72,73,13],[-49,108,9]],
    buildings: [
      ['Wash Storehouse', -44, -83, 8, 'relay'], ['Mesa Workshop', -21, 1, 15, 'warehouse'],
      ['Market Hall', -53, 75, 9, 'lodge'], ['Canyon Lookout', -86, -13, 23, 'post'],
    ],
    cover: [[-46,-65,'rock'],[-20,-56,'sandbag'],[-34,-29,'rock'],[6,-22,'rock'],[10,14,'rock'],
      [-37,21,'crate'],[-46,46,'rock'],[-28,76,'sandbag'],[-50,91,'crate'],[-67,-34,'rock'],[-66,26,'rock']],
    wall: 0xb58862, roof: 0x785540,
  },
  lagoon_islands: {
    objectives: [['A', 'Reed Landing', -25, -86, 6], ['B', 'Radio Island', 7, 0, 10], ['C', 'Palm Landing', -30, 80, 6]],
    road: [[-11,-119,6],[-12,-80,6],[-4,-36,6],[-2,2,8],[-12,45,6],[-16,81,6],[-12,113,6]],
    flank: [[-46,-118,6],[-57,-77,6],[-64,-48,5],[-66,-6,11],[-69,33,6],[-59,76,6],[-46,115,6]],
    buildings: [
      ['Reed Landing Hut', -31, -87, 6, 'lodge'], ['Radio Island Office', 14, 1, 10, 'relay'],
      ['Palm Landing Store', -36, 79, 6, 'warehouse'], ['West Island Lookout', -73, -7, 12, 'post'],
    ],
    cover: [[-30,-68,'crate'],[0,-64,'sandbag'],[-23,-34,'sandbag'],[12,-22,'crate'],[9,18,'sandbag'],
      [-27,22,'rock'],[-27,61,'crate'],[-18,95,'sandbag'],[-47,-42,'rock'],[-53,35,'rock'],[-46,64,'crate']],
    wall: 0x9a8668, roof: 0x55716d,
  },
};

const PLANS = {
  warehouse: { w: 16, d: 14, north: -4, south: 4, west: 2, east: -2, layout: 'cross' },
  relay: { w: 13, d: 16, north: 2, south: -2, west: -3, east: 3, layout: 'long' },
  lodge: { w: 14, d: 12, north: -2, south: 2, west: -2, east: 2, layout: 'offset' },
  post: { w: 11, d: 9, north: 0, south: 0, west: null, east: null, layout: 'open' },
};

export function gradeBattlefield(terrain, x, z, height) {
  const design = terrain.battlefield;
  if (!design) return height;
  for (const [route, width, verge] of terrain.travelRoutes) {
    for (let i = 1; i < route.length; i++) {
      const [ax, az, ay] = route[i - 1];
      const [bx, bz, by] = route[i];
      if (z < az - verge || z > bz + verge || x < Math.min(ax, bx) - verge || x > Math.max(ax, bx) + verge) continue;
      const dx = bx - ax;
      const dz = bz - az;
      const fraction = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      const distance = Math.hypot(x - ax - fraction * dx, z - az - fraction * dz);
      const blend = 1 - THREE.MathUtils.smoothstep(distance, width, verge);
      if (blend > 0) {
        height = THREE.MathUtils.lerp(height, THREE.MathUtils.lerp(ay, by, fraction), blend);
      }
    }
  }
  for (const [, , sx, sz, y] of design.objectives) {
    const distance = Math.hypot(x - sx, z - sz);
    if (distance < 22) height = THREE.MathUtils.lerp(height, y, 1 - THREE.MathUtils.smoothstep(distance, 10, 22));
  }
  for (const site of terrain.structureSites) {
    const distance = Math.max(Math.abs(x - site.x) - site.w / 2, Math.abs(z - site.z) - site.d / 2);
    if (distance < 14) height = THREE.MathUtils.lerp(height, site.y, 1 - THREE.MathUtils.smoothstep(distance, 2, 14));
  }
  return height;
}

export function initializeBattlefield(terrain, bz) {
  const design = terrain.battlefield;
  terrain.structureSites = [];
  terrain.travelRoutes = [];
  if (!design) return;
  const base = (z) => [0, z, terrain.mapDef.getHeight(0, z)];
  const start = base(-bz);
  const finish = base(bz);
  terrain.travelRoutes = [
    [[start, ...design.road, finish], 5.2, 15],
    [[start, ...design.flank, finish], 3.7, 13],
  ];
  terrain.structureSites = design.buildings.map(([name, x, z, y, plan]) => ({
    name, x, z, y, plan, ...PLANS[plan], doors: [], boxes: [],
  }));
}

export function addFieldStructures(terrain) {
  if (!terrain.battlefield) return;
  const metal = getMilitaryMetalTextures();
  const material = (color, map) => new THREE.MeshStandardMaterial({ color, map, roughness: 0.83 });
  const wall = material(terrain.battlefield.wall, getConcreteTexture());
  const roof = material(terrain.battlefield.roof, metal.map);
  const floor = material(0x8e8173, getConcreteTexture());
  const trim = material(0x695848, getWoodCrateTexture());
  const boxGeometry = new THREE.BoxGeometry();

  for (const site of terrain.structureSites) {
    const group = new THREE.Group();
    group.name = site.name;
    group.position.set(site.x, site.y, site.z);
    terrain.group.add(group);

    const instances = new Map();
    const transform = new THREE.Object3D();
    const box = (x, z, w, d, bottom, top, mat = wall, surface = 'concrete', slab = false) => {
      transform.scale.set(w, top - bottom, d);
      transform.position.set(x, (bottom + top) / 2, z);
      transform.updateMatrix();
      if (!instances.has(mat)) instances.set(mat, []);
      instances.get(mat).push(transform.matrix.clone());
      const obstacle = {
        x: site.x + x, z: site.z + z, baseY: site.y + bottom, height: top - bottom,
        radius: Math.hypot(w, d) / 2, halfWidth: w / 2, halfDepth: d / 2,
        kind: 'wall', surface, fixed: true, alive: true, slab,
      };
      terrain.obstacles.push(obstacle);
      obstacle.bounds = new THREE.Box3(
        new THREE.Vector3(obstacle.x - w / 2, obstacle.baseY, obstacle.z - d / 2),
        new THREE.Vector3(obstacle.x + w / 2, site.y + top, obstacle.z + d / 2)
      );
      site.boxes.push(obstacle);
      return obstacle;
    };

    const wallLine = (axis, across, start, end, openings, top = 3.65, thickness = 0.48) => {
      const part = (lo, hi, bottom, cap, mat) => {
        if (hi <= lo || cap <= bottom) return;
        const along = (lo + hi) / 2;
        if (axis === 'x') box(along, across, hi - lo, thickness, bottom, cap, mat);
        else box(across, along, thickness, hi - lo, bottom, cap, mat);
      };
      let edge = start;
      for (const [center, width, sill, clear] of openings.sort((a, b) => a[0] - b[0])) {
        const low = center - width / 2;
        const high = center + width / 2;
        part(edge, low, 0, top, wall);
        part(low, high, 0, sill, trim);
        part(low, high, clear, top, wall);
        edge = high;
      }
      part(edge, end, 0, top, wall);
    };

    const hx = site.w / 2;
    const hz = site.d / 2;
    const outside = (axis, side, door) => {
      const across = (axis === 'x' ? hz : hx) * side;
      const span = axis === 'x' ? hx : hz;
      const openings = door === null
        ? [[-span * 0.53, 2.5, 1.12, 2.45], [span * 0.53, 2.5, 1.12, 2.45]]
        : [[door, 3.8, 0, 2.85], [door <= 0 ? span - 2 : 2 - span, 2.35, 1.12, 2.45]];
      wallLine(axis, across, -span, span, openings);
      if (door === null) return;
      const px = axis === 'x' ? door : across;
      const pz = axis === 'x' ? across : door;
      const offset = axis === 'x' ? [0, side] : [side, 0];
      site.doors.push({
        outside: new THREE.Vector3(site.x + px + offset[0] * 2.25, site.y, site.z + pz + offset[1] * 2.25),
        inside: new THREE.Vector3(site.x + px - offset[0] * 2.25, site.y, site.z + pz - offset[1] * 2.25),
      });
    };
    outside('x', -1, site.north);
    outside('x', 1, site.south);
    outside('z', -1, site.west);
    outside('z', 1, site.east);

    if (site.layout === 'cross') {
      wallLine('x', 0, -hx + 0.24, hx - 0.24, [[-4, 3.5, 0, 2.85], [4, 3.5, 0, 2.85]]);
      wallLine('z', 0, 0, hz - 0.24, [[3.2, 3.5, 0, 2.85]]);
    } else if (site.layout === 'long') {
      wallLine('z', 0, -hz + 0.24, hz - 0.24, [[-3.7, 3.5, 0, 2.85], [3.7, 3.5, 0, 2.85]]);
    } else if (site.layout === 'offset') {
      wallLine('x', 0, -hx + 0.24, 2, [[-2.1, 3.5, 0, 2.85]]);
      wallLine('z', 2, -hz + 0.24, 0, [[-3, 3.5, 0, 2.85]]);
    } else {
      box(-3.3, 0, 1.25, 3.2, 0, 0.9, trim, 'wood');
    }

    site.floor = box(0, 0, site.w + 0.4, site.d + 0.4, -0.2, 0.12, floor, 'concrete', true);
    site.roof = box(0, 0, site.w + 0.86, site.d + 0.86, 3.65, 4.05, roof, 'metal', true);
    site.bounds = new THREE.Box3();
    for (const obstacle of site.boxes) site.bounds.union(obstacle.bounds);
    for (const [mat, transforms] of instances) {
      const mesh = new THREE.InstancedMesh(boxGeometry, mat, transforms.length);
      transforms.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
}
