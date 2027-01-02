import * as THREE from '#three';
import { buildTreasury, buildSiq } from './Petra.js';
import { buildFreighter } from './SandsOfAral.js';
import { buildGallery, buildSkyline } from './Landmarks.js';
import { SPAWN_TRENCH, spawnTrenchDepth } from './SpawnTrench.js';
import { fieldSign, worldFinish } from './SurfaceFinish.js';
import { hasThinRoof, raiseRoof, styleOf } from './BuildingStyles.js';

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
    cover: [
      [-24, -70, 'concrete'], [-39, -58, 'bunker'], [-25, -26, 'rock'], [10, -26, 'concrete'], [12, 17, 'bunker'],
      [-31, 19, 'sandbag'], [-27, 53, 'rock'], [-25, 73, 'concrete'], [-51, 99, 'bunker'], [-56, -38, 'rock'], [-56, 51, 'concrete'],
      [-6, -96, 'concrete'], [14, -76, 'bunker'], [-48, -92, 'sandbag'], [-5, -48, 'bunker'], [24, -48, 'rock'],
      [-46, -14, 'concrete'], [22, -6, 'concrete'], [-44, 34, 'bunker'], [18, 42, 'rock'], [-6, 62, 'concrete'],
      [16, 76, 'bunker'], [-6, 98, 'concrete'], [-78, -46, 'bunker'], [-78, 42, 'sandbag'], [-84, -18, 'rock'],
      [38, -28, 'hedgehog'], [38, 28, 'hedgehog'], [-32, -44, 'crate'], [-14, 28, 'crate'],
    ],
    wall: 0xb69a71, roof: 0x677a5c, finish: 'boards', accent: '#e1aa48', interior: 0xd1bf98,
  },
  alpine_peaks: {
    objectives: [['A', 'Avalanche Gate', 27, -87, 12], ['B', 'Weather Station', 47, 0, 20], ['C', 'Glacier Depot', 24, 80, 13]],
    road: [[14,-118,9],[27,-47,13],[37,-13,18],[38,14,18],[24,51,13],[16,107,10]],
    flank: [[49,-119,11],[62,-80,15],[84,-47,20],[88,-4,26],[83,36,22],[64,78,18],[50,111,12]],
    buildings: [
      ['Gate Lodge', 32, -89, 12, 'lodge'], ['Weather Station', 52, 0, 20, 'relay'],
      ['Glacier Depot', 29, 83, 13, 'warehouse'], ['Pine Ridge Post', 94, 8, 27, 'post'],
    ],
    cover: [
      [16, -69, 'rock'], [44, -69, 'concrete'], [24, -33, 'rock'], [55, -24, 'bunker'], [63, 21, 'rock'],
      [30, 29, 'concrete'], [11, 61, 'rock'], [37, 65, 'bunker'], [28, 103, 'concrete'], [73, -21, 'rock'], [70, 54, 'rock'],
      [8, -96, 'concrete'], [46, -98, 'bunker'], [6, -48, 'bunker'], [48, -48, 'concrete'], [18, -12, 'concrete'],
      [68, -2, 'bunker'], [16, 16, 'concrete'], [50, 42, 'bunker'], [8, 86, 'concrete'], [46, 92, 'sandbag'],
      [78, -56, 'bunker'], [82, 22, 'concrete'], [98, -22, 'rock'], [96, 36, 'rock'], [-4, -18, 'hedgehog'],
      [-4, 24, 'hedgehog'], [38, -22, 'crate'], [26, 46, 'crate'],
    ],
    wall: 0xa0b5bf, roof: 0x627e99, finish: 'masonry', accent: '#91c9f1', interior: 0xd4e2e7,
  },
  desert_dunes: {
    objectives: [['A', 'Wash Crossing', -38, -82, 8], ['B', 'Mesa Yard', -12, 0, 15], ['C', 'Oasis Market', -47, 73, 9]],
    road: [[-16,-116,8],[-26,-69,8],[-19,-35,10],[-2,-3,13],[-16,34,9],[-33,72,9],[-20,107,8]],
    flank: [[-52,-114,8],[-75,-81,12],[-88,-43,18],[-79,4,22],[-76,46,17],[-72,73,13],[-49,108,9]],
    buildings: [
      ['Wash Storehouse', -44, -83, 8, 'relay'], ['Mesa Workshop', -21, 1, 15, 'warehouse'],
      ['Market Hall', -53, 75, 9, 'lodge'], ['Canyon Lookout', -86, -13, 23, 'post'],
    ],
    cover: [
      [-46, -65, 'rock'], [-20, -56, 'concrete'], [-34, -29, 'rock'], [6, -22, 'concrete'], [10, 14, 'bunker'],
      [-37, 21, 'concrete'], [-46, 46, 'rock'], [-28, 76, 'bunker'], [-50, 91, 'concrete'], [-67, -34, 'rock'], [-66, 26, 'rock'],
      [-10, -96, 'concrete'], [-48, -94, 'bunker'], [14, -64, 'bunker'], [-8, -44, 'concrete'], [-58, -52, 'sandbag'],
      [-48, -6, 'bunker'], [24, -4, 'rock'], [-8, 38, 'concrete'], [18, 48, 'bunker'], [-6, 86, 'concrete'],
      [-64, 58, 'bunker'], [-88, -64, 'rock'], [-90, 26, 'sandbag'], [28, -32, 'hedgehog'], [28, 30, 'hedgehog'],
      [-26, -12, 'crate'], [-22, 54, 'crate'],
    ],
    wall: 0xd5946d, roof: 0x9d624a, finish: 'masonry', accent: '#ec9662', interior: 0xead1a8,
  },
  lagoon_islands: {
    objectives: [['A', 'Reed Landing', -25, -86, 6], ['B', 'Radio Island', 7, 0, 10], ['C', 'Palm Landing', -30, 80, 6]],
    road: [[-11,-119,6],[-12,-80,6],[-4,-36,6],[-2,2,8],[-12,45,6],[-16,81,6],[-12,113,6]],
    flank: [[-46,-118,6],[-57,-77,6],[-64,-48,5],[-66,-6,11],[-69,33,6],[-59,76,6],[-46,115,6]],
    buildings: [
      ['Reed Landing Hut', -31, -87, 6, 'lodge'], ['Radio Island Office', 14, 1, 10, 'relay'],
      ['Palm Landing Store', -36, 79, 6, 'warehouse'], ['West Island Lookout', -73, -7, 12, 'post'],
    ],
    cover: [
      [-30, -68, 'concrete'], [0, -64, 'bunker'], [-23, -34, 'concrete'], [12, -22, 'bunker'], [9, 18, 'concrete'],
      [-27, 22, 'rock'], [-27, 61, 'bunker'], [-18, 95, 'concrete'], [-47, -42, 'rock'], [-53, 35, 'rock'], [-46, 64, 'concrete'],
      [-4, -98, 'concrete'], [-34, -98, 'bunker'], [-42, -62, 'sandbag'], [-18, -52, 'bunker'], [14, -46, 'rock'],
      [-38, -14, 'concrete'], [-16, -6, 'bunker'], [-40, 12, 'sandbag'], [18, 36, 'bunker'], [-6, 56, 'concrete'],
      [-40, 96, 'bunker'], [-62, -26, 'bunker'], [-60, 14, 'concrete'], [4, -12, 'hedgehog'], [-14, 38, 'crate'],
    ],
    wall: 0xd9bd88, roof: 0x408a84, finish: 'boards', accent: '#61d3c1', interior: 0xf3dfaf,
  },
  pacific_island: {
    objectives: [
      ['A', 'South Beachhead', -20, -60, 6],
      ['B', 'Suribachi Command', 2, -2, 11],
      ['C', 'North Battery', -24, 58, 7],
    ],
    road: [[-10, -86, 6], [-12, -52, 6], [-4, -22, 8], [-2, 2, 10], [-12, 30, 8], [-16, 60, 7], [-10, 86, 6]],
    flank: [[-34, -84, 6], [-46, -54, 9], [-54, -24, 14], [-52, 4, 17], [-50, 32, 13], [-44, 60, 9], [-34, 84, 6]],
    buildings: [
      ['Landing Pillbox', -26, -61, 6, 'lodge'],
      ['Command Bunker', 10, -2, 11, 'relay'],
      ['North Casemate', -31, 59, 7, 'warehouse'],
      ['Suribachi Ridge Post', -58, 4, 18, 'post'],
    ],
    cover: [
      [-18, -44, 'bunker'], [12, -46, 'concrete'], [-26, -24, 'rock'], [18, -22, 'bunker'],
      [14, 18, 'concrete'], [-24, 20, 'bunker'], [-20, 44, 'rock'], [10, 46, 'concrete'],
      [-38, -36, 'rock'], [-40, 26, 'rock'], [-16, 74, 'concrete'], [-16, -74, 'concrete'],
      [6, -72, 'bunker'], [-34, -70, 'hedgehog'], [22, -60, 'hedgehog'], [-4, -36, 'concrete'],
      [-38, -12, 'bunker'], [24, -4, 'concrete'], [-14, 4, 'bunker'], [-36, 12, 'concrete'],
      [22, 34, 'hedgehog'], [-4, 38, 'concrete'], [8, 72, 'bunker'], [-36, 70, 'hedgehog'],
      [-54, -42, 'bunker'], [-54, 42, 'bunker'], [-28, -46, 'crate'], [-28, 46, 'crate'],
    ],
    wall: 0x8e938c, roof: 0x555c56, finish: 'masonry', accent: '#e5bd62', interior: 0xb6b7ad,
  },
  maple_hollow: {
    objectives: [['A', 'Sugarhouse', -38, -78, 9], ['B', 'Village Green', -19, 1, 7], ['C', 'Birch Ridge', -54, 76, 20]],
    road: [[-14, -112, 7], [-24, -72, 9], [-16, -38, 8], [-14, 34, 8], [-33, 67, 16], [-40, 87, 19], [-20, 115, 11]],
    flank: [[-55, -113, 11], [-78, -78, 15], [-98, -37, 24], [-96, 5, 28], [-84, 38, 23], [-74, 74, 22], [-56, 104, 17]],
    buildings: [
      ['Hollow Sugarhouse', -47, -78, 9, 'warehouse', 0xa95337],
      ['General Store', -29, -21, 8, 'lodge', 0xcdb383],
      ['Town Hall', 6, -6, 7, 'lodge', 0xe4dfd0],
      ['Maple Grange', -38, 19, 8, 'warehouse', 0xad5840],
      ['Post Office', 6, 26, 8, 'post', 0x97aab0],
      ['Birch Ridge Cabin', -62, 81, 20, 'lodge', 0x9b7854],
    ],
    cover: [
      [-32, -89, 'rock'], [-48, -59, 'crate'], [-6, -57, 'rock'], [-56, -31, 'rock'], [-28, -34, 'sandbag'],
      [-33, -4, 'sandbag'], [6, 10, 'crate'], [20, -19, 'rock'], [-5, 45, 'rock'], [-47, 41, 'rock'],
      [-51, 63, 'sandbag'], [-72, 54, 'rock'], [-77, 89, 'rock'], [-96, -13, 'rock'], [-90, 19, 'rock'],
    ],
    wall: 0xc5b19a, roof: 0x424d50, finish: 'boards', accent: '#eec47d', interior: 0xbfb1a0,
  },
};

