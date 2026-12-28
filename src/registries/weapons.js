import * as THREE from '#three';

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
    description: 'Versatile starter for midfield fights. Full damage through 46m.',
    cost: 0,
    starter: true,
    kind: 'hitscan',
    damage: 22,
    falloffStart: 46,
    falloffEnd: 115,
    minDamageMult: 0.36,
    fireRate: 6.2,
    magSize: 24,
    reloadTime: 1.45,
    spread: 0.015,
    adsSpread: 0.004,
    adsFov: 50,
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
    description: 'Fast bursts in corridors. Loses damage quickly past 23m.',
    cost: 150,
    starter: false,
    kind: 'hitscan',
    damage: 14,
    falloffStart: 23,
    falloffEnd: 68,
    minDamageMult: 0.24,
    falloffExponent: 0.85,
    fireRate: 12.8,
    magSize: 36,
    reloadTime: 1.35,
    spread: 0.036,
    adsSpread: 0.014,
    adsFov: 55,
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
    description: 'Seven pellets for room-length fights. Sharp falloff after 9m.',
    cost: 200,
    starter: false,
    kind: 'hitscan',
    damage: 18,
    falloffStart: 9,
    falloffEnd: 33,
    minDamageMult: 0.14,
    falloffExponent: 0.72,
    fireRate: 1.3,
    magSize: 6,
    reloadTime: 1.8,
    spread: 0.072,
    adsSpread: 0.048,
    adsFov: 58,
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
    description: 'A slow 4× scoped rifle for exposed approaches. Full damage through 132m.',
    cost: 300,
    starter: false,
    kind: 'hitscan',
    damage: 85,
    falloffStart: 132,
    falloffEnd: 310,
    minDamageMult: 0.70,
    falloffExponent: 1.35,
    fireRate: 0.9,
    magSize: 5,
    reloadTime: 1.95,
    spread: 0.018,
    adsSpread: 0.0002,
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
    damage: 42,
    vehicleDamage: 138,
    falloffStart: 95,
    falloffEnd: 190,
    minDamageMult: 0.6,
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
    damage: 83,
    vehicleDamage: 257,
    blastRadius: 5.6,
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
};

export const WEAPON_LIST = Object.values(WEAPONS).sort((a, b) => a.slot - b.slot);

export function damageAtRange(damage, distance, start, end, minimum, exponent = 1) {
  if (distance <= start) return damage;
  const t = Math.min(1, (distance - start) / Math.max(1, end - start));
  return damage * (1 - t ** exponent * (1 - minimum));
}

export const MAX_STICKY_GRENADES = 4;
export const SKY_PULSE = Object.freeze({ range: 115, cooldown: 7, damage: 138, capacity: 4 });

export const SHOP_CONSUMABLES = [
  {
    id: 'sky_pulse',
    name: 'Sky Pulse (+2)',
    description: 'Portable arcade pulse for airborne enemy helicopters within 115m. Aim at the aircraft and press [Y].',
    cost: 175,
    canBuy: (soldier) => soldier.skyPulses < SKY_PULSE.capacity,
    apply(soldier) {
      soldier.skyPulses = Math.min(SKY_PULSE.capacity, soldier.skyPulses + 2);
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
    name: 'FPV Strike Drone (1x)',
    description: 'Single-use 1st-person kamikaze drone [Q]. Massive blast; can be shot down.',
    cost: 275,
    apply(soldier) {
      soldier.fpvDrones = Math.min(2, (soldier.fpvDrones || 0) + 1);
    },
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
  const bodyMat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.42, metalness: 0.35 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x1e252e, roughness: 0.35, metalness: 0.65 });

  if (weaponId === 'bazooka') {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.086, 1.52, 14).rotateX(Math.PI / 2), bodyMat);
    tube.position.set(0, 0.095, 0.40);
    g.add(tube);
    for (const z of [-0.34, 1.14]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.022, 8, 16), metalMat);
      ring.position.set(0, 0.095, z);
      g.add(ring);
    }
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.10), metalMat);
    grip.position.set(0, -0.049, 0.29);
    const sling = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.58), bodyMat);
    sling.position.set(0, -0.09, -0.05);
    g.add(grip, sling);
  } else if (weaponId === 'grenade_launcher') {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.24, 10).rotateX(Math.PI / 2), bodyMat);
    drum.position.set(0, 0.04, 0.22);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.68, 10).rotateX(Math.PI / 2), metalMat);
    tube.position.set(0, 0.06, 0.56);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.32), bodyMat);
    stock.position.set(0, 0.02, -0.04);
    g.add(drum, tube, stock);
  } else {
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.14, 0.46), bodyMat);
    receiver.position.set(0, 0.04, 0.18);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.24), metalMat);
    stock.position.set(0, 0.02, -0.14);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.18, 0.085), metalMat);
    mag.position.set(0, -0.08, 0.24);
    mag.rotation.x = 0.18;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, def.barrelLen, 8).rotateX(Math.PI / 2), metalMat);
    barrel.position.set(0, 0.06, 0.2 + def.barrelLen * 0.45);
    g.add(receiver, stock, mag, barrel);

    if (weaponId === 'anti_tank_rifle') {
      const brake = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.105, 0.21), metalMat);
      brake.position.set(0, 0.06, 1.46);
      const foregrip = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.12, 0.42), bodyMat);
      foregrip.position.set(0, 0.018, 0.61);
      g.add(brake, foregrip);
    }
    if (weaponId === 'sniper') {
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.38, 10).rotateX(Math.PI / 2), metalMat);
      scope.position.set(0, 0.17, 0.24);
      g.add(scope);
    }
  }

  return g;
}
