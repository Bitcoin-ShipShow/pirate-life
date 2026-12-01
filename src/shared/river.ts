// Toe Boats: the race course and how a boat moves on it. The server runs this to referee; the
// pages run the same code to draw the river (every boat races on the same river, and every boat
// has its own bitcoins to grab, so nobody can steal yours).
//
// Bitcoins speed a boat up. Central bank barges drift back and forth across the river: hit one
// and your boat nearly stops.

import type { Boat } from "./types.ts";

/** Cruising speed (m/s). A boat always eases back to this. */
export const SPEED = 11;
/** Fastest a boat can go with bitcoin boosts. */
export const MAX_SPEED = 24;
/** Each bitcoin adds this much speed (it wears off). */
export const BOOST = 6;
/** How fast the speed eases back to cruising (per second). */
const SETTLE = 0.9;
/** Speed right after hitting a barge. */
const HIT_SPEED = 6;
/** After hitting a barge, a boat slides past barges for this long (s), so it can never get pinned. */
const GHOST_S = 1.5;
/** Fastest the heading can be, either way (radians, ~43°). */
export const MAX_HEADING = 0.75;
/** How quickly the boat swings round to where the crew is steering (per second). */
export const TURN_RATE = 2.6;
export const BOAT_HALF_WIDTH = 1.4;
export const BOAT_HALF_LENGTH = 3;
/** A bitcoin is picked up within this distance across / along. */
export const PICKUP_X = 2.4;
export const PICKUP_D = 2.4;
export const BARGE_HALF_WIDTH = 2.2;
export const BARGE_HALF_LENGTH = 4;

/** The course is sized so a boat cruising flat out takes the race time minus this (s). */
export const SLACK_SECONDS = 12;
export function courseLength(seconds: number) {
  return Math.max(80, SPEED * (seconds - SLACK_SECONDS));
}

export const BANKS = [
  { id: "FED", name: "Federal Reserve" },
  { id: "ECB", name: "European Central Bank" },
  { id: "BOJ", name: "Bank of Japan" },
  { id: "BOE", name: "Bank of England" },
  { id: "BIS", name: "Bank for International Settlements" },
] as const;

