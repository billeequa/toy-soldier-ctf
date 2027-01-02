"""Run against the offline game served by python play.py --no-browser.

Requires Python Playwright and Chromium (TOY_SOLDIER_CHROMIUM can select a binary).
TOY_SOLDIER_URL defaults to http://127.0.0.1:8080/.
"""

import os
import re
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


URL = os.environ.get("TOY_SOLDIER_URL", "http://127.0.0.1:8080/")
MAPS = ("rolling_hills", "alpine_peaks", "desert_dunes", "lagoon_islands")
ENGINE = "window.__TOY_SOLDIER_ENGINE__"


def use_light_graphics(page):
    # Software rendering draws about one default-quality frame a second. Set this
    # before the match starts, or its first frames block the page past the timeout.
    page.evaluate(f"""() => {ENGINE}.applySettings({{ renderScale: 0.55, shadowQuality: 'off',
      foliageDensity: 'off', drawDistance: 'short', effectQuality: 'reduced',
      materialDetail: 'low', volumetrics: 'off', ambientOcclusion: false, antialias: 0 }})""")


def start_from_menu(page, mode=None, team_size=None):
    page.locator("#btn-open-play").click()
    if mode:
        page.locator("#game-mode-pills button", has_text=mode).click()
    else:
        page.locator("#btn-step-mode-next").click()
    if team_size is not None:
        page.get_by_label("Players per team").fill(str(team_size))
    page.locator("#btn-play-solo").click()
    page.locator("#btn-play").click()


def map_and_display_controls(page):
    menu = page.locator("#menu-overlay")
    settings = page.locator("#settings-overlay")
    large_map = page.locator("#battlefield-map-overlay")
    scoreboard = page.locator("#scoreboard-overlay")

    assert page.evaluate(f"{ENGINE}.settings.targetFps") == 144
    menu.get_by_role("button", name="Fullscreen", exact=True).click()
    page.wait_for_function("() => document.fullscreenElement?.id === 'game-root'")
    menu.get_by_role("button", name="Exit fullscreen", exact=True).click()
    page.wait_for_function("() => !document.fullscreenElement")

    menu.get_by_role("button", name="SETTINGS").click()
    expect(settings.locator("[data-fps='144']")).to_have_class("pill active")
    settings.get_by_role("button", name="60 FPS", exact=True).click()
    settings.get_by_role("button", name="Performance (144 FPS)", exact=True).click()
    assert page.evaluate(f"{ENGINE}.settings.targetFps === 144 && {ENGINE}.settings.shadowQuality === 'off'")
    settings.get_by_role("button", name="CONTROLS & HUD", exact=True).click()
    settings.get_by_role("button", name="MINIMAP: ON", exact=True).click()
    settings.get_by_role("button", name="DONE", exact=True).click()
    start_from_menu(page, "Capture the Flag", team_size=5)
    page.wait_for_function("() => document.fullscreenElement?.id === 'game-root'")
    page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")
    expect(page.locator("#minimap-wrap")).to_be_hidden()

    page.keyboard.press("Tab")
    expect(large_map).to_be_visible()
    expect(large_map.locator("#battlefield-map-title")).to_have_text("Mekong Valley")
    expect(scoreboard).to_be_hidden()
    assert page.evaluate("""() => {
      const e = window.__TOY_SOLDIER_ENGINE__;
      const pixel = e.battlefieldMap.canvas.getContext('2d').getImageData(145, 145, 1, 1).data;
      return pixel[3] === 255 && !e.paused;
    }""")
    page.wait_for_function("() => !document.pointerLockElement")
    terrain_view = large_map.locator("canvas").evaluate("(canvas) => canvas.toDataURL()")
    page.evaluate("""() => {
      const e = window.__TOY_SOLDIER_ENGINE__;
      const place = (unit, x, z) => unit.position.set(x, e.terrain.getHeight(x, z), z);
      const opponent = e.soldiers.find((unit) => unit.team === 'red');
      place(opponent, 47, -17);
      place(e.player, -84, -100);
      e.mode.flags.red.position.set(33, 10, 31);
    }""")
    expect(large_map).to_be_visible()
    large_map.get_by_role("button", name="Exit fullscreen", exact=True).click()
    page.wait_for_function("() => !document.fullscreenElement")

    page.keyboard.press("Tab")
    expect(large_map).to_be_hidden()
    page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")
    page.keyboard.down("k")
    expect(scoreboard).to_be_visible()
    page.keyboard.up("k")
    expect(scoreboard).to_be_hidden()

    page.keyboard.press("Tab")
    expect(large_map).to_be_visible()
    assert large_map.locator("canvas").evaluate("(canvas) => canvas.toDataURL()") == terrain_view
    large_map.get_by_role("button", name="Close map", exact=False).click()
    expect(large_map).to_be_hidden()
    page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")
    assert page.evaluate("""() => {
      const canRender = window.__TOY_SOLDIER_ENGINE__._shouldRender;
      const frames = (displayHz, target) => {
        const clock = { _nextRenderTime: null };
        return Array.from({ length: displayHz * 4 }, (_, i) => i * 1000 / displayHz)
          .filter((now) => canRender.call(clock, now, target)).length;
      };
      return [144, 165, 240].every((hz) => Math.abs(frames(hz, 144) - 4 * 144) <= 1) &&
        frames(60, 144) === 240 && frames(240, 0) === 960;
    }""")

    page.evaluate("localStorage.removeItem('toy_soldier_settings_v2')")
    page.reload()
    print("PASS terrain-only Tab map, pointer-lock return, K scoreboard, native fullscreen, and paced 144 FPS settings")


