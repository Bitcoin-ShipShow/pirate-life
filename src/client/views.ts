// The live picture of whichever game is on, as the audience sees it: the broadcast board uses it
// full screen, and knocked-out players watch it on their phones.

import { SPEED } from "../shared/river.ts";
import { SLICES } from "../shared/wheel.ts";
import type { PubState } from "../shared/types.ts";
import { serverNow } from "./net.ts";
import { autoCanvas, boatNow, drawRiver, drinkerSvg, drunkLevel, esc, fmt, nameOf, nailLength, pic, riverFor, ToeScene, BeachScene, wheelNow, wheelSvg, crewHead } from "./ui.ts";
import { alive } from "../shared/types.ts";

const BOATS_CAPTION = "The toenails are now your boats!";
const BEACH_ALL = "Everyone ashore! Grab a stein… 🍺";
const BEACH_ME = "This is your pirate. Get them drunk! 🍺";
/** After game 2 the lanes show the sinking/landing for this long, then the beach film starts. */
const BEACH_AFTER = 3200;

export class ShowView {
  private s: PubState | null = null;
  private mode = "";
  private toe: ToeScene | null = null;
  private lanes: { ctx: CanvasRenderingContext2D; size: { w: number; h: number } }[] = [];
  private tables = new Map<string, HTMLElement>();
  private beach: BeachScene | null = null;
  private base: string;

  /** `me`: on a player's phone, the camera ends on their own pirate. */
  /** `backdrop`: behind a phone's instructions (the whole pirate shows at the top for game 1). */
  constructor(private box: HTMLElement, private opts: { me?: string; backdrop?: boolean } = {}) {
    this.base = box.className;
  }

  render(s: PubState) {
    this.s = s;
    // canoe intro = the boats bobbing (the end of the toenail film); drunk intro = the beach
    const mode = s.stage === "warmup" ? "warmup" : s.stage === "toenail" ? "toenail" : s.stage === "canoe" ? (s.phase === "intro" ? "boats" : "canoe") : s.stage === "drunk" ? (s.phase === "intro" ? "beach" : "drunk") : "";
    if (mode !== this.mode) this.build(mode);
    if (mode === "toenail") this.toenail(s);
    if (mode === "boats") {
      const mine = this.opts.me ? s.canoe!.teams.findIndex((t) => t.members.includes(this.opts.me!)) : -1;
      this.toe!.playFilm(0, s.canoe!.teams.map((t) => ({ seeds: t.members, color: t.color })), { final: true, myBoat: this.opts.me ? Math.max(0, mine) : undefined });
    }
    if (mode === "beach") this.beach!.play(0, Object.keys(s.drunk!.drinkers), { final: true, focus: this.opts.me, captionMe: BEACH_ME });
    if (mode === "drunk") this.drunk(s);
    if (mode === "canoe") {
      this.canoeScores(s);
      // game 2 is over: the winners' canoe beaches and they hop out (a film over the river)
      if (s.phase === "over" && s.result?.stage === "canoe") {
        this.beach ??= new BeachScene(this.box);
        this.beach.play(s.deadline + BEACH_AFTER, alive(s), { focus: this.opts.me, captionAll: BEACH_ALL, captionMe: BEACH_ME });
      } else if (this.beach) {
        this.beach.el.remove();
        this.beach = null;
      }
    }
  }