export interface Coin {
  id: number;
  d: number;
  x: number;
}
export interface Barge {
  id: number;
  d: number;
  /** Which central bank (index into BANKS). */
  bank: number;
  /** How far it drifts either side of the river's middle (m), how long a full drift takes (s), where it starts. */
  amp: number;
  per: number;
  ph: number;
}

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class River {
  readonly coins: Coin[] = [];
  readonly barges: Barge[] = [];
  private p: number[];

  /** `length`: where the finish line is (m). */
  constructor(readonly seed: number, readonly length: number) {
    const r = rng(seed);
    this.p = Array.from({ length: 6 }, () => r() * Math.PI * 2);
    let id = 0;
    for (let d = 30; d < length - 10; d += 9 + r() * 8) {
      const hw = this.halfWidth(d) - BOAT_HALF_WIDTH - 0.6;
      this.coins.push({ id: id++, d, x: this.center(d) + (r() * 2 - 1) * 0.85 * hw });
    }
    let bi = 0;
    for (let d = 45 + r() * 15; d < length - 15; d += 38 + r() * 30) {
      // a barge never drifts close enough to a bank to close the river: there's always a boat-wide gap
      const room = Math.max(0, this.halfWidth(d) - BARGE_HALF_WIDTH - 2 * BOAT_HALF_WIDTH - 1.5);
      this.barges.push({ id: bi, d, bank: (bi + Math.floor(seed % 5)) % BANKS.length, amp: room * (0.35 + r() * 0.6), per: 5 + r() * 5, ph: r() * Math.PI * 2 });
      bi++;
    }
  }

  /** The river's middle line, across (m). Straight for the first stretch. */
  center(d: number) {
    const ramp = Math.min(1, Math.max(0, (d - 20) / 80));
    const [a, b, c] = this.p;
    return ramp * (14 * Math.sin(d / 47 + a) + 7 * Math.sin(d / 19 + b) + 3 * Math.sin(d / 9 + c));
  }

  halfWidth(d: number) {
    return 14.5 + 2.5 * Math.sin(d / 31 + this.p[3]) + 1.2 * Math.sin(d / 13 + this.p[4]);
  }

  /** Where a barge is across the river at race time t (s). */
  bargeX(b: Barge, t: number) {
    return this.center(b.d) + b.amp * Math.sin((2 * Math.PI * Math.max(0, t)) / b.per + b.ph);
  }

  /** Boat i of n on the start line, spread across the river. */
  start(i = 0, n = 1): Boat {
    const room = (this.halfWidth(0) - BOAT_HALF_WIDTH - 0.5) * 2;
    const gap = n > 1 ? Math.min(3.2, room / (n - 1)) : 0;
    return { d: 0, x: this.center(0) + (i - (n - 1) / 2) * gap, h: 0, steer: 0, v: SPEED };
  }

  /**
   * Move a boat on by dt seconds, steering at `steer` (-1..1); `t` is the race time (s) at the end
   * of the step. Returns the bitcoins it grabbed (from those not yet in `got`), and what it hit.
   */
  step(b: Boat, steer: number, dt: number, got: Set<number>, t: number): { coins: Coin[]; bumped: boolean; barge: boolean; finished: boolean } {
    const none = { coins: [], bumped: false, barge: false, finished: false };
    if (b.fin !== undefined) return none;
    b.steer = Math.max(-1, Math.min(1, steer));
    const target = b.steer * MAX_HEADING;
    b.h += (target - b.h) * Math.min(1, dt * TURN_RATE);
    b.v += (SPEED - b.v) * Math.min(1, dt * SETTLE);
    const fwd = b.v * Math.cos(b.h * 0.5);
    const over = b.d + fwd * dt - this.length; // > 0: crossed the line during this step
    b.d = Math.min(this.length, b.d + fwd * dt);
    b.x += b.v * Math.sin(b.h) * dt;
    const clampBank = () => {
      const c = this.center(b.d);
      const hw = this.halfWidth(b.d) - BOAT_HALF_WIDTH;
      if (b.x < c - hw) return (b.x = c - hw), true;
      if (b.x > c + hw) return (b.x = c + hw), true;
      return false;
    };
    let bumped = clampBank();
    if (bumped) {
      b.h *= 0.4;
      b.v = Math.min(b.v, SPEED * 0.8);
    }
    // central bank barges: bounce off to the nearer side, nearly stopped
    let barge = false;
    for (const g of b.ghost !== undefined && t < b.ghost ? [] : this.barges) {
      if (g.d > b.d + BARGE_HALF_LENGTH + BOAT_HALF_LENGTH) break;
      if (Math.abs(g.d - b.d) >= BARGE_HALF_LENGTH + BOAT_HALF_LENGTH) continue;
      const gx = this.bargeX(g, t);
      const reach = BARGE_HALF_WIDTH + BOAT_HALF_WIDTH;
      if (Math.abs(b.x - gx) >= reach) continue;
      const side = b.x < gx ? -1 : 1;
      b.x = gx + side * (reach + 0.05);
      if (clampBank()) b.x = gx - side * (reach + 0.05); // no room that side: squeeze out the other
      b.v = Math.min(b.v, HIT_SPEED);
      b.h *= 0.3;
      b.ghost = t + GHOST_S;
      barge = true;
      break;
    }
    if (barge) bumped = true;
    if (bumped) b.bump = t;
    const coins: Coin[] = [];
    for (const k of this.coins) {
      if (k.d > b.d + PICKUP_D) break;
      if (got.has(k.id) || k.d < b.d - PICKUP_D) continue;
      if (Math.abs(k.x - b.x) <= PICKUP_X) {
        got.add(k.id);
        coins.push(k);
        b.v = Math.min(MAX_SPEED, b.v + BOOST);
        b.boost = t;
      }
    }
    let finished = false;
    if (b.d >= this.length) {
      b.fin = t - Math.max(0, over) / Math.max(0.1, fwd); // the moment it crossed, so close finishes are fair
      finished = true;
    }
    return { coins, bumped, barge, finished };
  }
}
