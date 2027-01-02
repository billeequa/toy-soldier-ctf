import * as THREE from '#three';
import { batchRigidParts } from './RigidParts.js';

const smooth = THREE.MathUtils.smoothstep;
// Both rim roads rise from the flat staging areas. Heights stay in metres
// while the registry expands the horizontal coordinates.
const rim = side => [[35,-157,6],[52,-145,6],[52,-110,22],[52,-75,38],
  [52,75,38],[52,110,22],[52,145,6],[35,157,6]].map(([x,z,y])=>[side*x,z,y]);

const petraTactics = {
  tankTargetScore(tank, enemy, range) {
    const across = tank.position.y > 34 && enemy.position.y > 34 && enemy.position.x * tank.position.x < 0;
    return across ? range * .35 : range;
  },
  tankDriveVector(tank, terrain) {
    // Opposing lead crews take opposite rims. Second crews cover the other
    // side so they keep a clear cross-canyon firing lane.
    const home = tank.team === 'blue' ? -1 : 1;
    const side = tank.padSlot ? -home : home;
    const { x,z,y } = tank.position;
    const rim = side * 52 * terrain.mapDef.scale;
    if (home*z < 260 && y < 18 && Math.abs(x) < 60) return null;
    // Stagger both firing lines to see past the Treasury and gallery roofs.
    const goalZ = side < 0 ? 104 : 47;
    const approach = Math.max(goalZ, home*z - 26);
    const goalX = rim * THREE.MathUtils.clamp((337-approach)/62,0,1);
    return { x:goalX-x, z:home*approach-z };
  }
};

export const petra = {
  npcPackage: petraTactics,
  id: 'petra', name: 'Petra, Jordan', halfSize: 245, baseZ: 184, airbaseX: -33,
  waterLevel: null, disabledVehicles: ['boat'], clearWeather: true, riverCenterX: () => 340,
  groundStyle: 'sand', propStyle: 'desert', scatterCount: 0, grassHeight: .05,
  light: { position: [142,105,-65], fill: 1.1, rim: .48, cloud: .12 },
  skyTop: '#3879a1', skyHorizon: '#ffe4c4', fogColor: 0xf2cdb0, fogNear: 215, fogFar: 530,
  hemiSky: 0xfff5e7, hemiGround: 0xa08474, sunColor: 0xffe0b9, sunIntensity: 1.85,
  backdrop: { kind: 'plain', low: '#bc7051', high: '#df9d76', rock: '#a45643', snowline: 100 },
  colors: { wet: '#b0644b', low: '#edb989', mid: '#ca7857', high: '#e09869',
    slope: '#aa503c', path: '#f3c392', rock: 0xb65d45, crate: 0x936144,
    leaf: 0x878251, leafAlt: 0xb6a15c, trunk: 0x76442e },
  getHeight(x,z) {
    const a = Math.abs(z);
    const bend = 8*Math.sin(a*.065)*smooth(a,28,60);
    const court = 1-smooth(a,20,46);
    const distance = Math.abs(x-bend);
    const strata = Math.sin(z*.19)+.55*Math.cos(z*.47)+.3*Math.sin(x*.72+z*.82);
    const edge = 11 + court*(x<0 ? 9 : 5) + 2*strata;
    const rise = THREE.MathUtils.clamp((145-a)/70,0,1);
    const cliff = .22*smooth(distance,edge,edge+3)+.78*smooth(distance,edge+3,edge+9);
    // Four paired fighting positions cut into each inner lip, clear of the tank roads.
    let foxhole = 0;
    if (Math.abs(Math.abs(x)-38) < 4.2) {
      const pit = Math.hypot(Math.abs(x)-38, Math.min(Math.abs(a-17), Math.abs(a-30),
        Math.abs(a-44), Math.abs(a-60)));
      foxhole = 1.7*(1-smooth(pit,1,2.7)) - .38*(1-smooth(Math.abs(pit-3),0,1.2));
    }
    const mesa = smooth(Math.abs(x),66,98);
    const folds = Math.sin(.072*x+.034*z)+Math.cos(.12*z)+.6*strata;
    return 6 - foxhole + rise*cliff*(32+.35*strata) + mesa*(27+11*folds)
      + smooth(a,211,242)*(31+7*folds);
  },
  ridgeHoles: [-1,1].flatMap(side => [-60,-44,-30,-17,17,30,44,60].map(z => [side*38,z])),
  landmark: {
    name: 'High Place Lookout', site: [65,0,38],
    path: rim(-1), spur: [[52,0,38],[65,0,38]],
    outpost: ['Excavation Camp',-65,0,38,'post'],
    description: 'Drive the Siq to the Treasury. Take either rim from the forks near base, raid the Siq ammo rooms below the east stairs, or flank the Treasury through its side doors.',
  },
  battlefield: {
    objectives: [['A','South Gate',-6,-76,6],['B','The Treasury',-9,0,6],['C','North Gate',-6,76,6]],
    road: [[0,-152,6],[7,-120,6],[1,-95,6],[-6,-76,6],[0,-45,6],[5,-22,6],
      [5,0,6],[5,22,6],[0,45,6],[-6,76,6],[1,95,6],[7,120,6],[0,152,6]],
    flank: rim(1),
    buildings: [['Al-Khazneh',-9,0,6,'treasury'], ['Siq Galleries',22.4,0,6,'siq']],
    cover: [-1,1].flatMap(s=>[[10,s*16,'rock'],[-6,s*26,'crate'],[6,s*47,'rock'],
      [-13,s*72,'crate'],[12,s*105,'rock'],[40,s*48,'rock'],[-41,s*38,'rock'],
      [58,s*63,'crate'],[-58,s*66,'crate']]),
    wall: 0xcd7958, roof: 0x883f33, interior: 0xad6046, finish: 'masonry', accent: '#ffa776',
  },
};