def interactive_tank(page):
    use_light_graphics(page)
    start_from_menu(page, "Capture the Flag", team_size=5)
    page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")
    page.evaluate("""() => {
      const e = window.__TOY_SOLDIER_ENGINE__;
      e.bots = [];
      const tank = e.vehicles.find((v) => v.id === 'blue_tank');
      const position = tank.position.clone();
      position.x += 3.8;
      position.y = e.terrain.getHeight(position.x, position.z);
      e.player.spawnAt(position);
    }""")
    expect(page.locator("#interact-prompt")).to_contain_text("M60 Patton")
    page.keyboard.press("e")
    page.wait_for_function(f"() => {ENGINE}.player.vehicle?.id === 'blue_tank'")
    expect(page.locator("#heli-hud")).to_contain_text("READY")
    assert page.evaluate(f"{ENGINE}.camera.position.distanceTo({ENGINE}.player.vehicle.getCenter()) > 3")

    page.keyboard.down("w")
    try:
        page.wait_for_function(f"() => {ENGINE}.player.vehicle.speed > 5")
    finally:
        page.keyboard.up("w")
    page.mouse.down(button="left")
    try:
        page.wait_for_function(f"() => {ENGINE}.player.vehicle.cannonCooldown > 0")
    finally:
        page.mouse.up(button="left")
    page.mouse.down(button="right")
    try:
        page.wait_for_function(f"() => {ENGINE}.player.vehicle.machineGunCooldown > 0")
    finally:
        page.mouse.up(button="right")

    page.keyboard.press("e")
    page.wait_for_function(f"() => {ENGINE}.player.vehicle === null")
    page.evaluate(f"{ENGINE}.player.points = 2000")
    shop = page.locator("#shop-overlay")
    # Outside the armory store while alive, pressing B must be blocked
    page.keyboard.press("b")
    expect(shop).to_be_hidden()
    # Move inside the team's Armory store bunker to purchase gear
    page.evaluate("""() => {
      const e = window.__TOY_SOLDIER_ENGINE__;
      const armory = e.terrain.getArmoryRoom('blue');
      e.player.spawnAt(e.player.position.clone().set(armory.x, armory.y + 0.12, armory.z));
    }""")
    page.keyboard.press("b")
    expect(shop).to_be_visible()
    # Tabs slide in from the side, which must not flash a horizontal scrollbar.
    assert page.evaluate("getComputedStyle(document.querySelector('#shop-items')).overflowX") == "hidden"
    for name in ("Anti-Tank Rifle", "Bazooka", "Anti-Tank Sticky Grenades"):
        shop.get_by_role("tab", name="Ordnance" if "Sticky" in name else "Heavy").click()
        shop.locator(".shop-item").filter(has_text=name).get_by_role("button", name="BUY", exact=False).click()
    expect(page.locator("#sticky-grenade-count")).to_have_text("3")
    shop.get_by_role("button", name="CLOSE [B]", exact=True).click()
    page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")
    page.keyboard.press("6")
    expect(page.locator("#weapon-name")).to_contain_text("ANTI-TANK RIFLE")
    page.keyboard.press("7")
    expect(page.locator("#weapon-name")).to_contain_text("BAZOOKA")
    page.keyboard.press("x")
    expect(page.locator("#sticky-grenade-count")).to_have_text("2")
    page.reload()
    print("PASS M60 Patton third-person driving, cannon and machine gun, and shop controls for all three counters")


