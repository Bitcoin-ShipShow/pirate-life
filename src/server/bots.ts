// Practice pirates for testing: they join, type whitepaper words, steer and wave their toenails,
// so a test with a few phones still feels like a full show. They're deliberately dumb, so a real
// player can beat them to the final.

import { randomBytes } from "node:crypto";
import type { Game } from "./game.ts";
import { ALL_WORDS } from "./words.ts";
import { River } from "../shared/river.ts";
import { mouthOf, NAIL_Y, W } from "../shared/arena.ts";

const NAMES = ["Barnacle Bev", "Salty Sats", "Peg-Leg Pete", "Hodl Hank", "One-Eyed Nonce", "Captain Mempool", "Scurvy Satoshi", "Rum Runner Rita", "Mad Merkle", "Lady Ledger", "Cap'n Coldstorage", "Bilge Rat Bob", "Stormy Schnorr", "Dread Pirate Difficulty", "Anchor Annie", "Gunpowder Gus"];
const JUNK = ["pizza", "moon", "lambo", "the", "of", "wagmi", "laser", "and", "hodl", "ethereum"];

interface Bot {
  pk: string;
  nextAt: number;
}

export class Bots {
  private bots: Bot[] = [];
  private timer: NodeJS.Timeout | null = null;
  private river: { seed: number; r: River } | null = null;

  constructor(private game: Game) {
    // bots saved in the show from before a restart keep playing
    for (const [pk, p] of Object.entries(game.s.players)) if (p.bot) this.bots.push({ pk, nextAt: 0 });
    if (this.bots.length) this.timer = setInterval(() => this.step(), 150);
  }

  get count() {
    return this.bots.length;
  }

  add(n: number) {
    for (let i = 0; i < n; i++) {
      const pk = randomBytes(32).toString("hex");
      const name = NAMES[(this.bots.length + i) % NAMES.length];
      this.game.join(pk, name, { bot: true, avatar: 1 + Math.floor(Math.random() * 16) });
      this.bots.push({ pk, nextAt: 0 });
    }
    this.timer ??= setInterval(() => this.step(), 150);
    return { bots: this.bots.length };
  }

  clear() {
    for (const [pk, p] of Object.entries(this.game.s.players)) if (p.bot) this.game.removePlayer(pk);
    this.bots = [];
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    return { bots: 0 };
  }

  private step() {
    const s = this.game.s;
    const now = Date.now();
    if (s.phase !== "play" && s.phase !== "practice") return;
    for (const b of this.bots) {
      const p = s.players[b.pk];
      if (!p || p.out || now < b.nextAt) continue;
      try {
        if (s.stage === "warmup" && now >= s.goAt) this.answer(b, now);
        else if (s.stage === "toenail" && now >= s.goAt) this.word(b, now);
        else if (s.stage === "canoe") this.steer(b, now);
        else if (s.stage === "drunk" && now >= s.goAt) this.drink(b, now);
      } catch {
        /* the game said no: fine */
      }
    }
  }

  private answer(b: Bot, now: number) {
    b.nextAt = now + 3000 + Math.random() * 5000;
    const right = this.game.s.quiz?.answer.split("/")[0] ?? "";
    this.game.answer(b.pk, Math.random() < 0.25 ? right : ["no idea", "satoshi", "a parrot", "42"][Math.floor(Math.random() * 4)]);
  }

  private word(b: Bot, now: number) {
    b.nextAt = now + 3000 + Math.random() * 4000;
    const roll = Math.random();
    const w = roll < 0.45 ? JUNK[Math.floor(Math.random() * JUNK.length)] : roll < 0.8 ? ALL_WORDS[Math.floor(Math.random() * 80)] : ALL_WORDS[Math.floor(Math.random() * ALL_WORDS.length)];
    this.game.word(b.pk, w);
  }

  private steer(b: Bot, now: number) {
    b.nextAt = now + 250 + Math.random() * 200;
    const g = this.game.s;
    const c = g.canoe!;
    if (this.river?.seed !== c.seed) this.river = { seed: c.seed, r: new River(c.seed, c.len) };
    const t = c.teams.find((t) => t.members.includes(b.pk));
    if (!t) return;
    const r = this.river.r;
    const got = new Set(t.got);
    const raceT = Math.max(0, (now - g.goAt) / 1000);
    const next = r.coins.find((k) => k.d > t.boat.d + 4 && !got.has(k.id));
    let aim = next && next.d < t.boat.d + 30 ? next.x : r.center(t.boat.d + 20);
    // dodge a barge just ahead (most of the time)
    const barge = r.barges.find((x) => x.d > t.boat.d && x.d < t.boat.d + 22);
    if (barge && Math.random() < 0.8) {
      const bx = r.bargeX(barge, raceT + (barge.d - t.boat.d) / 11);
      if (Math.abs(aim - bx) < 5) aim = bx + (t.boat.x < bx ? -6 : 6);
    }
    // a hopeless helmsman: half the time the right idea, always wobbly hands
    const v = Math.max(-1, Math.min(1, (Math.random() < 0.5 ? (aim - t.boat.x) / 6 - t.boat.h * 0.8 : (Math.random() - 0.5) * 2) + (Math.random() - 0.5) * 1.2));
    this.game.steer(b.pk, v);
  }

  /** Put the toenail under the drink that will land nearest, a little on the far side of it. */
  private drink(b: Bot, now: number) {
    b.nextAt = now + 120 + Math.random() * 150;
    const d = this.game.s.drunk!;
    const me = d.drinkers[b.pk];
    if (!me) return;
    const a = d.arenas[me.arena];
    const i = a.pirates.indexOf(b.pk);
    if (i < 0) return;
    const mouth = mouthOf(b.pk, i, a.pirates.length);
    const falling = a.drinks.filter((x) => x.y < NAIL_Y - 4).sort((p, q) => q.y - p.y)[0];
    // mostly flails about; now and then aims at a drink
    b.nextAt = now + 400 + Math.random() * 900;
    const target = falling && Math.random() < 0.3 ? falling.x + (falling.x < mouth.x ? -3 : 3) * (0.5 + Math.random()) : Math.random() * W;
    this.game.steer(b.pk, Math.max(-1, Math.min(1, (target - W / 2) / (W / 2 - 7))));
  }
}
