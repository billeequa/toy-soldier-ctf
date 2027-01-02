import * as THREE from '#three';

/** Shared by every surface: the detail tiles, the weather and the dust of the map. */
export const surfaceUniforms = {
  surfaceDetail: { value: null },
  surfaceWet: { value: 0 },
  surfaceDust: { value: new THREE.Color(0x7d6a4c) },
};
// 0 draws flat materials, 1 adds normals and wear, 2 also hides the tile repeats.
export const surfaceQuality = { level: 2 };

const surfaces = new Map();
const surfaceBumps = new Map();

export function finishCanvas(width, height, draw, color = true) {
  // The simulation retains Three.js transforms and geometry for gameplay, but
  // a Node process has no canvas. A neutral one-pixel texture keeps materials
  // usable without running any drawing callbacks or requiring DOM shims.
  let texture;
  if (typeof document === 'undefined') {
    texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    texture.needsUpdate = true;
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    draw(canvas.getContext('2d'), width, height);
    texture = new THREE.CanvasTexture(canvas);
  }
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function finishRandom(seed) {
  return () => {
    seed = Math.imul(1664525, seed) + 1013904223 | 0;
    return (seed >>> 0) / 4294967296;
  };
}

// Seamless value noise: lattice coordinates wrap at the tile edge.
const LATTICE = new Float32Array(4096);
{
  const random = finishRandom(77123);
  for (let i = 0; i < LATTICE.length; i++) LATTICE[i] = random();
}
const lattice = (x, y, period, seed) => {
  x = (x % period + period) % period;
  y = (y % period + period) % period;
  return LATTICE[(x * 73 + y * 179 + seed * 311 + (x * y) * 7) & 4095];
};
export function tileNoise(u, v, period, seed) {
  const x = u * period, y = v * period;
  const i = Math.floor(x), j = Math.floor(y);
  let fx = x - i, fy = y - j;
  fx *= fx * (3 - 2 * fx);
  fy *= fy * (3 - 2 * fy);
  const a = lattice(i, j, period, seed), b = lattice(i + 1, j, period, seed);
  const c = lattice(i, j + 1, period, seed), d = lattice(i + 1, j + 1, period, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export function fractal(u, v, period, octaves, seed) {
  let sum = 0, amplitude = .5, total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, period << i, seed + i * 13) * amplitude;
    total += amplitude;
    amplitude *= .55;
  }
  return sum / total - .5;
}
const ease = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const joint = (value, width) => ease(0, width, Math.min(value, 1 - value));

// Each surface returns relief around zero plus a flat tone. Color and bump
// maps share the relief, so painted joints and lit joints always agree.
const RELIEF = {
  loam(u, v) {
    const clods = fractal(u, v, 14, 4, 3);
    const grit = tileNoise(u, v, 150, 9) - .5;
    return [clods * .62 + grit * .12, fractal(u, v, 4, 2, 21) * .16];
  },
  coral(u, v) { return RELIEF.loam(u, v); },
  sand(u, v) {
    const drift = fractal(u, v, 3, 2, 5);
    const ripple = Math.sin((v * 26 + drift * 2.6 + Math.sin(u * Math.PI * 4) * .35) * Math.PI * 2);
    return [ripple * .036 + (tileNoise(u, v, 190, 7) - .5) * .13, drift * .15];
  },
  salt(u, v) {
    const crust = fractal(u, v, 9, 4, 44), vein = Math.abs(fractal(u, v, 5, 3, 71));
    return [crust * .34 + (tileNoise(u, v, 200, 3) - .5) * .16, (1 - ease(0, .05, vein)) * .16 + fractal(u, v, 3, 2, 8) * .2];
  },
  snow(u, v) {
    const crust = fractal(u, v, 7, 3, 8);
    return [crust * .26 + (tileNoise(u, v, 170, 2) - .5) * .05, crust * .05];
  },
  stone(u, v) {
    const warp = fractal(u, v, 4, 3, 17);
    const crack = Math.abs(fractal(u + warp * .16, v, 6, 3, 31));
    const strata = Math.sin((v * 9 + warp * 3.2) * Math.PI * 2);
    return [fractal(u, v, 12, 4, 23) * .5 + strata * .07 - (1 - ease(0, .045, crack)) * .15, warp * .16];
  },
  leaf(u, v) {
    // Overlapping leaf clusters rather than drawn strokes.
    const clusters = fractal(u, v, 18, 3, 41);
    return [clusters * .95 + (tileNoise(u, v, 96, 5) - .5) * .28, fractal(u, v, 5, 2, 12) * .22];
  },
  boards(u, v) {
    const row = Math.floor(v * 8), across = v * 8 - row;
    const offset = lattice(row, 3, 8, 1), butt = (u + offset) % 1 * 2;
    const grain = fractal(u * 1, v, 3, 1, row * 5) * .1 + tileNoise(u, v * 9 % 1, 11, row) * .05
      + (tileNoise(u * .14 + row * .3, v, 128, 6) - .5) * .19;
    const gap = Math.min(joint(across, .055), joint(butt - Math.floor(butt), .008));
    return [grain - (1 - gap) * .5, (lattice(row, Math.floor(butt), 8, 2) - .5) * .17];
  },
  corrugated(u, v) {
    const rib = Math.sin(u * Math.PI * 2 * 14);
    const sheet = joint(u * 4 % 1, .012) * joint(v * 2 % 1, .012);
    return [rib * .16 - (1 - sheet) * .2, fractal(u, v, 5, 3, 14) * .15 + fractal(u, v * .25, 16, 1, 6) * .07];
  },
  masonry(u, v) {
    const row = Math.floor(v * 16), x = u * 8 + (row % 2) * .5, column = Math.floor(x) % 8;
    const mortar = Math.min(joint(v * 16 - row, .11), joint(x - Math.floor(x), .055));
    return [fractal(u, v, 32, 2, 4) * .2 * mortar - (1 - mortar) * .23,
      (lattice(column, row, 16, 9) - .5) * .17 + fractal(u, v, 3, 2, 19) * .12];
  },
  apron(u, v) {
    const slab = Math.min(joint(u * 2 % 1, .012), joint(v * 2 % 1, .012));
    const tone = lattice(Math.floor(u * 2), Math.floor(v * 2), 4, 3) - .5;
    return [(tileNoise(u, v, 180, 8) - .5) * .08 - (1 - slab) * .34,
      tone * .07 + fractal(u, v, 4, 4, 27) * .22];
  },
  concrete(u, v) {
    const crack = Math.abs(fractal(u, v, 3, 4, 57));
    return [(tileNoise(u, v, 120, 8) - .5) * .09 - (1 - ease(0, .008, crack)) * .2, fractal(u, v, 4, 4, 33) * .26];
  },
  // Painted steel plate: shallow dents, rust runs and bare scuffs.
  plate(u, v) {
    const rust = ease(.14, .3, fractal(u, v, 7, 4, 83)), run = fractal(u, v * .25, 16, 2, 29);
    return [fractal(u, v, 5, 2, 13) * .22 - rust * .1 + (tileNoise(u, v, 150, 4) - .5) * .05, run * .16 - rust * .2 + fractal(u, v, 3, 2, 39) * .12];
  },
  // Kept-up ship plate: soft dents and faint streaks under fresh paint, no rust.
  naval(u, v) {
    const dent = fractal(u, v, 4, 2, 13), run = fractal(u, v * .25, 16, 2, 29);
    return [dent * .24 + (tileNoise(u, v, 150, 4) - .5) * .04, run * .07 + fractal(u, v, 3, 2, 39) * .09];
  },
  // Lapped weatherboard: each board leans out over the one below it.
  clapboard(u, v) {
    const row = Math.floor(v * 8), a = v * 8 - row, butt = (u + lattice(row, 3, 8, 5)) % 1;
    const grain = (tileNoise(u * .25 + row * .3, v, 128, 6) - .5) * .09 + fractal(u, v, 24, 2, 31) * .06;
    const peel = ease(.27, .36, fractal(u, v * .6, 11, 4, 47));
    return [(1 - a) * .2 - (1 - ease(0, .09, 1 - a)) * .42 + grain - (1 - joint(butt, .006)) * .25 - peel * .05,
      (lattice(row, 1, 8, 2) - .5) * .07 - peel * .22 + fractal(u, v, 3, 3, 19) * .1];
  },
  shingle(u, v) {
    const row = Math.floor(v * 8), a = v * 8 - row, x = u * 14 + lattice(row, 5, 8, 3), column = Math.floor(x) % 14;
    const edge = joint(x - Math.floor(x), .07), drop = lattice(column, row, 14, 12) * .12;
    return [(1 - a) * .2 - (1 - ease(0, .12 + drop, 1 - a)) * .4 - (1 - edge) * .28 + (tileNoise(u, v * .2, 180, 6) - .5) * .14,
      (lattice(column, row, 14, 9) - .5) * .34 + fractal(u, v, 3, 3, 27) * .2];
  },
  // Half-round clay tiles in courses, lichen in the hollows.
  pantile(u, v) {
    const row = Math.floor(v * 6), a = v * 6 - row, x = u * 10, column = Math.floor(x), round = Math.sin((x - column) * Math.PI);
    return [Math.sqrt(Math.max(0, round)) * .42 - .25 + (1 - a) * .1 - (1 - ease(0, .1, 1 - a)) * .25,
      (lattice(column, row, 10, 9) - .5) * .26 + fractal(u, v, 4, 3, 27) * .22];
  },
  thatch(u, v) {
    const straw = tileNoise(u, v * .09, 210, 6) - .5, clump = fractal(u, v * .3, 22, 3, 15), a = v * 3 % 1;
    return [straw * .4 + clump * .4 - (1 - ease(0, .08, 1 - a)) * .3, clump * .3 + fractal(u, v, 4, 2, 3) * .2];
  },
  plaster(u, v) {
    const crack = Math.abs(fractal(u, v, 4, 4, 57)), worn = ease(.25, .31, fractal(u, v, 5, 4, 88));
    return [fractal(u, v, 24, 3, 8) * .16 + (tileNoise(u, v, 200, 3) - .5) * .05 - (1 - ease(0, .007, crack)) * .16 - worn * .16,
      fractal(u, v, 3, 4, 33) * .24 - worn * .14];
  },
  // Board-marked concrete: the grain of the formwork, tie holes and stains.
  cast(u, v) {
    const row = Math.floor(v * 10), gap = joint(v * 10 - row, .05), step = (lattice(row, 2, 10, 4) - .5) * .09;
    const tie = Math.hypot(Math.abs(u * 3 % 1 - .5) / 3, Math.abs(v * 2 % 1 - .5) / 2), run = fractal(u, v * .2, 14, 3, 29);
    return [step + (tileNoise(u * .2, v, 150, 6) - .5) * .09 - (1 - gap) * .1 - (1 - ease(.006, .01, tie)) * .4, run * .2 + fractal(u, v, 3, 3, 19) * .2];
  },
  // Field stones bedded in mortar.
  rubble(u, v) {
    const x = u * 6, y = v * 9, i = Math.floor(x), j = Math.floor(y);
    let near = 9, next = 9, tone = 0;
    for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
      const p = (a + 12) % 6, q = (b + 18) % 9;
      const d = Math.hypot(a + .5 + (LATTICE[p * 31 + q * 57] - .5) * .7 - x, b + .5 + (LATTICE[p * 91 + q * 23 + 400] - .5) * .6 - y);
      if (d < near) { next = near; near = d; tone = LATTICE[p * 17 + q * 71 + 900]; } else if (d < next) next = d;
    }
    const bed = ease(.03, .2, next - near);
    return [bed * .34 - .22 + fractal(u, v, 24, 3, 8) * .2 * bed, (tone - .5) * .24 * bed + fractal(u, v, 3, 3, 5) * .2];
  },
  logs(u, v) {
    const row = Math.floor(v * 4), a = v * 4 - row, check = Math.abs(fractal(u * .5, v, 12, 2, row * 7));
    return [Math.sqrt(Math.max(0, 1 - (a * 2 - 1) ** 2)) * .6 - .4 + (tileNoise(u * .2, v, 128, 6) - .5) * .12 - (1 - ease(0, .02, check)) * .1,
      (lattice(row, 1, 4, 2) - .5) * .12 + fractal(u, v, 4, 3, 9) * .2];
  },
  bark(u, v) {
    const ridge = Math.abs(fractal(u, v * .5, 9, 2, 61) + fractal(u, v, 6, 2, 3) * .4);
    return [ease(0, .2, ridge) * .5 - .3 + (tileNoise(u, v, 60, 2) - .5) * .12, fractal(u, v, 3, 2, 7) * .15];
  },
};

