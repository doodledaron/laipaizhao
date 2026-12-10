/**
 * laipaizhao! photo upload — Google Apps Script web app.
 * Saves each booth photo into Google Drive:  laipaizhao photos / <event> / <session> / photo.jpg
 * and returns links that anyone with the link can view, save and share. Photos are never deleted.
 *
 * Setup: see README.md in this folder.
 * Script property KEY (optional but recommended): the booth must send the same key.
 */

const ROOT_NAME = 'laipaizhao photos';

function doGet() {
  return json({ ok: true, app: 'laipaizhao', time: new Date().toISOString() });
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    const key = PropertiesService.getScriptProperties().getProperty('KEY');
    if (key && req.key !== key) return json({ ok: false, error: 'wrong key' });
    if (req.action !== 'upload') return json({ ok: false, error: 'unknown action' });

    const root = rootFolder();
    const event = child(root, safe(req.event || Utilities.formatDate(new Date(), 'Asia/Kuala_Lumpur', 'yyyy-MM-dd')));
    const session = child(event, safe(req.session || 'session'));
    session.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    const bytes = Utilities.base64Decode(req.data);
    const file = session.createFile(Utilities.newBlob(bytes, req.mime || 'image/jpeg', safe(req.name || 'photo.jpg')));
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    return json({ ok: true, fileId: file.getId(), fileUrl: file.getUrl(), folderUrl: session.getUrl() });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

function rootFolder() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('ROOT_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* deleted: make a new one */ } }
  const f = DriveApp.createFolder(ROOT_NAME);
  props.setProperty('ROOT_ID', f.getId());
  return f;
}
function child(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function safe(s) { return String(s).replace(/[^\w.\- ]+/g, '-').slice(0, 80); }
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
