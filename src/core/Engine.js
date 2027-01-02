import { InfantryBatches } from '../world/InfantryBatches.js';
import { updateDetail } from '../world/FieldFigures.js';
import * as THREE from '#three';
import { FrameGovernor } from './FrameGovernor.js';
import { InputManager } from './InputManager.js';
import { SoundFX } from '../audio/SoundFX.js';
import { MusicPlayer } from '../audio/MusicPlayer.js';
import { EffectsManager } from '../world/Effects.js';
import { getMap } from '../registries/maps.js';
import { HUD } from '../ui/HUD.js';
import { BattlefieldMap } from '../ui/BattlefieldMap.js';
import { TacticalDeployment } from '../ui/TacticalDeployment.js';
import { HangarLoadout } from '../ui/HangarLoadout.js';
import { mineLampLight } from '../world/MineLights.js';
import { PilotShackUI } from '../ui/PilotShackUI.js';
import { PostPipeline } from '../world/PostPipeline.js';
import { warmUp } from '../world/Warmup.js';
import { installSurfaceDetail, setSurfaceQuality } from '../world/SurfaceDetail.js';
import { surfaceUniforms } from '../world/SurfaceFinish.js';
import { useDepthShadows } from '../world/SunShadows.js';
import { cloudDepth } from '../world/Landscape.js';
import { MatchSimulation } from './MatchSimulation.js';
import { Spectator } from './Spectator.js';

installSurfaceDetail();

const FPV_RENDER_SCALE = 0.5;
const FLIR_RENDER_SCALE = 0.88;

export class GameEngine extends MatchSimulation {
  constructor(canvas, callbacks = {}) {
    super({
      camera: new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.18, 580),
      input: new InputManager(canvas),
      callbacks,
      headless: false,
    });
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this._nativePixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this._currentPixelRatio = this._nativePixelRatio;
    this.renderer.setPixelRatio(this._nativePixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.16;

    // Report the whole frame, including shadow and full-screen passes.
    this.renderer.info.autoReset = false;
    this.post = new PostPipeline(this.renderer);
    this.governor = new FrameGovernor(this.renderer.getContext());
    // Without float render targets — or on CPU software renderers like SwiftShader —
    // draw straight to the canvas instead of running 4x MSAA HDR + SSAO + bloom passes.
    const { extensions } = this.renderer;
    const gl = this.renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuName = String((debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '');
    const isSoftwareGpu = /swiftshader|llvmpipe|software|mesa offscreen|basic render/i.test(gpuName);
    this._canPostProcess = !isSoftwareGpu && (extensions.has('EXT_color_buffer_float') || extensions.has('EXT_color_buffer_half_float'));

    this.sound = new SoundFX();
    this._audioListener = new THREE.Object3D();
    this.sound.listener = this.camera;
    this.music = new MusicPlayer(this.sound);
    this.hud = new HUD();
    this.battlefieldMap = new BattlefieldMap(this);
    this.battlefieldMapOpen = false;
    this.deploymentUI = new TacticalDeployment(this);
    this.spectator = new Spectator(this);
    this.hangarUI = new HangarLoadout(this);
    this.pilotShackUI = new PilotShackUI(this);

    this.hemiLight = null;
    this.sunLight = null;
    this._pmrem = new THREE.PMREMGenerator(this.renderer);
    this._envTarget = null;
    this._envCache = new Map();
    this._previewCache = new Map();
    this._previewSwoop = 0;
    this._lightningFlash = 0;
    this._nextLightning = 9;
    this._pendingThunder = -1;
    this._baseSunIntensity = 1.65;
    this._baseHemiIntensity = 0.98;
    this._baseFogColor = new THREE.Color(0xbfdde1);
    this._lightningColor = new THREE.Color(0xdbeeff);
    this._shadowFrameSkip = 1;
    this._frameCounter = 0;
    this._fpsFrames = 0;
    this._fpsAccumMs = 0;
    this._fpsLastReport = performance.now();
    this._lastRenderTime = performance.now();
    this._nextRenderTime = null;
    this._tickGap = 0;
    this._setupLighting();

    this.loadMap(this.selectedMapId);
    this.infantryBatches = new InfantryBatches(this.scene);
    this.scene.onBeforeRender = (renderer, scene, camera) => {
      this.infantryBatches.update(this.soldiers, camera, this._shadowCentre(), this._thermalView && this._thermalMaterial);
    };
    this.effects = new EffectsManager(this.scene);
    this.effects.setAtmosphere(this.terrain);

    this._lastTime = performance.now();
    this._previewAngle = 0;

    // Three restores the WebGL state first. Regenerate render-target contents
    // (reflections and shadows) that have no surviving CPU-side copy.
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      this._graphicsLost = true;
      this.input._onBlur();
      if (this.running && !this.paused && !this.matchEnded) this.setPaused(true);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this._graphicsLost = false;
      this._lastTime = this._lastRenderTime = performance.now();
      this._updateEnvironmentMap(this.terrain.mapDef);
      this.renderer.shadowMap.needsUpdate = true;
      this._onResize();
    });
    window.addEventListener('resize', () => this._onResize());
    this._onResize();
    document.addEventListener('pointerlockchange', () => {
      if (!this.input.isPointerLocked && this.spectator.leftMap) this.spectator.returnToMap();
      if (!this.input.isPointerLocked && this.running && !this.paused && !this.shopOpen && !this.deployment && !this.loadoutHelicopter && !this.pilotShackOpen && !this.battlefieldMapOpen && !this.matchEnded) {
        this.setPaused(true);
      }
    });

    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  // Build the normal client world once per remote match. The remote session
  // then applies authoritative state; the local world tick is disabled.
  startReplica(options) {
    const remote = this.remote;
    this.remote = null;
    const lock = this.input.requestPointerLock;
    this.input.requestPointerLock = () => {};
    try {
      super.startMatch(options);
      this.loot.clear(); // The host snapshot supplies the foxhole boxes.
    }
    finally { this.input.requestPointerLock = lock; this.remote = remote; }
    this.input.exitPointerLock();
    this.input.pointerLockEnabled = false;
    this.deploymentUI.close();
    this.deployment = null;
    this.paused = true;
    this.callbacks.onPauseChange?.(true);
  }

