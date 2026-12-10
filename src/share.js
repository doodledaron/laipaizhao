// Getting photos to guests' phones.
// Each photo is saved on the laptop first, then uploaded to a Google Drive folder through a small
// Apps Script web app (apps-script/laipaizhao.gs). The guest scans a QR code that opens the
// Drive link, where they can save it or share it to WhatsApp, AirDrop, Instagram and so on.
// No Wi-Fi? Uploads wait in a queue and retry every 30 s.

import { cfg } from './config.js';
import { allPhotos, updatePhoto, getPhoto } from './store.js';

const listeners = new Set();
export const onShareChange = fn => listeners.add(fn);
const emit = (id, p) => listeners.forEach(fn => fn(id, p));

export const sharingReady = () => !!(cfg.sharing.endpoint && cfg.sharing.upload);

const b64 = blob => new Promise(r => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(blob); });

let busy = false;
export const queue = { pending: 0, last: '', online: navigator.onLine };

export async function pump() {
  if (busy) return; busy = true;
  try {
    const list = (await allPhotos()).filter(p => p.status === 'pending').reverse(); // oldest first
    queue.pending = list.length;
    if (!sharingReady() || !navigator.onLine) { queue.last = !sharingReady() ? 'sharing not set up' : 'offline'; return; }
    for (const p of list) {
      try {
        const res = await fetch(cfg.sharing.endpoint, { method: 'POST', body: JSON.stringify({
          action: 'upload', key: cfg.sharing.key, event: p.event, session: p.session, name: `laipaizhao-${p.session}-${p.id}.jpg`, mime: 'image/jpeg', data: await b64(p.blob) }) });
        const j = await res.json();
        if (!j.ok) throw new Error(j.error || 'upload failed');
        const u = await updatePhoto(p.id, { status: 'uploaded', fileUrl: j.fileUrl, folderUrl: j.folderUrl, fileId: j.fileId });
        queue.pending--; queue.last = 'sent ' + new Date().toLocaleTimeString();
        emit(p.id, u);
      } catch (e) {
        const u = await updatePhoto(p.id, { tries: (p.tries || 0) + 1 });
        // "Failed to fetch" from Apps Script almost always means the web app isn't open to "Anyone"
        queue.last = 'retrying: ' + (/fetch|JSON|Unexpected token/i.test(e.message) ? "can't reach the upload link (Apps Script → Deploy → Who has access: Anyone)" : e.message);
        emit(p.id, u);
        break; // try again on the next tick
      }
    }
  } finally { busy = false; }
}
setInterval(pump, 30000);
addEventListener('online', () => { queue.online = true; pump(); });
addEventListener('offline', () => { queue.online = false; });

export async function sessionFolderUrl(session) {
  const ps = (await allPhotos()).filter(p => p.session === session && p.folderUrl);
  return ps.length ? ps[0].folderUrl : null;
}

// QR as an SVG string (qrcode-generator is loaded as a classic script → window.qrcode)
export function qrSvg(text) {
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
}

// The Mac's own share sheet (AirDrop, Messages, …). Browsers only allow this from a real click.
export async function shareFiles(ids) {
  const files = [];
  for (const id of ids) { const p = await getPhoto(id); if (p) files.push(new File([p.blob], `laipaizhao-${p.id}.jpg`, { type: 'image/jpeg' })); }
  if (!files.length) return 'nothing to share';
  if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, title: 'laipaizhao!' }); return 'shared'; }
  files.forEach(f => download(f, f.name));
  return 'this browser has no share sheet, saved to Downloads instead';
}
export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// ---------- tiny zip writer (store only, no compression: photos are already JPEG) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
export async function zip(entries) { // [{ name, blob }]
  const parts = [], central = []; let off = 0;
  for (const e of entries) {
    const data = new Uint8Array(await e.blob.arrayBuffer()), name = new TextEncoder().encode(e.name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(h, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(c, name);
    off += 30 + name.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.byteLength, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, size, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
