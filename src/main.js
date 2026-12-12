// laipaizhao! — wires the camera, players, drawing board, controls, photos and sharing together.

import { cfg, onConfig, saveConfig } from './config.js';
import { Board, drawItem, SIZES, STICKER_BASE, stickerImage, STICKERS, COBALT, PINK, PAPER, SCRAP, buildBrandSticker } from './board.js';
import { Tracker, classify } from './tracker.js';
import { Players, feedHand, ageHand, resetHand } from './players.js';
import * as UI from './ui.js';
import { grabFrame, compose, grid, toBlob, thumb, Upscaler } from './photo.js';
import { putPhoto, getPhoto, updatePhoto, deletePhoto, allPhotos, kvGet, kvSet, newId } from './store.js';
import { pump, onShareChange, sharingReady, shareFiles, download, queue } from './share.js';
import { setupHost } from './host.js';

const $ = s => document.querySelector(s);
const video = $('#video'), ink = $('#ink'), uiCv = $('#ui'), uctx = uiCv.getContext('2d');
const DPR = Math.min(2, devicePixelRatio || 1);
let W, H, S;
const board = new Board(ink), tracker = new Tracker(video), players = new Players(), upscaler = new Upscaler();
const today = () => new Date().toISOString().slice(0, 10);
const state = { camOn: false, starting: false, paused: false, autoPaused: false, busy: false, session: newId(6), event: today(),
  lastAnyone: performance.now(), lastSeenPeople: performance.now(), debug: false, strip: [], photosThisEvent: 0 };

// ---------- screen ----------
function resize() {
  W = innerWidth; H = innerHeight; S = Math.min(W / 1280, H / 800);
  uiCv.width = W * DPR; uiCv.height = H * DPR; uctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  board.resize(W, H, DPR);
  video.style.objectFit = fitMode();
}
addEventListener('resize', resize);
const paperView = () => cfg.camera.view === 'paper' || !state.camOn;
function fitMode() {
  if (cfg.camera.fit !== 'auto') return cfg.camera.fit;
  const vw = video.videoWidth, vh = video.videoHeight; if (!vw) return 'cover';
  const r = (vw / vh) / (W / H); return r > 0.8 && r < 1.25 ? 'cover' : 'contain';
}
function videoRect() {
  const vw = video.videoWidth || 16, vh = video.videoHeight || 9, s = fitMode() === 'cover' ? Math.max(W / vw, H / vh) : Math.min(W / vw, H / vh);
  const dw = vw * s, dh = vh * s; return { dx: (W - dw) / 2, dy: (H - dh) / 2, dw, dh };
}
const viewNow = () => ({ W, H, paper: paperView(), rect: videoRect() });
function toScreen(vx, vy, player) {
  const vw = video.videoWidth, vh = video.videoHeight, b = player && player.box;
  if (cfg.camera.view === 'paper' && b) {
    const u = (vx - (b.cx - b.w / 2)) / b.w, v = (vy - (b.cy - b.h / 2)) / b.h, cl = (n, a, z) => Math.min(z, Math.max(a, n));
    return { x: cl((1 - u) * W, 0, W), y: cl(v * H, 0, H) };
  }
  const r = videoRect(); return { x: r.dx + (1 - vx / vw) * r.dw, y: r.dy + (vy / vh) * r.dh };
}
function headOnScreen(p) { const r = videoRect(); return { x: r.dx + (1 - p.cx / video.videoWidth) * r.dw, y: r.dy + ((p.cy - p.sw * 1.15) / video.videoHeight) * r.dh }; }

// ---------- sounds ----------
let actx = null;
function sfx(kind) {
  if (!cfg.screen.sounds) return;
  try {
    actx = actx || new AudioContext(); const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
    o.connect(g); g.connect(actx.destination);
    const P = { tick: [880, 0.06, 'square'], shutter: [220, 0.12, 'sawtooth'], pop: [660, 0.09, 'triangle'], whoosh: [300, 0.25, 'sine'], join: [520, 0.12, 'triangle'] }[kind] || [440, 0.1, 'sine'];
    o.type = P[2]; o.frequency.setValueAtTime(P[0], t);
    if (kind === 'pop' || kind === 'join') o.frequency.exponentialRampToValueAtTime(P[0] * 1.8, t + P[1]);
    if (kind === 'whoosh') o.frequency.exponentialRampToValueAtTime(80, t + P[1]);
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + P[1]);
    o.start(t); o.stop(t + P[1] + 0.02);
  } catch { /* no audio: fine */ }
}

