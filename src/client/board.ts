// The broadcast screen (OBS browser source, 1920×1080): the live game, the teams before each
// game, the result after it, and the champion at the end.

import { STAGE_TITLE, type PubState } from "../shared/types.ts";
import { Conn, loadConfig } from "./net.ts";
import { $, championScene, clockText, countdownLeft, esc, fmt, nameOf, pic, pirateConfetti, secondsLeft } from "./ui.ts";
import { ShowView } from "./views.ts";

const cfg = await loadConfig();
const view = new ShowView($("#view"));
let queued = false;
const conn = new Conn(cfg, () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    if (conn.state) render(conn.state);
  });
});
const joinUrl = `${cfg.publicUrl}/play`;
($("#qr") as HTMLImageElement).src = `/api/qr.svg?text=${encodeURIComponent(joinUrl)}`;
$("#join-url").textContent = joinUrl.replace(/^https?:\/\//, "");
if (new URLSearchParams(location.search).has("transparent")) document.documentElement.classList.add("transparent");

// keep the 1920×1080 stage fitted to the window
const fit = () => {
  const k = Math.min(innerWidth / 1920, innerHeight / 1080);
  $("#stage").style.transform = `scale(${k})`;
};
addEventListener("resize", fit);
fit();

const face = (s: PubState, pk: string) => `<img class="face" src="${esc(pic(s, pk))}" alt="" referrerpolicy="no-referrer">`;
const HOW: Record<string, string> = {
  toenail: "Make the pirate's toenails grow by typing words that appear in the <b>Bitcoin whitepaper</b>.",
  canoe: "Steer your boat with your team to pick up prizes on the river!",
  drunk: "Stop the wheel to drink. First pirate to throw up is the champion!",
};
let confettiFor = "";

function panel(html: string | null) {
  const el = $("#bd-panel");
  el.hidden = html === null;
  if (html !== null && el.dataset.html !== html) {
    el.dataset.html = html;
    el.innerHTML = html;
  }
}
function banner(html: string | null) {
  const el = $("#bd-banner");
  el.hidden = html === null;
  if (html !== null && el.dataset.html !== html) {
    el.dataset.html = html;
    el.innerHTML = html;
  }
}

function render(s: PubState) {
  view.render(s);
  document.body.dataset.stage = s.stage;
  document.body.dataset.phase = s.phase;
  $("#bd-title").textContent = s.stage === "lobby" || s.stage === "done" ? "" : STAGE_TITLE[s.stage];
  $("#bd-join").classList.toggle("big", s.stage === "lobby");
  if (s.stage === "lobby") {
    const pks = Object.keys(s.players);
    panel(`<h1 class="pl-logo huge">Pirate Life</h1><p class="bd-sub">Three games. One champion. ${fmt(s.settings.prizeSats)} sats and the Championship Belt.</p>
      <ol class="pl-games big"><li><b>Pirate's Toes</b></li><li><b>Toe Boats</b></li><li><b>Grog Hut</b></li></ol>
      <div class="crew">${pks.map((pk) => `<span>${face(s, pk)}${esc(nameOf(s, pk))}</span>`).join("")}</div><p class="bd-sub">${pks.length} pirate${pks.length === 1 ? "" : "s"} aboard</p>`);
    return banner(null);
  }
  if (s.stage === "done") {
    const c = s.champion;
    if (c && confettiFor !== `${s.showId}:done`) {
      confettiFor = `${s.showId}:done`;
      pirateConfetti(70);
    }
    panel(c ? championScene(c, `<img class="rs-belt big" src="/badges/belt.png" alt=""><h1 class="huge">CHAMPION</h1><div class="champ-name">${esc(nameOf(s, c))}</div><p class="bd-sub">wins ${fmt(s.settings.prizeSats)} sats and the Bitcoin Ship Show Hardcore Championship Belt</p>`) : `<h1 class="huge">Pirate Life</h1><p class="bd-sub">Thanks for playing!</p>`);
    return banner(null);
  }
  // before games 2 and 3 the boats / the beach show through behind the boxes
  $("#bd-panel").classList.toggle("see", s.phase === "intro" && (s.stage === "toenail" || s.stage === "canoe" || s.stage === "drunk"));
  if (s.stage === "warmup") return warmBoard(s);
  if (s.phase === "intro") {
    const teams = s.stage === "toenail" ? s.toe?.teams : s.stage === "canoe" ? s.canoe?.teams : null;
    const rosters = teams
      ? `<div class="rosters">${teams.map((t) => `<div class="roster" style="--tc:${t.color}"><h2>${esc(t.name)}</h2>${t.members.map((pk) => `<span>${face(s, pk)}${esc(nameOf(s, pk))}</span>`).join("")}</div>`).join("")}</div>`
      : `<div class="crew">${Object.keys(s.drunk?.drinkers ?? {}).map((pk) => `<span>${face(s, pk)}${esc(nameOf(s, pk))}</span>`).join("")}</div>`;
    panel(`<p class="pl-next">Next game</p><h1 class="huge">${esc(STAGE_TITLE[s.stage])}</h1><p class="bd-sub">${HOW[s.stage]}</p>${rosters}`);
    return banner(null);
  }
  panel(null);
  if (s.phase === "over" && s.result) {
    const r = s.result;
    if (r.stage === "drunk") {
      banner(`🤮 <b>${esc(nameOf(s, r.champion!))}</b> threw up first! <span>CHAMPION!</span>`);
      if (confettiFor !== `${s.showId}:drunk`) {
        confettiFor = `${s.showId}:drunk`;
        setTimeout(() => pirateConfetti(60), 1200);
      }
    } else {
      const teams = r.stage === "toenail" ? s.toe!.teams : s.canoe!.teams;
      const w = teams[r.winner!], l = teams[1 - r.winner!];
      const verb = r.stage === "toenail" ? "grew the longest toenail" : "made it ashore";
      banner(`<b style="color:${w.color}">${esc(w.name)}</b> ${verb}! <small>${fmt(r.scores![r.winner!])} to ${fmt(r.scores![1 - r.winner!])} · ${esc(l.name)} is out</small>`);
    }
  } else banner(null);
}

/** The warm-up on the broadcast screen: the question big, who got it, then the answer. */
function warmBoard(s: PubState) {
  $("#bd-panel").classList.add("see");
  const w = s.warm!;
  banner(null);
  if (s.phase === "intro") return panel(`<p class="pl-next">Warm-up · a question about our guest</p><div class="warm-board-q">${esc(w.question)}</div><p class="bd-sub">Answer on your device when the clock starts. No points, just for fun!</p>`);
  const who = w.correct.map((pk) => `<span>${face(s, pk)}${esc(nameOf(s, pk))}</span>`).join("");
  const n = w.correct.length;
  panel(`<p class="pl-next">Warm-up</p><div class="warm-board-q">${esc(w.question)}</div>
    ${s.phase === "over" ? `<div class="warm-board-a">${esc(w.answer ?? "")}</div>` : ""}
    <div class="warm-board-count">✅ ${n} pirate${n === 1 ? "" : "s"} got it${s.phase === "play" ? "" : "!"}</div>
    ${n ? `<div class="crew">${who}</div>` : ""}`);
}

setInterval(() => {
  const s = conn.state;
  if (!s) return;
  $("#bd-clock").textContent = s.phase === "play" ? clockText(secondsLeft(s)) : "";
  $("#bd-clock").classList.toggle("hurry", s.phase === "play" && secondsLeft(s) <= 10 && s.stage !== "drunk");
  const cd = countdownLeft(s);
  $("#bd-count").hidden = cd <= 0;
  if (cd > 0) $("#bd-count").textContent = String(cd);
}, 150);
