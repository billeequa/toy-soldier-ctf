"""Run a native 1440p, uncapped local match in hardware-accelerated Chrome."""
import argparse
import functools
import http.server
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def run():
    args = argparse.ArgumentParser()
    args.add_argument("--seconds", type=float, default=6)
    args.add_argument("--team", type=int, default=5)
    args.add_argument("--map", default="rolling_hills")
    args.add_argument("--shadow", default="medium")
    args.add_argument("--scale", type=float, default=1)
    args.add_argument("--capture")
    args.add_argument("--move", action="store_true", help="Sprint and turn through the battlefield")
    args.add_argument("--battle", action="store_true", help="Run 20v20 TDM until victory or the 10-minute timeout")
    args.add_argument("--performance", action="store_true", help="Use the in-game Performance preset, uncapped")
    options = vars(args.parse_args())
    if options["battle"]:
        options.update(team=20, move=True, seconds=600)
    handler = functools.partial(Handler, directory=Path(__file__).resolve().parents[1])
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", args=[
            "--enable-gpu", "--disable-frame-rate-limit", "--disable-gpu-vsync",
        ])
        page = browser.new_page(viewport={"width": 2560, "height": 1440})
        page.on("pageerror", lambda e: print("ERROR", e))
        page.goto(f"http://127.0.0.1:{server.server_port}/")
        if options["performance"]:
            page.locator('[data-preset="performance"]').evaluate("button => button.click()")
        print(page.evaluate("""async cfg => {
            const e = window.__TOY_SOLDIER_ENGINE__, r = e.renderer, gl = r.getContext();
            const gpu = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
            e.input.requestPointerLock = () => {};
            document.getElementById('menu-overlay').classList.add('hidden');
            e.applySettings(cfg.performance ? {targetFps:0} :
                { targetFps:0, shadowQuality:cfg.shadow, renderScale:cfg.scale });
            if (cfg.battle && !cfg.performance) {
                e.applySettings({drawDistance:'far', foliageDensity:'high', effectQuality:'full'});
            }
            e.startMatch({modeId:cfg.battle ? 'tdm' : 'ctf', teamSize:cfg.team, mapId:cfg.map, weather:'clear', timeOfDay:'day'});
            const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
            await sleep(cfg.battle ? 3000 : 2500);
            const origin = e.player.position.clone();
            if (cfg.move) {
                e.input.keys.add('KeyW');
                e.input.justPressed.add('ShiftLeft');
            }
            const stats = {step:0, hud:0, render:0, effects:0, calls:0, triangles:0};
            for (const [obj, key, field] of [[e,'step','step'], [e,'_presentEffects','effects'], [e.hud,'update','hud'], [r,'render','render']]) {
                const fn = obj[key];
                obj[key] = function(...args) {
                    const t = performance.now();
                    const out = fn.apply(this,args);
                    stats[field] += performance.now()-t;
                    return out;
                };
            }
            const frame = () => new Promise(done => requestAnimationFrame(() => done(performance.now())));
            const times = []; let maxCalls = 0;
            let start = await frame(), prev = start;
            while (!e.matchEnded && prev-start < cfg.seconds*1000) {
                if (cfg.battle && prev-start > 10000) {
                    e.input.keys.delete('KeyW');
                    if (e.player.sprintToggled) e.input.justPressed.add('ShiftLeft');
                }
                if (e.deployment?.remaining <= 0) e.deployPlayer();
                if (cfg.move) e.cameraRig.yaw = -0.15 + 0.38 * Math.sin(((prev-start) % (cfg.battle ? 10000 : Infinity))/1350);
                const now = await frame();
                times.push(now-prev);
                prev=now;
                stats.calls+=r.info.render.calls;
                maxCalls=Math.max(maxCalls,r.info.render.calls);
                stats.triangles+=r.info.render.triangles;
            }
            if (!times.length) throw Error('No frames recorded');
            times.sort((a,b)=>a-b);
            for(const k in stats) stats[k]=+(stats[k]/times.length).toFixed(2);
            return {gpu, size:[gl.drawingBufferWidth,gl.drawingBufferHeight], ticks:e.tick, shadow:e.settings.shadowQuality,
                actors:e.soldiers.length, bots:e.bots.length, ended:e.matchEnded, score:e.mode.scores,
                seconds:+((prev-start)/1000).toFixed(2), frames:times.length,
                bodies:e.effects.bodies.order.length, scars:e.effects.scars.count, craters:e.terrain.craters.revision,
                overBudgetPct:+(100*times.filter(t=>t>1000/144).length/times.length).toFixed(2),
                p99ms:+times[Math.floor(times.length*.99)].toFixed(2),
                gpuMs:+e.governor.gpuMs.toFixed(2), gpuScale:+e.governor.scale.toFixed(2), post:e.settings.postProcessing,
                maxCalls, p50ms:+times[Math.floor(times.length*.5)].toFixed(2),
                displacement:Math.round(e.player.position.distanceTo(origin)),
                fps:Math.round(times.length*1000/(prev-start)), p95ms:+times[Math.floor(times.length*.95)].toFixed(2), ...stats};
        }""", options))
        if options["capture"]:
            page.screenshot(path=options["capture"])
        browser.close()
    server.shutdown()


if __name__ == "__main__":
    run()
