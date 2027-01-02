const take = (obj, keys) => Object.fromEntries(keys.split(' ').filter(k => obj[k] !== undefined).map(k => [k, obj[k]]));
const vec = v => v?.toArray().map(n => Math.round(n * 1000) / 1000);
const soldierFields = ('name team rank yaw pitch visualYaw alive hp maxHp shield maxShield kills deaths points score damageDealt vehiclesDestroyed tanksDestroyed helisDestroyed dronesDestroyed bayonetKills headshotKills artilleryKills airKills sniperKills objectivesCaptured bestStreak activeWeaponId equippedGearId manpadsRaised moveRatio smoothMove onGround animPhase crouchBlend crawlBlend isCrouching isSprinting isSwimming parachuting canOpenChute eliminated reloadTimer reloadDuration respawnTimer sprintToggled crouchToggled sprintStamina sprintCooldown sprintRegenDelay slideGrace jumpBuffer groundGrace slideTimer rifleBloom machineGunDeploy shotSerial hasThermalGoggles thermalActive spawnGeneration seatIndex');
const vehicleFields = ('id type team fleetClass aaKind alive falling yaw pitch roll hp maxHp armor maxArmor speed smoothSteer turretYaw turretPitch gunPitch sightRange sightLimited machineGunYaw machineGunPitch recoil altitudeAGL visualPitch visualRoll flightState gunnerModePref rotorSpeed minigunAmmo rearmTime flareCooldown flaresActiveTimer incomingMissile isBeingLocked samLockProgress samLockRemaining stalled drownTime cannonCooldown cannonAmmo machineGunAmmo machineGunCooldown lockTimer lockRequired samAmmo samReloadTimer losBlocked aaCooldown');
export function buildWorld(sim) {
  const mode = { scores: { ...sim.mode.scores }, winner: sim.mode.winner };
  if (sim.mode.flags) mode.flags = Object.fromEntries(Object.entries(sim.mode.flags).map(([team, f]) => [team, {
    position: vec(f.position), state: f.state, carrier: f.carrier?.id ?? null, dropTimer: f.dropTimer,
  }]));
  if (sim.mode.points) mode.points = sim.mode.points.map(p => take(p, 'id owner progress capturingTeam contested underAttack'));
  return {
    seaIce: sim.terrain.seaIce ? { revision: sim.terrain.seaIce.revision, broken: [...sim.terrain.seaIce.broken] } : undefined,
    craterRevision: sim.terrain.craters.revision, craters: sim.terrain.craters.entries.slice(),
    tick: sim.tick, elapsed: sim.elapsed, paused: sim.paused, ended: sim.matchEnded, winner: sim.winnerTeam,
    soldiers: sim.soldiers.map(s => ({
      id: s.id, human: s.isPlayer, ...take(s, soldierFields), model: s.modelDef.id,
      position: vec(s.position), velocity: vec(s.velocity), vehicle: s.vehicle?.id ?? null,
      bayonet: s.bayonetCooldown > 0 ? [s.bayonetCooldown, s.bayonetAnim, s.bayonetTurn, s.bayonetHit] : undefined,
      // A remote observer needs the animation but not every inventory.
    })),
    vehicles: sim.vehicles.map(v => ({
      ...take(v, vehicleFields), position: vec(v.position), velocity: vec(v.velocity),
      rotation: vec(v.mesh.quaternion), spawnPos: vec(v.spawnPos), spawnYaw: v.spawnYaw,
      occupants: v.occupants.map(s => s?.id ?? null),
      aftYaw: v.aftTurret?.rotation.y, lockTarget: v.lockTarget?.id, orbitMarker: v.orbitMarker?.visible ? vec(v.orbitMarker.position) : null,
      stores: v.stores ? { loadout: v.stores.loadout, ammo: v.stores.ammo, activeSlot: v.stores.activeSlot, cooldown: v.stores.cooldown,
        aamAmmo: v.stores.aamAmmo, aamCooldown: v.stores.aamCooldown,
        airLock: v.stores.airLock ? v.stores.airLock.type === 'helicopter'
          ? { vehicle: v.stores.airLock.id } : { drone: sim.replicaId(v.stores.airLock) } : null,
        marker: v.stores.marker.visible ? vec(v.stores.marker.position) : null, markerCandidate: v.stores.markerCandidate } : null,
    })),
    deltaCooldown: { ...sim.drones.deltaCooldown }, artillery: sim.artillery.state(),
    drones: sim.drones.drones.filter(d => d.alive).map(d => ({
      id: sim.replicaId(d), operator: d.operator.id, ...take(d, 'kind yaw pitch roll hp maxHp battery maxBattery boostRemaining boostUsed throwTime throwDuration preLaunchTime launchTime launchDuration underRoof altitudeAGL alive team overhead gimbal autoAim'),
      position: vec(d.position), velocity: vec(d.velocity), rotation: vec(d.mesh.quaternion),
    })),
    explosives: sim.projectiles.explosives.map(e => ({
      id: sim.replicaId(e), shape: e.shape, position: vec(e.pos), rotation: vec(e.mesh.quaternion), scale: e.mesh.scale.x, homingVehicle: e.homingTarget?.type ? e.homingTarget.id : undefined,
    })),
    napalm: sim.projectiles.napalmZones.map(e => ({ id: sim.replicaId(e), position: vec(e.pos), radius: e.radius, life: e.life })),
    loot: sim.loot.drops.map(d => ({ id: sim.replicaId(d), kind: d.kind, fixed: d.fixed, weaponId: d.weaponId, position: vec(d.mesh.position) })),
    obstacles: sim.terrain.obstacles.flatMap((o, id) => !o.fixed && (!o.alive || o.hp < o.maxHp) ? [{ id, hp: o.hp, alive: o.alive }] : []),
    mode,
  };
}

export function buildPrivate(ctx) {
  const s = ctx.state, p = s.player, rig = s.cameraRig;
  return {
    id: p.id, seq: ctx.processedSeq,
    inventory: { ...take(p, 'ammo reserveAmmo grenades stickyGrenades fpvDrones hexDrones manpadsAmmo manpadsCooldown manpadsLock grenadeCooldown fireCooldown'), unlocked: [...p.unlockedWeapons] },
    camera: { position: vec(s.camera.position), rotation: vec(s.camera.quaternion), fov: s.camera.fov,
      ...take(rig, 'yaw pitch adsAmount isSniperScoped recoilPitch recoilYaw') },
    deployment: s.deployment && { ...s.deployment }, shopOpen: s.shopOpen,
    loadout: s.loadoutHelicopter?.id ?? null, muzzleBlocked: Boolean(s.muzzleBlocked),
    squad: { members: s.squad.members.map(b => b.soldier.id), label: s.squad.label, order: s.squad.order },
  };
}