def tank_combat_scenarios(page):
    result = page.evaluate("""(maps) => {
      const e = window.__TOY_SOLDIER_ENGINE__;
      const check = (value, label) => { if (!value) throw new Error(label); };
      const still = { x: 0, z: 0, jump: false, crouch: false, sprint: false };
      e.input.requestPointerLock = () => {};
      for (const mapId of maps) {
        e.startMatch({ mapId, modeId: 'conquest', teamSize: 3 });
        const tanks = e.vehicles.filter((vehicle) => vehicle.type === 'tank');
        check(tanks.length === 2, mapId + ': two team tanks');
        for (const tank of tanks) {
          check(tank.spawnPos.y - 0.09 > e.terrain.getWaterLevel() &&
            !e.terrain.findHitObstacle(tank.getCenter(), 2), mapId + ': unobstructed dry tank pad');
          check(tank.treads.count === 54 && tank.turret.children.length >= 5, mapId + ': renderer has tracks and turret');
        }
        const pilot = e.bots.find((bot) => bot.soldier.id === e.teamSize + 2);
        const redTank = tanks[1];
        pilot.soldier.position.copy(redTank.position).x += 4;
        pilot.update(0.03, e);
        check(redTank.occupants[0] === pilot.soldier, mapId + ': enemy bot boards its tank');
        const yawBefore = redTank.yaw;
        redTank.setDriveInput(0, 1);
        redTank.update(0.20, e.terrain, e);
        check(Math.abs(redTank.yaw - yawBefore) > 0.25, mapId + ': tank pivots at a standstill');
      }

      e.startMatch({ mapId: 'rolling_hills', modeId: 'tdm', teamSize: 3 });
      const redTank = e.vehicles.find((v) => v.id === 'red_tank');
      const player = e.player;
      const pilot = e.bots.find((bot) => bot.soldier.team === 'red').soldier;
      const place = (object, x, z) => {
        object.position.set(x, e.terrain.getHeight(x, z) + 0.05, z);
        if (object.mesh) object.mesh.position.copy(object.position);
        object.mesh?.updateMatrixWorld(true);
      };
      const { x, z } = e.terrain.airfields.blue;
      place(redTank, x, z + 16);
      // Present flank armor so AT rifle and Bazooka tests are not halved by sloped frontal glacis armor.
      redTank.yaw = Math.PI / 2;
      redTank.mesh.rotation.y = redTank.yaw;
      redTank.mesh.updateMatrixWorld(true);
      place(player, x, z + 4);
      player.spawnAt(player.position.clone(), 0);
      check(redTank.addOccupant(pilot), 'crew boards target tank');
      redTank.positionSeatOccupant(pilot);
      const pilotHealth = pilot.hp + pilot.shield;
      const initialArmor = redTank.armor;
      const origin = player.getEyeWorldPosition();
      const bullet = redTank.getCenter().sub(origin).normalize();
      e.projectiles.fireHitscan({ origin, direction: bullet, damage: 25, owner: player,
        weaponName: 'Test rifle', infantryShot: true, engine: e });
      check(redTank.armor < initialArmor && redTank.armor > initialArmor - 6, 'ordinary bullets are weak against tank armor');
      check(pilot.hp + pilot.shield === pilotHealth, 'closed hull protects the crew from rifle fire');
      player.points = 1300;
      check(player.buyWeapon('anti_tank_rifle'), 'buy anti-tank rifle');
      check(player.fireAt(redTank.getCenter(), e, true), 'anti-tank rifle fires from infantry controls');
      check(redTank.armor < initialArmor - 100, 'anti-tank rifle damages armor');
      check(player.ammo.anti_tank_rifle === 3 && player.reserveAmmo.anti_tank === 8, 'AT rifle uses a finite magazine');
      check(player.buyWeapon('bazooka'), 'buy Bazooka');
      player.fireCooldown = 0;
      const hull = redTank.hp;
      check(player.fireAt(redTank.getCenter(), e, true), 'Bazooka launches a rocket');
      check(e.projectiles.explosives.some((projectile) => projectile.weaponName === 'Bazooka'), 'rocket exists as an arcade projectile');
      for (let i = 0; i < 70 && e.projectiles.explosives.length; i++) e.projectiles.update(0.025, e);
      check(redTank.hp < hull && pilot.hp + pilot.shield === pilotHealth, 'Bazooka hits the hull and crew remains protected');
      for (let i = 0; i < 64; i++) player.update(0.05, still, e.terrain, e);
      check(player.ammo.bazooka === 1 && player.reserveAmmo.rocket === 1, 'Bazooka reload consumes one spare rocket');

      player.spawnAt(player.position.clone().set(x, e.terrain.getHeight(x, z + 7), z + 7), 0);
      const direction = redTank.getCenter().sub(player.getEyeWorldPosition()).normalize();
      check(player.throwStickyGrenade(direction, e), 'sticky grenade throws from infantry controls');
      const sticky = e.projectiles.explosives.find((projectile) => projectile.sticky);
      for (let i = 0; i < 50 && !sticky.attachment; i++) e.projectiles.update(0.025, e);
      check(sticky.attachment?.vehicle === redTank, 'sticky grenade attaches to the tank');
      const oldX = sticky.pos.x;
      place(redTank, x + 3, z + 16);
      e.projectiles.update(0.016, e);
      check(sticky.pos.x > oldX + 2.5, 'attached grenade moves with the hull');
      const beforeSticky = redTank.hp;
      for (let i = 0; i < 75 && e.projectiles.explosives.length; i++) e.projectiles.update(0.025, e);
      check(redTank.hp < beforeSticky, 'sticky grenade detonates against its attached hull');

      if (redTank.alive) redTank.takeDamage(1000, player, 'Test shell', e, true, true);
      check(!redTank.alive && !pilot.vehicle, 'destroying tank ejects its crew');
      for (const soldier of e.soldiers) place(soldier, x, z + 7);
      place(player, redTank.spawnPos.x, redTank.spawnPos.z);
      e.fleet.update(29.9);
      check(!redTank.alive, 'tank does not respawn before its 30-second wave');
      e.fleet.update(0.2);
      check(!redTank.alive, 'tank waits if infantry blocks the pad');
      place(player, x, z + 7);
      e.fleet.update(0.02);
      check(redTank.alive && redTank.armor === redTank.maxArmor, 'clear tank pad respawns a repaired tank');
      return maps.join(', ');
    }""", MAPS)
    print("PASS dry pads, NPC drivers, and tank pivot steering on", result)
    print("PASS rifle, Bazooka, sticky impact, moving attachment, crew protection, finite rockets, and safe respawn")


