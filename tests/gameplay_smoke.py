"""Run against the offline game served by python play.py --no-browser.

Requires Python Playwright and Chromium (TOY_SOLDIER_CHROMIUM can select a binary).
TOY_SOLDIER_URL defaults to http://127.0.0.1:8080/.
"""

import os
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


URL = os.environ.get("TOY_SOLDIER_URL", "http://127.0.0.1:8080/")
MAPS = ("rolling_hills", "alpine_peaks", "desert_dunes", "lagoon_islands")
ENGINE = "window.__TOY_SOLDIER_ENGINE__"


def interactive_controls(page):
    page.get_by_role("button", name="Conquest", exact=True).click()
    page.get_by_role("button", name="PLAY MATCH", exact=True).click()
    deployment = page.locator("#deployment-overlay")
    expect(deployment).to_be_visible()
    page.evaluate("""() => {
      const engine = window.__TOY_SOLDIER_ENGINE__;
      engine.applySettings({ renderScale: 0.55, shadowQuality: 'off', foliageDensity: 'off' });
      engine.bots = []; // Keep real input checks isolated from combat.
    }""")
    expect(deployment.locator("[data-site='A']")).to_be_disabled()
    expect(deployment.locator("[data-site='red-base']")).to_be_disabled()
    expect(page.locator("#deployment-tickets")).to_have_text("BLUE 100 · RED 100")
    page.get_by_role("button", name="Deploy", exact=True).click()
    expect(deployment).to_be_hidden()
    page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")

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
    hangar.get_by_label("Rockets", exact=False).uncheck()
    hangar.get_by_label("Bombs", exact=False).check()
    hangar.get_by_label("Air-to-surface missiles", exact=False).check()
    expect(hangar.get_by_label("Napalm", exact=False)).to_be_disabled()
    hangar.get_by_role("button", name="Apply and rearm").click()
    expect(hangar).to_be_hidden()
    page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")
    assert page.evaluate("""() => {
      const heli = window.__TOY_SOLDIER_ENGINE__.vehicles.find((v) => v.id === 'blue_heli');
      return heli.stores.mounts.length === 2 &&
        heli.stores.mounts.every((mount) => mount.visible && mount.parent === heli.mesh && mount.children.length > 1);
    }""")

    page.keyboard.press("e")
    page.wait_for_function(f"() => {ENGINE}.player.vehicle?.id === 'blue_heli'")
    page.keyboard.down("Space")
    try:
        page.wait_for_function(f"() => {ENGINE}.player.vehicle.altitudeAGL > 10")
    finally:
        page.keyboard.up("Space")
    page.keyboard.press("2")
    page.keyboard.press("v")
    expect(page.locator("#heli-scope")).to_be_visible()
    page.evaluate(f"{ENGINE}.player.vehicle.turretPitch = -0.72")
    expect(page.locator("#heli-marker-status")).to_have_text("[T] LOCK GROUND MARKER")
    page.keyboard.press("t")
    expect(page.locator("#heli-marker-status")).to_contain_text("GROUND MARKER LOCKED")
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
    page.wait_for_function(f"() => {ENGINE}.player.parachuting")
    page.evaluate("""() => {
      const engine = window.__TOY_SOLDIER_ENGINE__;
      engine.mode.points[0].owner = 'blue';
      engine.player.die(engine.soldiers.find((s) => s.team === 'red'), 'Test elimination', engine);
    }""")
    expect(deployment).to_be_visible()
    deployment.locator("[data-site='A']").click()
    expect(deployment.locator("[data-site='A']")).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#btn-deploy")).to_be_enabled(timeout=35_000)
    page.locator("#btn-deploy").click()
    expect(deployment).to_be_hidden()
    assert page.evaluate(f"{ENGINE}.player.position.distanceTo({ENGINE}.mode.points[0].position) < 10")
    print("PASS menu, base deployment, outside hangar, mount rendering, flight, FLIR lock, stores, minigun, and bailout")


def interactive_original_modes(page):
    for mode, hud_name in (("Capture the Flag", "CAPTURE THE FLAG"), ("Team Deathmatch", "TEAM DEATHMATCH")):
        page.wait_for_function(f"() => {ENGINE}.input.isPointerLocked")
        page.evaluate("document.exitPointerLock()")
        expect(page.locator("#menu-overlay")).to_be_visible()
        page.get_by_role("button", name=mode, exact=True).click()
        page.get_by_role("button", name="RESTART MATCH", exact=True).click()
        expect(page.locator("#mode-name")).to_contain_text(hud_name)
        expect(page.locator("#deployment-overlay")).to_be_hidden()
        assert page.evaluate(f"{ENGINE}.player.alive")
    print("PASS menu-driven CTF and Team Deathmatch starts")


