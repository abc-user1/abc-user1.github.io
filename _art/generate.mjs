// YPBB mascot and brand art generator.
// Draws every image from code (pixel grids + small procedural scenes) with pixelfx's PNG writer and pixel fonts.
//   node _art/generate.mjs            (run from the ypbb-site folder, or anywhere)
// Needs a pixelfx checkout next to this repo (../pixelfx) or PIXELFX=path/to/pixelfx.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE = resolve(HERE, "..");
const PFX = resolve(process.env.PIXELFX ?? join(SITE, "..", "pixelfx"));
const { encodePNG } = await import(pathToFileURL(join(PFX, "tools/lib/png.mjs")).href);
const { rasterText, textWidth } = await import(pathToFileURL(join(PFX, "src/core/font.js")).href);
const { rand } = await import(pathToFileURL(join(PFX, "src/core/math.js")).href);

const PREVIEW = process.argv.includes("--preview");

// ---------------------------------------------------------------- palette
const hex = (h) => {
  const s = h.replace("#", "");
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16), 255];
};
const C = {
  ink: "#1d1530", // outline, eyes
  white: "#fbf7ff",
  skin: "#f6cfac", skinS: "#dc9d82", blush: "#f2848e", mouth: "#a8505a",
  // boy
  hairB: "#4a3658", hairBH: "#7a5a86",
  hood: "#3fa79c", hoodS: "#2a6f78", hoodH: "#7fdcc3", cord: "#f1ecf7",
  pants: "#3a3f6e", pantsS: "#272a4d", shoe: "#5a4660", sole: "#efe6f2",
  // girl
  hairG: "#c4643f", hairGH: "#e99259", hairGS: "#8d3e34",
  beret: "#d9475b", beretS: "#9c2f4a", beretH: "#f27d86",
  knit: "#f3c95a", knitS: "#c98f3a", collar: "#fbf7ff",
  skirt: "#3e66b0", skirtS: "#2a4680", tights: "#3a2f5c", shoeG: "#8a2f45", soleG: "#efe6f2",
  // props
  lid: "#d4cdea", lidS: "#9a91c2", lidH: "#ffffff", deck: "#6f6796",
  heart: "#ff6b8a", heartS: "#c23e66", heartH: "#ffd0da",
  pad: "#7461d1", padS: "#4c3c9c", padH: "#a596f0", dpad: "#2a2050",
  btnA: "#ffd25a", btnB: "#ff6b8a", btnC: "#7fdcc3",
  gold: "#ffd25a", goldS: "#e0962e", goldH: "#fff3b0",
  screen: "#7fe8d4", screenS: "#3fa79c", code: "#2a6f78",
  // pet "도트"
  fur: "#f4eee6", furS: "#cdbfd3", ear: "#f2a0b0",
};
const RGB = Object.fromEntries(Object.entries(C).map(([k, v]) => [k, hex(v)]));

// ---------------------------------------------------------------- image helpers
class Img {
  constructor(w, h) {
    this.w = w; this.h = h; this.d = new Uint8ClampedArray(w * h * 4);
  }
  i(x, y) { return (y * this.w + x) * 4; }
  in(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  get(x, y) { const i = this.i(x, y); return [this.d[i], this.d[i + 1], this.d[i + 2], this.d[i + 3]]; }
  a(x, y) { return this.in(x, y) ? this.d[this.i(x, y) + 3] : 0; }
  set(x, y, c, alpha = 1) {
    x |= 0; y |= 0;
    if (!this.in(x, y) || !c) return;
    const i = this.i(x, y), a = (c[3] / 255) * alpha;
    if (a >= 1) { this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = 255; return; }
    const da = this.d[i + 3] / 255, oa = a + da * (1 - a);
    if (oa <= 0) return;
    for (let k = 0; k < 3; k++) this.d[i + k] = (c[k] * a + this.d[i + k] * da * (1 - a)) / oa;
    this.d[i + 3] = oa * 255;
  }
  rect(x, y, w, h, c, alpha = 1) { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, c, alpha); }
  blit(src, dx, dy, { flip = false, alpha = 1 } = {}) {
    for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
      const p = src.get(flip ? src.w - 1 - x : x, y);
      if (p[3]) this.set(dx + x, dy + y, p, alpha);
    }
  }
  // 1px outline round the silhouette (4-neighbour), the house style
  outline(c = RGB.ink) {
    const o = new Img(this.w, this.h);
    o.d.set(this.d);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (this.a(x, y)) continue;
      if (this.a(x - 1, y) > 127 || this.a(x + 1, y) > 127 || this.a(x, y - 1) > 127 || this.a(x, y + 1) > 127) o.set(x, y, c);
    }
    return o;
  }
  scale(k) {
    const o = new Img(this.w * k, this.h * k);
    for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) {
      const s = this.i((x / k) | 0, (y / k) | 0), t = o.i(x, y);
      o.d[t] = this.d[s]; o.d[t + 1] = this.d[s + 1]; o.d[t + 2] = this.d[s + 2]; o.d[t + 3] = this.d[s + 3];
    }
    return o;
  }
  opaque() { for (let i = 3; i < this.d.length; i += 4) this.d[i] = 255; return this; }
  save(file) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, encodePNG(this.w, this.h, this.d));
    console.log("wrote", file.replace(SITE, "."), `${this.w}x${this.h}`);
  }
}

