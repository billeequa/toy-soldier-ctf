"""Chromium checks for the World Design and AI update.

Start the game with python play.py --no-browser. Set TOY_SOLDIER_CHROMIUM to
select a Chromium executable and TOY_SOLDIER_URL to override the launcher URL.
"""

import os

from playwright.sync_api import expect, sync_playwright

from gameplay_smoke import ENGINE, MAPS, URL


def match_and_squad_controls(page):
    page.locator("#btn-open-play").click()
    page.locator("#game-mode-pills button", has_text="Conquest").click()
    page.get_by_label("Players per team").fill("7")
    page.locator("#btn-play-solo").click()
    page.locator("#btn-toggle-options").click()
    page.get_by_label("Bot difficulty").select_option("veteran")
    page.get_by_label("Conquest tickets per team").fill("65")
    page.get_by_label("Helicopters", exact=True).uncheck()
    page.get_by_label("Tanks", exact=True).uncheck()
    page.locator("#btn-play").click()
    page.get_by_role("button", name="Deploy", exact=True).click()
    page.wait_for_function("document.pointerLockElement?.id === 'game-canvas'")
    assert page.evaluate(f"""() => {{
      const e = {ENGINE};
      const ok = e.soldiers.length === 14 && e.botDifficulty.aimError < 1 && e.mode.scores.blue === 65 &&
        e.fleet.classes.length === 3 && !e.vehicles.some(v => ['tank', 'heli'].includes(v.fleetClass)) &&
        e.settings.targetFps === 144;
      e.applySettings({{ renderScale: 0.55, shadowQuality: 'off', foliageDensity: 'off', drawDistance: 'short', effectQuality: 'reduced',
        materialDetail: 'low', volumetrics: 'off', ambientOcclusion: false, antialias: 0 }});
      return ok;
    }}""")
    for key, text, order in (
        ("8", "FOLLOWING", "follow"),
        ("9", "DEFENDING POSITION", "defend"),
        ("0", "CAPTURE", "capture"),
    ):
        page.keyboard.press(key)
        expect(page.locator("#squad-status")).to_contain_text(text, timeout=15_000)
        assert page.evaluate(f"{ENGINE}.squad.order") == order
    page.evaluate("document.exitPointerLock()")
    expect(page.locator("#menu-overlay")).to_be_visible()
    page.locator("#btn-open-play").click()
    page.locator(".wizard-step[data-step='map']").click()
    page.locator("#btn-toggle-options").click()
    page.get_by_role("button", name="Reset match options").click()
    assert page.get_by_label("Bot difficulty").input_value() == "standard"
    assert page.get_by_label("Conquest tickets per team").input_value() == ""
    expect(page.get_by_label("Helicopters", exact=True)).to_be_checked()
    expect(page.get_by_label("Tanks", exact=True)).to_be_checked()
    page.locator(".wizard-step[data-step='multiplayer']").click()
    assert page.get_by_label("Players per team").input_value() == "20"
    print("PASS interactive match settings, reset, deployment, and squad keys")