// Color and normal tiles are drawn from one evaluation of the surface.
const reliefs = new Map();
function reliefField(kind, size) {
  const id = `${kind}/${size}`;
  if (reliefs.has(id)) return reliefs.get(id);
  const relief = RELIEF[kind] ?? RELIEF.loam, height = new Float32Array(size * size), tone = new Float32Array(size * size);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) [height[i], tone[i]] = relief(x / size, y / size);
  const field = { height, tone };
  reliefs.set(id, field);
  return field;
}

function reliefCanvas(kind, size, shade, color, keep = false) {
  const texture = finishCanvas(size, size, ctx => {
    const image = ctx.createImageData(size, size), { height, tone } = reliefField(kind, size);
    for (let i = 0; i < height.length; i++) {
      shade([height[i], tone[i]], image.data, i * 4);
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }, color);
  if (!keep) reliefs.delete(`${kind}/${size}`);
  return texture;
}

/** Write a height field as slopes, which is how much each texel tilts the normal. */
export function packRelief(height, size, gain, out, start, rest) {
  const last = size - 1, pack = n => Math.round(127.5 + 127.5 * Math.min(1, Math.max(-1, n)));
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const row = y * size, at = start + i * 4;
    out[at] = pack((height[row + (x - 1 & last)] - height[row + (x + 1 & last)]) * gain);
    out[at + 1] = pack((height[(y - 1 & last) * size + x] - height[(y + 1 & last) * size + x]) * gain);
    rest(i, out, at + 2);
  }
}

