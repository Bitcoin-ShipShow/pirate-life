// The drawn scenes and the little films between games. Every film runs off the server's clock
// (the time the game ended), so the board and every phone show the same moment, even after a reload.
//
//  ToeScene   game 1: the pirate on his dock, toenails growing; then the film where the nails snap off,
//             fly off the dock, splash down as canoes, and the crew hops in. Its last frame (boats
//             bobbing, crews aboard) is the background before game 2.
//  BeachScene after game 2: the canoe beaches, the pirates hop out onto the sand holding beer steins,
//             and the camera zooms in (on your own pirate, on your phone). Its last frame is the
//             background before game 3.

import { serverNow } from "./net.ts";

const SVGNS = "http://www.w3.org/2000/svg";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// ════════════════════ a pirate (drawn, varied by the player's key) ════════════════════

/** A drawn pirate for a viewBox of 0 0 200 240 (feet at the bottom middle). `seed` (the player's key)
 *  picks his skin, beard, hat and coat, so every pirate looks a bit different but always the same. */
export function pirateFigure(seed: string, opts: { mug?: boolean } = {}) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pick = <T,>(a: T[]) => a[(h = (h * 1103515245 + 12345) >>> 0) % a.length];
  const skin = pick(["#f2c29a", "#e0a878", "#c48552", "#8d5a34", "#6b4026"]);
  const beard = pick(["#3b2a1e", "#8a3b1a", "#cfc8b8", "#1a1a1a", "#b5651d", "#5a3a22"]);
  const coat = pick(["#2c3e66", "#6b1f1f", "#2f5a2f", "#4a2f66", "#7a5a1a"]);
  const hat = pick(["tricorn", "bandana", "tricorn", "bicorn"]);
  const hatColor = pick(["#1d1d24", "#6b1f1f", "#1f3b6b", "#2b2b2b"]);
  const patch = pick([-1, 1, 0]);
  const red = hatColor === "#1d1d24" ? "#c0392b" : hatColor;
  const hatSvg =
    hat === "bandana"
      ? `<path d="M48 58 Q100 8 152 58 Q100 44 48 58 Z" fill="${red}"/><path d="M150 56 l22 10 l-18 8 Z" fill="${red}"/><circle cx="80" cy="40" r="4" fill="#fff"/><circle cx="112" cy="34" r="4" fill="#fff"/>`
      : hat === "bicorn"
        ? `<path d="M30 54 Q100 -10 170 54 Q100 34 30 54 Z" fill="${hatColor}"/><circle cx="100" cy="30" r="9" fill="#f1e6c8"/>`
        : `<path d="M34 56 Q100 -6 166 56 Q140 40 100 44 Q60 40 34 56 Z" fill="${hatColor}"/><path d="M44 54 Q100 34 156 54" stroke="#d9ae3c" stroke-width="4" fill="none"/><circle cx="100" cy="26" r="8" fill="#f1e6c8"/>`;
  const eye = (x: number) =>
    patch * 22 + 100 === x
      ? `<circle cx="${x}" cy="76" r="11" fill="#1d1d24"/>`
      : `<g class="eye"><circle cx="${x}" cy="76" r="9" fill="#fff" stroke="#2b1a10" stroke-width="2"/><circle class="pupil" cx="${x}" cy="77" r="4.5" fill="#2b1a10"/><path class="lid" d="M${x - 10} 70 Q${x} 64 ${x + 10} 70 L${x + 10} 76 L${x - 10} 76 Z" fill="${skin}"/><path class="x" d="M${x - 6} 70 l12 12 M${x + 6} 70 l-12 12" stroke="#2b1a10" stroke-width="3"/></g>`;
  return `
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
    ${opts.mug === false ? "" : `<g class="mug"><rect x="138" y="128" width="34" height="42" rx="4" fill="#c8892f" stroke="#5a3a1a" stroke-width="3"/><path d="M172 138 q14 4 0 22" fill="none" stroke="#5a3a1a" stroke-width="5"/><ellipse cx="155" cy="128" rx="18" ry="7" fill="#fff8e0"/></g>`}`;
}

/** A pirate at the drinking table (gets wobblier and greener as --lvl goes 0 → 1). */
export function drinkerSvg(seed: string) {
  return `<div class="drinker-fig"><svg viewBox="0 0 200 240" class="drinker-body">${pirateFigure(seed)}</svg></div>`;
}

