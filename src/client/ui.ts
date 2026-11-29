// Pieces the board and the player pages share: small helpers, and the three game scenes
// (the pirate and his toenails, the river, the drinking table).

import type { Boat, PubState } from "../shared/types.ts";
import { River, BOAT_HALF_LENGTH, type Coin } from "../shared/river.ts";
import { SLICES, wheelAngle } from "../shared/wheel.ts";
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

export function secondsLeft(s: PubState) {
  if (s.phase !== "play") return 0;
  return Math.max(0, Math.ceil((s.deadline - Math.max(serverNow(), s.goAt)) / 1000));
}
export function clockText(sec: number) {
  return sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : `${sec}`;
}
/** 3, 2, 1 before the start (0 once it's on). */
export function countdownLeft(s: PubState) {
  return s.phase === "play" ? Math.max(0, Math.ceil((s.goAt - serverNow()) / 1000)) : 0;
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

/** Where a boat is right now: the last update, moved on by the time since (smooth between updates). */
export function boatNow(river: River, b: Boat, simAt: number, running: boolean): Boat {
  const c = { ...b };
  if (!running) return c;
  const ahead = Math.min(0.3, Math.max(0, (serverNow() - simAt) / 1000));
  if (ahead > 0) river.step(c, b.steer, ahead, new Set(river.coins.map((k) => k.id)));
  return c;
}

export function drawRiver(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  river: River,
  boat: Boat,
  got: Set<number>,
  opts: { color: string; faces: string[]; label?: string; sinking?: number; ashore?: boolean; t: number },
) {
  const scale = w / 42; // px per metre: a little wider than the river
  const camD = boat.d;
  const camX = river.center(boat.d + 12) * 0.6 + boat.x * 0.4;
  const boatY = h * 0.72;
  const sx = (x: number) => w / 2 + (x - camX) * scale;
  const sy = (d: number) => boatY - (d - camD) * scale;
  const d0 = camD - (h - boatY) / scale - 4;
  const d1 = camD + boatY / scale + 4;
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
  // sand edge, then water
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
  // painted water, drifting gently downstream
  poly(0, paintPattern(ctx, "/art/water.webp", 22 * scale, sx(0), sy(0) - (opts.t / 1000) * 1.5 * scale) ?? "#2f86b8");
  // ripples drifting downstream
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
  // the beach at the end of the race
  const run = river.length - 60; // where the clock runs out
  if (d1 > run) {
    // a sandy beach across the river's end, with a frothy waterline and a few palms
    const yEdge = sy(run + 6);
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
    ctx.strokeStyle = "rgba(255,255,255,.85)";
    ctx.lineWidth = scale * 0.45;
    ctx.beginPath();
    for (let x = 0; x <= w; x += scale) ctx.lineTo(x, yEdge + Math.sin(x / (scale * 2.2) + opts.t / 500) * scale * 0.35);
    ctx.stroke();
    ctx.font = `${scale * 4}px serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    for (const fx of [0.12, 0.3, 0.74, 0.9]) ctx.fillText("🌴", w * fx, yEdge - scale * (2 + 3 * ((fx * 7) % 1)));
  }
  // coins
  for (const k of river.coins) {
    if (k.d < d0 || k.d > d1 || got.has(k.id)) continue;
    drawCoin(ctx, k, sx(k.x), sy(k.d), scale, opts.t);
  }
  // the boat: a toenail canoe with the crew aboard
  ctx.save();
  ctx.translate(sx(boat.x), sy(boat.d));
  ctx.rotate(boat.h);
  if (opts.sinking) {
    ctx.globalAlpha = Math.max(0, 1 - opts.sinking);
    ctx.rotate(opts.sinking * 0.8);
    ctx.scale(1 - opts.sinking * 0.4, 1 - opts.sinking * 0.4);
  }
  const L = BOAT_HALF_LENGTH * scale * 1.25, W = L * 0.36;
  const hull = img("/art/canoe-top.webp");
  // a halo in the team's colour, so each team can find its boat at a glance
  ctx.beginPath();
  ctx.ellipse(0, 0, W * 0.75, L * 1.02, 0, 0, Math.PI * 2);
  ctx.fillStyle = opts.color + "55";
  ctx.fill();
  if (hull.complete && hull.naturalWidth) ctx.drawImage(hull, -W, -L, W * 2, L * 2);
  const n = Math.min(opts.faces.length, 8);
  const fr = Math.min(W * 0.42, (L * 1.25) / Math.max(1, n));
  for (let i = 0; i < n; i++) {
    const y = -L * 0.62 + ((i + 0.5) * (L * 1.24)) / n;
    const im = img(opts.faces[i]);
    if (im.complete && im.naturalWidth) ctx.drawImage(im, -fr, y - fr, fr * 2, fr * 2);
  }
  ctx.restore();
  if (opts.sinking) {
    ctx.fillStyle = "rgba(220,240,255,.7)";
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.arc(sx(boat.x) + Math.sin(opts.t / 200 + i) * scale * 2, sy(boat.d) - ((opts.t / 8 + i * 30) % (scale * 6)), scale * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** A painted picture as a repeating pattern, `size` px per tile, its corner at (ox, oy) on screen. */
const patterns = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();
function paintPattern(ctx: CanvasRenderingContext2D, src: string, size: number, ox: number, oy: number) {
  const im = img(src);
  if (!im.complete || !im.naturalWidth) return null;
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
  const r = scale * (k.kind === "bitcoin" ? 1.25 : 1.1);
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.fillStyle = "rgba(255,255,255,.25)";
  ctx.beginPath();
  ctx.ellipse(0, r * 0.5, r * 1.2, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  {
    const im = img(k.kind === "bitcoin" ? "/art/coin.webp" : k.kind === "chest" ? "/art/chest.webp" : "/art/rum.webp");
    if (im.complete && im.naturalWidth) ctx.drawImage(im, -r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
    else {
      ctx.font = `${r * 1.8}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(k.kind === "bitcoin" ? "₿" : k.kind === "chest" ? "💰" : "🍾", 0, 0);
    }
  }
  ctx.restore();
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

const riverCache = { key: "", river: null as River | null };
export function riverFor(s: PubState) {
  const key = `${s.canoe?.seed}:${s.settings.canoeSeconds}`;
  if (riverCache.key !== key && s.canoe) {
    riverCache.key = key;
    riverCache.river = new River(s.canoe.seed, s.settings.canoeSeconds);
  }
  return riverCache.river;
}

// ════════════════════ Game 3: the drinking table ════════════════════

/** The drinks wheel as an SVG (spin it by rotating .wheel-disc). */
export function wheelSvg() {
  let a = 0;
  const R = 100;
  const parts = SLICES.map((sl) => {
    const a0 = a * 2 * Math.PI, a1 = (a + sl.size) * 2 * Math.PI;
    a += sl.size;
    const p = (t: number) => `${(Math.sin(t) * R).toFixed(2)},${(-Math.cos(t) * R).toFixed(2)}`;
    const mid = ((a - sl.size / 2) * 360).toFixed(1);
    const fs = sl.size < 0.06 ? 13 : sl.size < 0.1 ? 17 : 22;
    return `<path d="M0,0 L${p(a0)} A${R},${R} 0 ${sl.size > 0.5 ? 1 : 0} 1 ${p(a1)} Z" fill="${sl.color}" stroke="#2b1a10" stroke-width="1.5"/>
      <g transform="rotate(${mid})"><text y="-${R * 0.72}" font-size="${fs}" text-anchor="middle" dominant-baseline="middle">${sl.emoji}</text>
      <text y="-${R * 0.47}" font-size="${sl.size < 0.06 ? 9 : 11}" text-anchor="middle" fill="#fff" font-weight="700" font-family="Arial">+${sl.drinks}</text></g>`;
  }).join("");
  return `<svg class="wheel" viewBox="-112 -118 224 230">
    <g class="wheel-disc">${parts}<circle r="${R}" fill="none" stroke="#d9ae3c" stroke-width="6"/><circle r="14" fill="#d9ae3c" stroke="#2b1a10" stroke-width="2"/></g>
    <path d="M-11 -116 L11 -116 L0 -94 Z" fill="#fff" stroke="#2b1a10" stroke-width="2"/></svg>`;
}

/** The wheel's turn right now, for drawing. */
export function wheelNow(d: { spin: { startAt: number; w0: number; a0: number; ph: number }; last?: { angle: number } }) {
  const now = serverNow();
  if (now < d.spin.startAt) return d.last?.angle ?? wheelAngle(d.spin, 0);
  return wheelAngle(d.spin, now - d.spin.startAt);
}

export function drunkLevel(total: number, limit: number) {
  return Math.max(0, Math.min(1, total / Math.max(1, limit)));
}

export { nailPath, nailLength, ToeScene, BeachScene, drinkerSvg, crewOf, crewImg, crewHead } from "./scenes.ts";
import { drinkerSvg } from "./scenes.ts";

/** The champion's screen: their own pirate, green and throwing up, with the toenail pirate behind. */
export function championScene(pk: string, inner: string) {
  return `<div class="champ-scene"><img class="champ-toe" src="/art/pirate-4.webp" alt=""><div class="drinker sick champ-drinker" style="--lvl:1">${drinkerSvg(pk)}</div><div class="champ-words">${inner}</div></div>`;
}
