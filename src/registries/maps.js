/**
 * PLUGGABLE MAP REGISTRY
 * ======================
 * Add new maps here with custom heightfields, palettes, sky/fog lighting,
 * water levels, and prop styles.
 */

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function flattenBases(h, x, z, flatHeight) {
  const blueDist = Math.hypot(x, z + 92);
  const redDist = Math.hypot(x, z - 92);
  let out = h;
  if (blueDist < 34) {
    const b = smoothstep(16, 34, blueDist);
    out = flatHeight * (1 - b) + out * b;
  }
  if (redDist < 34) {
    const b = smoothstep(16, 34, redDist);
    out = flatHeight * (1 - b) + out * b;
  }
  return out;
}

function bowlRim(h, x, z, halfSize, rimHeight = 14) {
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  if (edgeDist > halfSize - 18) {
    const t = (edgeDist - (halfSize - 18)) / 18;
    return h + t * t * rimHeight;
  }
  return h;
}

export const MAPS = {
  rolling_hills: {
    id: 'rolling_hills',
    name: 'Rolling Hills',
    description: 'Classic sunlit green hills with a central saddle ridge and pine cover.',
    halfSize: 130,
    skyColor: 0x88c7f7,
    fogColor: 0x9bd0f7,
    fogNear: 95,
    fogFar: 255,
    hemiSky: 0xdbeafe,
    hemiGround: 0x4d7c3f,
    sunColor: 0xfff7e6,
    sunIntensity: 1.35,
    waterLevel: null,
    colors: {
      low: '#4f8f45',
      mid: '#6db356',
      high: '#9bd06c',
      path: '#c8b68e',
      rock: 0x7c858c,
      crate: 0xb08048,
      leaf: 0x2f7a3e,
      trunk: 0x6b4423,
    },
    propStyle: 'pine',
    getHeight(x, z) {
      let h =
        Math.sin(x * 0.032) * Math.cos(z * 0.028) * 5.6 +
        Math.sin(x * 0.064 + 1.1) * 1.9 +
        Math.cos(z * 0.052 - 0.6) * 2.2 +
        Math.sin((x + z) * 0.024) * 2.4;
      h += Math.exp(-(x * x + z * z) / 1500) * 5.0;
      h = bowlRim(h, x, z, 130, 14);
      h = flattenBases(h, x, z, 1.5);
      return h + 3.0;
    },
  },

  alpine_peaks: {
    id: 'alpine_peaks',
    name: 'Alpine Peaks',
    description: 'Snowy twin ridges, dramatic mountain pass, and frosty valley flanks.',
    halfSize: 130,
    skyColor: 0xaad4f5,
    fogColor: 0xcfe4f5,
    fogNear: 85,
    fogFar: 245,
    hemiSky: 0xeff6ff,
    hemiGround: 0x64748b,
    sunColor: 0xf8fbff,
    sunIntensity: 1.4,
    waterLevel: null,
    colors: {
      low: '#6e8a99',
      mid: '#bfd3df',
      high: '#f1f5f9',
      path: '#94a3b8',
      rock: 0x52606d,
      crate: 0x8b6b4a,
      leaf: 0x1e4d3b,
      trunk: 0x4a3525,
    },
    propStyle: 'snow_pine',
    getHeight(x, z) {
      // Dramatic twin peaks flanking a winding central pass
      const passFactor = 1 - Math.exp(-(x * x) / 650) * 0.65;
      let h =
        (Math.abs(Math.sin(x * 0.026)) * 10.5 +
          Math.cos(z * 0.031) * 4.5 +
          Math.sin((x - z) * 0.04) * 3.0) *
        passFactor;
      // Central overlook knoll
      h += Math.exp(-((x * x + z * z) / 900)) * 5.5;
      h = bowlRim(h, x, z, 130, 18);
      h = flattenBases(h, x, z, 2.5);
      return h + 2.5;
    },
  },

  desert_dunes: {
    id: 'desert_dunes',
    name: 'Desert Dunes',
    description: 'Wide sweeping golden sand dunes & mesas — built for Jeeps and Choppers.',
    halfSize: 130,
    skyColor: 0xf5c98c,
    fogColor: 0xf3d4a2,
    fogNear: 100,
    fogFar: 260,
    hemiSky: 0xfff3d6,
    hemiGround: 0xb4783c,
    sunColor: 0xffebc2,
    sunIntensity: 1.48,
    waterLevel: null,
    colors: {
      low: '#c99352',
      mid: '#dfb06b',
      high: '#efd096',
      path: '#b57b42',
      rock: 0xa65d3f,
      crate: 0x9a6b3e,
      leaf: 0x4d8c3a,
      trunk: 0x7c5432,
    },
    propStyle: 'desert',
    getHeight(x, z) {
      // Smooth sweeping wind-carved sand dunes
      let h =
        Math.sin(x * 0.028 + Math.sin(z * 0.022) * 1.4) * 5.2 +
        Math.cos(z * 0.036 + x * 0.014) * 3.4 +
        Math.sin(x * 0.055) * 1.2;
      h = bowlRim(h, x, z, 130, 13);
      h = flattenBases(h, x, z, 1.0);
      return h + 4.0;
    },
  },

  lagoon_islands: {
    id: 'lagoon_islands',
    name: 'Lagoon Islands',
    description: 'Tropical hills and shallow turquoise water crossings linking twin fortresses.',
    halfSize: 130,
    skyColor: 0x62c2f5,
    fogColor: 0x8fd6f7,
    fogNear: 95,
    fogFar: 255,
    hemiSky: 0xd8f3ff,
    hemiGround: 0x3b8a68,
    sunColor: 0xfff9e6,
    sunIntensity: 1.42,
    waterLevel: 2.35,
    colors: {
      low: '#dfd199', // warm beach sand
      mid: '#5fb865', // lush island grass
      high: '#8ad46e',
      path: '#e6d69c',
      rock: 0x6f7e85,
      crate: 0xb5834b,
      leaf: 0x2f9e44,
      trunk: 0x7d5738,
    },
    propStyle: 'palm',
    getHeight(x, z) {
      // Twin base islands + central island + two flank sandbars across shallow turquoise water
      const islandBlue = Math.exp(-((x * x) / 1700 + ((z + 82) * (z + 82)) / 1400)) * 7.5;
      const islandRed = Math.exp(-((x * x) / 1700 + ((z - 82) * (z - 82)) / 1400)) * 7.5;
      const centerIsle = Math.exp(-((x * x + z * z) / 1400)) * 8.2;
      const flankL = Math.exp(-(((x + 56) * (x + 56)) / 800 + (z * z) / 2600)) * 5.2;
      const flankR = Math.exp(-(((x - 56) * (x - 56)) / 800 + (z * z) / 2600)) * 5.2;
      const bridgeCenter = Math.exp(-(x * x) / 260) * 2.7;

      let h =
        1.1 +
        islandBlue +
        islandRed +
        centerIsle +
        flankL +
        flankR +
        bridgeCenter +
        Math.sin(x * 0.05) * Math.cos(z * 0.045) * 1.1;

      h = bowlRim(h, x, z, 130, 8);
      h = flattenBases(h, x, z, 4.6);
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
