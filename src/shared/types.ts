// What the server tells every page, and what pages send back. Everything here is public.

/**
 * Nostr event kinds this game uses (the game's own, not standard kinds). Player actions use the
 * "ephemeral" range (20000-29999): relays never store them, and they only ever go to the game's
 * own relay, so nothing a player does lands in their Nostr feed.
 */
export const KIND = {
  join: 25910, // device key: { name, avatar } -> join (or rename)
  link: 25911, // the player's real Nostr key, tag ["p", devicePubkey]: "this device plays as me"
  word: 25912, // device key: { text } -> a whitepaper word (Toenail)
  steer: 25913, // device key: { v } -> slider position -1..1 (steers your boat / moves your toenail)
  prize: 25916, // device key: { address } | { qr: true } -> the champion claims the prize
  answer: 25917, // device key: { text } -> an answer to the warm-up question
  state: 30911, // show key, d=state: the public game state (the relay keeps the latest)
} as const;

/** The three games, in show order. */
export type Stage = "lobby" | "warmup" | "toenail" | "canoe" | "drunk" | "done";
/**
 * hold: the holding screen (teams shown), waiting for the host to start the practice.
 * practice: a short practice run (3-2-1, then the clock). No points.
 * intro: waiting for the host to start the real round. play: the round is on (after a 3-2-1).
 * over: the result.
 * Grow Ho Ho goes intro → play → over; Toe Boats and Drunk as Nails go hold → practice → intro → play → over.
 */
export type Phase = "hold" | "practice" | "intro" | "play" | "over";

/** Show order. The warm-up only happens if the host has set a question. */
export const STAGES: Stage[] = ["warmup", "toenail", "canoe", "drunk"];
export const STAGE_TITLE: Record<Stage, string> = {
  lobby: "Shiver Me Toenails",
  warmup: "Warm-up",
  toenail: "Grow Ho Ho",
  canoe: "Toe Boats",
  drunk: "Drunk as Nails",
  done: "Shiver Me Toenails",
};

export interface Settings {
  title: string;
  toenailSeconds: number;
  /** Longest the boat race may take (the course is sized so most boats finish before this). */
  canoeSeconds: number;
  canoePracticeSeconds: number;
  /** Drunk as Nails ends when someone reaches this many drinks (they throw up)… */
  drunkLimit: number;
  /** …or after this long (most drinks wins). */
  drunkMaxSeconds: number;
  drunkPracticeSeconds: number;
  /** The 3-2-1 before each game. */
  countdownSeconds: number;
  /** The champion's prize. */
  prizeSats: number;
  /** How long players get to answer the warm-up question. */
  warmupSeconds: number;
  /** false = practice: losers stay in, so every game can be tried by everyone. */
  knockouts: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  title: "Shiver Me Toenails",
  toenailSeconds: 45,
  canoeSeconds: 60,
  canoePracticeSeconds: 20,
  drunkLimit: 30,
  drunkMaxSeconds: 120,
  drunkPracticeSeconds: 30,
  countdownSeconds: 3,
  prizeSats: 5000,
  knockouts: true,
  warmupSeconds: 15,
};

/** Pirates per toenail boat. */
export const CREW_SIZE = 3;
/** How many pirates (by total score) get through to Drunk as Nails. */
export const FINALISTS = 5;
/** Grow Ho Ho: everyone on the winning team gets this bonus. */
export const TOE_BONUS = 25;

export interface PubPlayer {
  name: string;
  picture?: string;
  npub?: string;
  bot?: boolean;
  /** Knocked out (or joined after the show started): watching from here on. */
  out?: Stage | "late" | "plank" | "pit";
}

/** A player's points so far (Grow Ho Ho + Toe Boats). Drunk as Nails starts everyone from zero. */
export interface PlayerScore {
  /** Grow Ho Ho: points for where they ranked among everyone (50–100). */
  toe?: number;
  /** …their rank (1 = most whitepaper points), out of toeOf. */
  toeRank?: number;
  toeOf?: number;
  /** Grow Ho Ho: the winning team's bonus. */
  bonus?: number;
  /** Toe Boats: points for where their boat finished (25–100). */
  boat?: number;
  /** …their boat's place, out of boatOf. */
  boatPlace?: number;
  boatOf?: number;
}

export interface Team {
  name: string;
  color: string;
  members: string[];
}

// ───── Warm-up: a question about the show's guest (no points) ─────
export interface WarmState {
  question: string;
  /** Who got it right, in the order they did. */
  correct: string[];
  /** How many players have answered at all. */
  answered: number;
  /** The answer (only once the round is over). */
  answer?: string;
}

// ───── Game 1: Grow the Pirate's Toenail ─────
export interface ToeTeam extends Team {
  /** Points as scored. */
  raw: number;
  /** Points scaled up for a smaller team, so team size doesn't decide it. This decides the winner. */
  score: number;
  /** Words the team has scored, newest first, with how many teammates scored each. */
  words: { w: string; n: number; pts: number }[];
}
export interface ToeWord {
  id: number;
  at: number;
  pk: string;
  team: number;
  word: string;
  pts: number;
}
export interface ToeState {
  teams: [ToeTeam, ToeTeam];
  /** Recent scored words (they float across the board). */
  feed: ToeWord[];
  /** Words each player has scored (a player scores each word once). */
  scored: Record<string, string[]>;
  /** Each player's own whitepaper points (they decide the rank points). */
  pts: Record<string, number>;
  /** The score where a nail is about two-thirds grown (sets the drawing scale). */
  scale: number;
}

