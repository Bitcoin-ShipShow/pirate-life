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
  steer: 25913, // device key: { v } -> slider position -1..1 (Canoe)
  stop: 25914, // device key: { spin, t } -> stop my wheel at server time t (Drunk)
  double: 25915, // device key: { spin } -> double the drink I just landed (Drunk, once per game)
  prize: 25916, // device key: { address } | { qr: true } -> the champion claims the prize
  answer: 25917, // device key: { text } -> an answer to the warm-up question
  state: 30911, // show key, d=state: the public game state (the relay keeps the latest)
} as const;

/** The three games, in show order. */
export type Stage = "lobby" | "warmup" | "toenail" | "canoe" | "drunk" | "done";
/** intro: teams shown, waiting for the host. play: the game is on (after a 3-2-1). over: result. */
export type Phase = "intro" | "play" | "over";

/** Show order. The warm-up only happens if the host has set a question. */
export const STAGES: Stage[] = ["warmup", "toenail", "canoe", "drunk"];
export const STAGE_TITLE: Record<Stage, string> = {
  lobby: "Pirate Life",
  warmup: "Warm-up",
  toenail: "Pirate's Toes",
  canoe: "Toe Boats",
  drunk: "Grog Hut",
  done: "Pirate Life",
};

export interface Settings {
  title: string;
  toenailSeconds: number;
  canoeSeconds: number;
  /** Drunk ends when someone reaches this many drinks… */
  drunkLimit: number;
  /** …or after this long (most drinks wins). */
  drunkMaxSeconds: number;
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
  title: "Pirate Life",
  toenailSeconds: 45,
  canoeSeconds: 60,
  drunkLimit: 40,
  drunkMaxSeconds: 120,
  countdownSeconds: 3,
  prizeSats: 5000,
  knockouts: true,
  warmupSeconds: 15,
};

export interface PubPlayer {
  name: string;
  picture?: string;
  npub?: string;
  bot?: boolean;
  /** Knocked out (or joined after the show started): watching from here on. */
  out?: Stage | "late";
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
  /** The score where a nail is about two-thirds grown (sets the drawing scale). */
  scale: number;
}

// ───── Game 2: Toenail Canoes ─────
export interface Boat {
  /** Distance down the river (m). */
  d: number;
  /** Across the river (m, 0 = the river's middle line at d = 0). */
  x: number;
  /** Heading in radians (0 = straight downstream, + = to the right). */
  h: number;
  /** The team's steering right now (-1..1): the average of the sliders. */
  steer: number;
  /** Bumped the bank at (server ms). */
  bump?: number;
}
export interface CanoeTeam extends Team {
  boat: Boat;
  score: number;
  /** Coins this team picked up (ids). */
  got: number[];
}
export interface CanoeState {
  seed: number;
  teams: [CanoeTeam, CanoeTeam];
  /** Every player's slider (-1..1), so teammates can see each other's pull. */
  sliders: Record<string, number>;
  /** Server time of this snapshot's physics, so pages can smooth between snapshots. */
  simAt: number;
}

// ───── Game 3: Get the Pirate Drunk ─────
export interface Spin {
  id: number;
  /** The wheel starts turning (server ms). Before this the pirate is drinking. */
  startAt: number;
  /** Wheel motion (see shared/wheel.ts). */
  a0: number;
  w0: number;
  ph: number;
  /** Set once stopped. */
  stopAt?: number;
  slice?: number;
  /** Drinks this spin was worth (doubled if they used their double on it). */
  got?: number;
  doubled?: boolean;
}
export interface Drinker {
  total: number;
  spin: Spin;
  /** Their one double is used up. */
  doubleUsed: boolean;
  /** The last stop: which slice, drinks got, and where the wheel rests (degrees). */
  last?: { slice: number; got: number; doubled: boolean; at: number; angle: number };
  spins: number;
}
export interface DrunkState {
  drinkers: Record<string, Drinker>;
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
  { color: "#e8574a", toe: "Team Left Toe", boat: "The Left Nail" },
  { color: "#3aa0e8", toe: "Team Right Toe", boat: "The Right Nail" },
] as const;

/** Players still in the show. */
export function alive(s: Pick<PubState, "players">) {
  return Object.keys(s.players).filter((pk) => !s.players[pk].out);
}

/** Which team (0/1) a player is on in the current team game, or -1. */
export function teamOf(s: PubState, pk: string): number {
  const t = s.stage === "toenail" ? s.toe?.teams : s.stage === "canoe" ? s.canoe?.teams : undefined;
  if (!t) return -1;
  return t[0].members.includes(pk) ? 0 : t[1].members.includes(pk) ? 1 : -1;
}
