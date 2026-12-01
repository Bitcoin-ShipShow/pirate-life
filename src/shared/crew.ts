// The 8 painted crew pirates (public/art/crew-1..8.webp, 400 px tall): which one each player gets,
// and where each one's mouth is. Shared, because the server needs the mouths to catch drinks.

/** Which of the 8 painted pirates a player gets: always the same one for the same key. */
export function crewOf(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return 1 + (h % 8);
}

/** Where each painted crew pirate's mouth is, as a share of the picture's width and height. */
export const CREW_MOUTH: [number, number][] = [[0.59, 0.158], [0.525, 0.14], [0.56, 0.13], [0.53, 0.095], [0.57, 0.12], [0.54, 0.138], [0.51, 0.098], [0.515, 0.137]];
/** Each crew picture's width ÷ height. */
export const CREW_ASPECT = [214, 243, 233, 204, 228, 191, 207, 213].map((w) => w / 400);
