(() => {
  const S = window.Site, C = S.config, PAGES = S.PAGES, DT = S.DEFAULT_THEME;
  const $ = (q, r = document) => r.querySelector(q);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hexOk = v => /^#[0-9a-f]{6}$/i.test(v || '');

  const PALETTES = [
    { name: 'Warm white', bg: '#FAF8F4', ink: '#1C1B19', accent: '#1C1B19' },
    { name: 'Pure white', bg: '#FFFFFF', ink: '#111111', accent: '#111111' },
    { name: 'Linen', bg: '#F3EEE6', ink: '#2B2620', accent: '#8A6F4E' },
    { name: 'Mist', bg: '#F4F6F7', ink: '#1D2327', accent: '#3E5C6B' },
    { name: 'Blush', bg: '#FBF3F0', ink: '#3A2A28', accent: '#B5736B' },
    { name: 'Sage', bg: '#F4F6F1', ink: '#232A22', accent: '#5E7355' },
    { name: 'Sand', bg: '#F7F1E6', ink: '#33291C', accent: '#B08A4A' },
    { name: 'Night', bg: '#1A1A18', ink: '#F2EFEA', accent: '#F2EFEA' }
  ];
  const QUICK_BLOCKS = [
    { label: 'Welcome note', title: 'Welcome', body: 'Thank you for celebrating with us. Share every photo you took today — we can’t wait to see the day through your eyes.' },
    { label: 'Hashtag', title: 'Our hashtag', body: '#TheSmiths2027' },
    { label: 'Schedule', title: 'Today', body: '4:00 Ceremony\n5:00 Cocktail hour\n6:30 Dinner\n8:00 First dance' },
    { label: 'Thank you', title: 'Thank you', body: 'Your photos mean the world to us.' }
  ];
  const EMPTY_EVENT = () => ({ roll: false, shots: 15, uploadCap: 0, closed: false, logo: '', logoHeight: 44, customTheme: false, theme: {}, uploadLede: '', galleryLede: '', blocks: [] });

  let pw = sessionStorage.getItem('admin-pw') || '';
  let data = null;                 // { global, pages, events: [{ slug, title, settings }] }
  let snap = {};                   // JSON snapshots, to know what changed
  let view = { type: 'overview' };
  let pv = { page: 'home', event: '' };
  let filter = '';
  let pvTimer = null;
  const stats = {};              // slug → Drive details (photo count, size, link, shared)

  // ---------- Backend ----------
  async function post(action, extra) {
    if (!C.SCRIPT_URL || /^PASTE/.test(C.SCRIPT_URL)) throw new Error('Add your Apps Script URL to config.js first.');
    const r = await fetch(C.SCRIPT_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ action, password: pw }, extra)) });
    const d = await r.json();
    if (!d.ok) throw new Error(d.error || 'Something went wrong.');
    return d;
  }

  // ---------- Model ----------
  function normalize(d) {
    const pages = {};
    PAGES.forEach(p => { const src = (d.pages || {})[p.key] || {}; pages[p.key] = { theme: Object.assign({}, src.theme), text: Object.assign({}, src.text) }; });
    const events = (d.events || []).map(e => ({ slug: e.slug, title: e.title || '', settings: Object.assign(EMPTY_EVENT(), e.settings || {}, { theme: Object.assign({}, (e.settings || {}).theme), blocks: ((e.settings || {}).blocks || []).map(b => Object.assign({}, b)) }) }));
    return { global: Object.assign({}, S.DEFAULT_GLOBAL, d.global || {}), pages, events };
  }
  const ev = slug => data.events.find(e => e.slug === slug);
  const siteJson = () => JSON.stringify({ global: data.global, pages: data.pages });
  const evJson = e => JSON.stringify({ title: e.title, settings: e.settings });
  function takeSnap() { snap = { site: siteJson() }; data.events.forEach(e => { snap[e.slug] = evJson(e); }); }
  const siteDirty = () => snap.site !== siteJson();
  const evDirty = e => snap[e.slug] !== undefined && snap[e.slug] !== evJson(e);
  const dirtyEvents = () => data.events.filter(evDirty);
  const isDirty = () => siteDirty() || dirtyEvents().length > 0;

  const themeOf = key => Object.assign({}, DT, ...[data.pages[key].theme].map(t => ({ bg: hexOk(t.bg) ? t.bg : DT.bg, ink: hexOk(t.ink) ? t.ink : DT.ink, accent: hexOk(t.accent) ? t.accent : DT.accent })));
  const evTheme = e => { const t = e.settings.theme || {}; const base = themeOf(pv.page === 'gallery' ? 'gallery' : 'upload'); return { bg: hexOk(t.bg) ? t.bg : base.bg, ink: hexOk(t.ink) ? t.ink : base.ink, accent: hexOk(t.accent) ? t.accent : base.accent }; };
  const abs = (page, slug) => { const u = new URL(page, location.href); u.search = slug ? '?event=' + encodeURIComponent(slug) : ''; u.hash = ''; return u.href; };

  function scopeTheme(scope) {
    if (scope.startsWith('page:')) return data.pages[scope.slice(5)].theme;
    const e = ev(scope.slice(6)); return e.settings.theme;
  }

  // ---------- UI helpers ----------
  function toast(msg, bad) {
    const t = $('#toast'); t.textContent = msg; t.classList.toggle('bad', !!bad); t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), bad ? 5000 : 2600);
  }
  const colorField = (scope, key, label, val) => `
    <div><span class="lbl">${label}</span><div class="cf-row" data-scope="${scope}">
      <input type="color" data-color="${key}" value="${val}" aria-label="${label}">
      <input class="in hex" type="text" data-hex="${key}" value="${val}" maxlength="7" spellcheck="false" aria-label="${label} hex">
    </div></div>`;
  const palettes = scope => `<div class="palettes" data-scope="${scope}">${PALETTES.map((p, i) =>
    `<button type="button" class="pal" data-act="palette" data-i="${i}"><span class="chip" style="background:${p.bg}"><i style="background:${p.accent}"></i></span><span>${p.name}</span></button>`).join('')}</div>`;
  const icon = {
    up: '<svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
    del: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>'
  };

  // ---------- Sidebar ----------
  function renderSide() {
    const cur = (t, k) => view.type === t && (k === undefined || view.key === k) ? ' aria-current="true"' : '';
    const sw = t => `<span class="sw"><i style="background:${t.bg}"></i><i style="background:${t.accent}"></i></span>`;
    const q = filter.trim().toLowerCase();
    const events = data.events.filter(e => !q || e.slug.includes(q) || e.title.toLowerCase().includes(q));
    $('#side').innerHTML = `
      <button class="nav-item" data-nav="overview"${cur('overview')}><span class="t">Overview</span></button>
      <h3>Pages</h3>
      ${PAGES.map(p => `<button class="nav-item" data-nav="page" data-key="${p.key}"${cur('page', p.key)}>${sw(themeOf(p.key))}<span class="t">${p.name}</span>${pageDirty(p.key) ? '<span class="dot"></span>' : ''}</button>`).join('')}
      <h3>Weddings</h3>
      ${data.events.length > 7 ? `<div class="find"><input class="in" id="evFilter" placeholder="Find a wedding" value="${esc(filter)}"></div>` : ''}
      ${events.map(e => `<button class="nav-item" data-nav="wedding" data-key="${esc(e.slug)}"${cur('wedding', e.slug)}><span class="t">${esc(e.title.split(/\s*[·•|]\s*/)[0] || e.slug)}</span>${evDirty(e) ? '<span class="dot"></span>' : ''}</button>`).join('') || '<p class="hint" style="margin:6px 10px">No weddings yet.</p>'}
      <button class="nav-item" data-nav="post"${cur('post')}><span class="t">After the wedding</span></button>
      <button class="nav-item" data-nav="new" style="color:var(--a-ink);margin-top:4px"${cur('new')}><span class="t">+ New wedding</span></button>
      <h3>Site</h3>
      <button class="nav-item" data-nav="site"${cur('site')}><span class="t">Brand &amp; footer</span>${globalDirty() ? '<span class="dot"></span>' : ''}</button>
      <button class="nav-item" data-nav="tools"${cur('tools')}><span class="t">Tools &amp; backup</span></button>
      <button class="nav-item" data-nav="drive"${cur('drive')}><span class="t">Master override</span></button>`;
  }
  const pageDirty = key => { try { return JSON.stringify(JSON.parse(snap.site).pages[key]) !== JSON.stringify(data.pages[key]); } catch (e) { return false; } };
  const globalDirty = () => { try { return JSON.stringify(JSON.parse(snap.site).global) !== JSON.stringify(data.global); } catch (e) { return false; } };

  // ---------- Panes ----------
  function renderPane() {
    const el = $('#pane');
    const fn = { overview, page: pagePane, wedding: weddingPane, post: postPane, new: newPane, site: sitePane, tools: toolsPane, drive: drivePane }[view.type];
    el.innerHTML = `<div class="pane-inner">${fn()}</div>`;
    el.scrollTop = 0; window.scrollTo({ top: 0 });
  }

  function overview() {
    return `
      <div class="head"><div><h1>Overview</h1><p class="sub">Every page guests can see, and every wedding. Pick one to change its colors and wording.</p></div></div>
      <div class="pages-grid">${PAGES.map(p => {
        const t = themeOf(p.key);
        return `<button class="pcard" data-nav="page" data-key="${p.key}">
          <div class="thumb" style="background:${t.bg}"><i class="l1" style="background:${t.ink}"></i><i class="l2" style="background:${t.ink}"></i><i class="l3" style="background:${t.ink}"></i><i class="bt" style="background:${t.accent}"></i></div>
          <div class="meta"><b>${p.name}</b><span>${esc(p.about)}</span><small>${p.file}</small></div></button>`;
      }).join('')}</div>
      <section class="card">
        <h2>Weddings</h2><p class="sub2">Each wedding is a folder in Google Drive. Add a logo, wording and custom text boxes to any of them.</p>
        <div class="list">${data.events.map(e => `<div class="li">
          <div class="lg">${e.settings.logo ? `<img src="${e.settings.logo}" alt="">` : '<img class="reel" src="assets/reel.png" alt="">'}</div>
          <div><b>${esc(e.title)}</b><small>${esc(e.slug)} · ${e.settings.blocks.length} text box${e.settings.blocks.length === 1 ? '' : 'es'}${e.settings.customTheme ? ' · custom colors' : ''}</small></div>
          <button class="btn-a ghost sm" data-nav="wedding" data-key="${esc(e.slug)}">Edit</button></div>`).join('') || '<p class="hint">No weddings yet.</p>'}</div>
        <div style="margin-top:16px"><button class="btn-a ghost sm" data-nav="new">New wedding</button></div>
      </section>`;
  }

  function pagePane() {
    const p = PAGES.find(x => x.key === view.key), pg = data.pages[p.key], t = themeOf(p.key);
    return `
      <div class="head"><div><h1>${p.name}</h1><p class="sub">${esc(p.about)}</p></div>
        <div class="acts"><a class="btn-a ghost sm" target="_blank" rel="noopener" href="${abs(p.file, p.needsEvent && data.events[0] ? data.events[0].slug : '')}">Open page</a></div></div>
      <section class="card" data-scope="page:${p.key}">
        <h2>Colors</h2><p class="sub2">Three colors run the whole page. Everything else is shaded from them.</p>
        <div class="grid three">${colorField('page:' + p.key, 'bg', 'Background', t.bg)}${colorField('page:' + p.key, 'ink', 'Text', t.ink)}${colorField('page:' + p.key, 'accent', 'Buttons', t.accent)}</div>
        <hr class="sep" style="margin:20px 0 16px">
        <span class="lbl">Start from a palette</span>${palettes('page:' + p.key)}
        <div class="row" style="margin-top:18px">
          <button class="btn-a ghost sm" data-act="reset-colors" data-scope="page:${p.key}">Reset to default</button>
          <button class="btn-a ghost sm" data-act="colors-all" data-key="${p.key}">Use these colors on every page</button>
        </div>
      </section>
      <section class="card" data-scope="page:${p.key}">
        <h2>Wording</h2><p class="sub2">Leave a box empty to keep the built-in wording. The gray text shows what’s there now.</p>
        <div class="stack">${p.fields.map(f => `<div><label class="lbl" for="f_${f.key}">${f.label}</label>
          ${f.long ? `<textarea class="ta" id="f_${f.key}" data-text="${f.key}" rows="3" placeholder="${esc(f.def)}">${esc(pg.text[f.key] || '')}</textarea>`
                   : `<input class="in" id="f_${f.key}" data-text="${f.key}" value="${esc(pg.text[f.key] || '')}" placeholder="${esc(f.def)}">`}
          ${f.help ? `<p class="hint">${esc(f.help)}</p>` : ''}</div>`).join('')}</div>
        ${p.key === 'upload' || p.key === 'gallery' ? '<p class="hint" style="margin-top:16px">The headline on this page is each wedding’s name from Drive. Edit it under Weddings.</p>' : ''}
      </section>`;
  }

  function weddingPane() {
    const e = ev(view.key); if (!e) return '<p class="hint">That wedding is gone.</p>';
    setTimeout(() => loadStats(e.slug), 0);
    const s = e.settings, t = evTheme(e), parts = e.title.split(/\s*[·•|]\s*/);
    return `
      <div class="head"><div><h1>${esc(parts[0] || e.slug)}</h1><p class="sub">${esc(parts.slice(1).join(' · ')) || 'Wedding'} · <span style="font-family:var(--ui);font-size:14px;font-style:normal">${esc(e.slug)}</span></p></div>
        <div class="acts">
          <a class="btn-a ghost sm" target="_blank" rel="noopener" href="${abs('upload.html', e.slug)}">Upload page</a>
          ${albumUrl(e.slug) ? `<a class="btn-a ghost sm" target="_blank" rel="noopener" href="${esc(albumUrl(e.slug))}">Couple’s album</a>` : ''}
          <a class="btn-a ghost sm" target="_blank" rel="noopener" href="qr.html?event=${encodeURIComponent(e.slug)}&names=${encodeURIComponent(parts[0] || '')}&date=${encodeURIComponent(parts.slice(1).join(' · '))}">Table card</a>
        </div></div>

      <section class="card" data-scope="event:${esc(e.slug)}">
        <h2>Names &amp; date</h2><p class="sub2">The headline guests see. Put the date after a dot: “Sarah &amp; Mike · June 14, 2027”.</p>
        <input class="in" data-ev="title" value="${esc(e.title)}" aria-label="Wedding title">
      </section>

      <section class="card">
        <h2>Logo</h2><p class="sub2">Takes the reel’s place on this wedding’s pages: the header, the faint corner mark, the footer and the sending screen. It also prints on the table card and becomes the Home Screen icon.</p>
        <div class="logo-box">
          <label class="drop" id="drop">${s.logo ? `<img src="${s.logo}" alt="Logo preview">` : '<span>Drop a logo here<br>or click to choose</span>'}<input type="file" id="logoFile" accept="image/png,image/jpeg,image/webp,image/svg+xml"></label>
          <div class="stack">
            <div><span class="lbl">Logo height in header</span><div class="range-row"><input class="rg" type="range" min="24" max="96" step="2" value="${s.logoHeight}" data-ev="logoHeight" aria-label="Logo height"><output id="lhOut">${s.logoHeight}px</output></div></div>
            <div class="row"><button class="btn-a ghost sm" data-act="logo-pick" type="button">${s.logo ? 'Replace logo' : 'Choose file'}</button>${s.logo ? '<button class="btn-a danger sm" data-act="logo-remove" type="button">Remove</button>' : ''}</div>
            <p class="hint">PNG with a transparent background looks best. Large files are shrunk automatically.</p>
          </div>
        </div>
      </section>

      <section class="card" data-scope="event:${esc(e.slug)}">
        <h2>Film roll &amp; limits</h2><p class="sub2">A built-in camera with a set number of shots, and an optional cap on camera-roll uploads. Both count per guest’s phone.</p>
        <label class="switch"><input type="checkbox" data-ev="roll" ${s.roll ? 'checked' : ''}><span class="tr"></span><b>Film roll camera</b></label>
        <p class="hint">The page opens a full-screen film camera in this wedding’s colors: one big button, winds itself, sounds and a date stamp. No retakes, no editing. Guests can’t close it until the roll is finished (unlimited rolls can be closed). Then they get one “One More Please!” shot.</p>
        <div class="grid two" style="margin-top:18px">
          <div><label class="lbl" for="e_shots">Shots per roll</label><select class="sel" id="e_shots" data-ev="shots">${[[15, '15'], [24, '24'], [36, '36'], [0, 'Unlimited']].map(o => `<option value="${o[0]}"${+s.shots === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}</select></div>
          <div><label class="lbl" for="e_cap">Camera-roll uploads per guest</label><select class="sel" id="e_cap" data-ev="uploadCap">${[[0, 'No limit'], [5, 'Best 5'], [10, 'Best 10'], [15, 'Best 15'], [25, 'Best 25']].map(o => `<option value="${o[0]}"${+s.uploadCap === o[0] ? ' selected' : ''}>${o[1]}</option>`).join('')}</select></div>
        </div>
      </section>

      <section class="card" data-scope="event:${esc(e.slug)}">
        <h2>Intro wording</h2><p class="sub2">A personal line under the headline. Leave empty to use the standard wording.</p>
        <div class="stack">
          <div><label class="lbl" for="e_up">Upload page</label><textarea class="ta" id="e_up" data-ev="uploadLede" rows="2" placeholder="${esc(PAGES[1].fields[1].def)}">${esc(s.uploadLede)}</textarea></div>
          <div><label class="lbl" for="e_ga">Couple’s album</label><textarea class="ta" id="e_ga" data-ev="galleryLede" rows="2" placeholder="${esc(PAGES[2].fields[1].def)}">${esc(s.galleryLede)}</textarea></div>
        </div>
      </section>

      <section class="card" data-scope="event:${esc(e.slug)}">
        <h2>Colors</h2><p class="sub2">By default a wedding uses the page colors. Switch on to give this one its own.</p>
        <label class="switch"><input type="checkbox" data-ev="customTheme" ${s.customTheme ? 'checked' : ''}><span class="tr"></span><b>Custom colors for this wedding</b></label>
        <div id="evColors" ${s.customTheme ? '' : 'hidden'} style="margin-top:20px">
          <div class="grid three">${colorField('event:' + e.slug, 'bg', 'Background', t.bg)}${colorField('event:' + e.slug, 'ink', 'Text', t.ink)}${colorField('event:' + e.slug, 'accent', 'Buttons', t.accent)}</div>
          <hr class="sep" style="margin:20px 0 16px"><span class="lbl">Start from a palette</span>${palettes('event:' + e.slug)}
        </div>
      </section>

      <section class="card">
        <h2>Custom text boxes</h2><p class="sub2">Add a welcome, hashtag, schedule or anything else. Choose where each one shows.</p>
        <div class="stack" id="blocks">${s.blocks.map((b, i) => blockHtml(b, i, s.blocks.length)).join('')}</div>
        <div class="row" style="margin-top:${s.blocks.length ? 16 : 0}px"><button class="btn-a sm" data-act="block-add" type="button">Add text box</button>
          <span class="hint" style="margin:0">or start from</span><span class="quick">${QUICK_BLOCKS.map((q, i) => `<button class="chip-btn" type="button" data-act="block-quick" data-i="${i}">${q.label}</button>`).join('')}</span></div>
      </section>
      ${afterCard(e)}`;
  }
  function blockHtml(b, i, n) {
    return `<div class="block" data-i="${i}">
      <div class="bh"><b>Text box ${i + 1}</b><span class="row" style="gap:6px">
        <button class="icon-btn" type="button" data-act="block-up" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon.up}</button>
        <button class="icon-btn" type="button" data-act="block-down" ${i === n - 1 ? 'disabled' : ''} aria-label="Move down">${icon.down}</button>
        <button class="icon-btn" type="button" data-act="block-del" aria-label="Delete">${icon.del}</button></span></div>
      <div><label class="lbl">Title · optional</label><input class="in" data-block="title" value="${esc(b.title)}"></div>
      <div><label class="lbl">Text</label><textarea class="ta" data-block="body" rows="3">${esc(b.body)}</textarea></div>
      <div class="grid two">
        <div><label class="lbl">Show on</label><select class="sel" data-block="page"><option value="upload"${b.page === 'upload' ? ' selected' : ''}>Upload page</option><option value="gallery"${b.page === 'gallery' ? ' selected' : ''}>Gallery</option><option value="both"${b.page === 'both' ? ' selected' : ''}>Both</option></select></div>
        <div><label class="lbl">Position</label><select class="sel" data-block="pos"><option value="top"${b.pos !== 'bottom' ? ' selected' : ''}>Above the content</option><option value="bottom"${b.pos === 'bottom' ? ' selected' : ''}>Below the content</option></select></div>
      </div></div>`;
  }

  // ---------- After the wedding ----------
  const fmtBytes = n => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? Math.round(n / 1e6) + ' MB' : Math.round(n / 1e3) + ' KB';
  const albumUrl = slug => { const st = stats[slug]; return st && st.albumKey ? abs('album.html', slug) + '&key=' + st.albumKey : ''; };
  const statLine = slug => { const st = stats[slug]; return !st ? 'Checking Drive…' : st.error ? 'Couldn’t read the folder' : `${st.count} photo${st.count === 1 ? '' : 's'} · ${fmtBytes(st.bytes)}`; };
  async function loadStats(slug, force) {
    if (stats[slug] && !force) return;
    delete stats[slug];
    try { stats[slug] = await post('event-stats', { event: slug }); } catch (err) { stats[slug] = { error: err.message }; }
    if ((view.type === 'post') || (view.type === 'wedding' && view.key === slug)) { const y = window.scrollY; renderPane(); window.scrollTo({ top: y }); }
  }
  async function loadAllStats() {
    const q = data.events.filter(e => !stats[e.slug]); let i = 0;
    await Promise.all([0, 1].map(async () => { while (i < q.length) await loadStats(q[i++].slug); }));
  }
  const statusChips = e => { const st = stats[e.slug] || {}; return `<small>${e.settings.closed ? 'Uploads closed' : 'Taking uploads'} · ${st.shared ? 'Shared by link' : 'Private'}</small>`; };

  function postPane() {
    setTimeout(loadAllStats, 0);
    return `
      <div class="head"><div><h1>After the wedding</h1><p class="sub">Close uploads, hand the folder to the couple, download everything, or clear a wedding out.</p></div></div>
      <section class="card"><div class="list">${data.events.map(e => { const st = stats[e.slug] || {}; return `<div class="li" style="grid-template-columns:44px minmax(0,1fr) auto">
        <div class="lg">${e.settings.logo ? `<img src="${e.settings.logo}" alt="">` : '<img class="reel" src="assets/reel.png" alt="">'}</div>
        <div><b>${esc(e.title)}</b><small>${esc(statLine(e.slug))} · ${e.settings.closed ? 'Uploads closed' : 'Taking uploads'} · ${st.shared ? 'Shared by link' : 'Private'}</small></div>
        <div class="row" style="gap:6px">
          ${st.url ? `<a class="btn-a ghost sm" target="_blank" rel="noopener" href="${esc(st.url)}">View in Drive</a><a class="btn-a ghost sm" target="_blank" rel="noopener" href="${esc(st.url)}" data-act="dl-hint">Download</a>` : ''}
          ${st.albumKey ? `<button class="btn-a ghost sm" data-act="copy-album" data-slug="${esc(e.slug)}" type="button">Copy album link</button>` : ''}
          <button class="btn-a ghost sm" data-nav="wedding" data-key="${esc(e.slug)}">Manage</button></div></div>`; }).join('') || '<p class="hint">No weddings yet.</p>'}</div></section>`;
  }

  function afterCard(e) {
    const st = stats[e.slug];
    return `
      <section class="card" data-scope="event:${esc(e.slug)}">
        <h2>After the wedding</h2><p class="sub2">${esc(statLine(e.slug))}${st && st.last ? ' · last photo ' + new Date(st.last).toLocaleDateString() : ''}</p>
        <div class="stack">
          <div>
            <span class="lbl">Couple’s album</span>
            <p class="hint" style="margin:0 0 10px">Guests only upload; they never see the album. Send the couple this private link after the wedding. Anyone who has it can view and share it.</p>
            ${!st ? '<span class="hint" style="margin:0">Loading…</span>' : albumUrl(e.slug) ? `
              <div class="row"><span class="code" style="flex:1;min-width:200px">${esc(albumUrl(e.slug))}</span></div>
              <div class="row" style="margin-top:10px"><button class="btn-a sm" data-act="copy-album" data-slug="${esc(e.slug)}" type="button">Copy link</button>
                <a class="btn-a ghost sm" target="_blank" rel="noopener" href="${esc(albumUrl(e.slug))}">Open album</a>
                <button class="btn-a ghost sm" data-act="album-rotate" type="button">Make a new link</button>
                <button class="btn-a danger sm" data-act="album-revoke" type="button">Turn off</button></div>`
              : '<button class="btn-a sm" data-act="album-create" type="button">Create album link</button>'}
          </div>
          <hr class="sep">
          <div class="row">
            ${st && st.url ? `<a class="btn-a ghost sm" target="_blank" rel="noopener" href="${esc(st.url)}">View in Drive</a><a class="btn-a ghost sm" target="_blank" rel="noopener" href="${esc(st.url)}" data-act="dl-hint">Download everything</a>` : '<span class="hint" style="margin:0">Loading Drive details…</span>'}
          </div>
          <label class="switch"><input type="checkbox" data-ev="closed" ${e.settings.closed ? 'checked' : ''}><span class="tr"></span><b>Stop accepting uploads</b></label>
          <p class="hint" style="margin-top:-6px">Guests who scan the code see a thank-you page instead. Save to apply.</p>
          <label class="switch"><input type="checkbox" data-act="share-toggle" ${st && st.shared ? 'checked' : ''} ${st && st.url ? '' : 'disabled'}><span class="tr"></span><b>Anyone with the Drive link can view the folder</b></label>
          <p class="hint" style="margin-top:-6px">Turn on, then send the couple the Drive link. This takes effect right away; it doesn’t need Save.</p>
          ${st && st.shared ? `<div class="row"><span class="code" style="flex:1">${esc(st.url)}</span><button class="btn-a ghost sm" data-act="copy-drive" type="button">Copy</button></div>` : ''}
        </div>
      </section>
      <section class="card">
        <h2 style="color:var(--a-warn)">Delete this wedding</h2>
        <p class="sub2">Moves the Drive folder and every photo in it to the Drive trash and removes the wedding from the site. Drive keeps trashed items for 30 days. Guest links stop working immediately.</p>
        <button class="btn-a danger sm" data-act="delete-event" type="button">Delete wedding…</button>
      </section>`;
  }

  function newPane() {
    return `
      <div class="head"><div><h1>New wedding</h1><p class="sub">This makes the folder in Google Drive. Guests can only upload to folders that exist.</p></div></div>
      <form class="card" id="newForm" autocomplete="off"><div class="stack">
        <div><label class="lbl" for="nSlug">Folder name</label><input class="in" id="nSlug" placeholder="smith-wedding" autocapitalize="off" spellcheck="false" required><p class="hint">Lowercase letters, numbers and dashes. This is the event code guests can type.</p></div>
        <div class="grid two"><div><label class="lbl" for="nNames">Names</label><input class="in" id="nNames" placeholder="Sarah &amp; Mike"></div><div><label class="lbl" for="nDate">Date</label><input class="in" id="nDate" placeholder="June 14, 2027"></div></div>
        <div class="row"><button class="btn-a" type="submit" id="nBtn">Create wedding</button></div>
      </div></form>`;
  }

  function sitePane() {
    const g = data.global;
    return `
      <div class="head"><div><h1>Brand &amp; footer</h1><p class="sub">What appears around every page. Wedding logos replace the header mark on that wedding’s pages.</p></div></div>
      <section class="card" data-scope="global"><h2>Header &amp; footer</h2><p class="sub2">&nbsp;</p>
        <div class="stack">
          <div><label class="lbl" for="g_name">Name beside the reel</label><input class="in" id="g_name" data-global="siteName" value="${esc(g.siteName)}" placeholder="${esc(S.DEFAULT_GLOBAL.siteName)}"></div>
          <div><label class="lbl" for="g_foot">Footer line</label><input class="in" id="g_foot" data-global="footerText" value="${esc(g.footerText)}" placeholder="${esc(S.DEFAULT_GLOBAL.footerText)}"></div>
        </div></section>
      <section class="card" data-scope="global"><h2>Reel watermark</h2><p class="sub2">The black reel that sits, barely there, in the corner of each page.</p>
        <label class="switch"><input type="checkbox" data-global="reel" ${g.reel !== false ? 'checked' : ''}><span class="tr"></span><b>Show the watermark</b></label>
        <div style="margin-top:18px"><span class="lbl">Strength</span><div class="range-row"><input class="rg" type="range" min="1" max="15" step="1" value="${g.reelOpacity}" data-global="reelOpacity" aria-label="Watermark strength"><output id="roOut">${g.reelOpacity}%</output></div></div>
      </section>`;
  }

  function toolsPane() {
    return `
      <div class="head"><div><h1>Tools &amp; backup</h1><p class="sub">Table cards, a backup of everything you’ve set, and how to change the password.</p></div></div>
      <section class="card"><h2>Table cards</h2><p class="sub2">Printable 5 × 7 cards with a QR code. They pick up each wedding’s logo and the Table card colors.</p>
        <a class="btn-a ghost sm" href="qr.html">Open the card maker</a></section>
      <section class="card"><h2>Backup</h2><p class="sub2">Download every setting (including logos) as one file, or restore from one. Restoring only fills the form; nothing changes until you save.</p>
        <div class="row"><button class="btn-a ghost sm" data-act="export" type="button">Download backup</button>
        <label class="btn-a ghost sm" style="cursor:pointer">Restore from file<input type="file" id="importFile" accept="application/json" hidden></label></div></section>
      <section class="card"><h2>Password</h2><p class="sub2">It lives in your Apps Script project, not on the website.</p>
        <ol class="steps-l"><li>Open the project at script.google.com.</li><li>Project Settings (gear) → Script properties.</li><li>Edit <span class="code" style="padding:2px 6px">ADMIN_PASSWORD</span>, then Deploy → Manage deployments → New version.</li></ol></section>`;
  }

  // ---------- Master override ----------
  let master = '';               // kept in memory only, so closing the tab locks it again
  let drive = null;              // the folder on screen: { path, items, more }

  function drivePane() {
    const head = '<div class="head"><div><h1>Master override</h1><p class="sub">Delete any folder or file in the site’s Drive folder, including every wedding and photo. Deleted things sit in the Drive trash for 30 days.</p></div></div>';
    if (!drive) return `${head}<section class="card"><h2>Unlock</h2><p class="sub2">Enter the master password. It is the MASTER_PASSWORD script property in your Apps Script project.</p>
      <form id="masterForm" class="row"><input class="in" id="masterPw" type="password" autocomplete="off" aria-label="Master password" style="max-width:280px"><button class="btn-a sm" type="submit">Unlock</button></form></section>`;
    const crumbs = [{ id: '', name: 'Site folder' }, ...drive.path].map(c => `<button type="button" class="btn-a ghost sm" data-act="drive-open" data-id="${esc(c.id)}">${esc(c.name)}</button>`).join(' › ');
    return `${head}<section class="card"><div class="row" style="flex-wrap:wrap">${crumbs}</div>
      <div class="list" style="margin-top:12px">${drive.items.map((it, i) => `<div class="li">
        <input type="checkbox" data-pick="${i}" aria-label="Select ${esc(it.name)}">
        <div><b>${it.folder ? '📁 ' : ''}${esc(it.name)}</b><small>${it.folder ? 'Folder and everything in it' : `${(it.size / 1048576).toFixed(1)} MB`}</small></div>
        ${it.folder ? `<button type="button" class="btn-a ghost sm" data-act="drive-open" data-id="${esc(it.id)}">Open</button>` : '<span></span>'}</div>`).join('') || '<p class="hint">Nothing in here.</p>'}</div>
      ${drive.more ? '<p class="hint">Only the first 500 are shown. Delete some to see the rest.</p>' : ''}
      <div class="row" style="margin-top:16px;flex-wrap:wrap">
        <button class="btn-a ghost sm" data-act="drive-all" type="button">Select all</button>
        <button class="btn-a danger sm" data-act="drive-delete" type="button">Delete selected…</button></div></section>
      <section class="card"><h2>Delete everything</h2><p class="sub2">Every wedding, every photo and all saved settings.</p>
        <button class="btn-a danger sm" data-act="drive-nuke" type="button">Delete everything…</button></section>`;
  }

  async function openFolder(id) {
    try {
      drive = await post('drive-list', { master, folder: id || '' });
      if (view.type === 'drive') renderPane();
    } catch (err) { toast(err.message, true); }
  }

  async function driveDelete(all) {
    const items = all ? [] : [...document.querySelectorAll('[data-pick]:checked')].map(c => drive.items[+c.dataset.pick]);
    if (!all && !items.length) return toast('Tick what you want to delete first.', true);
    if (isDirty()) return toast('Save or discard your other changes first.', true);
    const word = all ? 'DELETE EVERYTHING' : 'DELETE';
    const what = all ? 'EVERY wedding, photo and setting on the site' : `${items.length} item${items.length === 1 ? '' : 's'} (${items.slice(0, 5).map(i => i.name).join(', ')}${items.length > 5 ? '…' : ''})`;
    const typed = prompt(`This moves ${what} to the Drive trash. You can restore it from the trash for 30 days.\n\nType ${word} to confirm.`);
    if (typed === null) return;
    if (typed.trim() !== word) return toast('That didn’t match, so nothing was deleted.', true);
    try {
      const r = await post('drive-delete', { master, all, items: items.map(i => ({ id: i.id, folder: i.folder })) });
      const here = all || !drive.path.length ? '' : drive.path[drive.path.length - 1].id;
      await load(true);
      Object.keys(stats).forEach(k => delete stats[k]);
      await openFolder(here);
      toast(r.failed ? `${r.deleted} deleted, ${r.failed} could not be (someone else may own them).` : `${r.deleted} moved to the Drive trash.`, !!r.failed);
    } catch (err) { toast(err.message, true); }
  }

  document.addEventListener('submit', async e => {
    if (e.target.id !== 'masterForm') return;
    e.preventDefault(); master = $('#masterPw').value; if (master) openFolder('');
  });

  // ---------- Preview ----------
  function renderPvBar() {
    $('#pvPages').innerHTML = PAGES.map(p => `<button type="button" data-pvp="${p.key}" aria-pressed="${pv.page === p.key}">${p.name.replace('Table card', 'Card')}</button>`).join('');
    const sel = $('#pvEvent');
    sel.innerHTML = data.events.map(e => `<option value="${esc(e.slug)}"${e.slug === pv.event ? ' selected' : ''}>${esc(e.title.split(/\s*[·•|]\s*/)[0] || e.slug)}</option>`).join('') || '<option value="">No weddings</option>';
    sel.hidden = !PAGES.find(p => p.key === pv.page).needsEvent && pv.page !== 'card';
  }
  function pvUrl() {
    const p = PAGES.find(x => x.key === pv.page), q = new URLSearchParams();
    if ((p.needsEvent || pv.page === 'card') && pv.event) q.set('event', pv.event);
    if (pv.page === 'card' && pv.event) { const t = (ev(pv.event) || {}).title || ''; q.set('names', t.split(/\s*[·•|]\s*/)[0]); q.set('date', t.split(/\s*[·•|]\s*/).slice(1).join(' · ')); }
    if (pv.page === 'gallery' && stats[pv.event] && stats[pv.event].albumKey) q.set('key', stats[pv.event].albumKey);
    q.set('preview', '1');
    return p.file + '?' + q.toString();
  }
  function loadPreview() {
    const f = $('#pvIframe'), url = pvUrl();
    if (f.dataset.url !== url) { f.dataset.url = url; f.src = url; } else sendPreview();
  }
  function sendPreview() {
    clearTimeout(pvTimer);
    pvTimer = setTimeout(() => {
      const f = $('#pvIframe'); if (!f.contentWindow || !data) return;
      const e = pv.event ? ev(pv.event) : null;
      const settings = { global: data.global, pages: data.pages, event: e ? Object.assign({ title: e.title }, e.settings) : null };
      f.contentWindow.postMessage({ type: 'site-preview', settings }, location.origin);
    }, 60);
  }
  $('#pvIframe').addEventListener('load', sendPreview);

  function syncPreviewToView() {
    if (view.type === 'page') pv.page = view.key;
    else if (view.type === 'wedding') { pv.event = view.key; if (pv.page !== 'upload' && pv.page !== 'gallery' && pv.page !== 'card') pv.page = 'upload'; }
    else if (view.type === 'site' || view.type === 'overview' || view.type === 'tools' || view.type === 'drive') { /* keep whatever is showing */ }
    if (!pv.event && data.events[0]) pv.event = data.events[0].slug;
    renderPvBar(); loadPreview();
  }

  // ---------- Status / save ----------
  function refreshStatus() {
    const d = isDirty(), n = (siteDirty() ? 1 : 0) + dirtyEvents().length;
    $('#status').className = 'status' + (d ? ' dirty' : '');
    $('#statusText').textContent = d ? `Unsaved changes` : 'All changes saved';
    $('#save').disabled = !d; $('#discard').disabled = !d;
    $('#save').textContent = d && n > 1 ? `Save ${n} changes` : 'Save changes';
    sendPreview();
  }
  function touch() { refreshStatus(); renderSide(); }

  async function save() {
    const btn = $('#save'); btn.disabled = true; $('#statusText').textContent = 'Saving…';
    try {
      if (siteDirty()) await post('save-site', { global: data.global, pages: data.pages });
      for (const e of dirtyEvents()) await post('save-event', { event: e.slug, title: e.title, settings: e.settings });
      takeSnap(); toast('Saved. Guests will see it within a minute.');
      try { Object.keys(localStorage).filter(k => k.startsWith('site-settings-v2:')).forEach(k => localStorage.removeItem(k)); } catch (er) {}
    } catch (err) { toast(err.message, true); }
    refreshStatus(); renderSide();
  }
  async function discard() {
    if (!confirm('Throw away your unsaved changes?')) return;
    await load(true); toast('Changes discarded.');
  }
  window.addEventListener('beforeunload', e => { if (data && isDirty()) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- Navigation ----------
  function go(type, key) {
    view = { type, key };
    renderSide(); renderPane(); syncPreviewToView();
    $('#preview').classList.remove('open');
  }

  // ---------- Events ----------
  document.addEventListener('click', e => {
    const nav = e.target.closest('[data-nav]');
    if (nav) { go(nav.dataset.nav, nav.dataset.key); return; }
    const pvp = e.target.closest('[data-pvp]');
    if (pvp) { pv.page = pvp.dataset.pvp; renderPvBar(); loadPreview(); return; }
    const dev = e.target.closest('[data-dev]');
    if (dev) { document.querySelectorAll('[data-dev]').forEach(b => b.setAttribute('aria-pressed', b === dev)); $('#pvFrame').classList.toggle('mobile', dev.dataset.dev === 'mobile'); return; }
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    const sc = a.closest('[data-scope]');
    if (act === 'palette') { const p = PALETTES[+a.dataset.i], t = scopeTheme(sc.dataset.scope); t.bg = p.bg; t.ink = p.ink; t.accent = p.accent; if (sc.dataset.scope.startsWith('event:')) { /* keep toggle as is */ } renderPane(); touch(); }
    else if (act === 'reset-colors') { const sc2 = a.dataset.scope, t = scopeTheme(sc2); delete t.bg; delete t.ink; delete t.accent; renderPane(); touch(); }
    else if (act === 'colors-all') { const src = themeOf(a.dataset.key); PAGES.forEach(p => { if (p.key !== 'card') Object.assign(data.pages[p.key].theme, src); }); renderPane(); touch(); toast('Applied to Home, Upload and Gallery.'); }
    else if (act === 'logo-pick') $('#logoFile').click();
    else if (act === 'logo-remove') { ev(view.key).settings.logo = ''; renderPane(); touch(); }
    else if (act.startsWith('block-')) blockAction(act, a);
    else if (act === 'export') exportBackup();
    else if (act === 'dl-hint') toast('In Drive, open the folder menu (⋮ or right-click) → Download. Drive zips it for you.');
    else if (act === 'copy-drive') { navigator.clipboard.writeText(stats[view.key].url).then(() => toast('Link copied.')); }
    else if (act === 'delete-event') deleteEvent(view.key);
    else if (act === 'drive-open') openFolder(a.dataset.id);
    else if (act === 'drive-all') { const boxes = [...document.querySelectorAll('[data-pick]')], on = boxes.some(c => !c.checked); boxes.forEach(c => { c.checked = on; }); }
    else if (act === 'drive-delete') driveDelete(false);
    else if (act === 'drive-nuke') driveDelete(true);
    else if (act === 'copy-album') { const u = albumUrl(a.dataset.slug || view.key); navigator.clipboard.writeText(u).then(() => toast('Album link copied. Send it to the couple.')); }
    else if (act === 'album-create') albumAction(view.key, {}, 'Album link created.');
    else if (act === 'album-rotate') { if (confirm('Make a new link? The old one stops working right away, so send the couple the new one.')) albumAction(view.key, { rotate: true }, 'New link made. The old one no longer works.'); }
    else if (act === 'album-revoke') { if (confirm('Turn the album off? Nobody, including the couple, can open it until you make a new link.')) albumAction(view.key, { revoke: true }, 'Album turned off.'); }
  });

  async function albumAction(slug, extra, msg) {
    try { const r = await post('album-key', Object.assign({ event: slug }, extra)); stats[slug] = Object.assign(stats[slug] || {}, { albumKey: r.key }); toast(msg); }
    catch (err) { toast(err.message, true); }
    const y = window.scrollY; renderPane(); window.scrollTo({ top: y });
  }

  async function deleteEvent(slug) {
    const e = ev(slug); if (!e) return;
    const typed = prompt(`This moves “${e.title}” and all its photos to the Drive trash, and removes it from the site.\n\nType ${slug} to confirm.`);
    if (typed === null) return;
    if (typed.trim() !== slug) return toast('That didn’t match, so nothing was deleted.', true);
    try {
      await post('delete-event', { event: slug });
      data.events = data.events.filter(x => x.slug !== slug); delete snap[slug]; delete stats[slug];
      if (pv.event === slug) pv.event = data.events[0] ? data.events[0].slug : '';
      toast('Moved to the Drive trash.'); go('post');
    } catch (err) { toast(err.message, true); }
  }

  function blockAction(act, a) {
    const s = ev(view.key).settings, box = a.closest('.block'), i = box ? +box.dataset.i : -1;
    if (act === 'block-add') { if (s.blocks.length >= 12) return toast('That’s the limit: 12 text boxes.', true); s.blocks.push({ title: '', body: '', page: 'upload', pos: 'top' }); }
    else if (act === 'block-quick') { if (s.blocks.length >= 12) return toast('That’s the limit: 12 text boxes.', true); const q = QUICK_BLOCKS[+a.dataset.i]; s.blocks.push({ title: q.title, body: q.body, page: 'upload', pos: 'top' }); }
    else if (act === 'block-del') s.blocks.splice(i, 1);
    else if (act === 'block-up' && i > 0) s.blocks.splice(i - 1, 0, s.blocks.splice(i, 1)[0]);
    else if (act === 'block-down' && i < s.blocks.length - 1) s.blocks.splice(i + 1, 0, s.blocks.splice(i, 1)[0]);
    const y = window.scrollY; renderPane(); window.scrollTo({ top: y }); touch();
  }

  document.addEventListener('input', e => {
    const t = e.target;
    const sc = t.closest('[data-scope]');
    if (t.dataset.color || t.dataset.hex) {
      const key = t.dataset.color || t.dataset.hex, v = t.value;
      if (t.dataset.hex && !hexOk(v)) return;
      const th = scopeTheme(sc.dataset.scope); th[key] = v.toUpperCase();
      const row = t.closest('.cf-row');
      row.querySelector('[data-color]').value = v.toLowerCase(); row.querySelector('[data-hex]').value = v.toUpperCase();
      return touch();
    }
    if (t.dataset.text !== undefined) {
      const k = sc.dataset.scope.slice(5); data.pages[k].text[t.dataset.text] = t.value; return refreshStatus();
    }
    if (t.dataset.global) {
      const k = t.dataset.global; data.global[k] = t.type === 'checkbox' ? t.checked : t.type === 'range' ? +t.value : t.value;
      if (k === 'reelOpacity') $('#roOut').textContent = t.value + '%';
      return t.type === 'checkbox' ? touch() : refreshStatus();
    }
    if (t.dataset.ev) {
      const e2 = ev(view.key), k = t.dataset.ev;
      if (k === 'title') { e2.title = t.value; return refreshStatus(); }
      if (k === 'customTheme') { e2.settings.customTheme = t.checked; $('#evColors').hidden = !t.checked; if (t.checked && !hexOk(e2.settings.theme.bg)) Object.assign(e2.settings.theme, evTheme(e2)); return touch(); }
      if (k === 'logoHeight') { e2.settings.logoHeight = +t.value; $('#lhOut').textContent = t.value + 'px'; return refreshStatus(); }
      if (t.type === 'checkbox') { e2.settings[k] = t.checked; return touch(); }
      if (k === 'shots' || k === 'uploadCap') { e2.settings[k] = +t.value; return refreshStatus(); }
      e2.settings[k] = t.value; return refreshStatus();
    }
    if (t.dataset.block) {
      const i = +t.closest('.block').dataset.i; ev(view.key).settings.blocks[i][t.dataset.block] = t.value; return refreshStatus();
    }
    if (t.id === 'evFilter') { filter = t.value; const pos = t.selectionStart; renderSide(); const f = $('#evFilter'); f.focus(); f.setSelectionRange(pos, pos); }
  });
  document.addEventListener('change', async e => {
    if (e.target.dataset.act === 'share-toggle') {
      const slug = view.key, on = e.target.checked;
      try { const r = await post('share-event', { event: slug, on }); stats[slug].shared = r.shared; toast(r.shared ? 'Anyone with the link can view the folder.' : 'The folder is private again.'); }
      catch (err) { toast(err.message, true); e.target.checked = !on; }
      const y = window.scrollY; renderPane(); window.scrollTo({ top: y }); return;
    }
    if (e.target.id === 'logoFile' && e.target.files[0]) return takeLogo(e.target.files[0]);
    if (e.target.id === 'pvEvent') { pv.event = e.target.value; loadPreview(); }
    if (e.target.id === 'importFile' && e.target.files[0]) return importBackup(e.target.files[0]);
    if (e.target.dataset.block === 'page' || e.target.dataset.block === 'pos') refreshStatus();
  });
  ['dragover', 'dragleave', 'drop'].forEach(n => document.addEventListener(n, e => {
    const d = e.target.closest && e.target.closest('#drop'); if (!d) return;
    e.preventDefault(); d.classList.toggle('over', n === 'dragover');
    if (n === 'drop' && e.dataTransfer.files[0]) takeLogo(e.dataTransfer.files[0]);
  }));

  // ---------- Logo ----------
  function takeLogo(file) {
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) return toast('Use a PNG, JPG, WebP or SVG file.', true);
    const rd = new FileReader();
    rd.onload = () => {
      const done = url => {
        if (url.length > 650000) return toast('That logo is too large even after shrinking. Try a simpler file.', true);
        ev(view.key).settings.logo = url; renderPane(); touch(); toast('Logo added. Save to publish it.');
      };
      if (file.type === 'image/svg+xml') return done(rd.result);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 900 / img.width, 300 / img.height), w = Math.round(img.width * k), h = Math.round(img.height * k);
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        let url = c.toDataURL('image/png');
        if (url.length > 600000) url = c.toDataURL('image/webp', .9);
        done(url);
      };
      img.onerror = () => toast('That image couldn’t be read.', true);
      img.src = rd.result;
    };
    rd.readAsDataURL(file);
  }

  // ---------- Backup ----------
  function exportBackup() {
    const out = { exported: new Date().toISOString(), global: data.global, pages: data.pages, events: data.events.map(e => ({ slug: e.slug, title: e.title, settings: e.settings })) };
    const a = document.createElement('a'); a.download = 'site-settings-backup.json';
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })); a.click();
  }
  function importBackup(file) {
    file.text().then(txt => {
      const d = JSON.parse(txt), n = normalize({ global: d.global, pages: d.pages, events: [] });
      data.global = n.global; data.pages = n.pages;
      (d.events || []).forEach(be => { const e = ev(be.slug); if (e) { e.title = be.title || e.title; e.settings = normalize({ events: [{ slug: be.slug, settings: be.settings }] }).events[0].settings; } });
      renderSide(); renderPane(); touch(); toast('Backup loaded. Review it, then save.');
    }).catch(() => toast('That file isn’t a backup.', true));
  }

  // ---------- New wedding ----------
  document.addEventListener('submit', async e => {
    if (e.target.id !== 'newForm') return;
    e.preventDefault();
    const slug = S.slugify($('#nSlug').value), names = $('#nNames').value.trim(), date = $('#nDate').value.trim();
    if (!slug || slug.length < 2) return toast('Give the folder a name first.', true);
    const btn = $('#nBtn'); btn.disabled = true; btn.textContent = 'Creating…';
    try {
      await post('create-event', { event: slug, title: [names, date].filter(Boolean).join(' · ') });
      const e2 = { slug, title: [names, date].filter(Boolean).join(' · ') || slug, settings: EMPTY_EVENT() };
      data.events.unshift(e2); snap[slug] = evJson(e2);
      toast('Wedding created.'); go('wedding', slug);
    } catch (err) { toast(err.message, true); btn.disabled = false; btn.textContent = 'Create wedding'; }
  });

  // ---------- Boot ----------
  async function load(keepView) {
    const d = await post('admin-load');
    data = normalize(d); takeSnap();
    if (!keepView) view = { type: 'overview' };
    if (view.type === 'wedding' && !ev(view.key)) view = { type: 'overview' };
    $('#gate').hidden = true; $('#app').hidden = false;
    renderSide(); renderPane(); syncPreviewToView(); refreshStatus();
  }

  $('#gateForm').addEventListener('submit', async e => {
    e.preventDefault(); pw = $('#pw').value; if (!pw) return;
    const b = $('#gateBtn'); b.disabled = true; b.textContent = 'Checking…'; $('#gateErr').textContent = '';
    try { await load(); sessionStorage.setItem('admin-pw', pw); }
    catch (err) { $('#gateErr').textContent = /unknown action/i.test(err.message) ? 'The backend needs the newest Code.gs. See the README, step 2.' : err.message; }
    b.disabled = false; b.textContent = 'Sign in';
  });
  $('#save').onclick = save; $('#discard').onclick = discard;
  $('#pvToggle').onclick = () => $('#preview').classList.toggle('open');
  if (pw) load().catch(() => { sessionStorage.removeItem('admin-pw'); pw = ''; });
})();
