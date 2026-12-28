import { HelicopterVehicle, JeepVehicle } from './Vehicles.js';
import { AATruckVehicle, GunboatVehicle } from './SupportVehicles.js';
import { TankVehicle } from './Tank.js';

const TEAMS = ['blue', 'red'];
export const VEHICLE_SPAWN_INTERVAL = 30;

const CLASSES = [
  { kind: 'jeep', Vehicle: JeepVehicle, pad: (terrain, team) => terrain.getJeepPadPos(team), radius: 2.6 },
  { kind: 'heli', Vehicle: HelicopterVehicle, pad: (terrain, team) => terrain.getHelipadPos(team), radius: 7.5 },
  { kind: 'sam', Vehicle: AATruckVehicle, pad: (terrain, team) => terrain.getAASpawnPos(team, 'sam'), radius: 3.1 },
  { kind: 'flak', Vehicle: AATruckVehicle, pad: (terrain, team) => terrain.getAASpawnPos(team, 'flak'), radius: 3.1 },
  { kind: 'tank', Vehicle: TankVehicle, pad: (terrain, team) => terrain.getTankPadPos(team), radius: 3.0 },
  { kind: 'boat', Vehicle: GunboatVehicle, pad: (terrain, team) => terrain.getBoatSpawnPos(team), radius: 3.1 },
];

export class VehicleFleet {
  constructor(engine) {
    this.engine = engine;
  }

  start(playerCount, availability) {
    this.playerCount = playerCount;
    this.capPerClass = Math.ceil(playerCount / 10) + 1;
    this.tankCap = Math.min(5, Math.max(4, Math.ceil(playerCount / 6) + 2));
    this.classes = CLASSES.filter(({ kind }) => availability?.[kind] !== false).map((definition) => ({
      ...definition, remaining: VEHICLE_SPAWN_INTERVAL, nextTeam: 'blue',
    }));
    for (const team of TEAMS) {
      for (const group of this.classes) this._spawn(group, team);
    }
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
      !vehicles.some((vehicle) => vehicle.alive &&
        (close(vehicle.position, vehicle.hitRadius, 4.5) || (vehicle.trailerPos && close(vehicle.trailerPos, 2, 3.5))));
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
          // For tank battles: reinforce BOTH teams on the wave whenever under tankCap and both pads are clear!
          const other = available === 'blue' ? 'red' : 'blue';
          if (group.kind === 'tank' && active.length + 1 < classCap && this._padClear(group, other)) {
            this._spawn(group, other);
          }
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
  }
}