def regression_scenarios(page):
    report = page.evaluate("""(maps) => {
      const e = window.__TOY_SOLDIER_ENGINE__;
      const check = (value, description) => { if (!value) throw new Error(description); };
      const start = (mapId, modeId, teamSize = 1) => e.startMatch({ mapId, modeId, teamSize });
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
          check(helis.length === 2 && helis[0].team !== helis[1].team, map + ': one helicopter per team');
          check(e.vehicles.length === 10, map + ': full original motor pool');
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
          const bot = e.bots[0];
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
              e.mode.onUpdate(0.025);
            }
            check(e.mode.points.some((p) => p.owner === 'red'), map + ': infantry NPC reached and captured an objective');
          }
          report.push(map + '/' + modeId);
        }
      }

      start('rolling_hills', 'conquest');
      const [a, b, c] = e.mode.points;
      const red = e.bots[0].soldier;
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
      check(e.player.alive && e.player.position.distanceTo(e.terrain.getHelipadPos('blue')) < 20,
        'deploy click revalidates and falls back to airbase');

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

      start('rolling_hills', 'conquest', 3);
      const [blueHeli, redHeli] = e.vehicles.filter((v) => v.type === 'helicopter');
      const pilot = e.bots.find((b) => b.soldier.team === 'red').soldier;
      const stepRespawn = (heli, seconds) => heli._updateAirfieldRespawn(seconds, e.terrain, e);
      e.deployPlayer();
      atPoint(e.player, e.mode.points[0]);
      check(blueHeli.addOccupant(e.player), 'player can board');
      blueHeli.position.x += 80;
      stepRespawn(blueHeli, 60);
      check(blueHeli.occupants[0] === e.player && blueHeli.position.x !== blueHeli.spawnPos.x,
        'occupied aircraft is neither duplicated nor recalled');
      blueHeli.removeOccupant(e.player);
      stepRespawn(blueHeli, 39.9);
      check(blueHeli.position.x !== blueHeli.spawnPos.x, 'empty away aircraft waits 40 seconds');
      redHeli.position.copy(blueHeli.spawnPos);
      stepRespawn(blueHeli, 0.2);
      check(blueHeli.position.x !== blueHeli.spawnPos.x, 'another aircraft blocks pad');
      redHeli.position.copy(redHeli.spawnPos);
      stepRespawn(blueHeli, 0.1);
      check(blueHeli.position.equals(blueHeli.spawnPos), 'clear pad receives original airframe');
      blueHeli.destroy(null, 'Test impact', e);
      e.player.position.copy(blueHeli.spawnPos);
      stepRespawn(blueHeli, 40);
      check(!blueHeli.alive, 'infantry blocks respawn');
      atPoint(e.player, e.mode.points[0]);
      stepRespawn(blueHeli, 0.1);
      check(blueHeli.alive && blueHeli.minigunAmmo === 1000 && blueHeli.stores.ammo.rockets === 6,
        'destroyed airframe respawns rearmed once pad is clear');

      check(redHeli.addOccupant(pilot), 'enemy NPC can board');
      const firstLoadout = redHeli.stores.loadout.join(',');
      redHeli.destroy(null, 'Test impact', e);
      atPoint(pilot, e.mode.points[2]);
      stepRespawn(redHeli, 40);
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
        e.vehicles.filter((v) => v.type === 'helicopter').every((v) => v.alive && v.respawnTimer > 39.99),
        'full match reset clears deployment, ordnance and airframe cooldowns');
      return report;
    }""", MAPS)
    print("PASS map/mode matrix:", ", ".join(report))
    print("PASS Conquest capture, contest, tickets, win, spawn revalidation, respawn timing/occupancy, NPC stores, ammo, and reset")


def main():
    failures = []
    launch_options = {"args": ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]}
    if binary := os.environ.get("TOY_SOLDIER_CHROMIUM"):
        launch_options["executable_path"] = binary
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(**launch_options)
        page = browser.new_page(viewport={"width": 880, "height": 680})
        page.set_default_timeout(15_000)
        page.on("pageerror", lambda error: failures.append(str(error)))
        page.on("console", lambda msg: failures.append(msg.text) if msg.type == "error" else None)

        def allow_local(route):
            if urlsplit(route.request.url).netloc == urlsplit(URL).netloc:
                route.continue_()
            else:
                failures.append("Unexpected external asset request: " + route.request.url)
                route.abort()

        page.route("**/*", allow_local)
        page.goto(URL)
        interactive_controls(page)
        interactive_original_modes(page)
        regression_scenarios(page)
        assert not failures, "\n".join(failures)
        print("PASS browser console and offline-only requests")
        browser.close()


if __name__ == "__main__":
    main()
