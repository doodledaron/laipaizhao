# Photo sharing setup (one time, about 5 minutes)

The booth uploads each photo to your Google Drive through this small Apps Script. Guests scan a QR code
that opens the photo's Drive link, then save it or share it (WhatsApp, AirDrop, Instagram…) from their phone.
Photos are never deleted automatically. They live in Drive under **laipaizhao photos / event / session**.

1. Go to <https://script.google.com> while signed in to the laidoodle Google account, and click **New project**.
2. Name it `laipaizhao`. Delete the sample code and paste in everything from `laipaizhao.gs`.
3. Optional but recommended: **Project Settings → Script properties → Add property**, with name `KEY`
   and value something only you know (e.g. `doodle-2026-xyz`).
4. **Deploy → New deployment → type: Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Click **Deploy**, allow the Drive permission, then copy the **Web app URL** (ends in `/exec`).
5. On the booth, press **H** to open the host panel → **Sharing**: paste the URL into
   *Apps Script web app URL*, and the key into *Upload key*. Press **Test upload link**.

The "Anyone" setting only lets someone who knows the long `/exec` URL (and the key) send photos in.
It does not let anyone read your Drive. Each photo and session folder is shared as "anyone with the link can view".

If you change the code later: **Deploy → Manage deployments → edit → Version: New version**, so the URL stays the same.
