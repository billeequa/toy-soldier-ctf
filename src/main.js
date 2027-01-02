import { installCrashLog } from './core/CrashLog.js';
import { parseRoomCode, roomCode } from './network/RoomCode.js';
import { validName } from './network/Protocol.js';
import { RemoteSession } from './network/RemoteSession.js';
import { GameEngine } from './core/Engine.js';
import { normalizeMatchOptions } from './core/MatchOptions.js';
import { listGameModes } from './registries/gameModes.js';
import { listMaps, getMap } from './registries/maps.js';
import { renderMatchSummary } from './ui/MatchSummary.js';
import { slideContent, settleContent, slideIn, confirmChoice, cancelChoice, animateOverlays } from './ui/Transitions.js';

const STORAGE_KEY = 'toy_soldier_settings_v2';
const MATCH_STORAGE_KEY = 'toy_soldier_match_options';
const LEGACY_STORAGE_KEY = 'toy_soldier_settings';

const DEFAULT_SETTINGS = {
  targetFps: 144, // Zero disables the additional game cap.
  renderScale: 1,
  shadowQuality: 'medium',
  drawDistance: 'far',
  foliageDensity: 'high',
  effectQuality: 'full',
  postProcessing: true,
  antialias: 2, // 0 off, 1 fast edge smoothing, 2 or 4 samples
  ambientOcclusion: true,
  volumetrics: 'medium',
  materialDetail: 'high',
  dynamicResolution: true,
  fov: 70,
  shakeScale: 0.15,
  showFps: true,
  lookSensitivity: 1.0,
  adsSensitivity: 1.0,
  invertY: false,
  invertHeliY: false,
  crosshairColor: '#ffffff',
  crosshairScale: 1.0,
  showMinimap: true,
  showKillFeed: true,
  volume: 0.75,
  musicVolume: 0.30,
  muted: false,
};

// Tuned at 1440p on a GTX 1080 Ti: Balanced is the one that should hold 144 there.
const GRAPHICS_PRESETS = {
  performance: { targetFps: 144, renderScale: 1, shadowQuality: 'off', drawDistance: 'short', foliageDensity: 'low', effectQuality: 'reduced', postProcessing: false, antialias: 0, ambientOcclusion: false, volumetrics: 'off', materialDetail: 'low', dynamicResolution: true },
  balanced: { renderScale: 1, shadowQuality: 'medium', drawDistance: 'far', foliageDensity: 'high', effectQuality: 'full', postProcessing: true, antialias: 2, ambientOcclusion: true, volumetrics: 'medium', materialDetail: 'high', dynamicResolution: true },
  high: { renderScale: 1, shadowQuality: 'high', drawDistance: 'far', foliageDensity: 'high', effectQuality: 'full', postProcessing: true, antialias: 4, ambientOcclusion: true, volumetrics: 'high', materialDetail: 'high', dynamicResolution: true },
  ultra: { renderScale: 1, shadowQuality: 'high', drawDistance: 'ultra', foliageDensity: 'high', effectQuality: 'full', postProcessing: true, antialias: 4, ambientOcclusion: true, volumetrics: 'high', materialDetail: 'high', dynamicResolution: false },
};
window.__TOY_SOLDIER_PRESETS__ = GRAPHICS_PRESETS;

const canvas = document.getElementById('game-canvas');
const gameRoot = document.getElementById('game-root');
const fullscreenButtons = document.querySelectorAll('[data-fullscreen]');
const fullscreenStatus = document.getElementById('fullscreen-status');
let fullscreenStatusTimer;
const menuOverlay = document.getElementById('menu-overlay');
const menuCard = document.getElementById('menu-card');
const menuTitle = document.getElementById('menu-title');
const pauseMatchMeta = document.getElementById('pause-match-meta');
const menuHome = document.getElementById('menu-home');
const menuHomeActions = document.getElementById('menu-home-actions');
const pauseQuickActions = document.getElementById('pause-quick-actions');
const pauseMusicPlayer = document.getElementById('pause-music-player');
const pauseMusicTitle = document.getElementById('pause-music-title');
const btnPauseNextTrack = document.getElementById('btn-pause-next-track');
const btnPauseRestart = document.getElementById('btn-pause-restart');
const btnPauseQuit = document.getElementById('btn-pause-quit');
const playWizard = document.getElementById('play-wizard');
const controlsPanel = document.getElementById('controls-panel');
const optionsPanel = document.getElementById('options-panel');
const btnOpenPlay = document.getElementById('btn-open-play');
const btnOpenControls = document.getElementById('btn-open-controls');
const btnControlsBack = document.getElementById('btn-controls-back');
const btnWizardHome = document.getElementById('btn-wizard-home');
const btnPlaySolo = document.getElementById('btn-play-solo');
const btnQuickHost = document.getElementById('quick-host');
const btnStepModeNext = document.getElementById('btn-step-mode-next');
const btnStepMpBack = document.getElementById('btn-step-mp-back');
const btnStepMpNext = document.getElementById('btn-step-mp-next');
const btnStepMapBack = document.getElementById('btn-step-map-back');
const btnToggleOptions = document.getElementById('btn-toggle-options');
const wizardSummary = document.getElementById('wizard-summary');
const wizardStepBtns = [...document.querySelectorAll('.wizard-step')];
const wizardPanes = {
  mode: document.getElementById('play-step-mode'),
  multiplayer: document.getElementById('play-step-multiplayer'),
  map: document.getElementById('play-step-map'),
};
let menuView = 'home'; // 'home' | 'wizard' | 'controls'
let wizardStep = 'mode'; // 'mode' | 'multiplayer' | 'map'
let selectedMultiplayer = 'solo'; // 'solo' | 'host'

function updateLaunchLabel() {
  if (engine.remote) {
    btnPlay.textContent = 'RESTART MATCH';
  } else if (selectedMultiplayer === 'host') {
    btnPlay.textContent = 'HOST MATCH';
  } else {
    btnPlay.textContent = engine.running ? 'RESTART MATCH' : 'PLAY MATCH';
  }
  btnPlaySolo.classList.toggle('active', selectedMultiplayer === 'solo');
  btnQuickHost.classList.toggle('active', selectedMultiplayer === 'host');
  if (wizardSummary) {
    const mode = listGameModes().find((m) => m.id === selectedModeId);
    const size = teamSizeInput?.value || 5;
    const mpLabel = engine.remote ? 'Multiplayer' : selectedMultiplayer === 'host' ? 'Host Game' : 'Solo vs Bots';
    wizardSummary.textContent = `${mode?.name ?? selectedModeId} · ${mpLabel} · ${size}v${size}`;
  }
}

