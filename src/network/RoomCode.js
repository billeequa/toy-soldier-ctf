// 12 unambiguous base-32 characters. A room can also have a separate password.
const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ123456789';
export function newPeerId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return 'ts3-' + Array.from(bytes, b => alphabet[b & 31]).join('').toLowerCase();
}

export function parseRoomCode(value) {
  const code = value.replace(/[\s-]/g, '').toUpperCase();
  if (code.length !== 12 || ![...code].every(c => alphabet.includes(c))) return null;
  return 'ts3-' + code.toLowerCase();
}

export function validRoom(id) {
  return typeof id === 'string' && id.startsWith('ts3-') && parseRoomCode(id.slice(4)) === id;
}

export function roomCode(id) {
  if (!validRoom(id)) throw Error('Invalid room ID');
  return id.slice(4).toUpperCase().match(/.{4}/g).join('-');
}
