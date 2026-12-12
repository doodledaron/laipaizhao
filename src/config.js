// Every setting the host can change, its default, and how the host panel shows it.
// Saved on this laptop (localStorage) and exportable as a file.

export const SCHEMA = [
  { id: 'camera', name: 'Camera', fields: [
    { k: 'deviceId', label: 'Camera', type: 'camera', def: '' },
    { k: 'view', label: 'Background', type: 'select', def: 'camera', options: [['camera', 'show the camera'], ['paper', 'hide the camera (plain paper)']] },
    { k: 'fit', label: 'Fit', type: 'select', def: 'auto', options: [['auto', 'auto'], ['cover', 'fill the screen'], ['contain', 'show the whole picture']] },
    { k: 'reach', label: "Arm's reach box (paper view), shoulder widths", type: 'number', def: 3, min: 1.6, max: 5, step: 0.2 },
  ] },
  { id: 'players', name: 'Players', fields: [
    { k: 'max', label: 'Max players at once (1 = take turns)', type: 'number', def: 3, min: 1, max: 6, step: 1 },
    { k: 'claimHold', label: 'Raise a hand to join (ms)', type: 'number', def: 500, min: 200, max: 3000, step: 100 },
    { k: 'turnHold', label: 'Raise a hand to take over a resting player (ms)', type: 'number', def: 1500, min: 500, max: 5000, step: 100 },
    { k: 'lost', label: 'Player out of view before the slot frees (ms)', type: 'number', def: 2000, min: 500, max: 10000, step: 250 },
    { k: 'idleAttract', label: 'Nobody in view → idle screen (ms)', type: 'number', def: 3000, min: 1000, max: 30000, step: 500 },
    { k: 'idleReset', label: 'Nobody in view → clear and start fresh (s)', type: 'number', def: 60, min: 10, max: 600, step: 5 },
    { k: 'minFps', label: 'Stop letting new players in below this fps', type: 'number', def: 22, min: 10, max: 30, step: 1 },
  ] },
  { id: 'gestures', name: 'Gestures', fields: [
    { k: 'dwell', label: 'Hover to press a button (ms)', type: 'number', def: 600, min: 300, max: 2000, step: 50 },
    { k: 'dwellDanger', label: 'Hover to press clear or delete (ms)', type: 'number', def: 1500, min: 800, max: 4000, step: 100 },
    { k: 'stable', label: 'Frames a hand shape must hold before it counts', type: 'number', def: 4, min: 2, max: 10, step: 1 },
    { k: 'thumbHold', label: 'Thumbs-up / snap button hold (ms)', type: 'number', def: 1000, min: 400, max: 3000, step: 100 },
    { k: 'eraser', label: 'Eraser size', type: 'number', def: 70, min: 30, max: 160, step: 5 },
    { k: 'placeHold', label: 'Hold still to stamp a sticker (ms)', type: 'number', def: 800, min: 300, max: 2500, step: 50 },
  ] },
  { id: 'drawing', name: 'Drawing', fields: [
    { k: 'brush', label: 'Default brush', type: 'select', def: 'crayon', options: [['crayon', 'crayon'], ['marker', 'marker'], ['glow', 'glow'], ['rainbow', 'rainbow']] },
    { k: 'size', label: 'Default size', type: 'select', def: 'M', options: [['S', 'S'], ['M', 'M'], ['L', 'L'], ['XL', 'XL']] },
    { k: 'brushes', label: 'Brushes guests can pick', type: 'multi', def: ['crayon', 'marker', 'glow', 'rainbow'], options: [['crayon', 'crayon'], ['marker', 'marker'], ['glow', 'glow'], ['rainbow', 'rainbow']] },
    { k: 'stickers', label: 'Sticker drawer', type: 'bool', def: true },
  ] },
  { id: 'photos', name: 'Photos', fields: [
    { k: 'mode', label: 'Snap mode', type: 'select', def: 'single', options: [['single', 'single shot'], ['burst', '4-shot burst + grid']] },
    { k: 'countdown', label: 'Countdown (s)', type: 'number', def: 3, min: 1, max: 5, step: 1 },
    { k: 'frame', label: 'Frame', type: 'select', def: 'subtle', options: [['none', 'none'], ['subtle', 'subtle'], ['event', 'subtle + event name']] },
    { k: 'eventName', label: 'Event name (for the event frame)', type: 'text', def: '' },
    { k: 'ai', label: 'AI upscale (2x, runs in the background)', type: 'bool', def: true },
  ] },
  { id: 'sharing', name: 'Sharing', fields: [
    { k: 'endpoint', label: 'Apps Script web app URL (see apps-script/README.md)', type: 'text', def: '' },
    { k: 'key', label: 'Upload key (same as KEY in the Apps Script)', type: 'text', def: '' },
    { k: 'upload', label: 'Upload photos to Google Drive', type: 'bool', def: true },
    { k: 'airdrop', label: 'Show "AirDrop / share" button (mouse only)', type: 'bool', def: true },
  ] },
  { id: 'screen', name: 'Screen', fields: [
    { k: 'howto', label: 'How-to card', type: 'select', def: 'auto', options: [['auto', 'opens for each new player'], ['pinned', 'always open'], ['off', 'off (tab only)']] },
    { k: 'galleryAttract', label: 'Slideshow of photos on the attract screen', type: 'bool', def: true },
    { k: 'sounds', label: 'Sounds', type: 'bool', def: true },
    { k: 'pin', label: 'Host panel PIN (blank = none)', type: 'text', def: '' },
  ] },
];

const KEY = 'laipaizhao.settings.v1';

function defaults() {
  const o = {};
  for (const s of SCHEMA) { o[s.id] = {}; for (const f of s.fields) o[s.id][f.k] = structuredClone(f.def); }
  return o;
}

function merge(base, saved) {
  for (const s in base) if (saved && saved[s]) for (const k in base[s]) if (k in saved[s]) base[s][k] = saved[s][k];
  return base;
}

export const cfg = merge(defaults(), (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } })());

// local-config.json (next to index.html, not in git) fills in settings left blank in this browser,
// e.g. the sharing link, so Chrome, Dia or any browser on this laptop all get it
const local = await fetch('local-config.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
if (local) for (const s in cfg) if (local[s]) for (const k in cfg[s]) if (k in local[s] && (cfg[s][k] === '' || cfg[s][k] == null)) cfg[s][k] = local[s][k];

const listeners = new Set();
export const onConfig = fn => listeners.add(fn);
export function saveConfig() {
  localStorage.setItem(KEY, JSON.stringify(cfg));
  listeners.forEach(fn => fn(cfg));
}
export function resetConfig() { Object.assign(cfg, defaults()); saveConfig(); }
export function importConfig(obj) { merge(cfg, obj); saveConfig(); }