/** A small pirate placed in a scene: feet at (0,0), `size` px tall. */
function miniPirate(seed: string, size: number, mug: boolean) {
  const g = document.createElementNS(SVGNS, "g");
  const w = (size * 200) / 240;
  g.innerHTML = `<svg x="${-w / 2}" y="${-size}" width="${w}" height="${size}" viewBox="0 0 200 240" overflow="visible">${pirateFigure(seed, { mug })}</svg>`;
  return g;
}

// ════════════════════ the toenails ════════════════════

/** Where each big toe's nail starts (scene px), and which way it grows. */
const TOES = [
  { x: 560, y: 610, dir: -1 },
  { x: 1040, y: 610, dir: 1 },
];
const NAIL_W = 46;
const NAIL_MAX = 1500;

/** The pirate's face: 0 calm … 4 screaming. */
const FACES = [
  { brow: "M-58 -52 Q-36 -62 -14 -54 M14 -54 Q36 -62 58 -52", mouth: "M-34 30 Q0 52 34 30", eyes: 9, tear: false, say: "" },
  { brow: "M-58 -60 Q-36 -74 -14 -62 M14 -62 Q36 -74 58 -60", mouth: "M-16 30 Q0 50 16 30 Q0 20 -16 30", eyes: 12, tear: false, say: "Huh?" },
  { brow: "M-58 -50 L-14 -60 M14 -60 L58 -50", mouth: "M-34 36 L-20 28 L-6 38 L8 28 L22 38 L34 30", eyes: 10, tear: false, say: "Arrr…" },
  { brow: "M-58 -64 L-14 -52 M14 -52 L58 -64", mouth: "M-28 26 Q0 74 28 26 Z", eyes: 14, tear: true, say: "ME TOES!" },
  { brow: "M-58 -70 L-14 -50 M14 -50 L58 -70", mouth: "M-36 22 Q0 96 36 22 Z", eyes: 16, tear: true, say: "AAARRRGH!" },
];

