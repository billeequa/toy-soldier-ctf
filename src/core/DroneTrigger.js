const GRACE = .35;

/**
 * Keeps the click that ends a drone flight from also firing the operator's gun.
 * The trigger works again once the button is released and pressed anew, a moment
 * after the drone is gone. The moment covers a click just after the drone hits.
 */
export class DroneTrigger {
  constructor() {
    this.wait = 0;
    this.held = false;
  }

  /** Call every frame that the operator is flying. */
  flying() {
    this.wait = GRACE;
    this.held = true;
  }

  /** Call every frame on foot. True while the trigger must stay dead. */
  blocks(dt, input) {
    if (!this.held) return false;
    this.wait -= dt;
    if (this.wait <= 0 && (!input.isMouseDown(0) || input.wasMousePressed(0))) this.held = false;
    return this.held;
  }
}
