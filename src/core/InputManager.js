import { SimulationInput } from './SimulationInput.js';

export class InputManager extends SimulationInput {
  constructor(canvas) {
    super();
    this.canvas = canvas;

    this._onKeyDown = (e) => {
      if (e.target?.matches?.('input, select, textarea, [contenteditable]')) return;
      // Crouched strafing and reloading must not bookmark, save or reload the page.
      if (this.pointerLockEnabled && e.ctrlKey && ['KeyD', 'KeyA', 'KeyS', 'KeyW', 'KeyR', 'KeyF', 'KeyG'].includes(e.code) && !e.altKey && !e.metaKey) {
        e.preventDefault();
      }
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        if (this.pointerLockEnabled) e.preventDefault();
      }
      if (!this.keys.has(e.code)) {
        this.justPressed.add(e.code);
      }
      this.keys.add(e.code);
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onMouseMove = (e) => {
      if (!this.isPointerLocked) return;
      // Guard against occasional huge pointer-lock spike frames
      const dx = Math.max(-120, Math.min(120, e.movementX || 0));
      const dy = Math.max(-120, Math.min(120, e.movementY || 0));
      this.mouseDeltaX += dx;
      this.mouseDeltaY += dy;
    };

    this._onMouseDown = (e) => {
      if (e.target === this.canvas && this.pointerLockEnabled && !this.isPointerLocked) {
        this.requestPointerLock();
      }
      if (!this.mouseButtons.has(e.button)) {
        this.mouseJustPressed.add(e.button);
      }
      this.mouseButtons.add(e.button);
    };

    this._onMouseUp = (e) => {
      this.mouseButtons.delete(e.button);
    };

    this._onWheel = (e) => {
      if (!this.isPointerLocked) return;
      if (e.ctrlKey) e.preventDefault();
      this.wheelDelta += Math.sign(e.deltaY);
    };

    this._onPointerLockChange = () => {
      this.isPointerLocked = document.pointerLockElement === this.canvas;
      if (this.isPointerLocked && !this.pointerLockEnabled) {
        this.exitPointerLock();
        return;
      }
      if (!this.isPointerLocked) {
        this.mouseButtons.clear();
      }
    };

    this._onBlur = () => {
      this.keys.clear();
      this.mouseButtons.clear();
      this.endFrame();
    };

    this._onContextMenu = (e) => {
      if (e.target === this.canvas) e.preventDefault();
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('wheel', this._onWheel, { passive: false });
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('contextmenu', this._onContextMenu);
  }

  requestPointerLock() {
    if (document.pointerLockElement !== this.canvas && this.canvas.requestPointerLock) {
      try {
        const res = this.canvas.requestPointerLock();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch (_) {}
    }
  }

  exitPointerLock() {
    if (document.pointerLockElement && document.exitPointerLock) {
      try {
        document.exitPointerLock();
      } catch (_) {}
    }
  }

}
