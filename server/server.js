import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { MultiplayerSimulation } from './MultiplayerSimulation.js';
import { buildWorld, buildPrivate } from './Snapshot.js';
import { normalizeMatchOptions } from '../src/core/MatchOptions.js';
import { listMaps } from '../src/registries/maps.js';
import { GAME_MODES } from '../src/registries/gameModes.js';
import { PROTOCOL_VERSION, SIM_HZ, SNAPSHOT_HZ, validName } from '../src/network/Protocol.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hash = value => createHash('sha256').update(value).digest();
const validMaps = new Set(listMaps().map(m => m.id));
const normalize = opts => ({
  ...normalizeMatchOptions(opts),
  mapId: validMaps.has(opts?.mapId) ? opts.mapId : 'rolling_hills',
  modeId: typeof opts?.modeId === 'string' && Object.hasOwn(GAME_MODES, opts.modeId) ? opts.modeId : 'ctf',
});
const mime = {
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};
const same = x => typeof x === 'string' && x.length <= 128;

export function createGameServer(config = {}) {
  const defaults = normalize(config.match ?? {});
  const serverName = String(config.serverName ?? 'Toy Soldier Server').slice(0, 80);
  const password = String(config.password ?? '');
  const maxHumans = Math.max(1, Math.min(40, Number.isInteger(config.maxHumans) ? config.maxHumans : 20));
  const clients = new Map();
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
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 1024 * 1024) { socket.terminate(); return; }
    socket.send(JSON.stringify(data));
  }
  const sendError = (socket, code, message) => send(socket, { type: 'error', code, message });
  function beginMatch(options = defaults) {
    sim?.dispose();
    sim = new MultiplayerSimulation(options);
    epoch++;
    for (const c of clients.values()) {
      const ctx = sim.addPlayer(c.id, c.name);
      if (!ctx) throw new Error('Match too small for connected players');
      sim.configureControls(ctx, c.controls);
    }
  }
  function publish(force = false) {
    if (!sim || !clients.size) return;
    const world = buildWorld(sim), events = sim.events.splice(0), players = roster();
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
  timer.unref();

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname); }
    catch { res.writeHead(400); res.end(); return; }
    if (pathname === '/api/status' || pathname === '/api/health') {
      res.setHeader('Content-Type', 'application/json');
      if (pathname === '/api/status') res.setHeader('Access-Control-Allow-Origin', '*');
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(pathname === '/api/status' ? status() : { ok: true })); return;
    }
    if (pathname === '/') pathname = '/index.html';
    // Only public browser assets. No filesystem browsing, config, git, logs or server source.
    if (!(pathname === '/index.html' || pathname === '/styles.css' ||
      /^\/(?:src|vendor)\/[A-Za-z0-9_./-]+\.js$/.test(pathname) ||
      /^\/assets\/(?:sfx|music)\/[A-Za-z0-9_.-]+\.(?:wav|ogg|mp3)$/.test(pathname)) || pathname.split('/').some(p => p === '..' || p.startsWith('.')) || pathname.includes('\\')) {
      res.writeHead(404); res.end('Not found'); return;
    }
    const path = resolve(root, '.' + pathname);
    if (!path.startsWith(root + sep)) { res.writeHead(404); res.end(); return; }
    try {
      if (!(await stat(path)).isFile()) throw new Error('Not a file');
      let body = await readFile(path);
      if (pathname === '/index.html') body = Buffer.from(body.toString().replace('<title>', '<meta name="toy-soldier-server" content="true">\n  <title>'));
      res.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'application/octet-stream', 'Content-Length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch { res.writeHead(404); res.end('Not found'); }
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    let allowed = false;
    try {
      const origin = req.headers.origin;
      if (!origin) allowed = true; // CLI clients; authentication still applies.
      else {
        const url = new URL(origin);
        allowed = ['http:', 'https:'].includes(url.protocol) &&
          (url.host === req.headers.host || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
            (config.allowedOrigins ?? []).includes(origin));
      }
    } catch { /* Reject unknown origins. */ }
    if (req.url !== '/ws' || !allowed || wss.clients.size >= maxHumans + 16) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return;
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
  });
  wss.on('connection', socket => {
    let client = null, messageCount = 0, rateStart = Date.now(), alive = true;
    const helloTimeout = setTimeout(() => socket.close(1008, 'Login timeout'), 5000);
    helloTimeout.unref();
    socket.on('pong', () => { alive = true; });
    const heartbeat = setInterval(() => {
      if (!alive) { socket.terminate(); return; }
      alive = false;
      if (socket.readyState === WebSocket.OPEN) socket.ping();
    }, 10000); heartbeat.unref();
    socket.on('error', () => socket.terminate());
    socket.on('message', (bytes, binary) => {
      try {
        const now = Date.now();
        if (now - rateStart >= 1000) { rateStart = now; messageCount = 0; }
        if (++messageCount > 100 || binary) { socket.close(1008, 'Message limit'); return; }
        let msg;
        try { msg = JSON.parse(bytes.toString()); } catch { socket.close(1007, 'Invalid JSON'); return; }
        if (!msg || typeof msg !== 'object' || Array.isArray(msg)) { socket.close(1007, 'Invalid message'); return; }
        if (!client) {
          const refuse = (code, message) => { sendError(socket, code, message); socket.close(1008, code); };
          if (msg.type !== 'join' || msg.protocol !== PROTOCOL_VERSION) { refuse('version', 'Client version is incompatible. Use the server website.'); return; }
          if (!validName(msg.username)) { refuse('name', 'Use 1–24 letters, numbers, spaces, periods, hyphens or underscores.'); return; }
          if (typeof msg.password !== 'string' || msg.password.length > 256 || (password && !timingSafeEqual(hash(msg.password), hash(password)))) {
            refuse('password', 'Incorrect server password.'); return;
          }
          const name = msg.username.trim();
          if ([...clients.values()].some(c => c.name.toLowerCase() === name.toLowerCase())) { refuse('name', 'That username is already connected.'); return; }
          if (clients.size >= capacity()) { refuse('full', 'Server is full.'); return; }
          if (!sim) beginMatch();
          client = { id: randomUUID(), name, socket, controls: msg.controls };
          if (!sim.addPlayer(client.id, name)) { refuse('full', 'Server is full.'); client = null; return; }
          clients.set(client.id, client);
          if (!host) host = client.id;
          sim.configureControls(sim.contexts.get(client.id), msg.controls);
          clearTimeout(helloTimeout);
          send(socket, { type: 'joined', protocol: PROTOCOL_VERSION, id: client.id });
          publish(true); return;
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
          publish(true);
        } else { sendError(socket, 'action', 'Unknown command.'); }
      } catch (error) {
        console.error('Client message failed:', error);
        sendError(socket, 'action', 'Unable to process that request.');
      }
    });
    socket.on('close', () => {
      clearTimeout(helloTimeout); clearInterval(heartbeat);
      if (!client) return;
      clients.delete(client.id);
      sim?.removePlayer(client.id);
      if (host === client.id) host = clients.keys().next().value ?? null;
      if (!clients.size) { sim?.dispose(); sim = null; }
      else publish(true);
    });
  });

  return {
    server, wss, status,
    // Exposed to integration tests only through the local process API, never HTTP.
    get simulation() { return sim; },
    async listen(port = 8080, hostAddress = '127.0.0.1') {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, hostAddress, () => { server.removeListener('error', reject); resolve(); });
      });
      return server.address();
    },
    async close() {
      if (closed) return; closed = true;
      clearInterval(timer);
      for (const socket of wss.clients) socket.terminate();
      await new Promise(resolve => wss.close(resolve));
      sim?.dispose(); sim = null;
      if (server.listening) await new Promise(resolve => server.close(resolve));
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const configPath = process.argv[2];
  const config = configPath ? JSON.parse(await readFile(resolve(configPath), 'utf8')) : {};
  const game = createGameServer({ ...config, password: process.env.TOY_SOLDIER_PASSWORD ?? config.password });
  const port = Number(process.env.PORT ?? config.port ?? 8080);
  const address = await game.listen(port, process.env.HOST ?? config.host ?? '127.0.0.1');
  console.log(`Toy Soldier server listening on http://${address.address}:${address.port}/`);
  for (const signal of ['SIGTERM','SIGINT']) process.on(signal, async () => { await game.close(); process.exit(0); });
}