def layouts_and_interiors(page):
    results = page.evaluate("""(maps) => {
      const e = window.__TOY_SOLDIER_ENGINE__;
      const check = (value, message) => { if (!value) throw new Error(message); };
      e.input.requestPointerLock = () => {};
      const results = [];
      for (const mapId of maps) {
        e.startMatch({ mapId, teamSize: 2, modeId: 'tdm', vehicles: {
          jeep: false, heli: false, sam: false, tank: false, boat: false,
        } });
        const { terrain, player, bots } = e;
        check(terrain.structureSites.filter(site => site.plan !== 'shelter').length === (mapId === 'maple_hollow' ? 10 : 8), mapId + ' indoor site count');
        check(terrain.travelRoutes.length === 4, mapId + ' has a road, flank, infantry approach and connector');
        const high = terrain.structureSites.find(site => site.plan === 'post');
        check(high.y - terrain.getWaterLevel() > 7, mapId + ' has an elevated outpost');
        for (const [route, width] of terrain.travelRoutes) {
          for (let i = 1; i < route.length; i++) {
            const [x1, z1] = route[i - 1];
            const [x2, z2] = route[i];
            for (let progress = 0; progress <= 1; progress += 0.1) {
              const x = x1 + (x2 - x1) * progress;
              const z = z1 + (z2 - z1) * progress;
              for (const offset of [-width / 2, 0, width / 2]) {
                check(terrain.getHeight(x + offset, z) > terrain.getWaterLevel(), mapId + ' route is dry');
              }
            }
          }
        }
        for (const site of terrain.structureSites) {
          check(site.doors.length >= 2, site.name + ' has multiple approaches');
          const [entry, exit] = site.doors;
          const stand = (point) => point.clone().setY(terrain.getStandingHeight(point.x, point.z));
          const move = (soldier, from, to, steps) => {
            const dx = to.x - from.x;
            const dz = to.z - from.z;
            const d = Math.hypot(dx, dz);
            for (let i = 0; i < steps; i++) {
              soldier.update(1 / 120, { x: dx / d, z: dz / d }, terrain, e);
            }
          };
          player.spawnAt(stand(entry.outside));
          move(player, entry.outside, entry.inside, 75);
          check(player.position.distanceTo(stand(entry.inside)) < 0.9, site.name + ' player can enter');
          check(Math.abs(player.position.y - (site.y + 0.12)) < 0.02, site.name + ' supports the player on its floor');
          player.spawnAt(stand(exit.inside));
          move(player, exit.inside, exit.outside, 75);
          check(player.position.distanceTo(stand(exit.outside)) < 0.9, site.name + ' player can exit');

          const wall = site.boxes.find(ob => !ob.slab && ob.baseY === site.y && ob.height > 3 &&
            Math.abs(ob.z - site.z + site.d / 2) < 0.1 && ob.halfWidth > 0.7);
          const outside = player.position.clone().set(wall.x, site.y, wall.z - 2.5);
          const inside = outside.clone().setZ(wall.z + 2.5);
          const direction = inside.clone().sub(outside).normalize();
          const start = outside.clone().addScaledVector(direction, -25).setY(site.y + 1.55);
          check(terrain.traceStructures(start, direction, 33)?.obstacle === wall, site.name + ' thin wall blocks ranged shots');
          player.spawnAt(stand(outside));
          move(player, outside, inside, 90);
          check(player.position.z < wall.z - 0.65, site.name + ' solid wall stops player movement');

          const search = terrain.navigation.findPath(entry.outside, exit.inside);
          check(search.length > 0 && search.at(-1).distanceTo(exit.inside) < 0.3, site.name + ' NPC route reaches far room');
          const bot = bots.find(bot => bot.soldier.team === 'blue');
          bot.soldier.spawnAt(stand(entry.outside));
          player.spawnAt(stand(exit.inside));
          e.squad.issue('defend');
          for (let i = 0; i < 400; i++) {
            bot.update(0.025, e);
            if (bot.soldier.position.distanceTo(exit.inside) < 1.5) break;
          }
          check(Math.abs(bot.soldier.position.x - site.x) < site.w / 2 &&
            Math.abs(bot.soldier.position.z - site.z) < site.d / 2, site.name + ' defending NPC walks indoors');
        }
        e.paused = true;
        results.push(mapId + ' · ' + terrain.structureSites.length + ' enterable structures, routes, walls and indoor squad movement');
      }
      return results;
    }""", MAPS)
    for result in results:
        print("PASS", result)


