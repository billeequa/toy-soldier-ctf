"""Builds the layered explosions, vehicle loops and reload sequences.

    python scripts/make-sfx.py            # needs numpy, scipy and ffmpeg

Everything is synthesised, with the CC0 recordings already in assets/sfx mixed
in for texture. Seeds are fixed, so a rebuild gives the same sounds.
"""
import os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from scipy.signal import butter, sosfilt, sosfiltfilt, fftconvolve, resample

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'sfx')
rng = np.random.default_rng(7)


def seed(n):
    global rng
    rng = np.random.default_rng(n)


def n_of(sec): return int(round(sec * SR))
def t_of(sec): return np.arange(n_of(sec)) / SR
def noise(sec): return rng.standard_normal(n_of(sec))


def band(x, lo=None, hi=None, order=2):
    if lo and hi: sos = butter(order, [lo, min(hi, SR * .49)], 'bandpass', fs=SR, output='sos')
    elif lo: sos = butter(order, lo, 'highpass', fs=SR, output='sos')
    else: sos = butter(order, min(hi, SR * .49), 'lowpass', fs=SR, output='sos')
    return sosfilt(sos, x, axis=0)


def sweep_lowpass(x, start, end, sec):
    """Lowpass whose cutoff falls exponentially: crossfades a bank of filters."""
    cuts = np.geomspace(start, end, 9)
    t = np.arange(len(x)) / SR
    pos = np.clip(t / sec, 0, 1) * (len(cuts) - 1)
    out = np.zeros_like(x)
    for i, c in enumerate(cuts):
        out += band(x, hi=c) * np.clip(1 - np.abs(pos - i), 0, 1)
    return out


def drive(x, amount): return np.tanh(x * amount) / np.tanh(amount)
def unit(x): return x / (np.max(np.abs(x)) + 1e-9)


def fit(x, n): return x[:n] if len(x) >= n else np.pad(x, (0, n - len(x)))


def add(dst, src, at=0., gain=1.):
    i = n_of(at)
    m = min(len(src), len(dst) - i)
    if m > 0: dst[i:i + m] += src[:m] * gain
    return dst


def recording(name, rate=1., head=.002):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(OUT, name), '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'],
                         capture_output=True, check=True).stdout
    x = unit(np.frombuffer(raw, np.float32).astype(float))
    first = np.argmax(np.abs(x) > .16)
    x = x[max(0, first - n_of(head)):]
    return resample(x, int(len(x) / rate)) if rate != 1 else x


def impulse(sec, dark, echoes):
    """Open ground: a few discrete returns from hills, then a darkening wash."""
    out = np.zeros((n_of(sec), 2))
    t = t_of(sec)
    for ch in range(2):
        out[:, ch] = band(noise(sec), 60, dark) * np.exp(-t * 5.2 / sec) * np.clip(t / .06, 0, 1) * .05
        for _ in range(echoes):
            at = rng.uniform(.05, sec * .55)
            grain = band(noise(.05), 70, dark * .8) * np.hanning(n_of(.05))
            add(out[:, ch], grain, at, .55 * np.exp(-at * 3.4 / sec))
    return out


def wet(x, ir, mix):
    if x.ndim == 1: x = np.stack([x, x], 1)
    tail = np.stack([fftconvolve(x[:, c], ir[:, c])[:len(x)] for c in range(2)], 1)
    level = np.sqrt(np.mean(x ** 2)) / (np.sqrt(np.mean(tail ** 2)) + 1e-9)
    return x + tail * level * mix


def loudness(x):
    """Loudest 200 ms, weighted like hearing at game volume."""
    mono = x if x.ndim == 1 else x.mean(1)
    w = band(band(mono, lo=70), hi=9000) + band(mono, lo=1800) * .5
    size = min(len(w), n_of(.2))
    power = np.convolve(w ** 2, np.ones(size) / size, 'valid')
    return np.sqrt(power.max())


