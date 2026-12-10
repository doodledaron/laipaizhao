// Host panel (H key, or hold the top-left corner for 2 s) and the photo gallery (G key).
// Mouse/keyboard only: guests never see or touch this.

import { SCHEMA, cfg, saveConfig, resetConfig, importConfig } from './config.js';
import { allPhotos, deletePhoto } from './store.js';
import { zip, download, shareFiles, queue, pump } from './share.js';

const css = `
#host, #gallery { position: fixed; inset: 0; z-index: 20; background: rgba(20,24,60,.55); display: none; font: 14px/1.4 system-ui, sans-serif; color: #1F35B3; cursor: default; }
#host.on, #gallery.on { display: block; }
#host .box, #gallery .box { position: absolute; inset: 3vh 3vw; background: #F7EFDF; overflow: auto; padding: 18px 22px; display: grid; grid-template-columns: 1fr 320px; gap: 22px; }
#gallery .box { display: block; }
#host h2, #gallery h2 { font: 400 30px "Varesco", sans-serif; margin: 0 0 8px; } #host h2 b { font-family: Cheesay; font-weight: 400; color: #E4566A; }
#host h3 { margin: 18px 0 6px; font-size: 13px; text-transform: uppercase; letter-spacing: .06em; opacity: .75; }
#host .f { display: grid; grid-template-columns: 1fr 230px; gap: 10px; align-items: center; padding: 5px 0; border-bottom: 1px solid rgba(31,53,179,.1); }
#host input[type=text], #host input[type=number], #host select { width: 100%; font: inherit; padding: 5px 7px; border: 1px solid rgba(31,53,179,.35); background: #fff; color: inherit; }
#host .multi label { margin-right: 10px; white-space: nowrap; }
#host .act { display: flex; flex-direction: column; gap: 8px; }
#host button, #gallery button { font: inherit; padding: 8px 10px; background: #1F35B3; color: #F7EFDF; border: 0; cursor: pointer; text-align: left; }
#host button.ghost, #gallery button.ghost { background: transparent; color: #1F35B3; outline: 1px solid #1F35B3; }
#host button.warn { background: #E4566A; }
#host .health { background: #fff; padding: 10px 12px; font: 12px/1.6 ui-monospace, monospace; white-space: pre-wrap; }
#host .close, #gallery .close { position: absolute; top: 12px; right: 14px; }
#gallery .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; margin-top: 12px; }
#gallery .ph { background: #fff; padding: 6px; } #gallery .ph img { width: 100%; display: block; cursor: zoom-in; }
#gallery .ph div { display: flex; gap: 6px; margin-top: 6px; font-size: 12px; align-items: center; } #gallery .ph div button { padding: 4px 6px; font-size: 12px; }
#gallery .bar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
#gallery .big { position: fixed; inset: 0; background: rgba(0,0,0,.8); display: none; align-items: center; justify-content: center; z-index: 21; } #gallery .big img { max-width: 92vw; max-height: 92vh; }
`;

