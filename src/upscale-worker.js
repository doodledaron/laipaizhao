// Background worker: 2x AI upscale of the camera frame with ESRGAN-slim (TensorFlow.js, offline).
// Works tile by tile so memory stays small; the main thread keeps tracking hands meanwhile.
// Every tile has the same small 128x128 shape (edges padded), so the GPU compiles its shaders once
// at start-up, and each tile is short enough that hand tracking (which shares the GPU) never stalls:
// measured 0 frozen frames and full tracking fps, about 6 s per photo in the background.
// Bigger tiles are faster overall but freeze the booth for 0.2-0.6 s at a time; at 512 the WebGL
// backend even returns garbage (all-black photos).

importScripts('../vendor/tfjs/tf.min.js');

const PAD = 8, SIZE = Number(new URL(location.href).searchParams.get('size')) || 128, GAP = Number(new URL(location.href).searchParams.get('gap') ?? 10), TILE = SIZE - 2 * PAD;
let model = null, backend = '';

async function init() {
  try {
    try { await tf.setBackend('webgl'); } catch { await tf.setBackend('cpu'); }
    await tf.ready(); backend = tf.getBackend();
    model = await tf.loadLayersModel('../models/upscaler-x2/model.json');
    const warm = tf.tidy(() => model.predict(tf.zeros([1, SIZE, SIZE, 3]))); await warm.data(); warm.dispose(); // compile shaders now
    postMessage({ type: 'ready', backend });
  } catch (e) { postMessage({ type: 'fail', error: String(e && e.message || e) }); }
}
const started = init();

onmessage = async e => {
  const { id, bitmap } = e.data;
  try {
    await started; if (!model) throw new Error('model not loaded');
    const t0 = performance.now();
    const bw = bitmap.width, bh = bitmap.height;
    const src = new OffscreenCanvas(bw, bh), sx = src.getContext('2d', { willReadFrequently: true });
    sx.drawImage(bitmap, 0, 0); bitmap.close();
    const inp = sx.getImageData(0, 0, bw, bh).data;
    const ow = bw * 2, oh = bh * 2, out = new ImageData(ow, oh), od = out.data;
    const f = new Float32Array(SIZE * SIZE * 3), cl = (v, m) => (v < 0 ? 0 : v >= m ? m - 1 : v);
    for (let ty = 0; ty < bh; ty += TILE) for (let tx = 0; tx < bw; tx += TILE) {
      const x0 = tx - PAD, y0 = ty - PAD; // fixed-size window; pixels past the edge repeat the edge
      for (let y = 0; y < SIZE; y++) { const sy = cl(y0 + y, bh) * bw; for (let x = 0; x < SIZE; x++) {
        const s4 = (sy + cl(x0 + x, bw)) * 4, d = (y * SIZE + x) * 3;
        f[d] = inp[s4]; f[d + 1] = inp[s4 + 1]; f[d + 2] = inp[s4 + 2];
      } }
      const res = tf.tidy(() => model.predict(tf.tensor4d(f, [1, SIZE, SIZE, 3])));
      const r = await res.data(); res.dispose();
      if (GAP) await new Promise(ok => setTimeout(ok, GAP)); // let hand tracking use the GPU between tiles
      // safety: a tile that came back near-black from a non-black input means the GPU went wrong
      let inMax = 0, outMax = 0;
      for (let i = 0; i < f.length; i += 97) inMax = Math.max(inMax, f[i]);
      for (let i = 0; i < r.length; i += 97) outMax = Math.max(outMax, r[i]);
      if (inMax > 30 && outMax < inMax * 0.25) throw new Error('upscale output looks wrong, keeping the original');
      const cw = Math.min(TILE, bw - tx), ch = Math.min(TILE, bh - ty), rw = SIZE * 2;
      for (let y = 0; y < ch * 2; y++) for (let x = 0; x < cw * 2; x++) {
        const s3 = ((PAD * 2 + y) * rw + PAD * 2 + x) * 3, d = ((ty * 2 + y) * ow + tx * 2 + x) * 4;
        od[d] = r[s3]; od[d + 1] = r[s3 + 1]; od[d + 2] = r[s3 + 2]; od[d + 3] = 255; // ImageData clamps 0..255
      }
    }
    const oc = new OffscreenCanvas(ow, oh); oc.getContext('2d').putImageData(out, 0, 0);
    const bmp = oc.transferToImageBitmap();
    postMessage({ id, bitmap: bmp, ms: Math.round(performance.now() - t0) }, [bmp]);
  } catch (err) { postMessage({ id, error: String(err && err.message || err) }); }
};
