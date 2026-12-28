import * as THREE from '#three';

const surfaces = new Map();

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
  const texture = finishCanvas(256, 256, (ctx, size) => {
    const random = finishRandom(9087 + kind.charCodeAt(0));
    ctx.fillStyle = '#ededeb';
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
    for (let i = 0; i < 110; i++) {
      gradient(random() * size, random() * size, 4 + random() * 31, i % 3 ? '#49392625' : '#ffffff70');
    }
    for (let i = 0; i < 3900; i++) {
      ctx.fillStyle = i % 3 ? '#463b3326' : '#ffffffaa';
      ctx.fillRect(random() * size, random() * size, 1 + random() * 3, 1 + random() * 3);
    }

    if (kind === 'sand' || kind === 'stone') {
      for (let y = 0; y < size; y += 13) {
        ctx.beginPath();
        ctx.strokeStyle = y % 3 ? '#74574140' : '#fff2dd70';
        ctx.lineWidth = kind === 'stone' ? 2.5 : 1.5;
        for (let x = 0; x <= size; x += 4) {
          ctx.lineTo(x, y + Math.sin(x / size * Math.PI * 4 + y / 28) * 3 + Math.sin(x / size * Math.PI * 8) * 1.2);
        }
        ctx.stroke();
      }
    }

    if (kind === 'loam' || kind === 'coral' || kind === 'leaf') {
      for (let i = 0; i < 440; i++) {
        const x = random() * size, y = random() * size;
        ctx.strokeStyle = i % 3 ? '#57533862' : '#ffffdca0';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x - 4, y - 2, x + random() * 8 - 4, y - 4 - 8 * random());
        ctx.stroke();
      }
    }

    if (kind === 'boards' || kind === 'corrugated' || kind === 'masonry' || kind === 'apron') {
      const step = kind === 'corrugated' ? 16 : kind === 'apron' ? 128 : 32;
      for (let i = 0; i < size; i += step) {
        ctx.fillStyle = '#5c504575';
        if (kind === 'corrugated') {
          ctx.fillRect(i, 0, 3, size);
          ctx.fillStyle = '#ffffffaa';
          ctx.fillRect(i + 3, 0, 2, size);
        } else {
          ctx.fillRect(0, i, size, kind === 'apron' ? 3 : 2);
          ctx.fillStyle = '#ffffff80';
          ctx.fillRect(0, i + 2, size, 1);
          if (kind === 'masonry' || kind === 'apron') {
            ctx.fillStyle = '#66584c6b';
            for (let joint = i % 64 ? 32 : 0; joint < size; joint += 64) ctx.fillRect(joint, i, 2, step);
          }
        }
      }
      for (let i = 0; i < 90; i++) {
        const x = random() * size, y = random() * size;
        ctx.fillStyle = i % 3 ? '#4a40334b' : '#fffcf2b0';
        const grain = kind === 'boards';
        ctx.fillRect(x, y, grain ? 8 + random() * 45 : 1 + random() * 3, grain ? 1 : 3 + random() * 22);
      }
    }
  });
  texture.anisotropy = 4;
  surfaces.set(kind, texture);
  return texture;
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
