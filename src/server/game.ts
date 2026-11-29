// The referee. Holds the show (players, which game is on, scores), applies player actions,
// and runs the clock. Everything players can see comes out of publicState().
//
// The show: lobby → Grow the Pirate's Toenail (2 teams, losers out) → Toenail Canoes (survivors in
// 2 new teams, losers out) → Get the Pirate Drunk (everyone left for themselves; first to throw up
// is the champion). Each game goes intro (teams shown) → play (3-2-1, then the clock) → over.

import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { checkWord } from "./words.ts";
import { River, COIN_POINTS, rng } from "../shared/river.ts";
import { DRINK_MS, MAX_LAG_MS, newMotion, SLICES, sliceAt, STOP_AFTER_MS, wheelAngle } from "../shared/wheel.ts";
import { DEFAULT_SETTINGS, STAGES, STAGE_TITLE, TEAM_LOOKS, type CanoeState, type DrunkState, type Phase, type PubPlayer, type PubState, type Settings, type Stage, type StageResult, type ToeState, type WarmState } from "../shared/types.ts";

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
  private gotSets: [Set<number>, Set<number>] = [new Set(), new Set()];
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
        // a game that was running when the server stopped starts again from its intro
        if (this.s.phase === "play") this.restartStage();
      } catch (e) {
        console.warn("[game] couldn't read the saved show, starting fresh:", (e as Error).message);
      }
    }
  }

  private fresh(players: Record<string, Player>): Saved {
    return { v: 1, showId: randomBytes(4).toString("hex"), stage: "lobby", phase: "intro", goAt: 0, deadline: 0, settings: { ...DEFAULT_SETTINGS, ...(this.s?.settings ?? {}) }, players, results: [], payouts: {}, badges: {} };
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
    // after the show has started, newcomers watch
    const late = this.s.stage !== "lobby";
    this.s.players[pk] = { name: this.uniqueName(name, pk), joinedAt: this.now(), picture: avatar ?? `/avatars/${1 + Math.floor(this.random() * 16)}.svg`, ...(opts.bot ? { bot: true } : {}), ...(late ? { out: "late" as const } : {}) };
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
    for (const t of [...(this.s.toe?.teams ?? []), ...(this.s.canoe?.teams ?? [])]) t.members = t.members.filter((m) => m !== pk);
    if (this.s.drunk) delete this.s.drunk.drinkers[pk];
    this.changed();
  }

  clearPlayers() {
    if (this.s.stage !== "lobby") throw new GameError("Reset the show first");
    this.s.players = {};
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
    if (phase === "intro") return this.go();
    if (phase === "play") return this.endNow();
    // over: on to the next game (or straight to the end if only one pirate is left)
    const left = this.alive();
    const i = STAGES.indexOf(stage);
    if (stage === "warmup") return this.openStage("toenail");
    if (stage === "drunk" || left.length < 2) return this.crown(left.length === 1 ? left[0] : this.s.champion);
    return this.openStage(STAGES[i + 1]);
  }

  /** Set up a game: teams are drawn from the pirates still in. (The host can also jump to any game.) */
  openStage(stage: Stage) {
    if (!STAGES.includes(stage)) throw new GameError("No such game");
    // practice mode: everyone plays every game (latecomers and earlier losers too)
    if (!this.s.settings.knockouts) for (const p of Object.values(this.s.players)) delete p.out;
    const left = this.alive();
    // the warm-up has no teams; every other game needs two sides (or two drinkers)
    if (stage === "warmup" ? left.length < 1 : left.length < 2) throw new GameError(left.length ? `Only ${left.length} pirate has joined. ${STAGE_TITLE[stage]} needs at least 2.` : "No pirates have joined yet");
    this.s.stage = stage;
    this.s.phase = "intro";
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
    const split = (): [string[], string[]] => [shuffled.filter((_, i) => i % 2 === 0), shuffled.filter((_, i) => i % 2 === 1)];
    if (stage === "warmup") {
      if (!this.s.quiz?.question) throw new GameError("Set a warm-up question on the host page first");
      this.s.warm = { question: this.s.quiz.question, correct: [], answered: 0, tried: [] };
    } else if (stage === "toenail") {
      const [a, b] = split();
      const team = (i: 0 | 1, members: string[]) => ({ name: TEAM_LOOKS[i].toe, color: TEAM_LOOKS[i].color, members, raw: 0, score: 0, words: [] });
      this.s.toe = { teams: [team(0, a), team(1, b)], feed: [], scored: {}, scale: 90 * Math.max(a.length, b.length) };
    } else if (stage === "canoe") {
      const [a, b] = split();
      const seed = Math.floor(this.random() * 2 ** 31);
      this.river = new River(seed, this.s.settings.canoeSeconds);
      this.gotSets = [new Set(), new Set()];
      const team = (i: 0 | 1, members: string[]) => ({ name: TEAM_LOOKS[i].boat, color: TEAM_LOOKS[i].color, members, boat: this.river!.start(), score: 0, got: [] });
      this.s.canoe = { seed, teams: [team(0, a), team(1, b)], sliders: {}, simAt: 0 };
    } else {
      const drinkers: DrunkState["drinkers"] = {};
      for (const pk of left) drinkers[pk] = { total: 0, doubleUsed: false, spins: 0, spin: { id: 1, startAt: 0, ...newMotion(this.random) } };
      this.s.drunk = { drinkers };
    }
    this.changed();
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

  /** 3-2-1, then the game is on. */
  go() {
    if (this.s.phase !== "intro" || !STAGES.includes(this.s.stage)) throw new GameError("Nothing to start");
    const st = this.s.settings;
    const now = this.now();
    this.s.phase = "play";
    this.s.goAt = now + st.countdownSeconds * 1000;
    const secs = this.s.stage === "warmup" ? st.warmupSeconds : this.s.stage === "toenail" ? st.toenailSeconds : this.s.stage === "canoe" ? st.canoeSeconds : st.drunkMaxSeconds;
    this.s.deadline = this.s.goAt + secs * 1000;
    if (this.s.canoe) {
      this.s.canoe.simAt = this.s.goAt;
      this.river = new River(this.s.canoe.seed, st.canoeSeconds); // (pages build the same river from the seed)
    }
    if (this.s.drunk) for (const d of Object.values(this.s.drunk.drinkers)) d.spin.startAt = this.s.goAt;
    this.changed();
  }

  endNow() {
    if (this.s.phase !== "play") throw new GameError("No game is running");
    this.finish("host");
  }

  addTime(seconds: number) {
    if (this.s.phase !== "play") throw new GameError("No game is running");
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
    num("canoeSeconds", 15, 300);
    num("drunkLimit", 5, 500);
    num("drunkMaxSeconds", 15, 600);
    num("countdownSeconds", 0, 10);
    num("prizeSats", 0, 10_000_000);
    num("warmupSeconds", 5, 120);
    if (typeof patch.knockouts === "boolean") st.knockouts = patch.knockouts;
    if (typeof patch.title === "string" && patch.title.trim()) st.title = patch.title.trim().slice(0, 60);
    this.changed();
  }

  // ───── the clock ─────

  tick() {
    if (this.s.phase !== "play") return;
    const now = this.now();
    if (now < this.s.goAt) return;
    if (this.s.canoe && this.river) this.simulate(Math.min(now, this.s.deadline));
    if (now >= this.s.deadline) this.finish("time");
  }

  private simulate(until: number) {
    const c = this.s.canoe!;
    let moved = false;
    while (c.simAt + SIM_STEP_MS <= until) {
      c.simAt += SIM_STEP_MS;
      c.teams.forEach((t, i) => {
        const pulls = t.members.filter((pk) => this.steered.has(pk)).map((pk) => c.sliders[pk] ?? 0);
        const steer = pulls.length ? pulls.reduce((a, b) => a + b, 0) / pulls.length : 0;
        const r = this.river!.step(t.boat, steer, SIM_STEP_MS / 1000, this.gotSets[i]);
        if (r.bumped) t.boat.bump = c.simAt;
        for (const k of r.coins) {
          t.score += COIN_POINTS[k.kind];
          t.got.push(k.id);
        }
      });
      moved = true;
    }
    if (moved) this.changed();
  }

  private finish(reason: StageResult["reason"], sick?: string) {
    const stage = this.s.stage;
    const now = this.now();
    this.s.phase = "over";
    this.s.deadline = Math.min(this.s.deadline, now);
    let result: StageResult;
    if (stage === "warmup") {
      // no points, nobody out: just show the answer
      if (this.s.warm) this.s.warm.answer = this.s.quiz?.answer.split("/")[0].trim();
      result = { stage, out: [], reason };
    } else if (stage === "toenail" || stage === "canoe") {
      const teams = stage === "toenail" ? this.s.toe!.teams : this.s.canoe!.teams;
      const scores = teams.map((t) => t.score);
      const winner = scores[0] === scores[1] ? (this.random() < 0.5 ? 0 : 1) : scores[0] > scores[1] ? 0 : 1;
      const out = this.s.settings.knockouts ? teams[1 - winner].members.filter((pk) => this.s.players[pk]) : [];
      for (const pk of out) this.s.players[pk].out = stage;
      result = { stage, winner, scores, out, reason };
    } else {
      const d = this.s.drunk!;
      const ranked = Object.entries(d.drinkers).sort((a, b) => b[1].total - a[1].total);
      const champion = sick ?? ranked[0]?.[0];
      if (sick) d.sick = sick;
      const out = ranked.map(([pk]) => pk).filter((pk) => pk !== champion && this.s.settings.knockouts);
      for (const pk of out) if (this.s.players[pk]) this.s.players[pk].out = "drunk";
      result = { stage, out, champion, reason };
      this.s.champion = champion;
    }
    this.s.result = result;
    this.s.results = [...this.s.results.filter((r) => r.stage !== stage), result];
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

  // ───── Game 2: steering ─────

  steer(pk: string, v: number): Result {
    if (this.s.stage !== "canoe" || !this.s.canoe) throw new GameError("That game isn't on");
    const p = this.s.players[pk];
    if (!p || p.out) throw new GameError("You're watching this one from the shore");
    const c = this.s.canoe;
    if (!c.teams.some((t) => t.members.includes(pk))) throw new GameError("You're not in a canoe");
    // sliders can be set during the 3-2-1, so teams can line up before the off
    c.sliders[pk] = Math.round(Math.max(-1, Math.min(1, Number(v) || 0)) * 100) / 100;
    this.steered.add(pk);
    this.changed();
    return { ok: true, message: "steering" };
  }

  // ───── Game 3: the drinks wheel ─────

  stop(pk: string, spinId: number, t: number): Result {
    this.playing("drunk", pk);
    const d = this.s.drunk!.drinkers[pk];
    if (!d) throw new GameError("You're not at the table");
    if (d.spin.id !== spinId) return { ok: false, message: "late: That spin is already over" };
    const now = this.now();
    if (now < d.spin.startAt + STOP_AFTER_MS) throw new GameError("Wait for the wheel to spin");
    // the moment they pressed, by the server's clock (allowing for a slow connection)
    let at = Number.isFinite(t) ? t : now;
    at = Math.max(at, now - MAX_LAG_MS, d.spin.startAt + STOP_AFTER_MS);
    at = Math.min(at, now);
    const slice = sliceAt(wheelAngle(d.spin, at - d.spin.startAt));
    const got = SLICES[slice].drinks;
    d.total += got;
    d.spins++;
    // keep where the wheel stopped, so pages draw it resting there while the pirate drinks
    d.last = { slice, got, doubled: false, at: now, angle: wheelAngle(d.spin, at - d.spin.startAt) % 360 };
    d.spin = { id: spinId + 1, startAt: now + DRINK_MS, ...newMotion(this.random) };
    this.changed();
    if (d.total >= this.s.settings.drunkLimit) this.finish("sick", pk);
    return { ok: true, message: `drink: ${slice} ${got} ${at}` };
  }

  double(pk: string): Result {
    this.playing("drunk", pk);
    const d = this.s.drunk!.drinkers[pk];
    if (!d?.last) throw new GameError("Spin first");
    if (d.doubleUsed) throw new GameError("You already used your double");
    if (this.now() > d.last.at + DRINK_MS) throw new GameError("Too late: double it while he drinks");
    d.doubleUsed = true;
    d.total += d.last.got;
    d.last.got *= 2;
    d.last.doubled = true;
    this.changed();
    if (d.total >= this.s.settings.drunkLimit) this.finish("sick", pk);
    return { ok: true, message: `doubled: ${d.last.got}` };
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
