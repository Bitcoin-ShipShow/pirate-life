import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Game } from "../src/server/game.ts";
import { checkWord } from "../src/server/words.ts";
import { River } from "../src/shared/river.ts";
import { SLICES, sliceAt, wheelAngle, DRINK_MS } from "../src/shared/wheel.ts";

function setup(n: number) {
  let t = 1_000_000;
  const clock = { now: () => t, add: (ms: number) => (t += ms) };
  const g = new Game({ dataDir: mkdtempSync(join(tmpdir(), "pl-")), now: clock.now, random: () => 0.37 });
  const pks = Array.from({ length: n }, (_, i) => `p${i}`.padEnd(64, "0"));
  pks.forEach((pk, i) => g.join(pk, `Pirate ${i}`));
  return { g, pks, clock };
}

test("whitepaper words: points, plurals, little words", () => {
  assert.deepEqual(checkWord("Transactions!"), { ok: true, word: "transaction", pts: 68 });
  assert.deepEqual(checkWord("transaction"), { ok: true, word: "transaction", pts: 68 });
  assert.deepEqual(checkWord("the"), { ok: false, why: "small" });
  assert.deepEqual(checkWord("lambo"), { ok: false, why: "unknown" });
  assert.equal(checkWord("proof of work").ok && (checkWord("proof of work") as { word: string }).word, "proof");
});

test("toenail: each word once per player, smaller team scaled up, losers out", () => {
  const { g, pks, clock } = setup(5);
  g.next(); // toenail intro
  assert.equal(g.s.stage, "toenail");
  const [a, b] = g.s.toe!.teams;
  assert.equal(a.members.length + b.members.length, 5);
  g.next(); // go
  assert.throws(() => g.word(a.members[0], "block"), /3, 2, 1/);
  clock.add(3000);
  assert.equal(g.word(a.members[0], "block").ok, true);
  clock.add(300);
  assert.equal(g.word(a.members[0], "blocks").ok, false); // same word
  assert.equal(g.word(a.members[1], "block").ok, true); // a teammate may score it too
  clock.add(300);
  assert.equal(g.word(b.members[0], "hash").ok, true);
  const big = Math.max(a.members.length, b.members.length);
  assert.equal(g.s.toe!.teams[0].raw, 128);
  assert.equal(g.s.toe!.teams[1].score, Math.round((44 * big) / b.members.length));
  clock.add(45_000);
  g.tick();
  assert.equal(g.s.phase, "over");
  assert.equal(g.s.result!.winner, 0);
  for (const pk of b.members) assert.equal(g.s.players[pk].out, "toenail");
  assert.equal(pks.filter((pk) => !g.s.players[pk].out).length, a.members.length);
});

test("canoe: boats sail, steering moves them, coins score, losers out", () => {
  const { g, clock } = setup(8);
  g.openStage("canoe");
  g.next(); // go
  const c = g.s.canoe!;
  const [a] = c.teams;
  for (const pk of a.members) g.steer(pk, 1);
  clock.add(3000 + 2000);
  g.tick();
  assert.ok(c.teams[0].boat.d > 20, "moving");
  assert.ok(c.teams[0].boat.x > c.teams[1].boat.x, "team A steered right");
  clock.add(60_000);
  g.tick();
  assert.equal(g.s.phase, "over");
  assert.equal(g.s.result!.out.length, 4);
});

test("river: same seed, same river; a bot that steers at coins scores", () => {
  const r1 = new River(42, 60), r2 = new River(42, 60);
  assert.deepEqual(r1.coins, r2.coins);
  assert.ok(r1.coins.length > 40);
  const b = r1.start();
  const got = new Set<number>();
  let pts = 0;
  for (let t = 0; t < 60; t += 0.05) {
    const next = r1.coins.find((k) => k.d > b.d + 3 && !got.has(k.id));
    const v = next ? Math.max(-1, Math.min(1, (next.x - b.x) / 5 - b.h)) : 0;
    pts += r1.step(b, v, 0.05, got).coins.length;
  }
  assert.ok(pts > 15, `picked up ${pts}`);
});

