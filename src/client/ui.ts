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

// ════════════════════ Game 1: the pirate and his toenails ════════════════════

const SVGNS = "http://www.w3.org/2000/svg";
/** Where each big toe's nail starts in the scene (viewBox 1600×900), and which way it grows. */
const TOES = [
  { x: 560, y: 610, dir: -1 },
  { x: 1040, y: 610, dir: 1 },
];
const NAIL_W = 46;
/** Longest a nail is drawn (px along its curl). */
const NAIL_MAX = 1500;

/** The pirate's face: 0 calm … 4 screaming. */
const FACES = [
  { brow: "M-58 -52 Q-36 -62 -14 -54 M14 -54 Q36 -62 58 -52", mouth: "M-34 30 Q0 52 34 30", eyes: 9, tear: false, say: "" },
  { brow: "M-58 -60 Q-36 -74 -14 -62 M14 -62 Q36 -74 58 -60", mouth: "M-16 30 Q0 50 16 30 Q0 20 -16 30", eyes: 12, tear: false, say: "Huh?" },
  { brow: "M-58 -50 L-14 -60 M14 -60 L58 -50", mouth: "M-34 36 L-20 28 L-6 38 L8 28 L22 38 L34 30", eyes: 10, tear: false, say: "Arrr…" },
  { brow: "M-58 -64 L-14 -52 M14 -52 L58 -64", mouth: "M-28 26 Q0 74 28 26 Z", eyes: 14, tear: true, say: "ME TOES!" },
  { brow: "M-58 -70 L-14 -50 M14 -50 L58 -70", mouth: "M-36 22 Q0 96 36 22 Z", eyes: 16, tear: true, say: "AAARRRGH!" },
];

/** A nail as a curling strip: the longer it gets, the tighter it curls. Returns an SVG path. */
export function nailPath(len: number, dir: number) {
  const L = Math.max(14, len);
  const step = 6;
  const pts: [number, number, number][] = [];
  let x = 0, y = 0, a = -Math.PI / 2 + dir * 0.35; // up and a little outward
  for (let s = 0; s <= L; s += step) {
    pts.push([x, y, a]);
    const curl = 0.0018 + (s / NAIL_MAX) * 0.009;
    a += dir * curl * step * (1 + s / 500); // curling over, away from the pirate
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
  }
  const half = (s: number) => (NAIL_W / 2) * (1 - 0.35 * (s / L));
  const left = pts.map(([px, py, pa], i) => [px + Math.cos(pa - Math.PI / 2) * half(i * step), py + Math.sin(pa - Math.PI / 2) * half(i * step)]);
  const right = pts.map(([px, py, pa], i) => [px + Math.cos(pa + Math.PI / 2) * half(i * step), py + Math.sin(pa + Math.PI / 2) * half(i * step)]);
  const [tx, ty, ta] = pts[pts.length - 1];
  const tip = [tx + Math.cos(ta) * 14, ty + Math.sin(ta) * 14];
  const f = (p: number[]) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  return `M${left.map(f).join(" L")} Q${f(tip)} ${f(right[right.length - 1])} L${right.reverse().map(f).join(" L")} Z`;
}

/** Points → drawn length: grows fast at first, then slows, never past NAIL_MAX. */
export function nailLength(score: number, scale: number) {
  return 30 + (NAIL_MAX - 30) * (1 - Math.exp(-score / Math.max(1, scale)));
}

export class ToeScene {
  readonly el: HTMLElement;
  private svg: SVGSVGElement;
  private nails: SVGPathElement[] = [];
  private nailGroups: SVGGElement[] = [];
  private faceG: SVGGElement;
  private sayEl: HTMLElement;
  private floats: HTMLElement;
  private seen = 0;
  private lens = [30, 30];
  private target = [30, 30];
  private faceLevel = -1;
  private broke = false;

