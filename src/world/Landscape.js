import * as THREE from '#three';
import { surfaceFinish, surfaceNormal, surfaceQuality, surfaceUniforms } from './SurfaceFinish.js';

// GPU landscape layers for the browser: sky, water, ground detail and grass.
// Gameplay continues to use the terrain height grid; nothing here is simulated.

export const NOISE = `
  float hash12(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float valueNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(hash12(i), hash12(i + vec2(1., 0.)), f.x),
      mix(hash12(i + vec2(0., 1.)), hash12(i + 1.), f.x), f.y);
  }`;

// One slow clock for cloud shadows and foliage sway.
export const airTime = { value: 0 };
export const CLOUD_SHADE = `
  float cloudShade(vec2 p) {
    p = p / 118. + airTime * vec2(.021, .009);
    return smoothstep(.40, .66, valueNoise(p) * .66 + valueNoise(p * 2.7 + 4.) * .34);
  }`;
export const cloudDepth = atmo => atmo.isNight || atmo.weatherIntensity > 1 ? 0 : .3;

export function skyMaterial(atmo, aurora = 0) {
  const warm = atmo.timeOfDay === 'dawn' || atmo.timeOfDay === 'dusk';
  const storm = atmo.weatherIntensity;
  const lit = atmo.isNight ? 0x33425e : warm ? 0xffc9a2 : storm >= 1 ? 0x98a5b1 : 0xffffff;
  const shade = atmo.isNight ? 0x121a29 : warm ? 0x77536a : storm >= 1 ? 0x54616e : 0x93a9bf;
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      zenith: { value: new THREE.Color(atmo.skyTop) },
      horizon: { value: new THREE.Color(atmo.skyHorizon) },
      fogTint: { value: new THREE.Color(atmo.fogColor) },
      sunDirection: { value: new THREE.Vector3(...atmo.sunPosition).normalize() },
      sunColor: { value: new THREE.Color(atmo.sunColor) },
      cloudLit: { value: new THREE.Color(lit) },
      cloudShade: { value: new THREE.Color(shade) },
      coverage: { value: atmo.weather === 'overcast' ? .98 : THREE.MathUtils.clamp(.33 - aurora * .3 + (atmo.cloudDensity - .6) * .3 + Math.max(0, storm - .82) * .34, .16, .86) },
      sunStrength: { value: storm >= 1.15 ? 0 : 1 - storm * .3 },
      night: { value: atmo.isNight ? 1 : 0 },
      aurora: { value: atmo.isNight ? Math.min(1, aurora * 2) : aurora },
    },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        gl_Position.z = gl_Position.w;
      }`,
    fragmentShader: `
      varying vec3 vDirection;
      uniform vec3 zenith, horizon, fogTint, sunDirection, sunColor, cloudLit, cloudShade;
      uniform float time, coverage, sunStrength, night, aurora;
      ${NOISE}
      float clouds(vec2 p) {
        float sum = 0., amplitude = .5;
        for (int i = 0; i < 5; i++) {
          sum += valueNoise(p) * amplitude;
          p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3;
          amplitude *= .5;
        }
        return sum;
      }
      void main() {
        vec3 d = normalize(vDirection);
        float up = max(d.y, 0.);
        vec3 color = mix(horizon, zenith, 1. - pow(1. - min(1., up * 1.25), 2.6));
        color = mix(fogTint, color, smoothstep(-.01, .16, d.y));
        float toward = max(0., dot(d, sunDirection));
        color += sunColor * sunStrength * (.22 * pow(toward, 9.) + .5 * pow(toward, 90.)) * mix(1., .28, night);

        if (night > .5 && d.y > .02) {
          vec3 cell = d * 170.;
          vec2 grid = vec2(cell.x + floor(cell.y) * 37., cell.z);
          float star = step(.9965, hash12(floor(grid)));
          color += star * vec3(.8, .88, 1.) * smoothstep(.5, .1, length(fract(grid) - .5)) * smoothstep(.02, .3, d.y);
        }
        color += sunColor * sunStrength * mix(9., 2.2, night) * smoothstep(.99955, .99975, toward);

        if (aurora > 0. && d.y > .04) {
          // Hanging curtains: thin bent sheets with fine vertical rays.
          vec2 q = d.xz / (d.y + .22);
          float bend = valueNoise(q * .7 + time * .012) * 2.4;
          for (int i = 0; i < 2; i++) {
            float sheet = 1. - abs(fract(q.y * .34 + bend * .42 + float(i) * .47) * 2. - 1.);
            float rays = .45 + .55 * valueNoise(vec2(q.x * 9. + bend * 5., time * .22 + float(i) * 9.));
            float glow = pow(sheet, 9.) * rays * smoothstep(.04, .2, d.y) * smoothstep(.95, .35, d.y);
            color += aurora * glow * mix(vec3(.10, 1.05, .52), vec3(.48, .22, .95), smoothstep(.18, .62, d.y)) * .85;
          }
        }
        if (d.y > .015) {
          vec2 p = d.xz / (d.y + .16) * 1.55 + time * vec2(.0065, .0028);
          float n = clouds(p);
          float edge = 1. - coverage;
          float body = smoothstep(edge * .62 + .1, edge * .62 + .34, n);
          float sunward = clouds(p + sunDirection.xz * .16);
          float light = clamp(.62 + (n - sunward) * 3.4, 0., 1.);
          vec3 cloud = mix(cloudShade, cloudLit * 1.12, light);
          cloud += sunColor * sunStrength * pow(toward, 14.) * (1. - body) * 1.1;
          color = mix(color, cloud, body * smoothstep(.015, .17, d.y) * .94);
        }
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Heights and ground color/grass cover, sampled by the water and the grass. */
export function landscapeMaps(heights, colors, cover, stride) {
  const height = new Uint16Array(stride * stride);
  const tint = new Uint8Array(stride * stride * 4);
  for (let i = 0; i < height.length; i++) {
    height[i] = THREE.DataUtils.toHalfFloat(heights[i]);
    for (let c = 0; c < 3; c++) tint[i * 4 + c] = Math.round(Math.sqrt(THREE.MathUtils.clamp(colors[i * 3 + c], 0, 1)) * 255);
    tint[i * 4 + 3] = Math.round(THREE.MathUtils.clamp(cover[i], 0, 1) * 255);
  }
  const heightMap = new THREE.DataTexture(height, stride, stride, THREE.RedFormat, THREE.HalfFloatType);
  const tintMap = new THREE.DataTexture(tint, stride, stride);
  for (const map of [heightMap, tintMap]) {
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
  }
  return { heightMap, tintMap, stride };
}

const GROUND_UV = `
  // Texel centres line up with the terrain vertices.
  vec2 groundUv(vec2 xz) { return ((xz / (2. * halfSize) + .5) * (gridStride - 1.) + .5) / gridStride; }`;

const dryMask = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat);
dryMask.needsUpdate = true;

