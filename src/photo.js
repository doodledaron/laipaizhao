// Photos: grab the camera frame, redraw the doodles at 2x so they are perfectly sharp,
// add the subtle laipaizhao! frame, and (optionally) swap in an AI-upscaled camera image.

import { cfg } from './config.js';
import { COBALT, PINK, PAPER, stickerImage } from './board.js';

export const SCALE = 2;

export async function grabFrame(video) {
  if (!video.videoWidth) return null;
  try { return await createImageBitmap(video); } catch { return null; }
}

// view: { W, H, paper, rect: {dx,dy,dw,dh} of the video on screen }
export function compose({ frame, board, view, scale = SCALE }) {
  const w = Math.round(view.W * scale), h = Math.round(view.H * scale);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = PAPER; x.fillRect(0, 0, w, h);
  if (frame && !view.paper) {
    const r = view.rect;
    x.save(); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.translate(w, 0); x.scale(-1, 1);
    x.drawImage(frame, r.dx * scale, r.dy * scale, r.dw * scale, r.dh * scale);
    x.restore();
    x.fillStyle = 'rgba(247,239,223,.18)'; x.fillRect(0, 0, w, h); // same light paper wash as on screen
  }
  const layer = document.createElement('canvas'); layer.width = w; layer.height = h;
  board.renderTo(layer.getContext('2d'), w, h); // erasing cuts the doodle layer only
  x.drawImage(layer, 0, 0);
  drawFrame(x, w, h);
  return c;
}

const rng = s => () => ((s = (s * 16807) % 2147483647) / 2147483647);

export function drawFrame(x, w, h, style = cfg.photos.frame) {
  if (style === 'none') return;
  const m = Math.min(w, h), t = m * 0.018, rnd = rng(42);
  // torn paper edge
  x.save(); x.fillStyle = PAPER; x.beginPath();
  x.rect(0, 0, w, h);
  const pts = [], step = m * 0.03;
  for (let px = t; px < w - t; px += step) pts.push([px, t + (rnd() - 0.5) * t * 0.9]);
  for (let py = t; py < h - t; py += step) pts.push([w - t + (rnd() - 0.5) * t * 0.9, py]);
  for (let px = w - t; px > t; px -= step) pts.push([px, h - t + (rnd() - 0.5) * t * 0.9]);
  for (let py = h - t; py > t; py -= step) pts.push([t + (rnd() - 0.5) * t * 0.9, py]);
  x.moveTo(pts[0][0], pts[0][1]); pts.forEach(p => x.lineTo(p[0], p[1])); x.closePath();
  x.fill('evenodd'); x.restore();

  // small wordmark tag, bottom right
  const fs = w * 0.026, date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).toLowerCase();
  const sub = (style === 'event' && cfg.photos.eventName ? cfg.photos.eventName.toLowerCase() + ' · ' : '') + date + ' · by laidoodle';
  x.save(); x.globalAlpha = 0.9;
  x.font = `${fs}px Varesco`; const ww = x.measureText('laipaizhao').width;
  x.font = `${fs}px Cheesay`; const bw = x.measureText('!').width;
  x.font = `${fs * 0.42}px Cheesay`; const sw = x.measureText(sub).width;
  const mark = stickerImage('logo-mark'), mOk = mark && mark.complete && mark.naturalWidth;
  const th = fs * 1.85, mh = th * 0.72, mw = mOk ? mh * mark.naturalWidth / mark.naturalHeight : 0, mgap = mOk ? fs * 0.3 : 0;
  const tw = Math.max(ww + bw, sw) + mw + mgap + fs * 0.9, tx = w - t * 1.6 - tw, ty = h - t * 1.6 - th;
  x.translate(tx + tw / 2, ty + th / 2); x.rotate(-0.025);
  x.fillStyle = PAPER; x.beginPath();
  const j = rng(7);
  x.moveTo(-tw / 2, -th / 2);
  for (let i = 1; i <= 10; i++) x.lineTo(-tw / 2 + tw * i / 10, -th / 2 + (j() - 0.5) * fs * 0.12);
  for (let i = 1; i <= 10; i++) x.lineTo(tw / 2 - tw * i / 10, th / 2 + (j() - 0.5) * fs * 0.12);
  x.closePath(); x.fill();
  x.textBaseline = 'alphabetic'; x.textAlign = 'left';
  const shift = (mw + mgap) / 2, left = -(ww + bw) / 2 + shift;
  if (mOk) x.drawImage(mark, -tw / 2 + fs * 0.45, -mh / 2, mw, mh);
  x.font = `${fs}px Varesco`; x.fillStyle = COBALT; x.fillText('laipaizhao', left, fs * 0.15);
  x.font = `${fs}px Cheesay`; x.fillStyle = PINK; x.fillText('!', left + ww + fs * 0.04, fs * 0.15);
  x.font = `${fs * 0.42}px Cheesay`; x.fillStyle = COBALT; x.textAlign = 'center'; x.fillText(sub, shift, fs * 0.68);
  x.restore();
}

// 2 x 2 grid of a burst, on paper
export function grid(canvases) {
  const a = canvases[0], gap = Math.round(a.width * 0.02), w = a.width, h = a.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.fillStyle = PAPER; x.fillRect(0, 0, w, h);
  const cw = (w - gap * 3) / 2, ch = (h - gap * 3) / 2;
  canvases.slice(0, 4).forEach((s, i) => x.drawImage(s, gap + (i % 2) * (cw + gap), gap + Math.floor(i / 2) * (ch + gap), cw, ch));
  return c;
}

export const toBlob = (c, type = 'image/jpeg', q = 0.92) => new Promise(r => c.toBlob(r, type, q));
export function thumb(c, width = 480) {
  const t = document.createElement('canvas'); t.width = width; t.height = Math.round(c.height * width / c.width);
  const x = t.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, t.width, t.height);
  return toBlob(t, 'image/jpeg', 0.8);
}

// ---------- AI upscale: ESRGAN-slim 2x (0.9 MB), in a background worker ----------
export class Upscaler {
  constructor() { this.w = null; this.ready = null; this.jobs = new Map(); this.n = 0; this.status = 'off'; this.lastMs = 0; }
  ensure() {
    if (this.ready) return this.ready;
    this.status = 'loading';
    this.w = new Worker(new URL('./upscale-worker.js', import.meta.url));
    this.ready = new Promise((res, rej) => {
      this.w.onmessage = e => {
        const m = e.data;
        if (m.type === 'ready') { this.status = `ready (${m.backend})`; res(); return; }
        if (m.type === 'fail') { this.status = 'failed: ' + m.error; rej(new Error(m.error)); return; }
        const j = this.jobs.get(m.id); if (!j) return; this.jobs.delete(m.id);
        if (m.error) j.rej(new Error(m.error)); else { this.lastMs = m.ms; j.res(m.bitmap); }
      };
      this.w.onerror = e => { this.status = 'failed'; rej(e); };
    });
    return this.ready;
  }
  async run(bitmap) {
    await this.ensure();
    const id = ++this.n;
    return new Promise((res, rej) => { this.jobs.set(id, { res, rej }); this.w.postMessage({ id, bitmap }, [bitmap]); });
  }
}
