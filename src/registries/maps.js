import { helicopterCarrier } from '../world/HelicopterCarrier.js';
import { petra } from '../world/Petra.js';
import { sandsOfAral } from '../world/SandsOfAral.js';
import { glacierOutpost } from '../world/GlacierOutpost.js';
import { flandersField } from '../world/FlandersField.js';
import { saltMine } from '../world/SaltMine.js';
import { LANDMARKS } from '../world/Landmarks.js';
import { BATTLEFIELDS } from '../world/Battlefields.js';

/**
 * PLUGGABLE MAP REGISTRY (Battlefields with navigable rivers)
 * ============================================================================
 * Every map features rolling hills/ridges PLUS a navigable river or lagoon
 * waterway so Vietnam PBR Gunboats, Jeeps, AA Trucks, and AH-1 Cobra Choppers
 * all shine together!
 */

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Fast deterministic 2D value-noise + multi-octave fBm & ridged multifractal terrain relief
function hash2(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function noise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbm2D(x, z, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += (noise2D(x * freq, z * freq) * 2 - 1) * amp;
    norm += amp;
    freq *= 2.07;
    amp *= 0.48;
  }
  return sum / norm;
}

function ridged2D(x, z, octaves = 3) {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const r = 1 - Math.abs(noise2D(x * freq, z * freq) * 2 - 1);
    sum += r * r * amp;
    norm += amp;
    freq *= 2.13;
    amp *= 0.46;
  }
  return sum / norm;
}

function flattenBases(h, x, z, baseZ, flatHeight) {
  const blueDist = Math.hypot(x, z + baseZ);
  const redDist = Math.hypot(x, z - baseZ);
  let out = h;
  if (blueDist < 44) {
    const b = smoothstep(20, 44, blueDist);
    out = flatHeight * (1 - b) + out * b;
  }
  if (redDist < 44) {
    const b = smoothstep(20, 44, redDist);
    out = flatHeight * (1 - b) + out * b;
  }
  return out;
}

function bowlRim(h, x, z, halfSize, rimHeight = 18) {
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  if (edgeDist > halfSize - 24) {
    const t = (edgeDist - (halfSize - 24)) / 24;
    return h + t * t * rimHeight;
  }
  return h;
}

/**
 * Carves a smooth navigable winding river channel along x = riverCenterX(z)
 * so Vietnam PBR Gunboats can cruise from Blue Base flank to Red Base flank!
 */
function carveRiver(h, x, z, riverCenterXFn, halfWidth = 17, bedDepth = 0.6) {
  const rx = riverCenterXFn(z);
  const dist = Math.abs(x - rx);
  if (dist < halfWidth + 14) {
    const blend = smoothstep(halfWidth * 0.65, halfWidth + 14, dist);
    return bedDepth * (1 - blend) + h * blend;
  }
  return h;
}