// ---------- the mouse (when the camera is off) is player 1 ----------
function mousePlayer() { return players.list.find(p => p.personId === 'mouse') || null; }
UI.ui.mousePlayer = mousePlayer;
uiCv.addEventListener('pointermove', e => {
  const p = mousePlayer(); if (!p) return;
  const h = p.hands[0], pt = { x: e.clientX, y: e.clientY };
  h.tip = pt; h.palm = pt; h.seen = true; h.lastSeen = performance.now();
  h.g = h.cand = h.mouseDown ? (e.shiftKey ? 'fist' : 'point') : 'palm';
});
uiCv.addEventListener('pointerdown', e => {
  const p = mousePlayer(); if (!p) return; const h = p.hands[0];
  if (p.held) { stampHeld(p, { x: e.clientX, y: e.clientY }); return; } h.mouseDown = true; h.g = h.cand = e.shiftKey ? 'fist' : 'point'; h.tip = h.palm = { x: e.clientX, y: e.clientY }; h.seen = true; h.lastSeen = performance.now(); });
addEventListener('pointerup', () => { const p = mousePlayer(); if (!p) return; p.hands[0].mouseDown = false; p.hands[0].g = p.hands[0].cand = 'palm'; });
setInterval(() => { const p = mousePlayer(); if (p && p.hands[0].seen) p.hands[0].lastSeen = performance.now(); }, 100);

// ---------- strokes ----------
function endStroke(h) { if (h.stroke) board.end(h.stroke); h.stroke = null; h.last = null; }
function drawWith(player, h, type, pt) {
  const jump = h.last && Math.hypot(pt.x - h.last.x, pt.y - h.last.y) > W * 0.15;
  if (!h.stroke || h.stroke.type !== type || jump) {
    endStroke(h);
    h.stroke = type === 'erase' ? board.begin(player.slot, { type: 'erase', r: cfg.gestures.eraser / 800 })
      : board.begin(player.slot, { type: 'stroke', color: (h.brush || player.brush).color, size: (h.brush || player.brush).size, brush: (h.brush || player.brush).type });
  }
  board.add(h.stroke, pt.x, pt.y); h.last = pt;
}
const eraserR = () => cfg.gestures.eraser / 800 * H;

// ---------- every frame: what each hand does ----------
function update(dt, now) {
  UI.dwellFrameStart();
  const modal = UI.ui.modal, hostOpen = host.isOpen;
  for (const pl of players.list) {
    for (const h of pl.hands) {
      if (pl.personId !== 'mouse') ageHand(h, now);
      if (!h.seen || hostOpen) { endStroke(h); h.dwellEl = null; h.dwellT = 0; h.thumbT = 0; continue; }
      if (h.g !== h.prevG) { endStroke(h); h.prevG = h.g; h.stillT = 0; }
      const pt = h.g === 'point' ? h.tip : h.palm;
      const inZone = UI.zoneAt(pt.x, pt.y);
      h.pt = pt;
      // press controls by hovering (mouse players click instead)
      if (pl.personId !== 'mouse' && h.g !== 'fist' && (inZone || modal)) UI.dwell(h, pt.x, pt.y, dt, pl);
      else { h.dwellEl = null; h.dwellT = 0; h.dwellDone = null; }
      if (modal || state.busy) { endStroke(h); continue; }

      // holding a sticker: palm moves it, fist (or pointing still) sticks it down
      if (pl.held && pl.held.side === h.side) {
        endStroke(h);
        if (inZone) { h.stillT = 0; continue; }
        if (h.g === 'fist') { stampHeld(pl, pt, h); continue; }
        if (h.g === 'point' && pl.personId !== 'mouse') {
          if (h.still && Math.hypot(pt.x - h.still.x, pt.y - h.still.y) < H * 0.015) h.stillT += dt; else { h.still = { ...pt }; h.stillT = 0; }
          if (h.stillT > cfg.gestures.placeHold) stampHeld(pl, pt, h);
        } else h.stillT = 0;
        continue;
      }

      // just stamped a sticker: wait for the hand to change shape before drawing or erasing again
      if (h.lock) { if (h.g !== h.lock) h.lock = null; else { endStroke(h); continue; } }
      const fresh = pl.personId === 'mouse' || (now - h.lastSeen < 80 && h.cand === h.g);
      if (h.g === 'point' && !inZone) { if (fresh) drawWith(pl, h, 'stroke', h.tip); }
      else if (h.g === 'fist' && !inZone) { if (fresh) drawWith(pl, h, 'erase', h.palm); }
      else endStroke(h);

      if (h.g === 'thumb' && cfg.gestures.thumbSnap) { h.thumbT += dt; if (h.thumbT > cfg.gestures.thumbHold) { h.thumbT = 0; snap(); } } else h.thumbT = 0;
    }
  }
  UI.dwellFrameEnd();

  // who's around
  const anyone = players.list.length > 0 || tracker.people.length > 0;
  if (anyone) state.lastAnyone = now;
  if (tracker.people.length || players.list.length) state.lastSeenPeople = now;
  const idle = now - state.lastAnyone;
  // the idle screen only comes up once the space in front of the camera is empty, not while people stand around
  UI.attract(state.camOn && !state.paused && !players.list.length && now - (state.lastPlayer || 0) > cfg.players.idleAttract
    && now - (state.lastSeenPeople || 0) > cfg.players.idleAttract && !modal);
  if (players.list.length) state.lastPlayer = now;
  if (state.camOn && idle > cfg.players.idleReset * 1000 && (!board.empty || state.strip.length)) freshStart();
}
function stampHeld(pl, pt, h) {
  board.stamp(pl.slot, pl.held.id, pt.x, pt.y, (h && h.brush || pl.brush).size, (Math.random() - 0.5) * 0.3);
  pl.held = null; sfx('pop'); if (h) h.lock = h.g;
}
function freshStart() {
  board.reset(); UI.clearStrip(); state.strip = []; state.session = newId(6);
  players.list.forEach(p => (p.held = null)); UI.closeModal(); UI.closePanels(); saveState();
}