// Local +X faces the forecourt. Structural stone is shared by server and client.
export function buildTreasury(site, box, stone, floor, group, headless) {
  const rock = (x,z,w,d,lo,hi,slab=false) => box(x,z,w,d,lo,hi,stone,'rock',slab,true);
  const at = (x,z) => new THREE.Vector3(site.x+x,site.y,site.z+z);
  site.floor = box(0,0,22,32,-.3,.12,floor,'rock',true,true);
  site.roof = rock(0,0,22,32,9,34,true);
  rock(-10.5,0,1,32,0,9);
  // Tie the carved facade into the west cliff with stratified buttresses.
  for (let i=0;i<7;i++) {
    const z = (i-3)*5;
    const depth = 28 + 3*Math.cos(i*4);
    rock(-11-depth/2,z,depth,5,0,37+3*Math.sin(i*2));
  }
  rock(10.5,0,1,5,6,9);
  site.doors.push({outside:at(16,0),inside:at(8,0)});
  for (const s of [-1,1]) {
    rock(10.5,s*9.25,1,13.5,0,9);
    rock(-9,s*15.5,2,1,0,9);
    rock(3,s*15.5,16,1,0,9);
    rock(-6.5,s*15.5,3,1,3.3,9);
    site.doors.push({outside:at(-6.5,s*19),inside:at(-6.5,s*13)});
    for (const x of [-3,5]) rock(x,s*6,1.8,1.8,0,9);
    rock(-1,s*10,6,1,0,1.35);
    rock(4,s*3.6,1,3,0,2.3);
    for (const z of [4,10,14]) rock(13,s*z,1.48,1.48,0,13);
  }
  if (headless) return;
  const art = new THREE.Group();
  group.add(art);
  const paint = color => new THREE.MeshStandardMaterial({ color, roughness: .95, userData: { surface: 'rock' } });
  const light = paint(0xc8957a), rose = paint(0xb98468), shade = paint(0x75483a);
  const cube = new THREE.BoxGeometry();
  function part(geo,mat,x,y,z,w,h,d) {
    const mesh = new THREE.Mesh(geo,mat);
    mesh.position.set(x,y,z);
    mesh.scale.set(w,h,d);
    mesh.castShadow = mesh.receiveShadow = true;
    art.add(mesh);
    return mesh;
  }
  const ledge = (...args) => part(cube,...args);
  const shaft = new THREE.CylinderGeometry(.88,1,1,16);
  function column(x,z,y,h,r) {
    part(shaft,rose,x,y+h/2,z,r,h,r);
    for (const [offset,size] of [[.35,2.5],[.85,2.2],[h-1,2.1],[h-.45,2.6]]) {
      ledge(light,x,y+offset,z,size*r,.5,size*r);
    }
  }
  for (const s of [-1,1]) {
    for (const z of [4,10,14]) column(13,z*s,0,13,1.06);
    for (const z of [7,10.5,14]) column(12.7,z*s,19,10,.78);
    for (const z of [7.2,12.2]) ledge(shade,11.05,23.8,z*s,.15,8,3.3);
    ledge(rose,12,29,s*10.5,4,.9,10);
    // Broken upper pediment and continuous lower pediment.
    for (let i=0;i<2;i++) {
      const beam = ledge(light,13,i?31:16.6,s*(i?10.6:8),3,.65,i?10.6:16.7);
      beam.rotation.x = s*.29;
    }
    ledge(light,11.4,3.4,s*2.95,.85,6.8,.85);
  }
  ledge(light,11.6,6.75,0,1.6,.7,7.4);
  for (const y of [13,14,18.8]) ledge(light,12.5,y,0,4.6,.55,32);
  for (let i=-15;i<=15;i++) ledge(rose,14.4,13.5,i,.6,.55,.55);
  // Central circular tholos, conical crown and urn.
  const drum = (y,r,h,mat) => part(new THREE.CylinderGeometry(1,1,1,32),mat,12,y,0,r,h,r);
  drum(24,3.2,10,shade);
  for (let i=-2;i<=2;i++) column(12+4*Math.cos(i*.75),4*Math.sin(i*.75),19,10,.63);
  drum(29.4,4.8,1,light);
  part(new THREE.ConeGeometry(4.7,4,32),rose,12,31.9,0,1,1,1);
  drum(34,.85,1,light);
  part(new THREE.SphereGeometry(1,16,12),rose,12,35,0,1.1,1.45,1.1);
  drum(36.4,.75,.4,light);
  batchRigidParts(art);
}