// Steep joints and soft drifts need different gains to read at the same depth.
const DEPTH = { clapboard: 3.4, shingle: 3.4, pantile: 4.5, thatch: 3, plaster: 4, cast: 4, rubble: 4, logs: 4.5, boards: 3.2, masonry: 3.6, corrugated: 5, apron: 3, concrete: 4, plate: 5, naval: 5, stone: 4.6, bark: 3.4, sand: 4, snow: 5, salt: 4, loam: 3.6, coral: 3.6, leaf: 2 };
const normals = new Map();
/** The normal map of a surface: (slope x, slope y, roughness change, hollows). */
export function surfaceNormal(kind) {
  if (normals.has(kind)) return normals.get(kind);
  let texture;
  if (typeof document === 'undefined') texture = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  else {
    const size = 512, { height, tone } = reliefField(kind, size), data = new Uint8Array(size * size * 4);
    packRelief(height, size, DEPTH[kind] ?? 3.6, data, 0, (i, out, at) => {
      out[at] = Math.min(255, Math.max(0, 128 - height[i] * 150 - tone[i] * 260));
      out[at + 1] = Math.min(255, Math.max(90, 255 + height[i] * (kind === 'sand' || kind === 'snow' ? 150 : 380)));
    });
    texture = new THREE.DataTexture(data, size, size);
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = true;
    reliefs.delete(`${kind}/${size}`);
  }
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  normals.set(kind, texture);
  return texture;
}

