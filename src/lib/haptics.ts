/**
 * Lightweight, zero-overhead mobile haptic helpers (Android Chrome / supported PWAs).
 * Silently no-ops on desktop, iOS Safari, or when reduced motion is preferred.
 */
function canVibrate(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  if (typeof navigator.vibrate !== "function") return false;
  if (
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return false;
  }
  return true;
}

/** Ultra-light tick for tab switches, segmented pills, and carousel snaps */
export function hapticLight(): void {
  if (!canVibrate()) return;
  try {
    navigator.vibrate(6);
  } catch {
    // Ignore browser gesture restrictions
  }
}

/** Crisp tactile tap for +250mL water, fasting toggle, and primary buttons */
export function hapticTap(): void {
  if (!canVibrate()) return;
  try {
    navigator.vibrate(10);
  } catch {
    // Ignore
  }
}

/** Subtle double-tick confirmation for meal logged, workout done, or goal reached */
export function hapticSuccess(): void {
  if (!canVibrate()) return;
  try {
    navigator.vibrate([10, 36, 14]);
  } catch {
    // Ignore
  }
}