  private build(mode: string) {
    this.mode = mode;
    this.box.innerHTML = "";
    this.toe = null;
    this.lanes = [];
    this.tables.clear();
    this.beach = null;
    this.box.className = `${this.base} show-view sv-${mode || "none"}`;
    if (mode === "boats") this.toe = new ToeScene(this.box, { words: false });
    if (mode === "warmup") this.toe = new ToeScene(this.box, { words: false, fit: this.opts.backdrop ? "top" : undefined });
    if (mode === "beach") this.beach = new BeachScene(this.box);
    if (mode === "toenail") {
      this.toe = new ToeScene(this.box, { words: !this.opts.backdrop, fit: this.opts.backdrop ? "top" : undefined });
      this.box.insertAdjacentHTML("beforeend", `<div class="sv-scores"><div class="sv-team t0"></div><div class="sv-team t1"></div></div>`);
    }
    if (mode === "canoe") {
      for (let i = 0; i < 2; i++) {
        const lane = document.createElement("div");
        lane.className = `sv-lane t${i}`;
        lane.innerHTML = `<div class="sv-lane-h"></div>`;
        this.box.append(lane);
        const { ctx, size } = autoCanvas(lane);
        this.lanes.push({ ctx, size });
      }
      const loop = (t: number) => {
        if (this.mode !== "canoe" || !this.box.isConnected) return;
        if (this.s) this.drawLanes(this.s, t);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
    if (mode === "drunk") {
      this.box.insertAdjacentHTML("beforeend", `<div class="sv-table"></div>`);
      // every pirate's wheel turns live, so the audience sees each stop
      const spin = () => {
        if (this.mode !== "drunk" || !this.box.isConnected) return;
        const d = this.s?.drunk;
        if (d) {
          const live = this.s!.phase === "play";
          for (const [pk, el] of this.tables) {
            const k = d.drinkers[pk];
            const disc = el.querySelector(".wheel-disc") as SVGGElement | null;
            if (k && disc) disc.style.transform = `rotate(${live ? wheelNow(k) : (k.last?.angle ?? wheelNow(k))}deg)`;
            el.classList.toggle("drinking", live && serverNow() < k?.spin.startAt);
          }
        }
        requestAnimationFrame(spin);
      };
      requestAnimationFrame(spin);
    }
  }

  private toenail(s: PubState) {
    const toe = s.toe!;
    this.box.classList.toggle("filming", s.phase === "over");
    if (s.phase === "over") {
      // the film: nails snap off and become boats; the pirates still in hop aboard
      const still = alive(s);
      const crews = [0, 1].map((b) => ({ seeds: still.filter((_, i) => i % 2 === b) }));
      this.toe!.playFilm(s.deadline, crews, { nailLens: toe.teams.map((t) => nailLength(t.score, toe.scale)), caption: BOATS_CAPTION });
    } else {
      this.toe!.stopFilm();
      this.toe!.update(s);
    }
    s.toe!.teams.forEach((t, i) => {
      const el = this.box.querySelector(`.sv-team.t${i}`) as HTMLElement;
      const top = t.words.slice(0, 1)[0];
      el.innerHTML = `<b style="color:${t.color}">${esc(t.name)}</b><span class="sv-pts">${fmt(t.score)}</span><small>${t.members.length} pirates${top ? ` · last: ${esc(top.w)}` : ""}</small>`;
    });
  }

  private canoeScores(s: PubState) {
    s.canoe!.teams.forEach((t, i) => {
      const h = this.box.querySelector(`.sv-lane.t${i} .sv-lane-h`) as HTMLElement;
      const won = s.phase === "over" && s.result?.stage === "canoe" ? (s.result.winner === i ? " 🏝️ ASHORE!" : " 🌊 SUNK!") : "";
      h.innerHTML = `<b style="color:${t.color}">${esc(t.name)}</b> <span class="sv-pts">${fmt(t.score)}</span>${won}`;
    });
  }

  private drawLanes(s: PubState, t: number) {
    const river = riverFor(s);
    const c = s.canoe;
    if (!river || !c) return;
    const running = s.phase === "play" && serverNow() >= s.goAt;
    const over = s.phase === "over" && s.result?.stage === "canoe";
    const since = over ? Math.max(0, serverNow() - s.deadline) : 0;
    c.teams.forEach((team, i) => {
      const lane = this.lanes[i];
      if (!lane || !lane.size.w) return;
      const b = boatNow(river, team.boat, c.simAt, running);
      if (over && s.result!.winner === i) b.d = Math.min(river.length - 54, b.d + (since / 1000) * SPEED * 0.8);
      drawRiver(lane.ctx, lane.size.w, lane.size.h, river, b, new Set(team.got), {
        color: team.color,
        faces: team.members.map((pk) => crewHead(pk)),
        t,
        sinking: over && s.result!.winner !== i ? Math.min(1, since / 2500) : 0,
      });
    });
  }

  private drunk(s: PubState) {
    const table = this.box.querySelector(".sv-table") as HTMLElement;
    const d = s.drunk!;
    const limit = s.settings.drunkLimit;
    const pks = Object.keys(d.drinkers).sort((a, b) => d.drinkers[b].total - d.drinkers[a].total);
    table.style.setProperty("--n", String(Math.min(6, Math.ceil(Math.sqrt(Math.max(1, pks.length)) * 1.4))));
    for (const pk of Object.keys(d.drinkers)) {
      let el = this.tables.get(pk);
      if (!el) {
        el = document.createElement("div");
        el.className = "drinker";
        el.innerHTML = `<div class="dk-row">${drinkerSvg(pk)}<div class="dk-wheel">${wheelSvg()}</div></div><div class="dk-name">${esc(nameOf(s, pk))}</div><div class="meter"><i></i><span></span></div><div class="dk-pop"></div>`;
        table.append(el);
        this.tables.set(pk, el);
      }
      const k = d.drinkers[pk];
      const lvl = drunkLevel(k.total, limit);
      el.style.setProperty("--lvl", lvl.toFixed(3));
      el.style.order = String(pks.indexOf(pk));
      (el.querySelector(".meter i") as HTMLElement).style.width = `${lvl * 100}%`;
      (el.querySelector(".meter span") as HTMLElement).textContent = `${k.total} / ${limit}`;
      el.classList.toggle("sick", d.sick === pk);
      const pop = el.querySelector(".dk-pop") as HTMLElement;
      const key = k.last ? `${k.spins}:${k.last.doubled}` : "";
      if (k.last && pop.dataset.key !== key && serverNow() - k.last.at < 2500) {
        pop.dataset.key = key;
        const sl = SLICES[k.last.slice];
        pop.innerHTML = `${sl.emoji} ${k.last.doubled ? "<b>DOUBLE!</b> " : ""}+${k.last.got}`;
        (el.querySelector(".drinker-drink") as HTMLElement).textContent = k.last.doubled ? sl.emoji + sl.emoji : sl.emoji;
        pop.classList.remove("on");
        void pop.offsetWidth;
        pop.classList.add("on");
        if (k.last.doubled || sl.drinks >= 5) el.classList.add("glug");
        setTimeout(() => el!.classList.remove("glug"), 900);
      }
    }
    for (const [pk, el] of this.tables) if (!d.drinkers[pk]) (el.remove(), this.tables.delete(pk));
  }
}
