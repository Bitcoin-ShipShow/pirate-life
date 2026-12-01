// The live picture of whichever game is on, as the audience sees it: the broadcast board uses it
// full screen, and knocked-out players watch it on their phones.

import type { PubState } from "../shared/types.ts";
import { alive } from "../shared/types.ts";
import { serverNow } from "./net.ts";
import { STATS_MS } from "./scenes.ts";
import { autoCanvas, boatNow, drawArena, drawBoat, drawCourse, nameOf, nailLength, raceTime, riverFor, ToeScene, BeachScene, crewHead } from "./ui.ts";

/** The captions after Pirate's Toes, one after the other. */
const BOATS_CAPTIONS = ["The nails are now your boats! You're in teams of three.", "Get ready for the next round. Only 5 pirates will make it out alive."];
const BEACH_ALL = "Next up: Drunk as Nails. Grab your toenails!";
const BEACH_ME = "You made the final! Grab your toenail…";
/** After Toe Boats, the race stays on screen this long, then the beach film starts. */
export const BEACH_AFTER = 3000;

export class ShowView {
  private s: PubState | null = null;
  private mode = "";
  private toe: ToeScene | null = null;
  private canvas: { ctx: CanvasRenderingContext2D; size: { w: number; h: number } } | null = null;
  private beach: BeachScene | null = null;
  private base: string;

  /** `me`: on a player's phone, the camera ends on their own pirate. */
  /** `backdrop`: behind a phone's instructions (the whole pirate shows at the top for game 1). */
  constructor(private box: HTMLElement, private opts: { me?: string; backdrop?: boolean } = {}) {
    this.base = box.className;
  }

