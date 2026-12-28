import { finishCanvas, finishRandom } from './SurfaceFinish.js';

// Original albedo and bump tiles shared by vehicles, uniforms and props.
const _cache = {};

function makeCanvas(size, drawFn) {
  return finishCanvas(size, size, drawFn);
}

function makeBumpCanvas(size, drawFn) {
  return finishCanvas(size, size, drawFn, false);
}

export function getMilitaryMetalTextures() {
  if (!_cache.metal) {
    const map = makeCanvas(256, (ctx, s) => {
      const random = finishRandom(15986);
      ctx.fillStyle = '#e2e0d7';
      ctx.fillRect(0, 0, s, s);
      // Grime, mud mottling, oil streaks
      for (let i = 0; i < 240; i++) {
        const v = 150 + Math.floor(random() * 70);
        ctx.fillStyle = `rgba(${v},${v - 4},${v - 8},0.22)`;
        ctx.beginPath();
        ctx.arc(random() * s, random() * s, 4 + random() * 18, 0, Math.PI * 2);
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
        const x = random() * s;
        const y = random() * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (random() - 0.5) * 26, y + (random() - 0.5) * 10);
        ctx.stroke();
      }
      // Broad dust and oil run-off near panel edges, with individual chips above it.
      const wash = ctx.createLinearGradient(0, s * 0.56, 0, s);
      wash.addColorStop(0, '#67533e00');
      wash.addColorStop(1, '#826a4f99');
      ctx.fillStyle = wash;
      ctx.fillRect(0, s * 0.56, s, s * 0.44);
      for (let i = 0; i < 370; i++) {
        const x = random() * s, y = random() * s;
        ctx.fillStyle = i % 3 ? '#4c493f40' : '#fffbef99';
        ctx.fillRect(x, y, 1 + random() * 5, 1 + random() * 2);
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
      // Weather stains and cracks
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
    _cache.camo = makeCanvas(512, (ctx, s) => {
      const rand = finishRandom(31051);
      // High-contrast tactical multicam / ripstop weave so CoD/Fortnite soldiers pop cleanly!
      ctx.fillStyle = '#cfcfc6';
      ctx.fillRect(0, 0, s, s);
      const shades = ['rgba(62,68,60,0.46)', 'rgba(118,122,112,0.38)', 'rgba(42,46,40,0.36)', 'rgba(235,232,222,0.30)'];
      for (let i = 0; i < 160; i++) {
        ctx.fillStyle = shades[i % shades.length];
        ctx.beginPath();
        ctx.ellipse(
          rand() * s,
          rand() * s,
          14 + rand() * 38,
          8 + rand() * 24,
          rand() * Math.PI,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      // Fine ripstop weave + stitched tactical seam lines
      ctx.strokeStyle = 'rgba(0,0,0,0.11)';
      ctx.lineWidth = 1;
      for (let i = 0; i < s; i += 8) {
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

export function getSoldierFaceTexture() {
  if (!_cache.face) {
    _cache.face = makeCanvas(256, (ctx, s) => {
      // Smooth realistic skin tone base + facial shading + intense eyes & tactical greasepaint
      const grad = ctx.createRadialGradient(s * 0.5, s * 0.48, s * 0.08, s * 0.5, s * 0.5, s * 0.52);
      grad.addColorStop(0, '#eab994');
      grad.addColorStop(0.65, '#d59d74');
      grad.addColorStop(1, '#a97450');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);

      // Subtle hair/back-of-head wrap (u wraps horizontally; front face sits around x = 0.25 or 0.5 depending on rotation)
      ctx.fillStyle = '#241b15';
      ctx.fillRect(0, 0, s, s * 0.26);

      // Front face centered at u = 0.75 (for SphereGeometry facing +Z)
      const cx = s * 0.75;
      // Shaded eye sockets
      for (const side of [-1, 1]) {
        const ex = cx + side * 16;
        const ey = s * 0.47;
        ctx.fillStyle = 'rgba(85,52,34,0.34)';
        ctx.beginPath();
        ctx.ellipse(ex, ey, 11, 7, 0, 0, Math.PI * 2);
        ctx.fill();
        // Sclera & iris
        ctx.fillStyle = '#f3f5f8';
        ctx.beginPath();
        ctx.ellipse(ex, ey, 7.5, 4.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#253342';
        ctx.beginPath();
        ctx.arc(ex, ey, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0c1118';
        ctx.beginPath();
        ctx.arc(ex, ey, 1.9, 0, Math.PI * 2);
        ctx.fill();
        // Stern angled eyebrow
        ctx.strokeStyle = '#261b14';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(ex - side * 9, ey - 7);
        ctx.lineTo(ex + side * 9, ey - 10);
        ctx.stroke();
        // Subtle CoD tactical dark eye-black smudge under eyes
        ctx.fillStyle = 'rgba(28,32,26,0.48)';
        ctx.fillRect(ex - 9, ey + 6, 18, 4.5);
      }
      // Shaded nose bridge
      ctx.fillStyle = 'rgba(130,82,52,0.38)';
      ctx.fillRect(cx - 3, s * 0.48, 6, 18);
      // Gritty lower-face tactical dark gaiter/balaclava wrap
      ctx.fillStyle = '#23282c';
      ctx.fillRect(0, s * 0.62, s, s * 0.38);
      ctx.strokeStyle = '#384047';
      ctx.lineWidth = 2;
      for (let y = s * 0.66; y < s; y += 9) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(s, y);
        ctx.stroke();
      }
    });
  }
  return _cache.face;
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
