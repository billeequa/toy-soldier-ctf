import * as THREE from 'three';

/**
 * PLUGGABLE WEAPONS & POINT SHOP REGISTRY
 * =======================================
 * All guns are instant HITSCAN for crisp, snappy gunplay.
 * Frag Grenades & Thumper Grenade Launcher fire arcing physics explosives.
 */

export const WEAPONS = {
  rifle: {
    id: 'rifle',
    slot: 1,
    name: 'Carbine Rifle',
    shortName: 'Rifle',
    description: 'Crisp hitscan starter rifle. Smooth mid-range accuracy.',
    cost: 0,
    starter: true,
    kind: 'hitscan',
    damage: 21,
    fireRate: 6.4,
    magSize: 24,
    reloadTime: 1.35,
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
    name: 'Zipper SMG',
    shortName: 'SMG',
    description: 'High-RPM hitscan submachine gun. Melts close targets.',
    cost: 150,
    starter: false,
    kind: 'hitscan',
    damage: 13,
    fireRate: 13.2,
    magSize: 36,
    reloadTime: 1.3,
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
    name: 'Popper Shotgun',
    shortName: 'Shotgun',
    description: '7-pellet hitscan blast. Devastating up close.',
    cost: 200,
    starter: false,
    kind: 'hitscan',
    damage: 16,
    fireRate: 1.35,
    magSize: 6,
    reloadTime: 1.75,
    spread: 0.075,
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
    description: 'Right-click 4x SCOPED hitscan rifle. Massive damage across hills.',
    cost: 300,
    starter: false,
    kind: 'hitscan',
    damage: 80,
    fireRate: 0.95,
    magSize: 5,
    reloadTime: 1.9,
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
    description: 'Arcing explosive grenades! Big splash damage & knockback.',
    cost: 350,
    starter: false,
    kind: 'grenade_launcher',
    damage: 84,
    blastRadius: 8.2,
    fireRate: 1.15,
    magSize: 4,
    reloadTime: 2.1,
    spread: 0.018,
    adsSpread: 0.006,
    adsFov: 56,
    scoped: false,
    pellets: 1,
    projectileSpeed: 44,
    color: 0xd97706,
    barrelLen: 0.82,
  },
};

export const WEAPON_LIST = Object.values(WEAPONS).sort((a, b) => a.slot - b.slot);

export const SHOP_CONSUMABLES = [
  {
    id: 'grenade_pack',
    name: 'Frag Grenades (+3)',
    description: 'Bouncing hand grenades [G]. 85 splash damage.',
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
  const bodyMat = new THREE.MeshStandardMaterial({
    color: def.color,
    roughness: 0.45,
    metalness: 0.35,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x1f2937,
    roughness: 0.35,
    metalness: 0.65,
  });

  if (weaponId === 'grenade_launcher') {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.24, 10), bodyMat);
    drum.rotation.x = Math.PI / 2;
    drum.position.set(0, 0.04, 0.22);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.68, 10), metalMat);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.06, 0.56);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.32), bodyMat);
    stock.position.set(0, 0.02, -0.04);
    g.add(drum, tube, stock);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.46), bodyMat);
    body.position.set(0, 0.04, 0.18);
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.036, def.barrelLen, 8),
      metalMat
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.06, 0.2 + def.barrelLen * 0.45);
    g.add(body, barrel);

    if (weaponId === 'sniper') {
      const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.36, 10), metalMat);
      scope.rotation.x = Math.PI / 2;
      scope.position.set(0, 0.17, 0.24);
      g.add(scope);
    }
  }

  return g;
}
