import * as THREE from '#three';
import { batchRigidParts } from './RigidParts.js';
import { fieldSign } from './SurfaceFinish.js';

// Coordinates in the authored map frame. The footpath branches off the main
// routes at both ends and passes through the open ground floor of the landmark.
export const LANDMARKS = {
  rolling_hills: {
    name: 'Lantern Temple', site: [-40, 1, 15],
    path: [[-19,-103,8],[-32,-72,8],[-44,-48,10],[-38,-29,12],[-40,-12,15],
      [-40,14,15],[-48,35,10],[-38,56,9],[-32,80,9],[-21,97,8]],
    spur: [[-61,-15,18],[-40,1,15],[-26,9,12],[-9,8,13]],
    outpost: ['Ferry Office', 13, 57, 7, 'lodge'],
    description: 'Cut through the terraced temple courtyard, take the west bluff or ambush the river road from the ferry office.',
  },
  alpine_peaks: {
    name: 'Summit Tram', site: [73, -15, 22],
    path: [[14,-118,9],[43,-90,12],[61,-63,14],[56,-40,17],[73,-28,22],
      [73,-2,22],[59,28,16],[67,47,18],[49,78,15],[16,107,10]],
    spur: [[38,-22,17],[52,-18,18],[73,-15,22],[88,-4,26]],
    outpost: ['Fjord Rescue', 4, 37, 10, 'post'],
    description: 'Follow the tramway to the upper station or stay below the ridge and fight past the fjord rescue hut.',
  },
  desert_dunes: {
    name: 'Sun Gate', site: [-52, 9, 12],
    path: [[-16,-116,8],[-30,-86,8],[-52,-68,10],[-58,-44,9],[-45,-26,8],[-52,-4,12],
      [-52,22,12],[-63,43,9],[-42,60,8],[-39,87,9],[-20,107,8]],
    spur: [[-79,4,22],[-66,6,16],[-52,9,12],[-35,13,10],[-19,13,12]],
    outpost: ['Pump House', 12, -51, 6, 'relay'],
    description: 'Move unseen through a winding wash, take the ruined arches above the bazaar or hold the river pump house.',
  },
  lagoon_islands: {
    name: 'Beacon Point', site: [-35, -1, 8],
    path: [[-11,-119,6],[-19,-84,6],[-37,-64,5],[-31,-43,4.7],[-35,-14,8],
      [-35,12,8],[-41,33,5],[-28,51,5],[-25,79,6],[-12,113,6]],
    spur: [[-66,-6,11],[-48,-5,6],[-35,-1,8],[-20,4,6],[-3,6,8]],
    outpost: ['Net Loft', -85, 47, 6, 'lodge'],
    description: 'Cross the low causeway below the striped lighthouse, flank through the fishing camp or run the boat channel.',
  },
  pacific_island: {
    name: 'Coastal Battery', site: [32, 0, 12],
    path: [[-10,-86,6],[4,-65,6],[19,-53,5],[31,-32,7],[32,-13,12],
      [32,13,12],[21,31,8],[28,46,6],[3,65,6],[-10,86,6]],
    spur: [[-4,-21,8],[13,-16,9],[32,0,12],[42,9,6]],
    outpost: ['Ammunition Dump', -33, -10, 11, 'warehouse'],
    description: 'Climb the twin-gun coastal battery above the surf or break through the ammunition dump under Suribachi Ridge.',
  },
  maple_hollow: {
    name: 'Cider Mill', site: [34, 6, 9],
    path: [[-14,-112,7],[7,-88,7],[28,-68,9],[18,-46,6],[34,-23,8],[34,-7,9],
      [34,19,9],[43,41,7],[27,60,8],[8,86,9],[-20,115,11]],
    spur: [[-14,7,8],[5,10,8],[18,9,8],[34,6,9],[53,4,8]],
    outpost: ['Orchard Barn', 45, -54, 10, 'warehouse', 0xb44732],
    description: 'Fight along orchard lanes to the red cider mill, cross the village green or take the wooded ridge above town.',
  },
};

