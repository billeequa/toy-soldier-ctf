import { weaponModel } from './weaponModels.js';
import * as THREE from '#three';

export const EQUIPMENT = [
  { id: 'frag', name: 'Frag grenade', count: 'grenades' },
  { id: 'sticky', name: 'Sticky grenade', count: 'stickyGrenades' },
  { id: 'fpv', name: 'FPV Quad', count: 'fpvDrones' },
  { id: 'hex', name: 'FPV Hex', count: 'hexDrones' },
  { id: 'manpads', name: 'MANPADS', count: 'manpadsAmmo' },
];

/**
 * PLUGGABLE WEAPONS & POINT SHOP REGISTRY
 * =======================================
 * Infantry guns use arcade effective ranges and distinct damage curves.
 */

export const WEAPONS = {
  rifle: {
    id: 'rifle', ammoType: 'rifle',
    slot: 1,
    name: 'Assault Rifle',
    shortName: 'Rifle',
    description: 'Versatile starter. Stop and let the reticle settle for a precise first shot.',
    cost: 0,
    starter: true,
    kind: 'hitscan',
    damage: 38,
    headshotMultiplier: 1.55,
    bloomPerShot: 0.27,
    falloffStart: 58,
    falloffEnd: 145,
    minDamageMult: 0.52,
    fireRate: 7.5,
    magSize: 24,
    reloadTime: 1.45,
    spread: 0.042,
    adsSpread: 0.017,
    adsFov: 36,
    scoped: false,
    pellets: 1,
    color: 0x334155,
    barrelLen: 0.85,
  },
  pistol: {
    id: 'pistol', ammoType: 'pistol', slot: 9, scrollOnly: true, starter: true,
    name: 'Service Pistol', shortName: 'Pistol', description: 'Standard sidearm. Shares ammunition with the SMG. Scroll to equip.',
    cost: 0, kind: 'hitscan', damage: 23, headshotMultiplier: 1.45, bloomPerShot: .23,
    falloffStart: 18, falloffEnd: 65, minDamageMult: .34, fireRate: 4,
    magSize: 12, reloadTime: 1.1, spread: .043, adsSpread: .018, adsFov: 52,
    scoped: false, pellets: 1, color: 0x404344, barrelLen: .22,
  },
  smg: {
    id: 'smg', ammoType: 'pistol',
    slot: 2,
    name: 'Tactical SMG',
    shortName: 'SMG',
    description: 'Fast bursts in corridors. Loses damage quickly past 26m.',
    cost: 550,
    starter: false,
    kind: 'hitscan',
    damage: 25,
    headshotMultiplier: 1.4,
    bloomPerShot: 0.19,
    falloffStart: 26,
    falloffEnd: 75,
    minDamageMult: 0.29,
    falloffExponent: 0.85,
    fireRate: 12.8,
    magSize: 36,
    reloadTime: 1.35,
    spread: 0.034,
    adsSpread: 0.012,
    adsFov: 48,
    scoped: false,
    pellets: 1,
    color: 0x0f766e,
    barrelLen: 0.62,
  },
  shotgun: {
    id: 'shotgun', ammoType: 'shotgun',
    slot: 3,
    name: 'Pump Shotgun',
    shortName: 'Shotgun',
    description: 'Seven pellets for room-length fights. Sharp falloff after 11m.',
    cost: 600,
    starter: false,
    kind: 'hitscan',
    damage: 22,
    headshotMultiplier: 1.25,
    bloomPerShot: 0.7,
    falloffStart: 11,
    falloffEnd: 39,
    minDamageMult: 0.19,
    falloffExponent: 0.72,
    fireRate: 1.3,
    magSize: 6,
    reloadTime: 1.8,
    spread: 0.072,
    adsSpread: 0.045,
    adsFov: 52,
    scoped: false,
    pellets: 7,
    color: 0x7c2d12,
    barrelLen: 0.88,
  },
  sniper: {
    id: 'sniper', ammoType: 'rifle',
    slot: 4,
    name: 'Longshot Sniper',
    shortName: 'Sniper',
    description: 'Instant hitscan 4× scoped rifle for exposed approaches. Zero travel lag. Full damage through 165m.',
    cost: 700,
    starter: false,
    kind: 'hitscan',
    headshotMultiplier: 1.65,
    bloomPerShot: 0.85,
    damage: 130,
    falloffStart: 165,
    falloffEnd: 388,
    minDamageMult: 0.78,
    falloffExponent: 1.35,
    fireRate: 0.9,
    magSize: 5,
    reloadTime: 1.95,
    spread: 0.018,
    adsSpread: 0.003,
    adsFov: 18,
    scoped: true,
    pellets: 1,
    color: 0x1e3a8a,
    barrelLen: 1.24,
  },
  grenade_launcher: {
    id: 'grenade_launcher', ammoType: 'launcher',
    slot: 5,
    name: 'Thumper Launcher',
    shortName: 'G-Launcher',
    description: 'Arcing explosive grenades! Shreds cover, props, & armor.',
    cost: 750,
    starter: false,
    kind: 'grenade_launcher',
    damage: 88,
    blastRadius: 8.5,
    fireRate: 1.1,
    magSize: 4,
    reloadTime: 2.15,
    spread: 0.018,
    adsSpread: 0.006,
    adsFov: 56,
    scoped: false,
    pellets: 1,
    projectileSpeed: 46,
    color: 0xd97706,
    barrelLen: 0.82,
  },
  anti_tank_rifle: {
    id: 'anti_tank_rifle', ammoType: 'anti_tank',
    slot: 6,
    name: 'Anti-Tank Rifle',
    shortName: 'AT Rifle',
    description: 'Scoped, slow-firing armor breaker for tanks and helicopters. Four-round magazine and eight spare rounds.',
    cost: 600,
    kind: 'hitscan',
    antiArmor: true,
    damage: 52,
    headshotMultiplier: 1.5,
    bloomPerShot: 0.6,
    vehicleDamage: 165,
    falloffStart: 119,
    falloffEnd: 238,
    minDamageMult: 0.72,
    fireRate: 1.3,
    magSize: 4,
    reloadTime: 2.4,
    spread: 0.029,
    adsSpread: 0.003,
    adsFov: 18,
    scoped: true,
    pellets: 1,
    color: 0x655b44,
    barrelLen: 1.35,
  },
  bazooka: {
    id: 'bazooka', ammoType: 'rocket',
    slot: 7,
    name: 'Bazooka',
    shortName: 'Bazooka',
    description: 'Single-shot rocket launcher for armored targets. Carries two spare rockets.',
    cost: 700,
    kind: 'rocket',
    antiArmor: true,
    damage: 112,
    vehicleDamage: 325,
    blastRadius: 6.8,
    fireRate: 0.5,
    magSize: 1,
    reloadTime: 3.1,
    spread: 0.027,
    adsSpread: 0.008,
    adsFov: 53,
    scoped: false,
    projectileSpeed: 53,
    pellets: 1,
    color: 0x6f754a,
    barrelLen: 1.25,
  },
  heavy_mg: {
    id: 'heavy_mg', ammoType: 'rifle', slot: 8, scrollOnly: true,
    name: 'Heavy Machine Gun', shortName: 'Heavy MG',
    description: 'Belt-fed support weapon. Hold right click to stop and deploy the bipod. Crouch is a toggle. Scroll to equip.',
    cost: 660, kind: 'hitscan', damage: 31, headshotMultiplier: 1.35,
    bloomPerShot: .1, falloffStart: 95, falloffEnd: 200, minDamageMult: .62,
    fireRate: 10, magSize: 75, reloadTime: 3.8,
    spread: .032, adsSpread: .009, adsFov: 48, scoped: false, pellets: 1,
    color: 0x444b46, barrelLen: 1.1,
  },
};

