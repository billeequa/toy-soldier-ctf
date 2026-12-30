import * as THREE from '#three';
import { HelicopterVehicle, JeepVehicle } from './Vehicles.js';
import { AATruckVehicle, GunboatVehicle } from './SupportVehicles.js';
import { TankVehicle } from './Tank.js';

const TEAMS = ['blue', 'red'];
export const VEHICLE_SPAWN_INTERVAL = 30;

const CLASS_LABELS = {
  jeep: 'TECHNICAL',
  heli: 'AH-1 COBRA',
  sam: 'SAM TRUCK',
  tank: 'M60 TANK',
  boat: 'PBR GUNBOAT',
};

const CLASSES = [
  { kind: 'jeep', Vehicle: JeepVehicle, pad: (terrain, team) => terrain.getJeepPadPos(team), radius: 2.6 },
  { kind: 'heli', Vehicle: HelicopterVehicle, pad: (terrain, team) => terrain.getHelipadPos(team), radius: 7.5 },
  { kind: 'sam', Vehicle: AATruckVehicle, pad: (terrain, team) => terrain.getAASpawnPos(team, 'sam'), radius: 3.1 },
  { kind: 'tank', Vehicle: TankVehicle, pad: (terrain, team) => terrain.getTankPadPos(team), radius: 3.0 },
  { kind: 'boat', Vehicle: GunboatVehicle, pad: (terrain, team) => terrain.getBoatSpawnPos(team), radius: 3.1 },
];

export class VehicleFleet {
  constructor(engine) {
    this.engine = engine;
    this.classes = [];
    this._padMarkers = new Map();
    this._markerTime = 0;
  }

  start(playerCount, availability) {
    this.dispose();
    this.playerCount = playerCount;
    this.capPerClass = Math.ceil(playerCount / 10) + 1;
    this.tankCap = Math.min(5, Math.max(4, Math.ceil(playerCount / 6) + 2));
    this.classes = CLASSES.filter(({ kind }) => availability?.[kind] !== false).map((definition) => ({
      ...definition, remaining: VEHICLE_SPAWN_INTERVAL, nextTeam: 'blue',
    }));
    for (const team of TEAMS) {
      for (const group of this.classes) this._spawn(group, team);
    }
    this._updatePadMarkers(0);
  }

  _spawn(group, team) {
    const { engine } = this;
    const spare = engine.vehicles.find((vehicle) =>
      !vehicle.alive && vehicle.fleetClass === group.kind && vehicle.team === team);
    if (spare) {
      spare.respawn(engine.terrain);
      spare.abandonedTime = 0;
      return;
    }

    const total = engine.vehicles.filter((vehicle) => vehicle.fleetClass === group.kind && vehicle.team === team).length;
    const suffix = total === 0 ? '' : `_${total + 1}`;
    const vehicle = new group.Vehicle({
      id: `${team}_${group.kind}${suffix}`,
      team,
      scene: engine.scene,
      spawnPos: group.pad(engine.terrain, team),
      spawnYaw: team === 'blue' ? 0 : Math.PI,
      aaKind: group.kind,
    });
    vehicle.fleetClass = group.kind;
    vehicle.abandonedTime = 0;
    engine.vehicles.push(vehicle);
  }

  _padClear(group, team) {
    const { terrain, soldiers, vehicles } = this.engine;
    const { radius } = group;
    const pad = group.pad(terrain, team);
    const close = (position, extra, height) => Math.abs(pad.y - position.y) < height &&
      Math.hypot(pad.x - position.x, pad.z - position.z) < radius + extra;
    return !soldiers.some((soldier) => soldier.alive && !soldier.vehicle && close(soldier.position, 0.45, 3.5)) &&
      !vehicles.some((vehicle) => vehicle.alive && close(vehicle.position, vehicle.hitRadius, 4.5));
  }

