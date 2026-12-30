// Input state used by the DOM adapter and manually driven simulations.
export class SimulationInput {
  constructor() {
    this.keys = new Set();
    this.justPressed = new Set();
    this.mouseButtons = new Set();
    this.mouseJustPressed = new Set();
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
    this.isPointerLocked = false;
    this.pointerLockEnabled = false;
  }

  // Headless sessions do not use OS pointer lock.
  requestPointerLock() { this.isPointerLocked = true; }
  exitPointerLock() { this.isPointerLocked = false; this.mouseButtons.clear(); }

  // Provide a new complete held-input state with edge events derived from it.
  // This is an internal input API, not a network message validator.
  setFrame({ keys = [], buttons = [], dx = 0, dy = 0, wheel = 0 } = {}) {
    const nextKeys = new Set(keys);
    const nextButtons = new Set(buttons);
    for (const key of nextKeys) if (!this.keys.has(key)) this.justPressed.add(key);
    for (const button of nextButtons) if (!this.mouseButtons.has(button)) this.mouseJustPressed.add(button);
    this.keys = nextKeys;
    this.mouseButtons = nextButtons;
    this.mouseDeltaX += dx;
    this.mouseDeltaY += dy;
    this.wheelDelta += wheel;
  }

  isDown(code) {
    return this.keys.has(code);
  }

  wasPressed(code) {
    return this.justPressed.has(code);
  }

  isMouseDown(button = 0) {
    return this.mouseButtons.has(button);
  }

  wasMousePressed(button = 0) {
    return this.mouseJustPressed.has(button);
  }

  consumeMouseDelta() {
    const dx = this.mouseDeltaX;
    const dy = this.mouseDeltaY;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    return { dx, dy };
  }

  consumeWheel() {
    const w = this.wheelDelta;
    this.wheelDelta = 0;
    return w;
  }

  reset() {
    this.keys.clear();
    this.mouseButtons.clear();
    this.endFrame();
  }

  endFrame() {
    this.justPressed.clear();
    this.mouseJustPressed.clear();
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
  }
}