// a grid of palette letters -> image; '.' is clear. Rows must be the same length.
function grid(rows, key, name = "grid") {
  const w = rows[0].length;
  rows.forEach((r, i) => { if (r.length !== w) throw new Error(`${name} row ${i} is ${r.length} wide, expected ${w}: "${r}"`); });
  const img = new Img(w, rows.length);
  rows.forEach((r, y) => [...r].forEach((ch, x) => {
    if (ch === ".") return;
    const c = key[ch];
    if (!c) throw new Error(`${name}: no color for '${ch}'`);
    img.set(x, y, RGB[c] ?? hex(c));
  }));
  return img;
}

// ---------------------------------------------------------------- the boy (hoodie + laptop)
const FACE = { s: "skin", S: "skinS", e: "ink", w: "white", p: "blush", m: "mouth" };
const BOY_HEAD = [
  "....hhhhhhhh....",
  "..hhhhhhhhhhhh..",
  ".hhhHHHHhhhhhhh.",
  ".hhHHhhhhhhhhhh.",
  "hhHhhhhhhhhhhhhh",
  "hhhhhhshhhhshhhh",
  "hhhhssshhhssshhh",
  "hhsssssssssssssh",
  "hssswesssswesssh",
  "hssseesssseesssh",
  ".sspsssmmsssps s.".replace(" ", "").slice(0, 16),
  ".Ssssssssssssss.",
  "..SSssssssssSS..",
  "....SSSSSSSS....",
];
const BOY_HEAD_KEY = { ...FACE, h: "hairB", H: "hairBH" };
// blink: the upper eye row (shine) closes, leaving the lower dark row as a lid line
const blink = (rows, top) => rows.map((r, i) => (i === top ? r.replace(/[we]/g, "s") : r));

const BOY_BODY = [
  "...tTTTsssTTTt....",
  "..tTTTdTTTTdTTTt..",
  ".tTTTTdTTTTdTTTTt.",
  ".tUUTTTTTTTTTTTTt.",
  "tUTtTTTTTTTTTTtTTt",
  "tTTtTTTTTTTTTTtTTt",
  "tTTtTTTTTTTTTTtTtt",
  "..tttttttttttttt..",
  "..nnnnnnnnnnnnnn..",
  "..nnnnnnNNnnnnnn..",
  "..nnnnnn..nnnnnn..",
  "...nnnnn..nnnnn...",
  "..kkkkkk..kkkkkk..",
  "..KKKKKK..KKKKKK..",
];
const BOY_BODY_KEY = { s: "skin", t: "hoodS", T: "hood", U: "hoodH", d: "cord", n: "pants", N: "pantsS", k: "shoe", K: "sole" };
const LAPTOP = [
  "LLLLLLLLLLLL",
  "LWLrrLLrrLLl",
  "LWLrHrrrrLLl",
  "LLLLrrrrLLLl",
  "LLLLLrrLLLLl",
  "llllllllllll",
  "bbbbbbbbbbbb",
];
const LAPTOP_KEY = { L: "lid", l: "lidS", W: "lidH", r: "heart", R: "heartS", H: "heartH", b: "deck" };
const TORSO_ROWS = 8; // body rows that bob with the head; the legs stay planted

