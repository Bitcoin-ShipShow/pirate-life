// The players' page. Join with a name (or Nostr), then play whichever game is on:
// type whitepaper words, steer the canoe, stop the drinks wheel. Knocked out? Watch the rest.

import { KIND, STAGE_TITLE, teamOf, type PubState, type Stage } from "../shared/types.ts";
import { DRINK_MS, SLICES, sliceAt, STOP_AFTER_MS } from "../shared/wheel.ts";
import { Conn, loadConfig, plain, SEAT, serverNow } from "./net.ts";
import { extensionSigner, hasExtension, pendingConnect, restoreSigner, startNostrConnect, withTimeout, type Signer } from "./signer.ts";
import { $, autoCanvas, boatNow, clockText, countdownLeft, drawRiver, drinkerSvg, drunkLevel, esc, fmt, nameOf, pic, pirateConfetti, riverFor, secondsLeft, toast, ToeScene, wheelNow, wheelSvg, crewHead, championScene } from "./ui.ts";
import { ShowView } from "./views.ts";

if (new URLSearchParams(location.search).has("reset")) {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("pirate-life.")) localStorage.removeItem(k);
  } catch {
    /* private mode */
  }
  const keep = new URLSearchParams(location.search);
  keep.delete("reset");
  location.replace(`${location.pathname}${keep.size ? `?${keep}` : ""}`);
}

const cfg = await loadConfig();
let drawQueued = false;
const conn = new Conn(cfg, () => {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => {
    drawQueued = false;
    if (conn.state) render(conn.state);
  });
}, (on) => document.body.classList.toggle("offline", !on));
const me = conn.pubkey;
document.body.classList.add(matchMedia("(pointer: coarse)").matches ? "touch" : "mouse");

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* fine */
    }
  },
};

function show(screen: string) {
  if (document.body.dataset.screen !== screen) document.body.dataset.screen = screen;
}

// ───── joining ─────
const nameInput = $("#name") as HTMLInputElement;
nameInput.value = store.get(`pirate-life.name${SEAT}`) ?? "";
let avatar = Number(store.get(`pirate-life.avatar${SEAT}`)) || 1 + Math.floor(Math.random() * 16);
$("#avatars").innerHTML = Array.from({ length: 16 }, (_, i) => `<button type="button" class="si-av" data-av="${i + 1}"><img src="/avatars/${i + 1}.svg" alt=""></button>`).join("");
const markAvatar = () => document.querySelectorAll<HTMLElement>(".si-av").forEach((b) => b.classList.toggle("on", Number(b.dataset.av) === avatar));
markAvatar();
$("#avatars").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>(".si-av");
  if (!b) return;
  avatar = Number(b.dataset.av);
  markAvatar();
});
$("#join-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = nameInput.value.trim();
  if (!name) return nameInput.focus();
  store.set(`pirate-life.name${SEAT}`, name);
  store.set(`pirate-life.avatar${SEAT}`, String(avatar));
  nameInput.blur();
  const r = await conn.act(KIND.join, { name, avatar });
  if (!r.ok) toast(plain(r.message), "error");
});

