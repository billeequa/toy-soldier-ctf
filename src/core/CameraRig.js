import * as THREE from '#three';

function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Unified camera rig supporting:
 * - Fortnite-style over-the-right-shoulder 3rd person (zero head-in-crosshair clipping!)
 * - Right-click 4x Sniper Scope
 * - 3rd-person Jeep (driver + 360° rear gunner), AA Truck/Trailer, and River Gunboat
 * - 1st-person AH-1 Cobra Helicopter cockpit <-> pure-Euler stabilized FLIR Minigun cam (zero spin/clip!)
 */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.yaw = 0;
    this.pitch = -0.12;
    this.sensitivity = 0.0022;
    this.lookSensMult = 1.0;
    this.adsSensMult = 1.0;
    this.baseFov = 70;
    this.invertY = false;
    this.shakeScale = 0.15;
    this.adsAmount = 0;
    this.isSniperScoped = false;
    this.shake = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this._shoulderFraction = 1;

    this._desiredPos = new THREE.Vector3();
    this._cameraSweep = new THREE.Vector3();
    this._cameraAnchor = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._boom = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._shakeTime = 0;
    this._smoothPos = new THREE.Vector3(0, 10, -150);
    this._smoothPivotY = 5;
    this._initialized = false;
  }

  resetView(yaw) {
    this.yaw = yaw;
    this.pitch = -0.1;
    this.adsAmount = 0;
    this.isSniperScoped = false;
    this.shake = 0;
    this.recoilPitch = 0;
    this.recoilYaw = 0;
    this._shoulderFraction = 1;
    this._initialized = false;
  }

  addShake(amount) {
    this.shake = Math.min(0.9, this.shake + amount * this.shakeScale);
  }

  addShotRecoil(amount) {
    this.recoilPitch = Math.min(0.12, this.recoilPitch + amount * this.shakeScale);
  }

  addGunRecoil(pitch, yaw) {
    this.recoilPitch = Math.min(0.16, Math.max(0, this.recoilPitch + pitch));
    this.recoilYaw = THREE.MathUtils.clamp(this.recoilYaw + yaw, -0.035, 0.035);
  }

  applyLook(dx, dy, minPitch = -1.2, maxPitch = 1.15) {
    const adsFactor = this.isSniperScoped
      ? 0.34 * this.adsSensMult
      : (1.0 - this.adsAmount * 0.22) * THREE.MathUtils.lerp(1, this.adsSensMult, this.adsAmount);
    const sens = this.sensitivity * this.lookSensMult * adsFactor;
    this.yaw -= dx * sens;
    this.pitch -= (this.invertY ? -dy : dy) * sens;
    this.pitch = Math.max(minPitch, Math.min(maxPitch, this.pitch));
  }

  getForwardVector(out = new THREE.Vector3(), pitch = this.pitch, yaw = this.yaw) {
    out.set(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch)
    ).normalize();
    return out;
  }

  getFlatForward(out = new THREE.Vector3()) {
    out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).normalize();
    return out;
  }

  getFlatRight(out = new THREE.Vector3()) {
    out.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw)).normalize();
    return out;
  }

  update(dt, player, terrain, isAiming) {
    this._shakeTime += dt;
    this.shake *= Math.exp(-7 * dt);
    this.recoilPitch = damp(this.recoilPitch, 0, 8, dt);
    this.recoilYaw = damp(this.recoilYaw, 0, 9, dt);
    const targetAds = isAiming ? 1 : 0;
    this.adsAmount = damp(this.adsAmount, targetAds, 15, dt);

    if (!player) {
      this.isSniperScoped = false;
      return;
    }

    // Keep the fixed-wing camera attached just ahead of the tail-top housing.
    if (player.activeDrone?.alive && !player.activeDrone.throwTime) {
      const dr = player.activeDrone;
      this.isSniperScoped = false;
      const zoom = dr.kind === 'spotter' ? this.adsAmount : 0;
      this.camera.fov = damp(this.camera.fov, THREE.MathUtils.lerp(Math.min(105, this.baseFov + (dr.overhead ? 0 : 10)), 26, zoom), 12, dt);
      this.camera.updateProjectionMatrix();
      if (dr.kind === 'delta_kamikaze') {
        // Deployment catapult animation: start just behind the tail on the launch rail and glide smoothly into the tail-top cam!
        const launchProgress = dr.launchTime > 0
          ? 1 - THREE.MathUtils.clamp(dr.launchTime / (dr.launchDuration || 1.6), 0, 1)
          : 1;
        const ease = launchProgress * launchProgress * (3 - 2 * launchProgress);
        const camY = THREE.MathUtils.lerp(1.02, 0.57, ease);
        const camZ = THREE.MathUtils.lerp(-2.55, -1.12, ease);
        if (dr.launchTime > 0) {
          const kickFov = Math.min(112, this.baseFov + 10 + (1 - ease) * 9);
          this.camera.fov = damp(this.camera.fov, kickFov, 14, dt);
          this.camera.updateProjectionMatrix();
        }
        this.camera.position.set(0, camY, camZ).applyQuaternion(dr.mesh.quaternion).add(dr.mesh.position);
        this.camera.quaternion.copy(dr.mesh.quaternion);
        this.camera.rotateY(Math.PI);
        this.camera.rotateX(-0.085);
        if (dr.launchTime <= 0) this._clipCamera(terrain, dr.mesh.position, .13);
      } else if (dr.overhead) {
        this.camera.position.copy(dr.mesh.position).y -= .3;
        this.camera.rotation.set(dr.gimbal, dr.yaw + Math.PI, 0, 'YXZ');
      } else {
        this.camera.position.copy(dr.mesh.position);
        this.camera.rotation.set(dr.pitch, dr.yaw + Math.PI, -dr.roll * 0.60, 'YXZ');
      }
      this._initialized = false;
      return;
    }

    // 1. AH-1 Cobra Helicopter: 1st-Person Cockpit OR Clean Pure-Euler Stabilized FLIR Camera!
    if (player.vehicle && player.vehicle.type === 'helicopter') {
      this.isSniperScoped = false;
      const heli = player.vehicle;
      const inFlir = heli.isScopedGunnerActive();

      if (inFlir) {
        // Pure gimbal-stabilized FLIR camera below belly (ZERO spinning, ZERO helicopter clipping!)
        this.camera.fov = damp(this.camera.fov, 32, 14, dt);
        this.camera.updateProjectionMatrix();

        const flirPos = heli.getGunnerCamWorldPos(new THREE.Vector3());
        this.camera.position.copy(flirPos);

        const lookDir = heli.getTurretForward(new THREE.Vector3());
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(flirPos.clone().add(lookDir));
      } else {
        this.camera.fov = damp(this.camera.fov, Math.min(108, this.baseFov + 4), 12, dt);
        this.camera.updateProjectionMatrix();

        const cockpitPos = heli.getCockpitWorldPos(new THREE.Vector3());
        this.camera.position.copy(cockpitPos);
        this.camera.quaternion.copy(heli.mesh.quaternion);
        this.camera.rotateY(Math.PI);
      }

      if (this.shake > 0.001) {
        const amp = inFlir ? 0.025 : 0.1;
        this.camera.position.x += (Math.random() - 0.5) * this.shake * amp;
        this.camera.position.y += (Math.random() - 0.5) * this.shake * amp;
      }
      if (inFlir) this._clipCamera(terrain, heli.getCockpitWorldPos(this._cameraAnchor), .17);
      this._clampToTerrain(this.camera.position, terrain, .16);
      this._smoothPos.copy(this.camera.position);
      this._smoothPivotY = heli.position.y;
      this._initialized = true;
      return;
    }

    if (player.vehicle?.type === 'tank') {
      const tank = player.vehicle;
      // [V] switches the driver between the chase view and a stabilized roof sight.
      const sighted = this.isSniperScoped && player.seatIndex === 0;
      this.isSniperScoped = sighted;
      this.camera.fov = damp(this.camera.fov, sighted ? 22 : Math.min(108, this.baseFov + 5), sighted ? 18 : 12, dt);
      this.camera.updateProjectionMatrix();

      // Keep tank camera strictly level to world horizon — never tilt or jerk with terrain slope!
      const forward = this.getForwardVector(this._forward);
      if (!this._initialized) this._smoothPivotY = tank.position.y + 3.45;
      else this._smoothPivotY = damp(this._smoothPivotY, tank.position.y + 3.45, 6.5, dt);
      if (sighted) {
        this.camera.position.copy(tank.turret.localToWorld(this._desiredPos.set(.35, 2.05, .5)));
        this._smoothPos.copy(this.camera.position);
        this._initialized = true;
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(this._lookTarget.copy(this.camera.position).addScaledVector(forward, 80));
        this._applyShakeOffset(0.04);
        return;
      }
      const pivot = new THREE.Vector3(tank.position.x, this._smoothPivotY, tank.position.z);
      const flat = this._right.copy(forward).setY(0).normalize();
      this._desiredPos.copy(pivot).addScaledVector(flat, -7.9).addScaledVector(this._up, 2.9);
      this._clampToTerrain(this._desiredPos, terrain, 0.75);
      const boom = this._boom.subVectors(this._desiredPos, pivot);
      const length = boom.length();
      const obstruction = terrain.traceCover(pivot, boom.divideScalar(length), length, { clearance: 0.2 });
      if (obstruction) this._desiredPos.copy(pivot).addScaledVector(boom, Math.max(0, obstruction.distance - 0.2));
      this.camera.position.copy(this._desiredPos);
      this._smoothPos.copy(this.camera.position);
      this._initialized = true;
      this.camera.up.set(0, 1, 0);
      this._lookTarget.copy(this.camera.position).addScaledVector(forward, 80);
      this.camera.lookAt(this._lookTarget);
      this._applyShakeOffset(0.11);
      if (this.shake > .001) this._clipCamera(terrain, pivot, .23);
      return;
    }

    const weapon = player.manpadsRaised ? null : player.getActiveWeapon();
    const canAimPersonalWeapon = !player.vehicle && !player.manpadsRaised && !player.equippedGearId;
    this.isSniperScoped = Boolean(
      canAimPersonalWeapon && weapon && weapon.scoped && isAiming && this.adsAmount > 0.42
    );

    // 2. Sniper 4x Scope
    if (this.isSniperScoped) {
      this.camera.fov = damp(this.camera.fov, weapon.adsFov || 18, 16, dt);
      this.camera.updateProjectionMatrix();

      const eye = player.getEyeWorldPosition(new THREE.Vector3());
      const forward = this.getForwardVector(this._forward, this.pitch + this.recoilPitch, this.yaw + this.recoilYaw);
      this.camera.position.copy(eye).addScaledVector(forward, 0.28);
      this._lookTarget.copy(this.camera.position).addScaledVector(forward, 100);
      this.camera.lookAt(this._lookTarget);
      this._smoothPos.copy(this.camera.position);
      this._smoothPivotY = eye.y;
      this._applyShakeOffset(0.06);
      this._clipCamera(terrain, eye, .14);
      return;
    }

    // Bed-mounted launcher or machine gun.
    if (player.seatIndex === 1 && (player.vehicle?.type === 'aa_truck' || player.vehicle?.type === 'jeep')) {
      const pickup = player.vehicle;
      const targetFov = isAiming ? 42 : 64;
      this.camera.fov = damp(this.camera.fov, targetFov, 12, dt);
      this.camera.updateProjectionMatrix();

      const turretPos = pickup.getTurretEyePos(new THREE.Vector3());
      const forward = this.getForwardVector(this._forward);
      const right = this.getFlatRight(this._right);
      const back = isAiming ? 1.8 : 4.6;
      const up = isAiming ? 0.55 : 1.15;

      this._desiredPos
        .copy(turretPos)
        .addScaledVector(right, isAiming ? 0.45 : 0.75)
        .addScaledVector(forward, -back)
        .addScaledVector(this._up, up);
      this._clampToTerrain(this._desiredPos, terrain, 0.7);
      this._moveCameraSmooth(dt, 22);

      this._lookTarget.copy(turretPos).addScaledVector(forward, 90);
      this.camera.lookAt(this._lookTarget);
      this._applyShakeOffset(0.14);
      this._clipCamera(terrain, player.getEyeWorldPosition(this._cameraAnchor), .24);
      return;
    }

    // 4. Vietnam River Gunboat (Helmsman + Bow Gun OR 360° Turret Gunner!)
    if (player.vehicle && player.vehicle.type === 'gunboat') {
      const boat = player.vehicle;
      const targetFov = isAiming ? Math.max(42, this.baseFov - 22) : this.baseFov;
      this.camera.fov = damp(this.camera.fov, targetFov, 12, dt);
      this.camera.updateProjectionMatrix();

      const forward = this.getForwardVector(this._forward);
      const right = this.getFlatRight(this._right);
      const pivot =
        player.seatIndex === 0
          ? boat.position.clone().add(new THREE.Vector3(0, 2.5, 0))
          : player.getEyeWorldPosition(new THREE.Vector3());

      const back = player.seatIndex === 0 ? (isAiming ? 4.8 : 8.8) : (isAiming ? 2.6 : 4.6);
      const up = player.seatIndex === 0 ? 1.7 : 0.65;
      const side = player.seatIndex === 0 ? 0.55 : 0.85;

      this._desiredPos
        .copy(pivot)
        .addScaledVector(right, side)
        .addScaledVector(forward, -back)
        .addScaledVector(this._up, up);
      this._clampToTerrain(this._desiredPos, terrain, 0.8);
      this._moveCameraSmooth(dt, 18);

      this._lookTarget.copy(pivot).addScaledVector(right, side * 0.4).addScaledVector(forward, 75);
      this.camera.lookAt(this._lookTarget);
      this._applyShakeOffset(0.14);
      this._clipCamera(terrain, player.getEyeWorldPosition(this._cameraAnchor), .24);
      return;
    }

    // 5. Driving Vehicles (Jeep Driver OR AA Truck Driver)
    if (player.vehicle && player.seatIndex === 0) {
      const veh = player.vehicle;
      const isTruck = veh.type === 'aa_truck';
      this.camera.fov = damp(this.camera.fov, Math.min(108, this.baseFov + 2), 12, dt);
      this.camera.updateProjectionMatrix();

      const forward = this.getForwardVector(this._forward);
      const pivot = veh.position.clone();
      pivot.y += isTruck ? 2.65 : 2.35;

      this._desiredPos
        .copy(pivot)
        .addScaledVector(forward, isTruck ? -9.6 : -9.0)
        .addScaledVector(this._up, isTruck ? 3.2 : 2.0);
      this._clampToTerrain(this._desiredPos, terrain, 0.9);
      this._moveCameraSmooth(dt, 14);

      this._lookTarget.copy(pivot).addScaledVector(forward, 22);
      this.camera.lookAt(this._lookTarget);
      this._applyShakeOffset(0.16);
      this._clipCamera(terrain, player.getEyeWorldPosition(this._cameraAnchor), .24);
      return;
    }

    // 6. Jeep Rear Gunner OR On-Foot Fortnite-Style Over-The-Right-Shoulder 3rd Person
    // FIX: Zero horizontal pivot lag + generous right-shoulder offset so the soldier's head
    //      NEVER drifts into the center crosshair even while strafing sideways & ADS!
    const zoomFov = weapon && weapon.adsFov ? weapon.adsFov : Math.max(38, this.baseFov - 24);
    const sprintFovBoost = player.isSprinting ? 4.5 * (1 - this.adsAmount) : 0;
    const targetFov = this.baseFov + sprintFovBoost + (zoomFov - this.baseFov) * this.adsAmount;
    this.camera.fov = damp(this.camera.fov, targetFov, 11, dt);
    this.camera.updateProjectionMatrix();

    const forward = this.getForwardVector(this._forward, this.pitch + this.recoilPitch, this.yaw + this.recoilYaw);
    const right = this.getFlatRight(this._right);

    const rawPivot = player.getCameraPivot(new THREE.Vector3());
    if (!this._initialized) {
      this._smoothPivotY = rawPivot.y;
    } else {
      this._smoothPivotY = damp(this._smoothPivotY, rawPivot.y, player.onGround ? 17 : 27, dt);
    }
    // Locked tightly to player's exact X/Z -> zero strafe lag -> head NEVER crosses crosshair!
    const pivot = new THREE.Vector3(rawPivot.x, this._smoothPivotY, rawPivot.z);

    // Keep consistent generous right-shoulder offset during ADS so soldier sits cleanly on left side
    const shoulder = 1.02 + this.adsAmount * 0.08;
    this._sprintBlend = damp(this._sprintBlend || 0, player.isSprinting ? 1 : 0, 8, dt);
    const backDist = player.parachuting ? 7.2 : 3.64 - this.adsAmount * 1.48 + this._sprintBlend * 0.67;
    const upOffset = player.parachuting ? 1.4 : 0.42 - this.adsAmount * 0.14;

    this._desiredPos
      .copy(pivot)
      .addScaledVector(right, shoulder)
      .addScaledVector(forward, -backDist)
      .addScaledVector(this._up, upOffset);

    // Pull the camera in immediately at cover, then ease back out. The aim blend
    // drives the same camera path across both hip fire and sights.
    const boom = this._boom.subVectors(this._desiredPos, pivot);
    const length = boom.length();
    const obstruction = terrain.traceCover(pivot, boom.divideScalar(length), length, { clearance: 0.27 });
    const available = obstruction ? Math.max(0, obstruction.distance - 0.24) / length : 1;
    this._shoulderFraction = Math.min(available, damp(this._shoulderFraction, available, 10, dt));
    this.camera.position.copy(pivot).addScaledVector(boom, length * this._shoulderFraction);
    this._smoothPos.copy(this.camera.position);
    this._initialized = true;

    // Look straight parallel down the right-shoulder ray so character stays strictly left of center!
    this._lookTarget
      .copy(this.camera.position)
      .addScaledVector(forward, 80);
    this.camera.lookAt(this._lookTarget);

    // Safety check: if pressed against a steep slope and camera is pushed right next to head, hide head cleanly
    if (player.rig && player.rig.head) {
      const headDist = this.camera.position.distanceTo(pivot);
      player.rig.head.visible = headDist > 1.25;
    }

    this._applyShakeOffset(0.12 * this._shoulderFraction);
    if (this.shake > .001 || Math.abs(rawPivot.y - pivot.y) > .08) {
      this._clipCamera(terrain, rawPivot, .21);
    }
  }

  _clipCamera(terrain, anchor, clearance) {
    const position = this.camera.position;
    const sweep = this._cameraSweep.subVectors(position, anchor);
    const length = sweep.length();
    if (length < 1e-4) return;
    sweep.divideScalar(length);
    const obstruction = terrain.traceCover(anchor, sweep, length, { clearance, nearStep: .22, step: .45 });
    if (obstruction) position.copy(anchor).addScaledVector(sweep, Math.max(0, obstruction.distance - .08));
  }

  _clampToTerrain(pos, terrain, clearance) {
    if (!terrain) return;
    const groundY = terrain.getHeight(pos.x, pos.z) + clearance;
    if (pos.y < groundY) {
      pos.y = groundY;
    }
  }

  _moveCameraSmooth(dt, lambda) {
    if (!this._initialized) {
      this._smoothPos.copy(this._desiredPos);
      this._initialized = true;
    } else {
      const t = 1 - Math.exp(-lambda * dt);
      this._smoothPos.lerp(this._desiredPos, t);
    }
    this.camera.position.copy(this._smoothPos);
  }

  // Layered sines read as a jolt that settles, unlike per-frame random jitter.
  _applyShakeOffset(scale = 0.2) {
    if (this.shake <= 0.001) return;
    const t = this._shakeTime;
    this.camera.position.x += (Math.sin(t * 47) + Math.sin(t * 83 + 1.3) * .6) * this.shake * scale * .3;
    this.camera.position.y += (Math.sin(t * 53 + 2.1) + Math.sin(t * 91) * .6) * this.shake * scale * .3;
    // Roll leaves the point under the crosshair unchanged.
    this.camera.rotateZ(Math.sin(t * 39 + .7) * this.shake * scale * .16);
  }

  getInfantryAimPoint(terrain, range = 440) {
    const origin = this.camera.position.clone();
    const direction = this.camera.getWorldDirection(new THREE.Vector3());
    const hit = terrain.traceCover(origin, direction, range);
    return origin.addScaledVector(direction, hit?.distance ?? range);
  }

  getCrosshairAimPoint(terrain, maxDist = 280, groundOnly = false) {
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();

    const step = 2.5;
    const p = origin.clone();
    for (let d = 3; d <= maxDist; d += step) {
      p.copy(origin).addScaledVector(dir, d);
      if (terrain && p.y <= terrain.getHeight(p.x, p.z)) {
        if (groundOnly) {
          if (Math.max(Math.abs(p.x), Math.abs(p.z)) > terrain.halfSize) return null;
          p.y = terrain.getHeight(p.x, p.z);
        }
        return p;
      }
    }
    return groundOnly ? null : origin.addScaledVector(dir, maxDist);
  }
}