const PLANS = {
  siq: { w: 36, d: 76 },
  treasury: { w: 22, d: 32 },
  freighter: { w: 16.5, d: 72 },
  ice_cave: { w: 18, d: 33, north: 0, south: 0, west: -4, east: 4, layout: 'offset' },
  gallery: { w: 17, d: 20 },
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
      if (z < Math.min(az, bz) - verge || z > Math.max(az, bz) + verge || x < Math.min(ax, bx) - verge || x > Math.max(ax, bx) + verge) continue;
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
    if (site.plan === 'armory') continue;
    // The cliff meets the stair landing at roof height on the east side.
    if (site.plan === 'siq' && x > site.x + 15 && Math.abs(z-site.z) <= 38) {
      const rise = THREE.MathUtils.smoothstep(x-site.x, 15, 18);
      const blend = THREE.MathUtils.smoothstep(x-site.x,18,24);
      height = THREE.MathUtils.lerp(site.y + 32*rise, height, blend);
      continue;
    }
    const distance = Math.max(Math.abs(x - site.x) - site.w / 2, Math.abs(z - site.z) - site.d / 2);
    if (distance < 14) height = THREE.MathUtils.lerp(height, site.y, 1 - THREE.MathUtils.smoothstep(distance, 2, 14));
  }
  return height;
}

