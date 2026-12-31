// Continuous engines, rotors, tracks and motors. Each machine near the camera
// holds a small set of looping layers. Their pitch and level follow what the
// machine is doing, so this reads simulation state and never changes it. That
// also lets network clients hear vehicles without any extra traffic.
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const VOICES = 10;

const KINDS = {
  tank: { range: 230, near: 13, layers: ['tank_idle', 'tank_drive', 'tank_tracks', 'turret_drive'] },
  helicopter: { range: 700, near: 44, layers: ['heli_rotor', 'heli_turbine'] },
  jeep: { range: 130, near: 8, layers: ['engine_light'] },
  aa_truck: { range: 150, near: 9, layers: ['engine_light'] },
  gunboat: { range: 190, near: 11, layers: ['engine_light', 'hull_wash'] },
  drone: { range: 95, near: 5, layers: ['quad_motors'] },
  delta: { range: 300, near: 10, layers: ['delta_motor'] },
};
// Rounds are heard going in at the end of the reload, however long that is.
const RELOAD = { tank: 2.55, howitzer: 6.15 };

/** Automatic gearbox: revs climb through each gear and drop on the change. */
function gearbox(state, fraction, load, dt, gears) {
  const target = fraction < .02 ? 0 : (() => {
    const place = Math.min(gears - .001, fraction * gears), gear = Math.floor(place);
    return .3 + (place - gear) * .5 + load * .2;
  })();
  state.rpm += (clamp(target) - state.rpm) * -Math.expm1(-(target > state.rpm ? 3.6 : 2.6) * dt);
  return state.rpm;
}

export class VehicleAudio {
  constructor(sound) {
    this.sound = sound;
    this.voices = new Map();
    this.reloads = new Map();
  }

  update(dt, engine, active) {
    const { sound } = this, { ctx, listener } = sound;
    if (!ctx || !listener) return;
    if (!active) { this.release(); return; }
    sound.waterLevel = engine.terrain.getWaterLevel() ?? -Infinity;
    const near = [];
    const consider = (source, kind) => {
      const distance = listener.position.distanceTo(source.position);
      if (distance < KINDS[kind].range) near.push({ source, kind, distance, weight: distance / KINDS[kind].range });
    };
    for (const v of engine.vehicles) {
      if (v.alive || v.falling) consider(v, v.type);
      if (v.type === 'tank') this.watchReload(v, v.alive ? v.cannonCooldown : 0, 'tank', engine);
    }
    for (const d of engine.drones.drones) if (d.alive) consider(d, d.kind === 'delta_kamikaze' ? 'delta' : 'drone');
    for (const s of engine.artillery.stations) this.watchReload(s, s.cooldown, 'howitzer', engine);
    near.sort((a, b) => a.weight - b.weight);
    near.length = Math.min(near.length, VOICES);
    const kept = new Set();
    for (const entry of near) {
      kept.add(entry.source);
      let voice = this.voices.get(entry.source);
      if (!voice) {
        if (!KINDS[entry.kind].layers.every(name => sound.samples[name])) continue;
        this.voices.set(entry.source, voice = this.open(entry.kind));
      }
      this.drive(voice, entry, engine, dt);
    }
    for (const [source, voice] of this.voices) if (!kept.has(source)) { this.close(voice); this.voices.delete(source); }
  }

  open(kind) {
    const { ctx, samples, loopBus } = this.sound;
    const output = ctx.createGain(), filter = ctx.createBiquadFilter(), panner = ctx.createStereoPanner();
    output.gain.value = 0;
    filter.type = 'lowpass';
    filter.connect(output).connect(panner).connect(loopBus);
    const layers = {};
    for (const name of KINDS[kind].layers) {
      const source = ctx.createBufferSource(), gain = ctx.createGain();
      source.buffer = samples[name];
      source.loop = true;
      gain.gain.value = 0;
      source.connect(gain).connect(filter);
      // Two tanks side by side must not play the same cycle in step.
      source.start(ctx.currentTime, Math.random() * source.buffer.duration);
      layers[name] = { source, gain, trim: .97 + Math.random() * .06 };
    }
    return {
      kind, output, filter, panner, layers, rpm: 0, speed: 0, power: 0, turret: null,
      sputterTimer: 0.35 + Math.random() * 0.4, sputterDur: 0, sputterDepth: 0, sputtering: false,
    };
  }

