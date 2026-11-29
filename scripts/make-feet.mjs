// public/art/pirate-feet.webp: just the pirate's feet (the rest transparent), drawn on top of the
// growing nails so the nails come out from BEHIND the toes (we see the soles; nails are on the far side).
import sharp from "sharp";
const src = "public/art/pirate-0.webp";
const { width: W, height: H } = await sharp(src).metadata();
const rects = [[0, 470, 172, H], [655, 470, W, H]];
const mask = Buffer.from(`<svg width="${W}" height="${H}">${rects.map(([x0, y0, x1, y1]) => `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="#fff"/>`).join("")}</svg>`);
await sharp(src).composite([{ input: mask, blend: "dest-in" }]).webp({ quality: 88, alphaQuality: 95 }).toFile("public/art/pirate-feet.webp");
console.log(W, H);