export function waterMaterial(terrain, maps) {
  const { mapDef, atmosphere: atmo } = terrain;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      time: { value: 0 },
      halfSize: { value: terrain.halfSize },
      gridStride: { value: maps.stride },
      heightMap: { value: maps.heightMap },
      waterLevel: { value: mapDef.waterLevel },
      deep: { value: new THREE.Color(mapDef.waterColor) },
      shallow: { value: new THREE.Color(mapDef.waterShallow ?? mapDef.waterColor) },
      zenith: { value: new THREE.Color(atmo.skyTop) },
      horizon: { value: new THREE.Color(atmo.skyHorizon) },
      sunDirection: { value: new THREE.Vector3(...atmo.sunPosition).normalize() },
      sunColor: { value: new THREE.Color(atmo.sunColor) },
      daylight: { value: atmo.isNight ? .16 : THREE.MathUtils.clamp(atmo.sunIntensity / 1.75, .45, 1) },
      sunStrength: { value: Math.max(.12, 1 - atmo.weatherIntensity * .5) },
      clarity: { value: mapDef.waterClarity ?? 1 },
      surf: { value: mapDef.surf ?? .62 },
      craters: { value: dryMask },
    },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      #ifdef CRATER
        varying float vDepth;
        uniform float waterLevel;
      #endif
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.);
        #ifdef CRATER
          vDepth = waterLevel - world.y;
          world.y = waterLevel;
        #endif
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      varying vec3 vWorld;
      #ifdef CRATER
        varying float vDepth;
      #else
        uniform sampler2D craters;
      #endif
      uniform sampler2D heightMap;
      uniform vec3 deep, shallow, zenith, horizon, sunDirection, sunColor;
      uniform float time, halfSize, gridStride, waterLevel, daylight, sunStrength, clarity, surf;
      ${NOISE}
      ${GROUND_UV}
      float swell(vec2 p) {
        return valueNoise(p * .34 + time * vec2(.21, .13)) * 1.1 + valueNoise(p * .83 - time * vec2(.17, .31)) * .55
          + valueNoise(p * 2.3 + time * vec2(-.45, .38)) * .19;
      }
      void main() {
        vec2 p = vWorld.xz;
        #ifdef CRATER
          float depth = vDepth;
        #else
          vec2 cell = p / (2. * halfSize) + .5;
          if (all(lessThan(abs(cell - .5), vec2(.5))) && texture2D(craters, cell).r > .5) discard;
          float depth = waterLevel - texture2D(heightMap, groundUv(p / max(1., max(abs(p.x), abs(p.y)) / halfSize))).r;
        #endif
        vec3 eye = cameraPosition - vWorld;
        float range = length(eye);
        eye /= range;
        float e = .12 + range * .004;
        float h = swell(p);
        vec2 slope = vec2(swell(p + vec2(e, 0.)) - h, swell(p + vec2(0., e)) - h) / e;
        vec3 n = normalize(vec3(-slope.x, 1. / (.17 / (1. + range * .012)), -slope.y));

        float fade = smoothstep(0., 2.6 * clarity, depth);
        vec3 body = mix(shallow, deep * .72, fade) * daylight * .82;
        body += shallow * daylight * .13 * smoothstep(.9, 1.6, h);
        float fresnel = .03 + .97 * pow(1. - max(0., dot(n, eye)), 5.);
        vec3 bounce = reflect(-eye, n);
        vec3 sky = mix(horizon, zenith, pow(clamp(bounce.y, 0., 1.), .55));
        vec3 color = mix(body, sky, clamp(fresnel, 0., .82));
        float glint = max(0., dot(bounce, sunDirection));
        color += sunColor * sunStrength * (pow(glint, 420.) * 7. + pow(glint, 36.) * .22);

        // Broken foam follows the real shoreline, with a slow wash up the bank.
        float wash = depth + .11 * sin(time * 1.15 + valueNoise(p * .25) * 9.);
        float lace = valueNoise(p * 2.7 + time * .22) * .6 + valueNoise(p * 6.1 - time * .3) * .4;
        float foam = smoothstep(.24, .02, wash) * smoothstep(.34, .62, lace + smoothstep(.2, .02, wash) * .35);
        color = mix(color, vec3(.93, .97, 1.) * daylight, foam * surf);
        float alpha = mix(.38 / clarity, .95, smoothstep(.05, 1.9 * clarity, depth));
        gl_FragColor = vec4(color, clamp(max(max(alpha, fresnel), foam * surf * 1.6), 0., 1.) * smoothstep(-.03, .06, depth));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  // The same water over craters, where the ground is no longer the height map's.
  const crater = material.craterMaterial = material.clone();
  crater.uniforms = material.uniforms;
  crater.defines = { CRATER: 1 };
  return material;
}

