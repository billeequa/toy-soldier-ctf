import { FallenSoldiers } from './FieldFigures.js';
import { MAX_TEAM_SIZE } from '../core/MatchOptions.js';
import * as THREE from '#three';

const MAX_TRACERS = 256;
const MAX_PARTICLES = 704;
const MAX_GLOWS = 96;
const FLASH = 0, FIRE = 1;
const LIGHTS = 2;
// Burning fragments are brighter than white so the bloom pass picks them up.
const HOT = new Set([0xfff099, 0xff6b1a, 0xffd166, 0xffe082, 0xff7b1c, 0xfef08a]);
const MAX_CONTACT_SHADOWS = MAX_TEAM_SIZE * 2;
const MAX_PUFFS = 288;
// Blast smoke and dust keep their own pool, so tyres and weather never cut them short.
const MAX_HAZE = 224;
// How much longer blast smoke hangs than it takes to billow out.
const LINGER = { full: 5, reduced: 2.6 };
// How much larger a blast looks than it reaches. Damage never depends on this.
const GLORY = 1.1;
const MAX_PRECIP = 520;
const SURFACE_DUST = {
  concrete: 0xc6beb0, wood: 0xc39c71, snow: 0xe3f2fc, sand: 0xe0b988, water: 0xbdebf4,
};
const AIR = {
  loam: { dust: 0xb98660, wind: .68, drift: 0 },
  mud: { dust: 0x7d6a4c, wind: .8, drift: 0 },
  snow: { dust: 0xdaecf6, wind: .95, drift: 1 },
  sand: { dust: 0xd5a378, wind: 1.65, drift: 2 },
  coral: { dust: 0xc6b38f, wind: .86, drift: 0 },
};
const UP = new THREE.Vector3(0, 1, 0);
const PUFF_NOISE = `
  float puffHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float puffNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(puffHash(i), puffHash(i + vec2(1., 0.)), f.x), mix(puffHash(i + vec2(0., 1.)), puffHash(i + 1.), f.x), f.y);
  }`;

// Ground marks fade at their edges.
function groundMark(material) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vStamp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStamp = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vStamp;\n${PUFF_NOISE}`)
      .replace('#include <color_fragment>', `
        float edge = length(vStamp - .5) * 2. + (puffNoise(vStamp * 7.) - .5) * .5;
        diffuseColor.a *= 1. - smoothstep(.35, .95, edge);
      `);
  };
  material.customProgramCacheKey = () => 'ground-scar';
  return material;
}

// A tank rut in cross section: a pressed trough between two ridges of soil
// pushed up by the track. Height is in units of rut depth, set per stamp.
const RUT = [[0, -.15], [.09, .42], [.17, 1], [.235, .62], [.285, .06], [.715, .06], [.765, .62], [.83, 1], [.91, .42], [1, -.15]];
const RUT_WIDTH = 1.24;

function rutGeometry() {
  const position = [], uv = [], index = [];
  for (const [i, [u, y]] of RUT.entries()) {
    for (const v of [0, 1]) { position.push(u - .5, y, .5 - v); uv.push(u, v); }
    if (i) { const a = i * 2 - 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// Prints overlap by half, so their end fades add up to one continuous rut.
// Distance-attenuated detail & opacity eliminate distant tank-track sparkling/aliasing.
function rutMaterial() {
  const material = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -4 });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vStamp;\nvarying vec3 vSoil;\nvarying float vRutDist;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vStamp = uv;
        vSoil = (instanceMatrix * vec4(position, 1.)).xyz;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vRutDist = -mvPosition.z;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vStamp;\nvarying vec3 vSoil;\nvarying float vRutDist;\n${PUFF_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float distFade = 1. - smoothstep(60., 130., vRutDist);
        if (distFade <= 0.005) discard;
        float detailFade = 1. - smoothstep(16., 58., vRutDist);
        float side = abs(vStamp.x - .5) * 2.;
        float floorArea = 1. - smoothstep(.42, .58, side);
        float lumps = mix(.5, puffNoise(vSoil.xz * 9.) * .6 + puffNoise(vSoil.xz * 23.) * .4, detailFade);
        float cleat = mix(.48, smoothstep(.22, .5, abs(fract(vStamp.y * 6.) - .5) * 2.), detailFade);
        float wall = smoothstep(.40, .52, side) * (1. - smoothstep(.55, .66, side));
        diffuseColor.rgb *= mix(.74 + lumps * .5, mix(.36, .60, cleat), floorArea) * (1. - wall * .38);
        diffuseColor.a = (1. - abs(vStamp.y - .5) * 2.) * (1. - smoothstep(.70, 1., side + (lumps - .5) * .4)) * mix(.88, .96, floorArea);
        diffuseColor.a = min(1., diffuseColor.a * 1.5) * distFade;
      `);
  };
  material.customProgramCacheKey = () => 'track-rut';
  return material;
}

/**
 * Pooled visual effects. Tracers, debris, smoke and burning gas each use one
 * instanced draw call, and nothing is allocated per shot.
 */
