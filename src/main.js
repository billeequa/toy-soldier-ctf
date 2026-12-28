import { GameEngine } from './core/Engine.js';
import { normalizeMatchOptions } from './core/MatchOptions.js';
import { listGameModes } from './registries/gameModes.js';
import { listMaps, getMap } from './registries/maps.js';

const STORAGE_KEY = 'toy_soldier_settings_v2';
const MATCH_STORAGE_KEY = 'toy_soldier_match_options';
const LEGACY_STORAGE_KEY = 'toy_soldier_settings';

const DEFAULT_SETTINGS = {
  targetFps: 144, // Zero disables the additional game cap.
  renderScale: 0.9,
  shadowQuality: 'medium',
  drawDistance: 'far',
  foliageDensity: 'high',
  effectQuality: 'full',
  fov: 70,
  shakeScale: 1.0,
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

const GRAPHICS_PRESETS = {
  performance: { targetFps: 144, renderScale: 0.65, shadowQuality: 'off', drawDistance: 'short', foliageDensity: 'low', effectQuality: 'reduced' },
  balanced: { renderScale: 0.9, shadowQuality: 'medium', drawDistance: 'far', foliageDensity: 'high', effectQuality: 'full' },
  high: { renderScale: 1.0, shadowQuality: 'high', drawDistance: 'far', foliageDensity: 'high', effectQuality: 'full' },
  ultra: { renderScale: 1.0, shadowQuality: 'high', drawDistance: 'ultra', foliageDensity: 'high', effectQuality: 'full' },
};

const canvas = document.getElementById('game-canvas');
const gameRoot = document.getElementById('game-root');
const fullscreenButtons = document.querySelectorAll('[data-fullscreen]');
const fullscreenStatus = document.getElementById('fullscreen-status');
let fullscreenStatusTimer;
const menuOverlay = document.getElementById('menu-overlay');
const settingsOverlay = document.getElementById('settings-overlay');
const victoryOverlay = document.getElementById('victory-overlay');
const victoryTitle = document.getElementById('victory-title');
const victoryStats = document.getElementById('victory-stats');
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

const mapPills = document.getElementById('map-pills');
const mapDesc = document.getElementById('map-desc');
const teamSizePills = document.getElementById('team-size-pills');
const teamSizeInput = document.getElementById('match-team-size');
const difficultyInput = document.getElementById('match-difficulty');
const ticketInput = document.getElementById('match-tickets');
const vehicleInputs = [...document.querySelectorAll('#match-vehicles input')];
const gameModePills = document.getElementById('game-mode-pills');

// Settings controls
const settingsTabs = document.getElementById('settings-tabs');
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

const toggleFps = document.getElementById('toggle-fps');
const toggleInvertY = document.getElementById('toggle-invert-y');
const toggleInvertHeli = document.getElementById('toggle-invert-heli');
const toggleMinimap = document.getElementById('toggle-minimap');
const toggleKillfeed = document.getElementById('toggle-killfeed');
const toggleMute = document.getElementById('toggle-mute');

let selectedMapId = 'rolling_hills';
let selectedModeId = 'ctf';
let currentSettings = { ...DEFAULT_SETTINGS };

const engine = new GameEngine(canvas, {
  onPauseChange(paused) {
    if (!paused) settingsOverlay.classList.add('hidden');
    menuOverlay.classList.toggle('hidden', !paused || !settingsOverlay.classList.contains('hidden'));
    btnResume.classList.toggle('hidden', !engine.running);
    btnPlay.textContent = engine.running ? 'RESTART MATCH' : 'PLAY MATCH';
  },
  onShopChange(open) {
    shopOverlay.classList.toggle('hidden', !open);
  },
  onMatchEnd(winnerTeam, eng) {
    victoryTitle.textContent = `${winnerTeam.toUpperCase()} TEAM WINS!`;
    victoryTitle.style.color = winnerTeam === 'blue' ? '#60a5fa' : '#f87171';
    const p = eng.player;
    victoryStats.textContent = p
      ? `Your stats: ${p.kills} Kills | ${p.deaths} Deaths | ${p.points} Points remaining`
      : '';
    victoryOverlay.classList.remove('hidden');
  },
});

window.__TOY_SOLDIER_ENGINE__ = engine;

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

for (const button of fullscreenButtons) button.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', updateFullscreenButtons);
updateFullscreenButtons();

window.addEventListener('keydown', (e) => {
  if (e.code === 'F10' && document.fullscreenEnabled && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    if (!e.repeat) toggleFullscreen();
  } else if (e.code === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && engine.canToggleBattlefieldMap()) {
    e.preventDefault();
    if (!e.repeat) engine.setBattlefieldMapOpen(!engine.battlefieldMapOpen);
  } else if (e.code === 'Escape' && engine.battlefieldMapOpen) {
    e.preventDefault();
    engine.setBattlefieldMapOpen(false);
  } else if (e.code === 'Escape' && !settingsOverlay.classList.contains('hidden')) {
    e.preventDefault();
    closeSettings();
  }
});

// Tab navigation inside Settings screen
settingsTabs.querySelectorAll('.settings-tab').forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => {
    settingsTabs.querySelectorAll('.settings-tab').forEach((b) => b.classList.remove('active'));
    tabBtn.classList.add('active');
    const target = tabBtn.dataset.tab;
    document.querySelectorAll('.settings-pane').forEach((pane) => {
      pane.classList.toggle('hidden', pane.id !== `tab-${target}`);
    });
  });
});

