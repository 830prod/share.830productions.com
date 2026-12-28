# Guest Photo Uploads

Guests scan a QR code, land on a clean, branding-free page, and upload photos straight into a Google Drive folder for that event. Afterward you send the couple a private album link; guests never see the album. After the wedding, the Drive folder *is* the deliverable.

```
apps-script/Code.gs   → the backend (paste into script.google.com)
config.js             → put your Apps Script URL here
index.html            → home page: explains the idea, lets a guest type an event code
upload.html           → what guests see after scanning
album.html            → the couple's private album (needs a secret link made in the admin)
qr.html               → studio tool: printable 5×7 table card with the QR code
site.js               → small helpers shared by every page
admin.html/.css/.js   → the admin: page colors, wording, wedding logos, custom text boxes
styles.css, assets/   → light "nice whites" styles and the black reel mark
```

## 1. Set up Drive (5 min)

1. In Google Drive, make a folder called **Wedding Uploads**.
2. Open it and copy the ID from the address bar — the part after `/folders/`.
3. Inside it, make one folder per event, named with lowercase letters and dashes: `smith-wedding`.
4. Optional: right-click the event folder → **Folder information / Details** → add a description like `Sarah & Mike · June 14, 2027`. That's the title guests see.

Guests can only upload to folders that already exist, so nobody can create random folders in your Drive.

## 2. Deploy the backend (5 min)

1. Go to **script.google.com** → **New project**. Name it *Guest Uploads*.
2. Delete the starter code, paste in everything from `apps-script/Code.gs`.
3. Replace `PASTE_YOUR_PARENT_FOLDER_ID_HERE` with your folder ID.
4. Pick `testSetup` in the function menu → **Run** → approve the permissions. The log should list your event folders.
5. **Deploy → New deployment** → gear icon → **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
6. Copy the URL ending in `/exec`.

> When you change Code.gs later: **Deploy → Manage deployments → Edit (pencil) → Version: New version**. That keeps the same URL so printed QR codes keep working.

### Turn on the admin (2 min)

1. The password is `productions` out of the box. To change it: **Project Settings** (gear) → **Script properties** → **Add property**, name `ADMIN_PASSWORD`.
2. **Deploy → Manage deployments → Edit → Version: New version.** (Required whenever Code.gs changes.)
3. Open `https://…/admin.html` and sign in.

## 3. Put the site on GitHub Pages (5 min)

1. Paste the `/exec` URL into `config.js`.
2. Make a GitHub repo (e.g. `830prod/uploads`) and upload every file *except* the `apps-script` folder (keeping it is harmless).
   **`index.html` must sit at the top level of the repo**, next to `styles.css` — upload the *contents* of this folder, not the folder itself. If the files end up inside a subfolder, the site address shows a 404.
3. Repo **Settings → Pages** → Source: **Deploy from a branch** → `main` branch, `/ (root)`.
4. Optional: custom domain `photos.830productions.com` (add a CNAME record pointing to `830prod.github.io`).

> **If GitHub says the domain is "improperly configured"**, that message is about DNS, not the files. The CNAME record for `photos` has to point at `<your-github-username>.github.io` (no `https://`, no repo name), and it can take up to a day to settle. Until it does, the site still works at `https://<username>.github.io/<repo>/`.

Your links:
- Home: `https://…/` — and `https://…/?event=smith-wedding` forwards straight to that event's upload page
- Upload: `https://…/upload.html?event=smith-wedding`
- Couple's album: made in the admin (Weddings → pick one → After the wedding → Create album link)
- QR card: `https://…/qr.html?event=smith-wedding&names=Sarah%20%26%20Mike&date=June%2014%2C%202027`

## 4. Each new wedding

1. Make the event folder in Drive (step 1.3–1.4).
2. Open `qr.html`, type the folder name, the couple’s names and the date. The page checks the folder exists in Drive and shows the title guests will see, so a typo gets caught before anything is printed. Then **Download card** (full 5×7 PNG for print) or **QR only** (for your own layouts).
3. After the wedding: share the Drive folder with the couple, or download it as a zip.