  updateReplicaUI(state) {
    const wasDeployment = Boolean(this.deployment);
    this.deployment = state.deployment;
    if (this.deployment && !this.paused) {
      if (!this.spectator.leftMap) {
        if (!wasDeployment || this.deploymentUI.overlay.classList.contains('hidden')) this.deploymentUI.open(this.mode.getDeploymentState(this.player.team));
        this.input.pointerLockEnabled = false;
        this.input.exitPointerLock();
      }
    } else if (wasDeployment && !this.deployment) {
      this.deploymentUI.close();
      if (!this.paused) { this.input.pointerLockEnabled = true; this.input.requestPointerLock(); }
    }
    const wasShop = this.shopOpen;
    this.shopOpen = state.shopOpen;
    if (this.shopOpen && !this.paused) {
      const signature = JSON.stringify([this.player.points, this.player.activeWeaponId, [...this.player.unlockedWeapons], this.player.hp, this.player.shield, this.player.grenades, this.player.fpvDrones, this.player.hexDrones, this.player.manpadsAmmo, this.player.hasThermalGoggles]);
      if (signature !== this._remoteShopSignature || !wasShop) { this.hud.renderShop(this); this._remoteShopSignature = signature; }
      this.input.pointerLockEnabled = false; this.input.exitPointerLock();
    }
    if (wasShop !== this.shopOpen) {
      this.callbacks.onShopChange?.(this.shopOpen && !this.paused);
      if (!this.shopOpen && !this.paused && !this.deployment) { this.input.pointerLockEnabled = true; this.input.requestPointerLock(); }
    }
    const nextHeli = this.vehicles.find(v => v.id === state.loadout) ?? null;
    if (nextHeli !== this.loadoutHelicopter) {
      this.loadoutHelicopter = nextHeli;
      if (nextHeli && !this.paused) {
        this.hangarUI.open(nextHeli); this.input.pointerLockEnabled = false; this.input.exitPointerLock();
      } else {
        this.hangarUI.close();
        if (!this.paused && !this.deployment && !this.shopOpen) { this.input.pointerLockEnabled = true; this.input.requestPointerLock(); }
      }
    }
  }

  setPaused(paused) {
    if (!this.remote) return super.setPaused(paused);
    if (!this.running || this.paused === paused) return;
    this.paused = paused;
    this.remote.neutral();
    if (paused) {
      this.setBattlefieldMapOpen(false, false);
      this.deploymentUI.close(); this.hangarUI.close();
      this.callbacks.onShopChange?.(false);
      this.input.pointerLockEnabled = false; this.input.exitPointerLock();
    } else if (this.deployment) this.deploymentUI.open(this.mode.getDeploymentState(this.player.team));
    else if (this.shopOpen) { this.hud.renderShop(this); this.callbacks.onShopChange?.(true); }
    else if (this.loadoutHelicopter) this.hangarUI.open(this.loadoutHelicopter);
    else { this.input.pointerLockEnabled = true; this.input.requestPointerLock(); }
    this.callbacks.onPauseChange?.(paused);
  }

