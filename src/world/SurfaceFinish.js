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

// Neutral tiles let the map and material colors carry the palette.
export function surfaceFinish(kind) {
  if (surfaces.has(kind)) return surfaces.get(kind);
  const texture = finishCanvas(512, 512, (ctx, size) => {
    const random = finishRandom(9087 + kind.charCodeAt(0));
    ctx.fillStyle = '#e8e6e1';
    ctx.fillRect(0, 0, size, size);
    const gradient = (x, y, radius, color) => {
      for (const dx of [-size, 0, size]) {
        for (const dy of [-size, 0, size]) {
          const cx = x + dx, cy = y + dy;
          if (cx + radius < 0 || cx - radius > size || cy + radius < 0 || cy - radius > size) continue;
          const spot = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
          spot.addColorStop(0, color);
          spot.addColorStop(1, '#00000000');
          ctx.fillStyle = spot;
          ctx.fillRect(cx - radius, cy - radius, 2 * radius, 2 * radius);
        }
      }
    };
    for (let i = 0; i < 180; i++) {
      gradient(random() * size, random() * size, 8 + random() * 58, i % 3 ? '#3a2c1d30' : '#ffffff72');
    }
    for (let i = 0; i < 9500; i++) {
      ctx.fillStyle = i % 3 ? '#3b322a32' : '#ffffff9e';
      ctx.fillRect(random() * size, random() * size, 1 + random() * 4, 1 + random() * 4);
    }

    if (kind === 'sand' || kind === 'stone') {
      for (let y = 0; y < size; y += 16) {
        ctx.beginPath();
        ctx.strokeStyle = y % 3 ? '#62473355' : '#fff4de88';
        ctx.lineWidth = kind === 'stone' ? 3.2 : 1.8;
        for (let x = 0; x <= size; x += 6) {
          ctx.lineTo(x, y + Math.sin(x / size * Math.PI * 4 + y / 34) * 5 + Math.sin(x / size * Math.PI * 8) * 2.2);
        }
        ctx.stroke();
      }
      if (kind === 'stone') {
        // Deep stratified rock fracture lines
        ctx.strokeStyle = '#2d292566';
        ctx.lineWidth = 2;
        for (let i = 0; i < 36; i++) {
          let x = random() * size, y = random() * size;
          ctx.beginPath();
          ctx.moveTo(x, y);
          for (let k = 0; k < 5; k++) {
            x += (random() - 0.5) * 48;
            y += (random() - 0.5) * 32;
            ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
    }

    if (kind === 'loam' || kind === 'coral' || kind === 'leaf') {
      for (let i = 0; i < 1100; i++) {
        const x = random() * size, y = random() * size;
        ctx.strokeStyle = i % 3 ? '#46432872' : '#f7f8c89e';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x - 4, y - 3, x + random() * 10 - 5, y - 6 - 12 * random());
        ctx.stroke();
      }
      // Small earth clods & pebbles for ground micro-contrast
      for (let i = 0; i < 380; i++) {
        ctx.fillStyle = i % 2 ? '#3f342744' : '#d5ccb855';
        ctx.beginPath();
        ctx.arc(random() * size, random() * size, 1.5 + random() * 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (kind === 'boards' || kind === 'corrugated' || kind === 'masonry' || kind === 'apron') {
      const step = kind === 'corrugated' ? 24 : kind === 'apron' ? 128 : 48;
      for (let i = 0; i < size; i += step) {
        ctx.fillStyle = '#4e443b85';
        if (kind === 'corrugated') {
          ctx.fillRect(i, 0, 5, size);
          ctx.fillStyle = '#ffffffaa';
          ctx.fillRect(i + 5, 0, 3, size);
        } else {
          ctx.fillRect(0, i, size, kind === 'apron' ? 4 : 3);
          ctx.fillStyle = '#ffffff80';
          ctx.fillRect(0, i + 3, size, 1.5);
          if (kind === 'masonry' || kind === 'apron') {
            ctx.fillStyle = '#5a4d4278';
            for (let joint = i % 96 ? 48 : 0; joint < size; joint += 96) ctx.fillRect(joint, i, 3, step);
          }
        }
      }
      for (let i = 0; i < 180; i++) {
        const x = random() * size, y = random() * size;
        ctx.fillStyle = i % 3 ? '#42382c58' : '#fffcf2b0';
        const grain = kind === 'boards';
        ctx.fillRect(x, y, grain ? 12 + random() * 68 : 2 + random() * 4, grain ? 1.5 : 4 + random() * 32);
      }
    }
  });
  texture.anisotropy = 8;
  surfaces.set(kind, texture);
  return texture;
}

export function surfaceBump(kind) {
  if (surfaceBumps.has(kind)) return surfaceBumps.get(kind);
  const bump = finishCanvas(256, 256, (ctx, size) => {
    const random = finishRandom(4133 + kind.charCodeAt(0));
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 2400; i++) {
      const v = 72 + Math.floor(random() * 112);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(random() * size, random() * size, 2 + random() * 5, 2 + random() * 5);
    }
    if (kind === 'sand' || kind === 'snow') {
      for (let y = 0; y < size; y += 10) {
        ctx.strokeStyle = y % 20 === 0 ? '#bcbcbc' : '#585858';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = 0; x <= size; x += 6) {
          ctx.lineTo(x, y + Math.sin(x / size * Math.PI * 4 + y * 0.1) * 3);
        }
        ctx.stroke();
      }
    } else if (kind === 'stone') {
      ctx.strokeStyle = '#303030';
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 28; i++) {
        let x = random() * size, y = random() * size;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          x += (random() - 0.5) * 34;
          y += (random() - 0.5) * 28;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  }, false);
  bump.anisotropy = 4;
  surfaceBumps.set(kind, bump);
  return bump;
}

// Project at consistent scale through walls split into door and window sections.
export function worldFinish(color, finish, meters, roughness = 0.87, reflectedLight = 0) {
  const material = new THREE.MeshStandardMaterial({
    color, map: surfaceFinish(finish), roughness, emissive: color, emissiveIntensity: reflectedLight,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.finishTile = { value: meters };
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
      .replace('#include <common>', '#include <common>\nuniform float finishTile;\nvarying vec3 vFinishPosition;\nvarying vec3 vFinishNormal;')
      .replace('#include <map_fragment>', `
        vec3 p = vFinishPosition / finishTile;
        vec3 n = abs(vFinishNormal);
        vec2 finishUv = n.y > max(n.x, n.z) ? p.xz : (n.x > n.z ? p.zy : p.xy);
        vec4 finishGrain = texture2D(map, finishUv);
        diffuseColor *= finishGrain;
      `)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= finishGrain.rgb;');
  };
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
