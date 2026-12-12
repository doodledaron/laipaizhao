// Camera + body + hand tracking, fully offline (MediaPipe files live in vendor/ and models/).
// 1) the pose model finds everyone in view and gives them steady ids
// 2) for each player, a 256px close-up of each wrist is cut out (hands are tiny at projector distance)
// 3) one gesture model per player slot reads the hand shape in those close-ups

const MP = new URL('../vendor/mediapipe/', import.meta.url).href;
const MODELS = new URL('../models/', import.meta.url).href;
const vis = p => (p.visibility === undefined ? 1 : p.visibility);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// finger is straight if its tip is clearly further from the wrist than its middle joint
const ext = (lm, tip, pip) => dist(lm[tip], lm[0]) > dist(lm[pip], lm[0]) * 1.15;
export function classify(lm, cat) {
  const name = cat ? cat.categoryName : 'None', score = cat ? cat.score : 0;
  if (name === 'Thumb_Up' && score > 0.55) return 'thumb';
  const idx = ext(lm, 8, 6), mid = ext(lm, 12, 10), ring = ext(lm, 16, 14), pinky = ext(lm, 20, 18);
  if ((idx && mid && ring && pinky) || (name === 'Open_Palm' && score > 0.6)) return 'palm';
  if ((idx && !mid && !ring && !pinky) || (name === 'Pointing_Up' && score > 0.6)) return 'point';
  if ((!idx && !mid && !ring && !pinky) || (name === 'Closed_Fist' && score > 0.6)) return 'fist';
  return 'none';
}

export class Tracker {
  constructor(video) {
    this.video = video; this.pose = null; this.full = null; this.recs = []; this.lib = null; this.files = null;
    this.people = []; this.nextId = 1; this.fps = 0; this.frames = 0; this.fpsT = performance.now(); this.lastVT = -1;
    this.mode = '—'; this.tiles = []; this.status = 'not loaded'; this.ts = 0;
    this.light = 0; this.lc = document.createElement('canvas'); this.lc.width = 32; this.lc.height = 18;
  }

  async load(maxSlots) {
    this.status = 'loading';
    this.lib = await import(MP + 'vision_bundle.mjs');
    const { FilesetResolver, PoseLandmarker } = this.lib;
    this.files = await FilesetResolver.forVisionTasks(MP + 'wasm');
    [this.pose, this.full] = await Promise.all([
      PoseLandmarker.createFromOptions(this.files, {
        baseOptions: { modelAssetPath: MODELS + 'pose_landmarker_full.task', delegate: 'GPU' },
        runningMode: 'VIDEO', numPoses: 6, minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5,
      }),
      this.makeRec(2),
    ]);
    await this.ensureSlots(maxSlots);
    this.status = 'ready';
  }
  makeRec(n) {
    return this.lib.GestureRecognizer.createFromOptions(this.files, {
      baseOptions: { modelAssetPath: MODELS + 'gesture_recognizer.task', delegate: 'GPU' },
      runningMode: 'VIDEO', numHands: n, minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
    });
  }
  // one gesture model + one 512x256 tile (two hand close-ups) per player slot
  async ensureSlots(n) {
    while (this.recs.length < n) {
      const i = this.recs.length; this.recs.push(null);
      const c = document.createElement('canvas'); c.width = 512; c.height = 256;
      this.tiles[i] = { c, ctx: c.getContext('2d'), crops: [null, null] };
      this.recs[i] = await this.makeRec(2);
    }
  }

