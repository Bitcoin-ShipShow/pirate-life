// Pieces the board and the player pages share: small helpers, and the game scenes
// (the pirate and his toenails, the river race, the Drunk as Nails arena).

import type { Arena, Boat, PubState } from "../shared/types.ts";
import { River, BANKS, BARGE_HALF_LENGTH, BARGE_HALF_WIDTH, BOAT_HALF_LENGTH, type Coin } from "../shared/river.ts";
import { DRINK_R, DRINKS, feel, H as AH, moveDrink, mouthOf, NAIL_LEN, NAIL_Y, nailEnds, PIRATE_H, pirateX, W as AW } from "../shared/arena.ts";
import { CREW_ASPECT, CREW_MOUTH, crewOf } from "../shared/crew.ts";
import { serverNow } from "./net.ts";

export function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
export const $ = (sel: string, root: ParentNode = document) => root.querySelector(sel) as HTMLElement;
export const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

export function toast(msg: string, kind: "info" | "error" | "ok" = "info") {
  let box = document.getElementById("toasts");
  if (!box) {
    box = document.createElement("div");
    box.id = "toasts";
    document.body.append(box);
  }
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = msg;
  box.append(el);
  setTimeout(() => el.classList.add("out"), 2600);
  setTimeout(() => el.remove(), 3100);
}

const running = (s: PubState) => s.phase === "play" || s.phase === "practice";
export function secondsLeft(s: PubState) {
  if (!running(s)) return 0;
  return Math.max(0, Math.ceil((s.deadline - Math.max(serverNow(), s.goAt)) / 1000));
}
export function clockText(sec: number) {
  return sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : `${sec}`;
}
/** 3, 2, 1 before the start (0 once it's on). */
export function countdownLeft(s: PubState) {
  return running(s) ? Math.max(0, Math.ceil((s.goAt - serverNow()) / 1000)) : 0;
}

export function pic(s: PubState, pk: string) {
  return s.players[pk]?.picture || "/avatars/16.svg";
}
export function face(s: PubState, pk: string, cls = "face") {
  return `<img class="${cls}" src="${esc(pic(s, pk))}" alt="" referrerpolicy="no-referrer">`;
}
export function nameOf(s: PubState, pk: string) {
  return s.players[pk]?.name ?? "A pirate";
}

export function pirateConfetti(n = 40) {
  const box = document.createElement("div");
  box.className = "confetti";
  const bits = ["🏴‍☠️", "💰", "🪙", "⚓", "🦜", "🍺", "₿"];
  for (let i = 0; i < n; i++) {
    const s = document.createElement("span");
    s.textContent = bits[i % bits.length];
    s.style.left = `${Math.random() * 100}%`;
    s.style.animationDelay = `${Math.random() * 1.2}s`;
    s.style.fontSize = `${24 + Math.random() * 30}px`;
    box.append(s);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 5000);
}

// ════════════════════ Game 2: the river ════════════════════

const imgCache = new Map<string, HTMLImageElement>();
export function img(src: string) {
  let i = imgCache.get(src);
  if (!i) {
    i = new Image();
    i.referrerPolicy = "no-referrer";
    i.src = src;
    imgCache.set(src, i);
  }
  return i;
}
const ready = (i: HTMLImageElement) => i.complete && i.naturalWidth > 0;

/** Race time (s) right now. */
export function raceTime(s: PubState) {
  return Math.max(0, (serverNow() - s.goAt) / 1000);
}

/** Where a boat is right now: the last update, moved on by the time since (smooth between updates). */
export function boatNow(river: River, b: Boat, simAt: number, running: boolean, goAt: number): Boat {
  const c = { ...b };
  if (!running || c.fin !== undefined) return c;
  const ahead = Math.min(0.3, Math.max(0, (serverNow() - simAt) / 1000));
  if (ahead > 0) river.step(c, b.steer, ahead, new Set(river.coins.map((k) => k.id)), (serverNow() - goAt) / 1000);
  return c;
}

const riverCache = { key: "", river: null as River | null };
export function riverFor(s: PubState) {
  const key = `${s.canoe?.seed}:${s.canoe?.len}`;
  if (riverCache.key !== key && s.canoe) {
    riverCache.key = key;
    riverCache.river = new River(s.canoe.seed, s.canoe.len);
  }
  return riverCache.river;
}

export interface Cam {
  /** The distance down the river shown at screen height `y`, and the across-position at the middle. */
  d: number;
  x: number;
  y: number;
  /** px per metre */
  scale: number;
}

