import * as THREE from '#three';

// The Cobra's instruments, drawn onto the screens of the panel in the cockpit
// itself. The FLIR view keeps its overlay because the camera leaves the cockpit.
const W = 1024, H = 384;
const GREEN = '#8dffa6', DIM = '#4f9c66', AMBER = '#ffd365', RED = '#ff7466', FACE = '#06120d';

export class CockpitPanel {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, fog: false });
    this.heli = null;
    this.drawnAt = 0;
    this.key = '';
  }

  /** Light the screens of the helicopter being flown; pass null when leaving. */
  attach(heli) {
    if (this.heli === heli) return;
    if (this.heli?.cockpitScreen) this.heli.cockpitScreen.material = this.heli.cockpitScreen.userData.off;
    this.heli = heli;
    if (heli?.cockpitScreen) heli.cockpitScreen.material = this.material;
    this.key = '';
  }

  update(data) {
    const now = performance.now();
    if (now - this.drawnAt < 66) return;
    const key = Object.values(data).join('|');
    if (key === this.key) return;
    this.key = key;
    this.drawnAt = now;
    this.draw(data);
    this.texture.needsUpdate = true;
  }

  text(value, x, y, size, color = GREEN, align = 'left') {
    const { ctx } = this;
    ctx.font = `700 ${size}px Consolas, monospace`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  key_(label, x, y) {
    const { ctx } = this;
    ctx.font = '700 20px Consolas, monospace';
    const width = ctx.measureText(label).width + 14;
    ctx.strokeStyle = DIM;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y - 13, width, 26);
    this.text(label, x + 7, y + 1, 20, '#c9ffd5');
    return x + width + 9;
  }

  bar(x, y, w, h, value, color, label) {
    const { ctx } = this;
    ctx.fillStyle = '#12281c';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * THREE.MathUtils.clamp(value, 0, 1), h);
    if (label) {
      ctx.shadowColor = '#000';
      ctx.shadowBlur = 5;
      this.text(label, x + w / 2, y + h / 2 + 1, 22, '#fff', 'center');
      ctx.shadowBlur = 0;
    }
  }

  screen(x, w) {
    const { ctx } = this;
    ctx.fillStyle = FACE;
    ctx.fillRect(x, 0, w, H);
    ctx.strokeStyle = '#1f4a31';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, 1.5, w - 3, H - 3);
  }

  draw(d) {
    const { ctx } = this;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0b0e0f';
    ctx.fillRect(0, 0, W, H);

    // Flight: attitude, speed, altitude and heading.
    this.screen(0, 322);
    ctx.save();
    ctx.beginPath();
    ctx.rect(70, 54, 182, 250);
    ctx.clip();
    ctx.translate(161, 179);
    ctx.rotate(d.roll);
    ctx.translate(0, d.pitch * 210);
    ctx.fillStyle = '#1d4b62';
    ctx.fillRect(-300, -500, 600, 500);
    ctx.fillStyle = '#4f3f22';
    ctx.fillRect(-300, 0, 600, 500);
    ctx.fillStyle = '#eafff0';
    ctx.fillRect(-300, -1.5, 600, 3);
    for (let i = -3; i <= 3; i++) if (i) ctx.fillRect(i % 2 ? -18 : -34, i * 37 - 1, i % 2 ? 36 : 68, 2);
    ctx.restore();
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(108, 179); ctx.lineTo(142, 179); ctx.lineTo(161, 194); ctx.lineTo(180, 179); ctx.lineTo(214, 179);
    ctx.stroke();
    this.text(`${d.heading}°`, 161, 30, 28, GREEN, 'center');
    this.text('SPD', 36, 146, 19, DIM, 'center');
    this.text(String(d.speed), 36, 182, 34, GREEN, 'center');
    this.text('m/s', 36, 214, 17, DIM, 'center');
    this.text('ALT', 287, 146, 19, DIM, 'center');
    this.text(String(d.altitude), 287, 182, 34, d.altitude < 8 ? AMBER : GREEN, 'center');
    this.text('m', 287, 214, 17, DIM, 'center');
    let x = this.key_('SPACE', 16, 346);
    x = this.key_('CTRL', x, 346);
    this.text('altitude', x + 2, 347, 21, DIM);

    // Weapons.
    this.screen(332, 370);
    const row = (y, key, name, value, level, color = GREEN) => {
      const at = this.key_(key, 348, y);
      this.text(name, at, y + 1, 23, color);
      this.text(value, 688, y + 1, 27, color, 'right');
      this.bar(348, y + 20, 340, 7, level, color);
    };
    row(30, 'LMB', 'MINIGUN', String(d.gun), d.gun / 1000, d.gun > 0 ? GREEN : RED);
    row(90, 'RMB', d.store || 'NO STORE', d.storeAmmo, d.storeReady, d.storeReady >= 1 ? GREEN : AMBER);
    row(150, 'SHIFT', d.airLock ? 'A2A LOCK' : 'A2A', d.aam, d.aamReady, d.airLock ? RED : d.aamReady >= 1 ? GREEN : AMBER);
    ctx.fillStyle = '#1f4a31';
    ctx.fillRect(348, 192, 340, 2);
    for (const [i, slot] of d.slots.entries()) {
      const column = i % 2, y = 218 + Math.floor(i / 2) * 38, left = 348 + column * 172;
      if (slot.active) { ctx.fillStyle = '#1c5a35'; ctx.fillRect(left - 4, y - 17, 168, 34); }
      this.text(`${i + 1} ${slot.name}`.slice(0, 11), left + 2, y + 1, 21, slot.ammo ? GREEN : RED);
      this.text(String(slot.ammo), left + 158, y + 1, 21, slot.ammo ? GREEN : RED, 'right');
    }
    if (d.status) {
      ctx.fillStyle = '#3b3310';
      ctx.fillRect(340, 300, 354, 76);
      const words = d.status.split(' '), lines = [''];
      for (const word of words) {
        if ((lines.at(-1) + word).length > 26) lines.push('');
        lines[lines.length - 1] += word + ' ';
      }
      lines.slice(0, 2).forEach((line, i) => this.text(line.trim(), 517, (lines.length > 1 ? 322 : 338) + i * 32, 22, AMBER, 'center'));
    }

    // Airframe and systems.
    this.screen(712, 312);
    this.bar(728, 18, 280, 38, d.hull / d.hullMax, d.hull / d.hullMax > .35 ? '#238a48' : '#b23a2c', `HULL ${d.hull}`);
    this.bar(728, 66, 280, 30, d.armor / Math.max(1, d.armorMax), '#23739c', `ARMOR ${d.armor}`);
    const line = (y, key, name, value, color = GREEN) => {
      const at = this.key_(key, 728, y);
      this.text(name, at, y + 1, 23, DIM);
      this.text(value, 1008, y + 1, 24, color, 'right');
    };
    line(136, 'R', 'FLARES', d.flares, d.flares === 'READY' ? GREEN : AMBER);
    line(184, 'V', 'FLIR', 'CAMERA');
    line(232, 'H', 'GUNNER', d.mode);
    line(280, 'E', 'BAIL OUT', '');
    this.text(d.phase, 868, 346, 24, d.phase === 'FLIGHT' ? DIM : AMBER, 'center');
  }
}
