// The players' page. Join with a name (or Nostr), then play whichever game is on:
// type whitepaper words, steer your boat, bat drinks to your pirate. Knocked out? Watch the rest.

import { alive, FINALISTS, KIND, plankCount, teamOf, TOE_BONUS, type PubState } from "../shared/types.ts";
import { raceOrder, standings, totalOf } from "../shared/scoring.ts";
import { nailX } from "../shared/arena.ts";
import { Conn, loadConfig, plain, SEAT, serverNow } from "./net.ts";
import { extensionSigner, hasExtension, pendingConnect, restoreSigner, startNostrConnect, withTimeout, type Signer } from "./signer.ts";
import { $, autoCanvas, boatNow, clockText, countdownLeft, drawArena, drawBoat, drawCourse, esc, fmt, nameOf, pic, pirateConfetti, raceTime, riverFor, secondsLeft, toast, ToeScene, crewHead, championScene } from "./ui.ts";
import { COLORS, ShowView } from "./views.ts";
import { STATS_MS, toeFilmTimes } from "./scenes.ts";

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
  const waiting = s.phase === "hold" || s.phase === "intro" || (s.stage === "warmup" && s.phase === "over");
  backdrop(p && (!p.out || s.stage === "warmup") && waiting && s.stage !== "lobby" ? s : null);
  document.body.dataset.stage = s.stage; // (the lobby gets the harbour painting behind it)
  document.body.dataset.phase = s.phase;
  if (!p) return s.stage === "lobby" ? show("join") : msg(`<div class="card center"><h1 class="pl-logo">Shiver Me Toenails</h1><p class="pl-howto">The show has already started, so no new pirates can join.</p><p class="pl-small">Watch along on the stream!</p></div>`);
  if (s.stage === "lobby") return msg(lobbyText(s));
  if (s.stage === "done") return msg(doneText(s));
  if (p.out && s.stage !== "warmup") return audience();
  if (s.stage === "warmup") return s.phase === "intro" ? msg(introText(s)) : s.phase === "over" ? msg(warmOverText(s)) : warmup(s);
  if (s.phase === "hold" && s.stage === "canoe" && boatsBoardTime(s)) {
    // desktop, before the Toe Boats practice: once the rankings have shown, the same screen as the audience
    const t = s.canoe!.teams[teamOf(s, me)];
    const st = standings(s, alive(s)).find((x) => x.pk === me);
    backdrop(null);
    return audience(`${t ? `You're on <b style="color:${t.color}">${esc(t.name)}</b>` : ""}${st ? ` · You're <b>#${st.rank}</b> of ${alive(s).length} · Total <b>${st.total}</b>` : ""}`);
  }
  if (s.phase === "hold") return msg(holdText(s));
  if (s.phase === "intro") return msg(introText(s));
  if (s.phase === "over") return watch(s, resultText(s));
  if (s.stage === "toenail") return toenail(s);
  if (s.stage === "canoe") return canoe(s);
  if (s.stage === "drunk") return drunk(s);
}

// behind the waiting screens: the pirate / the boats / the start line / the beach, full screen
let bgView: ShowView | null = null;
function backdrop(s: PubState | null) {
  $("#msg-bg").hidden = !s;
  document.body.classList.toggle("has-bg", !!s);
  if (!s) return;
  bgView ??= new ShowView($("#msg-bg"), { me, backdrop: true });
  bgView.render(s);
}

function msg(html: string) {
  if ($("#msg").dataset.html !== html) {
    $("#msg").dataset.html = html;
    $("#msg").innerHTML = html;
  }
  show("msg");
}

function face(s: PubState, pk: string) {
  return `<img class="face" src="${esc(pic(s, pk))}" alt="" referrerpolicy="no-referrer">`;
}
const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
/** The big "wait for the host" sign. */
const waitSign = (text: string) => `<div class="wait-sign">${text}</div>`;

/** How many walk the plank after round 1 (shown before it, big). */
function plankWarning(s: PubState, n: number) {
  const k = plankCount(n, s.settings.knockouts);
  if (!k) return "";
  return `<div class="plank-warn"><b>⚠ ${k} PIRATE${k === 1 ? "" : "S"} WILL WALK THE PLANK</b><span>after round 1: the ${k === 1 ? "lowest score" : "two lowest scores"}</span></div>`;
}

