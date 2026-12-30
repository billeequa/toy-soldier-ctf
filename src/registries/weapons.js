import { batchRigidParts } from '../world/RigidParts.js';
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
    id: 'rifle',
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
  smg: {
    id: 'smg',
    slot: 2,
    name: 'Tactical SMG',
    shortName: 'SMG',
    description: 'Fast bursts in corridors. Loses damage quickly past 26m.',
    cost: 150,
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
    id: 'shotgun',
    slot: 3,
    name: 'Pump Shotgun',
    shortName: 'Shotgun',
    description: 'Seven pellets for room-length fights. Sharp falloff after 11m.',
    cost: 200,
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
    id: 'sniper',
    slot: 4,
    name: 'Longshot Sniper',
    shortName: 'Sniper',
    description: 'Instant hitscan 4× scoped rifle for exposed approaches. Zero travel lag. Full damage through 165m.',
    cost: 300,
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
    id: 'grenade_launcher',
    slot: 5,
    name: 'Thumper Launcher',
    shortName: 'G-Launcher',
    description: 'Arcing explosive grenades! Shreds cover, props, & armor.',
    cost: 350,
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
    id: 'anti_tank_rifle',
    slot: 6,
    name: 'Anti-Tank Rifle',
    shortName: 'AT Rifle',
    description: 'Slow-firing armor breaker with a four-round magazine and 12 spare rounds.',
    cost: 200,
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
    reserveAmmo: 12,
    reloadTime: 2.4,
    spread: 0.029,
    adsSpread: 0.003,
    adsFov: 38,
    scoped: false,
    pellets: 1,
    color: 0x655b44,
    barrelLen: 1.35,
  },
  bazooka: {
    id: 'bazooka',
    slot: 7,
    name: 'Bazooka',
    shortName: 'Bazooka',
    description: 'Single-shot rocket launcher for armored targets. Carries three spare rockets.',
    cost: 300,
    kind: 'rocket',
    antiArmor: true,
    damage: 112,
    vehicleDamage: 325,
    blastRadius: 6.8,
    fireRate: 0.5,
    magSize: 1,
    reserveAmmo: 3,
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
    id: 'heavy_mg', slot: 8, scrollOnly: true,
    name: 'Heavy Machine Gun', shortName: 'Heavy MG',
    description: 'Belt-fed support weapon. Stop, crouch and hold aim to deploy the bipod. Scroll to equip.',
    cost: 260, kind: 'hitscan', damage: 31, headshotMultiplier: 1.35,
    bloomPerShot: .1, falloffStart: 95, falloffEnd: 200, minDamageMult: .62,
    fireRate: 10, magSize: 75, reserveAmmo: 225, reloadTime: 3.8,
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
    cost: 125,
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
    cost: 175,
    canBuy: (soldier) => soldier.manpadsAmmo < MANPADS.capacity,
    apply(soldier) {
      soldier.manpadsAmmo = Math.min(MANPADS.capacity, soldier.manpadsAmmo + 2);
    },
  },
  {
    id: 'sticky_grenades',
    name: 'Anti-Tank Sticky Grenades (+2)',
    description: 'Sticks to enemy ground vehicles and bursts after a short delay. Throw with [X].',
    cost: 90,
    canBuy: (soldier) => soldier.stickyGrenades < MAX_STICKY_GRENADES,
    apply(soldier) {
      soldier.stickyGrenades = Math.min(MAX_STICKY_GRENADES, soldier.stickyGrenades + 2);
    },
  },
  {
    id: 'fpv_drone',
    name: 'Standard FPV Quad (1x)',
    description: 'Fast, agile quad [Q]. Wide blast against infantry and light vehicles.',
    cost: 275,
    apply(soldier) {
      soldier.fpvDrones = Math.min(2, (soldier.fpvDrones || 0) + 1);
    },
  },
  {
    id: 'hex_drone',
    name: 'Shaped Charge FPV Hex (1x)',
    description: 'Slower six-rotor drone. Strike armor directly for maximum damage. Scroll to equip, LMB to launch.',
    cost: 475,
    canBuy: soldier => soldier.hexDrones < 2,
    apply(soldier) { soldier.hexDrones++; },
  },
  {
    id: 'shield_potion',
    name: 'Shield Potion (+50)',
    description: 'Adds +50 Blue Shield (up to 100) to absorb enemy fire.',
    cost: 75,
    apply(soldier) {
      soldier.shield = Math.min(soldier.maxShield, soldier.shield + 50);
    },
  },
  {
    id: 'grenade_pack',
    name: 'Frag Grenades (+3)',
    description: 'Bouncing hand grenades [G]. Great vs props & clusters.',
    cost: 100,
    apply(soldier) {
      soldier.grenades = Math.min(9, soldier.grenades + 3);
    },
  },
  {
    id: 'medkit',
    name: 'Field Medkit',
    description: 'Instantly restores you to 100% health.',
    cost: 75,
    apply(soldier) {
      soldier.hp = soldier.maxHp;
    },
  },
];

