// The drawn scenes and the little films between games. Every film runs off the server's clock
// (the time the game ended), so the board and every phone show the same moment, even after a reload.
//
//  ToeScene   game 1: the pirate on his dock, toenails growing; then the film: the lowest scorers walk
//             the plank, the nails snap off, fly up and shatter into one piece per boat, the pieces
//             splash down as canoes and the crews hop in. Its last frame (boats bobbing, crews
//             aboard) is the background before Toe Boats.
//  BeachScene after Toe Boats: the alligator pit, then the finalists' boats smash on the shore and
//             each finalist climbs out holding a toenail in a black glove. Its last frame is the
//             background before the Drunk as Nails.

import { serverNow } from "./net.ts";

const SVGNS = "http://www.w3.org/2000/svg";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// ════════════════════ the crew (8 painted pirates, one picked by each player's key) ════════════════════

import { CREW_ASPECT, CREW_MOUTH, crewOf } from "../shared/crew.ts";
export { crewOf };
export const crewImg = (seed: string) => `/art/crew-${crewOf(seed)}.webp`;
export const crewHead = (seed: string) => `/art/head-${crewOf(seed)}.webp`;

/** The table frame's width ÷ height (.drinker-fig); the picture sits in it bottom-centred. */
const FIG_ASPECT = 0.55;
/** The mouth as a share of the FRAME (allowing for how the picture fits in it). */
export function mouthInFrame(crew: number): [number, number] {
  const [mx, my] = CREW_MOUTH[crew - 1];
  const a = CREW_ASPECT[crew - 1];
  if (a < FIG_ASPECT) return [0.5 + (mx - 0.5) * (a / FIG_ASPECT), my]; // narrower: full height, centred
  return [mx, 1 - (1 - my) * (FIG_ASPECT / a)]; // wider: full width, sitting on the bottom
}

/** A pirate at the drinking table (wobblier and greener as --lvl goes 0 → 1). The drink the wheel
 *  gave him appears at his mouth while he drinks it; if he's sick, it comes out of the same mouth. */
export function drinkerSvg(seed: string) {
  const [mx, my] = mouthInFrame(crewOf(seed));
  return `<div class="drinker-fig" style="--mx:${mx.toFixed(4)};--my:${my.toFixed(4)}"><img class="drinker-img" src="${crewImg(seed)}" alt=""><span class="drinker-drink"></span><img class="drinker-spew" src="/art/vomit.webp" alt=""></div>`;
}

/** A painted crew pirate placed in a scene: feet at (0,0), `size` px tall. */
function miniPirate(seed: string, size: number) {
  const g = document.createElementNS(SVGNS, "g");
  const w = size * 0.62;
  g.innerHTML = `<image href="${crewImg(seed)}" x="${-w / 2}" y="${-size}" width="${w}" height="${size}" preserveAspectRatio="xMidYMax meet"/>`;
  return g;
}

// ════════════════════ the toenails ════════════════════

// The scene is the painted sunset (public/art/sea.webp) spread 2600 px wide; the camera shows a
// 1600×900 window of it. The painted pirate (public/art/pirate-0..4.webp, one per face) sits on
// the dock's planks (at y 762), scaled to PIRATE.s.
const SEA = { w: 2600, h: 1462 };
const PIRATE = { x: 449, y: 43, s: 0.85, w: 826, h: 890 };
/** Inside each big toe, in the pirate picture (we see the soles, so the nails are on the far side).
 *  A nail starts here, hidden behind the toe (public/art/pirate-feet.webp is drawn over it), and
 *  grows up past the toe tip (~30 px above). */
const BIG_TOES = [
  { x: 130, y: 550, dir: -1 },
  { x: 708, y: 552, dir: 1 },
];
const TOES = BIG_TOES.map((n) => ({ x: PIRATE.x + n.x * PIRATE.s, y: PIRATE.y + n.y * PIRATE.s, dir: n.dir }));
/** About two-thirds of the big toe's width. */
const NAIL_W = 36;
const NAIL_MAX = 1500;

/** The pirate's face: 0 calm … 4 screaming. */
const FACES = [{ say: "" }, { say: "Huh?" }, { say: "Arrr…" }, { say: "ME TOES!" }, { say: "AAARRRGH!" }];

/** A nail as a curling strip: the longer it gets, the tighter it curls. */
export function nailPath(len: number, dir: number) {
  const L = Math.max(14, len);
  const step = 6;
  const pts: [number, number, number][] = [];
  // straight up out of the toe (as the painted nail points), leaning a little outward
  let x = 0, y = 0, a = -Math.PI / 2 + dir * 0.12;
  for (let s = 0; s <= L; s += step) {
    pts.push([x, y, a]);
    const curl = 0.0018 + (s / NAIL_MAX) * 0.009;
    a += dir * curl * step * (1 + s / 500);
    x += Math.cos(a) * step;
    y += Math.sin(a) * step;
  }
  // full width over the painted nail, tapering a little towards the tip
  const half = (s: number) => (NAIL_W / 2) * (1 - 0.3 * clamp((s - 32) / Math.max(1, L - 32)));
  const left = pts.map(([px, py, pa], i) => [px + Math.cos(pa - Math.PI / 2) * half(i * step), py + Math.sin(pa - Math.PI / 2) * half(i * step)]);
  const right = pts.map(([px, py, pa], i) => [px + Math.cos(pa + Math.PI / 2) * half(i * step), py + Math.sin(pa + Math.PI / 2) * half(i * step)]);
  const [tx, ty, ta] = pts[pts.length - 1];
  const tip = [tx + Math.cos(ta) * 14, ty + Math.sin(ta) * 14];
  const f = (p: number[]) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  return `M${left.map(f).join(" L")} Q${f(tip)} ${f(right[right.length - 1])} L${right.reverse().map(f).join(" L")} Z`;
}

