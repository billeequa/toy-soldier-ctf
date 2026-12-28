import * as THREE from 'three';

/**
 * GRITTY PROCEDURAL PBR TEXTURE LIBRARY (CoD: World at War Aesthetic)
 * ===================================================================
 * Cached high-detail CanvasTextures (albedo + bump) for terrain, weathered
 * military steel, woodland camo fabric, stenciled wood crates, woven burlap
 * sandbags, weathered concrete, granite rock, and tree bark.
 * Generated once on load and reused everywhere for zero runtime overhead.
 */

const _cache = {};

function makeCanvas(size, drawFn) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  drawFn(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBumpCanvas(size, drawFn) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  drawFn(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function getTerrainTextures(repeat = 56) {
  if (!_cache.terrain) {
    const map = makeCanvas(512, (ctx, s) => {
      ctx.fillStyle = '#cfcdc4';
      ctx.fillRect(0, 0, s, s);
      // CoD:WaW style gritty organic soil/moss blotches
      for (let i = 0; i < 1200; i++) {
        const shade = 152 + Math.floor(Math.random() * 82);
        ctx.fillStyle = `rgba(${shade}, ${shade - 4}, ${shade - 10}, 0.24)`;
        ctx.beginPath();
        ctx.arc(Math.random() * s, Math.random() * s, 4 + Math.random() * 18, 0, Math.PI * 2);
        ctx.fill();
      }
      // Fine grass blades & earthy grain strokes
      for (let i = 0; i < 11000; i++) {
        const v = 128 + Math.floor(Math.random() * 105);
        ctx.fillStyle = `rgba(${v},${v},${v - 4},0.42)`;
        ctx.fillRect(Math.random() * s, Math.random() * s, 1.2 + Math.random() * 2.5, 1.5 + Math.random() * 5);
      }
      // Small scattered pebbles
      for (let i = 0; i < 420; i++) {
        const v = 90 + Math.floor(Math.random() * 90);
        ctx.fillStyle = `rgba(${v},${v},${v},0.45)`;
        ctx.fillRect(Math.random() * s, Math.random() * s, 3 + Math.random() * 4, 2 + Math.random() * 3);
      }
    });
    map.repeat.set(repeat, repeat);

    const bump = makeBumpCanvas(512, (ctx, s) => {
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 9000; i++) {
        const v = 55 + Math.floor(Math.random() * 145);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 4, 2 + Math.random() * 4);
      }
    });
    bump.repeat.set(repeat, repeat);
    _cache.terrain = { map, bump };
  }
  return _cache.terrain;
}

export function getMilitaryMetalTextures() {
  if (!_cache.metal) {
    const map = makeCanvas(256, (ctx, s) => {
      ctx.fillStyle = '#cfcfc8';
      ctx.fillRect(0, 0, s, s);
      // Grime, mud mottling, oil streaks
      for (let i = 0; i < 240; i++) {
        const v = 150 + Math.floor(Math.random() * 70);
        ctx.fillStyle = `rgba(${v},${v - 4},${v - 8},0.22)`;
        ctx.beginPath();
        ctx.arc(Math.random() * s, Math.random() * s, 4 + Math.random() * 18, 0, Math.PI * 2);
        ctx.fill();
      }
      // Riveted armor panel seams
      ctx.strokeStyle = 'rgba(40,44,48,0.45)';
      ctx.lineWidth = 2;
      ctx.strokeRect(4, 4, s - 8, s / 2 - 6);
      ctx.strokeRect(4, s / 2 + 2, s - 8, s / 2 - 6);
      ctx.fillStyle = 'rgba(55,60,65,0.6)';
      for (let x = 14; x < s - 10; x += 22) {
        ctx.fillRect(x, 10, 3, 3);
        ctx.fillRect(x, s / 2 - 10, 3, 3);
        ctx.fillRect(x, s / 2 + 8, 3, 3);
        ctx.fillRect(x, s - 12, 3, 3);
      }
      // Fine paint scratches
      ctx.strokeStyle = 'rgba(245,245,240,0.38)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 45; i++) {
        const x = Math.random() * s;
        const y = Math.random() * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (Math.random() - 0.5) * 26, y + (Math.random() - 0.5) * 10);
        ctx.stroke();
      }
    });

    const bump = makeBumpCanvas(256, (ctx, s) => {
      ctx.fillStyle = '#888888';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#383838';
      ctx.lineWidth = 3;
      ctx.strokeRect(4, 4, s - 8, s / 2 - 6);
      ctx.strokeRect(4, s / 2 + 2, s - 8, s / 2 - 6);
      ctx.fillStyle = '#d8d8d8';
      for (let x = 14; x < s - 10; x += 22) {
        ctx.fillRect(x, 10, 3, 3);
        ctx.fillRect(x, s / 2 - 10, 3, 3);
        ctx.fillRect(x, s / 2 + 8, 3, 3);
        ctx.fillRect(x, s - 12, 3, 3);
      }
    });
    _cache.metal = { map, bump };
  }
  return _cache.metal;
}

