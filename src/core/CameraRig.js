import * as THREE from 'three';

function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Silky-smooth camera controller supporting:
 * - Fortnite-style over-the-right-shoulder 3rd person (on foot)
 * - Right-click Sniper Scope (1st-person 4x optic zoom with lowered sensitivity!)
 * - 3rd-person Jeep driving & 360° free-aim Jeep rear gunner
 * - 1st-person Helicopter cockpit <-> smooth stabilized Scoped Minigun view (Hover & Orbit!)
 */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.yaw = 0;
    this.pitch = -0.14;
    this.sensitivity = 0.0022;
    this.lookSensMult = 1.0;
    this.adsSensMult = 1.0;
    this.adsAmount = 0;
    this.isSniperScoped = false;
    this.shake = 0;

    this._desiredPos = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._smoothPos = new THREE.Vector3(0, 10, -100);
    this._smoothPivot = new THREE.Vector3(0, 5, -92);
    this._initialized = false;
  }

  addShake(amount) {
    this.shake = Math.min(1.0, this.shake + amount);
  }

  applyLook(dx, dy, minPitch = -1.2, maxPitch = 1.15) {
    const adsFactor = this.isSniperScoped ? 0.34 * this.adsSensMult : (1.0 - this.adsAmount * 0.25) * (this.adsAmount > 0.2 ? this.adsSensMult : 1.0);
    const sens = this.sensitivity * this.lookSensMult * adsFactor;
    this.yaw -= dx * sens;
    this.pitch -= dy * sens;
    this.pitch = Math.max(minPitch, Math.min(maxPitch, this.pitch));
  }

  getForwardVector(out = new THREE.Vector3()) {
    out.set(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch)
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
    this.shake = Math.max(0, this.shake - dt * 3.8);
    const targetAds = isAiming ? 1 : 0;
    this.adsAmount = damp(this.adsAmount, targetAds, 14, dt);

    if (!player) {
      this.isSniperScoped = false;
      return;
    }

    // 1. Helicopter 1st-Person Cockpit <-> Smooth Stabilized Scoped Minigun View!
    if (player.vehicle && player.vehicle.type === 'helicopter') {
      this.isSniperScoped = false;
      const heli = player.vehicle;
      const sb = heli.scopeBlend; // 0 = cockpit, 1 = stabilized scoped minigun

      const targetFov = 74 + (32 - 74) * sb;
      this.camera.fov = damp(this.camera.fov, targetFov, 12, dt);
      this.camera.updateProjectionMatrix();

      const cockpitPos = heli.getCockpitWorldPos(new THREE.Vector3());
      const gunnerPos = heli.getGunnerCamWorldPos(new THREE.Vector3());
      this._desiredPos.lerpVectors(cockpitPos, gunnerPos, sb);
      this.camera.position.copy(this._desiredPos);

      // Build cockpit quaternion (looking along helicopter local +Z)
      const cockpitQuat = heli.mesh.quaternion.clone();
      const flipY = new THREE.Quaternion().setFromAxisAngle(this._up, Math.PI);
      cockpitQuat.multiply(flipY);

      if (sb > 0.005) {
        // Gimbal-stabilized turret look quaternion (totally independent of helicopter roll/orbit!)
        const turretDir = heli.getTurretForward(new THREE.Vector3());
        const lookMat = new THREE.Matrix4().lookAt(
          this._desiredPos,
          this._desiredPos.clone().add(turretDir),
          this._up
        );
        const gunnerQuat = new THREE.Quaternion().setFromRotationMatrix(lookMat);
        this.camera.quaternion.copy(cockpitQuat).slerp(gunnerQuat, sb);
      } else {
        this.camera.quaternion.copy(cockpitQuat);
      }

      if (this.shake > 0.001) {
        const amp = (1 - sb * 0.65) * 0.1;
        this.camera.position.x += (Math.random() - 0.5) * this.shake * amp;
        this.camera.position.y += (Math.random() - 0.5) * this.shake * amp;
      }
      this._smoothPos.copy(this.camera.position);
      this._smoothPivot.copy(heli.position);
      this._initialized = true;
      return;
    }

    const weapon = player.getActiveWeapon();
    const canShootSniper =
      weapon && weapon.scoped && (!player.vehicle || (player.vehicle.type === 'jeep' && player.seatIndex > 0));
    this.isSniperScoped = Boolean(canShootSniper && isAiming && this.adsAmount > 0.45);

    // 2. Sniper 4x Scoped View (On Foot OR Jeep Rear Gunner!)
    if (this.isSniperScoped) {
      this.camera.fov = damp(this.camera.fov, weapon.adsFov || 18, 16, dt);
      this.camera.updateProjectionMatrix();

      const eye = player.getEyeWorldPosition(new THREE.Vector3());
      const forward = this.getForwardVector(this._forward);
      this.camera.position.copy(eye).addScaledVector(forward, 0.25);
      this._lookTarget.copy(this.camera.position).addScaledVector(forward, 80);
      this.camera.lookAt(this._lookTarget);
      this._smoothPos.copy(this.camera.position);
      this._smoothPivot.copy(eye);
      this._applyShakeOffset(0.08);
      return;
    }

    // 3. Jeep 3rd-Person (Driver vs 360° Rear Gunner)
    if (player.vehicle && player.vehicle.type === 'jeep') {
      const jeep = player.vehicle;
      const isDriver = player.seatIndex === 0;
      const targetFov = isDriver ? 72 : 68 - this.adsAmount * 18;
      this.camera.fov = damp(this.camera.fov, targetFov, 12, dt);
      this.camera.updateProjectionMatrix();

      const forward = this.getForwardVector(this._forward);
      const right = this.getFlatRight(this._right);

      if (isDriver) {
        const rawPivot = jeep.position.clone();
        rawPivot.y += 2.35;
        this._updateSmoothPivot(rawPivot, dt, 18);

        this._desiredPos
          .copy(this._smoothPivot)
          .addScaledVector(forward, -9.2)
          .addScaledVector(this._up, 2.1);

        this._clampToTerrain(this._desiredPos, terrain, 0.9);
        this._moveCameraSmooth(dt, 14);

        this._lookTarget.copy(this._smoothPivot).addScaledVector(forward, 18);
        this.camera.lookAt(this._lookTarget);
      } else {
        const rawPivot = player.getEyeWorldPosition(new THREE.Vector3());
        this._updateSmoothPivot(rawPivot, dt, 26);

        const shoulder = 0.85 * (1 - this.adsAmount * 0.25);
        const backDist = 4.4 - this.adsAmount * 1.9;
        this._desiredPos
          .copy(this._smoothPivot)
          .addScaledVector(right, shoulder)
          .addScaledVector(forward, -backDist)
          .addScaledVector(this._up, 0.42);

        this._clampToTerrain(this._desiredPos, terrain, 0.7);
        this._moveCameraSmooth(dt, 24);

        this._lookTarget
          .copy(this._smoothPivot)
          .addScaledVector(right, shoulder * 0.55)
          .addScaledVector(forward, 50);
        this.camera.lookAt(this._lookTarget);
      }
      this._applyShakeOffset(0.18);
      return;
    }

    // 4. On-Foot Fortnite-Style Smooth Over-The-Right-Shoulder 3rd Person
    const scale = player.modelDef ? player.modelDef.scale : 1.0;
    const zoomFov = weapon && weapon.adsFov ? weapon.adsFov : 48;
    const targetFov = 68 + (zoomFov - 68) * this.adsAmount;
    this.camera.fov = damp(this.camera.fov, targetFov, 14, dt);
    this.camera.updateProjectionMatrix();

    const forward = this.getForwardVector(this._forward);
    const right = this.getFlatRight(this._right);

    const rawPivot = player.getCameraPivot(new THREE.Vector3());
    this._updateSmoothPivot(rawPivot, dt, 22);

    const shoulder = 0.92 * scale * (1 - this.adsAmount * 0.2);
    const backDist = 4.9 * Math.pow(scale, 0.65) * (1 - this.adsAmount * 0.44);
    const upOffset = 0.5 * scale * (1 - this.adsAmount * 0.2);

    this._desiredPos
      .copy(this._smoothPivot)
      .addScaledVector(right, shoulder)
      .addScaledVector(forward, -backDist)
      .addScaledVector(this._up, upOffset);

    this._clampToTerrain(this._desiredPos, terrain, 0.65);
    this._moveCameraSmooth(dt, 20);

    this._lookTarget
      .copy(this._smoothPivot)
      .addScaledVector(right, shoulder * 0.5)
      .addScaledVector(forward, 60);
    this.camera.lookAt(this._lookTarget);
    this._applyShakeOffset(0.2);
  }

  _updateSmoothPivot(rawPivot, dt, lambda) {
    if (!this._initialized) {
      this._smoothPivot.copy(rawPivot);
    } else {
      const t = 1 - Math.exp(-lambda * dt);
      this._smoothPivot.lerp(rawPivot, t);
    }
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

  _applyShakeOffset(scale = 0.2) {
    if (this.shake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake * scale;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * scale;
    }
  }

  getCrosshairAimPoint(terrain, maxDist = 220) {
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();

    const step = 2.5;
    const p = origin.clone();
    for (let d = 3; d <= maxDist; d += step) {
      p.copy(origin).addScaledVector(dir, d);
      if (terrain && p.y <= terrain.getHeight(p.x, p.z)) {
        return p;
      }
    }
    return origin.addScaledVector(dir, maxDist);
  }
}