// ---------- drawing the cursors, tags and rings ----------
function ring(x, y, r, p, color = PINK, w = 7) {
  uctx.strokeStyle = color; uctx.lineWidth = w * S; uctx.beginPath(); uctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p)); uctx.stroke();
}
function emoji(e, x, y, size) { uctx.font = `${size}px system-ui`; uctx.textAlign = 'center'; uctx.textBaseline = 'middle'; uctx.fillText(e, x, y); uctx.textBaseline = 'alphabetic'; }
function drawCrayon(ctx, color, x, y, angle, s = 1) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(s, s);
  ctx.lineWidth = 2.5; ctx.strokeStyle = COBALT; ctx.lineJoin = 'round'; ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(38, 0); ctx.lineTo(24, -10); ctx.lineTo(-38, -10); ctx.lineTo(-38, 10); ctx.lineTo(24, 10); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = SCRAP; ctx.fillRect(-26, -10, 38, 20); ctx.strokeRect(-26, -10, 38, 20);
  ctx.restore();
}
function tag(text, x, y, bg, fg, rot, dot) {
  uctx.save(); uctx.translate(x, y); uctx.rotate(rot);
  uctx.font = `${22 * S}px Cheesay`; const w = uctx.measureText(text).width + (dot ? 50 : 26) * S, h = 38 * S;
  uctx.fillStyle = bg; uctx.fillRect(-w / 2, -h / 2, w, h);
  if (dot) { uctx.fillStyle = dot; uctx.strokeStyle = PAPER; uctx.lineWidth = 2 * S; uctx.beginPath(); uctx.arc(-w / 2 + 18 * S, 0, 9 * S, 0, Math.PI * 2); uctx.fill(); uctx.stroke(); }
  uctx.fillStyle = fg; uctx.textAlign = 'center'; uctx.textBaseline = 'middle'; uctx.fillText(text, dot ? 12 * S : 0, 2 * S);
  uctx.restore(); uctx.textBaseline = 'alphabetic';
}
function drawCursors(now) {
  uctx.clearRect(0, 0, W, H);
  if (state.paused || host.isOpen) return;
  // name tags over each player, and rings over people raising a hand
  if (state.camOn && cfg.camera.view !== 'paper' && !UI.ui.modal && video.videoWidth) {
    for (const p of tracker.people) {
      if (now - p.lastSeen > 300) continue;
      const at = headOnScreen(p), pl = players.byPerson(p.id);
      if (pl) tag(pl.name, at.x, at.y, pl.ring, PAPER, -0.04, pl.brush.color);
      else if (p.raiseT > 0) { tag(players.list.length ? 'next up…' : 'joining…', at.x, at.y, PAPER, COBALT, 0.03); ring(at.x, at.y, 34 * S, p.raiseT / p.need, PINK, 6); }
      else if (p.waiting) tag('full · wait for a free spot ✋', at.x, at.y, PAPER, COBALT, 0.02);
    }
  }
  for (const pl of players.list) for (const h of pl.hands) {
    if (!h.seen || pl.personId === 'mouse' && !h.pt) continue;
    const pt = h.pt || h.palm;
    if (h.dwellT > 0 && h.dwellEl) ring(pt.x, pt.y, 40 * S, h.dwellT / UI.ui.holdMs(h.dwellEl), pl.ring, 8);
    if (UI.ui.modal || state.busy) { emoji('✋', pt.x, pt.y, 50 * S); continue; }
    if (pl.held && pl.held.side === h.side) {
      const s = STICKERS.find(q => q.id === pl.held.id), size = STICKER_BASE * SIZES[(h.brush || pl.brush).size] * H;
      uctx.globalAlpha = 0.85;
      if (s.word) { uctx.font = `${size * 0.42}px ${s.font}`; uctx.fillStyle = s.color; uctx.textAlign = 'center'; uctx.textBaseline = 'middle'; uctx.fillText(s.word, pt.x, pt.y); uctx.textBaseline = 'alphabetic'; }
      else { const im = stickerImage(s.id); if (im.complete && im.naturalWidth) { const ar = im.naturalWidth / im.naturalHeight; uctx.drawImage(im, pt.x - size * ar / 2, pt.y - size / 2, size * ar, size); } }
      uctx.globalAlpha = 1;
      if (h.stillT > 0) ring(pt.x, pt.y, size * 0.6, h.stillT / cfg.gestures.placeHold, pl.ring, 6);
      continue;
    }
    if (h.g === 'point') drawCrayon(uctx, (h.brush || pl.brush).color, h.tip.x - Math.cos(2.3) * 65 * S, h.tip.y - Math.sin(2.3) * 65 * S, 2.3, 1.7 * S);
    else if (h.g === 'fist') {
      uctx.fillStyle = 'rgba(247,239,223,.35)'; uctx.beginPath(); uctx.arc(h.palm.x, h.palm.y, eraserR(), 0, Math.PI * 2); uctx.fill();
      uctx.setLineDash([10 * S, 8 * S]); uctx.strokeStyle = COBALT; uctx.lineWidth = 3 * S; uctx.stroke(); uctx.setLineDash([]);
      emoji('🧽', h.palm.x, h.palm.y, 40 * S);
    } else if (h.g === 'palm') {
      emoji('✋', h.palm.x, h.palm.y, 52 * S);
      uctx.fillStyle = (h.brush || pl.brush).color; uctx.strokeStyle = COBALT; uctx.lineWidth = 2 * S;
      uctx.beginPath(); uctx.arc(h.palm.x + 30 * S, h.palm.y + 30 * S, 10 * S, 0, Math.PI * 2); uctx.fill(); uctx.stroke();
    } else if (h.g === 'thumb') { emoji('👍', h.palm.x, h.palm.y, 52 * S); ring(h.palm.x, h.palm.y, 44 * S, h.thumbT / cfg.gestures.thumbHold); }
    else { uctx.strokeStyle = PAPER; uctx.lineWidth = 4 * S; uctx.beginPath(); uctx.arc(h.palm.x, h.palm.y, 16 * S, 0, Math.PI * 2); uctx.stroke(); uctx.strokeStyle = pl.ring; uctx.lineWidth = 2 * S; uctx.stroke(); }
  }
  if (state.debug) drawDebug();
}
function drawDebug() {
  const t = tracker.tiles.find(Boolean);
  if (t) { uctx.globalAlpha = 0.9; uctx.drawImage(t.c, W - 330, H - 200, 320, 160); uctx.globalAlpha = 1; }
  $('#debug').textContent = [
    `tracking ${tracker.fps} fps · ${tracker.mode} · light ${tracker.light}%`,
    `people ${tracker.people.length}: ${tracker.people.map(p => p.id + (p.handUp ? '↑' : '') + (p.handsDown ? '↓' : '')).join(' ')}`,
    `players ${players.list.map(p => `${p.name}→${p.personId}`).join(', ') || '—'}`,
    ...players.list.flatMap(p => p.hands.map(h => `  ${p.name} hand ${h.side + 1}: ${h.seen ? h.g : '—'}${h.raised ? ' ↑' : ''}`)),
    `camera ${video.videoWidth}×${video.videoHeight} · ${fitMode()} · upscaler ${upscaler.status}`,
  ].join('\n');
}