function syncPauseChrome() {
  const isRemote = Boolean(engine.remote || connecting);
  const isPausedSolo = Boolean(engine.running && !isRemote);
  const isPausedAny = Boolean(engine.running || isRemote);
  menuCard.classList.toggle('is-paused', isPausedAny);
  if (isPausedSolo) {
    menuTitle.innerHTML = 'GAME <span>PAUSED</span>';
    const mapName = engine.terrain?.mapDef?.name ?? getMap(selectedMapId).name;
    const mode = listGameModes().find((m) => m.id === (engine.selectedModeId || selectedModeId));
    const size = engine.teamSize || teamSizeInput?.value || 5;
    pauseMatchMeta.textContent = `${mapName} · ${mode?.name ?? ''} · ${size}v${size}`;
    pauseMatchMeta.classList.remove('hidden');
  } else if (isRemote) {
    menuTitle.innerHTML = 'MULTIPLAYER <span>LOBBY</span>';
    pauseMatchMeta.classList.add('hidden');
  } else {
    menuTitle.innerHTML = 'TOY SOLDIER <span>CTF</span>';
    pauseMatchMeta.classList.add('hidden');
  }
  const profileEl = document.getElementById('profile-row');
  if (profileEl) profileEl.classList.toggle('hidden', isPausedAny || menuView !== 'home');
  if (pauseQuickActions) pauseQuickActions.classList.toggle('hidden', !isPausedSolo);
  if (pauseMusicPlayer) {
    pauseMusicPlayer.classList.toggle('hidden', !isPausedAny);
    if (isPausedAny && pauseMusicTitle && engine.music) {
      pauseMusicTitle.textContent = engine.music.getCurrentTrackLabel();
    }
  }
  btnOpenPlay.classList.toggle('btn-hero-play', !isPausedAny);
  btnOpenPlay.classList.toggle('btn-primary', !isPausedAny);
  btnOpenPlay.classList.toggle('btn-secondary', isPausedAny);
  btnOpenPlay.classList.toggle('btn-hero-secondary', isPausedAny);
}

function showMenuView(view, step = 'mode') {
  cancelChoice();
  settleContent();
  menuView = view;
  menuHome.classList.toggle('hidden', view !== 'home');
  playWizard.classList.toggle('hidden', view !== 'wizard');
  controlsPanel.classList.toggle('hidden', view !== 'controls');
  menuCard.classList.toggle('menu-card-home', view === 'home');
  if (view === 'home') {
    optionsPanel.classList.add('hidden');
    btnToggleOptions.setAttribute('aria-expanded', 'false');
    btnToggleOptions.textContent = 'Match options ▾';
  }
  if (view === 'wizard') setWizardStep(step);
  syncPauseChrome();
}

const STEP_ORDER = ['mode', 'multiplayer', 'map'];
function setWizardStep(step) {
  cancelChoice();
  wizardStep = step;
  const activeIdx = STEP_ORDER.indexOf(step);
  for (const [key, pane] of Object.entries(wizardPanes)) {
    pane.classList.toggle('hidden', key !== step);
  }
  for (const btn of wizardStepBtns) {
    const idx = STEP_ORDER.indexOf(btn.dataset.step);
    btn.classList.toggle('active', btn.dataset.step === step);
    btn.classList.toggle('completed', idx >= 0 && idx < activeIdx);
  }
  updateLaunchLabel();
}

// The same changes as above, with the old and new screens sliding past each other.
const VIEW_ORDER = ['home', 'wizard', 'controls'];
function goToView(view, step) {
  const parts = [profileRow, document.getElementById('network-menu-controls'), menuHome, playWizard, controlsPanel];
  const direction = Math.sign(VIEW_ORDER.indexOf(view) - VIEW_ORDER.indexOf(menuView)) || 1;
  slideContent(menuCard, parts, direction, () => showMenuView(view, step), document.getElementById('menu-brand'));
}
function goToStep(step) {
  if (step === wizardStep) return;
  const direction = Math.sign(STEP_ORDER.indexOf(step) - STEP_ORDER.indexOf(wizardStep));
  slideContent(menuCard, Object.values(wizardPanes), direction, () => setWizardStep(step));
}

const settingsOverlay = document.getElementById('settings-overlay');
const victoryOverlay = document.getElementById('victory-overlay');
const victorySub = document.getElementById('victory-sub');
const victoryTitle = document.getElementById('victory-title');
const victoryStats = document.getElementById('victory-stats');
const victoryAwards = document.getElementById('victory-awards');
const victoryLbBlueHead = document.getElementById('victory-lb-blue-head');
const victoryLbRedHead = document.getElementById('victory-lb-red-head');
const victoryLbBlue = document.getElementById('victory-lb-blue');
const victoryLbRed = document.getElementById('victory-lb-red');
const shopOverlay = document.getElementById('shop-overlay');

const btnPlay = document.getElementById('btn-play');
const btnResume = document.getElementById('btn-resume');
const btnSettings = document.getElementById('btn-settings');
const btnSettingsClose = document.getElementById('btn-settings-close');
const btnSettingsDone = document.getElementById('btn-settings-done');
const btnSettingsReset = document.getElementById('btn-settings-reset');
const btnRematch = document.getElementById('btn-rematch');
const btnBackMenu = document.getElementById('btn-back-menu');
const btnOpenShop = document.getElementById('btn-open-shop');
const btnCloseShop = document.getElementById('btn-close-shop');
const btnShopDeploy = document.getElementById('btn-shop-deploy');

const mapPills = document.getElementById('map-pills');
const mapDesc = document.getElementById('map-desc');
const teamSizePills = document.getElementById('team-size-pills');
const teamSizeInput = document.getElementById('match-team-size');
const difficultyInput = document.getElementById('match-difficulty');
const ticketInput = document.getElementById('match-tickets');
const hardcoreLivesInput = document.getElementById('match-hardcore-lives');
const vehicleInputs = [...document.querySelectorAll('#match-vehicles input')];
const gameModePills = document.getElementById('game-mode-pills');
const timeOfDayPills = document.getElementById('time-of-day-pills');
const weatherPills = document.getElementById('weather-pills');

// Settings controls
const settingsTabs = document.getElementById('settings-tabs');
const airPills = document.getElementById('air-pills');
const materialPills = document.getElementById('material-pills');
const edgePills = document.getElementById('edge-pills');
const toggleOcclusion = document.getElementById('toggle-occlusion');
const graphicsLoad = document.getElementById('graphics-load');
const presetPills = document.getElementById('preset-pills');
const fpsPills = document.getElementById('fps-pills');
const shadowPills = document.getElementById('shadow-pills');
const drawPills = document.getElementById('draw-pills');
const foliagePills = document.getElementById('foliage-pills');
const effectPills = document.getElementById('effect-pills');
const crosshairColorPills = document.getElementById('crosshair-color-pills');
const crosshairSizePills = document.getElementById('crosshair-size-pills');

const sliderRenderScale = document.getElementById('slider-render-scale');
const sliderFov = document.getElementById('slider-fov');
const sliderShake = document.getElementById('slider-shake');
const sliderLook = document.getElementById('slider-look-sens');
const sliderAds = document.getElementById('slider-ads-sens');
const sliderVol = document.getElementById('slider-volume');
const sliderMusic = document.getElementById('slider-music');

