/**
 * Guest Photo Uploads
 * Google Apps Script backend. Paste this into a new project at script.google.com.
 *
 * How it works
 *  - One parent Drive folder holds one subfolder per event (e.g. "smith-wedding").
 *  - Guests can only upload into a subfolder that already exists, so nobody can
 *    create random folders in your Drive. You create the folder; the link works.
 *  - Guests only upload. The full album is private to the couple: album.html needs a secret
 *    key (made in the admin) and the folder is never listed publicly.
 *  - The folder's Drive "description" becomes the title guests see
 *    (e.g. "Sarah & Mike · June 14, 2027"). Leave it blank to use the folder name.
 *
 *  - Look & feel (colors, wording, wedding logos, custom text boxes) is edited in admin.html
 *    and saved as small JSON files in Drive: _site-settings.json in the parent folder, and
 *    _event.json inside each event folder. Saving needs the admin password.
 *
 * ADMIN PASSWORD
 *   Defaults to "productions". To change it without editing code:
 *   Project Settings (gear icon) → Script properties → Add property
 *   Name: ADMIN_PASSWORD     Value: your password
 *   Then redeploy: Deploy → Manage deployments → Edit → Version: New version.
 *
 * MASTER PASSWORD (for the admin's "Master override", which can delete anything in the site's folder)
 *   There is no default: the override stays off until you add a script property
 *   Name: MASTER_PASSWORD    Value: a password that is not the admin password.
 *   Do not type it into this file, because this file is public.
 *
 * Deploy: Deploy → New deployment → Web app
 *   Execute as: Me      Who has access: Anyone
 * Copy the /exec URL into config.js on the website.
 */

// ---------- Settings ----------
const PARENT_FOLDER_ID = '1HFA1YI4sL7vFCKQwdQ8VtNNaZCj9hnIW'; // from the Drive folder URL
const MAX_BYTES = 15 * 1024 * 1024;   // largest single photo accepted (after browser compression)
const MAKE_FILES_VIEWABLE = true;     // needed for album thumbnails ("anyone with the link can view"; file IDs are unguessable)
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif'];
const LIST_CACHE_SECONDS = 45;

// ---------- Routes ----------
function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === 'info') return json_(eventInfo_(p.event));
    if (p.action === 'list') return json_(listPhotos_(p.event, p.key));
    if (p.action === 'settings') return json_(publicSettings_(p.event));
    return json_({ ok: true, service: 'guest uploads', admin: true });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  try {
    // The site sends JSON as text/plain to avoid a CORS preflight.
    const body = JSON.parse(e.postData.contents);
    if (body.action) {
      const result = admin_(body);
      if (body.event) CacheService.getScriptCache().remove('ev_' + body.event); // show admin changes at once
      return json_(result);
    }
    return json_(savePhoto_(body));
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

// ---------- Actions ----------
function eventInfo_(slug) {
  const folder = eventFolder_(slug);
  return { ok: true, event: slug, title: titleFor_(folder, slug), gallery: false, closed: isClosed_(folder, slug) };
}

function savePhoto_(body) {
  const folder = eventFolder_(body.event);
  if (isClosed_(folder, body.event)) throw new Error('Uploads for this event are closed.');
  const type = String(body.mimeType || '').toLowerCase();
  if (ALLOWED_TYPES.indexOf(type) === -1) throw new Error('Only photos can be uploaded.');
  if (!body.data) throw new Error('No photo data received.');

  const bytes = Utilities.base64Decode(body.data);
  if (bytes.length > MAX_BYTES) throw new Error('That photo is too large.');

  const who = clean_(body.uploader).slice(0, 40) || 'guest';
  const original = clean_(body.name).replace(/\.[a-z0-9]+$/i, '').slice(0, 60) || 'photo';
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : type.indexOf('hei') > -1 ? 'heic' : type === 'image/gif' ? 'gif' : 'jpg';
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');
  const fileName = stamp + '_' + who + '_' + original + '.' + ext;

  const file = folder.createFile(Utilities.newBlob(bytes, type, fileName));
  file.setDescription('Uploaded by ' + who + ' via guest uploads' + '\n' + JSON.stringify(cleanMeta_(body.meta)));
  if (MAKE_FILES_VIEWABLE) {
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); }
    catch (err) { /* Some Workspace accounts block link sharing; uploads still work. */ }
  }
  CacheService.getScriptCache().remove('list_' + body.event);
  return { ok: true, id: file.getId(), name: fileName };
}