let signer: Signer | null = restoreSigner();
void signer;
if (hasExtension()) $("#si-ext").hidden = false;
const siMsg = (t: string) => ($("#si-msg").textContent = t);
async function signedIn(sg: Signer) {
  signer = sg;
  siMsg("Signing you in…");
  try {
    const pk = await withTimeout(sg.getPublicKey(), 60_000, "Your signer didn't answer");
    const j = await conn.act(KIND.join, { name: `Pirate ${pk.slice(0, 4)}` });
    if (!j.ok) throw new Error(plain(j.message));
    const ev = await withTimeout(sg.signEvent({ kind: KIND.link, created_at: Math.floor(Date.now() / 1000), tags: [["p", me]], content: "" }), 90_000, "Your signer didn't sign");
    const r = await conn.send(ev);
    if (!r.ok) throw new Error(plain(r.message));
    siMsg("");
  } catch (e) {
    siMsg((e as Error).message);
  }
}
$("#si-ext").addEventListener("click", () => void signedIn(extensionSigner()));
let connectAbort: AbortController | null = null;
$("#si-app").addEventListener("click", async () => {
  const nc = startNostrConnect();
  ($("#si-open") as HTMLAnchorElement).href = nc.sameDeviceUri;
  ($("#si-qr") as HTMLImageElement).src = `/api/qr.svg?text=${encodeURIComponent(nc.uri)}`;
  $("#si-connect").hidden = false;
  connectAbort?.abort();
  connectAbort = new AbortController();
  try {
    const sg = await nc.wait(connectAbort.signal);
    $("#si-connect").hidden = true;
    await signedIn(sg);
  } catch (e) {
    if (!connectAbort.signal.aborted) siMsg((e as Error).message);
  }
});
$("#si-cancel").addEventListener("click", () => {
  connectAbort?.abort();
  $("#si-connect").hidden = true;
});
const params = new URLSearchParams(location.search);
if (params.get("signer") === "back" && pendingConnect()) {
  const nc = startNostrConnect({ resume: true });
  connectAbort = new AbortController();
  nc.wait(connectAbort.signal).then(signedIn, (e) => siMsg((e as Error).message));
}

// ───── the screens ─────

function render(s: PubState) {
  document.querySelectorAll(".prize-sats").forEach((el) => (el.textContent = fmt(s.settings.prizeSats)));
  const p = s.players[me];
  $("#claim").hidden = !(s.champion === me && (s.stage === "done" || (s.stage === "drunk" && s.phase === "over")));
  backdrop(p && (!p.out || s.stage === "warmup") && (s.phase === "intro" || s.stage === "warmup") ? s : null);
  document.body.dataset.stage = s.stage; // (the lobby gets the harbour painting behind it)
  if (!p) return show("join");
  if (s.stage === "lobby") return msg(lobbyText(s));
  if (s.stage === "done") return msg(doneText(s));
  if (p.out && s.stage !== "warmup") return watch(s, outText(s, p.out));
  if (s.phase === "intro") return msg(introText(s));
  if (s.phase === "over" && s.stage === "warmup") return msg(warmOverText(s));
  if (s.phase === "over") return watch(s, resultText(s));
  if (s.stage === "warmup") return warmup(s);
  if (s.stage === "toenail") return toenail(s);
  if (s.stage === "canoe") return canoe(s);
  if (s.stage === "drunk") return drunk(s);
}

// before games 2 and 3: the boats / the beach (zoomed in on your pirate) behind the instructions
let bgView: ShowView | null = null;
function backdrop(s: PubState | null) {
  const on = !!s && ((s.phase === "intro" && (s.stage === "warmup" || s.stage === "toenail" || s.stage === "canoe" || s.stage === "drunk")) || (s.stage === "warmup" && s.phase === "over"));
  $("#msg-bg").hidden = !on;
  document.body.classList.toggle("has-bg", on);
  if (!on) return;
  bgView ??= new ShowView($("#msg-bg"), { me, backdrop: true });
  bgView.render(s!);
}

function msg(html: string) {
  if ($("#msg").dataset.html !== html) {
    $("#msg").dataset.html = html;
    $("#msg").innerHTML = html;
  }
  show("msg");
}

const GAMES = `<ol class="pl-games"><li><b>Pirate's Toes</b></li><li><b>Toe Boats</b></li><li><b>Grog Hut</b></li></ol><p class="pl-small">Lose a game and you're out (you can still watch).</p>`;

function lobbyText(s: PubState) {
  const n = Object.keys(s.players).length;
  return `<div class="card"><h1 class="pl-logo">Pirate Life</h1><div class="me-line">${face(s, me)} <b>${esc(nameOf(s, me))}</b>, you're aboard!</div><p>Three games tonight:</p>${GAMES}<p class="pl-wait">⏳ Waiting for the captain to start… <small>${n} pirate${n === 1 ? "" : "s"} aboard</small></p></div>`;
}

function face(s: PubState, pk: string) {
  return `<img class="face" src="${esc(pic(s, pk))}" alt="" referrerpolicy="no-referrer">`;
}

