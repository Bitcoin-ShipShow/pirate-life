// Grow the Pirate's Toenail: which words count, and what they're worth. The list comes from the
// Bitcoin whitepaper (scripts/make-words.py builds whitepaper-words.json): a word is worth as
// many points as times it appears there (plurals count with their singular). Little words
// (the, of, and, it, is…) aren't in the list, so they score nothing.

import { readFileSync } from "node:fs";

const data = JSON.parse(readFileSync(new URL("./whitepaper-words.json", import.meta.url), "utf8")) as { points: Record<string, number>; forms: Record<string, string> };

const SMALL = new Set("a an the and or but nor so yet for if then than of to in on at by from with into onto upon over under about after before through during without within between among is am are was were be been being have has had do does did can could will would shall should may might must i me my we us our you your he him his she her it its they them their this that these those who whom which what where when why how not no only also just very too such all any each every some more most much many few".split(" "));

export type WordCheck = { ok: true; word: string; pts: number } | { ok: false; why: "small" | "unknown" | "empty" };

/** "Transactions!" -> transaction, 68 points. */
export function checkWord(raw: string): WordCheck {
  const w = String(raw ?? "")
    .toLowerCase()
    .replace(/[’']/g, "'")
    .trim()
    .split(/\s+/)[0] // one word at a time
    ?.replace(/'s$/, "")
    .replace(/[^a-z]/g, "")
    .slice(0, 30);
  if (!w) return { ok: false, why: "empty" };
  const base = data.forms[w] ?? w;
  const pts = data.points[base];
  if (pts) return { ok: true, word: base, pts };
  return { ok: false, why: SMALL.has(w) || w.length < 3 ? "small" : "unknown" };
}

export const ALL_WORDS = Object.keys(data.points);
export const wordPoints = (w: string) => data.points[w] ?? 0;