  render(s: PubState) {
    this.s = s;
    const mode =
      s.stage === "warmup" ? "warmup"
      : s.stage === "toenail" ? "toenail"
      : s.stage === "canoe" ? (s.phase === "hold" ? "boats" : "canoe")
      : s.stage === "drunk" ? (s.phase === "hold" || s.phase === "intro" ? "gloves" : "drunk")
      : "";
    if (mode !== this.mode) this.build(mode);
    if (mode === "toenail") this.toenail(s);
    if (mode === "boats") {
      const teams = s.canoe!.teams;
      const mine = this.opts.me ? teams.findIndex((t) => t.members.includes(this.opts.me!)) : -1;
      this.toe!.playFilm(0, teams.map((t) => ({ seeds: t.members, color: t.color })), { final: true, myBoat: this.opts.me ? Math.max(0, mine) : undefined });
    }
    if (mode === "gloves") this.beach!.play(0, Object.keys(s.drunk!.drinkers), [], { final: true, focus: this.opts.me });
    if (mode === "canoe") {
      // the race is over: the alligator pit, then the finalists' boats smash on the shore
      const r = s.result;
      if (s.phase === "over" && r?.stage === "canoe") {
        this.beach ??= new BeachScene(this.box);
        this.beach.play(s.deadline + BEACH_AFTER, alive(s), r.pit ?? [], { focus: this.opts.me, captionAll: BEACH_ALL, captionMe: BEACH_ME });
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
    this.canvas = null;
    this.beach = null;
    this.box.className = `${this.base} show-view sv-${mode || "none"}`;
    if (mode === "boats") this.toe = new ToeScene(this.box, { words: false });
    if (mode === "warmup") this.toe = new ToeScene(this.box, { words: false, fit: this.opts.backdrop ? "top" : undefined });
    if (mode === "gloves") this.beach = new BeachScene(this.box);
    if (mode === "toenail") {
      this.toe = new ToeScene(this.box, { words: !this.opts.backdrop, fit: this.opts.backdrop ? "top" : undefined });
      this.box.insertAdjacentHTML("beforeend", `<div class="sv-scores"><div class="sv-team t0"></div><div class="sv-team t1"></div></div>`);
    }
    if (mode === "canoe" || mode === "drunk") {
      const holder = document.createElement("div");
      holder.className = "sv-canvas";
      this.box.append(holder);
      const c = autoCanvas(holder);
      this.canvas = { ctx: c.ctx, size: c.size };
      const loop = (t: number) => {
        if (this.mode !== mode || !this.box.isConnected) return;
        if (this.s && this.canvas!.size.w) mode === "canoe" ? this.drawRace(this.s, t) : this.drawDrunk(this.s);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  }

  private toenail(s: PubState) {
    const toe = s.toe!;
    this.box.classList.toggle("filming", s.phase === "over");
    if (s.phase === "over") {
      // the film: the lowest scorers walk the plank, the nails shatter into boats, the crews hop aboard
      const crews = (s.result?.crews ?? []).map((seeds) => ({ seeds }));
      // (the film starts once the big stats box has shrunk away)
      this.toe!.playFilm(s.deadline + STATS_MS, crews, { nailLens: toe.teams.map((t) => nailLength(t.score, toe.scale)), captions: BOATS_CAPTIONS, plank: s.result?.plank ?? [], plankNames: (s.result?.plank ?? []).map((pk) => nameOf(s, pk)) });
    } else {
      this.toe!.stopFilm();
      this.toe!.update(s);
    }
    s.toe!.teams.forEach((t, i) => {
      const el = this.box.querySelector(`.sv-team.t${i}`) as HTMLElement;
      el.innerHTML = `<b style="color:${t.color}">${t.name}</b><span class="sv-pts">${Math.round(t.score).toLocaleString("en-US")}</span>`;
    });
  }

  /** Every boat on one river. The camera follows the leaders; boats too far behind to fit sit
   *  along the bottom edge, faded. */
  private drawRace(s: PubState, t: number) {
    const river = riverFor(s);
    const c = s.canoe;
    if (!river || !c) return;
    const { ctx, size } = this.canvas!;
    const { w, h } = size;
    const running = (s.phase === "play" || s.phase === "practice") && serverNow() >= s.goAt;
    const rt = running || s.phase === "over" ? Math.min(raceTime(s), (s.deadline - s.goAt) / 1000) : 0;
    const boats = c.teams.map((tm) => boatNow(river, tm.boat, c.simAt, running, s.goAt));
    const scale = Math.max(14, Math.min(w / 46, h / 26));
    const leadD = Math.max(...boats.map((b) => b.d), 0);
    const camY = h * 0.4;
    const cam = { d: leadD, x: river.center(leadD - 6), y: camY, scale };
    drawCourse(ctx, w, h, river, cam, { t, raceT: rt });
    const bottomD = leadD - (h - camY) / scale + 3.5;
    // laggards first (underneath), then the boats in view, the leader on top
    const order = boats.map((b, i) => i).sort((a, b) => boats[a].d - boats[b].d);
    order.forEach((i) => {
      const b = boats[i];
      const tm = c.teams[i];
      const off = b.d < bottomD;
      const x = w / 2 + (b.x - cam.x) * scale;
      const y = off ? h - scale * 3 : camY - (b.d - leadD) * scale;
      drawBoat(ctx, Math.max(scale * 3, Math.min(w - scale * 3, x)), y, b, off ? scale * 0.75 : scale, {
        color: tm.color,
        faces: tm.members.map((pk) => crewHead(pk)),
        label: off ? undefined : `${tm.name}${b.fin !== undefined ? " 🏁" : ""}`,
        alpha: off ? 0.42 : 1,
        raceT: rt,
        me: !!this.opts.me && tm.members.includes(this.opts.me),
      });
    });
  }

  private drawDrunk(s: PubState) {
    const d = s.drunk;
    if (!d) return;
    const { ctx, size } = this.canvas!;
    const names = (pk: string) => nameOf(s, pk);
    const base = { drinkers: d.drinkers, simAt: d.simAt, limit: s.settings.drunkLimit, practice: d.practice, sick: d.sick, me: this.opts.me, names };
    if (d.arenas.length === 1) {
      drawArena(ctx, size.w, size.h, { ...base, arena: d.arenas[0], colors: COLORS });
      return;
    }
    // practice: everyone's own little arena, side by side
    const n = d.arenas.length;
    const cols = Math.ceil(Math.sqrt((n * size.w) / size.h / 1.1));
    const rows = Math.ceil(n / cols);
    const cw = size.w / cols, ch = size.h / rows;
    ctx.fillStyle = "#120a05";
    ctx.fillRect(0, 0, size.w, size.h);
    d.arenas.forEach((a, i) => {
      ctx.save();
      ctx.translate((i % cols) * cw, Math.floor(i / cols) * ch);
      ctx.beginPath();
      ctx.rect(0, 0, cw, ch);
      ctx.clip();
      drawArena(ctx, cw, ch, { ...base, arena: a });
      ctx.font = `900 ${Math.max(12, ch * 0.06)}px Arial, sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#ffd23f";
      ctx.fillText(names(a.pirates[0]), 8, 6);
      ctx.restore();
    });
  }
}

export const COLORS = ["#ff7a6b", "#6bc4ff", "#ffd23f", "#6dff9c", "#d79bff", "#ffab5a", "#ff8ad0", "#5ae8e8"];
