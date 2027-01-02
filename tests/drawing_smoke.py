"""Draws real frames: the only Chromium suite that does not skip drawing.

Every map is drawn at low detail, and each graphics preset on a few scenes that
use different shaders. A shader that fails to compile logs a console error,
which fails the run.
"""

from functools import partial

from browser_harness import run_suite

# The maps are shared out over this many sections, which can run side by side.
MAP_GROUPS = 4

DRAW = """async scenes => {
  const e = window.__TOY_SOLDIER_ENGINE__;
  const check = (value, message) => { if (!value) throw new Error(message); };
  e.input.requestPointerLock = () => {};
  // Draw only when asked. The game's own loop would repeat these slow frames.
  e._loop = () => {};
  // Software rendering normally turns post-processing off. Its shaders need checking too.
  e._canPostProcess = true;
  const gl = e.renderer.getContext();
  const drawn = [];
  for (const { mapId, preset, timeOfDay, weather } of scenes) {
    const label = mapId + ' ' + preset + (timeOfDay ? ' ' + timeOfDay : '');
    document.querySelector(`[data-preset="${preset}"]`).click();
    check(e.settings.materialDetail === (preset === 'performance' ? 'low' : 'high'), label + ': preset applied');
    e.startMatch({ mapId, modeId: 'tdm', teamSize: 10, timeOfDay, weather });
    e.step(1 / 60);
    e.effects.spawnExplosion(e.player.position.clone().add({ x: 0, y: 1, z: -12 }), 6);
    e.effects.update(.08);
    e.renderer.shadowMap.needsUpdate = true;
    // The first frame also draws everything that waits unseen until battle.
    e._renderScene();
    check(e._warmed === e.terrain, label + ': hidden parts were drawn ahead of battle');
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
    const pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    check(gl.getError() === gl.NO_ERROR, label + ': graphics error');
    const shades = new Set();
    for (let i = 0; i < pixels.length; i += 4) shades.add(pixels[i] >> 3 << 10 | pixels[i + 1] >> 3 << 5 | pixels[i + 2] >> 3);
    check(shades.size > 60, label + ': the picture is blank or nearly so, with ' + shades.size + ' shades');
    check(e.renderer.info.render.triangles > 10000, label + ': the world is missing');
    drawn.push(label + ' (' + shades.size + ' shades)');
  }
  return drawn;
}"""


def draw(page, scenes):
    print("PASS drew " + ", ".join(page.evaluate(DRAW, scenes)))


def map_group(page, group):
    maps = page.evaluate("async () => (await import('/src/registries/maps.js')).listMaps().map(map => map.id)")
    assert len(maps) >= 6
    draw(page, [{"mapId": name, "preset": "performance"} for name in maps[group::MAP_GROUPS]])


SECTIONS = {
    "balanced": lambda page: draw(page, [{"mapId": "rolling_hills", "preset": "balanced"}]),
    "high": lambda page: draw(page, [{"mapId": "salt_mine", "preset": "high"}]),
    "ultra": lambda page: draw(page, [
        {"mapId": "lagoon_islands", "preset": "ultra", "timeOfDay": "night", "weather": "rain"}]),
    **{f"maps_{group + 1}": partial(map_group, group=group) for group in range(MAP_GROUPS)},
}

if __name__ == "__main__":
    run_suite(SECTIONS, {"width": 320, "height": 240}, draw=True)
