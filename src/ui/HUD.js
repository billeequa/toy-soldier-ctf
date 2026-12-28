import { WEAPON_LIST, SHOP_CONSUMABLES } from '../registries/weapons.js';
import { listCharacterModels } from '../registries/characterModels.js';

export class HUD {
  constructor() {
    this.elHud = document.getElementById('hud');
    this.elScoreBlue = document.getElementById('score-blue');
    this.elScoreRed = document.getElementById('score-red');
    this.elModeName = document.getElementById('mode-name');
    this.elBlueFlag = document.getElementById('blue-flag-status');
    this.elRedFlag = document.getElementById('red-flag-status');
    this.elBanner = document.getElementById('banner-toast');
    this.elCrosshair = document.getElementById('crosshair');
    this.elHitmarker = document.getElementById('hitmarker');
    this.elSniperScope = document.getElementById('sniper-scope');
    this.elHeliScope = document.getElementById('heli-scope');
    this.elHeliScopeMode = document.getElementById('heli-scope-mode');
    this.elHeliHud = document.getElementById('heli-hud');
    this.elHeliAlt = document.getElementById('heli-alt');
    this.elHeliSpd = document.getElementById('heli-spd');
    this.elHeliHorizon = document.getElementById('heli-horizon');
    this.elHeliRockets = document.getElementById('heli-rockets');
    this.elHeliModePref = document.getElementById('heli-mode-pref');
    this.elHeliSpaceLabel = document.getElementById('heli-space-label');
    this.elHeliOrbitPrompt = document.getElementById('heli-orbit-prompt');
    this.elInteract = document.getElementById('interact-prompt');
    this.elVehicleBanner = document.getElementById('vehicle-banner');
    this.elKillFeed = document.getElementById('kill-feed');
    this.elDamageFlash = document.getElementById('damage-flash');
    this.elRespawn = document.getElementById('respawn-banner');
    this.elRespawnTimer = document.getElementById('respawn-timer');
    this.elPoints = document.getElementById('player-points');
    this.elHpFill = document.getElementById('hp-fill');
    this.elHpText = document.getElementById('hp-text');
    this.elWeaponName = document.getElementById('weapon-name');
    this.elAmmoCur = document.getElementById('ammo-cur');
    this.elAmmoMax = document.getElementById('ammo-max');
    this.elGrenades = document.getElementById('grenade-count');
    this.elSlots = document.getElementById('weapon-slots');
    this.elShopOverlay = document.getElementById('shop-overlay');
    this.elShopPoints = document.getElementById('shop-points');
    this.elShopItems = document.getElementById('shop-items');
    this.elShopModels = document.getElementById('shop-models');
    this.elScoreboard = document.getElementById('scoreboard-overlay');
    this.elSbBlue = document.getElementById('sb-blue');
    this.elSbRed = document.getElementById('sb-red');
    this.minimapCanvas = document.getElementById('minimap');
    this.minimapCtx = this.minimapCanvas.getContext('2d');

    this.bannerTimer = 0;
    this.hitmarkerTimer = 0;
    this.damageFlashTimer = 0;
    this.killFeedItems = [];
    this._lastSlotsKey = '';
  }

  setVisible(visible) {
    this.elHud.classList.toggle('hidden', !visible);
  }

  showBanner(text, duration = 2.2) {
    this.elBanner.textContent = text;
    this.elBanner.classList.remove('hidden');
    this.bannerTimer = duration;
  }

  showHitmarker() {
    this.elHitmarker.classList.remove('hidden');
    this.hitmarkerTimer = 0.14;
  }

  flashDamage() {
    this.damageFlashTimer = 0.25;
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
      this.elDamageFlash.style.opacity = String(Math.max(0, this.damageFlashTimer / 0.25));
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
    }

