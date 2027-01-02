"""Presentation regressions using the documented local launcher and Chromium."""

from playwright.sync_api import expect

from browser_harness import ENGINE, run_suite


def audio_settings(page):
    assert page.evaluate(f"{ENGINE}.sound.ctx === null")
    page.locator("#btn-settings").click()
    page.get_by_role("button", name="AUDIO", exact=True).click()
    page.wait_for_function(f"{ENGINE}.sound.ctx?.state === 'running' && {ENGINE}.music.audio?.readyState >= 2")
    expect(page.locator("#slider-music")).to_have_value("30")
    expect(page.locator("#slider-volume")).to_have_value("75")

    page.wait_for_function(f"""() => {{
      const samples = {ENGINE}.sound.samples;
      return ['heavy_mg', 'sniper', 'heli_minigun', 'bolt', 'handle_switch', 'handle_charge', 'handle_magazine',
              'hit_plastic', 'hit_dirt', 'hit_wood', 'hit_metal', 'heavy_mg_distant', 'heli_minigun_distant',
              'rifle_distant', 'sniper_distant', 'smg_distant', 'shotgun_distant'].every(key => samples[key]?.duration > 0);
    }}""")
    assert page.evaluate(f"""() => {{
      const sound = {ENGINE}.sound;
      sound.playShot('heli_minigun', .1);
      const first = sound._rotaryVoices.get('pilot');
      sound.playShot('heli_minigun', .1);
      return first?.src.loop && first === sound._rotaryVoices.get('pilot');
    }}""")
    page.wait_for_function(f"{ENGINE}.sound._rotaryVoices.size === 0")

    scores = page.evaluate(f"""() => {{
      const e = {ENGINE};
      const scores = e.music.playlist.map(item => item.url);
      window.trackMeter = e.sound.ctx.createAnalyser();
      e.music.bus.connect(window.trackMeter);
      const outputMeter = e.sound.ctx.createAnalyser();
      e.sound.output.connect(outputMeter);
      window.outputMeter = outputMeter;
      window.peak = meter => {{
        const data = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(data);
        return data.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
      }};
      return scores;
    }}""")
    assert len(scores) >= 7 and len(set(scores)) == len(scores)
    page.wait_for_function("peak(window.trackMeter) > .002")
    assert page.evaluate(f"{ENGINE}.music.audio.duration > 30")
    # The next track is drawn at random, so check that it changed and is playing.
    before = page.evaluate(f"({{ id: {ENGINE}.music.currentTrack.id, src: {ENGINE}.music.audio.src }})")
    page.locator("#btn-next-track").click()
    page.wait_for_function(f"""before => {{
      const music = {ENGINE}.music;
      return music.currentTrack.id !== before.id && music.audio.src !== before.src &&
        !music.loading && !music.audio.paused && music.audio.currentTime > .1;
    }}""", arg=before)
    assert page.evaluate(f"{ENGINE}.music.playlist.includes({ENGINE}.music.currentTrack)")
    page.wait_for_function("peak(window.trackMeter) > .002")

    page.locator("#slider-music").fill("0")
    page.wait_for_function("peak(window.outputMeter) < .02")
    assert page.evaluate(f"{ENGINE}.sound.volume === .75")
    page.evaluate(f"""{ENGINE}.sound.playShot('tank_cannon', .60)""")
    page.wait_for_function("peak(window.outputMeter) > .04", polling=15)
    page.locator("#slider-volume").fill("45")
    page.locator("#slider-music").fill("50")
    assert page.evaluate(f"({ENGINE}.music.volume === .5 && {ENGINE}.sound.volume === .45)")
    page.locator("#toggle-mute").click()
    page.wait_for_function("peak(window.outputMeter) < .001")
    assert page.evaluate(f"{ENGINE}.music.volume === .5 && {ENGINE}.sound.volume === .45")

    # Both saved sliders and the master mute must survive a fresh document.
    page.reload()
    assert page.evaluate(f"{ENGINE}.sound.ctx === null")
    page.locator("#btn-settings").click()
    page.get_by_role("button", name="AUDIO", exact=True).click()
    expect(page.locator("#slider-music")).to_have_value("50")
    expect(page.locator("#slider-volume")).to_have_value("45")
    expect(page.locator("#toggle-mute")).to_have_text("MUTE ALL AUDIO: ON")
    page.locator("#toggle-mute").click()
    page.get_by_role("button", name="GRAPHICS & FPS").click()
    page.locator('#effect-pills [data-effects="reduced"]').click()
    assert page.evaluate(f"{ENGINE}.effects._quality") == "reduced"
    page.locator("#btn-settings-done").click()
    print("PASS gesture unlock, full tracks, shuffle and skip, independent sliders, master mute, and reload", scores)


