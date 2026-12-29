// Keep the original blast impulse for movement, but retain more damage
// towards the edge. Callers check radius and cover before applying damage.
export function blastDamageFactor(impulseFactor) {
  return 1 - 0.75 * (1 - impulseFactor);
}