export function nailLength(score: number, scale: number) {
  return 34 + (NAIL_MAX - 34) * (1 - Math.exp(-score / Math.max(1, scale))); // 34: just peeking over the toe tip
}

const CANOE_SIDE_H = 236; // public/art/canoe-side.webp is 700×394
/** The painted toenail canoe from the side (public/art/canoe-side.webp), 420 px long, waterline at y = 0,
 *  with a little pennant in the team's colour on a stick at the back. */
const CANOE_SIDE = `<line x1="182" y1="-40" x2="182" y2="-150" stroke="#5a3a1a" stroke-width="5"/><path class="pennant" d="M184 -150 L250 -132 L184 -114 Z"/>
  <image href="/art/canoe-side.webp" x="-210" y="-${CANOE_SIDE_H - 40}" width="420" height="${CANOE_SIDE_H}"/>`;

// The film after Grow Ho Ho, in ms from the end of the game (after the plank, if anyone walks it)
const SNAP = 700; // shaking, then SNAP
const FLY = 1000; // up into the air…
const SHATTER = SNAP + FLY; // …where they burst into pieces
const SHARD_MS = 950; // each piece flies down to the water and becomes a boat
const LAND = SHATTER + SHARD_MS;
const HOP0 = LAND + 500; // first pirate hops in
const HOP_MS = 650;
const APEX = { x: 1950, y: 380 };
const DOCK_END = { x: 1290, y: 762 };
const PER_BOAT = 4; // most pirates drawn in one canoe
// The plank (before the nails snap): it slides out from the end of the dock, and the pirates who
// walk it fall off the end, one after another.
const PLANK = { x0: 1250, x1: 1570, y: 762 };
const PLANK_GAP = 900;
const PLANK_WALK = 1500;
const PLANK_FALL = 700;
const plankMs = (n: number) => (n ? 300 + (n - 1) * PLANK_GAP + PLANK_WALK + PLANK_FALL + 700 : 0);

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

/** After Pirate's Toes, the stats show big for this long before the film starts. */
export const STATS_MS = 5000;
/**
 * When the film's two captions appear (ms after the film starts): the first once the boats have
 * landed, the second once every pirate has hopped in. `players`: pirates hopping into boats.
 */
export function toeFilmTimes(plank: number, players: number) {
  const gap = Math.min(260, 2600 / Math.max(1, players));
  const P = plankMs(plank);
  return { first: P + LAND + 500, second: P + HOP0 + Math.max(0, players - 1) * gap + HOP_MS + 1500 };
}

/** Where each boat floats in the water (scene px) and how big it's drawn (further back = smaller). */
function boatSpots(n: number, narrow = false) {
  // narrow screens (phones): two boats a row, drawn bigger
  if (narrow) {
    const rows = Math.max(1, Math.ceil(n / 2));
    return Array.from({ length: n }, (_, i) => {
      const r = Math.floor(i / 2), inRow = Math.min(2, n - r * 2);
      const s = 1.15 * (0.8 + 0.2 * (rows === 1 ? 1 : r / (rows - 1)));
      return { x: 1800 + (inRow === 1 ? 0 : (i % 2 ? 1 : -1) * 235 * s), y: rows === 1 ? 1000 : 760 + (r * 470) / Math.max(1, rows - 1), s };
    });
  }
  const rows = Math.max(1, Math.ceil(n / 4));
  const perRow = Math.ceil(n / rows);
  const out: { x: number; y: number; s: number }[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / perRow), c = i % perRow;
    const inRow = Math.min(perRow, n - r * perRow);
    // big boats (neighbours may overlap a little), smaller in the rows further back
    const s = Math.min(1.5, 3.4 / Math.max(1, perRow)) * (0.75 + 0.25 * (rows === 1 ? 1 : r / (rows - 1)));
    const y = rows === 1 ? 905 : 880 + (r * 430) / Math.max(1, rows - 1);
    // (kept left of the board's standings box, which covers the right edge)
    const span = 1000;
    out.push({ x: 1800 - span / 2 + ((c + 0.5) * span) / inRow, y, s: Math.max(0.5, s) });
  }
  return out;
}

export class ToeScene {
  readonly el: HTMLElement;
  private svg: SVGSVGElement;
  private nails: SVGPathElement[] = [];
  private spinners: SVGGElement[] = [];
  private boatLayer: SVGGElement;
  private canoes: SVGGElement[] = [];
  private rings: SVGEllipseElement[] = [];
  private shards: { el: SVGPathElement; from: number; to: number; spin: number; dx: number }[] = [];
  private hopLayer: SVGGElement;
  private hoppers: { g: SVGGElement; boat: number; seat: number; order: number }[] = [];
  private plankEl: SVGGElement;
  private walkers: { g: SVGGElement; i: number }[] = [];
  private plankRings: SVGEllipseElement[] = [];
  private pirateImg: SVGImageElement;
  private sayEl: HTMLElement;
  private caption: HTMLElement;
  private floats: HTMLElement;
  private seen = 0;
  private lens = [30, 30];
  private target = [30, 30];
  private faceLevel = -1;
  private film: { start: number; final: boolean; key: string; myBoat: number; plank: number; captions: string[]; times: { first: number; second: number }; hopGap: number } | null = null;
  private centers: { x: number; y: number; scale: number }[] | null = null;
  private spots: { x: number; y: number; s: number }[] = [];
  private seatCount: number[] = [];