export function initializeBattlefield(terrain, bz) {
  const design = terrain.battlefield;
  terrain.structureSites = [];
  terrain.travelRoutes = [];
  terrain.trenches = [];
  if (!design) return;
  const base = (z) => [0, z, terrain.mapDef.getHeight(0, z)];
  const start = base(-bz);
  const finish = base(bz);
  terrain.travelRoutes = [
    [[start, [0, -bz + 15, start[2]], ...design.road, [0, bz - 15, finish[2]], finish], 5.2, 15],
    [[start, ...design.flank, finish], 3.7, 13],
  ];
  const sites = [...design.buildings];
  if (design.landmark) {
    terrain.travelRoutes.push([design.path, 2.8, 10], [design.spur, 2.35, 9]);
    sites.push(design.landmark);
  }
  terrain.structureSites = sites.map(([name, x, z, y, plan, paint]) => ({
    name, x, z, y, plan, paint, ...PLANS[plan], doors: [], boxes: [],
  }));
  for (const { z, y, facing, team } of terrain.airfieldList) {
    const floorY = Math.max((terrain.mapDef.waterLevel ?? -Infinity) + 0.45, y - SPAWN_TRENCH.depth);
    const room = { plan: 'armory', name: team === 'blue' ? 'Blue Armory' : 'Red Armory',
      x: 0, z: z - facing * SPAWN_TRENCH.back, y: floorY, w: 16, d: 8, facing, doors: [], boxes: [] };
    terrain.structureSites.push(room);
    terrain.trenches.push(room);
    // Short, staggered firing lines leave the central armor lane open.
    for (const side of [-1, 1]) {
      for (const [advance, offset] of [[44, 35], [56, 35], [36, 35], [68, 35], [45, 66], [60, 66]]) {
        const tx = side * offset, tz = z + facing * advance;
        if (terrain.structureSites.some(s => Math.abs(s.x - tx) < s.w / 2 + 21 && Math.abs(s.z - tz) < s.d / 2 + 10)) continue;
        if (design.objectives.some(([, , ox, oz]) => Math.abs(ox - tx) < 26 && Math.abs(oz - tz) < 14)) continue;
        if ([-12, 0, 12].some(dx => terrain.mapDef.getHeight(tx + dx, tz) < (terrain.mapDef.waterLevel ?? -Infinity) + 2)) continue;
        terrain.trenches.push({ x: tx, z: tz, facing });
        break;
      }
    }
  }
}