def finish(name, x, level, fade=.12, limit=.94):
    """Match loudness across variants, then keep peaks under a soft ceiling."""
    for _ in range(4):
        x = x * (level / loudness(x))
        x = np.where(np.abs(x) > .6, np.sign(x) * (.6 + (limit - .6) * np.tanh((np.abs(x) - .6) / (limit - .6))), x)
    if fade:
        n = n_of(fade)
        ramp = np.cos(np.linspace(0, np.pi / 2, n)) ** 2
        x[-n:] = x[-n:] * (ramp[:, None] if x.ndim == 2 else ramp)
    write(name, x)


jobs = []


def write(name, x):
    data = np.clip(x, -1, 1).astype(np.float32)
    ch = 1 if x.ndim == 1 else x.shape[1]

    def encode():
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-i', '-',
                        '-c:a', 'libvorbis', '-q:a', '3', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact',
                        os.path.join(OUT, name + '.ogg')], input=data.tobytes(), check=True)
    jobs.append(encode)
    print(f'{name:22} {len(x) / SR:5.2f}s loud {loudness(x):.3f} peak {np.abs(x).max():.2f}')


# ---- explosions -------------------------------------------------------------

def blast(size, sec):
    """size 0 grenade .. 1 heavy howitzer. One recipe, so every blast is related."""
    t = t_of(sec)
    lerp = lambda a, b: a + (b - a) * size
    x = np.zeros(len(t))
    # Shock front: a very short broadband crack.
    crack = band(noise(.09), lo=lerp(900, 420)) * np.exp(-t_of(.09) * lerp(95, 55))
    add(x, unit(crack), 0, lerp(.8, .7))
    # Pressure wave: falls in pitch, driven so small speakers hear its harmonics.
    f = lerp(62, 34) + lerp(95, 74) * np.exp(-t * lerp(17, 9))
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * lerp(7.5, 2.7)) * np.clip(t / .003, 0, 1)
    x += drive(boom, 2.6) * lerp(.72, .95)
    # Fireball: noise that darkens as it expands, torn by slow turbulence.
    tear = 1 + .55 * unit(band(noise(sec), hi=26))
    body = sweep_lowpass(noise(sec), lerp(5200, 3600), lerp(260, 120), lerp(.55, 1.3))
    body = body / np.sqrt(np.mean(body[:n_of(.2)] ** 2)) * np.exp(-t * lerp(6.2, 2.4)) * np.clip(t / .004, 0, 1) * tear
    x += drive(body * .42, 1.7) * lerp(.62, .8)
    # Recorded texture, slowed for the heavier charges.
    for name, gain in (('grenade_blast.ogg', lerp(.5, .16)), ('explosion_close.mp3', lerp(.2, .5))):
        x += fit(recording(name, rng.uniform(.94, 1.05) * lerp(1.06, .74)), len(t)) * gain * np.exp(-t * lerp(3, .9))
    # Second roll as the ground answers.
    roll = band(noise(sec), 26, lerp(150, 95)) * np.clip((t - .08) / .16, 0, 1) * np.exp(-np.maximum(0, t - .2) * lerp(5, 1.75))
    x += unit(roll) * lerp(.16, .46)
    # Earth and splinters coming down.
    for _ in range(int(lerp(16, 90))):
        at = .22 + rng.gamma(2.2, lerp(.12, .33))
        d = rng.uniform(.012, .05)
        lo = rng.uniform(180, 1500)
        grain = band(noise(d), lo, lo * rng.uniform(2, 4)) * np.exp(-t_of(d) * 4 / d)
        add(x, unit(grain), at, rng.uniform(.015, .07) * lerp(.8, 1.35))
    return x


def explosions():
    for name, size, sec, level, count in (('small', .06, 1.7, .30, 3), ('medium', .45, 2.6, .34, 3), ('large', 1., 4.2, .38, 3)):
        for i in range(count):
            seed(100 + i * 17 + int(size * 1000))
            x = blast(size, sec)
            x = wet(x, impulse(min(2.6, .8 + size * 2), 2600, 3 + int(size * 6)), .2 + size * .16)
            finish(f'blast_{name}_{i + 1}', x, level, fade=.35)
    for i in range(3):
        # From a distance the crack is gone: a soft thump, then rolling echoes.
        seed(900 + i)
        sec = 4.4
        x = band(blast(.8, sec), hi=520, order=2)
        x *= np.clip(t_of(sec) / .02, 0, 1)
        x = wet(x, impulse(3.6, 480, 12), 1.05)
        finish(f'blast_far_{i + 1}', band(x, lo=30), .26, fade=.6)
    for i in range(2):
        seed(950 + i)
        # Underwater burst: a dull knock and a column of spray.
        sec = 2.6
        t = t_of(sec)
        x = band(blast(.5, sec), hi=420) * .9
        spray = band(noise(sec), 700, 6500) * np.clip((t - .05) / .12, 0, 1) * np.exp(-np.maximum(0, t - .2) * 2.4)
        fall = band(noise(sec), 1500, 9000) * np.exp(-((t - 1.15) / .42) ** 2)
        x = unit(x) + unit(spray) * .3 + unit(fall) * .16
        finish(f'blast_water_{i + 1}', wet(x, impulse(1.2, 2200, 2), .15), .3, fade=.4)


