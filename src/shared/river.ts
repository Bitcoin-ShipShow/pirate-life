// Toenail Canoes: the river and how a boat moves on it. The server runs this to referee; the
// pages run the same code to draw the river (both teams get the same river, coin for coin).

import type { Boat } from "./types.ts";

/** Forward speed down the river (m/s). Both boats always move at this speed, so it's fair. */
export const SPEED = 12;
/** Fastest the heading can be, either way (radians, ~43°). */
export const MAX_HEADING = 0.75;
/** How quickly the boat swings round to where the team is steering (per second). */
export const TURN_RATE = 2.6;
export const BOAT_HALF_WIDTH = 1.4;
export const BOAT_HALF_LENGTH = 3;
/** A coin is picked up within this distance across / along. */
export const PICKUP_X = 2.4;
export const PICKUP_D = 2.2;

export type CoinKind = "rum" | "chest" | "bitcoin";
export const COIN_POINTS: Record<CoinKind, number> = { rum: 1, chest: 3, bitcoin: 5 };
export interface Coin {
  id: number;
  d: number;
  x: number;
  kind: CoinKind;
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
  readonly length: number;
  readonly coins: Coin[] = [];
  private p: number[];

  constructor(readonly seed: number, readonly seconds: number) {
    const r = rng(seed);
    this.p = Array.from({ length: 6 }, () => r() * Math.PI * 2);
    const run = SPEED * seconds;
    this.length = run + 60; // the beach is a little past where the clock runs out
    let id = 0;
    for (let d = 50; d < run - 8; d += 8 + r() * 5) {
      const c = this.center(d);
      const hw = this.halfWidth(d) - BOAT_HALF_WIDTH - 0.6;
      const roll = r();
      const kind: CoinKind = roll < 0.13 ? "bitcoin" : roll < 0.4 ? "chest" : "rum";
      // bitcoins hide near the banks; the rest are anywhere
      const side = r() < 0.5 ? -1 : 1;
      const off = kind === "bitcoin" ? side * (0.62 + r() * 0.3) : (r() * 2 - 1) * 0.8;
      this.coins.push({ id: id++, d, x: c + off * hw, kind });
      // sometimes a little trail of rum leading the other way
      if (kind !== "bitcoin" && r() < 0.25) {
        for (let k = 1; k <= 2; k++) this.coins.push({ id: id++, d: d + k * 2.6, x: c + (off - side * 0.22 * k) * hw, kind: "rum" });
      }
    }
  }

  /** The river's middle line, across (m). Straight for the first stretch. */
  center(d: number) {
    const ramp = Math.min(1, Math.max(0, (d - 20) / 80));
    const [a, b, c] = this.p;
    return ramp * (14 * Math.sin(d / 47 + a) + 7 * Math.sin(d / 19 + b) + 3 * Math.sin(d / 9 + c));
  }

  halfWidth(d: number) {
    return 10.5 + 2.5 * Math.sin(d / 31 + this.p[3]) + 1.2 * Math.sin(d / 13 + this.p[4]);
  }

  start(): Boat {
    return { d: 0, x: this.center(0), h: 0, steer: 0 };
  }

  /**
   * Move a boat on by dt seconds, steering at `steer` (-1..1). Returns the coins it picked up
   * (from those not yet in `got`), and whether it hit the bank.
   */
  step(b: Boat, steer: number, dt: number, got: Set<number>): { coins: Coin[]; bumped: boolean } {
    b.steer = Math.max(-1, Math.min(1, steer));
    const target = b.steer * MAX_HEADING;
    b.h += (target - b.h) * Math.min(1, dt * TURN_RATE);
    b.d = Math.min(this.length, b.d + SPEED * dt);
    b.x += SPEED * Math.sin(b.h) * dt;
    const c = this.center(b.d);
    const hw = this.halfWidth(b.d) - BOAT_HALF_WIDTH;
    let bumped = false;
    if (b.x < c - hw) {
      b.x = c - hw;
      bumped = true;
    } else if (b.x > c + hw) {
      b.x = c + hw;
      bumped = true;
    }
    if (bumped) b.h *= 0.4;
    const coins: Coin[] = [];
    for (const k of this.coins) {
      if (k.d > b.d + PICKUP_D) break;
      if (got.has(k.id) || k.d < b.d - PICKUP_D) continue;
      if (Math.abs(k.x - b.x) <= PICKUP_X) {
        got.add(k.id);
        coins.push(k);
      }
    }
    return { coins, bumped };
  }
}
