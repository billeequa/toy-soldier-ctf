import * as THREE from '#three';
import { HelicopterVehicle, JeepVehicle } from './Vehicles.js';
import { AATruckVehicle, GunboatVehicle } from './SupportVehicles.js';
import { TankVehicle } from './Tank.js';
import { getFleetComposition } from '../core/MatchOptions.js';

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
  { kind: 'jeep', Vehicle: JeepVehicle, pad: (terrain, team, slot = 0) => terrain.getJeepPadPos(team, slot), radius: 2.6 },
  { kind: 'heli', Vehicle: HelicopterVehicle, pad: (terrain, team, slot = 0) => terrain.getHelipadPos(team, slot), radius: 7.5 },
  { kind: 'sam', Vehicle: AATruckVehicle, pad: (terrain, team, slot = 0) => terrain.getAASpawnPos(team, 'sam', slot), radius: 3.1 },
  { kind: 'tank', Vehicle: TankVehicle, pad: (terrain, team, slot = 0) => terrain.getTankPadPos(team, slot), radius: 3.0 },
  { kind: 'boat', Vehicle: GunboatVehicle, pad: (terrain, team, slot = 0) => terrain.getBoatSpawnPos(team, slot), radius: 3.1 },
];

export class VehicleFleet {
  constructor(engine) {
    this.engine = engine;
    this.classes = [];
    this._padMarkers = new Map();
    this._markerTime = 0;
  }

  start(teamSize, availability) {
    this.dispose();
    this.teamSize = teamSize;
    this.playerCount = teamSize * 2;
    this.limited = this.engine.selectedModeId === 'hardcore';
    this.composition = this.engine.terrain.mapDef.fleet ?? getFleetComposition(teamSize, this.engine.selectedModeId);
    this.capPerClass = Math.max(2, Math.max(...Object.values(this.composition)) * 2);
    this.tankCap = this.composition.tank * 2;
    this.classes = CLASSES
      .map((definition) => {
        const countPerTeam = availability?.[definition.kind] === false ? 0 : (this.composition[definition.kind] ?? 0);
        return {
          ...definition,
          countPerTeam,
          cap: countPerTeam * 2,
          remaining: VEHICLE_SPAWN_INTERVAL,
          nextTeam: 'blue',
        };
      })
      .filter((group) => group.countPerTeam > 0);
    for (const team of TEAMS) {
      for (const group of this.classes) {
        for (let slot = 0; slot < group.countPerTeam; slot++) {
          this._spawn(group, team, slot);
        }
      }
    }
    this._updatePadMarkers(0);
  }