function listPhotos_(slug, key) {
  const folder = eventFolder_(slug);
  const real = (readJson_(folder, ALBUM_FILE) || {}).key;
  if (!real || String(key || '') !== real) throw new Error('This album link is not valid.');
  const cache = CacheService.getScriptCache();
  const hit = cache.get('list_' + slug);
  if (hit) return JSON.parse(hit);

  const photos = [];
  const files = folder.getFiles();
  while (files.hasNext()) {
    const f = files.next();
    if (f.getMimeType().indexOf('image/') !== 0) continue;
    const desc = String(f.getDescription() || '').split('\n');
    let meta = {};
    try { meta = desc[1] ? JSON.parse(desc[1]) : {}; } catch (err) {}
    photos.push(Object.assign(cleanMeta_(meta), {
      id: f.getId(),
      name: f.getName(),
      by: desc[0].replace(/^Uploaded by /, '').replace(/ via (830 )?guest uploads$/, ''),
      at: f.getDateCreated().getTime()
    }));
  }
  photos.sort(function (a, b) { return b.at - a.at; });
  let folderUrl = '';
  try { if (folder.getSharingAccess() !== DriveApp.Access.PRIVATE) folderUrl = folder.getUrl(); } catch (err) {}
  const out = { ok: true, event: slug, title: titleFor_(folder, slug), count: photos.length, photos: photos, folderUrl: folderUrl };
  const str = JSON.stringify(out);
  if (str.length < 95000) cache.put('list_' + slug, str, LIST_CACHE_SECONDS); // cache limit is 100 KB
  return out;
}

// ---------- Settings (colors, wording, logos, custom text boxes) ----------
const SETTINGS_FILE = '_site-settings.json';
const EVENT_FILE = '_event.json';
const ALBUM_FILE = '_album.json';   // { key } — the couple's secret album link; never sent to the public settings
const DEFAULT_ADMIN_PASSWORD = 'productions';
const PAGE_KEYS = ['home', 'upload', 'gallery', 'card'];

function publicSettings_(slug) {
  const cache = CacheService.getScriptCache();
  let base = null;
  const hit = cache.get('site_settings');
  if (hit) base = JSON.parse(hit);
  if (!base) {
    base = readJson_(DriveApp.getFolderById(PARENT_FOLDER_ID), SETTINGS_FILE) || {};
    const str = JSON.stringify(base);
    if (str.length < 95000) cache.put('site_settings', str, 60);
  }
  const out = { ok: true, global: base.global || {}, pages: base.pages || {}, event: null };
  if (slug && /^[a-z0-9][a-z0-9-]{1,60}$/.test(slug)) {
    // Looking a wedding up in Drive is the slow part, so keep the answer for two minutes.
    const saved = cache.get('ev_' + slug);
    if (saved) { out.event = JSON.parse(saved); return out; }
    const it = DriveApp.getFolderById(PARENT_FOLDER_ID).getFoldersByName(slug);
    if (it.hasNext()) {
      const f = it.next();
      out.event = Object.assign({ title: titleFor_(f, slug) }, readJson_(f, EVENT_FILE) || {});
      out.event.title = titleFor_(f, slug);
      const text = JSON.stringify(out.event);
      if (text.length < 95000) cache.put('ev_' + slug, text, 120);
    }
  }
  return out;
}

