import * as THREE from '#three';
import { BaseMode } from './BaseMode.js';

const CAPTURE_RADIUS = 13;
const CAPTURE_TIME = 4;
const BLEED_INTERVAL = 4;
export const OBJECTIVE_COLORS = {
  blue: '#60a5fa', red: '#f87171', neutral: '#d8e3ef', contested: '#fbbf24',
};

export class ConquestMode extends BaseMode {
  constructor(engine) {
    super(engine, { name: 'CONQUEST' });
    const tickets = engine.matchOptions?.tickets ?? Math.max(100, engine.teamSize * 8);
    this.scores = { blue: tickets, red: tickets };
    this.points = [];
    this.bleedTimer = 0;
  }

  onStart() {
    const { terrain, scene } = this.engine;
    this.points = terrain.conquestPoints.map((site) => {
      const position = new THREE.Vector3(site.x, site.y ?? terrain.getHeight(site.x, site.z), site.z);
      const state = {
        ...site, position,
        owner: null, progress: 0, capturingTeam: null, contested: false, underAttack: false,
      };
      if (this.engine.headless) return state;

      const marker = new THREE.Group();
      marker.position.copy(position);

      const material = new THREE.MeshLambertMaterial({ color: OBJECTIVE_COLORS.neutral });
      // A plain flagpole. Team color lives on the cloth and the boundary.
      const poleMaterial = new THREE.MeshStandardMaterial({ color: 0xb9c0c4, roughness: .5, metalness: .4 });
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 7, 8), poleMaterial);
      mast.position.y = 3.5;
      mast.castShadow = true;
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), poleMaterial);
      finial.position.y = 7.05;
      const clothGeometry = new THREE.PlaneGeometry(2.5, 1.5, 10, 1).translate(1.3, 6.15, 0);
      const cloth = clothGeometry.attributes.position;
      for (let i = 0; i < cloth.count; i++) cloth.setZ(i, Math.sin(cloth.getX(i) * 2.6) * .09 * cloth.getX(i));
      clothGeometry.computeVertexNormals();
      material.side = THREE.DoubleSide;
      const flag = new THREE.Mesh(clothGeometry, material);
      flag.castShadow = true;
      marker.add(mast, finial, flag);

      // Follow the terrain so the boundary stays visible even on slopes.
      const boundary = [];
      for (let i = 0; i < 72; i++) {
        const angle = i * Math.PI * 2 / 72;
        const x = Math.cos(angle) * CAPTURE_RADIUS;
        const z = Math.sin(angle) * CAPTURE_RADIUS;
        boundary.push(new THREE.Vector3(x, (site.y ?? terrain.getHeight(site.x + x, site.z + z)) - position.y + 0.20, z));
      }
      const ring = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(boundary),
        new THREE.LineBasicMaterial({ color: OBJECTIVE_COLORS.neutral })
      );
      marker.add(ring);

      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 64;
      const ctx = canvas.getContext('2d');
      // White takes the team color. The letter stays dark on every owner.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 128, 64);
      ctx.font = 'bold 42px system-ui';
      ctx.fillStyle = '#1b242c';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(site.id, 64, 35);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      material.map = texture;
      scene.add(marker);

      return {
        ...state, marker, material, ring, texture,
      };
    });
  }

  _presence(point) {
    const present = { blue: 0, red: 0 };
    for (const soldier of this.engine.soldiers) {
      if (!soldier.alive || soldier.parachuting || soldier.vehicle?.type === 'helicopter') continue;
      const { x, y, z } = soldier.position;
      if (Math.hypot(x - point.x, z - point.z) > CAPTURE_RADIUS) continue;
      if (this.engine.terrain.mapDef.carrier ? Math.abs(y - point.position.y) > 3 : y - this.engine.terrain.getHeight(x, z) > 3) continue;
      present[soldier.team]++;
    }
    return present;
  }

  onUpdate(dt) {
    this.botClock = (this.botClock ?? 0) + dt;
    if (this.winner) return;
    const held = { blue: 0, red: 0 };
    for (const point of this.points) {
      const { blue, red } = this._presence(point);
      point.contested = blue > 0 && red > 0;
      point.underAttack = point.owner === 'blue' ? red > 0 : point.owner === 'red' && blue > 0;
      if (!point.contested) {
        const team = blue > 0 ? 'blue' : red > 0 ? 'red' : null;
        if (team && team !== point.owner) {
          if (point.capturingTeam !== team) {
            point.capturingTeam = team;
            point.progress = 0;
          }
          const count = team === 'blue' ? blue : red;
          point.progress += dt / CAPTURE_TIME * (1 + Math.min(count - 1, 2) * 0.25);
          if (point.progress >= 1) {
            point.owner = point.owner ? null : team;
            point.progress = 0;
            if (point.owner === team) {
              for (const s of this.engine.soldiers) {
                if (!s.alive || s.team !== team) continue;
                const pos = s.vehicle ? s.vehicle.position : s.position;
                if (Math.hypot(pos.x - point.x, pos.z - point.z) <= CAPTURE_RADIUS) {
                  s.objectivesCaptured++;
                  s.score += 120;
                  s.points += 120;
                }
              }
            }
            this.engine.hud.showBanner(
              point.owner ? `${team.toUpperCase()} CAPTURED ${point.id} • ${point.name}` : `${point.id} • ${point.name} NEUTRALIZED`,
              1.8
            );
          }
        } else {
          point.progress = Math.max(0, point.progress - dt / CAPTURE_TIME);
          if (point.progress === 0) point.capturingTeam = null;
        }
      }
      if (point.owner) held[point.owner]++;
      const color = OBJECTIVE_COLORS[point.contested || point.underAttack ? 'contested' : point.owner || 'neutral'];
      point.material?.color.set(color);
      point.ring?.material.color.set(color);
    }

    this.bleedTimer += dt;
    while (this.bleedTimer >= BLEED_INTERVAL && !this.winner) {
      this.bleedTimer -= BLEED_INTERVAL;
      const difference = held.blue - held.red;
      if (difference) this._loseTickets(difference > 0 ? 'red' : 'blue', Math.abs(difference));
    }
  }

  _loseTickets(team, amount) {
    if (this.winner) return;
    this.scores[team] = Math.max(0, this.scores[team] - amount);
    if (this.scores[team] === 0) {
      this.winner = team === 'blue' ? 'red' : 'blue';
      this.engine.endMatch(this.winner);
    }
  }

  onSoldierKilled(victim) {
    this._loseTickets(victim.team, 1);
  }

  getBotObjective(soldier) {
    // One small garrison per point and team; everyone else keeps attacking.
    // Without that limit whole squads settled on captured points for good.
    const count = this.points.length, assignment = soldier.slot % count;
    const garrison = !soldier.vehicle && this.engine.teamSize > 5 && Math.floor(soldier.slot / count) % 5 === 0;
    const now = this.botClock ?? 0;
    let target = null;
    let best = Infinity;
    for (const [i, point] of this.points.entries()) {
      const ally = point.owner === soldier.team;
      if (ally && !point.underAttack && !(garrison && assignment === i)) continue;
      const distance = Math.hypot(soldier.position.x - point.x, soldier.position.z - point.z);
      const priority = ally ? (point.underAttack ? -50 : -30) : 0;
      const score = distance * 0.48 + priority + (i === assignment ? -21 : 0);
      if (score < best) {
        target = point;
        best = score;
      }
    }
    // Nothing left to take: keep moving between the points to meet the counterattack.
    target ??= this.points[(soldier.slot + Math.floor((now + soldier.slot * 3.1) / 24)) % count];
    if (soldier.vehicle) {
      const { terrain } = this.engine;
      const offsets = [0, -6, 6, -10, 10];
      for (const offset of offsets) {
        const z = target.z + offset;
        const x = terrain.groundLaneX(z);
        if (x === null || Math.hypot(x - target.x, offset) >= CAPTURE_RADIUS - 0.6) continue;
        const y = terrain.getHeight(x, z);
        const probe = new THREE.Vector3(x, y + 0.9, z);
        if (y > terrain.getWaterLevel() && !terrain.findHitObstacle(probe, 2.4)) return probe;
      }
      return target.position;
    }
    // Wide rally positions spread squads across capture zones, flanks, and interiors without clumping.
    // The rally position changes every few seconds, so holding a point means patrolling it.
    const offset = [
      [0, 0], [5, 5], [-5, 5], [7, -4], [-7, -4],
      [9, 1], [-9, 1], [2, 8], [-2, -8],
    ][(soldier.slot + Math.floor((now + soldier.slot * 1.7) / 6) * 4) % 9];
    const { terrain } = this.engine;
    const x = target.x + offset[0];
    const z = target.z + offset[1];
    return terrain.navigation.isClear(x, z)
      ? new THREE.Vector3(x, terrain.getStandingHeight(x, z), z) : target.position;
  }

  getDeploymentState(team) {
    const { terrain } = this.engine;
    const bases = ['blue', 'red'].map((owner) => ({
      id: `${owner}-base`, name: `${owner === 'blue' ? 'Blue' : 'Red'} Airbase`,
      owner, eligible: team === owner, position: terrain.getHelipadPos(owner),
    }));
    const points = this.points.map((point) => {
      const presence = this._presence(point);
      const enemy = team === 'blue' ? 'red' : 'blue';
      return {
        id: point.id, name: point.name, position: point.position, owner: point.owner,
        progress: point.progress, capturingTeam: point.capturingTeam,
        contested: presence.blue > 0 && presence.red > 0,
        underAttack: Boolean(point.owner && presence[point.owner === 'blue' ? 'red' : 'blue']),
        eligible: point.owner === team && !presence[enemy],
      };
    });
    return { bases, points, tickets: this.scores, defaultId: `${team}-base` };
  }

  getHUDStatus() {
    const count = (team) => this.points.filter((point) => point.owner === team).length;
    return {
      ...super.getHUDStatus(),
      modeTitle: 'CONQUEST · TICKETS',
      blueSub: `${count('blue')}/${this.points.length} HELD`,
      redSub: `${count('red')}/${this.points.length} HELD`,
      objectives: this.points,
    };
  }

  getMinimapMarkers() {
    return this.points.map((point) => ({
      x: point.x, z: point.z, label: point.id,
      color: OBJECTIVE_COLORS[point.underAttack || point.contested ? 'contested' : point.owner || 'neutral'],
    }));
  }

  dispose() {
    for (const { marker, texture } of this.points) {
      if (!marker) continue;
      this.engine.scene.remove(marker);
      marker.traverse((object) => {
        object.geometry?.dispose();
        object.material?.dispose();
      });
      texture.dispose();
    }
  }
}