  toggleShop(open = null) {
    if (!this.remote) return super.toggleShop(open);
    this.remote.action('shop', { open: open ?? !this.shopOpen });
  }
  selectDeploymentSite(site) {
    if (!this.remote) return super.selectDeploymentSite(site);
    this.remote.action('selectDeployment', { site });
  }
  deployPlayer() {
    if (!this.remote) return super.deployPlayer();
    this.remote.action('deploy');
  }
  applyHangarLoadout(ids) {
    if (!this.remote) return super.applyHangarLoadout(ids);
    this.remote.action('loadout', { ids });
  }
  closeHangarLoadout(restoreInput = true) {
    if (!this.remote) return super.closeHangarLoadout(restoreInput);
    this.remote.action('closeLoadout');
  }
  _clearMatch() {
    this.infantryBatches?.clear();
    this.spectator?.reset();
    super._clearMatch();
  }

  returnToMenu() {
    if (this.remote) return this.remote.close();
    super.returnToMenu();
  }
  step(dt) {
    this.spectator.readInput(dt);
    let stepped = true;
    if (this.remote) this.remote.frame(dt);
    else stepped = super.step(dt);
    this.spectator.update(dt);
    return stepped;
  }

  applySettings(partial = {}) {
    const previousCap = this.settings.targetFps;
    Object.assign(this.settings, partial);
    const s = this.settings;
    if (s.targetFps !== previousCap) this._nextRenderTime = null;

    // Controls & Camera
    this.cameraRig.lookSensMult = s.lookSensitivity;
    this.cameraRig.adsSensMult = s.adsSensitivity;
    this.cameraRig.baseFov = s.fov;
    this.cameraRig.invertY = Boolean(s.invertY);
    this.cameraRig.shakeScale = s.shakeScale;

    // Audio
    this.sound.setMuted(s.muted);
    this.sound.setVolume(s.volume);
    this.music.setVolume(s.musicVolume);

    // Resolution / Render Scale
    this._updateRenderScale();

    setSurfaceQuality({ low: 0, medium: 1, high: 2 }[s.materialDetail] ?? 2,
      [this.scene, ...[...this._previewCache.values()].map(terrain => terrain.group)]);

    // Shadow Quality (Huge GPU FPS lever!)
    this._applyShadowQuality(s.shadowQuality);

    // Draw Distance / Fog & Foliage
    this._applyDrawDistance(s.drawDistance);
    if (this.terrain) this.terrain.setFoliageDensity(s.foliageDensity);
    this.effects.setQuality(s.effectQuality);

    // HUD & Crosshair
    this.hud.applySettings(s);
    this.remote?.updateControls();
  }