  update(dt) {
    const { terrain, vehicles } = this.engine;
    for (const vehicle of vehicles) {
      if (vehicle.type !== 'helicopter' || !vehicle.alive) continue;
      const airfield = terrain.airfields[vehicle.team];
      const parked = airfield.isServiceArea(vehicle.position) && vehicle.altitudeAGL < 1.3;
      vehicle.abandonedTime = !vehicle.occupants.some(Boolean) && !parked ? vehicle.abandonedTime + dt : 0;
    }

    for (const group of this.classes) {
      group.remaining = Math.max(0, group.remaining - dt);
      if (group.remaining > 0) continue;

      const active = vehicles.filter((vehicle) => vehicle.alive && vehicle.fleetClass === group.kind);
      const classCap = group.kind === 'tank' ? this.tankCap : this.capPerClass;
      let didSpawn = false;
      if (active.length < classCap) {
        const blueCount = active.filter((vehicle) => vehicle.team === 'blue').length;
        const redCount = active.length - blueCount;
        const first = blueCount === redCount ? group.nextTeam : blueCount < redCount ? 'blue' : 'red';
        const second = first === 'blue' ? 'red' : 'blue';
        const available = [first, second].find((team) => this._padClear(group, team));
        if (available) {
          this._spawn(group, available);
          group.nextTeam = available === 'blue' ? 'red' : 'blue';
          didSpawn = true;
        }
      }
      if (!didSpawn && group.kind === 'heli') {
        const abandoned = active.find((vehicle) =>
          vehicle.abandonedTime >= VEHICLE_SPAWN_INTERVAL && this._padClear(group, vehicle.team));
        if (abandoned) {
          abandoned.respawn(terrain);
          abandoned.abandonedTime = 0;
          didSpawn = true;
        }
      }
      if (didSpawn) group.remaining = VEHICLE_SPAWN_INTERVAL;
    }
    this._updatePadMarkers(dt);
  }

  /**
   * Computes active respawn/return countdown entries for every empty vehicle spawn pad.
   */
  getPadCooldowns() {
    const { terrain, vehicles } = this.engine;
    if (!terrain || !this.classes.length) return [];
    const entries = [];

    for (const group of this.classes) {
      const active = vehicles.filter((v) => v.alive && v.fleetClass === group.kind);
      const classCap = group.kind === 'tank' ? this.tankCap : this.capPerClass;
      const blueCount = active.filter((v) => v.team === 'blue').length;
      const redCount = active.length - blueCount;
      const first = blueCount === redCount ? group.nextTeam : blueCount < redCount ? 'blue' : 'red';
      const second = first === 'blue' ? 'red' : 'blue';

      for (const team of TEAMS) {
        const pad = group.pad(terrain, team);
        // Hide timer if a live vehicle of this same class is already sitting ready on this pad!
        const occupiedBySame = active.some((v) =>
          Math.abs(pad.y - v.position.y) < 4.5 &&
          Math.hypot(pad.x - v.position.x, pad.z - v.position.z) < group.radius + v.hitRadius
        );
        if (occupiedBySame) continue;

        let remaining = null;
        let total = VEHICLE_SPAWN_INTERVAL;
        let mode = 'spawn';

        if (active.length < classCap) {
          if (team === first) {
            remaining = group.remaining;
          } else if (team === second && active.length + 1 < classCap) {
            remaining = group.remaining + VEHICLE_SPAWN_INTERVAL;
            total = VEHICLE_SPAWN_INTERVAL * 2;
          }
        }

        if (remaining === null && group.kind === 'heli') {
          const abandoned = active.find((v) => v.team === team && v.abandonedTime > 0.5);
          if (abandoned) {
            remaining = Math.max(0, VEHICLE_SPAWN_INTERVAL - abandoned.abandonedTime);
            total = VEHICLE_SPAWN_INTERVAL;
            mode = 'return';
          }
        }

        if (remaining === null) continue;
        const blocked = remaining <= 0.05 && !this._padClear(group, team);
        entries.push({
          key: `${team}_${group.kind}`,
          kind: group.kind,
          label: CLASS_LABELS[group.kind] || group.kind.toUpperCase(),
          team,
          pad,
          remaining,
          total,
          mode,
          blocked,
        });
      }
    }
    return entries;
  }

