import * as THREE from '#three';
import { carrierAssault } from '../entities/CarrierAssault.js';
import { howitzer } from './ArtillerySite.js';
import { surfaceQuality, worldFinish } from './SurfaceFinish.js';
import { chainLink } from './ChainLink.js';

const ISLAND_X = -360;

function islandHeight(x, z) {
  if (x > ISLAND_X + 56) return -12;
  const u = x-ISLAND_X, r = Math.hypot(u, z*.85);
  const shore = 38 + 3*Math.sin(z*.19) + 2*Math.sin(u*.34+z*.14);
  return THREE.MathUtils.clamp((shore-r)*.29, -12, 5);
}
const onBow = (x,z) => z < -140 && z >= -161 && Math.abs(x) <= (161+z)*4/3;
const inWell = (x,z) => x < -16 && Math.abs(Math.abs(z)-102) < 12;

const onShip = (x, z) => Math.abs(x) <= 28 && Math.abs(z) <= 140;
export const helicopterCarrier = {
  id: 'helicopter_carrier', name: 'Helicopter Carrier', carrier: true, npcPackage: carrierAssault,
  description: 'Iron Tide | Storm the hangar flags via the flight deck, side galleries or lower compartments. Take a gunboat from the port well deck to the neutral island howitzer.',
  halfSize: 436, baseZ: 108, airbaseX: -14, scale: 1,
  fleet: { heli: 2, jeep: 2, tank: 0, sam: 0, boat: 1 },
  skyTop: '#3279af', skyHorizon: '#ccedf4', fogColor: 0xbadce9, fogNear: 225, fogFar: 580,
  sunColor: 0xffefd5, sunIntensity: 1.87, hemiSky: 0xe3f5ff, hemiGround: 0xa3b2c3,
  light: { position: [-95, 118, 55], fill: 1.2, rim: .55, cloud: .45 },
  waterLevel: 0, waterColor: 0x125477, waterShallow: 0x50aac0,
  colors: { mid: '#a2b3bd', rock: 0x84919a, crate: 0xa67348 },
  riverCenterX: () => 70,
  seabed: islandHeight,
  getHeight: (x, z) => onBow(x,z) ? 17.8 : onShip(x, z) && !inWell(x,z) ? 4 : islandHeight(x,z),
  onDeck: (x, z) => onShip(x, z) || onBow(x, z),
  vehicleHeight: (x, z) => onShip(x, z) || onBow(x,z) ? 18 : islandHeight(x,z),
};

function nearby(t, x, z) {
  return t._obstacleGrid.get(t._gridKey(Math.floor(x / t._cellSize), Math.floor(z / t._cellSize))) ?? [];
}

// An unqualified sample (spawn, rally point) starts on the hangar deck.
// With a previous foot height, only step onto reachable treads or floors.
export function carrierFloor(t, x, z, feet) {
  let floor = t.getHeight(x, z);
  const limit = (feet === -Infinity ? 9 : feet) + .36;
  for (const o of nearby(t, x, z)) {
    if (!o.slab || o.baseY + o.height > limit) continue;
    if (Math.abs(x - o.x) <= o.halfWidth && Math.abs(z - o.z) <= o.halfDepth)
      floor = Math.max(floor, o.baseY + o.height);
  }
  return floor;
}

export function carrierCeiling(t, x, z, feet, radius, height) {
  let top = Infinity;
  for (const o of nearby(t, x, z)) {
    if (!o.alive || o.baseY < feet + height - .01 || o.baseY >= top) continue;
    if (Math.abs(x - o.x) < o.halfWidth + radius && Math.abs(z - o.z) < o.halfDepth + radius) top = o.baseY;
  }
  return top;
}

const steel = 0x8196a4, dark = 0x283e50, white = 0xeaf1e9, gold = 0xffb420;
const deck = 0x465761, wall = 0xb1c3ca, red = 0xcf4937, blue = 0x247cca;
const sides = [-1, 1];

