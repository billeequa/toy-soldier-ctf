// Explicit silent effects and UI ports for simulations without a browser.
// The browser supplies its existing adapters. These methods intentionally
// have no effect on simulation state (including health, ammo or match rules).
const noop = () => {};
const port = (methods) => Object.fromEntries(methods.split(' ').map(name => [name, noop]));

export function createSilentPresentation() {
  return {
    sound: port('playChime playDroneBuzz playFootstep playGrenadeBounce playGrenadeThrow playHeavyReloadClank playHit playLootPickup playMetalClank playPainGrunt playReload playRWRWarning playShieldHit playShot playTankTread playThunder playVehicleToggle playWorldBreak playWorldDrone playWorldExplosion playWorldHeavyReload playWorldImpact playWorldPainGrunt playWorldShellWhistle playWorldShot playWorldTankTread silenceDrones silenceHelicopters silenceTanks updateDrones updateHelicopters updateTanks'),
    effects: port('clear spawnBody setAtmosphere spawnExplosion spawnHopDust spawnImpact spawnMissileTrail spawnMuzzleFlash spawnSurfaceEffect spawnTracer spawnVehicleDust spawnWaterWake'),
    hud: port('addKillFeed flashDamage showBanner showHitmarker showDamageDirection setVisible renderShop spawnDamageNumber update'),
    music: port('setState'),
    battlefieldMap: port('setOpen'),
    deploymentUI: port('open close update'),
    hangarUI: port('open close'),
    pilotShackUI: port('open close'),
  };
}