  _getOrCreateMarker(entry) {
    let rec = this._padMarkers.get(entry.key);
    if (rec) return rec;

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 92;
    const ctx = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    const mat = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(5.4, 1.95, 1);
    sprite.renderOrder = 12;
    this.engine.scene.add(sprite);
    rec = { sprite, canvas, ctx, texture, lastSig: '' };
    this._padMarkers.set(entry.key, rec);
    return rec;
  }

  _drawMarker(rec, entry) {
    const secs = Math.max(0, Math.ceil(entry.remaining));
    const pct = entry.blocked ? 1 : Math.max(0, Math.min(1, 1 - entry.remaining / Math.max(1, entry.total)));
    const barStep = Math.round(pct * 40);
    const sig = `${entry.blocked ? 'B' : secs}|${entry.mode}|${barStep}`;
    if (sig === rec.lastSig) return;
    rec.lastSig = sig;

    const { ctx, canvas, texture } = rec;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const accent = entry.blocked ? '#fbbf24' : entry.team === 'blue' ? '#38bdf8' : '#f87171';
    const glow = entry.blocked ? 'rgba(251, 191, 36, 0.35)' : entry.team === 'blue' ? 'rgba(56, 189, 248, 0.32)' : 'rgba(248, 113, 113, 0.32)';

    // Tactical holographic backdrop
    ctx.fillStyle = 'rgba(10, 18, 28, 0.86)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(4, 4, w - 8, h - 8, 12);
    ctx.fill();
    ctx.stroke();

    // Subtle top accent bar
    ctx.fillStyle = glow;
    ctx.fillRect(10, 8, w - 20, 22);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 15px Consolas, monospace';
    ctx.fillStyle = '#e2e8f0';
    const sub = entry.blocked ? 'PAD BLOCKED' : entry.mode === 'return' ? 'AUTO-RETURN' : 'SPAWNING IN';
    ctx.fillText(`${entry.label} · ${sub}`, w / 2, 19);

    // Big crisp timer value
    ctx.font = '900 32px Consolas, monospace';
    ctx.fillStyle = entry.blocked ? '#fde047' : '#ffffff';
    ctx.fillText(entry.blocked ? 'CLEAR PAD' : `${secs}s`, w / 2, 52);

    // Progress bar at bottom
    const bx = 18;
    const by = h - 18;
    const bw = w - 36;
    const bh = 8;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = accent;
    ctx.fillRect(bx, by, Math.round(bw * pct), bh);

    texture.needsUpdate = true;
  }

  _updatePadMarkers(dt) {
    if (this.engine.headless || typeof document === 'undefined') return;
    this._markerTime += dt;
    const entries = this.getPadCooldowns();
    const activeKeys = new Set();

    for (const entry of entries) {
      activeKeys.add(entry.key);
      const rec = this._getOrCreateMarker(entry);
      this._drawMarker(rec, entry);
      const hoverH = entry.kind === 'heli' ? 5.8 : 4.5;
      const bob = Math.sin(this._markerTime * 2.4 + entry.pad.x * 0.1) * 0.22;
      rec.sprite.position.set(entry.pad.x, entry.pad.y + hoverH + bob, entry.pad.z);
      rec.sprite.visible = true;
    }

    for (const [key, rec] of this._padMarkers) {
      if (!activeKeys.has(key)) rec.sprite.visible = false;
    }
  }

  dispose() {
    for (const rec of this._padMarkers.values()) {
      rec.sprite.removeFromParent();
      rec.texture.dispose();
      rec.sprite.material.dispose();
    }
    this._padMarkers.clear();
  }
}