const valRenderScale = document.getElementById('val-render-scale');
const valFov = document.getElementById('val-fov');
const valShake = document.getElementById('val-shake');
const valLook = document.getElementById('val-look-sens');
const valAds = document.getElementById('val-ads-sens');
const valVol = document.getElementById('val-volume');
const valMusic = document.getElementById('val-music');

const togglePost = document.getElementById('toggle-post');
const toggleDynamic = document.getElementById('toggle-dynamic');
const toggleFps = document.getElementById('toggle-fps');
const toggleInvertY = document.getElementById('toggle-invert-y');
const toggleInvertHeli = document.getElementById('toggle-invert-heli');
const toggleMinimap = document.getElementById('toggle-minimap');
const toggleKillfeed = document.getElementById('toggle-killfeed');
const toggleMute = document.getElementById('toggle-mute');

let selectedMapId = 'rolling_hills';
let selectedModeId = 'hardcore';
let selectedTimeOfDay = 'auto';
let selectedWeather = 'auto';
let weatherByMap = {};
let currentSettings = { ...DEFAULT_SETTINGS };

installCrashLog(canvas);
const engine = new GameEngine(canvas, {
  onPauseChange(paused) {
    if (!paused) settingsOverlay.classList.add('hidden');
    menuOverlay.classList.toggle('hidden', !paused || !settingsOverlay.classList.contains('hidden'));
    if (paused) showMenuView('home');
    btnResume.classList.toggle('hidden', !engine.running);
    updateLaunchLabel();
    btnOpenPlay.textContent = engine.running ? 'CHANGE MATCH' : 'PLAY';
    if (engine.remote) { btnResume.textContent = 'ENTER MATCH'; } else { btnResume.textContent = 'RESUME'; }
    syncPauseChrome();
    if (paused && engine.running && !engine.remote) {
      requestAnimationFrame(() => btnResume.focus?.({ preventScroll: true }));
    }
  },
  onShopChange(open) {
    shopOverlay.classList.toggle('hidden', !open);
  },
  onMatchEnd(winnerTeam, eng) {
    renderMatchSummary({
      subEl: victorySub,
      titleEl: victoryTitle,
      statsEl: victoryStats,
      awardsEl: victoryAwards,
      blueHeadEl: victoryLbBlueHead,
      redHeadEl: victoryLbRedHead,
      blueBodyEl: victoryLbBlue,
      redBodyEl: victoryLbRed,
    }, eng, winnerTeam);
    victoryOverlay.classList.remove('hidden');
  },
});

window.__TOY_SOLDIER_ENGINE__ = engine;
animateOverlays([...document.querySelectorAll('.overlay')], menuOverlay);

const unlockAudio = () => { void engine.unlockAudio(); };
document.addEventListener('pointerup', unlockAudio, { capture: true, passive: true });
document.addEventListener('keydown', unlockAudio, { capture: true });

function openSettings() {
  menuOverlay.classList.add('hidden');
  settingsOverlay.classList.remove('hidden');
}

function closeSettings() {
  settingsOverlay.classList.add('hidden');
  if (engine.paused || !engine.running) {
    menuOverlay.classList.remove('hidden');
  }
}

btnSettings.addEventListener('click', openSettings);
btnSettingsClose.addEventListener('click', closeSettings);
btnSettingsDone.addEventListener('click', closeSettings);
settingsOverlay.addEventListener('click', (e) => {
  if (e.target === settingsOverlay) closeSettings();
});
shopOverlay.addEventListener('click', (e) => {
  if (e.target === shopOverlay && engine.shopOpen) engine.toggleShop(false);
});

function updateFullscreenButtons() {
  const active = document.fullscreenElement === gameRoot;
  for (const button of fullscreenButtons) {
    button.textContent = active ? 'Exit fullscreen' : 'Fullscreen';
    button.setAttribute('aria-pressed', String(active));
    button.disabled = !document.fullscreenEnabled;
  }
}

async function toggleFullscreen() {
  if (!document.fullscreenEnabled) return;
  try {
    if (document.fullscreenElement === gameRoot) await document.exitFullscreen();
    else await gameRoot.requestFullscreen();
    fullscreenStatus.classList.add('hidden');
  } catch (_) {
    fullscreenStatus.textContent = 'The browser could not change fullscreen.';
    fullscreenStatus.classList.remove('hidden');
    clearTimeout(fullscreenStatusTimer);
    fullscreenStatusTimer = setTimeout(() => fullscreenStatus.classList.add('hidden'), 2600);
  }
}

function enterMatchFullscreen() {
  if (!document.fullscreenElement) void toggleFullscreen();
}

function startLocalMatch(options) {
  // Request pointer lock first, before fullscreen consumes the click activation.
  engine.startMatch(options);
  enterMatchFullscreen();
}

let enteringRemoteMatch = false;

for (const button of fullscreenButtons) button.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', updateFullscreenButtons);
updateFullscreenButtons();

window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && engine.shopOpen && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) {
      document.activeElement?.blur?.();
      engine.deployFromShop();
    }
  } else if (engine.spectator.leftMap && (e.code === 'Space' || e.code === 'Enter')) {
    e.preventDefault();
    if (e.code === 'Enter' && !e.repeat) engine.spectator.returnToMap();
  } else if ((e.code === 'Space' || e.code === 'Enter') && engine.deployment && !engine.shopOpen && !engine.paused && !e.altKey && !e.ctrlKey && !e.metaKey) {
    const deployBtn = document.getElementById('btn-deploy');
    if (deployBtn && !deployBtn.disabled && document.activeElement?.tagName !== 'BUTTON') {
      e.preventDefault();
      if (!e.repeat) engine.deployPlayer();
    }
  } else if (e.code === 'F10' && document.fullscreenEnabled && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    if (!e.repeat) toggleFullscreen();
  } else if (e.code === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && engine.canToggleBattlefieldMap()) {
    e.preventDefault();
    if (!e.repeat) engine.setBattlefieldMapOpen(!engine.battlefieldMapOpen);
  } else if (e.code === 'Escape' && engine.battlefieldMapOpen) {
    e.preventDefault();
    engine.setBattlefieldMapOpen(false);
  } else if (e.code === 'Escape' && engine.shopOpen) {
    e.preventDefault();
    engine.toggleShop(false);
  } else if (e.code === 'Escape' && engine.loadoutHelicopter) {
    e.preventDefault();
    engine.closeHangarLoadout();
  } else if (e.code === 'Escape' && !settingsOverlay.classList.contains('hidden')) {
    e.preventDefault();
    closeSettings();
  } else if (e.code === 'Escape' && !serverOverlay.classList.contains('hidden') && !hostedWebsite) {
    e.preventDefault();
    backFromConnection();
  } else if (e.code === 'Escape' && !menuOverlay.classList.contains('hidden') && menuView !== 'home') {
    e.preventDefault();
    if (menuView === 'controls') goToView('home');
    else if (wizardStep === 'map') goToStep(engine.remote ? 'mode' : 'multiplayer');
    else if (wizardStep === 'multiplayer') goToStep('mode');
    else goToView('home');
  } else if (e.code === 'Escape' && !menuOverlay.classList.contains('hidden') && menuView === 'home' && engine.running && engine.paused && !engine.remote) {
    e.preventDefault();
    if (!e.repeat) engine.setPaused(false);
  }
});

