// Holds the target frame rate by trading 3D resolution for GPU time.
// It reads the GPU's own timer, so a busy CPU never lowers the resolution.
const MIN_SCALE = .6;
const STEP = .05;
// Measurements to wait before trying a lower resolution that did not help again.
const PATIENCE = 60;

export class FrameGovernor {
  constructor(gl) {
    this.gl = gl;
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.scale = 1;
    this.gpuMs = 0;
    this._hold = 0;
    this._fullMs = 0;
    this._pending = [];
    this._samples = [];
    this._frame = 0;
  }

  reset() {
    this.scale = 1;
    this._hold = this._fullMs = 0;
    this._samples.length = 0;
  }

  begin() {
    this._active = null;
    if (!this.timer || this._pending.length > 3 || this._frame++ % 3) return;
    this._active = this.gl.createQuery();
    this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT, this._active);
  }

  end() {
    if (!this._active) return;
    this.gl.endQuery(this.timer.TIME_ELAPSED_EXT);
    this._pending.push({ query: this._active, scale: this.scale });
  }

  update(targetFps, enabled) {
    const { gl } = this;
    while (this._pending.length && gl.getQueryParameter(this._pending[0].query, gl.QUERY_RESULT_AVAILABLE)) {
      const { query, scale } = this._pending.shift();
      const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(query);
      if (!gl.getParameter(this.timer.GPU_DISJOINT_EXT) && scale === this.scale) this._samples.push(ms);
    }
    if (this._samples.length < 16) return;
    // The upper quartile catches shadow frames without chasing one-off spikes.
    this._samples.sort((a, b) => a - b);
    this.gpuMs = this._samples[Math.floor(this._samples.length * .75)];
    this._samples.length = 0;
    this.scale = enabled ? this._choose(targetFps) : 1;
  }

  /**
   * The timer also counts the gaps while the card waits for draw calls. In a
   * big battle those dominate, and a blurry picture would buy nothing. So
   * compare each lower resolution with the full one and go back if it did not
   * save a fair share of what its missing pixels should have.
   */
  _choose(targetFps) {
    if (this.scale >= 1) {
      this._fullMs = this.gpuMs;
      if (this._hold > 0) { this._hold--; return 1; }
    } else if (this.scale <= .8 && this.gpuMs > this._fullMs * (1 - (1 - this.scale ** 2) * .5)) {
      this._hold = PATIENCE;
      return 1;
    }
    return nextScale(this.scale, this.gpuMs, targetFps);
  }
}

export function nextScale(scale, gpuMs, targetFps) {
  const budget = 1000 / Math.min(targetFps || 144, 144) * .84;
  if (gpuMs <= budget && (gpuMs > budget * .78 || scale >= 1)) return scale;
  // Pixel work follows area. Fall quickly, climb one step at a time.
  const ideal = scale * Math.sqrt(budget * .9 / gpuMs);
  const wanted = gpuMs > budget ? Math.min(scale - STEP, ideal) : Math.min(scale + STEP, ideal);
  return Math.round(Math.min(1, Math.max(MIN_SCALE, wanted)) / STEP) * STEP;
}
