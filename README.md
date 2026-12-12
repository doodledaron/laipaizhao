# laipaizhao! · by laidoodle

A hand-tracked doodle photo booth for a projector or TV. Guests walk up, raise a hand, draw in the air,
add stickers, snap photos, and scan a QR code to take them home. Up to 3 people draw at once (settable).
Everything runs on one Mac in Chrome, **with or without Wi-Fi**. Only sending photos to phones needs internet,
and that waits in a queue until it's back.

## Start it

Double-click **`start.command`**. It starts a tiny local server and opens <http://localhost:8772/> in Chrome.
Allow the camera the first time. Press `Cmd+Ctrl+F` for full screen.

(Or in Terminal: `python3 -m http.server 8772 --bind 127.0.0.1` in this folder, then open the link.)

## How guests play

| Hand | Does |
| --- | --- |
| Raise a hand (0.5 s) | Join (up to the player limit; others wait, or take over from a player resting both hands) |
| ☝️ Point | Draw · hold still to stick a held sticker |
| ✊ Fist | Erase · sticks a held sticker down |
| ✋ Palm | Move without drawing · hover a button until its pink bar fills to press it |
| 👍 Thumbs-up (1 s) | Snap a photo |

Controls sit on the screen edges so the middle is only for drawing: **brushes** (top), **stickers** (left),
**undo** and **clear all** (right; clear needs a 1.5 s hold and can be undone for 6 s), **photo strip** and
a **thumbs up 👍** (hold it). Hover a photo in the strip to see it big with its QR code.

**Gallery:** click the **🖼️ gallery** tab (top right), the photo slideshow on the idle screen, or press `G`. Click photos to select them
(or *select all*), then **share / AirDrop**, **save** or **delete**. Double-click a photo to see it big.

## Two scenes: booth and visuals

When it opens, a **main menu** asks what's on the projector: **1** laipaizhao! (the booth) or **2** visuals.
`M` brings the menu back. Add `?scene=booth` or `?scene=visuals` to the link to skip it.

A small *B switch* tag in the corner reminds you: press **`B`** (or *switch to visuals / booth* in the host panel) to flip between the photo booth and the
**projector visuals** (the audio-reactive doodle wall from `visuals/`). The booth pauses and turns the camera off
while the visuals play; press `B` again (or move the mouse and click *back to laipaizhao!*) to return with a 3-2-1.
The visuals stay loaded in the background, so their music connection survives every switch. Their own keys
(`L`/`D`/`A` light/dark/auto, `-`/`+` speed, `,`/`.` amount, `H` info) work while they're showing.

The goodnosh partner photos in `visuals/assets/partner/` are not in the public repo.

## Host keys

`Space` pause / continue · `B` booth / visuals · `H` host panel · `G` gallery · `C` clear · `U` undo · `P` snap ·
`V` camera / paper view · `N` next camera · `Tab` end all players · `D` debug · `Esc` close.
Or click the small dot in the bottom-left corner to pause.

The **host panel** (`H`, or hold the top-left corner for 2 s) has every setting: camera, player limit,
timings, brushes, stickers, photo mode (single or 4-shot burst), frame, AI upscale, sharing, PIN, plus live
health (fps, light level, uploads) and actions (gallery, zip download, end event day).

## Photo sharing (one-time setup)

See [`apps-script/README.md`](apps-script/README.md): paste one script into Google Apps Script, deploy it,
and paste its URL into the host panel. Photos go to Google Drive under *laipaizhao photos / event / session*
and are never deleted automatically.

## Safe by design

- **Pause and continue** any time (Space). It also pauses by itself if the camera unplugs or the tab is hidden, and continues when it's back.
- **Autosave** every 5 s. After a crash or refresh, it asks "continue where u left off?".
- Photos are kept on the laptop (IndexedDB) first, so nothing is lost offline.
- **AI upscale:** ESRGAN-slim 2x (0.9 MB) runs in a background worker after each photo. The photo shows at once and the sharper version swaps in about 2 s later.

## Folder

```
index.html, css/, src/     the app (plain JavaScript modules, no build step)
sw.js                      offline cache
vendor/, models/           MediaPipe, TensorFlow.js, QR code, the three models (all local)
assets/stickers/           laidoodle doodle marks
assets/fonts/              Varesco + Cheesay (NOT in the public repo, add your own licensed copies)
apps-script/               the Google Drive upload script
old/                       earlier prototypes
```

Add `?test=1` to the URL to expose test hooks on `window.__lpz`.

## Credits and licences

MediaPipe Tasks Vision and models (Apache 2.0, Google) · TensorFlow.js (Apache 2.0) ·
ESRGAN-slim model from UpscalerJS (MIT, Kevin Scott) · qrcode-generator (MIT, Kazuhiko Arase).
laidoodle name, doodle marks and design © laidoodle.

### Settings for this laptop

Put a `local-config.json` next to `index.html` (it's gitignored) to fill in settings for every browser on the laptop, e.g. the sharing link:

```json
{ "sharing": { "endpoint": "https://script.google.com/macros/s/…/exec" } }
```

Anything set in the host panel of a browser still wins over it.
