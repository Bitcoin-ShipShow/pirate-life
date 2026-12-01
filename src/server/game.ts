// The referee. Holds the show (players, which game is on, scores), applies player actions,
// and runs the clock. Everything players can see comes out of publicState().
//
// The show: lobby → (warm-up question) → Grow Ho Ho (2 teams; points for your rank + a bonus
// for the winning team; the 1–2 lowest scorers walk the plank so the boats fill evenly) →
// Toe Boats (crews of 3 race; points for where your boat finishes; only the top 5 totals go on,
// the rest go in the alligator pit) → Drunk as Nails (scores reset; every pirate for themselves; first
// to throw up is the champion). Toe Boats and Drunk as Nails each start with a holding screen and a
// practice run.

import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { checkWord } from "./words.ts";
import { River, courseLength, rng, SPEED } from "../shared/river.ts";
import { feel, nailX, stepArena } from "../shared/arena.ts";
import { boatPoints, rankPoints, raceOrder, standings } from "../shared/scoring.ts";
import { BOAT_LOOKS, CREW_SIZE, DEFAULT_SETTINGS, FINALISTS, STAGES, STAGE_TITLE, TEAM_LOOKS, TOE_BONUS, plankCount, type CanoeState, type DrunkState, type Phase, type PlayerScore, type PubPlayer, type PubState, type Settings, type Stage, type StageResult, type ToeState, type WarmState } from "../shared/types.ts";

export class GameError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export interface Result {
  ok: boolean;
  message: string;
}

export interface Payout {
  address: string;
  token?: string;
  sats: number;
  status: "waiting" | "paying" | "paid" | "failed";
  error?: string;
}

interface Player extends PubPlayer {
  joinedAt: number;
}

interface Saved {
  v: number;
  showId: string;
  stage: Stage;
  phase: Phase;
  goAt: number;
  deadline: number;
  settings: Settings;
  players: Record<string, Player>;
  scores: Record<string, PlayerScore>;
  /** The warm-up question and its answer(s), set by the host. The answer stays here (private). */
  quiz?: { question: string; answer: string };
  warm?: WarmState & { tried: string[] };
  toe?: ToeState;
  canoe?: CanoeState;
  drunk?: DrunkState;
  result?: StageResult;
  results: StageResult[];
  champion?: string;
  payouts: Record<string, Payout>;
  badges: Record<string, string[]>;
}

export interface GameOptions {
  dataDir: string;
  now?: () => number;
  random?: () => number;
}

const MAX_TOE_FEED = 40;
/** A player may score a word at most this often (ms): stops scripts and paste-floods. */
const WORD_GAP_MS = 250;
const SIM_STEP_MS = 50;
const ARENA_STEP_MS = 20;

export class Game {
  s: Saved;
  private listeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly file: string;
  private saveTimer: NodeJS.Timeout | null = null;
  private lastWord = new Map<string, number>();
  private steered = new Set<string>();
  private river: River | null = null;
  private gotSets: Set<number>[] = [];
  /** Where drinks fall from (its own random stream, so tests with a fixed random still get drinks). */
  private arenaR: () => number = rng(1);
  autoPay = false;
  onFinish?: (r: StageResult) => void;
  onClaim?: (pk: string) => void;

  constructor(private opts: GameOptions) {
    this.now = opts.now ?? Date.now;
    this.random = opts.random ?? Math.random;
    this.file = join(opts.dataDir, "show.json");
    this.s = this.fresh({});
    if (existsSync(this.file)) {
      try {
        const saved = JSON.parse(readFileSync(this.file, "utf8")) as Saved;
        this.s = { ...this.fresh(saved.players ?? {}), ...saved, settings: { ...DEFAULT_SETTINGS, ...saved.settings } };
        this.s.scores ??= {};
        // a game that was running when the server stopped starts again from its first screen
        if (this.s.phase === "play" || this.s.phase === "practice") this.restartStage();
      } catch (e) {
        console.warn("[game] couldn't read the saved show, starting fresh:", (e as Error).message);
      }
    }
  }

