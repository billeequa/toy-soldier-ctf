import * as THREE from '#three';

export const sandsOfAral = {
  id: 'sands_of_aral', name: 'Sands of Aral',
  halfSize: 225, baseZ: 165, airbaseX: -33,
  waterLevel: null, disabledVehicles: ['boat'], clearWeather: true,
  riverCenterX: () => 310,
  groundStyle: 'sand', groundFinish: 'salt', propStyle: 'desert', scatterCount: 0, grassHeight: .06,
  light: { position: [-130, 75, 84], fill: 1.12, rim: .52, cloud: .18 },
  skyTop: '#548fb1', skyHorizon: '#f4e2ba', fogColor: 0xe4d5b7, fogNear: 240, fogFar: 580,
  hemiSky: 0xd8e7ea, hemiGround: 0xb09975, sunColor: 0xffddad, sunIntensity: 1.8,
  backdrop: { kind: 'plain', low: '#c8b598', high: '#bda786', rock: '#977b60', snowline: 90 },
  colors: { wet: '#a49682', low: '#e1d6bf', mid: '#d6c5a3', high: '#c4aa84',
    slope: '#ad9273', path: '#b7a58a', rock: 0xa49682, crate: 0x907052,
    leaf: 0x938968, leafAlt: 0xaa9c77, trunk: 0x82694e },
  getHeight(x, z) {
    const shore = Math.abs(x + 9 * Math.sin(z * .023));
    const terrace = THREE.MathUtils.smoothstep(shore, 108, 121) * 5
      + THREE.MathUtils.smoothstep(shore, 148, 172) * 9;
    return 6 + terrace + .48 * Math.sin(.043 * x + .019 * z) + .28 * Math.cos(.061 * z);
  },
  landmark: {
    name: 'Harbour Signal Tower', site: [-61, 0, 7],
    path: [[-17,-125,6],[-60,-75,7],[-61,-14,7],[-61,14,7],[-60,75,7],[-17,125,6]],
    spur: [[-97,0,7],[-61,0,7],[-17,0,6]],
    outpost: ['Abandoned Customs House', -95, 42, 7, 'post'],
    description: 'Cross an exposed salt basin between stranded cargo ships. Breaches open into steel holds, with stairs up to the weather decks and broken piers along the old shoreline.',
  },
  battlefield: {
    objectives: [['A','South Slipway',24,-89,6],['B','Freighter Hold',25,0,6],['C','North Slipway',24,89,6]],
    road: [[-10,-134,6],[-15,-78,6],[-16,0,6],[-15,78,6],[-10,134,6]],
    flank: [[51,-124,6],[71,-74,6],[76,0,6],[71,74,6],[51,124,6]],
    buildings: [
      ['MV Karavan',25,0,6,'freighter',0x7d5646],
      ['MV Meridian',43,-82,6,'freighter',0x5f6f6e],
      ['MV Sarykum',43,82,6,'freighter',0x8a6a52],
      ['Salt Weigh House',-41,-86,7,'warehouse'],['Pier Office',-41,86,7,'relay'],
    ],
    cover: [[6,-108,'crate'],[16,-69,'crate'],[1,-44,'concrete'],[46,-28,'rock'],
      [-32,-35,'rock'],[-32,36,'rock'],[46,29,'rock'],[1,44,'concrete'],[16,69,'crate'],[6,108,'crate']],
    wall: 0xa18266, roof: 0x514941, interior: 0x948575, finish: 'corrugated', accent: '#dfac67',
  },
};