const HOW: Record<string, string> = {
  warmup: `A question about tonight's guest. Type your answer: you'll find out right away if you got it. <b>No points, just for fun!</b>`,
  toenail: `Make the pirate's toenails grow by typing words that appear in the <b>Bitcoin whitepaper</b>.`,
  canoe: `Steer the boat with your team to pick up prizes on the river.`,
  drunk: `Stop your wheel to drink what it lands on. You can <b>DOUBLE</b> one drink. <b>First pirate to throw up wins!</b>`,
};

function introText(s: PubState) {
  const ti = teamOf(s, me);
  const teams = s.stage === "toenail" ? s.toe?.teams : s.canoe?.teams;
  const team = ti >= 0 && teams ? `<div class="team-big" style="--tc:${teams[ti].color}">You're on <b>${esc(teams[ti].name)}</b></div>` : "";
  const q = s.stage === "warmup" && s.warm ? `<div class="warm-q">${esc(s.warm.question)}</div>` : "";
  return `<div class="card"><p class="pl-next">Next game</p><h1>${esc(STAGE_TITLE[s.stage])}</h1>${q}${team}<p class="pl-howto">${HOW[s.stage] ?? ""}</p><p class="pl-wait">⏳ Get ready…</p></div>`;
}

function resultText(s: PubState) {
  const r = s.result;
  if (!r) return "";
  if (r.stage === "drunk") return r.champion === me ? `🤮 <b>You threw up first: YOU'RE THE CHAMPION!</b>` : `🤮 <b>${esc(nameOf(s, r.champion!))}</b> threw up first and is the champion!`;
  const teams = r.stage === "toenail" ? s.toe?.teams : s.canoe?.teams;
  const mine = teams?.findIndex((t) => t.members.includes(me)) ?? -1;
  if (mine >= 0 && mine !== r.winner) return `😬 <b>Your team lost.</b> Practice mode is on, so you stay in.`;
  return `🎉 <b>Your team won!</b> You're through to the next game.`;
}

function outText(s: PubState, why: Stage | "late") {
  if (why === "late") return s.settings.knockouts === false ? "Practice mode: you'll be in the next game." : "You joined after the show started, so you're watching.";
  if (why === "drunk") return `<div class="elim"><b>GOOD DRINKING, PIRATE!</b><span>You didn't throw up first. You're in the audience now.</span></div>`;
  return `<div class="elim"><b>YOU'RE ELIMINATED</b><span>…but you're in the audience now. Enjoy the show!</span></div>`;
}

function doneText(s: PubState) {
  const c = s.champion;
  if (!c) return `<div class="card"><h1>Pirate Life</h1><p>The show is over. Thanks for playing!</p></div>`;
  return championScene(c, `<div class="card center"><img class="rs-belt" src="/badges/belt.png" alt=""><h1>${c === me ? "YOU ARE THE CHAMPION!" : "Our champion"}</h1><div class="champ-name">${esc(nameOf(s, c))}</div><p class="pl-small">Thanks for playing Pirate Life!</p></div>`);
}

// ───── watching (knocked out, or between games) ─────
/** The picture must fit under the header on any screen (phones held sideways too), so its bottom,
 *  where the captions are, is never cut off. */
function fitWatch() {
  const box = $("#watch-box");
  const room = innerHeight - $("#watch-h").offsetHeight - 40;
  const w = Math.max(200, Math.min(box.parentElement!.clientWidth - 20, room * 1.6));
  box.style.width = `${Math.floor(w)}px`;
}
addEventListener("resize", () => document.body.dataset.screen === "watch" && fitWatch());
let watchView: ShowView | null = null;
let lastConfetti = "";
function watch(s: PubState, head: string) {
  watchView ??= new ShowView($("#watch-box"), { me });
  watchView.render(s);
  if ($("#watch-h").dataset.html !== head) {
    $("#watch-h").dataset.html = head;
    $("#watch-h").innerHTML = head;
  }
  show("watch");
  fitWatch();
  const key = `${s.showId}:${s.result?.stage}`;
  if (s.phase === "over" && !s.players[me]?.out && lastConfetti !== key) {
    lastConfetti = key;
    pirateConfetti();
  }
}

