// Points. Grow Ho Ho and Toe Boats add up; the top 5 totals go to Drunk as Nails, which starts
// everyone from zero. The server uses these to score; the pages use them to show live standings
// (so the board and phones rank players exactly as the server will).

import { FINALISTS, type CanoeTeam, type PlayerScore, type PubState } from "./types.ts";

/**
 * Grow Ho Ho: 100 points for the most whitepaper points, 50 for the fewest, spread evenly in
 * between by rank (not by how many points). Pirates who tie share the points of the ranks they span.
 * Returns points and rank (1 = best) for each player.
 */
export function rankPoints(raw: Record<string, number>): Record<string, { pts: number; rank: number }> {
  const pks = Object.keys(raw).sort((a, b) => raw[b] - raw[a]);
  const n = pks.length;
  const at = (i: number) => (n === 1 ? 100 : 100 - (50 * i) / (n - 1));
  const out: Record<string, { pts: number; rank: number }> = {};
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && raw[pks[j + 1]] === raw[pks[i]]) j++;
    let sum = 0;
    for (let k = i; k <= j; k++) sum += at(k);
    const pts = Math.round(sum / (j - i + 1));
    for (let k = i; k <= j; k++) out[pks[k]] = { pts, rank: i + 1 };
    i = j + 1;
  }
  return out;
}

/**
 * Toe Boats: 100 points for the first boat down to 25 for the last, on a quadratic curve that
 * drops fastest at the top (winning matters most). Every pirate in a boat gets its points.
 */
export function boatPoints(place: number, boats: number) {
  if (boats <= 1) return 100;
  const x = (place - 1) / (boats - 1); // 0 first … 1 last
  return Math.round(25 + 75 * (1 - x) ** 2);
}

/** The boats in race order: finished ones by time, then the rest by how far they got. */
export function raceOrder(teams: CanoeTeam[]) {
  return teams
    .map((t, i) => i)
    .sort((a, b) => {
      const A = teams[a].boat, B = teams[b].boat;
      if (A.fin !== undefined || B.fin !== undefined) return (A.fin ?? Infinity) - (B.fin ?? Infinity) || B.d - A.d;
      return B.d - A.d;
    });
}

export const totalOf = (sc?: PlayerScore) => (sc?.toe ?? 0) + (sc?.bonus ?? 0) + (sc?.boat ?? 0);

export interface Standing {
  pk: string;
  total: number;
  /** Toe Boats points (projected while the race is on). */
  boat?: number;
  place?: number;
  rank: number;
}

/**
 * Everyone still in, best total first. During the boat race, each pirate gets the points their
 * boat would get if the race ended right now. Ties: the better boat, then Grow Ho Ho, then name.
 */
export function standings(s: Pick<PubState, "players" | "scores" | "canoe" | "stage">, pks: string[]): Standing[] {
  const live = s.stage === "canoe" && s.canoe && !s.canoe.practice ? s.canoe : null;
  const proj = new Map<string, { boat: number; place: number }>();
  if (live) {
    const order = raceOrder(live.teams);
    order.forEach((ti, i) => {
      for (const pk of live.teams[ti].members) proj.set(pk, { boat: boatPoints(i + 1, order.length), place: i + 1 });
    });
  }
  const list = pks.map((pk) => {
    const sc = s.scores[pk] ?? {};
    const p = proj.get(pk);
    const boat = p ? p.boat : sc.boat;
    const place = p ? p.place : sc.boatPlace;
    return { pk, total: (sc.toe ?? 0) + (sc.bonus ?? 0) + (boat ?? 0), boat, place, toe: sc.toe ?? 0, rank: 0 };
  });
  list.sort((a, b) => b.total - a.total || (a.place ?? 99) - (b.place ?? 99) || b.toe - a.toe || (s.players[a.pk]?.name ?? "").localeCompare(s.players[b.pk]?.name ?? "") || a.pk.localeCompare(b.pk));
  list.forEach((x, i) => (x.rank = i + 1));
  return list.map(({ toe: _t, ...x }) => x);
}

export { FINALISTS };
