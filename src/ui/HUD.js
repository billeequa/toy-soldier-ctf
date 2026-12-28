import * as THREE from '#three';
import { drawMinimap } from './BattlefieldMap.js';
import { HELI_STORES } from '../entities/HelicopterStores.js';
import { objectiveStatus } from './TacticalDeployment.js';
import { WEAPON_LIST, SHOP_CONSUMABLES } from '../registries/weapons.js';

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
    this.elCrosshair = document.getElementById('crosshair');
    this.elMuzzleWarning = document.getElementById('muzzle-warning');
    this.elHitmarker = document.getElementById('hitmarker');
    this.elSniperScope = document.getElementById('sniper-scope');
    this.elHeliScope = document.getElementById('heli-scope');
    this.elHeliScopeMode = document.getElementById('heli-scope-mode');
    this.elHeliHud = document.getElementById('heli-hud');
    this.elFpvHud = document.getElementById('fpv-hud');
    this.elFpvStats = document.getElementById('fpv-stats');
    this.elFpvCount = document.getElementById('fpv-count');
    this.elHeliAlt = document.getElementById('heli-alt');
    this.elHeliSpd = document.getElementById('heli-spd');
    this.elHeliArmor = document.getElementById('heli-armor');
    this.elHeliFlares = document.getElementById('heli-flares');
    this.elHeliHorizon = document.getElementById('heli-horizon');
    this.elHeliStore = document.getElementById('heli-store-status');
    this.elHeliScopeStores = document.getElementById('heli-scope-stores');
    this.elHeliMarkerStatus = document.getElementById('heli-marker-status');
    this.elHeliMinigunAmmo = document.getElementById('heli-minigun-ammo');
    this.elHeliModePref = document.getElementById('heli-mode-pref');
    this.elHeliSpaceLabel = document.getElementById('heli-space-label');
    this.elHeliOrbitPrompt = document.getElementById('heli-orbit-prompt');
    this.elHeliWarning = document.getElementById('heli-warning');
    this.elFlirThreats = document.getElementById('flir-threat-boxes');
    this.elShopChip = document.getElementById('btn-open-shop');
    this._flirProj = new THREE.Vector3();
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
    this.elInfantryLoadout = document.querySelector('.hud-bottom-right');
    this.elSquad = document.getElementById('squad-status');
    this.elSkyPulse = document.getElementById('sky-pulse-status');
    this.elStickyGrenades = document.getElementById('sticky-grenade-count');
    this.elGrenades = document.getElementById('grenade-count');
    this.elSlots = document.getElementById('weapon-slots');
    this.elShopOverlay = document.getElementById('shop-overlay');
    this.elShopPoints = document.getElementById('shop-points');
    this.elShopItems = document.getElementById('shop-items');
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

  showBanner(text, duration = 2.2) {
    this.elBanner.textContent = text;
    this.elBanner.classList.remove('hidden');
    this.bannerTimer = duration;
  }

  showHitmarker(kind = 'hp') {
    this.elHitmarker.classList.remove('hidden');
    const col = kind === 'shield' ? '#38bdf8' : '#ef4444';
    this.elHitmarker.querySelectorAll('div').forEach((d) => {
      d.style.background = col;
      d.style.boxShadow = `0 0 6px ${col}`;
    });
    this.hitmarkerTimer = 0.14;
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
      text: `${killer} [${weapon}] ${victim}`,
      team: killerTeam,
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
      div.textContent = item.text;
      this.elKillFeed.appendChild(div);
    }
  }

  update(dt, engine) {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.elBanner.classList.add('hidden');
    }

    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) this.elHitmarker.classList.add('hidden');
    }

    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer -= dt;
      this.elDamageFlash.style.opacity = String(Math.max(0, this.damageFlashTimer / this.damageFlashDuration));
    }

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
      this.elModeName.textContent = st.modeTitle;
      this.elScoreBlue.textContent = String(st.blueScore);
      this.elScoreRed.textContent = String(st.redScore);
      this.elBlueFlag.textContent = st.blueSub;
      this.elRedFlag.textContent = st.redSub;
      this.elConquest.classList.toggle('hidden', !st.objectives);
      if (st.objectives) this._renderObjectives(st.objectives);
    }

    // Points, Shield, Health
    this.elPoints.textContent = String(player.points);
    if (this.elShopChip && typeof engine.canUseShop === 'function') {
      const canShop = engine.canUseShop(player);
      this.elShopChip.classList.toggle('locked-out', !canShop);
      this.elShopChip.textContent = canShop ? '[B] ARMORY' : '[B] BUNKER ONLY';
    }

    const shPct = Math.max(0, Math.min(100, (player.shield / player.maxShield) * 100));
    this.elShieldFill.style.width = `${shPct}%`;
    this.elShieldText.textContent = `SHIELD ${Math.ceil(player.shield)} / ${player.maxShield}`;

    const hpPct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
    this.elHpFill.style.width = `${hpPct}%`;
    this.elHpFill.style.background =
      hpPct > 50
        ? 'linear-gradient(90deg, #22c55e, #4ade80)'
        : hpPct > 25
          ? 'linear-gradient(90deg, #f59e0b, #fbbf24)'
          : 'linear-gradient(90deg, #dc2626, #f87171)';
    this.elHpText.textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;

    // Timed Sprint Stamina & Cooldown Bar
    const spPct = Math.round(player.sprintStamina * 100);
    this.elSprintFill.style.width = `${spPct}%`;
    if (player.sprintCooldown > 0) {
      this.elSprintFill.style.background = '#ef4444';
      this.elSprintText.textContent = `SPRINT COOLDOWN ${player.sprintCooldown.toFixed(1)}s`;
    } else if (player.isSprinting) {
      this.elSprintFill.style.background = 'linear-gradient(90deg, #f97316, #fde047)';
      this.elSprintText.textContent = `SPRINTING (${spPct}%)`;
    } else {
      this.elSprintFill.style.background = 'linear-gradient(90deg, #f59e0b, #fde047)';
      this.elSprintText.textContent = spPct >= 99 ? 'SPRINT [SHIFT] READY' : `RECHARGING (${spPct}%)`;
    }

    if (!player.alive && !engine.deployment) {
      this.elRespawn.classList.remove('hidden');
      this.elRespawnTimer.textContent = `Respawning in ${Math.max(1, Math.ceil(player.respawnTimer))}...`;
    } else {
      this.elRespawn.classList.add('hidden');
    }

    const w = player.getActiveWeapon();
    const stateTag = player.parachuting ? ' [PARACHUTE]' : player.isCrouching ? ' [CROUCH]' : '';
    this.elWeaponName.textContent =
      player.reloadTimer > 0
        ? `${w.name.toUpperCase()} (RELOADING...)`
        : `${w.name.toUpperCase()}${stateTag}`;
    this.elAmmoCur.textContent = String(player.ammo[w.id] ?? 0);
    const finiteReserve = w.reserveAmmo !== undefined;
    this.elAmmoMax.textContent = String(finiteReserve ? player.reserveAmmo[w.id] : w.magSize);
    this.elAmmoMax.title = finiteReserve ? 'Spare rounds' : 'Magazine capacity';
    this.elStickyGrenades.textContent = String(player.stickyGrenades);
    const { squad } = engine;
    this.elSquad.classList.toggle('hidden', !squad?.order);
    if (squad?.order) {
      const active = squad.members.filter(({ soldier }) => soldier.alive).length;
      const status = 'SQUAD ' + active + '/' + squad.members.length + ' · ' + squad.label;
      if (this.elSquad.textContent !== status) this.elSquad.textContent = status;
    }
    const showPulse = !player.vehicle && (player.skyPulses > 0 || player.skyPulseCooldown > 0);
    this.elSkyPulse.classList.toggle('hidden', !showPulse);
    if (showPulse) {
      const cooldown = player.skyPulseCooldown > 0 ? ' · ' + Math.ceil(player.skyPulseCooldown) + 's' : ' · READY';
      const status = 'SKY PULSE [Y] · ' + player.skyPulses + cooldown;
      if (this.elSkyPulse.textContent !== status) this.elSkyPulse.textContent = status;
    }
    this.elInfantryLoadout.classList.toggle('hidden', player.vehicle?.type === 'tank');
    this.elGrenades.textContent = String(player.grenades);
    this.elFpvCount.textContent = String(player.fpvDrones || 0);

    const slotsKey = `${player.activeWeaponId}|${Array.from(player.unlockedWeapons).sort().join(',')}`;
    if (slotsKey !== this._lastSlotsKey) {
      this._lastSlotsKey = slotsKey;
      this.elSlots.innerHTML = '';
      for (const def of WEAPON_LIST) {
        const owned = player.unlockedWeapons.has(def.id);
        const chip = document.createElement('div');
        chip.className = `w-slot${def.id === player.activeWeaponId ? ' active' : ''}${owned ? '' : ' locked'}`;
        chip.textContent = `${def.slot} ${def.shortName}`;
        this.elSlots.appendChild(chip);
      }
    }

    const inFpv = Boolean(player.alive && player.activeDrone && player.activeDrone.alive);
    this.elFpvHud.classList.toggle('hidden', !inFpv);
    if (inFpv) {
      const dr = player.activeDrone;
      const dist = Math.round(dr.position.distanceTo(player.position));
      const spd = Math.round(dr.velocity.length());
      this.elFpvStats.textContent = `BAT ${dr.battery.toFixed(1)}s • SPD ${spd} m/s • DIST ${dist}m • HP ${Math.ceil(dr.hp)}`;
    }

    const sniperScoped = Boolean(player.alive && !inFpv && engine.cameraRig && engine.cameraRig.isSniperScoped);
    this.elSniperScope.classList.toggle('hidden', !sniperScoped);

    const inHeli = Boolean(player.alive && !inFpv && player.vehicle && player.vehicle.type === 'helicopter');
    const heli = inHeli ? player.vehicle : null;
    const heliScoped = Boolean(heli && heli.isScopedGunnerActive());

    this.elHeliHud.classList.toggle('hidden', !inHeli || heliScoped);
    this.elHeliScope.classList.toggle('hidden', !heliScoped);
    this.elCrosshair.classList.toggle('hidden', sniperScoped || heliScoped || inFpv);
    const blocked = player.alive && !player.vehicle && !inFpv && engine.muzzleBlocked;
    this.elCrosshair.classList.toggle('muzzle-blocked', blocked);
    this.elMuzzleWarning.classList.toggle('hidden', !blocked);

    if (heli) {
      const prefUpper = heli.gunnerModePref.toUpperCase();
      const flareTxt = heli.flareCooldown <= 0 ? 'READY [R]' : `${heli.flareCooldown.toFixed(1)}s`;
      this.elHeliAlt.textContent = String(Math.round(heli.altitudeAGL));
      this.elHeliSpd.textContent = String(Math.round(heli.velocity.length()));
      this.elHeliArmor.textContent = `${Math.ceil(heli.armor)}/${heli.maxArmor}`;
      this.elHeliFlares.textContent = flareTxt;
      this.elHeliModePref.textContent = prefUpper;
      this.elHeliSpaceLabel.textContent = prefUpper;
      const stores = heli.stores;
      const selected = stores.selected;
      const ammo = stores.ammo[selected] ?? 0;
      const cooldown = ammo && stores.cooldown > 0 ? ` · ${stores.cooldown.toFixed(1)}s` : '';
      const selectedLabel = selected
        ? `[${stores.activeSlot + 1}] ${HELI_STORES[selected].name.toUpperCase()} ${ammo}${cooldown}`
        : 'NO STORES FITTED';
      this.elHeliMinigunAmmo.textContent = String(heli.minigunAmmo);
      this.elHeliStore.textContent = `RMB · ${selectedLabel}`;
      this.elHeliScopeStores.textContent = `LMB MINIGUN ${heli.minigunAmmo} · RMB ${selectedLabel} · [1/2] SELECT`;
      this.elHeliScope.dataset.marker = stores.marker.visible ? 'locked' : 'none';
      let markerStatus = '';
      if (selected === 'missiles') {
        markerStatus = !ammo ? 'MISSILES EMPTY' : stores.marker.visible
          ? 'GROUND MARKER LOCKED · RMB LAUNCH · [T] CLEAR'
          : stores.markerCandidate ? '[T] LOCK GROUND MARKER' : 'AIM FLIR AT GROUND WITHIN RANGE';
      } else if ((selected === 'bombs' || selected === 'napalm') && heli.altitudeAGL < 7) {
        markerStatus = 'CLIMB ABOVE 7m TO DROP';
      }
      this.elHeliMarkerStatus.textContent = markerStatus;
      this.elHeliHorizon.style.transform = `translateY(${Math.round(heli.visualPitch * 90)}px) rotate(${Math.round(
        -heli.visualRoll * 57
      )}deg)`;
      this.elHeliOrbitPrompt.classList.toggle('hidden', heli.flightState !== 'select_orbit');

      if (heli.incomingMissile) {
        this.elHeliWarning.classList.remove('hidden');
        this.elHeliWarning.classList.add('sam-launch');
        this.elHeliWarning.textContent = `⚠ MISSILE LAUNCHED! DEPLOY FLARES [R] NOW! (${flareTxt}) ⚠`;
      } else if (heli.isBeingLocked && (heli.samLockProgress || 0) > 0.12) {
        this.elHeliWarning.classList.remove('hidden');
        this.elHeliWarning.classList.remove('sam-launch');
        const rem = Math.max(0.1, heli.samLockRemaining ?? 0).toFixed(1);
        this.elHeliWarning.textContent = `▲ SAM RADAR LOCKING — LAUNCH IN ${rem}s — READY FLARES [R] ▲`;
      } else {
        this.elHeliWarning.classList.add('hidden');
        this.elHeliWarning.classList.remove('sam-launch');
      }

      if (heliScoped) {
        const stateText = heli.flightState === 'orbit' ? 'ORBIT LOCKED' : 'HOVER';
        this.elHeliScopeMode.textContent = `FLIR ${stateText} • ALT ${Math.round(heli.altitudeAGL)}m • ARMOR ${Math.ceil(heli.armor)} • FLARES ${flareTxt}`;
        this._updateFlirThreatBoxes(engine, heli);
      } else if (this.elFlirThreats && this.elFlirThreats.childElementCount) {
        this.elFlirThreats.innerHTML = '';
      }
    } else {
      this.elHeliWarning.classList.add('hidden');
      this.elHeliWarning.classList.remove('sam-launch');
      if (this.elFlirThreats && this.elFlirThreats.childElementCount) {
        this.elFlirThreats.innerHTML = '';
      }
    }

    // Mobile AA Trailer HUD (SAM 4s Lock Bar OR Flak Traverse Status!)
    const inAAGunner = Boolean(
      player.alive && player.vehicle && player.vehicle.type === 'aa_truck' && player.seatIndex === 1
    );
    this.elAAHud.classList.toggle('hidden', !inAAGunner);
    if (inAAGunner) {
      const aa = player.vehicle;
      if (aa.aaKind === 'sam') {
        this.elAATitle.textContent = `HEAT-SEEKING SAM LAUNCHER (${aa.samAmmo}/4)`;
        const pct = Math.min(100, (aa.lockTimer / aa.lockRequired) * 100);
        this.elAALockFill.style.width = `${pct}%`;
        this.elAALockFill.style.background = pct >= 100 ? '#ef4444' : '#fbbf24';
        if (aa.samReloadTimer > 0) {
          this.elAAStatus.textContent = `RELOADING SAM POD (${aa.samReloadTimer.toFixed(1)}s)...`;
        } else if (pct >= 100) {
          this.elAAStatus.textContent = 'LOCK ACQUIRED! PRESS [LMB] TO LAUNCH SAM!';
        } else if (aa.lockTimer > 0.05) {
          this.elAAStatus.textContent = `LOCKING ENEMY HELI: ${aa.lockTimer.toFixed(1)}s / 4.0s — KEEP AIMED!`;
        } else {
          this.elAAStatus.textContent = 'AIM AT ENEMY HELICOPTER FOR 4.0s TO LOCK';
        }
      } else {
        this.elAATitle.textContent = 'TWIN FLAK AUTOCANNON (SLOW HEAVY TRAVERSE)';
        let yawErr = Math.abs(aa.desiredTurretYaw - aa.turretYaw);
        while (yawErr > Math.PI) yawErr = Math.abs(yawErr - Math.PI * 2);
        const aligned = Math.max(0, 100 - yawErr * 120);
        this.elAALockFill.style.width = `${aligned}%`;
        this.elAALockFill.style.background = aligned > 85 ? '#4ade80' : '#f59e0b';
        this.elAAStatus.textContent =
          aligned > 85 ? 'BARRELS ON TARGET — [LMB] FIRE AIRBURST FLAK!' : 'SLEWING HEAVY FLAK TURRET...';
      }
    }

    // Vehicle Banner / Enter Prompt
    if (player.vehicle) {
      this.elInteract.classList.add('hidden');
      this.elVehicleBanner.classList.remove('hidden');
      const v = player.vehicle;
      if (v.type === 'tank') {
        const shell = v.cannonCooldown > 0 ? `RELOADING ${v.cannonCooldown.toFixed(1)}s` : 'READY';
        this.elVehicleBanner.textContent =
          `SHERMAN • ARMOR ${Math.ceil(v.armor)}/${v.maxArmor} · HULL ${Math.ceil(v.hp)}/${v.maxHp} · [LMB] CANNON ${shell} · [RMB] MG · [SPACE] BRAKE · [E] EXIT`;
      } else if (v.type === 'helicopter') {
        const st =
          v.flightState === 'orbit'
            ? 'ORBITING'
            : v.flightState === 'hover'
              ? 'HOVERING'
              : v.flightState === 'select_orbit'
                ? 'PICK ORBIT POS'
                : 'FREE FLIGHT';
        this.elVehicleBanner.textContent = `ALOUETTE III [${st}] — ARMOR ${Math.ceil(v.armor)}/${v.maxArmor} | HULL ${Math.ceil(v.hp)}/${v.maxHp} | [V] FLIR | [H] ${v.gunnerModePref.toUpperCase()} | [R] FLARES | [E] BAIL (CHUTE)`;
      } else if (v.type === 'aa_truck') {
        const seat = player.seatIndex === 0 ? 'TOW TRUCK DRIVER' : `TOWED ${v.aaKind.toUpperCase()} OPERATOR`;
        this.elVehicleBanner.textContent = `MOBILE AA (${seat}) — ARMOR ${Math.ceil(v.armor)} | HULL ${Math.ceil(v.hp)} | [F] SWITCH TRUCK / AA | [E] EXIT`;
      } else if (v.type === 'gunboat') {
        const seat = player.seatIndex === 0 ? 'HELMSMAN + BOW TWIN .50' : 'AFT 360° TURRET GUNNER';
        this.elVehicleBanner.textContent = `PBR RIVER GUNBOAT (${seat}) — ARMOR ${Math.ceil(v.armor)} | HULL ${Math.ceil(v.hp)} | [F] SWITCH SEAT | [E] EXIT`;
      } else {
        const seatLabel = player.seatIndex === 0 ? 'DRIVER (3P)' : `REAR GUNNER #${player.seatIndex} (360° AIM)`;
        const rearCount = v.occupants.slice(1).filter(Boolean).length;
        this.elVehicleBanner.textContent = `JEEP ${seatLabel} — ARMOR ${Math.ceil(v.armor)} | HULL ${Math.ceil(v.hp)} | GUNNERS: ${rearCount}/2 | [F] SEAT | [E] EXIT`;
      }
    } else if (player.parachuting) {
      this.elInteract.classList.add('hidden');
      this.elVehicleBanner.classList.remove('hidden');
      this.elVehicleBanner.textContent = 'PARACHUTE DEPLOYED — WASD TO STEER LANDING | [SPACE] CUT CHUTE';
    } else {
      this.elVehicleBanner.classList.add('hidden');
      const service = engine.findServiceableHelicopter(player);
      const nearby = engine.findNearestEnterableVehicle(player);
      if (service) {
        this.elInteract.classList.remove('hidden');
        this.elInteract.textContent = '[F] HANGAR LOADOUT · [E] BOARD HELICOPTER';
      } else if (nearby && player.alive) {
        this.elInteract.classList.remove('hidden');
        if (nearby.type === 'tank') {
          this.elInteract.textContent = 'Press [E] to drive Sherman tank';
        } else if (nearby.type === 'helicopter') {
          this.elInteract.textContent = 'Press [E] to pilot Alouette III Helicopter (1000 RPM Minigun & [R] Flares)';
        } else if (nearby.type === 'aa_truck') {
          const onTrailer = nearby.isNearTrailer(player.position);
          const label = nearby.aaKind === 'sam' ? 'Heat-Seeking SAM Launcher' : 'Twin Flak Gun';
          this.elInteract.textContent = onTrailer
            ? `Press [E] to operate Towed ${label}`
            : `Press [E] to drive AA Tow Truck (${label})`;
        } else if (nearby.type === 'gunboat') {
          const aft = nearby.isNearAftGun(player.position);
          this.elInteract.textContent = aft
            ? 'Press [E] to man PBR River Gunboat Aft 360° Turret'
            : 'Press [E] to pilot PBR River Gunboat (Steer + Bow Twin .50)';
        } else {
          const seatHint =
            nearby.isNearRearBed(player.position) && nearby.hasOpenRearSeat()
              ? 'Jump into Jeep Rear Bed (360° Gunner)'
              : nearby.occupants[0] === null
                ? 'Drive Military Jeep (3rd Person)'
                : 'Jump into Jeep Rear Bed (360° Gunner)';
          this.elInteract.textContent = `Press [E] to ${seatHint}`;
        }
      } else {
        this.elInteract.classList.add('hidden');
      }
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

  _updateFlirThreatBoxes(engine, heli) {
    if (!this.elFlirThreats || !engine.camera) return;
    const targets = [];
    const camPos = engine.camera.position;

    // 1. Active enemy SAM launchers (highlight in red box so pilot can spot & neutralize them!)
    for (const v of engine.vehicles) {
      if (!v.alive || v.type !== 'aa_truck' || v.aaKind !== 'sam') continue;
      const enemyTeam = (v.occupants[1]?.team ?? v.occupants[0]?.team ?? v.team) !== engine.player.team;
      if (!enemyTeam) continue;
      const pos = v.trailerPos ? v.trailerPos.clone().add(new THREE.Vector3(0, 1.8, 0)) : v.getCenter();
      const lockingUs = v.lockTarget === heli && v.lockTimer > 0.2;
      targets.push({ pos, label: lockingUs ? 'SAM LOCK!' : 'SAM', isMissile: lockingUs });
    }

    // 2. Incoming active SAM missiles homing on our helicopter!
    if (engine.projectiles?.explosives) {
      for (const e of engine.projectiles.explosives) {
        if (e.homingTarget === heli) {
          targets.push({ pos: e.pos.clone(), label: 'MISSILE!', isMissile: true });
        }
      }
    }

    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const frag = document.createDocumentFragment();
    for (const t of targets) {
      const dist = Math.round(t.pos.distanceTo(camPos));
      this._flirProj.copy(t.pos).project(engine.camera);
      // Only show targets in front of the FLIR camera (-1..1 NDC depth & inside viewport)
      if (this._flirProj.z < -1 || this._flirProj.z > 1) continue;
      const sx = (this._flirProj.x * 0.5 + 0.5) * w;
      const sy = (-this._flirProj.y * 0.5 + 0.5) * h;
      if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) continue;

      const box = document.createElement('div');
      box.className = `flir-threat-box${t.isMissile ? ' missile' : ''}`;
      box.style.left = `${Math.round(sx)}px`;
      box.style.top = `${Math.round(sy)}px`;

      const lbl = document.createElement('div');
      lbl.className = 'flir-threat-label';
      lbl.textContent = `${t.label} ${dist}m`;
      box.appendChild(lbl);
      frag.appendChild(box);
    }
    this.elFlirThreats.replaceChildren(frag);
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

    this.elShopItems.innerHTML = '';
    for (const w of WEAPON_LIST) {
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
      btn.className = `shop-buy-btn${equipped ? ' equipped' : ''}`;
      btn.textContent = equipped ? 'EQUIPPED' : owned ? 'EQUIP' : `BUY (${w.cost} PTS)`;
      btn.disabled = !owned && !canAfford;
      btn.onclick = () => {
        if (engine.remote) { engine.remote.action('buyWeapon', { id: w.id }); return; }
        if (player.buyWeapon(w.id)) {
          engine.sound.playChime(true);
          this.renderShop(engine);
        }
      };
      card.appendChild(btn);
      this.elShopItems.appendChild(card);
    }

    for (const item of SHOP_CONSUMABLES) {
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
      btn.className = 'shop-buy-btn';
      btn.textContent = `BUY (${item.cost} PTS)`;
      const stocked = item.canBuy && !item.canBuy(player);
      if (stocked) btn.textContent = 'FULL';
      btn.disabled = !canAfford || stocked;
      btn.onclick = () => {
        if (engine.remote) { engine.remote.action('buyConsumable', { id: item.id }); return; }
        if (player.buyConsumable(item.id)) {
          engine.sound.playChime(true);
          this.renderShop(engine);
        }
      };
      card.appendChild(btn);
      this.elShopItems.appendChild(card);
    }
  }

  _renderScoreboard(engine) {
    const fill = (tbody, team) => {
      tbody.innerHTML = '';
      const list = engine.soldiers
        .filter((s) => s.team === team)
        .sort((a, b) => b.points - a.points || b.kills - a.kills);
      for (const s of list) {
        const tr = document.createElement('tr');
        if (s.isPlayer) tr.className = 'is-player';
        for (const value of [s.name, s.kills, s.deaths, s.points]) {
          const td = document.createElement('td'); td.textContent = String(value); tr.append(td);
        }
        tbody.appendChild(tr);
      }
    };
    fill(this.elSbBlue, 'blue');
    fill(this.elSbRed, 'red');
  }

}