# ---- guns -------------------------------------------------------------------

def guns():
    for i in range(2):
        seed(40 + i)
        sec = 2.8
        t = t_of(sec)
        # 105 mm: hard high-velocity crack, then the bore emptying.
        x = np.zeros(len(t))
        add(x, unit(band(noise(.05), lo=1100) * np.exp(-t_of(.05) * 120)), 0, .95)
        f = 48 + 150 * np.exp(-t * 26)
        x += drive(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 6.2), 3.2) * .95
        gas = sweep_lowpass(noise(sec), 6500, 240, .42)
        x += drive(gas / np.std(gas[:n_of(.1)]) * np.exp(-t * 7.5) * .5, 2) * .72
        x += fit(recording('cannon.ogg' if i else 'cannon_alt.ogg', .9), len(t)) * .5
        finish(f'tank_gun_{i + 1}', wet(x, impulse(2.2, 2400, 7), .34), .36, fade=.4)
    for i in range(2):
        seed(60 + i)
        sec = 3.6
        t = t_of(sec)
        # 155 mm: slower and much lower, felt more than heard.
        x = np.zeros(len(t))
        add(x, unit(band(noise(.1), 300, 3200) * np.exp(-t_of(.1) * 46)), 0, .7)
        f = 31 + 82 * np.exp(-t * 11)
        x += drive(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 3.1) * np.clip(t / .004, 0, 1), 3) * 1.05
        gas = sweep_lowpass(noise(sec), 2800, 130, .8)
        x += drive(gas / np.std(gas[:n_of(.1)]) * np.exp(-t * 3.8) * .5, 1.8) * .7
        x += fit(recording('cannon.ogg', .66), len(t)) * .45
        finish(f'howitzer_gun_{i + 1}', wet(x, impulse(3, 1500, 10), .42), .38, fade=.6)


# ---- metalwork --------------------------------------------------------------

def struck(f0, sec, bright=1., modes=9, soft=0.):
    """A struck steel part: inharmonic modes, the high ones dying first."""
    t = t_of(sec)
    x = np.zeros(len(t))
    for k in range(modes):
        f = f0 * (1 + k * rng.uniform(.55, .95)) * rng.uniform(.96, 1.05)
        if f > 9500: break
        x += np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t * (4 + k * 2.6) / sec) * bright ** k / (1 + k * .35)
    knock = band(noise(.02), f0 * 1.2, min(9000, f0 * 9)) * np.exp(-t_of(.02) * 260)
    add(x, unit(knock), 0, 1.6 * bright)
    if soft: x = band(x, hi=soft)
    return unit(x)


def thud(f0, sec):
    t = t_of(sec)
    x = np.sin(2 * np.pi * np.cumsum(f0 * (1 + .9 * np.exp(-t * 60))) / SR) * np.exp(-t * 6 / sec)
    add(x, unit(band(noise(.03), 120, 1400) * np.exp(-t_of(.03) * 130)), 0, .6)
    return unit(x)


def slide(sec, lo, hi, grit=26):
    t = t_of(sec)
    x = band(noise(sec), lo, hi)
    x *= (.55 + .45 * np.abs(unit(band(noise(sec), hi=grit)))) * np.sin(np.pi * np.clip(t / sec, 0, 1)) ** .6
    return unit(x)


def clank(name='clank2.wav', rate=1.): return recording(name, rate)


