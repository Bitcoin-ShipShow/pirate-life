// Walks a whole show against a running server and saves screenshots of the board and two phones.
//   BASE=http://localhost:8091 HOST_TOKEN=… CHROME=…/chrome node test/shots.mjs
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:8091";
const TOKEN = process.env.HOST_TOKEN;
const OUT = process.env.OUT ?? "test-results/shots";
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
await host("settings", { countdownSeconds: 1, toenailSeconds: 20, canoeSeconds: 20, drunkLimit: 40 });
await board.goto(`${BASE}/board`);
for (const [i, p] of phones.entries()) {
  await p.goto(`${BASE}/play?seat=${i + 1}`);
  await p.waitForSelector('body[data-screen="join"]');
  await p.fill("#name", `Phone ${i + 1}`);
  await p.click("#join-form .si-gold");
}
await host("bots/add", { count: 8 });
await wait(800);
const shot = async (name) => {
  await board.screenshot({ path: `${OUT}/${name}-board.png` });
  for (const [i, p] of phones.entries()) await p.screenshot({ path: `${OUT}/${name}-phone${i + 1}.png` });
};
await shot("1-lobby");

// Game 1
await host("next");
await wait(600);
await shot("2-toe-intro");
await host("next");
await wait(1500);
const words = ["transaction", "block", "hash", "node", "lambo", "the", "proof", "network", "merkle", "nonce"];
for (const w of words) {
  for (const p of phones) {
    if ((await p.evaluate(() => document.body.dataset.screen)) !== "toenail") continue;
    await p.fill("#word", w);
    await p.press("#word", "Enter");
  }
  await wait(450);
}
await wait(2500);
await shot("3-toe-play");
await host("end");
await wait(1800);
await shot("4-toe-snap");
await wait(2500);
await shot("5-toe-over");

// Game 2 (jump straight in, so both phones play whatever happened above)
await host("reset");
await host("open", { stage: "canoe" });
await wait(500);
await shot("6-canoe-intro");
await host("next");
for (let k = 0; k < 24; k++) {
  for (const [i, p] of phones.entries()) {
    if ((await p.evaluate(() => document.body.dataset.screen)) !== "canoe") continue;
    await p.evaluate((v) => {
      const s = document.querySelector("#steer");
      s.value = String(v);
      s.dispatchEvent(new Event("input"));
    }, Math.round(Math.sin(k / 3 + i) * 80));
  }
  await wait(250);
}
await shot("7-canoe-play");
await host("end");
await wait(2200);
await shot("8-canoe-over");

// Game 3
await host("reset");
await host("open", { stage: "drunk" });
await wait(500);
await shot("9-drunk-intro");
await host("next");
await wait(1600);
for (let k = 0; k < 6; k++) {
  for (const p of phones) {
    const b = p.locator("#stop");
    if (await b.isEnabled().catch(() => false)) await b.dispatchEvent("pointerdown");
  }
  await wait(900);
}
await shot("10-drunk-play");
for (let k = 0; k < 120 && (await state()).phase === "play"; k++) await wait(500);
await wait(1500);
await shot("11-drunk-over");
await host("next");
await wait(800);
await shot("12-done");
console.log("errors:", errors.length ? errors : "none");
console.log("final:", (await state()).stage, (await state()).champion?.slice(0, 8));
await browser.close();