// Tab navigation inside Settings screen
settingsTabs.querySelectorAll('.settings-tab').forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => {
    const tabs = [...settingsTabs.querySelectorAll('.settings-tab')];
    const previous = tabs.findIndex((b) => b.classList.contains('active'));
    const direction = Math.sign(tabs.indexOf(tabBtn) - previous);
    tabs.forEach((b) => b.classList.remove('active'));
    tabBtn.classList.add('active');
    const target = tabBtn.dataset.tab;
    document.querySelectorAll('.settings-pane').forEach((pane) => {
      pane.classList.toggle('hidden', pane.id !== `tab-${target}`);
    });
    if (direction) slideIn(document.getElementById(`tab-${target}`), direction);
  });
});

function setActivePill(container, attr, value) {
  container.querySelectorAll('.pill').forEach((b) => {
    b.classList.toggle('active', String(b.dataset[attr]) === String(value));
  });
}

function detectMatchingPreset(s) {
  const match = ([, cfg]) => Object.entries(cfg).every(([key, value]) => s[key] === value);
  return Object.entries(GRAPHICS_PRESETS).find(match)?.[0] ?? '';
}

function renderSettingsUI() {
  const s = currentSettings;

  // Graphics & FPS
  setActivePill(presetPills, 'preset', detectMatchingPreset(s));
  setActivePill(fpsPills, 'fps', s.targetFps);
  setActivePill(shadowPills, 'shadow', s.shadowQuality);
  setActivePill(drawPills, 'draw', s.drawDistance);
  setActivePill(foliagePills, 'foliage', s.foliageDensity);
  setActivePill(effectPills, 'effects', s.effectQuality);
  setActivePill(airPills, 'air', s.volumetrics);
  setActivePill(materialPills, 'material', s.materialDetail);
  setActivePill(edgePills, 'edges', s.antialias);
  // These are drawn by the post-processing passes and do nothing without them.
  for (const row of [airPills, edgePills, toggleOcclusion]) row.classList.toggle('inactive', !s.postProcessing);
  toggleOcclusion.classList.toggle('active', s.ambientOcclusion);
  toggleOcclusion.textContent = `CONTACT SHADING: ${s.ambientOcclusion ? 'ON' : 'OFF'}`;

  sliderRenderScale.value = String(Math.round(s.renderScale * 100));
  valRenderScale.textContent = `${Math.round(s.renderScale * 100)}%`;

  sliderFov.value = String(s.fov);
  valFov.textContent = `${s.fov}°`;

  sliderShake.value = String(Math.round(s.shakeScale * 100));
  valShake.textContent = `${Math.round(s.shakeScale * 100)}%`;

  togglePost.classList.toggle('active', s.postProcessing);
  togglePost.textContent = `POST PROCESSING: ${s.postProcessing ? 'ON' : 'OFF'}`;

  toggleDynamic.classList.toggle('active', s.dynamicResolution);
  toggleDynamic.textContent = `HOLD TARGET FPS: ${s.dynamicResolution ? 'ON' : 'OFF'}`;

  toggleFps.classList.toggle('active', s.showFps);
  toggleFps.textContent = `SHOW FPS COUNTER: ${s.showFps ? 'ON' : 'OFF'}`;

  // Controls & HUD
  sliderLook.value = String(s.lookSensitivity);
  valLook.textContent = `${s.lookSensitivity.toFixed(2)}x`;

  sliderAds.value = String(s.adsSensitivity);
  valAds.textContent = `${s.adsSensitivity.toFixed(2)}x`;

  toggleInvertY.classList.toggle('active', s.invertY);
  toggleInvertY.textContent = `INVERT MOUSE Y: ${s.invertY ? 'ON' : 'OFF'}`;

  toggleInvertHeli.classList.toggle('active', s.invertHeliY);
  toggleInvertHeli.textContent = `INVERT HELI PITCH: ${s.invertHeliY ? 'ON' : 'OFF'}`;

  setActivePill(crosshairColorPills, 'color', s.crosshairColor);
  setActivePill(crosshairSizePills, 'chsize', s.crosshairScale);

  toggleMinimap.classList.toggle('active', s.showMinimap);
  toggleMinimap.textContent = `MINIMAP: ${s.showMinimap ? 'ON' : 'OFF'}`;

  toggleKillfeed.classList.toggle('active', s.showKillFeed);
  toggleKillfeed.textContent = `KILL FEED: ${s.showKillFeed ? 'ON' : 'OFF'}`;

  // Audio
  toggleMute.classList.toggle('active', s.muted);
  toggleMute.setAttribute('aria-pressed', String(s.muted));
  toggleMute.textContent = `MUTE ALL AUDIO: ${s.muted ? 'ON' : 'OFF'}`;

  sliderVol.value = String(Math.round(s.volume * 100));
  valVol.textContent = `${Math.round(s.volume * 100)}%`;

  sliderMusic.value = String(Math.round(s.musicVolume * 100));
  valMusic.textContent = `${Math.round(s.musicVolume * 100)}%`;
}

function commitSettings(patch = {}) {
  currentSettings = { ...currentSettings, ...patch };
  renderSettingsUI();
  engine.applySettings(currentSettings);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentSettings));
  } catch (_) {}
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      currentSettings = { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch (_) {
    currentSettings = { ...DEFAULT_SETTINGS };
  }
  commitSettings();
}

// Wire preset & pill rows
presetPills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    const cfg = GRAPHICS_PRESETS[btn.dataset.preset];
    if (cfg) commitSettings(cfg);
  });
});

fpsPills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => commitSettings({ targetFps: Number(btn.dataset.fps) }));
});

shadowPills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => commitSettings({ shadowQuality: btn.dataset.shadow }));
});

drawPills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => commitSettings({ drawDistance: btn.dataset.draw }));
});

foliagePills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => commitSettings({ foliageDensity: btn.dataset.foliage }));
});

effectPills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => commitSettings({ effectQuality: btn.dataset.effects }));
});

crosshairColorPills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => commitSettings({ crosshairColor: btn.dataset.color }));
});

crosshairSizePills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => commitSettings({ crosshairScale: Number(btn.dataset.chsize) }));
});

airPills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => commitSettings({ volumetrics: btn.dataset.air }));
});

materialPills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => commitSettings({ materialDetail: btn.dataset.material }));
});

edgePills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => commitSettings({ antialias: Number(btn.dataset.edges) }));
});

// Show what a change costs while the settings are open.
setInterval(() => {
  if (!graphicsLoad.offsetParent) return;
  const { gpuMs, scale } = engine.governor, budget = 1000 / (currentSettings.targetFps || 144);
  graphicsLoad.textContent = gpuMs
    ? `Graphics card: ${gpuMs.toFixed(1)} ms of the ${budget.toFixed(1)} ms each frame has. Picture drawn at ${Math.round(scale * currentSettings.renderScale * 100)}%.`
    : 'This browser does not report graphics card time.';
}, 500);