  _spawn(group, team, slot = 0) {
    const { engine } = this;
    const padPos = group.pad(engine.terrain, team, slot);
    engine.terrain?.clearHulksNear?.(padPos, group.radius + 3.0);
    const spare = engine.vehicles.find((vehicle) =>
      !vehicle.alive && !vehicle.falling && vehicle.fleetClass === group.kind && vehicle.team === team && (vehicle.padSlot ?? 0) === slot
    ) || engine.vehicles.find((vehicle) =>
      !vehicle.alive && !vehicle.falling && vehicle.fleetClass === group.kind && vehicle.team === team
    );
    if (spare) {
      spare.padSlot = slot;
      spare.spawnPos.copy(padPos);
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
      spawnPos: padPos,
      spawnYaw: group.kind === 'boat' && engine.terrain.mapDef.carrier ? -Math.PI/2 : team === 'blue' ? 0 : Math.PI,
      aaKind: group.kind,
    });
    vehicle.fleetClass = group.kind;
    vehicle.padSlot = slot;
    vehicle.abandonedTime = 0;
    engine.vehicles.push(vehicle);
  }

  _padClear(group, team, slot = 0) {
    const { terrain, soldiers, vehicles } = this.engine;
    const { radius } = group;
    const pad = group.pad(terrain, team, slot);
    const close = (position, extra, height) => Math.abs(pad.y - position.y) < height &&
      Math.hypot(pad.x - position.x, pad.z - position.z) < radius + extra;
    return !soldiers.some((soldier) => soldier.alive && !soldier.vehicle && close(soldier.position, 0.45, 3.5)) &&
      !vehicles.some((vehicle) => vehicle.alive && close(vehicle.position, vehicle.hitRadius, 4.5));
  }

  _findOpenSlot(group, team) {
    for (let slot = 0; slot < group.countPerTeam; slot++) {
      if (this._padClear(group, team, slot)) return slot;
    }
    return -1;
  }

  update(dt) {
    if (this.limited) {
      this._updatePadMarkers(dt);
      return;
    }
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
      let didSpawn = false;
      if (active.length < group.cap) {
        const blueCount = active.filter((vehicle) => vehicle.team === 'blue').length;
        const redCount = active.length - blueCount;
        const candidates = [];
        const first = blueCount === redCount ? group.nextTeam : blueCount < redCount ? 'blue' : 'red';
        const second = first === 'blue' ? 'red' : 'blue';
        if ((first === 'blue' ? blueCount : redCount) < group.countPerTeam) candidates.push(first);
        if ((second === 'blue' ? blueCount : redCount) < group.countPerTeam) candidates.push(second);
        for (const team of candidates) {
          const slot = this._findOpenSlot(group, team);
          if (slot !== -1) {
            this._spawn(group, team, slot);
            group.nextTeam = team === 'blue' ? 'red' : 'blue';
            didSpawn = true;
            break;
          }
        }
      }
      if (!didSpawn && group.kind === 'heli') {
        const abandoned = active.find((vehicle) => {
          const slot = vehicle.padSlot ?? 0;
          return vehicle.abandonedTime >= VEHICLE_SPAWN_INTERVAL && this._padClear(group, vehicle.team, slot);
        });
        if (abandoned) {
          const slot = abandoned.padSlot ?? 0;
          abandoned.spawnPos.copy(group.pad(terrain, abandoned.team, slot));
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
    if (!terrain) return [];
    const entries = [];

    for (const group of this.classes) {
      if (this.limited) break;
      const active = vehicles.filter((v) => v.alive && v.fleetClass === group.kind);
      const blueCount = active.filter((v) => v.team === 'blue').length;
      const redCount = active.length - blueCount;
      const first = blueCount === redCount ? group.nextTeam : blueCount < redCount ? 'blue' : 'red';

      for (const team of TEAMS) {
        const teamCount = team === 'blue' ? blueCount : redCount;
        const missing = Math.max(0, group.countPerTeam - teamCount);
        let slotQueue = 0;

        for (let slot = 0; slot < group.countPerTeam; slot++) {
          const pad = group.pad(terrain, team, slot);
          const occupiedBySame = active.some((v) =>
            Math.abs(pad.y - v.position.y) < 4.5 &&
            Math.hypot(pad.x - v.position.x, pad.z - v.position.z) < group.radius + v.hitRadius
          );
          if (occupiedBySame) continue;

          let remaining = null;
          let total = VEHICLE_SPAWN_INTERVAL;
          let mode = 'spawn';

          if (slotQueue < missing) {
            const offsetWaves = (team === first ? 0 : 1) + slotQueue;
            remaining = group.remaining + offsetWaves * VEHICLE_SPAWN_INTERVAL;
            total = VEHICLE_SPAWN_INTERVAL * (offsetWaves + 1);
            slotQueue++;
          }

          if (remaining === null && group.kind === 'heli') {
            const abandoned = active.find((v) => v.team === team && (v.padSlot ?? 0) === slot && v.abandonedTime > 0.5);
            if (abandoned) {
              remaining = Math.max(0, VEHICLE_SPAWN_INTERVAL - abandoned.abandonedTime);
              total = VEHICLE_SPAWN_INTERVAL;
              mode = 'return';
            }
          }

          if (remaining === null) continue;
          const blocked = remaining <= 0.05 && !this._padClear(group, team, slot);
          entries.push({
            key: slot === 0 ? `${team}_${group.kind}` : `${team}_${group.kind}_${slot + 1}`,
            kind: group.kind,
            label: CLASS_LABELS[group.kind] || group.kind.toUpperCase(),
            team,
            slot,
            pad,
            remaining,
            total,
            mode,
            blocked,
          });
        }
      }
    }

    // Pilot Shack fixed-wing drone cooldown markers (same floating 3D HUD style as vehicle pads!)
    const deltaCooldown = this.engine.drones?.deltaCooldown;
    if (deltaCooldown && terrain.airfields) {
      for (const team of TEAMS) {
        const remaining = deltaCooldown[team] ?? 0;
        const airfield = terrain.airfields[team];
        if (!airfield || remaining <= 0.05) continue;
        entries.push({
          key: `${team}_pilot_shack`,
          kind: 'pilot_shack',
          label: 'PILOT SHACK',
          team,
          slot: 0,
          pad: airfield.shackPos,
          remaining,
          total: 30,
          mode: 'prep',
          blocked: false,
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
    const sub = entry.blocked ? 'PAD BLOCKED'
      : entry.mode === 'prep' ? 'DRONE PREP'
        : entry.mode === 'return' ? 'AUTO-RETURN' : 'SPAWNING IN';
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
      const hoverH = entry.kind === 'heli' ? 5.8 : entry.kind === 'pilot_shack' ? 4.5 : 4.5;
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