export const WEAPON_LIST = Object.values(WEAPONS).sort((a, b) => a.slot - b.slot);

export function damageAtRange(damage, distance, start, end, minimum, exponent = 1) {
  if (distance <= start) return damage;
  const t = Math.min(1, (distance - start) / Math.max(1, end - start));
  return damage * (1 - t ** exponent * (1 - minimum));
}

export const MAX_STICKY_GRENADES = 4;
export const MANPADS = Object.freeze({ range: 190, lockTime: 1.15, cooldown: 7, damage: 155, capacity: 4 });

export const SHOP_CONSUMABLES = [
  {
    id: 'thermal_goggles',
    name: 'Thermal Goggles',
    description: 'Highlights warm targets during night matches. Toggle on foot with [N].',
    cost: 525,
    nightOnly: true,
    canBuy: soldier => !soldier.hasThermalGoggles,
    apply(soldier) {
      soldier.hasThermalGoggles = true;
      soldier.thermalActive = true;
    },
  },
  {
    id: 'manpads',
    name: 'MANPADS (+2 missiles)',
    description: 'Equip [Y] to auto-lock helicopters, fixed wings or heavy hex drones within 190 m. Click once per missile, twice per pair.',
    cost: 575,
    canBuy: (soldier) => soldier.manpadsAmmo < MANPADS.capacity,
    apply(soldier) {
      soldier.manpadsAmmo = Math.min(MANPADS.capacity, soldier.manpadsAmmo + 2);
    },
  },
  {
    id: 'sticky_grenades',
    name: 'Anti-Tank Sticky Grenades (+2)',
    description: 'Sticks to enemy ground vehicles and bursts after a short delay. Throw with [X].',
    cost: 490,
    canBuy: (soldier) => soldier.stickyGrenades < MAX_STICKY_GRENADES,
    apply(soldier) {
      soldier.stickyGrenades = Math.min(MAX_STICKY_GRENADES, soldier.stickyGrenades + 2);
    },
  },
  {
    id: 'fpv_drone',
    name: 'Standard FPV Quad (1x)',
    description: 'Fast, agile quad [Q]. Wide blast against infantry and light vehicles.',
    cost: 675,
    apply(soldier) {
      soldier.fpvDrones = Math.min(2, (soldier.fpvDrones || 0) + 1);
    },
  },
  {
    id: 'hex_drone',
    name: 'Shaped Charge FPV Hex (1x)',
    description: 'Slower six-rotor drone. Strike armor directly for maximum damage. Scroll to equip, LMB to launch.',
    cost: 875,
    canBuy: soldier => soldier.hexDrones < 2,
    apply(soldier) { soldier.hexDrones++; },
  },
  {
    id: 'shield_potion',
    name: 'Shield Potion (+50)',
    description: 'Adds +50 Blue Shield (up to 100) to absorb enemy fire.',
    cost: 475,
    apply(soldier) {
      soldier.shield = Math.min(soldier.maxShield, soldier.shield + 50);
    },
  },
  {
    id: 'grenade_pack',
    name: 'Frag Grenades (+3)',
    description: 'Bouncing hand grenades [G]. Great vs props & clusters.',
    cost: 500,
    apply(soldier) {
      soldier.grenades = Math.min(9, soldier.grenades + 3);
    },
  },
  {
    id: 'medkit',
    name: 'Field Medkit',
    description: 'Instantly restores you to 100% health.',
    cost: 475,
    apply(soldier) {
      soldier.hp = soldier.maxHp;
    },
  },
];

