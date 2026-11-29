// Trims the 8 painted crew pirates (art-src/crewN-nobg.png) and saves public/art/crew-1..8.webp,
// 400 px tall, feet at the bottom edge.
import sharp from "sharp";
for (let i = 1; i <= 8; i++) {
  const img = sharp(`art-src/crew${i}-nobg.png`).trim({ threshold: 10 });
  const out = await img.resize({ height: 400 }).webp({ quality: 85, alphaQuality: 90 }).toFile(`public/art/crew-${i}.webp`);
  console.log(i, out.width, out.height);
}