// Galleries cut into the east wall. The open staircase runs parallel to the
// canyon so its upper landing leads straight onto the eastern rim.
export function buildSiq(site, box, stone, floor, timber, detail) {
  const wall = (x,z,w,d,lo=0,hi=5) => box(x,z,w,d,lo,hi,stone,'rock',false,true);
  const slab = (x,z,w,d,lo,hi) => box(x,z,w,d,lo,hi,floor,'rock',true,true);
  const at = (x,z) => new THREE.Vector3(site.x+x,site.y+.12,site.z+z);
  site.floor = slab(-1,0,34,76,-.4,.12);
  site.roof = slab(-5,0,26,76,5,32);
  slab(13,35,10,6,31,32);
  slab(13,-35,10,6,5,32);
  wall(16,0,4,76,0,31.9);
  wall(8,0,1,64,0,31.9);
  // Short, shallow treads keep walking and descending smooth at 30 Hz.
  for (let i=0;i<128;i++) {
    const top = .12 + (32-.12)*(i+1)/128;
    slab(11.25,-31.75+i*.5,5.5,.5,-.5,top);
  }
  // Carved horizontal courses and recessed bays above the passage doors.
  for (const y of [5,6,18,29,31]) detail(-18.25,y,0,.8,.44,76,floor);
  for (let z=-36;z<=36;z+=8) {
    detail(-18.03,12,z,.12,10,4,timber);
    detail(-18.05,24,z,.16,7,4,timber);
    for (const side of [-1,1]) detail(-18.3,17.5,z+side*2.4,.7,22,.72,stone);
    for (const y of [7,17,20.5,27.5]) detail(-18.38,y,z,.9,.46,5.8,floor);
  }
  site.stashes = [];
  for (const s of [-1,1]) {
    wall(-2,37.5*s,32,1);
    wall(-17.5,9*s,1,18);
    wall(-17.5,30*s,1,16);
    wall(-17.5,20*s,1,4,3.4);
    for (const edge of [17.6,22.4]) detail(-18.3,1.8,edge*s,.65,3.6,.65,floor);
    detail(-18.35,3.5,20*s,.8,.25,5.6,floor);
    site.doors.push({outside:at(-21,20*s),inside:at(-15,20*s)});
    // Two entries per magazine and offset breastworks along the main aisle.
    wall(-3,9*s,1,10);
    wall(-3,25*s,1,14);
    wall(2.5,4*s,12,1);
    wall(-12,11*s,10,1);
    wall(-7,26*s,7,1,0,1.3);
    wall(-10,5*s,2,2);
    wall(4,23*s,4,1,0,1.15);
    site.stashes.push(at(3,16*s));
    for (const z of [8,13,19,28]) {
      detail(7.35,1.1,z*s,.6,2.2,3,timber);
      for (const y of [.25,1.15,2.1]) detail(6.8,y,z*s,1.2,.12,3,timber);
    }
    for (const z of [5,15,25,35]) detail(-5,4.7,z*s,25,.45,.5,timber);
  }
  wall(-8,0,11,1,0,1.45);
}
