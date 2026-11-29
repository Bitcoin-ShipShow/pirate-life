// Builds public/art/pirate-0..4.webp: the body and feet always from face 0, only the head from
// each face version (blended at the chest), so the toes never move between faces.
import sharp from "sharp";
const SRC = "art-src", OUT = "public/art", SCALE = 0.6, BLEND_TOP = 470, BLEND_BOT = 560;
const load = async (f) => {
  const { data, info } = await sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
};
const base = await load(`${SRC}/nobg0.png`);
const faces = [base, ...(await Promise.all([1, 2, 3, 4].map((i) => load(`${SRC}/nobg${i}.png`))))];
const outs = faces.map((v) => {
  const o = Buffer.from(base.data);
  for (let y = 0; y < BLEND_BOT; y++) {
    const m = y < BLEND_TOP ? 1 : 1 - (y - BLEND_TOP) / (BLEND_BOT - BLEND_TOP);
    for (let x = 0; x < base.w; x++) {
      const i = (y * base.w + x) * 4;
      for (let c = 0; c < 4; c++) o[i + c] = Math.round(v.data[i + c] * m + base.data[i + c] * (1 - m));
    }
  }
  return o;
});
// one crop for all five (union of what's not transparent), so they line up exactly
let x0 = base.w, y0 = base.h, x1 = 0, y1 = 0;
for (const o of outs) for (let y = 0; y < base.h; y++) for (let x = 0; x < base.w; x++) if (o[(y * base.w + x) * 4 + 3] > 12) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
x0 = Math.max(0, x0 - 8); y0 = Math.max(0, y0 - 8); x1 = Math.min(base.w - 1, x1 + 8); y1 = Math.min(base.h - 1, y1 + 8);
const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
for (const [i, o] of outs.entries())
  await sharp(o, { raw: { width: base.w, height: base.h, channels: 4 } }).extract({ left: x0, top: y0, width: cw, height: ch }).resize(Math.round(cw * SCALE)).webp({ quality: 86, alphaQuality: 90 }).toFile(`${OUT}/pirate-${i}.webp`);
console.log(JSON.stringify({ crop: { x0, y0, cw, ch }, scale: SCALE, out: { w: Math.round(cw * SCALE), h: Math.round(ch * SCALE) } }));