function shadow(img) {
  for (let x = 15; x < 33; x++) img.set(x, 45, RGB.ink, 0.28);
  for (let x = 17; x < 31; x++) img.set(x, 46, RGB.ink, 0.18);
}
function placeBody(sil, rows, key, bx, by, down, name) {
  const body = grid(rows, key, name);
  for (let y = 0; y < body.h; y++) for (let x = 0; x < body.w; x++) {
    const p = body.get(x, y);
    if (p[3]) sil.set(bx + x, by + y + (y < TORSO_ROWS ? down : 0), p);
  }
  // on the down beat the hem overlaps the waist: fill the row it uncovers with the leg color
  if (down) for (let x = 0; x < body.w; x++) {
    const p = body.get(x, TORSO_ROWS);
    if (p[3] && !sil.a(bx + x, by + TORSO_ROWS)) sil.set(bx + x, by + TORSO_ROWS, p);
  }
}
function hands(sil, x0, x1, y) {
  for (const x of [x0, x1]) { sil.set(x, y, RGB.skin); sil.set(x, y + 1, RGB.skin); }
  sil.set(x0 + 1, y + 1, RGB.skinS); sil.set(x1 - 1, y + 1, RGB.skinS);
}

function boyFrame(f) {
  // f: 0 up, 1 down, 2 up + blink, 3 down; the ahoge lags the bob, the heart on the lid pulses on the down beats
  const down = f % 2, img = new Img(48, 48), sil = new Img(48, 48);
  const hx = 16, hy = 16 + down, bx = 15, by = 30;
  shadow(img);
  placeBody(sil, BOY_BODY, BOY_BODY_KEY, bx, by, down, "boy body");
  sil.blit(grid(f === 2 ? blink(BOY_HEAD, 8) : BOY_HEAD, BOY_HEAD_KEY, "boy head"), hx, hy);
  const ax = 25 + down;
  sil.set(ax, hy - 1, RGB.hairB); sil.set(ax + 1, hy - 2, RGB.hairB); sil.set(ax - 1, hy - 1, RGB.hairB);
  const lap = grid(LAPTOP, LAPTOP_KEY, "laptop");
  if (down) lap.set(5, 2, RGB.heartH);
  const lx = bx + 3, ly = by + 2 + down;
  sil.blit(lap, lx, ly);
  hands(sil, lx - 1, lx + lap.w, ly + 3);
  // screen light on the chin
  for (let x = hx + 5; x < hx + 11; x++) sil.set(x, hy + 13, RGB.screen, 0.35);
  img.blit(sil.outline(), 0, 0);
  return img;
}

// ---------------------------------------------------------------- the girl (beret + game pad)
const GIRL_HEAD = [
  "....hhhhhhhh....",
  "..hhhhhhhhhhhh..",
  ".hhHHHHhhhhhhhh.",
  ".hHHhhhhhhhhhhj.",
  "hHhhhhhhhhhhhhhj",
  "hhhhhhhhhssshhhj",
  "hhhssshhsssssshj",
  "hhsssssssssssshh",
  "hjsswesssswessjh",
  "hjsseesssseessjh",
  "hjspsssmmsssps jh".replace(" ", ""),
  "hjsssssssssssSjh",
  "hjjSSssssssSSjjh",
  ".hj.SSSSSSSS.jh.",
];
const GIRL_HEAD_KEY = { ...FACE, h: "hairG", H: "hairGH", j: "hairGS" };
const BERET = [
  ".........c........",
  "....BBBBBBBBBB....",
  "..BBVVBBBBBBBBBB..",
  ".bBVBBBBBBBBBBBBBb",
  "..bbbbbbbbbbbbbb..",
];
const BERET_KEY = { B: "beret", b: "beretS", V: "beretH", c: "beretS" };
const GIRL_BODY = [
  "...yYYYsssYYYy....",
  "..yYYYccccccYYYy..",
  ".yYYYYYccccYYYYYy.",
  ".yYYYYYYYYYYYYYYy.",
  "yYYyYYYYYYYYYYyYYy",
  "yYYyYYYYYYYYYYyYYy",
  "yYYyYYYYYYYYYYyYyy",
  "..yyyyyyyyyyyyyy..",
  "..qqqqqqqqqqqqqq..",
  ".qqQqqqQqqqqQqqqq.",
  ".qqqQqqqQqqqqQqqq.",
  "...nnnn....nnnn...",
  "..kkkkk....kkkkk..",
  "..KKKKK....KKKKK..",
];
const GIRL_BODY_KEY = { s: "skin", y: "knitS", Y: "knit", c: "collar", q: "skirt", Q: "skirtS", n: "tights", k: "shoeG", K: "soleG" };
const PAD = [
  "..CCCCCCCCCC..",
  ".CHdCCCCCCaCC.",
  "CCdddCCCCrCgCC",
  "CCCdCCCCCCbCCC",
  "cCCCCccccCCCCc",
  ".cccc....cccc.",
];
const PAD_KEY = { C: "pad", c: "padS", H: "padH", d: "dpad", a: "btnA", r: "btnB", g: "btnC", b: "btnA" };

