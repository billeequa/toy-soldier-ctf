import * as THREE from '#three';

const FORMATION_OFFSETS = [[-2.4, -3.5], [2.4, -3.5], [0, -6]];

export class Squad {
  constructor(engine, leader = engine.player) {
    this.engine = engine;
    this.leader = leader;
    this.members = [];
    this.anchor = new THREE.Vector3();
    this.order = null;
    this.point = null;
  }

  includes(bot) {
    return this.order !== null && this.members.includes(bot);
  }

  get label() {
    if (this.order === 'follow') return 'FOLLOWING';
    if (this.order === 'defend') return 'DEFENDING POSITION';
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

  getTarget(bot) {
    const { mode, terrain } = this.engine;
    const player = this.leader;
    const soldier = bot.soldier;
    if (this.order === 'capture' && !this.point) {
      return mode.getBotObjective(soldier, this.engine) ?? bot.objectivePos;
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
}