function admin_(b) {
  checkAdmin_(b.password);
  const parent = DriveApp.getFolderById(PARENT_FOLDER_ID);
  switch (b.action) {
    case 'admin-load': {
      const base = readJson_(parent, SETTINGS_FILE) || {};
      const events = [];
      const it = parent.getFolders();
      while (it.hasNext()) {
        const f = it.next();
        const ev = readJson_(f, EVENT_FILE) || {};
        events.push({ slug: f.getName(), title: titleFor_(f, f.getName()), created: f.getDateCreated().getTime(), settings: ev });
      }
      events.sort(function (a, c) { return c.created - a.created; });
      return { ok: true, global: base.global || {}, pages: base.pages || {}, events: events };
    }
    case 'save-site': {
      const clean = { global: cleanGlobal_(b.global), pages: cleanPages_(b.pages) };
      writeJson_(parent, SETTINGS_FILE, clean);
      CacheService.getScriptCache().remove('site_settings');
      return { ok: true };
    }
    case 'save-event': {
      const folder = eventFolder_(b.event);
      writeJson_(folder, EVENT_FILE, cleanEvent_(b.settings));
      if (typeof b.title === 'string' && b.title.trim()) folder.setDescription(b.title.trim().slice(0, 200));
      CacheService.getScriptCache().remove('list_' + b.event);
      CacheService.getScriptCache().remove('closed_' + b.event);
      return { ok: true };
    }
    case 'event-stats': {
      const f = eventFolder_(b.event);
      let count = 0, bytes = 0, last = 0;
      const files = f.getFiles();
      while (files.hasNext()) {
        const x = files.next();
        if (x.getMimeType().indexOf('image/') !== 0) continue;
        count++; bytes += x.getSize(); last = Math.max(last, x.getDateCreated().getTime());
      }
      return { ok: true, event: b.event, albumKey: (readJson_(f, ALBUM_FILE) || {}).key || '', id: f.getId(), url: f.getUrl(), count: count, bytes: bytes, last: last, shared: f.getSharingAccess() !== DriveApp.Access.PRIVATE };
    }
    case 'album-key': {
      // Make (or replace) the couple's secret album link. Replacing it kills the old link.
      const f = eventFolder_(b.event);
      const cur = (readJson_(f, ALBUM_FILE) || {}).key || '';
      if (b.revoke) { writeJson_(f, ALBUM_FILE, {}); CacheService.getScriptCache().remove('list_' + b.event); return { ok: true, key: '' }; }
      let key = cur;
      if (!key || b.rotate) key = newKey_();
      writeJson_(f, ALBUM_FILE, { key: key });
      CacheService.getScriptCache().remove('list_' + b.event);
      return { ok: true, key: key };
    }
    case 'share-event': {
      const f = eventFolder_(b.event);
      if (b.on) f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      else f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
      return { ok: true, shared: !!b.on, url: f.getUrl() };
    }
    case 'delete-event': {
      // Moves the folder (and every photo in it) to the Drive trash. Drive keeps it 30 days.
      const f = eventFolder_(b.event);
      f.setTrashed(true);
      const c = CacheService.getScriptCache();
      c.remove('list_' + b.event); c.remove('closed_' + b.event);
      return { ok: true };
    }
    case 'create-event': {
      const slug = String(b.event || '');
      if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(slug)) throw new Error('Use lowercase letters, numbers and dashes.');
      if (parent.getFoldersByName(slug).hasNext()) throw new Error('A folder with that name already exists.');
      const f = parent.createFolder(slug);
      if (b.title) f.setDescription(String(b.title).slice(0, 200));
      return { ok: true, event: slug };
    }
    case 'drive-list':
      checkMaster_(b.master);
      return driveList_(parent, b.folder);
    case 'drive-delete':
      checkMaster_(b.master);
      return driveDelete_(parent, b);
    default:
      throw new Error('Unknown action.');
  }
}

function checkAdmin_(pw) {
  // The ADMIN_PASSWORD script property wins if you set one; otherwise the default below is used.
  const stored = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD') || DEFAULT_ADMIN_PASSWORD;
  if (String(pw || '') !== stored) { Utilities.sleep(800); throw new Error('That password is not right.'); }
}

