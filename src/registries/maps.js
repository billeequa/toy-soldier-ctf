/**
 * PLUGGABLE MAP REGISTRY (400 x 400 Large Battlefields)
 * =====================================================
 * Supports up to 20v20 matches with rolling ridges, textured terrain,
 * slope-based rock shading, and rich destructible props.
 */

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function flattenBases(h, x, z, baseZ, flatHeight) {
  const blueDist = Math.hypot(x, z + baseZ);
  const redDist = Math.hypot(x, z - baseZ);
  let out = h;
  if (blueDist < 42) {
    const b = smoothstep(20, 42, blueDist);
    out = flatHeight * (1 - b) + out * b;
  }
  if (redDist < 42) {
    const b = smoothstep(20, 42, redDist);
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

export const MAPS = {
  rolling_hills: {
    id: 'rolling_hills',
    name: 'Emerald Valley',
    description: 'Large 400m sunlit rolling hills, forests, farm outposts, and flanking valleys.',
    halfSize: 200,
    baseZ: 146,
    skyTop: '#2b7de9',
    skyHorizon: '#bfe2ff',
    fogColor: 0xb6dcf8,
    fogNear: 120,
    fogFar: 380,
    hemiSky: 0xdbeafe,
    hemiGround: 0x3f6b32,
    sunColor: 0xfff5dc,
    sunIntensity: 1.55,
    waterLevel: null,
    colors: {
      low: '#3f7d3a',
      mid: '#5ca349',
      high: '#84be5c',
      slope: '#6e7068',
      path: '#bfa87c',
      rock: 0x6f767a,
      crate: 0xa67442,
      leaf: 0x266b35,
      leafAlt: 0x3b8a3f,
      trunk: 0x5c3c20,
    },
    propStyle: 'forest',
    getHeight(x, z) {
      let h =
        Math.sin(x * 0.022) * Math.cos(z * 0.02) * 7.8 +
        Math.sin(x * 0.048 + 1.1) * 2.8 +
        Math.cos(z * 0.041 - 0.6) * 3.1 +
        Math.sin((x + z) * 0.017) * 3.8 +
        Math.cos((x - z) * 0.062) * 0.9;
      h += Math.exp(-(x * x + z * z) / 2800) * 6.5;
      h = bowlRim(h, x, z, 200, 18);
      h = flattenBases(h, x, z, 146, 2.0);
      return h + 3.5;
    },
  },

  alpine_peaks: {
    id: 'alpine_peaks',
    name: 'Alpine Peaks',
    description: 'Expansive snowy mountain pass, jagged granite flanks, and frosted pines.',
    halfSize: 200,
    baseZ: 146,
    skyTop: '#3b82c4',
    skyHorizon: '#dceeff',
    fogColor: 0xd4e7f7,
    fogNear: 115,
    fogFar: 370,
    hemiSky: 0xeff6ff,
    hemiGround: 0x5d6f82,
    sunColor: 0xf8fbff,
    sunIntensity: 1.6,
    waterLevel: null,
    colors: {
      low: '#688292',
      mid: '#c4d7e3',
      high: '#f1f5f9',
      slope: '#525e6b',
      path: '#8ea0b0',
      rock: 0x4b5763,
      crate: 0x876747,
      leaf: 0x1b4738,
      leafAlt: 0x245c49,
      trunk: 0x453122,
    },
    propStyle: 'snow_pine',
    getHeight(x, z) {
      const passFactor = 1 - Math.exp(-(x * x) / 1100) * 0.62;
      let h =
        (Math.abs(Math.sin(x * 0.019)) * 13.5 +
          Math.cos(z * 0.024) * 5.6 +
          Math.sin((x - z) * 0.032) * 3.6 +
          Math.sin(x * 0.065) * 1.1) *
        passFactor;
      h += Math.exp(-((x * x + z * z) / 1600)) * 7.0;
      h = bowlRim(h, x, z, 200, 22);
      h = flattenBases(h, x, z, 146, 3.0);
      return h + 3.0;
    },
  },

  desert_dunes: {
    id: 'desert_dunes',
    name: 'Redrock Dunes',
    description: 'Vast golden sand dunes, redrock mesas, and open armor/chopper terrain.',
    halfSize: 200,
    baseZ: 146,
    skyTop: '#3e8ad6',
    skyHorizon: '#f8d7a6',
    fogColor: 0xf2d1a0,
    fogNear: 125,
    fogFar: 385,
    hemiSky: 0xfff3d6,
    hemiGround: 0xa66b33,
    sunColor: 0xffe8ba,
    sunIntensity: 1.65,
    waterLevel: null,
    colors: {
      low: '#c48d4d',
      mid: '#dca864',
      high: '#eed098',
      slope: '#9e573b',
      path: '#ad743c',
      rock: 0x9c5338,
      crate: 0x946438,
      leaf: 0x468236,
      leafAlt: 0x559440,
      trunk: 0x734d2d,
    },
    propStyle: 'desert',
    getHeight(x, z) {
      let h =
        Math.sin(x * 0.02 + Math.sin(z * 0.016) * 1.6) * 6.8 +
        Math.cos(z * 0.026 + x * 0.012) * 4.2 +
        Math.sin(x * 0.052) * 1.3;
      h = bowlRim(h, x, z, 200, 17);
      h = flattenBases(h, x, z, 146, 1.5);
      return h + 4.5;
    },
  },

  lagoon_islands: {
    id: 'lagoon_islands',
    name: 'Coral Lagoon',
    description: 'Large tropical islands, sandbars, palms, and shallow turquoise crossings.',
    halfSize: 200,
    baseZ: 146,
    skyTop: '#1d82e0',
    skyHorizon: '#9be4ff',
    fogColor: 0x9adcf8,
    fogNear: 120,
    fogFar: 380,
    hemiSky: 0xd8f3ff,
    hemiGround: 0x357d60,
    sunColor: 0xfff8e1,
    sunIntensity: 1.6,
    waterLevel: 2.5,
    colors: {
      low: '#e2d298',
      mid: '#52ad5b',
      high: '#7bc962',
      slope: '#7c7d72',
      path: '#e8d89e',
      rock: 0x67757c,
      crate: 0xb07c45,
      leaf: 0x29943e,
      leafAlt: 0x39ad4e,
      trunk: 0x755032,
    },
    propStyle: 'palm',
    getHeight(x, z) {
      const islandBlue = Math.exp(-((x * x) / 3600 + ((z + 132) * (z + 132)) / 2600)) * 8.5;
      const islandRed = Math.exp(-((x * x) / 3600 + ((z - 132) * (z - 132)) / 2600)) * 8.5;
      const centerIsle = Math.exp(-((x * x + z * z) / 3200)) * 10.2;
      const flankL = Math.exp(-(((x + 86) * (x + 86)) / 1800 + (z * z) / 6200)) * 6.4;
      const flankR = Math.exp(-(((x - 86) * (x - 86)) / 1800 + (z * z) / 6200)) * 6.4;
      const bridgeCenter = Math.exp(-(x * x) / 480) * 3.1;

      let h =
        1.1 +
        islandBlue +
        islandRed +
        centerIsle +
        flankL +
        flankR +
        bridgeCenter +
        Math.sin(x * 0.04) * Math.cos(z * 0.036) * 1.5;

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