// ───── Warm-up: the guest question ─────
let warmRight = "";
function warmup(s: PubState) {
  show("warmup");
  const w = s.warm!;
  $("#warm-q").textContent = w.question;
  const got = w.correct.includes(me);
  const key = `${s.showId}:${w.question}`;
  if (got && warmRight !== key) {
    warmRight = key;
    warmSay(true, "✅ You got it!");
  }
  ($("#warm-answer") as HTMLInputElement).disabled = got;
  ($("#warm-form button") as HTMLButtonElement).disabled = got;
}
function warmSay(ok: boolean, text: string) {
  const el = $("#warm-say");
  el.className = `warm-say ${ok ? "good" : "bad"}`;
  el.textContent = text;
  el.animate([{ transform: "scale(1.3)" }, { transform: "scale(1)" }], { duration: 250 });
}
$("#warm-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("#warm-answer") as HTMLInputElement;
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  const r = await conn.act(KIND.answer, { text });
  const right = r.message.startsWith("right");
  warmSay(right, right ? "✅ You got it!" : `❌ ${plain(r.message)}`);
  if (!right) input.focus();
});
function warmOverText(s: PubState) {
  const w = s.warm!;
  const got = w.correct.includes(me);
  return `<div class="card warm-over"><p class="pl-next">Warm-up</p><p class="warm-q-small">${esc(w.question)}</p><p class="warm-answer">${esc(w.answer ?? "")}</p><p class="warm-you ${got ? "good" : "bad"}">${got ? "✅ You got it!" : "❌ Not this time"}</p><p class="pl-small">${w.correct.length} pirate${w.correct.length === 1 ? "" : "s"} got it right. Next up: <b>Pirate's Toes</b>!</p></div>`;
}

// ───── Game 1: words ─────
let toeScene: ToeScene | null = null;
function toenail(s: PubState) {
  show("toenail");
  toeScene ??= new ToeScene($("#toe-box"), { words: false });
  toeScene.update(s);
  const ti = teamOf(s, me);
  const t = s.toe!.teams[ti];
  if (!t) return;
  // both teams' scores, yours marked
  const html = s.toe!.teams.map((tm, i) => `<div class="ts${i === ti ? " mine" : ""}" style="--tc:${tm.color}"><span>${esc(tm.name)}${i === ti ? " (you)" : ""}</span><b>${fmt(tm.score)}</b></div>`).join("");
  if ($("#toe-scores").dataset.html !== html) {
    $("#toe-scores").dataset.html = html;
    $("#toe-scores").innerHTML = html;
  }
}
const wordInput = $("#word") as HTMLInputElement;
$("#word-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = wordInput.value.trim();
  wordInput.value = "";
  wordInput.focus();
  if (!text) return;
  const r = await conn.act(KIND.word, { text });
  const say = $("#word-say");
  const m = /^scored: (\S+) \+(\d+)/.exec(r.message);
  say.className = `word-say ${r.ok ? "good" : "bad"}`;
  say.innerHTML = m ? `+${m[2]} <b>${esc(m[1])}</b>!` : esc(plain(r.message));
  say.animate([{ transform: "scale(1.25)" }, { transform: "scale(1)" }], { duration: 250 });
});

