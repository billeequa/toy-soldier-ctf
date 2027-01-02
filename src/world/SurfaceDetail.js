import * as THREE from '#three';
import { detailTile, dropReliefs, dominantUv, fractal, finishRandom, packRelief, surfaceQuality, surfaceUniforms, tileNoise } from './SurfaceFinish.js';

// Physically based surface detail for every standard material in the game.
//
// Props, vehicles, weapons and uniforms have no useful texture coordinates, so
// the detail is projected along the strongest axis of each face, in metres and
// fixed to the object. One array texture holds every kind of surface. A texel is
// (slope x, slope y, wear, tone): the slopes tilt the normal, wear marks the
// scratches and chips, and tone varies roughness and grime.
const SIZE = 512;
const KINDS = ['paint', 'metal', 'cloth', 'polymer', 'wood', 'leather'];
const METRES = [1.7, .8, .42, .6, 1.3, .45];
const LAMP = 7;
const layerOf = kind => KINDS.indexOf(kind);

const ease = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Fine straight scratches, drawn into a wrapping tile.
function scratches(into, count, seed, { length, strength, drift = Math.PI }) {
  const random = finishRandom(seed);
  for (let i = 0; i < count; i++) {
    let x = random() * SIZE, y = random() * SIZE;
    const angle = (random() - .5) * drift, steps = length * (.25 + random() * random());
    const depth = strength * (.35 + random() * .65), bend = (random() - .5) * .006;
    for (let s = 0; s < steps; s++) {
      const a = angle + bend * s, fade = Math.sin(s / steps * Math.PI);
      x += Math.cos(a); y += Math.sin(a);
      const at = ((y | 0) & SIZE - 1) * SIZE + ((x | 0) & SIZE - 1);
      into[at] = Math.max(into[at], depth * fade);
    }
  }
}

// Each kind returns [height, wear, tone] for one texel; heights are in texels.
const DRAW = {
  paint: lines => (u, v, i) => {
    // Chips gather where the paint has already started to lift.
    const lifted = fractal(u, v, 4, 2, 15), chip = ease(.20, .24, fractal(u, v, 34, 3, 91) * .85 + lifted * .32);
    const streak = fractal(u, v * .25, 12, 2, 36);
    return [fractal(u, v, 5, 2, 7) * 2.2 + (tileNoise(u, v, 128, 4) - .5) * .28 - chip * .9 - lines[i] * .7,
      Math.max(chip, lines[i]), .5 + streak * .55 + lifted * .5];
  },
  metal: lines => (u, v, i) => {
    const brushed = tileNoise(u * .25, v, 256, 12) - .5, smudge = fractal(u, v, 5, 3, 44);
    return [brushed * .34 - lines[i] * .9, lines[i], .5 + smudge * .9 + brushed * .18];
  },
  cloth: () => (u, v) => {
    // Plain weave: warp and weft threads pass over each other in turn.
    const x = u * 96, y = v * 96, over = (Math.floor(x) + Math.floor(y)) & 1;
    const across = Math.sin((over ? x : y) % 1 * Math.PI), along = Math.sin((over ? y : x) % 1 * Math.PI);
    const fold = fractal(u, v, 3, 3, 52);
    return [across * (.55 + along * .45) * .85 + fold * 7, 0, .5 + fold * .8 + (across - .6) * .3];
  },
  polymer: lines => (u, v, i) => {
    const pebble = fractal(u, v, 90, 2, 29);
    return [pebble * 1.1 - lines[i] * .5, lines[i] * .8, .5 + fractal(u, v, 4, 3, 8) * .6 + pebble * .7];
  },
  wood: lines => (u, v, i) => {
    const warp = fractal(u, v, 3, 2, 18), ring = Math.sin((v * 9 + warp * 3.4) * Math.PI * 2);
    const fibre = tileNoise(u * .125, v, 256, 33) - .5;
    return [ring * .22 + fibre * 1.3 - lines[i], lines[i] * .6, .5 + ring * .12 + fibre * .5 + warp * .4];
  },
  leather: lines => (u, v, i) => {
    const crease = Math.abs(fractal(u, v, 20, 2, 64)), fold = Math.abs(fractal(u, v, 5, 2, 31));
    return [ease(0, .12, crease) * .9 + ease(0, .07, fold) * 1.2, lines[i] * .5, .5 + fractal(u, v, 5, 2, 9) * .7];
  },
};
const LINES = {
  paint: [210, 11, { length: 90, strength: .75, drift: 1.1 }],
  metal: [520, 23, { length: 120, strength: .75, drift: .5 }],
  polymer: [130, 37, { length: 40, strength: .6 }],
  wood: [60, 41, { length: 60, strength: .6, drift: .3 }],
  leather: [90, 53, { length: 26, strength: .7 }],
};

