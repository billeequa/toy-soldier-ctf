"""Measure what each graphics setting costs the graphics card at native 1440p.

Chrome runs headless, so it never opens a window or takes the mouse. Every
line freezes the same view and reads the GPU's own timer. That timer also
counts waiting for draw calls, so "x4" lines draw four times the pixels: there
the card is the limit, and a quarter of the difference between two lines is
what a setting costs per 1440p frame. `--play` adds live matches per preset.
"""
import argparse
import functools
import http.server
import itertools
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
  if (!cfg.play) {
    const b = e.terrain.blueBase;
    e.step = () => {
      e.camera.position.set(b.x + 14, b.y + 3.2, b.z - 4);
      e.camera.lookAt(b.x - 10, b.y + 1, b.z - 40);
      return true;
    };
  }
  // Time the game's own work in each frame, and note which ones redraw shadows.
  const loop = e._loop, work = { js: 0, shadow: false };
  e._loop = now => {
    const from = performance.now(), before = e.renderer.shadowMap.render;
    work.shadow = false;
    e.renderer.shadowMap.render = function (...args) { work.shadow ||= this.autoUpdate || this.needsUpdate; return before.apply(this, args); };
    try { loop(now); } finally { e.renderer.shadowMap.render = before; work.js = performance.now() - from; }
  };
  const frame = () => new Promise(done => requestAnimationFrame(done));
  try {
    for (let i = 0; i < (cfg.play ? 300 : 90); i++) await frame();
    g._samples.length = 0;
    const gpu = [], times = [], scales = [], frames = [];
    let calls = 0, tris = 0;
    const start = performance.now();
    let last = start, seen = g.gpuMs;
    while (last - start < cfg.seconds * 1000) {
      const drawn = e.renderer.info.render.frame;
      do await frame(); while (cfg.cap && e.renderer.info.render.frame === drawn);
      if (e.deployment?.remaining <= 0) e.deployPlayer();
      if (cfg.play) e.cameraRig.yaw += Math.sin((last - start) / 1350) * .006;
      const now = performance.now();
      times.push(now - last);
      frames.push({ ms: now - last, ...work });
      scales.push(g.scale);
      calls += e.renderer.info.render.calls;
      tris += e.renderer.info.render.triangles;
      last = now;
      if (g.gpuMs !== seen) gpu.push(seen = g.gpuMs);
    }
    const mid = list => list.sort((a, b) => a - b)[list.length >> 1] ?? 0, tidy = n => +n.toFixed(1);
    const slow = [...frames].sort((a, b) => b.ms - a.ms).slice(0, Math.ceil(frames.length / 20));
    const detail = {
      js: [.5, .95, .99].map(q => tidy([...frames].sort((a, b) => a.js - b.js)[Math.floor(frames.length * q)].js)),
      shadowFrame: tidy(mid(frames.filter(f => f.shadow).map(f => f.ms))), plainFrame: tidy(mid(frames.filter(f => !f.shadow).map(f => f.ms))),
      slow: { shadows: tidy(slow.filter(f => f.shadow).length / slow.length), js: tidy(mid(slow.map(f => f.js))) },
      worst: slow.slice(0, 6).map(f => `${tidy(f.ms)}/${tidy(f.js)}${f.shadow ? 's' : ''}`).join(' '),
      over12: frames.filter(f => f.ms > 12).length,
      over7: +(frames.filter(f => f.ms > (cfg.cap ? 1000 / cfg.cap + .6 : 6.95)).length / frames.length * 100).toFixed(1),
    };
    times.sort((a, b) => a - b);
    gpu.sort((a, b) => a - b);
    const at = (list, q) => +(list[Math.floor(list.length * q)] ?? 0).toFixed(2);
    return { gpuMs: at(gpu, .5), fps: Math.round(times.length * 1000 / (last - start)), p95: at(times, .95), p99: at(times, .99),
      scale: +(scales.reduce((a, b) => a + b, 0) / scales.length).toFixed(2), calls: Math.round(calls / times.length),
      ktris: Math.round(tris / times.length / 1000), ...(cfg.play ? detail : {}) };
  } finally { e.step = step; e._loop = loop; }
}"""

# Puts the player on foot or in a tank, in live play, and keeps them alive.
# Part of the cost can be left out to see what it was worth.
RIDE = """([ride, without]) => {
  const e = window.__TOY_SOLDIER_ENGINE__, p = e.player;
  window.undoRide?.();
  if (!p.alive && e.deployment) { e.deployment.remaining = 0; e.deployPlayer(); }
  const tank = e.vehicles.find(v => v.type === 'tank' && v.team === p.team && (v.alive || v.respawn(e.terrain) || v.alive));
  if (ride === 'foot') { if (p.vehicle) p.vehicle.removeOccupant(p, e); }
  else if (p.vehicle !== tank) {
    for (const crew of [...tank.occupants]) if (crew) tank.removeOccupant(crew, e);
    tank.addOccupant(p, true);
  }
  const isDown = e.input.isDown, isMouseDown = e.input.isMouseDown, step = e.step, puffs = e.effects._puffMesh, hud = document.getElementById('hud');
  e.input.isDown = key => ride.startsWith('drive') && (key === 'KeyW' || (key === 'KeyA' && performance.now() % 3000 < 900));
  e.input.isMouseDown = () => ride.includes('fire');
  if (ride.includes('fire')) e.cameraRig.pitch = -.05;
  e.step = function (...args) {
    p.hp = p.maxHp ?? 100;
    if (p.vehicle) p.vehicle.hp = p.vehicle.maxHp;
    e.cameraRig.isSniperScoped = ride.endsWith('sight');
    return step.apply(this, args);
  };
  puffs.layers.set(without === 'smoke' ? 31 : 0);
  hud.style.display = without === 'hud' ? 'none' : '';
  window.undoRide = () => { e.input.isDown = isDown; e.input.isMouseDown = isMouseDown; e.step = step; };
  return `${p.vehicle?.type ?? 'on foot'}, ${p.alive ? 'alive' : 'dead'}`;
}"""

X4 = {"renderScale": 2}
CONFIGS = [
    ("balanced", {}),
    ("x4 balanced", X4),
    ("x4 volumetrics off", {**X4, "volumetrics": "off"}),
    ("x4 volumetrics high", {**X4, "volumetrics": "high"}),
    ("x4 material detail low", {**X4, "materialDetail": "low"}),
    ("x4 material detail medium", {**X4, "materialDetail": "medium"}),
    ("x4 ambient occlusion off", {**X4, "ambientOcclusion": False}),
    ("x4 no anti-aliasing", {**X4, "antialias": 0}),
    ("x4 fast anti-aliasing", {**X4, "antialias": 1}),
    ("x4 anti-aliasing 4x", {**X4, "antialias": 4}),
    ("x4 shadows off", {**X4, "shadowQuality": "off"}),
    ("x4 foliage off", {**X4, "foliageDensity": "off"}),
    ("x4 balanced again", X4),
]


def busiest(profile, slow_ms=12):
    """Name the functions that fill ordinary frames and the ones behind hitches."""
    nodes = {n["id"]: n for n in profile["nodes"]}
    parent = {c: n["id"] for n in profile["nodes"] for c in n.get("children", [])}
    label = {i: f'{n["callFrame"]["functionName"] or "anon"} {n["callFrame"]["url"].split("/")[-1]}:{n["callFrame"]["lineNumber"] + 1}' for i, n in nodes.items()}
    stacks = {}

    def stack(i):
        if i not in stacks:
            stacks[i] = (stack(parent[i]) if i in parent else []) + [i]
        return stacks[i]

    tasks, task = [], []
    for node, delta in zip(profile["samples"], profile["timeDeltas"][1:] + [0]):
        if nodes[node]["callFrame"]["functionName"] in ("(idle)", "(program)", "(root)"):
            if task:
                tasks.append(task)
            task = []
        else:
            task.append((node, delta / 1000))
    total = sum(ms for t in tasks for _, ms in t) or 1

    def table(chosen, rows):
        own, whole = {}, {}
        for t in chosen:
            for node, ms in t:
                own[label[node]] = own.get(label[node], 0) + ms
                for name in {label[i] for i in stack(node)}:
                    whole[name] = whole.get(name, 0) + ms
        time = sum(own.values()) or 1
        for title, data in (("self", own), ("total", whole)):
            print(f"      {title}: " + " | ".join(f"{k} {v / time * 100:.1f}%" for k, v in sorted(data.items(), key=lambda x: -x[1])[:rows]))

    print("    all frames")
    table(tasks, 45)
    slow = sorted((t for t in tasks if sum(ms for _, ms in t) > slow_ms), key=lambda t: -sum(ms for _, ms in t))
    print(f"    {len(slow)} tasks over {slow_ms} ms, {sum(ms for t in slow for _, ms in t) / total * 100:.0f}% of the work")
    for t in slow[:6]:
        print(f"    {sum(ms for _, ms in t):.0f} ms")
        table([t], 14)


def stalls(trace, slow_ms=12):
    """List what Chrome's own threads were busy with during the longest waits."""
    events = json.loads(trace)["traceEvents"]
    threads = {(e["pid"], e["tid"]): e["args"]["name"] for e in events if e.get("name") == "thread_name"}
    spans = {}
    for e in events:
        if e.get("ph") == "X" and e.get("dur", 0) > slow_ms * 500:
            spans.setdefault((e["pid"], e["tid"]), []).append(e)
    for key, found in spans.items():
        found.sort(key=lambda e: (e["ts"], -e["dur"]))
        roots, end = [], -1
        for e in found:
            if e["ts"] >= end:
                roots.append([])
                end = e["ts"] + e["dur"]
            roots[-1].append(e)
        roots = sorted((r for r in roots if r[0]["dur"] > slow_ms * 1000), key=lambda r: -r[0]["dur"])
        if roots:
            print(f"    {threads.get(key, key)}: {len(roots)} over {slow_ms} ms")
        for r in roots[:6]:
            print(f"      at {r[0]['ts'] // 1000 % 100000} ms: " + " > ".join(f"{e['name']} {e['dur'] / 1000:.0f}" for e in r[:12]))


