import { createMatchRoom } from './MatchRoom.js';
import '../../vendor/peerjs.min.js';

// An invite contains a random PeerServer address only. Usernames and room
// passwords are sent after WebRTC establishes its encrypted data channel.
export const validRoom = id => /^ts3-[a-f0-9]{32}$/.test(id);
const newId = () => 'ts3-' + crypto.randomUUID().replaceAll('-', '');
const maxPacket = 1024 * 1024;

async function iceServers() {
  const servers = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  // Deployments with TURN can mint short-lived credentials server-side.
  // Never embed a provider secret or accept a server URL from an invitation.
  const endpoint = document.querySelector('meta[name="toy-soldier-ice"]')?.content;
  if (endpoint) {
    try {
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(3500), cache: 'no-store' });
      if (res.ok) servers.push(...await res.json());
    } catch { /* Still try a direct connection if relay discovery is down. */ }
  }
  return servers;
}

// Only snapshots need compression. Using an ordered channel lets us keep
// control messages small and send a single frame per compressed world.
async function decode(data) {
  if (typeof data === 'string' && data.length <= maxPacket) return data;
  if (!(data instanceof ArrayBuffer) || data.byteLength > maxPacket) throw Error('Invalid frame');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  const chunks = [];
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(chunks).text();
    if ((size += value.length) > maxPacket) {
      await reader.cancel();
      throw Error('Frame too large');
    }
    chunks.push(value);
  }
}

// The authority sees the same transport contract for the local seat and
// remote seats. Never allow a slow friend to build up seconds of old poses.
function attachSeat(room, connection, local) {
  const events = {};
  let closed = false, writing = false, latest = null;
  const finish = () => {
    if (closed) return;
    closed = true;
    events.close?.();
  };
  async function snapshot(text) {
    if (writing) { latest = text; return; }
    if (connection.dataChannel.bufferedAmount > 96 * 1024) return;
    writing = true;
    try {
      if (typeof CompressionStream === 'function') {
        const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
        const bytes = await new Response(stream).arrayBuffer();
        if (!closed) connection.send(bytes);
      } else if (!closed) connection.send(text);
    } catch { socket.terminate(); }
    finally {
      writing = false;
      const next = latest;
      latest = null;
      if (next && !closed) void snapshot(next);
    }
  }
  const socket = {
    get readyState() { return closed ? 3 : 1; },
    get bufferedAmount() { return connection?.dataChannel?.bufferedAmount ?? 0; },
    on(name, callback) { events[name] = callback; },
    send(text) {
      if (closed) return;
      if (local) queueMicrotask(() => local.receive(text));
      else if (text.startsWith('{"type":"state"')) void snapshot(text);
      else connection.send(text);
    },
    close() {
      finish();
      // Let a rejected join receive the reason before the channel closes.
      if (local) queueMicrotask(() => local.stop('The room closed.'));
      else setTimeout(() => connection.close(), 300);
    },
    terminate() { finish(); connection?.close(); },
  };
  room.attach(socket);
  const input = data => events.message(data, typeof data !== 'string');
  if (local) local.deliver = input;
  else {
    connection.on('data', input);
    connection.on('close', finish);
    connection.on('error', () => socket.terminate());
  }
}

export class QuickMatch extends EventTarget {
  constructor({ roomId, options, password, onStatus }) {
    super();
    this.creator = !roomId;
    this.readyState = 0;
    this.onStatus = onStatus;
    this.lastPacket = performance.now();
    this.stopOnExit = () => this.close();
    window.addEventListener('pagehide', this.stopOnExit);
    this.start(roomId, options, password).catch(error => this.stop(error.message));
  }
  async start(roomId, options, password) {
    if (!window.RTCPeerConnection || !crypto.randomUUID) {
      throw Error('Open this game over HTTPS in a browser with WebRTC support.');
    }
    if (!this.creator && !validRoom(roomId)) throw Error('Invalid invite. Ask for a fresh link.');
    const servers = await iceServers();
    if (this.readyState === 3) return;
    const peer = this.peer = new window.Peer(newId(), {
      secure: true, config: { iceServers: servers },
    });
    this.roomId = roomId || peer.id;
    peer.on('call', call => call.close());
    peer.on('connection', conn => {
      if (!this.room || !validRoom(conn.peer) || conn.serialization !== 'raw' ||
          conn.label !== 'toy-soldier-3' || this.connections.size >= 12) {
        conn.close(); return;
      }
      this.connections.add(conn);
      const timer = setTimeout(() => {
        this.connections.delete(conn);
        conn.close();
      }, 18000);
      const forget = () => { clearTimeout(timer); this.connections.delete(conn); };
      conn.on('error', forget);
      conn.on('close', forget);
      conn.on('open', () => {
        clearTimeout(timer);
        if (this.room) attachSeat(this.room, conn);
        else conn.close();
      });
    });
    peer.on('disconnected', () => {
      if (this.readyState !== 1 || !this.creator) return;
      this.onStatus('Invite service disconnected. Retrying…');
      clearInterval(this.retry);
      this.retry = setInterval(() => {
        if (peer.disconnected && !peer.destroyed) peer.reconnect();
      }, 5000);
    });
    peer.on('error', error => {
      if (this.readyState === 1 && (this.creator || error.type === 'network')) return;
      this.stop(error.type === 'peer-unavailable' ? 'Room not found. The host may have left.' :
        'Could not connect to Quick Host. Check your internet connection and try again.');
    });
    peer.on('open', id => {
      clearInterval(this.retry);
      if (this.readyState === 1) { this.onStatus(''); return; }
      if (this.readyState !== 0) return;
      if (this.creator) {
        this.roomId = id;
        this.connections = new Set();
        this.room = createMatchRoom({
          match: options, serverName: 'Quick Host', maxHumans: 8, password, startPaused: true,
        });
        attachSeat(this.room, null, this);
        this.open();
      } else {
        this.onStatus('Connecting to the host…');
        const conn = this.connection = peer.connect(roomId, {
          label: 'toy-soldier-3', serialization: 'raw', reliable: true,
        });
        conn.on('open', () => {
          this.lastPacket = performance.now();
          this.watchdog = setInterval(() => {
            if (performance.now() - this.lastPacket > 20000) this.stop('The host stopped responding.');
          }, 3000);
          this.open();
        });
        let incoming = Promise.resolve();
        conn.on('data', data => {
          this.lastPacket = performance.now();
          incoming = incoming.then(async () => this.receive(await decode(data)))
            .catch(() => this.stop('Could not read the match update.'));
        });
        conn.on('close', () => this.stop('The host closed the match.'));
        conn.on('error', () => this.stop('Connection to the host lost.'));
      }
    });
  }
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }
  receive(data) {
    if (this.readyState === 1) this.dispatchEvent(new MessageEvent('message', { data }));
  }
  send(text) {
    if (this.readyState !== 1) return;
    if (this.creator) this.deliver(text);
    else this.connection.send(text);
  }
  stop(reason) {
    if (this.readyState === 3) return;
    this.close();
    this.dispatchEvent(new CloseEvent('close', { reason }));
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    clearInterval(this.watchdog);
    clearInterval(this.retry);
    window.removeEventListener('pagehide', this.stopOnExit);
    this.room?.dispose();
    this.room = null;
    this.peer?.destroy();
    this.connections?.clear();
  }
}
