// Shared engine for every page. Load in <head> after config.js.
//  - helpers (slugify, links, backend calls)
//  - the page list the admin edits (PAGES)
//  - theming: colors, text, logo and custom text boxes from the saved settings
window.Site = (() => {
  const C = window.UPLOAD_CONFIG || {};
  const root = document.documentElement;
  const pageKey = root.dataset.page || '';

  // "Smith Wedding" → "smith-wedding". Event codes match Drive folder names.
  const slugify = s => String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const event = slugify(new URLSearchParams(location.search).get('event'));
  const link = (page, slug) => `${page}?event=${encodeURIComponent(slug || event)}`;

  async function api(action, slug, fresh) {
    const url = `${C.SCRIPT_URL}?action=${action}&event=${encodeURIComponent(slug || event)}` + (fresh ? `&t=${Date.now()}` : '');
    const r = await fetch(url);
    return r.json();
  }

  // The Drive folder description is the title: "Sarah & Mike · June 14, 2027".
  // The first part becomes the headline; anything after the dot becomes the tracked line under it.
  function showTitle(title, headingEl, metaEl) {
    const parts = String(title || '').split(/\s*[·•|]\s*/).filter(Boolean);
    headingEl.textContent = parts[0] || title;
    if (metaEl) {
      metaEl.textContent = parts.slice(1).join(' · ');
      metaEl.hidden = parts.length < 2;
    }
  }

  // ---------- What the admin can edit ----------
  const DEFAULT_THEME = { bg: '#FAF8F4', ink: '#1C1B19', accent: '#1C1B19' };
  const DEFAULT_GLOBAL = { siteName: 'Guest photos', footerText: 'Every photo, in one place.', reel: true, reelOpacity: 3 };

  const PAGES = [
    { key: 'home', name: 'Home', file: 'index.html', needsEvent: false,
      about: 'Where guests land without a link. They type an event code to find their wedding.',
      fields: [
        { key: 'eyebrow', label: 'Small label', def: 'Guest photos' },
        { key: 'title', label: 'Headline', def: 'Every guest is a second camera.' },
        { key: 'lede', label: 'Intro', def: 'Scan the card on your table to send your photos straight to the couple. Have an event code instead? Enter it below.', long: true },
        { key: 'codeLabel', label: 'Code field label', def: 'Event code' },
        { key: 'findBtn', label: 'Button', def: 'Find the event' },
        { key: 'step1Title', label: 'Step 1 title', def: 'Scan' },
        { key: 'step1Text', label: 'Step 1 text', def: 'Point your phone camera at the card on your table. No app, no account.', long: true },
        { key: 'step2Title', label: 'Step 2 title', def: 'Choose and edit' },
        { key: 'step2Text', label: 'Step 2 text', def: 'Pick your photos and give them a look, or send them as shot. They upload while you get back to the party.', long: true },
        { key: 'step3Title', label: 'Step 3 title', def: 'Now showing' },
        { key: 'step3Text', label: 'Step 3 text', def: 'Everything lands in one gallery for the couple, alongside what everyone else caught.', long: true }
      ] },
    { key: 'upload', name: 'Upload', file: 'upload.html', needsEvent: true,
      about: 'What guests see after scanning the QR code: choose photos, edit, send.',
      fields: [
        { key: 'eyebrow', label: 'Small label', def: 'Guest photos' },
        { key: 'lede', label: 'Intro', def: 'Send the couple what you shot today. Give each photo a look if you like, or leave it as shot.', long: true },
        { key: 'nameLabel', label: 'Name field label', def: 'Your name · optional' },
        { key: 'addBtn', label: 'Add photos button', def: 'Add photos' },
        { key: 'sendingNote', label: 'While sending', def: 'Keep this page open until we’re wrapped.' },
        { key: 'doneTitle', label: 'When finished: title', def: 'Wrapped. Thank you.' },
        { key: 'doneText', label: 'When finished: message', def: '', long: true, help: 'Optional. Use {count} for “3 photos”. Leave empty for the standard message.' }
      ] },
    { key: 'gallery', name: 'Gallery', file: 'gallery.html', needsEvent: true,
      about: 'Every photo guests shared for one wedding, in a grid with a full-screen viewer.',
      fields: [
        { key: 'eyebrow', label: 'Small label', def: 'Now showing' },
        { key: 'lede', label: 'Intro', def: 'Every photo your guests shared, in one place.', long: true },
        { key: 'addBtn', label: 'Add photos button', def: 'Add your photos' },
        { key: 'emptyTitle', label: 'Empty gallery: title', def: 'Lights down.' },
        { key: 'emptyText', label: 'Empty gallery: message', def: 'No photos yet. Be the first to add one.', long: true }
      ] },
    { key: 'card', name: 'Table card', file: 'qr.html', needsEvent: false, tool: true,
      about: 'The printable 5 × 7 card with the QR code. Colors here are the card’s own.',
      fields: [
        { key: 'cardCopy', label: 'Line under the QR code', def: 'Scan with your phone camera to share the photos you took today.', long: true }
      ] }
  ];

  // ---------- Settings: cached copy first (no flash), then the live one ----------
  const KEY = 'site-settings-v2:' + (event || '_');
  let settings = { global: {}, pages: {}, event: null };
  try { settings = JSON.parse(localStorage.getItem(KEY)) || settings; } catch (e) {}
  let locked = false; // true once the admin preview has sent its own copy

  const hexOk = v => /^#[0-9a-f]{6}$/i.test(v || '');
  function lum(hex) {
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4));
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  }
  const onColor = hex => (lum(hex) > .42 ? '#1C1B19' : '#FFFFFF');

  function themeFor(s, key) {
    const pg = ((s.pages || {})[key] || {}).theme || {};
    const ev = s.event && s.event.customTheme ? (s.event.theme || {}) : {};
    const out = Object.assign({}, DEFAULT_THEME);
    [pg, ev].forEach(src => ['bg', 'ink', 'accent'].forEach(k => { if (hexOk(src[k])) out[k] = src[k]; }));
    return out;
  }

  function paintTheme(target, t) {
    target.style.setProperty('--bg', t.bg);
    target.style.setProperty('--ink', t.ink);
    target.style.setProperty('--accent', t.accent);
    target.style.setProperty('--on-accent', onColor(t.accent));
  }

  // Returns the text to show for a field: wedding override, then page setting, then the built-in copy.
  function text(key, s) {
    s = s || settings;
    const ev = s.event || {};
    if (pageKey === 'upload' && key === 'lede' && ev.uploadLede) return ev.uploadLede;
    if (pageKey === 'gallery' && key === 'lede' && ev.galleryLede) return ev.galleryLede;
    const v = (((s.pages || {})[pageKey] || {}).text || {})[key];
    if (typeof v === 'string' && v.trim()) return v;
    const f = ((PAGES.find(p => p.key === pageKey) || {}).fields || []).find(f => f.key === key);
    return f ? f.def : '';
  }

  function renderBrand(s) {
    const g = Object.assign({}, DEFAULT_GLOBAL, s.global || {});
    const ev = s.event || {};
    document.querySelectorAll('.brand').forEach(b => {
      b.textContent = '';
      if (ev.logo) {
        const i = document.createElement('img');
        i.className = 'brand-logo'; i.src = ev.logo; i.alt = ev.title || 'Logo';
        b.append(i);
        b.style.setProperty('--logo-h', (ev.logoHeight || 44) + 'px');
      } else {
        const r = document.createElement('img');
        r.className = 'brand-reel'; r.src = 'assets/reel.png'; r.alt = '';
        const n = document.createElement('span');
        n.className = 'brand-name'; n.textContent = g.siteName;
        b.append(r, n);
      }
      if (event && b.dataset.eventLink) b.href = link(b.dataset.eventLink);
    });
  }

  function renderBlocks(s) {
    const ev = s.event || {};
    const blocks = (ev.blocks || []).filter(b => (b.body || b.title) && (b.page === 'both' || b.page === pageKey || (!b.page && pageKey === 'upload')));
    document.querySelectorAll('[data-blocks]').forEach(box => {
      box.textContent = '';
      const pos = box.dataset.blocks;
      blocks.filter(b => (b.pos || 'top') === pos).forEach(b => {
        const sec = document.createElement('section'); sec.className = 'custom-block';
        if (b.title) { const h = document.createElement('h2'); h.textContent = b.title; sec.append(h); }
        String(b.body || '').split(/\n{2,}/).filter(Boolean).forEach(par => {
          const p = document.createElement('p'); p.textContent = par.trim(); p.style.whiteSpace = 'pre-line'; sec.append(p);
        });
        box.append(sec);
      });
    });
  }

  function paintAll(s) {
    const g = Object.assign({}, DEFAULT_GLOBAL, s.global || {});
    if (pageKey && pageKey !== 'studio' && pageKey !== 'admin') {
      const t = themeFor(s, pageKey);
      paintTheme(root, t);
      const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = t.bg;
    }
    root.style.setProperty('--reel-opacity', g.reel === false ? 0 : Math.max(0, Math.min(15, +g.reelOpacity || 0)) / 100);
    document.querySelectorAll('[data-text]').forEach(el => {
      if (!('def' in el.dataset)) el.dataset.def = el.textContent;
      const v = text(el.dataset.text, s);
      el.textContent = v || el.dataset.def;
    });
    document.querySelectorAll('.tagline').forEach(el => { el.textContent = g.footerText; });
    renderBrand(s);
    renderBlocks(s);
  }

  function apply(s) { settings = s || settings; if (document.body) paintAll(settings); else document.addEventListener('DOMContentLoaded', () => paintAll(settings), { once: true }); }

  // Colors from cache before first paint
  if (pageKey && pageKey !== 'studio' && pageKey !== 'admin') paintTheme(root, themeFor(settings, pageKey));

  const ready = new Promise(resolve => {
    const go = () => {
      paintAll(settings);
      if (!C.SCRIPT_URL || /^PASTE/.test(C.SCRIPT_URL)) return resolve(settings);
      fetch(`${C.SCRIPT_URL}?action=settings&event=${encodeURIComponent(event)}&t=${Math.floor(Date.now() / 20000)}`)
        .then(r => r.json())
        .then(d => {
          if (d && d.ok && !locked) {
            settings = { global: d.global || {}, pages: d.pages || {}, event: d.event || null };
            try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) {}
            paintAll(settings);
          }
        })
        .catch(() => {})
        .finally(() => resolve(settings));
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go, { once: true }); else go();
  });

  // The admin's live preview sends unsaved settings here.
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data || e.data.type !== 'site-preview') return;
    locked = true; settings = e.data.settings; paintAll(settings);
  });

  return {
    config: C, event, slugify, link, api, showTitle, PAGES, DEFAULT_THEME, DEFAULT_GLOBAL, onColor,
    ready, apply, themeFor, paintTheme,
    t: key => { const v = text(key); return v; },
    get settings() { return settings; }
  };
})();