def room(x, mix=.25, hi=2600):
    """Inside a steel turret: short, hard reflections."""
    ir = np.zeros((n_of(.32), 2))
    t = t_of(.32)
    for c in range(2):
        ir[:, c] = band(noise(.32), 160, hi) * np.exp(-t * 17)
        for _ in range(7): ir[n_of(rng.uniform(.004, .03)), c] += rng.uniform(-3, 3)
    return wet(x, ir, mix)


def small_arms():
    # Preserve each recording's attack, shape its body, then add short outdoor returns.
    profiles = [
        ('rifle', 'rifle_snap.ogg', .14, 115, .38),
        ('smg', 'smg.wav', .075, 155, .19),
        ('shotgun', 'shotgun.wav', .21, 83, .48),
        ('sniper', 'sniper.wav', .24, 92, .72),
        ('minigun', 'minigun_shot.wav', .09, 120, .24),
    ]
    for i, (name, source, length, pitch, tail) in enumerate(profiles):
        seed(610 + i)
        t = t_of(length)
        report = fit(recording(source), len(t)) * np.exp(-t * 2 / length)
        add(report, thud(pitch, length), .004, .43)
        report *= np.minimum(1, (length - t) / .016)
        x = np.zeros(n_of(length + tail))
        add(x, report)
        echo = band(report, 160, 1650)
        for lag, gain in ((.16, .22), (.37, .13), (.63, .07)):
            add(x, echo, tail * lag, gain)
        finish(name + '_report', x, .23, fade=.05)


def mechanism(x, at, pitch, gain):
    # A dull structural knock with just a short edge from the metal contact.
    add(x, thud(pitch, .18), at, gain)
    add(x, struck(pitch * 3.6, .095, .55, soft=2300), at + .006, gain * .38)


def reloads():
    seed(300)
    x = np.zeros(n_of(2.55))
    mechanism(x, .06, 106, .45)
    add(x, slide(.42, 110, 1200), .19, .31)
    mechanism(x, .62, 76, .54)
    add(x, slide(.54, 170, 1750, 17), .97, .37)
    mechanism(x, 1.48, 105, .49)
    add(x, slide(.25, 95, 860), 1.82, .35)
    mechanism(x, 2.07, 64, .92)
    mechanism(x, 2.24, 167, .27)
    finish('tank_reload', room(x, .14), .19, fade=.09)

    seed(320)
    x = np.zeros(n_of(6.1))
    add(x, slide(.82, 70, 890, 9), .06, .29)
    mechanism(x, .87, 81, .58)
    add(x, slide(.47, 220, 1350), 1.32, .26)
    mechanism(x, 1.82, 107, .42)
    add(x, slide(.94, 100, 1600, 12), 2.30, .42)
    mechanism(x, 3.24, 68, .78)
    add(x, slide(.52, 250, 1900, 10), 3.79, .22)
    add(x, slide(.66, 80, 950, 13), 4.58, .39)
    mechanism(x, 5.23, 59, .93)
    mechanism(x, 5.64, 135, .35)
    finish('howitzer_reload', wet(x, impulse(.45, 1700, 2), .09), .20, fade=.1)


def hull_hit():
    seed(330)
    x = np.zeros(n_of(1.1))
    add(x, struck(230, 1.05, .8, soft=2600), 0, .8)
    add(x, thud(52, .5), 0, .9)
    add(x, clank('clank1.wav', .6), .01, .4)
    finish('hull_hit', x, .26, fade=.2)


# ---- loops ------------------------------------------------------------------

def loop_noise(n, lo=None, hi=None):
    """Noise that repeats without a seam: shaped in the frequency domain."""
    f = np.fft.rfftfreq(n, 1 / SR)
    spec = (rng.standard_normal(len(f)) + 1j * rng.standard_normal(len(f)))
    if lo: spec *= 1 / np.sqrt(1 + (lo / np.maximum(f, 1e-6)) ** 6)
    if hi: spec *= 1 / np.sqrt(1 + (f / hi) ** 6)
    spec[0] = 0
    return unit(np.fft.irfft(spec, n))


def wrap_add(dst, src, at, gain=1.):
    i = int(round(at * SR))
    idx = (i + np.arange(len(src))) % len(dst)
    np.add.at(dst, idx, src * gain)


