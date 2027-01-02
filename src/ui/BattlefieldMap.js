const TEAM_COLORS = { blue: '#73b6ff', red: '#ff8b81' };
const TERRAIN_SIZE = 192;
const terrainImages = new WeakMap();

function getTerrainImage(terrain) {
  if (terrainImages.has(terrain)) return terrainImages.get(terrain);

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TERRAIN_SIZE;
  const ctx = canvas.getContext('2d');
  const raster = ctx.createImageData(TERRAIN_SIZE, TERRAIN_SIZE);
  const water = terrain.getWaterLevel() ?? -Infinity;
  const color = Number.parseInt(terrain.mapDef.colors.mid.replace('#', ''), 16);
  const base = [color >> 16, (color >> 8) & 255, color & 255];
  const extent = terrain.halfSize;
  for (let row = 0; row < TERRAIN_SIZE; row++) {
    const z = ((row + 0.5) / TERRAIN_SIZE * 2 - 1) * extent;
    for (let col = 0; col < TERRAIN_SIZE; col++) {
      const x = ((col + 0.5) / TERRAIN_SIZE * 2 - 1) * extent;
      const y = terrain.getHeight(x, z);
      const contour = y >= 0 && y % 5 < 0.43 ? 14 : 0;
      const height = Math.min(38, Math.max(0, y * 1.6));
      const i = (row * TERRAIN_SIZE + col) * 4;
      if (y < water) {
        raster.data[i] = 27;
        raster.data[i + 1] = y > water - 0.4 ? 104 : 76;
        raster.data[i + 2] = y > water - 0.4 ? 122 : 107;
      } else {
        raster.data[i] = base[0] * 0.64 + height + contour;
        raster.data[i + 1] = base[1] * 0.69 + height + contour;
        raster.data[i + 2] = base[2] * 0.69 + height + contour;
      }
      raster.data[i + 3] = 255;
    }
  }
  ctx.putImageData(raster, 0, 0);
  // Bake the permanent routes and building footprints once. Dynamic markers
  // stay exclusive to the minimap and the deployment screen.
  const unit = TERRAIN_SIZE / (2 * extent);
  const plot = value => (value + extent) * unit;
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [index, [route, width]] of terrain.travelRoutes.entries()) {
    ctx.beginPath();
    for (const [x, z] of route) ctx.lineTo(plot(x), plot(z));
    ctx.lineWidth = 2 * width * unit + 0.75;
    ctx.strokeStyle = 'rgba(42,34,24,0.47)';
    ctx.stroke();
    ctx.lineWidth = 2 * width * unit;
    ctx.strokeStyle = index === 0 ? '#dfc99d' : index === 1 ? '#c2a678' : '#f1deae';
    ctx.setLineDash(index >= 2 ? [2, 1] : []);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const line of terrain.trenches) {
    ctx.beginPath();
    for (const dx of [-17, -10, -4, 4, 10, 17]) {
      const offset = !line.plan && Math.abs(dx) >= 10 ? 3 * line.facing : 0;
      ctx.lineTo(plot(line.x + dx), plot(line.z + offset));
    }
    ctx.lineWidth = 5 * unit;
    ctx.strokeStyle = '#493427';
    ctx.stroke();
    ctx.lineWidth = 2 * unit;
    ctx.strokeStyle = '#ba9165';
    ctx.stroke();
  }
  for (const site of terrain.structureSites) {
    const box = [plot(site.x - site.w / 2), plot(site.z - site.d / 2), site.w * unit, site.d * unit];
    ctx.fillStyle = site.plan === 'gallery' ? '#ffcc54' : '#efdcc0';
    ctx.fillRect(...box);
    ctx.lineWidth = 0.85;
    ctx.strokeStyle = '#2c342f';
    ctx.strokeRect(...box);
  }
  terrainImages.set(terrain, canvas);
  return canvas;
}

export function drawTerrainMap(canvas, terrain) {
  const ctx = canvas.getContext('2d');
  ctx.drawImage(getTerrainImage(terrain), 0, 0, canvas.width, canvas.height);
}