// ---------- Master override: browse and delete anything inside the site's folder ----------
function checkMaster_(pw) {
  const props = PropertiesService.getScriptProperties();
  const stored = props.getProperty('MASTER_PASSWORD');
  if (!stored) throw new Error('Master override is off. Add a MASTER_PASSWORD script property in Apps Script first.');
  if (stored === (props.getProperty('ADMIN_PASSWORD') || DEFAULT_ADMIN_PASSWORD)) throw new Error('MASTER_PASSWORD must be different from the admin password.');
  if (String(pw || '') !== stored) { Utilities.sleep(1500); throw new Error('That master password is not right.'); }
}

// The folders from the site's folder down to this item, or null if it lives anywhere else in your Drive.
function chain_(item, rootId, depth) {
  if (depth > 8) return null;
  const parents = item.getParents();
  while (parents.hasNext()) {
    const p = parents.next();
    if (p.getId() === rootId) return [];
    const above = chain_(p, rootId, depth + 1);
    if (above) return above.concat([{ id: p.getId(), name: p.getName() }]);
  }
  return null;
}

function driveList_(root, folderId) {
  let folder = root, path = [];
  if (folderId && folderId !== root.getId()) {
    folder = DriveApp.getFolderById(String(folderId));
    const above = chain_(folder, root.getId(), 0);
    if (!above) throw new Error('That folder is not part of this site.');
    path = above.concat([{ id: folder.getId(), name: folder.getName() }]);
  }
  const items = [];
  let more = false;
  const folders = folder.getFolders();
  while (folders.hasNext()) {
    const f = folders.next();
    items.push({ id: f.getId(), name: f.getName(), folder: true });
  }
  const files = folder.getFiles();
  while (files.hasNext()) {
    if (items.length >= 500) { more = true; break; }
    const f = files.next();
    items.push({ id: f.getId(), name: f.getName(), folder: false, size: f.getSize() });
  }
  return { ok: true, path: path, items: items, more: more };
}

function driveDelete_(root, b) {
  // Everything goes to the Drive trash, where it can be restored for 30 days.
  const targets = [], slugs = {};
  if (b.all === true) {
    const folders = root.getFolders();
    while (folders.hasNext()) { const f = folders.next(); slugs[f.getName()] = 1; targets.push(f); }
    const files = root.getFiles();
    while (files.hasNext()) targets.push(files.next());
  } else {
    (Array.isArray(b.items) ? b.items : []).slice(0, 500).forEach(function (it) {
      const item = it.folder ? DriveApp.getFolderById(String(it.id)) : DriveApp.getFileById(String(it.id));
      // Checked here, not trusted from the page: nothing outside the site's folder, and never the folder itself.
      const above = item.getId() === root.getId() ? null : chain_(item, root.getId(), 0);
      if (!above) throw new Error('Something in that list is not part of this site, so nothing was deleted.');
      if (above.length) slugs[above[0].name] = 1;
      else if (it.folder) slugs[item.getName()] = 1;
      targets.push(item);
    });
  }
  let deleted = 0, failed = 0;
  targets.forEach(function (t) {
    try { t.setTrashed(true); deleted++; } catch (err) { failed++; } // e.g. a file someone else owns
  });
  const keys = ['site_settings'];
  Object.keys(slugs).forEach(function (s) { keys.push('list_' + s, 'ev_' + s, 'closed_' + s); });
  CacheService.getScriptCache().removeAll(keys);
  return { ok: true, deleted: deleted, failed: failed };
}

