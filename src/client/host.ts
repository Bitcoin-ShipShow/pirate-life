// The host console: one big button walks the show along; the rest is for fixing things.

import { STAGE_TITLE, type PubState } from "../shared/types.ts";
import { totalOf } from "../shared/scoring.ts";
import { Conn, loadConfig } from "./net.ts";
import { $, clockText, esc, fmt, secondsLeft, toast } from "./ui.ts";

const cfg = await loadConfig();
let token = (() => {
  try {
    return localStorage.getItem("pirate-life.host") ?? "";
  } catch {
    return "";
  }
})();

async function api(path: string, body: unknown = {}) {
  const r = await fetch(`/api/host/${path}`, { method: "POST", headers: { "Content-Type": "application/json", "x-host-token": token }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    toast(j.error ?? `Error ${r.status}`, "error");
    const box = $("#host-err");
    box.textContent = `⚠ ${j.error ?? `Error ${r.status}`}`;
    box.hidden = false;
    clearTimeout(errTimer);
    errTimer = setTimeout(() => (box.hidden = true), 8000);
    if (r.status === 401) locked();
    throw new Error(j.error);
  }
  return j;
}
function locked() {
  $("#login").hidden = false;
  $("#panel").hidden = true;
}
async function unlock() {
  try {
    await api("check");
    try {
      localStorage.setItem("pirate-life.host", token);
    } catch {
      /* fine */
    }
    $("#login").hidden = true;
    $("#panel").hidden = false;
    void refreshSecrets();
  } catch {
    locked();
  }
}
$("#login").addEventListener("submit", (e) => {
  e.preventDefault();
  token = ($("#token") as HTMLInputElement).value.trim();
  void unlock();
});
token ? void unlock() : locked();

const conn = new Conn(cfg, (s) => render(s));

function nextLabel(s: PubState) {
  if (s.stage === "lobby") return quizSet ? "▶ Start the show: Warm-up question" : "▶ Start the show: Grow Ho Ho teams";
  if (s.stage === "warmup" && s.phase === "over") return "▶ Next: Grow Ho Ho teams";
  if (s.stage === "done") return "Show over";
  if (s.phase === "hold") return `▶ Start the ${STAGE_TITLE[s.stage]} PRACTICE`;
  if (s.phase === "practice") return "■ End the practice";
  if (s.phase === "intro") return `▶ GO! Start ${s.stage === "drunk" ? "the FINAL round" : STAGE_TITLE[s.stage]}`;
  if (s.phase === "play") return "■ End this game now";
  if (s.stage === "drunk") return "▶ Crown the champion";
  return s.stage === "toenail" ? "▶ Next: Toe Boats crews" : "▶ Next: Drunk as Nails (the final 5)";
}

let settingsFilled = false;
let errTimer: ReturnType<typeof setTimeout> | undefined;
let quizSet = false;
let quizFilled = false;
function render(s: PubState) {
  const alive = Object.values(s.players).filter((p) => !p.out).length;
  // in the lobby: say how many have joined, and that the teams need two
  ($("#next") as HTMLButtonElement).textContent = s.stage === "lobby" && alive < (quizSet ? 1 : 2) ? `Waiting for pirates to join (${alive} so far, need ${quizSet ? 1 : 2})` : nextLabel(s);
  ($("#next") as HTMLButtonElement).disabled = s.stage === "done";
  $("#end").hidden = s.phase !== "play" && s.phase !== "practice";
  $("#plus").hidden = s.phase !== "play" && s.phase !== "practice";
  $("#where").innerHTML = `${s.settings.knockouts === false ? `<span class="warn">PRACTICE MODE (nobody is knocked out)</span><br>` : ""}<b>${esc(STAGE_TITLE[s.stage])}</b> · ${s.stage === "lobby" ? "lobby" : s.phase}${s.phase === "play" || s.phase === "practice" ? ` · ⏱ ${clockText(secondsLeft(s))}` : ""} · ${alive} still in`;
  const pks = Object.keys(s.players);
  $("#count").textContent = `(${pks.length})`;
  $("#players").innerHTML = pks
    .map((pk) => {
      const p = s.players[pk];
      return `<div class="hp${p.out ? " out" : ""}"><img class="face" src="${esc(p.picture ?? "")}" alt=""><span>${esc(p.name)}${p.bot ? " 🤖" : ""}${p.npub ? " 🟣" : ""}</span><small>${p.out ? `out (${esc(p.out)})` : "in"}${s.scores[pk] ? ` · ${totalOf(s.scores[pk])} pts` : ""}</small><button class="link" data-rm="${pk}">remove</button></div>`;
    })
    .join("");
  if (!settingsFilled) {
    settingsFilled = true;
    const f = $("#settings") as HTMLFormElement;
    for (const [k, v] of Object.entries(s.settings)) {
      const el = f.elements.namedItem(k) as HTMLInputElement | null;
      if (el?.type === "checkbox") el.checked = v !== false;
      else if (el) el.value = String(v);
    }
  }
}

$("#next").addEventListener("click", () => void api("next"));
$("#end").addEventListener("click", () => void api("end"));
$("#plus").addEventListener("click", () => void api("add-time", { seconds: 10 }));
document.querySelectorAll<HTMLElement>(".jump").forEach((b) => b.addEventListener("click", () => void api("open", { stage: b.dataset.stage })));
$("#reset").addEventListener("click", () => confirm("Reset the show? Everyone goes back to the lobby, all back in.") && void api("reset"));
$("#bots").addEventListener("click", () => void api("bots/add", { count: 6 }));
$("#nobots").addEventListener("click", () => void api("bots/clear"));
$("#clear").addEventListener("click", () => confirm("Remove every player?") && void api("players/clear"));
$("#players").addEventListener("click", (e) => {
  const pk = (e.target as HTMLElement).dataset.rm;
  if (pk && confirm("Remove this player?")) void api("remove", { pk });
});
$("#settings").addEventListener("submit", async (e) => {
  e.preventDefault();
  const body: Record<string, number | boolean> = {};
  for (const [k, v] of new FormData(e.target as HTMLFormElement)) if (k !== "knockouts") body[k] = Number(v);
  body.knockouts = ($("#settings [name=knockouts]") as HTMLInputElement).checked;
  await api("settings", body);
  toast("Saved", "ok");
});
$("#quiz").addEventListener("submit", async (e) => {
  e.preventDefault();
  await api("quiz", { question: ($("#quiz-q") as HTMLInputElement).value, answer: ($("#quiz-a") as HTMLInputElement).value });
  toast("Warm-up question saved", "ok");
  void refreshSecrets();
});
$("#wallet-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  await api("wallet", { url: ($("#nwc") as HTMLInputElement).value });
  ($("#nwc") as HTMLInputElement).value = "";
  void refreshSecrets();
});