function girlFrame(f) {
  const down = f % 2, img = new Img(48, 48), sil = new Img(48, 48);
  const hx = 16, hy = 16 + down, bx = 15, by = 30;
  shadow(img);
  placeBody(sil, GIRL_BODY, GIRL_BODY_KEY, bx, by, down, "girl body");
  sil.blit(grid(f === 2 ? blink(GIRL_HEAD, 8) : GIRL_HEAD, GIRL_HEAD_KEY, "girl head"), hx, hy);
  sil.blit(grid(BERET, BERET_KEY, "beret"), hx - 1, hy - 3);
  const pad = grid(PAD, PAD_KEY, "pad");
  if (f === 1) pad.set(10, 1, RGB.goldH);
  if (f === 3) pad.set(9, 2, RGB.heartH);
  const px = bx + 2, py = by + 3 + down;
  sil.blit(pad, px, py);
  hands(sil, px - 1, px + pad.w, py + 2);
  img.blit(sil.outline(), 0, 0);
  return img;
}

// ---------------------------------------------------------------- the pet "도트" (a small cat)
const CAT = [
  ".PP......PP.",
  ".PiP....PiP.",
  ".PPPPPPPPPP.",
  "PPPPPPPPPPPP",
  "PPePPPPPPePP",
  "PPPPPiiPPPPP",
  "pPPPPPPPPPPp",
  "pPPPPPPPPPPp",
  ".pppppppppp.",
];
const CAT_KEY = { P: "fur", p: "furS", i: "ear", e: "ink" };
function catFrame(f) {
  const img = new Img(16, 16), sil = new Img(16, 16);
  const down = f % 2;
  for (let x = 3; x < 13; x++) img.set(x, 14, RGB.ink, 0.25);
  const cat = grid(f === 2 ? CAT.map((r, i) => (i === 4 ? r.replace(/e/g, "p") : r)) : CAT, CAT_KEY, "cat");
  sil.blit(cat, 2, 5 + down);
  if (down) for (let x = 3; x < 13; x++) sil.set(x, 13, RGB.furS);
  // tail curls up on the right and flicks
  const tx = 13, ty = 10;
  sil.set(tx, ty + 1, RGB.furS); sil.set(tx + 1, ty, RGB.fur);
  sil.set(tx + 1, ty - 1 + (f === 1 || f === 3 ? 1 : 0), RGB.fur);
  img.blit(sil.outline(), 0, 0);
  return img;
}

// ---------------------------------------------------------------- props / icons (16x16)
const ICONS = {
  heart: [[
    "..rrr...rrr..",
    ".rHHrr.rrrrr.",
    "rHHrrrrrrrrrr",
    "rHrrrrrrrrrrR",
    "rrrrrrrrrrrRR",
    ".rrrrrrrrrRR.",
    "..rrrrrrrRR..",
    "...rrrrrRR...",
    "....rrrRR....",
    ".....rRR.....",
    "......R......",
  ], { r: "heart", R: "heartS", H: "heartH" }],
  star: [[
    "......y......",
    ".....yyy.....",
    ".....yWy.....",
    "....yyWyy....",
    "yyyyyyyyyyyyY",
    ".yyyyyyyyyyY.",
    "..yyyyyyyyY..",
    "...yyyyyyY...",
    "...yyyyyyY...",
    "..yyyY.yyyY..",
    "..yyY...yyY..",
    ".yY.......yY.",
  ], { y: "gold", Y: "goldS", W: "goldH" }],
  controller: [PAD, PAD_KEY],
  laptop: [[
    ".KKKKKKKKKKKK.",
    ".KggggggggggK.",
    ".KgcccgggrgrK.",
    ".KggccccggggK.",
    ".KgcccgggrrgK.",
    ".KggggggggggK.",
    ".KKKKKKKKKKKK.",
    "LLLLLLLLLLLLLL",
    ".llllllllllll.",
  ], { K: "deck", g: "screen", c: "code", r: "heart", L: "lid", l: "lidS" }],
};
function icon(name) {
  const [rows, key] = ICONS[name];
  const g = grid(rows, key, name), img = new Img(16, 16);
  img.blit(g, ((16 - g.w) / 2) | 0, ((16 - g.h) / 2) | 0);
  return img.outline();
}