export function cutTrenches(terrain, x, z, height, water) {
  for (const line of terrain.trenches) {
    const dx = Math.abs(x - line.x), dz = Math.abs(z - line.z);
    if (dx > 24 || dz > 20) continue;
    const smooth = THREE.MathUtils.smoothstep;
    if (line.plan === 'armory') return THREE.MathUtils.lerp(height, line.y, spawnTrenchDepth(dx, (z - line.z) * line.facing));
    if (dz > 11) continue;
    const across = Math.abs(z - line.z - line.facing * smooth(dx, 4, 10) * 3);
    const depth = 2.1 * (1 - smooth(dx, 12, 19)) * (1 - smooth(across, 1.65, 5));
    return Math.min(height, Math.max((water ?? -Infinity) + .6, height - depth));
  }
  return height;
}

export function addFieldStructures(terrain) {
  if (!terrain.battlefield) return;
  const design = terrain.battlefield;
  const wall = worldFinish(design.wall, design.finish, 3.1, .87, .08);
  const roof = worldFinish(design.roof, 'corrugated', 4.2, .87, .13);
  const partition = worldFinish(design.interior, 'boards', 3.9, .87, .12);
  const floor = worldFinish(design.interior, 'apron', 4.5, .87, .09);
  const trim = worldFinish(design.roof, 'boards', 3.2);
  const boxGeometry = new THREE.BoxGeometry();
  let carvedStone;
  const { architecture } = terrain;

  for (const [siteIndex, site] of terrain.structureSites.entries()) {
    // The canyon's own rooms are cut from the cliff, not laid in courses.
    const carved = site.plan === 'siq' || site.plan === 'treasury';
    const exterior = carved ? carvedStone ??= worldFinish(0xb07c62, 'stone', 7, .95) : site.paint === undefined ? wall : worldFinish(site.paint, design.finish, 3.1, .87, .08);
    const group = new THREE.Group();
    group.name = site.name;
    group.position.set(site.x, site.y, site.z);
    terrain.group.add(group);

    const style = styleOf(terrain, site), art = style && architecture;
    art?.begin(site, style);
    // What each material stands for where a map has its own construction.
    const clothe = (obstacle, mat) => {
      if (site.plan === 'freighter') art.hull(obstacle, mat === exterior);
      else if (obstacle.slab) {
        if (style.cave) art.block(obstacle, ...(mat === floor ? style.floor : style.roof), { grain: 0 });
        else if (site.plan === 'gallery') art.block(obstacle, ...(mat === floor || mat === roof ? style.floor : style.wall), { grain: 0 });
      } else if (mat === exterior || mat === partition) art.panel(obstacle, mat === exterior ? 'wall' : 'inside');
      else if (mat === trim && site.plan === 'gallery') art.block(obstacle, ...(style.lining ?? style.trim));
      else if (mat === trim && obstacle.baseY > site.y + .01) art.block(obstacle, ...style.trim);
      else if (mat === trim && obstacle.height > .5 && Math.min(obstacle.halfWidth, obstacle.halfDepth) > .4) art.block(obstacle, 'boards', style.joinery);
      else if (mat === trim) art.panel(obstacle, 'wall');
      else art.block(obstacle, ...(style.tower ?? style.trim), { grain: 0 });
    };
    const instances = new Map();
    const transform = new THREE.Object3D();
    // The trim shares the existing material batches and leaves openings clear.
    const detail = (x, y, z, w, h, d, mat = trim) => {
      if (style) { art?.box(...style.trim, x, y, z, w, h, d); return; }
      transform.position.set(x, y, z);
      transform.scale.set(w, h, d);
      transform.updateMatrix();
      if (!instances.has(mat)) instances.set(mat, []);
      instances.get(mat).push(transform.matrix.clone());
    };
    const box = (x, z, w, d, bottom, top, mat = exterior, surface = 'concrete', slab = false, fixed = false) => {
      // Independent wall panels share a draw call but retain separate hit boxes,
      // health and deterministic snapshot IDs. Keep stairs and floor slabs intact.
      const length = Math.max(w, d);
      if (!slab && !fixed && length > 3.3 && Math.min(w, d) < 1) {
        const count = Math.max(2, Math.round(length / 2.45));
        const span = length / count;
        for (let i = 0; i < count; i++) {
          const offset = (i + .5) * span - length / 2;
          if (w > d) box(x + offset, z, span, d, bottom, top, mat, surface);
          else box(x, z + offset, w, span, bottom, top, mat, surface);
        }
        return;
      }
      transform.scale.set(w, top - bottom, d);
      transform.position.set(x, (bottom + top) / 2, z);
      transform.updateMatrix();
      const matrix = transform.matrix.clone();
      if (!style) {
        if (!instances.has(mat)) instances.set(mat, []);
        instances.get(mat).push(matrix);
      }
      const maxHp = slab ? 1550 : mat === partition ? 540 : 950;
      const obstacle = {
        x: site.x + x, z: site.z + z, baseY: site.y + bottom, height: top - bottom,
        radius: Math.hypot(w, d) / 2, halfWidth: w / 2, halfDepth: d / 2,
        kind: 'wall', surface, fixed: fixed === true, alive: true, slab, hp: maxHp, maxHp, matrix,
      };
      if (fixed === 'course') obstacle.course = true;
      terrain.obstacles.push(obstacle);
      obstacle.bounds = new THREE.Box3(
        new THREE.Vector3(obstacle.x - w / 2, obstacle.baseY, obstacle.z - d / 2),
        new THREE.Vector3(obstacle.x + w / 2, site.y + top, obstacle.z + d / 2)
      );
      site.boxes.push(obstacle);
      if (style) delete obstacle.matrix;
      if (art && !obstacle.course) clothe(obstacle, mat);
      return obstacle;
    };

    const wallLine = (axis, across, start, end, openings, finish = partition, top = 3.65, thickness = 0.48) => {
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
        part(edge, low, 0, top, finish);
        part(low, high, 0, sill, trim);
        part(low, high, clear, top, finish);
        edge = high;
      }
      part(edge, end, 0, top, finish);
    };

    const hx = site.w / 2;
    const hz = site.d / 2;
    const outside = (axis, side, door) => {
      const across = (axis === 'x' ? hz : hx) * side;
      const span = axis === 'x' ? hx : hz;
      const openings = door === null
        ? [[-span * 0.53, 2.5, 1.12, 2.45], [span * 0.53, 2.5, 1.12, 2.45]]
        : [[door, 3.8, 0, 2.85], [door <= 0 ? span - 2 : 2 - span, 2.35, 1.12, 2.45]];
      wallLine(axis, across, -span, span, openings, exterior);
      if (art) art.wall(axis, side, openings);
      const facade = (along, y, w, h, depth, mat) => {
        if (style) return;
        const face = across + side * (0.23 + depth / 2);
        if (axis === 'x') detail(along, y, face, w, h, depth, mat);
        else detail(face, y, along, depth, h, w, mat);
      };
      facade(0, 3.55, span * 2 + 0.62, 0.19, 0.14);
      for (const [center, width, sill, top] of openings) {
        for (const edge of [-1, 1]) facade(center + edge * (width / 2 + 0.07),
          (sill + top) / 2, 0.14, top - sill, 0.12);
        facade(center, top + 0.07, width + 0.42, 0.14, 0.19);
        if (sill) facade(center, sill - 0.08, width + 0.4, 0.16, 0.24, floor);
      }
      if (door === null) return;
      const px = axis === 'x' ? door : across;
      const pz = axis === 'x' ? across : door;
      const offset = axis === 'x' ? [0, side] : [side, 0];
      site.doors.push({
        outside: new THREE.Vector3(site.x + px + offset[0] * 2.25, site.y, site.z + pz + offset[1] * 2.25),
        inside: new THREE.Vector3(site.x + px - offset[0] * 2.25, site.y, site.z + pz - offset[1] * 2.25),
      });
      if (art && axis === 'x' && side === -1) {
        const f = art.facade('x', -1);
        if (style.awning) art.canopy(f, door, 5.4, { finish: 'plaster', color: style.awning });
        art.sign(f, door, style.awning ? 3.72 : 3.36, site.name, '', 3.3, style.awning ? .3 : .12);
      } else if (!style && axis === 'x' && side === -1) {
        const sign = fieldSign(site.name, `Sector 0${siteIndex + 1} · Entrance`, design.accent, 2.9);
        sign.position.set(px, 3.25, pz - 0.247);
        sign.rotation.y = Math.PI;
        group.add(sign);

        const duties = {
          warehouse: ['Quartermaster', 'Keep center aisle clear'],
          lodge: ['Field office', 'Report at the next bell'],
          relay: ['Radio watch', 'Log check-in at each shift'],
          post: ['Observation post', 'Relief at first light'],
        };
        const [title, detail] = duties[site.plan];
        const panel = fieldSign(title, detail, design.accent, 2.65);
        const solidBay = door > 0 ? -span * 0.66 : span * 0.66;
        panel.position.set(solidBay, 2.91, pz + 0.247);
        group.add(panel);
      }
    };
    if (site.plan === 'armory' || site.plan === 'shelter') {
      const f = site.facing;
      wallLine('x', -hz * f, -hx, hx, [], exterior);
      for (const [axis, side] of [['x', f], ['z', -1], ['z', 1]]) {
        const front = axis === 'x';
        const span = front ? hx : hz;
        wallLine(axis, side * (front ? hz : hx), -span, span, [[0, 4, 0, 2.9]], exterior);
        const door = new THREE.Vector3(site.x + (front ? 0 : side * hx), site.y, site.z + (front ? side * hz : 0));
        const step = new THREE.Vector3(front ? 0 : side * 2.25, 0, front ? side * 2.25 : 0);
        site.doors.push({ outside: door.clone().add(step), inside: door.sub(step) });
      }
      for (const side of [-1, 1]) {
        if (site.plan === 'armory') box(side * 4.8, -f * 3, 4, 1.25, .12, 1.1, trim, 'wood');
        // The jamb stands proud of the wall's end, or the two faces flicker.
        detail(side * 2.08, 1.48, f * hz, .24, 2.96, .7);
        if (style) {
          const [title, note] = site.plan === 'armory' ? ['Field Armory', '[B / E] Supplies'] : ['Drone Bunker', '[Q] FPV'];
          if (side === f) art?.sign(art.facade('x', f), 0, 3.28, title, note, 3.6, .1);
          continue;
        }
        const sign = fieldSign(site.plan === 'armory' ? 'FIELD ARMORY' : 'DRONE BUNKER', site.plan === 'armory' ? '[B / E] SUPPLIES' : '[Q] FPV', '#ffd052', 3.6);
        sign.position.set(0, side === f ? 3.28 : 2.1, side * (hz + (side === f ? .28 : -.28)));
        sign.rotation.y = f > 0 ? 0 : Math.PI;
        group.add(sign);
      }
      for (let x = -hx + 2; x < hx; x += 3) detail(x, 3.5, 0, .32, .3, site.d + .5);
      site.floor = box(0, 0, site.w + .4, site.d + .4, -.2, .12, floor, 'concrete', true, true);
      site.roof = box(0, 0, site.w + .86, site.d + .86, 3.65, 4.05, roof, 'metal', true);
      art?.shell();
    } else if (site.plan === 'siq') {
      buildSiq(site, box, exterior, exterior, trim, detail);
      for (const side of [-1,1]) {
        const sign = fieldSign('SIQ GALLERIES', 'Ammo stores  /  Rim stairs', design.accent, 3.6);
        sign.position.set(-18.12,4.1,20*side);
        sign.rotation.y = -Math.PI/2;
        group.add(sign);
        const ammo = fieldSign('AMMUNITION', 'Shared supply', design.accent, 2.7);
        ammo.position.set(7.45,2.4,16*side);
        ammo.rotation.y = -Math.PI/2;
        group.add(ammo);
      }
    } else if (site.plan === 'treasury') {
      buildTreasury(site, box, exterior, floor, group, terrain.headless);
    } else if (site.plan === 'freighter') {
      buildFreighter(site, box, exterior, roof, detail);
      art?.rigging();
    } else if (site.plan === 'ice_cave') {
      wallLine('z', -hx, -hz, hz, [[-4, 4, 0, 2.9]], exterior);
      wallLine('z', hx, -hz, hz, [[4, 4, 0, 2.9]], exterior);
      for (const side of [-1, 1]) {
        wallLine('x', side * hz, -hx, hx, [[0, 7, 0, 3.1]], exterior);
        box(side * 2.85, side * 5.8, 6.5, 2.0, .12, 2.1, trim, 'rock');
      }
      site.floor = box(0, 0, site.w, site.d, -.18, .12, floor, 'concrete', true, true);
      site.roof = box(0, 0, site.w + 1, site.d + 1, 3.4, 4.3, exterior, 'rock', true, true);
      for (const side of [-1, 1]) {
        box(side * 5.7, 0, 6.5, site.d, 4.3, 5.25, exterior, 'rock', true, true);
        if (side > 0) art?.iceCave();
        site.doors.push({
          inside: new THREE.Vector3(site.x, site.y, site.z + side * (hz - 2.25)),
          outside: new THREE.Vector3(site.x, site.y, site.z + side * (hz + 2.25)),
        });
      }
    } else if (site.plan === 'gallery') {
      buildGallery(terrain, site, group, box, exterior, trim, floor, roof, art);
      buildSkyline(terrain, site, group, box, trim, art);
    } else {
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

      site.floor = box(0, 0, site.w + 0.4, site.d + 0.4, -0.2, 0.12, floor, 'concrete', true, true);
      site.roof = box(0, 0, site.w + 0.86, site.d + 0.86, 3.65, 4.05, roof, 'metal', true);
      site.roof.thin = hasThinRoof(site, style);
      if (style) {
        if (style.pitch) {
          // The drawn slope and the one underfoot are the same plane. Shots meet
          // the solid courses stacked just inside it.
          const reach = site.w / 2 + .43, rise = Math.min(4.6, reach * style.pitch), courses = 8;
          site.pitch = { rise, hip: !!style.hip };
          const parts = [];
          for (let course = 1; course <= courses; course++) {
            const shrink = 2 * reach * (course - .35) / courses, base = 4.05 + (course - 1) * rise / courses;
            const depth = site.d + .86 - (style.hip ? shrink : 0);
            if (depth <= .2 || site.w + .86 - shrink <= .2) break;
            parts.push(box(0, 0, site.w + .86 - shrink, depth, base, base + rise / courses, roof, 'metal', true, 'course'));
          }
          raiseRoof(site.roof, parts);
        }
        if (art) {
          art.shell();
          if (style.lantern) art.cupola(0, style.lantern);
          if (style.mast) art.mast(style.mast);
          if (style.chimney) art.chimney(...style.chimney);
        }
      } else if (site.paint !== undefined) {
        // Shallow courses make the raised roof visible and solid when landing from a parachute.
        const parts = [];
        for (let course = 1; course <= 7; course++) {
          const width = (site.w + 0.86) * (1 - course / 8);
          const base = 4.05 + (course - 1) * 0.27;
          parts.push(box(0, 0, width, site.d + 0.86, base, base + 0.27, roof, 'metal', true));
          for (const z of [-hz, hz]) detail(0, base + 0.135, z + Math.sign(z) * 0.435,
            width, 0.27, 0.06, exterior);
        }
        raiseRoof(site.roof, parts);
      }
      if (!style) for (const x of [-hx, hx]) {
        for (const z of [-hz, hz]) detail(x, 1.83, z, 0.61, 3.66, 0.61);
      }
      // Give each landmark a recognizable skyline, keeping traversable roofs flat.
      if (style) {
        // Its style has already given it a roof and chimneys.
      } else if (site.plan === 'relay') {
        detail(hx - 0.3, 6.1, hz - 0.3, 0.12, 4.1, 0.12);
        for (let i = 0; i < 4; i++) detail(hx - 0.3, 7.85 - i * 0.4, hz - 0.3, 1.2 + i * 0.4, 0.08, 0.08, floor);
      } else if (site.plan === 'warehouse') {
        for (const x of [-hx, hx]) for (let z = -hz + 1; z < hz; z += 2) {
          detail(x * 1.035, 3.25, z, 0.12, 0.24, 1.74, floor);
        }
      } else if (site.plan === 'lodge') {
        detail(-hx, 4.32, hz, 0.58, 1.36, 0.58, wall);
        detail(-hx, 5.04, hz, 0.76, 0.14, 0.76);
      } else {
        for (const z of [-hz, hz]) detail(0, 4.17, z, site.w, 0.24, 0.3, wall);
      }
    }
    site.bounds = new THREE.Box3();
    for (const obstacle of site.boxes) site.bounds.union(obstacle.bounds);
    const byMatrix = new Map(site.boxes.map(obstacle => [obstacle.matrix, obstacle]));
    for (const [mat, transforms] of instances) {
      const mesh = new THREE.InstancedMesh(boxGeometry, mat, transforms.length);
      transforms.forEach((matrix, index) => {
        mesh.setMatrixAt(index, matrix);
        const obstacle = byMatrix.get(matrix);
        if (obstacle) {
          obstacle.structureInstance = { mesh, index };
          delete obstacle.matrix;
        } else if (matrix.elements[13] < 3.5) {
          // Remove window trim and posts with the panel supporting them.
          const point = new THREE.Vector3().setFromMatrixPosition(matrix).add(group.position);
          let owner, nearest = .55;
          for (const panel of site.boxes) {
            if (panel.slab) continue;
            const distance = panel.bounds.distanceToPoint(point);
            if (distance < nearest) { nearest = distance; owner = panel; }
          }
          if (owner) (owner.trimInstances ??= []).push({ mesh, index });
        }
      });
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
}