const normalUniforms = new Map();
/**
 * The normal map of a surface as a uniform. Low detail never samples it, so it is
 * drawn when a shader that does is first compiled. All materials share the uniform,
 * so programs compiled earlier see the map too.
 */
export function normalUniform(kind) {
  if (!normalUniforms.has(kind)) normalUniforms.set(kind, { value: null });
  const uniform = normalUniforms.get(kind);
  if (surfaceQuality.level > 0) uniform.value ??= surfaceNormal(kind);
  return uniform;
}
/** Let go of height fields that were kept for normal maps nobody will draw. */
export const dropReliefs = () => reliefs.clear();

/**
 * GLSL that projects along the strongest axis of a face. It sets uv, its
 * derivatives dx and dy, and the directions t and b that uv runs along.
 */
export const dominantUv = (face, at, atX, atY, [x, y, z]) => `
      if (${face}.y > max(${face}.x, ${face}.z)) { uv = ${at}.xz; dx = ${atX}.xz; dy = ${atY}.xz; t = ${x}; b = ${z}; }
      else if (${face}.x > ${face}.z) { uv = ${at}.zy; dx = ${atX}.zy; dy = ${atY}.zy; t = ${z}; b = ${y}; }
      else { uv = ${at}.xy; dx = ${atX}.xy; dy = ${atY}.xy; t = ${x}; b = ${y}; }`;

// A tinted tile for materials whose base color lives in the texture.
export function reliefTexture(kind, [r, g, b], contrast = 1, size = 256) {
  return reliefCanvas(kind, size, ([height, tone], data, i) => {
    const value = 1 + (height * .8 + tone) * contrast;
    data[i] = r * value;
    data[i + 1] = g * value;
    data[i + 2] = b * value;
  }, true);
}

// Neutral tiles let the map and material colors carry the palette.
export function surfaceFinish(kind) {
  if (surfaces.has(kind)) return surfaces.get(kind);
  const texture = reliefCanvas(kind, 512, ([height, tone], data, i) => {
    const value = 230 * (1 + height * .62 + tone * .8);
    // Hollows hold slightly warmer dirt; raised edges catch cooler sky light.
    data[i] = value * (1 - height * .035);
    data[i + 1] = value;
    data[i + 2] = value * (1 + height * .06) - 4;
  }, true, surfaceQuality.level > 0 && !normals.has(kind));
  texture.anisotropy = 8;
  surfaces.set(kind, texture);
  return texture;
}