// ---------------------------------------------------------------- logo + text
// YPBB in the 5x7 "big" font, each font pixel drawn as k x k with a lit top-left, a dark lower step and an outline
function logo(text, k = 2, { fill = RGB.gold, shade = RGB.goldS, hi = RGB.goldH } = {}) {
  const w = textWidth(text, "big") * k + 4, h = 7 * k + 5;
  const ink = new Img(w, h);
  const on = new Set();
  rasterText(text, "big", (x, y) => on.add(`${x},${y}`));
  for (const s of on) {
    const [x, y] = s.split(",").map(Number);
    for (let yy = 0; yy < k; yy++) for (let xx = 0; xx < k; xx++) {
      let c = fill;
      if (y >= 5) c = shade;
      if (k > 1 && yy === 0 && !on.has(`${x},${y - 1}`)) c = hi;
      ink.set(2 + x * k + xx, 1 + y * k + yy, c);
    }
  }
  const out = new Img(w, h);
  // drop shadow one pixel down, then the outline
  const o = ink.outline();
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w; x++) if (o.a(x, y)) out.set(x, y + 1, hex("#120c20"));
  out.blit(o, 0, 0);
  return out;
}
function text(img, str, x, y, c, font = "mini", shadow = hex("#120c20")) {
  if (shadow) rasterText(str, font, (px, py) => img.set(x + px, y + py + 1, shadow));
  rasterText(str, font, (px, py) => img.set(x + px, y + py, c));
}

// ---------------------------------------------------------------- scenery
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const SKY = ["#140f2a", "#1e1640", "#2c1f57", "#432a6c", "#653577", "#93446f", "#c85d66", "#ee8a5c"].map(hex);
const r01 = (...n) => rand(...n); // pixelfx's seeded hash, 0..1
function sky(img, { horizon = img.h, top = 0, stops = SKY, seed = 7, stars = 1 } = {}) {
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const t = Math.min(1, Math.max(0, (y - top) / (horizon - top))) * (stops.length - 1);
    const i = Math.floor(t), f = t - i, th = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
    img.set(x, y, stops[Math.min(stops.length - 1, f > th ? i + 1 : i)]);
  }
  const n = Math.round(img.w * img.h * 0.006 * stars);
  for (let s = 0; s < n; s++) {
    const x = Math.floor(r01(seed, s, 1) * img.w), y = Math.floor(r01(seed, s, 2) * horizon * 0.62);
    const b = r01(seed, s, 3);
    img.set(x, y, hex(b > 0.85 ? "#fff6d6" : b > 0.5 ? "#c9bdf0" : "#7d6bb4"));
    if (b > 0.96 && x > 1 && y > 1) { // a little cross star
      img.set(x - 1, y, hex("#9f8fd8")); img.set(x + 1, y, hex("#9f8fd8")); img.set(x, y - 1, hex("#9f8fd8")); img.set(x, y + 1, hex("#9f8fd8"));
      img.set(x, y, hex("#ffffff"));
    }
  }
}
function hills(img, base, amp, color, seed, freq = 0.035, edge = null) {
  for (let x = 0; x < img.w; x++) {
    const h = base - amp * (0.55 * Math.sin(x * freq + seed) + 0.3 * Math.sin(x * freq * 2.3 + seed * 3) + 0.15 * Math.sin(x * freq * 5.1 + seed));
    const top = Math.round(h);
    for (let y = top; y < img.h; y++) img.set(x, y, color);
    if (edge) img.set(x, top, edge);
  }
}
function moon(img, cx, cy, r) {
  for (let y = -r - 2; y <= r + 2; y++) for (let x = -r - 2; x <= r + 2; x++) {
    const d = Math.hypot(x, y);
    if (d <= r) {
      const lit = Math.hypot(x + r * 0.55, y - r * 0.15) > r * 0.92; // crescent cut
      if (lit) img.set(cx + x, cy + y, hex(x + y < -r * 0.3 ? "#fffbe6" : "#ffe9a8"));
    }
  }
}
function sparkle(img, x, y, big = false, c = hex("#fff3b0")) {
  img.set(x, y, hex("#ffffff"));
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) img.set(x + dx, y + dy, c);
  if (big) for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) img.set(x + dx, y + dy, c, 0.5);
}
function fireflies(img, n, seed, x0, y0, w, h) {
  for (let i = 0; i < n; i++) {
    const x = x0 + Math.floor(r01(seed, i, 11) * w), y = y0 + Math.floor(r01(seed, i, 12) * h);
    img.set(x, y, hex("#e8ff9a"));
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) img.set(x + dx, y + dy, hex("#d6ff5a"), 0.25);
  }
}
function grassEdge(img, y0, color, tip, seed) {
  for (let x = 0; x < img.w; x++) {
    const r = r01(seed, x, 5);
    if (r > 0.55) img.set(x, y0 - 1, color);
    if (r > 0.86) img.set(x, y0 - 2, tip);
  }
}