function drawGrid(ctx, size, extent) {
  const height = size / 6;
  ctx.strokeStyle = 'rgba(234,244,249,0.23)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 6; i++) {
    const offset = i * height;
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset, size);
    ctx.moveTo(0, offset);
    ctx.lineTo(size, offset);
  }
  ctx.stroke();
  ctx.font = 'bold 14px system-ui';
  ctx.fillStyle = '#e4ebef';
  ctx.strokeStyle = '#182631';
  ctx.lineWidth = 3;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 6; i++) {
    const offset = (i + 0.5) * height;
    const letter = 'ABCDEF'[i];
    ctx.strokeText(letter, offset, 16);
    ctx.fillText(letter, offset, 16);
    ctx.strokeText(String(i + 1), 16, offset);
    ctx.fillText(String(i + 1), 16, offset);
  }
  const length = size * 100 / (extent * 2);
  ctx.beginPath();
  ctx.moveTo(size - 24 - length, size - 22);
  ctx.lineTo(size - 24, size - 22);
  ctx.strokeStyle = '#f0f4f7';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = '#182631';
  ctx.lineWidth = 3;
  ctx.strokeText('100 m', size - 24 - length / 2, size - 37);
  ctx.fillText('100 m', size - 24 - length / 2, size - 37);
}

