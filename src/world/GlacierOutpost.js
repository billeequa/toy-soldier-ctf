import * as THREE from '#three';
import { finishCanvas, finishRandom } from './SurfaceFinish.js';

export const glacierOutpost = {
  id: 'glacier_outpost',
  name: 'Glacier Outpost',
  halfSize: 200,
  baseZ: 146,
  airbaseX: -33,
  light: { position: [-100, 84, 52], fill: 1.25, rim: .68 },
  skyTop: '#476c97', skyHorizon: '#dbedf9',
  fogColor: 0xc0dbe8, fogNear: 120, fogFar: 380,
  hemiSky: 0xcde6ff, hemiGround: 0x778ba7, sunColor: 0xffe5ce, sunIntensity: 1.45,
  waterLevel: 4, waterColor: 0x123d58, waterShallow: 0x549cb3,
  riverCenterX: z => 71 + Math.sin(z * .016) * 7,
  groundStyle: 'snow', propStyle: 'snow_pine', breakableIce: true,
  colors: {
    wet: '#5b8b9e', low: '#bfd5e4', mid: '#e2ecf4', high: '#f0f5ff',
    slope: '#728ba7', path: '#899aa9', rock: 0x8199b7, crate: 0x728590,
    leaf: 0x415e6b, leafAlt: 0x7892a1, trunk: 0x515465,
  },
  getHeight(x, z) {
    const channel = Math.abs(x - this.riverCenterX(z));
    const shape = THREE.MathUtils.smoothstep(channel, 17, 34);
    const cliffs = 29 * Math.exp(-((x + 77 + Math.sin(z * .018) * 14) ** 2) / 1200) +
      23 * Math.exp(-((x - 133) ** 2) / 950);
    const ridges = (Math.sin(x * .043 + z * .032) + Math.cos(z * .055) * .45) * 1.9;
    return THREE.MathUtils.lerp(-6.5 + Math.sin(z * .041), 7.2 + cliffs + ridges, shape);
  },
  landmark: {
    name: 'Aurora Research Station', site: [-30, -1, 12],
    path: [[-41, -102, 14], [-44, -57, 18], [-30, -12, 12], [-30, 10, 12], [-45, 56, 18], [-43, 105, 14]],
    spur: [[-70, -4, 24], [-50, -4, 18], [-30, -1, 12], [0, 0, 8]],
    outpost: ['East Shore Beacon', 121, 73, 22, 'post'],
    description: 'Take the geothermal vents, flank through cliff ice caves, or cross breakable shelf ice above the frozen fjord.',
  },
  battlefield: {
    objectives: [['A', 'South Steam Vent', 11, -83, 8], ['B', 'Geothermal Field', 12, 0, 8], ['C', 'North Steam Vent', 12, 82, 8]],
    road: [[-2, -109, 8], [-7, -57, 8.6], [-4, -10, 8], [-5, 37, 8], [-3, 104, 8]],
    flank: [[28, -111, 8], [29, -52, 8], [28, 0, 8], [29, 52, 8], [28, 109, 8]],
    buildings: [
      ['South Ice Cavern', -50, -60, 18, 'ice_cave', 0xa9d2e9],
      ['North Ice Cavern', -51, 59, 18, 'ice_cave', 0xb6dce9],
      ['Vent Pump House', 26, -42, 8, 'warehouse', 0x98aebf],
      ['Satellite Control', -18, 42, 9, 'relay', 0xa7b8c2],
      ['Fjord Landing', 111, -57, 10, 'post', 0x8caac1],
    ],
    cover: [[12, -113, 'rock'], [23, -69, 'crate'], [-19, -43, 'sandbag'], [4, -18, 'rock'],
      [22, 13, 'sandbag'], [-17, 27, 'rock'], [23, 67, 'crate'], [9, 104, 'rock']],
    wall: 0xbed9e7, roof: 0x4e708e, interior: 0xa7c1d7, finish: 'corrugated', accent: '#90dce7',
  },
};

const CELL = 11;

export class SeaIce {
  constructor(terrain) {
    this.terrain = terrain;
    this.surface = terrain.getWaterLevel() + .085;
    this.tiles = new Map();
    this.broken = new Set();
    this.revision = 0;
    const def = terrain.mapDef;
    for (let row = -Math.floor(terrain.halfSize / CELL) + 1; row < Math.floor(terrain.halfSize / CELL) - 1; row++) {
      const z = (row + .5) * CELL;
      const center = def.riverCenterX(z);
      const channelHalf = 10 + (Math.sin(row * .66) + 1) * 4;
      for (let column = Math.floor((center - 70) / CELL); column <= Math.ceil((center + 70) / CELL); column++) {
        const x = (column + .5) * CELL;
        if (Math.abs(x - center) < channelHalf + CELL / 2 ||
            this.terrain.getHeight(x, z) >= this.surface - .65) continue;
        const edge = Math.abs(x - center);
        // A wide central lead stays open for boats. Breaks in the shelves give both shores access.
        if (edge < 29 && Math.sin(row * 2.41 + column * .47) < -.72) continue;
        const key = this.key(x, z);
        this.tiles.set(key, { x, z, index: this.tiles.size });
      }
    }
    if (!terrain.headless) this.buildMesh();
  }