def interactive_controls(page):
    use_light_graphics(page)
    start_from_menu(page, "Conquest", team_size=10)
    deployment = page.locator("#deployment-overlay")
    expect(deployment).to_be_visible()
    page.evaluate("""() => {
      const engine = window.__TOY_SOLDIER_ENGINE__;
      engine.bots = []; // Keep real input checks isolated from combat.
    }""")
    expect(deployment.locator("[data-site='A']")).to_be_disabled()
    expect(deployment.locator("[data-site='red-base']")).to_be_disabled()
    expect(page.locator("#deployment-tickets")).to_have_text("BLUE 100 · RED 100")
    page.get_by_role("button", name="Deploy", exact=True).click()
    expect(deployment).to_be_hidden()
    page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")
    page.keyboard.press("Tab")
    expect(page.locator("#battlefield-map-overlay")).to_be_visible()
    expect(page.locator("#battlefield-map-title")).to_have_text("Mekong Valley")
    page.keyboard.press("Tab")
    expect(page.locator("#battlefield-map-overlay")).to_be_hidden()

    page.evaluate("""() => {
      const engine = window.__TOY_SOLDIER_ENGINE__;
      const heli = engine.vehicles.find((v) => v.id === 'blue_heli');
      const player = engine.player;
      player.position.copy(heli.position);
      player.position.x += 4;
      player.position.y = engine.terrain.getHeight(player.position.x, player.position.z);
      player.velocity.set(0, 0, 0);
    }""")
    expect(page.locator("#interact-prompt")).to_contain_text("HANGAR LOADOUT")
    page.keyboard.press("f")
    hangar = page.locator("#hangar-overlay")
    expect(hangar).to_be_visible()
    assert page.evaluate(f"{ENGINE}.player.vehicle === null")
    hangar.get_by_label(re.compile(r"^Rockets\b")).uncheck()
    hangar.get_by_label("Strafing rockets", exact=False).uncheck()
    hangar.get_by_label("Bombs", exact=False).check()
    hangar.get_by_label("Air-to-surface missiles", exact=False).check()
    expect(hangar.get_by_label("Napalm", exact=False)).to_be_disabled()
    hangar.get_by_role("button", name="Apply and rearm").click()
    expect(hangar).to_be_hidden()
    page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")
    assert page.evaluate("""() => {
      const heli = window.__TOY_SOLDIER_ENGINE__.vehicles.find((v) => v.id === 'blue_heli');
      return heli.stores.mounts.length === 2 &&
        heli.stores.mounts.every((mount) => mount.visible && mount.parent === heli.mesh &&
          // Rack and weapons are baked into one mesh. A bare rack has far fewer corners.
          mount.children.reduce((sum, part) => sum + part.geometry.attributes.position.count, 0) > 200);
    }""")

    page.keyboard.press("e")
    page.wait_for_function(f"() => {ENGINE}.player.vehicle?.id === 'blue_heli'")
    page.keyboard.down("Space")
    try:
        page.wait_for_function(f"() => {ENGINE}.player.vehicle.altitudeAGL > 10", timeout=30_000)
    finally:
        page.keyboard.up("Space")
    page.keyboard.press("2")
    page.keyboard.press("v")
    expect(page.locator("#heli-scope")).to_be_visible()
    page.evaluate(f"{ENGINE}.player.vehicle.turretPitch = -0.72")
    expect(page.locator("#heli-marker-status")).to_have_text("AIM AT THE GROUND · [T] MARK TARGET")
    page.keyboard.press("t")
    expect(page.locator("#heli-marker-status")).to_contain_text("TARGET MARKED")
    assert page.evaluate(f"{ENGINE}.player.vehicle.stores.marker.visible")
    page.mouse.click(430, 345, button="right")
    page.wait_for_function(f"() => {ENGINE}.player.vehicle.stores.ammo.missiles === 1")
    assert page.evaluate(f"!{ENGINE}.player.vehicle.stores.marker.visible")
    page.mouse.down()
    try:
        page.wait_for_function(f"() => {ENGINE}.player.vehicle.minigunAmmo < 1000")
    finally:
        page.mouse.up()
    page.wait_for_function(f"() => {ENGINE}.player.vehicle.stores.cooldown === 0", timeout=35_000)
    page.keyboard.press("1")
    page.mouse.click(430, 345, button="right")
    page.wait_for_function(f"() => {ENGINE}.player.vehicle.stores.ammo.bombs === 2")
    page.keyboard.press("e")
    page.wait_for_function(f"() => {ENGINE}.player.canOpenChute")
    page.keyboard.press("Space")
    page.wait_for_function(f"() => {ENGINE}.player.parachuting")
    page.evaluate("""() => {
      const engine = window.__TOY_SOLDIER_ENGINE__;
      engine.mode.points[0].owner = 'blue';
      engine.player.die(engine.soldiers.find((s) => s.team === 'red'), 'Test elimination', engine);
    }""")
    expect(deployment).to_be_visible()
    deployment.locator("[data-site='A']").click()
    expect(deployment.locator("[data-site='A']")).to_have_attribute("aria-pressed", "true")
    # The countdown runs on game time, which falls behind on a slow software renderer.
    expect(page.locator("#btn-deploy")).to_be_enabled(timeout=120_000)
    page.locator("#btn-deploy").click()
    expect(deployment).to_be_hidden()
    assert page.evaluate(f"{ENGINE}.player.position.distanceTo({ENGINE}.mode.points[0].position) < 10")
    print("PASS menu, base deployment, outside hangar, mount rendering, flight, FLIR lock, stores, minigun, and bailout")


def interactive_original_modes(page):
    for mode, hud_name in (("Capture the Flag", "CAPTURE THE FLAG"), ("Team Deathmatch", "TEAM DEATHMATCH")):
        page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")
        page.evaluate("document.exitPointerLock()")
        expect(page.locator("#menu-overlay")).to_be_visible()
        # Chromium enforces a ~1.25s cooldown after exitPointerLock before a new lock succeeds;
        # cached map switching is now fast enough to hit it unless we pause briefly.
        page.wait_for_timeout(1350)
        start_from_menu(page, mode)
        expect(page.locator("#mode-name")).to_contain_text(hud_name)
        expect(page.locator("#deployment-overlay")).to_be_hidden()
        assert page.evaluate(f"{ENGINE}.player.alive")
        page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")
        page.keyboard.press("Tab")
        expect(page.locator("#battlefield-map-overlay")).to_be_visible()
        expect(page.locator("#battlefield-map-title")).to_have_text("Mekong Valley")
        page.keyboard.press("Tab")
        expect(page.locator("#battlefield-map-overlay")).to_be_hidden()
    print("PASS menu-driven CTF and Team Deathmatch starts and terrain maps")


