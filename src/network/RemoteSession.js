import { Replica } from './Replica.js';
import { PROTOCOL_VERSION, INPUT_KEYS, INPUT_BUTTONS, SIM_HZ, socketAddress, serverAddress, validName } from './Protocol.js';

const filter = (values, set) => [...values].filter(v => set.has(v));
const empty = () => ({ keys: [], buttons: [], pressed: [], mousePressed: [], dx: 0, dy: 0, wheel: 0 });
const bounded = (n, max) => Math.max(-max, Math.min(max, n));
const controls = s => ({ lookSensitivity: s.lookSensitivity, adsSensitivity: s.adsSensitivity, fov: s.fov, invertY: s.invertY, invertHeliY: s.invertHeliY });

export class RemoteSession {
  constructor(engine, callbacks = {}) {
    this.engine = engine;
    this.callbacks = callbacks;
    this.replica = new Replica(engine);
    this.pending = [];
    this.seq = 0;
    this.lastSend = 0;
    this.lastState = null;
    this.sample = empty();
    this.connected = false;
    this.closed = false;
  }
  connect(address, username, password) {
    if (!validName(username)) throw new Error('Enter a username of 1–24 letters, numbers, spaces, periods, hyphens or underscores.');
    const url = serverAddress(address);
    if (location.protocol === 'https:' && url.protocol !== 'https:') throw new Error('This secure page requires an HTTPS game server.');
    this.url = url.href;
    this.username = username.trim();
    this.attach(new WebSocket(socketAddress(this.url)), password);
  }
  async quick({ roomId, options, username, password, onStatus }) {
    this.isQuick = true;
    this.creator = !roomId;
    this.username = username.trim();
    const { QuickMatch } = await import('./QuickMatch.js');
    if (this.closed) return;
    this.attach(new QuickMatch({ roomId, options, password, onStatus }), password);
  }
  attach(socket, password) {
    this.socket = socket;
    this.timeout = setTimeout(() => this.close(this.isQuick ? 'Quick Host timed out. Check the room code or try another network.' : 'Connection timed out.'), this.isQuick ? 25000 : 8000);
    this.socket.addEventListener('open', () => this.send({ type: 'join', protocol: PROTOCOL_VERSION,
      username: this.username, password, controls: controls(this.engine.settings) }));
    this.socket.addEventListener('message', event => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'error') {
          this.error = msg.message;
          this.callbacks.onError?.(msg.message);
        } else if (msg.type === 'joined') {
          if (msg.protocol !== PROTOCOL_VERSION) { this.close('Incompatible game version.'); return; }
          this.id = msg.id; this.connected = true;
        } else if (msg.type === 'state' && this.connected) {
          if (msg.protocol !== PROTOCOL_VERSION) { this.close('Incompatible game version.'); return; }
          clearTimeout(this.timeout);
          const changed = msg.epoch !== this.lastState?.epoch;
          const localData = msg.world.soldiers.find(s => s.id === msg.self.id);
          const oldData = this.lastState?.world.soldiers.find(s => s.id === this.lastState.self.id);
          if (changed || localData?.spawnGeneration !== oldData?.spawnGeneration) {
            this.engine.input.reset();
            this.sample = empty();
          }
          if (changed || localData?.spawnGeneration !== oldData?.spawnGeneration || msg.world.paused ||
              localData?.vehicle !== oldData?.vehicle || msg.self.deployment || msg.world.ended) {
            this.pending.length = 0;
          }
          this.pending = this.pending.filter(p => p.seq > msg.self.seq);
          this.lastState = msg;
          this.engine.remote = this;
          this.replica.update(msg, this.pending, { dx: this.sample.dx, dy: this.sample.dy });
          this.callbacks.onState?.(msg, changed);
        }
      } catch (error) {
        console.error('Multiplayer state error', error);
        this.close('Unable to read server state. Check that both game versions match.');
      }
    });
    this.socket.addEventListener('error', () => { this.error ??= 'Could not reach the server website.'; });
    this.socket.addEventListener('close', event => {
      this.close(this.error || (this.isQuick && event.reason) || (event.wasClean ? 'Disconnected from server.' : 'Connection lost.'));
    });
  }
  send(msg) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(msg));
  }
  action(action, data = {}) { this.send({ type: 'action', action, ...data }); }
  hostAction(action, data = {}) { this.send({ type: 'host', action, ...data }); }
  updateControls() { this.action('controls', { settings: controls(this.engine.settings) }); }
  neutral() {
    this.sample = empty();
    this.pending.length = 0;
    this.send({ type: 'input', seq: ++this.seq, viewTick: this.lastState?.world.tick,
      generation: this.engine.player?.spawnGeneration, ...this.sample });
  }
  frame(dt) {
    const e = this.engine, input = e.input;
    if (!this.lastState) { input.endFrame(); return; }
    const now = performance.now();
    const active = !e.paused && !e.battlefieldMapOpen && !e.deployment && !e.matchEnded &&
      !this.lastState.world.paused && (input.isPointerLocked || e.shopOpen || e.loadoutHelicopter);
    if (active) {
      const keys = filter(input.keys, INPUT_KEYS), buttons = input.isPointerLocked ? filter(input.mouseButtons, INPUT_BUTTONS) : [];
      const pressed = filter(input.justPressed, INPUT_KEYS);
      const dx = input.isPointerLocked ? input.mouseDeltaX : 0, dy = input.isPointerLocked ? input.mouseDeltaY : 0;
      this.sample.keys = keys; this.sample.buttons = buttons;
      this.sample.pressed = [...new Set([...this.sample.pressed, ...pressed])];
      this.sample.mousePressed = [...new Set([...this.sample.mousePressed, ...filter(input.mouseJustPressed, INPUT_BUTTONS)])];
      this.sample.dx = bounded(this.sample.dx + dx, 240); this.sample.dy = bounded(this.sample.dy + dy, 240);
      this.sample.wheel = bounded(this.sample.wheel + input.wheelDelta, 4);
      if (this.replica.predictable && !e.shopOpen && !e.loadoutHelicopter) e.cameraRig.applyLook(dx, dy);
      if (input.wasPressed('Escape') && e.shopOpen) this.action('shop', { open: false });
      if (input.wasPressed('Escape') && e.loadoutHelicopter) this.action('closeLoadout');
    } else this.sample = empty();
    if (now - this.lastSend >= 1000 / SIM_HZ - 1) {
      this.lastSend = now;
      const frame = { type: 'input', seq: ++this.seq, viewTick: this.lastState.world.tick,
        generation: e.player?.spawnGeneration, ...this.sample };
      if (active && this.replica.predictable) {
        this.pending.push(frame);
        if (this.pending.length > 12) this.pending.shift();
        this.replica.predict(frame);
      }
      this.send(frame);
      this.sample = empty();
    }
    this.replica.frame(dt, active);
    input.endFrame();
  }
  close(reason = 'Disconnected.') {
    if (this.closed) return;
    this.closed = true; clearTimeout(this.timeout);
    this.connected = false;
    this.socket?.close();
    this.replica.clear();
    if (this.engine.remote === this) {
      this.engine.remote = null;
      this.engine.returnToMenu();
      this.engine.input.exitPointerLock();
      this.engine.input.pointerLockEnabled = false;
    }
    this.callbacks.onClose?.(reason);
  }
}
