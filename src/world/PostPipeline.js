import * as THREE from '#three';

// HDR frame: multisampled scene -> ambient occlusion -> bloom -> grade.
// Every pass is a single full-screen triangle and shares the scene depth.
const BLOOM_LEVELS = 5;

const VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }`;

const VIEW_POSITION = `
  uniform sampler2D tDepth;
  uniform mat4 invProjection;
  vec3 viewPosition(vec2 at) {
    vec4 p = invProjection * vec4(vec3(at, texture2D(tDepth, at).x) * 2. - 1., 1.);
    return p.xyz / p.w;
  }`;

function pass(uniforms, fragmentShader) {
  return new THREE.ShaderMaterial({
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }])),
    vertexShader: VERTEX,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

function target(type = THREE.HalfFloatType, options = {}) {
  return new THREE.WebGLRenderTarget(1, 1, {
    type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    generateMipmaps: false, ...options,
  });
}

export class PostPipeline {
  constructor(renderer) {
    this.renderer = renderer;
    this.size = new THREE.Vector2();
    this.forward = new THREE.Vector3();
    this.width = this.height = 0;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scene = new THREE.Scene();
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    triangle.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.quad = new THREE.Mesh(triangle);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);

    this.frame = target(THREE.HalfFloatType, { depthBuffer: true, samples: 4 });
    this.frame.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.occlusion = target(THREE.UnsignedByteType);
    this.occlusionBlur = target(THREE.UnsignedByteType);
    this.bloom = Array.from({ length: BLOOM_LEVELS }, () => target());

    const texel = () => new THREE.Vector2();
    this.aoPass = pass({
      tDepth: this.frame.depthTexture, invProjection: new THREE.Matrix4(), texel: texel(), scale: 1,
    }, `
      varying vec2 vUv;
      uniform vec2 texel;
      uniform float scale;
      ${VIEW_POSITION}
      const float RADIUS = 1.05;
      void main() {
        vec3 p = viewPosition(vUv);
        if (-p.z > 95.) { gl_FragColor = vec4(1.); return; }
        vec3 r = viewPosition(vUv + vec2(texel.x, 0.)) - p, l = p - viewPosition(vUv - vec2(texel.x, 0.));
        vec3 u = viewPosition(vUv + vec2(0., texel.y)) - p, d = p - viewPosition(vUv - vec2(0., texel.y));
        vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
        float spin = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
        float reach = min(RADIUS * scale / -p.z, .11);
        float sum = 0.;
        for (int i = 0; i < 12; i++) {
          float a = (float(i) + .5) / 12.;
          float angle = a * 6.2832 * 5. + spin;
          vec2 at = vUv + vec2(cos(angle) * texel.x / texel.y, sin(angle)) * reach * a;
          vec3 v = viewPosition(at) - p;
          float vv = dot(v, v);
          float falloff = max(0., 1. - vv / (RADIUS * RADIUS));
          sum += falloff * falloff * max(0., dot(v, n) - .02 - .0015 * -p.z) / (sqrt(vv) + .02);
        }
        float ao = clamp(1. - sum / 12. * 2.7, 0., 1.);
        gl_FragColor = vec4(mix(ao, 1., smoothstep(55., 95., -p.z)));
      }`);
    this.aoBlurPass = pass({
      tDepth: this.frame.depthTexture, invProjection: this.aoPass.uniforms.invProjection.value,
      tInput: this.occlusion.texture, texel: this.aoPass.uniforms.texel.value,
    }, `
      varying vec2 vUv;
      uniform sampler2D tInput;
      uniform vec2 texel;
      ${VIEW_POSITION}
      void main() {
        float depth = viewPosition(vUv).z, sum = 0., weight = 0.;
        for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
          vec2 at = vUv + (vec2(float(x), float(y)) + .5) * texel;
          float w = 1. / (.02 + abs(viewPosition(at).z - depth) / (.05 - depth * .02));
          sum += texture2D(tInput, at).r * w;
          weight += w;
        }
        gl_FragColor = vec4(sum / weight);
      }`);
    this.brightPass = pass({ tInput: this.frame.texture, texel: texel() }, `
      varying vec2 vUv;
      uniform sampler2D tInput;
      uniform vec2 texel;
      vec4 tap(vec2 offset) {
        vec3 c = min(texture2D(tInput, vUv + offset * texel).rgb, vec3(24.));
        float peak = max(c.r, max(c.g, c.b));
        // Weight by inverse brightness so single hot pixels do not flicker.
        return vec4(c * smoothstep(.95, 2.1, peak), 1.) / (1. + peak);
      }
      void main() {
        vec4 c = tap(vec2(-1.)) + tap(vec2(1., -1.)) + tap(vec2(-1., 1.)) + tap(vec2(1.));
        gl_FragColor = vec4(c.rgb / c.a, 1.);
      }`);
    this.downPass = pass({ tInput: null, texel: texel() }, `
      varying vec2 vUv;
      uniform sampler2D tInput;
      uniform vec2 texel;
      void main() {
        vec3 c = texture2D(tInput, vUv).rgb * 4.;
        c += texture2D(tInput, vUv + vec2(-1., -1.) * texel).rgb + texture2D(tInput, vUv + vec2(1., -1.) * texel).rgb;
        c += texture2D(tInput, vUv + vec2(-1., 1.) * texel).rgb + texture2D(tInput, vUv + texel).rgb;
        gl_FragColor = vec4(c / 8., 1.);
      }`);
    this.upPass = pass({ tInput: null, texel: texel() }, `
      varying vec2 vUv;
      uniform sampler2D tInput;
      uniform vec2 texel;
      void main() {
        vec3 c = vec3(0.);
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          float w = (x == 0 ? 2. : 1.) * (y == 0 ? 2. : 1.);
          c += texture2D(tInput, vUv + vec2(float(x), float(y)) * texel).rgb * w;
        }
        gl_FragColor = vec4(c / 16. * .82, 1.);
      }`);
    this.upPass.blending = THREE.AdditiveBlending;
    this.upPass.transparent = true;

    this.gradePass = pass({
      tDepth: this.frame.depthTexture, invProjection: this.aoPass.uniforms.invProjection.value,
      tFrame: this.frame.texture, tOcclusion: this.occlusionBlur.texture, tBloom: this.bloom[0].texture,
      cameraRotation: new THREE.Matrix3(), sunDirection: new THREE.Vector3(0, 1, 0), sunColor: new THREE.Color(),
      haze: 0, exposure: 1, time: 0,
      eye: new THREE.Vector3(), mist: new THREE.Vector3(0, 0, 10), mistColor: new THREE.Color(), sunScreen: new THREE.Vector3(),
      saturation: 1.07, cool: new THREE.Color(.97, 1, 1.05), warm: new THREE.Color(1.03, 1.005, .965), sharpen: 0, texel: texel(),
    }, `
      varying vec2 vUv;
      uniform sampler2D tFrame, tOcclusion, tBloom;
      uniform mat3 cameraRotation;
      uniform vec3 sunDirection, sunColor;
      uniform vec3 eye, mist, mistColor, sunScreen, cool, warm;
      uniform float haze, exposure, time, sharpen, saturation;
      uniform vec2 texel;
      ${VIEW_POSITION}
      // Filmic curve with a linear middle: soft highlights without crushed, muddy shadows.
      vec3 curve(vec3 x) {
        const float a = 1.06, m = .24, l = .42, c = 1.22;
        float l0 = (1. - m) * l / a, S0 = m + l0, S1 = m + a * l0;
        float C2 = a / (1. - S1);
        vec3 w0 = 1. - smoothstep(0., m, x), w2 = step(S0, x), w1 = 1. - w0 - w2;
        vec3 toe = m * pow(max(x, 0.) / m, vec3(c));
        return toe * w0 + (m + a * (x - m)) * w1 + (1. - (1. - S1) * exp(-C2 * (x - S0))) * w2;
      }
      void main() {
        vec3 color = texture2D(tFrame, vUv).rgb;
        if (sharpen > 0.) {
          // Recover edges after upscaling, bounded by the neighbours to avoid halos.
          vec3 n = texture2D(tFrame, vUv + vec2(0., texel.y)).rgb, s = texture2D(tFrame, vUv - vec2(0., texel.y)).rgb;
          vec3 e = texture2D(tFrame, vUv + vec2(texel.x, 0.)).rgb, w = texture2D(tFrame, vUv - vec2(texel.x, 0.)).rgb;
          vec3 low = min(color, min(min(n, s), min(e, w))), high = max(color, max(max(n, s), max(e, w)));
          color = clamp(color + (color * 4. - n - s - e - w) * sharpen, low, high);
        }
        vec3 p = viewPosition(vUv);
        float distance = length(p);
        float ground = step(texture2D(tDepth, vUv).x, .99999);
        color *= mix(vec3(.30, .33, .40), vec3(1.), mix(1., texture2D(tOcclusion, vUv).r, ground));
        // Air between the camera and the landscape catches light around the sun.
        float facing = max(0., dot(cameraRotation * (p / distance), sunDirection));
        color += sunColor * ground * haze * (1. - exp(-distance / 260.)) * (.05 + .42 * pow(facing, 7.));
        // Low mist: density falls off exponentially with height, integrated along the view ray.
        if (mist.x > 0.) {
          float climb = (cameraRotation * p).y / mist.z;
          float through = exp(-max(0., eye.y - mist.y) / mist.z) * (abs(climb) > .001 ? (1. - exp(-climb)) / climb : 1.);
          color = mix(color, mistColor * (1. + .5 * pow(facing, 6.)), ground * min(.7, 1. - exp(-mist.x * min(distance, 260.) * through)));
        }
        // Shafts: bright sky smeared away from the sun, broken up by whatever stands in front.
        if (sunScreen.z > 0.) {
          vec3 shafts = vec3(0.);
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          for (int i = 0; i < 10; i++) {
            float a = (float(i) + jitter) / 10.;
            shafts += min(texture2D(tBloom, mix(vUv, sunScreen.xy, a * .8)).rgb, vec3(3.)) * (1. - a);
          }
          color += shafts * sunScreen.z * .045;
        }
        color += texture2D(tBloom, vUv).rgb * .13;
        color = curve(color * exposure);
        float grey = dot(color, vec3(.2126, .7152, .0722));
        color = mix(vec3(grey), color, saturation);
        color = mix(color * cool, color * warm, smoothstep(.08, .7, grey));
        vec2 edge = vUv - .5;
        color *= 1. - .42 * smoothstep(.32, .95, dot(edge, edge) * 1.9);
        color = clamp(color, 0., 1.);
        color = mix(color * 12.92, 1.055 * pow(color, vec3(1. / 2.4)) - .055, step(.0031308, color));
        color += (fract(52.9829189 * fract(dot(gl_FragCoord.xy + time, vec2(.06711056, .00583715)))) - .5) / 255.;
        gl_FragColor = vec4(color, 1.);
      }`);
  }

  _resize(scale, samples) {
    const { x, y } = this.renderer.getDrawingBufferSize(this.size);
    const width = Math.max(1, Math.round(x * scale)), height = Math.max(1, Math.round(y * scale));
    if (this.frame.samples !== samples) {
      this.frame.samples = samples;
      this.frame.dispose();
    }
    this.gradePass.uniforms.sharpen.value = scale < .99 ? .22 : 0;
    this.gradePass.uniforms.texel.value.set(1 / width, 1 / height);
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.frame.setSize(width, height);
    const half = [Math.max(1, width >> 1), Math.max(1, height >> 1)];
    this.occlusion.setSize(...half);
    this.occlusionBlur.setSize(...half);
    this.aoPass.uniforms.texel.value.set(1 / half[0], 1 / half[1]);
    this.brightPass.uniforms.texel.value.set(1 / width, 1 / height);
    this.bloom.forEach((level, i) => level.setSize(Math.max(1, width >> i + 1), Math.max(1, height >> i + 1)));
  }

  _draw(material, output) {
    this.quad.material = material;
    this.renderer.setRenderTarget(output);
    this.renderer.render(this.scene, this.camera);
  }

  render(scene, camera, { sun = null, sunColor = null, haze = 0, exposure = 1, look = null, mist = null, scale = 1, samples = 4 } = {}) {
    const { renderer } = this;
    this._resize(scale, samples);
    renderer.setRenderTarget(this.frame);
    renderer.render(scene, camera);

    // Full-screen passes neither clear nor touch the shadow map.
    const { autoClear } = renderer;
    const shadows = renderer.shadowMap.enabled;
    renderer.autoClear = false;
    renderer.shadowMap.enabled = false;
    try {
      this.aoPass.uniforms.invProjection.value.copy(camera.projectionMatrixInverse);
      this.aoPass.uniforms.scale.value = camera.projectionMatrix.elements[5] * .5;
      this._draw(this.aoPass, this.occlusion);
      this._draw(this.aoBlurPass, this.occlusionBlur);

      this._draw(this.brightPass, this.bloom[0]);
      for (let i = 1; i < BLOOM_LEVELS; i++) {
        const source = this.bloom[i - 1];
        this.downPass.uniforms.tInput.value = source.texture;
        this.downPass.uniforms.texel.value.set(1 / source.width, 1 / source.height);
        this._draw(this.downPass, this.bloom[i]);
      }
      for (let i = BLOOM_LEVELS - 1; i > 0; i--) {
        const source = this.bloom[i];
        this.upPass.uniforms.tInput.value = source.texture;
        this.upPass.uniforms.texel.value.set(1 / source.width, 1 / source.height);
        this._draw(this.upPass, this.bloom[i - 1]);
      }

      const grade = this.gradePass.uniforms;
      grade.cameraRotation.value.setFromMatrix4(camera.matrixWorld);
      if (sun) grade.sunDirection.value.copy(sun).normalize();
      if (sunColor) grade.sunColor.value.copy(sunColor);
      grade.haze.value = sun ? haze : 0;
      grade.exposure.value = exposure;
      grade.eye.value.setFromMatrixPosition(camera.matrixWorld);
      grade.mist.value.fromArray(look?.mist ?? [0, 0, 10]);
      if (mist) grade.mistColor.value.copy(mist);
      if (look?.mistColor !== undefined) grade.mistColor.value.setHex(look.mistColor);
      grade.saturation.value = look?.saturation ?? 1.07;
      grade.cool.value.fromArray(look?.cool ?? [.97, 1, 1.05]);
      grade.warm.value.fromArray(look?.warm ?? [1.03, 1.005, .965]);
      // Fade the shafts out as the sun leaves the view.
      const at = grade.sunScreen.value.set(0, 0, 0);
      if (sun && haze > .2) {
        const forward = this.forward.set(0, 0, -1).transformDirection(camera.matrixWorld).dot(grade.sunDirection.value);
        if (forward > .2) {
          at.copy(grade.sunDirection.value).multiplyScalar(500).add(grade.eye.value).project(camera);
          at.set(at.x * .5 + .5, at.y * .5 + .5, THREE.MathUtils.smoothstep(forward, .3, .75));
        }
      }
      grade.time.value = (grade.time.value + 7.13) % 97;
      this._draw(this.gradePass, null);
    } finally {
      renderer.autoClear = autoClear;
      renderer.shadowMap.enabled = shadows;
      renderer.setRenderTarget(null);
    }
  }

  dispose() {
    for (const buffer of [this.frame, this.occlusion, this.occlusionBlur, ...this.bloom]) buffer.dispose();
    for (const material of [this.aoPass, this.aoBlurPass, this.brightPass, this.downPass, this.upPass, this.gradePass]) material.dispose();
    this.quad.geometry.dispose();
  }
}