export function detailTexture() {
  const data = new Uint8Array(SIZE * SIZE * 4 * KINDS.length);
  const height = new Float32Array(SIZE * SIZE), texel = new Float32Array(SIZE * SIZE * 2);
  KINDS.forEach((kind, layer) => {
    const lines = new Float32Array(SIZE * SIZE);
    if (LINES[kind]) scratches(lines, ...LINES[kind]);
    const draw = DRAW[kind](lines);
    for (let y = 0, i = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++, i++) {
      const [h, wear, tone] = draw(x / SIZE, y / SIZE, i);
      height[i] = h;
      texel[i * 2] = wear;
      texel[i * 2 + 1] = tone;
    }
    packRelief(height, SIZE, .55, data, layer * SIZE * SIZE * 4, (i, out, at) => {
      out[at] = texel[i * 2] * 255;
      out[at + 1] = Math.min(1, Math.max(0, texel[i * 2 + 1])) * 255;
    });
  });
  const texture = new THREE.DataArrayTexture(data, SIZE, SIZE, KINDS.length);
  texture.format = THREE.RGBAFormat;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

detailTile.make = detailTexture;

const shade = color => color.r * .2126 + color.g * .7152 + color.b * .0722;

/**
 * What a material is made of: [roughness, metalness, wear, layer]. Builders can
 * name it in `userData.surface`; otherwise the base values say enough. Paint is
 * never metallic itself. Only the steel under a chip is.
 */
export function surfaceOf(material) {
  // Lamps keep their flat color when they are baked in with painted parts.
  if (material.isMeshBasicMaterial) return [1, 0, 0, LAMP];
  const { roughness, metalness, color, map, userData } = material;
  let kind = userData.surface;
  if (!kind) {
    if (roughness < .2 && metalness < .88) kind = 'glass';
    else if (metalness >= .6 && !map) kind = 'metal';
    else if (metalness >= .14) kind = 'paint';
    else kind = roughness < .7 ? 'paint' : 'polymer';
  }
  if (kind === 'glass') return [roughness, metalness, 0, layerOf('polymer')];
  const wear = userData.wear ?? (kind === 'paint' ? .5 : .7);
  if (kind === 'metal') {
    // Blued and blackened steel reflects less than bare steel.
    const bare = Math.min(1, shade(color) / .16);
    return [Math.max(.24, roughness), .55 + .4 * bare, wear, 1];
  }
  if (kind === 'paint') return [Math.min(.8, Math.max(.36, roughness + metalness * .22)), 0, wear, 0];
  return [roughness, 0, wear, layerOf(kind)];
}

const VERTEX_DECLARE = `
  varying vec3 vSurfaceAt, vSurfaceFace, vSurfaceX, vSurfaceY;
  #ifdef BAKED_SURFACE
    attribute vec4 surface;
    varying vec4 vSurface;
  #endif`;
const VERTEX = `
  mat4 surfaceModel = modelMatrix;
  #ifdef USE_INSTANCING
    surfaceModel = surfaceModel * instanceMatrix;
  #endif
  #ifdef USE_SKINNING
    surfaceModel = surfaceModel * boneMatX;
  #endif
  vec3 surfaceSize = vec3(length(surfaceModel[0].xyz), length(surfaceModel[1].xyz), length(surfaceModel[2].xyz));
  vSurfaceAt = position * surfaceSize;
  vSurfaceFace = normal / max(surfaceSize, vec3(.0001));
  vSurfaceX = mat3(viewMatrix) * (surfaceModel[0].xyz / max(surfaceSize.x, .0001));
  vSurfaceY = mat3(viewMatrix) * (surfaceModel[1].xyz / max(surfaceSize.y, .0001));
  #ifdef BAKED_SURFACE
    vSurface = surface;
  #endif`;
const FRAGMENT_DECLARE = `
  varying vec3 vSurfaceAt, vSurfaceFace, vSurfaceX, vSurfaceY;
  #ifdef BAKED_SURFACE
    varying vec4 vSurface;
  #else
    uniform vec4 surfaceLook;
  #endif
  uniform mediump sampler2DArray surfaceDetail;
  uniform float surfaceWet;
  uniform vec3 surfaceDust;
  const float SURFACE_METRES[6] = float[6](${METRES.map(n => (1 / n).toFixed(4)).join(', ')});`;
// Runs once the base color and the smooth normal are known.
const FRAGMENT = `
  {
    #ifdef BAKED_SURFACE
      vec4 look = vec4(vSurface.xyz, floor(vSurface.w * 255. + .5));
    #else
      vec4 look = surfaceLook;
    #endif
    roughnessFactor = look.x;
    metalnessFactor = look.y;
    float upward = dot(normal, viewMatrix[1].xyz);
    float range = vViewPosition.z;
    int layer = int(look.w);
    bool lamp = layer == 7;
    if (lamp) { layer = 1; totalEmissiveRadiance += diffuseColor.rgb; diffuseColor.rgb = vec3(0.); }
    vec3 at = vSurfaceAt * SURFACE_METRES[layer];
    vec3 atX = dFdx(at), atY = dFdy(at);
    float near = 1. - smoothstep(26., 48., range);
    float tone = .5, wear = 0.;
    if (near > 0. && look.z > 0.) {
      vec3 face = abs(vSurfaceFace), surfaceZ = cross(vSurfaceX, vSurfaceY);
      vec3 t, b;
      vec2 uv, dx, dy;
      ${dominantUv('face', 'at', 'atX', 'atY', ['vSurfaceX', 'vSurfaceY', 'surfaceZ'])}
      vec4 micro = textureGrad(surfaceDetail, vec3(uv, float(layer)), dx, dy);
      tone = mix(.5, micro.a, near);
      #if SURFACE_DETAIL > 1
        // A second, wider look at the same tile hides its repeats.
        vec4 wide = textureGrad(surfaceDetail, vec3(uv.yx * .23 + .41, float(layer)), dx.yx * .23, dy.yx * .23);
        tone = mix(tone, tone * wide.a * 2., .6 * near);
        micro.b *= smoothstep(.25, .62, wide.a + look.z * .25);
      #endif
      // Around a cockpit camera a chip would be as big as the window frame.
      wear = micro.b * look.z * near * smoothstep(.7, 2.4, range);
      vec2 tilt = (micro.rg * 2. - 1.) * near;
      normal = normalize(normal + (t * tilt.x + b * tilt.y) * (layer == 2 ? .75 : .55));
    }
    if (layer == 0) {
      // Chips and deep scratches go through the paint to dull steel.
      float bare = smoothstep(.22, .5, wear);
      diffuseColor.rgb = mix(diffuseColor.rgb * (.78 + tone * .44), vec3(.30, .285, .27), bare);
      metalnessFactor = bare * .85;
      roughnessFactor = mix(roughnessFactor + (tone - .5) * .5, .42, bare);
    } else if (layer == 1) {
      diffuseColor.rgb *= 1. + wear * .9;
      roughnessFactor += (tone - .5) * .5 - wear * .1;
    } else {
      diffuseColor.rgb *= .80 + tone * .40 + wear * .5;
      roughnessFactor += (tone - .5) * .22 - wear * .1;
    }
    // Dust from this map settles on whatever faces the sky; rain washes it off.
    if (layer != 2 && look.z > 0.) {
      // On big flat slabs an uneven coat would show where the tile repeats.
      float dust = smoothstep(.45, .98, upward) * (layer == 3 ? .5 : smoothstep(.1, 1., tone)) * .30 * (1. - surfaceWet);
      diffuseColor.rgb = mix(diffuseColor.rgb, surfaceDust, dust);
      metalnessFactor *= 1. - dust;
      roughnessFactor = mix(roughnessFactor, .95, dust);
    }
    // A film of water smooths everything. Cloth also soaks it up and darkens.
    float film = surfaceWet * (.35 + .65 * smoothstep(-.2, .7, upward));
    diffuseColor.rgb *= 1. - film * (layer == 2 ? .28 : layer == 1 ? 0. : .12);
    roughnessFactor = clamp(roughnessFactor * (1. - film * (layer == 2 ? .22 : .5)), .06, 1.);
  }`;

export function applySurface(material, shader) {
  const [roughness, metalness, wear, layer] = surfaceOf(material);
  surfaceUniforms.surfaceDetail.value ??= detailTexture();
  Object.assign(shader.uniforms, surfaceUniforms, { surfaceLook: { value: new THREE.Vector4(roughness, metalness, wear, layer) } });
  const defines = `#define SURFACE_DETAIL ${surfaceQuality.level}\n${material.userData.bakedSurface ? '#define BAKED_SURFACE\n' : ''}`;
  shader.vertexShader = defines + shader.vertexShader
    .replace('#include <common>', `#include <common>${VERTEX_DECLARE}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX}`);
  shader.fragmentShader = defines + shader.fragmentShader
    .replace('#include <common>', `#include <common>${FRAGMENT_DECLARE}`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${FRAGMENT}`);
}

const hasSurface = material => surfaceQuality.level > 0 && !material.transparent && !material.alphaTest && material.userData.surface !== 'none';

/**
 * Give every standard material the surface detail. Materials with their own
 * shader code (walls, rock, ground, leaves) replace these two hooks and keep it.
 */
export function installSurfaceDetail() {
  const { prototype } = THREE.MeshStandardMaterial;
  const compile = prototype.onBeforeCompile = function (shader) { if (hasSurface(this)) applySurface(this, shader); };
  prototype.customProgramCacheKey = function () {
    if (this.onBeforeCompile !== compile) return this.onBeforeCompile.toString();
    return hasSurface(this) ? `surface ${surfaceQuality.level} ${this.userData.bakedSurface ? 1 : 0}` : `plain ${surfaceQuality.level}`;
  };
}

/** Recompile what the scene uses after the quality changes. */
export function setSurfaceQuality(level, roots) {
  if (surfaceQuality.level === level) return;
  surfaceQuality.level = level;
  if (!level) dropReliefs();
  for (const root of roots) root.traverse(node => {
    for (const material of [node.material].flat()) if (material) material.needsUpdate = true;
  });
}