  constructor(box: HTMLElement, private opts: { words: boolean; fit?: "top" } = { words: true }) {
    this.el = document.createElement("div");
    this.el.className = "toe-scene";
    this.el.innerHTML = uniqueIds(`
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <!-- a nail: pinkish where it grows from the toe, old-yellow towards the tip -->
          <linearGradient id="nailg" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#cfa48a"/><stop offset=".25" stop-color="#e4cfa6"/><stop offset=".7" stop-color="#e8d48e"/><stop offset="1" stop-color="#c9ad5e"/></linearGradient>
        </defs>
        <image href="/art/sea.webp" x="0" y="0" width="${SEA.w}" height="${SEA.h}" preserveAspectRatio="none"/>
        <g class="plank" style="opacity:0"><rect x="${PLANK.x0}" y="${PLANK.y - 10}" width="${PLANK.x1 - PLANK.x0}" height="18" fill="#7a4f28" stroke="#3a2210" stroke-width="3"/><path d="M${PLANK.x0 + 60} ${PLANK.y - 10} v18 M${PLANK.x0 + 150} ${PLANK.y - 10} v18 M${PLANK.x0 + 240} ${PLANK.y - 10} v18" stroke="#3a2210" stroke-width="2"/></g>
        <g class="walkers"></g>
        <image class="pirate" href="/art/pirate-0.webp" x="${PIRATE.x}" y="${PIRATE.y}" width="${PIRATE.w * PIRATE.s}" height="${PIRATE.h * PIRATE.s}"/>
        <g class="boats"></g>
        <g class="hoppers"></g>
        <g class="nails"></g>
        <g class="shards"></g>
        <image class="feet" href="/art/pirate-feet.webp" x="${PIRATE.x}" y="${PIRATE.y}" width="${PIRATE.w * PIRATE.s}" height="${PIRATE.h * PIRATE.s}"/>
      </svg>
      <div class="toe-say"></div>
      <div class="toe-caption"></div>
      <div class="toe-floats"></div>`);
    box.append(this.el);
    this.svg = this.el.querySelector("svg")!;
    // on a tall phone screen, show the whole pirate across the top instead of a narrow slice
    if (opts.fit === "top") this.svg.setAttribute("preserveAspectRatio", "xMidYMin meet");
    this.pirateImg = this.svg.querySelector("image.pirate")!;
    for (let i = 0; i < 5; i++) new Image().src = `/art/pirate-${i}.webp`; // all faces ready before they're needed
    this.sayEl = this.el.querySelector(".toe-say")!;
    this.caption = this.el.querySelector(".toe-caption")!;
    this.floats = this.el.querySelector(".toe-floats")!;
    this.hopLayer = this.svg.querySelector(".hoppers")!;
    this.boatLayer = this.svg.querySelector(".boats")!;
    this.plankEl = this.svg.querySelector(".plank")!;
    const ng = this.svg.querySelector(".nails")!;
    const nailId = this.svg.querySelector('linearGradient[id^="nailg"]')!.id;
    this.nailFill = `url(#${nailId})`;
    for (const toe of TOES) {
      const g = document.createElementNS(SVGNS, "g");
      g.setAttribute("transform", `translate(${toe.x} ${toe.y})`);
      const spin = document.createElementNS(SVGNS, "g");
      const p = document.createElementNS(SVGNS, "path");
      p.setAttribute("fill", this.nailFill);
      p.setAttribute("stroke", "#8a6a48");
      p.setAttribute("stroke-width", "2");
      p.setAttribute("stroke-linejoin", "round");
      spin.append(p);
      g.append(spin);
      ng.append(g);
      this.nails.push(p);
      this.spinners.push(spin);
    }
    this.setFace(0);
    const loop = () => {
      if (!this.el.isConnected) return;
      this.frame();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  private nailFill = "";
  private narrow = false;
  private isNarrow() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    return !!w && !!h && w / h < 1.5;
  }
  private plankNames: string[] = [];

  private setFace(level: number, say?: string) {
    if (level !== this.faceLevel) {
      this.faceLevel = level;
      this.pirateImg.setAttribute("href", `/art/pirate-${level}.webp`);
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
   * Play the film from `start` (server ms): the lowest scorers walk the plank (`plank`), then the
   * nails snap off, fly up, shatter into one piece per boat, the pieces splash down as canoes and
   * the crews hop in. `final` jumps straight to the last frame (the background before Toe Boats).
   */
  playFilm(start: number, crews: Crew[], opts: { final?: boolean; nailLens?: number[]; captions?: string[]; myBoat?: number; plank?: string[]; plankNames?: string[] } = {}) {
    this.plankNames = opts.plankNames ?? [];
    const plank = opts.plank ?? [];
    const key = `${start}:${opts.final}:${opts.myBoat}:${plank.join(",")}:${crews.map((c) => c.seeds.join(",") + c.color).join("|")}`;
    if (this.film?.key === key) return;
    const nPlayers = crews.reduce((a, c) => a + Math.min(PER_BOAT, c.seeds.length), 0);
    this.film = { start, final: !!opts.final, key, myBoat: opts.myBoat ?? -1, plank: plankMs(plank.length), captions: opts.captions ?? [], times: toeFilmTimes(plank.length, nPlayers), hopGap: Math.min(260, 2600 / Math.max(1, nPlayers)) };
    if (opts.nailLens) this.lens = [...opts.nailLens];
    this.target = [...this.lens];
    for (let i = 0; i < 2; i++) this.nails[i].setAttribute("d", nailPath(this.lens[i], TOES[i].dir));
    this.centers = null;
    this.caption.textContent = "";
    this.floats.innerHTML = "";
    // the plank walkers
    const wl = this.svg.querySelector(".walkers")!;
    wl.innerHTML = "";
    this.walkers = plank.map((seed, i) => {
      const g = miniPirate(seed, 125);
      wl.append(g);
      return { g, i };
    });
    this.plankRings = plank.map(() => {
      const r = document.createElementNS(SVGNS, "ellipse");
      r.setAttribute("fill", "none");
      r.setAttribute("stroke", "#e6f7ff");
      r.setAttribute("stroke-width", "7");
      r.style.opacity = "0";
      wl.append(r);
      return r;
    });
    // the boats, one per crew
    this.narrow = this.isNarrow();
    this.spots = boatSpots(crews.length, this.narrow);
    this.boatLayer.innerHTML = "";
    this.canoes = [];
    this.rings = [];
    crews.forEach((c, i) => {
      const g = document.createElementNS(SVGNS, "g");
      g.innerHTML = CANOE_SIDE;
      g.style.opacity = "0";
      const flag = g.querySelector(".pennant") as SVGPathElement;
      flag.style.display = c.color ? "" : "none";
      flag.setAttribute("fill", c.color ?? "#fff");
      this.boatLayer.append(g);
      this.canoes.push(g);
      const ring = document.createElementNS(SVGNS, "ellipse");
      ring.setAttribute("fill", "none");
      ring.setAttribute("stroke", "#e6f7ff");
      ring.setAttribute("stroke-width", "7");
      ring.style.opacity = "0";
      this.boatLayer.append(ring);
      this.rings.push(ring);
    });
    // the pieces of nail: one per boat
    const sl = this.svg.querySelector(".shards")!;
    sl.innerHTML = "";
    this.shards = crews.map((_, i) => {
      const p = document.createElementNS(SVGNS, "path");
      const r = 26 + (i % 3) * 6;
      p.setAttribute("d", `M${-r} ${-r * 0.3} L${r * 0.2} ${-r * 0.8} L${r} ${r * 0.1} L${-r * 0.1} ${r * 0.7} Z`);
      p.setAttribute("fill", this.nailFill);
      p.setAttribute("stroke", "#8a6a48");
      p.setAttribute("stroke-width", "2");
      p.style.opacity = "0";
      sl.append(p);
      return { el: p, from: i % 2, to: i, spin: (i % 2 ? 1 : -1) * (500 + ((i * 137) % 400)), dx: ((i * 53) % 60) - 30 };
    });
    // the crews: hop order goes round the boats
    this.hopLayer.innerHTML = "";
    this.hoppers = [];
    const lists = crews.map((c) => c.seeds.slice(0, PER_BOAT));
    let order = 0;
    for (let k = 0; k < PER_BOAT; k++)
      for (let b = 0; b < lists.length; b++) {
        const seed = lists[b][k];
        if (!seed) continue;
        const g = miniPirate(seed, 125);
        this.hopLayer.append(g);
        this.hoppers.push({ g, boat: b, seat: k, order: order++ });
      }
    this.seatCount = lists.map((l) => l.length);
  }

  stopFilm() {
    if (!this.film) return;
    this.film = null;
    this.hopLayer.innerHTML = "";
    this.hoppers = [];
    this.boatLayer.innerHTML = "";
    this.canoes = [];
    (this.svg.querySelector(".walkers") as SVGGElement).innerHTML = "";
    (this.svg.querySelector(".shards") as SVGGElement).innerHTML = "";
    this.plankEl.style.opacity = "0";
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
    // on a narrow picture only the middle of the view shows (the sides are cropped): keep that part in the painting
    const aspect = this.el.clientWidth && this.el.clientHeight ? this.el.clientWidth / this.el.clientHeight : 16 / 9;
    const vis = Math.min(w, h * aspect);
    cx = Math.max(vis / 2, Math.min(SEA.w - vis / 2, cx));
    cy = Math.max(h / 2, Math.min(SEA.h - h / 2, cy));
    this.svg.setAttribute("viewBox", `${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);
  }

  private seat(boat: number, seat: number, bob: number) {
    const sp = this.spots[boat];
    const n = Math.max(1, this.seatCount[boat] ?? 1);
    const span = Math.min(150, 50 * (n - 1)) * sp.s;
    // feet down inside the hull, so the canoe's side hides their legs
    return { x: sp.x - span / 2 + (n === 1 ? 0 : (seat * span) / (n - 1)), y: sp.y - 44 * sp.s + bob };
  }

  private setCaption(text: string, on: boolean) {
    if (this.caption.textContent !== text) this.caption.textContent = text;
    this.caption.classList.toggle("on", on && !!text);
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
    const all = this.film.final ? 1e9 : now - this.film.start;
    const t = now / 1000;
    // ── the plank comes first
    const P = this.film.plank;
    if (P && all < P) return this.plankFrame(all, t);
    this.plankEl.style.opacity = "0";
    for (const w of this.walkers) w.g.style.opacity = "0";
    for (const r of this.plankRings) r.style.opacity = "0";
    const e = all - P;
    if (!this.centers) {
      this.centers = this.nails.map((p, i) => {
        let bb = { x: -40, y: -this.lens[i] / 2, width: 80, height: this.lens[i] / 2 };
        try {
          const b = p.getBBox();
          if (b.width > 0) bb = b;
        } catch {
          /* not drawn yet */
        }
        return { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2, scale: Math.min(1, 300 / Math.max(bb.width, bb.height, 1)) };
      });
    }
    // ── the pirate
    if (e < SNAP) this.setFace(4, "OUCH!");
    else if (e < LAND + 400) this.setFace(4, "SNAP!");
    else this.setFace(0, e < HOP0 + 2500 ? "Me boats!" : "");
    // ── the nails: shake, fly up, burst
    this.spinners.forEach((sp, i) => {
      const c = this.centers![i];
      const sx = TOES[i].x + c.x, sy = TOES[i].y + c.y;
      let x = sx, y = sy, rot = 0, scale = 1, op = 1;
      if (e < SNAP) {
        x += Math.sin(e / 23 + i) * 5 * (e / SNAP);
        rot = Math.sin(e / 31 + i) * 4 * (e / SNAP);
      } else if (e < SHATTER) {
        const u = (e - SNAP) / FLY;
        const ax = APEX.x + (i ? 60 : -60);
        x = lerp(sx, ax, ease(u));
        y = lerp(sy, APEX.y, u) - 4 * 160 * u * (1 - u);
        rot = (i ? 720 : -720) * ease(u);
        scale = lerp(1, c.scale, ease(u));
      } else {
        x = APEX.x + (i ? 60 : -60);
        y = APEX.y;
        scale = c.scale * (1 + clamp((e - SHATTER) / 150) * 0.6);
        op = 1 - clamp((e - SHATTER) / 150);
      }
      sp.setAttribute("transform", `translate(${(x - TOES[i].x).toFixed(1)} ${(y - TOES[i].y).toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${scale.toFixed(3)}) translate(${(-c.x).toFixed(1)} ${(-c.y).toFixed(1)})`);
      sp.style.opacity = String(op);
    });
    // ── the pieces fly down to where the boats will be
    this.shards.forEach((s, i) => {
      const sp = this.spots[s.to];
      if (e < SHATTER || e > LAND + 200) {
        s.el.style.opacity = "0";
        return;
      }
      const u = clamp((e - SHATTER) / SHARD_MS);
      const fx = APEX.x + (s.from ? 60 : -60), fy = APEX.y;
      const x = lerp(fx, sp.x + s.dx * (1 - u), u);
      const y = lerp(fy, sp.y - 10, u * u) - 220 * Math.sin(Math.PI * u) * (0.6 + (i % 3) * 0.2);
      s.el.style.opacity = u < 1 ? "1" : "0";
      s.el.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(s.spin * u).toFixed(1)}) scale(${(sp.s * 1.1).toFixed(3)})`);
    });
    // ── splash, and the canoes take over
    this.canoes.forEach((c, i) => {
      const sp = this.spots[i];
      const k = clamp((e - LAND) / 260);
      const bob = Math.sin(t * 2.2 + i) * 4 * sp.s;
      c.style.opacity = String(k);
      c.setAttribute("transform", `translate(${sp.x} ${sp.y + bob}) rotate(${(Math.sin(t * 1.7 + i) * 2).toFixed(2)}) scale(${sp.s.toFixed(3)})`);
      const r = (e - LAND) / 1100;
      const ring = this.rings[i];
      ring.style.opacity = r > 0 && r < 1 ? String(1 - r) : "0";
      if (r > 0 && r < 1) {
        ring.setAttribute("cx", String(sp.x));
        ring.setAttribute("cy", String(sp.y + 6));
        ring.setAttribute("rx", String((60 + r * 260) * sp.s));
        ring.setAttribute("ry", String((60 + r * 260) * sp.s * 0.18));
      }
    });
    // ── the crews hop off the end of the dock into the canoes
    const gap = this.film.hopGap;
    let hopped = 0;
    for (const h of this.hoppers) if (e >= HOP0 + h.order * gap + HOP_MS) hopped++;
    for (const h of this.hoppers) {
      const t0 = HOP0 + h.order * gap;
      const sp = this.spots[h.boat];
      const bob = Math.sin(t * 2.2 + h.boat) * 4 * sp.s;
      const to = this.seat(h.boat, h.seat, bob);
      let x: number, y: number, rot = 0, s = 1;
      if (e < t0) {
        // waiting in line on the dock, walking up as the ones ahead jump
        x = DOCK_END.x - Math.min(8, h.order - Math.min(hopped, h.order)) * 40;
        y = DOCK_END.y + Math.abs(Math.sin(t * 6 + h.order)) * -3;
      } else if (e < t0 + HOP_MS) {
        const u = (e - t0) / HOP_MS;
        x = lerp(DOCK_END.x, to.x, u);
        y = lerp(DOCK_END.y, to.y, u) - 4 * 170 * u * (1 - u);
        s = lerp(1, sp.s, u);
        rot = 360 * ease(u) * (h.order % 3 === 0 ? 1 : 0);
      } else {
        x = to.x;
        y = to.y;
        s = sp.s;
      }
      h.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)} 0 -39) scale(${s.toFixed(3)})`);
      h.g.style.opacity = e < HOP0 - 600 ? "0" : "1";
    }
    // (the picture's shape can change after the film starts: lay the boats out again if it does)
    if (this.el.clientWidth && this.isNarrow() !== this.narrow) {
      this.narrow = this.isNarrow();
      this.spots = boatSpots(this.spots.length, this.narrow);
    }
    // ── the camera: the pirate, up with the nails, then down over all the boats
    const lastY = this.spots.length ? Math.max(...this.spots.map((s) => s.y)) : 905;
    let boatsCam = { x: 1800, y: Math.min(1180, (880 + lastY) / 2 - 60), w: lastY > 1000 ? 1350 : 1120 };
    if (this.narrow && this.spots.length) {
      // fit every boat (and its crew) into the narrow picture
      const x0 = Math.min(...this.spots.map((p) => p.x - 220 * p.s)), x1 = Math.max(...this.spots.map((p) => p.x + 220 * p.s));
      // (room underneath for the caption)
      const y0 = Math.min(...this.spots.map((p) => p.y - 300 * p.s)), y1 = Math.max(...this.spots.map((p) => p.y + 70 * p.s)) + 180;
      const aspect = this.el.clientWidth / this.el.clientHeight;
      const w = Math.max((y1 - y0) * (16 / 9), (x1 - x0) * (16 / 9) / aspect);
      boatsCam = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w };
    }
    if (e < SNAP) this.cam(800, 450, 1600);
    else if (e < SHATTER) {
      const u = ease((e - SNAP) / FLY);
      this.cam(lerp(800, APEX.x - 100, u), lerp(450, 520, u), lerp(1600, 1400, u));
    } else {
      const u = ease(clamp((e - SHATTER) / 1200));
      if (this.film.final && this.film.myBoat >= 0 && this.spots[this.film.myBoat]) {
        // on a phone, before Toe Boats: your own boat, high up so the instructions don't cover it
        const sp = this.spots[this.film.myBoat];
        this.cam(sp.x, sp.y + 30 * sp.s, 760 * Math.max(0.7, sp.s));
      } else this.cam(lerp(APEX.x - 100, boatsCam.x, u), lerp(520, boatsCam.y, u), lerp(1400, boatsCam.w, u));
    }
    // the captions, one after the other: the boats, then the next round
    const [c1 = "", c2 = ""] = this.film.captions;
    this.setCaption(all >= this.film.times.second && c2 ? c2 : c1, all >= this.film.times.first);
  }

  /** The plank: it slides out, and each pirate on it walks to the end and drops into the sea. */
  private plankFrame(e: number, t: number) {
    this.setFace(2, e < 600 ? "Arrr…" : "");
    for (const sp of this.spinners) sp.style.opacity = "1";
    this.plankEl.style.opacity = "1";
    this.plankEl.setAttribute("transform", `translate(${(-(PLANK.x1 - PLANK.x0) * (1 - ease(clamp(e / 400)))).toFixed(1)} 0)`);
    for (const w of this.walkers) {
      const t0 = 300 + w.i * PLANK_GAP;
      let x: number, y: number, rot = 0, op = 1;
      if (e < t0) {
        x = PLANK.x0 - 60 - w.i * 50;
        y = PLANK.y;
      } else if (e < t0 + PLANK_WALK) {
        const u = (e - t0) / PLANK_WALK;
        x = lerp(PLANK.x0 - 60 - w.i * 50, PLANK.x1 - 20, u);
        y = PLANK.y - Math.abs(Math.sin(u * 14)) * 6;
        rot = Math.sin(u * 14) * 4;
      } else {
        const u = clamp((e - t0 - PLANK_WALK) / PLANK_FALL);
        x = PLANK.x1 - 20 + 90 * u;
        y = PLANK.y + 260 * u * u - 60 * Math.sin(Math.PI * u);
        rot = 160 * u;
        op = u < 1 ? 1 : 0;
      }
      w.g.style.opacity = String(op);
      w.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)} 0 -60)`);
      const r = (e - t0 - PLANK_WALK - PLANK_FALL) / 1000;
      const ring = this.plankRings[w.i];
      ring.style.opacity = r > 0 && r < 1 ? String(1 - r) : "0";
      if (r > 0 && r < 1) {
        ring.setAttribute("cx", String(PLANK.x1 + 70));
        ring.setAttribute("cy", String(PLANK.y + 250));
        ring.setAttribute("rx", String(40 + r * 220));
        ring.setAttribute("ry", String((40 + r * 220) * 0.2));
      }
    }
    void t;
    this.cam(1350, 690, 1250); // (the plank sits low on screen, clear of the result banner)
    // dramatic: "SO-AND-SO… AND SO-AND-SO… WALK THE PLANK!"
    const names = this.plankNames.map((n) => n.toUpperCase());
    const who = names.length ? `${names.join("… AND ")}… ` : "";
    this.setCaption(`${who}${names.length === 1 ? "WALKS" : "WALK"} THE PLANK!`, e > 300);
  }
}

