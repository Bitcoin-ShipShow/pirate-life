import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Game } from "../src/server/game.ts";
import { checkWord } from "../src/server/words.ts";
import { River } from "../src/shared/river.ts";
import { stepArena, feel, mouthOf, nailX, W } from "../src/shared/arena.ts";
import { boatPoints, rankPoints } from "../src/shared/scoring.ts";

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

test("scoring: rank points 21-100 with shared ties; boat points 50-100, steep at the top", () => {
  const r = rankPoints({ a: 300, b: 200, c: 200, d: 0 });
  assert.deepEqual([r.a.pts, r.b.pts, r.c.pts, r.d.pts], [100, 61, 61, 21]);
  assert.equal(r.b.rank, 2);
  assert.equal(rankPoints({ solo: 5 }).solo.pts, 100);
  assert.equal(boatPoints(1, 10), 100);
  assert.equal(boatPoints(10, 10), 50);
  assert.ok(boatPoints(1, 10) - boatPoints(2, 10) > boatPoints(9, 10) - boatPoints(10, 10), "first place gap is the biggest");
  assert.equal(boatPoints(1, 1), 100);
});

test("toenail: each word once per player, rank points + winners' bonus, the lowest walk the plank", () => {
  const { g, pks, clock } = setup(8); // 8 = 2 boats of 3, so 2 walk the plank
  g.next(); // toenail intro
  assert.equal(g.s.stage, "toenail");
  const [a, b] = g.s.toe!.teams;
  assert.equal(a.members.length + b.members.length, 8);
  g.next(); // go
  assert.throws(() => g.word(a.members[0], "block"), /3, 2, 1/);
  clock.add(3000);
  assert.equal(g.word(a.members[0], "block").ok, true);
  clock.add(300);
  assert.equal(g.word(a.members[0], "blocks").ok, false); // same word
  assert.equal(g.word(a.members[1], "block").ok, true); // a teammate may score it too
  assert.equal(g.word(a.members[2], "transaction").ok, true);
  clock.add(300);
  assert.equal(g.word(b.members[0], "hash").ok, true);
  assert.equal(g.s.toe!.teams[0].raw, 64 + 64 + 68);
  clock.add(45_000);
  g.tick();
  assert.equal(g.s.phase, "over");
  assert.equal(g.s.result!.winner, 0);
  const sc = g.s.scores;
  assert.equal(sc[a.members[2]].toe, 100, "most whitepaper points: 100");
  assert.equal(sc[a.members[2]].bonus, 42);
  assert.equal(sc[b.members[0]].bonus, 0);
  assert.equal(sc[b.members[0]].toeRank, 4);
  assert.equal(g.s.result!.plank!.length, 2);
  for (const pk of g.s.result!.plank!) {
    assert.equal(g.s.players[pk].out, "plank");
    assert.ok(b.members.includes(pk), "a losing nobody walks the plank");
  }
  assert.equal(pks.filter((pk) => !g.s.players[pk].out).length, 6);
});

test("toenail: a number of pirates that fills the boats evenly means nobody walks the plank", () => {
  const { g, clock } = setup(9);
  g.next();
  g.next();
  clock.add(3000 + 45_000);
  g.tick();
  assert.deepEqual(g.s.result!.plank, []);
});

test("toe boats: crews of 3, holding screen, practice run, then the race; top 5 totals go on", () => {
  const { g, pks, clock } = setup(9);
  g.openStage("canoe");
  assert.equal(g.s.phase, "hold");
  const c = g.s.canoe!;
  assert.equal(c.teams.length, 3);
  assert.ok(c.teams.every((t) => t.members.length === 3));
  assert.equal(c.practice, true);
  g.next(); // practice
  assert.equal(g.s.phase, "practice");
  clock.add(3000 + 2000);
  g.tick();
  assert.ok(c.teams[0].boat.d > 15, "boats move in practice");
  g.next(); // end practice early
  assert.equal(g.s.phase, "intro");
  assert.equal(g.s.canoe!.practice, false);
  assert.equal(g.s.canoe!.teams[0].boat.d, 0, "back on the start line");
  // give team 0 a head start in Grow Ho Ho points so the ranking is clear
  for (const pk of pks) g.s.scores[pk] = { toe: 50, bonus: 0 };
  g.next(); // go
  const race = g.s.canoe!;
  for (const pk of race.teams[0].members) g.steer(pk, 0.2);
  for (let i = 0; i < 2000 && g.s.phase === "play"; i++) {
    clock.add(100);
    g.tick();
  }
  assert.equal(g.s.phase, "over");
  const r = g.s.result!;
  assert.equal(r.order!.length, 3);
  const first = race.teams[r.order![0]].members[0];
  assert.equal(g.s.scores[first].boat, 100);
  assert.equal(g.s.scores[race.teams[r.order![2]].members[0]].boat, 50);
  assert.equal(r.pit!.length, 4, "9 racers, top 5 go on");
  assert.equal(pks.filter((pk) => !g.s.players[pk].out).length, 5);
  for (const pk of race.teams[r.order![0]].members) assert.ok(!g.s.players[pk].out, "the winning crew is through");
});

