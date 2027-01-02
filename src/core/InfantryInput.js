export function infantryMoveInput(rig, input, parachuting, isAiming) {
  const fwd = rig.getFlatForward(), right = rig.getFlatRight();
  const moveF = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
  const moveR = (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0);
  return {
    x: fwd.x * moveF + right.x * moveR,
    z: fwd.z * moveF + right.z * moveR,
    jump: !parachuting && input.wasPressed('Space'),
    aiming: isAiming,
    toggleSprint: !parachuting && (input.wasPressed('ShiftLeft') || input.wasPressed('ShiftRight')),
    crouch: input.isDown('ControlLeft') || input.isDown('ControlRight') || input.isDown('KeyC'),
    toggleCrouch: ['ControlLeft', 'ControlRight', 'KeyC'].some(key => input.wasPressed(key)),
  };
}