export function buildWeaponMesh(weaponId) {
  const def = WEAPONS[weaponId] || WEAPONS.rifle;
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.44, metalness: 0.42 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x1a2029, roughness: 0.3, metalness: 0.78 });
  const polymerMat = new THREE.MeshStandardMaterial({ color: 0x2a2d32, roughness: 0.72, metalness: 0.15 });
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.1, metalness: 0.8, emissive: 0x0369a1, emissiveIntensity: 0.4 });

  if (weaponId === 'manpads') {
    bodyMat.color.setHex(0x627142);
    const cylinder = (radius, length, z, material) => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 16).rotateX(Math.PI / 2), material);
      mesh.position.set(0, 0.135, z);
      g.add(mesh);
    };
    cylinder(0.082, 1.53, 0.27, bodyMat);
    cylinder(0.087, 0.06, 0.78, new THREE.MeshStandardMaterial({ color: 0xe9bf45 }));
    for (const z of [-0.46, -0.21, 0.49, 1.01]) cylinder(0.096, 0.075, z, polymerMat);
    cylinder(0.065, 0.02, 1.05, metalMat);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.21, 0.16), metalMat);
    grip.position.set(0, -0.035, 0.22);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.115, 0.33), polymerMat);
    sight.position.set(0.115, 0.15, 0.31);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.063, 0.072, 0.01), lensMat);
    lens.position.set(0.115, 0.15, 0.14);
    g.add(grip, sight, lens);
  } else if (weaponId === 'bazooka') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 1.56, 14).rotateX(Math.PI / 2), bodyMat);
    tube.position.set(0, 0.095, 0.40);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.125, 0.18, 14).rotateX(Math.PI / 2), metalMat);
    bell.position.set(0, 0.095, -0.44);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.11, 0.09), metalMat);
    sight.position.set(0.08, 0.14, 0.56);
    g.add(tube, bell, sight);
    for (const z of [-0.34, 0.35, 1.14]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.022, 8, 16), metalMat);
      ring.position.set(0, 0.095, z);
      g.add(ring);
    }
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.22, 0.10), polymerMat);
    grip.position.set(0, -0.049, 0.29);
    const sling = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.58), bodyMat);
    sling.position.set(0, -0.09, -0.05);
    g.add(grip, sling);
  } else if (weaponId === 'grenade_launcher') {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.25, 12).rotateX(Math.PI / 2), bodyMat);
    drum.position.set(0, 0.04, 0.22);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.72, 12).rotateX(Math.PI / 2), metalMat);
    tube.position.set(0, 0.06, 0.58);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.34), polymerMat);
    stock.position.set(0, 0.02, -0.05);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.16, 0.08), polymerMat);
    grip.position.set(0, -0.07, 0.06);
    grip.rotation.x = -0.22;
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.12), metalMat);
    sight.position.set(0, 0.17, 0.22);
    g.add(drum, tube, stock, grip, sight);
  } else {
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.135, 0.48), bodyMat);
    receiver.position.set(0, 0.045, 0.18);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.022, 0.54), metalMat);
    rail.position.set(0, 0.12, 0.25);
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.084, 0.105, Math.min(0.42, def.barrelLen * 0.62)), polymerMat);
    handguard.position.set(0, 0.055, 0.48);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.13, 0.28), polymerMat);
    stock.position.set(0, 0.02, -0.16);
    const pistolGrip = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.145, 0.075), polymerMat);
    pistolGrip.position.set(0, -0.065, 0.02);
    pistolGrip.rotation.x = -0.26;
    const foreGrip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.11, 0.05), polymerMat);
    foreGrip.position.set(0, -0.035, 0.46);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.19, 0.088), metalMat);
    mag.position.set(0, -0.085, 0.24);
    mag.rotation.x = 0.22;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.031, def.barrelLen, 10).rotateX(Math.PI / 2), metalMat);
    barrel.position.set(0, 0.06, 0.22 + def.barrelLen * 0.45);
    const muzzleBrake = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.036, 0.09, 8).rotateX(Math.PI / 2), metalMat);
    muzzleBrake.position.set(0, 0.06, 0.22 + def.barrelLen * 0.96);
    g.add(receiver, rail, handguard, stock, pistolGrip, foreGrip, mag, barrel, muzzleBrake);

    if (weaponId === 'rifle' || weaponId === 'smg') {
      // Tactical Holo / Red-Dot optic on Picatinny rail
      const holo = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.062, 0.11), metalMat);
      holo.position.set(0, 0.155, 0.18);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.038, 0.02), lensMat);
      lens.position.set(0, 0.155, 0.23);
      g.add(holo, lens);
    }
    if (weaponId === 'anti_tank_rifle') {
      const brake = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.22), metalMat);
      brake.position.set(0, 0.06, 1.48);
      const fore = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.12, 0.44), bodyMat);
      fore.position.set(0, 0.018, 0.62);
      g.add(brake, fore);
    }
    if (weaponId === 'heavy_mg') {
      const beltBox = new THREE.Mesh(new THREE.BoxGeometry(.22, .22, .29), bodyMat);
      beltBox.position.set(-.11, -.08, .28);
      g.add(beltBox);
      const bipod = new THREE.Group();
      bipod.name = 'Bipod';
      bipod.position.set(0, .035, .98);
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(.026, .39, .026), metalMat);
        leg.rotation.z = side * .34;
        leg.position.set(side * .067, -.19, 0);
        bipod.add(leg);
      }
      bipod.rotation.x = -Math.PI / 2;
      g.add(bipod);
    }
    if (weaponId === 'sniper') {
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.42, 12).rotateX(Math.PI / 2), metalMat);
      scope.position.set(0, 0.18, 0.24);
      const objective = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.08, 12).rotateX(Math.PI / 2), metalMat);
      objective.position.set(0, 0.18, 0.46);
      const sLens = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.015, 10).rotateX(Math.PI / 2), lensMat);
      sLens.position.set(0, 0.18, 0.50);
      g.add(scope, objective, sLens);
    }
  }

  batchRigidParts(g);
  return g;
}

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
