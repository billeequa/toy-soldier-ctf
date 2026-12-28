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
    menu.get_by_role("button", name="PLAY MATCH", exact=True).click()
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
    large_map.get_by_role("button", name="Fullscreen", exact=True).click()
    page.wait_for_function("() => document.fullscreenElement?.id === 'game-root'")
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
        check(peak > 0.85 && peak < 1.28 && p.onGround, mapId + ': short jump returns to ground');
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
        map_and_display_controls(page)
        interactive_controls(page)
        interactive_original_modes(page)
        regression_scenarios(page)
        infantry_polish_scenarios(page)
        assert not failures, "\n".join(failures)
        print("PASS browser console and offline-only requests")
        browser.close()


if __name__ == "__main__":
    main()
