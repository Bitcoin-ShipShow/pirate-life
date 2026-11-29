// Get the Pirate Drunk: the drinks wheel. Big drinks get thin slices, so stopping on a bottle of
// rum takes good timing. The wheel turns at one steady speed. Server and pages share this so they
// agree, to the degree, where a wheel stopped.

export interface Slice {
  label: string;
  emoji: string;
  drinks: number;
  /** Share of the wheel (all add up to 1). */
  size: number;
  color: string;
}

export const SLICES: Slice[] = [
  { label: "Beer", emoji: "🍺", drinks: 1, size: 0.15, color: "#d9a43c" },
  { label: "Shot of rum", emoji: "🥃", drinks: 2, size: 0.12, color: "#a8572a" },
  { label: "Bottle of rum", emoji: "🍾", drinks: 10, size: 0.05, color: "#7a1f1f" },
  { label: "Beer", emoji: "🍺", drinks: 1, size: 0.16, color: "#e6b85a" },
  { label: "Bottle of wine", emoji: "🍷", drinks: 5, size: 0.07, color: "#6d2350" },
  { label: "Shot of rum", emoji: "🥃", drinks: 2, size: 0.12, color: "#b8683a" },
  { label: "Beer", emoji: "🍺", drinks: 1, size: 0.16, color: "#d9a43c" },
  { label: "Mug of grog", emoji: "🍻", drinks: 3, size: 0.1, color: "#5a7a2a" },
  { label: "Bottle of wine", emoji: "🍷", drinks: 5, size: 0.07, color: "#83305f" },
];

/** How long the pirate drinks after a stop, before the wheel spins again (ms). */
export const DRINK_MS = 1500;
/** The stop button wakes up this long after the wheel starts (no button mashing). */
export const STOP_AFTER_MS = 250;
/** How far back a stop may be dated to make up for a slow connection (ms). */
export const MAX_LAG_MS = 1200;
/** Swell-and-ease of the wheel's speed (Hz). */
const WOBBLE_HZ = 0.55;

/** Random wheel motion for a new spin. */
export function newMotion(r: () => number) {
  // always the same speed (one turn a second); only where it starts is random
  return { w0: 360, a0: 0, ph: r() * Math.PI * 2 };
}

/** The wheel's turn (degrees, clockwise) `ms` after it starts spinning. */
export function wheelAngle(m: { w0: number; a0: number; ph: number }, ms: number) {
  const t = Math.max(0, ms) / 1000;
  const k = 2 * Math.PI * WOBBLE_HZ;
  const start = (m.ph * 57.29) % 360;
  return start + m.w0 * (t - (m.a0 / k) * (Math.cos(k * t + m.ph) - Math.cos(m.ph)));
}

/** Which slice is under the pointer (at the top) when the wheel has turned `angle` degrees. */
export function sliceAt(angle: number) {
  const pos = (((-angle % 360) + 360) % 360) / 360;
  let acc = 0;
  for (let i = 0; i < SLICES.length; i++) {
    acc += SLICES[i].size;
    if (pos < acc) return i;
  }
  return SLICES.length - 1;
}