  _applyShadowQuality(quality) {
    if (!this.sunLight) return;
    if (quality === 'off') {
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.renderer.shadowMap.autoUpdate = false;
      this._shadowFrameSkip = 1;
      return;
    }

    const size = quality === 'low' ? 512 : quality === 'medium' ? 2048 : 3072;
    this._shadowFrameSkip = quality === 'low' ? 6 : quality === 'medium' ? 4 : 2;
    this.renderer.shadowMap.type = quality === 'low' ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.enabled = true;
    this.sunLight.castShadow = true;
    this.renderer.shadowMap.autoUpdate = this._shadowFrameSkip === 1;

    if (this.sunLight.shadow.mapSize.width !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  _applyDrawDistance(level) {
    const atmo = this.terrain?.atmosphere;
    const def = getMap(this.selectedMapId);
    const mult = level === 'short' ? 0.58 : level === 'medium' ? 0.78 : level === 'ultra' ? 1.32 : 1.0;
    const newFar = Math.round(580 * mult * (def.scale ?? 1));
    if (Math.abs(this.camera.far - newFar) > 1) {
      this.camera.far = newFar;
      this.camera.updateProjectionMatrix();
    }
    const baseNear = atmo?.fogNear ?? def?.fogNear ?? 155;
    const baseFar = atmo?.fogFar ?? def?.fogFar ?? 415;
    if (this.scene.fog) {
      this.scene.fog.near = Math.round(baseNear * mult);
      this.scene.fog.far = Math.round(baseFar * mult);
    }
  }

  _setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3b6930, 0.98);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4d6, 1.65);
    this.sunLight.position.set(115, 180, 75);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 490;
    const d = 215;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight, this.sunLight.target);
    this._sunOffset = new THREE.Vector3();
    this.sunLight.shadow.radius = 1.6;
    useDepthShadows(this.renderer, this.sunLight);

    // Soft opposing light keeps uniforms readable on the shaded side of a ridge.
    this.fillLight = new THREE.DirectionalLight(0xc1cdd1, 0.38);
    this.scene.add(this.fillLight);
  }

  loadMap(mapId, modeId, atmoOptions) {
    const timeOfDay = atmoOptions?.timeOfDay ?? this.selectedTimeOfDay;
    const weather = atmoOptions?.weather ?? this.selectedWeather;
    const conquest = modeId === 'conquest';
    const isPreview = modeId === undefined && !this.running;
    const cacheKey = `${mapId}|${conquest ? 1 : 0}|${timeOfDay}|${weather}`;

    if (this.terrain && this.terrain._cacheKey === cacheKey && !this.terrain._dirty) {
      this.selectedMapId = mapId;
      this.selectedTimeOfDay = timeOfDay;
      this.selectedWeather = weather;
      if (!isPreview) this.terrain._dirty = true;
      this._previewSwoop = 1;
    } else {
      // Park pristine preview terrain in cache so switching back between maps is near-instant!
      if (this.terrain && this.terrain._cacheKey && !this.terrain._dirty) {
        this.scene.remove(this.terrain.group);
        if (this._previewCache.size >= 6) {
          const oldestKey = this._previewCache.keys().next().value;
          this._previewCache.get(oldestKey)?.dispose();
          this._previewCache.delete(oldestKey);
        }
        this._previewCache.set(this.terrain._cacheKey, this.terrain);
        this.terrain = null;
      }

      const cached = this._previewCache.get(cacheKey);
      if (cached) {
        this._previewCache.delete(cacheKey);
        if (this.terrain) this.terrain.dispose();
        this.selectedMapId = mapId;
        this.selectedTimeOfDay = timeOfDay;
        this.selectedWeather = weather;
        this.terrain = cached;
        this.scene.add(this.terrain.group);
        if (!isPreview) this.terrain._dirty = true;
      } else {
        super.loadMap(mapId, modeId, atmoOptions);
        this.terrain._cacheKey = cacheKey;
        this.terrain._dirty = !isPreview;
      }
      this._previewSwoop = 1;
    }
    const def = getMap(mapId);
    const atmo = this.terrain.atmosphere;

    this._baseFogColor.setHex(atmo.fogColor);
    surfaceUniforms.surfaceWet.value = atmo.weatherKind === 'rain' && !def.underground ? Math.min(1, atmo.weatherIntensity * .62) : 0;
    surfaceUniforms.surfaceDust.value.set(def.colors?.low ?? 0x7d6a4c);
    this.scene.background = new THREE.Color(atmo.fogColor);
    this.scene.fog = new THREE.Fog(atmo.fogColor, atmo.fogNear, atmo.fogFar);
    this.hemiLight.color.setHex(atmo.hemiSky);
    this.hemiLight.groundColor.setHex(atmo.hemiGround);
    this.sunLight.color.setHex(atmo.sunColor);
    this._baseSunIntensity = atmo.sunIntensity;
    this._baseHemiIntensity = atmo.hemiIntensity;
    this.sunLight.intensity = atmo.sunIntensity;
    this.hemiLight.intensity = atmo.hemiIntensity;
    this._sunOffset.fromArray(atmo.sunPosition).normalize().multiplyScalar(215);
    this.sunLight.target.position.set(0, 0, 0);
    this.sunLight.position.copy(this._sunOffset);
    if (def.underground) this.scene.add(this.mineLamps ??= mineLampLight());
    else this.mineLamps?.removeFromParent();
    this.fillLight.position.copy(this.sunLight.position).multiplyScalar(-0.85);
    this.fillLight.position.y = 94;
    this.fillLight.color.setHex(atmo.hemiSky);
    this.fillLight.intensity = atmo.rimIntensity;
    this.renderer.toneMappingExposure = atmo.exposure;
    const extent = this.running ? 115 : this.terrain.halfSize * 1.12;
    Object.assign(this.sunLight.shadow.camera, {
      left: -extent, right: extent, top: extent, bottom: -extent, far: 560 * (def.scale ?? 1),
    });
    this.sunLight.shadow.normalBias = .13;
    this.sunLight.shadow.camera.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;

    this._lightningFlash = 0;
    this._pendingThunder = -1;
    this._nextLightning = atmo.weather === 'extreme' ? 4.5 : atmo.weather === 'storm' ? 8.5 : 15;

    this._updateEnvironmentMap(def, atmo);
    this.sound.ambience.select(def.groundStyle);
    this.effects?.setAtmosphere(this.terrain);
    if (this.settings) {
      this.terrain.setFoliageDensity(this.settings.foliageDensity);
      this._applyDrawDistance(this.settings.drawDistance);
    }
  }

  _updateStormLightning(dt, allowAudio) {
    const atmo = this.terrain?.atmosphere;
    if (!atmo || !atmo.hasLightning || this.settings.effectQuality === 'off') {
      if (this._lightningFlash > 0) {
        this._lightningFlash = 0;
        this.sunLight.intensity = this._baseSunIntensity;
        this.hemiLight.intensity = this._baseHemiIntensity;
        if (this.scene.fog) this.scene.fog.color.copy(this._baseFogColor);
      }
      return;
    }

    this._nextLightning -= dt;
    if (this._nextLightning <= 0) {
      const freq = atmo.weather === 'extreme' ? 5.5 : atmo.weather === 'storm' ? 11.0 : 20.0;
      this._nextLightning = freq * (0.55 + Math.random() * 0.9);
      this._lightningFlash = atmo.weather === 'extreme' ? 1.0 : 0.78;
      if (allowAudio) {
        this._pendingThunder = 0.35 + Math.random() * 0.85;
      }
    }

    if (this._pendingThunder > 0) {
      this._pendingThunder -= dt;
      if (this._pendingThunder <= 0 && allowAudio) {
        this.sound.playThunder(atmo.weather === 'extreme' ? 0.92 : 0.68);
      }
    }

    if (this._lightningFlash > 0.005) {
      this._lightningFlash = Math.max(0, this._lightningFlash - dt * 3.6);
      // Realistic double-flicker bolt profile!
      const flicker = this._lightningFlash * (0.65 + 0.35 * Math.sin(this._lightningFlash * 28));
      this.sunLight.intensity = this._baseSunIntensity + flicker * 1.5;
      this.hemiLight.intensity = this._baseHemiIntensity + flicker * .9;
      if (this.scene.fog) {
        this.scene.fog.color.copy(this._baseFogColor).lerp(this._lightningColor, flicker * 0.55);
      }
    } else if (this._lightningFlash > 0) {
      this._lightningFlash = 0;
      this.sunLight.intensity = this._baseSunIntensity;
      this.hemiLight.intensity = this._baseHemiIntensity;
      if (this.scene.fog) this.scene.fog.color.copy(this._baseFogColor);
    }
  }

  _updateEnvironmentMap(def, atmo = this.terrain?.atmosphere) {
    if (!this._pmrem) return;
    const envKey = `${def.groundStyle || def.id}|${atmo?.timeOfDay || 'auto'}|${atmo?.weather || 'dynamic'}|${atmo?.skyTop || ''}`;
    const cachedEnv = this._envCache.get(envKey);
    if (cachedEnv) {
      this._envTarget = cachedEnv;
      this.scene.environment = cachedEnv.texture;
      return;
    }
    const envScene = new THREE.Scene();
    const skyGeo = new THREE.SphereGeometry(20, 16, 12);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.terrain?._skyTexture ?? null,
      color: this.terrain?._skyTexture ? 0xffffff : (atmo?.hemiSky || def.hemiSky || 0x9ec5fe),
      side: THREE.BackSide,
    });
    envScene.add(new THREE.Mesh(skyGeo, skyMat));
    const groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: atmo?.hemiGround || def.hemiGround || 0x5c6848 })
    );
    groundMesh.position.y = -3;
    envScene.add(groundMesh);
    const sunSpot = new THREE.Mesh(
      new THREE.SphereGeometry(0.59, 18, 12),
      new THREE.MeshBasicMaterial({ color: atmo?.sunColor || 0xfff8dc, toneMapped: false })
    );
    sunSpot.material.color.multiplyScalar(atmo?.isNight ? 1.7 : 24 * (1 - (atmo?.weatherIntensity ?? 0) * 0.42));
    sunSpot.position.set(...(atmo?.sunPosition ?? def.light?.position ?? [115, 130, 75])).normalize().multiplyScalar(14);
    if ((atmo?.weatherIntensity ?? 0) < 1.15) envScene.add(sunSpot);

    const nextEnv = this._pmrem.fromScene(envScene, 0.018);
    this._envCache.set(envKey, nextEnv);
    this._envTarget = nextEnv;
    this.scene.environment = nextEnv.texture;
    skyGeo.dispose();
    skyMat.dispose();
    groundMesh.geometry.dispose();
    groundMesh.material.dispose();
    sunSpot.geometry.dispose();
    sunSpot.material.dispose();
  }

  _onResize() {
    // Keep the HUD the same relative size on 1440p and 4K displays.
    document.documentElement.style.setProperty('--hud-scale', Math.min(2.4, Math.max(1, window.innerHeight / 900)).toFixed(3));
    // Menus grow the same way, unless the window is too narrow for them.
    document.documentElement.style.setProperty('--menu-scale',
      Math.min(2.4, Math.max(1, Math.min(window.innerHeight / 900, window.innerWidth / 1100))).toFixed(3));
    this._nativePixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this._currentPixelRatio = this._viewPixelRatio();
    this.renderer.setPixelRatio(this._currentPixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  _isFpvView() {
    return Boolean(this.running && !this.matchEnded && this.player?.alive && this.player.activeDrone?.alive && !this.player.activeDrone.throwTime);
  }

  _viewPixelRatio(fpv = this._isFpvView()) {
    if (this.matchEnded) return this._nativePixelRatio;
    // The HDR pipeline scales its own buffers. Without it, scale the canvas.
    const held = this._usesPost() ? 1 : this.governor.scale;
    const normal = Math.max(0.45, Math.min(2.0, this._nativePixelRatio * (this.settings.renderScale || 1) * held));
    if (fpv) return normal * FPV_RENDER_SCALE;
    return this._isFlirView() ? normal * FLIR_RENDER_SCALE : normal;
  }

  _isFlirView() {
    const p = this.player;
    return Boolean(this.running && !this.matchEnded && p?.alive &&
      p.vehicle?.type === 'helicopter' && p.vehicle.isScopedGunnerActive());
  }

  _updateRenderScale() {
    const fpv = this._isFpvView();
    if (this._usingFpvRender !== fpv) {
      this.canvas.classList.toggle('fpv-render', fpv);
      this._usingFpvRender = fpv;
    }
    const flir = !fpv && this._isFlirView();
    if (this._usingFlirRender !== flir) {
      this.canvas.classList.toggle('flir-render', flir);
      this._usingFlirRender = flir;
    }
    this._setPixelRatioIfNeeded(this._viewPixelRatio(fpv));
  }

  _setPixelRatioIfNeeded(ratio) {
    if (Math.abs(this._currentPixelRatio - ratio) > 0.02) {
      this._currentPixelRatio = ratio;
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
  }

  async unlockAudio() {
    if (await this.sound.unlock()) this.music.start();
  }

  _presentEffects(dt) {
    this.effects.updateWeather(dt, this.terrain, this.camera);
    this.effects.updateTankTrails(dt, this.vehicles);
    this.effects.updateVents(dt, this.terrain, this.camera);
    this.effects.update(dt);
    this.effects.updateContactShadows(this.soldiers, this.terrain);
    const detailRange = this.settings.drawDistance === 'short' ? 21 : 38;
    for (const soldier of this.soldiers) {
      updateDetail(soldier, this.camera, detailRange);
      this.infantryBatches.prepare(soldier);
    }
    for (const vehicle of this.vehicles) vehicle.updateHealthBar(this.camera, this.player);
  }

  _presentEndMatch() {
    this._updateRenderScale();
  }

  _shouldRender(now, cap) {
    if (cap <= 0) return true;
    const interval = 1000 / cap;
    // Learn how often the display calls. A cap at its own refresh rate must
    // show every refresh: a deadline a hair late would drop a whole one.
    const gap = now - (this._lastTick ?? -Infinity);
    this._lastTick = now;
    if (gap < interval * 1.5) this._tickGap += (gap - this._tickGap) * .05;
    if (Math.abs(this._tickGap / interval - 1) < .03) {
      this._nextRenderTime = now + interval;
      return true;
    }
    this._nextRenderTime ??= now;
    if (now + 0.2 < this._nextRenderTime) return false;
    // Keep the deadline on the target cadence across display refresh rates.
    const missed = Math.floor(Math.max(0, now - this._nextRenderTime) / interval);
    this._nextRenderTime += (missed + 1) * interval;
    return true;
  }

  _updateShadowCoverage() {
    if (!this.terrain || !this.renderer.shadowMap.enabled) return;
    const target = this.sunLight.target.position;
    const shadow = this.sunLight.shadow.camera;
    const radius = this.running ? (this.settings.shadowQuality === 'high' ? 155 : 115) : this.terrain.halfSize * 1.12;
    if (shadow.right !== radius) {
      Object.assign(shadow, { left: -radius, right: radius, top: radius, bottom: -radius });
      shadow.updateProjectionMatrix();
      this.renderer.shadowMap.needsUpdate = true;
    }
    const camera = this.camera.position;
    const x = this.running ? Math.round(camera.x / 9) * 9 : 0;
    const z = this.running ? Math.round(camera.z / 9) * 9 : 0;
    if (target.x !== x || target.z !== z) {
      target.set(x, 0, z);
      this.sunLight.position.copy(target).add(this._sunOffset);
      this.renderer.shadowMap.needsUpdate = true;
    }
  }

  /** Where shadows will be redrawn this frame, or null when they are kept. */
  _shadowCentre() {
    const shadows = this.renderer.shadowMap;
    return shadows.enabled && (shadows.autoUpdate || shadows.needsUpdate) ? this.sunLight.target.position : null;
  }

  _updateWaterTint() {
    const water = this.terrain?.getWaterLevel() ?? null;
    const camera = this.camera;
    const relative = water === null ? Infinity : camera.position.y - water;
    const near = camera.near;
    const halfHeight = Math.tan(camera.fov * Math.PI / 360) * near;
    const halfWidth = halfHeight * camera.aspect;
    const overlay = this._waterTint ??= document.getElementById('underwater-tint');
    const edge = near + halfHeight + halfWidth;
    if (Math.abs(relative) > edge) {
      if (overlay.hidden !== (relative > 0)) overlay.hidden = relative > 0;
      if (!overlay.hidden && overlay.style.clipPath) overlay.style.clipPath = '';
      return;
    }
    const corner = this._waterCorner ??= new THREE.Vector3();
    const corners = [[0, 0], [100, 0], [100, 100], [0, 100]].map(([x, y]) => {
      corner.set((x / 50 - 1) * halfWidth, (1 - y / 50) * halfHeight, -near).applyQuaternion(camera.quaternion);
      return { x, y, height: relative + corner.y };
    });
    const polygon = [];
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i], b = corners[(i + 1) % corners.length];
      if (a.height <= 0) polygon.push(a.x + '% ' + a.y + '%');
      if ((a.height <= 0) !== (b.height <= 0)) {
        const t = a.height / (a.height - b.height);
        polygon.push((a.x + (b.x - a.x) * t) + '% ' + (a.y + (b.y - a.y) * t) + '%');
      }
    }
    overlay.hidden = polygon.length < 3;
    if (!overlay.hidden) overlay.style.clipPath = 'polygon(' + polygon.join(',') + ')';
  }

  _usesPost() {
    return Boolean(this.settings.postProcessing && this._canPostProcess);
  }

  // Every view takes the same route. Materials compile per output format, so
  // mixing canvas and HDR drawing would stall the first switch between views.
  _drawFrame() {
    if (!this._usesPost()) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const outdoors = !this.terrain?.mapDef.underground;
    this.post.render(this.scene, this.camera, {
      sun: outdoors ? this._sunOffset : null, sunColor: this.sunLight.color,
      haze: this.terrain?.atmosphere.isNight ? .1 : .55, exposure: this.renderer.toneMappingExposure,
      look: this.terrain?.mapDef.look, mist: this.scene.fog?.color,
      scale: this.governor.scale, samples: this.settings.antialias, occlusion: this.settings.ambientOcclusion, air: this._litAir(),
    });
  }

  /** Light in the air, or null. Sensors see through haze, so their views stay as they were. */
  _litAir() {
    const quality = this.settings.volumetrics, atmo = this.terrain?.atmosphere;
    const mine = Boolean(this.terrain?.mapDef.underground);
    if (!atmo || quality === 'off' || this._thermalView || this._usingFlirRender || this._usingFpvRender) return null;
    const { shadow } = this.sunLight;
    if (!mine && (!this.sunLight.castShadow || !shadow.map?.depthTexture)) return null;
    const air = this._air ??= { color: new THREE.Color(), flashColor: new THREE.Color(), shadow };
    const low = atmo.timeOfDay === 'dawn' || atmo.timeOfDay === 'dusk';
    air.quality = quality;
    air.mine = mine;
    // Low sun crosses more air, and storms leave it heavy.
    air.density = mine ? .0042 : (low ? .0080 : atmo.isNight ? .0036 : .0034) * (1 + atmo.weatherIntensity * .35);
    air.clouds = mine ? 0 : cloudDepth(atmo) * 2.6;
    air.color.copy(mine ? this.mineLamps.color : this.sunLight.color).multiplyScalar(mine ? 1.5 : this.sunLight.intensity * 2.4);
    const blast = this.effects?.blastLight;
    air.flash = blast?.visible && blast.intensity > .1 ? blast.getWorldPosition(this._flashAt ??= new THREE.Vector3()) : null;
    if (air.flash) air.flashColor.copy(blast.color).multiplyScalar(Math.min(1.1, blast.intensity * .0022));
    return air;
  }

  /** One of each thing that first appears in the middle of a match. */
  _lateArrivals() {
    const part = this._wreckSample ??= new THREE.BoxGeometry().deleteAttribute('uv');
    const wreck = new THREE.Mesh(part, this.terrain.getHulkMaterial());
    wreck.castShadow = wreck.receiveShadow = true;
    // Kept, because a program is thrown away with its last material.
    const label = this._labelSample ??= new THREE.Sprite(new THREE.SpriteMaterial({
      map: Object.assign(new THREE.CanvasTexture(document.createElement('canvas')), { colorSpace: THREE.SRGBColorSpace }), transparent: true, depthWrite: false,
    }));
    return [wreck, label];
  }

  _renderScene() {
    this.governor.update(this.settings.targetFps, this.settings.dynamicResolution);
    if (this.running && this._warmed !== this.terrain) {
      this._warmed = this.terrain;
      this.effects.bodies.prepare();
      warmUp(this.scene, () => this._renderView(), this._lateArrivals());
    }
    this.governor.begin();
    try { this._renderView(); } finally { this.governor.end(); }
  }

  _renderView() {
    this._updateWaterTint();
    this._updateShadowCoverage();
    if (this.terrain?.sky) this.terrain.sky.position.copy(this.camera.position);
    const p = this.player;
    const thermal = Boolean(this.running && this.terrain?.atmosphere.isNight &&
      p?.alive && p.thermalActive && !p.activeDrone && !p.vehicle);
    if (thermal !== this._thermalView) {
      this.canvas.classList.toggle('thermal-view', thermal);
      this._thermalView = thermal;
    }
    this.renderer.info.reset();
    this.infantryBatches.cull(this.soldiers, this.camera, this._shadowCentre());
    if (!thermal) {
      this._drawFrame();
      return;
    }

    // Use the same meshes and depth buffer so warm figures disappear behind cover.
    this._thermalMaterial ??= new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffefdc).multiplyScalar(2), toneMapped: false });
    const replaced = [];
    for (const soldier of this.soldiers) {
      if (!soldier.alive || !soldier.rig.root.visible) continue;
      soldier.rig.visual.traverseVisible(mesh => {
        if (!mesh.isMesh || !mesh.layers.test(this.camera.layers)) return;
        replaced.push([mesh, mesh.material]);
        mesh.material = this._thermalMaterial;
      });
    }
    const exposure = this.renderer.toneMappingExposure;
    try {
      this.renderer.toneMappingExposure = exposure * 0.63;
      this._drawFrame();
    } finally {
      for (const [mesh, material] of replaced) mesh.material = material;
      this.renderer.toneMappingExposure = exposure;
    }
  }

  _syncAudioListener() {
    // A drone pilot still hears with their own ears: the drone fades as it
    // leaves, and footsteps behind them stay audible.
    const p = this.player;
    this.sound.inCockpit = Boolean(this.running && p?.alive && p.vehicle?.type === 'helicopter' && !p.activeDrone);
    this.sound.inSpotter = Boolean(this.running && p?.alive && p.activeDrone?.alive && p.activeDrone.kind === 'spotter');
    this.sound.earsCovered = Boolean(p?.alive && !p.activeDrone && ['helicopter', 'tank'].includes(p.vehicle?.type));
    this.sound.playerEars = this.running && p?.alive ? p.getEyeWorldPosition(this._audioListener.position) : null;
    if (this.sound.playerEars && p.activeDrone?.alive) {
      this._audioListener.rotation.set(0, p.yaw + Math.PI, 0, 'YXZ');
      this._audioListener.updateMatrixWorld(true);
      this.sound.listener = this._audioListener;
    } else {
      this.sound.listener = this.camera;
    }
  }

  _loop(now) {
    requestAnimationFrame(this._loop);

    if (this._graphicsLost) return;
    const cap = this.settings.targetFps || 0;
    if (!this._shouldRender(now, cap)) return;
    const frameDeltaMs = Math.max(0.5, now - this._lastRenderTime);
    this._lastRenderTime = now;

    // Live FPS counter report every 250ms
    this._fpsFrames++;
    this._fpsAccumMs += frameDeltaMs;
    if (now - this._fpsLastReport >= 250) {
      const avgMs = this._fpsAccumMs / Math.max(1, this._fpsFrames);
      const fps = 1000 / Math.max(0.5, avgMs);
      this.hud.updateFps(fps, avgMs, cap);
      this._fpsFrames = 0;
      this._fpsAccumMs = 0;
      this._fpsLastReport = now;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) / 1000));
    this._lastTime = now;

    // Half-rate / third-rate shadow map updates on Medium/Low for much higher FPS!
    this._frameCounter++;
    if (this.renderer.shadowMap.enabled && this._shadowFrameSkip > 1) {
      if (this._frameCounter % this._shadowFrameSkip === 0) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
    // Redrawing the shadows is this frame's big job. Let the bots think on the next.
    this.restBots = this.renderer.shadowMap.enabled && this.renderer.shadowMap.needsUpdate && this._shadowFrameSkip > 1;

    if (this.terrain) {
      this.terrain.update(dt);
      this.terrain.grass?.update(dt, this.camera);
      this.terrain.undergrowth?.update(this.camera);
    }
    this._updateStormLightning(dt, this.running && !this.paused && !this.matchEnded);

    const playing = this.running && !this.paused && !this.matchEnded;
    this._syncAudioListener();
    this.sound.ambience.update(this.terrain, this.sound.listener.position, playing);
    this.sound.vehicles.update(dt, this, playing);

    if (!this.running) {
      this._previewAngle += dt * 0.1;
      if (this._previewSwoop > 0.001) {
        this._previewSwoop = Math.max(0, this._previewSwoop - dt * 2.4);
      }
      const ease = this._previewSwoop * this._previewSwoop;
      const radius = 125 + ease * 28;
      const height = 58 + ease * 16;
      this.camera.position.set(
        Math.sin(this._previewAngle) * radius,
        height,
        Math.cos(this._previewAngle) * radius
      );
      this.camera.lookAt(0, 8, 0);
      this.effects.updateWeather(dt, this.terrain, this.camera);
      this.effects.update(dt);
      this._renderScene();
      this.input.endFrame();
      return;
    }

    this.step(dt);
    this._syncAudioListener();
    this._updateRenderScale();
    this._renderScene();
  }

  dispose() {
    this.sound?.vehicles.release();
    for (const terrain of this._previewCache.values()) terrain.dispose();
    this._previewCache.clear();
    for (const env of this._envCache.values()) env.dispose();
    this._envCache.clear();
    this._envTarget = null;
    this.post.dispose();
    super.dispose();
  }
}