  async startCamera(deviceId) {
    this.stopCamera();
    if (this.testStream) { this.video.srcObject = this.testStream; await this.video.play(); return this.testStream.getVideoTracks()[0]; } // tests only
    this.video.srcObject = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      width: { ideal: 1920 }, height: { ideal: 1080 }, aspectRatio: { ideal: 16 / 9 }, frameRate: { ideal: 30 } } });
    await this.video.play();
    const track = this.video.srcObject.getVideoTracks()[0];
    track.addEventListener('ended', () => this.onEnded && this.onEnded());
    return track;
  }
  stopCamera() {
    if (this.video.srcObject && !this.testStream) this.video.srcObject.getTracks().forEach(t => t.stop());
    this.video.srcObject = null;
  }
  get live() { const s = this.video.srcObject; return !!(s && s.getVideoTracks().some(t => t.readyState === 'live')); }
  async cameras() { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); }

  measureLight() {
    if (!this.video.videoWidth) return this.light;
    const x = this.lc.getContext('2d', { willReadFrequently: true });
    x.drawImage(this.video, 0, 0, 32, 18);
    const d = x.getImageData(0, 0, 32, 18).data; let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    return (this.light = Math.round(s / (d.length / 4) / 2.55)); // 0..100
  }

  // ---------- everyone in view, with steady ids ----------
  updatePeople(poses, vw, vh, now, keep) {
    const seen = [];
    for (const lm of poses || []) {
      const ls = lm[11], rs = lm[12];
      if (vis(ls) < 0.5 || vis(rs) < 0.5) continue;
      const sw = Math.hypot((ls.x - rs.x) * vw, (ls.y - rs.y) * vh);
      const b = { lm, sw, cx: (ls.x + rs.x) / 2 * vw, cy: (ls.y + rs.y) / 2 * vh };
      // the pose model sometimes finds the same body twice: keep one
      if (seen.some(q => Math.hypot(q.cx - b.cx, q.cy - b.cy) < Math.max(q.sw, b.sw) * 0.6)) continue;
      seen.push(b);
    }
    // match bodies to the people we already know, closest pairs first, so ids don't swap or split.
    // Someone briefly lost (or moving fast) is matched back from further away, players first,
    // instead of becoming a new person who could take another player slot.
    const pairs = [];
    for (const b of seen) for (const p of this.people) {
      const d = Math.hypot(p.cx - b.cx, p.cy - b.cy), r = Math.max(p.sw, b.sw);
      const reach = keep(p.id) ? 2.5 : (now - p.lastSeen < 80 ? 1.2 : 1.8);
      if (d < r * reach) pairs.push({ b, p, d: d / r - (keep(p.id) ? 0.3 : 0) });
    }
    pairs.sort((x, y) => x.d - y.d);
    const usedB = new Set(), usedP = new Set();
    for (const { b, p } of pairs) {
      if (usedB.has(b) || usedP.has(p)) continue;
      usedB.add(b); usedP.add(p); Object.assign(p, b, { lastSeen: now });
    }
    for (const b of seen) if (!usedB.has(b)) this.people.push(Object.assign(b, { id: this.nextId++, lastSeen: now, raiseT: 0, first: now }));
    this.people = this.people.filter(p => now - p.lastSeen < (keep(p.id) ? keep(p.id) : 600));
    for (const p of this.people) {
      const fresh = now - p.lastSeen < 80, wy = i => (vis(p.lm[i]) > 0.3 ? p.lm[i].y * vh : Infinity);
      p.fresh = fresh;
      p.handUp = fresh && Math.min(wy(15), wy(16)) < p.cy;                  // a wrist above the shoulders
      p.handsDown = !fresh || Math.min(wy(15), wy(16)) > p.cy + p.sw * 0.5; // both hands resting low
    }
  }

  // whose hand is this? the person with a wrist nearest to it (ties go to the nearer body)
  ownerOf(pt, vw, vh) {
    let who = null, bd = Infinity;
    for (const q of this.people) {
      if (!q.fresh) continue;
      for (const i of [15, 16]) {
        const w = q.lm[i]; if (vis(w) < 0.3) continue;
        const d = Math.hypot(w.x * vw - pt.x, w.y * vh - pt.y) + 0.1 * Math.hypot(q.cx - pt.x, q.cy - pt.y);
        if (d < bd) { bd = d; who = q; }
      }
    }
    return who;
  }

  // MediaPipe needs timestamps that only ever go up, across every call
  t(now) { this.ts = Math.max(this.ts + 1, Math.round(now)); return this.ts; }

  // slots: [{ slot, personId }] for the current players. keep(id) → ms to remember a person.
  // Returns detections in video pixels: [{ slot, side, lm, cat, raised }]
  step(now, slots, keep) {
    const v = this.video, vw = v.videoWidth, vh = v.videoHeight;
    if (!this.pose || !vw || v.currentTime === this.lastVT) return null;
    this.lastVT = v.currentTime;
    this.updatePeople(this.pose.detectForVideo(v, this.t(now)).landmarks, vw, vh, now, keep);
    const dets = [];
    const bySlot = new Map(slots.map(s => [s.slot, s.personId]));
    let anyPlayerSeen = false;

    for (const [slot, pid] of bySlot) {
      const p = this.people.find(q => q.id === pid);
      const rec = this.recs[slot], tile = this.tiles[slot];
      if (!p || !p.fresh || !rec || !tile) continue;
      anyPlayerSeen = true;
      const person = p.lm, sw = p.sw, t = tile.ctx;
      t.fillStyle = '#000'; t.fillRect(0, 0, 512, 256);
      [[15, 13], [16, 14]].forEach(([wi, ei], side) => {
        const wr = person[wi], el = person[ei];
        if (vis(wr) < 0.3) { tile.crops[side] = null; return; }
        const wx = wr.x * vw, wy = wr.y * vh, ex = el.x * vw, ey = el.y * vh;
        const size = Math.max(96, sw * 1.3), cx = wx + (wx - ex) * 0.35, cy = wy + (wy - ey) * 0.35;
        const c = { sx: cx - size / 2, sy: cy - size / 2, s: size, wx, wy };
        tile.crops[side] = c;
        t.drawImage(v, c.sx, c.sy, c.s, c.s, side * 256, 0, 256, 256);
      });
      const r = rec.recognizeForVideo(tile.c, this.t(now)), best = [null, null];
      (r.landmarks || []).forEach((lm, i) => {
        const side = lm[0].x < 0.5 ? 0 : 1, c = tile.crops[side];
        if (!c) return;
        const pts = lm.map(q => ({ x: c.sx + ((q.x * 512 - side * 256) / 256) * c.s, y: c.sy + q.y * c.s }));
        const d = Math.hypot(pts[0].x - c.wx, pts[0].y - c.wy);
        if (d > c.s * 0.3) return;                        // too far from this player's wrist
        if (this.ownerOf(pts[0], vw, vh) !== p) return;   // it's a neighbour's hand in the close-up
        if (best[side] && best[side].d <= d) return;      // two hands in one close-up: keep the one on the wrist
        best[side] = { d, pts, cat: r.gestures[i] && r.gestures[i][0] };
      });
      best.forEach((b, side) => {
        if (!b) return;
        const pts = b.pts, palmY = (pts[0].y + pts[5].y + pts[9].y + pts[17].y) / 4;
        dets.push({ slot, side, lm: pts, cat: b.cat, raised: palmY < p.cy - sw * 0.3, person: p });
      });
    }

    if (!this.people.length) {
      // nobody's shoulders in view (someone very close to the camera): read hands from the whole picture
      const r = this.full.recognizeForVideo(v, this.t(now));
      const found = (r.landmarks || []).map((lm, i) => ({ lm: lm.map(q => ({ x: q.x * vw, y: q.y * vh })), cat: r.gestures[i] && r.gestures[i][0] }));
      found.sort((a, b) => b.lm[0].x - a.lm[0].x);
      found.slice(0, 2).forEach((f, i) => dets.push({ slot: 'close', side: i, lm: f.lm, cat: f.cat, raised: true }));
      this.mode = found.length ? 'whole picture (close up)' : 'nobody in view';
    } else this.mode = anyPlayerSeen ? `body + close-ups · ${bySlot.size} player(s)` : 'waiting for a raised hand';

    this.frames++;
    if (now - this.fpsT > 1000) { this.fps = this.frames; this.frames = 0; this.fpsT = now; }
    return dets;
  }
}