// Wire sliders
sliderRenderScale.addEventListener('input', () => commitSettings({ renderScale: Number(sliderRenderScale.value) / 100 }));
sliderFov.addEventListener('input', () => commitSettings({ fov: Number(sliderFov.value) }));
sliderShake.addEventListener('input', () => commitSettings({ shakeScale: Number(sliderShake.value) / 100 }));
sliderLook.addEventListener('input', () => commitSettings({ lookSensitivity: Number(sliderLook.value) }));
sliderAds.addEventListener('input', () => commitSettings({ adsSensitivity: Number(sliderAds.value) }));
sliderVol.addEventListener('input', () => commitSettings({ volume: Number(sliderVol.value) / 100 }));
sliderMusic.addEventListener('input', () => commitSettings({ musicVolume: Number(sliderMusic.value) / 100 }));

// Wire toggles
togglePost.addEventListener('click', () => commitSettings({ postProcessing: !currentSettings.postProcessing }));
toggleOcclusion.addEventListener('click', () => commitSettings({ ambientOcclusion: !currentSettings.ambientOcclusion }));
toggleDynamic.addEventListener('click', () => commitSettings({ dynamicResolution: !currentSettings.dynamicResolution }));
toggleFps.addEventListener('click', () => commitSettings({ showFps: !currentSettings.showFps }));
toggleInvertY.addEventListener('click', () => commitSettings({ invertY: !currentSettings.invertY }));
toggleInvertHeli.addEventListener('click', () => commitSettings({ invertHeliY: !currentSettings.invertHeliY }));
toggleMinimap.addEventListener('click', () => commitSettings({ showMinimap: !currentSettings.showMinimap }));
toggleKillfeed.addEventListener('click', () => commitSettings({ showKillFeed: !currentSettings.showKillFeed }));
toggleMute.addEventListener('click', () => commitSettings({ muted: !currentSettings.muted }));

const musicNowPlaying = document.getElementById('music-now-playing');
const btnNextTrack = document.getElementById('btn-next-track');
if (engine.music) {
  const initialTrack = engine.music.getCurrentTrackLabel();
  if (musicNowPlaying) musicNowPlaying.textContent = initialTrack;
  if (pauseMusicTitle) pauseMusicTitle.textContent = initialTrack;
  engine.music.onTrackChange = (label) => {
    if (musicNowPlaying) musicNowPlaying.textContent = label;
    if (pauseMusicTitle) pauseMusicTitle.textContent = label;
  };
}
if (btnNextTrack) {
  btnNextTrack.addEventListener('click', () => engine.music?.nextTrack());
}
if (btnPauseNextTrack) {
  btnPauseNextTrack.addEventListener('click', () => engine.music?.nextTrack());
}
window.addEventListener('keydown', (e) => {
  if (e.code === 'BracketRight' && !e.repeat && document.activeElement?.tagName !== 'INPUT') {
    engine.music?.nextTrack();
    if (engine.running && !engine.paused && engine.music) {
      engine.hud.showBanner(`NOW PLAYING: ${engine.music.getCurrentTrackLabel()}`, 2.2);
    }
  }
});

btnSettingsReset.addEventListener('click', () => {
  currentSettings = { ...DEFAULT_SETTINGS };
  commitSettings();
});

loadSettings();

// Main Menu Map / Team / Mode selectors
function updateMapDesc() {
  const m = getMap(selectedMapId);
  for (const input of vehicleInputs) input.disabled = Boolean(m.fleet && !m.fleet[input.value]);
  mapDesc.textContent = m ? m.description : '';
  const defaultWeather = weatherPills?.querySelector('[data-weather="auto"]');
  if (defaultWeather) {
    const choice = m?.underground || m?.clearWeather ? 'clear' : m?.defaultWeather ?? 'dynamic';
    const label = weatherPills.querySelector(`[data-weather="${choice}"]`)?.textContent;
    defaultWeather.textContent = label ? `Map Default · ${label}` : 'Map Default';
  }
  // Underground there is no sky, so time and weather have nothing to change.
  const sealed = Boolean(m?.underground);
  for (const row of [timeOfDayPills, weatherPills]) {
    if (!row) continue;
    row.querySelectorAll('.pill').forEach(pill => { pill.disabled = sealed; });
    row.classList.toggle('unavailable', sealed);
    row.title = sealed ? 'The mine is underground and always lit by its floodlights' : '';
  }
}

const mapTransition = document.getElementById('map-transition');
let previewTimer = null;
let previewSeq = 0;

function requestPreviewMap(mapId = selectedMapId) {
  if (engine.running) return;
  const seq = ++previewSeq;
  if (previewTimer) clearTimeout(previewTimer);
  if (mapTransition) mapTransition.classList.add('active');
  // Let the browser paint the active pill + smooth fade-out BEFORE swapping terrain!
  previewTimer = setTimeout(() => {
    if (seq !== previewSeq || engine.running) {
      mapTransition?.classList.remove('active');
      return;
    }
    requestAnimationFrame(() => {
      if (seq !== previewSeq || engine.running) {
        mapTransition?.classList.remove('active');
        return;
      }
      engine.loadMap(mapId, undefined, { timeOfDay: selectedTimeOfDay, weather: selectedWeather });
      requestAnimationFrame(() => {
        if (seq === previewSeq) mapTransition?.classList.remove('active');
      });
    });
  }, 95);
}

for (const map of listMaps()) {
  const btn = document.createElement('button');
  btn.className = `pill${map.id === selectedMapId ? ' active' : ''}`;
  btn.textContent = map.name;
  btn.title = map.description;
  btn.addEventListener('click', () => {
    mapPills.querySelectorAll('.pill').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedMapId = map.id;
    selectedWeather = weatherByMap[map.id] ?? 'auto';
    setActivePill(weatherPills, 'weather', selectedWeather);
    updateMapDesc();
    if (!engine.running) requestPreviewMap(selectedMapId);
  });
  mapPills.appendChild(btn);
}
updateMapDesc();

function renderMatchOptions(options) {
  teamSizeInput.value = options.teamSize;
  setActivePill(teamSizePills, 'size', options.teamSize);
  difficultyInput.value = options.difficulty;
  ticketInput.value = options.tickets ?? '';
  hardcoreLivesInput.value = options.hardcoreLives;
  selectedTimeOfDay = options.timeOfDay || 'auto';
  selectedWeather = options.weather || 'auto';
  if (timeOfDayPills) setActivePill(timeOfDayPills, 'time', selectedTimeOfDay);
  if (weatherPills) setActivePill(weatherPills, 'weather', selectedWeather);
  for (const input of vehicleInputs) input.checked = options.vehicles[input.value];
}

function readMatchOptions() {
  return normalizeMatchOptions({
    teamSize: teamSizeInput.value,
    difficulty: difficultyInput.value,
    tickets: ticketInput.value,
    hardcoreLives: hardcoreLivesInput.value,
    timeOfDay: selectedTimeOfDay,
    weather: selectedWeather,
    vehicles: Object.fromEntries(vehicleInputs.map((input) => [input.value, input.checked])),
  });
}