const DESIGNS = {
  rolling_hills: {
    id: 'rolling_hills', defaultWeather: 'overcast',
    airbaseX: -32,
    battlefield: BATTLEFIELDS.rolling_hills,
    name: 'Mekong Valley',
    description: 'Riverfront supply depot, a central signal station and covered terraces below a wooded west bluff.',
    // Humid river morning: karst towers over a misty jungle.
    look: { mist: [.0062, 3, 5.5], saturation: 1.13, cool: [.95, 1.01, 1.03], warm: [1.05, 1.01, .93] },
    backdrop: { kind: 'karst', low: '#5f8440', high: '#7e9a5a', rock: '#8d8f84', snowline: 60 },
    groves: 420, rockCap: 0x7f9a4e, grassHeight: .5, waterClarity: 1.2,
    litter: { colors: [0xf3d24b, 0xf7f3e6, 0xd86aa4], count: 5200, upright: .3 },
    halfSize: 200,
    baseZ: 146,
    light: { position: [125, 113, 72], fill: 1.13, rim: 0.59, cloud: 0.85 },
    skyTop: '#398ac3',
    skyHorizon: '#c0e4ec',
    fogColor: 0xbfdde1,
    fogNear: 155,
    fogFar: 415,
    hemiSky: 0xd4eafa,
    hemiGround: 0x879057,
    sunColor: 0xfff1ce,
    sunIntensity: 1.73,
    waterLevel: 2.35,
    waterColor: 0x318c83,
    riverCenterX: (z) => 44 + Math.sin(z * 0.022) * 20,
    groundStyle: 'loam',
    waterShallow: 0x72bb9a,
    colors: {
      wet: '#824b30',
      low: '#be9467',
      mid: '#719f38',
      high: '#9ab649',
      slope: '#93705a',
      path: '#cc8259',
      rock: 0xa88a72,
      crate: 0xa67442,
      leaf: 0x588735,
      leafAlt: 0x94aa46,
      trunk: 0x5c3c20,
    },
    propStyle: 'forest',
    getHeight(x, z) {
      let h =
        Math.sin(x * 0.024) * Math.cos(z * 0.022) * 11.4 +
        Math.sin((x + z) * 0.019) * 4.8 +
        fbm2D(x * 0.018 + 3.1, z * 0.018 - 1.7, 4) * 8.8 +
        ridged2D(x * 0.031 - 4.2, z * 0.031 + 2.5, 3) * 5.6 +
        fbm2D(x * 0.072, z * 0.072, 2) * 1.15;
      h += Math.exp(-(x * x + z * z) / 2600) * 9.2;
      h = bowlRim(h, x, z, 200, 22);
      h = flattenBases(h, x, z, 146, 4.4);
      h = h + 2.6;
      h = carveRiver(h, x, z, (zz) => 44 + Math.sin(zz * 0.022) * 20, 17, 0.7);
      return h;
    },
  },

  alpine_peaks: {
    id: 'alpine_peaks',
    airbaseX: 32,
    battlefield: BATTLEFIELDS.alpine_peaks,
    name: 'Alpine Fjord',
    description: 'A road climbs from the avalanche gate to a weather station, with a separate pine ridge above the fjord.',
    look: { mist: [.0022, 6, 9], saturation: 1.1, cool: [.93, .99, 1.09], warm: [1.02, 1.01, .99] },
    backdrop: { kind: 'peaks', low: '#b9cad6', high: '#f6faff', rock: '#8f9eb2', snowline: 34 },
    groves: 330, strata: .16,
    halfSize: 200,
    baseZ: 146,
    light: { position: [-113, 155, 50], fill: 1.13, rim: 0.45, cloud: 0.61 },
    skyTop: '#3264ad',
    skyHorizon: '#cfeeff',
    fogColor: 0xcce2f4,
    fogNear: 170,
    fogFar: 450,
    hemiSky: 0xd3e9ff,
    hemiGround: 0xaebdd2,
    sunColor: 0xfff7e3,
    sunIntensity: 1.53,
    waterLevel: 2.3,
    waterColor: 0x2870a4,
    riverCenterX: (z) => -46 + Math.cos(z * 0.02) * 18,
    groundStyle: 'snow',
    waterShallow: 0x79cad4,
    colors: {
      wet: '#526b7c',
      low: '#d2dfeb',
      mid: '#eaf1f8',
      high: '#f3faff',
      slope: '#8ea0b6',
      path: '#98a4ac',
      rock: 0x869bb3,
      crate: 0x876747,
      leaf: 0x376f56,
      leafAlt: 0x578970,
      trunk: 0x453122,
    },
    propStyle: 'snow_pine',
    getHeight(x, z) {
      const passFactor = 1 - Math.exp(-(x * x) / 1100) * 0.52;
      let h =
        (Math.abs(Math.sin(x * 0.021)) * 16.5 +
          ridged2D(x * 0.021 + 7.4, z * 0.021 - 3.1, 4) * 14.2 +
          fbm2D(x * 0.048, z * 0.048, 3) * 3.8) *
        passFactor;
      h += Math.exp(-((x * x + z * z) / 1500)) * 10.5;
      h = bowlRim(h, x, z, 200, 26);
      h = flattenBases(h, x, z, 146, 4.6);
      h = h + 2.4;
      h = carveRiver(h, x, z, (zz) => -46 + Math.cos(zz * 0.02) * 18, 17, 0.7);
      return h;
    },
  },

  desert_dunes: {
    id: 'desert_dunes',
    airbaseX: -32,
    battlefield: BATTLEFIELDS.desert_dunes,
    name: 'Redrock Oasis',
    description: 'A wash, stepped mesa yard and walled oasis market connected by the canyon shelf.',
    // Late, low sun on banded sandstone.
    look: { mist: [.0016, 4, 9], saturation: 1.15, cool: [.97, .98, 1.06], warm: [1.07, 1, .92] },
    backdrop: { kind: 'mesas', low: '#cf9468', high: '#dba172', rock: '#a9553c', snowline: 40 },
    strata: .34, waterClarity: 1.6,
    halfSize: 200,
    baseZ: 146,
    light: { position: [148, 77, -104], fill: 1.10, rim: 0.43, cloud: 0.42 },
    skyTop: '#558cbe',
    skyHorizon: '#f4d1ad',
    fogColor: 0xefd0b6,
    fogNear: 165,
    fogFar: 425,
    hemiSky: 0xe5edff,
    hemiGround: 0xb78263,
    sunColor: 0xffe0ac,
    sunIntensity: 1.78,
    waterLevel: 2.3,
    waterColor: 0x308b8a,
    riverCenterX: (z) => 46 + Math.sin(z * 0.018) * 16,
    groundStyle: 'sand',
    waterShallow: 0x86cbb1,
    colors: {
      wet: '#9a6550',
      low: '#e0b887',
      mid: '#cb9167',
      high: '#e6ae76',
      slope: '#ac5f46',
      path: '#e6c091',
      rock: 0xc67b55,
      crate: 0x946438,
      leaf: 0x5f8c52,
      leafAlt: 0x88a359,
      trunk: 0x734d2d,
    },
    propStyle: 'desert',
    getHeight(x, z) {
      const warp = fbm2D(x * 0.014, z * 0.014, 2) * 24;
      let h =
        Math.sin((x + warp) * 0.024) * 9.6 +
        ridged2D(x * 0.026 + 2.3, z * 0.026 + 5.7, 3) * 8.4 +
        fbm2D(x * 0.056, z * 0.056, 3) * 2.1;
      h = bowlRim(h, x, z, 200, 22);
      h = flattenBases(h, x, z, 146, 4.4);
      h = h + 3.6;
      h = carveRiver(h, x, z, (zz) => 46 + Math.sin(zz * 0.018) * 16, 17, 0.7);
      return h;
    },
  },

  lagoon_islands: {
    id: 'lagoon_islands', defaultWeather: 'overcast',
    airbaseX: -32,
    battlefield: BATTLEFIELDS.lagoon_islands,
    name: 'Coral Lagoon',
    description: 'Low landing huts and a radio island between two land routes, with shallow shores and an open boat channel.',
    // Open sea on every side instead of a ring of hills.
    look: { saturation: 1.17, cool: [.94, 1.01, 1.05], warm: [1.03, 1.01, .96] },
    backdrop: { kind: 'isles', low: '#5f9440', high: '#86a85a', rock: '#8f8a74', snowline: 70 },
    groves: 170, waterClarity: 2.6, rockCap: 0x9fb35c,
    litter: { colors: [0xfff4e2, 0xf6b8a4, 0xff7d9c, 0xffd36b], count: 5200, upright: .12 },
    halfSize: 200,
    baseZ: 146,
    light: { position: [-101, 155, -81], fill: 1.07, rim: 0.47, cloud: 0.91 },
    skyTop: '#218fcb',
    skyHorizon: '#bcebf1',
    fogColor: 0xb3e3e8,
    fogNear: 158,
    fogFar: 430,
    hemiSky: 0xd4f4ff,
    hemiGround: 0x9caa6c,
    sunColor: 0xfff3d3,
    sunIntensity: 1.68,
    waterLevel: 2.65,
    waterColor: 0x0b93a9,
    riverCenterX: (z) => 36 + Math.sin(z * 0.02) * 10,
    groundStyle: 'coral',
    waterShallow: 0x71e1cd,
    colors: {
      wet: '#bb9a68',
      low: '#e9cc92',
      mid: '#8bab4f',
      high: '#a9be63',
      slope: '#9b9578',
      path: '#d7ba80',
      rock: 0xa69883,
      crate: 0xb07c45,
      leaf: 0x4b8b40,
      leafAlt: 0x81ad44,
      trunk: 0x755032,
    },
    propStyle: 'palm',
    getHeight(x, z) {
      const islandBlue = Math.exp(-((x * x) / 3400 + ((z + 138) * (z + 138)) / 2400)) * 9.2;
      const islandRed = Math.exp(-((x * x) / 3400 + ((z - 138) * (z - 138)) / 2400)) * 9.2;
      const centerIsle = Math.exp(-((x * x + z * z) / 2600)) * 15.2;
      const flankL = Math.exp(-(((x + 92) * (x + 92)) / 1600 + (z * z) / 5200)) * 11.2;
      const flankR = Math.exp(-(((x - 92) * (x - 92)) / 1600 + (z * z) / 5200)) * 11.2;
      const bridgeCenter = Math.exp(-(x * x) / 420) * 3.1;

      const landMask = Math.min(1, (islandBlue + islandRed + centerIsle + flankL + flankR) / 4.2);
      let h =
        0.8 +
        islandBlue +
        islandRed +
        centerIsle +
        flankL +
        flankR +
        bridgeCenter +
        (ridged2D(x * 0.032, z * 0.032, 3) * 4.4 + Math.sin(x * 0.044) * Math.cos(z * 0.038) * 2.4) * landMask;

      h -= 2.4 * smoothstep(168, 192, Math.max(Math.abs(x), Math.abs(z)));
      h = flattenBases(h, x, z, 146, 5.2);
      h = carveRiver(h, x, z, (zz) => 36 + Math.sin(zz * 0.02) * 10, 15, 0.7);
      return h;
    },
  },

  pacific_island: {
    id: 'pacific_island', defaultWeather: 'overcast',
    airbaseX: -30,
    battlefield: BATTLEFIELDS.pacific_island,
    name: 'Pacific Island (WW2)',
    description: 'Compact WW2 volcanic island assault — coral beaches, concrete pillboxes, Czech hedgehogs, Suribachi ridge & coastal surf.',
    look: { mist: [.0034, 2, 7], saturation: .98, cool: [.95, 1, 1.03], warm: [1.05, 1, .92] },
    backdrop: { kind: 'isles', low: '#55703c', high: '#74825a', rock: '#5f5a52', snowline: 60 },
    groves: 190, waterClarity: 1.8, rockCap: 0x66793f, strata: .18,
    halfSize: 165,
    baseZ: 106,
    ww2Beach: true,
    light: { position: [122, 102, -78], fill: 1.06, rim: 0.52, cloud: 0.78 },
    skyTop: '#24669c',
    skyHorizon: '#d9c7a7',
    fogColor: 0xc9c3b5,
    fogNear: 135,
    fogFar: 360,
    hemiSky: 0xd9e8f5,
    hemiGround: 0x6f7554,
    sunColor: 0xffe2b0,
    sunIntensity: 1.78,
    waterLevel: 2.6,
    waterColor: 0x0d5c82,
    waterShallow: 0x4ecdc4,
    riverCenterX: (z) => 62 + Math.sin(z * 0.025) * 10,
    groundStyle: 'coral',
    colors: {
      wet: '#7d6e58',
      low: '#d8c39b',
      mid: '#5a733b',
      high: '#737d4a',
      slope: '#5b5852',
      path: '#b59d78',
      rock: 0x5c5b58,
      crate: 0x8f673c,
      leaf: 0x3b6e33,
      leafAlt: 0x62853a,
      trunk: 0x63452c,
    },
    propStyle: 'palm',
    getHeight(x, z) {
      // Compact WW2 Pacific volcanic island with steep Mount Suribachi & jagged jungle ridges!
      const islandCore = Math.exp(-(((x + 14) * (x + 14)) / 3400 + (z * z) / 10200)) * 13.8;
      const suribachiPeak = Math.exp(-(((x + 54) * (x + 54)) / 980 + ((z - 4) * (z - 4)) / 1500)) * 20.5;
      const southBeach = Math.exp(-(((x + 6) * (x + 6)) / 2400 + ((z + 104) * (z + 104)) / 1600)) * 6.8;
      const northFort = Math.exp(-(((x + 6) * (x + 6)) / 2400 + ((z - 104) * (z - 104)) / 1600)) * 6.8;
      const relief =
        fbm2D(x * 0.028 + 5.1, z * 0.028 - 2.3, 4) * 5.4 +
        ridged2D(x * 0.041 - 1.4, z * 0.041 + 3.2, 3) * 3.8;

      let h = 0.25 + islandCore + suribachiPeak + southBeach + northFort + relief;

      // Carve deep navigable coastal ocean channel along the eastern shore for gunboats!
      h = carveRiver(h, x, z, (zz) => 62 + Math.sin(zz * 0.025) * 10, 22, 0.35);

      // Gentle island shelf tapering into Pacific ocean near map borders
      const edgeDist = Math.max(Math.abs(x), Math.abs(z));
      if (edgeDist > 136) {
        const t = smoothstep(136, 165, edgeDist);
        h = h * (1 - t) + 0.3 * t;
      }

      h = flattenBases(h, x, z, 106, 5.4);
      return h;
    },
  },

  maple_hollow: {
    id: 'maple_hollow',
    name: 'Maple Hollow',
    description: 'An autumn Vermont village between a wooded ridgeline, a sugarhouse and a winding creek.',
    battlefield: BATTLEFIELDS.maple_hollow,
    // Golden hour over peak foliage, with fog lying in the hollow.
    look: { mist: [.0058, 4, 5.5], saturation: 1.15, cool: [.97, .99, 1.04], warm: [1.07, 1.005, .91] },
    backdrop: { kind: 'hills', low: '#8d7440', high: '#a07a48', rock: '#837a66', snowline: 60,
      accents: ['#b5452f', '#d0762f', '#c99a3c', '#a5572c', '#6d7d3c', '#3f5a36'] },
    rockCap: 0x7b8a4e, grassHeight: .44,
    litter: { colors: [0xc4452f, 0xe08430, 0xdcae44, 0xa85a2c], count: 9000 },
    halfSize: 200,
    baseZ: 146,
    airbaseX: 31,
    light: { position: [-132, 85, 97], fill: 1.08, rim: 0.56, cloud: 0.52 },
    skyTop: '#4587ba',
    skyHorizon: '#e9d9b2',
    fogColor: 0xd3d7c1,
    fogNear: 155,
    fogFar: 420,
    hemiSky: 0xd4e6f4,
    hemiGround: 0x9b7752,
    sunColor: 0xffd6a0,
    sunIntensity: 1.75,
    waterLevel: 2.35,
    waterColor: 0x496b68,
    waterShallow: 0x8b9b77,
    riverCenterX: z => 87 + 12 * Math.sin(z * 0.024),
    groundStyle: 'loam',
    propStyle: 'forest',
    autumn: true,
    colors: {
      wet: '#745740', low: '#877d4e', mid: '#879455', high: '#a49958',
      slope: '#7e785d', path: '#9c8d72', rock: 0x888982, crate: 0x99734f,
      leaf: 0x355b34, leafAlt: 0x618149, trunk: 0x5c4430,
    },
    getHeight(x, z) {
      const ridgeX = -100 + 17 * Math.sin(z * 0.019);
      const ridge = Math.exp(-(((x - ridgeX) / 47) ** 2)) * (24 + 7 * Math.cos(z * 0.030));
      const hill = Math.exp(-(((x + 53) / 68) ** 2 + ((z - 92) / 58) ** 2)) * 17;
      const relief = fbm2D(x * 0.024 + 8.1, z * 0.024 - 3.4, 4) * 8.2;
      const land = flattenBases(Math.max(3.1, 6.6 + ridge + hill + relief), x, z, 146, 5.8);
      // A sunken lane through the knoll that walled off the northern objective.
      const lane = x > -54 && x < -34 ? 17.4 + 2.6 * smoothstep(-38, -51, x) - 1.2 + Math.max(0, Math.abs(z - 76) - 5) * 1.1 : Infinity;
      return carveRiver(bowlRim(Math.min(land, lane), x, z, 200, 16), x, z, this.riverCenterX, 14, 0.6);
    },
  },
};