// ---------- main loop ----------
let lastT = performance.now(), trackErrors = 0;
function frame() {
  requestAnimationFrame(frame); // first, so one bad frame never stops the booth
  const now = performance.now(), dt = Math.min(50, now - lastT); lastT = now;
  try { if (state.camOn && !state.paused && tracker.live) track(now); } catch (e) { trackErrors++; if (trackErrors % 100 === 1) console.warn('tracking frame skipped:', e.message); }
  update(dt, now);
  drawCursors(now);
}
function track(now) {
  if (video.style.objectFit !== fitMode()) video.style.objectFit = fitMode();
  const slots = players.list.filter(p => typeof p.personId === 'number').map(p => ({ slot: p.slot, personId: p.personId }));
  const dets = tracker.step(now, slots, id => players.keepMs(id));
  if (!dets) return;
  const ready = tracker.recs.findIndex(r => !r); // slots whose model is loaded
  const tdt = Math.min(200, now - (state.lastTrack || now)); state.lastTrack = now;
  players.update(tracker.people, tdt, now, {
    fpsOk: tracker.fps === 0 || tracker.fps >= cfg.players.minFps,
    closeHands: dets.some(d => d.slot === 'close'),
    readySlots: ready === -1 ? tracker.recs.length : ready,
  });
  for (const ev of players.events.splice(0)) {
    if (ev.type === 'join') {
      sfx('join'); UI.say(`${ev.player.name}, ur in ✎`);
      if (cfg.screen.howto === 'auto') UI.panel('howto', true, 8000);
    } else ev.player.hands.forEach(endStroke);
  }
  for (const d of dets) {
    const pl = d.slot === 'close' ? players.list.find(p => p.personId === 'close') : players.get(d.slot);
    if (!pl) continue;
    if (d.person && cfg.camera.view === 'paper') { // arm's-reach box around this player's shoulders
      const sw = d.person.sw, w = sw * cfg.camera.reach, h = w * H / W, t = { cx: d.person.cx, cy: d.person.cy + sw * 0.15, w, h }, b = pl.box;
      pl.box = b ? { cx: b.cx + (t.cx - b.cx) * 0.1, cy: b.cy + (t.cy - b.cy) * 0.1, w: b.w + (t.w - b.w) * 0.1, h: b.h + (t.h - b.h) * 0.1 } : t;
    }
    const lm = d.lm, palmV = { x: (lm[0].x + lm[5].x + lm[9].x + lm[17].x) / 4, y: (lm[0].y + lm[5].y + lm[9].y + lm[17].y) / 4 };
    feedHand(pl.hands[d.side], toScreen(lm[8].x, lm[8].y, pl), toScreen(palmV.x, palmV.y, pl), classify(lm, d.cat), d.raised, now);
  }
}

