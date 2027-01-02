import { ArtilleryBatteries } from '../entities/Artillery.js';
import { CockpitPanel } from './CockpitPanel.js';
import { bindTabs } from './Tabs.js';
import * as THREE from '#three';
import { drawMinimap } from './BattlefieldMap.js';
import { HELI_STORES } from '../entities/HelicopterStores.js';
import { objectiveStatus } from './TacticalDeployment.js';
import { WEAPON_LIST, EQUIPMENT, SHOP_CONSUMABLES, getShotSpread } from '../registries/weapons.js';
import { DELTA_DRONE_COST } from '../entities/Drones.js';

// Writing the same words again still makes the browser lay out and repaint the
// panel around them, on top of the 3D picture, in every frame.
function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

export class HUD {
  constructor() {
    this.elHud = document.getElementById('hud');
    this.elScoreBlue = document.getElementById('score-blue');
    this.elScoreRed = document.getElementById('score-red');
    this.elModeName = document.getElementById('mode-name');
    this.elConquest = document.getElementById('conquest-status');
    this.elBlueFlag = document.getElementById('blue-flag-status');
    this.elRedFlag = document.getElementById('red-flag-status');
    this.elBanner = document.getElementById('banner-toast');
    this.elKillToast = document.getElementById('kill-toast');
    this.elMarkers = document.getElementById('objective-markers');
    this._markerPoint = new THREE.Vector3();
    this._killToasts = [];
    this.elCrosshair = document.getElementById('crosshair');
    this.elMuzzleWarning = document.getElementById('muzzle-warning');
    this.elHitmarker = document.getElementById('hitmarker');
    this.elSniperScope = document.getElementById('sniper-scope');
    this._splashPoint = new THREE.Vector3();
    this.cockpit = new CockpitPanel();
    this.elHeliScope = document.getElementById('heli-scope');
    this.elHeliScopeMode = document.getElementById('heli-scope-mode');
    this.elHeliHud = document.getElementById('heli-hud');
    this.elPrimary = document.getElementById('vehicle-primary');
    this.elGroundControls = this.elHeliHud.querySelector('.ground-controls');
    this.elFpvHud = document.getElementById('fpv-hud');
    this.elFpvMatch = document.getElementById('fpv-match');
    this.elFpvStats = document.getElementById('fpv-stats');
    this.elFpvOpVitals = document.getElementById('fpv-op-vitals');
    this.elFpvBoost = document.getElementById('fpv-boost');
    this.elHeliAlt = document.getElementById('heli-alt');
    this.elHeliSpd = document.getElementById('heli-spd');
    this.elHeliHdg = document.getElementById('heli-hdg');
    this.elHeliFlirElWrap = document.getElementById('heli-flir-el-wrap');
    this.elHeliFlirEl = document.getElementById('heli-flir-el');
    this.elHeliFlares = document.getElementById('heli-flares');
    this.elHeliHorizon = document.getElementById('heli-horizon');
    this.elHeliStore = document.getElementById('heli-store-status');
    this.elHeliStoreAmmo = document.getElementById('heli-store-ammo');
    this.elHeliStoreSlots = document.getElementById('heli-store-slots');
    this.elHeliHullFill = document.getElementById('heli-hull-fill');
    this.elHeliHullText = document.getElementById('heli-hull-text');
    this.elHeliArmorFill = document.getElementById('heli-armor-fill');
    this.elHeliArmorText = document.getElementById('heli-armor-text');
    this.elPrimaryBar = document.getElementById('vehicle-primary-bar');
    this.elSecondaryBar = document.getElementById('vehicle-secondary-bar');
    this.elHeliAamCard = document.getElementById('heli-aam-card');
    this.elHeliAamAmmo = document.getElementById('heli-aam-ammo');
    this.elHeliAamLock = document.getElementById('heli-aam-lock');
    this.elHeliAamBar = document.getElementById('heli-aam-bar');
    this.elTankTurretSvg = document.getElementById('tank-turret-svg');
    this.elTankSpeedVal = document.getElementById('tank-speed-val');
    this.elTankBarrelReticle = document.getElementById('tank-barrel-reticle');
    this.elTankTelemetry = document.getElementById('tank-telemetry');
    this._barrelProj = new THREE.Vector3();
    this.elHeliViewToggle = document.getElementById('heli-view-toggle');
    this.elHeliMarkerStatus = document.getElementById('heli-marker-status');
    this.elHeliMinigunAmmo = document.getElementById('heli-minigun-ammo');
    this.elHeliModePref = document.getElementById('heli-mode-pref');
    this.elHeliOrbitPrompt = document.getElementById('heli-orbit-prompt');
    this.elHeliWarning = document.getElementById('heli-warning');
    this.elFlirThreats = document.getElementById('flir-threat-boxes');
    this.elDamageNumbers = document.getElementById('damage-numbers');
    this.elShopChip = document.getElementById('btn-open-shop');
    this._flirProj = new THREE.Vector3();
    this._dmgProj = new THREE.Vector3();
    this._damageNumbers = [];
    this.elAAHud = document.getElementById('aa-hud');
    this.elAATitle = document.getElementById('aa-title');
    this.elAALockFill = document.getElementById('aa-lock-fill');
    this.elAAStatus = document.getElementById('aa-status');
    this.elInteract = document.getElementById('interact-prompt');
    this.elVehicleBanner = document.getElementById('vehicle-banner');
    this.elKillFeed = document.getElementById('kill-feed');
    this.elMinimapWrap = document.getElementById('minimap-wrap');
    this.elFpsCounter = document.getElementById('fps-counter');
    this.elDamageFlash = document.getElementById('damage-flash');
    this.elRespawn = document.getElementById('respawn-banner');
    this.elRespawnTimer = document.getElementById('respawn-timer');
    this.elRespawnWatch = document.getElementById('respawn-watch');
    this.elPoints = document.getElementById('player-points');
    this.elShieldFill = document.getElementById('shield-fill');
    this.elShieldText = document.getElementById('shield-text');
    this.elHpFill = document.getElementById('hp-fill');
    this.elHpText = document.getElementById('hp-text');
    this.elSprintFill = document.getElementById('sprint-fill');
    this.elSprintText = document.getElementById('sprint-text');
    this.elWeaponName = document.getElementById('weapon-name');
    this.elAmmoCur = document.getElementById('ammo-cur');
    this.elAmmoMax = document.getElementById('ammo-max');
    this.elAmmoRounds = document.getElementById('ammo-rounds');
    this.elEquipmentUse = document.getElementById('equipment-use');
    this.elInfantryLoadout = document.querySelector('.hud-bottom-right');
    this.elSquad = document.getElementById('squad-status');
    this.elSlots = document.getElementById('weapon-slots');
    this.elShopOverlay = document.getElementById('shop-overlay');
    this.elShopPoints = document.getElementById('shop-points');
    this.selectShopTab = bindTabs(document.getElementById('shop-tabs'));
    this.elShopItems = document.getElementById('shop-items');
    this.elShopDeployBtn = document.getElementById('btn-shop-deploy');
    this.elScoreboard = document.getElementById('scoreboard-overlay');
    this.elSbBlue = document.getElementById('sb-blue');
    this.elSbRed = document.getElementById('sb-red');
    this.minimapCanvas = document.getElementById('minimap');
    this._nextRadarRefresh = 0;
    this._nextScoreboardRefresh = 0;

    this.bannerTimer = 0;
    this.hitmarkerTimer = 0;
    this.damageFlashTimer = 0;
    this.damageFlashDuration = 0.35;
    this.killFeedItems = [];
    this._lastSlotsKey = '';
  }

  setVisible(visible) {
    this.elHud.classList.toggle('hidden', !visible);
  }

  applySettings(settings) {
    if (!settings) return;
    if (this.elFpsCounter) {
      this.elFpsCounter.classList.toggle('hidden', !settings.showFps);
    }
    if (this.elMinimapWrap) {
      this.elMinimapWrap.classList.toggle('hidden', settings.showMinimap === false);
    }
    if (this.elKillFeed) {
      this.elKillFeed.classList.toggle('hidden', settings.showKillFeed === false);
    }
    if (this.elCrosshair && settings.crosshairColor) {
      this.elCrosshair.style.setProperty('--ch-color', settings.crosshairColor);
      const sc = typeof settings.crosshairScale === 'number' ? settings.crosshairScale : 1.0;
      this.elCrosshair.style.transform = `translate(-50%, -50%) scale(${sc})`;
    }
  }

