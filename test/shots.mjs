// Walks a whole show against a running server and saves screenshots of the board and two phones.
//   BASE=http://localhost:8092 HOST_TOKEN=… CHROME=…/chrome node test/shots.mjs
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:8092";
const TOKEN = process.env.HOST_TOKEN;
const OUT = process.env.OUT ?? "test-results/shots";
const BOTS = Number(process.env.BOTS ?? 9);
mkdirSync(OUT, { recursive: true });
const host = (path, body = {}) => fetch(`${BASE}/api/host/${path}`, { method: "POST", headers: { "Content-Type": "application/json", "x-host-token": TOKEN }, body: JSON.stringify(body) }).then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(`${path}: ${(await r.json()).error}`))));
const state = () => fetch(`${BASE}/api/state`).then((r) => r.json()).then((j) => JSON.parse(j.event.content));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: process.env.CHROME });
const board = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const phones = [await phoneCtx.newPage(), await phoneCtx.newPage()];
const errors = [];
for (const p of [board, ...phones]) p.on("pageerror", (e) => errors.push(String(e)));

await host("reset").catch(() => {});
await host("bots/clear");
await host("players/clear");
if (process.env.WARMUP) await host("quiz", { question: "What is the name of our ship?", answer: "Sea Ostrich" });
await host("settings", { countdownSeconds: 1, toenailSeconds: 15, canoeSeconds: 40, canoePracticeSeconds: 15, drunkLimit: 30, drunkPracticeSeconds: 12, knockouts: true });
await board.goto(`${BASE}/board`);
for (const [i, p] of phones.entries()) {
  await p.goto(`${BASE}/play?seat=${i + 1}`);
  await p.waitForSelector('body[data-screen="join"]');
  await p.fill("#name", `Phone ${i + 1}`);
  await p.click("#join-form .si-gold");
}
await host("bots/add", { count: BOTS });
await wait(1200);
const shot = async (name) => {
  await board.screenshot({ path: `${OUT}/${name}-board.png` });
  for (const [i, p] of phones.entries()) await p.screenshot({ path: `${OUT}/${name}-phone${i + 1}.png` });
  console.log("shot", name);
};
const until = async (fn, ms = 120_000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn(await state())) return;
    await wait(300);
  }
  throw new Error("timed out");
};
await shot("01-lobby");

// Warm-up (only if WARMUP is set)
if (process.env.WARMUP) {
  await host("next");
  await wait(800);
  await shot("01b-warm-intro");
  await host("next");
  await wait(2500);
  await phones[0].fill("#warm-answer", "Sea Ostrich");
  await phones[0].press("#warm-answer", "Enter");
  await wait(6000);
  await shot("01c-warm-play");
  await until((s) => s.phase === "over");
  await wait(800);
  await shot("01d-warm-over");
}

// Round 1
await host("next");
await wait(700);
await shot("02-toe-intro");
await host("next");
await wait(1500);
const words = ["transaction", "block", "hash", "node", "proof", "network", "merkle", "nonce"];
for (const w of words) {
  for (const p of process.env.ONE_TYPER ? phones.slice(0, 1) : phones) {
    if ((await p.evaluate(() => document.body.dataset.screen)) !== "toenail") continue;
    await p.fill("#word", w);
    await p.press("#word", "Enter");
  }
  await wait(450);
}
await shot("03-toe-play");
await until((s) => s.phase === "over");
await wait(1500);
await shot("04-toe-stats");
await wait(5500);
await shot("05-toe-plank");
await wait(9000);
await shot("06-toe-boats");

// Round 2
await host("next");
await wait(1200);
await shot("07-canoe-hold");
await host("next");
await wait(4000);
await shot("08-canoe-practice");
await until((s) => s.phase === "intro");
await wait(800);
await shot("09-canoe-intro");
await host("next");
await wait(9000);
for (const p of phones) await p.evaluate(() => { const el = document.querySelector("#steer"); el.value = "40"; el.dispatchEvent(new Event("input")); });
await wait(6000);
await shot("10-canoe-race");
await until((s) => s.phase === "over");
await wait(1500);
await shot("11-canoe-finish");
await wait(3000);
await shot("12-canoe-pit");
await wait(4500);
await shot("13-canoe-smash");

// Round 3
await host("next");
await wait(1200);
await shot("14-drunk-hold");
await host("next");
await wait(5000);
await shot("15-drunk-practice");
await until((s) => s.phase === "intro");
await wait(800);
await shot("16-drunk-intro");
await host("next");
await wait(10_000);
await shot("17-drunk-play");
await until((s) => s.phase === "over", 200_000);
await wait(1500);
await shot("18-drunk-over");
await host("next");
await wait(1500);
await shot("19-done");

console.log(errors.length ? `PAGE ERRORS:\n${errors.join("\n")}` : "no page errors");
await browser.close();