def modes_and_mixing(page):
    page.wait_for_function(f"{ENGINE}.music.audio?.readyState >= 2")
    page.locator("#btn-open-play").click()
    # A pick lights up first, then the next step slides in and the old one is cleared away.
    page.evaluate("document.querySelector('[data-mode=tdm]').click()")
    assert page.evaluate("document.querySelector('[data-mode=tdm]').classList.contains('active')")
    expect(page.locator("#play-step-multiplayer")).to_be_visible()
    page.wait_for_function("!document.querySelector('.leaving, .is-moving')")
    expect(page.locator("#play-step-mode")).to_be_hidden()
    page.locator("#btn-play-solo").click()
    page.locator("#btn-play").click()
    page.wait_for_function(f"{ENGINE}.music.state === 'combat' && !{ENGINE}.music.loading && {ENGINE}.music.audio?.readyState >= 2")
    page.evaluate(f"""() => {{
      const e = {ENGINE};
      window.trackMeter = e.sound.ctx.createAnalyser();
      e.music.bus.connect(window.trackMeter);
      window.initialTrack = e.music.index;
      window.meterPeak = () => {{
        const data = new Float32Array(trackMeter.fftSize);
        trackMeter.getFloatTimeDomainData(data);
        return data.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
      }};
      e.setPaused(true);
      e.music.setState('combat');
    }}""")
    page.wait_for_function("meterPeak() > .002")

    checked = page.evaluate(f"""() => {{
      const e = {ENGINE};
      const scenes = [];
      for (const [mapId, atmosphere] of [['rolling_hills', 'loam'], ['alpine_peaks', 'snow'],
          ['desert_dunes', 'sand'], ['lagoon_islands', 'coral']]) {{
        for (const modeId of ['ctf', 'tdm', 'conquest']) {{
          e.startMatch({{mapId, modeId, teamSize: 1}});
          e.paused = true;
          if (e.terrain.mapDef.id !== mapId || e.selectedModeId !== modeId ||
              e.sound.ambience.active.style !== atmosphere || e.terrain.structureSites.length < 8) {{
            throw new Error('Incorrect battlefield, mode, structures, or ambience: ' + mapId + '/' + modeId);
          }}
          scenes.push(mapId + '/' + modeId);
        }}
      }}
      const listener = e.camera;
      listener.position.set(0, 20, 0);
      listener.lookAt(0, 20, -1);
      listener.updateMatrixWorld(true);
      const results = [];
      for (const [x, z] of [[20, 0], [-20, 0], [0, -5], [0, -70], [150, 0]]) {{
        e.sound._spatial({{x, y:20, z}}, 120, (...measurement) => results.push(measurement));
      }}
      if (results.length !== 4 || results[0][1] < .7 || results[1][1] > -.7 ||
          Math.abs(results[2][1]) > .01 || results[2][0] <= results[3][0]) {{
        throw new Error('Incorrect stereo position or falloff: ' + JSON.stringify(results));
      }}
      const site = e.terrain.structureSites[0];
      const position = {{x:site.x, y:site.y + 1.7, z:site.z}};
      if (!e.terrain.isSheltered(position) || e.terrain.isSheltered({{...position, y:site.y + 8}})) {{
        throw new Error('Indoor ambience bounds');
      }}
      e.effects.spawnExplosion(e.camera.position.clone().set(2, 20, -8), 6);
      e.effects.update(.08);
      e.renderer.render(e.scene, e.camera);
      if (e.effects._puffMesh.count < 1) throw new Error('No smoke drawn');
      e.effects.setQuality('off');
      e.effects.update(.05);
      if (e.effects._puffMesh.count !== 0) throw new Error('Smoke still drawn with effects off');
      return scenes;
    }}""")
    assert len(checked) == 12
    assert page.evaluate(f"{ENGINE}.music.index === window.initialTrack")
    page.evaluate(f"{ENGINE}.music.audio.currentTime = {ENGINE}.music.audio.duration - .3")
    page.wait_for_function(f"{ENGINE}.music.index !== window.initialTrack")
    page.wait_for_function("meterPeak() > .002")
    page.evaluate(f"{ENGINE}.endMatch('blue')")
    expect(page.locator("#btn-back-menu")).to_be_visible()
    # Blue is the player's team, so the result screen plays a victory track.
    assert page.evaluate(f"{ENGINE}.music.state") == "victory"
    assert page.evaluate(f"!{ENGINE}.music.playlist.includes({ENGINE}.music.currentTrack)")
    page.locator("#btn-back-menu").click()
    expect(page.locator("#menu-overlay")).to_be_visible()
    assert page.evaluate(f"{ENGINE}.music.state") == "menu"
    assert page.evaluate(f"!{ENGINE}.running && !{ENGINE}.player")
    print("PASS all twelve map/mode starts, per-map audio, stereo falloff, shelter detection, pooled smoke, automatic track rotation and menu return")


def audio_and_modes(page):
    audio_settings(page)
    modes_and_mixing(page)


SECTIONS = {"audio_and_modes": audio_and_modes}

if __name__ == "__main__":
    run_suite(SECTIONS, {"width": 840, "height": 630})
