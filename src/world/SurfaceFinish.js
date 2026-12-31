import * as THREE from '#three';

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
function tileNoise(u, v, period, seed) {
  const x = u * period, y = v * period;
  const i = Math.floor(x), j = Math.floor(y);
  let fx = x - i, fy = y - j;
  fx *= fx * (3 - 2 * fx);
  fy *= fy * (3 - 2 * fy);
  const a = lattice(i, j, period, seed), b = lattice(i + 1, j, period, seed);
  const c = lattice(i, j + 1, period, seed), d = lattice(i + 1, j + 1, period, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function fractal(u, v, period, octaves, seed) {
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
  bark(u, v) {
    const ridge = Math.abs(fractal(u, v * .5, 9, 2, 61) + fractal(u, v, 6, 2, 3) * .4);
    return [ease(0, .2, ridge) * .5 - .3 + (tileNoise(u, v, 60, 2) - .5) * .12, fractal(u, v, 3, 2, 7) * .15];
  },
};

function reliefCanvas(kind, size, shade, color) {
  const relief = RELIEF[kind] ?? RELIEF.loam;
  return finishCanvas(size, size, ctx => {
    const image = ctx.createImageData(size, size);
    for (let y = 0, i = 0; y < size; y++) {
      for (let x = 0; x < size; x++, i += 4) {
        shade(relief(x / size, y / size), image.data, i);
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }, color);
}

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
  }, true);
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

// Project at consistent scale through walls split into door and window sections.
export function worldFinish(color, finish, meters, roughness = 0.87, reflectedLight = 0, cap = null) {
  const material = new THREE.MeshStandardMaterial({
    color, map: surfaceFinish(finish), roughness, emissive: color, emissiveIntensity: reflectedLight,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.finishTile = { value: meters };
    shader.uniforms.finishCap = { value: new THREE.Color(cap ?? 0) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFinishPosition;\nvarying vec3 vFinishNormal;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 finishPosition = vec4(position, 1.0);
        vec3 finishNormal = normal;
        #ifdef USE_INSTANCING
          finishPosition = instanceMatrix * finishPosition;
          finishNormal = mat3(instanceMatrix) * finishNormal;
        #endif
        vFinishPosition = (modelMatrix * finishPosition).xyz;
        vFinishNormal = mat3(modelMatrix) * finishNormal;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float finishTile;\nuniform vec3 finishCap;\nvarying vec3 vFinishPosition;\nvarying vec3 vFinishNormal;')
      .replace('#include <map_fragment>', `
        vec3 p = vFinishPosition / finishTile;
        vec3 n = abs(vFinishNormal);
        vec2 finishUv = n.y > max(n.x, n.z) ? p.xz : (n.x > n.z ? p.zy : p.xy);
        vec4 finishGrain = texture2D(map, finishUv);
        diffuseColor *= finishGrain;
      `)
      // Snow, moss or blown sand settles on upward faces.
      .replace('#include <color_fragment>', cap === null ? '#include <color_fragment>' : `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, finishCap * (.72 + finishGrain.g * .32),
          smoothstep(.45, .8, normalize(vFinishNormal).y + (finishGrain.g - .88) * .7));`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= finishGrain.rgb;');
  };
  material.customProgramCacheKey = () => cap === null ? 'finish' : 'finish-cap';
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