def wrap_band(x, lo=None, hi=None):
    """Zero-phase circular filter, so filtering cannot open a seam."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    spec = np.fft.rfft(x)
    if lo: spec *= 1 / np.sqrt(1 + (lo / np.maximum(f, 1e-6)) ** 4)
    if hi: spec *= 1 / np.sqrt(1 + (f / hi) ** 4)
    return np.fft.irfft(spec, len(x))


def engine(rpm, cylinders, cycles, pipe, rough, diesel, bright):
    """Exhaust pulses of a four-stroke: each cylinder fires every other turn, and
    no two are alike. That unevenness is what makes it read as an engine."""
    cycle = 120 / rpm
    x = np.zeros(n_of(cycle * cycles))
    gain = 1 + rng.uniform(-rough, rough, cylinders)
    lag = rng.uniform(-.1, .1, cylinders) * cycle / cylinders
    for c in range(cycles):
        for k in range(cylinders):
            at = (c + k / cylinders) * cycle + lag[k] + rng.normal(0, .0005)
            d = .05
            t = t_of(d)
            f = pipe * rng.uniform(.97, 1.03)
            pulse = np.sin(2 * np.pi * f * t) * np.exp(-t * 62) + .5 * np.sin(2 * np.pi * f * 2.13 * t) * np.exp(-t * 95)
            pulse += .34 * band(rng.standard_normal(len(t)), 180, bright) * np.exp(-t * 130)
            wrap_add(x, pulse, at, gain[k] * rng.uniform(.88, 1.1))
            if diesel:  # injection knock
                tick = band(rng.standard_normal(n_of(.008)), 1400, 5200) * np.exp(-t_of(.008) * 700)
                wrap_add(x, unit(tick), at + .001, .16 * diesel * gain[k])
    return x / np.std(x)


def level_loop(name, x, level):
    x = x / np.sqrt(np.mean(wrap_band(x, 70, 9000) ** 2)) * level
    x = np.tanh(x * 1.1) / 1.1
    write(name, x)


def tracks():
    seed(520)
    sec = 4.8
    n = n_of(sec)
    # Two belts move together with slightly different slack over the rollers.
    x = loop_noise(n, 44, 230) * .75 + loop_noise(n, 240, 1080) * .22
    for offset, weight in ((0, .85), (.027, .57)):
        for i in range(72):
            at = i * sec / 72 + offset + rng.uniform(-.005, .005)
            load = weight * rng.uniform(.52, 1)
            wrap_add(x, thud(rng.uniform(82, 118), .078), at, .54 * load)
            wrap_add(x, slide(.045, 320, 1850), at + .008, .32 * load)
            if i % 4 == 1:
                wrap_add(x, struck(rng.uniform(210, 345), .09, .62), at, .54 * load)
    level_loop('tank_tracks', wrap_band(x, 46, 3300), .145)


def loops():
    seed(500)
    x = engine(720, 12, 11, 58, .34, 1, 1500)
    n = len(x)
    x = drive(x * .5, 1.4) + loop_noise(n, 25, 120) * .5 + loop_noise(n, 300, 1500) * .16
    level_loop('tank_idle', wrap_band(x, 28, 5200), .17)

    seed(510)
    x = engine(1900, 12, 32, 88, .22, .7, 2400)
    n = len(x)
    t = np.arange(n) / SR
    whole = lambda f: round(f * n / SR) * SR / n             # an exact number of turns per loop
    turbo = sum(np.sin(2 * np.pi * whole(f) * t + p) * g for f, p, g in ((1710, 0, .05), (1722, 1, .04), (3420, 2, .02)))
    x = drive(x * .62, 1.8) + turbo + loop_noise(n, 30, 160) * .55 + loop_noise(n, 500, 3200) * .22
    level_loop('tank_drive', wrap_band(x, 30, 6500), .2)

    tracks()

    seed(530)
    sec = 1.5
    n = n_of(sec)
    t = np.arange(n) / SR
    x = sum(np.sin(2 * np.pi * round(f * sec) / sec * t + p) * g for f, p, g in ((212, 0, .6), (424, 1, .4), (636, .4, .22), (1484, 2, .2), (1490, 0, .14)))
    x = x * (1 + .2 * np.sin(2 * np.pi * 21 / sec * t)) + loop_noise(n, 350, 2400) * .5
    level_loop('turret_drive', x, .1)

    seed(540)
    # Two broad blades at 324 rpm. Each passing blade throws a hard pressure
    # pulse forward; between them the wash breathes.
    beats = 22
    period = 60 / 324 / 2
    sec = beats * period
    x = np.zeros(n_of(sec))
    n = len(x)
    t = np.arange(n) / SR
    for i in range(beats):
        blade = i % 2
        d = .085
        u = t_of(d)
        f = (74 if blade else 80) * (1 + .5 * np.exp(-u * 70))
        slap = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-u * 40) * np.clip(u / .0015, 0, 1)
        slap += .5 * band(rng.standard_normal(len(u)), 160, 1500) * np.exp(-u * 85)
        wrap_add(x, drive(slap, 2.2), i * period + (.0025 if blade else 0), 1 if blade else .9)
    phase = (t % period) / period
    wash = loop_noise(n, 90, 900) * (.28 + .72 * np.exp(-phase * 3.4))
    air = loop_noise(n, 900, 5200) * (.2 + .8 * np.exp(-phase * 5))
    x = x / np.std(x) + wash * 2.3 + air * .55
    level_loop('heli_rotor', wrap_band(x, 26, 6000), .24)

    seed(550)
    sec = 2.
    n = n_of(sec)
    t = np.arange(n) / SR
    tone = lambda f, g, w=0: np.sin(2 * np.pi * round(f * sec) / sec * t + w * np.sin(2 * np.pi * 2 / sec * t)) * g
    tail = sum(tone(55.5 * k, 1 / k ** .8) for k in range(1, 12))              # tail rotor buzz
    gear = tone(1130, .3, 1) + tone(1138, .25) + tone(2262, .16)
    whine = tone(3960, .16, 2) + tone(4010, .12) + tone(6210, .06, 1)
    x = tail * .5 + gear + whine + loop_noise(n, 1400, 7600) * 1.1 + loop_noise(n, 200, 900) * .7
    level_loop('heli_turbine', x, .13)

    seed(560)
    x = engine(1500, 8, 20, 105, .2, 0, 2600)
    n = len(x)
    x = drive(x * .6, 1.6) + loop_noise(n, 60, 500) * .5 + loop_noise(n, 1200, 4200) * .14
    level_loop('engine_light', wrap_band(x, 40, 6000), .16)

    seed(570)
    sec = 2.4
    n = n_of(sec)
    t = np.arange(n) / SR
    swell = .6 + .4 * np.sin(2 * np.pi * 2 / sec * t) * np.sin(2 * np.pi * 3 / sec * t)
    level_loop('hull_wash', loop_noise(n, 260, 3800) * swell + loop_noise(n, 60, 300) * .5, .13)

    seed(580)
    sec = 2.
    n = n_of(sec)
    t = np.arange(n) / SR
    x = np.zeros(n)
    for m in range(4):                                       # four motors, never quite in step
        f = round((196 + m * 5.5) * sec) / sec
        wobble = 1.6 * np.sin(2 * np.pi * (m + 1) / sec * t + m)
        for k in range(1, 15): x += np.sin(k * (2 * np.pi * f * t + wobble) + m * k) / k ** .75 * (1.5 if k % 3 == 0 else 1)
    x = x / np.std(x) + loop_noise(n, 1800, 8000) * 1.1
    level_loop('quad_motors', wrap_band(x, 170, 8500), .13)

    seed(590)
    x = engine(6400, 2, 210, 176, .24, 0, 3800)               # small two-cylinder pusher
    n = len(x)
    x = drive(x * .7, 2.2) + loop_noise(n, 500, 3500) * .4
    level_loop('delta_motor', wrap_band(x, 80, 6500), .16)


if __name__ == '__main__':
    explosions(); guns(); small_arms(); reloads(); hull_hit(); loops()
    with ThreadPoolExecutor(8) as pool: list(pool.map(lambda j: j(), jobs))
    size = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
    print(f'assets/sfx is {size / 1e6:.2f} MB')