def regression_scenarios(page):
    report = page.evaluate("""(maps) => {
      const e = window.__TOY_SOLDIER_ENGINE__;
      const check = (value, description) => { if (!value) throw new Error(description); };
      const start = (mapId, modeId, teamSize = 10) => e.startMatch({ mapId, modeId, teamSize });
      const atPoint = (soldier, point) => {
        soldier.position.copy(point.position);
        soldier.velocity.set(0, 0, 0);
      };
      const report = [];
      // Programmatic match starts in this batch do not originate in a browser gesture.
      e.input.requestPointerLock = () => {};
      for (const map of maps) {
        for (const modeId of ['ctf', 'tdm', 'conquest']) {
          start(map, modeId);
          const helis = e.vehicles.filter((v) => v.type === 'helicopter');
          check(helis.length === 2 && helis[0].team !== helis[1].team, map + ': one helicopter per team at 10v10');
          check(e.vehicles.length === 12, map + ': full 10v10 motor pool including 2 tanks per team');
          for (let z = -e.terrain.mapDef.baseZ; z <= e.terrain.mapDef.baseZ; z += 18) {
            const lane = e.terrain.groundLaneX(z);
            check(e.terrain.getHeight(lane - 2.35, z) > e.terrain.getWaterLevel() &&
              e.terrain.getHeight(lane + 2.35, z) > e.terrain.getWaterLevel(), map + ': dry route wide enough for tanks');
          }
          for (const heli of helis) {
            const field = e.terrain.airfields[heli.team];
            check(heli.position.equals(field.spawn), map + ': matching assigned pad');
            check(e.terrain.group.getObjectByName(heli.team + ' airbase').children.length >= 12, map + ': airbase meshes');
            check(field.y > e.terrain.getWaterLevel(), map + ': dry helipad');
            check(!e.terrain.hitsObstacle({ x: field.x, y: field.y + 1, z: field.z - field.facing * 19 }),
              map + ': open, walkable hangar');
            check(e.terrain.hitsObstacle({ x: field.x, y: field.y + 1, z: field.z - field.facing * 27 }),
              map + ': solid rear hangar wall');
          }
          // The third soldier goes on foot; most others start by taking a tank or flying a patrol drone.
          const bot = e.bots.find((b) => b.soldier.team === 'red' && b.soldier.slot === 3);
          if (modeId === 'ctf') {
            for (let i = 0; i < 3; i++) {
              e.player.position.copy(e.mode.flags.red.position);
              e.mode.onUpdate(0.05);
              check(e.player.carryingFlag === e.mode.flags.red, map + ': flag pickup');
              e.player.position.copy(e.mode.flags.blue.position);
              e.mode.onUpdate(0.05);
            }
            check(e.mode.scores.blue === 3 && e.matchEnded, map + ': CTF capture win');
          } else if (modeId === 'tdm') {
            e.mode.scores.blue = e.mode.config.killsToWin - 1;
            bot.soldier.die(e.player, 'Test elimination', e);
            check(e.mode.winner === 'blue' && e.matchEnded, map + ': TDM elimination win');
          } else {
            check(!e.player.alive && e.deployment.choice === 'blue-base', map + ': starts pending deployment');
            check(e.mode.points.length === 3 && e.mode.points.every((p) => p.position.y > e.terrain.getWaterLevel()),
              map + ': three dry objectives');
            for (let i = 0; i < 1000 && e.mode.points.every((p) => !p.owner); i++) {
              bot.update(0.025, e);
              if (bot.soldier.vehicle) bot.soldier.vehicle.update(0.025, e.terrain, e);
              e.mode.onUpdate(0.025);
            }
            check(e.mode.points.some((p) => p.owner === 'red'), map + ': infantry NPC reached and captured an objective');
          }
          report.push(map + '/' + modeId);
        }
      }

      start('rolling_hills', 'conquest');
      const [a, b, c] = e.mode.points;
      const red = e.bots.find((b) => b.soldier.team === 'red').soldier;
      e.deployPlayer();
      check(e.player.alive && !e.deployment, 'base deployment restores player');
      atPoint(e.player, a);
      e.mode.onUpdate(2);
      check(a.capturingTeam === 'blue' && a.progress > 0 && !a.owner, 'partial capture');
      atPoint(red, a);
      const progress = a.progress;
      e.mode.onUpdate(1);
      check(a.contested && a.progress === progress, 'contest freezes capture');
      atPoint(red, c);
      e.mode.onUpdate(2.1);
      check(a.owner === 'blue' && !a.contested, 'blue completes capture');
      atPoint(e.player, b);
      atPoint(red, a);
      e.mode.onUpdate(4.1);
      check(a.owner === null && b.owner === 'blue', 'enemy neutralizes before capturing');
      e.mode.onUpdate(4.1);
      check(a.owner === 'red', 'enemy flips neutralized objective');

      atPoint(red, c);
      e.player.die(red, 'Test elimination', e);
      check(e.deployment.remaining === 3 && !e.player.alive, 'opens live map immediately on death');
      e.selectDeploymentSite('A');
      check(e.deployment.choice === 'blue-base', 'enemy capture cannot be selected');
      e.selectDeploymentSite('B');
      check(e.deployment.choice === 'B', 'friendly capture can be selected');
      e.deployPlayer();
      check(!e.player.alive, 'cannot deploy before countdown');
      e.deployment.remaining = 0;
      e.deployPlayer();
      check(e.player.alive && e.player.position.distanceTo(b.position) < 10, 'deploys at selected objective');

      e.player.die(red, 'Test elimination', e);
      e.selectDeploymentSite('B');
      atPoint(red, b);
      check(!e.mode.getDeploymentState('blue').points[1].eligible, 'enemy presence immediately revokes spawn');
      e.deployment.remaining = 0;
      e.deployPlayer();
      check(e.player.alive && e.terrain.isInsideArmory(e.player),
        'deploy click revalidates and falls back to base store bunker');

      red.position.copy(e.terrain.redBase);
      atPoint(e.player, b);
      const ticketsBefore = e.mode.scores.blue;
      e.mode.onSoldierKilled(e.player);
      check(e.mode.scores.blue === ticketsBefore - 1, 'casualty loses one ticket');
      a.owner = 'blue';
      e.mode.scores.red = 2;
      e.mode.bleedTimer = 0;
      e.mode.onUpdate(4);
      check(e.mode.scores.red === 0 && e.mode.winner === 'blue' && e.matchEnded,
        'majority drains tickets, ticket depletion wins');

      start('rolling_hills', 'conquest', 10);
      const [blueHeli, redHeli] = e.vehicles.filter((v) => v.type === 'helicopter');
      const pilot = e.bots.find((b) => b.soldier.team === 'red').soldier;
      const stepRespawn = (seconds) => e.fleet.update(seconds);
      e.deployPlayer();
      atPoint(e.player, e.mode.points[0]);
      check(blueHeli.addOccupant(e.player), 'player can board');
      blueHeli.position.x += 80;
      stepRespawn(60);
      check(blueHeli.occupants[0] === e.player && blueHeli.position.x !== blueHeli.spawnPos.x,
        'occupied aircraft is neither duplicated nor recalled');
      blueHeli.removeOccupant(e.player);
      stepRespawn(29.9);
      check(blueHeli.position.x !== blueHeli.spawnPos.x, 'empty away aircraft waits 30 seconds');
      redHeli.position.copy(blueHeli.spawnPos);
      stepRespawn(0.2);
      check(blueHeli.position.x !== blueHeli.spawnPos.x, 'another aircraft blocks pad');
      redHeli.position.copy(redHeli.spawnPos);
      stepRespawn(0.1);
      check(blueHeli.position.equals(blueHeli.spawnPos), 'clear pad receives original airframe');
      blueHeli.destroy(null, 'Test impact', e);
      e.player.position.copy(blueHeli.spawnPos);
      stepRespawn(30);
      check(!blueHeli.alive, 'infantry blocks respawn');
      atPoint(e.player, e.mode.points[0]);
      stepRespawn(0.1);
      check(blueHeli.alive && blueHeli.minigunAmmo === 1000 && blueHeli.stores.ammo.rockets === 6,
        'destroyed airframe respawns rearmed once pad is clear');

      check(redHeli.addOccupant(pilot), 'enemy NPC can board');
      const firstLoadout = redHeli.stores.loadout.join(',');
      redHeli.destroy(null, 'Test impact', e);
      atPoint(pilot, e.mode.points[2]);
      stepRespawn(30);
      check(redHeli.addOccupant(pilot) && firstLoadout !== redHeli.stores.loadout.join(','),
        'enemy NPC loadouts vary across sorties');

      check(blueHeli.applyLoadout([]) && blueHeli.stores.loadout.length === 0, 'minigun-only loadout');
      check(!blueHeli.applyLoadout(['bombs', 'napalm', 'missiles']), 'loadout cap enforced in game logic');
      check(blueHeli.applyLoadout(['napalm', 'rockets']), 'two different stores can be fitted');
      check(blueHeli.addOccupant(e.player), 'player boards rearmed helicopter');
      blueHeli.altitudeAGL = 12;
      blueHeli.position.y += 12;
      atPoint(pilot, e.mode.points[2]);
      const aim = blueHeli.spawnPos.clone().add({ x: 0, y: 0, z: 45 });
      check(blueHeli.stores.fire(e, aim, 'napalm'), 'napalm can be dropped');
      for (let i = 0; i < 60; i++) {
        e.projectiles.update(0.025, e);
        if (e.projectiles.napalmZones.length) break;
      }
      check(e.projectiles.napalmZones.length === 1, 'napalm impact creates one lingering zone');
      for (let i = 0; i < 3; i++) {
        blueHeli.stores.cooldown = 0;
        const fired = blueHeli.stores.fire(e, aim, 'napalm');
        check(fired === (i < 2), 'store ammo is finite');
      }
      check(!blueHeli.stores.mounts[0].visible, 'depleted store disappears');
      blueHeli.stores.cooldown = 0;
      const count = e.projectiles.explosives.length;
      check(blueHeli.stores.fire(e, aim, 'rockets') && e.projectiles.explosives.length === count + 2,
        'one rocket salvo launches two arcade projectiles');

      start('rolling_hills', 'ctf');
      check(!e.deployment && e.player.alive && e.projectiles.napalmZones.length === 0 &&
        e.vehicles.filter((v) => v.type === 'helicopter').every((v) => v.alive) &&
        e.fleet.classes.every((group) => group.remaining === 30),
        'full match reset clears deployment, ordnance and airframe cooldowns');
      return report;
    }""", MAPS)
    print("PASS map/mode matrix:", ", ".join(report))
    print("PASS Conquest capture, contest, tickets, win, spawn revalidation, respawn timing/occupancy, NPC stores, ammo, and reset")