function lobbyText(s: PubState) {
  const n = Object.keys(s.players).length;
  return `<div class="card"><h1 class="pl-logo">Shiver Me Toenails</h1><div class="me-line">${face(s, me)} <b>${esc(nameOf(s, me))}</b>, you're aboard!</div>
    <p class="si-prize">🏆 The champion wins <b>${fmt(s.settings.prizeSats)} sats</b> and the <b>Bitcoin Ship Show Hardcore Championship Belt</b>!</p>
    ${waitSign("WAIT FOR THE HOST TO START THE FIRST ROUND")}
    <p class="pl-hint">💡 Hint: you're going to be <b>typing</b> in round 1.</p>
    <p class="pl-aboard-h">${n} pirate${n === 1 ? "" : "s"} aboard</p>
    <div class="pl-aboard">${Object.keys(s.players).map((pk) => `<span${pk === me ? ' class="me"' : ""}>${face(s, pk)}${esc(nameOf(s, pk))}</span>`).join("")}</div></div>`;
}

function introText(s: PubState) {
  if (s.stage === "warmup") {
    return `<div class="card"><p class="pl-next">Warm-up</p><h1>Get ready!</h1><p class="pl-howto">You're going to get a question. <b>Type the answer in the text box that appears.</b></p><p class="pl-small">No points, just for fun.</p></div>`;
  }
  if (s.stage === "toenail") {
    const ti = teamOf(s, me);
    const t = s.toe!.teams[ti];
    const n = s.toe!.teams.reduce((a, x) => a + x.members.length, 0);
    return `<div class="card"><p class="pl-next">Round 1</p><h1>Grow Ho Ho</h1>${t ? `<div class="team-big" style="--tc:${t.color}">You're on <b>${esc(t.name)}</b></div>` : ""}
      <p class="pl-howto">Make the pirate's toenails grow by typing words that appear in the <b>Bitcoin whitepaper</b>.</p>
      <p class="pl-points">You get points for correct answers, and for being on the winning team. <b>Try to be #1!</b></p>
      ${plankWarning(s, n)}<p class="pl-wait">⏳ Get ready…</p></div>`;
  }
  if (s.stage === "canoe") {
    const t = s.canoe!.teams[teamOf(s, me)];
    return `<div class="card"><p class="pl-next">Practice over</p><h1>The real race!</h1>${t ? crewBox(s, t) : ""}
      <div class="plank-warn"><b>ONLY THE TOP ${FINALISTS} GET THROUGH</b><span>…by total points. Everyone else goes in the alligator pit.</span></div>
      ${waitSign("WAIT FOR THE HOST TO START THE RACE")}</div>`;
  }
  return `<div class="card center"><p class="pl-next">The final round</p><h1>Drunk as Nails</h1>
    <div class="every">EVERY PIRATE FOR THEMSELVES</div>
    <p class="pl-howto">Scores are back to zero. <b>First pirate to puke is the Grand Shipshow Champion!</b></p>
    ${waitSign("WAIT FOR THE HOST TO START THE FINAL ROUND")}</div>`;
}

function crewBox(s: PubState, t: { name: string; color: string; members: string[] }) {
  const mates = t.members.filter((pk) => pk !== me).map((pk) => `${face(s, pk)} ${esc(nameOf(s, pk))}`).join(" &nbsp;");
  return `<div class="team-big" style="--tc:${t.color}">You're on <b>${esc(t.name)}</b>${mates ? `<small>with ${mates}</small>` : ""}</div>`;
}

/** "You're #3 of 12 · Total 87" */
function rankLine(s: PubState) {
  const st = standings(s, alive(s));
  const mine = st.find((x) => x.pk === me);
  return mine ? `<div class="rank-line">You're <b>#${mine.rank}</b> of ${st.length} · Total <b>${mine.total}</b></div>` : "";
}

/** The top 10, top 5 marked (as on the audience screen), with me highlighted. */
function standingsList(s: PubState) {
  const all = standings(s, alive(s));
  const st = all.slice(0, 10);
  // outside the top 10? your own row goes at the bottom
  const mine = all.find((x) => x.pk === me);
  if (mine && mine.rank > 10) st.push(mine);
  return `<div class="pl-lb"><b class="pl-lb-h">STANDINGS</b>${st.map((x) => `<div class="pl-lb-row${x.rank <= FINALISTS ? " in" : ""}${x.pk === me ? " me" : ""}"><span>${x.rank}</span>${face(s, x.pk)}<span class="n">${esc(x.pk === me ? "YOU" : nameOf(s, x.pk))}</span><b>${x.total}</b></div>`).join("")}</div>`;
}

/** Desktop, Toe Boats holding screen: the rankings show first, then (after this long) the audience's screen. */
const RANKS_FIRST_MS = 8000;
const holdSeen = new Map<string, number>();
function boatsBoardTime(s: PubState) {
  if (!matchMedia("(min-width: 900px)").matches) return false;
  const key = `${s.showId}:${s.canoe?.teams.map((t) => t.members.join()).join("|")}`;
  if (!holdSeen.has(key)) {
    holdSeen.set(key, Date.now());
    setTimeout(() => conn.state && render(conn.state), RANKS_FIRST_MS + 50);
  }
  return Date.now() - holdSeen.get(key)! >= RANKS_FIRST_MS;
}

function holdText(s: PubState) {
  if (s.stage === "canoe") {
    const t = s.canoe!.teams[teamOf(s, me)];
    return `<div class="card"><p class="pl-next">Round 2</p><h1>Toe Boats</h1>${rankLine(s)}${t ? crewBox(s, t) : ""}
      <div class="boat-how"><b>HOW TO PLAY</b><span>🏁 Win the race.</span><span>🎚️ You and your crew steer together with the slider.</span><span>₿ Hit bitcoin to speed up.</span><span>🚢 Steer around the central bank barges.</span></div>
      ${standingsList(s)}
      ${waitSign("WAIT FOR THE HOST TO START THE PRACTICE ROUND FOR THE NEXT GAME")}</div>`;
  }
  return `<div class="card"><p class="pl-next">You made the final ${FINALISTS}!</p><h1>Drunk as Nails</h1>
    <div class="final5"><b>FINAL ${FINALISTS}</b><span>SCORES RESET</span><span class="every">EVERY PIRATE FOR THEMSELVES</span></div>
    <div class="boat-how"><b>HOW TO PLAY</b><span>🍺 Bump drinks to your pirate with your toenail.</span><span>🎚️ Move the toenail with the slider.</span><span>🤮 First pirate to puke is the Grand Shipshow Champion!</span></div>
    <p class="pl-howto">First, a practice round with just your own pirate.</p>
    ${waitSign("WAIT FOR THE HOST TO START THE PRACTICE ROUND")}</div>`;
}

/** "+79 for ranking 4th of 12" etc: how this player did in the round just over. */
function resultText(s: PubState) {
  const r = s.result;
  if (!r) return "";
  const sc = s.scores[me] ?? {};
  const total = totalOf(sc);
  if (r.stage === "toenail") {
    const won = s.toe!.teams[r.winner!]?.members.includes(me);
    const rank = standings(s, alive(s)).find((x) => x.pk === me)?.rank;
    // big for the first few seconds, then it shrinks to one line (see toeStats below)
    const words = s.toe!.scored[me]?.length ?? 0;
    return `<div class="res toe-res"><div class="res-big"><b class="res-head">${won ? "🎉 YOUR TEAM WON!" : "😬 Your team lost"}</b>
      <span>You got <b>${words}</b> word${words === 1 ? "" : "s"} right for <b>${sc.toe ?? 0}</b> points${won ? `,<br>plus <b>${TOE_BONUS}</b> for your team winning.` : "."}</span>
      <span class="res-total">Total: <b>${total}</b>${rank ? `<br>You're <b>#${rank}</b> of ${alive(s).length}` : ""}</span></div>
      <div class="res-small">Total <b>${total}</b>${rank ? ` · You're <b>#${rank}</b> of ${alive(s).length}` : ""}${standingsList(s)}</div></div>`;
  }
  if (r.stage === "canoe") {
    const rank = standings(s, alive(s)).find((x) => x.pk === me)?.rank;
    return `<div class="res"><b>🏁 Your boat finished ${ord(sc.boatPlace ?? 0)} of ${sc.boatOf ?? 0}</b>
      <span>Boat points <b>+${sc.boat ?? 0}</b></span>
      <span class="res-total">Total: <b>${total}</b>${rank ? ` · ${ord(rank)}` : ""}</span>
      <span class="res-through">✅ THROUGH TO THE FINAL!</span></div>`;
  }
  if (r.stage === "drunk") return r.champion === me ? `🤮 <b>You puked first: YOU'RE THE CHAMPION!</b>` : `🤮 <b>${esc(nameOf(s, r.champion!))}</b> puked first and is the champion!`;
  return "";
}

function outText(s: PubState, why: string) {
  if (why === "late") return s.settings.knockouts === false ? "Practice mode: you'll be in the next game." : "You joined after the show started, so you're watching.";
  if (why === "plank") return `<div class="elim"><b>YOU WALKED THE PLANK</b><span>Lowest score after round 1, sorry! You're in the audience now.</span></div>`;
  if (why === "pit") {
    const sc = s.scores[me];
    return `<div class="elim"><b>INTO THE ALLIGATOR PIT!</b><span>Your total: ${totalOf(sc)}. Only the top ${FINALISTS} go to the final. You're in the audience now.</span></div>`;
  }
  if (why === "drunk") return `<div class="elim"><b>GOOD DRINKING, PIRATE!</b><span>You didn't puke first. You're in the audience now.</span></div>`;
  return `<div class="elim"><b>YOU'RE ELIMINATED</b><span>…but you're in the audience now. Enjoy the show!</span></div>`;
}

function doneText(s: PubState) {
  const c = s.champion;
  if (!c) return `<div class="card"><h1>Shiver Me Toenails</h1><p>The show is over. Thanks for playing!</p></div>`;
  return championScene(c, `<div class="card center"><img class="rs-belt" src="/badges/belt.png" alt=""><h1>${c === me ? "YOU ARE THE CHAMPION!" : "Our champion"}</h1><div class="champ-name">${esc(nameOf(s, c))}</div><p class="pl-small">Thanks for playing Shiver Me Toenails!</p></div>`);
}

// ───── knocked out: exactly what the audience sees (the board), with one line above it ─────
function audience(line = "You were eliminated. You're in the audience now.") {
  if ($("#aud-line").dataset.html !== line) {
    $("#aud-line").dataset.html = line;
    $("#aud-line").innerHTML = line;
  }
  const box = $("#aud-box");
  if (!box.querySelector("iframe")) box.innerHTML = `<iframe src="/board" title="The show"></iframe>`;
  show("audience");
}

// ───── watching (between games) ─────
/** The picture must fit under the header on any screen (phones held sideways too), so its bottom,
 *  where the captions are, is never cut off. */
function fitWatch() {
  const box = $("#watch-box");
  const wide = matchMedia("(min-width: 900px)").matches && !!$("#watch-h .pl-lb");
  document.body.classList.toggle("watch-wide", wide);
  const room = innerHeight - (wide ? 0 : $("#watch-h").offsetHeight) - 60 - brandH() - ($("#watch-wait").offsetHeight + 8);
  // (on phones the picture always takes the full width: the page may scroll a little)
  const full = box.parentElement!.clientWidth - (wide ? $("#watch-h").offsetWidth + 50 : 20);
  const desktop = matchMedia("(min-width: 900px)").matches;
  // desktop: the picture fills exactly the height that's left under what's above it (no scrolling)
  const left = innerHeight - box.getBoundingClientRect().top - ($("#watch-wait").offsetHeight ? $("#watch-wait").offsetHeight + 10 : 0) - 14;
  const w = Math.max(200, desktop ? Math.min(full, (wide ? room : left) * 1.6) : full);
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
  // (no confetti after Pirate's Toes: it would cover the stats box)
  if (s.phase === "over" && s.stage !== "toenail" && !s.players[me]?.out && lastConfetti !== key) {
    lastConfetti = key;
    pirateConfetti();
  }
}
const brandH = () => $("#brand").offsetHeight || 0;

// After Pirate's Toes: the stats fill the screen for a few seconds, then shrink to one line; the
// "wait for the next round" notice comes up with the film's second caption.
setInterval(() => {
  const s = conn.state;
  const on = !!s && s.stage === "toenail" && s.phase === "over" && document.body.dataset.screen === "watch";
  const e = on ? serverNow() - s!.deadline : 0;
  const big = on && e < STATS_MS;
  if (document.body.classList.contains("toe-stats-big") !== big) {
    document.body.classList.toggle("toe-stats-big", big);
  }
  const wait = on && e >= STATS_MS + toeFilmTimes(s!.result?.plank?.length ?? 0, alive(s!).length).second;
  // (it keeps its space while hidden, so nothing on screen jumps when it appears)
  $("#watch-wait").classList.toggle("off", !wait);
  $("#watch-wait").style.display = on ? "" : "none";
}, 200);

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
  const who = w.correct.length ? `<b>✅ Got it right:</b> ${w.correct.map((pk) => `<span${pk === me ? ' class="me"' : ""}>${face(s, pk)}${esc(pk === me ? "You" : nameOf(s, pk))}</span>`).join("")}` : "";
  if ($("#warm-who").dataset.html !== who) {
    $("#warm-who").dataset.html = who;
    $("#warm-who").innerHTML = who;
  }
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
  return `<div class="card warm-over"><p class="pl-next">Warm-up</p><p class="warm-q-small">${esc(w.question)}</p><p class="warm-answer">${esc(w.answer ?? "")}</p><p class="warm-you ${got ? "good" : "bad"}">${got ? "✅ You got it!" : "❌ Not this time"}</p><p class="pl-small">${w.correct.length} pirate${w.correct.length === 1 ? "" : "s"} got it right. Next up: <b>Grow Ho Ho</b>!</p></div>`;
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
  const html = s.toe!.teams.map((tm, i) => `<div class="ts${i === ti ? " mine" : ""}" style="--tc:${tm.color}"><span>${esc(tm.name)}${i === ti ? " (you)" : ""}</span><b>${fmt(tm.score)}</b></div>`).join("");
  if ($("#toe-scores").dataset.html !== html) {
    $("#toe-scores").dataset.html = html;
    $("#toe-scores").innerHTML = html;
  }
  $("#toe-mine").innerHTML = `Your whitepaper points: <b>${fmt(s.toe!.pts[me] ?? 0)}</b>`;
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

// ───── the slider (steers your boat in Toe Boats, moves your toenail in the Drunk as Nails) ─────
function slider(input: HTMLInputElement, onMove?: () => void) {
  let sent = 0;
  let timer: number | null = null;
  const send = () => {
    timer = null;
    sent = Date.now();
    void conn.act(KIND.steer, { v: Number(input.value) / 100 });
  };
  const moved = () => {
    onMove?.();
    if (timer !== null) return;
    timer = window.setTimeout(send, Math.max(0, 100 - (Date.now() - sent)));
  };
  input.addEventListener("input", moved);
  input.addEventListener("change", moved);
}

// ───── Game 2: the boat race ─────
let lane: ReturnType<typeof autoCanvas> | null = null;
const steer = $("#steer") as HTMLInputElement;
slider(steer, () => (($("#helm") as HTMLImageElement).style.transform = `rotate(${Number(steer.value) * 1.2}deg)`));
let steerShow = "";
function canoe(s: PubState) {
  show("canoe");
  const c = s.canoe!;
  const ti = teamOf(s, me);
  const t = c.teams[ti];
  if (!t) return;
  // a fresh run (practice, then the race): the slider starts in the middle
  const runKey = `${c.seed}`;
  if (steerShow !== runKey) {
    steerShow = runKey;
    steer.value = "0";
    ($("#helm") as HTMLImageElement).style.transform = "";
  }
  $("#canoe-team").textContent = t.name;
  $("#canoe-team").style.setProperty("--tc", t.color);
  $("#canoe-howto").hidden = true; // (the instructions come before the practice, on the waiting screen)
  document.body.classList.toggle("practice", c.practice);
  if (!lane) {
    lane = autoCanvas($("#canoe-box"));
    const loop = (time: number) => {
      const st = conn.state;
      if (st?.stage === "canoe" && st.canoe && document.body.dataset.screen === "canoe" && lane!.size.w) drawMyRace(st, time);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  // where each crewmate's slider is (so you can see who's pulling which way)
  $("#steer-mates").innerHTML = t.members
    .filter((pk) => pk !== me && c.sliders[pk] !== undefined)
    .map((pk) => `<img class="mate" style="left:${((c.sliders[pk] + 1) / 2) * 100}%" src="${esc(pic(s, pk))}" title="${esc(nameOf(s, pk))}" alt="">`)
    .join("") + `<i class="team-pull" style="left:${((t.boat.steer + 1) / 2) * 100}%"></i>`;
}

/** My boat on the river, a strip showing how close every boat is to the finish, and my rank. */
function drawMyRace(s: PubState, time: number) {
  const c = s.canoe!;
  const river = riverFor(s);
  const ti = teamOf(s, me);
  const tm = c.teams[ti];
  if (!river || !tm) return;
  const { ctx, size } = lane!;
  const { w, h } = size;
  const running = (s.phase === "play" || s.phase === "practice") && serverNow() >= s.goAt;
  const rt = running ? raceTime(s) : 0;
  const b = boatNow(river, tm.boat, c.simAt, running, s.goAt);
  const scale = w / 48;
  const cam = { d: b.d, x: river.center(b.d + 12) * 0.6 + b.x * 0.4, y: h * 0.7, scale };
  drawCourse(ctx, w, h, river, cam, { t: time, raceT: rt, got: new Set(tm.got) });
  drawBoat(ctx, w / 2 + (b.x - cam.x) * scale, cam.y, b, scale, { color: tm.color, faces: tm.members.map((pk) => crewHead(pk)), raceT: rt, me: true });
  // the progress strip down the right-hand side: start at the bottom, finish at the top
  const x = w - 26, y0 = h - 30, y1 = 34;
  ctx.fillStyle = "rgba(6,23,38,.7)";
  ctx.fillRect(x - 12, y1 - 22, 24, y0 - y1 + 40);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y0);
  ctx.lineTo(x, y1);
  ctx.stroke();
  ctx.font = "16px serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText("🏁", x, y1 - 2);
  const order = c.teams.map((_, i) => i).sort((p, q) => (p === ti ? 1 : 0) - (q === ti ? 1 : 0));
  for (const i of order) {
    const bb = i === ti ? b : c.teams[i].boat;
    const y = y0 - (y0 - y1) * Math.min(1, bb.d / c.len);
    ctx.beginPath();
    ctx.arc(x, y, i === ti ? 9 : 6, 0, Math.PI * 2);
    ctx.fillStyle = c.teams[i].color;
    ctx.fill();
    ctx.lineWidth = i === ti ? 3 : 1.5;
    ctx.strokeStyle = i === ti ? "#ffd23f" : "#000";
    ctx.stroke();
  }
  // my rank: overall in the real race (top 5 get through); boat place in practice
  const chip = $("#canoe-rank");
  let html: string, good: boolean;
  if (c.practice) {
    const place = raceOrder(c.teams).indexOf(ti) + 1;
    html = `PRACTICE · boat <b>${ord(place)}</b> of ${c.teams.length}`;
    good = place === 1;
  } else {
    const st = standings(s, alive(s));
    const mine = st.find((x) => x.pk === me);
    const rank = mine?.rank ?? 0;
    good = rank > 0 && rank <= FINALISTS;
    html = `You're <b>${ord(rank)}</b> of ${st.length} · ${good ? "THROUGH ✅" : "OUT ❌"}<small>Only the top ${FINALISTS} get through. Everyone else is eliminated.</small>`;
  }
  if (chip.dataset.html !== html) {
    chip.dataset.html = html;
    chip.innerHTML = html;
  }
  chip.classList.toggle("good", good);
  chip.classList.toggle("bad", !good && !c.practice);
}

// ───── Game 3: the Drunk as Nails ─────
let arenaCan: ReturnType<typeof autoCanvas> | null = null;
const nailIn = $("#nail") as HTMLInputElement;
slider(nailIn);
let nailRun = "";
function drunk(s: PubState) {
  show("drunk");
  const d = s.drunk!;
  const run = `${s.showId}:${d.practice}`;
  if (nailRun !== run) {
    nailRun = run;
    nailIn.value = "0";
  }
  document.body.classList.toggle("practice", d.practice);
  $("#drunk-howto").hidden = true; // (the instructions come before the practice, on the waiting screen)
  $("#drunk-chip").textContent = d.practice ? "PRACTICE · just your pirate" : "EVERY PIRATE FOR THEMSELVES";
  if (!arenaCan) {
    arenaCan = autoCanvas($("#arena-box"));
    const loop = () => {
      const st = conn.state;
      const dd = st?.drunk;
      if (st && dd && document.body.dataset.screen === "drunk" && arenaCan!.size.w) {
        const mine = dd.drinkers[me];
        const a = mine ? dd.arenas[mine.arena] : undefined;
        if (a) drawArena(arenaCan!.ctx, arenaCan!.size.w, arenaCan!.size.h, { arena: a, drinkers: dd.drinkers, simAt: dd.simAt, limit: st.settings.drunkLimit, practice: dd.practice, sick: dd.sick, me, goAt: dd.practice ? undefined : st.goAt, myNail: nailX(Number(nailIn.value) / 100), names: (pk) => nameOf(st, pk), colors: COLORS });
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

// ───── clocks and the 3-2-1 ─────
setInterval(() => {
  const s = conn.state;
  if (!s) return;
  const sec = clockText(secondsLeft(s));
  const on = s.phase === "play" || s.phase === "practice";
  for (const id of ["#warm-clock", "#toe-clock", "#canoe-clock", "#drunk-clock"]) $(id).textContent = on ? `⏱ ${sec}` : "";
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