// ───── Game 2: Toe Boats (a race, crews of 3) ─────
export interface Boat {
  /** Distance down the river (m). */
  d: number;
  /** Across the river (m, 0 = the river's middle line at d = 0). */
  x: number;
  /** Heading in radians (0 = straight downstream, + = to the right). */
  h: number;
  /** The crew's steering right now (-1..1): the average of the sliders. */
  steer: number;
  /** Speed (m/s): bitcoins speed it up, barges slow it down. */
  v: number;
  /** Hit a bank or a barge at (race seconds). */
  bump?: number;
  /** Grabbed a bitcoin at (race seconds). */
  boost?: number;
  /** Just hit a barge: slides past barges until (race seconds). */
  ghost?: number;
  /** Crossed the finish line at (race seconds). */
  fin?: number;
}
export interface CanoeTeam extends Team {
  boat: Boat;
  /** Bitcoins this boat picked up (ids). Every boat has its own bitcoins. */
  got: number[];
}
export interface CanoeState {
  seed: number;
  /** The course length (m). */
  len: number;
  /** This is the practice run (no points). */
  practice: boolean;
  teams: CanoeTeam[];
  /** Every player's slider (-1..1), so crewmates can see each other's pull. */
  sliders: Record<string, number>;
  /** Server time of this snapshot's physics, so pages can smooth between snapshots. */
  simAt: number;
}

// ───── Game 3: Drunk as Nails (drinks fall, toenails bat them to your pirate) ─────
export interface Drink {
  id: number;
  /** The toenail (pirate index) it bounced off first: it only bounces off that one after. */
  n?: number;
  /** Which drink (see shared/arena.ts DRINKS). */
  k: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}
export interface Arena {
  /** The pirates, left to right. */
  pirates: string[];
  /** Each pirate's toenail (its middle, across the arena). */
  nails: number[];
  drinks: Drink[];
}
export interface Drinker {
  total: number;
  /** Which arena they're in (practice: everyone has their own). */
  arena: number;
  /** The last drink they caught (their mouth opens). */
  last?: { at: number; k: number };
  /** Practice only: threw up at (then starts again from zero). */
  puked?: number;
}
export interface DrunkState {
  practice: boolean;
  arenas: Arena[];
  drinkers: Record<string, Drinker>;
  simAt: number;
  /** Who threw up first (the champion). */
  sick?: string;
}

export interface StageResult {
  stage: Stage;
  /** The winning team (team games). */
  winner?: number;
  scores?: number[];
  /** Knocked out by this game. */
  out: string[];
  /** Grow Ho Ho: walked the plank (lowest scorers, so the boats fill up evenly). */
  plank?: string[];
  /** Grow Ho Ho: the crews for Toe Boats (drawn now, so the film shows the right pirates in each boat). */
  crews?: string[][];
  /** Toe Boats: the boats (team indexes) in the order they finished. */
  order?: number[];
  /** Toe Boats: thrown in the alligator pit (not in the top 5). */
  pit?: string[];
  /** The last game: the champion. */
  champion?: string;
  reason?: "time" | "host" | "sick";
}

export interface PubState {
  v: number;
  now: number;
  settings: Settings;
  showId: string;
  stage: Stage;
  phase: Phase;
  /** play: 3-2-1 until goAt, then the game runs until deadline. */
  goAt: number;
  deadline: number;
  players: Record<string, PubPlayer>;
  /** Points so far (Grow Ho Ho + Toe Boats). */
  scores: Record<string, PlayerScore>;
  warm?: WarmState;
  toe?: ToeState;
  canoe?: CanoeState;
  drunk?: DrunkState;
  /** The last finished game's result (shown in "over"). */
  result?: StageResult;
  results: StageResult[];
  champion?: string;
  /** The champion has sent their Lightning address / been paid. */
  claimed?: boolean;
  paid?: boolean;
  autoPay?: boolean;
  badges?: Record<string, string[]>;
}

export const TEAM_LOOKS = [
  { color: "#e8574a", toe: "Team Left Toe" },
  { color: "#3aa0e8", toe: "Team Right Toe" },
] as const;

/** The toenail boats: a name and a colour each. */
export const BOAT_LOOKS = [
  { name: "The Hangnail", color: "#e8574a" },
  { name: "The Bunion", color: "#3aa0e8" },
  { name: "The Toe Jam", color: "#f2c230" },
  { name: "The Cuticle", color: "#4fd17a" },
  { name: "The Callus", color: "#b06ae8" },
  { name: "The Ingrown", color: "#f28a30" },
  { name: "Big Toe Betty", color: "#e85aa8" },
  { name: "The Pinky Toe", color: "#3ad1d1" },
  { name: "The Clipping", color: "#a8d13a" },
  { name: "The Fungus", color: "#8a6ae8" },
  { name: "The Stinky Sock", color: "#d1a03a" },
  { name: "The Corn", color: "#ff7070" },
  { name: "The Heel", color: "#6ab0ff" },
  { name: "The Athlete's Foot", color: "#c8e85a" },
  { name: "The Nail File", color: "#ff9ad0" },
  { name: "The Toe Ring", color: "#5ae8b0" },
] as const;

/** Players still in the show. */
export function alive(s: Pick<PubState, "players">) {
  return Object.keys(s.players).filter((pk) => !s.players[pk].out);
}

/** Which team a player is on in the current team game, or -1. */
export function teamOf(s: PubState, pk: string): number {
  const t = s.stage === "toenail" ? s.toe?.teams : s.stage === "canoe" ? s.canoe?.teams : undefined;
  if (!t) return -1;
  return t.findIndex((x) => x.members.includes(pk));
}

/** How many pirates walk the plank after Grow Ho Ho, so the boats fill up with exactly 3 each. */
export function plankCount(players: number, knockouts: boolean) {
  return knockouts && players >= CREW_SIZE ? players % CREW_SIZE : 0;
}