## Good to know

- **Compression.** Photos are resized in the browser to 3000px on the long side at 88% JPEG — fast on wedding Wi-Fi, still print-quality. Change `MAX_EDGE` / `JPEG_QUALITY` in `config.js`. Location data (EXIF) is stripped, which is a nice privacy bonus.
- **iPhones.** Safari converts HEIC to JPEG automatically. Browsers that can't read a file send the original instead.
- **Album privacy.** The album is only reachable with the secret key in its link (stored in `_album.json` in the event folder, never in the public settings). "Make a new link" kills the old one; "Turn off" closes it. Uploaded files are set to "anyone with the link can view" so thumbnails load, but their IDs are unguessable and nothing lists them publicly. If your Google Workspace blocks link sharing, uploads still work but thumbnails won't.
- **Limits.** Apps Script handles roughly 20–30 simultaneous guests fine and a few thousand uploads per day on a Workspace account. 700 photos across a wedding is well within that.
- **Editing.** After choosing photos, guests get a pop-out editor: seven looks (As shot, Golden, Harbor, Film, Vivid, Mono, Noir), Light / Contrast / Warmth sliders, rotate, and "Use on all". Holding the photo shows it as shot. Edits are baked into the JPEG that lands in Drive. Tweak or add looks in the `LOOKS` list near the top of the script in `upload.html`.
- **Failed uploads.** If a photo doesn't send (bad signal), the guest gets a **Try again** button that resends only the ones that failed.
- **Testing.** Open the upload link on your phone, add 3–4 photos, check they land in Drive, then create the album link in the admin and confirm they show there. An open album picks up new photos by itself about once a minute.

## The admin (`admin.html`)

- **Overview** lists every page and every wedding.
- **Pages** (Home, Upload, Gallery, Table card): three colors each (background, text, buttons) with one-click palettes, plus the wording on that page. Empty box = built-in wording.
- **Weddings**: edit the names/date, upload a **logo** (replaces the header mark and prints on the table card), a personal intro line, optional custom colors, and any number of **custom text boxes** (welcome, hashtag, schedule…) placed above or below the content on the upload page, gallery or both. **New wedding** creates the Drive folder for you.
- **Brand & footer**: the name beside the reel, the footer line, and how strong the black reel watermark is.
- A live preview on the right shows unsaved changes. **Save changes** writes small JSON files into Drive (`_site-settings.json` in the parent folder, `_event.json` in each event folder). Guests see changes within about a minute.
- **Tools & backup** downloads or restores everything as one file.

## Master override

Admin → **Master override** browses the site's Drive folder and deletes any folder or file in it, or everything at once. It only reaches the site's folder, not the rest of your Drive. Deletions go to the Drive trash (restorable for 30 days).

It is off until you add a **script property** named `MASTER_PASSWORD` in Apps Script (Project Settings → Script properties), different from the admin password, and redeploy. Don't put it in the code: this repository is public.

## Film roll, limits and Highlights

Set per wedding (admin → the wedding → **Film roll & limits**):

- **Film roll camera**: opening the upload page takes over the screen with a film camera in the wedding's colors: live viewfinder, one big shutter button, automatic winding, optional sounds (off by default), a choice of five films and a date stamp. Works held upright or sideways. 15 / 24 / 36 / unlimited shots, sent immediately with no retakes. At the end of the roll each phone gets one extra "One More Please!" shot. The camera can’t be closed until the roll is finished, so camera-roll uploading opens up afterwards (an unlimited roll can be closed any time). A web page cannot lock the phone itself: guests can still leave the browser. If the live camera is blocked, or for a flash on iPhone, the phone's own camera opens.
- **Camera-roll cap**: "Best 5/10/15/25" per guest.
- Both limits are counted on the guest's phone, so they are soft: another browser starts a fresh count.

Guests get one warning before sending a blurry or very dark photo. The couple's album opens on **Highlights**, which leaves out those and near-identical bursts; **Everything** shows all of it. Nothing is deleted. Photos uploaded before this update count as highlights.
