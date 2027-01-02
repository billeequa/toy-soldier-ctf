import * as THREE from '#three';

/**
 * Draw everything once while the deployment screen is up. The graphics driver
 * finishes a material only when something is first drawn with it, and doing that
 * in battle freezes the game: tracers, smoke, drones and hidden parts of a
 * vehicle all wait unseen in the scene until they are needed.
 */
export function warmUp(scene, draw, extras = []) {
  if (extras.length) scene.add(...extras);
  const undo = [];
  const set = (object, key, value) => {
    const before = object[key];
    if (before === value) return;
    undo.push(() => { object[key] = before; });
    object[key] = value;
  };
  scene.traverse(object => {
    // Lights would change every material in the scene, so they stay as they are.
    let lit = object.isLight;
    if (!lit && !object.visible) object.traverse(child => { lit ||= child.isLight; });
    if (lit) return;
    set(object, 'visible', true);
    if (!object.isMesh && !object.isLine && !object.isPoints && !object.isSprite) return;
    set(object, 'frustumCulled', false);
    if (object.isInstancedMesh && !object.count) set(object, 'count', 1);
    const range = object.geometry?.drawRange;
    if (range && !range.count) set(range, 'count', 3);
  });
  try {
    draw();
  } finally {
    for (const restore of undo.reverse()) restore();
    for (const extra of extras) scene.remove(extra);
  }
}