function saveMatchOptions(options = readMatchOptions()) {
  renderMatchOptions(options);
  try {
    localStorage.setItem(MATCH_STORAGE_KEY, JSON.stringify({ ...options, weatherByMap, defaultsVersion: 3 }));
  } catch (_) {}
  return options;
}

try {
  const saved = JSON.parse(localStorage.getItem(MATCH_STORAGE_KEY));
  if (saved && !saved.defaultsVersion) {
    if (saved.weather === 'dynamic') delete saved.weather;
    if (saved.hardcoreLives === 2) delete saved.hardcoreLives;
  }
  weatherByMap = Object.fromEntries(listMaps().map(map => [map.id,
    normalizeMatchOptions({ weather: saved?.weatherByMap?.[map.id] }).weather]));
  renderMatchOptions(normalizeMatchOptions({ ...saved, weather: weatherByMap[selectedMapId] }));
} catch (_) {
  renderMatchOptions(normalizeMatchOptions());
}
if (!engine.running && (selectedTimeOfDay !== 'auto' || selectedWeather !== 'auto')) {
  engine.loadMap(selectedMapId, undefined, { timeOfDay: selectedTimeOfDay, weather: selectedWeather });
}

teamSizePills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    teamSizeInput.value = btn.dataset.size;
    saveMatchOptions();
  });
});
if (timeOfDayPills) {
  timeOfDayPills.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedTimeOfDay = btn.dataset.time;
      saveMatchOptions();
      if (!engine.running) requestPreviewMap(selectedMapId);
    });
  });
}
if (weatherPills) {
  weatherPills.querySelectorAll('.pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedWeather = btn.dataset.weather;
      weatherByMap[selectedMapId] = selectedWeather;
      saveMatchOptions();
      if (!engine.running) requestPreviewMap(selectedMapId);
    });
  });
}
for (const input of [teamSizeInput, difficultyInput, ticketInput, hardcoreLivesInput, ...vehicleInputs]) {
  input.addEventListener('change', () => saveMatchOptions());
}
document.getElementById('match-reset').addEventListener('click', () => {
  weatherByMap[selectedMapId] = 'auto';
  saveMatchOptions(normalizeMatchOptions());
  requestPreviewMap(selectedMapId);
});

for (const mode of listGameModes()) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `choice-card mode-card${mode.id === selectedModeId ? ' active' : ''}`;
  btn.dataset.mode = mode.id;
  const title = document.createElement('strong');
  title.textContent = mode.name;
  const desc = document.createElement('small');
  desc.textContent = mode.description;
  btn.append(title, desc);
  btn.addEventListener('click', () => {
    gameModePills.querySelectorAll('.mode-card').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedModeId = mode.id;
    confirmChoice(btn, () => goToStep(engine.remote ? 'map' : 'multiplayer'));
  });
  gameModePills.appendChild(btn);
}

btnOpenPlay.addEventListener('click', () => goToView('wizard', 'mode'));
btnWizardHome.addEventListener('click', () => goToView('home'));
btnOpenControls.addEventListener('click', () => goToView('controls'));
btnControlsBack.addEventListener('click', () => goToView('home'));
btnStepModeNext.addEventListener('click', () => goToStep(engine.remote ? 'map' : 'multiplayer'));
btnStepMpBack.addEventListener('click', () => goToStep('mode'));
btnStepMpNext.addEventListener('click', () => goToStep('map'));
btnStepMapBack.addEventListener('click', () => goToStep(engine.remote ? 'mode' : 'multiplayer'));
btnPlaySolo.addEventListener('click', () => {
  selectedMultiplayer = 'solo';
  updateLaunchLabel();
  confirmChoice(btnPlaySolo, () => goToStep('map'));
});
for (const btn of wizardStepBtns) {
  btn.addEventListener('click', () => goToStep(btn.dataset.step));
}
btnToggleOptions.addEventListener('click', () => {
  const open = optionsPanel.classList.toggle('hidden');
  btnToggleOptions.setAttribute('aria-expanded', String(!open));
  btnToggleOptions.textContent = open ? 'Match options ▾' : 'Match options ▴';
  // Bring the drawer into view: the launch button stays pinned below it.
  if (!open) btnToggleOptions.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});

btnPlay.addEventListener('click', () => {
  if (engine.remote) {
    engine.remote.hostAction('restart', { options: { ...saveMatchOptions(), modeId: selectedModeId, mapId: selectedMapId } });
    return;
  }
  if (!validName(playerName.value)) {
    showMenuView('home');
    checkName(playerName);
    return;
  }
  if (selectedMultiplayer === 'host') {
    rememberName(playerName.value);
    openConnection('host');
    return;
  }
  rememberName(playerName.value);
  showNotice('');
  menuOverlay.classList.add('hidden');
  settingsOverlay.classList.add('hidden');
  victoryOverlay.classList.add('hidden');
  shopOverlay.classList.add('hidden');
  mapTransition?.classList.remove('active');
  previewSeq++;
  startLocalMatch({
    username: playerName.value.trim(),
    ...saveMatchOptions(),
    modeId: selectedModeId,
    mapId: selectedMapId,
  });
});

btnResume.addEventListener('click', () => {
  settingsOverlay.classList.add('hidden');
  const session = engine.remote;
  if (session?.isQuick && session.lastState.host === session.id && session.lastState.world.paused) {
    session.hostAction('pause', { paused: false });
  }
  engine.setPaused(false);
  if (session && enteringRemoteMatch) {
    enteringRemoteMatch = false;
    enterMatchFullscreen();
  }
});

function returnToMainMenu() {
  if (engine.remote) { engine.remote.close(); return; }
  engine.returnToMenu();
  victoryOverlay.classList.add('hidden');
  settingsOverlay.classList.add('hidden');
  menuOverlay.classList.remove('hidden');
  btnResume.classList.add('hidden');
  selectedMultiplayer = 'solo';
  updateLaunchLabel();
  btnOpenPlay.textContent = 'PLAY';
  showMenuView('home');
}

btnPauseRestart?.addEventListener('click', () => {
  if (engine.remote) return;
  menuOverlay.classList.add('hidden');
  settingsOverlay.classList.add('hidden');
  victoryOverlay.classList.add('hidden');
  shopOverlay.classList.add('hidden');
  startLocalMatch({
    username: playerName.value.trim(),
    ...saveMatchOptions(),
    modeId: engine.selectedModeId || selectedModeId,
    mapId: engine.terrain?.mapDef?.id || selectedMapId,
  });
});

btnPauseQuit?.addEventListener('click', returnToMainMenu);

btnRematch.addEventListener('click', () => {
  if (engine.remote) {
    engine.remote.hostAction('restart', { options: engine.remote.lastState.options });
    return;
  }
  victoryOverlay.classList.add('hidden');
  startLocalMatch({
    username: playerName.value.trim(),
    ...saveMatchOptions(),
    modeId: selectedModeId,
    mapId: selectedMapId,
  });
});