function setActivePill(container, attr, value) {
  container.querySelectorAll('.pill').forEach((b) => {
    b.classList.toggle('active', String(b.dataset[attr]) === String(value));
  });
}

function detectMatchingPreset(s) {
  for (const [name, cfg] of Object.entries(GRAPHICS_PRESETS)) {
    if (
      (cfg.targetFps === undefined || s.targetFps === cfg.targetFps) &&
      Math.abs(s.renderScale - cfg.renderScale) < 0.01 &&
      s.shadowQuality === cfg.shadowQuality &&
      s.drawDistance === cfg.drawDistance &&
      s.foliageDensity === cfg.foliageDensity && s.effectQuality === cfg.effectQuality
    ) {
      return name;
    }
  }
  return '';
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

  sliderRenderScale.value = String(Math.round(s.renderScale * 100));
  valRenderScale.textContent = `${Math.round(s.renderScale * 100)}%`;

  sliderFov.value = String(s.fov);
  valFov.textContent = `${s.fov}°`;

  sliderShake.value = String(Math.round(s.shakeScale * 100));
  valShake.textContent = `${Math.round(s.shakeScale * 100)}%`;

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

// Wire sliders
sliderRenderScale.addEventListener('input', () => commitSettings({ renderScale: Number(sliderRenderScale.value) / 100 }));
sliderFov.addEventListener('input', () => commitSettings({ fov: Number(sliderFov.value) }));
sliderShake.addEventListener('input', () => commitSettings({ shakeScale: Number(sliderShake.value) / 100 }));
sliderLook.addEventListener('input', () => commitSettings({ lookSensitivity: Number(sliderLook.value) }));
sliderAds.addEventListener('input', () => commitSettings({ adsSensitivity: Number(sliderAds.value) }));
sliderVol.addEventListener('input', () => commitSettings({ volume: Number(sliderVol.value) / 100 }));
sliderMusic.addEventListener('input', () => commitSettings({ musicVolume: Number(sliderMusic.value) / 100 }));

// Wire toggles
toggleFps.addEventListener('click', () => commitSettings({ showFps: !currentSettings.showFps }));
toggleInvertY.addEventListener('click', () => commitSettings({ invertY: !currentSettings.invertY }));
toggleInvertHeli.addEventListener('click', () => commitSettings({ invertHeliY: !currentSettings.invertHeliY }));
toggleMinimap.addEventListener('click', () => commitSettings({ showMinimap: !currentSettings.showMinimap }));
toggleKillfeed.addEventListener('click', () => commitSettings({ showKillFeed: !currentSettings.showKillFeed }));
toggleMute.addEventListener('click', () => commitSettings({ muted: !currentSettings.muted }));

btnSettingsReset.addEventListener('click', () => {
  currentSettings = { ...DEFAULT_SETTINGS };
  commitSettings();
});

loadSettings();

// Main Menu Map / Team / Mode selectors
function updateMapDesc() {
  const m = getMap(selectedMapId);
  mapDesc.textContent = m ? m.description : '';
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
    updateMapDesc();
    if (!engine.running) engine.loadMap(selectedMapId);
  });
  mapPills.appendChild(btn);
}
updateMapDesc();