export function buildCarrier(t, conquest) {
  t.trenches = []; t.ridgeHoles = []; t.foxholes = []; t.fightingPositions = [];
  t.structureSites = []; t._standaloneWalls = []; t.stairs = [];
  t.blueBase.y = t.redBase.y = 9;
  t.conquestPoints = ['Forward stores', 'Hangar', 'Aft stores'].map((name, i) =>
    ({ id: 'ABC'[i], name, x: 0, y: 9, z: (i - 1) * 66 }));
  t.groundRoute = [t.blueBase, t.redBase];
  t.conquestRoute = conquest ? t.groundRoute : null;
  t.travelRoutes = [[0, 9], [-26, 9], [26, 9], [4, 4], [-4, 18]].map(([x, y]) =>
    [[-108, -84, -48, 0, 48, 84, 108].map(z => [x, z, y]), 1]);
  // Lower and upper squad paths meet at the stairs instead of crossing walls.
  t.travelRoutes[3][0] = [-70,-40,0,40,70].map(z => [4,z,4]);
  t.travelRoutes[4][0] = [-90,-52,0,52,90].map(z => [-4,z,18]);
  for (const field of t.airfieldList) {
    field.y = 18;
    field.z = -field.facing * 126;
    field.spawn.set(-14, 18.35, field.z);
    field.spawn2.set(14, 18.35, field.z);
    field.isServiceArea = p => Math.abs(p.z - field.z) < 12 && Math.abs(p.x) < 25 && p.y >= 17;
    field.shackPos.set(0, 18, field.z);
    field.droneBayPos.set(0, 18, field.z + field.facing * 6);
  }

  // Spatial groups keep ray casts local even with hundreds of individual steps.
  const groups = new Map(), batches = new Map();
  const dummy = new THREE.Object3D();
  function paint(color, x, y, z, w, h, d, angle = 0, lit = false) {
    if (t.headless) return;
    const key = Math.floor(z / 44) + '/' + lit;
    if (!batches.has(key)) batches.set(key, { lit, parts: [] });
    dummy.position.set(x, y + h / 2, z);
    dummy.scale.set(w, h, d);
    dummy.rotation.y = angle;
    dummy.updateMatrix();
    batches.get(key).parts.push([dummy.matrix.clone(), color]);
  }
  function box(color, x, y, z, w, h, d, slab = false) {
    if (color !== null) paint(color, x, y, z, w, h, d);
    const bounds = new THREE.Box3(new THREE.Vector3(x-w/2, y, z-d/2), new THREE.Vector3(x+w/2, y+h, z+d/2));
    const o = { kind: 'wall', surface: 'metal', fixed: true, alive: true, halfWidth: w/2,
      halfDepth: d/2, x, baseY: y, z, height: h, bounds, slab };
    t.obstacles.push(o);
    const key = [Math.floor(x / 10), Math.floor(y / 5), Math.floor(z / 12)].join('/');
    if (!groups.has(key)) groups.set(key, { bounds: new THREE.Box3(), boxes: [] });
    const group = groups.get(key);
    group.bounds.union(bounds);
    group.boxes.push(o);
    return o;
  }
  // Waist-high chain-link: solid to bodies and thrown grenades, open to shots
  // and sight. `seeThrough` is read by the terrain's trace functions.
  const meshPanels = [];
  function railing(x, y, z, w, h, d) {
    box(null, x, y, z, w, h, d).seeThrough = true;
    if (t.headless) return;
    const alongX = w > d, length = Math.max(w, d);
    meshPanels.push({ x, y, z, length, height: h, alongX });
    const top = [Math.max(w, .1), .07, Math.max(d, .1)];
    paint(gold, x, y+h, z, ...top);
    const posts = Math.max(1, Math.round(length / 2.8));
    for (let i=0; i<=posts; i++) {
      const at = (i/posts-.5) * (length-.07);
      paint(dark, alongX ? x+at : x, y, alongX ? z : z+at, .07, h, .07);
    }
  }
  function sign(text, x, y, z, face, color = '#152f44', width = 4) {
    if (t.headless) return;
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 96;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color; ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = '#ffbf37'; ctx.fillRect(0, 0, 12, 96);
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.font = 'bold 64px Arial';
    ctx.fillText(text, 260, 71, 474);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map });
    mat.userData.ownedMap = true;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width * .1875), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = face;
    t.group.add(mesh);
  }

  // Split each deck around its stairwells. The guard walls stop lateral
  // entry halfway up a flight and keep technicals out of the openings.
  function floor(y, color, lane, holes) {
    box(color, 0, y-.4, 0, lane*2-4, .4, 280, true);
    for (const s of sides) {
      box(color, s*(30+lane)/2, y-.4, 0, 26-lane, .4, 280, true);
      for (const end of sides) {
        let last = 0;
        for (const [a,b] of [...holes, [140,140]]) {
          box(color, s*lane, y-.4, end*(last+a)/2, 4, .4, a-last, true);
          last = b;
        }
      }
    }
  }
  function stairs(x, a, b, low, high) {
    t.stairs.push({ x, a, b, low, high });
    const n = (high-low)*4, run = (b-a)/n;
    for (let i = 0; i < n; i++) {
      const z = a + (i+.5)*run, y = low + (i+1)/4;
      box(steel, x, y-.32, z, 4, .32, Math.abs(run)+.002, true);
      paint(gold, x, y+.003, z-run*.39, 3.9, .015, .07);
    }
    for (const s of sides) {
      box(dark, x+s*2, low, (a+b)/2, .16, high-low, Math.abs(b-a));
      railing(x+s*2, high, (a+b)/2, .16, 1, Math.abs(b-a));
    }
  }
  floor(9, 0x657681, 12, [[12,24],[70,82]]);
  floor(18, deck, 20, [[20,40],[94,114]]);
  // Cut the port hull back to the inner quay at both flooded wells.
  for (const [x,z,w,d] of [[6,0,44,280],[-22,0,12,180],[-22,-127,12,26],[-22,127,12,26]]) {
    box(0x516573, x, -.5, z, w, 4.5, d, true);
    paint(red, x, -3, z, w+.1, 4, d+.1);
  }
  for (const s of sides) {
    for (const e of sides) {
      for (const a of [12,70]) stairs(s*12, e*a, e*(a+12), 4, 9);
      for (const a of [20,94]) stairs(s*20, e*a, e*(a+20), 9, 18);
      stairs(s*16, e*54, e*44, 9, 13);
    }
    box(steel, s*16, 12.65, 0, 4, .35, 88, true);
    for (const x of [14,18]) {
      railing(s*x, 13, 0, .12, .88, 88);
    }
    if (s>0) box(steel, 27.8, 4, 0, .4, 5, 280);
    else for (const [z,d] of [[0,180],[-127,26],[127,26]]) box(steel, -27.8, 4, z, .4, 5, d);
    box(steel, 0, 4, s*139.8, 56, 14, .4);
    for (const y of [9,18]) {
      railing(s*27.85, y, 0, .23, .92, 280);
    }
    railing(0, 18, s*139.8, 56, .94, .32);
    for (let z=-132; z<=132; z+=12) {
      paint(steel, s*27.9, 9, z, .4, 9, .4);
      if (s>0 || !inWell(-28,z)) paint(0x203b50, s*28.02, 6, z, .12, .7, 2.5);
      paint(white, s*25.7, 17.52, z, .28, .08, 4, 0, true);
    }
    for (let z=-120; z<=120; z+=24) {
      box(steel, s*24, 9, z, .4, 8.6, 19);
      paint(dark, s*24, 9, z, .44, 1.1, 19);
      paint(gold, s*24, 10.1, z, .45, .16, 19);
    }
    for (const e of sides) box(steel, s*24, 9, e*137, .4, 8.6, 6);
  }

  function cargo(x, y, z, color, length = 6) {
    box(color, x, y, z, 3, 2.7, length);
    for (const s of sides) {
      for (let i = .2; i < length; i+=.48)
        paint(color, x+s*1.51, y+.1, z-length/2+i, .1, 2.5, .16);
      for (const dx of [-1.25,-.25,.25,1.25])
        paint(steel, x+dx, y+.08, z+s*(length/2+.02), .06, 2.54, .06);
      paint(white, x+.65, y+1.9, z+s*(length/2+.025), .7, .36, .04);
    }
  }
  function parked(x, y, z, e) {
    // Folded-rotor transport, cockpit glazing, nacelles, landing gear and tail.
    const body = 0x63786d;
    box(body, x, y, z, 3.6, 3.45, 7.5);
    box(dark, x, y+.65, z-e*4.3, 3, 2.15, 1.3);
    paint(0x34516a, x, y+1.65, z-e*4.95, 2.84, 1, .1);
    paint(body, x, y+1.55, z-e*5, .1, 1.25, .12);
    box(body, x, y+2, z+e*6.5, 1.1, .95, 6);
    paint(body, x, y+2, z+e*9, .42, 3.15, 1.1);
    paint(gold, x, y+4.9, z+e*9, .46, .3, 1.12);
    paint(body, x, y+3, z+e*8, 4, .16, 1);
    for (const s of sides) {
      paint(body, x+s*1.1, y+3.4, z, 1, .72, 4);
      paint(dark, x+s*1.1, y+3.5, z-e*2, .8, .54, .1);
      for (const dz of [-3,-1.65,0,1.65,3])
        paint(0x173347, x+s*1.8, y+2, z+dz, .09, .85, 1);
      for (const dz of [-2.7,2.7]) paint(dark, x+s*1.85, y, z+dz, .55, .84, .9);
      paint(dark, x+s*.42, y+4.6, z+e*3, .45, .11, 9, s*e*.09);
    }
    paint(steel, x, y+3.4, z, .4, 1.3, .4);
  }

  for (const e of sides) {
    const team = e < 0 ? 'Blue' : 'Red', color = e < 0 ? blue : red;
    const bg = e < 0 ? '#10579d' : '#ac3026';
    const face = e < 0 ? 0 : Math.PI;
    t.structureSites.push({ name: team+' Armory', plan: 'armory', x: 0, y: 9, z: e*122,
      stashes: [{ x: 5, z: e*126 }], w: 16, d: 12, facing: -e, doors: [], boxes: [] });
    // Flag strongroom and adjoining spawn armory with three-way exits.
    for (const z of [100,116,128]) {
      for (const s of sides) box(wall, s*5, 9, e*z, 6, 8.6, .4);
      box(color, 0, 12.4, e*z, 16, 5.2, .42);
      sign(z===100 ? team.toUpperCase()+' FLAG' : 'ARMORY', 0, 13.2, e*(z-.23), face, bg, 6);
      sign(z===116 ? 'FLAG  /  HANGAR' : '02   HANGAR', 0, 13.2, e*(z+.23), face+Math.PI, bg, 6);
    }
    for (const s of sides) {
      for (const [z,d] of [[103,6],[114,8],[126,4]]) box(steel, s*8, 9, e*z, .4, 8.6, d);
      box(color, s*5.7, 9, e*111, 3, 1.25, 1.6);
      for (let i=0; i<5; i++) {
        paint(dark, s*7.42, 9, e*(124+i*.75), .75, 2.4, .72);
        paint(white, s*7.02, 10.83, e*(124+i*.75), .05, .12, .35);
      }
      for (const z of [20,94]) {
        railing(s*20, 18, e*z, 4, 1, .2);
        paint(dark, s*20, 13.2, e*z, 4, 4.4, .28);
        sign('01   FLIGHT', s*20, 13.8, e*(z-.16), face);
        sign('02   HANGAR', s*20, 18.5, e*(z+.12), face+Math.PI);
      }
      for (const z of [12,70]) {
        railing(s*12, 9, e*z, 4, 1, .2);
        sign('03   BELOW', s*12, 9.5, e*(z+.12), face+Math.PI);
        if (s<0 && z===70) {
          paint(dark, -12, 12.3, e*70, 5, 5.3, .3);
          sign('PBR   /   DOWN', -12, 12.9, e*70.17, face+Math.PI, '#13584f', 5);
        }
      }
      // Workshops flank the central hangar. Offset openings break long sightlines.
      for (const z of [58,88]) {
        box(wall, s*12, 9, e*z, 11, 8.6, .4);
        box(wall, s*22, 9, e*z, 4, 8.6, .4);
        sign(s<0?'MAINTENANCE':'STORES', s*12, 12, e*(z-.23), face, bg);
      }
      box(steel, s*6.5, 9, e*74, .35, 8.6, 18);
      cargo(s*20, 9, e*69, 0x49778a);
      cargo(s*3.6, 9, e*81, color, 4);
      box(dark, s*8, 9, e*34, 5, 1.35, 2);
      cargo(s*10, 9, e*6, s===e?0xa54f33:0x416878);
      box(steel, s*16, 9, e*6, 1, 3.65, 1);
    }
    // Sloped boarding quay on each side of the boat, down to the waterline.
    for (let i=0; i<20; i++) {
      const y=4-(i+1)*.24;
      for (const z of [95,111]) {
        const x=-16.3-i*.6;
        box(steel, x, y-.35, e*z, .602, .35, z===95?10:6, true);
        paint(gold, x, y+.01, e*(z===95?99.8:108.2), .6, .02, .32);
      }
    }
    for (const z of [90,114]) {
      paint(gold, -27.75, 1, e*z, .65, 7.5, .5);
      paint(0xff5826, -27.75, 7, e*z, .72, .55, .58, 0, true);
    }
    paint(dark, -16, 6.6, e*102, .4, 2, 24);
    sign('04   WELL DECK', -15.76, 7.4, e*102, Math.PI/2, '#164250', 7);
    sign('PBR   /   ISLAND', -16.24, 7.4, e*102, -Math.PI/2, '#164250', 7);
    // Stagger tool carts across the centre line to break flag-to-flag sight.
    box(dark, e*1.25, 9, e*29, 4.5, 2.2, 1.7);
    for (let i=0; i<5; i++) paint(color, e*1.25, 9.25+i*.36, e*29, 4.25, .3, 1.78);
    paint(gold, e*1.25, 11.2, e*29, 4.6, .1, 1.85);
    parked(e*5, 9, e*18, e);
    parked(-e*14, 18, e*64, e);
    cargo(e*10, 18, e*48, 0x9c513c);
    cargo(-e*8, 18, e*31, 0x3e7684);
    cargo(e*13, 18, e*86, color);
    box(steel, e*4, 18, e*18, 2, 1.3, 6);
    box(steel, e*3, 9, e*46, 4, 1.4, 3);
    paint(color, 0, 18.01, e*100, 16, .025, .45);
    for (const s of sides) {
      // Landing circles and vector H markings.
      const x = s*14, z = e*126;
      for (let i=0; i<64; i++) {
        const a=i*Math.PI/32;
        paint(white, x+8*Math.sin(a), 18.01, z+8*Math.cos(a), .81, .02, .26, a);
      }
      for (const dx of [-2,2]) paint(white, x+dx, 18.01, z, .7, .02, 6);
      paint(white, x, 18.01, z, 4, .02, .7);
      for (const y of [9,18]) paint(gold, s*2.5, y+.01, e*50, .12, .02, 99);
    }
    paint(dark, 0, 18, e*128, 3, 1, 1);
    sign('UAV', 0, 18.6, e*127.48, face, '#132d44', 2);

    // Lower deck: paired passageways, cross passages, and furnished compartments.
    for (const s of sides) {
      for (let i=0; i<8; i++) {
        const z = 8+i*16, type = (i+(s>0?1:0))%4;
        if (s<0 && (i===5 || i===6 || i===7)) continue;
        const label = ['BERTHING','SICK BAY','MESS','ENGINE'][type];
        const stripe = [blue,red,0x228e86,gold][type];
        box(wall, s*16, 4, e*z, .28, 4.6, 11);
        paint(stripe, s*16, 5, e*z, .32, .3, 11);
        sign(label, s*15.8, 6.25, e*z, -s*Math.PI/2);
        box(wall, s*19, 4, e*(z-8), 6, 4.6, .28);
        box(wall, s*26, 4, e*(z-8), 4, 4.6, .28);
        for (const dz of [-3,3]) {
          const p = e*(z+dz);
          if (type<2) {
            box(dark, s*25.6, 4, p, 3.6, .65, 1.65);
            for (const h of type===0?[.65,2]:[.65]) {
              paint(type===0?steel:white, s*25.6, 4+h, p, 3.6, .24, 1.65);
              paint(white, s*26.9, 4.24+h, p, .7, .15, 1.4);
            }
          } else if (type===2) {
            box(steel, s*21, 4, p, 5, 1, 1.4);
            for (const j of sides) box(dark, s*21, 4, p+j*1.3, 4.6, .52, .5);
          } else {
            box(dark, s*22, 4, p, 4, 3, 3);
            for (let j=0;j<6;j++) paint(steel, s*22, 4.3+j*.38, p, 4.1, .2, 3.1);
            paint(gold, s*22, 7, p, 1, 1.6, 1);
          }
        }
        paint(white, s*20, 8.49, e*z, .5, .1, 6, 0, true);
      }
      for (const z of [8,28,48,68,88,108,128]) {
        box(steel, s*6, 4, e*z, 7, 4.6, .35);
        paint(color, s*6, 5, e*z, 7, .25, .39);
      }
    }
    for (const z of [18,38,58,78,98,118]) box(dark, 0, 4, e*z, 5, 4.6, 3);
  }
  for (const e of sides) {
    paint(dark, 0, 12.4, e*92, 13, 1.2, .35);
    for (const s of sides) paint(steel, s*5.8, 13.6, e*92, .16, 4, .16);
    const face = e===1 ? 0 : Math.PI;
    sign(e===1?'<   PBR   /   DOWN':'PBR   /   DOWN   >', -3.25, 13, e*92.2, face, '#125554', 5.6);
    sign('FLIGHT DECK', 3.25, 13, e*92.2, face, '#8e4d13', 5.6);
  }
  for (let z=-132; z<=132; z+=6) {
    paint(white, 0, 18.01, z, .28, .02, 3.4);
    for (const s of sides) {
      paint(white, s*26, 18.01, z, .18, .02, 6);
      paint(0x75edff, s*27.8, 19, z, .25, .1, .35, 0, true);
      paint(white, s*5, 17.36, z, .38, .18, 3, 0, true);
      paint(white, s*6, 8.44, z, .24, .15, 3, 0, true);
      paint(red, s*7, 8.28, z, .22, .26, 6);
      paint(steel, s*9, 17, z, .38, .6, 6);
    }
    paint(dark, 0, 17.1, z, 48, .5, .35);
  }


  // Island: enclosed chart room, open bridge windows, rooftop radar platform.
  stairs(12, -8, 2, 18, 23);
  stairs(20, 8, -2, 23, 28);
  for (const [y,x] of [[23,12],[28,20]]) {
    box(steel, (8+x-2)/2, y-.4, 0, x-10, .4, 28, true);
    box(steel, (24+x+2)/2, y-.4, 0, 22-x, .4, 28, true);
    box(steel, x, y-.4, y===23?-11:11, 4, .4, 6, true);
    box(steel, x, y-.4, y===23?8:-8, 4, .4, 12, true);
  }
  for (const s of sides) {
    box(steel, 16+s*8, 18, 0, .4, 6.1, 28);
    box(steel, 16+s*8, 25.6, 0, .4, 2, 28);
    railing(16+s*8, 28, 0, .25, .9, 28);
    for (let z=-14; z<=14; z+=3.5) paint(dark, 16+s*8, 24, z, .38, 2, .22);
    for (const side of sides) box(steel, 16+side*5, 18, s*14, 6, 5, .4);
    box(steel, 16, 23, s*14, 16, 1.1, .4);
    box(steel, 16, 25.6, s*14, 16, 2, .4);
    railing(16, 28, s*14, 16, .9, .25);
    sign('LHD  07', 16, 22, s*14.25, s===1?0:Math.PI, '#334960', 7);
    box(dark, 10, 23, s*10, 2, 1.2, 4);
    paint(0x54fbeb, 10, 24.2, s*10, 1.7, .04, 3.6, 0, true);
  }
  box(steel, 12, 28, 0, 4, 4, 8);
  paint(dark, 13, 32, 0, 1, 11, 1);
  for (const h of [33,36,39]) paint(steel, 13, h, 0, 9, .32, .52);
  paint(red, 13, 43, 0, .42, .6, .42, 0, true);
  for (const z of [-9,9]) {
    box(steel, 13, 28, z, 2, 3, 2);
    if (!t.headless) {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(2, 20, 12), new THREE.MeshStandardMaterial({color:white}));
      dome.position.set(13, 32, z);
      t.group.add(dome);
    }
  }
  if (!t.headless) detailShip(t, paint, sign);
  buildIsland(t, box, paint, sign);
  t.traceGroups = [...groups.values()];
  if (!t.headless) {
    t.group.add(chainLink(meshPanels));
    // Lay the sea down first, so it never paints over the wire in front of it.
    t._waterMesh.renderOrder = -1;
  }
  for (const { lit, parts } of batches.values()) {
    const material = lit ? new THREE.MeshBasicMaterial() : navalFinish();
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, parts.length);
    parts.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new THREE.Color(color));
    });
    mesh.castShadow = mesh.receiveShadow = !lit;
    t.group.add(mesh);
  }
}