/** A nail as a curling strip: the longer it gets, the tighter it curls. */
export function nailPath(len: number, dir: number) {
  const L = Math.max(14, len);
  const step = 6;
  const pts: [number, number, number][] = [];
  let x = 0, y = 0, a = -Math.PI / 2 + dir * 0.35;
  for (let s = 0; s <= L; s += step) {
    pts.push([x, y, a]);
    const curl = 0.0018 + (s / NAIL_MAX) * 0.009;
    a += dir * curl * step * (1 + s / 500);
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

export function nailLength(score: number, scale: number) {
  return 30 + (NAIL_MAX - 30) * (1 - Math.exp(-score / Math.max(1, scale)));
}

/** A toenail canoe seen from the side, 360 px long, waterline at y = 0. */
const CANOE_PATH = "M-190 -46 Q-150 34 0 38 Q150 34 190 -46 Q160 -6 0 -2 Q-160 -6 -190 -46 Z";
const CANOE_RIDGES = `<path d="M-150 -18 Q0 30 150 -18" stroke="#7d663088" stroke-width="3" fill="none"/><path d="M-120 -4 Q0 32 120 -4" stroke="#7d663066" stroke-width="2" fill="none"/>`;

// The film, in ms from the end of game 1
const SNAP = 700; // shaking, then SNAP
const FLY = 1800; // flight time
const LAND = SNAP + FLY;
const HOP0 = LAND + 700; // first pirate hops in
const HOP_GAP = 260;
const HOP_MS = 650;
const BOATS = [
  { x: 1720, y: 742 },
  { x: 2090, y: 742 },
];
const DOCK_END = { x: 1310, y: 660 };
const PER_BOAT = 7; // most pirates drawn in one canoe

export interface Crew {
  /** Players' keys (pick each drawn pirate's look). */
  seeds: string[];
  color?: string;
}

let sceneCount = 0;
/** Make the gradient ids in a scene's SVG unique to this copy of the scene. */
function uniqueIds(svg: string) {
  const n = ++sceneCount;
  return svg.replace(/id="([a-z]+)"/g, `id="$1-${n}"`).replace(/url\(#([a-z]+)\)/g, `url(#$1-${n})`);
}

export class ToeScene {
  readonly el: HTMLElement;
  private svg: SVGSVGElement;
  private nails: SVGPathElement[] = [];
  private spinners: SVGGElement[] = [];
  private canoes: SVGGElement[] = [];
  private rings: SVGEllipseElement[] = [];
  private hopLayer: SVGGElement;
  private hoppers: { g: SVGGElement; boat: number; seat: number; order: number }[] = [];
  private faceG: SVGGElement;
  private sayEl: HTMLElement;
  private caption: HTMLElement;
  private floats: HTMLElement;
  private seen = 0;
  private lens = [30, 30];
  private target = [30, 30];
  private faceLevel = -1;
  private film: { start: number; final: boolean; key: string } | null = null;
  private centers: { x: number; y: number; scale: number }[] | null = null;

  constructor(box: HTMLElement, private opts: { words: boolean } = { words: true }) {
    this.el = document.createElement("div");
    this.el.className = "toe-scene";
    this.el.innerHTML = uniqueIds(`
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="nailg" x1="0" x2="1"><stop offset="0" stop-color="#f3e7b0"/><stop offset=".55" stop-color="#e2cf86"/><stop offset="1" stop-color="#b89b4c"/></linearGradient>
          <linearGradient id="skyg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6c77a"/><stop offset=".6" stop-color="#f19a6b"/><stop offset="1" stop-color="#6e5b8f"/></linearGradient>
          <linearGradient id="seag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a6f98"/><stop offset="1" stop-color="#0b2c47"/></linearGradient>
          <radialGradient id="skin" cx=".4" cy=".35"><stop offset="0" stop-color="#f2c29a"/><stop offset="1" stop-color="#c98a62"/></radialGradient>
        </defs>
        <rect x="-400" y="-300" width="3600" height="1010" fill="url(#skyg)"/>
        <circle cx="1320" cy="250" r="90" fill="#ffe5a8" opacity=".9"/>
        <path d="M1900 330 q40 -30 80 0 q40 -30 80 0" stroke="#fff6" stroke-width="5" fill="none"/>
        <rect x="-400" y="700" width="3600" height="400" fill="url(#seag)"/>
        <path class="waves" d="${Array.from({ length: 19 }, (_, i) => `${i ? "T" : "M-400 712 Q-300 700 -200 712 T"}${-200 + (i + 1) * 200} 712`).join(" ")}" stroke="#9fd3ef" stroke-width="4" fill="none" opacity=".6"/>
        <!-- the dock -->
        <rect x="260" y="660" width="1080" height="56" fill="#7a4b2a"/><rect x="260" y="660" width="1080" height="10" fill="#9a6a3e"/>
        <rect x="300" y="716" width="26" height="200" fill="#5b361d"/><rect x="1274" y="716" width="26" height="200" fill="#5b361d"/>
        <!-- the pirate: barrel, body, legs out toward us -->
        <ellipse cx="800" cy="520" rx="150" ry="120" fill="#8b5a2b"/><rect x="650" y="430" width="300" height="12" fill="#5a3a1a"/><rect x="650" y="560" width="300" height="12" fill="#5a3a1a"/>
        <path d="M690 390 Q800 300 910 390 L930 520 L670 520 Z" fill="#2c3e66"/>
        <path d="M720 400 L880 400 L870 430 L730 430 Z" fill="#c0392b"/>
        <path d="M700 520 Q620 560 580 600 L620 630 Q690 590 760 560 Z" fill="#6b4a2f"/>
        <path d="M900 520 Q980 560 1020 600 L980 630 Q910 590 840 560 Z" fill="#6b4a2f"/>
        <g><ellipse cx="575" cy="640" rx="70" ry="48" fill="url(#skin)"/><ellipse cx="560" cy="618" rx="24" ry="20" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/>
          <circle cx="610" cy="616" r="11" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/><circle cx="630" cy="626" r="10" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/></g>
        <g><ellipse cx="1025" cy="640" rx="70" ry="48" fill="url(#skin)"/><ellipse cx="1040" cy="618" rx="24" ry="20" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/>
          <circle cx="990" cy="616" r="11" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/><circle cx="970" cy="626" r="10" fill="url(#skin)" stroke="#a86d48" stroke-width="2"/></g>
        <g class="pirate-head" transform="translate(800 280)">
          <ellipse cx="0" cy="0" rx="92" ry="100" fill="url(#skin)"/>
          <path d="M-90 20 Q-80 120 0 130 Q80 120 90 20 Q60 70 0 70 Q-60 70 -90 20 Z" fill="#3b2a1e"/>
          <path d="M-130 -60 Q0 -190 130 -60 Q60 -90 0 -86 Q-60 -90 -130 -60 Z" fill="#1d1d24"/><circle cx="0" cy="-110" r="14" fill="#f1e6c8"/>
          <path d="M-70 -30 L60 -64" stroke="#1d1d24" stroke-width="6"/><circle cx="36" cy="-20" r="22" fill="#1d1d24"/>
          <g class="face"></g>
        </g>
        <g class="canoes"></g>
        <g class="hoppers"></g>
        <g class="rings"></g>
        <g class="nails"></g>
      </svg>
      <div class="toe-say"></div>
      <div class="toe-caption"></div>
      <div class="toe-floats"></div>`);
    box.append(this.el);
    this.svg = this.el.querySelector("svg")!;
    this.faceG = this.svg.querySelector(".face")!;
    this.sayEl = this.el.querySelector(".toe-say")!;
    this.caption = this.el.querySelector(".toe-caption")!;
    this.floats = this.el.querySelector(".toe-floats")!;
    this.hopLayer = this.svg.querySelector(".hoppers")!;
    const ng = this.svg.querySelector(".nails")!;
    const nailId = this.svg.querySelector('linearGradient[id^="nailg"]')!.id;
    for (const toe of TOES) {
      const g = document.createElementNS(SVGNS, "g");
      g.setAttribute("transform", `translate(${toe.x} ${toe.y})`);
      const spin = document.createElementNS(SVGNS, "g");
      const p = document.createElementNS(SVGNS, "path");
      p.setAttribute("fill", `url(#${nailId})`);
      p.setAttribute("stroke", "#7d6630");
      p.setAttribute("stroke-width", "3");
      p.setAttribute("stroke-linejoin", "round");
      spin.append(p);
      g.append(spin);
      ng.append(g);
      this.nails.push(p);
      this.spinners.push(spin);
    }
    const cg = this.svg.querySelector(".canoes")!;
    const rg = this.svg.querySelector(".rings")!;
    for (let i = 0; i < 2; i++) {
      const c = document.createElementNS(SVGNS, "g");
      c.innerHTML = `<path class="hull" d="${CANOE_PATH}" fill="url(#${nailId})" stroke="#7d6630" stroke-width="4"/>${CANOE_RIDGES}`;
      c.style.opacity = "0";
      cg.append(c);
      this.canoes.push(c);
      const ring = document.createElementNS(SVGNS, "ellipse");
      ring.setAttribute("fill", "none");
      ring.setAttribute("stroke", "#e6f7ff");
      ring.setAttribute("stroke-width", "8");
      ring.style.opacity = "0";
      rg.append(ring);
      this.rings.push(ring);
    }
    this.setFace(0);
    const loop = () => {
      if (!this.el.isConnected) return;
      this.frame();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  private setFace(level: number, say?: string) {
    if (level !== this.faceLevel) {
      this.faceLevel = level;
      const f = FACES[level];
      this.faceG.innerHTML = `
        <path d="${f.brow}" stroke="#2b1a10" stroke-width="9" stroke-linecap="round" fill="none"/>
        <circle cx="-36" cy="-20" r="${f.eyes}" fill="#fff" stroke="#2b1a10" stroke-width="3"/><circle cx="-36" cy="-18" r="${f.eyes * 0.45}" fill="#2b1a10"/>
        <path d="${f.mouth}" stroke="#2b1a10" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="${f.mouth.endsWith("Z") ? "#5a1414" : "none"}"/>
        <ellipse cx="0" cy="6" rx="16" ry="22" fill="#d99a72"/>
        ${f.tear ? `<path d="M-44 2 q-6 16 0 22 q6 -6 0 -22" fill="#8fd3ff"/>` : ""}`;
      this.el.classList.remove("wince");
      void this.el.offsetWidth;
      if (level > 0) this.el.classList.add("wince");
    }
    const text = say ?? FACES[level].say;
    if (this.sayEl.textContent !== text) this.sayEl.textContent = text;
    this.sayEl.classList.toggle("on", !!text);
  }

  /** Game 1 is on: grow the nails, float the words. */
  update(s: { toe?: { teams: { score: number; color: string }[]; feed: { id: number; at: number; word: string; pts: number; team: number }[]; scale: number } }) {
    const toe = s.toe;
    if (!toe || this.film) return;
    for (let i = 0; i < 2; i++) this.target[i] = nailLength(toe.teams[i].score, toe.scale);
    const grown = Math.max(...this.target) / NAIL_MAX;
    this.setFace(grown < 0.12 ? 0 : grown < 0.3 ? 1 : grown < 0.5 ? 2 : grown < 0.72 ? 3 : 4);
    if (this.opts.words) {
      if (!this.seen) this.seen = toe.feed.at(-1)?.id ?? 0;
      else for (const w of toe.feed.filter((w) => w.id > this.seen && serverNow() - w.at < 4000)) this.floatWord(w.word, w.pts, w.team, toe.teams[w.team].color);
      this.seen = Math.max(this.seen, toe.feed.at(-1)?.id ?? 0);
    }
  }

  /**
   * Play the film from `start` (server ms): the nails snap off, fly off the dock, splash down as canoes
   * and the crews hop in. `final` jumps straight to the last frame (the background before game 2).
   * `nailLens` are the nails' lengths when they snapped (from the scores).
   */
  playFilm(start: number, crews: Crew[], opts: { final?: boolean; nailLens?: number[]; caption?: string } = {}) {
    const key = `${start}:${opts.final}:${crews.map((c) => c.seeds.join(",") + c.color).join("|")}`;
    if (this.film?.key === key) return;
    this.film = { start, final: !!opts.final, key };
    if (opts.nailLens) this.lens = [...opts.nailLens];
    this.target = [...this.lens];
    for (let i = 0; i < 2; i++) this.nails[i].setAttribute("d", nailPath(this.lens[i], TOES[i].dir));
    this.centers = null;
    this.caption.textContent = opts.caption ?? "";
    this.floats.innerHTML = "";
    // the crews: hop order alternates boats
    this.hopLayer.innerHTML = "";
    this.hoppers = [];
    const lists = crews.map((c) => c.seeds.slice(0, PER_BOAT));
    let order = 0;
    for (let k = 0; k < PER_BOAT; k++)
      for (let b = 0; b < lists.length && b < 2; b++) {
        const seed = lists[b][k];
        if (!seed) continue;
        const g = miniPirate(seed, 78, false);
        this.hopLayer.append(g);
        this.hoppers.push({ g, boat: b, seat: k, order: order++ });
      }
    this.canoes.forEach((c, i) => ((c.querySelector(".hull") as SVGPathElement).setAttribute("stroke", crews[i]?.color ?? "#7d6630")));
    this.seatCount = lists.map((l) => l.length);
  }
  private seatCount = [0, 0];

  stopFilm() {
    if (!this.film) return;
    this.film = null;
    this.hopLayer.innerHTML = "";
    this.hoppers = [];
    for (const c of this.canoes) c.style.opacity = "0";
    for (const sp of this.spinners) {
      sp.removeAttribute("transform");
      sp.style.opacity = "1";
    }
    this.svg.setAttribute("viewBox", "0 0 1600 900");
    this.caption.textContent = "";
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

  private cam(cx: number, cy: number, w: number) {
    const h = (w * 9) / 16;
    this.svg.setAttribute("viewBox", `${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);
  }

  private seat(boat: number, seat: number, bob: number) {
    const n = Math.max(1, this.seatCount[boat] ?? 1);
    const span = Math.min(260, 50 * (n - 1));
    return { x: BOATS[boat].x - span / 2 + (n === 1 ? 0 : (seat * span) / (n - 1)), y: BOATS[boat].y - 4 + bob };
  }

  private frame() {
    const now = serverNow();
    if (!this.film) {
      // game 1 live: nails ease towards their length
      for (let i = 0; i < 2; i++) {
        this.lens[i] += (this.target[i] - this.lens[i]) * 0.12;
        this.nails[i].setAttribute("d", nailPath(this.lens[i], TOES[i].dir));
      }
      return;
    }
    const e = this.film.final ? 1e9 : now - this.film.start;
    const t = now / 1000;
    // where the nails' middles are (measured once, in the nail's own drawing)
    if (!this.centers) {
      this.centers = this.nails.map((p, i) => {
        let bb = { x: -40, y: -this.lens[i] / 2, width: 80, height: this.lens[i] / 2 };
        try {
          const b = p.getBBox();
          if (b.width > 0) bb = b;
        } catch {
          /* not drawn yet */
        }
        return { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2, scale: Math.min(1, 380 / Math.max(bb.width, bb.height, 1)) };
      });
    }
    // ── the pirate
    if (e < SNAP) this.setFace(4, "OUCH!");
    else if (e < LAND + 400) this.setFace(4, "SNAP!");
    else this.setFace(0, e < HOP0 + 2500 ? "Me boats!" : "");
    // ── the nails: shake, fly, splash, become canoes
    const pos: { x: number; y: number }[] = [];
    this.spinners.forEach((sp, i) => {
      const c = this.centers![i];
      const sx = TOES[i].x + c.x, sy = TOES[i].y + c.y; // where its middle starts (scene px)
      const B = BOATS[i];
      let x = sx, y = sy, rot = 0, scale = 1, op = 1;
      if (e < SNAP) {
        x += Math.sin(e / 23 + i) * 5 * (e / SNAP);
        rot = Math.sin(e / 31 + i) * 4 * (e / SNAP);
      } else if (e < LAND) {
        const u = (e - SNAP) / FLY;
        x = lerp(sx, B.x, u);
        y = lerp(sy, B.y - 10, u) - 4 * (i ? 420 : 470) * u * (1 - u);
        rot = (i ? 900 : 1080) * ease(u);
        scale = lerp(1, c.scale, ease(u));
      } else {
        const k = clamp((e - LAND) / 260);
        x = B.x;
        y = B.y - 10;
        rot = 0;
        scale = c.scale;
        op = 1 - k;
      }
      pos.push({ x, y });
      // rotate and scale about the nail's middle, then put the middle at (x, y) in the scene
      sp.setAttribute("transform", `translate(${(x - TOES[i].x).toFixed(1)} ${(y - TOES[i].y).toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${scale.toFixed(3)}) translate(${(-c.x).toFixed(1)} ${(-c.y).toFixed(1)})`);
      sp.style.opacity = String(op);
      // the canoe takes over at the splash
      const k = clamp((e - LAND) / 260);
      const bob = Math.sin(t * 2.2 + i) * 4;
      this.canoes[i].style.opacity = String(k);
      this.canoes[i].setAttribute("transform", `translate(${B.x} ${B.y + bob}) rotate(${(Math.sin(t * 1.7 + i) * 2).toFixed(2)})`);
      // splash rings
      const r = (e - LAND) / 1100;
      const ring = this.rings[i];
      ring.style.opacity = r > 0 && r < 1 ? String(1 - r) : "0";
      if (r > 0 && r < 1) {
        ring.setAttribute("cx", String(B.x));
        ring.setAttribute("cy", String(B.y + 6));
        ring.setAttribute("rx", String(60 + r * 300));
        ring.setAttribute("ry", String((60 + r * 300) * 0.18));
      }
    });
    // ── the crews hop off the end of the dock into the canoes
    let hopped = 0;
    for (const h of this.hoppers) if (e >= HOP0 + h.order * HOP_GAP + HOP_MS) hopped++;
    for (const h of this.hoppers) {
      const t0 = HOP0 + h.order * HOP_GAP;
      const bob = Math.sin(t * 2.2 + h.boat) * 4;
      const to = this.seat(h.boat, h.seat, bob);
      let x: number, y: number, rot = 0;
      if (e < t0) {
        // waiting in line on the dock, walking up as the ones ahead jump
        x = DOCK_END.x - (h.order - Math.min(hopped, h.order)) * 44;
        y = DOCK_END.y + Math.abs(Math.sin(t * 6 + h.order)) * -3;
      } else if (e < t0 + HOP_MS) {
        const u = (e - t0) / HOP_MS;
        x = lerp(DOCK_END.x, to.x, u);
        y = lerp(DOCK_END.y, to.y, u) - 4 * 170 * u * (1 - u);
        rot = (to.x > DOCK_END.x ? 1 : -1) * 360 * ease(u) * (h.order % 3 === 0 ? 1 : 0);
      } else {
        x = to.x;
        y = to.y;
      }
      h.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)} 0 -39)`);
      h.g.style.opacity = e < HOP0 - 600 ? "0" : "1";
    }
    // ── the camera follows the nails, then frames the boats and the end of the dock
    if (e < SNAP) this.cam(800, 450, 1600);
    else if (e < LAND) {
      const u = ease((e - SNAP) / FLY);
      const ax = (pos[0].x + pos[1].x) / 2, ay = (pos[0].y + pos[1].y) / 2;
      this.cam(lerp(800, ax, u), lerp(450, Math.min(ay, 600), u * 0.9), lerp(1600, 1150, u));
    } else {
      const u = ease(clamp((e - LAND - 300) / 900));
      // (the last frame sits lower, so the boats show under the next game's instructions)
      this.cam(lerp(1905, 1730, u), lerp(632, this.film.final ? 540 : 610, u), lerp(1150, 1260, u));
    }
    this.caption.classList.toggle("on", !!this.caption.textContent && e > LAND + 500);
  }
}

// ════════════════════ the beach (after game 2) ════════════════════

const B_START = 500; // first pirate hops out (ms after the beach appears)
const B_GAP = 280;
const B_HOP = 600;
const SHORE_BOAT = { x: 470, y: 744 };

export class BeachScene {
  readonly el: HTMLElement;
  private svg: SVGSVGElement;
  private crew: { g: SVGGElement; seed: string; seat: { x: number; y: number }; spot: { x: number; y: number; s: number } }[] = [];
  private caption: HTMLElement;
  private key = "";
  private film = { start: 0, final: false, focus: "" };

  constructor(box: HTMLElement) {
    this.el = document.createElement("div");
    this.el.className = "beach-scene";
    this.el.innerHTML = uniqueIds(`
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="bsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7cc4ef"/><stop offset="1" stop-color="#f6d9a8"/></linearGradient>
          <linearGradient id="bsea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f86b8"/><stop offset="1" stop-color="#145a83"/></linearGradient>
          <linearGradient id="bnail" x1="0" x2="1"><stop offset="0" stop-color="#f3e7b0"/><stop offset=".55" stop-color="#e2cf86"/><stop offset="1" stop-color="#b89b4c"/></linearGradient>
        </defs>
        <rect x="-300" y="-200" width="2200" height="1300" fill="url(#bsky)"/>
        <circle cx="1350" cy="170" r="80" fill="#fff4c2"/>
        <rect x="-300" y="640" width="2200" height="500" fill="url(#bsea)"/>
        <path d="M560 1100 L560 760 Q640 650 900 630 L1900 620 L1900 1100 Z" fill="#e9d49a"/>
        <path d="M560 760 Q640 650 900 630" stroke="#fff" stroke-width="10" fill="none" opacity=".5"/>
        <g transform="translate(1380 640)"><path d="M0 0 Q-20 -160 10 -300" stroke="#7a4b2a" stroke-width="26" fill="none"/>
          <g fill="#2f8a3a"><path d="M10 -300 q-120 -10 -170 70 q90 -50 170 -70Z"/><path d="M10 -300 q120 -20 170 60 q-90 -40 -170 -60Z"/><path d="M10 -300 q-40 -90 -140 -110 q80 40 140 110Z"/><path d="M10 -300 q50 -90 150 -100 q-80 40 -150 100Z"/></g></g>
        <g transform="translate(1150 610)"><rect x="-90" y="-150" width="180" height="150" fill="#8b5a2b"/><path d="M-110 -150 L0 -220 L110 -150Z" fill="#5a3a1a"/><rect x="-24" y="-80" width="48" height="80" fill="#3a2410"/>
          <rect x="-80" y="-200" width="160" height="40" fill="#f1e6c8" stroke="#5a3a1a" stroke-width="4" transform="translate(0 90)"/><text y="-82" text-anchor="middle" font-family="Pirata One, serif" font-size="28" fill="#5a1414">GROG SHOP</text></g>
        <g class="bboat" transform="translate(${SHORE_BOAT.x} ${SHORE_BOAT.y}) rotate(-4)"><path d="${CANOE_PATH}" fill="url(#bnail)" stroke="#7d6630" stroke-width="4"/>${CANOE_RIDGES}</g>
        <g class="crew"></g>
      </svg>
      <div class="toe-caption beach-caption"></div>`);
    box.append(this.el);
    this.svg = this.el.querySelector("svg")!;
    this.caption = this.el.querySelector(".beach-caption")!;
    const loop = () => {
      if (!this.el.isConnected) return;
      this.frame();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** The crew (players' keys) hop out from `start`; `focus` is the pirate the camera ends on (your own). */
  play(start: number, seeds: string[], opts: { final?: boolean; focus?: string; captionAll?: string; captionMe?: string } = {}) {
    const key = `${start}:${opts.final}:${opts.focus}:${seeds.join(",")}`;
    if (key === this.key) return;
    this.key = key;
    this.film = { start, final: !!opts.final, focus: opts.focus && seeds.includes(opts.focus) ? opts.focus : "" };
    const layer = this.svg.querySelector(".crew")!;
    layer.innerHTML = "";
    // spots on the sand: a front row and (for a big crew) a smaller back row
    const n = seeds.length;
    const front = n > 7 ? Math.ceil(n / 2) : n;
    const spots = seeds.map((_, i) => {
      const back = i >= front;
      const k = back ? i - front : i;
      const m = back ? n - front : front;
      const span = Math.min(720, (m - 1) * 120);
      return { x: 1000 - span / 2 + (m === 1 ? 0 : (k * span) / (m - 1)) + (back ? 60 : 0), y: back ? 700 : 800, s: back ? 0.86 : 1 };
    });
    // draw the back row first
    const order = seeds.map((seed, i) => ({ seed, i })).sort((a, b) => spots[a.i].y - spots[b.i].y);
    this.crew = [];
    for (const { seed, i } of order) {
      const g = miniPirate(seed, 170, true);
      g.classList.add("bp");
      layer.append(g);
      const seat = { x: SHORE_BOAT.x - 120 + (n === 1 ? 120 : (i * 240) / Math.max(1, n - 1)), y: SHORE_BOAT.y - 10 };
      this.crew[i] = { g, seed, seat, spot: spots[i] };
    }
    this.caption.textContent = this.film.focus ? (opts.captionMe ?? "") : (opts.captionAll ?? "");
  }

  private cam(cx: number, cy: number, w: number) {
    const h = (w * 9) / 16;
    this.svg.setAttribute("viewBox", `${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);
  }

  private frame() {
    const now = serverNow();
    const e = this.film.final ? 1e9 : now - this.film.start;
    const t = now / 1000;
    this.el.style.opacity = String(clamp(e / 500));
    const n = this.crew.length;
    this.crew.forEach((c, i) => {
      const t0 = B_START + i * B_GAP;
      let x: number, y: number, s: number, rot = 0;
      const mug = e >= t0 + B_HOP;
      if (e < t0) {
        x = c.seat.x;
        y = c.seat.y + Math.sin(t * 2 + i) * 2;
        s = 0.5;
      } else if (e < t0 + B_HOP) {
        const u = (e - t0) / B_HOP;
        x = lerp(c.seat.x, c.spot.x, ease(u));
        y = lerp(c.seat.y, c.spot.y, u) - 4 * 200 * u * (1 - u);
        s = lerp(0.5, c.spot.s, u);
      } else {
        x = c.spot.x;
        y = c.spot.y;
        s = c.spot.s;
        rot = Math.sin(t * 1.6 + i) * 3; // a happy sway
      }
      c.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(2)}) scale(${s.toFixed(3)})`);
      c.g.classList.toggle("has-mug", mug);
    });
    // the camera: the whole beach, then in on the line of pirates, or right in on your own pirate
    const allOut = B_START + n * B_GAP + B_HOP + 200;
    const u = ease(clamp((e - allOut) / 1400));
    const me = this.crew.find((c) => c.seed === this.film.focus);
    let to = { x: 1000, y: this.film.final ? 600 : 700, w: Math.max(900, Math.min(1500, n * 120 + 400)) };
    if (me) to = { x: me.spot.x, y: me.spot.y - 95 * me.spot.s, w: 420 };
    this.cam(lerp(800, to.x, u), lerp(450, to.y, u), lerp(1600, to.w, u));
    this.caption.classList.toggle("on", !!this.caption.textContent && e > allOut + 1200);
  }
}
