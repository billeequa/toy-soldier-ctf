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
    this.elGrenades = document.getElementById('grenade-count');
    this.elSlots = document.getElementById('weapon-slots');
    this.elShopOverlay = document.getElementById('shop-overlay');
    this.elShopPoints = document.getElementById('shop-points');
    this.elShopItems = document.getElementById('shop-items');
    this.elScoreboard = document.getElementById('scoreboard-overlay');
    this.elSbBlue = document.getElementById('sb-blue');
    this.elSbRed = document.getElementById('sb-red');
    this.minimapCanvas = document.getElementById('minimap');
    this.minimapCtx = this.minimapCanvas.getContext('2d');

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
    this.elAmmoMax.textContent = String(w.magSize);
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
        this.elHeliWarning.textContent = `⚠ INCOMING SAM MISSILE! PRESS [R] FOR FLARES (${flareTxt}) ⚠`;
      } else if (heli.isBeingLocked) {
        this.elHeliWarning.classList.remove('hidden');
        this.elHeliWarning.textContent = `⚠ SAM LOCKING ON! PREPARE FLARES [R] (${flareTxt}) ⚠`;
      } else {
        this.elHeliWarning.classList.add('hidden');
      }

      if (heliScoped) {
        const stateText = heli.flightState === 'orbit' ? 'ORBIT LOCKED' : 'HOVER';
        this.elHeliScopeMode.textContent = `FLIR ${stateText} • ALT ${Math.round(heli.altitudeAGL)}m • ARMOR ${Math.ceil(heli.armor)} • FLARES ${flareTxt}`;
      }
    } else {
      this.elHeliWarning.classList.add('hidden');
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
      if (v.type === 'helicopter') {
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
        if (nearby.type === 'helicopter') {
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

    const showSb = engine.input.isDown('Tab') && !engine.shopOpen && !engine.paused && !engine.deployment && !engine.loadoutHelicopter;
    this.elScoreboard.classList.toggle('hidden', !showSb);
    if (showSb) this._renderScoreboard(engine);

    this._renderMinimap(engine);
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
      btn.disabled = !canAfford;
      btn.onclick = () => {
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
        tr.innerHTML = `<td>${s.name}</td><td>${s.kills}</td><td>${s.deaths}</td><td>${s.points}</td>`;
        tbody.appendChild(tr);
      }
    };
    fill(this.elSbBlue, 'blue');
    fill(this.elSbRed, 'red');
  }

  _renderMinimap(engine) {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const halfWorld = engine.terrain.halfSize;

    const toMap = (x, z) => ({
      mx: ((x + halfWorld) / (halfWorld * 2)) * w,
      my: ((z + halfWorld) / (halfWorld * 2)) * h,
    });

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle =
      engine.terrain.mapDef.id === 'desert_dunes'
        ? 'rgba(138, 98, 46, 0.85)'
        : engine.terrain.mapDef.id === 'alpine_peaks'
          ? 'rgba(71, 95, 114, 0.85)'
          : engine.terrain.mapDef.id === 'lagoon_islands'
            ? 'rgba(20, 108, 128, 0.85)'
            : 'rgba(30, 56, 36, 0.85)';
    ctx.fillRect(0, 0, w, h);

    // Draw river ribbon on minimap
    if (typeof engine.terrain.mapDef.riverCenterX === 'function') {
      ctx.strokeStyle = 'rgba(34, 180, 214, 0.55)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      for (let z = -halfWorld; z <= halfWorld; z += 16) {
        const p = toMap(engine.terrain.mapDef.riverCenterX(z), z);
        if (z === -halfWorld) ctx.moveTo(p.mx, p.my);
        else ctx.lineTo(p.mx, p.my);
      }
      ctx.stroke();
    }

    const bb = toMap(engine.terrain.blueBase.x, engine.terrain.blueBase.z);
    ctx.fillStyle = 'rgba(37, 99, 235, 0.45)';
    ctx.beginPath();
    ctx.arc(bb.mx, bb.my, 10, 0, Math.PI * 2);
    ctx.fill();

    const rb = toMap(engine.terrain.redBase.x, engine.terrain.redBase.z);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.45)';
    ctx.beginPath();
    ctx.arc(rb.mx, rb.my, 10, 0, Math.PI * 2);
    ctx.fill();

    for (const v of engine.vehicles) {
      if (!v.alive) continue;
      const p = toMap(v.position.x, v.position.z);
      ctx.fillStyle =
        v.type === 'helicopter'
          ? '#fde047'
          : v.type === 'aa_truck'
            ? '#fb923c'
            : v.type === 'gunboat'
              ? '#38bdf8'
              : '#e2e8f0';
      ctx.fillRect(p.mx - 3, p.my - 3, 6, 6);
    }

    for (const s of engine.soldiers) {
      if (!s.alive) continue;
      const p = toMap(s.position.x, s.position.z);
      ctx.fillStyle = s.isPlayer ? '#fef08a' : s.team === 'blue' ? '#60a5fa' : '#f87171';
      ctx.beginPath();
      ctx.arc(p.mx, p.my, s.isPlayer ? 3.8 : 2.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active FPV Drones on radar
    if (engine.drones) {
      for (const dr of engine.drones.drones) {
        if (!dr.alive) continue;
        const p = toMap(dr.position.x, dr.position.z);
        ctx.fillStyle = dr.team === 'blue' ? '#38bdf8' : '#f43f5e';
        ctx.beginPath();
        ctx.arc(p.mx, p.my, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (engine.mode) {
      for (const m of engine.mode.getMinimapMarkers()) {
        const p = toMap(m.x, m.z);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.moveTo(p.mx, p.my - 5);
        ctx.lineTo(p.mx + 5, p.my);
        ctx.lineTo(p.mx, p.my + 5);
        ctx.lineTo(p.mx - 5, p.my);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (m.label) {
          ctx.fillStyle = '#101826';
          ctx.font = 'bold 9px system-ui';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(m.label, p.mx, p.my);
        }
      }
    }
  }
}
