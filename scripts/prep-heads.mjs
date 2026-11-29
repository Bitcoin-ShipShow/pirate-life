// Round head crops of the 8 crew (public/art/head-1..8.webp) for the tiny pirates in the top-down canoes.
import sharp from "sharp";
const SPOT = JSON.parse(process.argv[2] ?? "{}"); // per pirate: [cx, cy, size] as shares of width/height
for (let i = 1; i <= 8; i++) {
  const meta = await sharp(`public/art/crew-${i}.webp`).metadata();
  const [cx, cy, sz] = SPOT[i] ?? [0.58, 0.12, 0.2];
  const s = Math.round(meta.height * sz);
  const left = Math.max(0, Math.round(meta.width * cx - s / 2)), top = Math.max(0, Math.round(meta.height * cy - s / 2));
  const circle = Buffer.from(`<svg width="${s}" height="${s}"><circle cx="${s / 2}" cy="${s / 2}" r="${s / 2}" fill="#fff"/></svg>`);
  await sharp(`public/art/crew-${i}.webp`).extract({ left, top, width: Math.min(s, meta.width - left), height: s }).resize(s, s).composite([{ input: circle, blend: "dest-in" }]).resize(96, 96).webp({ quality: 85 }).toFile(`public/art/head-${i}.webp`);
}
