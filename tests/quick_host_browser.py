"""Run two real WebRTC clients with only the external signaling service stubbed."""
import re
import subprocess
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

URL = os.environ.get("TOY_SOLDIER_URL", "http://127.0.0.1:8080/")
E = "window.__TOY_SOLDIER_ENGINE__"


def main():
    if os.getenv("TOY_SOLDIER_LIVE_SIGNAL"):
        run_clients(None)
        return
    with subprocess.Popen(["node", Path(__file__).with_name("quick_signaling.js")],
                          stdout=subprocess.PIPE, text=True) as service:
        try:
            run_clients(int(service.stdout.readline()))
        finally:
            service.terminate()


def run_clients(port):
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("TOY_SOLDIER_CHROMIUM"), args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--allow-loopback-in-peer-connection",
            "--disable-features=WebRtcHideLocalIpsWithMdns", "--disable-background-timer-throttling",
            "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"])
        a, b = [browser.new_page(viewport={"width": 1024, "height": 720}) for _ in range(2)]
        for page in (a, b):
            page.set_default_timeout(45_000)
            if port:
                page.add_init_script(r"""
                  window.WebSocket = class extends WebSocket {
                    constructor(url, ...args) {
                      super(String(url).replace(/^wss:\/\/0\.peerjs\.com(:443)?\//,
                        'ws://127.0.0.1:%d/'), ...args);
                    }
                  };
                """ % port)
            # Chromium occasionally reports one channel opening twice. Make it happen every time.
            page.add_init_script("""
                const onopen = Object.getOwnPropertyDescriptor(RTCDataChannel.prototype, 'onopen');
                Object.defineProperty(RTCDataChannel.prototype, 'onopen', { ...onopen, set(fn) {
                    onopen.set.call(this, fn && (event => { fn(event); fn(event); }));
                } });
            """)
            page.on("pageerror", lambda e: (errors.append(str(e)), print("ERROR", e)))
            page.on("console", lambda m: print(m.text[:300]) if m.type == "error" else None)
            page.add_init_script("""
                Object.defineProperty(window, '__TOY_SOLDIER_ENGINE__', {
                    set(e){ this.e=e; e.renderer.render=()=>{} }, get(){return this.e}
                });
                localStorage.setItem('toy_soldier_settings_v2', JSON.stringify({
                  targetFps:30,renderScale:0.65,shadowQuality:'off',drawDistance:'short',
                  foliageDensity:'low',effectQuality:'reduced',muted:true
                }));
            """)
        a.goto(URL)
        print("Loaded menu")
        a.wait_for_function(f"!!{E}")
        a.fill("#player-name", "Oak")
        a.locator("#player-name").blur()
        a.wait_for_function("localStorage.getItem('toy_soldier_username') === 'Oak'")
        a.wait_for_timeout(200)
        a.reload()
        expect(a.locator("#player-name")).to_have_value("Oak")
        a.click("#btn-open-play")
        a.click("#btn-step-mode-next")
        a.click("#quick-host")
        a.click("#btn-play")
        expect(a.locator("#server-username")).to_have_value("Oak")
        a.fill("#server-password", "abc123")
        a.click("#btn-server-join")

        def connected(page):
            page.wait_for_function(f"""() => {{
              if ({E}?.remote?.lastState) return true;
              if (!document.querySelector('#btn-server-join').disabled)
                throw Error(document.querySelector('#server-connection-status').textContent);
            }}""", timeout=32000)

        connected(a)
        invite = a.input_value("#room-code")
        assert re.fullmatch(r"[A-Z1-9]{4}(-[A-Z1-9]{4}){2}", invite)
        print("PASS remembered username, created room", flush=True)
        b.goto(os.getenv("TOY_SOLDIER_GUEST_URL", URL))
        b.click("#btn-open-play")
        b.click("#btn-step-mode-next")
        b.click("#quick-join")
        expect(b.locator("#server-address")).to_be_hidden()
        b.fill("#join-code", "wrong")
        b.click("#btn-server-join")
        assert b.locator("#join-code").evaluate("(el) => !el.validity.valid")
        b.fill("#join-code", invite.lower())
        b.fill("#server-username", "Fir")
        b.click("#btn-server-join")
        expect(b.locator("#server-connection-status")).to_contain_text("Incorrect", timeout=26000)
        expect(b.locator("#btn-server-join")).to_be_enabled()
        b.fill("#server-password", "abc123")
        b.click("#btn-server-join")
        connected(b)
        assert b.evaluate(f"{E}.remote.socket.connection.peerConnection.connectionState") == "connected"
        a.wait_for_function(f"{E}.remote.lastState.players.length===2", polling=100)
        assert b.evaluate(f"{E}.remote.lastState.players.map(p=>p.name)") == ["Oak", "Fir"]
        assert b.evaluate(f"{E}.remote.lastState.world.paused")
        print("PASS password, join via WebRTC and paused lobby")
        a.bring_to_front()
        a.click("#btn-resume")
        # Hardcore is the default mode (spawns directly on resume); click Deploy if a deployment mode is active.
        if a.locator("#btn-deploy").is_visible():
            a.click("#btn-deploy")
        a.wait_for_function(f"{E}.player.alive && !{E}.deployment")
        a.wait_for_function(f"{E}.input.isPointerLocked")
        aid = a.evaluate(f"{E}.remote.lastState.self.id")
        before = a.evaluate(f"{E}.player.position.toArray()")
        a.keyboard.down("w")
        b.wait_for_function(f"""([id,pos]) => {{
            const s = {E}.remote.lastState.world.soldiers.find(p=>p.id===id);
            return s && Math.hypot(s.position[0]-pos[0],s.position[2]-pos[2]) > 2;
        }}""", arg=[aid, before], polling=100)
        a.keyboard.up("w")
        a.evaluate(f"{E}.setPaused(true)")
        a.click("#btn-network-transfer")
        b.wait_for_function(f"{E}.remote.lastState.host === {E}.remote.id", polling=100)
        b.bring_to_front()
        b.click("#btn-network-pause")
        a.wait_for_function(f"{E}.remote.lastState.world.paused", polling=100)
        print("PASS synchronized movement, transfer and pause")
        a.close()
        expect(b.locator("#quick-notice")).to_be_visible(timeout=26000)
        expect(b.locator("#player-name")).to_have_value("Fir")
        assert not errors, errors
        print("PASS creator tab close returns guest to menu")
        browser.close()


if __name__ == "__main__":
    main()