  constructor(box: HTMLElement, private opts: { words: boolean } = { words: true }) {
    this.el = document.createElement("div");
    this.el.className = "toe-scene";
    this.el.innerHTML = `
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="nailg" x1="0" x2="1"><stop offset="0" stop-color="#f3e7b0"/><stop offset=".55" stop-color="#e2cf86"/><stop offset="1" stop-color="#b89b4c"/></linearGradient>
          <linearGradient id="skyg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6c77a"/><stop offset=".6" stop-color="#f19a6b"/><stop offset="1" stop-color="#6e5b8f"/></linearGradient>
          <linearGradient id="seag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a6f98"/><stop offset="1" stop-color="#0b2c47"/></linearGradient>
          <radialGradient id="skin" cx=".4" cy=".35"><stop offset="0" stop-color="#f2c29a"/><stop offset="1" stop-color="#c98a62"/></radialGradient>
        </defs>
        <rect width="1600" height="900" fill="url(#skyg)"/>
        <circle cx="1320" cy="250" r="90" fill="#ffe5a8" opacity=".9"/>
        <rect y="700" width="1600" height="200" fill="url(#seag)"/>
        <path d="M0 712 Q100 700 200 712 T400 712 T600 712 T800 712 T1000 712 T1200 712 T1400 712 T1600 712" stroke="#9fd3ef" stroke-width="4" fill="none" opacity=".6"/>
        <!-- the dock -->
        <rect x="260" y="660" width="1080" height="56" fill="#7a4b2a"/><rect x="260" y="660" width="1080" height="10" fill="#9a6a3e"/>
        <rect x="300" y="716" width="26" height="160" fill="#5b361d"/><rect x="1274" y="716" width="26" height="160" fill="#5b361d"/>
        <!-- the pirate: barrel, body, legs out toward us -->
        <ellipse cx="800" cy="520" rx="150" ry="120" fill="#8b5a2b"/><rect x="650" y="430" width="300" height="12" fill="#5a3a1a"/><rect x="650" y="560" width="300" height="12" fill="#5a3a1a"/>
        <path d="M690 390 Q800 300 910 390 L930 520 L670 520 Z" fill="#2c3e66"/>
        <path d="M720 400 L880 400 L870 430 L730 430 Z" fill="#c0392b"/>
        <path d="M700 520 Q620 560 580 600 L620 630 Q690 590 760 560 Z" fill="#6b4a2f"/>
        <path d="M900 520 Q980 560 1020 600 L980 630 Q910 590 840 560 Z" fill="#6b4a2f"/>
        <g class="foot"><ellipse cx="575" cy="640" rx="70" ry="48" fill="url(#skin)"/><ellipse cx="560" cy="618" rx="24" ry="20" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/>
          <circle cx="610" cy="616" r="11" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/><circle cx="630" cy="626" r="10" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/></g>
        <g class="foot"><ellipse cx="1025" cy="640" rx="70" ry="48" fill="url(#skin)"/><ellipse cx="1040" cy="618" rx="24" ry="20" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/>
          <circle cx="990" cy="616" r="11" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/><circle cx="970" cy="626" r="10" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/></g>
        <!-- head -->
        <g transform="translate(800 280)">
          <ellipse cx="0" cy="0" rx="92" ry="100" fill="url(#skin)"/>
          <path d="M-90 20 Q-80 120 0 130 Q80 120 90 20 Q60 70 0 70 Q-60 70 -90 20 Z" fill="#3b2a1e"/>
          <path d="M-130 -60 Q0 -190 130 -60 Q60 -90 0 -86 Q-60 -90 -130 -60 Z" fill="#1d1d24"/><circle cx="0" cy="-110" r="14" fill="#f1e6c8"/>
          <path d="M-70 -30 L60 -64" stroke="#1d1d24" stroke-width="6"/><circle cx="36" cy="-20" r="22" fill="#1d1d24"/>
          <g class="face"></g>
        </g>
        <g class="nails"></g>
      </svg>
      <div class="toe-say"></div>
      <div class="toe-floats"></div>`;
    box.append(this.el);
    this.svg = this.el.querySelector("svg")!;
    this.faceG = this.svg.querySelector(".face")!;
    this.sayEl = this.el.querySelector(".toe-say")!;
    this.floats = this.el.querySelector(".toe-floats")!;
    const ng = this.svg.querySelector(".nails")!;
    for (const toe of TOES) {
      const g = document.createElementNS(SVGNS, "g");
      g.setAttribute("transform", `translate(${toe.x} ${toe.y})`);
      const inner = document.createElementNS(SVGNS, "g");
      const p = document.createElementNS(SVGNS, "path");
      p.setAttribute("fill", "url(#nailg)");
      p.setAttribute("stroke", "#7d6630");
      p.setAttribute("stroke-width", "3");
      p.setAttribute("stroke-linejoin", "round");
      inner.append(p);
      g.append(inner);
      ng.append(g);
      this.nails.push(p);
      this.nailGroups.push(inner);
    }
    this.setFace(0);
    const loop = () => {
      if (!this.el.isConnected) return;
      for (let i = 0; i < 2; i++) {
        this.lens[i] += (this.target[i] - this.lens[i]) * 0.12;
        this.nails[i].setAttribute("d", nailPath(this.lens[i], TOES[i].dir));
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private setFace(level: number) {
    if (level === this.faceLevel) return;
    this.faceLevel = level;
    const f = FACES[level];
    this.faceG.innerHTML = `
      <path d="${f.brow}" stroke="#2b1a10" stroke-width="9" stroke-linecap="round" fill="none"/>
      <circle cx="-36" cy="-20" r="${f.eyes}" fill="#fff" stroke="#2b1a10" stroke-width="3"/><circle cx="-36" cy="-18" r="${f.eyes * 0.45}" fill="#2b1a10"/>
      <path d="${f.mouth}" stroke="#2b1a10" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="${f.mouth.endsWith("Z") ? "#5a1414" : "none"}"/>
      <ellipse cx="0" cy="6" rx="16" ry="22" fill="#d99a72"/>
      ${f.tear ? `<path class="tear" d="M-44 2 q-6 16 0 22 q6 -6 0 -22" fill="#8fd3ff"/>` : ""}`;
    this.sayEl.textContent = f.say;
    this.sayEl.classList.toggle("on", !!f.say);
    this.el.classList.remove("wince");
    void this.el.offsetWidth;
    if (level > 0) this.el.classList.add("wince");
  }

  update(s: PubState) {
    const toe = s.toe;
    if (!toe) return;
    for (let i = 0; i < 2; i++) this.target[i] = nailLength(toe.teams[i].score, toe.scale);
    const grown = Math.max(...this.target) / NAIL_MAX;
    this.setFace(grown < 0.12 ? 0 : grown < 0.3 ? 1 : grown < 0.5 ? 2 : grown < 0.72 ? 3 : 4);
    if (this.opts.words) {
      const fresh = toe.feed.filter((w) => w.id > this.seen && serverNow() - w.at < 4000);
      if (!this.seen) this.seen = toe.feed.at(-1)?.id ?? 0; // first draw: don't replay old words
      else for (const w of fresh) this.floatWord(w.word, w.pts, w.team, toe.teams[w.team].color);
      this.seen = Math.max(this.seen, toe.feed.at(-1)?.id ?? 0);
    }
    if (s.phase === "over" && s.stage === "toenail" && !this.broke) this.breakOff(s.result?.winner ?? 0);
    if (s.phase !== "over") this.broke = false;
  }

  floatWord(word: string, pts: number, team: number, color: string) {
    const el = document.createElement("div");
    el.className = "float-word";
    el.style.color = color;
    el.style.left = `${team === 0 ? 4 + Math.random() * 34 : 58 + Math.random() * 34}%`;
    el.style.top = `${18 + Math.random() * 45}%`;
    el.innerHTML = `${esc(word)} <b>+${pts}</b>`;
    el.style.fontSize = `${Math.min(1 + pts / 40, 2.2)}em`;
    this.floats.append(el);
    setTimeout(() => el.remove(), 3200);
    while (this.floats.childElementCount > 24) this.floats.firstElementChild?.remove();
  }

  /** The nails snap off, flip through the air and splash into the sea: now they're canoes. */
  breakOff(_winner: number) {
    this.broke = true;
    this.setFace(4);
    this.sayEl.textContent = "SNAP!";
    this.nailGroups.forEach((g, i) => {
      const dir = TOES[i].dir;
      g.animate(
        [
          { transform: "translate(0,0) rotate(0deg)" },
          { transform: `translate(${dir * 120}px,-380px) rotate(${dir * 400}deg)`, offset: 0.45 },
          { transform: `translate(${dir * 260}px,180px) rotate(${dir * 900}deg)` },
        ],
        { duration: 2400, delay: 400 + i * 250, easing: "cubic-bezier(.3,.6,.5,1)", fill: "forwards" },
      );
      setTimeout(() => {
        const sp = document.createElement("div");
        sp.className = "splash";
        sp.style.left = `${(TOES[i].x + dir * 260) / 16}%`;
        this.el.append(sp);
        setTimeout(() => sp.remove(), 1600);
      }, 2700 + i * 250);
    });
  }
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
  // banks
  ctx.fillStyle = "#4e8a3a";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#3f7a2f";
  for (let d = Math.floor(d0 / 6) * 6; d < d1; d += 6) {
    const k = Math.sin(d * 12.9898) * 43758.5453;
    const r = k - Math.floor(k);
    ctx.beginPath();
    ctx.arc(sx(river.center(d) + (r < 0.5 ? -1 : 1) * (river.halfWidth(d) + 3 + r * 8)), sy(d), scale * (1 + r * 1.5), 0, Math.PI * 2);
    ctx.fill();
  }
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let d = d0; d <= d1; d += 1.5) {
    const c = river.center(d), hw = river.halfWidth(d);
    left.push([sx(c - hw), sy(d)]);
    right.push([sx(c + hw), sy(d)]);
  }
  // sand edge, then water
  const poly = (pad: number, fill: string) => {
    ctx.beginPath();
    left.forEach(([x, y], i) => (i ? ctx.lineTo(x - pad, y) : ctx.moveTo(x - pad, y)));
    for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0] + pad, right[i][1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  poly(scale * 1.2, "#d8c08a");
  poly(0, "#2f86b8");
  // ripples drifting downstream
  ctx.strokeStyle = "rgba(200,235,255,.35)";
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
    ctx.fillStyle = "#e9d49a";
    ctx.fillRect(0, 0, w, sy(run + 6));
    ctx.fillStyle = "#c9b070";
    ctx.fillRect(0, sy(run + 6), w, scale * 0.6);
    ctx.font = `${scale * 3}px "Pirata One", serif`;
    ctx.fillStyle = "#6b4a1a";
    ctx.textAlign = "center";
    ctx.fillText("🏝️ SHORE", w / 2, sy(run + 14));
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
  const L = BOAT_HALF_LENGTH * scale, W = 1.5 * scale;
  ctx.beginPath();
  ctx.moveTo(0, -L * 1.15);
  ctx.bezierCurveTo(W * 1.3, -L * 0.6, W * 1.2, L * 0.8, 0, L);
  ctx.bezierCurveTo(-W * 1.2, L * 0.8, -W * 1.3, -L * 0.6, 0, -L * 1.15);
  const g = ctx.createLinearGradient(-W, 0, W, 0);
  g.addColorStop(0, "#f3e7b0");
  g.addColorStop(0.6, "#e2cf86");
  g.addColorStop(1, "#a88b3e");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = Math.max(2, scale * 0.18);
  ctx.strokeStyle = opts.color;
  ctx.stroke();
  // nail ridges
  ctx.strokeStyle = "rgba(125,102,48,.45)";
  ctx.lineWidth = 1;
  for (const f of [-0.4, 0, 0.4]) {
    ctx.beginPath();
    ctx.moveTo(f * W, -L * 0.8);
    ctx.lineTo(f * W * 0.8, L * 0.7);
    ctx.stroke();
  }
  const n = Math.min(opts.faces.length, 8);
  const fr = Math.min(W * 0.55, (L * 1.6) / Math.max(1, n));
  for (let i = 0; i < n; i++) {
    const y = -L * 0.75 + ((i + 0.5) * (L * 1.55)) / n;
    const im = img(opts.faces[i]);
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, y, fr, 0, Math.PI * 2);
    ctx.fillStyle = "#123";
    ctx.fill();
    ctx.clip();
    if (im.complete && im.naturalWidth) ctx.drawImage(im, -fr, y - fr, fr * 2, fr * 2);
    ctx.restore();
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

function drawCoin(ctx: CanvasRenderingContext2D, k: Coin, x: number, y: number, scale: number, t: number) {
  const bob = Math.sin(t / 300 + k.id) * scale * 0.15;
  const r = scale * (k.kind === "bitcoin" ? 1.25 : 1.1);
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.fillStyle = "rgba(255,255,255,.25)";
  ctx.beginPath();
  ctx.ellipse(0, r * 0.5, r * 1.2, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  if (k.kind === "bitcoin") {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = "#f7931a";
    ctx.fill();
    ctx.lineWidth = r * 0.15;
    ctx.strokeStyle = "#ffd27a";
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.font = `bold ${r * 1.3}px Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("₿", 0, r * 0.06);
  } else {
    const im = img(k.kind === "chest" ? "/art/chest.webp" : "/art/rum.webp");
    if (im.complete && im.naturalWidth) ctx.drawImage(im, -r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
    else {
      ctx.font = `${r * 1.8}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(k.kind === "chest" ? "💰" : "🍾", 0, 0);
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

/** A pirate at the table: a drawn pirate (not the player's picture) that gets wobblier and greener.
 *  `seed` (the player's key) picks his skin, beard, hat and coat, so every pirate looks a bit different. */
export function drinkerSvg(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pick = <T,>(a: T[]) => a[(h = (h * 1103515245 + 12345) >>> 0) % a.length];
  const skin = pick(["#f2c29a", "#e0a878", "#c48552", "#8d5a34", "#6b4026"]);
  const beard = pick(["#3b2a1e", "#8a3b1a", "#cfc8b8", "#1a1a1a", "#b5651d", "#5a3a22"]);
  const coat = pick(["#2c3e66", "#6b1f1f", "#2f5a2f", "#4a2f66", "#7a5a1a"]);
  const hat = pick(["tricorn", "bandana", "tricorn", "bicorn"]);
  const hatColor = pick(["#1d1d24", "#6b1f1f", "#1f3b6b", "#2b2b2b"]);
  const patch = pick([-1, 1, 0]);
  const hatSvg =
    hat === "bandana"
      ? `<path d="M48 58 Q100 8 152 58 Q100 44 48 58 Z" fill="${hatColor === "#1d1d24" ? "#c0392b" : hatColor}"/><path d="M150 56 l22 10 l-18 8 Z" fill="${hatColor === "#1d1d24" ? "#c0392b" : hatColor}"/><circle cx="80" cy="40" r="4" fill="#fff"/><circle cx="112" cy="34" r="4" fill="#fff"/>`
      : hat === "bicorn"
        ? `<path d="M30 54 Q100 -10 170 54 Q100 34 30 54 Z" fill="${hatColor}"/><circle cx="100" cy="30" r="9" fill="#f1e6c8"/>`
        : `<path d="M34 56 Q100 -6 166 56 Q140 40 100 44 Q60 40 34 56 Z" fill="${hatColor}"/><path d="M44 54 Q100 34 156 54" stroke="#d9ae3c" stroke-width="4" fill="none"/><circle cx="100" cy="26" r="8" fill="#f1e6c8"/>`;
  const eye = (x: number) => (patch * 22 + 100 === x ? `<circle cx="${x}" cy="76" r="11" fill="#1d1d24"/>` : `<g class="eye"><circle cx="${x}" cy="76" r="9" fill="#fff" stroke="#2b1a10" stroke-width="2"/><circle class="pupil" cx="${x}" cy="77" r="4.5" fill="#2b1a10"/><path class="lid" d="M${x - 10} 70 Q${x} 64 ${x + 10} 70 L${x + 10} 76 L${x - 10} 76 Z" fill="${skin}"/><path class="x" d="M${x - 6} 70 l12 12 M${x + 6} 70 l-12 12" stroke="#2b1a10" stroke-width="3"/></g>`);
  return `<div class="drinker-fig">
    <svg viewBox="0 0 200 240" class="drinker-body">
      <path d="M40 240 L52 150 Q100 122 148 150 L160 240 Z" fill="${coat}"/>
      <path d="M72 150 L100 196 L128 150" fill="none" stroke="#f1e6c8" stroke-width="6"/>
      <g class="head">
        <ellipse cx="100" cy="84" rx="50" ry="54" fill="${skin}"/>
        <path d="M52 92 Q56 150 100 152 Q144 150 148 92 Q130 118 100 118 Q70 118 52 92 Z" fill="${beard}"/>
        <ellipse class="green" cx="100" cy="92" rx="50" ry="58" fill="#5fbf2a"/>
        <ellipse class="cheek" cx="72" cy="96" rx="11" ry="7" fill="#e0505a"/><ellipse class="cheek" cx="128" cy="96" rx="11" ry="7" fill="#e0505a"/>
        ${patch ? `<path d="M52 60 L148 ${patch < 0 ? 84 : 60}" stroke="#1d1d24" stroke-width="4"/>` : ""}
        ${eye(78)}${eye(122)}
        <ellipse cx="100" cy="94" rx="9" ry="12" fill="${skin}" stroke="#00000033" stroke-width="2"/>
        <path class="mouth" d="M84 116 Q100 126 116 116" stroke="#2b1a10" stroke-width="4" fill="none" stroke-linecap="round"/>
        ${hatSvg}
      </g>
      <g class="mug"><rect x="138" y="128" width="34" height="42" rx="4" fill="#c8892f" stroke="#5a3a1a" stroke-width="3"/><path d="M172 138 q14 4 0 22" fill="none" stroke="#5a3a1a" stroke-width="5"/><ellipse cx="155" cy="128" rx="18" ry="7" fill="#fff8e0"/></g>
    </svg>
  </div>`;
}

export function drunkLevel(total: number, limit: number) {
  return Math.max(0, Math.min(1, total / Math.max(1, limit)));
}