async function refreshSecrets() {
  if ($("#panel").hidden) return;
  try {
    const r = await fetch("/api/host/state", { headers: { "x-host-token": token } });
    if (!r.ok) return;
    const j = await r.json();
    const w = j.wallet;
    $("#wallet").innerHTML = w.connected ? `✅ Connected${w.alias ? ` (${esc(w.alias)})` : ""}${w.balance != null ? ` · balance ${fmt(w.balance)} sats` : ""}. The champion is paid automatically.` : `<span class="warn">No game wallet.</span> The champion's Lightning address will show here and you pay by hand.`;
    quizSet = !!j.quiz?.question;
    $("#quiz-now").textContent = j.quiz ? `Saved: “${j.quiz.question}” → ${j.quiz.answer}` : "No warm-up question: the show starts with Grow Ho Ho.";
    if (!quizFilled && j.quiz) {
      quizFilled = true;
      ($("#quiz-q") as HTMLInputElement).value = j.quiz.question;
      ($("#quiz-a") as HTMLInputElement).value = j.quiz.answer;
    }
    if (conn.state) render(conn.state);
    const pays = Object.entries(j.payouts as Record<string, { address: string; sats: number; status: string; error?: string }>);
    $("#payouts").innerHTML = pays.map(([pk, p]) => `<p>🏆 ${esc(conn.state?.players[pk]?.name ?? pk.slice(0, 8))}: <code>${esc(p.address)}</code> · ${fmt(p.sats)} sats · <b>${esc(p.status)}</b>${p.error ? ` <span class="bad">${esc(p.error)}</span>` : ""} ${p.status !== "paid" ? `<button class="btn small" data-pay="${pk}">Pay now</button>` : ""}</p>`).join("");
  } catch {
    /* next time */
  }
}
setInterval(() => void refreshSecrets(), 3000);
$("#payouts").addEventListener("click", (e) => {
  const pk = (e.target as HTMLElement).dataset.pay;
  if (pk) void api("pay", { pk });
});