function renderMatchOptions(options) {
  teamSizeInput.value = options.teamSize;
  setActivePill(teamSizePills, 'size', options.teamSize);
  difficultyInput.value = options.difficulty;
  ticketInput.value = options.tickets ?? '';
  for (const input of vehicleInputs) input.checked = options.vehicles[input.value];
}

function readMatchOptions() {
  return normalizeMatchOptions({
    teamSize: teamSizeInput.value,
    difficulty: difficultyInput.value,
    tickets: ticketInput.value,
    vehicles: Object.fromEntries(vehicleInputs.map((input) => [input.value, input.checked])),
  });
}

function saveMatchOptions(options = readMatchOptions()) {
  renderMatchOptions(options);
  try {
    localStorage.setItem(MATCH_STORAGE_KEY, JSON.stringify(options));
  } catch (_) {}
  return options;
}

try {
  renderMatchOptions(normalizeMatchOptions(JSON.parse(localStorage.getItem(MATCH_STORAGE_KEY))));
} catch (_) {
  renderMatchOptions(normalizeMatchOptions());
}

teamSizePills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    teamSizeInput.value = btn.dataset.size;
    saveMatchOptions();
  });
});
for (const input of [teamSizeInput, difficultyInput, ticketInput, ...vehicleInputs]) {
  input.addEventListener('change', () => saveMatchOptions());
}
document.getElementById('match-reset').addEventListener('click', () => saveMatchOptions(normalizeMatchOptions()));

for (const mode of listGameModes()) {
  const btn = document.createElement('button');
  btn.className = `pill${mode.id === selectedModeId ? ' active' : ''}`;
  btn.textContent = mode.name;
  btn.title = mode.description;
  btn.addEventListener('click', () => {
    gameModePills.querySelectorAll('.pill').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedModeId = mode.id;
  });
  gameModePills.appendChild(btn);
}

btnPlay.addEventListener('click', () => {
  menuOverlay.classList.add('hidden');
  settingsOverlay.classList.add('hidden');
  victoryOverlay.classList.add('hidden');
  shopOverlay.classList.add('hidden');
  engine.startMatch({
    ...saveMatchOptions(),
    modeId: selectedModeId,
    mapId: selectedMapId,
  });
});

btnResume.addEventListener('click', () => {
  settingsOverlay.classList.add('hidden');
  engine.setPaused(false);
});

btnRematch.addEventListener('click', () => {
  victoryOverlay.classList.add('hidden');
  engine.startMatch({
    ...saveMatchOptions(),
    modeId: selectedModeId,
    mapId: selectedMapId,
  });
});

btnBackMenu.addEventListener('click', () => {
  engine.returnToMenu();
  victoryOverlay.classList.add('hidden');
  settingsOverlay.classList.add('hidden');
  menuOverlay.classList.remove('hidden');
  btnResume.classList.add('hidden');
  btnPlay.textContent = 'PLAY MATCH';
});

btnOpenShop.addEventListener('click', () => engine.toggleShop(true));
btnCloseShop.addEventListener('click', () => engine.toggleShop(false));
