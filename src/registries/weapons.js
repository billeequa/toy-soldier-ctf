import * as THREE from 'three';

/**
 * PLUGGABLE WEAPONS & POINT SHOP REGISTRY
 * =======================================
 * All guns are instant HITSCAN with realistic distance DAMAGE FALLOFF.
 */

export const WEAPONS = {
  rifle: {
    id: 'rifle',
    slot: 1,
    name: 'Assault Rifle',
    shortName: 'Rifle',
    description: 'Balanced hitscan carbine. Full damage up to 60m.',
    cost: 0,
    starter: true,
    kind: 'hitscan',
    damage: 22,
    falloffStart: 60,
    falloffEnd: 150,
    minDamageMult: 0.45,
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
    description: 'Fast close-quarters hitscan spray. Heavy damage falloff past 32m.',
    cost: 150,
    starter: false,
    kind: 'hitscan',
    damage: 14,
    falloffStart: 32,
    falloffEnd: 95,
    minDamageMult: 0.32,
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
    description: '7-pellet close-range devastator. Sharp falloff past 18m.',
    cost: 200,
    starter: false,
    kind: 'hitscan',
    damage: 17,
    falloffStart: 18,
    falloffEnd: 52,
    minDamageMult: 0.22,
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
    description: 'Right-click 4x SCOPED hitscan rifle. Minimal falloff out to 180m+.',
    cost: 300,
    starter: false,
    kind: 'hitscan',
    damage: 85,
    falloffStart: 150,
    falloffEnd: 320,
    minDamageMult: 0.72,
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
};

export const WEAPON_LIST = Object.values(WEAPONS).sort((a, b) => a.slot - b.slot);

export const SHOP_CONSUMABLES = [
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

  if (weaponId === 'grenade_launcher') {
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

    if (weaponId === 'sniper') {
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.38, 10).rotateX(Math.PI / 2), metalMat);
      scope.position.set(0, 0.17, 0.24);
      g.add(scope);
    }
  }

  return g;
}