// ───── Game 2: steering ─────
let lane: ReturnType<typeof autoCanvas> | null = null;
const steer = $("#steer") as HTMLInputElement;
let steerSent = 0;
let steerTimer: number | null = null;
function sendSteer() {
  steerTimer = null;
  steerSent = Date.now();
  void conn.act(KIND.steer, { v: Number(steer.value) / 100 });
}
function steerMoved() {
  ($("#helm") as HTMLImageElement).style.transform = `rotate(${Number(steer.value) * 1.2}deg)`;
  if (steerTimer !== null) return;
  steerTimer = window.setTimeout(sendSteer, Math.max(0, 100 - (Date.now() - steerSent)));
}
steer.addEventListener("input", steerMoved);
steer.addEventListener("change", steerMoved);
function canoe(s: PubState) {
  show("canoe");
  const c = s.canoe!;
  const ti = teamOf(s, me);
  const t = c.teams[ti];
  if (!t) return;
  $("#canoe-team").textContent = t.name;
  $("#canoe-team").style.setProperty("--tc", t.color);
  const o = c.teams[1 - ti];
  $("#canoe-score").innerHTML = `<b>${t.score}</b> vs ${o.score}`;
  if (!lane) {
    lane = autoCanvas($("#canoe-box"));
    const loop = (time: number) => {
      const st = conn.state;
      if (st?.stage === "canoe" && st.canoe && document.body.dataset.screen === "canoe") {
        const river = riverFor(st);
        const tt = st.canoe.teams[teamOf(st, me)];
        if (river && tt && lane!.size.w) {
          const running = st.phase === "play" && serverNow() >= st.goAt;
          drawRiver(lane!.ctx, lane!.size.w, lane!.size.h, river, boatNow(river, tt.boat, st.canoe.simAt, running), new Set(tt.got), { color: tt.color, faces: tt.members.map((pk) => crewHead(pk)), t: time });
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  // where each teammate's slider is (so you can see who's pulling which way)
  $("#steer-mates").innerHTML = t.members
    .filter((pk) => pk !== me && c.sliders[pk] !== undefined)
    .map((pk) => `<img class="mate" style="left:${((c.sliders[pk] + 1) / 2) * 100}%" src="${esc(pic(s, pk))}" title="${esc(nameOf(s, pk))}" alt="">`)
    .join("") + `<i class="team-pull" style="left:${((t.boat.steer + 1) / 2) * 100}%"></i>`;
}

// ───── Game 3: the drinks wheel ─────
$("#me-wheel").innerHTML = wheelSvg();
const disc = $("#me-wheel .wheel-disc") as unknown as SVGGElement;
let localStop: { spin: number; angle: number } | null = null;
let meBuilt = "";
function drunk(s: PubState) {
  show("drunk");
  const d = s.drunk!.drinkers[me];
  if (!d) return;
  const key = s.showId;
  if (meBuilt !== key) {
    meBuilt = key;
    $("#me-pirate").innerHTML = drinkerSvg(me);
  }
  const lvl = drunkLevel(d.total, s.settings.drunkLimit);
  $("#me-pirate").style.setProperty("--lvl", lvl.toFixed(3));
  // the drink he's drinking right now, at his mouth
  if (d.last) {
    const sl = SLICES[d.last.slice];
    const drink = $("#me-pirate .drinker-drink");
    if (drink) drink.textContent = d.last.doubled ? sl.emoji + sl.emoji : sl.emoji;
  }
  $("#me-meter").style.width = `${lvl * 100}%`;
  $("#me-total").textContent = `${d.total} / ${s.settings.drunkLimit} drinks`;
  if (localStop && localStop.spin !== d.spin.id - 1 && localStop.spin !== d.spin.id) localStop = null;
  const all = Object.entries(s.drunk!.drinkers).sort((a, b) => b[1].total - a[1].total);
  // everyone's drinks, so you can see how close the others are to throwing up
  $("#drunk-lb").innerHTML = all
    .map(([pk, k], i) => `<div class="lb-chip${pk === me ? " me" : ""}"><span class="lb-rank">${i + 1}</span><span class="lb-name">${pk === me ? "YOU" : esc(nameOf(s, pk))}</span><b>${k.total}</b><div class="meter sm"><i style="width:${drunkLevel(k.total, s.settings.drunkLimit) * 100}%"></i></div></div>`)
    .join("");
}
function drunkFrame() {
  const s = conn.state;
  if (s?.stage === "drunk" && s.phase === "play" && document.body.dataset.screen === "drunk") {
    const d = s.drunk!.drinkers[me];
    if (d) {
      const now = serverNow();
      const stoppedHere = localStop && localStop.spin === d.spin.id;
      const angle = stoppedHere ? localStop!.angle : wheelNow(d);
      disc.style.transform = `rotate(${angle}deg)`;
      const live = !stoppedHere && now >= Math.max(s.goAt, d.spin.startAt) + STOP_AFTER_MS;
      ($("#stop") as HTMLButtonElement).disabled = !live;
      const canDouble = !!d.last && !d.doubleUsed && now < d.last.at + DRINK_MS && !d.last.doubled;
      $("#dbl").hidden = !canDouble;
      $("#me-pirate").classList.toggle("drinking", now < d.spin.startAt);
    }
  }
  requestAnimationFrame(drunkFrame);
}
requestAnimationFrame(drunkFrame);
$("#stop").addEventListener("pointerdown", (e) => {
  e.preventDefault();
  const s = conn.state;
  const d = s?.drunk?.drinkers[me];
  if (!s || !d || ($("#stop") as HTMLButtonElement).disabled) return;
  const t = serverNow();
  const angle = wheelNow(d);
  localStop = { spin: d.spin.id, angle };
  ($("#stop") as HTMLButtonElement).disabled = true;
  const sl = SLICES[sliceAt(angle)];
  drinkSay(`${sl.emoji} ${sl.label}! +${sl.drinks}`, sl.drinks >= 5);
  void conn.act(KIND.stop, { spin: d.spin.id, t }).then((r) => {
    if (!r.ok) toast(plain(r.message), "error");
    const m = /^drink: (\d+) (\d+)/.exec(r.message);
    if (m && Number(m[1]) !== sliceAt(angle)) {
      const real = SLICES[Number(m[1])];
      drinkSay(`${real.emoji} ${real.label}! +${real.drinks}`, real.drinks >= 5);
    }
  });
});
$("#dbl").addEventListener("click", async () => {
  $("#dbl").hidden = true;
  const r = await conn.act(KIND.double, {});
  if (r.ok) drinkSay(`DOUBLED! +${plain(r.message)}`, true);
  else toast(plain(r.message), "error");
});
function drinkSay(text: string, big: boolean) {
  const el = $("#drink-say");
  el.textContent = text;
  el.className = `drink-say on${big ? " big" : ""}`;
  el.animate([{ transform: "scale(1.4)" }, { transform: "scale(1)" }], { duration: 300 });
}

// ───── clocks and the 3-2-1 ─────
setInterval(() => {
  const s = conn.state;
  if (!s) return;
  const sec = clockText(secondsLeft(s));
  for (const id of ["#warm-clock", "#toe-clock", "#canoe-clock", "#drunk-clock"]) $(id).textContent = s.phase === "play" ? `⏱ ${sec}` : "";
  const cd = countdownLeft(s);
  const el = $("#countdown");
  const inGame = ["warmup", "toenail", "canoe", "drunk"].includes(document.body.dataset.screen ?? "");
  el.hidden = !(cd > 0 && inGame);
  if (cd > 0) el.textContent = String(cd);
}, 150);

// ───── the prize ─────
const claimMsg = (t: string) => ($("#claim-msg").textContent = t);
setInterval(() => {
  const s = conn.state;
  if (!s || s.champion !== me) return;
  $("#claim-what").innerHTML = `Your prize: <b>${fmt(s.settings.prizeSats)} sats</b>${s.paid ? " · ✅ paid!" : s.claimed ? " · on its way" : ""}`;
  $("#claim-ways").hidden = !!s.paid;
  $("#claim-auto").hidden = !s.autoPay;
}, 500);
$("#claim-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const r = await conn.act(KIND.prize, { address: ($("#claim-address") as HTMLInputElement).value });
  claimMsg(r.ok ? "Sent! Your sats are on the way." : plain(r.message));
});
$("#claim-qr").addEventListener("click", async () => {
  const r = await conn.act(KIND.prize, { qr: true });
  if (!r.ok) return claimMsg(plain(r.message));
  const lnurl = r.message.replace(/^prizeqr:\s*/, "");
  ($("#claim-qr-img") as HTMLImageElement).src = `/api/qr.svg?text=${encodeURIComponent(lnurl)}`;
  ($("#claim-qr-open") as HTMLAnchorElement).href = `lightning:${lnurl}`;
  $("#claim-qr-box").hidden = false;
});
