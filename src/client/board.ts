// The broadcast screen (OBS browser source, 1920×1080): the live game, the holding screens before
// each game, the result after it, live standings, and the champion at the end.

import { alive, FINALISTS, plankCount, STAGE_TITLE, TOE_BONUS, type PubState } from "../shared/types.ts";
import { standings } from "../shared/scoring.ts";
import { serverNow } from "./net.ts";
import { Conn, loadConfig } from "./net.ts";
import { $, championScene, clockText, countdownLeft, esc, fmt, nameOf, pic, pirateConfetti, secondsLeft } from "./ui.ts";
import { BEACH_AFTER, ShowView } from "./views.ts";
import { STATS_MS, toeFilmTimes } from "./scenes.ts";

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
const who = (s: PubState, pks: string[]) => `<div class="crew">${pks.map((pk) => `<span>${face(s, pk)}${esc(nameOf(s, pk))}</span>`).join("")}</div>`;
const waitSign = (t: string) => `<div class="wait-sign big">${t}</div>`;
let confettiFor = "";

function set(id: string, html: string | null) {
  const el = $(id);
  el.hidden = html === null;
  if (html !== null && el.dataset.html !== html) {
    el.dataset.html = html;
    el.innerHTML = html;
  }
}
const panel = (h: string | null) => set("#bd-panel", h);
const banner = (h: string | null) => set("#bd-banner", h);
const howto = (h: string | null) => set("#bd-howto", h);

function plankWarning(s: PubState, n: number) {
  const k = plankCount(n, s.settings.knockouts);
  return k ? `<div class="plank-warn big"><b>⚠ ${k} PIRATE${k === 1 ? "" : "S"} WILL WALK THE PLANK AFTER ROUND 1</b><span>the ${k === 1 ? "lowest scorer" : `${k} lowest scorers`} · ${n} pirates aboard, and the boats hold 3 each</span></div>` : "";
}

/** The top 10 by total points (live during the race); the top 5 get through. */
function leaderboard(s: PubState, title: string, cut = true) {
  // (after the race, everyone who raced, including those now in the pit)
  const pks = s.stage === "canoe" && s.phase === "over" ? (s.canoe?.teams.flatMap((t) => t.members).filter((pk) => s.players[pk]) ?? []) : alive(s);
  const st = standings(s, pks).slice(0, 10);
  const rows = st.map((x) => `<div class="lb${x.rank <= FINALISTS ? " in" : ""}"><span class="lb-r">${x.rank}</span>${face(s, x.pk)}<span class="lb-n">${esc(nameOf(s, x.pk))}</span><b>${fmt(x.total)}</b></div>${cut && x.rank === FINALISTS && st.length > FINALISTS ? `<div class="lb-cut">▲ TOP ${FINALISTS} GET THROUGH ▲</div>` : ""}`).join("");
  return `<h3>${title}</h3>${rows}`;
}