  private fresh(players: Record<string, Player>): Saved {
    return { v: 1, showId: randomBytes(4).toString("hex"), stage: "lobby", phase: "intro", goAt: 0, deadline: 0, settings: { ...DEFAULT_SETTINGS, ...(this.s?.settings ?? {}) }, players, scores: {}, results: [], payouts: {}, badges: {} };
  }

  onChange(cb: () => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private changed() {
    this.s.v++;
    for (const cb of this.listeners) cb();
    this.saveTimer ??= setTimeout(() => this.save(), 1000);
  }

  save() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.s));
    renameSync(tmp, this.file);
  }

  get settings() {
    return this.s.settings;
  }

  alive() {
    return Object.keys(this.s.players).filter((pk) => !this.s.players[pk].out);
  }

  // ───── players ─────

  join(pk: string, rawName: string, opts: { bot?: boolean; avatar?: number } = {}): Result {
    const name = cleanName(rawName);
    if (!name) throw new GameError("Pick a name");
    const avatar = Number.isInteger(opts.avatar) && opts.avatar! >= 1 && opts.avatar! <= 16 ? `/avatars/${opts.avatar}.svg` : undefined;
    const existing = this.s.players[pk];
    if (existing) {
      if (avatar && !existing.npub) existing.picture = avatar;
      if (existing.name !== name && !existing.npub) existing.name = this.uniqueName(name, pk);
      this.changed();
      return { ok: true, message: `aboard: ${existing.name}` };
    }
    // once the show has started, nobody new can join
    if (this.s.stage !== "lobby") throw new GameError("The show has already started, so no new pirates can join. Watch along on the stream!");
    this.s.players[pk] = { name: this.uniqueName(name, pk), joinedAt: this.now(), picture: avatar ?? `/avatars/${1 + Math.floor(this.random() * 16)}.svg`, ...(opts.bot ? { bot: true } : {}) };
    this.changed();
    return { ok: true, message: `aboard: ${this.s.players[pk].name}` };
  }

  link(pk: string, npub: string, profile: { name?: string; picture?: string }) {
    const pl = this.s.players[pk];
    if (!pl) throw new GameError("Join first");
    pl.npub = npub;
    if (profile.name) pl.name = this.uniqueName(cleanName(profile.name) || pl.name, pk);
    if (profile.picture && /^https:\/\//.test(profile.picture)) pl.picture = profile.picture.slice(0, 500);
    this.changed();
  }

  removePlayer(pk: string) {
    delete this.s.players[pk];
    delete this.s.scores[pk];
    for (const t of [...(this.s.toe?.teams ?? []), ...(this.s.canoe?.teams ?? [])]) t.members = t.members.filter((m) => m !== pk);
    if (this.s.drunk) {
      const d = this.s.drunk.drinkers[pk];
      delete this.s.drunk.drinkers[pk];
      if (d) {
        const a = this.s.drunk.arenas[d.arena];
        const i = a?.pirates.indexOf(pk) ?? -1;
        if (i >= 0) (a.pirates.splice(i, 1), a.nails.splice(i, 1));
      }
    }
    this.changed();
  }

  clearPlayers() {
    if (this.s.stage !== "lobby") throw new GameError("Reset the show first");
    this.s.players = {};
    this.s.scores = {};
    this.changed();
  }

  private uniqueName(name: string, pk: string) {
    const taken = new Set(Object.entries(this.s.players).filter(([k]) => k !== pk).map(([, p]) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`;
  }

  // ───── the host runs the show ─────

  /** The host's one big button: whatever comes next. */
  next() {
    const { stage, phase } = this.s;
    if (stage === "done") throw new GameError("The show is over. Reset it to play again.");
    if (stage === "lobby") return this.openStage(this.s.quiz?.question ? "warmup" : "toenail");
    if (phase === "hold") return this.startPractice();
    if (phase === "practice") return this.endPractice();
    if (phase === "intro") return this.go();
    if (phase === "play") return this.endNow();
    // over: on to the next game (or straight to the end if only one pirate is left)
    const left = this.alive();
    if (stage === "warmup") return this.openStage("toenail");
    if (stage === "drunk" || left.length < 2) return this.crown(left.length === 1 ? left[0] : this.s.champion);
    return this.openStage(STAGES[STAGES.indexOf(stage) + 1]);
  }

  /** Set up a game from the pirates still in. (The host can also jump to any game.) */
  openStage(stage: Stage) {
    if (!STAGES.includes(stage)) throw new GameError("No such game");
    // practice mode: everyone plays every game (latecomers and earlier losers too)
    if (!this.s.settings.knockouts) for (const p of Object.values(this.s.players)) delete p.out;
    const left = this.alive();
    if (stage === "warmup" ? left.length < 1 : left.length < 2) throw new GameError(left.length ? `Only ${left.length} pirate has joined. ${STAGE_TITLE[stage]} needs at least 2.` : "No pirates have joined yet");
    this.s.stage = stage;
    this.s.phase = stage === "canoe" || stage === "drunk" ? "hold" : "intro";
    this.s.goAt = 0;
    this.s.deadline = 0;
    this.s.result = undefined;
    this.s.warm = undefined;
    this.s.toe = undefined;
    this.s.canoe = undefined;
    this.s.drunk = undefined;
    this.steered.clear();
    this.lastWord.clear();
    const shuffled = shuffle(left, this.random);
    if (stage === "warmup") {
      if (!this.s.quiz?.question) throw new GameError("Set a warm-up question on the host page first");
      this.s.warm = { question: this.s.quiz.question, correct: [], answered: 0, tried: [] };
    } else if (stage === "toenail") {
      // a fresh show: everyone's points start again
      this.s.scores = {};
      const a = shuffled.filter((_, i) => i % 2 === 0), b = shuffled.filter((_, i) => i % 2 === 1);
      const team = (i: 0 | 1, members: string[]) => ({ name: TEAM_LOOKS[i].toe, color: TEAM_LOOKS[i].color, members, raw: 0, score: 0, words: [] });
      this.s.toe = { teams: [team(0, a), team(1, b)], feed: [], scored: {}, pts: Object.fromEntries(left.map((pk) => [pk, 0])), scale: 90 * Math.max(a.length, b.length) };
    } else if (stage === "canoe") {
      // the crews drawn when Grow Ho Ho ended (the film showed them hopping in), if they still fit
      const drawn = this.s.results.find((x) => x.stage === "toenail")?.crews;
      const same = drawn && drawn.flat().length === left.length && drawn.flat().every((pk) => left.includes(pk));
      const crews = same ? drawn.map((c) => [...c]) : this.makeCrews(left);
      this.s.canoe = { seed: 0, len: 0, practice: true, teams: crews.map((members, i) => ({ name: BOAT_LOOKS[i % BOAT_LOOKS.length].name, color: BOAT_LOOKS[i % BOAT_LOOKS.length].color, members, boat: { d: 0, x: 0, h: 0, steer: 0, v: 0 }, got: [] })), sliders: {}, simAt: 0 };
      this.newCourse(true);
    } else {
      this.s.drunk = { practice: true, arenas: [], drinkers: {}, simAt: 0 };
      this.newArenas(true);
    }
    this.changed();
  }

  /** Crews of 3, shuffled. (In test mode nobody walks the plank, so any 1–2 leftovers get a boat of their own.) */
  private makeCrews(pks: string[]) {
    const shuffled = shuffle(pks, this.random);
    const crews: string[][] = [];
    for (let i = 0; i < shuffled.length; i += CREW_SIZE) crews.push(shuffled.slice(i, i + CREW_SIZE));
    return crews;
  }

  /** A fresh course for the practice run or the real race: boats back on the start line. */
  private newCourse(practice: boolean) {
    const c = this.s.canoe!;
    c.practice = practice;
    c.seed = Math.floor(this.random() * 2 ** 31);
    // the practice course takes about three-quarters of the practice time at cruising speed
    c.len = Math.round(practice ? Math.max(60, SPEED * this.s.settings.canoePracticeSeconds * 0.75) : courseLength(this.s.settings.canoeSeconds));
    this.river = new River(c.seed, c.len);
    this.gotSets = c.teams.map(() => new Set());
    c.teams.forEach((t, i) => {
      t.boat = this.river!.start(i, c.teams.length);
      t.got = [];
    });
    c.sliders = {};
    c.simAt = 0;
    this.steered.clear();
  }

  /** Practice: everyone gets their own arena with just their pirate. The final: one arena, everyone in it. */
  private newArenas(practice: boolean) {
    const d = this.s.drunk!;
    const pks = shuffle(Object.keys(d.drinkers).length ? Object.keys(d.drinkers) : this.alive(), this.random);
    const mid = nailX(0);
    d.practice = practice;
    d.arenas = practice ? pks.map((pk) => ({ pirates: [pk], nails: [mid], drinks: [] })) : [{ pirates: pks, nails: pks.map(() => mid), drinks: [] }];
    d.drinkers = Object.fromEntries(pks.map((pk) => [pk, { total: 0, arena: practice ? d.arenas.findIndex((a) => a.pirates[0] === pk) : 0 }]));
    d.simAt = 0;
    d.sick = undefined;
    this.arenaR = rng(Math.floor(this.random() * 2 ** 31) + 1);
    this.steered.clear();
  }

  private restartStage() {
    const stage = this.s.stage;
    if (!STAGES.includes(stage)) return;
    try {
      this.openStage(stage);
    } catch {
      this.s.phase = "intro";
    }
  }

  private secondsFor(stage: Stage, practice: boolean) {
    const st = this.s.settings;
    if (stage === "warmup") return st.warmupSeconds;
    if (stage === "toenail") return st.toenailSeconds;
    if (stage === "canoe") return practice ? st.canoePracticeSeconds + 10 : st.canoeSeconds;
    return practice ? st.drunkPracticeSeconds : st.drunkMaxSeconds;
  }

  /** 3-2-1, then the clock runs (the practice run, or the real thing). */
  private start(practice: boolean) {
    const now = this.now();
    this.s.phase = practice ? "practice" : "play";
    this.s.goAt = now + this.s.settings.countdownSeconds * 1000;
    this.s.deadline = this.s.goAt + this.secondsFor(this.s.stage, practice) * 1000;
    if (this.s.canoe) this.s.canoe.simAt = this.s.goAt;
    if (this.s.drunk) this.s.drunk.simAt = this.s.goAt;
    this.changed();
  }

  startPractice() {
    if (this.s.phase !== "hold") throw new GameError("No practice to start");
    this.start(true);
  }

  /** The practice is over: set up the real round, and wait for the host. */
  endPractice() {
    if (this.s.phase !== "practice") throw new GameError("No practice is running");
    this.s.phase = "intro";
    this.s.goAt = 0;
    this.s.deadline = 0;
    if (this.s.canoe) this.newCourse(false);
    if (this.s.drunk) this.newArenas(false);
    this.changed();
  }

  /** 3-2-1, then the game is on. */
  go() {
    if (this.s.phase !== "intro" || !STAGES.includes(this.s.stage)) throw new GameError("Nothing to start");
    // the warm-up's answer goes up on the audience screen as soon as answering starts
    if (this.s.warm) this.s.warm.answer = this.s.quiz?.answer.split("/")[0].trim();
    this.start(false);
  }

  endNow() {
    if (this.s.phase === "practice") return this.endPractice();
    if (this.s.phase !== "play") throw new GameError("No game is running");
    this.finish("host");
  }

  addTime(seconds: number) {
    if (this.s.phase !== "play" && this.s.phase !== "practice") throw new GameError("No game is running");
    this.s.deadline += Math.max(-60, Math.min(120, seconds)) * 1000;
    this.changed();
  }

  /** Back to the lobby with the same players, all back in. */
  resetShow() {
    const players = this.s.players;
    const quiz = this.s.quiz; // the warm-up question stays set: every reset starts with the warm-up again
    for (const p of Object.values(players)) delete p.out;
    this.s = this.fresh(players);
    this.s.quiz = quiz;
    this.changed();
  }

  setSettings(patch: Partial<Settings>) {
    const st = this.s.settings;
    const num = (k: keyof Settings, lo: number, hi: number) => {
      const v = Number((patch as Record<string, unknown>)[k]);
      if (patch[k] !== undefined && Number.isFinite(v)) (st as unknown as Record<string, number>)[k] = Math.round(Math.max(lo, Math.min(hi, v)));
    };
    num("toenailSeconds", 10, 300);
    num("canoeSeconds", 25, 300);
    num("canoePracticeSeconds", 15, 120);
    num("drunkLimit", 5, 500);
    num("drunkMaxSeconds", 15, 600);
    num("drunkPracticeSeconds", 10, 300);
    num("countdownSeconds", 0, 10);
    num("prizeSats", 0, 10_000_000);
    num("warmupSeconds", 5, 120);
    if (typeof patch.knockouts === "boolean") st.knockouts = patch.knockouts;
    if (typeof patch.title === "string" && patch.title.trim()) st.title = patch.title.trim().slice(0, 60);
    this.changed();
  }

  // ───── the clock ─────

  tick() {
    const ph = this.s.phase;
    if (ph !== "play" && ph !== "practice") return;
    const now = this.now();
    if (now < this.s.goAt) return;
    const until = Math.min(now, this.s.deadline);
    if (this.s.canoe && this.river) this.simulateRace(until);
    if (this.s.drunk) this.simulateDrinks(until);
    if (this.s.phase !== ph) return; // (someone threw up / everyone finished)
    if (now >= this.s.deadline) ph === "practice" ? this.endPractice() : this.finish("time");
  }

  private simulateRace(until: number) {
    const c = this.s.canoe!;
    let moved = false;
    while (c.simAt + SIM_STEP_MS <= until) {
      c.simAt += SIM_STEP_MS;
      const t = (c.simAt - this.s.goAt) / 1000;
      c.teams.forEach((tm, i) => {
        const pulls = tm.members.filter((pk) => this.steered.has(pk)).map((pk) => c.sliders[pk] ?? 0);
        const steer = pulls.length ? pulls.reduce((a, b) => a + b, 0) / pulls.length : 0;
        const r = this.river!.step(tm.boat, steer, SIM_STEP_MS / 1000, this.gotSets[i], t);
        for (const k of r.coins) tm.got.push(k.id);
      });
      moved = true;
      if (c.teams.every((tm) => tm.boat.fin !== undefined)) {
        this.changed();
        return c.practice ? this.endPractice() : this.finish("done");
      }
    }
    if (moved) this.changed();
  }

  private simulateDrinks(until: number) {
    const d = this.s.drunk!;
    let moved = false;
    const limit = this.s.settings.drunkLimit;
    while (d.simAt + ARENA_STEP_MS <= until) {
      d.simAt += ARENA_STEP_MS;
      for (const a of d.arenas) {
        const caught = stepArena(a, ARENA_STEP_MS / 1000, feel(d.practice, a.pirates.length), this.arenaR);
        for (const c of caught) {
          const pk = a.pirates[c.who];
          const dr = d.drinkers[pk];
          if (!dr) continue;
          dr.total += [1, 2, 3, 5][c.k] ?? 1;
          dr.last = { at: d.simAt, k: c.k };
          if (dr.total >= limit) {
            if (d.practice) {
              // practice: they throw up, then start again
              dr.puked = d.simAt;
              dr.total = 0;
            } else {
              this.changed();
              return this.finish("sick", pk);
            }
          }
        }
      }
      moved = true;
    }
    if (moved) this.changed();
  }

  private finish(reason: StageResult["reason"] | "done", sick?: string) {
    const stage = this.s.stage;
    const now = this.now();
    this.s.phase = "over";
    this.s.deadline = Math.min(this.s.deadline, now);
    const ko = this.s.settings.knockouts;
    let result: StageResult;
    const r = reason === "done" ? "time" : reason;
    if (stage === "warmup") {
      // no points, nobody out: just show the answer
      if (this.s.warm) this.s.warm.answer = this.s.quiz?.answer.split("/")[0].trim();
      result = { stage, out: [], reason: r };
    } else if (stage === "toenail") {
      const toe = this.s.toe!;
      const teams = toe.teams;
      const scores = teams.map((t) => t.score);
      const winner = scores[0] === scores[1] ? (this.random() < 0.5 ? 0 : 1) : scores[0] > scores[1] ? 0 : 1;
      // rank points for everyone who played, the bonus for the winners
      const played = teams.flatMap((t) => t.members).filter((pk) => this.s.players[pk]);
      const raw = Object.fromEntries(played.map((pk) => [pk, toe.pts[pk] ?? 0]));
      const ranks = rankPoints(raw);
      for (const pk of played) this.s.scores[pk] = { toe: ranks[pk].pts, toeRank: ranks[pk].rank, toeOf: played.length, bonus: teams[winner].members.includes(pk) ? TOE_BONUS : 0 };
      // the lowest scorers walk the plank, so the boats fill up with exactly 3 each
      const n = plankCount(played.length, ko);
      const plank = n ? standings(this.publicState(), played).slice(-n).map((x) => x.pk) : [];
      for (const pk of plank) this.s.players[pk].out = "plank";
      result = { stage, winner, scores, out: plank, plank, crews: this.makeCrews(this.alive()), reason: r };
    } else if (stage === "canoe") {
      const c = this.s.canoe!;
      const order = raceOrder(c.teams);
      order.forEach((ti, i) => {
        for (const pk of c.teams[ti].members) {
          if (!this.s.players[pk]) continue;
          const sc = (this.s.scores[pk] ??= {});
          sc.boat = boatPoints(i + 1, order.length);
          sc.boatPlace = i + 1;
          sc.boatOf = order.length;
        }
      });
      // only the top 5 totals go on to Drunk as Nails: everyone else into the alligator pit
      const racers = c.teams.flatMap((t) => t.members).filter((pk) => this.s.players[pk]);
      const ranked = standings({ ...this.publicState(), canoe: undefined }, racers);
      const pit = ko ? ranked.slice(FINALISTS).map((x) => x.pk) : [];
      for (const pk of pit) this.s.players[pk].out = "pit";
      result = { stage, order, out: pit, pit, reason: r };
    } else {
      const d = this.s.drunk!;
      const ranked = Object.entries(d.drinkers).sort((a, b) => b[1].total - a[1].total);
      const champion = sick ?? ranked[0]?.[0];
      if (sick) d.sick = sick;
      const out = ranked.map(([pk]) => pk).filter((pk) => pk !== champion && ko);
      for (const pk of out) if (this.s.players[pk]) this.s.players[pk].out = "drunk";
      result = { stage, out, champion, reason: r };
      this.s.champion = champion;
    }
    this.s.result = result;
    this.s.results = [...this.s.results.filter((x) => x.stage !== stage), result];
    this.changed();
    this.onFinish?.(result);
  }

  /** The show is over: one pirate left standing. */
  private crown(pk?: string) {
    this.s.stage = "done";
    this.s.phase = "over";
    if (pk) this.s.champion = pk;
    this.changed();
    if (pk) this.onFinish?.({ stage: "done", out: [], champion: pk });
  }

  private playing(stage: Stage, pk: string) {
    if (this.s.stage !== stage) throw new GameError("That game isn't on");
    if (this.s.phase !== "play") throw new GameError("Wait for the start");
    if (this.now() < this.s.goAt) throw new GameError("Not yet: 3, 2, 1…");
    const p = this.s.players[pk];
    if (!p) throw new GameError("Join first");
    if (p.out) throw new GameError("You're watching this one from the shore");
  }

  // ───── Warm-up ─────

  /** The host sets the warm-up question and its answer (several right answers: separate with "/"). */
  setQuiz(question: string, answer: string) {
    const q = String(question ?? "").trim().slice(0, 300), a = String(answer ?? "").trim().slice(0, 200);
    if (q && !a) throw new GameError("Give the answer too");
    this.s.quiz = q ? { question: q, answer: a } : undefined;
    this.changed();
  }

  answer(pk: string, raw: string): Result {
    if (this.s.stage !== "warmup" || !this.s.warm) throw new GameError("That game isn't on");
    if (this.s.phase !== "play") throw new GameError("Wait for the start");
    if (this.now() < this.s.goAt) throw new GameError("Not yet: 3, 2, 1…");
    if (!this.s.players[pk]) throw new GameError("Join first");
    const w = this.s.warm;
    if (w.correct.includes(pk)) return { ok: true, message: "right: You already got it!" };
    const now = this.now();
    if (now - (this.lastWord.get(pk) ?? 0) < 400) throw new GameError("Slow down");
    this.lastWord.set(pk, now);
    const text = String(raw ?? "").slice(0, 200);
    if (!normAnswer(text)) return { ok: false, message: "empty: Type an answer" };
    if (!w.tried.includes(pk)) {
      w.tried.push(pk);
      w.answered = w.tried.length;
    }
    const right = (this.s.quiz?.answer ?? "").split("/").map(normAnswer).filter(Boolean).includes(normAnswer(text));
    if (right) w.correct.push(pk);
    this.changed();
    return right ? { ok: true, message: "right: You got it!" } : { ok: false, message: "wrong: Not quite, try again" };
  }

  // ───── Game 1: toenail words ─────

  word(pk: string, raw: string): Result {
    this.playing("toenail", pk);
    const toe = this.s.toe!;
    const ti = toe.teams[0].members.includes(pk) ? 0 : toe.teams[1].members.includes(pk) ? 1 : -1;
    if (ti < 0) throw new GameError("You're not on a team this game");
    const now = this.now();
    if (now - (this.lastWord.get(pk) ?? 0) < WORD_GAP_MS) throw new GameError("Slow down, one word at a time");
    this.lastWord.set(pk, now);
    const c = checkWord(raw);
    if (!c.ok) return { ok: false, message: c.why === "small" ? "small: Little words don't count" : c.why === "empty" ? "empty: Type a word" : "unknown: Not in the whitepaper" };
    const mine = (toe.scored[pk] ??= []);
    if (mine.includes(c.word)) return { ok: false, message: `again: You already scored “${c.word}”` };
    mine.push(c.word);
    toe.pts[pk] = (toe.pts[pk] ?? 0) + c.pts;
    const team = toe.teams[ti as 0 | 1];
    team.raw += c.pts;
    const big = Math.max(toe.teams[0].members.length, toe.teams[1].members.length);
    for (const t of toe.teams) t.score = Math.round(t.members.length ? (t.raw * big) / t.members.length : 0);
    const known = team.words.find((x) => x.w === c.word);
    if (known) known.n++;
    else team.words.unshift({ w: c.word, n: 1, pts: c.pts });
    toe.feed.push({ id: (toe.feed.at(-1)?.id ?? 0) + 1, at: now, pk, team: ti, word: c.word, pts: c.pts });
    if (toe.feed.length > MAX_TOE_FEED) toe.feed.splice(0, toe.feed.length - MAX_TOE_FEED);
    this.changed();
    return { ok: true, message: `scored: ${c.word} +${c.pts}` };
  }

  // ───── Games 2 and 3: the slider (steers your boat / moves your toenail) ─────

  steer(pk: string, v: number): Result {
    const st = this.s.stage;
    if ((st !== "canoe" || !this.s.canoe) && (st !== "drunk" || !this.s.drunk)) throw new GameError("That game isn't on");
    const p = this.s.players[pk];
    if (!p || p.out) throw new GameError("You're watching this one from the shore");
    const val = Math.round(Math.max(-1, Math.min(1, Number(v) || 0)) * 100) / 100;
    if (st === "canoe") {
      const c = this.s.canoe!;
      if (!c.teams.some((t) => t.members.includes(pk))) throw new GameError("You're not in a boat");
      // sliders can be set during the 3-2-1, so crews can line up before the off
      c.sliders[pk] = val;
    } else {
      const d = this.s.drunk!;
      const dr = d.drinkers[pk];
      if (!dr) throw new GameError("You're not in the Drunk as Nails");
      const a = d.arenas[dr.arena];
      const i = a?.pirates.indexOf(pk) ?? -1;
      if (i < 0) throw new GameError("You're not in the Drunk as Nails");
      a.nails[i] = nailX(val);
    }
    this.steered.add(pk);
    this.changed();
    return { ok: true, message: "steering" };
  }

  // ───── the prize ─────

  private champ(pk: string) {
    if (!this.s.champion || this.s.champion !== pk) throw new GameError("Only the champion claims the prize");
    const prev = this.s.payouts[pk];
    if (prev && (prev.status === "paid" || prev.status === "paying")) throw new GameError(prev.status === "paid" ? "Your prize is already paid!" : "Your prize is on its way…");
  }

  claimPrize(pk: string, raw: string): Result {
    this.champ(pk);
    const address = String(raw ?? "").trim().toLowerCase().slice(0, 120);
    if (!/^[a-z0-9._+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(address)) throw new GameError("That doesn't look like a Lightning address (like you@walletofsatoshi.com)");
    this.s.payouts[pk] = { address, sats: this.s.settings.prizeSats, status: "waiting" };
    this.changed();
    this.onClaim?.(pk);
    return { ok: true, message: "prize: sent to the host" };
  }

  prizeQr(pk: string): string {
    this.champ(pk);
    const token = randomBytes(16).toString("hex");
    this.s.payouts[pk] = { address: "scan to receive (QR)", token, sats: this.s.settings.prizeSats, status: "waiting" };
    this.changed();
    return token;
  }

  prizeByToken(token: string) {
    for (const [pk, p] of Object.entries(this.s.payouts)) if (p.token && p.token === token) return { pk, p };
    return null;
  }

  setPayout(pk: string, patch: Partial<Payout>) {
    const p = this.s.payouts[pk];
    if (!p) return;
    Object.assign(p, patch);
    if (patch.status !== "failed") delete p.error;
    this.changed();
  }

  giveBadge(pk: string, id: string) {
    const list = (this.s.badges[pk] ??= []);
    if (!list.includes(id)) list.push(id);
    this.changed();
  }

  // ───── what pages see ─────

  publicState(): PubState {
    const s = this.s;
    const players: PubState["players"] = {};
    for (const [pk, p] of Object.entries(s.players)) players[pk] = { name: p.name, ...(p.picture ? { picture: p.picture } : {}), ...(p.npub ? { npub: p.npub } : {}), ...(p.bot ? { bot: true } : {}), ...(p.out ? { out: p.out } : {}) };
    const champ = s.champion ? s.payouts[s.champion] : undefined;
    return {
      v: s.v,
      now: this.now(),
      settings: s.settings,
      showId: s.showId,
      stage: s.stage,
      phase: s.phase,
      goAt: s.goAt,
      deadline: s.deadline,
      players,
      scores: s.scores,
      toe: s.toe,
      canoe: s.canoe,
      drunk: s.drunk,
      warm: s.warm ? { question: s.warm.question, correct: s.warm.correct, answered: s.warm.answered, ...(s.warm.answer ? { answer: s.warm.answer } : {}) } : undefined,
      result: s.result,
      results: s.results,
      champion: s.champion,
      claimed: !!champ,
      paid: champ?.status === "paid",
      autoPay: this.autoPay,
      badges: s.badges,
    };
  }

  /** For the host page only. */
  secrets() {
    return { payouts: this.s.payouts, quiz: this.s.quiz ?? null };
  }
}

/** "The Bitcoin  Magazine!" -> "bitcoin magazine" (for comparing answers). */
function normAnswer(s: string) {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/^\s*(the|a|an)\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanName(raw: string) {
  return String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
}

function shuffle<T>(a: T[], r: () => number) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

export { rng };