function str_(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }
function hex_(v) { return /^#[0-9a-fA-F]{6}$/.test(v || '') ? v : ''; }
function theme_(t) { t = t || {}; return { bg: hex_(t.bg), ink: hex_(t.ink), accent: hex_(t.accent) }; }

function cleanGlobal_(g) {
  g = g || {};
  return {
    siteName: str_(g.siteName, 60),
    footerText: str_(g.footerText, 120),
    reel: g.reel !== false,
    reelOpacity: Math.max(0, Math.min(15, Number(g.reelOpacity) || 0))
  };
}

function cleanPages_(pages) {
  const out = {};
  PAGE_KEYS.forEach(function (k) {
    const p = (pages || {})[k] || {};
    const text = {};
    Object.keys(p.text || {}).slice(0, 40).forEach(function (key) {
      if (/^[A-Za-z0-9]{1,30}$/.test(key)) text[key] = str_(p.text[key], 600);
    });
    out[k] = { theme: theme_(p.theme), text: text };
  });
  return out;
}

function cleanEvent_(e) {
  e = e || {};
  const logo = typeof e.logo === 'string' && /^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(e.logo) && e.logo.length < 700000 ? e.logo : '';
  const blocks = (Array.isArray(e.blocks) ? e.blocks : []).slice(0, 12).map(function (b) {
    return {
      title: str_(b.title, 120), body: str_(b.body, 1500),
      page: ['upload', 'gallery', 'both'].indexOf(b.page) > -1 ? b.page : 'upload',
      pos: b.pos === 'bottom' ? 'bottom' : 'top'
    };
  });
  return {
    logo: logo,
    logoHeight: Math.max(24, Math.min(120, Number(e.logoHeight) || 44)),
    customTheme: !!e.customTheme,
    theme: theme_(e.theme),
    closed: !!e.closed,
    roll: !!e.roll,
    shots: Math.max(0, Math.min(99, e.shots === undefined ? 15 : Number(e.shots) || 0)),
    uploadCap: Math.max(0, Math.min(200, Number(e.uploadCap) || 0)),
    uploadLede: str_(e.uploadLede, 400),
    galleryLede: str_(e.galleryLede, 400),
    blocks: blocks
  };
}

function newKey_() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
}

function isClosed_(folder, slug) {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('closed_' + slug);
  if (hit !== null) return hit === '1';
  const closed = !!(readJson_(folder, EVENT_FILE) || {}).closed;
  cache.put('closed_' + slug, closed ? '1' : '0', 60);
  return closed;
}

function readJson_(folder, name) {
  const it = folder.getFilesByName(name);
  if (!it.hasNext()) return null;
  try { return JSON.parse(it.next().getBlob().getDataAsString()); } catch (err) { return null; }
}

function writeJson_(folder, name, obj) {
  const str = JSON.stringify(obj);
  const it = folder.getFilesByName(name);
  if (it.hasNext()) it.next().setContent(str);
  else folder.createFile(name, str, 'application/json');
}

// ---------- Helpers ----------
function eventFolder_(slug) {
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(String(slug || ''))) throw new Error('This link is not valid.');
  const parent = DriveApp.getFolderById(PARENT_FOLDER_ID);
  const it = parent.getFoldersByName(slug);
  if (!it.hasNext()) throw new Error('We could not find this event.');
  return it.next();
}

function titleFor_(folder, slug) {
  const d = (folder.getDescription() || '').trim();
  if (d) return d;
  return slug.split('-').map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ');
}

// Small quality notes the browser measures, used to sort the couple's album into Highlights.
function cleanMeta_(m) {
  m = m || {};
  const out = {};
  if (typeof m.s === 'number') out.s = Math.round(m.s);                   // sharpness
  if (typeof m.l === 'number') out.l = Math.round(m.l);                   // brightness 0-255
  if (/^[0-9a-f]{16}$/.test(m.h || '')) out.h = m.h;                      // look-alike fingerprint
  if (m.r) out.r = 1;                                                     // taken on the film roll
  return out;
}

function clean_(s) {
  return String(s || '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Run once from the editor to approve Drive access and confirm the folder ID works. */
function testSetup() {
  const parent = DriveApp.getFolderById(PARENT_FOLDER_ID);
  Logger.log('Parent folder: ' + parent.getName());
  const it = parent.getFolders();
  while (it.hasNext()) Logger.log('  event: ' + it.next().getName());
}
