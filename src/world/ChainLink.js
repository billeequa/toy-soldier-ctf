import * as THREE from '#three';

const CELL = .16; // Metres across one diamond.
const TEXELS = 64;

// One diamond of galvanised wire, tiled across every panel.
function wireTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEXELS;
  const ctx = canvas.getContext('2d');
  for (const [color, width, shift] of [['#3d4a52', 11, 1.5], ['#aebbc1', 6, 0]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const offset of [-TEXELS, 0, TEXELS]) {
      ctx.moveTo(offset - 8, -8 + shift); ctx.lineTo(offset + TEXELS + 8, TEXELS + 8 + shift);
      ctx.moveTo(offset + TEXELS + 8, -8 + shift); ctx.lineTo(offset - 8, TEXELS + 8 + shift);
    }
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

/** Merge upright panels ({ x, y, z, length, height, alongX }) into one mesh. */
export function chainLink(panels) {
  const position = [], normal = [], uv = [], index = [];
  for (const { x, y, z, length, height, alongX } of panels) {
    const first = position.length / 3;
    for (const end of [-.5, .5]) for (const up of [0, 1]) {
      const along = end * length;
      position.push(alongX ? x + along : x, y + up * height, alongX ? z : z + along);
      normal.push(alongX ? 0 : 1, 0, alongX ? 1 : 0);
      uv.push(along / CELL, up * height / CELL);
    }
    index.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  // Blending fades the wire to a light haze with distance. A hard cut-out
  // would make it shimmer and then vanish as the mipmaps average out.
  const material = new THREE.MeshStandardMaterial({ map: wireTexture(), side: THREE.DoubleSide,
    transparent: true, alphaTest: .08, depthWrite: false, roughness: .55, metalness: .35 });
  material.userData.ownedMap = true;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Chain-link railings';
  mesh.receiveShadow = true;
  return mesh;
}