// ════════════════════ the beach (after Toe Boats) ════════════════════
//
// First, everyone who didn't make the top 5 is thrown into the alligator pit, one after another.
// Then the finalists' toenail boats come racing in from the sea and smash on the shore; each
// finalist climbs out of the wreck holding a shard of toenail in a black glove (their paddle for
// the Drunk as Nails). The last frame is the background before the Drunk as Nails.

const PIT = { x: 1330, y: 660, rx: 190, ry: 52 };
const THROW_MS = 750;
const SAIL_MS = 1000;
const SMASH_GAP = 180;
const pitGap = (n: number) => Math.min(420, 3200 / Math.max(1, n));
const pitMs = (n: number) => (n ? 500 + (n - 1) * pitGap(n) + THROW_MS + 700 : 0);

export class BeachScene {
  readonly el: HTMLElement;
  private svg: SVGSVGElement;
  private finals: { g: SVGGElement; boat: SVGGElement; glove: SVGImageElement; seed: string; spot: { x: number; y: number }; shards: SVGPathElement[] }[] = [];
  private victims: { g: SVGGElement; from: { x: number; y: number } }[] = [];
  private gators: SVGTextElement[] = [];
  private caption: HTMLElement;
  private key = "";
  private film = { start: 0, final: false, focus: "", pit: 0 };

