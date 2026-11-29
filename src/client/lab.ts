// Test lab: the board, the host console and four phones (each its own player) on one screen.
const n = Number(new URLSearchParams(location.search).get("phones")) || 4;
document.getElementById("phones")!.innerHTML = Array.from({ length: n }, (_, i) => `<iframe src="/play?seat=${i + 1}" title="Phone ${i + 1}"></iframe>`).join("");