/**
 * Ground: two scales of the surface tile, layered rock on steep faces, relief
 * lit by the sun and drifting cloud shadows. The backdrop shares it.
 */
export function detailGround(material, terrain) {
  const { atmosphere: atmo, mapDef, halfSize } = terrain;
  const style = mapDef.groundFinish ?? mapDef.groundStyle ?? 'loam';
  const porous = !['snow', 'sand'].includes(mapDef.groundStyle) && !mapDef.underground;
  const uniforms = {
    rockMap: { value: surfaceFinish('stone') }, rockNormal: { value: surfaceNormal('stone') }, groundNormal: { value: surfaceNormal(style) },
    groundWet: porous ? surfaceUniforms.surfaceWet : { value: 0 },
    airTime, cloudDepth: { value: mapDef.underground ? 0 : cloudDepth(atmo) },
    halfSize: { value: halfSize },
    // Fresh snow returns nearly all the light that reaches it.
    groundGain: { value: mapDef.groundStyle === 'snow' && !mapDef.underground ? 1.38 : 1 },
    strata: { value: mapDef.strata ?? .12 },
    sparkle: { value: mapDef.groundStyle === 'snow' || mapDef.underground ? 1 : 0 },
  };
  material.customProgramCacheKey = () => `ground ${surfaceQuality.level}`;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround;\nvarying vec3 vGroundNormal;\nuniform float halfSize;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = position;\nvGroundNormal = normal;')
      // Distant ranges keep their silhouettes instead of dissolving at the map edge.
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        #ifdef USE_FOG
          vFogDepth *= mix(1., .62, smoothstep(1., 1.5, max(abs(position.x), abs(position.z)) / halfSize));
        #endif`);
    shader.fragmentShader = `#define GROUND_NORMAL ${surfaceQuality.level}\n` + shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D rockNormal, groundNormal;
        uniform float groundWet;
        varying vec3 vGround;
        varying vec3 vGroundNormal;
        uniform sampler2D rockMap;
        uniform float airTime, cloudDepth, strata, sparkle, halfSize, groundGain;
        ${NOISE}
        ${CLOUD_SHADE}`)
      .replace('#include <map_fragment>', `
        float range = length(vViewPosition);
        vec3 fine = texture2D(map, vMapUv).rgb;
        vec3 broad = texture2D(map, vMapUv.yx * .137 + .37).rgb;
        vec3 close = texture2D(map, mat2(.8, .6, -.6, .8) * vMapUv * 5.3).rgb;
        vec3 grain = mix(fine, vec3(.80), smoothstep(20., 120., range) * .7) * mix(vec3(1.), broad / .80, .55);
        grain *= mix(vec3(1.), pow(close / .80, vec3(1.25)), 1. - smoothstep(5., 34., range));
        float patches = valueNoise(vGround.xz * .085) * .6 + valueNoise(vGround.xz * .31) * .4;

        // Cliffs are textured from the side, so their grain never stretches.
        vec3 face = normalize(vGroundNormal);
        float steep = smoothstep(.17, .34, 1. - face.y + (patches - .5) * .16);
        if (steep > .001) {
          vec2 blend = abs(face.xz) / (abs(face.x) + abs(face.z) + .0001);
          vec3 coarse = texture2D(rockMap, vGround.zy / 9.5).rgb * blend.x + texture2D(rockMap, vGround.xy / 9.5).rgb * blend.y;
          vec3 chips = texture2D(rockMap, vGround.zy / 2.3).rgb * blend.x + texture2D(rockMap, vGround.xy / 2.3).rgb * blend.y;
          float layer = sin(vGround.y * 1.55 + patches * 3.4) * .6 + sin(vGround.y * 4.3 + patches * 2.) * .4;
          vec3 cliff = pow(coarse / .82, vec3(1.7)) * mix(vec3(1.), chips / .84, 1. - smoothstep(25., 90., range));
          grain = mix(grain, cliff * (1. + layer * strata), steep);
        }
        // Past the border the hills are far away: less grain, more air.
        float beyond = smoothstep(1.02, 1.3, max(abs(vGround.x), abs(vGround.z)) / halfSize);
        grain = mix(grain, vec3(1.), beyond * .75);
        diffuseColor.rgb *= grain * (.90 + patches * .28) * groundGain;
        diffuseColor.rgb *= 1. - cloudDepth * cloudShade(vGround.xz);
        if (sparkle > 0. && range < 45.) {
          float glint = step(.9965, hash12(floor(vGround.xz * 34.) + floor(cameraPosition.xz * 1.5)));
          diffuseColor.rgb += glint * .55 * (1. - range / 45.);
        }
      `)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * beyond * .22;')
      .replace('#include <normal_fragment_maps>', `
        vec3 smoothNormal = normal;
        float puddle = 0.;
        #if GROUND_NORMAL > 0
        float nearby = 1. - smoothstep(35., 80., range);
        if (nearby > 0.) {
          vec3 wx = viewMatrix[0].xyz, wy = viewMatrix[1].xyz, wz = viewMatrix[2].xyz;
          vec4 soil = texture2D(groundNormal, vMapUv);
          vec2 tilt = (soil.rg * 2. - 1.) * 1.3;
          diffuseColor.rgb *= mix(1., soil.a, .6 * nearby * (1. - steep));
          #if GROUND_NORMAL > 1
            // The close layer is turned, so its slopes turn back with it.
            vec2 clod = texture2D(groundNormal, mat2(.8, .6, -.6, .8) * vMapUv * 5.3).rg * 2. - 1.;
            tilt += clod * mat2(.8, .6, -.6, .8) * (1. - smoothstep(6., 26., range)) * 1.3;
          #endif
          vec3 bend = wx * tilt.x - wz * tilt.y;
          roughnessFactor += (soil.b - .5) * .3;
          if (steep > .001) {
            vec2 side = face.xz / (abs(face.x) + abs(face.z) + .0001);
            vec2 a = texture2D(rockNormal, vGround.zy / 9.5).rg * 2. - 1., c = texture2D(rockNormal, vGround.xy / 9.5).rg * 2. - 1.;
            #if GROUND_NORMAL > 1
              a += (texture2D(rockNormal, vGround.zy / 2.3).rg * 2. - 1.) * .7;
              c += (texture2D(rockNormal, vGround.xy / 2.3).rg * 2. - 1.) * .7;
            #endif
            bend = mix(bend, (wz * a.x + wy * a.y) * abs(side.x) + (wx * c.x + wy * c.y) * abs(side.y), steep);
          }
          normal = normalize(normal + bend * nearby);
        }
        #endif
        if (groundWet > 0.) {
          // Water fills the lowest, flattest patches first.
          float basin = valueNoise(vGround.xz * .19 + 7.) * .62 + valueNoise(vGround.xz * .71) * .38;
          puddle = smoothstep(.63, .72, basin + (fine.g - .9) * -.25) * smoothstep(.970, .992, face.y) * groundWet * (1. - beyond);
          diffuseColor.rgb *= 1. - groundWet * .22 - puddle * .42;
          roughnessFactor = mix(mix(roughnessFactor, roughnessFactor * .72, groundWet), .07, puddle);
          normal = normalize(mix(normal, smoothNormal, puddle * .96));
        }`)
      // Dry soil reflects no sky worth paying for. Standing water does.
      .replace('#include <lights_fragment_maps>', `
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          if (roughnessFactor < .8) radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness) * smoothstep(.8, .6, roughnessFactor);
        #endif`);
  };
  return material;
}