export function surfaceBump(kind) {
  if (surfaceBumps.has(kind)) return surfaceBumps.get(kind);
  const bump = reliefCanvas(kind, 256, ([height], data, i) => {
    data[i] = data[i + 1] = data[i + 2] = 128 + height * 190;
  }, false);
  bump.anisotropy = 4;
  surfaceBumps.set(kind, bump);
  return bump;
}

// Corrugated sheet and plate are painted steel; rust and scuffs show through.
// The wear tile that carries each surface up close, by layer.
const GRIT = { plate: 0, naval: 3, corrugated: 0, boards: 4, bark: 4, clapboard: 4, shingle: 4, logs: 4 };
/** The detail tiles are drawn by SurfaceDetail.js, which builds on this file. */
export const detailTile = { make: null };
const STEEL = new Set(['plate', 'corrugated']);

// Project at consistent scale through walls split into door and window sections.
// A `mapped` finish follows the uv attribute instead, measured in metres.
export function worldFinish(color, finish, meters, roughness = 0.87, reflectedLight = 0, cap = null, mapped = false) {
  const material = new THREE.MeshStandardMaterial({
    color, map: surfaceFinish(finish), emissive: color, emissiveIntensity: reflectedLight,
    roughness: STEEL.has(finish) ? Math.min(.62, roughness) : roughness,
  });
  const steel = STEEL.has(finish) ? 1 : 0;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.finishTile = { value: meters };
    shader.uniforms.finishCap = { value: new THREE.Color(cap ?? 0) };
    shader.uniforms.finishNormal = normalUniform(finish);
    shader.uniforms.finishSteel = { value: steel };
    if (surfaceQuality.level > 0) surfaceUniforms.surfaceDetail.value ??= detailTile.make?.();
    shader.uniforms.surfaceWet = surfaceUniforms.surfaceWet;
    shader.uniforms.surfaceDetail = surfaceUniforms.surfaceDetail;
    shader.uniforms.finishGrit = { value: GRIT[finish] ?? 3 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFinishPosition;\nvarying vec3 vFinishNormal;\nvarying vec2 vFinishUv;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${mapped ? 'vFinishUv = uv;' : 'vFinishUv = vec2(0.);'}
        vec4 finishPosition = vec4(position, 1.0);
        vec3 finishNormal = normal;
        #ifdef USE_INSTANCING
          finishPosition = instanceMatrix * finishPosition;
          finishNormal = mat3(instanceMatrix) * finishNormal;
        #endif
        vFinishPosition = (modelMatrix * finishPosition).xyz;
        vFinishNormal = mat3(modelMatrix) * finishNormal;
      `);
    shader.fragmentShader = `#define FINISH_NORMAL ${surfaceQuality.level}\n` + shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float finishTile, finishSteel, surfaceWet;
        uniform vec3 finishCap;
        uniform sampler2D finishNormal;
        uniform mediump sampler2DArray surfaceDetail;
        uniform float finishGrit;
        varying vec3 vFinishPosition;
        varying vec3 vFinishNormal;
        varying vec2 vFinishUv;`)
      .replace('#include <map_fragment>', `
        vec3 finishAt = vFinishPosition / finishTile, finishFace = abs(vFinishNormal);
        vec3 finishX = dFdx(finishAt), finishY = dFdy(finishAt), finishT, finishB;
        vec2 finishUv;
        {
          vec3 t, b;
          vec2 uv, dx, dy;
          ${mapped ? `uv = vFinishUv / finishTile; dx = dFdx(uv); dy = dFdy(uv);
          vec3 acrossX = dFdx(vViewPosition), acrossY = dFdy(vViewPosition), facet = cross(acrossX, acrossY);
          vec3 alongX = cross(acrossY, facet), alongY = cross(facet, acrossX);
          t = alongX * dx.x + alongY * dy.x; b = alongX * dx.y + alongY * dy.y;
          float reach = inversesqrt(max(max(dot(t, t), dot(b, b)), 1e-20)); t *= -reach; b *= -reach;`
    : dominantUv('finishFace', 'finishAt', 'finishX', 'finishY', ['viewMatrix[0].xyz', 'viewMatrix[1].xyz', 'viewMatrix[2].xyz'])}
          finishUv = uv; finishT = t; finishB = b;
          finishX.xy = dx; finishY.xy = dy;
        }
        vec4 finishGrain = textureGrad(map, finishUv, finishX.xy, finishY.xy);
        diffuseColor *= finishGrain;
      `)
      // Snow, moss or blown sand settles on upward faces.
      .replace('#include <color_fragment>', cap === null ? '#include <color_fragment>' : `#include <color_fragment>
        float finishCover = smoothstep(.45, .8, normalize(vFinishNormal).y + (finishGrain.g - .88) * .7);
        diffuseColor.rgb = mix(diffuseColor.rgb, finishCap * (.72 + finishGrain.g * .32), finishCover);`)
      .replace('#include <normal_fragment_maps>', `
        #if FINISH_NORMAL > 0
        {
          float finishNear = 1. - smoothstep(45., 90., vViewPosition.z);
          vec4 relief = textureGrad(finishNormal, finishUv, finishX.xy, finishY.xy);
          vec2 tilt = (relief.rg * 2. - 1.) * finishNear;
          ${cap === null ? '' : 'tilt *= 1. - finishCover * .7;'}
          #if FINISH_NORMAL > 1
            // Within arm's reach a finer tile takes over where this one blurs.
            float finishClose = 1. - smoothstep(7., 20., vViewPosition.z);
            if (finishClose > 0.) {
              vec4 grit = textureGrad(surfaceDetail, vec3(finishUv * finishTile * .9, finishGrit), finishX.xy * finishTile * .9, finishY.xy * finishTile * .9);
              tilt += (grit.rg * 2. - 1.) * finishClose * .8;
              diffuseColor.rgb *= mix(1., .74 + grit.a * .52, finishClose);
              roughnessFactor += (grit.a - .5) * .3 * finishClose;
            }
          #endif
          normal = normalize(normal + (finishT * tilt.x + finishB * tilt.y) * .8);
          roughnessFactor += (relief.b - .5) * .55;
          ${cap === null ? '' : 'roughnessFactor = mix(roughnessFactor, .93, finishCover); metalnessFactor *= 1. - finishCover;'}
          // Hollows hold shade and dirt.
          diffuseColor.rgb *= mix(1., relief.a, .55);
          // Rust eats through the paint where the plate is pitted.
          float rust = finishSteel * smoothstep(.60, .78, relief.b);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.17, .075, .035) * (.6 + finishGrain.g * .7), rust * .75);
          roughnessFactor = mix(roughnessFactor, .92, rust);
          metalnessFactor *= 1. - rust;
        }
        #endif
        float finishFilm = surfaceWet * (.25 + .75 * smoothstep(-.1, .8, vFinishNormal.y));
        diffuseColor.rgb *= 1. - finishFilm * .2 * (1. - finishSteel);
        roughnessFactor = clamp(roughnessFactor * (1. - finishFilm * .5), .08, 1.);`)
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance *= finishGrain.rgb;
        #ifdef USE_COLOR
          totalEmissiveRadiance *= vColor;
        #endif`);
  };
  material.customProgramCacheKey = () => `${mapped ? 'mapped ' : ''}${cap === null ? 'finish' : 'finish-cap'} ${surfaceQuality.level}`;
  return material;
}

export function fieldSign(title, detail, accent, width = 3.65) {
  const map = finishCanvas(512, 128, (ctx) => {
    ctx.fillStyle = '#233841';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 512, 13);
    ctx.strokeStyle = '#c4c9b77f';
    ctx.lineWidth = 2;
    ctx.strokeRect(8, 20, 496, 99);
    ctx.fillStyle = '#fff3d5';
    ctx.font = 'bold 41px sans-serif';
    ctx.fillText(title.toUpperCase(), 29, 66, 454);
    ctx.fillStyle = '#d8e9db';
    ctx.font = 'bold 21px monospace';
    ctx.fillText(detail.toUpperCase(), 30, 99, 452);
    const random = finishRandom(647 + title.length);
    for (let i = 0; i < 170; i++) {
      ctx.fillStyle = i % 2 ? '#d8c59f3b' : '#1d252b78';
      ctx.fillRect(12 + random() * 488, 4 + random() * 119, 1 + random() * 6, 1);
    }
  });
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const material = new THREE.MeshBasicMaterial({ map, color: 0xe8e5d6 });
  material.userData.ownedMap = true;
  return new THREE.Mesh(new THREE.PlaneGeometry(width, width / 4), material);
}