// ---------- photos ----------
const wait = ms => new Promise(r => setTimeout(r, ms));
async function countdown(n, small) {
  const c = $('#count');
  for (let i = n; i > 0; i--) { c.textContent = small ? `${small}` : i; sfx('tick'); await wait(small ? 450 : 750); }
  c.textContent = '';
}
function flash() {
  const f = $('#flash'); f.style.transition = 'none'; f.style.opacity = 0.9; sfx('shutter');
  requestAnimationFrame(() => { f.style.transition = 'opacity .5s'; f.style.opacity = 0; });
}
async function snap() {
  if (state.busy || state.paused || UI.ui.modal) return;
  state.busy = true; document.body.classList.add('busy'); UI.closePanels();
  try {
    const n = cfg.photos.mode === 'burst' ? 4 : 1, made = [];
    for (let i = 0; i < n; i++) {
      await countdown(i === 0 ? cfg.photos.countdown : 1, i === 0 ? null : `${i + 1}/${n}`);
      flash();
      const fr = state.camOn ? await grabFrame(video) : null;
      const items = board.items.map(it => (it.pts ? { ...it, pts: it.pts.slice() } : { ...it }));
      const snapBoard = { renderTo: (ctx, w, h) => items.forEach(it => drawItem(ctx, it, w, h)) };
      const view = viewNow(), c = compose({ frame: fr, board: snapBoard, view });
      made.push(c);
      await savePhoto(c, 'photo', fr, snapBoard, view);
    }
    if (n > 1) await savePhoto(grid(made), 'grid');
  } finally { state.busy = false; document.body.classList.remove('busy'); }
}
async function savePhoto(canvas, kind, frame = null, snapBoard = null, view = null) {
  const ai = cfg.photos.ai && frame && !view.paper;
  const rec = { id: newId(), event: state.event, session: state.session, createdAt: Date.now(), blob: await toBlob(canvas), thumb: await thumb(canvas),
    w: canvas.width, h: canvas.height, kind, status: ai ? 'processing' : 'pending', tries: 0 };
  await putPhoto(rec);
  state.strip.push(rec.id); state.photosThisEvent++;
  UI.addThumb(rec); refreshSlides(); saveState();
  if (ai) aiPass(rec, frame, snapBoard, view); else { if (frame) frame.close(); pump(); }
  return rec;
}
async function aiPass(rec, frame, snapBoard, view) {
  let bmp = null;
  await wait(1100); // let the photo finish dropping into the strip first
  try { bmp = await Promise.race([upscaler.run(frame), wait(30000).then(() => null)]); }
  catch (e) { console.warn('upscale skipped:', e.message); }
  const patch = { status: 'pending', ai: !!bmp };
  if (bmp) { const c = compose({ frame: bmp, board: snapBoard, view }); patch.blob = await toBlob(c); patch.thumb = await thumb(c); bmp.close(); }
  const u = await updatePhoto(rec.id, patch);
  if (u) { UI.refreshThumb(u); UI.renderQR(u); }
  pump();
}
onShareChange((id, rec) => { UI.renderQR(rec); });
async function refreshSlides() { UI.setSlides((await allPhotos()).filter(p => p.event === state.event)); }

