// On-screen controls. Every control is pressed the same way: hover a hand over it and hold
// still while a pink bar fills (dwell). The mouse can click everything too.

import { cfg } from './config.js';
import { COLORS, SIZES, STICKERS } from './board.js';
import { getPhoto } from './store.js';
import { qrSvg, sharingReady, sessionFolderUrl } from './share.js';

const $ = s => document.querySelector(s);
const actions = {};                       // data-act name → fn(player, hand, el)
export const onAct = (name, fn) => (actions[name] = fn);
export function press(el, player = null, hand = null) {
  const fn = actions[el.dataset.act]; if (!fn) return;
  el.classList.remove('pressed'); void el.offsetWidth; el.classList.add('pressed');
  fn(player, hand, el);
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  press(el, ui.mousePlayer ? ui.mousePlayer() : null, null);
});

export const ui = {
  mousePlayer: null,
  modal: null,                // 'viewer' | 'allqr' | 'pause' | 'restore' | null
  holdMs(el) {
    const h = el.dataset.hold;
    return h === 'danger' ? cfg.gestures.dwellDanger : h === 'snap' ? cfg.gestures.thumbHold : h === 'quick' ? 350 : cfg.gestures.dwell;
  },
};

// ---------- dwell engine ----------
let touched = new Set(), progress = new Map();
export function dwellFrameStart() { touched = new Set(); }
export function dwellFrameEnd() {
  for (const [el] of progress) if (!touched.has(el)) { el.style.setProperty('--p', 0); el.classList.remove('hot'); progress.delete(el); }
}
const visible = el => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
export function controlAt(x, y) {
  const t = document.elementFromPoint(x, y);
  return t ? t.closest('[data-dwell]') : null;
}
export function zoneAt(x, y) {
  const t = document.elementFromPoint(x, y);
  return !!(t && t.closest('.zone, .modal.on'));
}
// call each frame for each hand that can press things; returns progress 0..1 (or 0)
export function dwell(hand, x, y, dt, player) {
  const el = controlAt(x, y);
  if (!el || !visible(el) || el.disabled) { hand.dwellEl = null; hand.dwellT = 0; hand.dwellDone = null; return 0; }
  if (el !== hand.dwellEl) { hand.dwellEl = el; hand.dwellT = 0; hand.dwellDone = null; }
  touched.add(el);
  if (hand.dwellDone === el) return 0;      // already pressed: move off and back to press again
  hand.dwellT += dt;
  const p = Math.min(1, hand.dwellT / ui.holdMs(el));
  const q = Math.max(p, progress.get(el) || 0);
  progress.set(el, q); el.style.setProperty('--p', q.toFixed(3)); el.classList.toggle('hot', el.dataset.hold === 'danger' && q > 0.6);
  if (p >= 1) { hand.dwellDone = el; hand.dwellT = 0; progress.set(el, 0); el.style.setProperty('--p', 0); press(el, player, hand); }
  return p;
}

// ---------- status note (top right) ----------
let noteT = 0;
export function say(text, ms = 2600) {
  const s = $('#status'); s.textContent = text; s.classList.add('on');
  clearTimeout(noteT); noteT = setTimeout(() => s.classList.remove('on'), ms);
}

// ---------- panels ----------
const timers = {};
export function panel(id, on, autoCloseMs) {
  const el = $('#' + id); el.classList.toggle('on', on);
  const tab = { howto: '#howto-tab', brush: '#brush-tab', drawer: '#sticker-tab' }[id];
  if (tab) $(tab).classList.toggle('off', on);
  clearTimeout(timers[id]);
  if (on && id !== 'howto' && isOpen('howto')) panel('howto', false); // the how-to card folds away to make room
  if (on && autoCloseMs) timers[id] = setTimeout(() => panel(id, false), autoCloseMs);
}
export const isOpen = id => $('#' + id).classList.contains('on');
export function closePanels() { ['brush', 'drawer'].forEach(id => panel(id, false)); if (cfg.screen.howto !== 'pinned') panel('howto', false); }
export function poke(id, ms) { if (isOpen(id)) panel(id, true, ms); } // keep a panel open while someone uses it

// brush panel: shows the brush of the last hand that used it (each hand has its own)
export let brushOwner = null, brushHand = null;
export function openBrush(player, hand = null) { brushOwner = player; brushHand = hand && hand.brush ? hand : null; renderBrush(); panel('brush', true, 6000); }
export function renderBrush() {
  const b = brushHand ? brushHand.brush : brushOwner ? brushOwner.brush : { size: cfg.drawing.size, color: COLORS[0].c, type: cfg.drawing.brush };
  const who = $('#brush-who'); if (who) who.innerHTML = `${brushOwner ? brushOwner.name + ' · ' : ''}tap with the hand you want to colour ✋ <span class="dot" style="background:${b.color}"></span>`;
  $('#sizes').innerHTML = Object.keys(SIZES).map(k => `<button class="opt ${b.size === k ? 'sel' : ''}" data-dwell data-act="size" data-v="${k}"><span class="dot" style="width:${1 + SIZES[k] * 1.1}vh;height:${1 + SIZES[k] * 1.1}vh"></span>&nbsp;${k}</button>`).join('');
  $('#colors').innerHTML = COLORS.map(c => `<button class="opt swatch ${b.color === c.c ? 'sel' : ''}" data-dwell data-act="color" data-v="${c.c}" title="${c.name}"><span style="background:${c.c}"></span></button>`).join('');
  $('#brushes').innerHTML = cfg.drawing.brushes.map(k => `<button class="opt ${b.type === k ? 'sel' : ''}" data-dwell data-act="brush" data-v="${k}">${k}</button>`).join('');
}

