"""Two clients connect to a real dedicated server over loopback.

Run with TOY_SOLDIER_SERVER_URL and TOY_SOLDIER_URL pointing at the Node server
and the Python offline launcher. The server password is TOY_SOLDIER_PASSWORD.
"""
import os
from playwright.sync_api import expect, sync_playwright

SERVER = os.environ.get("TOY_SOLDIER_SERVER_URL", "http://127.0.0.1:8080")
OFFLINE = os.environ.get("TOY_SOLDIER_URL", "http://127.0.0.1:8081")
PASSWORD = os.environ.get("TOY_SOLDIER_PASSWORD", "")
E = "window.__TOY_SOLDIER_ENGINE__"


def connect(page, name, direct):
    page.goto(SERVER if direct else OFFLINE)
    page.wait_for_function(f"Boolean({E})")
    # The existing visual smoke suites cover WebGL. Avoid concurrent software
    # rasterization dominating the network/browser test in a CPU-only runner.
    page.evaluate(f"{E}.renderer.render = () => {{}}")
    if not direct:
        page.locator("#btn-open-play").click()
        page.locator("#btn-step-mode-next").click()
        page.locator("#btn-server-connection").click()
        page.locator("#server-address").fill(SERVER)
    else:
        expect(page.locator("#server-address")).to_have_value(SERVER.rstrip("/"))
        expect(page.locator("#server-address")).not_to_be_editable()
    page.locator("#server-username").fill(name)
    page.locator("#server-password").fill(PASSWORD)
    page.locator("#btn-server-join").click()
    page.wait_for_function(f"Boolean({E}?.remote?.lastState)")
    expect(page.locator("#network-menu-controls")).to_be_visible()
    expect(page.locator("#server-connection-overlay")).to_be_hidden()


