import * as THREE from '#three';
import { disposeModel } from '../world/disposeModel.js';

const FORMATION_OFFSETS = [[-2.4, -3.5], [2.4, -3.5], [0, -6]];
const PUSH_OFFSETS = [[-3.2, -1.6], [3.2, -1.6], [0, 2.8]];

export class Squad {
  constructor(engine, leader = engine.player) {
    this.engine = engine;
    this.leader = leader;
    this.members = [];
    this.anchor = new THREE.Vector3();
    this.order = null;
    this.point = null;
    this.pushTarget = new THREE.Vector3();
    this.pushEntity = null;
    this.pushVehicle = null;
    this.pushUntil = 0;
    this._markerPhase = 0;
    this.marker = this._buildMarker();
    this.marker.visible = false;
    engine.scene?.add(this.marker);
  }

  _buildMarker() {
    const group = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.55, 28).rotateX(-Math.PI / 2), ringMat);
    ring.position.y = 0.14;
    const pulseMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false,
    });
    const pulse = new THREE.Mesh(new THREE.RingGeometry(1.75, 2.05, 28).rotateX(-Math.PI / 2), pulseMat);
    pulse.position.y = 0.16;
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.42, 0),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.92, depthWrite: false })
    );
    diamond.position.y = 2.6;
    group.add(ring, pulse, diamond);
    group.userData = { ring, pulse, diamond, ringMat, pulseMat };
    return group;
  }

  includes(bot) {
    return this.order !== null && this.members.includes(bot);
  }

  get label() {
    if (this.order === 'follow') return 'FOLLOWING';
    if (this.order === 'defend') return 'DEFENDING POSITION';
    if (this.order === 'push') {
      if (this.pushVehicle?.alive) return `PUSHING ENEMY ${this.pushVehicle.type.toUpperCase()}`;
      if (this.pushEntity?.alive) return 'PUSHING MARKED TARGET';
      return 'PUSHING MARKED POSITION';
    }
    if (this.point) return "CAPTURE " + this.point.id + " · " + this.point.name.toUpperCase();
    return this.engine.selectedModeId === 'ctf' ? 'GOING FOR THE FLAG' : 'PUSHING ENEMY POSITION';
  }

  issue(order) {
    const { player, bots, mode, hud, terrain, cameraRig } = this.engine;
    const available = bots.filter(({ soldier }) =>
      soldier.team === player.team && soldier.alive && !soldier.vehicle && !soldier.activeDrone);
    if (!this.members.length) {
      this.members = available.sort((a, b) =>
        a.soldier.position.distanceToSquared(player.position) - b.soldier.position.distanceToSquared(player.position)
      ).slice(0, FORMATION_OFFSETS.length);
    }
    if (!this.members.length) {
      hud.showBanner('NO FRIENDLY INFANTRY AVAILABLE', 1.8);
      return false;
    }

    this.order = order;
    this.anchor.copy(player.position);
    this.point = null;
    this.pushEntity = null;
    this.pushVehicle = null;
    this.pushUntil = 0;
    this.marker.visible = false;
    if (order === 'capture' && mode.points?.length) {
      const aim = cameraRig.getInfantryAimPoint(terrain, 180);
      const distance = (site, position) => Math.hypot(site.x - position.x, site.z - position.z);
      const aimed = mode.points.reduce((a, b) => distance(a, aim) < distance(b, aim) ? a : b);
      const candidates = mode.points.filter(({ owner, underAttack }) => owner !== player.team || underAttack);
      this.point = distance(aimed, aim) < 28 ? aimed : (candidates.length ? candidates : mode.points)
        .reduce((a, b) => distance(a, player.position) < distance(b, player.position) ? a : b);
    }
    for (const bot of this.members) {
      bot.path.length = 0;
      bot.pathTimer = 0;
      bot.thinkTimer = 0;
    }
    hud.showBanner("SQUAD · " + this.label, 2.2);
    return true;
  }

  /**
   * Middle-click tactical push order: picks 2-3 nearby friendly infantry soldiers
   * and directs them to aggressively push the crosshair spot or marked enemy target.
   */
  pushAtCrosshair(explicitPoint = null, explicitEntity = null) {
    const { player, bots, hud, terrain, cameraRig, camera, soldiers, vehicles, sound } = this.engine;
    if (!player?.alive) return false;
    const available = bots.filter(({ soldier }) =>
      soldier.team === player.team && soldier.alive && !soldier.vehicle && !soldier.activeDrone && !soldier.carryingFlag);
    if (!available.length) {
      hud.showBanner('NO FRIENDLY INFANTRY AVAILABLE', 1.8);
      return false;
    }
    // Select 2-3 closest friendly soldiers to the player so nearby allies react immediately!
    const nearest = available
      .sort((a, b) =>
        a.soldier.position.distanceToSquared(player.position) - b.soldier.position.distanceToSquared(player.position))
      .slice(0, Math.min(3, Math.max(2, available.length)));
    this.members = nearest;

    let targetPoint = explicitPoint ? explicitPoint.clone() : null;
    let targetEntity = explicitEntity;
    let targetVehicle = explicitEntity?.vehicle?.alive ? explicitEntity.vehicle : null;

    if (!targetPoint) {
      targetPoint = player.vehicle
        ? cameraRig.getCrosshairAimPoint(terrain, 260)
        : cameraRig.getInfantryAimPoint(terrain, 240);
      // Check if player aimed directly at an enemy vehicle or soldier along the crosshair ray!
      if (!targetEntity && camera) {
        const origin = camera.position;
        const dir = camera.getWorldDirection(new THREE.Vector3());
        let bestDot = 0.988;
        for (const v of vehicles || []) {
          if (!v.alive) continue;
          const team = v.getOccupiedTeam?.() ?? v.occupants?.[0]?.team;
          if (!team || team === player.team) continue;
          const center = v.getCenter();
          const to = center.clone().sub(origin);
          const dist = to.length();
          if (dist < 4 || dist > 250) continue;
          const dot = to.dot(dir) / dist;
          if (dot > bestDot && terrain.hasLineOfSight(origin, center)) {
            bestDot = dot;
            targetVehicle = v;
            targetEntity = v.occupants.find(o => o && o.alive && o.team !== player.team) ?? null;
            targetPoint.copy(v.position);
          }
        }
        if (!targetVehicle) {
          for (const other of soldiers || []) {
            if (!other.alive || other.team === player.team) continue;
            const eye = other.getEyeWorldPosition();
            const to = eye.clone().sub(origin);
            const dist = to.length();
            if (dist < 4 || dist > 220) continue;
            const dot = to.dot(dir) / dist;
            if (dot > bestDot && terrain.hasLineOfSight(origin, eye)) {
              bestDot = dot;
              targetEntity = other;
              targetPoint.copy(other.position);
            }
          }
        }
      }
    }

    targetPoint.y = terrain.getStandingHeight(targetPoint.x, targetPoint.z);
    this.order = 'push';
    this.point = null;
    this.pushTarget.copy(targetPoint);
    this.pushEntity = targetEntity;
    this.pushVehicle = targetVehicle;
    this.pushUntil = this.engine.elapsed + 28;
    this._markerPhase = 0;
    this.marker.position.copy(targetPoint);
    this.marker.visible = true;
    const hot = Boolean(targetEntity || targetVehicle);
    this.marker.userData.ringMat.color.setHex(hot ? 0xf97316 : 0x38bdf8);
    this.marker.userData.pulseMat.color.setHex(hot ? 0xef4444 : 0xfbbf24);

    for (const bot of this.members) {
      bot.path.length = 0;
      bot.pathTimer = 0;
      bot.thinkTimer = 0;
      bot.cover = null;
      bot.post = null;
      bot.escort = null;
      bot.escortTank = null;
      if (targetEntity?.alive) bot.targetEnemy = targetEntity;
    }
    sound?.playVehicleToggle?.(true);
    hud?.showBanner?.(`SQUAD (${this.members.length}) · ${this.label}`, 2.4);
    return true;
  }

  update(dt) {
    if (this.order !== 'push') {
      if (this.marker.visible) this.marker.visible = false;
      return;
    }
    const { elapsed, terrain } = this.engine;
    const aliveMembers = this.members.filter(b => b.soldier.alive && !b.soldier.vehicle);
    if (elapsed >= this.pushUntil || !aliveMembers.length) {
      this.order = null;
      this.pushEntity = null;
      this.pushVehicle = null;
      this.marker.visible = false;
      return;
    }
    if (this.pushVehicle?.alive) {
      this.pushTarget.copy(this.pushVehicle.position);
      this.pushTarget.y = terrain.getStandingHeight(this.pushTarget.x, this.pushTarget.z);
    } else if (this.pushEntity?.alive) {
      this.pushTarget.copy(this.pushEntity.position);
      this.pushTarget.y = terrain.getStandingHeight(this.pushTarget.x, this.pushTarget.z);
    } else if (this.pushEntity || this.pushVehicle) {
      this.pushEntity = null;
      this.pushVehicle = null;
    }
    this._markerPhase += dt;
    this.marker.visible = true;
    this.marker.position.copy(this.pushTarget);
    const { pulse, diamond, pulseMat } = this.marker.userData;
    const wave = (this._markerPhase * 1.4) % 1;
    pulse.scale.setScalar(0.85 + wave * 0.9);
    pulseMat.opacity = (1 - wave) * 0.72;
    diamond.position.y = 2.45 + Math.sin(this._markerPhase * 4.5) * 0.28;
    diamond.rotation.y += dt * 2.4;
  }

  getTarget(bot) {
    const { mode, terrain } = this.engine;
    const player = this.leader;
    const soldier = bot.soldier;
    if (this.order === 'capture' && !this.point) {
      return mode.getBotObjective(soldier, this.engine) ?? bot.objectivePos;
    }
    if (this.order === 'push') {
      const origin = this.pushVehicle?.alive ? this.pushVehicle.position
        : this.pushEntity?.alive ? this.pushEntity.position : this.pushTarget;
      const idx = Math.max(0, this.members.indexOf(bot)) % PUSH_OFFSETS.length;
      const [side, back] = PUSH_OFFSETS[idx];
      const heading = Math.atan2(origin.x - soldier.position.x, origin.z - soldier.position.z);
      const x = origin.x + side * Math.cos(heading) - back * Math.sin(heading);
      const z = origin.z - side * Math.sin(heading) - back * Math.cos(heading);
      if (terrain.navigation.isClear(x, z)) {
        return new THREE.Vector3(x, terrain.getStandingHeight(x, z), z);
      }
      return origin;
    }
    if (this.order === 'follow' && !player.alive) return this.anchor;
    if (this.order === 'follow') this.anchor.copy(player.position);
    const origin = this.point?.position ?? this.anchor;
    const [side, back] = FORMATION_OFFSETS[this.members.indexOf(bot)];
    const angle = this.order === 'follow' ? player.yaw : 0;
    const x = origin.x + side * Math.cos(angle) + back * Math.sin(angle);
    const z = origin.z - side * Math.sin(angle) + back * Math.cos(angle);
    const shelter = terrain._structureAt(origin.x, origin.z);
    const staysInside = !shelter || terrain._structureAt(x, z) === shelter;
    if (staysInside && terrain.navigation.isClear(x, z) && terrain.navigation.canWalk(origin, { x, z })) {
      return new THREE.Vector3(x, terrain.getStandingHeight(x, z), z);
    }
    return origin;
  }

  dispose() {
    if (this.marker) {
      this.marker.parent?.remove(this.marker);
      disposeModel(this.marker);
      this.marker = null;
    }
  }
}