export function getWoodCrateTexture() {
  if (!_cache.wood) {
    _cache.wood = makeCanvas(256, (ctx, s) => {
      ctx.fillStyle = '#a47544';
      ctx.fillRect(0, 0, s, s);
      // Horizontal plank grain
      for (let y = 0; y < s; y += 32) {
        ctx.fillStyle = y % 64 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.05)';
        ctx.fillRect(0, y, s, 30);
        ctx.fillStyle = 'rgba(35,20,8,0.6)';
        ctx.fillRect(0, y + 30, s, 2);
      }
      for (let i = 0; i < 600; i++) {
        ctx.fillStyle = `rgba(55,32,12,${0.08 + Math.random() * 0.16})`;
        ctx.fillRect(Math.random() * s, Math.random() * s, 18 + Math.random() * 44, 1.5);
      }
      // Heavy outer frame slats & diagonal cross brace
      ctx.strokeStyle = '#6b4722';
      ctx.lineWidth = 18;
      ctx.strokeRect(9, 9, s - 18, s - 18);
      ctx.beginPath();
      ctx.moveTo(16, 16);
      ctx.lineTo(s - 16, s - 16);
      ctx.stroke();
      // Military stencil stripe
      ctx.fillStyle = 'rgba(30,30,26,0.55)';
      ctx.fillRect(46, 110, 164, 10);
      ctx.fillRect(72, 128, 112, 8);
    });
  }
  return _cache.wood;
}

export function getConcreteTexture() {
  if (!_cache.concrete) {
    _cache.concrete = makeCanvas(256, (ctx, s) => {
      ctx.fillStyle = '#a6aaa8';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 400; i++) {
        const v = 120 + Math.floor(Math.random() * 65);
        ctx.fillStyle = `rgba(${v},${v},${v - 3},0.28)`;
        ctx.fillRect(Math.random() * s, Math.random() * s, 4 + Math.random() * 14, 4 + Math.random() * 14);
      }
      // Weather stains & cracks (CoD:WaW bunker look)
      ctx.strokeStyle = 'rgba(42,46,44,0.45)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 14; i++) {
        let x = Math.random() * s;
        let y = Math.random() * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          x += (Math.random() - 0.5) * 32;
          y += (Math.random() - 0.5) * 32;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    });
  }
  return _cache.concrete;
}