// a small cabin with one warm window, standing on y = base
function cabin(img, x, base) {
  const wall = hex("#4a3470"), wallS = hex("#3a2860"), roof = hex("#7a3a5e"), roofH = hex("#a04f6a"), ink = RGB.ink;
  const w = 15, h = 9, top = base - h;
  img.rect(x, top, w, h, wall);
  img.rect(x + w - 3, top, 3, h, wallS);
  for (let i = 0; i < 7; i++) { // stepped roof
    const y = top - 1 - i, l = x - 2 + i, r = x + w + 1 - i;
    for (let xx = l; xx <= r; xx++) img.set(xx, y, i === 0 ? roofH : roof);
    img.set(l - 1, y, ink); img.set(r + 1, y, ink);
  }
  img.rect(x + w - 5, top - 9, 2, 4, wallS); // chimney
  img.rect(x + 2, top + 2, 5, 4, hex("#ffd25a"));
  img.set(x + 4, top + 2, ink); img.set(x + 4, top + 3, ink); img.set(x + 4, top + 4, ink); img.set(x + 4, top + 5, ink);
  for (let xx = x + 2; xx < x + 7; xx++) img.set(xx, top + 4, ink);
  img.set(x + 3, top + 3, hex("#fff3b0"));
  img.rect(x + 9, top + 3, 3, 6, hex("#2a1b4c")); // door
  img.set(x + 11, top + 6, hex("#ffd25a"));
  for (let xx = x + 1; xx < x + 8; xx++) img.set(xx, base, hex("#ffd25a"), 0.18); // window light on the grass
  for (let i = 0; i < 3; i++) img.set(x + w - 4 - i, top - 11 - i * 2, hex("#8d7bb8"), 0.6); // a wisp of smoke
}
// grass tufts and tiny flowers on the near ground
function meadow(img, ground, seed) {
  for (let i = 0; i < img.w / 6; i++) {
    const x = Math.floor(r01(seed, i, 31) * img.w), y = ground + 3 + Math.floor(r01(seed, i, 32) * (img.h - ground - 4));
    const t = r01(seed, i, 33);
    if (t < 0.7) { img.set(x, y, hex("#3b2b66")); img.set(x - 1, y - 1, hex("#3b2b66")); img.set(x + 1, y - 1, hex("#3b2b66")); }
    else { img.set(x, y, hex("#3b2b66")); img.set(x, y - 1, hex(t < 0.85 ? "#f2848e" : "#ffd25a")); }
  }
}

// ---------------------------------------------------------------- build
const OUT = join(SITE, "assets"), PLAY = join(SITE, "play");
const boy = [0, 1, 2, 3].map(boyFrame), girl = [0, 1, 2, 3].map(girlFrame), cat = [0, 1, 2, 3].map(catFrame);