def infantry_polish_scenarios(page):
    summary = page.evaluate("""(maps) => {
      const e = window.__TOY_SOLDIER_ENGINE__;
      const check = (value, description) => { if (!value) throw new Error(description); };
      const still = { x: 0, z: 0, jump: false, sprint: false, crouch: false };
      const update = (player, input = still) => player.update(1 / 120, input, e.terrain, e);
      const results = [];
      e.input.requestPointerLock = () => {};
      for (const mapId of maps) {
        e.startMatch({ mapId, modeId: 'tdm', teamSize: 1 });
        const p = e.player;
        const terrain = e.terrain;
        const field = terrain.airfields.blue;
        const at = (x, z) => p.position.clone().set(x, terrain.getHeight(x, z), z);
        check(terrain.fightCover.length >= 2, mapId + ': objective approaches have multiple cover positions');
        check(terrain.fightCover.every((obstacle) => obstacle.baseY > terrain.getWaterLevel()),
          mapId + ': new cover is on dry ground');
        check(terrain.getSurfaceAt(field.spawn) === 'concrete', mapId + ': apron footstep surface');

        const clear = at(field.x + 4, field.z);
        p.spawnAt(clear, 0);
        const step = { ...still, x: 1 };
        for (let i = 0; i < 38; i++) update(p, step);
        check(p.velocity.x > 7, mapId + ': infantry accelerates promptly');
        for (let i = 0; i < 24; i++) update(p);
        check(Math.abs(p.velocity.x) < 0.22, mapId + ': infantry brakes promptly');

        p.spawnAt(clear, 0);
        update(p, { ...still, jump: true });
        let peak = 0;
        for (let i = 0; i < 82; i++) {
          peak = Math.max(peak, p.position.y - clear.y);
          update(p);
        }
        check(Math.abs(peak - (8.75 * p.modelDef.jumpMultiplier) ** 2 / (2 * 29)) < 0.01 && p.onGround, mapId + ': short jump returns to ground');
        update(p, { ...step, aiming: true, sprint: true });
        check(!p.isSprinting, mapId + ': ADS takes precedence over sprint');

        const inside = at(field.x, field.z - 26 * field.facing);
        p.spawnAt(inside, 0);
        e.cameraRig.resetView(0);
        e.cameraRig.update(1 / 60, p, terrain, false);
        const tucked = e.cameraRig._shoulderFraction;
        check(tucked < 0.55 && !terrain.findHitObstacle(e.camera.position), mapId + ': rear wall stops camera boom');
        p.spawnAt(clear, 0);
        e.cameraRig.update(1 / 60, p, terrain, true);
        check(e.cameraRig._shoulderFraction > tucked && e.cameraRig._shoulderFraction < 1,
          mapId + ': camera smoothly recovers while ADS blends');
        for (let i = 0; i < 70; i++) e.cameraRig.update(1 / 60, p, terrain, true);
        check(e.cameraRig._shoulderFraction > 0.95, mapId + ': camera restores after clearing wall');

        p.spawnAt(inside, Math.PI);
        e.cameraRig.resetView(Math.PI);
        e._updatePlayer(0.016);
        check(e.muzzleBlocked, mapId + ': the muzzle detects a wall directly in front of it');
        e.hud.update(0.016, e);
        check(!e.hud.elMuzzleWarning.classList.contains('hidden'), mapId + ': muzzle warning reaches the HUD');
        p.spawnAt(clear, Math.PI);
        e._updatePlayer(0.016);
        check(!e.muzzleBlocked, mapId + ': warning clears when the muzzle moves away');

        const wall = terrain.fightCover[0];
        const origin = at(wall.x, wall.z - 1.6);
        origin.y = wall.baseY + 0.85;
        const forward = origin.clone().set(0, 0, 1);
        const hp = wall.hp;
        const impact = e.projectiles.fireHitscan({ origin, direction: forward, damage: 14, infantryShot: true,
          maxRange: 8, owner: p, weaponName: 'Test shot', engine: e });
        check(wall.hp < hp && impact.z < wall.z + 0.55, mapId + ': near cover intercepts infantry shots');

        p.spawnAt(clear, 0);
        e.cameraRig.resetView(0);
        const ammo = p.ammo[p.getActiveWeapon().id];
        const aim = clear.clone().addScaledVector(forward, 30);
        aim.y += p.modelDef.eyeHeight;
        check(p.fireAt(aim, e) && p.ammo[p.getActiveWeapon().id] === ammo - 1 && e.cameraRig.recoilPitch > 0,
          mapId + ': rifle fires and visibly kicks');
        for (let i = 0; i < 40; i++) e.cameraRig.update(1 / 60, p, terrain, false);
        check(e.cameraRig.recoilPitch < 0.001, mapId + ': recoil recovers');
        e.cameraRig.addShotRecoil(0.09);
        p.die(e.bots[0].soldier, 'Test elimination', e);
        p.update(3.1, still, terrain, e);
        check(p.alive && e.cameraRig.recoilPitch === 0 && !e.cameraRig._initialized,
          mapId + ': automatic TDM respawn resets infantry camera');
        results.push(mapId + ' (' + terrain.fightCover.length + ' added cover positions)');
      }

      let verifiedCover = false;
      for (const id of maps) {
        e.startMatch({ mapId: id, modeId: 'tdm', teamSize: 1 });
        const bot = e.bots[0];
        const terrain = e.terrain;
        const locate = (soldier, x, z) => soldier.position.set(x, terrain.getHeight(x, z), z);
        for (const wall of terrain.fightCover) {
          for (const side of [-1, 1]) {
            locate(e.player, wall.x, wall.z + side * 20);
            locate(bot.soldier, wall.x, wall.z - side * 4);
            bot.targetEnemy = e.player;
            bot.cover = bot._findCover(e);
            if (!bot.cover) continue;
            bot.soldier.position.copy(bot.cover.hold);
            bot._updateCover(0.016, e, 22);
            check(bot.cover.phase === 'hold' && bot.soldier.isCrouching, 'NPC takes cover and crouches');
            bot.cover.timer = 0;
            bot.soldier.position.copy(bot.cover.peek);
            bot.aimNoise.set(0, 0, 0);
            const ammo = bot.soldier.ammo[bot.soldier.getActiveWeapon().id];
            for (let i = 0; i < 7; i++) bot._updateCover(0.022, e, 22);
            check(bot.cover.phase === 'peek' && bot.soldier.ammo[bot.soldier.getActiveWeapon().id] < ammo,
              'NPC peeks from actual cover and fires');
            verifiedCover = true;
            break;
          }
          if (verifiedCover) break;
        }
        if (verifiedCover) break;
      }
      check(verifiedCover, 'real approach cover supports NPC cover fire');
      return results;
    }""", MAPS)
    print("PASS infantry movement, ADS, recoil, camera occlusion, surfaces, and cover on all maps:", ", ".join(summary))
    print("PASS NPC crouch, peek and fire from placed cover")