def main():
    errors = []
    with sync_playwright() as p:
        args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"]
        kw = {"args": args}
        if binary := os.environ.get("TOY_SOLDIER_CHROMIUM"):
            kw["executable_path"] = binary
        browser = p.chromium.launch(**kw)
        # Two isolated contexts. Separate origins exercise the downloaded-client path.
        a = browser.new_page(viewport={"width": 800, "height": 600})
        b = browser.new_page(viewport={"width": 800, "height": 600})
        for page in [a, b]:
            page.set_default_timeout(45_000)
            page.add_init_script("""
              localStorage.setItem('toy_soldier_settings_v2', JSON.stringify({
                targetFps:30,renderScale:0.65,shadowQuality:'off',drawDistance:'short',
                foliageDensity:'low',effectQuality:'reduced',muted:true
              }));
            """)
            page.on("pageerror", lambda err: (errors.append(str(err)), print("PAGE ERROR", err, flush=True)))
            page.on("console", lambda msg: (errors.append(msg.text), print("CONSOLE ERROR", msg.text, flush=True)) if msg.type == "error" else None)
        connect(a, "WebsitePlayer", True)
        print("Direct browser connected", flush=True)
        connect(b, "DownloadedPlayer", False)
        print("Downloaded browser connected", flush=True)
        a.bring_to_front()
        a.wait_for_function(f"{E}.remote.lastState.players.length === 2", polling=100)
        assert a.evaluate(f"{E}.remote.lastState.host === {E}.remote.id")
        assert b.evaluate(f"{E}.remote.lastState.host !== {E}.remote.id")
        aid = a.evaluate(f"{E}.remote.lastState.self.id")
        bid = b.evaluate(f"{E}.remote.lastState.self.id")
        assert aid != bid
        print("PASS same website login and independent offline client direct connection")

        # Actual game input and shared world state.
        a.bring_to_front()
        a.locator("#btn-resume").click()
        a.wait_for_function(f"{E}.input.isPointerLocked")
        before = a.evaluate(f"{E}.player.position.toArray()")
        # Delay outgoing input without delaying server snapshots. A real local
        # movement prediction should get ahead of the server before its ACK.
        a.evaluate(f"""() => {{
          const r = {E}.remote;
          r.testSend = r.send.bind(r);
          r.send = msg => msg.type === 'input'
            ? setTimeout(() => r.testSend(msg), 250) : r.testSend(msg);
        }}""")
        a.keyboard.down("w")
        a.wait_for_function(f"""() => {{
          const e = {E}, r = e.remote;
          const s = r.lastState.world.soldiers.find(p => p.id === r.lastState.self.id);
          return r.pending.length > 0 &&
            Math.hypot(e.player.position.x-s.position[0],e.player.position.z-s.position[2]) > 0.25;
        }}""")
        print("PASS local prediction moves before delayed server input arrives")
        a.wait_for_function(f"""start => {{
          const e = {E}, s = e.remote.lastState.world.soldiers.find(p => p.id === e.remote.lastState.self.id);
          return Math.hypot(s.position[0]-start[0],s.position[2]-start[2]) > 2;
        }}""", arg=before)
        a.keyboard.up("w")
        a.wait_for_timeout(500)
        a.evaluate(f"() => {{ {E}.remote.send = {E}.remote.testSend; }}")
        a.wait_for_function(f"""() => {{
          const e = {E}, r = e.remote;
          if (!r) throw Error(document.getElementById('server-connection-status').textContent);
          const s = r.lastState.world.soldiers.find(p => p.id === r.lastState.self.id);
          return Math.hypot(e.player.position.x-s.position[0],e.player.position.z-s.position[2]) < 0.5;
        }}""")
        print("PASS position reconciled with authoritative snapshot")
        after = a.evaluate(f"{E}.remote.lastState.world.soldiers.find(p=>p.id==={aid}).position")
        b.wait_for_function(f"""([id,pos]) => {{
          const s = {E}.remote.lastState.world.soldiers.find(p=>p.id===id);
          return s && Math.hypot(s.position[0]-pos[0],s.position[2]-pos[2]) < 4;
        }}""", arg=[aid, after], polling=100)
        assert a.evaluate(f"{E}.remote.replica.predictable")
        # Escape from pointer lock via DOM event (native lock loss may be OS dependent).
        a.evaluate(f"{E}.setPaused(true)")
        expect(a.locator("#menu-overlay")).to_be_visible()
        a.locator("#btn-network-pause").click()
        b.wait_for_function(f"{E}.remote.lastState.world.paused", polling=100)
        tick = b.evaluate(f"{E}.remote.lastState.world.tick")
        b.wait_for_timeout(300)
        assert b.evaluate(f"{E}.remote.lastState.world.tick") == tick
        a.locator("#network-transfer").select_option(b.evaluate(f"{E}.remote.id"))
        a.locator("#btn-network-transfer").click()
        b.wait_for_function(f"{E}.remote.lastState.host === {E}.remote.id", polling=100)
        b.bring_to_front()
        b.locator("#btn-network-pause").click()
        a.wait_for_function(f"!{E}.remote.lastState.world.paused", polling=100)
        print("PASS network movement, prediction active, global pause, host transfer and resume")

        # Restart into Conquest and deploy both different player slots.
        b.locator("#btn-open-play").click()
        b.locator("#game-mode-pills button", has_text="Conquest").click()
        b.locator("#btn-play").click()
        a.wait_for_function(f"{E}.remote.lastState.options.modeId === 'conquest' && Boolean({E}.deployment)", polling=100)
        b.wait_for_function(f"{E}.remote.lastState.options.modeId === 'conquest' && Boolean({E}.deployment)")
        b.locator("#btn-resume").click()
        expect(b.locator("#deployment-overlay")).to_be_visible()
        b.locator("#btn-deploy").click()
        b.wait_for_function(f"{E}.player.alive && !{E}.deployment")
        # The hosted connection can leave and the client continues independently.
        b.evaluate(f"{E}.setPaused(true)")
        b.locator("#btn-network-disconnect").click()
        a.wait_for_function(f"{E}.remote.lastState.players.length === 1 && {E}.remote.lastState.host === {E}.remote.id", polling=100)
        expect(b.locator("#server-connection-overlay")).to_be_visible()
        b.locator("#btn-server-back").click()
        b.locator("#btn-open-play").click()
        b.locator("#btn-step-mode-next").click()
        b.locator("#btn-play-solo").click()
        b.locator("#btn-play").click()
        b.wait_for_function(f"{E}.running && !{E}.remote")
        assert b.evaluate(f"{E}.soldiers.length") >= 2
        assert not errors, "\n".join(errors)
        print("PASS authoritative restart, Conquest deployment, disconnect, host succession and offline play")
        browser.close()


if __name__ == "__main__":
    from quick_host_browser import main as quick_host
    main()
    quick_host()
    # The standalone ZIP has no HTTP server. Exercise file:// in both clients too.
    import subprocess
    from pathlib import Path
    subprocess.run(["npm", "run", "build"], check=True)
    standalone = Path("dist/Toy-Soldier-CTF.html").resolve().as_uri()
    subprocess.run([os.sys.executable, "tests/quick_host_browser.py"], check=True,
                   env={**os.environ, "TOY_SOLDIER_URL": standalone, "TOY_SOLDIER_GUEST_URL": standalone})
