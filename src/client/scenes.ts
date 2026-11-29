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

// ════════════════════ the crew (8 painted pirates, one picked by each player's key) ════════════════════

/** Which of the 8 painted pirates (public/art/crew-1..8.webp) a player gets: always the same one. */
export function crewOf(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return 1 + (h % 8);
}
export const crewImg = (seed: string) => `/art/crew-${crewOf(seed)}.webp`;
export const crewHead = (seed: string) => `/art/head-${crewOf(seed)}.webp`;

/** Where each painted crew pirate's mouth is, as a share of his picture's width and height. */
export const CREW_MOUTH: [number, number][] = [[0.59, 0.158], [0.525, 0.14], [0.56, 0.13], [0.53, 0.095], [0.57, 0.12], [0.54, 0.138], [0.51, 0.098], [0.515, 0.137]];
/** Each crew picture's width ÷ height (public/art/crew-N.webp are 400 px tall). */
const CREW_ASPECT = [214, 243, 233, 204, 228, 191, 207, 213].map((w) => w / 400);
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
/** (old drawn canoe, unused) */
const CANOE_PATH = "M-190 -46 Q-150 34 0 38 Q150 34 190 -46 Q160 -6 0 -2 Q-160 -6 -190 -46 Z";
/** The painted toenail canoe from the side (public/art/canoe-side.webp), 420 px long, waterline at y = 0,
 *  with a little pennant in the team's colour on a stick at the back. */
const CANOE_SIDE = `<line x1="182" y1="-40" x2="182" y2="-150" stroke="#5a3a1a" stroke-width="5"/><path class="pennant" d="M184 -150 L250 -132 L184 -114 Z"/>
  <image href="/art/canoe-side.webp" x="-210" y="-${CANOE_SIDE_H - 40}" width="420" height="${CANOE_SIDE_H}"/>`;

// The film, in ms from the end of game 1
const SNAP = 700; // shaking, then SNAP
const FLY = 1800; // flight time
const LAND = SNAP + FLY;
const HOP0 = LAND + 700; // first pirate hops in
const HOP_GAP = 260;
const HOP_MS = 650;
const BOATS = [
  { x: 1720, y: 905 },
  { x: 2090, y: 905 },
];
const DOCK_END = { x: 1290, y: 762 };
const PER_BOAT = 5; // most pirates drawn in one canoe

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
  private pirateImg: SVGImageElement;
  private sayEl: HTMLElement;
  private caption: HTMLElement;
  private floats: HTMLElement;
  private seen = 0;
  private lens = [30, 30];
  private target = [30, 30];
  private faceLevel = -1;
  private film: { start: number; final: boolean; key: string; myBoat: number } | null = null;
  private centers: { x: number; y: number; scale: number }[] | null = null;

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
        <image class="pirate" href="/art/pirate-0.webp" x="${PIRATE.x}" y="${PIRATE.y}" width="${PIRATE.w * PIRATE.s}" height="${PIRATE.h * PIRATE.s}"/>
        <g class="hoppers"></g>
        <g class="canoes"></g>
        <g class="rings"></g>
        <g class="nails"></g>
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
    const ng = this.svg.querySelector(".nails")!;
    const nailId = this.svg.querySelector('linearGradient[id^="nailg"]')!.id;
    for (const toe of TOES) {
      const g = document.createElementNS(SVGNS, "g");
      g.setAttribute("transform", `translate(${toe.x} ${toe.y})`);
      const spin = document.createElementNS(SVGNS, "g");
      const p = document.createElementNS(SVGNS, "path");
      p.setAttribute("fill", `url(#${nailId})`);
      p.setAttribute("stroke", "#8a6a48");
      p.setAttribute("stroke-width", "2");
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
      c.innerHTML = CANOE_SIDE;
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
   * Play the film from `start` (server ms): the nails snap off, fly off the dock, splash down as canoes
   * and the crews hop in. `final` jumps straight to the last frame (the background before game 2).
   * `nailLens` are the nails' lengths when they snapped (from the scores).
   */
  playFilm(start: number, crews: Crew[], opts: { final?: boolean; nailLens?: number[]; caption?: string; myBoat?: number } = {}) {
    const key = `${start}:${opts.final}:${opts.myBoat}:${crews.map((c) => c.seeds.join(",") + c.color).join("|")}`;
    if (this.film?.key === key) return;
    this.film = { start, final: !!opts.final, key, myBoat: opts.myBoat ?? -1 };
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
        const g = miniPirate(seed, 125);
        this.hopLayer.append(g);
        this.hoppers.push({ g, boat: b, seat: k, order: order++ });
      }
    this.canoes.forEach((c, i) => {
      const flag = c.querySelector(".pennant") as SVGPathElement;
      flag.style.display = crews[i]?.color ? "" : "none";
      flag.setAttribute("fill", crews[i]?.color ?? "#fff");
    });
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
    cx = Math.max(w / 2, Math.min(SEA.w - w / 2, cx));
    cy = Math.max(h / 2, Math.min(SEA.h - h / 2, cy));
    this.svg.setAttribute("viewBox", `${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`);
  }

  private seat(boat: number, seat: number, bob: number) {
    const n = Math.max(1, this.seatCount[boat] ?? 1);
    const span = Math.min(150, 38 * (n - 1)); // (the hull is only deep enough in the middle)
    // feet down inside the hull, so the canoe's side hides their legs
    return { x: BOATS[boat].x - span / 2 + (n === 1 ? 0 : (seat * span) / (n - 1)), y: BOATS[boat].y - 44 + bob };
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
    // (the picture is ${SEA.w}×${SEA.h}; the camera never leaves it)
    else if (e < LAND) {
      const u = ease((e - SNAP) / FLY);
      const ax = (pos[0].x + pos[1].x) / 2, ay = (pos[0].y + pos[1].y) / 2;
      this.cam(lerp(800, ax, u), lerp(450, Math.min(Math.max(ay, 450), 760), u * 0.9), lerp(1600, 1150, u));
    } else {
      const u = ease(clamp((e - LAND - 300) / 900));
      // (the last frame sits lower, so the boats show under the next game's instructions)
      // (on a phone, before game 2: your own boat, high up so the instructions don't cover it)
      if (this.film.final && this.film.myBoat >= 0) this.cam(BOATS[this.film.myBoat].x, 1060, 1260);
      else this.cam(lerp(1905, 1730, u), lerp(780, this.film.final ? 700 : 760, u), lerp(1150, 1260, u));
    }
    this.caption.classList.toggle("on", !!this.caption.textContent && e > LAND + 500);
  }
}