btnBackMenu.addEventListener('click', returnToMainMenu);

btnOpenShop.addEventListener('click', () => engine.toggleShop(true));
btnCloseShop.addEventListener('click', () => engine.toggleShop(false));
btnShopDeploy?.addEventListener('click', () => engine.deployFromShop());

// Server connection tab and same-origin website login share one client.
const serverOverlay = document.getElementById('server-connection-overlay');
const connectionForm = document.getElementById('server-connection-form');
const serverAddressInput = document.getElementById('server-address');
const usernameInput = document.getElementById('server-username');
const passwordInput = document.getElementById('server-password');
const connectionStatus = document.getElementById('server-connection-status');
const joinButton = document.getElementById('btn-server-join');
const serverButton = document.getElementById('btn-server-connection');
const networkControls = document.getElementById('network-menu-controls');
const networkStatus = document.getElementById('network-game-status');
const networkMenuStatus = document.getElementById('network-menu-status');
const networkError = document.getElementById('network-menu-error');
const hostPause = document.getElementById('btn-network-pause');
const hostTransfer = document.getElementById('btn-network-transfer');
const transferLabel = document.getElementById('network-transfer-label');
const transferSelect = document.getElementById('network-transfer');
const hostedWebsite = Boolean(document.querySelector('meta[name="toy-soldier-server"]'));
let connecting = null;
let rosterSignature = '';