// A solid stepped stair on either side of an underpass. Opposing entrances
// give each approach its own way to the upper deck. The same dimensions
// drive the collision floor, the tread meshes and the overhead map.
const steps = 20;
const rise = (4.05 - 0.12) / steps;
export function galleryHeight(x, z, previous) {
  if (Math.abs(z) > 10) return 0;
  // Roof deck: underside is at 3.65, top is 4.05; capture anything above 3.45 so soldiers never fall through!
  if (Math.abs(x) <= 5.5) return previous >= 3.45 ? 4.05 : 0.12;
  const along = z * Math.sign(x);
  if (Math.abs(x) > 8.5 || along < -4) return 0;
  if (along <= 0) return 4.05;
  return 0.12 + Math.min(steps, Math.max(1, Math.ceil((10 - along) * 2))) * rise;
}

export function buildGallery(terrain, site, group, box, wall, trim, floor, roof, crafted) {
  site.floor = box(0, 0, 11, 20, -0.22, 0.12, floor, 'concrete', true, true);
  site.roof = box(0, 0, 11, 20, 3.65, 4.05, roof, 'metal', true);
  const lumber = terrain.mapDef.id === 'maple_hollow' || terrain.mapDef.id === 'rolling_hills';
  const lining = lumber ? trim : wall;
  for (const side of [-1, 1]) {
    const at = (x, z) => new THREE.Vector3(site.x + x, site.y, site.z + z);
    site.doors.push({ outside: at(0, 12.25 * side), inside: at(0, 7.75 * side) });
    for (const x of [-3.85, 3.85]) {
      box(x, side * 10, 3.3, 0.56, 0, 3.65, wall);
      box(x, side * 9.85, 3.3, 0.5, 4.05, 5.22, lining);
    }
    box(0, side * 10, 4.4, 0.56, 2.85, 3.65, trim);
    if (crafted) crafted.sign(crafted.facade('x', side), 0, 3.25, site.name, 'Observation deck  /  Side stairs', 3.3, .12);
    const sign = crafted ? new THREE.Group() : fieldSign(site.name, 'Observation deck   /   Side stairs', terrain.battlefield.accent, 3.2);
    sign.position.set(0, 3.25, side * 10.29);
    if (side < 0) sign.rotation.y = Math.PI;
    group.add(sign);
    // Recessed firing bays, with open side exits behind the stair landings.
    box(side * 5.28, side * 3, 0.44, 14, 0, 3.65, wall);
    box(side * 5.28, -side * 7, 0.44, 6, 2.95, 3.65, trim);
    box(side * 3.52, side * 2, 2.95, 0.6, 0, 1.36, lining);
    box(-side * 3.46, side * 5, 2.7, 0.52, 0, 2.42, wall);
    box(side * 5.24, side * 5.6, 0.52, 7.6, 4.05, 5.13, lining);
    box(side * 5.24, -side * 7.3, 0.52, 4.6, 4.05, 5.13, lining);
    for (let i = 0; i < steps; i++) {
      const top = 0.12 + rise * (i + 1);
      box(side * 7, side * (9.75 - i * 0.5), 3, 0.5, -0.16, top, i % 2 ? wall : floor, 'concrete', true, true);
      if (i % 2 === 0) box(side * 8.46, side * (9.5 - i / 2), 0.28, 1, -0.1, top + 0.86, lining);
    }
    box(side * 7, -side * 2, 3, 4, -0.1, 4.05, floor, 'concrete', true, true);
    box(side * 8.46, -side * 2, 0.28, 4, 0, 5, lining);
    box(side * 7, -side * 4, 3, 0.3, 0, 5, lining);
  }
}