  constructor(box: HTMLElement) {
    this.el = document.createElement("div");
    this.el.className = "beach-scene";
    this.el.innerHTML = uniqueIds(`
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <radialGradient id="pitg"><stop offset="0" stop-color="#0d0804"/><stop offset=".7" stop-color="#2a1a0c"/><stop offset="1" stop-color="#6b4a22"/></radialGradient>
          <linearGradient id="bnail" x1="0" x2="1"><stop offset="0" stop-color="#f3e7b0"/><stop offset=".55" stop-color="#e2cf86"/><stop offset="1" stop-color="#b89b4c"/></linearGradient>
        </defs>
        <image href="/art/beach.webp" x="0" y="0" width="1600" height="900" preserveAspectRatio="xMidYMid slice"/>
        <g class="pit"><ellipse cx="${PIT.x}" cy="${PIT.y}" rx="${PIT.rx}" ry="${PIT.ry}" fill="url(#pitg)" stroke="#4a3010" stroke-width="6"/></g>
        <g class="gators"></g>
        <g class="victims"></g>
        <g class="finals"></g>
      </svg>
      <div class="toe-caption beach-caption"></div>`);
    box.append(this.el);
    this.svg = this.el.querySelector("svg")!;
    this.caption = this.el.querySelector(".beach-caption")!;
    const gl = this.svg.querySelector(".gators")!;
    for (let i = 0; i < 5; i++) {
      const tx = document.createElementNS(SVGNS, "text");
      tx.textContent = "🐊";
      tx.setAttribute("font-size", "70");
      tx.setAttribute("text-anchor", "middle");
      gl.append(tx);
      this.gators.push(tx);
    }
    const loop = () => {
      if (!this.el.isConnected) return;
      this.frame();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** From `start`: `pit` go in the alligator pit, then `finalists` smash ashore. `focus`: the pirate the camera ends on (your own). */
  play(start: number, finalists: string[], pit: string[], opts: { final?: boolean; focus?: string; captionAll?: string; captionMe?: string } = {}) {
    const key = `${start}:${opts.final}:${opts.focus}:${finalists.join(",")}:${pit.join(",")}`;
    if (key === this.key) return;
    this.key = key;
    this.film = { start, final: !!opts.final, focus: opts.focus && finalists.includes(opts.focus) ? opts.focus : "", pit: pitMs(pit.length) };
    // the pit's victims stand in a crowd behind it
    const vl = this.svg.querySelector(".victims")!;
    vl.innerHTML = "";
    this.victims = pit.map((seed, i) => {
      const g = miniPirate(seed, 150);
      vl.append(g);
      const row = Math.floor(i / 8), col = i % 8;
      return { g, from: { x: 1150 + col * 60 + row * 30, y: 560 - row * 25 } };
    });
    // the finalists' spots on the sand
    const fl = this.svg.querySelector(".finals")!;
    fl.innerHTML = "";
    const n = finalists.length;
    this.finals = finalists.map((seed, i) => {
      const spot = { x: 470 + (n === 1 ? 230 : (i * 500) / (n - 1)), y: 850 - (i % 2) * 25 };
      const boat = document.createElementNS(SVGNS, "g");
      boat.innerHTML = `<image href="/art/canoe-side.webp" x="-210" y="-${CANOE_SIDE_H - 40}" width="420" height="${CANOE_SIDE_H}"/>`;
      fl.append(boat);
      const shards = Array.from({ length: 5 }, (_, k) => {
        const p = document.createElementNS(SVGNS, "path");
        const r = 14 + k * 4;
        p.setAttribute("d", `M${-r} 0 L0 ${-r} L${r} ${r * 0.3} Z`);
        p.setAttribute("fill", "#e2cf86");
        p.setAttribute("stroke", "#8a6a48");
        p.setAttribute("stroke-width", "2");
        fl.append(p);
        return p;
      });
      const g = miniPirate(seed, 230);
      const glove = document.createElementNS(SVGNS, "image");
      glove.setAttribute("href", "/art/glove-nail.webp");
      glove.setAttribute("width", "120");
      glove.setAttribute("height", "120");
      glove.setAttribute("x", "8");
      glove.setAttribute("y", "-150");
      g.append(glove);
      fl.append(g);
      return { g, boat, glove, seed, spot, shards };
    });
    this.caption.textContent = "";
    this.captions = { all: opts.captionAll ?? "", me: opts.captionMe ?? "" };
  }
  private captions = { all: "", me: "" };
  private aspect() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    return w && h ? w / h : 16 / 9;
  }

  private cam(cx: number, cy: number, w: number) {
    w = Math.min(1600, w);
    const h = (w * 9) / 16;
    // on a narrow picture only the middle shows: keep that part inside the painting
    const vis = Math.min(w, h * this.aspect());
    cx = Math.max(vis / 2, Math.min(1600 - vis / 2, cx));
    cy = Math.max(h / 2, Math.min(900 - h / 2, cy));
    this.svg.setAttribute("viewBox", `${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);
  }

  private frame() {
    const now = serverNow();
    const all = this.film.final ? 1e9 : now - this.film.start;
    const t = now / 1000;
    this.el.style.opacity = String(clamp(all / 500));
    // ── the alligator pit
    const gap = pitGap(this.victims.length);
    let chomp = 0;
    this.victims.forEach((v, i) => {
      const t0 = 500 + i * gap;
      let x = v.from.x, y = v.from.y, rot = 0, s = 1, op = 1;
      if (all >= t0 && all < t0 + THROW_MS) {
        const u = (all - t0) / THROW_MS;
        const to = { x: PIT.x + (((i * 47) % 120) - 60), y: PIT.y + 10 };
        x = lerp(v.from.x, to.x, u);
        y = lerp(v.from.y, to.y, u) - 260 * Math.sin(Math.PI * u);
        rot = 540 * u * (i % 2 ? 1 : -1);
        s = 1 - 0.5 * u * u;
      } else if (all >= t0 + THROW_MS) op = 0;
      else y += Math.abs(Math.sin(t * 5 + i)) * -4; // nervous
      if (all >= t0 + THROW_MS && all < t0 + THROW_MS + 500) chomp = 1;
      v.g.style.opacity = String(op);
      v.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)} 0 -75) scale(${s.toFixed(3)})`);
    });
    this.gators.forEach((g, i) => {
      const a = (i / this.gators.length) * Math.PI * 2 + t * 0.4;
      const snap = chomp ? Math.abs(Math.sin(t * 18 + i)) : Math.abs(Math.sin(t * 2 + i)) * 0.2;
      g.setAttribute("x", (PIT.x + Math.cos(a) * PIT.rx * 0.6).toFixed(1));
      g.setAttribute("y", (PIT.y + 22 + Math.sin(a) * PIT.ry * 0.45).toFixed(1));
      g.setAttribute("transform", `rotate(${(-snap * 25).toFixed(1)} ${(PIT.x + Math.cos(a) * PIT.rx * 0.6).toFixed(1)} ${(PIT.y + Math.sin(a) * PIT.ry * 0.45).toFixed(1)})`);
    });
    // ── the boats smash ashore, the finalists climb out holding a toenail in a black glove
    const e = all - this.film.pit;
    this.finals.forEach((f, i) => {
      const t0 = 300 + i * SMASH_GAP;
      const land = { x: f.spot.x - 80, y: f.spot.y + 10 };
      const from = { x: -250 - i * 60, y: 640 + i * 20 };
      const u = clamp((e - t0) / SAIL_MS);
      const hit = e >= t0 + SAIL_MS;
      f.boat.style.opacity = hit || e < t0 ? "0" : "1";
      f.boat.setAttribute("transform", `translate(${lerp(from.x, land.x, ease(u)).toFixed(1)} ${(lerp(from.y, land.y, u) + Math.sin(t * 6 + i) * 4).toFixed(1)}) rotate(${(-6 + Math.sin(t * 5 + i) * 3).toFixed(1)}) scale(.55)`);
      // the wreck: pieces of toenail fly up and fall on the sand
      const k = (e - t0 - SAIL_MS) / 900;
      f.shards.forEach((p, j) => {
        if (k < 0 || k > 1) return (p.style.opacity = "0");
        p.style.opacity = String(1 - k * 0.6);
        const dx = (j - 2) * 60 * k, dy = -220 * Math.sin(Math.PI * k) * (0.6 + j * 0.12) + 40 * k;
        p.setAttribute("transform", `translate(${(land.x + dx).toFixed(1)} ${(land.y - 40 + dy).toFixed(1)}) rotate(${(k * 400 * (j % 2 ? 1 : -1)).toFixed(1)})`);
      });
      // the pirate: tumbles out of the wreck onto their feet
      const p = clamp((e - t0 - SAIL_MS) / 600);
      const x = lerp(land.x, f.spot.x, p), y = lerp(land.y - 30, f.spot.y, p) - 120 * Math.sin(Math.PI * p);
      const sway = p >= 1 ? Math.sin(t * 1.6 + i) * 3 : (1 - p) * 360;
      f.g.style.opacity = hit ? "1" : "0";
      f.g.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${sway.toFixed(1)} 0 -115)`);
      f.glove.style.opacity = p >= 1 ? "1" : "0";
      if (this.film.focus) f.g.style.opacity = !hit ? "0" : f.seed === this.film.focus ? "1" : String(1 - clamp((e - 3600) / 900));
    });
    // ── the camera
    const done = 300 + this.finals.length * SMASH_GAP + SAIL_MS + 800;
    const me = this.finals.find((f) => f.seed === this.film.focus);
    // the pit and the crowd behind it (about 640 wide) must fit even a narrow phone picture
    if (all < this.film.pit) this.cam(1300, 620, Math.max(1150, (660 * 16) / (9 * this.aspect())));
    else {
      const u = ease(clamp((e - done) / 1400));
      let to = { x: 820, y: 640, w: 1250 };
      // (zoom right in on your own pirate only on a narrow phone picture; wide screens keep the whole line)
      const narrow = this.el.clientWidth / Math.max(1, this.el.clientHeight) < 1.5;
      if (me) to = narrow ? { x: me.spot.x + 30, y: me.spot.y - 120, w: 700 } : { x: 820, y: 640, w: 1250 };
      this.cam(lerp(800, to.x, u), lerp(600, to.y, u), lerp(1500, to.w, u));
    }
    const text = all < this.film.pit ? "INTO THE ALLIGATOR PIT!" : e > done + 600 ? (me ? this.captions.me : this.captions.all) : "";
    if (this.caption.textContent !== text) this.caption.textContent = text;
    this.caption.classList.toggle("on", !!text && (all < this.film.pit ? all > 400 : true));
  }
}