// ---------- controls ----------
const first = () => players.list[0] || null;
UI.onAct('howto-close', () => UI.panel('howto', false));
UI.onAct('howto-open', () => UI.panel('howto', true, cfg.screen.howto === 'pinned' ? 0 : 12000));
UI.onAct('brush-open', (pl, h) => UI.openBrush(pl || first(), h));
UI.onAct('brush-close', () => UI.panel('brush', false));
// the hand that taps an option gets it, so left and right hands can draw in different colours
function setBrush(pl, h, key, v) {
  const owner = pl || UI.brushOwner || first(); if (!owner) return;
  const b = (h && h.brush) || (pl ? owner.brush : UI.brushHand?.brush || owner.brush);
  b[key] = v; UI.openBrush(owner, h && h.brush ? h : pl ? null : UI.brushHand); UI.poke('brush', 6000);
}
UI.onAct('size', (pl, h, el) => setBrush(pl, h, 'size', el.dataset.v));
UI.onAct('color', (pl, h, el) => setBrush(pl, h, 'color', el.dataset.v));
UI.onAct('brush', (pl, h, el) => setBrush(pl, h, 'type', el.dataset.v));
UI.onAct('drawer-open', () => UI.panel('drawer', true, 12000));
UI.onAct('drawer-close', () => UI.panel('drawer', false));
UI.onAct('pick', (pl, h, el) => {
  const target = pl || first(); if (!target) return;
  target.held = { id: el.dataset.v, side: h ? h.side : 0 }; UI.panel('drawer', false); sfx('pop');
  UI.say(target.personId === 'mouse' ? 'click to stick it' : '✊ make a fist to stick it');
});
UI.onAct('undo', pl => { if (!board.undo(pl && pl.personId !== 'mouse' ? pl.slot : null)) UI.say('nothing to undo'); });
let clearedT = 0;
UI.onAct('clear', () => {
  if (board.empty) return UI.say('already clean ✨');
  board.clear(); sfx('whoosh'); $('#cleared').classList.add('on');
  clearTimeout(clearedT); clearedT = setTimeout(() => $('#cleared').classList.remove('on'), 6000);
});
UI.onAct('restore', () => { board.restore(); $('#cleared').classList.remove('on'); UI.say('back again ✎'); });
UI.onAct('snap', () => snap());
UI.onAct('open-photo', (pl, h, el) => UI.openViewer(el.dataset.id));
UI.onAct('allpics', () => UI.openAllQR(state.session));
UI.onAct('viewer-close', () => UI.closeModal());
UI.onAct('allqr-close', () => UI.closeModal());
UI.onAct('viewer-delete', async () => { const id = UI.viewingId(); if (!id) return; await deletePhoto(id); photoDeleted(id); UI.closeModal(); UI.say('deleted'); });
UI.onAct('viewer-airdrop', async () => { try { UI.say(await shareFiles([UI.viewingId()])); } catch (e) { if (e.name !== 'AbortError') UI.say(e.message); } });
UI.onAct('viewer-save', async () => { const p = await getPhoto(UI.viewingId()); if (p) download(p.blob, `laipaizhao-${p.id}.jpg`); });
function photoDeleted(id) { UI.removeThumb(id); state.strip = state.strip.filter(x => x !== id); refreshSlides(); saveState(); }

// ---------- pause / continue ----------
async function pause(auto = false, quiet = false) {
  if (state.paused) return;
  state.paused = true; state.autoPaused = auto;
  players.list.forEach(p => p.hands.forEach(endStroke));
  tracker.stopCamera(); if (!quiet) UI.setModal('pause'); saveState(); dot();
}
async function resume() {
  if (!state.paused) return;
  if (state.camOn) {
    try { await tracker.startCamera(cfg.camera.deviceId); } catch (e) { UI.say('camera not back yet…'); return; }
  }
  UI.setModal(null); await countdown(3); state.paused = false; state.autoPaused = false;
  players.list.forEach(p => p.hands.forEach(resetHand)); dot();
}
const togglePause = () => (state.paused ? resume() : pause());

// ---------- scene: the photo booth or the projector visuals ----------
// B (or the host panel) flips between them. The booth pauses (camera off) while the visuals play,
// and the visuals stay loaded in the background, so their music link survives every switch.
const visFrame = $('#visuals'), visBack = $('#vis-back');
state.scene = 'booth';
let visHideT = 0;
function showVisBack() { visBack.classList.add('on'); clearTimeout(visHideT); visHideT = setTimeout(() => visBack.classList.remove('on'), 3000); }
visFrame.addEventListener('load', () => {
  const w = visFrame.contentWindow; // same origin, so the booth can listen to keys and the mouse inside it
  w.addEventListener('keydown', e => { if (e.key.toLowerCase() === 'b') { e.preventDefault(); setScene('booth'); } });
  w.addEventListener('mousemove', showVisBack);
});
visBack.addEventListener('click', () => setScene('booth'));
async function setScene(scene) {
  if (scene === state.scene) return boothEntered || scene !== 'booth' ? null : enterBooth();
  state.scene = scene;
  if (scene === 'visuals') {
    if (!visFrame.getAttribute('src')) visFrame.src = 'visuals/index.html';
    if (host.isOpen) host.escape();
    UI.closePanels(); state.visKeptPause = state.paused;
    if (!state.paused) await pause(false, true);
    document.body.classList.add('visuals'); visFrame.focus(); showVisBack();
  } else {
    document.body.classList.remove('visuals'); visBack.classList.remove('on'); window.focus(); cueFlash();
    if (!boothEntered) { state.paused = false; return enterBooth(); } // first time in the booth: no countdown needed
    if (state.visKeptPause) UI.setModal('pause'); else await resume();
  }
}