export function getSandbagTexture() {
  if (!_cache.sandbag) {
    _cache.sandbag = makeCanvas(128, (ctx, s) => {
      ctx.fillStyle = '#b4a27d';
      ctx.fillRect(0, 0, s, s);
      // Woven burlap weave pattern
      ctx.strokeStyle = 'rgba(65,52,32,0.22)';
      ctx.lineWidth = 1;
      for (let i = 0; i < s; i += 4) {
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(s, i);
        ctx.moveTo(i, 0);
        ctx.lineTo(i, s);
        ctx.stroke();
      }
      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = 'rgba(60,48,28,0.16)';
        ctx.beginPath();
        ctx.arc(Math.random() * s, Math.random() * s, 2 + Math.random() * 8, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
  return _cache.sandbag;
}

export function getRockTexture() {
  if (!_cache.rock) {
    _cache.rock = makeCanvas(256, (ctx, s) => {
      ctx.fillStyle = '#7e8386';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 650; i++) {
        const v = 70 + Math.floor(Math.random() * 105);
        ctx.fillStyle = `rgba(${v},${v},${v - 2},0.35)`;
        ctx.fillRect(Math.random() * s, Math.random() * s, 4 + Math.random() * 18, 2 + Math.random() * 10);
      }
    });
  }
  return _cache.rock;
}

export function getBarkTexture() {
  if (!_cache.bark) {
    _cache.bark = makeCanvas(128, (ctx, s) => {
      ctx.fillStyle = '#5a3d24';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 240; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(28,16,6,0.4)' : 'rgba(110,78,48,0.28)';
        ctx.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 4, 16 + Math.random() * 34);
      }
    });
  }
  return _cache.bark;
}

export function getCamoUniformTexture() {
  if (!_cache.camo) {
    _cache.camo = makeCanvas(256, (ctx, s) => {
      // Neutral grayscale ripstop camo so team tint color multiplies cleanly!
      ctx.fillStyle = '#d4d4ce';
      ctx.fillRect(0, 0, s, s);
      // Organic woodland camo patches
      const shades = ['rgba(95,98,92,0.36)', 'rgba(145,148,140,0.32)', 'rgba(65,68,62,0.28)', 'rgba(230,228,220,0.25)'];
      for (let i = 0; i < 85; i++) {
        ctx.fillStyle = shades[i % shades.length];
        ctx.beginPath();
        ctx.ellipse(
          Math.random() * s,
          Math.random() * s,
          10 + Math.random() * 24,
          6 + Math.random() * 16,
          Math.random() * Math.PI,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      // Subtle ripstop cloth cross-grid
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 1;
      for (let i = 0; i < s; i += 6) {
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(s, i);
        ctx.moveTo(i, 0);
        ctx.lineTo(i, s);
        ctx.stroke();
      }
    });
  }
  return _cache.camo;
}

export function getWornApronTexture() {
  if (!_cache.apron) {
    _cache.apron = makeCanvas(256, (ctx, size) => {
      let seed = 7861;
      const next = () => {
        seed = seed * 16807 % 2147483647;
        return seed / 2147483647;
      };
      ctx.fillStyle = '#8b8b82';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 1500; i++) {
        const shade = 73 + Math.floor(next() * 102);
        ctx.fillStyle = `rgba(${shade},${shade},${shade - 5},0.23)`;
        ctx.fillRect(next() * size, next() * size, 1 + next() * 9, 1 + next() * 7);
      }
      ctx.strokeStyle = '#5e5c5066';
      ctx.lineWidth = 1;
      for (const row of [54, 124, 204]) {
        ctx.beginPath();
        ctx.moveTo(0, row);
        ctx.lineTo(size, row + 1);
        ctx.stroke();
      }
      for (const track of [104, 151]) {
        for (let i = 0; i < 25; i++) {
          ctx.fillStyle = '#403c3150';
          ctx.fillRect(track + next() * 3, 62 + i * 5, 4.5, 3 + next());
        }
      }
      const stain = ctx.createRadialGradient(128, 90, 3, 128, 90, 22);
      stain.addColorStop(0, '#413d3157');
      stain.addColorStop(1, '#413d3100');
      ctx.fillStyle = stain;
      ctx.fillRect(100, 60, 56, 60);
    });
  }
  return _cache.apron;
}