function buildIsland(t, box, paint, sign) {
  t.artillerySites = { neutral: {
    x: ISLAND_X, z: 0, y: 5, yaw: Math.PI/2,
    computer: { x: ISLAND_X-2, z: 4 }, buildGun: howitzer,
  } };
  // The howitzer model is animated by ArtilleryBatteries during the match.
  box(0x455035, ISLAND_X, 5, 0, 2.6, 1.2, 3.1);
  box(dark, ISLAND_X-2, 5, 4, 1, 1, 2);
  paint(0x142633, ISLAND_X-2.35, 6, 4, .12, .8, 1.25);
  paint(0x63fbc3, ISLAND_X-2.27, 6.08, 4, .06, .64, 1.1, 0, true);
  sign('FIRE CONTROL', ISLAND_X-1.48, 5.65, 4, Math.PI/2, '#203625', 1.85);
  for (const s of sides) {
    box(0x958361, ISLAND_X, 5, s*7, 10, 1.2, .9);
    for (let i=0; i<8; i++) for (let j=0; j<4; j++)
      paint(0xb19c72, ISLAND_X-4.5+i*1.24+(j%2)*.33, 5+j*.31, s*7, 1.2, .29, 1.06);
    box(0x506244, ISLAND_X-7, 5, s*4, 2, 1.5, 3);
  }
  paint(dark, ISLAND_X-8, 5, 0, .32, 14, .32);
  paint(gold, ISLAND_X-8, 17, 1.7, .08, 2, 3.5);
  paint(white, ISLAND_X-8, 19, 0, .4, .45, .4, 0, true);
  if (t.headless) return;
  const geo = new THREE.PlaneGeometry(112, 128, 112, 128);
  geo.rotateX(-Math.PI/2);
  const pos = geo.attributes.position, colors = [];
  for (let i=0; i<pos.count; i++) {
    const x=pos.getX(i)+ISLAND_X, z=pos.getZ(i), h=islandHeight(x,z);
    pos.setY(i,h);
    const c = new THREE.Color(0xe9c98c).lerp(new THREE.Color(0x769444), THREE.MathUtils.smoothstep(h,2,5));
    c.multiplyScalar(.89+.11*Math.sin(x*1.7+Math.cos(z)*4));
    colors.push(c.r,c.g,c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  const sand = worldFinish(0xffffff,'concrete',4);
  sand.vertexColors = true;
  const beach = new THREE.Mesh(geo,sand);
  beach.position.x = ISLAND_X;
  beach.receiveShadow = true;
  t.group.add(beach);

  const palms = new THREE.InstancedMesh(new THREE.SphereGeometry(1,8,5), new THREE.MeshStandardMaterial(), 16*10);
  const part = new THREE.Object3D();
  let index=0;
  function place(x,y,z,w,h,d,angle,tilt,color) {
    part.position.set(x,y,z);
    part.scale.set(w,h,d);
    part.rotation.set(0,angle,tilt,'YXZ');
    part.updateMatrix();
    palms.setMatrixAt(index,part.matrix);
    palms.setColorAt(index++,new THREE.Color(color));
  }
  for (let i=0;i<16;i++) {
    const a=.45+i*.36, r=22+Math.sin(3*i)*6;
    const x=ISLAND_X+r*Math.cos(a), z=r*Math.sin(a), y=islandHeight(x,z), h=6+2*Math.sin(i*5);
    place(x,y+h*.48,z,.36,h*.6,.36,0,0,0x8e6340);
    for (let j=0;j<9;j++) {
      const b=j*2.4+i;
      place(x+1.65*Math.cos(b),y+h+.45*Math.cos(j),z-1.65*Math.sin(b),2.45,.18,.71,b,.44*Math.cos(j),j%2?0x53843a:0x86ad43);
    }
  }
  palms.castShadow=true;
  t.group.add(palms);
}

// Add panel seams and the pools of light under the two rows of overhead lamps.
// World-space shading keeps these details continuous across instanced deck cuts.
function navalFinish() {
  const mat = worldFinish(0xffffff, 'naval', 3, .6);
  const finish = mat.onBeforeCompile;
  mat.onBeforeCompile = shader => {
    finish(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      vec2 seam = abs(fract(finishUv) - 0.5);
      float gap = max(seam.x, seam.y);
      diffuseColor.rgb *= 1.0 - .21*smoothstep(.49, .5, gap);
      if (vFinishPosition.y < 17.59 && vFinishPosition.y > 3.99 && abs(vFinishPosition.x)<27.7) {
        float lamp = .5+.5*cos(vFinishPosition.z*1.0472);
        float lane = .5-.5*cos(vFinishPosition.x*.54);
        diffuseColor.rgb *= .64 + .25*lamp + .28*lane;
        diffuseColor.rgb += vec3(.04,.065,.08)*lamp*lane;
      }
    `);
  };
  mat.customProgramCacheKey = () => `naval ${surfaceQuality.level}`;
  return mat;
}

function detailShip(t, paint, sign) {
  // Raked stem, flared shoulders and a dark boot stripe at the waterline.
  for (const s of sides) {
    paint(gold, s*14, 17.82, -150.5, 35, .06, .27, -s*Math.atan(.75));
    paint(steel, s*7, 17.81, -145, 3, .35, 3);
    paint(dark, s*7, 18.16, -145, 1.5, .6, 1.5);
  }
  const positions = [];
  for (const s of sides) {
    const a=[0,.8,-149], b=[s*28,.8,-140], c=[s*28,17.8,-140], d=[0,17.8,-161];
    positions.push(...a,...b,...c,...a,...c,...d,...c,...d,0,17.8,-140);
    const plating = s>0 ? [[0,280]] : [[0,180],[-127,26],[127,26]];
    for (const [z,d] of plating) paint(dark, s*28.02, 1, z, .18, 1.2, d);
    paint(steel, s*28.05, 16.85, 0, .42, .75, 280);
    paint(dark, s*28.05, 8.4, 0, .54, .55, 280);
    sign('LHD   07', s*28.25, 5.8, -122, s*Math.PI/2, '#445968', 13);
    for (let z=-132;z<140;z+=24) {
      paint(steel,s*28.6,11.4,z,1.3,2.2,9);
      for (let i=-3;i<=3;i+=2) {
        paint(white,s*29.35,11.65,z+i,.96,1.64,1.66);
        paint(dark,s*29.37,12.26,z+i,1,.16,1.7);
      }
      paint(dark,s*28.65,11.12,z,2.3,.32,9.5);
    }
    for (const e of sides) {
      // Recessed doors, rubber kick plates, striped sills and service lights.
      for (const z of [100,116,128]) {
        paint(dark, s*5,9,e*z,6,.55,.48);
        paint(e===1?red:blue,s*5,10.22,e*z,6,.32,.49);
        paint(dark,s*2.1,9,e*z,.26,3.42,.62);
        for (let i=0;i<8;i++) paint(gold,s*2.1,9+i*.42,e*z,.28,.18,.64);
        for (const dx of [3,5,7]) paint(steel, s*dx,9,e*z,.12,8.6,.5);
        paint(white, s*.83,12.3,e*z,1.66,.1,.8,0,true);
        paint(gold, s*1.86,9.015,e*z,.09,.025,14);
      }
      for (let z=102;z<129;z+=3) {
        paint(steel,s*7.9,9,e*z,.3,8.55,.12);
        paint(white,s*2.72,9.02,e*z,.16,.02,1.8);
      }
      for (const z of [12,70,94,20]) {
        const upper=z===94||z===20, end=z+(upper?20:12), y=upper?18:9;
        const x=s*(upper?20:12);
        for (let i=-3; i<=3;i++) paint(gold,x+i*.54,y+.02,e*(end+.62),.26,.035,.95,.46);
        paint(0x72f9cb,x+1.95,y+.06,e*(end+.5),.15,.13,.9,0,true);
      }
      for (let z=2;z<140;z+=4) {
        paint(white,s*6,18.02,e*z,.17,.025,2.2);
        for (const x of [8,16,24]) paint(dark,s*x,18.005,e*z,.18,.015,.18,Math.PI/4);
      }
      for (let z=0;z<128;z+=8) {
        paint(steel,s*23.67,9,e*z,.36,8.6,.36);
        paint(dark,s*23.48,9,e*z,.14,1.5,.42);
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.computeVertexNormals();
  const bow=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:0x617785,side:THREE.DoubleSide,flatShading:true}));
  bow.castShadow=bow.receiveShadow=true;
  t.group.add(bow);
}