def fleet_and_fpv_scenarios(page):
    page.evaluate("""() => {
      const e = window.__TOY_SOLDIER_ENGINE__;
      const check = (value, label) => { if (!value) throw new Error(label); };
      e.input.requestPointerLock = () => {};
      e.startMatch({ mapId: 'desert_dunes', modeId: 'tdm', teamSize: 32 });
      const fleet = e.fleet;
      const kinds = fleet.classes.map((group) => group.kind);
      const count = (kind) => e.vehicles.filter((vehicle) => vehicle.alive && vehicle.fleetClass === kind).length;
      check(e.soldiers.length === 64 && kinds.length === 5 && kinds.every((kind) => count(kind) === 4),
        '32v32 launches 2x tanks, 2x helis, 2x jeeps, 2x boats, 2x SAMs per team');
      const blueTank = e.vehicles.find((v) => v.fleetClass === 'tank' && v.team === 'blue');
      blueTank.destroy(e.soldiers.find((s) => s.team === 'red'), 'Test', e);
      check(count('tank') === 3, 'destroying a tank drops count below cap');
      for (const soldier of e.soldiers) soldier.position.set(0, 24, 0);
      fleet.update(29.95);
      check(count('tank') === 3, 'tank does not respawn early');
      fleet.update(0.10);
      check(count('tank') === 4, 'destroyed tank respawns at 30 seconds');
      fleet.update(60);
      check(kinds.every((kind) => count(kind) === 4), 'class cap holds even with every pad clear');

      e.startMatch({ mapId: 'rolling_hills', modeId: 'tdm', teamSize: 5 });
      check(e.vehicles.length === 4 && e.vehicles.every((v) => v.type === 'tank'), '5v5 spawns tanks only with no helis');
      const baseRatio = e.renderer.getPixelRatio();
      e.drones.launchDrone(e.player, 0, 0, false);
      e._updateRenderScale();
      check(e.player.activeDrone?.alive && Math.abs(e.renderer.getPixelRatio() - baseRatio * 0.50) < 0.001 &&
        e.canvas.classList.contains('fpv-render'), 'piloting a drone lowers actual renderer resolution');
      e.drones.clear();
      e._updateRenderScale();
      check(Math.abs(e.renderer.getPixelRatio() - baseRatio) < 0.001 &&
        !e.canvas.classList.contains('fpv-render'), 'leaving FPV restores the configured display quality');
    }""")
    print("PASS 30-second waves and fair capped spawns for each vehicle class, plus FPV quality restoration")