// the booth's camera and "continue where u left off?" wait until someone picks the booth
let boothEntered = false;
async function enterBooth() {
  if (boothEntered) return; boothEntered = true;
  await restore();
  try { const p = await navigator.permissions.query({ name: 'camera' }); if (p.state === 'granted') start(); } catch { /* ask on click */ }
}

// ---------- main menu ----------
const boothCue = $('#booth-cue');
let cueT = 0;
function cueFlash() { boothCue.classList.add('on'); clearTimeout(cueT); cueT = setTimeout(() => boothCue.classList.remove('on'), 3000); }
addEventListener('mousemove', () => { if (state.scene === 'booth' && !menuOpen()) cueFlash(); });
boothCue.addEventListener('click', () => setScene('visuals'));
const menuOpen = () => document.body.classList.contains('menu');
async function openMenu() {
  if (menuOpen()) return;
  if (host.isOpen) host.escape();
  UI.closePanels(); document.body.classList.add('menu');
  if (state.scene === 'booth' && boothEntered && !state.paused) { state.menuPaused = true; await pause(false, true); }
}
async function chooseScene(scene) {
  if (!menuOpen()) return;
  document.body.classList.remove('menu');
  if (scene === 'visuals') { state.menuPaused = false; return setScene('visuals'); }
  if (state.scene === 'visuals') return setScene('booth');
  if (!boothEntered) return enterBooth();
  if (state.menuPaused) { state.menuPaused = false; await resume(); }
  cueFlash();
}
document.querySelectorAll('#menu .card').forEach(b => b.addEventListener('click', () => chooseScene(b.dataset.scene)));
const toggleScene = () => setScene(state.scene === 'visuals' ? 'booth' : 'visuals');
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.camOn && !state.paused) pause(true);
  else if (!document.hidden && state.autoPaused) resume();
});
tracker.onEnded = () => { if (!state.paused) pause(true); };
setInterval(() => { if (state.autoPaused && !document.hidden) resume(); }, 3000); // camera unplugged → keep trying

