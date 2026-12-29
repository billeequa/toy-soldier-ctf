// Loopback stand-in for the PeerServer signaling envelope. No game data
// passes through this socket. Chromium negotiates the real ICE connection.
import { WebSocketServer } from 'ws';

const peers = new Map();
const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
server.on('listening', () => console.log(server.address().port));
server.on('connection', (socket, request) => {
  const src = new URL(request.url, 'http://localhost').searchParams.get('id');
  peers.set(src, socket);
  socket.on('close', () => peers.delete(src));
  socket.on('message', data => {
    const msg = JSON.parse(data);
    if (msg.type === 'HEARTBEAT') return;
    const target = peers.get(msg.dst);
    if (target) target.send(JSON.stringify({ ...msg, src }));
    else socket.send(JSON.stringify({ type: 'EXPIRE', src: msg.dst }));
  });
  socket.send(JSON.stringify({ type: 'OPEN' }));
});
