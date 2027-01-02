"""Measure what each graphics setting costs the graphics card at native 1440p.

Chrome runs headless, so it never opens a window or takes the mouse. Every
line freezes the same scene at full resolution and reads the GPU's own timer;
`--play` adds live 20v20 matches with each preset as a player would run them.
"""
import argparse
import functools
import http.server
import json
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "application/javascript"}

    def log_message(self, *args):
        pass


START = """async cfg => {
  const e = window.__TOY_SOLDIER_ENGINE__;
  e.input.requestPointerLock = () => {};
  e.sound.setMuted(true);
  document.getElementById('menu-overlay').classList.add('hidden');
  e.applySettings({ targetFps: 0, dynamicResolution: false, muted: true });
  e.startMatch({ modeId: 'tdm', teamSize: cfg.team, mapId: cfg.map, weather: cfg.weather, timeOfDay: cfg.time });
  await new Promise(done => setTimeout(done, 5000));
  if (e.deployment) e.deployPlayer();
  await new Promise(done => setTimeout(done, 1500));
  const gl = e.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
  return gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
}"""

MEASURE = """async cfg => {
  const e = window.__TOY_SOLDIER_ENGINE__, g = e.governor;
  e.applySettings({ ...window.baseSettings ??= { ...e.settings }, ...cfg.settings });
  const step = e.step;
  if (!cfg.play) e.step = () => true;
  const frame = () => new Promise(done => requestAnimationFrame(done));
  try {
    for (let i = 0; i < (cfg.play ? 300 : 90); i++) await frame();
    g._samples.length = 0;
    const gpu = [], times = [], scales = [];
    const start = performance.now();
    let last = start, seen = g.gpuMs;
    while (last - start < cfg.seconds * 1000) {
      await frame();
      if (e.deployment?.remaining <= 0) e.deployPlayer();
      if (cfg.play) e.cameraRig.yaw += Math.sin((last - start) / 1350) * .006;
      const now = performance.now();
      times.push(now - last);
      scales.push(g.scale);
      last = now;
      if (g.gpuMs !== seen) gpu.push(seen = g.gpuMs);
    }
    times.sort((a, b) => a - b);
    gpu.sort((a, b) => a - b);
    const at = (list, q) => +(list[Math.floor(list.length * q)] ?? 0).toFixed(2);
    return { gpuMs: at(gpu, .5), fps: Math.round(times.length * 1000 / (last - start)), p95: at(times, .95), p99: at(times, .99),
      scale: +(scales.reduce((a, b) => a + b, 0) / scales.length).toFixed(2), calls: e.renderer.info.render.calls,
      ktris: Math.round(e.renderer.info.render.triangles / 1000) };
  } finally { e.step = step; }
}"""

CONFIGS = [
    ("balanced, full resolution", {}),
    ("shadows off", {"shadowQuality": "off"}),
    ("no anti-aliasing", {"antialias": 0}),
    ("post processing off", {"postProcessing": False}),
    ("foliage off", {"foliageDensity": "off"}),
    ("short draw distance", {"drawDistance": "short"}),
    ("half resolution", {"renderScale": .5}),
    ("balanced again", {}),
]


def run():
    args = argparse.ArgumentParser()
    args.add_argument("--maps", default="rolling_hills,petra,flanders_field")
    args.add_argument("--weather", default="clear")
    args.add_argument("--time", default="day")
    args.add_argument("--team", type=int, default=20)
    args.add_argument("--seconds", type=float, default=3)
    args.add_argument("--play", action="store_true", help="Also play live with each preset")
    args.add_argument("--configs", help="JSON list of [name, settings] to measure instead")
    args.add_argument("--capture", help="Folder for one picture per map")
    args.add_argument("--chrome", default="chrome")
    options = args.parse_args()
    configs = json.loads(options.configs) if options.configs else CONFIGS
    handler = functools.partial(Handler, directory=Path(__file__).resolve().parents[1])
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(**({"executable_path": options.chrome} if "/" in options.chrome else {"channel": options.chrome}), headless=True, args=[
            "--enable-gpu", "--disable-frame-rate-limit", "--disable-gpu-vsync", "--mute-audio"])
        for name in options.maps.split(","):
            page = browser.new_page(viewport={"width": 2560, "height": 1440})
            page.on("pageerror", lambda e: print("ERROR", e))
            page.on("console", lambda m: print("CONSOLE", m.text) if m.type == "error" else None)
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            gpu = page.evaluate(START, {"map": name, "team": options.team, "weather": options.weather, "time": options.time})
            print(f"\n{name} on {gpu}", flush=True)
            for label, settings in configs:
                print(f"  {label:28}", page.evaluate(MEASURE, {"settings": settings, "seconds": options.seconds}), flush=True)
            if options.capture:
                page.evaluate(MEASURE, {"settings": {}, "seconds": .3})
                page.screenshot(path=str(Path(options.capture) / f"{name}.png"))
            if options.play:
                presets = page.evaluate("window.__TOY_SOLDIER_PRESETS__ ?? null") or {"balanced": {}}
                for label, settings in presets.items():
                    settings = {"dynamicResolution": True, **settings, "targetFps": 0}
                    print(f"  play {label:23}", page.evaluate(MEASURE, {"settings": settings, "seconds": 12, "play": True}), flush=True)
            page.close()
        browser.close()
    server.shutdown()


if __name__ == "__main__":
    run()
