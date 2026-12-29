import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, timingSafeEqual } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { createMatchRoom } from '../src/network/MatchRoom.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hash = value => createHash('sha256').update(value).digest();
const mime = {
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};
export function createGameServer(config = {}) {
  const room = createMatchRoom({
    ...config, checkPassword: (value, password) => timingSafeEqual(hash(value), hash(password)),
  });
  const { status } = room;
  let closed = false;
  const maxHumans = Math.max(1, Math.min(40, Number.isInteger(config.maxHumans) ? config.maxHumans : 20));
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
    let alive = true;
    socket.on('pong', () => { alive = true; });
    const heartbeat = setInterval(() => {
      if (!alive) { socket.terminate(); return; }
      alive = false;
      if (socket.readyState === WebSocket.OPEN) socket.ping();
    }, 10000); heartbeat.unref();
    socket.on('error', () => socket.terminate());
    socket.on('close', () => clearInterval(heartbeat));
    room.attach(socket);
  });

  return {
    server, wss, status,
    // Exposed to integration tests only through the local process API, never HTTP.
    get simulation() { return room.simulation; },
    async listen(port = 8080, hostAddress = '127.0.0.1') {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, hostAddress, () => { server.removeListener('error', reject); resolve(); });
      });
      return server.address();
    },
    async close() {
      if (closed) return; closed = true;
      room.dispose();
      for (const socket of wss.clients) socket.terminate();
      await new Promise(resolve => wss.close(resolve));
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