test("river: same seed, same river; bitcoins speed you up; barges slow you down", () => {
  const r1 = new River(42, 500), r2 = new River(42, 500);
  assert.deepEqual(r1.coins, r2.coins);
  assert.deepEqual(r1.barges, r2.barges);
  assert.ok(r1.coins.length > 20);
  assert.ok(r1.barges.length >= 5);
  // a boat that chases bitcoins beats one that sails straight down the middle
  const run = (chase: boolean) => {
    const b = r1.start();
    const got = new Set<number>();
    let t = 0;
    while (b.fin === undefined && t < 120) {
      t += 0.05;
      const next = r1.coins.find((k) => k.d > b.d + 3 && !got.has(k.id));
      const aim = chase && next ? next.x : r1.center(b.d + 10);
      r1.step(b, Math.max(-1, Math.min(1, (aim - b.x) / 5 - b.h)), 0.05, got, t);
    }
    return b.fin ?? Infinity;
  };
  assert.ok(run(true) < run(false), "bitcoins make you faster");
  // drive straight into a barge
  const g0 = r1.barges[0];
  const b = { d: g0.d - 4, x: r1.bargeX(g0, 1), h: 0, steer: 0, v: 11 };
  const hit = r1.step(b, 0, 0.05, new Set(), 1);
  assert.equal(hit.barge, true);
  assert.ok(b.v <= 6, "slowed down");
  assert.equal(r1.step(b, 0, 0.05, new Set(), 1.05).barge, false, "can't be hit again straight away");
});

test("arena: a nail sloping towards your pirate sends drinks into their mouth", () => {
  // a drink dropped onto the nail just left of the pirate slides off towards them
  const pk = "x".repeat(64);
  const m = mouthOf(pk, 0, 1);
  let caught = 0;
  for (let off = 4; off <= 30; off += 1) {
    const a = { pirates: [pk], nails: [m.x - off], drinks: [{ id: 1, k: 0, x: m.x - off - 2, y: 0, vx: 0, vy: 0 }] };
    for (let i = 0; i < 300 && a.drinks.length; i++) caught += stepArena(a, 0.02, feel(false, 1), () => 0.99, false).length;
  }
  assert.ok(caught >= 2, `caught ${caught}`);
  assert.ok(nailX(-1) > 0 && nailX(1) < W);
});

test("grog hut: holding screen, practice with your own pirate, then everyone in one arena; first to the limit is champion", () => {
  const { g, pks, clock } = setup(3);
  g.openStage("drunk");
  assert.equal(g.s.phase, "hold");
  g.next(); // practice
  assert.equal(g.s.drunk!.arenas.length, 3, "everyone practises alone");
  g.next(); // end practice
  assert.equal(g.s.phase, "intro");
  assert.equal(g.s.drunk!.arenas.length, 1);
  assert.equal(g.s.drunk!.arenas[0].pirates.length, 3);
  g.next(); // go
  clock.add(3000);
  // every drink lands straight in pirate 0's mouth
  const d = g.s.drunk!;
  const a = d.arenas[0];
  for (let i = 0; i < 400 && g.s.phase === "play"; i++) {
    const m = mouthOf(a.pirates[0], 0, a.pirates.length);
    a.drinks.push({ id: 1000 + i, k: 3, x: m.x, y: m.y - 1, vx: 0, vy: 0 });
    clock.add(40);
    g.tick();
  }
  assert.equal(g.s.phase, "over");
  assert.equal(g.s.champion, a.pirates[0]);
  assert.ok(d.drinkers[g.s.champion!].total >= g.s.settings.drunkLimit);
  assert.equal(g.s.result!.out.length, 2);
  g.next();
  assert.equal(g.s.stage, "done");
  void pks;
});

test("the slider moves your toenail in the Drunk as Nails", () => {
  const { g, pks } = setup(2);
  g.openStage("drunk");
  g.steer(pks[0], 1);
  const dr = g.s.drunk!.drinkers[pks[0]];
  const a = g.s.drunk!.arenas[dr.arena];
  assert.equal(a.nails[a.pirates.indexOf(pks[0])], nailX(1));
});

test("nobody new can join once the show has started (players already in can still rename)", () => {
  const { g, pks } = setup(4);
  g.next();
  assert.throws(() => g.join("late".padEnd(64, "0"), "Latecomer"), /already started/);
  assert.equal(g.join(pks[0], "New Name").ok, true);
});

test("practice mode: nobody is knocked out, and everyone plays every game", () => {
  const { g, pks, clock } = setup(4);
  g.setSettings({ knockouts: false });
  g.next();
  g.next();
  clock.add(3000 + 45_000);
  g.tick();
  assert.equal(g.s.result!.out.length, 0, "4 pirates but nobody walks the plank in practice mode");
  assert.ok(pks.every((pk) => !g.s.players[pk].out));
  g.openStage("drunk");
  assert.equal(Object.keys(g.s.drunk!.drinkers).length, 4);
});

test("warm-up: host's question, right/wrong answers, no points, then Grow Ho Ho", () => {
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

test("no warm-up question: the show starts with Grow Ho Ho", () => {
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