  key(x, z) { return Math.floor(z / CELL) * 512 + Math.floor(x / CELL); }

  supports(x, z) {
    const key = this.key(x, z);
    return this.tiles.has(key) && !this.broken.has(key);
  }

  buildMesh() {
    const texture = finishCanvas(256, 256, (ctx, size) => {
      const ramp = ctx.createLinearGradient(0, 0, size, size);
      ramp.addColorStop(0, '#b8d7e6');
      ramp.addColorStop(.55, '#7dabbf');
      ramp.addColorStop(1, '#a6cadb');
      ctx.fillStyle = ramp;
      ctx.fillRect(0, 0, size, size);
      const random = finishRandom(3901);
      for (let i = 0; i < 32; i++) {
        ctx.strokeStyle = i % 3 ? '#e1f6fff0' : '#2b6d92a0';
        ctx.lineWidth = i % 4 === 0 ? 2.2 : .8;
        ctx.beginPath();
        const x = random() * size, y = random() * size;
        ctx.moveTo(x, y);
        ctx.lineTo(x + 12 + random() * 28, y - random() * 16);
        ctx.lineTo(x + 35 + random() * 38, y + random() * 24);
        ctx.stroke();
      }
    });
    const material = new THREE.MeshStandardMaterial({ map: texture, roughness: .48, metalness: .09 });
    material.userData.ownedMap = true;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL + .025, .24, CELL + .025), material, this.tiles.size);
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const matrix = new THREE.Matrix4();
    const tint = new THREE.Color();
    for (const tile of this.tiles.values()) {
      this.mesh.setMatrixAt(tile.index, matrix.makeTranslation(tile.x, this.surface - .12, tile.z));
      const shade = .88 + .12 * Math.sin(tile.x * .35 + tile.z * .11);
      this.mesh.setColorAt(tile.index, tint.setRGB(shade, shade, 1));
    }
    this.terrain.group.add(this.mesh);
  }

  breakTile(key) {
    const tile = this.tiles.get(key);
    if (!tile || this.broken.has(key)) return false;
    this.broken.add(key);
    if (this.mesh) {
      this.mesh.setMatrixAt(tile.index, new THREE.Matrix4().makeScale(0, 0, 0));
      this.mesh.instanceMatrix.addUpdateRange(tile.index * 16, 16);
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    return true;
  }

  breakFromBlast(center, radius, damage, engine, shell) {
    const reach = Math.min(17, radius * (shell ? 1.05 : .7));
    if (damage < 45 || Math.abs(center.y - this.surface) > reach * .8) return;
    let changed = false;
    for (let row = Math.floor((center.z - reach) / CELL); row <= Math.floor((center.z + reach) / CELL); row++) {
      for (let col = Math.floor((center.x - reach) / CELL); col <= Math.floor((center.x + reach) / CELL); col++) {
        const tile = this.tiles.get(row * 512 + col);
        if (!tile || Math.hypot(Math.max(0, Math.abs(tile.x - center.x) - CELL * .5),
          Math.max(0, Math.abs(tile.z - center.z) - CELL * .5)) > reach) continue;
        if (this.breakTile(row * 512 + col)) {
          changed = true;
          engine?.effects.spawnWaterWake({ x: tile.x, y: this.surface, z: tile.z }, { x: .75, z: .25 }, 13);
        }
      }
    }
    if (changed) {
      this.revision++;
      this.terrain.navigation?.clearCache();
    }
  }

  sync(revision, broken) {
    if (revision === this.revision) return;
    for (const key of broken) this.breakTile(key);
    this.revision = revision;
    this.terrain.navigation?.clearCache();
  }
}

export function buildVents(terrain) {
  terrain.steamVents = [];
  for (const point of terrain.conquestPoints) {
    const x = point.x + 5, z = point.z - 3;
    const y = terrain.getHeight(x, z);
    terrain.steamVents.push({ x, y: y + .28, z });
    if (terrain.headless) continue;
    const ring = new THREE.Mesh(new THREE.RingGeometry(1, 5, 18).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x386c77, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -3 }));
    const positions = ring.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      positions.setY(i, terrain.getHeight(x + positions.getX(i), z + positions.getZ(i)) - y + .032);
    }
    ring.position.set(x, y, z);
    terrain.group.add(ring);
  }
}