export function renderStickers() {
  $('#sticker-grid').innerHTML = STICKERS.map(s => `<button class="stk" data-dwell data-act="pick" data-v="${s.id}">${s.src ? `<img src="${s.src}" alt="">` : `<span class="w" style="font-family:${s.font};color:${s.color}">${s.word}</span>`}</button>`).join('');
}

// ---------- photo strip ----------
export async function addThumb(rec, animate = true) {
  const t = document.createElement('button');
  t.className = 'th' + (animate ? ' new' : ''); t.dataset.dwell = ''; t.dataset.act = 'open-photo'; t.dataset.id = rec.id;
  const img = document.createElement('img'); img.src = URL.createObjectURL(rec.thumb); t.append(img);
  $('#thumbs').append(t);
  while ($('#thumbs').children.length > 8) $('#thumbs').firstElementChild.remove();
  $('#strip').classList.add('on');
}
export function removeThumb(id) { const t = $(`#thumbs [data-id="${id}"]`); if (t) t.remove(); if (!$('#thumbs').children.length) $('#strip').classList.remove('on'); }
export function clearStrip() { $('#thumbs').innerHTML = ''; $('#strip').classList.remove('on'); }
export function refreshThumb(rec) { const t = $(`#thumbs [data-id="${rec.id}"] img`); if (t) t.src = URL.createObjectURL(rec.thumb); }

// ---------- viewer: one photo, big, with its QR ----------
let viewing = null, viewerT = 0;
export const viewingId = () => viewing;
export function setModal(name) {
  ui.modal = name;
  ['viewer', 'allqr', 'pause', 'restore'].forEach(m => $('#' + m).classList.toggle('on', m === name));
  document.body.classList.toggle('modal-open', !!name);
}
export async function openViewer(id) {
  const p = await getPhoto(id); if (!p) return;
  viewing = id; $('#v-img').src = URL.createObjectURL(p.blob);
  $('#v-airdrop').style.display = cfg.sharing.airdrop ? '' : 'none';
  setModal('viewer'); renderQR(p);
  clearTimeout(viewerT); viewerT = setTimeout(() => ui.modal === 'viewer' && closeModal(), 60000);
}
export function closeModal() { viewing = null; setModal(null); }
export function renderQR(p) {
  if (!p || p.id !== viewing) return;
  const box = $('#v-qr'), msg = $('#v-msg');
  if (p.status === 'uploaded' && p.fileUrl) {
    box.innerHTML = qrSvg(p.fileUrl);
    msg.innerHTML = '<b>scan with ur phone camera</b><br>then save it, or share to WhatsApp, AirDrop, IG…';
  } else if (p.status === 'processing') {
    box.innerHTML = '<span class="wait">making it extra sharp… ✨</span>'; msg.textContent = 'a few seconds';
  } else if (!sharingReady()) {
    box.innerHTML = '<span>📱 sharing isn\'t set up</span>'; msg.textContent = 'ask the host to AirDrop or send it to u';
  } else if (!navigator.onLine) {
    box.innerHTML = '<span>no wi-fi right now 📡</span>'; msg.textContent = 'ur pic is saved · it sends by itself when wi-fi is back, come back in a bit or ask the host to AirDrop it';
  } else if (p.tries > 0) {
    box.innerHTML = '<span>couldn\'t send it yet 🔁</span>'; msg.textContent = 'ur pic is saved and the booth keeps trying · or ask the host to AirDrop it';
  } else {
    box.innerHTML = '<span class="wait">sending to ur phone… 📤</span>'; msg.textContent = 'almost there';
  }
}
export async function openAllQR(session) {
  setModal('allqr');
  const url = await sessionFolderUrl(session), box = $('#a-qr'), msg = $('#a-msg');
  if (url) { box.innerHTML = qrSvg(url); msg.innerHTML = '<b>scan for every pic from this visit</b><br>new pics show up there too'; }
  else { box.innerHTML = '<span class="wait">sending… 📤</span>'; msg.textContent = sharingReady() ? 'ur pics are still sending, try again in a moment' : 'sharing isn\'t set up, ask the host'; }
}

// ---------- attract screen slideshow ----------
let slides = [], slideI = 0, slideT = 0;
export function setSlides(recs) { slides = recs.slice(0, 12); }
export function attract(on) {
  $('#attract').classList.toggle('on', on);
  $('#maxp').textContent = cfg.players.max;
  if (on && !slideT && cfg.screen.galleryAttract) {
    const next = () => {
      const im = $('#slide');
      if (!slides.length) { im.classList.remove('on'); return; }
      const r = slides[slideI++ % slides.length]; im.src = URL.createObjectURL(r.thumb);
      im.classList.remove('on'); void im.offsetWidth; im.classList.add('on');
    };
    next(); slideT = setInterval(next, 4000);
  } else if (!on && slideT) { clearInterval(slideT); slideT = 0; $('#slide').classList.remove('on'); }
}
