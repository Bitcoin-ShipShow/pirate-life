// Practice pirates for testing: they join, type whitepaper words, steer at coins and spin the
// wheel, so a lab test with a few phones still feels like a full show.

import { randomBytes } from "node:crypto";
import type { Game } from "./game.ts";
import { ALL_WORDS } from "./words.ts";
import { River } from "../shared/river.ts";
import { STOP_AFTER_MS } from "../shared/wheel.ts";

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

  constructor(private game: Game) {}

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
    for (const b of this.bots) if (this.game.s.players[b.pk]) this.game.removePlayer(b.pk);
    this.bots = [];
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    return { bots: 0 };
  }

  private step() {
    const s = this.game.s;
    const now = Date.now();
    if (s.phase !== "play") return;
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
    b.nextAt = now + 2000 + Math.random() * 4000;
    const right = this.game.s.quiz?.answer.split("/")[0] ?? "";
    this.game.answer(b.pk, Math.random() < 0.45 ? right : ["no idea", "satoshi", "a parrot", "42"][Math.floor(Math.random() * 4)]);
  }

  private word(b: Bot, now: number) {
    b.nextAt = now + 1200 + Math.random() * 2200;
    const roll = Math.random();
    const w = roll < 0.12 ? JUNK[Math.floor(Math.random() * JUNK.length)] : roll < 0.8 ? ALL_WORDS[Math.floor(Math.random() * 80)] : ALL_WORDS[Math.floor(Math.random() * ALL_WORDS.length)];
    this.game.word(b.pk, w);
  }

  private steer(b: Bot, now: number) {
    b.nextAt = now + 250 + Math.random() * 200;
    const c = this.game.s.canoe!;
    if (this.river?.seed !== c.seed) this.river = { seed: c.seed, r: new River(c.seed, this.game.s.settings.canoeSeconds) };
    const ti = c.teams.findIndex((t) => t.members.includes(b.pk));
    if (ti < 0) return;
    const t = c.teams[ti];
    const got = new Set(t.got);
    const next = this.river.r.coins.find((k) => k.d > t.boat.d + 4 && !got.has(k.id));
    const aim = next ? next.x : this.river.r.center(t.boat.d + 20);
    // a sloppy helmsman: right idea, wobbly hands
    const v = Math.max(-1, Math.min(1, (aim - t.boat.x) / 6 - t.boat.h * 0.8 + (Math.random() - 0.5) * 0.6));
    this.game.steer(b.pk, v);
  }

  private drink(b: Bot, now: number) {
    const d = this.game.s.drunk!.drinkers[b.pk];
    if (!d) return;
    if (d.last && !d.doubleUsed && d.last.got >= 5 && now < d.last.at + 1200 && Math.random() < 0.5) {
      this.game.double(b.pk);
      return;
    }
    if (now < d.spin.startAt + STOP_AFTER_MS) {
      b.nextAt = d.spin.startAt + STOP_AFTER_MS + 200 + Math.random() * 1400;
      return;
    }
    this.game.stop(b.pk, d.spin.id, now);
    b.nextAt = now + 300;
  }
}
