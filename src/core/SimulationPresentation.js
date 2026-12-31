// Explicit silent effects and UI ports for simulations without a browser.
// The browser supplies its existing adapters. These methods intentionally
// have no effect on simulation state (including health, ammo or match rules).
const noop = () => {};
const port = (methods) => Object.fromEntries(methods.split(' ').map(name => [name, noop]));

export function createSilentPresentation() {
  return {
    sound: port('playArmorRicochet playBayonetHit playBayonetThrust playBulletWhizz playChime playEngineSputter playFootstep playGrenadeBounce playGrenadeThrow playHit playLootPickup playMetalClank playPainGrunt playReload playRWRWarning playShieldHit playShot playThunder playVehicleToggle playWorldBreak playWorldExplosion playWorldImpact playWorldPainGrunt playWorldShot'),
    effects: port('clear spawnBody setAtmosphere spawnExplosion spawnHopDust spawnImpact spawnMissileTrail spawnMuzzleFlash spawnRicochetSparks spawnSurfaceEffect spawnTracer spawnVehicleDust spawnWaterWake'),
    hud: port('addKillFeed flashDamage showBanner showHitmarker showDamageDirection setVisible renderShop spawnDamageNumber update'),
    music: port('setState'),
    battlefieldMap: port('setOpen'),
    deploymentUI: port('open close update'),
    hangarUI: port('open close'),
    pilotShackUI: port('open close'),
  };
}