function render(s: PubState) {
  view.render(s);
  document.body.dataset.stage = s.stage;
  document.body.dataset.phase = s.phase;
  $("#bd-title").textContent = s.stage === "lobby" || s.stage === "done" ? "" : `${STAGE_TITLE[s.stage]}${s.phase === "practice" ? " · PRACTICE" : ""}`;
  $("#bd-join").classList.toggle("big", s.stage === "lobby");
  set("#bd-lb", null);
  set("#bd-stats", null);
  set("#bd-wait", null);
  howto(null);
  if (s.stage === "lobby") {
    const pks = Object.keys(s.players);
    panel(`<h1 class="pl-logo huge">Shiver Me Toenails</h1><p class="bd-sub">Three games. One champion. ${fmt(s.settings.prizeSats)} sats and the Championship Belt.</p>
      ${waitSign("WAIT FOR THE HOST TO START THE FIRST ROUND")}
      ${plankWarning(s, pks.length)}
      <div class="crew">${pks.map((pk) => `<span>${face(s, pk)}${esc(nameOf(s, pk))}</span>`).join("")}</div><p class="bd-sub small">${pks.length} pirate${pks.length === 1 ? "" : "s"} aboard</p>`);
    return banner(null);
  }
  if (s.stage === "done") {
    const c = s.champion;
    if (c && confettiFor !== `${s.showId}:done`) {
      confettiFor = `${s.showId}:done`;
      pirateConfetti(70);
    }
    panel(c ? championScene(c, `<img class="rs-belt big" src="/badges/belt.png" alt=""><h1 class="huge">CHAMPION</h1><div class="champ-name">${esc(nameOf(s, c))}</div><p class="bd-sub">wins ${fmt(s.settings.prizeSats)} sats and the Bitcoin Ship Show Hardcore Championship Belt</p>`) : `<h1 class="huge">Shiver Me Toenails</h1><p class="bd-sub">Thanks for playing!</p>`);
    return banner(null);
  }
  // before each game the scene shows through behind the boxes
  $("#bd-panel").classList.toggle("see", s.phase === "intro" || s.phase === "hold");
  if (s.stage === "warmup") return warmBoard(s);
  if (s.phase === "hold" || s.phase === "intro") {
    banner(null);
    return panel(waiting(s));
  }
  panel(null);
  // after Pirate's Toes: a big stats box first, then it shrinks to the banner and a small standings list
  const toeOver = s.stage === "toenail" && s.phase === "over" && s.result?.stage === "toenail";
  const since = toeOver ? serverNow() - s.deadline : 0;
  const statsBig = toeOver && since < STATS_MS;
  $("#bd-lb").classList.toggle("mini", toeOver);
  if (toeOver && !statsBig) set("#bd-lb", leaderboard(s, "STANDINGS", false));
  set("#bd-wait", toeOver && since >= STATS_MS + toeFilmTimes(s.result?.plank?.length ?? 0, alive(s).length).second ? "WAIT FOR THE NEXT ROUND" : null);
  if (s.stage === "canoe") {
    if (s.phase === "practice") howto(`<b>PRACTICE</b><span>🏁 Win the race</span><span>🎚️ Crews steer together with the slider</span><span>₿ Hit bitcoin to speed up</span><span>🚢 Steer around central bank barges</span>`);
    else if (s.phase === "play" || (s.phase === "over" && serverNow() < s.deadline + BEACH_AFTER)) set("#bd-lb", leaderboard(s, s.phase === "over" ? "FINAL STANDINGS" : "LIVE STANDINGS"));
  }
  if (s.stage === "drunk") {
    if (s.phase === "practice") howto(`<b>PRACTICE</b><span>🍺 Bump drinks to your pirate with the toenail</span><span>🎚️ Move the toenail with the slider</span><span>🤮 First to puke is the Grand Shipshow Champion!</span>`);
    else {
      const d = s.drunk!;
      const rows = Object.entries(d.drinkers).sort((a, b) => b[1].total - a[1].total).map(([pk, k], i) => `<div class="lb in"><span class="lb-r">${i + 1}</span>${face(s, pk)}<span class="lb-n">${esc(nameOf(s, pk))}</span><b>${k.total}</b></div>`).join("");
      set("#bd-lb", `<h3>DRINKS · ${s.settings.drunkLimit} TO PUKE</h3>${rows}`);
    }
  }
  if (s.phase === "over" && s.result) {
    const r = s.result;
    if (r.stage === "drunk") {
      banner(`🤮 <b>${esc(nameOf(s, r.champion!))}</b> puked first! <span>GRAND SHIPSHOW CHAMPION!</span>`);
      if (confettiFor !== `${s.showId}:drunk`) {
        confettiFor = `${s.showId}:drunk`;
        setTimeout(() => pirateConfetti(60), 1200);
      }
    } else if (r.stage === "toenail") {
      const w = s.toe!.teams[r.winner!];
      const plank = r.plank?.length ? ` · Walking the plank: ${r.plank.map((pk) => esc(nameOf(s, pk))).join(" and ")}` : "";
      if (statsBig) {
        banner(null);
        set("#bd-stats", `<h1><b style="color:${w.color}">${esc(w.name)}</b> wins!</h1><p class="bd-stats-sub">+${TOE_BONUS} points for everyone on ${esc(w.name)}</p>${leaderboard(s, "STANDINGS", false)}`);
      } else {
        set("#bd-stats", null);
        banner(`<b style="color:${w.color}">${esc(w.name)}</b> grew the longest toenail! <small>+${TOE_BONUS} for each of them${plank}</small>`);
        $("#bd-banner").classList.add("compact");
      }
    } else if (r.stage === "canoe") {
      const w = s.canoe!.teams[r.order![0]];
      banner(serverNow() < s.deadline + BEACH_AFTER ? `🏁 <b style="color:${w.color}">${esc(w.name)}</b> wins the race! <small>${r.pit?.length ? `${r.pit.length} pirate${r.pit.length === 1 ? "" : "s"} into the alligator pit` : "Everyone's through!"}</small>` : null);
    }
  } else banner(null);
  if (!(s.phase === "over" && s.result?.stage === "toenail")) $("#bd-banner").classList.remove("compact");
}