export const buildWeaponMesh = weaponModel;

// All infantry small arms share a single angular accuracy model. The HUD
// uses this same function, so its reticle represents the actual shot cone.
export function getShotSpread(soldier, aiming, weapon = soldier.getActiveWeapon()) {
  const cone = aiming ? weapon.adsSpread : weapon.spread;
  const bloom = THREE.MathUtils.clamp(soldier.rifleBloom ?? 0, 0, 1);
  const crouch = 1 - (soldier.crouchBlend ?? 0) * 0.35;
  const precision = weapon.pellets === 1 && ['hitscan', 'bullet'].includes(weapon.kind);
  const settled = aiming && precision && soldier.onGround && bloom < 0.035;
  if (settled) return 0;
  const factor = precision ? THREE.MathUtils.lerp(aiming ? 0.13 : 0.48, 1, bloom)
    : THREE.MathUtils.lerp(0.78, 1, bloom);
  return cone * factor * crouch;
}

// Repeatable side-to-side recoil; recovery and player input are independent
// of the cosmetic camera shake setting.
const KICKS = { rifle: [0.017, 0.005], smg: [0.011, 0.004], shotgun: [0.039, 0.008],
  sniper: [0.042, 0.005], anti_tank_rifle: [0.052, 0.008] };
export function shotRecoil(weaponId, serial, aiming) {
  const [pitch, yaw] = KICKS[weaponId] ?? [0.036, 0.006];
  const pattern = [0.2, -0.5, -0.8, 0.15, 0.9, 0.65, -0.3, -0.7];
  const scale = aiming ? 0.72 : 1;
  return [pitch * scale, yaw * pattern[(Math.max(1, serial) - 1) % pattern.length] * scale];
}
