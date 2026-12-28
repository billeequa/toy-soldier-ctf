/**
 * PLUGGABLE MAP REGISTRY (400 x 400 Large Battlefields with Navigable Rivers!)
 * ============================================================================
 * Every map features rolling hills/ridges PLUS a navigable river or lagoon
 * waterway so Vietnam PBR Gunboats, Jeeps, AA Trucks, and Alouette III Choppers
 * all shine together!
 */

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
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

export const MAPS = {
  rolling_hills: {
    id: 'rolling_hills',
    airbaseX: -32,
    conquestPoints: [
      { id: 'A', name: 'Supply Road', x: -10, z: -89 },
      { id: 'B', name: 'Hilltop', x: 2, z: -15 },
      { id: 'C', name: 'Ridge Camp', x: -19, z: 78 },
    ],
    name: 'Mekong Valley',
    description: '400m sunlit green hills bisected by a winding navigable river — ideal for PBR Gunboats & Alouette IIIs.',
    halfSize: 200,
    baseZ: 146,
    light: { position: [110, 91, 105], fill: 0.88, rim: 0.49, cloud: 0.76 },
    skyTop: '#617886',
    skyHorizon: '#c2bdab',
    fogColor: 0xb8bcab,
    fogNear: 95,
    fogFar: 345,
    hemiSky: 0xc1cdd2,
    hemiGround: 0x68614b,
    sunColor: 0xffe3b8,
    sunIntensity: 1.9,
    waterLevel: 2.35,
    waterColor: 0x416772,
    riverCenterX: (z) => 44 + Math.sin(z * 0.022) * 20,
    colors: {
      low: '#a19776', // sandy river bank
      mid: '#596847',
      high: '#7b8155',
      slope: '#68675b',
      path: '#a59573',
      rock: 0x6c7478,
      crate: 0xa67442,
      leaf: 0x3c5135,
      leafAlt: 0x65704b,
      trunk: 0x5c3c20,
    },
    propStyle: 'forest',
    getHeight(x, z) {
      let h =
        Math.sin(x * 0.022) * Math.cos(z * 0.02) * 7.6 +
        Math.sin(x * 0.048 + 1.1) * 2.6 +
        Math.cos(z * 0.041 - 0.6) * 2.9 +
        Math.sin((x + z) * 0.017) * 3.5;
      h += Math.exp(-(x * x + z * z) / 2800) * 6.0;
      h = bowlRim(h, x, z, 200, 18);
      h = flattenBases(h, x, z, 146, 4.4);
      h = h + 3.2;
      h = carveRiver(h, x, z, (zz) => 44 + Math.sin(zz * 0.022) * 20, 17, 0.7);
      return h;
    },
  },

  alpine_peaks: {
    id: 'alpine_peaks',
    airbaseX: 32,
    conquestPoints: [
      { id: 'A', name: 'Pine Pass', x: 20, z: -78 },
      { id: 'B', name: 'Summit', x: 5, z: -16 },
      { id: 'C', name: 'Glacier Post', x: 22, z: 77 },
    ],
    name: 'Alpine Fjord',
    description: 'Snowy mountain ridges with a deep glacial river canyon cutting past both bases.',
    halfSize: 200,
    baseZ: 146,
    light: { position: [-100, 106, 105], fill: 0.96, rim: 0.46, cloud: 0.82 },
    skyTop: '#657b90',
    skyHorizon: '#cdd5d7',
    fogColor: 0xc3cdd1,
    fogNear: 100,
    fogFar: 345,
    hemiSky: 0xd6e3ef,
    hemiGround: 0x666e77,
    sunColor: 0xfff2dd,
    sunIntensity: 1.85,
    waterLevel: 2.3,
    waterColor: 0x486a7b,
    riverCenterX: (z) => -46 + Math.cos(z * 0.02) * 18,
    colors: {
      low: '#78888d',
      mid: '#adb8b8',
      high: '#e1e3db',
      slope: '#555e61',
      path: '#938e81',
      rock: 0x4b5763,
      crate: 0x876747,
      leaf: 0x394d43,
      leafAlt: 0x536559,
      trunk: 0x453122,
    },
    propStyle: 'snow_pine',
    getHeight(x, z) {
      const passFactor = 1 - Math.exp(-(x * x) / 1100) * 0.58;
      let h =
        (Math.abs(Math.sin(x * 0.019)) * 13.0 +
          Math.cos(z * 0.024) * 5.2 +
          Math.sin((x - z) * 0.032) * 3.4) *
        passFactor;
      h += Math.exp(-((x * x + z * z) / 1600)) * 6.5;
      h = bowlRim(h, x, z, 200, 22);
      h = flattenBases(h, x, z, 146, 4.6);
      h = h + 3.0;
      h = carveRiver(h, x, z, (zz) => -46 + Math.cos(zz * 0.02) * 18, 17, 0.7);
      return h;
    },
  },

  desert_dunes: {
    id: 'desert_dunes',
    airbaseX: -32,
    conquestPoints: [
      { id: 'A', name: 'Dry Crossing', x: -10, z: -83 },
      { id: 'B', name: 'Mesa Camp', x: 2, z: -13 },
      { id: 'C', name: 'Oasis Ridge', x: -21, z: 76 },
    ],
    name: 'Redrock Oasis',
    description: 'Golden sand dunes, mesas, and a wide desert oasis canal for gunboat raids.',
    halfSize: 200,
    baseZ: 146,
    light: { position: [116, 96, -83], fill: 0.85, rim: 0.37, cloud: 0.36 },
    skyTop: '#7f93a2',
    skyHorizon: '#d9b993',
    fogColor: 0xd2b28e,
    fogNear: 100,
    fogFar: 360,
    hemiSky: 0xe1d7c5,
    hemiGround: 0x93715b,
    sunColor: 0xffdbac,
    sunIntensity: 2.08,
    waterLevel: 2.3,
    waterColor: 0x527376,
    riverCenterX: (z) => 46 + Math.sin(z * 0.018) * 16,
    colors: {
      low: '#a17c56',
      mid: '#b29167',
      high: '#ceb285',
      slope: '#88664f',
      path: '#80654d',
      rock: 0x9c5338,
      crate: 0x946438,
      leaf: 0x5d664a,
      leafAlt: 0x7b7854,
      trunk: 0x734d2d,
    },
    propStyle: 'desert',
    getHeight(x, z) {
      let h =
        Math.sin(x * 0.02 + Math.sin(z * 0.016) * 1.5) * 6.5 +
        Math.cos(z * 0.026 + x * 0.012) * 4.0 +
        Math.sin(x * 0.05) * 1.2;
      h = bowlRim(h, x, z, 200, 17);
      h = flattenBases(h, x, z, 146, 4.4);
      h = h + 4.2;
      h = carveRiver(h, x, z, (zz) => 46 + Math.sin(zz * 0.018) * 16, 17, 0.7);
      return h;
    },
  },

  lagoon_islands: {
    id: 'lagoon_islands',
    airbaseX: -32,
    conquestPoints: [
      { id: 'A', name: 'Reed Causeway', x: -10, z: -82 },
      { id: 'B', name: 'Central Island', x: -8, z: -18 },
      { id: 'C', name: 'Palm Causeway', x: -18, z: 77 },
    ],
    name: 'Coral Lagoon',
    description: 'Expansive tropical islands and wide turquoise waterways — paradise for River Gunboats!',
    halfSize: 200,
    baseZ: 146,
    light: { position: [-100, 80, -96], fill: 0.88, rim: 0.40, cloud: 0.70 },
    skyTop: '#587783',
    skyHorizon: '#b9c5bc',
    fogColor: 0xa6bdba,
    fogNear: 85,
    fogFar: 340,
    hemiSky: 0xc1d4d4,
    hemiGround: 0x626a51,
    sunColor: 0xffe6be,
    sunIntensity: 1.9,
    waterLevel: 2.65,
    waterColor: 0x3f7a7e,
    riverCenterX: (z) => 36 + Math.sin(z * 0.02) * 10,
    colors: {
      low: '#ada480',
      mid: '#5d7050',
      high: '#788366',
      slope: '#687064',
      path: '#a39772',
      rock: 0x67757c,
      crate: 0xb07c45,
      leaf: 0x3d5644,
      leafAlt: 0x657b53,
      trunk: 0x755032,
    },
    propStyle: 'palm',
    getHeight(x, z) {
      const islandBlue = Math.exp(-((x * x) / 3400 + ((z + 138) * (z + 138)) / 2400)) * 8.5;
      const islandRed = Math.exp(-((x * x) / 3400 + ((z - 138) * (z - 138)) / 2400)) * 8.5;
      const centerIsle = Math.exp(-((x * x + z * z) / 3000)) * 10.0;
      const flankL = Math.exp(-(((x + 92) * (x + 92)) / 1800 + (z * z) / 5800)) * 6.4;
      const flankR = Math.exp(-(((x - 92) * (x - 92)) / 1800 + (z * z) / 5800)) * 6.4;
      const bridgeCenter = Math.exp(-(x * x) / 420) * 3.1;

      let h =
        0.8 +
        islandBlue +
        islandRed +
        centerIsle +
        flankL +
        flankR +
        bridgeCenter +
        Math.sin(x * 0.04) * Math.cos(z * 0.036) * 1.4;

      h = bowlRim(h, x, z, 200, 10);
      h = flattenBases(h, x, z, 146, 5.2);
      return h;
    },
  },
};

export function registerMap(def) {
  MAPS[def.id] = def;
}

export function getMap(id) {
  return MAPS[id] || MAPS.rolling_hills;
}

export function listMaps() {
  return Object.values(MAPS);
}
