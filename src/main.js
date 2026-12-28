import { GameEngine } from './core/Engine.js';
import { listCharacterModels, getCharacterModel } from './registries/characterModels.js';
import { listGameModes } from './registries/gameModes.js';
import { listMaps, getMap } from './registries/maps.js';

const canvas = document.getElementById('game-canvas');
const menuOverlay = document.getElementById('menu-overlay');
const victoryOverlay = document.getElementById('victory-overlay');
const victoryTitle = document.getElementById('victory-title');
const victoryStats = document.getElementById('victory-stats');
const shopOverlay = document.getElementById('shop-overlay');

const btnPlay = document.getElementById('btn-play');
const btnResume = document.getElementById('btn-resume');
const btnRematch = document.getElementById('btn-rematch');
const btnBackMenu = document.getElementById('btn-back-menu');
const btnOpenShop = document.getElementById('btn-open-shop');
const btnCloseShop = document.getElementById('btn-close-shop');

const mapPills = document.getElementById('map-pills');
const mapDesc = document.getElementById('map-desc');
const teamSizePills = document.getElementById('team-size-pills');
const gameModePills = document.getElementById('game-mode-pills');
const modelPills = document.getElementById('model-pills');
const modelDesc = document.getElementById('model-desc');

const sliderLook = document.getElementById('slider-look-sens');
const sliderAds = document.getElementById('slider-ads-sens');
const sliderVol = document.getElementById('slider-volume');
const valLook = document.getElementById('val-look-sens');
const valAds = document.getElementById('val-ads-sens');
const valVol = document.getElementById('val-volume');

let selectedMapId = 'rolling_hills';
let selectedTeamSize = 5;
let selectedModeId = 'ctf';
let selectedModelId = 'toy_soldier';

const engine = new GameEngine(canvas, {
  onPauseChange(paused) {
    menuOverlay.classList.toggle('hidden', !paused);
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

// Restore & wire sensitivity & audio settings sliders
function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('toy_soldier_settings') || '{}');
    if (saved.lookSensitivity) sliderLook.value = String(saved.lookSensitivity);
    if (saved.adsSensitivity) sliderAds.value = String(saved.adsSensitivity);
    if (typeof saved.volume === 'number') sliderVol.value = String(Math.round(saved.volume * 100));
  } catch (_) {}
  syncSettings();
}

function syncSettings() {
  const lookSensitivity = Number(sliderLook.value);
  const adsSensitivity = Number(sliderAds.value);
  const volume = Number(sliderVol.value) / 100;
  valLook.textContent = `${lookSensitivity.toFixed(2)}x`;
  valAds.textContent = `${adsSensitivity.toFixed(2)}x`;
  valVol.textContent = `${Math.round(volume * 100)}%`;
  engine.applySettings({ lookSensitivity, adsSensitivity, volume });
  try {
    localStorage.setItem('toy_soldier_settings', JSON.stringify({ lookSensitivity, adsSensitivity, volume }));
  } catch (_) {}
}

sliderLook.addEventListener('input', syncSettings);
sliderAds.addEventListener('input', syncSettings);
sliderVol.addEventListener('input', syncSettings);
loadSettings();

// Populate Maps (with live 3D preview behind menu)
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
    if (!engine.running) {
      engine.loadMap(selectedMapId);
    }
  });
  mapPills.appendChild(btn);
}
updateMapDesc();

// Team Size pills (1v1, 3v3, 5v5, 10v10, 20v20)
teamSizePills.querySelectorAll('.pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    teamSizePills.querySelectorAll('.pill').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedTeamSize = Number(btn.dataset.size);
  });
});

// Game Modes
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

// Character Models
function updateModelDesc() {
  const m = getCharacterModel(selectedModelId);
  modelDesc.textContent = m ? m.description : '';
}

for (const model of listCharacterModels()) {
  const btn = document.createElement('button');
  btn.className = `pill${model.id === selectedModelId ? ' active' : ''}`;
  btn.textContent = `${model.name} (${model.scale}x)`;
  btn.title = model.description;
  btn.addEventListener('click', () => {
    modelPills.querySelectorAll('.pill').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedModelId = model.id;
    updateModelDesc();
  });
  modelPills.appendChild(btn);
}
updateModelDesc();

// Menu Buttons
btnPlay.addEventListener('click', () => {
  menuOverlay.classList.add('hidden');
  victoryOverlay.classList.add('hidden');
  shopOverlay.classList.add('hidden');
  engine.startMatch({
    teamSize: selectedTeamSize,
    modeId: selectedModeId,
    modelId: selectedModelId,
    mapId: selectedMapId,
  });
});

btnResume.addEventListener('click', () => {
  engine.setPaused(false);
});

btnRematch.addEventListener('click', () => {
  victoryOverlay.classList.add('hidden');
  engine.startMatch({
    teamSize: selectedTeamSize,
    modeId: selectedModeId,
    modelId: selectedModelId,
    mapId: selectedMapId,
  });
});

btnBackMenu.addEventListener('click', () => {
  victoryOverlay.classList.add('hidden');
  menuOverlay.classList.remove('hidden');
  btnResume.classList.add('hidden');
  btnPlay.textContent = 'PLAY MATCH';
});

btnOpenShop.addEventListener('click', () => engine.toggleShop(true));
btnCloseShop.addEventListener('click', () => engine.toggleShop(false));