const playerName = document.getElementById('player-name');
const profileRow = document.getElementById('profile-row');
const notice = document.getElementById('quick-notice');
const codeInput = document.getElementById('join-code');
const invite = document.getElementById('quick-invite');
const codeDisplay = document.getElementById('room-code');
const inviteNote = document.getElementById('invite-note');
const passwordLabel = document.querySelector('label[for="server-password"]');
const nameHelp = 'Use 1–24 letters, numbers, spaces, periods, hyphens or underscores.';
const nameKey = 'toy_soldier_username';
let connectionType = 'server';
let storedName;
try { storedName = localStorage.getItem(nameKey); } catch {}
if (!validName(storedName)) {
  try { storedName = sessionStorage.getItem(nameKey); } catch {}
}
playerName.value = validName(storedName) ? storedName : 'Scout-' + Math.floor(1000 + Math.random() * 9000);
function rememberName(name) {
  if (!validName(name)) return;
  playerName.value = name.trim();
  playerName.setCustomValidity('');
  try { localStorage.setItem(nameKey, playerName.value); } catch {}
  try { sessionStorage.setItem(nameKey, playerName.value); } catch {}
}
function checkName(input) {
  input.setCustomValidity(validName(input.value) ? '' : nameHelp);
  return input.reportValidity();
}
playerName.addEventListener('change', () => rememberName(playerName.value));
playerName.addEventListener('input', () => {
  if (validName(playerName.value)) {
    const clean = playerName.value.trim();
    try { localStorage.setItem(nameKey, clean); } catch {}
    try { sessionStorage.setItem(nameKey, clean); } catch {}
  }
});
for (const input of [playerName, usernameInput, codeInput]) {
  input.addEventListener('input', () => input.setCustomValidity(''));
}
function showNotice(message) {
  notice.textContent = message;
  notice.classList.toggle('hidden', !message);
}
function openConnection(type = 'server') {
  if (engine.remote || connecting) return;
  connectionType = type;
  showNotice('');
  const hosting = type === 'host', dedicated = type === 'server';
  const mode = listGameModes().find(m => m.id === selectedModeId);
  const size = readMatchOptions().teamSize;
  const title = document.getElementById('connect-title');
  const emphasis = document.createElement('span');
  emphasis.textContent = dedicated ? 'CONNECTION' : hosting ? 'HOST' : 'GAME';
  title.replaceChildren(dedicated ? 'SERVER ' : hosting ? 'QUICK ' : 'JOIN ', emphasis);
  document.getElementById('connect-hint').textContent = dedicated ? 'Join a dedicated Toy Soldier match.' :
    hosting ? getMap(selectedMapId).name + ' · ' + mode.name + ' · ' + size + 'v' + size +
      ' · Up to ' + Math.min(8, size * 2) + ' people, with bots filling open slots.' :
      'Paste the code from your friend’s game to join from this computer.';
  document.getElementById('quick-hint').classList.toggle('hidden', dedicated);
  passwordLabel.textContent = dedicated ? 'Server password (optional)' :
    hosting ? 'Match password (optional)' : 'Match password (if required)';
  for (const [field, visible] of [[serverAddressInput, dedicated], [codeInput, type === 'join']]) {
    field.required = visible;
    field.disabled = !visible;
    field.classList.toggle('hidden', !visible);
    field.labels[0].classList.toggle('hidden', !visible);
    field.setCustomValidity('');
  }
  codeInput.value = '';
  joinButton.textContent = hosting ? 'CREATE MATCH' : 'JOIN GAME';
  menuOverlay.classList.add('hidden'); victoryOverlay.classList.add('hidden');
  settingsOverlay.classList.add('hidden'); serverOverlay.classList.remove('hidden');
  connectionStatus.textContent = '';
  joinButton.disabled = false;
  if (hostedWebsite) {
    serverAddressInput.value = location.origin;
    serverAddressInput.readOnly = true;
  } else {
    try { serverAddressInput.value = localStorage.getItem('toy_soldier_server') ?? ''; } catch {}
  }
  usernameInput.value = playerName.value;
  usernameInput.setCustomValidity('');
  passwordInput.value = '';
  if (type === 'join') codeInput.focus();
  else { usernameInput.focus(); usernameInput.select(); }
}
function backFromConnection() {
  if (connecting) { const s = connecting; connecting = null; s.close(); }
  passwordInput.value = '';
  serverOverlay.classList.add('hidden');
  menuOverlay.classList.remove('hidden');
}
function disconnected(reason, session) {
  if (connecting !== session) return;
  connecting = null;
  networkControls.classList.add('hidden'); networkStatus.classList.add('hidden');
  profileRow.classList.remove('hidden');
  invite.classList.add('hidden');
  codeDisplay.value = '';
  btnResume.classList.remove('quick-start');
  menuHomeActions.prepend(btnResume);
  serverButton.classList.remove('hidden'); btnPlay.disabled = false; btnRematch.disabled = false;
  btnOpenPlay.disabled = false; btnOpenPlay.classList.remove('hidden'); btnOpenPlay.textContent = 'PLAY';
  btnBackMenu.textContent = 'CHANGE MODE'; btnResume.textContent = 'RESUME';
  victoryOverlay.classList.add('hidden'); settingsOverlay.classList.add('hidden');
  shopOverlay.classList.add('hidden'); btnResume.classList.add('hidden');
  btnPlay.classList.remove('hidden');
  selectedMultiplayer = 'solo';
  updateLaunchLabel(); networkError.textContent = ''; rosterSignature = '';
  showMenuView('home');
  joinButton.disabled = false; passwordInput.value = '';
  if (session.isQuick && session.lastState) {
    serverOverlay.classList.add('hidden');
    menuOverlay.classList.remove('hidden');
    showNotice(reason === 'Disconnected.' ? (session.creator ? 'Match closed.' : 'You left the match.') : reason);
    return;
  }
  menuOverlay.classList.add('hidden'); serverOverlay.classList.remove('hidden');
  connectionStatus.textContent = reason;
}
document.getElementById('copy-invite').addEventListener('click', async () => {
  const session = connecting;
  try {
    await navigator.clipboard.writeText(codeDisplay.value);
    inviteNote.textContent = 'Room code copied. Keep this tab open while you play.';
  } catch {
    codeDisplay.select();
    inviteNote.textContent = 'Code selected. Press Ctrl+C or ⌘C to copy.';
  }
  setTimeout(() => { if (session === connecting) inviteNote.textContent = session.hint; }, 3500);
});
function updateConnected(session, packet, changed) {
  if (connecting !== session) return;
  const isHost = packet.host === session.id;
  serverOverlay.classList.add('hidden');
  serverButton.classList.add('hidden'); networkControls.classList.remove('hidden'); networkStatus.classList.remove('hidden');
  const hostName = packet.players.find(p => p.id === packet.host)?.name ?? '';
  const label = `${packet.status.serverName} · ${session.username}${isHost ? ' (HOST)' : ''} · ${packet.status.players}/${packet.status.capacity}${packet.world.paused ? ' · MATCH PAUSED' : ''}`;
  networkStatus.textContent = label;
  networkMenuStatus.textContent = `${label} · Host: ${hostName}`;
  if (session.isQuick) {
    btnResume.textContent = isHost && packet.world.paused ? 'START / RESUME' : 'ENTER MATCH';
    if (changed) {
      session.hint = session.creator ? 'Share this code with friends. Keep your game open until the match ends.' :
        'The match ends when the creator leaves.';
      inviteNote.textContent = session.hint;
      codeDisplay.value = roomCode(session.socket.roomId);
      invite.classList.remove('hidden');
      document.querySelector('#network-menu-controls .network-actions').prepend(btnResume);
      btnResume.classList.add('quick-start');
      menuOverlay.querySelector('.menu-card').scrollTop = 0;
    }
  }
  hostPause.classList.toggle('hidden', !isHost || (session.isQuick && packet.world.paused));
  hostPause.textContent = packet.world.paused ? 'RESUME MATCH' : 'PAUSE MATCH';
  hostTransfer.classList.toggle('hidden', !isHost);
  transferLabel.classList.toggle('hidden', !isHost);
  btnPlay.disabled = !isHost;
  btnPlay.classList.toggle('hidden', !isHost);
  btnPlay.textContent = 'RESTART MATCH';
  btnOpenPlay.disabled = !isHost;
  btnOpenPlay.classList.toggle('hidden', !isHost);
  btnOpenPlay.textContent = 'CHANGE MATCH';
  btnRematch.disabled = !isHost;
  btnBackMenu.textContent = 'DISCONNECT';
  const others = packet.players.filter(p => p.id !== session.id);
  const signature = JSON.stringify(others.map(p => [p.id,p.name]));
  if (signature !== rosterSignature) {
    const selected = transferSelect.value;
    transferSelect.replaceChildren(...others.map(p => { const option = document.createElement('option'); option.value = p.id; option.textContent = p.name; return option; }));
    if (others.some(p => p.id === selected)) transferSelect.value = selected;
    rosterSignature = signature;
  }
  hostTransfer.disabled = others.length === 0;
  if (!others.length) {
    hostTransfer.classList.add('hidden');
    transferLabel.classList.add('hidden');
  }
  if (changed) {
    enteringRemoteMatch = true;
    victoryOverlay.classList.add('hidden'); networkError.textContent = '';
    showMenuView('home');
    selectedMapId = packet.options.mapId; selectedModeId = packet.options.modeId;
    renderMatchOptions(packet.options);
    [...mapPills.children].forEach((b,i) => b.classList.toggle('active', listMaps()[i]?.id === selectedMapId));
    [...gameModePills.children].forEach((b,i) => b.classList.toggle('active', listGameModes()[i]?.id === selectedModeId));
    updateMapDesc();
    btnResume.classList.remove('hidden');
    if (!session.isQuick) btnResume.textContent = 'ENTER MATCH';
    profileRow.classList.add('hidden');
    menuOverlay.classList.remove('hidden');
    rememberName(session.username);
    if (!session.isQuick) {
      try { localStorage.setItem('toy_soldier_server', session.url); } catch {}
    }
    passwordInput.value = '';
  }
}
serverButton.addEventListener('click', () => openConnection());
btnQuickHost.addEventListener('click', () => {
  if (engine.remote) return;
  selectedMultiplayer = 'host';
  updateLaunchLabel();
  confirmChoice(btnQuickHost, () => goToStep('map'));
});
const quickJoin = document.getElementById('quick-join');
quickJoin.addEventListener('click', () => confirmChoice(quickJoin, () => openConnection('join')));
document.getElementById('btn-server-back').addEventListener('click', backFromConnection);
connectionForm.addEventListener('submit', event => {
  event.preventDefault();
  if (connecting || !checkName(usernameInput)) return;
  const roomId = connectionType === 'join' ? parseRoomCode(codeInput.value) : null;
  if (connectionType === 'join' && !roomId) {
    codeInput.setCustomValidity('Enter the 12-character code shown in the host’s game.');
    codeInput.reportValidity();
    return;
  }
  if (engine.running) engine.returnToMenu();
  let session;
  session = new RemoteSession(engine, {
    onState: (packet, changed) => updateConnected(session, packet, changed),
    onError: message => {
      if (session.connected) networkError.textContent = message;
      else connectionStatus.textContent = message;
    },
    onClose: reason => disconnected(reason, session),
  });
  connecting = session;
  try {
    connectionStatus.textContent = 'Connecting…'; joinButton.disabled = true;
    if (connectionType === 'server') {
      session.connect(serverAddressInput.value.trim(), usernameInput.value, passwordInput.value);
    } else {
      connectionStatus.textContent = connectionType === 'host' ? 'Creating room…' : 'Looking for the host…';
      session.quick({
        roomId, username: usernameInput.value, password: passwordInput.value,
        options: { ...saveMatchOptions(), modeId: selectedModeId, mapId: selectedMapId },
        onStatus: message => {
          if (session === connecting) (session.connected ? networkError : connectionStatus).textContent = message;
        },
      }).catch(error => session.close(error.message));
      passwordInput.value = '';
    }
  } catch (error) { session.close(error.message); }
});
document.getElementById('btn-network-disconnect').addEventListener('click', () => engine.remote?.close());
hostPause.addEventListener('click', () => engine.remote?.hostAction('pause', { paused: !engine.remote.lastState.world.paused }));
hostTransfer.addEventListener('click', () => { if (transferSelect.value) engine.remote?.hostAction('transfer', { id: transferSelect.value }); });
if (hostedWebsite) openConnection();