def main():
    failures = []
    launch_options = {"args": ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]}
    if binary := os.environ.get("TOY_SOLDIER_CHROMIUM"):
        launch_options["executable_path"] = binary
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(**launch_options)
        page = browser.new_page(viewport={"width": 880, "height": 680})
        # One software-drawn frame can take seconds on a busy runner.
        page.set_default_timeout(60_000)
        expect.set_options(timeout=60_000)
        page.on("pageerror", lambda error: failures.append(str(error)))
        page.on("console", lambda msg: failures.append(msg.text) if msg.type == "error" else None)

        def allow_local(route):
            if urlsplit(route.request.url).netloc == urlsplit(URL).netloc:
                route.continue_()
            else:
                failures.append("Unexpected external asset request: " + route.request.url)
                route.abort()

        page.route("**/*", allow_local)
        # A software renderer needs many seconds for the first full-detail frame.
        page.add_init_script("""localStorage.toy_soldier_settings_v2 ??= JSON.stringify({
          materialDetail: 'low', volumetrics: 'off', ambientOcclusion: false, antialias: 0, shadowQuality: 'low' });""")
        page.goto(URL)
        map_and_display_controls(page)
        interactive_tank(page)
        interactive_controls(page)
        interactive_original_modes(page)
        regression_scenarios(page)
        infantry_polish_scenarios(page)
        tank_combat_scenarios(page)
        fleet_and_fpv_scenarios(page)
        assert not failures, "\n".join(failures)
        print("PASS browser console and offline-only requests")
        browser.close()


if __name__ == "__main__":
    main()