  updateFps(fps, frameMs, targetFps = 0) {
    if (!this.elFpsCounter || this.elFpsCounter.classList.contains('hidden')) return;
    const capLabel = targetFps > 0 ? ` / ${targetFps}` : '';
    this.elFpsCounter.textContent = `${Math.round(fps)} FPS${capLabel} (${frameMs.toFixed(1)} ms)`;
    this.elFpsCounter.style.color =
      fps >= 90 ? '#4ade80' : fps >= 55 ? '#38bdf8' : fps >= 30 ? '#fbbf24' : '#f87171';
  }

  showBanner(text, duration = 2.2, kind = '') {
    if (kind === 'kill') {
      const el = document.createElement('div');
      el.className = 'kill-toast-item';
      el.textContent = text;
      this.elKillToast.appendChild(el);
      this._killToasts.push({ el, life: duration });
      while (this._killToasts.length > 8) {
        const oldest = this._killToasts.shift();
        oldest?.el?.remove();
      }
      this.elKillToast.classList.remove('hidden');
      return;
    }
    const banner = this.elBanner;
    banner.textContent = text;
    banner.classList.remove('hidden');
    banner.classList.toggle('drone-warning', kind === 'drone');
    this.bannerTimer = duration;
  }

  showHitmarker(kind = 'hp') {
    this.elHitmarker.classList.remove('hidden');
    const col = ({shield:'#38bdf8', crack:'#d6f4ff', headshot:'#ffd45b', kill:'#ff3434', hp:'#f5f5f5'})[kind] ?? '#f5f5f5';
    this.elHitmarker.querySelectorAll('div').forEach((d) => {
      d.style.background = col;
      d.style.boxShadow = `0 0 6px ${col}`;
    });
    this.hitmarkerTimer = kind === 'kill' ? 0.25 : 0.16;
    this.elHitmarker.classList.toggle('kill', kind === 'kill');
  }

  showDamageDirection(source) {
    this.damageSource = source.clone();
    this.damageDirectionTimer = 0.85;
  }

  spawnDamageNumber(worldPos, amount, kind = 'hp', isKill = false) {
    if (!this.elDamageNumbers || !worldPos || amount <= 0) return;
    if (this._damageNumbers.length >= 28) {
      const oldest = this._damageNumbers.shift();
      oldest?.el?.remove();
    }
    const el = document.createElement('div');
    el.className = `dmg-pop ${kind}${isKill ? ' kill' : ''}`;
    el.textContent = kind === 'headshot' ? `${amount}!` : kind === 'ricochet' ? `RICOCHET ${amount}` : String(amount);
    this.elDamageNumbers.appendChild(el);
    const angle = (Math.random() - .5) * 2.12;
    const speed = 82 + Math.random() * 32;
    this._damageNumbers.push({
      worldPos: worldPos.clone(),
      vx: Math.sin(angle) * speed,
      vy: Math.cos(angle) * speed + 36,
      life: 0.82,
      maxLife: 0.82,
      el,
    });
  }