export function setupHost(api) {
  const st = document.createElement('style'); st.textContent = css; document.head.append(st);
  const root = document.getElementById('host-root');
  root.innerHTML = `<div id="host"><div class="box"><div><button class="ghost close" data-h="close">close (Esc)</button>
    <h2>laipaizhao<b>!</b> host panel</h2><div id="h-form"></div></div>
    <div><h3>live</h3><div class="health" id="h-health"></div><h3>actions</h3><div class="act">
      <button data-h="visuals">switch to visuals / booth (B)</button>
      <button data-h="pause">pause / continue (Space)</button>
      <button data-h="gallery">open gallery (G)</button>
      <button data-h="clear" class="warn">clear the drawing</button>
      <button data-h="players" class="ghost">end all players (Tab)</button>
      <button data-h="test" class="ghost">test upload link</button>
      <button data-h="retry" class="ghost">send waiting photos now</button>
      <button data-h="zip" class="ghost">download this event's photos (.zip)</button>
      <button data-h="endday" class="warn">end event day (start a fresh gallery)</button>
      <button data-h="export" class="ghost">export settings</button>
      <button data-h="import" class="ghost">import settings</button>
      <button data-h="reset" class="ghost">reset settings to default</button>
      <input type="file" id="h-file" accept="application/json" hidden>
    </div><h3>keys</h3><div class="health">Space pause · H host · G gallery · C clear · U undo · P snap
V camera/paper · N next camera · Tab end players · D debug · Esc close</div></div></div></div>
  <div id="gallery"><div class="box"><button class="ghost close" data-g="close">close (Esc)</button><h2>gallery</h2>
    <div class="bar"><span id="g-count"></span><button data-g="zip">download all (.zip)</button><button class="ghost" data-g="all">show every event</button></div>
    <div class="grid" id="g-grid"></div><div class="big" id="g-big"><img alt=""></div></div></div>`;
  const host = root.querySelector('#host'), gal = root.querySelector('#gallery');

  function buildForm() {
    root.querySelector('#h-form').innerHTML = SCHEMA.map(s => `<h3>${s.name}</h3>` + s.fields.map(f => {
      const v = cfg[s.id][f.k], name = `${s.id}.${f.k}`;
      let input;
      if (f.type === 'bool') input = `<input type="checkbox" name="${name}" ${v ? 'checked' : ''}>`;
      else if (f.type === 'select') input = `<select name="${name}">${f.options.map(([o, l]) => `<option value="${o}" ${o === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
      else if (f.type === 'multi') input = `<div class="multi">${f.options.map(([o, l]) => `<label><input type="checkbox" data-multi="${name}" value="${o}" ${v.includes(o) ? 'checked' : ''}> ${l}</label>`).join('')}</div>`;
      else if (f.type === 'camera') input = `<select name="${name}" id="h-cam"><option value="">default camera</option></select>`;
      else input = `<input type="${f.type === 'number' ? 'number' : 'text'}" name="${name}" value="${String(v).replace(/"/g, '&quot;')}" ${f.min != null ? `min="${f.min}" max="${f.max}" step="${f.step}"` : ''}>`;
      return `<div class="f"><span>${f.label}</span>${input}</div>`;
    }).join('')).join('');
    api.cameras().then(cs => {
      const sel = root.querySelector('#h-cam'); if (!sel) return;
      sel.innerHTML = '<option value="">default camera</option>' + cs.map(c => `<option value="${c.deviceId}" ${c.deviceId === cfg.camera.deviceId ? 'selected' : ''}>${c.label || 'camera'}</option>`).join('');
    });
  }
  root.querySelector('#h-form').addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.multi) {
      const [s, k] = t.dataset.multi.split('.');
      cfg[s][k] = [...root.querySelectorAll(`[data-multi="${t.dataset.multi}"]:checked`)].map(i => i.value);
    } else {
      const [s, k] = t.name.split('.'), f = SCHEMA.find(x => x.id === s).fields.find(x => x.k === k);
      cfg[s][k] = f.type === 'bool' ? t.checked : f.type === 'number' ? Math.min(f.max, Math.max(f.min, Number(t.value))) : t.value;
    }
    saveConfig();
    if (t.name === 'camera.deviceId') api.switchCamera(t.value);
  });

  const health = root.querySelector('#h-health');
  let healthT = 0;
  async function renderHealth() {
    const h = api.health(), est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null;
    const light = h.light, lightWord = !h.camOn ? 'camera off' : light < 25 ? 'too dark: add a lamp facing guests' : light < 40 ? 'dim: a lamp helps' : 'good';
    health.textContent = [
      `tracking   ${h.fps} fps (${h.fps >= cfg.players.minFps ? 'ok' : 'slow: new players wait'})`,
      `mode       ${h.mode}`,
      `players    ${h.players} of max ${cfg.players.max} · people in view ${h.people}`,
      `light      ${light}% · ${lightWord}`,
      `camera     ${h.camera}`,
      `models     ${h.models} · upscaler ${h.upscaler}`,
      `internet   ${navigator.onLine ? 'online' : 'offline'}`,
      `uploads    ${cfg.sharing.endpoint ? `${queue.pending} waiting · ${queue.last || '—'}` : 'not set up (Sharing → Apps Script URL)'}`,
      `photos     ${h.photos} this event · event ${h.event}`,
      `storage    ${est ? Math.round(est.usage / 1e6) + ' MB used of ' + Math.round(est.quota / 1e9) + ' GB' : '—'}`,
      `paused     ${h.paused ? 'yes' : 'no'}`,
    ].join('\n');
  }

  function open() {
    if (cfg.screen.pin && prompt('host PIN') !== cfg.screen.pin) return;
    buildForm(); host.classList.add('on'); renderHealth(); healthT = setInterval(renderHealth, 1000);
  }
  function close() { host.classList.remove('on'); clearInterval(healthT); }

  host.addEventListener('click', async e => {
    const b = e.target.closest('[data-h]'); if (!b) return;
    const a = b.dataset.h;
    if (a === 'close') close();
    else if (a === 'visuals') api.toggleScene();
    else if (a === 'pause') api.togglePause();
    else if (a === 'gallery') { close(); openGallery(); }
    else if (a === 'clear') api.clear();
    else if (a === 'players') api.endPlayers();
    else if (a === 'test') {
      if (!cfg.sharing.endpoint) return alert('Paste the Apps Script web app URL first.');
      try { const j = await (await fetch(cfg.sharing.endpoint)).json(); alert(j.ok ? 'Upload link works ✓' : 'Link answered, but not ok: ' + JSON.stringify(j)); }
      catch (err) { alert('Could not reach the link (' + err.message + ').\n\nIn Apps Script: Deploy → Manage deployments → edit → Who has access: Anyone → Version: New version → Deploy. The link stays the same.'); }
    }
    else if (a === 'retry') pump();
    else if (a === 'zip') zipEvent(false);
    else if (a === 'endday') { if (confirm('End this event day? Photos stay saved; the screen and gallery start fresh.')) api.endDay(); }
    else if (a === 'export') download(new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' }), 'laipaizhao-settings.json');
    else if (a === 'import') root.querySelector('#h-file').click();
    else if (a === 'reset') { if (confirm('Reset every setting to its default?')) { resetConfig(); buildForm(); } }
  });
  root.querySelector('#h-file').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try { importConfig(JSON.parse(await f.text())); buildForm(); alert('Settings imported ✓'); } catch { alert('That file is not a settings file.'); }
  });

  // ---------- gallery ----------
  let showAll = false;
  async function renderGallery() {
    const ev = api.event(), ps = (await allPhotos()).filter(p => showAll || p.event === ev);
    root.querySelector('#g-count').textContent = `${ps.length} photos ${showAll ? '(all events)' : 'this event'}`;
    root.querySelector('#g-grid').innerHTML = '';
    for (const p of ps) {
      const d = document.createElement('div'); d.className = 'ph';
      const url = URL.createObjectURL(p.thumb);
      d.innerHTML = `<img src="${url}" alt=""><div><span>${new Date(p.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${p.status === 'uploaded' ? 'sent ✓' : p.status}</span>
        <button data-g="share" data-id="${p.id}">AirDrop</button><button data-g="save" data-id="${p.id}" class="ghost">save</button><button data-g="del" data-id="${p.id}" class="ghost">delete</button></div>`;
      d.querySelector('img').onclick = () => { const big = root.querySelector('#g-big'); big.querySelector('img').src = URL.createObjectURL(p.blob); big.style.display = 'flex'; };
      root.querySelector('#g-grid').append(d);
    }
  }
  root.querySelector('#g-big').onclick = e => (e.currentTarget.style.display = 'none');
  function openGallery() { gal.classList.add('on'); renderGallery(); }
  function closeGallery() { gal.classList.remove('on'); }
  async function zipEvent(all) {
    const ev = api.event(), ps = (await allPhotos()).filter(p => all || p.event === ev);
    if (!ps.length) return alert('No photos yet.');
    download(await zip(ps.map(p => ({ name: `laipaizhao-${new Date(p.createdAt).toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${p.id}.jpg`, blob: p.blob }))), `laipaizhao-${all ? 'all' : ev}.zip`);
  }
  gal.addEventListener('click', async e => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    const a = b.dataset.g, id = b.dataset.id;
    if (a === 'close') closeGallery();
    else if (a === 'zip') zipEvent(showAll);
    else if (a === 'all') { showAll = !showAll; b.textContent = showAll ? 'show this event only' : 'show every event'; renderGallery(); }
    else if (a === 'share') { try { api.say(await shareFiles([id])); } catch (err) { if (err.name !== 'AbortError') alert(err.message); } }
    else if (a === 'save') { const p = (await allPhotos()).find(x => x.id === id); if (p) download(p.blob, `laipaizhao-${p.id}.jpg`); }
    else if (a === 'del') { if (confirm('Delete this photo from the booth? (A copy already sent to Drive stays there.)')) { await deletePhoto(id); api.photoDeleted(id); renderGallery(); } }
  });

  // hold the top-left corner with the mouse for 2 s
  let cornerT = 0;
  addEventListener('pointerdown', e => { if (e.clientX < 40 && e.clientY < 40) cornerT = setTimeout(open, 2000); });
  addEventListener('pointerup', () => clearTimeout(cornerT));

  return {
    open, close, openGallery, closeGallery,
    get isOpen() { return host.classList.contains('on') || gal.classList.contains('on'); },
    escape() { if (gal.classList.contains('on')) closeGallery(); else close(); },
    toggleGallery() { gal.classList.contains('on') ? closeGallery() : openGallery(); },
    toggle() { host.classList.contains('on') ? close() : open(); },
  };
}