def balance_and_large_match(page):
    results = page.evaluate("""async () => {
      const e = window.__TOY_SOLDIER_ENGINE__;
      const check = (value, message) => { if (!value) throw new Error(message); };
      const { WEAPONS, MANPADS, damageAtRange } = await import('/src/registries/weapons.js');
      const at = (weapon, distance) => damageAtRange(weapon.damage, distance, weapon.falloffStart,
        weapon.falloffEnd, weapon.minDamageMult, weapon.falloffExponent);
      for (const def of ['rifle', 'smg', 'shotgun', 'sniper'].map(key => WEAPONS[key])) {
        check(at(def, 0) === def.damage, def.id + ' near damage');
        check(at(def, def.falloffEnd) < def.damage && at(def, 500) === at(def, def.falloffEnd), def.id + ' far damage floor');
      }
      check(at(WEAPONS.shotgun, 7) * 7 > 120 && at(WEAPONS.shotgun, 40) * 7 < 35, 'shotgun close/long tradeoff');
      check(at(WEAPONS.smg, 10) * WEAPONS.smg.fireRate > at(WEAPONS.rifle, 10) * WEAPONS.rifle.fireRate &&
        at(WEAPONS.smg, 60) * WEAPONS.smg.fireRate < at(WEAPONS.rifle, 60) * WEAPONS.rifle.fireRate,
        'SMG versus rifle effective ranges');
      e.startMatch({ mapId: 'rolling_hills', modeId: 'tdm', teamSize: 10 });
      const { player, terrain } = e;
      player.points = 1000;
      check(player.buyConsumable('manpads') && player.manpadsAmmo === 2, 'buy portable AA');
      const hostile = e.vehicles.find(v => v.type === 'helicopter' && v.team === 'red');
      const friendly = e.vehicles.find(v => v.type === 'helicopter' && v.team === 'blue');
      player.spawnAt(player.position.clone().set(160, terrain.getHeight(160, 120), 120));
      const eye = player.getEyeWorldPosition();
      const aim = (vehicle) => vehicle.getCenter().sub(eye).normalize();
      friendly.position.copy(eye).addScalar(12);
      friendly.altitudeAGL = 12;
      const armor = hostile.armor;
      hostile.position.copy(eye).addScalar(130);
      hostile.altitudeAGL = 12;
      const lock = (vehicle, fire = false) => player.trackManpads(1/30, aim(vehicle), e, fire);
      const reject = (vehicle, message) => {
        for (let i = 0; i < 40; i++) check(!lock(vehicle, true) && !player.manpadsLock, message);
      };
      reject(hostile, 'reject distant aircraft');
      hostile.position.copy(eye).addScalar(-12).add(player.position.clone().set(0, 25, 0));
      hostile.altitudeAGL = 0;
      reject(hostile, 'reject landed aircraft');
      reject(friendly, 'reject friendly aircraft');
      hostile.altitudeAGL = 12;
      for (let i = 0; i < Math.ceil(MANPADS.lockTime * 30); i++) lock(hostile, true);
      const missile = e.projectiles.explosives.at(-1);
      check(missile?.homingTarget === hostile && hostile.armor === armor, 'guided launch without instant damage');
      check(player.manpadsAmmo === 1, 'first missile consumes ammo');
      check(lock(hostile, true) && player.manpadsAmmo === 0 && !lock(hostile, true), 'second shot enters cooldown');
      for (let i = 0; i < 35; i++) e.projectiles.update(1/30, e);
      check(hostile.armor < armor, 'missile hit');

      const ally = e.bots.find(bot => bot.soldier.team === 'blue').soldier;
      const drone = { team: 'red', position: player.position.clone(), yaw: 0, pitch: 0 };
      player.position.x += 22;
      ally.position.copy(drone.position);
      ally.position.x += 6;
      drone.position.y += 12;
      e.drones._steerBotDrone(drone, 0.02, e);
      check(drone.botTarget === ally, 'NPC drone picks closer teammate even when player is within the old bias');

      const invalid = { teamSize: 999, modeId: 'conquest', mapId: 'lagoon_islands',
        difficulty: 'unknown', tickets: -9, vehicles: { heli: false, sam: false, boat: false } };
      e.startMatch(invalid);
      check(e.teamSize === 32 && e.soldiers.length === 64 && e.bots.length === 63, '32v32 engine startup');
      check(e.matchOptions.difficulty === 'standard' && e.mode.scores.red === 25, 'match options validated');
      check(e.vehicles.length === 8 && e.fleet.classes.map(group => group.kind).join(',') === 'jeep,tank',
        'only enabled classes spawn at 32v32');
      e.deployPlayer();
      check(e.player.alive, '32v32 deployment');
      e.paused = true;
      const starts = e.bots.map(bot => bot.soldier.position.clone());
      const started = performance.now();
      for (let i = 0; i < 640; i++) {
        for (const bot of e.bots) bot.update(0.025, e);
        for (const vehicle of e.vehicles) vehicle.update(0.025, e.terrain, e);
        e.projectiles.update(0.025, e);
        e.mode.onUpdate(0.025);
        e.fleet.update(0.025);
      }
      const moved = e.bots.filter((bot, index) => bot.soldier.position.distanceTo(starts[index]) > 35).length;
      check(moved >= 24 && e.mode.points.some(p => p.owner || p.progress > 0), '20v20 advances and contests objectives');
      check(e.vehicles.every(v => ['tank', 'jeep'].includes(v.fleetClass)), 'disabled vehicle classes never replenish');
      return { moved, simulatedSeconds: 16, elapsedMs: Math.round(performance.now() - started) };
    }""")
    print("PASS range curves, MANPADS lock/flight/cooldown, friendly fire guard, and unbiased drone target")
    print("PASS 20v20 Conquest simulation", results)


def main():
    args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    with sync_playwright() as playwright:
        binary = os.environ.get("TOY_SOLDIER_CHROMIUM") or None
        browser = playwright.chromium.launch(args=args, executable_path=binary)
        page = browser.new_page(viewport={"width": 1040, "height": 800})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(URL)
        match_and_squad_controls(page)
        layouts_and_interiors(page)
        balance_and_large_match(page)
        assert not errors, "\n".join(errors)
        browser.close()


if __name__ == "__main__":
    main()
