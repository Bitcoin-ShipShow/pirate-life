// Blends just the repainted toes (no toenails: we see the soles) into the original pirate picture,
// with soft edges, so nothing else in the picture moves.
import sharp from "sharp";
const W = 2048, H = 1536, FEATHER = 28;
const RECTS = [[300, 840, 650, 1235], [1400, 840, 1765, 1235]];
const load = async (f) => (await sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true })).data;
const base = await load("art-src/pirate-a.png"), fix = await load(process.argv[2] ?? "art-src/nonail-a.png");
const out = Buffer.from(base);
for (const [x0, y0, x1, y1] of RECTS)
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const m = Math.min(1, (x - x0) / FEATHER, (x1 - 1 - x) / FEATHER, (y - y0) / FEATHER, (y1 - 1 - y) / FEATHER);
      const i = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) out[i + c] = Math.round(fix[i + c] * m + base[i + c] * (1 - m));
    }
await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toFile("art-src/pirate-a-fixed.png");