// Expand horizontal distances only. The authored height functions (including
// methods using this.riverCenterX) still sample their original coordinate frame.
// Buildings, road widths, vehicle pads and capture radii keep human scale.
function expandMap(map, scale) {
  const design = map.battlefield;
  const landmark = LANDMARKS[map.id] ?? map.landmark;
  const point = ([x, z, ...rest]) => [x * scale, z * scale, ...rest];
  return {
    ...map, scale, description: landmark.description,
    halfSize: map.halfSize * scale, baseZ: map.baseZ * scale, airbaseX: map.airbaseX * scale,
    fogNear: map.fogNear * scale, fogFar: map.fogFar * scale,
    riverCenterX: z => map.riverCenterX(z / scale) * scale,
    getHeight: (x, z) => map.getHeight(x / scale, z / scale),
    ...(map.trenchProfile && { trenchProfile: (x, z) => map.trenchProfile(x / scale, z / scale) }),
    ...(map.inTrench && { inTrench: (x, z) => map.inTrench(x / scale, z / scale), churn: (x, z) => map.churn(x / scale, z / scale) }),
    battlefield: {
      ...design,
      landmark: [landmark.name, ...point(landmark.site), 'gallery'],
      path: landmark.path.map(point), spur: landmark.spur.map(point),
      road: design.road.map(point), flank: design.flank.map(point), cover: design.cover.map(point),
      buildings: [...design.buildings, landmark.outpost].map(([name, ...site]) => [name, ...point(site)]),
      objectives: design.objectives.map(([id, name, ...site]) => [id, name, ...point(site)]),
    },
  };
}

export const MAPS = Object.fromEntries(Object.entries({ ...DESIGNS, salt_mine: saltMine, glacier_outpost: glacierOutpost, flanders_field: flandersField, sands_of_aral: sandsOfAral, petra }).map(([id, map]) => [id, expandMap(map, 1.25 * 1.5)]));

MAPS[helicopterCarrier.id] = helicopterCarrier;

export function registerMap(def) {
  MAPS[def.id] = def;
}

export function getMap(id) {
  return MAPS[id] || MAPS.rolling_hills;
}

export function listMaps() {
  return Object.values(MAPS);
}