  close(voice) {
    const now = this.sound.ctx.currentTime;
    voice.output.gain.setTargetAtTime(0, now, .09);
    for (const { source } of Object.values(voice.layers)) source.stop(now + .6);
    // Drop the graph once the fade has finished.
    Object.values(voice.layers)[0].source.onended = () => voice.panner.disconnect();
  }

  release() {
    for (const voice of this.voices.values()) this.close(voice);
    this.voices.clear();
    for (const state of this.reloads.values()) state.playing?.stop();
    this.reloads.clear();
  }

  drive(voice, { source: v, kind, distance }, engine, dt) {
    const { ctx, listener, waterLevel } = this.sound, now = ctx.currentTime, spec = KINDS[kind];
    const player = engine.player, own = v === player?.vehicle && !player.activeDrone;
    const { position } = listener, e = listener.matrixWorld.elements;
    const x = v.position.x - position.x, y = v.position.y - position.y, z = v.position.z - position.z;
    const d = Math.max(own ? spec.near : 1, distance);
    const side = own ? 0 : (e[0] * x + e[1] * y + e[2] * z) / Math.max(spec.near, distance);
    const fall = 1 / (1 + (d / spec.near) ** 1.35 * .5) * clamp((spec.range - d) / (spec.range * .3));
    // Pitch rises on approach and drops as it goes past.
    const { velocity } = v;
    const closing = own || !velocity ? 0 : -(velocity.x * x + velocity.y * y + velocity.z * z) / Math.max(4, distance);
    const doppler = 343 / (343 - clamp(closing, -90, 90));
    const speed = Math.abs(v.speed ?? Math.hypot(velocity?.x ?? 0, velocity?.z ?? 0));
    const push = clamp((speed - voice.speed) / Math.max(dt, .004) / 3, -1, 1);
    voice.speed += (speed - voice.speed) * -Math.expm1(-6 * dt);
    const crewed = Boolean(v.occupants?.some(Boolean));
    let level = own ? .8 : 1, muffle = clamp(16000 / (1 + d * .028), 420, 16000);
    // Vehicles below 35% HP sputter, misfire, and stumble audibly!
    const hpRatio = v.maxHp > 0 ? v.hp / v.maxHp : 1;
    const critical = Boolean(v.alive && hpRatio < 0.35 && kind !== 'drone' && kind !== 'delta');
    const engineActive = kind === 'helicopter' ? (v.rotorSpeed ?? 0) > 4 : (crewed && !v.stalled);
    let sputterGain = 1, sputterRate = 1;
    if (critical && engineActive) {
      const severity = clamp((0.35 - hpRatio) / 0.35);
      voice.sputtering = true;
      if (voice.sputterDur > 0) {
        voice.sputterDur = Math.max(0, voice.sputterDur - dt);
        sputterGain = 1 - voice.sputterDepth;
        sputterRate = 1 - voice.sputterDepth * (kind === 'helicopter' ? 0.24 : 0.36);
        muffle = Math.min(muffle, kind === 'helicopter' ? 1600 : 1200);
      } else {
        voice.sputterTimer -= dt;
        if (voice.sputterTimer <= 0) {
          voice.sputterDur = 0.08 + Math.random() * (0.10 + severity * 0.13);
          voice.sputterDepth = 0.36 + severity * 0.34;
          voice.sputterTimer = 0.22 + Math.random() * (0.76 - severity * 0.46);
          this.sound.playEngineSputter?.(v.position, severity, own, kind === 'helicopter');
        }
      }
    } else {
      voice.sputtering = false;
      voice.sputterDur = 0;
    }
    const layer = (name, gain, rate, affectedBySputter = false) => {
      const { source, gain: node, trim } = voice.layers[name];
      const g = affectedBySputter ? gain * sputterGain : gain;
      const r = affectedBySputter ? rate * sputterRate : rate;
      node.gain.setTargetAtTime(g, now, affectedBySputter && voice.sputterDur > 0 ? .025 : .06);
      source.playbackRate.setTargetAtTime(clamp(r * doppler * trim, .3, 2.4), now, affectedBySputter && voice.sputterDur > 0 ? .03 : .06);
    };

    if (kind === 'tank') {
      const running = v.occupants[0] && !v.stalled;
      voice.power += ((running ? 1 : 0) - voice.power) * -Math.expm1(-(running ? 2.6 : 3.4) * dt);
      const swing = voice.yaw === undefined ? 0 : Math.atan2(Math.sin(v.yaw - voice.yaw), Math.cos(v.yaw - voice.yaw));
      voice.yaw = v.yaw;
      voice.turn = (voice.turn ?? 0) + (Math.abs(swing) / Math.max(dt, .004) - (voice.turn ?? 0)) * -Math.expm1(-8 * dt);
      const turning = clamp(voice.turn / 1.6);
      const rpm = gearbox(voice, clamp(Math.max(speed / 14, turning * .34)), clamp(push), dt, 4), p = voice.power;
      layer('tank_idle', p * (1 - rpm * .75) * .95, (.55 + p * .45) * (1 + rpm * .7), true);
      layer('tank_drive', p * clamp(rpm * 1.5) * (.55 + rpm * .5), .58 + rpm * .62, true);
      const roll = clamp(Math.max(speed / 9, turning * .55));
      layer('tank_tracks', Math.sqrt(roll) * .82 * (v.grounded === false ? .2 : 1), .5 + roll * .62);
      const last = voice.turret ?? v.turretYaw, step = Math.atan2(Math.sin(v.turretYaw - last), Math.cos(v.turretYaw - last));
      voice.turret = v.turretYaw;
      const slew = clamp(Math.abs(step) / Math.max(dt, .004) / 1.1);
      layer('turret_drive', running || slew > .02 ? slew * (own ? .75 : .35) : 0, .7 + slew * .4);
    } else if (kind === 'helicopter') {
      const spin = clamp((v.rotorSpeed ?? 0) / 25, 0, 1.15);
      const airspeed = Math.hypot(velocity.x, velocity.z);
      // Blades slap hardest in a descent, at speed, and to anyone out in front.
      const slap = .72 + clamp(airspeed / 45) * .28 + clamp(-velocity.y / 9) * .25;
      layer('heli_rotor', spin ** 1.4 * slap * 1.6, .32 + spin * .68, true);
      layer('heli_turbine', spin ** 1.2 * .72 / (1 + d * .012), .45 + spin * .55, true);
      // The cabin keeps the hiss out and lets the beat through.
      if (own) { muffle = v.isScopedGunnerActive?.() ? 1100 : 2600; level = .95; }
    } else if (kind === 'gunboat') {
      const rpm = gearbox(voice, clamp(speed / 16), clamp(push), dt, 1);
      layer('engine_light', crewed ? .8 : 0, .42 + rpm * .42, true);
      layer('hull_wash', clamp(speed / 12) * .95, .75 + clamp(speed / 16) * .4);
    } else if (kind === 'drone') {
      const work = clamp(speed / 22);
      layer('quad_motors', .85, (v.kind === 'spotter' ? .66 : v.kind === 'hex_fpv' ? .8 : 1) * (.92 + work * .28));
    } else if (kind === 'delta') {
      layer('delta_motor', 1, .9 + clamp(speed / 60) * .2);
    } else {
      const running = v.occupants[0] && !v.stalled;
      const rpm = gearbox(voice, clamp(speed / 24), clamp(push), dt, 4), truck = kind === 'aa_truck';
      layer('engine_light', running ? .5 + rpm * .5 : 0, (truck ? .42 : .52) + rpm * (truck ? .62 : .85), true);
    }
    if (v.position.y + 1.4 < waterLevel || position.y < waterLevel) muffle = Math.min(muffle, 480);
    voice.output.gain.setTargetAtTime(level * fall, now, .07);
    voice.filter.frequency.setTargetAtTime(muffle, now, .08);
    voice.panner.pan.setTargetAtTime(clamp(side, -.85, .85), now, .05);
  }

  watchReload(source, cooldown, kind, engine) {
    let state = this.reloads.get(source);
    if (!state) this.reloads.set(source, state = { last: cooldown, playing: null });
    const start = RELOAD[kind], { last } = state;
    state.last = cooldown;
    if (cooldown <= 0) {
      // A destroyed tank stops loading at once.
      if (last > .3) state.playing?.stop();
      return;
    }
    // Fires on the frame the remaining time passes the length of the recording.
    if (cooldown > start || (last > 0 && last <= start && cooldown <= last)) return;
    const { sound } = this, player = engine.player;
    const own = kind === 'tank' ? source.occupants[0] === player && player : source.operator === player && player;
    const range = kind === 'tank' ? 46 : 85;
    state.playing = (own ? sound.playReloadCycle(kind, 1, null)
      : sound._spatial(source.position, range, (gain, pan, distance) => sound.playReloadCycle(kind, gain * .8, pan, distance))) || null;
  }
}