  _updateDamageNumbers(dt, camera) {
    if (!this._damageNumbers.length || !camera) return;
    camera.updateMatrixWorld();
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    for (let i = this._damageNumbers.length - 1; i >= 0; i--) {
      const d = this._damageNumbers[i];
      d.life -= dt;
      if (d.life <= 0) {
        d.el.remove();
        this._damageNumbers.splice(i, 1);
        continue;
      }
      this._dmgProj.copy(d.worldPos).project(camera);
      if (this._dmgProj.z < -1 || this._dmgProj.z > 1) {
        d.el.style.display = 'none';
        continue;
      }
      const sx = (this._dmgProj.x * 0.5 + 0.5) * w;
      const sy = (-this._dmgProj.y * 0.5 + 0.5) * h;
      const age = 1 - d.life / d.maxLife;
      const scale = 0.91 + 0.21 * Math.min(age / .16, 1);
      const dx = d.vx * (.13 + age * .69);
      const dy = 12 + d.vy * age - 126 * age * age;
      const alpha = age > 0.6 ? Math.max(0, 1 - (age - 0.6) / 0.4) : 1;
      d.el.style.display = 'block';
      d.el.style.left = Math.round(sx + (sx < 75 ? Math.abs(dx) : sx > w - 75 ? -Math.abs(dx) : dx)) + 'px';
      d.el.style.top = Math.round(sy - dy) + 'px';
      d.el.style.opacity = alpha.toFixed(2);
      d.el.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(2)})`;
    }
  }

  flashDamage(kind = 'red') {
    this.elDamageFlash.classList.remove('shield-hit', 'armor-hit');
    if (kind === 'shield') this.elDamageFlash.classList.add('shield-hit');
    else if (kind === 'armor') this.elDamageFlash.classList.add('armor-hit');
    this.damageFlashDuration = kind === 'red' ? 0.42 : 0.28;
    this.damageFlashTimer = this.damageFlashDuration;
    this.elDamageFlash.style.opacity = '1';
  }

  addKillFeed(killer, killerTeam, victim, victimTeam, weapon) {
    this.killFeedItems.unshift({
      killer, victim, weapon, team: killerTeam, victimTeam,
      life: 5.5,
    });
    if (this.killFeedItems.length > 5) this.killFeedItems.pop();
    this._renderKillFeed();
  }

  _renderKillFeed() {
    this.elKillFeed.innerHTML = '';
    for (const item of this.killFeedItems) {
      const div = document.createElement('div');
      div.className = `kf-item ${item.team}`;
      for (const [text, name] of [[item.killer, item.team], [item.weapon, 'weapon'], [item.victim, item.victimTeam]]) {
        const part = document.createElement('span');
        part.className = `kf-${name}`;
        part.textContent = text;
        div.append(part);
      }
      this.elKillFeed.appendChild(div);
    }
  }

  update(dt, engine) {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.elBanner.classList.add('hidden');
    }

    if (this._killToasts.length) {
      for (let i = this._killToasts.length - 1; i >= 0; i--) {
        this._killToasts[i].life -= dt;
        if (this._killToasts[i].life <= 0) {
          this._killToasts[i].el.remove();
          this._killToasts.splice(i, 1);
        }
      }
      if (!this._killToasts.length) this.elKillToast.classList.add('hidden');
    }

    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.elHitmarker.classList.add('hidden');
    }

    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer -= dt;
      this.elDamageFlash.style.opacity = String(Math.max(0, this.damageFlashTimer / this.damageFlashDuration));
    }

    this._updateDamageNumbers(dt, engine.camera);

    let kfChanged = false;
    for (let i = this.killFeedItems.length - 1; i >= 0; i--) {
      this.killFeedItems[i].life -= dt;
      if (this.killFeedItems[i].life <= 0) {
        this.killFeedItems.splice(i, 1);
        kfChanged = true;
      }
    }
    if (kfChanged) this._renderKillFeed();

    const player = engine.player;
    if (!player) return;

    if (engine.mode) {
      const st = engine.mode.getHUDStatus();
      setText(this.elModeName, st.modeTitle);
      setText(this.elScoreBlue, String(st.blueScore));
      setText(this.elScoreRed, String(st.redScore));
      setText(this.elBlueFlag, st.blueSub);
      setText(this.elRedFlag, st.redSub);
      this.elConquest.classList.toggle('hidden', !st.objectives);
      if (st.objectives) this._renderObjectives(st.objectives);
      this._updateObjectiveMarkers(engine, st.objectives);
    }

    // Points, Shield, Health
    setText(this.elPoints, String(player.points));
    if (this.elShopChip && typeof engine.canUseShop === 'function') {
      const canShop = engine.canUseShop(player);
      this.elShopChip.classList.toggle('locked-out', !canShop);
      setText(this.elShopChip, canShop ? '[B] STORE' : 'STORE AT ARMORY');
    }

    const shPct = Math.max(0, Math.min(100, (player.shield / player.maxShield) * 100));
    this.elShieldFill.style.width = `${shPct}%`;
    setText(this.elShieldText, `SHIELD ${Math.ceil(player.shield)} / ${player.maxShield}`);

    const hpPct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
    this.elHpFill.style.width = `${hpPct}%`;
    this.elHpFill.style.background =
      hpPct > 50
        ? 'linear-gradient(90deg, #22c55e, #4ade80)'
        : hpPct > 25
          ? 'linear-gradient(90deg, #f59e0b, #fbbf24)'
          : 'linear-gradient(90deg, #dc2626, #f87171)';
    setText(this.elHpText, `${Math.ceil(player.hp)} / ${player.maxHp}`);
    this.elHud.classList.toggle('critical', player.alive && !engine.deployment && hpPct < 35);

    // Timed Sprint Stamina & Cooldown Bar
    const spPct = Math.round(player.sprintStamina * 100);
    this.elSprintFill.parentElement.classList.toggle('idle', spPct >= 99 && player.sprintCooldown <= 0 && !player.isSprinting);
    this.elSprintFill.style.width = `${spPct}%`;
    if (player.sprintCooldown > 0) {
      this.elSprintFill.style.background = '#ef4444';
      setText(this.elSprintText, `SPRINT COOLDOWN ${player.sprintCooldown.toFixed(1)}s`);
    } else if (player.isSprinting) {
      this.elSprintFill.style.background = 'linear-gradient(90deg, #f97316, #fde047)';
      setText(this.elSprintText, `SPRINTING (${spPct}%)`);
    } else {
      this.elSprintFill.style.background = 'linear-gradient(90deg, #f59e0b, #fde047)';
      setText(this.elSprintText, player.sprintToggled ? 'SPRINT [SHIFT] ON' : spPct >= 99 ? 'SPRINT [SHIFT] OFF' : `RECHARGING (${spPct}%)`);
    }

    const watching = engine.spectator?.active ? engine.spectator.target : null;
    this.elHud.classList.toggle('spectating', Boolean(watching));
    this.elRespawnWatch.classList.toggle('hidden', !watching);
    if (watching && this.elRespawnWatch.children[0].textContent !== watching.name) this.elRespawnWatch.children[0].textContent = watching.name;
    if (!player.alive && (!engine.deployment || watching)) {
      this.elRespawn.classList.remove('hidden');
      const ready = engine.deployment?.remaining <= 0;
      setText(this.elRespawnTimer, engine.deployment ? (ready ? 'Ready to deploy. Press Enter for the map.' : `Deploy in ${Math.ceil(engine.deployment.remaining)}. Press Enter for the map.`) : player.eliminated ? 'No lives remaining. Your team is still fighting.' : `Respawning in ${Math.max(1, Math.ceil(player.respawnTimer))}...`);
    } else {
      this.elRespawn.classList.add('hidden');
    }

    const activeDrone = player.alive && player.activeDrone && player.activeDrone.alive ? player.activeDrone : null;
    const inFpv = Boolean(activeDrone && !activeDrone.throwTime);
    const inAircraft = player.alive && player.vehicle?.type === 'helicopter' && !activeDrone;
    const inTank = player.alive && player.vehicle?.type === 'tank' && player.seatIndex === 0 && !activeDrone;
    const gunning = player.alive && player.vehicle?.type === 'jeep' && player.seatIndex === 1 && !activeDrone;
    const groundPanel = inTank || gunning;
    this.elHud.classList.toggle('piloting-heli', inAircraft || groundPanel);
    this.elHud.classList.toggle('piloting-tank', inTank);
    this.elInfantryLoadout.classList.toggle('hidden', inAircraft || groundPanel || player.vehicle?.type === 'tank' || inFpv);
    if (!this.elInfantryLoadout.classList.contains('hidden')) this._updateInfantryLoadout(player);
    const { squad } = engine;
    this.elSquad.classList.toggle('hidden', !squad?.order);
    if (squad?.order) {
      const active = squad.members.filter(({ soldier }) => soldier.alive).length;
      const status = 'SQUAD ' + active + '/' + squad.members.length + ' · ' + squad.label;
      setText(this.elSquad, status);
    }
    this.elHud.classList.toggle('piloting-drone', inFpv);

    this.elFpvHud.classList.toggle('hidden', !inFpv);
    if (inFpv) {
      const dr = activeDrone;
      const battery = Math.max(0, Math.ceil(dr.battery / dr.maxBattery * 100));
      setText(this.elFpvBoost, dr.boostRemaining > 0 ? 'Boost ' + dr.boostRemaining.toFixed(1) + 's' :
        dr.boostUsed ? 'Boost used' : battery <= 20 ? 'Boost unavailable' : 'Boost ready');
      const dist = Math.round(dr.position.distanceTo(player.position));
      const spd = Math.round(dr.velocity.length());
      const topEl = this.elFpvHud.querySelector('.fpv-top');
      this.elFpvHud.classList.toggle('fixed-wing', dr.kind === 'delta_kamikaze');
      const spotting = dr.kind === 'spotter';
      this.elFpvHud.classList.toggle('spotter', spotting);
      if (spotting) {
        if (topEl) setText(topEl, dr.overhead ? '● SPOTTER DRONE — OVERHEAD CAMERA' : '● SPOTTER DRONE — NOSE CAMERA');
        setText(this.elFpvStats, `BAT ${battery}% • ALT ${Math.round(dr.altitudeAGL)}m • SPD ${spd} m/s • HP ${Math.ceil(dr.hp)}`);
        this._updateSpotter(engine, dr);
      } else if (dr.kind === 'delta_kamikaze') {
        if (topEl) setText(topEl, '● DELTA-WING PUSHER-PROP KAMIKAZE DRONE — LIVE LINK');
        setText(this.elFpvStats, `ALT ${Math.round(dr.altitudeAGL)}m • SPD ${spd} m/s • FUEL ${battery}% • DIST ${dist}m • HP ${Math.ceil(dr.hp)}`);
      } else {
        if (topEl) setText(topEl, dr.kind === 'hex_fpv' ? '● FPV HEX — SHAPED CHARGE' : '● FPV QUAD — STANDARD');
        setText(this.elFpvStats, `BAT ${battery}% • SPD ${spd} m/s • DIST ${dist}m • HP ${Math.ceil(dr.hp)}`);
      }
      if (this.elFpvMatch && engine.mode) {
        const st = engine.mode.getHUDStatus();
        let extra = '';
        if (st.objectives) {
          const blueOwned = st.objectives.filter(o => o.owner === 'blue').length;
          const redOwned = st.objectives.filter(o => o.owner === 'red').length;
          extra = ` · OBJ B${blueOwned}/R${redOwned}`;
        } else if (/TAKEN|DROPPED/i.test(st.blueSub) || /TAKEN|DROPPED/i.test(st.redSub)) {
          extra = ` · ${st.blueSub} | ${st.redSub}`;
        }
        setText(this.elFpvMatch, `BLUE ${st.blueScore} — ${st.redScore} RED · ${st.modeTitle}${extra}`);
      }
      if (this.elFpvOpVitals) {
        const opHp = Math.ceil(player.hp);
        const opSh = Math.ceil(player.shield);
        setText(this.elFpvOpVitals, `OPERATOR HP ${opHp} • SHD ${opSh} • ${player.points} PTS`);
        this.elFpvOpVitals.classList.toggle('low', opHp < 60);
      }
    }

    const sniperScoped = Boolean(player.alive && !activeDrone && engine.cameraRig && engine.cameraRig.isSniperScoped);
    this.elSniperScope.classList.toggle('hidden', !sniperScoped);

    const inHeli = Boolean(player.alive && !activeDrone && player.vehicle && player.vehicle.type === 'helicopter');
    const heli = inHeli ? player.vehicle : null;
    const heliScoped = Boolean(heli && heli.isScopedGunnerActive());

    this.cockpit.attach(inHeli && !heliScoped ? heli : null);
    this.elHeliHud.classList.toggle('hidden', !inHeli && !groundPanel);
    this.elHeliHud.classList.toggle('in-cockpit', inHeli && !heliScoped);
    this.elHeliHud.classList.toggle('ground', groundPanel);
    this.elHeliHud.classList.toggle('tank-hud', inTank);
    this.elHeliHud.classList.toggle('sighted', inTank && sniperScoped);
    this.elHeliHud.classList.toggle('technical', gunning);
    if (inHeli || groundPanel) {
      const v = player.vehicle;
      this.elHeliHullFill.style.width = Math.max(0, v.hp / v.maxHp * 100) + '%';
      setText(this.elHeliHullText, (inTank ? 'HULL ' : inHeli ? 'HULL ' : 'TRUCK ') + Math.ceil(v.hp));
      if (this.elHeliArmorFill && this.elHeliArmorText) {
        const armorPct = v.maxArmor > 0 ? Math.max(0, (v.armor / v.maxArmor) * 100) : 0;
        this.elHeliArmorFill.style.width = `${armorPct}%`;
        setText(this.elHeliArmorText, `ARMOR ${Math.ceil(v.armor)}`);
      }
      setText(this.elPrimary, inHeli ? 'M134 Minigun' : inTank ? '105mm' : 'Mounted MG');
      if (groundPanel) this._updateGroundPanel(v, inTank, engine);
    }
    if (this.elTankBarrelReticle) {
      if (inTank && engine.camera) {
        this._updateTankBarrelReticle(player.vehicle, engine);
      } else {
        this.elTankBarrelReticle.classList.add('hidden');
      }
    }
    this.elHeliHud.classList.toggle('flir-active', heliScoped);
    this.elHeliScope.classList.toggle('hidden', !heliScoped);
    this.elCrosshair.classList.toggle('hidden', sniperScoped || heliScoped || inFpv);
    const spread = !player.vehicle && !activeDrone && !player.equippedGearId && !player.manpadsRaised ? getShotSpread(player, engine.cameraRig.adsAmount > 0.5) : null;
    const pixels = spread === null ? 6 : Math.tan(spread) * window.innerHeight / (2 * Math.tan(engine.camera.fov * Math.PI / 360));
    const bloom = Math.max(-4, Math.min(65, pixels - 6));
    this.elCrosshair.style.setProperty('--ch-bloom', `${bloom.toFixed(1)}px`);
    const damageDir = document.getElementById('damage-direction');
    if (this.damageDirectionTimer > 0 && player.alive) {
      this.damageDirectionTimer -= dt;
      const delta = this.damageSource.clone().sub(player.position);
      const angle = engine.cameraRig.yaw - Math.atan2(delta.x, delta.z);
      damageDir.style.transform = `translate(-50%, -50%) rotate(${angle}rad)`;
      damageDir.style.opacity = Math.min(1, this.damageDirectionTimer * 3);
      damageDir.classList.remove('hidden');
    } else damageDir.classList.add('hidden');
    const blocked = player.alive && !player.vehicle && !activeDrone && engine.muzzleBlocked;
    this.elCrosshair.classList.toggle('muzzle-blocked', blocked);
    this.elMuzzleWarning.classList.toggle('hidden', !blocked);

    if (heli) {
      const flareTxt = heli.flareCooldown <= 0 ? 'READY' : `${heli.flareCooldown.toFixed(1)}s`;
      this._updateHelicopterPanel(engine, player, heli, heliScoped, flareTxt);

      if (heli.incomingMissile) {
        this.elHeliWarning.classList.remove('hidden');
        this.elHeliWarning.classList.add('sam-launch');
        setText(this.elHeliWarning, `⚠ INCOMING MISSILE · FLARES [R] · ${flareTxt}`);
      } else if (heli.isBeingLocked && (heli.samLockProgress || 0) > 0.12) {
        this.elHeliWarning.classList.remove('hidden');
        this.elHeliWarning.classList.remove('sam-launch');
        const rem = Math.max(0.1, heli.samLockRemaining ?? 0).toFixed(1);
        setText(this.elHeliWarning, `▲ SAM LOCK · ${rem}s TO LAUNCH · READY FLARES [R]`);
      } else {
        this.elHeliWarning.classList.add('hidden');
        this.elHeliWarning.classList.remove('sam-launch');
      }

      if (heliScoped || heli.stores.airLock) {
        this._updateFlirThreatBoxes(engine, heli, heliScoped);
      } else if (this.elFlirThreats && this.elFlirThreats.childElementCount) {
        for (const box of this.elFlirThreats.children) box.hidden = true;
      }
    } else {
      this.elHeliWarning.classList.add('hidden');
      this.elHeliWarning.classList.remove('sam-launch');
      if (this.elFlirThreats && this.elFlirThreats.childElementCount) {
        for (const box of this.elFlirThreats.children) box.hidden = true;
      }
    }

    // Bed-mounted SAM lock status.
    const inAAGunner = Boolean(
      player.alive && !activeDrone && player.vehicle && player.vehicle.type === 'aa_truck' && player.seatIndex === 1
    );
    this.elAAHud.classList.toggle('hidden', !inAAGunner);
    if (inAAGunner) {
      const aa = player.vehicle;
      setText(this.elAATitle, `HEAT-SEEKING SAM LAUNCHER (${aa.samAmmo}/4)`);
      const pct = Math.min(100, (aa.lockTimer / aa.lockRequired) * 100);
      this.elAALockFill.style.width = `${pct}%`;
      this.elAALockFill.style.background = pct >= 100 ? '#ef4444' : aa.losBlocked ? '#94a3b8' : '#fbbf24';
      if (aa.samReloadTimer > 0) {
        setText(this.elAAStatus, `RELOADING SAM POD (${aa.samReloadTimer.toFixed(1)}s)...`);
      } else if (pct >= 100) {
        setText(this.elAAStatus, 'LOCK ACQUIRED! PRESS [LMB] TO LAUNCH SAM!');
      } else if (aa.losBlocked) {
        setText(this.elAAStatus, 'NO DIRECT LINE OF SIGHT — TERRAIN / COVER BLOCKING RADAR');
      } else if (aa.lockTimer > 0.05) {
        setText(this.elAAStatus, `LOCKING ENEMY HELI: ${aa.lockTimer.toFixed(1)}s / 4.2s — KEEP DIRECT LOS!`);
      } else {
        setText(this.elAAStatus, `HOLD LINE OF SIGHT FOR ${aa.lockRequired}s WITHIN ${aa.lockRange}m`);
      }
    }

    // Vehicle Banner / Enter Prompt (always suppressed while flying a drone so nothing overlaps the OSD!)
    if (inFpv) {
      this.elInteract.classList.add('hidden');
      this.elVehicleBanner.classList.add('hidden');
    } else if (player.vehicle) {
      this.elInteract.classList.add('hidden');
      this.elVehicleBanner.classList.remove('hidden');
      const v = player.vehicle;
      if (groundPanel || v.type === 'helicopter') {
        this.elVehicleBanner.classList.add('hidden');
      } else if (v.type === 'tank') {
        setText(this.elVehicleBanner, 'M60 REAR DECK · [F] SEAT · [E] EXIT');
      } else if (v.type === 'aa_truck') {
        const seat = player.seatIndex === 0 ? 'DRIVER' : 'SAM OPERATOR';
        setText(this.elVehicleBanner, `MOBILE AA (${seat}) — ARMOR ${Math.ceil(v.armor)} | HULL ${Math.ceil(v.hp)} | [F] SWITCH TRUCK / AA | [E] EXIT`);
      } else if (v.type === 'gunboat') {
        const seat = player.seatIndex === 0 ? 'HELMSMAN + BOW TWIN .50' : 'AFT 360° TURRET GUNNER';
        setText(this.elVehicleBanner, `PBR RIVER GUNBOAT (${seat}) — ARMOR ${Math.ceil(v.armor)} | HULL ${Math.ceil(v.hp)} | [F] SWITCH SEAT | [E] EXIT`);
      } else {
        const seatLabel = player.seatIndex === 0 ? 'DRIVER · MG ' + v.machineGunAmmo : 'GUNNER · [LMB] FIRE';
        setText(this.elVehicleBanner, `TECHNICAL PICKUP · ${seatLabel} · ARMOR ${Math.ceil(v.armor)} · HULL ${Math.ceil(v.hp)} · [F] SEAT · [E] EXIT`);
      }
    } else if (player.parachuting || player.canOpenChute) {
      this.elInteract.classList.add('hidden');
      this.elVehicleBanner.classList.remove('hidden');
      setText(this.elVehicleBanner, player.canOpenChute ? '[SPACE] OPEN CHUTE' : 'PARACHUTE DEPLOYED — WASD TO STEER LANDING | [SPACE] CUT CHUTE');
    } else {
      this.elVehicleBanner.classList.add('hidden');
      const shack = engine.findNearestPilotShack?.(player);
      const battery = engine.artillery?.near(player);
      const service = engine.findServiceableHelicopter(player);
      const nearby = engine.findNearestEnterableVehicle(player);
      if (battery) {
        this.elInteract.classList.remove('hidden');
        setText(this.elInteract, engine.artillery.blocked(battery) || '[E] Artillery fire control computer');
      } else if (shack) {
        this.elInteract.classList.remove('hidden');
        const remaining = engine.drones.deltaCooldown[player.team];
        if (remaining > 0) setText(this.elInteract, 'DRONE READY IN ' + Math.ceil(remaining) + 's');
        else if ((player.points ?? 0) < DELTA_DRONE_COST) setText(this.elInteract, `FIXED WING · ${DELTA_DRONE_COST} PTS REQUIRED`);
        else setText(this.elInteract, `[E] BUY & LAUNCH FIXED WING (${DELTA_DRONE_COST} PTS)`);
      } else if (service) {
        this.elInteract.classList.remove('hidden');
        setText(this.elInteract, '[F] HANGAR LOADOUT · [E] BOARD HELICOPTER');
      } else if (nearby && player.alive) {
        this.elInteract.classList.remove('hidden');
        if (nearby.type === 'tank') {
          setText(this.elInteract, nearby.occupants[0]?.isPlayer ? '[E] Ride on rear deck' : '[E] Drive M60 Patton');
        } else if (nearby.type === 'helicopter') {
          setText(this.elInteract, 'Press [E] to pilot AH-1 Cobra Helicopter (1000 RPM Minigun & [R] Flares)');
        } else if (nearby.type === 'aa_truck') {
          const launcher = nearby.hasOpenRearSeat() && (nearby.isNearRearBed(player.position) || nearby.occupants[0]);
          setText(this.elInteract, launcher
            ? 'Press [E] to operate the SAM launcher'
            : 'Press [E] to drive the SAM pickup');
        } else if (nearby.type === 'gunboat') {
          setText(this.elInteract, nearby.occupants[0] === null
            ? 'Press [E] to board PBR River Gunboat (Front Helm + Bow Twin .50)'
            : 'Press [E] to man PBR River Gunboat Aft 360° Turret');
        } else {
          const seatHint =
            nearby.isNearRearBed(player.position) && nearby.hasOpenRearSeat()
              ? 'operate the mounted machine gun'
              : nearby.occupants[0] === null
                ? 'drive the technical pickup'
                : 'operate the mounted machine gun';
          setText(this.elInteract, `Press [E] to ${seatHint}`);
        }
      } else if (player.alive && engine.terrain?.isInsideArmory?.(player)) {
        this.elInteract.classList.remove('hidden');
        setText(this.elInteract, '[E / B] FIELD ARMORY — OPEN STORE');
      } else {
        this.elInteract.classList.add('hidden');
      }
    }

    // Update Shop Deploy shortcut button countdown live while shop is open
    if (engine.shopOpen && this.elShopDeployBtn) {
      const rem = engine.deployment ? engine.deployment.remaining : (!player.alive ? player.respawnTimer : 0);
      const ready = rem <= 0;
      this.elShopDeployBtn.disabled = !ready;
      setText(this.elShopDeployBtn, ready ? 'DEPLOY [SPACE]' : `DEPLOY IN ${Math.ceil(rem)}s`);
    }

    const now = performance.now();
    const showSb = engine.input.isDown('KeyK') && engine.canToggleBattlefieldMap() && !engine.battlefieldMapOpen;
    this.elScoreboard.classList.toggle('hidden', !showSb);
    if (!showSb) this._nextScoreboardRefresh = 0;
    else if (now >= this._nextScoreboardRefresh) {
      this._renderScoreboard(engine);
      this._nextScoreboardRefresh = now + 100;
    }

    if (engine.settings.showMinimap && !engine.battlefieldMapOpen && now >= this._nextRadarRefresh) {
      drawMinimap(this.minimapCanvas, engine);
      this._nextRadarRefresh = now + 65;
    }
  }

  _updateInfantryLoadout(player) {
    const weapon = player.getActiveWeapon();
    const gear = EQUIPMENT.find(item => item.id === player.equippedGearId);
    const tag = player.isSwimming ? ' · SWIMMING' : player.parachuting ? ' · PARACHUTE' : player.slideTimer > 0 ? ' · SLIDE' :
      player.isCrouching ? ' · CROUCH' : '';
    const label = gear ? gear.name : player.reloadTimer > 0 ? `${weapon.name} · Reloading` : weapon.name;
    const bipod = !gear && weapon.id === 'heavy_mg' && player.reloadTimer <= 0
      ? player.machineGunDeploy >= .4 ? ' · DEPLOYED' : ' · HOLD RMB TO DEPLOY' : tag;
    setText(this.elWeaponName, label.toUpperCase() + bipod);
    this.elAmmoRounds.classList.toggle('hidden', Boolean(gear));
    this.elEquipmentUse.classList.toggle('hidden', !gear);
    setText(this.elEquipmentUse.lastChild, gear?.id === 'manpads' ? (player.manpadsLock >= 1 ? ' Fire' : ' Auto-lock') : ' Use');
    const rounds = player.ammo[weapon.id] ?? 0;
    setText(this.elAmmoCur, String(rounds));
    this.elAmmoRounds.classList.toggle('low', rounds <= weapon.magSize * .25);
    setText(this.elAmmoMax, String(rounds + (player.reserveAmmo[weapon.ammoType] ?? 0)) + ' total');
    const selected = gear?.id ?? weapon.id;
    const owned = WEAPON_LIST.filter(def => player.unlockedWeapons.has(def.id));
    const equipment = EQUIPMENT.filter(item => player[item.count] > 0);
    const manpadsStatus = player.manpadsCooldown > 0 ? `${Math.ceil(player.manpadsCooldown)}s` :
      player.manpadsRaised ? `LOCK ${Math.round(player.manpadsLock * 100)}%` : '';
    const key = [selected, ...owned.map(def => def.id), ...equipment.map(item => item.id + player[item.count]), manpadsStatus].join('|');
    if (key === this._lastSlotsKey) return;
    this._lastSlotsKey = key;
    const countIds = { frag: 'grenade-count', sticky: 'sticky-grenade-count', fpv: 'fpv-count' };
    this.elSlots.replaceChildren(...[...owned, ...equipment].map(item => {
      const chip = document.createElement('div');
      chip.className = `w-slot${item.id === selected ? ' active' : ''}${item.count ? ' gear' : ''}`;
      chip.dataset.item = item.id;
      chip.textContent = item.count ? item.name + ' · ' : `${item.scrollOnly ? '' : item.slot + ' '}${item.shortName}`;
      if (item.count) {
        const count = document.createElement('strong');
        if (countIds[item.id]) count.id = countIds[item.id];
        count.textContent = String(player[item.count]);
        chip.append(count);
        if (item.id === 'manpads' && manpadsStatus) chip.append(` · ${manpadsStatus}`);
      }
      return chip;
    }));
  }

  _updateTankBarrelReticle(tank, engine) {
    const el = this.elTankBarrelReticle;
    if (!el || !tank?.alive) return;
    engine.camera.updateMatrixWorld();
    // The ring marks the gun line at the range under the crosshair, so it sits
    // on the crosshair once the turret settles. The gun is lower than the view
    // and can meet a bank or wall first. The dot then drops to the real impact.
    const w = window.innerWidth || 1280, h = window.innerHeight || 720;
    const gun = tank.getGunPivotWorldPos(), direction = tank.getAimDirection();
    const screen = range => {
      const at = this._barrelProj.copy(gun).addScaledVector(direction, range).project(engine.camera);
      return { x: (at.x * .5 + .5) * w, y: (-at.y * .5 + .5) * h, visible: at.z >= -1 && at.z <= 1 };
    };
    const reach = tank.getSightReach(engine.camera);
    const ring = screen(reach);
    el.classList.toggle('hidden', !ring.visible);
    if (!ring.visible) return;
    const x = THREE.MathUtils.clamp(ring.x, 24, w - 24), y = THREE.MathUtils.clamp(ring.y, 24, h - 24);
    const impactRange = Math.max(4, tank.getImpactPoint(engine).distanceTo(gun));
    const impact = screen(impactRange);
    const offset = Math.hypot(impact.x - ring.x, impact.y - ring.y);
    const blocked = impact.visible && impactRange < reach * .92 && offset > h * .018;
    el.classList.toggle('blocked', blocked);
    el.classList.toggle('aligned', !blocked && Math.hypot(ring.x - w / 2, ring.y - h / 2) < h * .014);
    el.classList.toggle('limited', tank.sightLimited);
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    const dot = el.firstElementChild;
    dot.style.marginLeft = blocked ? `${(impact.x - x).toFixed(1)}px` : '';
    dot.style.marginTop = blocked ? `${(impact.y - y).toFixed(1)}px` : '';
  }

  _updateGroundPanel(v, tank, _engine) {
    setText(this.elGroundControls, tank
      ? '[V] Gun Sight · [CTRL] Center Cam · [SPACE] Brake · [E] Exit'
      : '[RMB] Zoom · [F] Seat · [E] Exit');
    const belt = v.machineGunAmmo ? String(v.machineGunAmmo) : 'Reload ' + v.machineGunCooldown.toFixed(1) + 's';
    setText(this.elHeliMinigunAmmo, tank
      ? (v.cannonCooldown > 0 ? `${v.cannonAmmo} · ${v.cannonCooldown.toFixed(1)}s` : `${v.cannonAmmo} READY`)
      : belt);
    this.elHeliStore.parentElement.hidden = false;
    setText(this.elHeliStore, 'CUPOLA MG');
    setText(this.elHeliStoreAmmo, belt);

    if (this.elPrimaryBar) {
      const pPct = tank
        ? (v.cannonCooldown > 0 ? Math.max(0, 1 - v.cannonCooldown / (v.cannonAmmo ? 2.7 : 8)) * 100 : 100)
        : (v.machineGunAmmo > 0 ? (v.machineGunAmmo / 200) * 100 : Math.max(0, 1 - v.machineGunCooldown / 4) * 100);
      this.elPrimaryBar.style.width = `${pPct}%`;
      this.elPrimaryBar.classList.toggle('reloading', tank ? v.cannonCooldown > 0 : v.machineGunAmmo <= 0);
    }
    if (this.elSecondaryBar) {
      const sPct = v.machineGunAmmo > 0 ? (v.machineGunAmmo / 200) * 100 : Math.max(0, 1 - v.machineGunCooldown / 4) * 100;
      this.elSecondaryBar.style.width = `${sPct}%`;
      this.elSecondaryBar.classList.toggle('reloading', v.machineGunAmmo <= 0);
    }

    if (tank) {
      setText(this.elHeliScopeMode, 'M60 PATTON');
      if (this.elTankSpeedVal) {
        const spd = Math.round(Math.abs(v.speed || 0));
        setText(this.elTankSpeedVal, v.stalled ? 'STALLED' : `${spd} m/s`);
      }
      if (this.elTankTurretSvg) {
        let rel = v.turretYaw - v.yaw;
        rel = Math.atan2(Math.sin(rel), Math.cos(rel));
        const turned = `rotate(${Math.round((-rel * 180) / Math.PI)} 22 22)`;
        if (this.elTankTurretSvg.getAttribute('transform') !== turned) this.elTankTurretSvg.setAttribute('transform', turned);
      }
    } else {
      setText(this.elHeliScopeMode, 'TECHNICAL · .50 MG');
    }
  }

  _updateSpotter(engine, drone) {
    const station = engine.artillery.forTeam(drone.team);
    if (!station) return;
    this._spotterEls ??= Object.fromEntries(['hud', 'state', 'range', 'splashes', 'view', 'boost', 'auto'].map(id => [id, document.getElementById('spotter-' + id)]));
    const el = this._spotterEls, solution = engine.artillery.solution(drone, station);
    el.hud.className = solution.state;
    el.state.textContent = ArtilleryBatteries.describe(solution, station);
    el.range.textContent = solution.point ? `RANGE ${Math.round(solution.range)} m · FLIGHT ${solution.flight.toFixed(1)} s` : 'AIM AT THE GROUND';
    el.view.textContent = drone.overhead ? 'Nose camera' : 'Overhead view';
    el.auto.textContent = drone.autoAim ? 'Auto-aim on' : 'Auto-aim';
    el.boost.textContent = this.elFpvBoost.textContent;
    engine.camera.updateMatrixWorld();
    while (el.splashes.children.length < station.shots.length) {
      const mark = document.createElement('span');
      mark.className = 'spotter-splash';
      el.splashes.append(mark);
    }
    for (const [i, mark] of [...el.splashes.children].entries()) {
      const shot = station.shots[i], p = shot && this._splashPoint.set(shot.x, shot.y, shot.z).project(engine.camera);
      mark.hidden = !p || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1;
      if (mark.hidden) continue;
      mark.style.transform = `translate(${(p.x + 1) * innerWidth / 2}px, ${(1 - p.y) * innerHeight / 2}px)`;
      mark.textContent = Math.ceil(shot.eta);
    }
  }

  _updateHelicopterPanel(engine, player, heli, scoped, flareTxt) {
    const stores = heli.stores;
    const selected = stores.selected;
    const store = HELI_STORES[selected];
    const ammo = stores.ammo[selected] ?? 0;
    this.elHeliScopeMode.textContent = scoped ? `AH-1 COBRA · FLIR ${heli.flightState === 'orbit' ? 'ORBIT' : 'HOVER'}` :
      heli.flightState === 'select_orbit' ? 'AH-1 COBRA · PICK ORBIT' : 'AH-1 COBRA · COCKPIT';
    this.elHeliViewToggle.textContent = scoped ? 'Cockpit' : 'FLIR';
    this.elHeliModePref.textContent = heli.gunnerModePref === 'orbit' ? 'Orbit' : 'Hover';
    this.elHeliAlt.textContent = String(Math.round(heli.altitudeAGL));
    this.elHeliSpd.textContent = String(Math.round(heli.velocity.length()));
    if (this.elHeliHdg) {
      const hdg = ((Math.round((-heli.yaw * 180) / Math.PI) % 360) + 360) % 360;
      this.elHeliHdg.textContent = String(hdg).padStart(3, '0');
    }
    if (this.elHeliFlirElWrap && this.elHeliFlirEl) {
      this.elHeliFlirElWrap.classList.toggle('hidden', !scoped);
      if (scoped) {
        const elDeg = Math.round((heli.turretPitch * 180) / Math.PI);
        this.elHeliFlirEl.textContent = elDeg >= 0 ? `+${elDeg}` : String(elDeg);
        this.elHeliFlirElWrap.classList.toggle('at-limit', Boolean(heli.flirAtUpLimit));
      }
    }
    this.elHeliFlares.textContent = flareTxt;
    this.elHeliMinigunAmmo.textContent = String(heli.minigunAmmo);
    const names = { strafe_rockets: 'Strafe', aam: 'Air-to-air', missiles: 'Air-to-ground', harm: 'HARM' };
    this.elHeliStore.textContent = names[selected] ?? store?.name ?? '';
    this.elHeliStore.parentElement.hidden = !store;
    this.elHeliStoreAmmo.textContent = store ? String(ammo) + (selected === 'rockets' ? ' pairs' : '') : '';

    if (this.elPrimaryBar) {
      this.elPrimaryBar.style.width = `${Math.max(0, Math.min(100, (heli.minigunAmmo / 1000) * 100))}%`;
      this.elPrimaryBar.classList.toggle('reloading', heli.minigunAmmo <= 0);
    }
    if (this.elSecondaryBar) {
      const secPct = !store ? 0 : stores.cooldown > 0
        ? Math.max(0, 1 - stores.cooldown / store.cooldown) * 100
        : (ammo > 0 ? 100 : 0);
      this.elSecondaryBar.style.width = `${secPct}%`;
      this.elSecondaryBar.classList.toggle('reloading', stores.cooldown > 0);
    }

    // Built-in wingtip AIM-9X A2A missile card ([SHIFT])
    const aamTotal = stores.totalAamAmmo ?? stores.aamAmmo ?? 0;
    const airTarget = aamTotal > 0 ? stores.findAirTarget(engine, player) : null;
    if (this.elHeliAamAmmo) {
      this.elHeliAamAmmo.textContent = stores.aamCooldown > 0
        ? `${aamTotal} · ${stores.aamCooldown.toFixed(1)}s`
        : `${aamTotal}/${stores.aamMax + (stores.loadout.includes('aam') ? HELI_STORES.aam.ammo : 0)}`;
    }
    if (this.elHeliAamCard) this.elHeliAamCard.classList.toggle('locked', Boolean(airTarget && stores.aamCooldown <= 0));
    if (this.elHeliAamLock) {
      this.elHeliAamLock.classList.toggle('hidden', !airTarget);
      if (airTarget) this.elHeliAamLock.textContent = airTarget.type === 'helicopter' ? 'LOCK' : 'DRONE';
    }
    if (this.elHeliAamBar) {
      const aamPct = aamTotal <= 0 ? 0 : stores.aamCooldown > 0
        ? Math.max(0, 1 - stores.aamCooldown / HELI_STORES.aam.cooldown) * 100
        : 100;
      this.elHeliAamBar.style.width = `${aamPct}%`;
      this.elHeliAamBar.classList.toggle('reloading', stores.aamCooldown > 0);
    }

    const key = [selected, ...stores.loadout.map(id => id + ':' + stores.ammo[id])].join('|');
    if (key !== this._lastHeliStores) {
      this._lastHeliStores = key;
      this.elHeliStoreSlots.replaceChildren(...stores.loadout.map((id, i) => {
        const slot = document.createElement('span');
        slot.classList.toggle('active', id === selected);
        const label = document.createElement('kbd');
        label.textContent = String(i + 1);
        slot.append(label, ' ' + (names[id] ?? HELI_STORES[id].name) + ' · ' + stores.ammo[id]);
        return slot;
      }));
    }
    this.elHeliHorizon.style.transform = `translateY(${Math.round(heli.visualPitch * 90)}px) rotate(${Math.round(heli.visualRoll * 57.3)}deg)`;
    this.elHeliOrbitPrompt.classList.toggle('hidden', heli.flightState !== 'select_orbit');
    this.elHeliScope.dataset.marker = stores.marker.visible ? 'locked' : 'none';
    let status = '';
    if (heli.rearmTime > 0) status = 'REARMING ' + (2 - heli.rearmTime).toFixed(1) + 's';
    else if (scoped && heli.flirAtUpLimit) {
      const maxDeg = Math.round((heli.getFlirMaxPitch() * 180) / Math.PI);
      status = `FLIR GIMBAL LIMIT (+${maxDeg}°) · BACKPEDAL [S] TO PITCH NOSE UP`;
    } else if (store && ammo <= 0) status = 'SELECT ANOTHER STORE · [1 / 2]';
    else if (store?.cockpitOnly && scoped) status = 'PRESS [V] FOR COCKPIT TO FIRE STRAFING ROCKETS';
    else if (stores.cooldown > 0) status = `READY IN ${stores.cooldown.toFixed(1)}s`;
    else if (selected === 'missiles') {
      status = !scoped ? 'PRESS [V] FOR FLIR TO MARK A TARGET' : stores.marker.visible
        ? 'TARGET MARKED · [RMB] LAUNCH' : 'AIM AT THE GROUND · [T] MARK TARGET';
    } else if (selected === 'harm' && stores.findHarmTarget(engine, player)) status = 'SAM IN SIGHT · [RMB] LAUNCH';
    else if (airTarget && stores.aamCooldown <= 0) status = `AIR TARGET LOCKED (${airTarget.type === 'helicopter' ? 'HELI' : 'DRONE'}) · [SHIFT] FOX-2!`;

    this.elHeliMarkerStatus.classList.toggle('hidden', !status);
    this.elHeliMarkerStatus.textContent = status;
    if (scoped) return;
    this.cockpit.update({
      roll: Math.round(heli.visualRoll * 100) / 100, pitch: Math.round(heli.visualPitch * 100) / 100,
      heading: this.elHeliHdg.textContent, speed: Math.round(heli.velocity.length()), altitude: Math.round(heli.altitudeAGL),
      gun: heli.minigunAmmo, store: (names[selected] ?? store?.name ?? '').toUpperCase(), storeAmmo: store ? String(ammo) : '',
      storeReady: !store || ammo <= 0 ? 0 : stores.cooldown > 0 ? Math.round((1 - stores.cooldown / store.cooldown) * 20) / 20 : 1,
      aam: this.elHeliAamAmmo.textContent, airLock: airTarget && stores.aamCooldown <= 0 ? 1 : 0,
      aamReady: aamTotal <= 0 ? 0 : stores.aamCooldown > 0 ? Math.round((1 - stores.aamCooldown / HELI_STORES.aam.cooldown) * 20) / 20 : 1,
      slotKey: key, status, hull: Math.max(0, Math.ceil(heli.hp)), hullMax: heli.maxHp, armor: Math.ceil(heli.armor), armorMax: heli.maxArmor,
      flares: flareTxt, mode: heli.gunnerModePref === 'orbit' ? 'ORBIT' : 'HOVER',
      phase: heli.flightState === 'select_orbit' ? 'PICK ORBIT POINT' : 'FLIGHT',
      slots: stores.loadout.map(id => ({ name: (names[id] ?? HELI_STORES[id].name).toUpperCase(), ammo: stores.ammo[id] ?? 0, active: id === selected })),
    });
  }

  _updateFlirThreatBoxes(engine, heli, scoped) {
    if (!this.elFlirThreats || !engine.camera) return;
    engine.camera.updateMatrixWorld();
    const targets = [];
    const camPos = engine.camera.position;

    // Surface threats and missiles appear only in FLIR.
    if (scoped) for (const v of engine.vehicles) {
      if (!v.alive || v.type !== 'aa_truck' || v.aaKind !== 'sam') continue;
      const enemyTeam = (v.occupants[1]?.team ?? v.occupants[0]?.team ?? v.team) !== engine.player.team;
      if (!enemyTeam) continue;
      const pos = v.getTurretEyePos();
      if (!engine.terrain.hasLineOfSight(camPos, pos)) continue;
      const lockingUs = v.lockTarget === heli && v.lockTimer > 0.2;
      targets.push({ pos, label: lockingUs ? 'SAM LOCK!' : 'SAM', isMissile: lockingUs });
    }

    // 2. Incoming active SAM missiles homing on our helicopter!
    const missiles = engine.remote?.replica.explosives.values() ?? engine.projectiles.explosives;
    if (scoped) for (const missile of missiles) {
      if (missile.homingTarget === heli) {
        targets.push({ pos: missile.pos, label: 'MISSILE!', isMissile: true });
      }
    }

    // 3. Highlight enemy helicopters & drones in FLIR whenever AAMs are carried ([SHIFT] or pylon)!
    const lock = heli.stores.airLock?.alive ? heli.stores.airLock : null;
    if (lock) targets.push({ pos: lock.type === 'helicopter' ? lock.getCenter() : lock.position,
      label: lock.type === 'helicopter' ? 'ENEMY HELI' : 'ENEMY DRONE', locked: true });
    if (scoped && (heli.stores?.totalAamAmmo ?? 0) > 0) {
      for (const v of engine.vehicles) {
        if (!v.alive || v.type !== 'helicopter' || v === heli || v === lock) continue;
        if ((v.occupants[0]?.team ?? v.team) === engine.player.team) continue;
        targets.push({ pos: v.getCenter(), label: 'ENEMY HELI', isMissile: false });
      }
      if (engine.drones) {
        for (const dr of engine.drones.drones) {
          if (!dr.alive || dr === heli || dr === lock || dr.team === engine.player.team) continue;
          targets.push({ pos: dr.position.clone(), label: 'ENEMY DRONE', isDrone: true });
        }
      }
    }

    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    let visible = 0;
    for (const t of targets) {
      const dist = Math.round(t.pos.distanceTo(camPos));
      this._flirProj.copy(t.pos).project(engine.camera);
      // Only show targets in front of the FLIR camera (-1..1 NDC depth & inside viewport)
      if (this._flirProj.z < -1 || this._flirProj.z > 1) continue;
      const sx = (this._flirProj.x * 0.5 + 0.5) * w;
      const sy = (-this._flirProj.y * 0.5 + 0.5) * h;
      if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) continue;

      let box = this.elFlirThreats.children[visible++];
      if (!box) {
        box = document.createElement('div');
        const label = document.createElement('div');
        label.className = 'flir-threat-label';
        box.appendChild(label);
        this.elFlirThreats.appendChild(box);
      }
      box.hidden = false;
      box.className = 'flir-threat-box';
      box.classList.toggle('missile', Boolean(t.isMissile));
      box.classList.toggle('drone', Boolean(t.isDrone));
      box.classList.toggle('locked', Boolean(t.locked));
      box.style.transform = 'translate(' + Math.round(sx) + 'px,' + Math.round(sy) + 'px) translate(-50%, -50%)';
      const label = t.label + ' ' + dist + 'm';
      if (box.firstChild.textContent !== label) box.firstChild.textContent = label;
    }
    for (let i = visible; i < this.elFlirThreats.children.length; i++) this.elFlirThreats.children[i].hidden = true;
  }

  // Show objectives in the world. The nearest one still to be taken stays on
  // screen as an edge marker, so there is always somewhere to go.
  _updateObjectiveMarkers(engine, objectives) {
    const { player, camera } = engine;
    const flags = engine.mode.flags;
    const goals = objectives?.map(p => ({ id: p.id, x: p.x, z: p.z, owner: p.owner, hot: p.contested || p.underAttack })) ??
      (flags ? Object.entries(flags).map(([team, flag]) => ({
        id: '\u2691', x: flag.position.x, z: flag.position.z, owner: team, hot: Boolean(flag.carrier) })) : []);
    const show = player.alive && !player.activeDrone && !engine.deployment && !engine.battlefieldMapOpen;
    while (this.elMarkers.children.length < goals.length) {
      const marker = document.createElement('div');
      marker.append(document.createElement('b'), document.createElement('small'));
      this.elMarkers.append(marker);
    }
    const range = p => Math.hypot(p.x - player.position.x, p.z - player.position.z);
    const next = goals.filter(p => p.owner !== player.team && Number.isFinite(p.x)).sort((a, b) => range(a) - range(b))[0];
    const w = window.innerWidth, h = window.innerHeight;
    for (const [i, el] of [...this.elMarkers.children].entries()) {
      const goal = goals[i];
      if (!show || !goal || !Number.isFinite(goal.x)) { el.hidden = true; continue; }
      const point = this._markerPoint.set(goal.x, engine.terrain.getHeight(goal.x, goal.z) + 7, goal.z).applyMatrix4(camera.matrixWorldInverse);
      const behind = point.z > -1;
      point.applyMatrix4(camera.projectionMatrix);
      let x = point.x * (behind ? -1 : 1), y = point.y * (behind ? -1 : 1);
      const outside = behind || Math.abs(x) > .92 || Math.abs(y) > .72;
      const distance = Math.round(range(goal));
      // Up close the sign standing on the point takes over.
      el.hidden = (outside && goal !== next) || distance < (outside ? 9 : 34);
      if (el.hidden) continue;
      if (outside) {
        // Something directly behind belongs at the nearest side, not overhead.
        if (behind) x = (x < 0 ? -1 : 1) * Math.max(1, Math.abs(x));
        x = THREE.MathUtils.clamp(x, -.92, .92);
        y = behind ? 0 : THREE.MathUtils.clamp(y, -.4, .66);
      }
      el.dataset.team = goal.owner === player.team ? 'ally' : goal.owner ? 'enemy' : 'neutral';
      el.dataset.hot = goal.hot;
      el.classList.toggle('next', goal === next);
      setText(el.firstChild, goal.id);
      setText(el.lastChild, `${distance}m`);
      el.style.transform = `translate(${((x * .5 + .5) * w).toFixed(1)}px, ${((.5 - y * .5) * h).toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  _renderObjectives(points) {
    if (this.elConquest.children.length !== points.length) {
      this.elConquest.replaceChildren(...points.map(() => document.createElement('span')));
    }
    for (const [i, point] of points.entries()) {
      const label = this.elConquest.children[i];
      label.dataset.team = point.owner || 'neutral';
      label.dataset.contested = point.contested || point.underAttack;
      label.title = point.name;
      const text = `${point.id} · ${objectiveStatus(point)}`;
      if (label.textContent !== text) label.textContent = text;
    }
  }

  renderShop(engine) {
    const player = engine.player;
    if (!player) return;
    this.elShopPoints.textContent = String(player.points);
    if (this.elShopDeployBtn) {
      const rem = engine.deployment ? engine.deployment.remaining : 0;
      const ready = rem <= 0;
      this.elShopDeployBtn.disabled = !ready;
      this.elShopDeployBtn.textContent = ready ? 'DEPLOY [SPACE]' : `DEPLOY IN ${Math.ceil(rem)}s`;
    }

    const buildWeaponCard = (w) => {
      const owned = player.unlockedWeapons.has(w.id);
      const equipped = player.activeWeaponId === w.id;
      const canAfford = player.points >= w.cost;

      const card = document.createElement('div');
      card.className = `shop-item${owned ? ' owned' : ''}`;
      card.innerHTML = `
        <div class="shop-item-top">
          <span>[${w.slot}] ${w.name}</span>
          <span class="shop-cost">${owned ? 'OWNED' : `${w.cost} PTS`}</span>
        </div>
        <div class="shop-desc">${w.description}</div>
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `shop-buy-btn${equipped ? ' equipped' : ''}`;
      btn.textContent = equipped ? 'EQUIPPED' : owned ? 'EQUIP' : `BUY (${w.cost} PTS)`;
      btn.disabled = !owned && !canAfford;
      btn.onclick = () => {
        if (!engine.canUseShop(player)) { engine.toggleShop(false); return; }
        if (engine.remote) { engine.remote.action('buyWeapon', { id: w.id }); return; }
        if (player.buyWeapon(w.id)) {
          engine.sound.playChime(true);
          this.renderShop(engine);
        }
      };
      card.appendChild(btn);
      return card;
    };

    const buildConsumableCard = (item) => {
      const canAfford = player.points >= item.cost;
      const card = document.createElement('div');
      card.className = 'shop-item';
      card.innerHTML = `
        <div class="shop-item-top">
          <span>${item.name}</span>
          <span class="shop-cost">${item.cost} PTS</span>
        </div>
        <div class="shop-desc">${item.description}</div>
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'shop-buy-btn';
      btn.textContent = `BUY (${item.cost} PTS)`;
      const stocked = item.canBuy && !item.canBuy(player);
      if (stocked) btn.textContent = item.nightOnly ? 'OWNED' : 'FULL';
      btn.disabled = !canAfford || stocked;
      btn.onclick = () => {
        if (!engine.canUseShop(player)) { engine.toggleShop(false); return; }
        if (engine.remote) { engine.remote.action('buyConsumable', { id: item.id }); return; }
        if (player.buyConsumable(item.id, engine.terrain.atmosphere.isNight)) {
          engine.sound.playChime(true);
          this.renderShop(engine);
        }
      };
      card.appendChild(btn);
      return card;
    };

    const HEAVY_IDS = new Set(['grenade_launcher', 'anti_tank_rifle', 'bazooka', 'heavy_mg']);
    const SURVIVAL_IDS = new Set(['shield_potion', 'medkit', 'thermal_goggles']);

    const droneIds = new Set(['fpv_drone', 'hex_drone']);
    const sections = [
      {
        id: 'primary',
        title: 'PRIMARY FIREARMS',
        sub: 'Infantry rifles, CQB & long-range precision',
        cards: WEAPON_LIST.filter((w) => !HEAVY_IDS.has(w.id)).map(buildWeaponCard),
      },
      {
        id: 'heavy',
        title: 'HEAVY & ANTI-ARMOR',
        sub: 'Explosive launchers & vehicle-busting ordnance',
        cards: WEAPON_LIST.filter((w) => HEAVY_IDS.has(w.id)).map(buildWeaponCard),
      },
      {
        id: 'ordnance',
        title: 'TACTICAL ORDNANCE',
        sub: 'Grenades & portable anti-air',
        cards: SHOP_CONSUMABLES.filter((c) => !SURVIVAL_IDS.has(c.id) && !droneIds.has(c.id)).map(buildConsumableCard),
      },
      {
        id: 'drones',
        title: 'FPV DRONES',
        sub: 'Press Q to launch a quad first, or scroll to choose the aircraft.',
        cards: SHOP_CONSUMABLES.filter(c => droneIds.has(c.id)).map(buildConsumableCard),
      },
      {
        id: 'survival',
        title: 'SURVIVAL & ARMOR',
        sub: 'Shields, medical kits & night optics',
        cards: SHOP_CONSUMABLES.filter(c =>
          SURVIVAL_IDS.has(c.id) && (!c.nightOnly || engine.terrain.atmosphere.isNight)).map(buildConsumableCard),
      },
    ];

    this.elShopItems.innerHTML = '';
    for (const sec of sections) {
      if (!sec.cards.length) continue;
      const wrap = document.createElement('section');
      wrap.className = `shop-section ${sec.id}`;
      wrap.dataset.section = sec.id;
      wrap.id = 'shop-' + sec.id;
      wrap.setAttribute('role', 'tabpanel');
      const head = document.createElement('div');
      head.className = 'shop-section-header';
      head.innerHTML = `<h3 class="shop-section-title">${sec.title}</h3><span class="shop-section-sub">${sec.sub}</span>`;
      const grid = document.createElement('div');
      grid.className = 'shop-grid';
      for (const card of sec.cards) grid.appendChild(card);
      wrap.append(head, grid);
      this.elShopItems.appendChild(wrap);
    }
    this.selectShopTab();
  }

  _renderScoreboard(engine) {
    const fill = (tbody, team) => {
      tbody.innerHTML = '';
      const list = engine.soldiers
        .filter((s) => s.team === team)
        .sort((a, b) => (b.score || 0) - (a.score || 0) || b.kills - a.kills || b.points - a.points);
      for (const s of list) {
        const tr = document.createElement('tr');
        if (s.isPlayer) tr.className = 'is-player';
        for (const value of [s.name, s.kills, s.deaths, s.score || s.points]) {
          const td = document.createElement('td'); td.textContent = String(value); tr.append(td);
        }
        tbody.appendChild(tr);
      }
    };
    fill(this.elSbBlue, 'blue');
    fill(this.elSbRed, 'red');
  }

}