const GRASS_REACH = 36;
const GRASS_COUNT = 26000;

function grassClump() {
  // Seven bent blades, each three triangles. The y coordinate is blade height.
  const position = [], index = [];
  for (let blade = 0; blade < 7; blade++) {
    const angle = blade * 2.399, lean = .10 + (blade % 3) * .05, height = .72 + (blade * 37 % 10) / 28;
    const c = Math.cos(angle), s = Math.sin(angle), ox = c * .11 * (blade % 4), oz = s * .11 * (blade % 4);
    const base = position.length / 3;
    for (const [side, y, bend] of [[-1, 0, 0], [1, 0, 0], [-.72, .52, .34], [.72, .52, .34], [0, 1, 1]]) {
      const w = side * .027, out = bend * lean * 1.7;
      position.push(ox - s * w + c * out, y * height, oz + c * w + s * out);
    }
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  geometry.setIndex(index);
  return geometry;
}

/** Grass tiles around the camera entirely in the vertex shader. */
export class GrassField {
  constructor(terrain, maps) {
    this.maps = maps;
    this.halfSize = terrain.halfSize;
    const geometry = grassClump();
    const seeds = new Float32Array(GRASS_COUNT * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
    geometry.instanceCount = GRASS_COUNT;
    const dry = terrain.mapDef.groundStyle === 'sand' || terrain.mapDef.groundStyle === 'snow';
    this.uniforms = {
      time: { value: 0 },
      eye: { value: new THREE.Vector3() },
      halfSize: { value: terrain.halfSize },
      gridStride: { value: maps.stride },
      heightMap: { value: maps.heightMap },
      tintMap: { value: maps.tintMap },
      tip: { value: new THREE.Color(terrain.mapDef.colors.leafAlt ?? terrain.mapDef.colors.leaf) },
      tall: { value: terrain.mapDef.grassHeight ?? (dry ? .3 : .4) },
      airTime, cloudDepth: { value: cloudDepth(terrain.atmosphere) },
    };
    const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 seed;
          uniform sampler2D heightMap, tintMap;
          uniform vec3 eye, tip;
          uniform float time, halfSize, gridStride, tall;
          uniform float airTime, cloudDepth;
          varying vec3 vGrass;
          ${NOISE}
          ${CLOUD_SHADE}
          ${GROUND_UV}`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0., 1., 0.);')
        .replace('#include <begin_vertex>', `
          const float SPAN = ${(GRASS_REACH * 2).toFixed(1)};
          vec2 root = mod(seed.xy * SPAN - eye.xz, SPAN) - SPAN * .5 + eye.xz;
          vec2 at = groundUv(root);
          vec4 tint = texture2D(tintMap, at);
          float distance = length(root - eye.xz);
          float size = smoothstep(.12 + seed.w * .3, .4 + seed.w * .3, tint.a) * smoothstep(${GRASS_REACH.toFixed(1)}, ${(GRASS_REACH * .6).toFixed(1)}, distance);
          size *= step(max(abs(root.x), abs(root.y)), halfSize - 2.);
          float turn = seed.z * 6.2832;
          vec3 blade = position;
          blade.xz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * blade.xz * (.8 + seed.w * .9);
          blade.y *= tall * (.6 + seed.w * .75);
          float gust = sin(time * 1.7 + root.x * .21 + root.y * .13) * .6 + sin(time * 3.9 + root.x * .9 + seed.z * 5.) * .3;
          blade.xz += vec2(.075, .045) * gust * position.y * position.y;
          vec3 transformed = blade * size + vec3(root.x, texture2D(heightMap, at).r - .02, root.y);
          vec3 soil = tint.rgb * tint.rgb;
          vGrass = mix(soil * .62, mix(soil * 1.12, tip, .38) * (.86 + seed.w * .34), position.y);
          vGrass *= 1. - cloudDepth * cloudShade(root);
        `);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGrass;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vGrass;')
        // Blades share the ground normal; a back face must not flip to black.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    };
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }

  setDensity(fraction) {
    this.mesh.geometry.instanceCount = Math.round(GRASS_COUNT * fraction);
    this.mesh.visible = fraction > 0;
  }

  update(dt, camera) {
    this.uniforms.time.value += dt;
    if (camera) this.uniforms.eye.value.copy(camera.position);
  }

  /** Blasts strip the grass from the ground they move. */
  clear(x, z, radius) {
    const { tintMap, stride } = this.maps;
    const step = 2 * this.halfSize / (stride - 1);
    const index = v => (v + this.halfSize) / step;
    for (let j = Math.max(0, Math.floor(index(z - radius))); j <= Math.min(stride - 1, Math.ceil(index(z + radius))); j++) {
      for (let i = Math.max(0, Math.floor(index(x - radius))); i <= Math.min(stride - 1, Math.ceil(index(x + radius))); i++) {
        tintMap.image.data[(j * stride + i) * 4 + 3] = 0;
      }
    }
    tintMap.needsUpdate = true;
  }
}
