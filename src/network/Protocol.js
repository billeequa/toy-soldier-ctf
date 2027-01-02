// Shared browser/server protocol. Change the version for incompatible wire formats.
// v3 synchronizes the shoulder launcher, lock state and missile inventory.
// v5 adds sprint toggle state and independently destructible wall panels.
// v7 adds artillery stations and spotter drones.
// v8 adds flooding vehicles, auto-aim and the Flanders map.
// v9 adds Sands of Aral and its shared ship collision geometry.
// v10 shares field trenches, typed ammunition and dropped weapon models.
// v11 synchronizes operator crawl poses and the finite Hardcore fleet.
// v12 shares Siq geometry and the expanded Flanders trench layout.
// v13 makes the plank walls of the Flanders trenches solid.
export const PROTOCOL_VERSION = 13;
export const SIM_HZ = 30;
export const SNAPSHOT_HZ = 15;
export const INPUT_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight',
  'ControlLeft', 'ControlRight', 'KeyC', 'KeyE', 'KeyF', 'KeyQ', 'KeyR',
  'KeyG', 'KeyX', 'KeyY', 'KeyH', 'KeyV', 'KeyT', 'KeyB', 'KeyN',
  ...Array.from({ length: 10 }, (_, i) => `Digit${i}`),
]);
export const INPUT_BUTTONS = new Set([0, 2]);
export const validName = name => typeof name === 'string' && /^[\p{L}\p{N} _.-]{1,24}$/u.test(name.trim());
export function serverAddress(raw, base = undefined) {
  let url = new URL(raw, base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Enter an HTTP or HTTPS server website.');
  }
  if (url.pathname !== '/' && url.pathname !== '') throw new Error('Use the root address of the server website.');
  url.pathname = '/';
  return url;
}
export function socketAddress(raw, base) {
  let url = serverAddress(raw, base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/ws';
  return url.href;
}