function sheet(frames, file, name, fps) {
  const fw = frames[0].w, fh = frames[0].h, s = new Img(fw * frames.length, fh);
  frames.forEach((f, i) => s.blit(f, i * fw, 0));
  s.save(file);
  const json = {
    frames: frames.map((_, i) => ({ filename: `${name} ${i}`, frame: { x: i * fw, y: 0, w: fw, h: fh }, rotated: false, trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: fw, h: fh }, sourceSize: { w: fw, h: fh }, duration: Math.round(1000 / fps) })),
    meta: { app: "ypbb _art/generate.mjs (pixelfx png + fonts)", image: file.split(/[\\/]/).pop(), format: "RGBA8888", size: { w: s.w, h: s.h }, scale: "1",
      pixelfx: { fps, loop: true, frame: [fw, fh], columns: frames.length, pivot: [fw / 2, fh - 4] } },
  };
  writeFileSync(file.replace(/\.png$/, ".json"), JSON.stringify(json, null, 1));
  return s;
}
const boySheet = sheet(boy, join(OUT, "boy_idle.png"), "boy idle", 4);
const girlSheet = sheet(girl, join(OUT, "girl_idle.png"), "girl idle", 4);
const catSheet = sheet(cat, join(OUT, "pet_dot_idle.png"), "dot idle", 4);

const icons = {};
for (const n of Object.keys(ICONS)) { icons[n] = icon(n); icons[n].save(join(OUT, "props", `${n}.png`)); }
const propSheet = new Img(16 * 4, 16);
Object.values(icons).forEach((im, i) => propSheet.blit(im, i * 16, 0));
propSheet.save(join(OUT, "props", "props.png"));

// duo: both mascots, the cat between them and a heart over its head (transparent)
function duo(frame = 0) {
  const d = new Img(96, 56);
  d.blit(boy[frame], 6, 2);
  d.blit(girl[frame], 42, 2);
  d.blit(cat[frame], 40, 34);
  const h = icons.heart;
  d.blit(h, 40, 10);
  sparkle(d, 36, 8); sparkle(d, 58, 15);
  return d;
}
const duoImg = duo(0);
duoImg.save(join(OUT, "duo.png"));
duoImg.scale(4).save(join(OUT, "duo@4x.png"));

// ---------- Play developer icon: 64x64 scene, x8 = 512
{
  const s = new Img(64, 64);
  sky(s, { horizon: 64, top: 0, stops: SKY.slice(0, 7), seed: 3, stars: 1.3 });
  // everything sits inside the central circle so a round avatar crop keeps it
  moon(s, 51, 13, 3);
  hills(s, 47, 3, hex("#2a1d48"), 1.2, 0.12);
  hills(s, 51, 1, hex("#1e1634"), 4.0, 0.2, hex("#3b2b66"));
  const L = logo("YPBB", 1);
  s.blit(L, ((64 - L.w) / 2) | 0, 5);
  s.blit(boy[0], -2, 5);
  s.blit(girl[0], 18, 5);
  sparkle(s, 11, 23); sparkle(s, 53, 29);
  s.opaque();
  s.scale(8).save(join(PLAY, "icon_512.png"));
  if (PREVIEW) s.save(join(HERE, "preview", "icon_64.png"));
}

// ---------- Play header: 256x144, x16 = 4096x2304. Center safe area holds logo and the pair.
function scene(W, H, { seed = 11, stars = 1 } = {}) {
  const s = new Img(W, H);
  const ground = Math.round(H * 0.8);
  sky(s, { horizon: ground, top: 0, seed, stars });
  return { s, ground };
}
{
  const W = 256, H = 144;
  const { s, ground } = scene(W, H, { seed: 11 });
  moon(s, 206, 26, 7);
  hills(s, ground - 18, 10, hex("#3a2462"), 0.4, 0.03);
  hills(s, ground - 8, 7, hex("#2a1b4c"), 2.1, 0.05);
  cabin(s, 30, ground - 12);
  hills(s, ground, 2, hex("#1e1634"), 5.0, 0.06, hex("#3b2b66"));
  grassEdge(s, ground - 1, hex("#3b2b66"), hex("#4f3a80"), 9);
  meadow(s, ground, 13);
  fireflies(s, 16, 4, 10, ground - 50, W - 20, 44);
  const L = logo("YPBB", 3);
  s.blit(L, ((W - L.w) / 2) | 0, 22);
  const sub = "SMALL APPS AND GAMES, MADE FOR FUN";
  text(s, sub, ((W - textWidth(sub, "mini")) / 2) | 0, 22 + L.h + 5, hex("#e9defc"));
  // the pair on the hill (sheet frames have their feet at y=44)
  s.blit(boy[0], W / 2 - 46, ground - 44 + 1);
  s.blit(girl[0], W / 2 - 2, ground - 44 + 1);
  s.blit(cat[0], W / 2 - 8, ground - 14);
  s.blit(icons.heart, W / 2 - 8, ground - 47);
  sparkle(s, W / 2 - 52, 40, true); sparkle(s, W / 2 + 54, 34, true); sparkle(s, 70, 70); sparkle(s, 186, 62);
  s.opaque();
  s.scale(16).save(join(PLAY, "header_4096x2304.png"));
  if (PREVIEW) s.scale(3).save(join(HERE, "preview", "header_x3.png"));
}