    // Health & Points
    this.elPoints.textContent = String(player.points);
    const hpPct = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100));
    this.elHpFill.style.width = `${hpPct}%`;
    this.elHpFill.style.background =
      hpPct > 50
        ? 'linear-gradient(90deg, #22c55e, #4ade80)'
        : hpPct > 25
          ? 'linear-gradient(90deg, #f59e0b, #fbbf24)'
          : 'linear-gradient(90deg, #dc2626, #f87171)';
    this.elHpText.textContent = `${Math.ceil(player.hp)} / ${player.maxHp}`;

    if (!player.alive) {
      this.elRespawn.classList.remove('hidden');
      this.elRespawnTimer.textContent = `Respawning in ${Math.max(1, Math.ceil(player.respawnTimer))}...`;
    } else {
      this.elRespawn.classList.add('hidden');
    }

    // Weapon & ammo bar
    const w = player.getActiveWeapon();
    this.elWeaponName.textContent =
      player.reloadTimer > 0 ? `${w.name.toUpperCase()} (RELOADING...)` : w.name.toUpperCase();
    this.elAmmoCur.textContent = String(player.ammo[w.id] ?? 0);
    this.elAmmoMax.textContent = String(w.magSize);
    this.elGrenades.textContent = String(player.grenades);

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

    // Sniper 4x Scope Overlay
    const sniperScoped = Boolean(player.alive && engine.cameraRig && engine.cameraRig.isSniperScoped);
    this.elSniperScope.classList.toggle('hidden', !sniperScoped);

    // Helicopter 1st-Person Cockpit & Scoped Minigun Overlays
    const inHeli = Boolean(player.alive && player.vehicle && player.vehicle.type === 'helicopter');
    const heli = inHeli ? player.vehicle : null;
    const heliScoped = Boolean(heli && heli.scopeBlend > 0.45);

    this.elHeliHud.classList.toggle('hidden', !inHeli || heliScoped);
    this.elHeliScope.classList.toggle('hidden', !heliScoped);

    // Hide standard hipfire crosshair whenever Sniper Scope or Heli Scoped Minigun is active
    this.elCrosshair.classList.toggle('hidden', sniperScoped || heliScoped);

    if (heli) {
      const prefUpper = heli.gunnerModePref.toUpperCase();
      this.elHeliAlt.textContent = String(Math.round(heli.altitudeAGL));
      this.elHeliSpd.textContent = String(Math.round(heli.velocity.length()));
      this.elHeliModePref.textContent = prefUpper;
      this.elHeliSpaceLabel.textContent = prefUpper;
      this.elHeliRockets.textContent =
        heli.rocketCooldown <= 0 ? 'READY' : `${heli.rocketCooldown.toFixed(1)}s`;
      this.elHeliHorizon.style.transform = `translateY(${Math.round(heli.visualPitch * 90)}px) rotate(${Math.round(
        -heli.visualRoll * 57
      )}deg)`;
      this.elHeliOrbitPrompt.classList.toggle('hidden', heli.flightState !== 'select_orbit');

      if (heliScoped) {
        const stateText = heli.flightState === 'orbit' ? 'ORBIT AUTOPILOT LOCKED' : 'STABILIZED HOVER';
        const rkt = heli.rocketCooldown <= 0 ? 'READY' : `${heli.rocketCooldown.toFixed(1)}s`;
        this.elHeliScopeMode.textContent = `SCOPED MINIGUN • ${stateText} • ALT ${Math.round(heli.altitudeAGL)}m • ROCKETS: ${rkt}`;
      }
    }

    // Vehicle status banner or enter prompt
    if (player.vehicle) {
      this.elInteract.classList.add('hidden');
      this.elVehicleBanner.classList.remove('hidden');
      const v = player.vehicle;
      if (v.type === 'helicopter') {
        const st =
          v.flightState === 'orbit'
            ? 'ORBITING TARGET'
            : v.flightState === 'hover'
              ? 'HOVERING'
              : v.flightState === 'select_orbit'
                ? 'PICKING ORBIT POS'
                : 'FREE FLIGHT';
        this.elVehicleBanner.textContent = `HELI [${st}] — HP ${Math.ceil(v.hp)}/${v.maxHp} | [SPACE] ${v.isScopedGunnerActive() ? 'EXIT SCOPE' : v.gunnerModePref.toUpperCase()} | [H] MODE: ${v.gunnerModePref.toUpperCase()} | [E] EXIT`;
      } else {
        const seatLabel =
          player.seatIndex === 0
            ? 'DRIVER SEAT (3RD PERSON)'
            : `REAR GUNNER SEAT #${player.seatIndex} (360° FREE AIM)`;
        const rearCount = v.occupants.slice(1).filter(Boolean).length;
        this.elVehicleBanner.textContent = `JEEP ${seatLabel} — HP ${Math.ceil(v.hp)}/${v.maxHp} | GUNNERS: ${rearCount}/2 | [F] SWITCH SEAT | [E] EXIT`;
      }
    } else {
      this.elVehicleBanner.classList.add('hidden');
      const nearby = engine.findNearestEnterableVehicle(player);
      if (nearby && player.alive) {
        this.elInteract.classList.remove('hidden');
        if (nearby.type === 'helicopter') {
          this.elInteract.textContent = 'Press [E] to pilot Helicopter (1st Person + Hover/Orbit Minigun)';
        } else {
          const seatHint =
            nearby.isNearRearBed(player.position) && nearby.hasOpenRearSeat()
              ? 'Jump into Jeep Rear Bed (360° Gunner)'
              : nearby.occupants[0] === null
                ? 'Drive Jeep (3rd Person)'
                : 'Jump into Jeep Rear Bed (360° Gunner)';
          this.elInteract.textContent = `Press [E] to ${seatHint}`;
        }
      } else {
        this.elInteract.classList.add('hidden');
      }
    }

    // Scoreboard on Tab
    const showSb = engine.input.isDown('Tab') && !engine.shopOpen && !engine.paused;
    this.elScoreboard.classList.toggle('hidden', !showSb);
    if (showSb) {
      this._renderScoreboard(engine);
    }

    this._renderMinimap(engine);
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

    this.elShopModels.innerHTML = '';
    for (const m of listCharacterModels()) {
      const btn = document.createElement('button');
      btn.className = `pill${player.modelDef.id === m.id ? ' active' : ''}`;
      btn.textContent = `${m.name} (${m.scale}x)`;
      btn.title = m.description;
      btn.onclick = () => {
        player.setModel(m.id);
        engine.selectedModelId = m.id;
        engine.sound.playHop(m.hopSoundPitch, true);
        this.renderShop(engine);
      };
      this.elShopModels.appendChild(btn);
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

    const bb = toMap(engine.terrain.blueBase.x, engine.terrain.blueBase.z);
    ctx.fillStyle = 'rgba(37, 99, 235, 0.45)';
    ctx.beginPath();
    ctx.arc(bb.mx, bb.my, 12, 0, Math.PI * 2);
    ctx.fill();

    const rb = toMap(engine.terrain.redBase.x, engine.terrain.redBase.z);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.45)';
    ctx.beginPath();
    ctx.arc(rb.mx, rb.my, 12, 0, Math.PI * 2);
    ctx.fill();

    for (const v of engine.vehicles) {
      if (!v.alive) continue;
      const p = toMap(v.position.x, v.position.z);
      ctx.fillStyle = v.type === 'helicopter' ? '#fde047' : '#cbd5e1';
      ctx.fillRect(p.mx - 3, p.my - 3, 6, 6);
    }

    for (const s of engine.soldiers) {
      if (!s.alive) continue;
      const p = toMap(s.position.x, s.position.z);
      ctx.fillStyle = s.isPlayer ? '#fef08a' : s.team === 'blue' ? '#60a5fa' : '#f87171';
      ctx.beginPath();
      ctx.arc(p.mx, p.my, s.isPlayer ? 4.2 : 2.6, 0, Math.PI * 2);
      ctx.fill();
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
      }
    }
  }
}