/** The holding screens and the "get ready" screens, over the scene. */
function waiting(s: PubState) {
  if (s.stage === "toenail") {
    const teams = s.toe!.teams;
    const n = teams.reduce((a, t) => a + t.members.length, 0);
    return `<p class="pl-next">Round 1</p><h1 class="huge">Grow Ho Ho</h1>
      <p class="bd-sub">Make the pirate's toenails grow by typing words that appear in the <b>Bitcoin whitepaper</b>.</p>
      ${plankWarning(s, n)}
      <div class="rosters">${teams.map((t) => `<div class="roster" style="--tc:${t.color}"><h2>${esc(t.name)}</h2>${t.members.map((pk) => `<span>${face(s, pk)}${esc(nameOf(s, pk))}</span>`).join("")}</div>`).join("")}</div>`;
  }
  if (s.stage === "canoe") {
    if (s.phase === "hold") {
      const crews = s.canoe!.teams.map((t) => `<div class="boat-card" style="--tc:${t.color}"><b>${esc(t.name)}</b>${t.members.map((pk) => `<span>${face(s, pk)}${esc(nameOf(s, pk))}</span>`).join("")}</div>`).join("");
      return `<p class="pl-next">Round 2</p><h1 class="huge">Toe Boats</h1><div class="boat-cards">${crews}</div>${waitSign("WAIT FOR THE HOST TO START THE PRACTICE ROUND FOR THE NEXT GAME")}`;
    }
    return `<p class="pl-next">Practice over</p><h1 class="huge">The real race!</h1>
      <div class="plank-warn big"><b>ONLY THE TOP ${FINALISTS} GET THROUGH</b><span>by total points · everyone else goes in the alligator pit</span></div>
      ${waitSign("WAIT FOR THE HOST TO START THE RACE")}`;
  }
  if (s.phase === "hold") return `<p class="pl-next">The final ${FINALISTS}</p><h1 class="huge">Drunk as Nails</h1>${who(s, Object.keys(s.drunk!.drinkers))}${waitSign("WAIT FOR THE HOST TO START THE PRACTICE ROUND")}`;
  return `<p class="pl-next">The final round</p><h1 class="huge">Drunk as Nails</h1><div class="every big">EVERY PIRATE FOR THEMSELVES</div>
    <p class="bd-sub">Scores reset. <b>First pirate to puke is the Grand Shipshow Champion!</b></p>${waitSign("WAIT FOR THE HOST TO START THE FINAL ROUND")}`;
}

/** The warm-up on the broadcast screen: the question big, who got it, then the answer. */
function warmBoard(s: PubState) {
  $("#bd-panel").classList.add("see");
  const w = s.warm!;
  banner(null);
  if (s.phase === "intro") return panel(`<p class="pl-next">Warm-up</p><h1 class="huge">Get ready!</h1><p class="bd-sub">You're going to get a question. Type the answer in the text box that appears on your device.<br><small>No points, just for fun.</small></p>`);
  const n = w.correct.length;
  panel(`<p class="pl-next">Warm-up</p><div class="warm-board-q">${esc(w.question)}</div>
    ${s.phase === "over" ? `<div class="warm-board-a">${esc(w.answer ?? "")}</div>` : ""}
    <div class="warm-board-count">✅ ${n} pirate${n === 1 ? "" : "s"} got it${s.phase === "play" ? "" : "!"}</div>
    ${n ? who(s, w.correct) : ""}`);
}

setInterval(() => {
  const s = conn.state;
  if (!s) return;
  const on = s.phase === "play" || s.phase === "practice";
  $("#bd-clock").textContent = on ? clockText(secondsLeft(s)) : "";
  $("#bd-clock").classList.toggle("hurry", on && secondsLeft(s) <= 10 && s.stage !== "drunk");
  const cd = countdownLeft(s);
  $("#bd-count").hidden = cd <= 0;
  if (cd > 0) $("#bd-count").textContent = String(cd);
  // the race result gives way to the beach film
  if ((s.stage === "canoe" || s.stage === "toenail") && s.phase === "over") render(s);
}, 150);