export class EffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.bodies = new FallenSoldiers(scene);
    // Keep tread impressions independent of the bullet and blast mark budget.
    this.scars = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x241b12, transparent: true, opacity: .58,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, depthWrite: false }), 2048);
    this.scars.count = this.scarCursor = 0;
    this.scars.frustumCulled = false;
    this.stamp = new THREE.Object3D();
    this.stampNormal = new THREE.Vector3();
    this.trails = new WeakMap();
    this.treads = new THREE.InstancedMesh(rutGeometry(), rutMaterial(), 8192);
    this.treads.receiveShadow = true;
    this.treads.setColorAt(0, new THREE.Color());
    this.treads.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.rutPasses = new Map();
    this.rutColor = new THREE.Color();
    groundMark(this.scars.material);
    this.treads.count = this.treadCursor = 0;
    this.treads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.treadCells = new Uint32Array(this.treads.instanceMatrix.count);
    this.scarCells = new Uint32Array(this.scars.instanceMatrix.count);
    this.treads.frustumCulled = false;
    scene.add(this.scars, this.treads);
    this._dummy = new THREE.Object3D();
    this._tmpColor = new THREE.Color();

    // 1. Camera-facing streaks. Each tracer runs from the muzzle to its target.
    this._tracerFrom = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TRACERS * 4), 4);
    this._tracerTo = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TRACERS * 4), 4);
    this._tracerColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_TRACERS * 3), 3);
    this._tracerLife = new Float32Array(MAX_TRACERS);
    this._tracerMaxLife = new Float32Array(MAX_TRACERS);
    this._tracerCursor = 0;
    const tGeo = new THREE.InstancedBufferGeometry();
    tGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    tGeo.setIndex([0, 1, 2, 0, 2, 3]);
    tGeo.setAttribute('from', this._tracerFrom.setUsage(THREE.DynamicDrawUsage));
    tGeo.setAttribute('to', this._tracerTo.setUsage(THREE.DynamicDrawUsage));
    tGeo.setAttribute('tint', this._tracerColor.setUsage(THREE.DynamicDrawUsage));
    tGeo.instanceCount = MAX_TRACERS;
    this._tracerLines = new THREE.Mesh(tGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `
        attribute vec4 from, to;
        attribute vec3 tint;
        varying vec3 vTint;
        varying vec2 vStreak;
        void main() {
          float age = from.w;
          vec3 path = to.xyz - from.xyz;
          float reach = length(path);
          float head = min(1., .3 + age * 1.15);
          float tail = max(0., head - min(1., 16. / max(reach, .01)) - .1);
          vec4 a = viewMatrix * vec4(from.xyz + path * tail, 1.), b = viewMatrix * vec4(from.xyz + path * head, 1.);
          // Clamp to the near plane before measuring the screen direction.
          if (a.z > -.12) a = mix(b, a, clamp((-.12 - b.z) / (a.z - b.z), 0., 1.));
          if (b.z > -.12) b = mix(a, b, clamp((-.12 - a.z) / (b.z - a.z), 0., 1.));
          vec4 p = mix(a, b, position.x);
          vec3 side = cross(b.xyz - a.xyz, p.xyz);
          side /= max(length(side), .0001);
          p.xyz += side * position.y * max(to.w, -p.z * .0011);
          gl_Position = projectionMatrix * p;
          vStreak = vec2(position.x, position.y);
          vTint = tint * step(age, .999) * (1. - age * .55);
        }`,
      fragmentShader: `
        varying vec3 vTint;
        varying vec2 vStreak;
        void main() {
          float core = exp(-vStreak.y * vStreak.y * 5.);
          gl_FragColor = vec4(vTint * core * (.12 + .88 * vStreak.x * vStreak.x) * 3.4, core);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this._tracerLines.frustumCulled = false;
    this._tracerLines.visible = false;
    this.scene.add(this._tracerLines);

    // 2. Single InstancedMesh ring buffer for ALL particles/sparks/debris/smoke
    const pGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this._particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this._particleMesh.frustumCulled = false;
    this._particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this._pPos = new Float32Array(MAX_PARTICLES * 3);
    this._pVel = new Float32Array(MAX_PARTICLES * 3);
    this._pRot = new Float32Array(MAX_PARTICLES * 2);
    this._pScale = new Float32Array(MAX_PARTICLES);
    this._pGrav = new Float32Array(MAX_PARTICLES);
    this._pLife = new Float32Array(MAX_PARTICLES);
    this._pMaxLife = new Float32Array(MAX_PARTICLES);
    this._pCursor = 0;

    this._pColors = new Float32Array(MAX_PARTICLES * 3);
    this._particleMesh.setColorAt(0, this._tmpColor);
    this._particleMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this._particleMesh.count = 0;
    this.scene.add(this._particleMesh);

    // 3. Burning gas and muzzle flashes: noise-shaped billboards, one draw call.
    this._glows = Array.from({ length: MAX_GLOWS }, () => ({ life: 0 }));
    this._glowCursor = 0;
    const gGeo = new THREE.InstancedBufferGeometry();
    gGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    gGeo.setIndex([0, 1, 2, 0, 2, 3]);
    this._glowAt = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLOWS * 4), 4);
    this._glowTint = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLOWS * 3), 3);
    this._glowState = new THREE.InstancedBufferAttribute(new Float32Array(MAX_GLOWS * 3), 3);
    gGeo.setAttribute('at', this._glowAt.setUsage(THREE.DynamicDrawUsage));
    gGeo.setAttribute('tint', this._glowTint.setUsage(THREE.DynamicDrawUsage));
    gGeo.setAttribute('state', this._glowState.setUsage(THREE.DynamicDrawUsage));
    gGeo.instanceCount = 0;
    this._glowMesh = new THREE.Mesh(gGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      // Premultiplied: flashes add light while fire also covers what is behind it.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec4 at;
        attribute vec3 tint, state;
        varying vec2 vAt;
        varying vec3 vTint, vState;
        void main() {
          vec4 p = viewMatrix * vec4(at.xyz, 1.);
          float c = cos(state.y * 6.28), s = sin(state.y * 6.28);
          p.xy += mat2(c, s, -s, c) * position.xy * at.w;
          // Pull the card toward the eye so the ground does not slice it.
          p.xyz *= 1. - min(.5, at.w * .45 / max(1., -p.z));
          gl_Position = projectionMatrix * p;
          vAt = position.xy;
          vTint = tint;
          vState = state;
        }`,
      fragmentShader: `
        varying vec2 vAt;
        varying vec3 vTint, vState;
        ${PUFF_NOISE}
        void main() {
          float r = length(vAt), age = vState.x;
          vec3 color;
          float cover = 0.;
          if (vState.z < .5) {
            float angle = atan(vAt.y, vAt.x);
            float spikes = pow(abs(cos(angle * 2.5)), 9.) * .75 + pow(abs(cos(angle * 1.5 + 1.)), 14.) * .5;
            float star = smoothstep(1., 0., r / (.32 + spikes * .68));
            color = vTint * (star * star * 1.9 + exp(-r * r * 26.) * 3.4) * (1. - age);
          } else {
            float n = puffNoise(vAt * 2.1 + vState.y * 40. + vec2(0., -age * 1.4)) * .65
              + puffNoise(vAt * 5.2 - vState.y * 23.) * .35;
            float body = smoothstep(.0, .42, n + .52 - r * .85 - age * .85);
            float heat = clamp(n * 1.3 + .55 - r * .65 - age * .95, 0., 1.);
            cover = body * (1. - age * age);
            color = mix(vTint * vec3(.9, .55, .5), vec3(1., .66, .26) * 2.9, heat * heat) * cover;
          }
          gl_FragColor = vec4(color, cover) * smoothstep(1., .82, r);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this._glowMesh.frustumCulled = false;
    this._glowMesh.renderOrder = 3;
    this.scene.add(this._glowMesh);

    // A constant light count keeps every lit shader compiled once.
    this._lights = Array.from({ length: LIGHTS }, () => {
      const light = new THREE.PointLight(0xffa04a, 0, 30, 1.6);
      light.userData.life = 0;
      this.scene.add(light);
      return light;
    });

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 48;
    const ctx = canvas.getContext('2d');
    const shade = ctx.createRadialGradient(24, 24, 2, 24, 24, 23);
    shade.addColorStop(0, 'rgba(18,21,19,0.45)');
    shade.addColorStop(0.55, 'rgba(18,21,19,0.22)');
    shade.addColorStop(1, 'rgba(18,21,19,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 48, 48);
    const contactMaterial = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false,
    });
    const contactGeometry = new THREE.PlaneGeometry(1.65, 1.46).rotateX(-Math.PI / 2);
    this._contactShadows = new THREE.InstancedMesh(contactGeometry, contactMaterial, MAX_CONTACT_SHADOWS);
    this._contactShadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._contactShadows.frustumCulled = false;
    this._contactShadows.count = 0;
    this._contactNormal = new THREE.Vector3();
    scene.add(this._contactShadows);

    const puffGeometry = new THREE.PlaneGeometry(1, 1);
    this._puffAlpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS + MAX_HAZE), 1);
    this._puffColor = new THREE.InstancedBufferAttribute(new Float32Array((MAX_PUFFS + MAX_HAZE) * 3), 3);
    puffGeometry.setAttribute('puffAlpha', this._puffAlpha.setUsage(THREE.DynamicDrawUsage));
    puffGeometry.setAttribute('puffColor', this._puffColor.setUsage(THREE.DynamicDrawUsage));
    const puffMaterial = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), daylight: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: `
        #include <fog_pars_vertex>
        attribute float puffAlpha;
        attribute vec3 puffColor;
        varying vec2 vPuff;
        varying vec4 vColor;
        varying float vSeed;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.);
          float size = length(instanceMatrix[0].xyz);
          mvPosition.xy += position.xy * size;
          gl_Position = projectionMatrix * mvPosition;
          vPuff = uv * 2. - 1.;
          vSeed = instanceMatrix[1].x;
          vColor = vec4(puffColor, puffAlpha);
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <fog_pars_fragment>
        uniform vec3 daylight;
        varying vec2 vPuff;
        varying vec4 vColor;
        varying float vSeed;
        ${PUFF_NOISE}
        void main() {
          float r = length(vPuff);
          if (r >= 1.) discard;
          float n = puffNoise(vPuff * 1.9 + vSeed * 31.) * .6 + puffNoise(vPuff * 4.3 - vSeed * 17.) * .4;
          float silhouette = smoothstep(.0, .55, n * .9 + .55 - r * 1.05) * smoothstep(1., .7, r);
          // Billows catch the sky above and darken underneath.
          float light = .72 + .34 * vPuff.y * (1. - r * .4) + (n - .5) * .5;
          gl_FragColor = vec4(vColor.rgb * daylight * light, vColor.a * silhouette);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this._puffMesh = new THREE.InstancedMesh(puffGeometry, puffMaterial, MAX_PUFFS + MAX_HAZE);
    this._puffMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._puffMesh.frustumCulled = false;
    this._puffMesh.count = 0;
    this._puffs = Array.from({ length: MAX_PUFFS + MAX_HAZE }, () => ({ life: 0 }));
    this._puffCursor = this._hazeCursor = 0;
    this._blasting = false;
    this._quality = 'full';
    this._air = AIR.loam;
    this._weatherClock = 0;
    this._weatherPhase = 2.6; // Matches open between showers.
    this._weatherKind = 'rain';
    this._weatherIntensity = 0.8;
    this._dynamicWeather = true;
    this._weatherPosition = new THREE.Vector3();
    scene.add(this._puffMesh);

    // 4. Single LineSegments draw call for intense 3D Rain / Blizzard / Sandstorm streaks!
    this._precipPos = new Float32Array(MAX_PRECIP * 6);
    this._precipState = new Float32Array(MAX_PRECIP * 3); // x, y, z offsets relative to camera volume
    for (let i = 0; i < MAX_PRECIP; i++) {
      this._precipState[i * 3] = (Math.random() - 0.5) * 68;
      this._precipState[i * 3 + 1] = Math.random() * 34;
      this._precipState[i * 3 + 2] = (Math.random() - 0.5) * 68;
    }
    const prGeo = new THREE.BufferGeometry();
    prGeo.setAttribute('position', new THREE.BufferAttribute(this._precipPos, 3));
    prGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 600);
    this._precipMat = new THREE.LineBasicMaterial({
      color: 0xd6ecff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this._precipLines = new THREE.LineSegments(prGeo, this._precipMat);
    this._precipLines.frustumCulled = false;
    this._precipLines.visible = false;
    scene.add(this._precipLines);
  }

  spawnBody(position, yaw, team, terrain) {
    this.bodies.add(position, yaw, team, terrain);
  }

  clear() {
    this.bodies.clear();
    this.rutPasses.clear();
    this.scars.count = this.scarCursor = 0;
    this.treads.count = this.treadCursor = 0;
    this.trails = new WeakMap();
    this._tracerLife.fill(0);
    this._tracerLines.visible = false;
    this._particleMesh.count = 0;
    this._pLife.fill(0);
    for (const glow of this._glows) glow.life = 0;
    this._glowMesh.geometry.instanceCount = 0;
    for (const light of this._lights) light.intensity = light.userData.life = 0;
    for (const puff of this._puffs) puff.life = 0;
    this._puffMesh.count = 0;
    this._contactShadows.count = 0;
  }

  setQuality(quality) {
    if (this._quality === quality) return;
    this._quality = quality;
    this.treads.visible = this.scars.visible = quality !== 'off';
    this._puffCursor = this._hazeCursor = 0;
    if (quality === 'off') {
      for (const puff of this._puffs) puff.life = 0;
      this._puffMesh.count = 0;
      this._precipLines.visible = false;
    }
  }

  setAtmosphere(terrain) {
    this.terrain = terrain;
    this._air = AIR[terrain.mapDef.groundStyle] ?? AIR.loam;
    const atmo = terrain.atmosphere;
    // Smoke is not lit by the scene, so a dark night has to dim it here.
    const low = atmo?.timeOfDay === 'dawn' || atmo?.timeOfDay === 'dusk';
    this._puffMesh.material.uniforms.daylight.value.setRGB(...(atmo?.isNight ? [.13, .17, .26] : low ? [.92, .76, .68] : [1, 1, 1]));
    this._weatherKind = atmo?.weatherKind ?? 'rain';
    this._weatherIntensity = atmo?.weatherIntensity ?? 0.8;
    this._dynamicWeather = Boolean(atmo?.dynamicPulse);
    this._weatherClock = 0;
    for (const puff of this._puffs) puff.life = 0;
    this._puffMesh.count = 0;
    if (this._precipMat) {
      const col = this._weatherKind === 'sand' ? 0xd9a872 : this._weatherKind === 'snow' ? 0xf0f8ff : (atmo?.isNight ? 0x7ea2c9 : 0xb6cddf);
      this._precipMat.color.setHex(col);
      this._precipMat.opacity = this._weatherKind === 'sand' ? 0.34 : this._weatherKind === 'snow' ? 0.62 : atmo?.weather === 'overcast' ? .48 : .2;
    }
    this._precipLines.visible = this._quality !== 'off' && this._weatherIntensity > 0.05 && this._weatherKind !== 'clear';
  }

  _spawnPuff(pos, color, size, time, opacity, lift, drift = 1, pushX = 0, pushZ = 0) {
    if (this._quality === 'off') return;
    const reduced = this._quality === 'reduced';
    let puff;
    if (this._blasting) {
      puff = this._puffs[MAX_PUFFS + this._hazeCursor];
      this._hazeCursor = (this._hazeCursor + 1) % (reduced ? 64 : MAX_HAZE);
    } else {
      puff = this._puffs[this._puffCursor];
      this._puffCursor = (this._puffCursor + 1) % (reduced ? 40 : MAX_PUFFS);
    }
    puff.x = pos.x;
    puff.y = pos.y + .16;
    puff.z = pos.z;
    puff.color = color;
    puff.size = size;
    // A cloud thins out as its puffs leave one by one.
    puff.billow = time;
    puff.life = puff.duration = this._blasting ? time * LINGER[this._quality] * (.55 + Math.random() * .6) : time;
    puff.hangs = this._blasting;
    puff.opacity = opacity;
    puff.lift = lift;
    puff.drift = drift;
    puff.seed = Math.random();
    puff.pushX = pushX;
    puff.pushZ = pushZ;
  }

  updateWeather(dt, terrain, camera) {
    this.eye = camera.position;
    if (this._quality === 'off' || this._weatherKind === 'clear' || this._weatherIntensity <= 0.02) {
      this._precipLines.visible = false;
      return;
    }

    this._weatherPhase += dt * 0.14;
    const pulse = this._dynamicWeather ? (0.72 + 0.45 * Math.sin(this._weatherPhase)) : 1.0;
    // Dynamic weather passes in showers, and the clouds close in with them.
    const shower = this._dynamicWeather && this._weatherKind === 'rain' ? THREE.MathUtils.smoothstep(pulse, .98, 1.12) : 1;
    const sky = this._dynamicWeather ? terrain.sky?.material.uniforms : null;
    if (sky?.coverage) {
      sky.coverage.userData ??= { base: sky.coverage.value };
      sky.coverage.value = Math.min(.9, sky.coverage.userData.base + shower * .3);
    }
    const intensity = Math.max(0.15, this._weatherIntensity * pulse);
    const near = camera.position;
    const sheltered = terrain.isSheltered(near);

    // 1. Pooled 3D Diagonal Rain / Blizzard / Sandstorm Streaks around the camera!
    // A soldier under a roof can still see the storm through a doorway.
    this._precipLines.visible = !terrain.mapDef.underground;
    if (this._precipLines.visible) {
      const qualityCap = this._quality === 'reduced' ? 0.42 : 1.0;
      const activeCount = Math.min(MAX_PRECIP, Math.round(MAX_PRECIP * Math.min(1, intensity * 0.72) * qualityCap * shower));
      const isRain = this._weatherKind === 'rain';
      const isSnow = this._weatherKind === 'snow';
      const isSand = this._weatherKind === 'sand';

      const fallSpeed = isRain ? 46 * (0.85 + intensity * 0.25) : isSnow ? 11.5 * (0.8 + intensity * 0.3) : 4.2;
      const windX = (isSand ? 28 : isSnow ? 12 : 8.5) * intensity;
      const windZ = (isSand ? 10 : 4.2) * intensity;
      const lenScale = isRain ? 0.042 : isSnow ? 0.032 : 0.068;
      const posArr = this._precipPos;
      const st = this._precipState;
      const halfBox = 34;
      const heightBox = 32;

      for (let i = 0; i < MAX_PRECIP; i++) {
        const p6 = i * 6;
        if (i >= activeCount) {
          posArr[p6 + 1] = posArr[p6 + 4] = -9999;
          continue;
        }
        const s3 = i * 3;
        let ox = st[s3] + windX * dt;
        let oy = st[s3 + 1] - fallSpeed * dt;
        let oz = st[s3 + 2] + windZ * dt;

        if (oy < -6) oy += heightBox;
        if (ox > halfBox) ox -= halfBox * 2;
        if (ox < -halfBox) ox += halfBox * 2;
        if (oz > halfBox) oz -= halfBox * 2;
        if (oz < -halfBox) oz += halfBox * 2;
        st[s3] = ox;
        st[s3 + 1] = oy;
        st[s3 + 2] = oz;

        const wx = near.x + ox;
        const wy = near.y + oy - 8;
        const wz = near.z + oz;

        if (sheltered && terrain.isSheltered(this._weatherPosition.set(wx, wy, wz))) {
          posArr[p6 + 1] = posArr[p6 + 4] = -9999;
          continue;
        }
        posArr[p6] = wx;
        posArr[p6 + 1] = wy;
        posArr[p6 + 2] = wz;
        posArr[p6 + 3] = wx - windX * lenScale;
        posArr[p6 + 4] = wy + fallSpeed * lenScale;
        posArr[p6 + 5] = wz - windZ * lenScale;
      }
      this._precipLines.geometry.attributes.position.needsUpdate = true;
    }

    // 2. Blowing storm mist / snow squall / sandstorm ground gusts!
    if (this._quality !== 'full') return;
    this._weatherClock += dt;
    const interval = Math.max(0.075, 0.19 / Math.max(0.5, intensity));
    if (this._weatherClock < interval) return;
    this._weatherClock = 0;
    if (sheltered || near.y - terrain.getHeight(near.x, near.z) > 22) return;

    const snow = this._weatherKind === 'snow';
    const sand = this._weatherKind === 'sand';
    const count = snow ? 3 : sand ? 2 : intensity >= 1.1 ? 2 : 1;
    const puffColor = snow ? 0xe6f3fc : sand ? 0xd9a874 : 0xb8cbd9;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const distance = 4 + Math.random() * 19;
      const x = near.x + Math.sin(angle) * distance;
      const z = near.z + Math.cos(angle) * distance;
      const floor = terrain.getHeight(x, z);
      if (terrain.isSheltered(this._weatherPosition.set(x, floor + 1, z))) continue;
      this._weatherPosition.y = snow
        ? Math.max(near.y + 1, floor + 2) + Math.random() * 7
        : floor + (sand ? 0.65 : 0.45);
      this._spawnPuff(
        this._weatherPosition,
        puffColor,
        snow ? 0.14 : sand ? 2.1 : 1.7,
        snow ? 1.8 : 1.45,
        snow ? 0.68 : sand ? 0.24 : 0.15,
        snow ? -1.4 : sand ? 0.25 : 0.35,
        (sand ? 2.4 : 1.6) * intensity
      );
    }
  }

  _scar(x, z, yaw, width, length, tread = false) {
    const t = this.terrain;
    if (!t?.getNormal || this._quality === 'off') return;
    const y = t.getHeight(x, z);
    if (y <= (t.getWaterLevel() ?? -Infinity)) return;
    if (tread) t.wearTrack?.(x, z);
    const obj = this.stamp;
    obj.position.set(x, y + .024, z);
    obj.quaternion.setFromUnitVectors(UP, t.getNormal(x, z, this.stampNormal));
    obj.rotateY(yaw);
    obj.scale.set(width, tread ? this._rutDepth(x, z) : 1, length);
    obj.updateMatrix();
    const pool = tread ? this.treads : this.scars;
    const cursor = tread ? this.treadCursor : this.scarCursor;
    pool.setMatrixAt(cursor, obj.matrix);
    const field = t.craters;
    if (field?.cellChanges) {
      const col = Math.floor((x + t.halfSize) / field.step);
      const row = Math.floor((z + t.halfSize) / field.step);
      (tread ? this.treadCells : this.scarCells)[cursor] = row * field.segments + col;
    }
    if (tread) {
      pool.setColorAt(cursor, t.getGroundColor?.(x, z, this.rutColor) ?? this.rutColor.setHex(0x6b5a45));
      pool.instanceColor.addUpdateRange(cursor * 3, 3);
      pool.instanceColor.needsUpdate = true;
    }
    pool.count = Math.min(pool.instanceMatrix.count, pool.count + 1);
    if (tread) this.treadCursor = (cursor + 1) % pool.instanceMatrix.count;
    else this.scarCursor = (cursor + 1) % pool.instanceMatrix.count;
    pool.instanceMatrix.addUpdateRange(cursor * 16, 16);
    pool.instanceMatrix.needsUpdate = true;
  }

  // Every pass over the same patch presses the rut deeper, up to about knee-high
  // on a toy soldier's boot. Passes only count again once the tank has moved on.
  _rutDepth(x, z) {
    const key = Math.floor(x / 1.1) * 4099 + Math.floor(z / 1.1), now = performance.now();
    if (this.rutPasses.size > 6000) this.rutPasses.clear();
    let wear = this.rutPasses.get(key);
    if (!wear) this.rutPasses.set(key, wear = { passes: 1, at: now });
    else if (now - wear.at > 2500) { wear.passes++; wear.at = now; }
    return Math.min(.2, .065 + wear.passes * .025);
  }

  updateVents(dt, terrain, camera) {
    if (!terrain.steamVents?.length || this._quality === 'off') return;
    this._ventTimer = (this._ventTimer ?? 0) - dt;
    if (this._ventTimer > 0) return;
    this._ventTimer = .24;
    for (const p of terrain.steamVents) {
      if (camera.position.distanceToSquared(p) < 155 ** 2) {
        this._spawnPuff(p, 0xe0f7ff, 1.85, 2.4, .32, 2.2, .4);
      }
    }
  }

  updateTankTrails(dt, vehicles) {
    if (this._quality === 'off') return;
    const field = this.terrain.craters;
    if (this.scarField !== field) {
      this.scarField = field;
      this.scarStamp = 0;
    }
    if (field.dirtyStamp !== this.scarStamp) {
      for (const pool of [this.scars, this.treads]) {
        const buffer = pool.instanceMatrix;
        const cells = pool === this.treads ? this.treadCells : this.scarCells;
        for (let i = 0; i < pool.count; i++) {
          if (!(field.cellChanges[cells[i]] > this.scarStamp)) continue;
          const n = i * 16;
          const y = this.terrain.getHeight(buffer.array[n + 12], buffer.array[n + 14]);
          if (Math.abs(y - buffer.array[n + 13]) > .10) {
            buffer.array[n + 13] = y + .024;
            buffer.addUpdateRange(n + 13, 1);
            buffer.needsUpdate = true;
          }
        }
      }
      this.scarStamp = field.dirtyStamp;
    }
    for (const v of vehicles) {
      if (!v.alive) continue;
      const p = v.mesh.position;
      let state = this.trails.get(v);
      if (!state) this.trails.set(v, state = { x: p.x, z: p.z, exhaust: 0, dmgSmoke: 0 });
      const sin = Math.sin(v.yaw), cos = Math.cos(v.yaw);
      if (v.type === 'tank') {
        if (Math.hypot(p.x - state.x, p.z - state.z) >= .78) {
          state.x = p.x;
          state.z = p.z;
          for (const side of [-1.82, 1.82]) {
            this._scar(p.x - sin * 2.4 + cos * side, p.z - cos * 2.4 - sin * side, v.yaw, RUT_WIDTH, 1.56, true);
          }
        }
        state.exhaust -= dt;
        if (v.speed > .5 && state.exhaust <= 0 && this.eye.distanceToSquared(p) < 140 ** 2) {
          state.exhaust = .13;
          this._spawnPuff({ x: p.x - sin * 3.25, y: p.y + 1.1, z: p.z - cos * 3.25 },
            0x363432, 1.18, 1.4, .48, 1.2, .6);
        }
      }
      // Heavy dark engine smoke & sparks when any vehicle drops below 35% HP!
      const hpRatio = v.maxHp > 0 ? v.hp / v.maxHp : 1;
      if (hpRatio < 0.35 && this.eye.distanceToSquared(p) < 260 ** 2) {
        state.dmgSmoke = (state.dmgSmoke ?? 0) - dt;
        if (state.dmgSmoke <= 0) {
          const sev = Math.max(0, Math.min(1, (0.35 - hpRatio) / 0.35));
          state.dmgSmoke = 0.17 - sev * 0.07;
          const back = v.type === 'tank' ? 2.6 : v.type === 'helicopter' ? 1.8 : 1.4;
          const up = v.type === 'helicopter' ? 1.55 : v.type === 'tank' ? 1.45 : 1.1;
          const smokePos = { x: p.x - sin * back, y: p.y + up, z: p.z - cos * back };
          this._spawnPuff(smokePos, sev > 0.45 ? 0x181b20 : 0x2a2d33,
            (v.type === 'helicopter' || v.type === 'tank' ? 1.85 : 1.25) + sev * 0.85,
            1.7 + sev * 0.9, 0.62, 2.2 + sev * 1.4, 0.95);
          if (hpRatio < 0.22 && Math.random() < 0.55) {
            this._spawnParticle(smokePos.x, smokePos.y, smokePos.z,
              (Math.random() - 0.5) * 3.2, 2.4 + Math.random() * 3.0, (Math.random() - 0.5) * 3.2,
              0.24 + Math.random() * 0.24, 0.45 + Math.random() * 0.35, 11, 0xff7b1c);
          }
        }
      }
    }
  }

  /** Bright metallic glancing spark shower for frontal tank armor ricochets. */
  spawnRicochetSparks(pos, hitDir = null, heavy = false) {
    if (this._quality === 'off' || !pos) return;
    this._spawnGlow(pos, 0xfff099, heavy ? 1.15 : 0.68, 0.075, FLASH, 0.35);
    const count = this._quality === 'reduced' ? (heavy ? 8 : 5) : (heavy ? 16 : 10);
    const rx = hitDir ? -hitDir.x : 0;
    const ry = hitDir ? Math.max(0.35, -hitDir.y + 0.45) : 0.7;
    const rz = hitDir ? -hitDir.z : 0;
    for (let i = 0; i < count; i++) {
      const spd = (heavy ? 11 : 8) + Math.random() * (heavy ? 12 : 8);
      const col = i % 3 === 0 ? 0xfff6c2 : 0xffb703;
      this._spawnParticle(
        pos.x, pos.y, pos.z,
        (rx + (Math.random() - 0.5) * 1.25) * spd,
        (ry + Math.random() * 0.85) * spd * 0.65,
        (rz + (Math.random() - 0.5) * 1.25) * spd,
        (heavy ? 0.24 : 0.16) + Math.random() * 0.16,
        0.26 + Math.random() * 0.28,
        22,
        col
      );
    }
  }

  _wreckCloud(pos, dusty, scale = 1.0) {
    if (this._quality === 'off') return;
    this._blasting = true;
    const count = this._quality === 'full' ? 18 : 8;
    for (let i = 0; i < count; i++) {
      const angle = i * 2.4, r = Math.sqrt(i / count) * (dusty ? 6.5 : 4.2) * scale;
      const smoke = !dusty || i % 3 === 0;
      this._spawnPuff({ x: pos.x + Math.sin(angle) * r, z: pos.z + Math.cos(angle) * r,
        y: pos.y + (smoke ? i * .32 * scale : 0) }, smoke ? 0x1f2226 : this._air.dust,
        (6.8 + Math.random() * 6.8) * scale, smoke ? 6.4 : 3.4, .74, (smoke ? 3.4 : .95) * scale, 1.85 * scale);
    }
    this._blasting = false;
  }

  spawnSurfaceEffect(pos, surface, bullet = false) {
    if (surface === 'crash') return this._wreckCloud(pos, true);
    if (bullet) {
      const distanceSq = this.eye?.distanceToSquared(pos) ?? 0;
      if (this._quality === 'off' || distanceSq > 145 ** 2) return;
      if (distanceSq < 65 ** 2) {
        this._scar(pos.x, pos.z, Math.random() * 6.28, .14, .18);
        const count = this._quality === 'full' ? 5 : 2;
        for (let i = 0; i < count; i++) {
          const speed = 2 + Math.random() * 3.6;
          this._spawnParticle(pos.x, pos.y + .05, pos.z,
            Math.random() * 4 - 2, speed, Math.random() * 4 - 2,
            .11 + Math.random() * .16, speed / 10, 20,
            SURFACE_DUST[surface] ?? (i % 2 ? 0x69462c : 0x977353));
        }
      }
    }
    if (surface === 'metal') return;
    this._spawnPuff(pos, SURFACE_DUST[surface] ?? this._air.dust,
      surface === 'water' ? .32 : .43, .45, .32, surface === 'water' ? .95 : .56);
  }

  _updatePuffs(dt) {
    if (this._quality === 'off') {
      this._puffMesh.count = 0;
      return;
    }
    let count = 0;
    for (const puff of this._puffs) {
      if (puff.life <= 0) continue;
      puff.life -= dt;
      if (puff.life <= 0) continue;
      const age = 1 - puff.life / puff.duration;
      let t = puff.duration - puff.life, rise = t, grown = age, alpha = (1 - age) * Math.min(1, age * 10 + .1);
      let spread = 1 - (1 - age) ** 4;
      if (puff.hangs) {
        // The blast throws it out at the old pace. Then it slows, hangs and drifts.
        const thrown = Math.min(1, t / puff.billow);
        spread = 1 - (1 - thrown) ** 4;
        rise = puff.billow * (1 - Math.exp(-t / puff.billow)) + t * .06;
        grown = thrown * .8 + age * .55;
        alpha = Math.min(1, thrown * 10 + .1) * (1 - thrown * .35) * (1 - age) ** 1.25;
        t = puff.billow * (1 - Math.exp(-t / puff.billow)) + t * .35;
        // Smoke right at the eye would fill the screen many times over.
        const size = puff.size * (.52 + grown * 1.35);
        if (this.eye) alpha *= THREE.MathUtils.smoothstep(Math.hypot(puff.x - this.eye.x, puff.y - this.eye.y, puff.z - this.eye.z), size * .25, size * .8);
        if (alpha < .015) continue;
      }
      this._dummy.position.set(puff.x + t * this._air.wind * puff.drift + spread * puff.pushX,
        puff.y + rise * puff.lift, puff.z + t * .30 + spread * puff.pushZ);
      this._dummy.rotation.set(0, 0, 0);
      this._dummy.scale.setScalar(puff.size * (.52 + grown * 1.35));
      this._dummy.updateMatrix();
      this._dummy.matrix.elements[4] = puff.seed;
      this._puffMesh.setMatrixAt(count, this._dummy.matrix);
      const color = this._tmpColor.setHex(puff.color);
      this._puffColor.setXYZ(count, color.r, color.g, color.b);
      this._puffAlpha.setX(count, puff.opacity * alpha);
      count++;
    }
    this._puffMesh.count = count;
    if (count) {
      this._puffMesh.instanceMatrix.needsUpdate = true;
      this._puffColor.needsUpdate = true;
      this._puffAlpha.needsUpdate = true;
    }
  }

  /** The brightest blast or muzzle light burning now. */
  get blastLight() {
    return this._lights.reduce((a, b) => a.intensity >= b.intensity ? a : b);
  }

  updateContactShadows(soldiers, terrain) {
    let count = 0;
    const water = terrain.getWaterLevel() ?? -Infinity;
    for (const soldier of soldiers) {
      if (!soldier.alive || soldier.vehicle || soldier.parachuting || (soldier.isPlayer && !soldier.rig.root.visible)) continue;
      const { x, y, z } = soldier.position;
      const floor = terrain.getHeight(x, z);
      const lift = Math.max(0, y - floor);
      if (floor < water || lift > 0.65) continue;
      const stamp = this._dummy;
      stamp.position.set(x, floor + 0.065, z);
      stamp.quaternion.setFromUnitVectors(UP, terrain.getNormal(x, z, this._contactNormal));
      stamp.scale.setScalar(1 - lift);
      stamp.updateMatrix();
      this._contactShadows.setMatrixAt(count++, stamp.matrix);
      if (count === MAX_CONTACT_SHADOWS) break;
    }
    this._contactShadows.count = count;
    this._contactShadows.instanceMatrix.needsUpdate = true;
  }

  spawnTracer(from, to, color = 0xfff3a8, duration = 0.065, width = 0.022) {
    const i = this._tracerCursor;
    this._tracerCursor = (i + 1) % MAX_TRACERS;
    this._tracerFrom.setXYZW(i, from.x, from.y, from.z, 0);
    this._tracerTo.setXYZW(i, to.x, to.y, to.z, width);
    this._tmpColor.setHex(color);
    this._tracerColor.setXYZ(i, this._tmpColor.r, this._tmpColor.g, this._tmpColor.b);
    this._tracerLife[i] = this._tracerMaxLife[i] = duration;
    this._tracerTo.needsUpdate = this._tracerColor.needsUpdate = true;
  }

  _spawnGlow(pos, color, size, life, kind = FIRE, growth = 1, lift = 0) {
    const glow = this._glows[this._glowCursor];
    this._glowCursor = (this._glowCursor + 1) % MAX_GLOWS;
    const { r, g, b } = this._tmpColor.setHex(color);
    Object.assign(glow, { x: pos.x, y: pos.y, z: pos.z, r, g, b, size, life, duration: life, kind, growth, lift, seed: Math.random() });
  }

  _spawnLight(pos, color, intensity, range, life) {
    if (this.eye && this.eye.distanceToSquared(pos) > (range * 3 + 25) ** 2) return;
    // Replace the dimmest light so a rifle cannot cancel an explosion.
    const light = this._lights.reduce((a, b) => a.intensity <= b.intensity ? a : b);
    if (light.intensity > intensity) return;
    light.position.set(pos.x, pos.y + .35, pos.z);
    light.color.setHex(color);
    light.distance = range;
    light.intensity = light.userData.peak = intensity;
    light.userData.life = light.userData.duration = life;
  }

  _spawnParticle(x, y, z, vx, vy, vz, scale, life, gravity, hexColor) {
    const i = this._pCursor;
    this._pCursor = (this._pCursor + 1) % MAX_PARTICLES;

    const p3 = i * 3;
    this._pPos[p3] = x;
    this._pPos[p3 + 1] = y;
    this._pPos[p3 + 2] = z;
    this._pVel[p3] = vx;
    this._pVel[p3 + 1] = vy;
    this._pVel[p3 + 2] = vz;
    this._pRot[i * 2] = Math.random() * 6;
    this._pRot[i * 2 + 1] = Math.random() * 6;
    this._pScale[i] = scale;
    this._pGrav[i] = gravity;
    this._pLife[i] = life;
    this._pMaxLife[i] = life;

    this._tmpColor.setHex(hexColor);
    if (HOT.has(hexColor)) this._tmpColor.multiplyScalar(3.5);
    this._tmpColor.toArray(this._pColors, p3);
  }

  // A heavy shell throws the ground up in a tall, narrow fountain that hangs,
  // then leans over and falls back as clods.
  _earthColumn(pos, radius) {
    const full = this._quality === 'full', ground = this.terrain.getHeight(pos.x, pos.z), soil = this._air.dust;
    for (let i = 0; i < (full ? 7 : 4); i++) {
      const rise = i / 6, a = i * 2.4;
      this._spawnPuff({ x: pos.x + Math.sin(a) * radius * .07, y: ground + 1 + rise * radius * .55, z: pos.z + Math.cos(a) * radius * .07 },
        i % 2 ? 0x2d2a26 : soil, radius * (.34 - rise * .09), 2.1 + rise * 1.5, .74, 3.4 + rise * 6.5, .55, Math.sin(a) * 1.2, Math.cos(a) * 1.2);
    }
    for (let i = 0; i < (full ? 34 : 14); i++) {
      const a = Math.random() * Math.PI * 2, out = Math.random() ** .7 * radius * .5, up = 15 + Math.random() * 17;
      this._spawnParticle(pos.x, ground + .4, pos.z, Math.cos(a) * out, up, Math.sin(a) * out,
        .5 + Math.random() * 1.3, 1.5 + Math.random() * 1.2, 24, i % 3 ? soil : 0x2d2a26);
    }
  }

  spawnExplosion(pos, radius = 7, color = 0xff7b29, vehicle = '') {
    const isHuge = vehicle === 'howitzer' || vehicle === 'tank' || vehicle === 'helicopter' || vehicle === 'drone_kill';
    const full = this._quality === 'full', visR = radius * GLORY;
    if (vehicle === 'tank' || vehicle === 'helicopter') this._wreckCloud(pos, vehicle === 'tank', 1.2 * GLORY);
    this._blasting = true;
    if (this.terrain?.getNormal && pos.y - this.terrain.getHeight(pos.x, pos.z) < radius * .45) {
      if (vehicle === 'howitzer' && this._quality !== 'off') this._earthColumn(pos, visR);
      if ((vehicle === 'shell' || vehicle === 'howitzer' || vehicle === 'tank' || vehicle === 'helicopter') && this._quality !== 'off') {
        const count = full && (!this.eye || this.eye.distanceToSquared(pos) < 160 ** 2) ? (isHuge ? 14 : 10) : 5;
        const ground = this.terrain.getHeight(pos.x, pos.z);
        for (let i = 0; i < count; i++) {
          const angle = (i + Math.random() * .45) * Math.PI * 2 / count;
          const reach = visR * (.58 + Math.random() * .34);
          this._spawnPuff({ x: pos.x, y: ground + .4, z: pos.z }, this._air.dust,
            visR * .46, (isHuge ? 2.2 : 1.6) + Math.random(), .60, .55, .95, Math.sin(angle) * reach, Math.cos(angle) * reach);
        }
      }
      for (let i = 0; i < (isHuge ? 16 : 9); i++) {
        const a = i * 2.4, r = radius * (.04 + Math.random() * .25);
        this._scar(pos.x + Math.sin(a) * r, pos.z + Math.cos(a) * r, a, isHuge ? .48 : .32, (isHuge ? .55 : .35) + Math.random() * .9);
      }
    }
    const isFlak = color === 0x334155;
    if (isFlak) this._spawnGlow(pos, 0xffc27a, visR * .16, .08, FLASH, .4);
    else {
      // Large blasts grow in smoke and earth. The flash stays short and soft.
      this._spawnGlow(pos, 0xffd391, Math.min(visR, 16 * GLORY) * .34, .09, FLASH, .5);
      // A shell that bursts in the ground throws soil, so little of it is fire.
      const flames = vehicle === 'howitzer' ? 4 : full ? (isHuge ? 9 : 6) : (isHuge ? 5 : 3), fire = Math.min(visR, 14 * GLORY);
      for (let i = 0; i < flames; i++) {
        const angle = i * 2.4 + Math.random(), offset = i ? fire * .24 : 0;
        this._spawnGlow({
          x: pos.x + Math.sin(angle) * offset, y: pos.y + fire * (.1 + i * (isHuge ? .06 : .035)), z: pos.z + Math.cos(angle) * offset,
        }, color, fire * (.23 + Math.random() * .13), (isHuge ? .46 : .34) + Math.random() * .32, FIRE, 1.15, fire * (isHuge ? .4 : .32));
      }
      this._spawnLight(pos, 0xffa552, (22 + Math.min(visR, 16 * GLORY) * 11) * GLORY, visR * 4.6, .42);
    }

    // Towering multi-layer smoke & fireball plume
    if (isFlak) this._spawnPuff(pos, 0x334155, visR * 0.56, 0.9, 0.65, 1.35, 0.4);
    this._spawnPuff(pos, this._air.dust, visR * 0.88, isHuge ? 2.1 : 1.45, 0.52, isHuge ? 1.25 : 0.85, isHuge ? 1.15 : 0.85);
    this._spawnPuff(pos, 0x22252a, visR * 0.78, isHuge ? 3.4 : 2.2, 0.68, isHuge ? 2.75 : 1.95, isHuge ? 1.45 : 1.1);
    if (this._quality === 'full') {
      this._spawnPuff({ x: pos.x + (Math.random() - 0.5) * 1.8, y: pos.y + (isHuge ? 2.0 : 0.8), z: pos.z + (Math.random() - 0.5) * 1.8 }, 0x3f434a, visR * 0.68, isHuge ? 3.8 : 2.65, 0.54, isHuge ? 3.9 : 2.85, isHuge ? 1.7 : 1.3);
      this._spawnPuff({ x: pos.x + (Math.random() - 0.5) * 2.2, y: pos.y + 0.4, z: pos.z + (Math.random() - 0.5) * 2.2 }, 0x181b20, visR * 0.82, isHuge ? 3.5 : 2.4, 0.58, isHuge ? 1.9 : 1.3, isHuge ? 1.25 : 0.9);
      if (isHuge) {
        // A dark crown on top, and a last roll of fire inside it.
        this._spawnPuff({ x: pos.x, y: pos.y + visR * 0.45, z: pos.z }, 0x1c1f24, visR * 0.92, 4.4, 0.66, 4.6, 2.0);
        this._blasting = false;
        this._spawnPuff({ x: pos.x, y: pos.y + visR * 0.22, z: pos.z }, 0xff6b1a, Math.min(visR, 14) * 0.4, 0.6, 0.5, 3.4, 1.4);
      }
    }
    this._blasting = false;

    // Embers ride the heat up and drift down after the flames are gone.
    for (let k = 0; full && !isFlak && k < (isHuge ? 10 : 5); k++) {
      const a = Math.random() * Math.PI * 2, out = (.3 + Math.random() * .7) * visR * .9;
      this._spawnParticle(pos.x, pos.y + .4, pos.z, Math.cos(a) * out, 8 + Math.random() * 7, Math.sin(a) * out,
        .16 + Math.random() * .16, 1.3 + Math.random() * 1.1, 9, k % 2 ? 0xffd166 : 0xff7b1c);
    }

    // Violent burst of hot sparks, fiery chunks & flying shrapnel/dirt debris
    const count = this._quality === 'reduced' ? (isHuge ? 26 : 16) : (isHuge ? 44 : 26);
    const speedBoost = isHuge ? 1.38 : 1.0;
    for (let k = 0; k < count; k++) {
      const speed = (7 + Math.random() * 19) * speedBoost;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.74;
      const col = k % 4 === 0 ? 0xfff099 : k % 4 === 1 ? 0xff6b1a : k % 4 === 2 ? 0x272a2e : this._air.dust;
      this._spawnParticle(
        pos.x,
        pos.y + 0.25,
        pos.z,
        Math.cos(theta) * Math.sin(phi) * speed,
        Math.cos(phi) * speed + (isHuge ? 7.8 : 4.8),
        Math.sin(theta) * Math.sin(phi) * speed,
        ((HOT.has(col) ? 0.22 : 0.44) + Math.random() * (HOT.has(col) ? 0.42 : 0.95)) * (isHuge ? 1.25 : 1.0),
        (isHuge ? 0.75 : 0.5) + Math.random() * (isHuge ? 1.05 : 0.75),
        24,
        col
      );
    }
  }

  spawnMissileTrail(pos, vel = null, isShell = false) {
    // Thick billowing smoke ribbon + bright hot motor flame sparks!
    const smokeColor = isShell ? 0xcbd5e1 : 0xe2e8f0;
    const smokeSize = isShell ? 0.62 : 1.15;
    const smokeLife = isShell ? 0.55 : 1.35;
    this._spawnPuff(pos, smokeColor, smokeSize, smokeLife, isShell ? 0.38 : 0.58, isShell ? 0.35 : 0.55, 0.7);
    if (!isShell && this._quality === 'full') {
      this._spawnGlow(pos, 0xff922b, .55, .12, FIRE, .3);
    }
    this._spawnParticle(
      pos.x + (Math.random() - 0.5) * 0.18,
      pos.y + (Math.random() - 0.5) * 0.18,
      pos.z + (Math.random() - 0.5) * 0.18,
      (Math.random() - 0.5) * 1.6,
      0.5 + Math.random() * 1.2,
      (Math.random() - 0.5) * 1.6,
      isShell ? 0.48 : 0.72,
      isShell ? 0.14 : 0.22,
      2.5,
      isShell ? 0xffe082 : 0xff7b1c
    );
    if (vel && vel.lengthSq() > 4) {
      const len = vel.length();
      const tailLen = isShell ? 2.8 : 2.1;
      const tail = {
        x: pos.x - (vel.x / len) * tailLen,
        y: pos.y - (vel.y / len) * tailLen,
        z: pos.z - (vel.z / len) * tailLen,
      };
      this.spawnTracer(tail, pos, isShell ? 0xffe694 : 0xff922b, 0.08, 0.07);
    }
  }

  spawnMuzzleFlash(position, direction, heavy = false) {
    const { x, y, z } = position;
    // A gun sight sits a few metres behind the muzzle. Keep its view readable.
    const near = heavy && this.eye ? THREE.MathUtils.clamp((this.eye.distanceTo(position) - 3) / 6, .16, 1) : 1;
    const scale = heavy ? 1.55 * near : 0.35;
    const ahead = { x: x + direction.x * scale * .4, y: y + direction.y * scale * .4, z: z + direction.z * scale * .4 };
    this._spawnGlow(ahead, 0xffc16a, scale * (.75 + Math.random() * .5), heavy ? .085 : .048, FLASH, .35);
    this._spawnLight(ahead, 0xffb465, heavy ? 70 : 9, heavy ? 22 : 8, heavy ? .12 : .06);
    if (!heavy && this._quality === 'full' && this.eye?.distanceToSquared(position) < 900) {
      this._spawnPuff(ahead, 0xa9adb0, .3, .5, .16, .5, .5, direction.x * .8, direction.z * .8);
    }
    if (heavy) {
      this._spawnGlow(ahead, 0xff8c2b, 1.25 * near, .17, FIRE, .9);
      this._spawnPuff(position, 0x52575e, 2.2 * near, 1.15, 0.52 * near, 1.1, 0.9);
      for (let k = 0; k < 6; k++) {
        this._spawnParticle(
          x, y, z,
          direction.x * (12 + Math.random() * 10) + (Math.random() - 0.5) * 6,
          direction.y * (12 + Math.random() * 10) + (Math.random() - 0.5) * 5,
          direction.z * (12 + Math.random() * 10) + (Math.random() - 0.5) * 6,
          0.55, 0.22, 14, k % 2 === 0 ? 0xffd166 : 0xff6b1a
        );
      }
    }
  }

  spawnImpact(pos, color = 0xfef08a, count = 3) {
    const capped = Math.min(4, count);
    for (let k = 0; k < capped; k++) {
      this._spawnParticle(
        pos.x,
        pos.y,
        pos.z,
        (Math.random() - 0.5) * 7.5,
        2 + Math.random() * 5,
        (Math.random() - 0.5) * 7.5,
        0.16 + Math.random() * 0.12,
        0.2 + Math.random() * 0.2,
        22,
        color
      );
    }
  }

  spawnHopDust(pos, surface) {
    this.spawnSurfaceEffect(pos, surface);
    this._spawnParticle(
      pos.x + (Math.random() - 0.5) * 0.4,
      pos.y + 0.15,
      pos.z + (Math.random() - 0.5) * 0.4,
      (Math.random() - 0.5) * 1.8,
      1.1 + Math.random() * 0.9,
      (Math.random() - 0.5) * 1.8,
      0.55,
      0.26,
      3.5,
      SURFACE_DUST[surface] ?? this._air.dust
    );
  }

  spawnVehicleDust(pos, intensity = 1, surface = null) {
    if (this._quality === 'off') return;
    const dustColor = (surface && SURFACE_DUST[surface]) || this._air.dust;
    const size = (0.95 + Math.random() * 0.55) * Math.min(1.8, Math.max(0.55, intensity));
    this._spawnPuff(
      {
        x: pos.x + (Math.random() - 0.5) * 0.85,
        y: pos.y + 0.28,
        z: pos.z + (Math.random() - 0.5) * 0.85,
      },
      dustColor,
      size,
      0.95 + Math.random() * 0.45,
      0.34 * Math.min(1.2, intensity),
      0.62 + Math.random() * 0.35,
      0.85
    );
    if (this._quality === 'full' && Math.random() < 0.55) {
      this._spawnParticle(
        pos.x + (Math.random() - 0.5) * 0.7,
        pos.y + 0.18,
        pos.z + (Math.random() - 0.5) * 0.7,
        (Math.random() - 0.5) * 2.4,
        1.2 + Math.random() * 1.4,
        (Math.random() - 0.5) * 2.4,
        0.48,
        0.34,
        10,
        dustColor
      );
    }
  }

  spawnWaterWake(pos, forward, speed = 10) {
    if (this._quality === 'off') return;
    const fx = forward?.x ?? 0;
    const fz = forward?.z ?? 1;
    // Perpendicular right vector for classic twin V-wake foam trails
    const rx = -fz;
    const rz = fx;
    const strength = Math.min(1.5, Math.max(0.5, speed / 12));
    for (const side of [-1, 1]) {
      const px = pos.x + rx * side * (0.95 + Math.random() * 0.35);
      const pz = pos.z + rz * side * (0.95 + Math.random() * 0.35);
      this._spawnPuff(
        { x: px, y: pos.y + 0.08, z: pz },
        0xeaf8ff,
        (0.85 + Math.random() * 0.4) * strength,
        0.9 + Math.random() * 0.35,
        0.48,
        0.24,
        0.35
      );
      if (this._quality === 'full') {
        this._spawnParticle(
          px,
          pos.y + 0.15,
          pz,
          rx * side * (1.8 + Math.random() * 1.4) - fx * 1.2,
          1.4 + Math.random() * 1.4,
          rz * side * (1.8 + Math.random() * 1.4) - fz * 1.2,
          0.34,
          0.28,
          14,
          0xf0faff
        );
      }
    }
  }

  update(dt) {
    this.bodies.update(dt);
    this._updatePuffs(dt);
    let tracers = false;
    for (let i = 0; i < MAX_TRACERS; i++) {
      if (this._tracerLife[i] <= 0) continue;
      this._tracerLife[i] -= dt;
      this._tracerFrom.setW(i, 1 - Math.max(0, this._tracerLife[i]) / this._tracerMaxLife[i]);
      tracers = true;
    }
    this._tracerLines.visible = tracers;
    if (tracers) this._tracerFrom.needsUpdate = true;

    let glows = 0;
    for (const glow of this._glows) {
      if (glow.life <= 0) continue;
      // Show each flash for at least one rendered frame at any frame rate.
      const age = 1 - glow.life / glow.duration;
      glow.life -= dt;
      const swell = glow.size * (1 + glow.growth * (1 - (1 - age) ** 3));
      this._glowAt.setXYZW(glows, glow.x, glow.y + glow.lift * age, glow.z, swell);
      this._glowTint.setXYZ(glows, glow.r, glow.g, glow.b);
      this._glowState.setXYZ(glows++, age, glow.seed, glow.kind);
    }
    this._glowMesh.geometry.instanceCount = glows;
    this._glowMesh.visible = glows > 0;
    if (glows) this._glowAt.needsUpdate = this._glowTint.needsUpdate = this._glowState.needsUpdate = true;

    for (const light of this._lights) {
      const state = light.userData;
      if (state.life <= 0) continue;
      state.life -= dt;
      light.intensity = state.life > 0 ? state.peak * (state.life / state.duration) ** 2 : 0;
    }

    // 2. Update pooled instanced particles
    // Compact the live ring entries into a contiguous GPU draw.
    let active = 0;
    const dummy = this._dummy;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this._pLife[i] > 0) {
        this._pLife[i] -= dt;
        if (this._pLife[i] <= 0) continue;
        const p3 = i * 3;
        this._pVel[p3 + 1] -= this._pGrav[i] * dt;
        this._pPos[p3] += this._pVel[p3] * dt;
        this._pPos[p3 + 1] += this._pVel[p3 + 1] * dt;
        this._pPos[p3 + 2] += this._pVel[p3 + 2] * dt;
        this._pRot[i * 2] += dt * 5;
        this._pRot[i * 2 + 1] += dt * 4;

        const s = this._pScale[i] * Math.min(1, (this._pLife[i] / this._pMaxLife[i]) * 1.4);
        dummy.position.set(this._pPos[p3], this._pPos[p3 + 1], this._pPos[p3 + 2]);
        dummy.rotation.set(this._pRot[i * 2], this._pRot[i * 2 + 1], 0);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        this._particleMesh.setMatrixAt(active, dummy.matrix);
        this._particleMesh.setColorAt(active++, this._tmpColor.fromArray(this._pColors, p3));
      }
    }
    this._particleMesh.count = active;
    if (active) {
      const { instanceMatrix, instanceColor } = this._particleMesh;
      instanceMatrix.clearUpdateRanges();
      instanceColor.clearUpdateRanges();
      instanceMatrix.addUpdateRange(0, active * 16);
      instanceColor.addUpdateRange(0, active * 3);
      instanceMatrix.needsUpdate = instanceColor.needsUpdate = true;
    }
  }
}
