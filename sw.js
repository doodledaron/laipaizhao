// Offline cache: everything the booth needs is stored on first load. Files come from the local
// server when it is running (so updates show at once) and from this cache when it is not.
const CACHE = 'laipaizhao-v12';
const CORE = [
  './', 'index.html', 'css/app.css', 'visuals/index.html',
  'src/main.js', 'src/config.js', 'src/store.js', 'src/board.js', 'src/tracker.js', 'src/players.js', 'src/ui.js',
  'src/photo.js', 'src/upscale-worker.js', 'src/share.js', 'src/host.js',
  'vendor/qrcode/qrcode.js', 'vendor/tfjs/tf.min.js', 'vendor/mediapipe/vision_bundle.mjs',
  'vendor/mediapipe/wasm/vision_wasm_internal.js', 'vendor/mediapipe/wasm/vision_wasm_internal.wasm',
  'models/pose_landmarker_full.task', 'models/gesture_recognizer.task',
  'models/upscaler-x2/model.json', 'models/upscaler-x2/group1-shard1of1.bin',
  'assets/fonts/varesco.woff2', 'assets/fonts/cheesay-bold.woff2',
  ...['logo-mark', 'logo-mark-paper', 'logo-lockup', 'logo-wordmark', 'figure-hello', 'figure-yay', 'figure-doodling', 'figure-coffee', 'figure-new-idea', 'figure-chatting', 'heart', 'star',
    'sparkle', 'arrow', 'circle-it', 'squiggle', 'dots-cluster', 'motion'].map(n => `assets/stickers/${n}.png`),
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // uploads go straight to the network
  e.respondWith(caches.open(CACHE).then(async c => {
    try {
      const r = await fetch(e.request, { cache: 'no-cache' }); // always check the local server for newer files
      if (r.ok) c.put(e.request, r.clone());
      return r;
    } catch {
      return (await c.match(e.request, { ignoreSearch: true })) || new Response('offline', { status: 503 });
    }
  }));
});
