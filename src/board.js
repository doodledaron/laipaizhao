// The drawing, kept as shapes (strokes, erases, stickers) instead of pixels, so it can be
// undone item by item, saved, restored after a crash, and redrawn perfectly sharp at 2x for photos.
// Positions are stored as fractions of the screen (0..1) so any screen size works.

export const COBALT = '#1F35B3', PINK = '#E4566A', PAPER = '#F7EFDF', SCRAP = '#ECE0C8', TANGERINE = '#E8792B';
export const COLORS = [
  { name: 'cobalt', c: COBALT }, { name: 'pink', c: PINK }, { name: 'tangerine', c: TANGERINE }, { name: 'sun', c: '#F2C14E' },
  { name: 'leaf', c: '#4E9F6A' }, { name: 'sky', c: '#5DADE2' }, { name: 'lilac', c: '#9B7FD9' }, { name: 'paper', c: PAPER },
];
export const SIZES = { S: 0.55, M: 1, L: 1.7, XL: 2.6 };
export const BRUSHES = { crayon: 'crayon', marker: 'marker', glow: 'glow', rainbow: 'rainbow' };

export const STICKERS = [
  // laidoodle brand first: the laipaizhao! lockup (built from the fonts at start-up, see buildBrandSticker) and the logos
  { id: 'w-laipaizhao', word: 'laipaizhao!', font: 'Varesco', color: COBALT },
  ...['logo-mark', 'logo-mark-paper', 'logo-lockup', 'logo-wordmark'].map(n => ({ id: n, src: `assets/stickers/${n}.png` })),
  ...['figure-hello', 'figure-yay', 'figure-doodling', 'figure-coffee', 'figure-new-idea', 'figure-chatting',
    'heart', 'star', 'sparkle', 'arrow', 'circle-it', 'squiggle', 'dots-cluster', 'motion'].map(n => ({ id: n, src: `assets/stickers/${n}.png` })),
  { id: 'w-wah', word: 'wah!!', font: 'Cheesay', color: PINK },
  { id: 'w-so-cute', word: 'so cute', font: 'Cheesay', color: PINK },
  { id: 'w-bff', word: 'bffs', font: 'Varesco', color: TANGERINE },
];
const images = new Map();
export function stickerImage(id) {
  const s = STICKERS.find(x => x.id === id);
  if (!s || !s.src) return null;
  if (!images.has(id)) { const im = new Image(); im.src = s.src; images.set(id, im); }
  return images.get(id);
}
STICKERS.forEach(s => stickerImage(s.id)); // preload

// "laipaizhao!" over the laidoodle mark + "by laidoodle", drawn once the brand fonts are in,
// then used like any picture sticker (and shown in the drawer)
export async function buildBrandSticker() {
  try { await Promise.all(['160px Varesco', '160px Cheesay'].map(f => document.fonts.load(f))); } catch { /* system font fallback */ }
  const mark = stickerImage('logo-mark');
  if (!mark.complete) await new Promise(r => { mark.addEventListener('load', r, { once: true }); mark.addEventListener('error', r, { once: true }); });
  const c = document.createElement('canvas'), x = c.getContext('2d'), F = 160, SF = F * 0.42, pad = F * 0.14;
  x.font = `${F}px Varesco`; const ww = x.measureText('laipaizhao').width;
  x.font = `${F}px Cheesay`; const bw = x.measureText('!').width;
  x.font = `${SF}px Cheesay`; const sw = x.measureText('by laidoodle').width;
  const mh = SF * 1.7, mw = mark.naturalWidth ? mh * mark.naturalWidth / mark.naturalHeight : 0, gap = SF * 0.25;
  const W = Math.ceil(Math.max(ww + bw + F * 0.05, mw + gap + sw) + pad * 2), base = pad + F * 0.82, ry = base + F * 0.3;
  c.width = W; c.height = Math.ceil(ry + mh + pad);
  const line = (t, font, color, tx, ty, lw) => { x.font = font; x.lineJoin = 'round'; x.lineWidth = lw; x.strokeStyle = PAPER; x.strokeText(t, tx, ty); x.fillStyle = color; x.fillText(t, tx, ty); };
  const left = (W - (ww + bw + F * 0.05)) / 2;
  line('laipaizhao', `${F}px Varesco`, COBALT, left, base, F * 0.16);
  line('!', `${F}px Cheesay`, PINK, left + ww + F * 0.05, base, F * 0.16);
  const rx = W - pad - (mw + gap + sw);
  if (mw) { x.save(); x.shadowColor = PAPER; x.shadowBlur = SF * 0.3; for (let i = 0; i < 3; i++) x.drawImage(mark, rx, ry, mw, mh); x.restore(); }
  line('by laidoodle', `${SF}px Cheesay`, PINK, rx + mw + gap, ry + mh * 0.68, SF * 0.22);
  const s = STICKERS.find(q => q.id === 'w-laipaizhao'); s.src = c.toDataURL('image/png'); delete s.word;
  const im = new Image(); im.src = s.src; try { await im.decode(); } catch {} images.set(s.id, im);
}

const BASE_R = 10 / 800;          // crayon radius at size M, as a fraction of screen height
export const STICKER_BASE = 0.16;  // sticker height at size M, as a fraction of screen height