// ---------- autosave + crash recovery ----------
async function saveState() {
  board.dirty = false;
  try { await kvSet('state', { items: board.items, session: state.session, strip: state.strip, event: state.event, savedAt: Date.now() }); } catch (e) { console.warn(e); }
}
setInterval(() => { if (board.dirty) saveState(); }, 5000);
addEventListener('pagehide', saveState);
async function restore() {
  const saved = await kvGet('state');
  if (!saved || Date.now() - saved.savedAt > 24 * 3600e3 || !((saved.items && saved.items.length) || (saved.strip && saved.strip.length))) return;
  $('#r-msg').textContent = `${saved.items.length} doodle${saved.items.length === 1 ? '' : 's'} and ${saved.strip.length} photo${saved.strip.length === 1 ? '' : 's'} from ${new Date(saved.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  UI.setModal('restore');
  const yes = async () => {
    clearInterval(t); UI.setModal(null); board.load(saved.items); state.session = saved.session || state.session;
    for (const id of saved.strip || []) { const p = await getPhoto(id); if (p) { state.strip.push(id); UI.addThumb(p, false); } }
  };
  const no = () => { clearInterval(t); UI.setModal(null); saveState(); };
  let n = 6; const t = setInterval(() => { n--; $('#r-count').textContent = `continuing in ${n}…`; if (n <= 0) yes(); }, 1000);
  $('#r-yes').onclick = yes; $('#r-no').onclick = no;
  restoreKeys = { y: yes, n: no };
}
let restoreKeys = null;

// ---------- camera start ----------
async function start() {
  if (state.starting || state.camOn) return; state.starting = true;
  $('#start').textContent = 'loading body + hand tracking…';
  try {
    await tracker.load(cfg.players.max);
    try { await tracker.startCamera(cfg.camera.deviceId); }
    catch (e) { if (cfg.camera.deviceId) { cfg.camera.deviceId = ''; saveConfig(); await tracker.startCamera(''); } else throw e; }
    const ml = mousePlayer(); if (ml) players.leave(ml); players.events.length = 0;
    state.camOn = true; document.body.classList.add('cam'); $('#start')?.remove(); setTimeout(() => tracker.measureLight(), 700);
    video.style.objectFit = fitMode(); applyView();
    UI.say(`📷 ${video.videoWidth}×${video.videoHeight} · raise a hand to join`);
    if (cfg.photos.ai) upscaler.ensure().catch(() => {});
  } catch (err) {
    console.error(err); $('#start').textContent = "camera didn't start · click to retry";
  } finally { state.starting = false; }
}
$('#start').addEventListener('click', start);
async function switchCamera(id) { if (!state.camOn) return; try { await tracker.startCamera(id); UI.say(`📷 ${video.videoWidth}×${video.videoHeight}`); } catch (e) { UI.say('that camera did not start'); } }
async function nextCamera() {
  const cs = await tracker.cameras(); if (!cs.length) return;
  const i = (cs.findIndex(c => c.deviceId === cfg.camera.deviceId) + 1) % cs.length;
  cfg.camera.deviceId = cs[i].deviceId; saveConfig(); await switchCamera(cs[i].deviceId); UI.say(`📷 ${cs[i].label || 'camera ' + (i + 1)}`);
}
function applyView() {
  document.body.classList.toggle('paper', cfg.camera.view === 'paper');
  $('#sticker-tab').style.display = cfg.drawing.stickers ? '' : 'none';
  if (cfg.screen.howto === 'pinned') UI.panel('howto', true); else if (cfg.screen.howto === 'off') UI.panel('howto', false);
  UI.renderBrush();
}
onConfig(() => { applyView(); if (tracker.status === 'ready') tracker.ensureSlots(cfg.players.max); if (cfg.photos.ai && state.camOn) upscaler.ensure().catch(() => {}); pump(); });

// ---------- host ----------
$('#slide').addEventListener('click', () => host.openGallery());
UI.onAct('gallery', () => host.openGallery());
const host = setupHost({
  cameras: () => tracker.cameras(), switchCamera, togglePause, toggleScene, openMenu, clear: () => UI.press($('#clear')),
  endPlayers: () => players.clearAll(), event: () => state.event, say: UI.say, photoDeleted,
  endDay: async () => { await saveState(); state.event = today() + '-' + newId(3); await kvSet('event', state.event); state.photosThisEvent = 0; freshStart(); refreshSlides(); UI.say('fresh event day ✨'); },
  health: () => ({ fps: tracker.fps, mode: tracker.mode, players: players.list.length, people: tracker.people.length, light: tracker.light, camOn: state.camOn,
    camera: state.camOn ? `${video.videoWidth}×${video.videoHeight} ${tracker.live ? 'live' : 'off'}` : 'not started', models: tracker.status,
    upscaler: cfg.photos.ai ? upscaler.status : 'off', photos: state.photosThisEvent, event: state.event, paused: state.paused }),
});
setInterval(() => { if (state.camOn && !state.paused) tracker.measureLight(); }, 2000);
function dot() {
  const d = $('#dot');
  d.className = state.paused || !sharingReady() ? 'off' : queue.pending > 0 || !navigator.onLine ? 'wait' : 'ok';
}
setInterval(dot, 2000);
$('#dot').addEventListener('click', togglePause);

addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input, select, textarea')) return;
  const k = e.key.toLowerCase();
  if (menuOpen()) { if (k === '1' || k === 'enter') chooseScene('booth'); else if (k === '2') chooseScene('visuals'); return; }
  if (restoreKeys && UI.ui.modal === 'restore' && restoreKeys[k]) { restoreKeys[k](); return; }
  if (k === 'escape') { if (host.isOpen) host.escape(); else UI.closeModal(); return; }
  if (k === ' ') { e.preventDefault(); togglePause(); }
  else if (k === 'h') host.toggle();
  else if (k === 'g') host.toggleGallery();
  else if (k === 'b') toggleScene();
  else if (k === 'm') openMenu();
  else if (host.isOpen) return;
  else if (k === 'c') UI.press($('#clear'));
  else if (k === 'u') board.undo(null);
  else if (k === 'p') snap();
  else if (k === 'v') { cfg.camera.view = cfg.camera.view === 'paper' ? 'camera' : 'paper'; saveConfig(); UI.say(cfg.camera.view === 'paper' ? "paper view · arm's reach on" : 'camera view'); }
  else if (k === 'n') nextCamera();
  else if (k === 'tab') { e.preventDefault(); players.clearAll(); UI.say('everyone out · raise a hand to join'); }
  else if (k === 'd') { state.debug = !state.debug; document.body.classList.toggle('debug', state.debug); }
});

// ---------- boot ----------
async function boot() {
  resize(); UI.renderStickers(); applyView();
  buildBrandSticker().then(() => { UI.renderStickers(); board.redraw(); });
  state.event = (await kvGet('event')) || today();
  if (!state.event.startsWith(today())) { state.event = today(); kvSet('event', state.event); }
  state.photosThisEvent = (await allPhotos()).filter(p => p.event === state.event).length;
  refreshSlides();
  players.join(0, 'mouse', performance.now()); players.events.length = 0; // mouse draws until the camera starts
  if (cfg.screen.howto !== 'off') UI.panel('howto', true, cfg.screen.howto === 'pinned' ? 0 : 10000);
  const skip = new URLSearchParams(location.search).get('scene'); // ?scene=booth or ?scene=visuals skips the menu
  if (skip === 'visuals') setScene('visuals'); else if (skip === 'booth' || new URLSearchParams(location.search).has('test')) enterBooth();
  else document.body.classList.add('menu');
  pump(); dot();
  requestAnimationFrame(frame);
}
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
if (new URLSearchParams(location.search).has('test')) window.__lpz = { board, players, tracker, feedHand, classify, state, snap, start, pause, resume, UI, cfg, saveConfig, upscaler };
boot();
