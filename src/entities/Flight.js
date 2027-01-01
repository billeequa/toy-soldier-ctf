// Preserve climb and launch speeds while allowing faster controlled descents.
export function verticalCommand(speed) {
  return speed < 0 ? speed * 1.35 : speed;
}