def watch(browser, page, options):
    """Start the requested tracing. The result stops it and prints what it saw."""
    cdp = None
    if options.stalls:
        browser.start_tracing(page=page, categories=["toplevel", "gpu", "gpu.angle", "v8", "blink_gc", "disabled-by-default-gpu.service"])
    if options.trace:
        cdp = page.context.new_cdp_session(page)
        cdp.send("Profiler.enable")
        cdp.send("Profiler.setSamplingInterval", {"interval": 250})
        cdp.send("Profiler.start")

    def stop():
        if cdp:
            busiest(cdp.send("Profiler.stop")["profile"])
            cdp.detach()
        if options.stalls:
            stalls(browser.stop_tracing())
    return stop


def run():
    args = argparse.ArgumentParser()
    args.add_argument("--maps", default="rolling_hills,petra")
    args.add_argument("--weather", default="clear")
    args.add_argument("--time", default="day")
    args.add_argument("--team", type=int, default=20)
    args.add_argument("--seconds", type=float, default=3)
    args.add_argument("--play", action="store_true", help="Also play live with each preset")
    args.add_argument("--presets", help="Comma separated presets to play; all by default")
    args.add_argument("--repeat", type=int, default=1, help="Play each preset this many times")
    args.add_argument("--trace", action="store_true", help="Name the functions behind busy frames and hitches")
    args.add_argument("--stalls", action="store_true", help="Show what the browser's graphics process did during hitches")
    args.add_argument("--cap", type=int, default=0, help="Hold this frame rate, as players do, instead of running flat out")
    args.add_argument("--rides", nargs="?", const="foot,tank,drive,drive sight,drive fire,drive fire sight", help="Compare walking with using a tank, in live play")
    args.add_argument("--without", default="nothing,smoke,hud", help="What to leave out of each ride in turn")
    args.add_argument("--configs", help="JSON list of [name, settings] to measure instead")
    args.add_argument("--capture", help="Folder for one picture per map")
    args.add_argument("--chrome", default="chrome")
    args.add_argument("--root", default=str(Path(__file__).resolve().parents[1]), help="Another checkout to measure")
    options = args.parse_args()
    configs = json.loads(options.configs) if options.configs else CONFIGS
    handler = functools.partial(Handler, directory=options.root)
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
            if options.rides:
                for ride, without in itertools.product(options.rides.split(","), options.without.split(",")):
                    state = page.evaluate(RIDE, [ride, without])
                    stop = watch(browser, page, options)
                    result = page.evaluate(MEASURE, {"settings": {"targetFps": options.cap, "dynamicResolution": bool(options.cap)}, "seconds": options.seconds, "play": True, "cap": options.cap})
                    print(f"  {ride}, without {without} ({state})".ljust(52), result, flush=True)
                    stop()
            for label, settings in [] if options.rides else configs:
                print(f"  {label:28}", page.evaluate(MEASURE, {"settings": settings, "seconds": options.seconds}), flush=True)
            if options.capture:
                page.evaluate(MEASURE, {"settings": {}, "seconds": .3})
                page.screenshot(path=str(Path(options.capture) / f"{name}.png"))
            if options.play:
                presets = page.evaluate("window.__TOY_SOLDIER_PRESETS__ ?? null") or {"balanced": {}}
                wanted = options.presets.split(",") if options.presets else presets
                for label in [name for name in wanted for _ in range(options.repeat)]:
                    settings = presets[label]
                    settings = {"dynamicResolution": True, **settings, "targetFps": options.cap}
                    stop = watch(browser, page, options)
                    print(f"  play {label:23}", page.evaluate(MEASURE, {"settings": settings, "seconds": 12, "play": True, "cap": options.cap}), flush=True)
                    stop()
            page.close()
        browser.close()
    server.shutdown()


if __name__ == "__main__":
    run()
