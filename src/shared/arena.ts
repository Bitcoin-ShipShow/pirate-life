// Drunk as Nails: drinks fall from the ceiling; each pirate stands at the bottom, and each player moves a
// toenail (held in a black glove) along a rail with their slider to bat drinks into their pirate's
// mouth. The nail leans at 45°, always sloping down towards its own pirate, so it flips when it
// crosses over them. Drinks bounce off every nail (yours and everyone else's) and off the walls at
// the sides, so the pirates at the ends aren't at a disadvantage. The server runs this; the pages
// use the same numbers to draw it.

import type { Arena, Drink } from "./types.ts";
import { CREW_ASPECT, CREW_MOUTH, crewOf } from "./crew.ts";

/** The arena (units): 200 wide (as wide as the board screen), 100 tall, y down. */
export const W = 200;
export const H = 100;
/** The nails ride along this line. */
export const NAIL_Y = 40;
export const NAIL_LEN = 20;
/** How thick a nail is (for bouncing), and a drink's radius. */
export const NAIL_R = 1.1;
export const DRINK_R = 2.6;
/** The pirates stand on the floor, this tall. */
export const PIRATE_H = 44;
/** A drink this close to a pirate's mouth goes in. */
export const CATCH_R = 5;
const WALL_BOUNCE = 0.8;
const NAIL_BOUNCE = 0.35;
const MAX_DRINKS = 40;

export const DRINKS = [
  { label: "Beer", emoji: "🍺", drinks: 1, weight: 0.45 },
  { label: "Grog", emoji: "🍻", drinks: 2, weight: 0.3 },
  { label: "Wine", emoji: "🍷", drinks: 3, weight: 0.17 },
  { label: "Rum", emoji: "🍾", drinks: 5, weight: 0.08 },
];

export interface ArenaFeel {
  /** Gravity (units/s²) and drinks per second. */
  g: number;
  rate: number;
}
/** The final: fast. Practice: slow. */
export function feel(practice: boolean, pirates: number): ArenaFeel {
  return practice ? { g: 20, rate: 1.1 } : { g: 42, rate: 0.8 + 0.6 * pirates };
}

/** Where pirate `i` of `n` stands (their middle, across). */
export function pirateX(i: number, n: number) {
  return (W * (i + 0.5)) / n;
}

/** A pirate's mouth in the arena. */
export function mouthOf(pk: string, i: number, n: number) {
  const crew = crewOf(pk);
  const [mx, my] = CREW_MOUTH[crew - 1];
  const w = PIRATE_H * CREW_ASPECT[crew - 1];
  return { x: pirateX(i, n) + (mx - 0.5) * w, y: H - PIRATE_H * (1 - my) };
}

/** Slider (-1..1) → where the nail's middle goes. */
export function nailX(v: number) {
  const m = NAIL_LEN * 0.36 + 1;
  return W / 2 + Math.max(-1, Math.min(1, v)) * (W / 2 - m);
}

/** The nail's two ends. It slopes down towards its own pirate's mouth: (x1,y1) high end, (x2,y2) low end. */
export function nailEnds(x: number, mouthX: number, mouthY = H - PIRATE_H * 0.86) {
  const dir = x <= mouthX ? 1 : -1; // 1: low end on the right
  const h = (NAIL_LEN / 2) * Math.SQRT1_2;
  return { x1: x - dir * h, y1: NAIL_Y - h, x2: x + dir * h, y2: NAIL_Y + h, dir, mx: mouthX, my: mouthY };
}
/** How strongly a toenail flings a drink towards its own pirate's mouth (0 = plain bounce, 1 = straight in). */
const FLING = 0.8;

/**
 * Move every drink on by dt seconds. New drinks fall in at random (using `r`). Returns the drinks
 * that went into a mouth: which pirate (index) and which drink.
 */
export function stepArena(a: Arena & { nextId?: number }, dt: number, f: ArenaFeel, r: () => number, spawn = true): { who: number; k: number }[] {
  const n = a.pirates.length;
  if (spawn && r() < f.rate * dt && a.drinks.length < MAX_DRINKS) {
    let roll = r(), k = 0;
    while (k < DRINKS.length - 1 && roll >= DRINKS[k].weight) roll -= DRINKS[k++].weight;
    a.nextId = (a.nextId ?? 0) + 1;
    a.drinks.push({ id: a.nextId, k, x: DRINK_R + r() * (W - 2 * DRINK_R), y: -DRINK_R, vx: (r() * 2 - 1) * 6, vy: 0 });
  }
  const mouths = a.pirates.map((pk, i) => mouthOf(pk, i, n));
  const nails = a.nails.map((x, i) => nailEnds(x, mouths[i].x, mouths[i].y));
  const caught: { who: number; k: number }[] = [];
  a.drinks = a.drinks.filter((d) => {
    moveDrink(d, dt, f.g, nails);
    for (let i = 0; i < n; i++) {
      if (Math.hypot(d.x - mouths[i].x, d.y - mouths[i].y) < CATCH_R) {
        caught.push({ who: i, k: d.k });
        return false;
      }
    }
    return d.y < H + DRINK_R;
  });
  return caught;
}

/** One drink: fall, bounce off the walls and the nails. (Pages use this to smooth between updates.) */
export function moveDrink(d: Drink, dt: number, g: number, nails: { x1: number; y1: number; x2: number; y2: number; mx?: number; my?: number }[]) {
  // once a drink has bounced off a toenail, it only bounces off that toenail (no juggling in mid-air)
  d.vy += g * dt;
  d.x += d.vx * dt;
  d.y += d.vy * dt;
  if (d.x < DRINK_R) (d.x = DRINK_R), (d.vx = Math.abs(d.vx) * WALL_BOUNCE);
  if (d.x > W - DRINK_R) (d.x = W - DRINK_R), (d.vx = -Math.abs(d.vx) * WALL_BOUNCE);
  for (let i = 0; i < nails.length; i++) {
    if (d.n !== undefined && d.n !== i) continue;
    const s = nails[i];
    const ex = s.x2 - s.x1, ey = s.y2 - s.y1;
    const t = Math.max(0, Math.min(1, ((d.x - s.x1) * ex + (d.y - s.y1) * ey) / (ex * ex + ey * ey)));
    const px = s.x1 + t * ex, py = s.y1 + t * ey;
    let nx = d.x - px, ny = d.y - py;
    const dist = Math.hypot(nx, ny);
    const reach = DRINK_R + NAIL_R;
    if (dist >= reach) continue;
    if (dist < 1e-6) (nx = 0), (ny = -1);
    else (nx /= dist), (ny /= dist);
    d.x = px + nx * reach;
    d.y = py + ny * reach;
    d.n = i;
    const vn = d.vx * nx + d.vy * ny;
    if (vn < 0) {
      d.vx -= (1 + NAIL_BOUNCE) * vn * nx;
      d.vy -= (1 + NAIL_BOUNCE) * vn * ny;
      // the toenail flings it sideways towards its own pirate, hard enough to cross the room
      if (s.mx !== undefined && s.my !== undefined && s.my > d.y) {
        const vy = Math.min(d.vy, 4);
        const t = (-vy + Math.sqrt(vy * vy + 2 * g * (s.my - d.y))) / g;
        const need = Math.max(-140, Math.min(140, (s.mx - d.x) / Math.max(0.15, t)));
        d.vx = FLING * need + (1 - FLING) * d.vx;
        d.vy = vy;
      }
    }
  }
}