/** The river, the bitcoins, the barges and the finish, seen from above. Downstream is up the screen. */
export function drawCourse(ctx: CanvasRenderingContext2D, w: number, h: number, river: River, cam: Cam, opts: { t: number; raceT: number; got?: Set<number> }) {
  const { scale } = cam;
  const sx = (x: number) => w / 2 + (x - cam.x) * scale;
  const sy = (d: number) => cam.y - (d - cam.d) * scale;
  const d0 = cam.d - (h - cam.y) / scale - 6;
  const d1 = cam.d + cam.y / scale + 6;
  // the banks: painted jungle, fixed to the ground so it slides past as the boat sails
  ctx.fillStyle = paintPattern(ctx, "/art/jungle.webp", 34 * scale, sx(0), sy(0)) ?? "#3f7a2f";
  ctx.fillRect(0, 0, w, h);
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let d = d0; d <= d1; d += 1.5) {
    const c = river.center(d), hw = river.halfWidth(d);
    left.push([sx(c - hw), sy(d)]);
    right.push([sx(c + hw), sy(d)]);
  }
  const poly = (pad: number, fill: string | CanvasPattern) => {
    ctx.beginPath();
    left.forEach(([x, y], i) => (i ? ctx.lineTo(x - pad, y) : ctx.moveTo(x - pad, y)));
    for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0] + pad, right[i][1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  poly(scale * 1.3, "#d8c08a");
  poly(scale * 0.5, "rgba(120,96,50,.35)");
  poly(0, paintPattern(ctx, "/art/water.webp", 22 * scale, sx(0), sy(0) - (opts.t / 1000) * 1.5 * scale) ?? "#2f86b8");
  ctx.strokeStyle = "rgba(220,245,255,.22)";
  ctx.lineWidth = Math.max(1, scale * 0.12);
  for (let d = Math.floor(d0 / 5) * 5; d < d1; d += 5) {
    const c = river.center(d);
    for (const off of [-0.5, 0.15, 0.6]) {
      const x = sx(c + off * river.halfWidth(d) + Math.sin(d) * 2);
      const y = sy(d) + ((opts.t / 40) % (5 * scale));
      ctx.beginPath();
      ctx.moveTo(x - scale * 1.2, y);
      ctx.quadraticCurveTo(x, y - scale * 0.5, x + scale * 1.2, y);
      ctx.stroke();
    }
  }
  // the finish line, and the beach just past it
  const fin = river.length;
  if (d1 > fin - 2 && d0 < fin + 40) {
    const yEdge = sy(fin + 14);
    const sand = ctx.createLinearGradient(0, yEdge - scale * 12, 0, yEdge);
    sand.addColorStop(0, "#e2c27e");
    sand.addColorStop(1, "#f1dca4");
    ctx.fillStyle = sand;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(w, -10);
    for (let x = w; x >= 0; x -= scale) ctx.lineTo(x, yEdge + Math.sin(x / (scale * 2.2) + opts.t / 500) * scale * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.font = `${scale * 4}px serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    for (const fx of [0.12, 0.3, 0.74, 0.9]) ctx.fillText("🌴", w * fx, yEdge - scale * (2 + 3 * ((fx * 7) % 1)));
    // chequered line across the river
    const y = sy(fin), c = river.center(fin), hw = river.halfWidth(fin) + 1.3;
    const sq = scale * 1.1;
    for (let x = sx(c - hw), k = 0; x < sx(c + hw); x += sq, k++) {
      for (let r = 0; r < 2; r++) {
        ctx.fillStyle = (k + r) % 2 ? "#111" : "#fff";
        ctx.fillRect(x, y - sq + r * sq, sq, sq);
      }
    }
    ctx.font = `900 ${scale * 2.4}px Arial Black, Arial, sans-serif`;
    ctx.textBaseline = "bottom";
    ctx.lineWidth = scale * 0.4;
    ctx.strokeStyle = "#000";
    ctx.fillStyle = "#ffd23f";
    ctx.strokeText("FINISH", sx(c), y - sq * 1.4);
    ctx.fillText("FINISH", sx(c), y - sq * 1.4);
  }
  // bitcoins
  for (const k of river.coins) {
    if (k.d < d0 || k.d > d1 || opts.got?.has(k.id)) continue;
    drawCoin(ctx, k, sx(k.x), sy(k.d), scale, opts.t);
  }
  // central bank barges, drifting across
  for (const g of river.barges) {
    if (g.d < d0 - BARGE_HALF_LENGTH || g.d > d1 + BARGE_HALF_LENGTH) continue;
    drawBarge(ctx, g.bank, sx(river.bargeX(g, opts.raceT)), sy(g.d), scale, opts.t);
  }
}

/** A toenail canoe from above with its crew's heads, a halo in the boat's colour, and (optionally) its name. */
export function drawBoat(ctx: CanvasRenderingContext2D, x: number, y: number, boat: Boat, scale: number, opts: { color: string; faces: string[]; label?: string; alpha?: number; raceT: number; me?: boolean; tag?: boolean }) {
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  ctx.translate(x, y);
  ctx.save();
  ctx.rotate(boat.h);
  const L = BOAT_HALF_LENGTH * scale * 1.25, Wd = L * 0.36;
  // speed lines after a bitcoin
  if (boat.boost !== undefined && opts.raceT - boat.boost < 1.4 && boat.fin === undefined) {
    const k = 1 - (opts.raceT - boat.boost) / 1.4;
    ctx.strokeStyle = `rgba(255, 200, 60, ${0.8 * k})`;
    ctx.lineWidth = scale * 0.35;
    for (const off of [-0.6, 0, 0.6]) {
      ctx.beginPath();
      ctx.moveTo(off * Wd, L * 1.05);
      ctx.lineTo(off * Wd * 1.3, L * (1.6 + k));
      ctx.stroke();
    }
  }
  ctx.beginPath();
  ctx.ellipse(0, 0, Wd * 0.8, L * 1.05, 0, 0, Math.PI * 2);
  const bumped = boat.bump !== undefined && opts.raceT - boat.bump < 0.6;
  ctx.fillStyle = bumped ? "rgba(255,60,40,.7)" : opts.color + (opts.me ? "aa" : "66");
  ctx.fill();
  if (opts.me) {
    ctx.lineWidth = scale * 0.3;
    ctx.strokeStyle = "#ffd23f";
    ctx.stroke();
  }
  const hull = img("/art/canoe-top.webp");
  if (ready(hull)) ctx.drawImage(hull, -Wd, -L, Wd * 2, L * 2);
  const n = Math.min(opts.faces.length, 4);
  const fr = Math.min(Wd * 0.48, (L * 1.25) / Math.max(1, n));
  for (let i = 0; i < n; i++) {
    const fy = -L * 0.62 + ((i + 0.5) * (L * 1.24)) / n;
    const im = img(opts.faces[i]);
    if (ready(im)) ctx.drawImage(im, -fr, fy - fr, fr * 2, fr * 2);
  }
  ctx.restore();
  if (opts.label) {
    // a small name tag just behind the boat, so tags of boats side by side don't cover each other
    ctx.font = `900 ${Math.max(11, scale * 0.72)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    const ty = L * 1.25 + scale * 1.1;
    const tw = ctx.measureText(opts.label).width + scale * 0.6;
    ctx.fillStyle = "rgba(6,23,38,.8)";
    ctx.fillRect(-tw / 2, ty - scale * 1.0, tw, scale * 1.05);
    ctx.fillStyle = opts.color;
    ctx.fillText(opts.label, 0, ty);
  }
  ctx.restore();
}

/** A painted picture as a repeating pattern, `size` px per tile, its corner at (ox, oy) on screen. */
const patterns = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();
function paintPattern(ctx: CanvasRenderingContext2D, src: string, size: number, ox: number, oy: number) {
  const im = img(src);
  if (!ready(im)) return null;
  let m = patterns.get(ctx);
  if (!m) patterns.set(ctx, (m = new Map()));
  let p = m.get(src);
  if (!p) m.set(src, (p = ctx.createPattern(im, "repeat")!));
  const k = size / im.naturalWidth;
  p.setTransform(new DOMMatrix().translate(ox % size, oy % size).scale(k));
  return p;
}

function drawCoin(ctx: CanvasRenderingContext2D, k: Coin, x: number, y: number, scale: number, t: number) {
  const bob = Math.sin(t / 300 + k.id) * scale * 0.15;
  const r = scale * 1.35;
  ctx.save();
  ctx.translate(x, y + bob);
  const glow = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 2);
  glow.addColorStop(0, `rgba(255, 190, 40, ${0.55 + 0.25 * Math.sin(t / 200 + k.id)})`);
  glow.addColorStop(1, "rgba(255, 190, 40, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, r * 2, 0, Math.PI * 2);
  ctx.fill();
  const im = img("/art/coin.webp");
  if (ready(im)) ctx.drawImage(im, -r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
  else {
    ctx.fillStyle = "#f7931a";
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = `900 ${r * 1.4}px Arial`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("₿", 0, 0);
  }
  ctx.restore();
}

/** A central bank's barge from above: a steel hull with its flag and initials painted on the deck. */
export function drawBarge(ctx: CanvasRenderingContext2D, bank: number, x: number, y: number, scale: number, t: number) {
  const hw = BARGE_HALF_WIDTH * scale, hl = BARGE_HALF_LENGTH * scale;
  ctx.save();
  ctx.translate(x, y + Math.sin(t / 700 + bank) * scale * 0.1);
  // wake
  ctx.strokeStyle = "rgba(230,245,255,.45)";
  ctx.lineWidth = scale * 0.3;
  ctx.beginPath();
  ctx.moveTo(-hw * 0.9, hl * 0.95);
  ctx.lineTo(-hw * 1.4, hl * 1.4);
  ctx.moveTo(hw * 0.9, hl * 0.95);
  ctx.lineTo(hw * 1.4, hl * 1.4);
  ctx.stroke();
  // shadow, hull, rim
  ctx.fillStyle = "rgba(0,0,0,.35)";
  roundRect(ctx, -hw + scale * 0.4, -hl + scale * 0.5, hw * 2, hl * 2, scale * 1.2);
  ctx.fill();
  ctx.fillStyle = "#2c333b";
  roundRect(ctx, -hw, -hl, hw * 2, hl * 2, scale * 1.2);
  ctx.fill();
  ctx.lineWidth = scale * 0.35;
  ctx.strokeStyle = "#8d99a6";
  ctx.stroke();
  ctx.fillStyle = "#454f5a";
  roundRect(ctx, -hw * 0.8, -hl * 0.88, hw * 1.6, hl * 1.76, scale * 0.6);
  ctx.fill();
  // the flag, painted big on the deck
  const fw = hw * 1.45, fh = fw * 0.62;
  drawFlag(ctx, BANKS[bank].id, -fw / 2, -hl * 0.78, fw, fh);
  ctx.strokeStyle = "#111";
  ctx.lineWidth = scale * 0.15;
  ctx.strokeRect(-fw / 2, -hl * 0.78, fw, fh);
  // the initials
  ctx.font = `900 ${hw * 0.82}px "Arial Black", Arial, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = scale * 0.35;
  ctx.strokeStyle = "#000";
  ctx.fillStyle = "#fff";
  ctx.strokeText(BANKS[bank].id, 0, hl * 0.38);
  ctx.fillText(BANKS[bank].id, 0, hl * 0.38);
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Simple flags: the Fed (USA), the ECB (EU), the Bank of Japan, the Bank of England (UK), the BIS (Switzerland, where it sits). */
export function drawFlag(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (id === "FED") {
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = i % 2 ? "#fff" : "#b22234";
      ctx.fillRect(x, y + (i * h) / 7, w, h / 7 + 0.5);
    }
    ctx.fillStyle = "#3c3b6e";
    ctx.fillRect(x, y, w * 0.42, h * 0.57);
    ctx.fillStyle = "#fff";
    for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) {
      ctx.beginPath();
      ctx.arc(x + w * 0.42 * ((c + 0.5 + (r % 2) * 0.25) / 5.3), y + h * 0.57 * ((r + 0.5) / 4), h * 0.028, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (id === "ECB") {
    ctx.fillStyle = "#003399";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#ffcc00";
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      star(ctx, x + w / 2 + Math.cos(a) * h * 0.33, y + h / 2 + Math.sin(a) * h * 0.33, h * 0.06);
    }
  } else if (id === "BOJ") {
    ctx.fillStyle = "#fff";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#bc002d";
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, h * 0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (id === "BOE") {
    ctx.fillStyle = "#012169";
    ctx.fillRect(x, y, w, h);
    const line = (x1: number, y1: number, x2: number, y2: number, lw: number, c: string) => {
      ctx.strokeStyle = c;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };
    line(x, y, x + w, y + h, h * 0.2, "#fff");
    line(x + w, y, x, y + h, h * 0.2, "#fff");
    line(x, y, x + w, y + h, h * 0.07, "#c8102e");
    line(x + w, y, x, y + h, h * 0.07, "#c8102e");
    line(x + w / 2, y, x + w / 2, y + h, h * 0.33, "#fff");
    line(x, y + h / 2, x + w, y + h / 2, h * 0.33, "#fff");
    line(x + w / 2, y, x + w / 2, y + h, h * 0.2, "#c8102e");
    line(x, y + h / 2, x + w, y + h / 2, h * 0.2, "#c8102e");
  } else {
    ctx.fillStyle = "#da291c";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#fff";
    const s = h * 0.6;
    ctx.fillRect(x + w / 2 - s * 0.1, y + h / 2 - s / 2, s * 0.2, s);
    ctx.fillRect(x + w / 2 - s / 2, y + h / 2 - s * 0.1, s, s * 0.2);
  }
  ctx.restore();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}

/** A canvas that keeps itself sized to its box (sharp on phones). */
export function autoCanvas(box: HTMLElement) {
  const c = document.createElement("canvas");
  box.append(c);
  const ctx = c.getContext("2d")!;
  const size = { w: 0, h: 0 };
  const fit = () => {
    const r = box.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1);
    size.w = r.width;
    size.h = r.height;
    c.width = Math.round(r.width * dpr);
    c.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  new ResizeObserver(fit).observe(box);
  fit();
  return { canvas: c, ctx, size };
}

// ════════════════════ Game 3: the Drunk as Nails arena ════════════════════

/** How long a mouth stays open after a drink goes in (ms). */
const GULP_MS = 650;
/** The chin that drops (South Park style), as shares of each crew picture: half its width, and its top and bottom. */
const CHIN = { hw: 0.062, top: 0.0, bottom: 0.055 };

export function drunkLevel(total: number, limit: number) {
  return Math.max(0, Math.min(1, total / Math.max(1, limit)));
}

/**
 * Draw a painted crew pirate standing with feet at (x, y), `hgt` px tall. `open` (0..1) drops the
 * chin to open the mouth; `lvl` (0..1) turns them green and wobbly; `sick` shows them throwing up.
 */
export function drawPirate(ctx: CanvasRenderingContext2D, pk: string, x: number, y: number, hgt: number, opts: { open?: number; lvl?: number; sick?: boolean; t: number; glow?: string }) {
  const crew = crewOf(pk);
  const im = img(crewImg(pk));
  const wd = hgt * CREW_ASPECT[crew - 1];
  const lvl = opts.lvl ?? 0;
  ctx.save();
  ctx.translate(x, y);
  // the more they drink, the more they sway
  ctx.rotate(Math.sin(opts.t / (700 - lvl * 350) + crew) * (0.02 + lvl * 0.16) + (opts.sick ? Math.sin(opts.t / 90) * 0.08 : 0));
  if (opts.glow) {
    ctx.fillStyle = opts.glow;
    ctx.beginPath();
    ctx.ellipse(0, 0, wd * 0.6, hgt * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (ready(im)) {
    const left = -wd / 2, top = -hgt;
    ctx.filter = lvl > 0.02 ? `sepia(${(lvl * 0.55).toFixed(2)}) hue-rotate(${(lvl * 55).toFixed(0)}deg) saturate(${(1 + lvl * 0.8).toFixed(2)})` : "none";
    ctx.drawImage(im, left, top, wd, hgt);
    const [mx, my] = CREW_MOUTH[crew - 1];
    const open = Math.max(0, Math.min(1, opts.open ?? 0));
    if (open > 0.01) {
      // the mouth: a dark hole where the chin was, and the chin itself dropped below it
      const cx0 = (mx - CHIN.hw) * im.naturalWidth, cw = 2 * CHIN.hw * im.naturalWidth;
      const cy0 = (my + CHIN.top) * im.naturalHeight, ch = (CHIN.bottom - CHIN.top) * im.naturalHeight;
      const k = hgt / im.naturalHeight;
      const drop = open * hgt * 0.024;
      const x0 = left + cx0 * k, y0 = top + cy0 * k, W0 = cw * k, H0 = ch * k;
      // the open mouth: a dark rounded gap under the top lip, a row of teeth, a tongue at the bottom
      ctx.fillStyle = "#2a0508";
      ctx.beginPath();
      ctx.roundRect(x0 + W0 * 0.06, y0 - drop * 0.1, W0 * 0.88, drop * 1.35 + 1, Math.min(W0 * 0.3, drop * 0.7));
      ctx.fill();
      ctx.fillStyle = "#c2453f";
      ctx.beginPath();
      ctx.ellipse(x0 + W0 / 2, y0 + drop * 1.05, W0 * 0.24, Math.max(0.5, drop * 0.35), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f4ecd6";
      ctx.fillRect(x0 + W0 * 0.22, y0, W0 * 0.56, Math.max(0.5, drop * 0.28));
      // the chin drops (South Park style)
      ctx.save();
      ctx.drawImage(im, cx0, cy0, cw, ch, x0, y0 + drop, W0, H0);
      ctx.restore();
    }
    ctx.filter = "none";
    if (opts.sick) {
      const v = img("/art/vomit.webp");
      if (ready(v)) {
        const s = hgt * 0.75 * (0.8 + 0.2 * Math.sin(opts.t / 80));
        // the splash's narrow tip (3.3% across, 63.7% down the picture) on the mouth
        ctx.drawImage(v, left + mx * wd - s * 0.033, top + my * hgt - s * 0.637, s, s);
      }
    }
  }
  ctx.restore();
}

/** The painted glove-and-toenail (public/art/glove-nail.webp, painted in Sume): its size and where its nail starts and ends. */
const GN = { w: 737, h: 733, x0: 257, y0: 318, x1: 629.7, y1: 690.7 };

/** The glove holding the toenail, its middle at (x, y) (px), sloping down to the right (dir 1) or left (-1). */
export function drawGloveNail(ctx: CanvasRenderingContext2D, x: number, y: number, dir: number, unit: number, opts: { me?: boolean; label?: string; color?: string } = {}) {
  const im = img("/art/glove-nail.webp");
  const h = (NAIL_LEN / 2) * Math.SQRT1_2 * unit;
  // the painting's nail runs from GN.x0,y0 (at the glove) to GN.x1,y1, sloping down to the right; that's NAIL_LEN long
  const k = (NAIL_LEN * unit) / Math.hypot(GN.x1 - GN.x0, GN.y1 - GN.y0);
  ctx.save();
  ctx.translate(x - dir * h, y - h);
  ctx.scale(dir, 1);
  if (opts.me) {
    ctx.shadowColor = "#ffd23f";
    ctx.shadowBlur = unit * 3;
  }
  if (ready(im)) ctx.drawImage(im, -GN.x0 * k, -GN.y0 * k, GN.w * k, GN.h * k);
  ctx.restore();
  if (opts.label) {
    ctx.save();
    ctx.font = `900 ${Math.max(11, unit * 3)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    const tw = ctx.measureText(opts.label).width + unit * 2;
    const cw = ctx.canvas.width / Math.min(2, devicePixelRatio || 1);
    const lx = Math.max(tw / 2 + 4, Math.min(cw - tw / 2 - 4, x - dir * h * 1.3)), ly = y - h * 1.55;
    ctx.fillStyle = opts.me ? "#ffd23f" : "rgba(6,23,38,.85)";
    ctx.fillRect(lx - tw / 2, ly - unit * 3.6, tw, unit * 3.8);
    ctx.fillStyle = opts.me ? "#111" : (opts.color ?? "#fff");
    ctx.fillText(opts.label, lx, ly);
    ctx.restore();
  }
}

export interface ArenaDraw {
  arena: Arena;
  drinkers: Record<string, { total: number; last?: { at: number; k: number }; puked?: number }>;
  simAt: number;
  limit: number;
  practice: boolean;
  sick?: string;
  /** The player watching (their pirate and nail are marked). */
  me?: string;
  /** When the final started (server ms): a big red arrow points up at my pirate for the first few seconds. */
  goAt?: number;
  /** My own slider, so my nail moves the instant I move it. */
  myNail?: number;
  names?: (pk: string) => string;
  colors?: string[];
}

/** The whole arena, fitted into w×h: the tavern, the walls, the pirates, the nails, the drinks. */
export function drawArena(ctx: CanvasRenderingContext2D, w: number, h: number, o: ArenaDraw) {
  const now = serverNow();
  const t = performance.now();
  const band = 13; // room for names and meters under the floor
  const u = Math.min(w / (AW + 4), h / (AH + band + 2));
  // (spare height goes mostly underneath, where the "this is you" arrow points up from)
  const ox = (w - AW * u) / 2, oy = Math.max(u, (h - (AH + band) * u) * 0.2);
  const X = (x: number) => ox + x * u, Y = (y: number) => oy + y * u;
  const bg = img("/art/tavern.webp");
  ctx.fillStyle = "#1a0f08";
  ctx.fillRect(0, 0, w, h);
  if (ready(bg)) {
    const k = Math.max(w / bg.naturalWidth, h / bg.naturalHeight);
    ctx.globalAlpha = 0.55;
    ctx.drawImage(bg, (w - bg.naturalWidth * k) / 2, (h - bg.naturalHeight * k) / 2, bg.naturalWidth * k, bg.naturalHeight * k);
    ctx.globalAlpha = 1;
  }
  // the play area, a little darker, with wooden walls either side
  ctx.fillStyle = "rgba(10, 5, 2, .35)";
  ctx.fillRect(X(0), Y(0), AW * u, AH * u);
  for (const wx of [0, AW]) {
    const g = ctx.createLinearGradient(X(wx) - u * 2, 0, X(wx) + u * 2, 0);
    g.addColorStop(0, "#4a2c14");
    g.addColorStop(0.5, "#8a5a2e");
    g.addColorStop(1, "#4a2c14");
    ctx.fillStyle = g;
    ctx.fillRect(X(wx) - u * 2, Y(-2), u * 4, (AH + 2) * u);
  }
  // the rail the nails ride along
  ctx.strokeStyle = "rgba(255, 220, 150, .25)";
  ctx.setLineDash([u * 2, u * 2]);
  ctx.lineWidth = u * 0.4;
  ctx.beginPath();
  ctx.moveTo(X(0), Y(NAIL_Y));
  ctx.lineTo(X(AW), Y(NAIL_Y));
  ctx.stroke();
  ctx.setLineDash([]);
  const a = o.arena;
  const n = a.pirates.length;
  const mouths = a.pirates.map((pk, i) => mouthOf(pk, i, n));
  const nailXs = a.nails.map((x, i) => (o.myNail !== undefined && a.pirates[i] === o.me ? o.myNail : x));
  const segs = nailXs.map((x, i) => nailEnds(x, mouths[i].x, mouths[i].y));
  // the pirates (yours last, so it's on top of its neighbours)
  const pOrder = a.pirates.map((_, i) => i).sort((i, j) => (a.pirates[i] === o.me ? 1 : 0) - (a.pirates[j] === o.me ? 1 : 0));
  pOrder.forEach((i) => {
    const pk = a.pirates[i];
    const dr = o.drinkers[pk];
    const gulp = dr?.last ? (now - dr.last.at) / GULP_MS : 9;
    const open = gulp >= 0 && gulp < 1 ? Math.sin(Math.min(1, gulp * 1.6) * Math.PI * 0.5) * (gulp < 0.7 ? 1 : (1 - gulp) / 0.3) : 0;
    const sick = o.sick === pk || (!!dr?.puked && now - dr.puked < 2500);
    const mine = pk === o.me && n > 1;
    // (on a small screen everything is tiny, so your pirate grows more and the arrow has a minimum size)
    const big = u < 4 ? 1.55 : 1.3;
    const A = Math.max(u, 5);
    if (mine) {
      // your own pirate: drawn bigger (grown about the mouth, so drinks still go in the same place), lit up, with an arrow
      const m = mouths[i];
      ctx.save();
      ctx.translate(X(m.x), Y(m.y));
      ctx.scale(big, big);
      ctx.translate(-X(m.x), -Y(m.y));
      const spot = ctx.createRadialGradient(X(m.x), Y(m.y), 0, X(m.x), Y(m.y), PIRATE_H * u * 0.7);
      spot.addColorStop(0, "rgba(255,220,100,.45)");
      spot.addColorStop(1, "rgba(255,220,100,0)");
      ctx.fillStyle = spot;
      ctx.fillRect(X(m.x) - PIRATE_H * u, Y(m.y) - PIRATE_H * u, PIRATE_H * u * 2, PIRATE_H * u * 2);
      drawPirate(ctx, pk, X(pirateX(i, n)), Y(AH), PIRATE_H * u, { open, lvl: drunkLevel(dr?.total ?? 0, o.limit), sick, t, glow: "rgba(255,210,63,.7)" });
      ctx.restore();
      const top = Y(m.y - (m.y - (AH - PIRATE_H)) * big) - A * 1.5 - Math.abs(Math.sin(t / 250)) * A * 2.5;
      const ax = X(m.x);
      ctx.save();
      ctx.fillStyle = "#ffd23f";
      ctx.strokeStyle = "#000";
      ctx.lineWidth = Math.max(2, A * 0.5);
      ctx.beginPath();
      ctx.moveTo(ax, top);
      ctx.lineTo(ax - A * 4, top - A * 4.5);
      ctx.lineTo(ax - A * 1.6, top - A * 4.5);
      ctx.lineTo(ax - A * 1.6, top - A * 9);
      ctx.lineTo(ax + A * 1.6, top - A * 9);
      ctx.lineTo(ax + A * 1.6, top - A * 4.5);
      ctx.lineTo(ax + A * 4, top - A * 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.font = `900 ${A * 4}px "Arial Black", Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.lineWidth = Math.max(3, A * 0.8);
      ctx.strokeText("YOU", ax, top - A * 9.5);
      ctx.fillText("YOU", ax, top - A * 9.5);
      ctx.restore();
    } else drawPirate(ctx, pk, X(pirateX(i, n)), Y(AH), PIRATE_H * u, { open, lvl: drunkLevel(dr?.total ?? 0, o.limit), sick, t, glow: pk === o.me ? "rgba(255,210,63,.55)" : undefined });
    // name and drinks under the floor
    const cx = X(pirateX(i, n));
    const bw = Math.min((AW / n) * u * 0.9, u * 30);
    ctx.font = `900 ${Math.max(11, u * 3.4)}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = pk === o.me ? "#ffd23f" : (o.colors?.[i] ?? "#fff");
    const name = pk === o.me ? "YOU" : (o.names?.(pk) ?? "");
    ctx.fillText(fitText(ctx, name, bw), cx, Y(AH) + u * 1.2);
    const my = Y(AH) + u * 5.6, mh = u * 4.2;
    ctx.fillStyle = "#0b1f33";
    ctx.fillRect(cx - bw / 2, my, bw, mh);
    const lvl = drunkLevel(dr?.total ?? 0, o.limit);
    const grad = ctx.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
    grad.addColorStop(0, "#d9a43c");
    grad.addColorStop(0.6, "#8bc34a");
    grad.addColorStop(1, "#3fae3f");
    ctx.fillStyle = grad;
    ctx.fillRect(cx - bw / 2, my, bw * lvl, mh);
    ctx.strokeStyle = "#d9ae3c";
    ctx.lineWidth = Math.max(1, u * 0.4);
    ctx.strokeRect(cx - bw / 2, my, bw, mh);
    ctx.fillStyle = "#fff";
    ctx.font = `900 ${Math.max(10, u * 3)}px Arial, sans-serif`;
    ctx.textBaseline = "middle";
    ctx.fillText(`${dr?.total ?? 0} / ${o.limit}`, cx, my + mh / 2);
  });
  // the first seconds of the final: a big red arrow under your own pirate, pointing up at them
  const meI = o.me ? a.pirates.indexOf(o.me) : -1;
  if (meI >= 0 && n > 1 && o.goAt && now >= o.goAt - 3500 && now < o.goAt + 5000) {
    const A = Math.max(u, 5);
    const ax = X(pirateX(meI, n));
    const tip = Y(AH) + A * 1.2 + Math.abs(Math.sin(t / 180)) * A * 1.5;
    ctx.save();
    ctx.fillStyle = "#ff2a2a";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = Math.max(3, A * 0.7);
    ctx.beginPath();
    ctx.moveTo(ax, tip);
    ctx.lineTo(ax + A * 6, tip + A * 6);
    ctx.lineTo(ax + A * 2.4, tip + A * 6);
    ctx.lineTo(ax + A * 2.4, tip + A * 12);
    ctx.lineTo(ax - A * 2.4, tip + A * 12);
    ctx.lineTo(ax - A * 2.4, tip + A * 6);
    ctx.lineTo(ax - A * 6, tip + A * 6);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.font = `900 ${A * 3.6}px "Arial Black", Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineWidth = Math.max(3, A * 0.8);
    ctx.strokeStyle = "#000";
    ctx.strokeText("THIS IS YOU!", ax, tip + A * 12.5);
    ctx.fillStyle = "#fff";
    ctx.fillText("THIS IS YOU!", ax, tip + A * 12.5);
    ctx.restore();
  }
  // the drinks (moved on a little from the last update, so they fall smoothly)
  const ahead = Math.min(0.15, Math.max(0, (now - o.simAt) / 1000));
  const g = feel(o.practice, n).g;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${DRINK_R * 2.3 * u}px serif`;
  for (const d0 of a.drinks) {
    const d = { ...d0 };
    if (ahead > 0) moveDrink(d, ahead, g, segs);
    ctx.save();
    ctx.translate(X(d.x), Y(d.y));
    ctx.rotate(d.vx * 0.03 + Math.sin(t / 300 + d.id) * 0.2);
    ctx.fillText(DRINKS[d.k].emoji, 0, 0);
    ctx.restore();
  }
  // the toenails in their gloves (mine last, on top)
  const order = a.pirates.map((_, i) => i).sort((i, j) => (a.pirates[i] === o.me ? 1 : 0) - (a.pirates[j] === o.me ? 1 : 0));
  for (const i of order) {
    const pk = a.pirates[i];
    const me = pk === o.me;
    drawGloveNail(ctx, X(nailXs[i]), Y(NAIL_Y), segs[i].dir, u, { me, label: n > 1 ? (me ? "YOU" : (o.names?.(pk) ?? "")) : undefined, color: o.colors?.[i] });
  }
  return { u, ox, oy };
}

function fitText(ctx: CanvasRenderingContext2D, s: string, w: number) {
  if (ctx.measureText(s).width <= w) return s;
  while (s.length > 1 && ctx.measureText(s + "…").width > w) s = s.slice(0, -1);
  return s + "…";
}

export { nailPath, nailLength, ToeScene, BeachScene, drinkerSvg, crewImg, crewHead } from "./scenes.ts";
import { drinkerSvg, crewImg } from "./scenes.ts";

/** The champion's screen: their own pirate, green and throwing up, with the toenail pirate behind. */
export function championScene(pk: string, inner: string) {
  return `<div class="champ-scene"><img class="champ-toe" src="/art/pirate-4.webp" alt=""><div class="drinker sick champ-drinker" style="--lvl:1">${drinkerSvg(pk)}</div><div class="champ-words">${inner}</div></div>`;
}