export function buildSkyline(terrain, site, group, box, trim, crafted) {
  const id = terrain.mapDef.id;
  const height = { petra: 10, sands_of_aral: 13, flanders_field: 15, salt_mine: 9.3, glacier_outpost: 12.3, rolling_hills: 12, alpine_peaks: 11, desert_dunes: 10, lagoon_islands: 19, pacific_island: 6.5, maple_hollow: 14 }[id];
  // The solid central core provides hard cover on the deck.
  const core = trim.clone();
  core.color.setHex({
    petra: 0xbf684c, sands_of_aral: 0x98755a, flanders_field: 0x9b9180, salt_mine: 0x956355, glacier_outpost: 0x86aabc, rolling_hills: 0xb23524, alpine_peaks: 0x536879, desert_dunes: 0xc78c55,
    lagoon_islands: 0xfff4df, pacific_island: 0x586049, maple_hollow: 0x9b342c,
  }[id]);
  site.tower = box(0, 0, 3.6, 3.6, 4.05, height, core);
  if (id === 'desert_dunes') {
    for (const z of [-7, 7]) {
      box(0, z, 1.5, 1.5, 4.05, 9, core);
      box(0, z / 2, 1.1, 5.5, 8.55, 9.35, core);
    }
  }
  if (terrain.headless) return;
  crafted?.deck(height);
  const art = new THREE.Group();
  group.add(art);
  const metal = 0x34414b, ivory = 0xffedca, scarlet = crafted ? 0x9c3526 : 0xc43828, gold = crafted ? 0xb98a3a : 0xf5ac31;
  const wood = 0x713c28, glass = 0x284a60;
  const cube = new THREE.BoxGeometry();
  const paints = new Map();
  function part(color, geo, x, y, z, parent = art) {
    if (!paints.has(color)) paints.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.68 }));
    const mesh = new THREE.Mesh(geo, paints.get(color));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const block = (color, x, y, z, w, h, d, parent) => {
    const mesh = part(color, cube, x, y, z, parent);
    mesh.scale.set(w, h, d);
    return mesh;
  };
  const drum = (color, x, y, z, r, h, top = r, segments = 16) =>
    part(color, new THREE.CylinderGeometry(top, r, h, segments), x, y, z);
  function beam(color, a, b, width) {
    const p = new THREE.Vector3(...a), q = new THREE.Vector3(...b);
    const mid = p.clone().lerp(q, 0.5);
    const mesh = block(color, mid.x, mid.y, mid.z, width, p.distanceTo(q), width);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize());
  }
  const band = (color, y, size, thickness) => block(color, 0, y, 0, size, thickness, size);
  const animate = (pivot, rate, axis) => {
    terrain.landmarkMotion = dt => { pivot.rotation[axis] += dt * rate; };
  };
  if (id === 'petra') {
    for (let i = 0; i < 5; i++) band(i % 2 ? 0xd48060 : 0xf0ac7c, 10.3 + i * .6, 5 - i * .8, .6);
  } else if (id === 'sands_of_aral') {
    block(metal, 0, 13.15, 0, 5.2, .3, 5.2);
    for (const x of [-1.8, 1.8]) for (const z of [-1.8, 1.8]) {
      block(ivory, x, 14.4, z, .24, 2.5, .24);
    }
    drum(gold, 0, 14.35, 0, .68, 1.15);
    block(scarlet, 0, 15.75, 0, 4.8, .3, 4.8);
  } else if (id === 'glacier_outpost') {
    const mast = drum(metal, 0, 13.2, 0, .46, 1.8);
    for (const side of [-1, 1]) {
      beam(metal, [side * 1.3, 12.3, 0], [0, 14.05, 0], .19);
    }
    const dish = new THREE.Group();
    dish.position.set(0, 14.4, 0);
    dish.rotation.set(.68, 0, -.28);
    art.add(dish);
    const reflector = part(0xd7e6ec, new THREE.SphereGeometry(3, 20, 12, 0, Math.PI * 2, 2.15), 0, 0, 0, dish);
    reflector.scale.y = .28;
    reflector.rotation.x = Math.PI;
    reflector.material.side = THREE.DoubleSide;
    block(metal, 0, .52, 0, .15, 1.4, .15, dish);
    block(0x4e8199, 0, 1.22, 0, .32, .24, .32, dish);
    mast.castShadow = false;
  } else if (id === 'flanders_field') {
    // The belfry of a medieval cloth hall, one corner shot away.
    const stone = 0x9b9180, dark = 0x7f7566, pale = 0xb3a995;
    for (const y of [6.6, 10.4, 14.8]) band(pale, y, 4.05, .32);
    for (const [x, z, h] of [[-1, -1, 18.6], [1, -1, 17.2], [1, 1, 19.4], [-1, 1, 12.2]]) {
      block(dark, x * 1.85, 4 + (h - 4) / 2, z * 1.85, .85, h - 4, .85);
      if (h > 16) { block(pale, x * 1.85, h, z * 1.85, 1.1, .25, 1.1); part(dark, new THREE.ConeGeometry(.6, 2.4, 4), x * 1.85, h + 1.3, z * 1.85).rotation.y = Math.PI / 4; }
    }
    for (const side of [-1, 1]) {
      // Lancet windows, a stopped clock and the stumps of the parapet.
      for (const x of [-.75, .75]) for (const y of [8.4, 12.4]) {
        block(0x24211d, x, y, side * 1.82, .62, 2.1, .08); block(0x24211d, side * 1.82, y, x, .08, 2.1, .62);
        part(0x24211d, new THREE.CylinderGeometry(.31, .31, .08, 12), x, y + 1.05, side * 1.82).rotation.x = Math.PI / 2;
      }
      const face = part(0xd8cfb6, new THREE.CylinderGeometry(.85, .85, .1, 24), 0, 14.05, side * 1.9); face.rotation.x = Math.PI / 2;
      block(0x24211d, .12, 14.3, side * 1.97, .07, .6, .03); block(0x24211d, -.2, 14, side * 1.97, .42, .07, .03);
      for (let i = 0; i < 8; i++) { const h = .5 + Math.abs(Math.sin(i * 2.1 + side)) * 1.5; if (side < 0 || i > 3) block(i % 2 ? stone : pale, (i - 3.5) * .5, 15 + h / 2, side * 1.6, .5, h, .5); }
      // Pointed arcade over each entrance and charred roof timbers on the deck.
      for (const x of [-3.9, 3.9]) { block(dark, x, 2.2, side * 10.34, 2.3, 3, .1); for (const s of [-1, 1]) beam(pale, [x + s * 1.1, 2.4, side * 10.42], [x, 3.9, side * 10.42], .2); }
      for (let i = 0; i < 3; i++) beam(0x2f2721, [side * 5, 4.05, side * (3.4 + i * 1.9)], [side * (1.2 + i * .5), 7.2 - i * .9, side * (3.2 + i * 1.9)], .22);
      for (let i = 0; i < 9; i++) block(i % 2 ? stone : dark, side * (2.3 + (i * 7 % 5) * .5), 4.2, side * (2.4 + i * .7), .55, .4, .5).rotation.y = i;
    }
  } else if (id === 'rolling_hills') {
    for (const side of [-1, 1]) {
      for (const x of [-4.8, -2.22, 2.22, 4.8]) {
        drum(scarlet, x, 1.9, side * 10.32, 0.25, 3.8);
        for (const y of [0.33, 3.16]) drum(gold, x, y, side * 10.32, 0.32, 0.26);
      }
      block(wood, 0, 3.87, side * 10.36, 11.8, 0.32, 1.3);
      for (const x of [-3.45, 3.45]) {
        drum(scarlet, x, 2.56, side * 10.75, 0.49, 0.8, 0.49, 8);
        for (const y of [2.12, 3]) drum(gold, x, y, side * 10.75, 0.32, 0.12);
        block(gold, x, 1.86, side * 10.75, 0.06, 0.52, 0.06);
      }
    }
    if (crafted) crafted.pagoda(height);
    else for (let i = 0; i < 3; i++) {
      const y = 7.4 + i * 2.56, r = 4.4 - i * 0.65;
      band(gold, y, r * 1.89, 0.12);
      drum(0x245052, 0, y + 0.73, 0, r * Math.SQRT2, 1.4, i === 2 ? 0.18 : 2.35, 4).rotation.y = Math.PI / 4;
      for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
        beam(gold, [dx * r * 0.7, y + 0.2, dz * r * 0.7], [dx * r, y + 0.56, dz * r], 0.16);
        for (const j of [-1, 0, 1]) block(ivory, dx * 1.82, y - 0.95, j * 0.92, 0.08, 1.12, 0.6);
      }
    }
    if (!crafted) drum(gold, 0, 14.61, 0, 0.45, 2, 0.02);
  } else if (id === 'alpine_peaks') {
    const end = terrain.structureSites.find(other => other.name === 'Pine Ridge Post');
    const dx = end.x - site.x, dz = end.z - site.z, top = end.y - site.y + 12;
    block(scarlet, 0, 10, 0, 6, 2.4, 6);
    block(glass, 0, 10, 0, 6.07, 1.2, 6.07);
    block(0xe1f5ff, 0, 11.4, 0, 6.9, 0.55, 6.9);
    block(metal, dx, top - 4, dz, 0.72, 8, 0.72);
    for (const side of [-1, 1]) {
      const z = side * 2.4;
      block(metal, 0, 12.2, 0, 0.4, 2.1, 0.4);
      block(gold, 0, 12.6, 0, 0.55, 0.48, 6);
      block(gold, dx, top, dz, 0.55, 0.48, 6);
      beam(metal, [0, 12.6, z], [dx, top, dz + z], 0.095);
      const t = side > 0 ? 0.34 : 0.73;
      const car = new THREE.Group();
      car.position.set(dx * t, THREE.MathUtils.lerp(12.6, top, t), dz * t + z);
      car.rotation.y = -Math.atan2(dz, dx);
      art.add(car);
      block(metal, 0, -0.83, 0, 0.15, 1.66, 0.16, car);
      block(scarlet, 0, -2.55, 0, 3.7, 2.18, 2.42, car);
      block(glass, 0, -2.31, 0, 3.74, 1.14, 2.46, car);
      for (const x of [-1.74, -0.59, 0.59, 1.74]) block(ivory, x, -2.31, 0, 0.12, 1.22, 2.51, car);
      block(ivory, 0, -1.48, 0, 3.86, 0.18, 2.55, car);
    }
  } else if (id === 'desert_dunes') {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 13; i++) {
        const t = (i + 0.5) * Math.PI / 13;
        block(i % 2 ? 0xe0ac70 : 0xf5ca91, 0, 6.72 + 2.1 * Math.sin(t),
          side * (4 + 2.31 * Math.cos(t)), 1.66, 0.78, 0.59).rotation.x = side * (Math.PI / 2 - t);
      }
      for (let i = 0; i < 13; i++) {
        block(i % 2 ? 0x207780 : ivory, (i - 6) * 0.8, 3.64, side * 11.16, 0.81, 0.09, 2.26).rotation.x = side * 0.16;
        block(i % 2 ? 0x207780 : ivory, (i - 6) * 0.8, 3.34, side * 12.24, 0.81, 0.29, 0.08);
        if (i % 2 === 0) block(0xebbd7f, 0, 9.68, side * (1.95 + i * 0.46), 1.55, 0.68, 0.57);
      }
    }
    band(ivory, 10, 4.03, 0.3);
    part(0x348c8e, new THREE.SphereGeometry(1.86, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 10.13, 0);
    drum(gold, 0, 12.32, 0, 0.2, 1.05, 0.03);
  } else if (id === 'lagoon_islands') {
    for (let i = 0; i < 5; i++) drum(i % 2 ? ivory : scarlet, 0, 5.55 + i * 3, 0, 2.75 - i * 0.04, 3, 2.71 - i * 0.04);
    for (let i = 0; i < 14; i++) {
      const angle = i * Math.PI / 7;
      block(metal, Math.cos(angle) * 3, 19.76, Math.sin(angle) * 3, 0.09, 1.27, 0.09);
    }
    drum(metal, 0, 19.16, 0, 3.32, 0.35);
    part(metal, new THREE.TorusGeometry(3, 0.085, 5, 28), 0, 20.35, 0).rotation.x = Math.PI / 2;
    drum(glass, 0, 20.52, 0, 1.92, 2.48);
    drum(scarlet, 0, 22.49, 0, 2.64, 1.54, 0.24);
    const light = new THREE.Group();
    light.position.y = 20.7;
    group.add(light);
    const lens = block(0xffe684, 0, 0, 1.96, 1.41, 1.46, 0.16, light);
    lens.material.emissive.setHex(0xffeab1);
    animate(light, 1.2, 'y');
    for (const z of [-10.34, 10.34]) for (const x of [-3.6, 3.6]) {
      part(scarlet, new THREE.TorusGeometry(0.76, 0.21, 8, 20), x, 1.8, z);
      for (const dy of [-0.76, 0.76]) block(ivory, x, 1.8 + dy, z, 0.42, 0.44, 0.44);
    }
  } else if (id === 'pacific_island') {
    drum(metal, 0, 4.45, 0, 2.8, 0.8);
    drum(0x717451, 0, 5.97, 0, 2.68, 2.32, 2.26, 10);
    for (const z of [-0.86, 0.86]) {
      for (const [x, r, length] of [[2.9, 0.56, 2.7], [5.44, 0.33, 6.44], [8.33, 0.42, 0.78]]) {
        drum(metal, x, 6.04 + x * 0.18, z, r, length).rotation.z = -1.39;
      }
      drum(0x121921, 8.72, 7.61, z, 0.29, 0.09).rotation.z = -1.39;
    }
    for (const side of [-1, 1]) for (const x of [-3.9, 3.9]) {
      block(metal, x, 1.91, side * 10.31, 2.04, 0.52, 0.12);
      block(0x767960, x, 2.3, side * 10.5, 2.42, 0.22, 0.66);
      for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) {
        block(crafted ? 0x877c58 : 0xab9964, x + (k - 1) * 1.06, 4.36 + j * 0.34, side * 9.85, 1.07, 0.36, 0.76);
      }
    }
  } else {
    if (crafted && id === 'maple_hollow') {
      crafted.cap(height);
      for (const side of [-1, 1]) crafted.barnDoors(crafted.facade('x', side), 0, 4.4);
    } else if (crafted) {
      for (const side of [-1, 1]) for (const x of [-3.86, 3.86]) {
        // Blast shutters, ribbed and hazard-edged.
        block(0x3d474b, x, 1.75, side * 10.32, 2.6, 2.7, .1);
        for (let i = 0; i < 6; i++) block(0x59656a, x, .65 + i * .44, side * 10.39, 2.5, .1, .07);
        block(gold, x, 3.2, side * 10.36, 2.7, .16, .12);
      }
    } else for (const side of [-1, 1]) {
      for (let i = -5; i <= 5; i++) {
        block(ivory, i, 1.85, side * 10.34, 0.082, 3.62, 0.12).visible = Math.abs(i) > 2;
      }
      for (const x of [-3.86, 3.86]) {
        block(0xa33724, x, 1.8, side * 10.32, 3.2, 3.6, 0.1);
        for (const sign of [-1, 1]) beam(ivory, [x - 1.48, 1.8 + 1.55 * sign, side * 10.41],
          [x + 1.48, 1.8 - 1.55 * sign, side * 10.41], 0.14);
      }
      if (id !== 'salt_mine') block(metal, side * 1.3, 14.9, 0, 3.51, 0.24, 5.8).rotation.z = -side * 0.65;
      for (let y = 6; y <= 12; y += 3) block(glass, 0, y, side * 1.82, 1.7, 1.68, 0.06);
    }
    if (id === 'salt_mine') {
      // The hoist: a squat headframe with two winding wheels over the shaft.
      for (const x of [-1.7, 1.7]) {
        beam(metal, [x, 9.3, -1.7], [x * .7, 12.4, -.4], .26);
        beam(metal, [x, 9.3, 1.7], [x * .7, 12.4, .4], .26);
      }
      block(metal, 0, 12.4, 0, 3.4, .3, 1.5);
      const wheels = new THREE.Group();
      wheels.position.set(0, 13.1, 0);
      group.add(wheels);
      for (const x of [-.6, .6]) {
        part(gold, new THREE.TorusGeometry(1.15, .1, 6, 28), x, 0, 0, wheels).rotation.y = Math.PI / 2;
        for (let i = 0; i < 3; i++) block(metal, x, 0, 0, .08, 2.2, .1, wheels).rotation.x = i * Math.PI / 3;
        for (const z of [-1.1, 1.1]) beam(0x1d2226, [x, 13.1, z], [x, 9.2, z * .5], .05);
      }
      block(gold, 0, 9.5, 0, 3.9, .22, 3.9);
      batchRigidParts(art);
      animate(wheels, .7, 'x');
      return;
    }
    const rotor = new THREE.Group();
    rotor.position.set(0, 11.3, -3.44);
    group.add(rotor);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      rotor.add(arm);
      arm.rotation.z = i * Math.PI / 2;
      block(wood, 0, 3.52, 0, 0.26, 7.04, 0.21, arm);
      block(ivory, 0.72, 4.58, 0, 1.24, 4.52, 0.12, arm);
      for (let j = 0; j < 6; j++) block(wood, 0.7, 2.43 + j * 0.84, -0.09, 1.4, 0.09, 0.08, arm);
    }
    drum(wood, 0, 11.3, -2.58, 0.54, 2.4).rotation.x = Math.PI / 2;
    animate(rotor, -0.38, 'z');
  }
  batchRigidParts(art);
}