// ════════════════════ the beach (after game 2) ════════════════════

const B_START = 500; // first pirate hops out (ms after the beach appears)
const B_GAP = 280;
const B_HOP = 600;
const SHORE_BOAT = { x: 330, y: 700 }; // pulled up on the wet sand, lower left of the painted beach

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
        <image href="/art/beach.webp" x="0" y="0" width="1600" height="900" preserveAspectRatio="xMidYMid slice"/>
        <g class="bboat" transform="translate(${SHORE_BOAT.x} ${SHORE_BOAT.y}) rotate(-6)"><image href="/art/canoe-side.webp" x="-210" y="-${CANOE_SIDE_H - 40}" width="420" height="${CANOE_SIDE_H}"/></g>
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
      const g = miniPirate(seed, 230);
      g.classList.add("bp");
      layer.append(g);
      const seat = { x: SHORE_BOAT.x - 120 + (n === 1 ? 120 : (i * 240) / Math.max(1, n - 1)), y: SHORE_BOAT.y - 10 };
      this.crew[i] = { g, seed, seat, spot: spots[i] };
    }
    this.caption.textContent = this.film.focus ? (opts.captionMe ?? "") : (opts.captionAll ?? "");
  }

  private cam(cx: number, cy: number, w: number) {
    w = Math.min(1600, w);
    const h = (w * 9) / 16;
    cx = Math.max(w / 2, Math.min(1600 - w / 2, cx));
    cy = Math.max(h / 2, Math.min(900 - h / 2, cy));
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
      // on your phone the others wander off once everyone's ashore, leaving just your pirate
      if (this.film.focus) c.g.style.opacity = c.seed === this.film.focus ? "1" : String(1 - clamp((e - (B_START + n * B_GAP + B_HOP + 200)) / 900));
      c.g.classList.toggle("has-mug", mug);
    });
    // the camera: the whole beach, then in on the line of pirates, or right in on your own pirate
    const allOut = B_START + n * B_GAP + B_HOP + 200;
    const u = ease(clamp((e - allOut) / 1400));
    const me = this.crew.find((c) => c.seed === this.film.focus);
    let to = { x: 1000, y: this.film.final ? 600 : 700, w: Math.max(900, Math.min(1500, n * 120 + 400)) };
    if (me) to = { x: me.spot.x, y: me.spot.y - 40 * me.spot.s, w: 760 };
    this.cam(lerp(800, to.x, u), lerp(450, to.y, u), lerp(1600, to.w, u));
    this.caption.classList.toggle("on", !!this.caption.textContent && e > allOut + 1200);
  }
}