test("wheel: slices add up; angles map to slices", () => {
  assert.ok(Math.abs(SLICES.reduce((a, s) => a + s.size, 0) - 1) < 1e-9);
  assert.equal(sliceAt(0), 0);
  assert.equal(sliceAt(-359.9), SLICES.length - 1);
  const m = { w0: 360, a0: 0.3, ph: 1 };
  assert.ok(wheelAngle(m, 1000) > wheelAngle(m, 500));
});

test("drunk: stop scores the slice, double once, first to the limit is champion", () => {
  const { g, pks, clock } = setup(3);
  g.openStage("drunk");
  g.next();
  clock.add(3000);
  assert.throws(() => g.stop(pks[0], 1, clock.now()), /Wait for the wheel/);
  clock.add(400);
  const r = g.stop(pks[0], 1, clock.now());
  assert.equal(r.ok, true);
  const d = g.s.drunk!.drinkers[pks[0]];
  const first = d.total;
  assert.ok(first >= 1);
  assert.equal(g.double(pks[0]).ok, true);
  assert.equal(d.total, first * 2);
  assert.throws(() => g.double(pks[0]), /already/);
  // keep drinking until someone is sick
  for (let i = 0; i < 200 && g.s.phase === "play"; i++) {
    clock.add(DRINK_MS + 300);
    for (const pk of pks) if (g.s.phase === "play") g.stop(pk, g.s.drunk!.drinkers[pk].spin.id, clock.now());
  }
  assert.equal(g.s.phase, "over");
  assert.ok(g.s.champion);
  assert.ok(g.s.drunk!.drinkers[g.s.champion!].total >= g.s.settings.drunkLimit);
  g.next();
  assert.equal(g.s.stage, "done");
});

test("late joiners watch", () => {
  const { g } = setup(4);
  g.next();
  g.join("late".padEnd(64, "0"), "Latecomer");
  assert.equal(g.s.players["late".padEnd(64, "0")].out, "late");
});

test("practice mode: nobody is knocked out, and everyone plays every game", () => {
  const { g, pks, clock } = setup(4);
  g.setSettings({ knockouts: false });
  g.next();
  g.next();
  clock.add(3000 + 45_000);
  g.tick();
  assert.equal(g.s.result!.out.length, 0);
  assert.ok(pks.every((pk) => !g.s.players[pk].out));
  g.openStage("drunk");
  assert.equal(Object.keys(g.s.drunk!.drinkers).length, 4);
});

test("warm-up: host's question, right/wrong answers, no points, then Pirate's Toes", () => {
  const { g, pks, clock } = setup(4);
  g.setQuiz("What is our guest's boat called?", "The Sea Ostrich / Sea Ostrich");
  g.next(); // warm-up intro
  assert.equal(g.s.stage, "warmup");
  assert.equal(g.publicState().warm?.answer, undefined, "the answer stays secret");
  g.next(); // go
  clock.add(3000);
  assert.equal(g.answer(pks[0], "the sea  OSTRICH!").ok, true);
  assert.equal(g.answer(pks[1], "duck").ok, false);
  clock.add(500);
  assert.equal(g.answer(pks[1], "Sea Ostrich").ok, true);
  clock.add(15_000);
  g.tick();
  assert.equal(g.s.phase, "over");
  assert.deepEqual(g.publicState().warm?.correct, [pks[0], pks[1]]);
  assert.equal(g.publicState().warm?.answer, "The Sea Ostrich");
  assert.ok(pks.every((pk) => !g.s.players[pk].out), "nobody is out");
  g.next();
  assert.equal(g.s.stage, "toenail");
});

test("no warm-up question: the show starts with Pirate's Toes", () => {
  const { g } = setup(4);
  g.next();
  assert.equal(g.s.stage, "toenail");
});

test("warm-up question survives a show reset", () => {
  const { g } = setup(3);
  g.setQuiz("Guest's favourite rum?", "Kraken");
  g.next();
  assert.equal(g.s.stage, "warmup");
  g.resetShow();
  g.next();
  assert.equal(g.s.stage, "warmup", "after a reset the show starts with the warm-up again");
  assert.equal(g.publicState().warm?.question, "Guest's favourite rum?");
});