// small seeded random, so a crayon stroke looks identical every time it is redrawn
const rng = s => () => ((s = (s * 16807) % 2147483647) / 2147483647);

function seg(ctx, it, i, w, h) {
  const a = it.pts[i - 1], b = it.pts[i];
  const x0 = a[0] * w, y0 = a[1] * h, x1 = b[0] * w, y1 = b[1] * h, u = h / 800;
  if (it.type === 'erase') {
    ctx.save(); ctx.globalCompositeOperation = 'destination-out';
    ctx.lineCap = 'round'; ctx.lineWidth = it.r * h * 2;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.restore();
    return;
  }
  const r = BASE_R * SIZES[it.size] * h;
  if (it.brush === 'crayon') {
    const rnd = rng(it.seed + i * 7919), d = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(d / (2 * u)));
    ctx.fillStyle = it.color;
    for (let k = 0; k <= n; k++) {
      const t = k / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      for (let m = 0; m < 20; m++) {
        const ang = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * r, sz = (1.8 + rnd() * 2) * u * Math.sqrt(SIZES[it.size]);
        ctx.globalAlpha = 0.18 + rnd() * 0.35;
        ctx.fillRect(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr, sz, sz);
      }
    }
    ctx.globalAlpha = 1;
    return;
  }
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (it.brush === 'marker') { ctx.strokeStyle = it.color; ctx.lineWidth = r * 1.9; }
  else if (it.brush === 'rainbow') { ctx.strokeStyle = `hsl(${(it.seed + i * 4) % 360} 80% 60%)`; ctx.lineWidth = r * 1.9; }
  else if (it.brush === 'glow') {
    ctx.shadowColor = it.color; ctx.shadowBlur = r * 2.2; ctx.strokeStyle = it.color; ctx.lineWidth = r * 1.4;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = r * 0.5;
  }
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.restore();
}

function sticker(ctx, it, w, h) {
  const size = STICKER_BASE * SIZES[it.size] * h, x = it.x * w, y = it.y * h;
  const s = STICKERS.find(q => q.id === it.id); if (!s) return;
  ctx.save(); ctx.translate(x, y); ctx.rotate(it.rot || 0);
  if (s.word) {
    ctx.font = `${size * 0.42}px ${s.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.07; ctx.strokeStyle = PAPER; ctx.strokeText(s.word, 0, 0);
    ctx.fillStyle = s.color; ctx.fillText(s.word, 0, 0);
  } else {
    const im = stickerImage(it.id);
    if (im && im.complete && im.naturalWidth) { const ar = im.naturalWidth / im.naturalHeight; ctx.drawImage(im, -size * ar / 2, -size / 2, size * ar, size); }
  }
  ctx.restore();
}

export function drawItem(ctx, it, w, h, from = 1) {
  if (it.type === 'sticker') return sticker(ctx, it, w, h);
  if (it.pts.length === 1 && from <= 1) { it.pts.push([it.pts[0][0] + 0.0005, it.pts[0][1]]); } // a dot
  for (let i = Math.max(1, from); i < it.pts.length; i++) seg(ctx, it, i, w, h);
}

export class Board {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.items = []; this.cleared = null; this.dirty = false; this.listeners = new Set();
  }
  on(fn) { this.listeners.add(fn); }
  changed() { this.dirty = true; this.listeners.forEach(f => f()); }
  resize(W, H, DPR) { this.W = W; this.H = H; this.cv.width = W * DPR; this.cv.height = H * DPR; this.ctx.setTransform(DPR, 0, 0, DPR, 0, 0); this.redraw(); }
  redraw() { this.ctx.clearRect(0, 0, this.W, this.H); for (const it of this.items) drawItem(this.ctx, it, this.W, this.H); }
  renderTo(ctx, w, h) { for (const it of this.items) drawItem(ctx, it, w, h); }
  get empty() { return this.items.length === 0; }

  begin(owner, opts) { // opts: { type:'stroke'|'erase', color, size, brush, r }
    const it = { owner, ...opts, seed: (Math.random() * 1e9) | 0 || 1, pts: [] };
    this.items.push(it); this.cleared = null; return it;
  }
  add(it, x, y) {
    it.pts.push([x / this.W, y / this.H]);
    drawItem(this.ctx, it, this.W, this.H, it.pts.length - 1);
    this.changed();
  }
  end(it) { if (it && it.pts.length === 0) this.items.splice(this.items.indexOf(it), 1); }
  stamp(owner, id, x, y, size, rot = 0) {
    const it = { type: 'sticker', owner, id, x: x / this.W, y: y / this.H, size, rot };
    this.items.push(it); this.cleared = null; drawItem(this.ctx, it, this.W, this.H); this.changed();
  }
  undo(owner) { // a player's undo removes their own last stroke or sticker
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (owner == null || this.items[i].owner === owner) { this.items.splice(i, 1); this.redraw(); this.changed(); return true; }
    }
    return false;
  }
  clear() { if (this.empty) return; this.cleared = this.items; this.items = []; this.redraw(); this.changed(); }
  restore() { if (!this.cleared) return false; this.items = this.cleared.concat(this.items); this.cleared = null; this.redraw(); this.changed(); return true; }
  reset() { this.items = []; this.cleared = null; this.redraw(); this.changed(); }
  toJSON() { return this.items; }
  load(items) { this.items = items || []; this.cleared = null; this.redraw(); }
}