export function drawMinimap(canvas, engine) {
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const { terrain, player } = engine;
  const extent = terrain.halfSize;
  const plot = (coordinate) => (coordinate + extent) * size / (2 * extent);
  const circle = (position, size, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(plot(position.x), plot(position.z), size, 0, 2 * Math.PI);
    ctx.fill();
  };

  drawTerrainMap(canvas, terrain);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  for (const [team, base] of Object.entries(terrain.airfields)) {
    const x = plot(base.x);
    const y = plot(base.z);
    const r = 3.6;
    ctx.fillStyle = '#182631';
    ctx.strokeStyle = TEAM_COLORS[team];
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.strokeRect(x - r, y - r, r * 2, r * 2);
  }

  // Friendly gun, the reach it cannot fire inside, and shells on the way.
  const battery = engine.artillery?.forTeam(player.team);
  if (battery) {
    const x = plot(battery.position.x), y = plot(battery.position.z);
    ctx.fillStyle = '#182631';
    ctx.strokeStyle = battery.team === 'neutral' ? '#ffcb54' : TEAM_COLORS[player.team];
    ctx.beginPath();
    ctx.moveTo(x, y - 4.4); ctx.lineTo(x + 4.2, y + 3.4); ctx.lineTo(x - 4.2, y + 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (player.activeDrone?.kind === 'spotter') {
      ctx.strokeStyle = '#ff9b7a';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(x, y, 300 * size / (2 * extent), 0, 2 * Math.PI);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const shot of battery.shots) circle(shot, 2.6, '#ffb469');
  }

  for (const vehicle of engine.vehicles) {
    if (!vehicle.alive) continue;
    const r = 1.6;
    const occTeam = vehicle.getOccupiedTeam?.() ?? null;
    if (vehicle.type === 'aa_truck' && (occTeam ?? vehicle.team) !== player.team &&
        !terrain.hasLineOfSight(engine.camera.position, vehicle.getTurretEyePos())) continue;
    ctx.fillStyle = occTeam
      ? TEAM_COLORS[occTeam]
      : (vehicle.type === 'helicopter' ? '#f0cd80' : '#d4dde1');
    ctx.fillRect(plot(vehicle.position.x) - r, plot(vehicle.position.z) - r, r * 2, r * 2);
  }
  for (const soldier of engine.soldiers) {
    if (!soldier.alive || soldier.isPlayer) continue;
    circle(soldier.position, 1.8, TEAM_COLORS[soldier.team]);
  }
  for (const drone of engine.drones.drones) {
    if (drone.alive) circle(drone.position, 2.4, TEAM_COLORS[drone.team]);
  }

  for (const marker of engine.mode?.getMinimapMarkers() || []) {
    const x = plot(marker.x);
    const y = plot(marker.z);
    const r = 5.2;
    ctx.strokeStyle = '#edf3f6';
    ctx.fillStyle = marker.color;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (marker.label) {
      ctx.fillStyle = '#102129';
      ctx.font = 'bold 8px system-ui';
      ctx.fillText(marker.label, x, y);
    }
  }

  if (!player.alive) return;
  const view = player.activeDrone?.alive ? player.activeDrone : player;
  const heading = view !== player ? view.yaw : player.vehicle?.yaw ?? engine.cameraRig.yaw;
  const r = 6;
  ctx.save();
  ctx.translate(plot(view.position.x), plot(view.position.z));
  ctx.rotate(Math.PI - heading);
  ctx.fillStyle = '#fff6d6';
  ctx.strokeStyle = '#122530';
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.65, r * 0.64);
  ctx.lineTo(0, r * 0.32);
  ctx.lineTo(-r * 0.65, r * 0.64);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// Names go on the outer side of their building, or the nearest free spot around it.
function labelPlacer(ctx, size) {
  const taken = [];
  return (text, x, y, side, gap) => {
    const width = ctx.measureText(text).width, height = 13;
    const beside = s => s * (gap + width / 2);
    const spots = [[beside(side), 0], [beside(-side), 0]];
    for (const step of [1, 2, 3]) {
      for (const dy of [-height * step, height * step]) {
        spots.push([beside(side), dy], [0, dy], [beside(-side), dy]);
      }
    }
    const boxes = spots.map(([dx, dy]) => ({
      x: Math.min(size - 4 - width / 2, Math.max(4 + width / 2, x + dx)), y: y + dy,
    }));
    const free = box => box.y > height && box.y < size - height && !taken.some(other =>
      Math.abs(other.x - box.x) < (other.width + width) / 2 + 3 && Math.abs(other.y - box.y) < height);
    const box = boxes.find(free) ?? boxes[0];
    taken.push({ ...box, width });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeText(text, box.x, box.y);
    ctx.fillText(text, box.x, box.y);
  };
}

export class BattlefieldMap {
  constructor(engine) {
    this.engine = engine;
    this.overlay = document.getElementById('battlefield-map-overlay');
    this.canvas = document.getElementById('battlefield-map-canvas');
    this.title = document.getElementById('battlefield-map-title');
    this.closeButton = document.getElementById('btn-close-battlefield-map');
    this.closeButton.addEventListener('click', () => engine.setBattlefieldMapOpen(false));
  }

  setOpen(open) {
    this.overlay.classList.toggle('hidden', !open);
    if (!open) return;
    const terrain = this.engine.terrain;
    if (terrain !== this.terrain) {
      this.terrain = terrain;
      this.title.textContent = terrain.mapDef.name;
      // Laid out on a 600 unit square and drawn at twice that, to stay sharp on large displays.
      const size = 600;
      this.canvas.width = this.canvas.height = size * 2;
      drawTerrainMap(this.canvas, terrain);
      const ctx = this.canvas.getContext('2d');
      const unit = size / (2 * terrain.halfSize);
      const placeLabel = labelPlacer(ctx, size);
      ctx.save();
      ctx.scale(2, 2);
      drawGrid(ctx, size, terrain.halfSize);
      ctx.font = 'bold 12px system-ui';
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      if (terrain.mapDef.carrier) {
        ctx.fillStyle = '#ffdb73';
        for (const [label, x, z] of [['Island gun', terrain.artillerySites.neutral.x, -28], ['Well deck', -53, -104], ['Well deck', -53, 104]]) {
          placeLabel(label, size / 2 + unit * x, size / 2 + unit * z, 0, 0);
        }
      }
      for (const site of terrain.structureSites) {
        ctx.fillStyle = site.plan === 'gallery' ? '#ffdb73' : '#fff4d9';
        placeLabel(site.name, size / 2 + unit * site.x, size / 2 + unit * site.z,
          Math.sign(site.x) || 1, unit * site.w / 2 + 5);
      }
      ctx.restore();
    }
    this.closeButton.focus();
  }
}