// Z runs along the keel. The hold has four side breaches and two stairwells.
// Thin stepped plates use the same supporting slabs as the other field structures.
export function buildFreighter(site, box, plate, steel, detail) {
  const deck = 5.52, end = 24;
  const panel = (x,z,w,d,lo,hi,mat = plate) => box(x,z,w,d,lo,hi,mat,'metal');
  const slab = (x,z,w,d,lo,hi,mat = steel) => box(x,z,w,d,lo,hi,mat,'metal',true,true);
  site.floor = slab(0,0,16,48,-.32,.12);
  site.roof = slab(0,0,10,48,deck-.32,deck);
  for (const side of [-1,1]) {
    const at = (x,z) => new THREE.Vector3(site.x+x, site.y, site.z+z);
    // Broken side plating leaves openings aligned across the lower hold.
    for (const z of [-14,14]) {
      site.doors.push({ outside: at(side*10.5,z), inside: at(side*6,z) });
      panel(side*8,z,.48,5,3.35,deck);
    }
    for (const [z,len] of [[-20.25,7.5],[0,23],[20.25,7.5]]) {
      panel(side*8,z,.48,len,0,deck+.65);
      detail(side*8.27,2.5,z,.07,.13,len,steel);
    }
    // A wing of the weather deck is missing above each companionway.
    slab(side*6.5,-side*12,3,24,deck-.32,deck);
    slab(side*6.5,side*19,3,10,deck-.32,deck);
    for (let i=0;i<27;i++) {
      const top=.12+(deck-.12)*(i+1)/27;
      slab(side*6.5,side*(13.5-(i+.5)*.5),3,.5,0,top);
    }
    for (const z of [-22,-9,0,9,22]) {
      panel(side*7.61,z,.48,.35,.12,deck,steel);
      detail(side*7.63,deck+.85,z,.12,1.6,.12,steel);
    }
    // Offset baffles and broken cargo bins keep a clear fore-and-aft passage.
    panel(side*3.7,side*7,3.1,.52,.12,3.2);
    panel(side*2.9,side*17,3.5,2.25,.12,1.65,steel);
    panel(side*5.6,-side*19,3.4,2.3,deck,deck+1.1);
    panel(0,side*end,16,.6,.12,deck,plate);
    // Narrowing forecastle and counter stern. Each course is solid to gunfire.
    for (let i=0;i<6;i++) {
      const width = 16-(side>0 ? 2.4 : 1.68)*(i+.5);
      const top = deck + (side>0 ? .24 : .12)*i;
      const z = side*(end+1+i*2);
      panel(0,z,width,2,-.4,top-.25);
      slab(0,z,width,2,top-.25,top,plate);
    }
  }
  // Bridge windows are gaps between steel mullions, visible in silhouette.
  panel(0,-20,10,5,deck,deck+1.65);
  for (const x of [-4.6,-2.3,0,2.3,4.6]) {
    for (const z of [-22.2,-17.8]) panel(x,z,.24,.24,deck+1.65,deck+3.28,steel);
  }
  slab(0,-20,10.5,5.5,deck+3.28,deck+3.55);
}

export function dressAral(d) {
  const rigging = k => k.on('metal', () => {
    k.drum(0x5d4436,0,9.3,-26,1.25,6,1.1);
    k.drum(0x343736,0,12.3,-26,1.17,.6);
    k.beam(0x88654a,[0,5.6,17],[.6,18,17],.37,8);
    k.beam(0x725740,[.2,7,17],[.4,13,3],.34,8);
    k.beam(0x383a34,[.6,17.9,17],[.4,13,3],.09);
    for (const s of [-1,1]) {
      k.beam(0x423d36,[.6,17.9,17],[s*7.5,5.6,22],.08);
      for (const z of [-18,-4,7,18]) {
        k.drum(0x493e33,s*6.9,5.85,z,.26,.68);
      }
    }
  });
  for (const site of d.terrain.structureSites.filter(s=>s.plan==='freighter')) {
    d.put('Freighter derrick and funnel',rigging,site,{ y:site.y });
  }
  const pier = k => {
    for (const x of [-1.55,1.55]) {
      for (const z of [-3.6,3.6]) k.drum(0x685644,x,1.55,z,.25,3.6,.19);
      k.beam(0x796046,[x,.3,-3.6],[x,3.1,3.6],.26);
      k.box(0x776047,x,2.95,0,.28,.4,8.4);
    }
    for (let i=0;i<12;i++) if (i!==3 && i!==8) {
      k.box(i%3 ? 0x9b8467 : 0x7e6b53,0,3.25,-3.8+i*.7,3.9,.18,.61,i===9?.12:0);
    }
  };
  for (const z of [-70,70]) for (const x of [-89,-94,-104]) {
    d.put('Broken pier',pier,{x:x*d.scale,z:z*d.scale},{yaw:Math.PI/2,
      solid:{box:[3.9,8.4],height:3.4,surface:'wood',hp:520}});
  }
}