// ---------- site: logo and an empty hero backdrop (the page puts the animated sheets on top)
{
  logo("YPBB", 3).save(join(OUT, "logo.png"));
  // 320x140 so it can sit at an integer scale under any width; the middle 120 px is what phones see
  const W = 320, H = 140;
  const { s, ground } = scene(W, H, { seed: 31, stars: 0.55 });
  moon(s, 214, 20, 6);
  hills(s, ground - 16, 9, hex("#3a2462"), 0.7, 0.035);
  hills(s, ground - 7, 6, hex("#2a1b4c"), 2.4, 0.055);
  cabin(s, 58, ground - 10);
  hills(s, ground, 2, hex("#1e1634"), 5.0, 0.06, hex("#3b2b66"));
  grassEdge(s, ground - 1, hex("#3b2b66"), hex("#4f3a80"), 17);
  meadow(s, ground, 19);
  fireflies(s, 12, 23, 6, ground - 44, W - 12, 38);
  s.opaque();
  s.save(join(OUT, "hero_bg.png"));
}

// ---------- og:image 240x126, x5 = 1200x630
{
  const W = 240, H = 126;
  const { s, ground } = scene(W, H, { seed: 21 });
  moon(s, 212, 20, 6);
  hills(s, ground - 14, 8, hex("#3a2462"), 0.9, 0.035);
  hills(s, ground - 5, 5, hex("#2a1b4c"), 2.7, 0.06);
  hills(s, ground, 2, hex("#1e1634"), 5.0, 0.07, hex("#3b2b66"));
  grassEdge(s, ground - 1, hex("#3b2b66"), hex("#4f3a80"), 3);
  meadow(s, ground, 5);
  fireflies(s, 10, 8, 8, ground - 40, W - 16, 34);
  const L = logo("YPBB", 3);
  const lx = 22;
  s.blit(L, lx, 28);
  text(s, "SMALL APPS AND GAMES", lx + 2, 28 + L.h + 5, hex("#e9defc"));
  text(s, "MADE FOR FUN", lx + 2, 28 + L.h + 13, hex("#b9a8e8"));
  s.blit(boy[0], 124, ground - 43);
  s.blit(girl[0], 164, ground - 43);
  s.blit(cat[0], 160, ground - 14);
  s.blit(icons.heart, 160, ground - 48);
  sparkle(s, 128, 30, true); sparkle(s, 222, 52);
  s.opaque();
  s.scale(5).save(join(SITE, "assets", "og_image_1200x630.png"));
  if (PREVIEW) s.scale(2).save(join(HERE, "preview", "og_x2.png"));
}

// ---------- favicons: the heart on a night tile
{
  const f = new Img(16, 16);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const corner = (x === 0 || x === 15) && (y === 0 || y === 15);
    if (!corner) f.set(x, y, SKY[y < 8 ? 2 : 3]);
  }
  const h = grid(ICONS.heart[0], ICONS.heart[1], "heart");
  f.blit(h.outline(), 1, 2);
  f.save(join(SITE, "favicon-16.png"));
  f.scale(2).save(join(SITE, "favicon-32.png"));
  const t = new Img(16, 16);
  t.rect(0, 0, 16, 16, SKY[2]);
  t.blit(h.outline(), 1, 2);
  t.scale(12).save(join(SITE, "apple-touch-icon.png")); // 192x192, opaque
}

if (PREVIEW) {
  boySheet.scale(6).save(join(HERE, "preview", "boy_x6.png"));
  girlSheet.scale(6).save(join(HERE, "preview", "girl_x6.png"));
  catSheet.scale(8).save(join(HERE, "preview", "cat_x8.png"));
  propSheet.scale(8).save(join(HERE, "preview", "props_x8.png"));
  duoImg.scale(6).save(join(HERE, "preview", "duo_x6.png"));
}
