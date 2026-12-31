import { MultiplayerSimulation } from './MultiplayerSimulation.js';
import { buildWorld, buildPrivate } from './Snapshot.js';
import { normalizeMatchOptions } from '../core/MatchOptions.js';
import { listMaps } from '../registries/maps.js';
import { GAME_MODES } from '../registries/gameModes.js';
import { PROTOCOL_VERSION, SIM_HZ, SNAPSHOT_HZ, validName } from './Protocol.js';

const validMaps = new Set(listMaps().map(m => m.id));
const normalize = opts => ({
  ...normalizeMatchOptions(opts),
  mapId: validMaps.has(opts?.mapId) ? opts.mapId : 'rolling_hills',
  modeId: typeof opts?.modeId === 'string' && Object.hasOwn(GAME_MODES, opts.modeId) ? opts.modeId : 'hardcore',
});
const same = x => typeof x === 'string' && x.length <= 128;

// Shared match authority for a dedicated server or a temporary browser host.
// A transport supplies on(message/close), send, close and a send queue size.
export function createMatchRoom(config = {}) {
  const defaults = normalize(config.match ?? {});
  const serverName = String(config.serverName ?? 'Toy Soldier Server').slice(0, 80);
  const password = String(config.password ?? '');
  const checkPassword = config.checkPassword ?? ((candidate, expected) => candidate === expected);
  const maxHumans = Math.max(1, Math.min(40, Number.isInteger(config.maxHumans) ? config.maxHumans : 20));
  const clients = new Map();
  let cratersSent = { revision: -1, at: 0 };
  let sim = null, host = null, epoch = 0, timer = null, closed = false;
  const capacity = () => Math.min(maxHumans, (sim?.teamSize ?? defaults.teamSize) * 2);
  const status = () => ({
    protocol: PROTOCOL_VERSION, serverName, passwordRequired: Boolean(password), players: clients.size, capacity: capacity(),
    mapId: sim?.selectedMapId ?? defaults.mapId, modeId: sim?.selectedModeId ?? defaults.modeId,
    paused: sim?.paused ?? false, ended: sim?.matchEnded ?? false,
  });
  const roster = () => [...clients.values()].map(c => ({
    id: c.id, name: c.name, host: c.id === host, team: sim?.contexts.get(c.id)?.state.player.team,
    soldierId: sim?.contexts.get(c.id)?.state.player.id,
  }));
  function send(socket, data) {
    if (socket.readyState !== 1) return;
    if (socket.bufferedAmount > 1024 * 1024) { socket.terminate(); return; }
    socket.send(JSON.stringify(data));
  }
  const sendError = (socket, code, message) => send(socket, { type: 'error', code, message });
  function beginMatch(options = defaults) {
    sim?.dispose();
    sim = new MultiplayerSimulation(options);
    epoch++;
    cratersSent = { revision: -1, at: 0 };
    for (const c of clients.values()) {
      const ctx = sim.addPlayer(c.id, c.name);
      if (!ctx) throw new Error('Match too small for connected players');
      sim.configureControls(ctx, c.controls);
    }
  }
  function publish() {
    if (!sim || !clients.size) return;
    const world = buildWorld(sim);
    const now = Date.now();
    if (world.craterRevision === cratersSent.revision && now - cratersSent.at < 1000) delete world.craters;
    else cratersSent = { revision: world.craterRevision, at: now };
    const events = sim.events.splice(0), players = roster();
    for (const c of clients.values()) {
      const ctx = sim.contexts.get(c.id);
      if (!ctx) continue;
      const e = events.filter(event => !event.target || event.target === c.id || (event.target.startsWith('except:') && event.target !== 'except:' + c.id));
      ctx.lastSentTick = sim.tick;
      send(c.socket, { type: 'state', epoch, protocol: PROTOCOL_VERSION, status: status(), host, players,
        options: { ...sim.matchOptions, modeId: sim.selectedModeId, mapId: sim.selectedMapId },
        world, self: buildPrivate(ctx), events: e });
    }
  }
  // A fixed simulation step with bounded catch-up. Empty servers consume no game ticks.
  let previous = performance.now(), accumulator = 0, lastPublish = 0;
  timer = setInterval(() => {
    const now = performance.now();
    accumulator = Math.min(100, accumulator + now - previous); previous = now;
    try {
      if (!sim || !clients.size) { accumulator = 0; return; }
      while (accumulator >= 1000 / SIM_HZ) {
        sim.step(1 / SIM_HZ); accumulator -= 1000 / SIM_HZ;
      }
      if (now - lastPublish >= 1000 / SNAPSHOT_HZ - 4) { publish(); lastPublish = now; }
    } catch (error) {
      console.error('Match simulation failed:', error);
      for (const c of clients.values()) {
        sendError(c.socket, 'simulation', 'The match stopped. Reconnect to start a new match.');
        c.socket.close(1011, 'Simulation stopped');
      }
      sim?.dispose(); sim = null;
    }
  }, 8);
  timer.unref?.();

  function attach(socket) {
    if (closed) { socket.close(); return; }
    let client = null, messageCount = 0, rateStart = Date.now();
    const helloTimeout = setTimeout(() => socket.close(1008, 'Login timeout'), 10000);
    helloTimeout.unref?.();
    socket.on('message', (bytes, binary) => {
      try {
        if (closed || socket.readyState !== 1) return;
        const now = Date.now();
        if (now - rateStart >= 1000) { rateStart = now; messageCount = 0; }
        if (++messageCount > 100 || binary || bytes.length > 8192) { socket.close(1008, 'Message limit'); return; }
        let msg;
        try { msg = JSON.parse(bytes.toString()); } catch { socket.close(1007, 'Invalid JSON'); return; }
        if (!msg || typeof msg !== 'object' || Array.isArray(msg)) { socket.close(1007, 'Invalid message'); return; }
        if (!client) {
          const refuse = (code, message) => { sendError(socket, code, message); socket.close(1008, code); };
          if (msg.type !== 'join' || msg.protocol !== PROTOCOL_VERSION) { refuse('version', 'Client version is incompatible. Use the server website.'); return; }
          if (!validName(msg.username)) { refuse('name', 'Use 1–24 letters, numbers, spaces, periods, hyphens or underscores.'); return; }
          if (typeof msg.password !== 'string' || msg.password.length > 256 || (password && !checkPassword(msg.password, password))) {
            refuse('password', 'Incorrect server password.'); return;
          }
          const name = msg.username.trim();
          if ([...clients.values()].some(c => c.name.toLowerCase() === name.toLowerCase())) { refuse('name', 'That username is already connected.'); return; }
          if (clients.size >= capacity()) { refuse('full', 'Server is full.'); return; }
          if (!sim) {
            beginMatch();
            if (config.startPaused) sim.setGlobalPause(true);
          }
          client = { id: crypto.randomUUID(), name, socket, controls: msg.controls };
          if (!sim.addPlayer(client.id, name)) { refuse('full', 'Server is full.'); client = null; return; }
          clients.set(client.id, client);
          if (!host) host = client.id;
          sim.configureControls(sim.contexts.get(client.id), msg.controls);
          clearTimeout(helloTimeout);
          send(socket, { type: 'joined', protocol: PROTOCOL_VERSION, id: client.id });
          publish(); return;
        }
        if (!sim) return;
        if (msg.type === 'input') sim.receiveInput(client.id, msg);
        else if (msg.type === 'action') {
          if (msg.action === 'controls') client.controls = msg.settings;
          sim.playerAction(client.id, msg);
        } else if (msg.type === 'host') {
          if (client.id !== host) { sendError(socket, 'forbidden', 'Only the match host can change the match.'); return; }
          if (msg.action === 'pause' && typeof msg.paused === 'boolean') sim.setGlobalPause(msg.paused);
          else if (msg.action === 'transfer' && same(msg.id) && clients.has(msg.id)) host = msg.id;
          else if (msg.action === 'restart') {
            const options = normalize(msg.options);
            if (options.teamSize * 2 < clients.size) { sendError(socket, 'capacity', 'Team size is too small for the connected players.'); return; }
            beginMatch(options);
          } else { sendError(socket, 'action', 'Unknown host command.'); return; }
          publish();
        } else { sendError(socket, 'action', 'Unknown command.'); }
      } catch (error) {
        console.error('Client message failed:', error);
        sendError(socket, 'action', 'Unable to process that request.');
      }
    });
    socket.on('close', () => {
      clearTimeout(helloTimeout);
      if (closed) return;
      if (!client) return;
      clients.delete(client.id);
      sim?.removePlayer(client.id);
      if (host === client.id) host = clients.keys().next().value ?? null;
      if (!clients.size) { sim?.dispose(); sim = null; }
      else publish();
    });
  }
  return {
    attach, status,
    get simulation() { return sim; },
    dispose() {
      closed = true;
      clearInterval(timer);
      clients.clear();
      sim?.dispose();
      sim = null;
    },
  };
}
