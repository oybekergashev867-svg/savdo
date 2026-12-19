/* UzGrape — umumiy yordamchilar: API, sessiya, xavfsiz HTML, ikonkalar, uzum rasmlari, toast, modal */
(function () {
  'use strict';

  /* ------------------------------------------------------------ xavfsiz HTML */
  class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
  const raw = (s) => new Safe(String(s ?? ''));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  function part(v) {
    if (v instanceof Safe) return v.s;
    if (Array.isArray(v)) return v.map(part).join('');
    if (v === false || v === null || v === undefined) return '';
    return esc(v);
  }
  /** html`...` — interpolatsiyalar avtomatik escape qilinadi (XSS himoyasi). */
  function html(strings, ...vals) {
    let out = '';
    strings.forEach((s, i) => { out += s; if (i < vals.length) out += part(vals[i]); });
    return new Safe(out);
  }
  function mount(el, safe) { el.innerHTML = safe instanceof Safe ? safe.s : esc(safe); return el; }
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ------------------------------------------------------------ saqlash (try/catch) */
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private rejim */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };
  const session = (role) => ({
    key: `ug_${role}`,
    get() { return store.get(this.key); },
    set(data) { store.set(this.key, data); },
    clear() { store.del(this.key); },
  });
  const LOGIN_PAGE = { customer: '/login.html', admin: '/admin-login.html' };

  /* ------------------------------------------------------------ API */
  class ApiError extends Error {
    constructor(message, status, details) { super(message); this.status = status; this.details = details; }
  }
  async function api(path, { method = 'GET', body, role = null, redirect = true, raw: wantRaw = false } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (role) {
      const s = session(role).get();
      if (s?.token) headers.Authorization = `Bearer ${s.token}`;
    }
    let res;
    try {
      // config.js dagi UZGRAPE_API_BASE: frontend backenddan alohida joyda (masalan Vercel) turganda ishlatiladi
      const base = (window.UZGRAPE_API_BASE || '').replace(/\/$/, '');
      res = await fetch(`${base}/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch {
      throw new ApiError('Serverga ulanib bo\'lmadi. Internetni tekshirib, qayta urinib ko\'ring.', 0);
    }
    if (wantRaw) {
      if (!res.ok) throw new ApiError('Faylni yuklab bo\'lmadi', res.status);
      return res;
    }
    let data = null;
    try { data = await res.json(); } catch { /* bo'sh javob */ }
    if (!res.ok) {
      if (res.status === 401 && role && redirect) {
        session(role).clear();
        location.href = `${LOGIN_PAGE[role]}?next=${encodeURIComponent(location.pathname + location.hash)}`;
      }
      throw new ApiError(data?.error || 'So\'rov bajarilmadi', res.status, data?.details);
    }
    return data;
  }

  /* ------------------------------------------------------------ formatlash */
  const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyun', 'iyul', 'avg', 'sen', 'okt', 'noy', 'dek'];
  const fmt = {
    int: (n) => nf.format(n ?? 0),
    num: (n) => nf1.format(n ?? 0),
    usd: (n, d) => {
      n = Number(n ?? 0);
      const dec = d ?? (Math.abs(n) >= 1000 ? 0 : 2);
      return '$' + n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    },
    usd2: (n) => '$' + nf2.format(n ?? 0),
    kg: (n) => `${nf1.format(n ?? 0)} kg`,
    compact: (n) => {
      n = Number(n ?? 0); const a = Math.abs(n);
      if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M`;
      if (a >= 1e3) return `${(n / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, '')}K`;
      return String(Math.round(n));
    },
    pct: (n) => (n === null || n === undefined ? '—' : `${n > 0 ? '+' : ''}${nf1.format(n)}%`),
    date: (iso) => {
      if (!iso) return '—';
      const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + 'T00:00:00' : iso);
      return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    },
    dateShort: (iso) => {
      if (!iso) return '—';
      const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + 'T00:00:00' : iso);
      return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
    },
    dateTime: (iso) => {
      if (!iso) return '—';
      const d = new Date(iso);
      const p = (x) => String(x).padStart(2, '0');
      return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${p(d.getHours())}:${p(d.getMinutes())}`;
    },
    range: (a, b) => {
      if (!a) return '—';
      if (!b || a === b) return fmt.date(a);
      const da = new Date(a + 'T00:00:00'), db = new Date(b + 'T00:00:00');
      if (da.getMonth() === db.getMonth()) return `${da.getDate()}–${db.getDate()} ${MONTHS[db.getMonth()]} ${db.getFullYear()}`;
      return `${fmt.dateShort(a)} – ${fmt.date(b)}`;
    },
    ago: (iso) => {
      const s = (Date.now() - new Date(iso).getTime()) / 1000;
      if (s < 90) return 'hozirgina';
      if (s < 3600) return `${Math.round(s / 60)} daqiqa oldin`;
      if (s < 86400) return `${Math.round(s / 3600)} soat oldin`;
      return `${Math.round(s / 86400)} kun oldin`;
    },
  };

  /* ------------------------------------------------------------ ikonkalar */
  const ICONS = {
    grape: '<circle cx="9" cy="9" r="3"/><circle cx="15" cy="9" r="3"/><circle cx="12" cy="14.5" r="3"/><path d="M12 6.5C12 4 13 3 15 2.5"/>',
    truck: '<path d="M2 6h11v10H2z"/><path d="M13 9h4.5L21 12.5V16h-8z"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
    plane: '<path d="M10.5 13.5L3 11l1.5-2 8 .8L17 5.5c1-1 2.5-1.2 3-.7s.3 2-.7 3l-4.3 4.5.8 8-2 1.5-2.5-7.5-3.3 3.2-1.2-2.5z"/>',
    box: '<path d="M3 7.5L12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5l9 4.5 9-4.5M12 12v9"/>',
    pallet: '<rect x="3" y="4" width="18" height="9" rx="1"/><path d="M3 17h18M6 13v4M12 13v4M18 13v4M3 20h18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    check: '<path d="M4 12.5l5 5L20 6.5"/>',
    checkc: '<circle cx="12" cy="12" r="9"/><path d="M7.5 12.5l3 3 6-6.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-3.5 3-5.5 6.5-5.5s6 2 6.5 5.5"/><path d="M16 4.8a3.5 3.5 0 010 6.4M18 14.8c2 .6 3.2 2.4 3.5 5"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.6-4 3.6-6.5 8-6.5s7.4 2.5 8 6.5"/>',
    warehouse: '<path d="M3 21V9l9-5 9 5v12"/><path d="M8 21v-7h8v7M8 17.5h8"/>',
    file: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>',
    print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
    download: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M4 20h16"/>',
    logout: '<path d="M9 4H5v16h4M15 8l4 4-4 4M19 12H9"/>',
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 005 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    dollar: '<path d="M12 3v18M16.5 7.5C16 6 14.3 5 12 5c-2.5 0-4.2 1.2-4.2 3.2 0 4.4 8.7 2.2 8.7 6.6 0 2-1.8 3.2-4.5 3.2-2.4 0-4.2-1-4.8-2.8"/>',
    scale: '<path d="M12 4v16M6 20h12M5 8h14M5 8l-3 7a3.5 3.5 0 006 0zM19 8l-3 7a3.5 3.5 0 006 0z"/>',
    alert: '<path d="M12 3.5L2.5 20h19z"/><path d="M12 10v5M12 17.5v.01"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    arrowup: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    arrowdown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    refresh: '<path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/>',
    thermo: '<path d="M10 14.5V5a2 2 0 114 0v9.5a4 4 0 11-4 0z"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    flag: '<path d="M5 21V4M5 4h12l-2 4 2 4H5"/>',
    package: '<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    map: '<path d="M9 4L3 6.5v13L9 17l6 3 6-2.5v-13L15 7z"/><path d="M9 4v13M15 7v13"/>',
    lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/>',
  };
  function icon(name, size = 18, cls = '') {
    return raw(`<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`);
  }

  const STATUS_ICON = { new: 'file', packing: 'package', customs: 'shield', in_transit: 'truck', delivered: 'checkc', cancelled: 'x' };
  const STATUS_LABEL = { new: 'Qabul qilindi', packing: 'Qadoqlanmoqda', customs: 'Bojxona rasmiylashtiruvi', in_transit: "Yo'lda", delivered: 'Yetkazildi', cancelled: 'Bekor qilindi' };
  const PAY_LABEL = { pending: 'Kutilmoqda', partial: "Qisman to'langan", paid: "To'langan" };
  function statusBadge(status, label) {
    return html`<span class="badge badge-${status}">${icon(STATUS_ICON[status] || 'clock', 14)}${label || STATUS_LABEL[status] || status}</span>`;
  }
  function payBadge(status, label) {
    return html`<span class="badge badge-${status}">${label || PAY_LABEL[status] || status}</span>`;
  }

  /* ------------------------------------------------------------ uzum rasmi (SVG) */
  function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function mix(hex, other, t) {
    const a = hexToRgb(hex), b = hexToRgb(other);
    return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }
  function rng(seed) { let s = (seed * 9301 + 49297) % 233280; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; }
  let artCounter = 0;

  /** Har bir nav uchun: rangi, shakli (round/oval/long) bo'yicha chiziladigan shingil. */
  function grapeArt(v, { stem = true, leaf = true } = {}) {
    const id = `gr${++artCounter}`;
    const base = v.color_hex || '#7b4a8a';
    const R = rng((v.id || 1) * 17 + (v.name || '').length);
    const cfg = { round: { rows: 6, max: 6, d: 27, p: 0.75 }, oval: { rows: 7, max: 5, d: 33, p: 0.95 }, long: { rows: 9, max: 4, d: 31, p: 1.15 } }[v.shape] || { rows: 7, max: 5, d: 32, p: 0.95 };
    const berries = [];
    const dy = cfg.d * 0.8;
    for (let i = 0; i < cfg.rows; i++) {
      const t = cfg.rows === 1 ? 0 : i / (cfg.rows - 1);
      const count = Math.max(1, Math.round(cfg.max - (cfg.max - 1) * Math.pow(t, cfg.p)));
      const rowW = (count - 1) * cfg.d * 0.9;
      for (let j = 0; j < count; j++) {
        const x = 100 - rowW / 2 + j * cfg.d * 0.9 + (R() - 0.5) * 3 + (i % 2 ? 2 : -2);
        const y = 52 + i * dy + (R() - 0.5) * 3;
        const r = cfg.d / 2 * (0.9 + R() * 0.16) * (1 - t * 0.08);
        berries.push({ x, y, r, hl: R() });
      }
    }
    const light = mix(base, '#ffffff', 0.5), dark = mix(base, '#1a0a24', 0.42);
    const defs = `<radialGradient id="${id}" cx="32%" cy="28%" r="78%"><stop offset="0" stop-color="${light}"/><stop offset="0.55" stop-color="${base}"/><stop offset="1" stop-color="${dark}"/></radialGradient>`;
    const circles = berries.map((b) =>
      `<circle cx="${b.x.toFixed(1)}" cy="${b.y.toFixed(1)}" r="${b.r.toFixed(1)}" fill="url(#${id})"/>` +
      `<ellipse cx="${(b.x - b.r * 0.35).toFixed(1)}" cy="${(b.y - b.r * 0.42).toFixed(1)}" rx="${(b.r * 0.34).toFixed(1)}" ry="${(b.r * 0.2).toFixed(1)}" fill="#fff" opacity="${(0.28 + b.hl * 0.2).toFixed(2)}" transform="rotate(-30 ${(b.x - b.r * 0.35).toFixed(1)} ${(b.y - b.r * 0.42).toFixed(1)})"/>`
    ).join('');
    const stemSvg = stem ? `<path d="M100 54 C100 38 98 28 94 16" stroke="#6b5a3a" stroke-width="5" stroke-linecap="round" fill="none"/>` : '';
    const leafSvg = leaf ? `<path d="M96 22 C78 10 58 14 52 30 C68 38 88 36 96 22Z" fill="#3f8a54"/><path d="M96 22 C84 22 68 26 56 30" stroke="#2f6e42" stroke-width="1.5" fill="none"/>` : '';
    return raw(`<svg class="grape" viewBox="0 0 200 280" role="img" aria-label="${esc(v.name)} uzumi"><defs>${defs}</defs>${stemSvg}${leafSvg}${circles}</svg>`);
  }

  function brandMark() {
    return raw('<svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="10" cy="14" r="5.2" fill="#5b3a9a"/><circle cx="21.5" cy="14" r="5.2" fill="#7a58b8"/><circle cx="15.8" cy="22" r="5.2" fill="#d6678f"/><path d="M16 9.5C16 6 17.5 4 21 3" stroke="#1f9d6b" stroke-width="2.4" stroke-linecap="round" fill="none"/><circle cx="8.4" cy="12.2" r="1.3" fill="#fff" opacity=".5"/><circle cx="19.9" cy="12.2" r="1.3" fill="#fff" opacity=".5"/><circle cx="14.2" cy="20.2" r="1.3" fill="#fff" opacity=".5"/></svg>');
  }

  /* ------------------------------------------------------------ toast va modal */
  function toast(message, type = 'info', ms = 4200) {
    let box = $('.toasts');
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    mount(el, html`${icon(type === 'error' ? 'alert' : type === 'success' ? 'checkc' : 'check', 18)}<span>${message}</span>`);
    box.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }

  function modal(contentSafe, { wide = false, onClose } = {}) {
    const back = document.createElement('div');
    back.className = 'modal-backdrop';
    const box = document.createElement('div');
    box.className = `modal${wide ? ' wide' : ''}`;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    mount(box, contentSafe);
    back.appendChild(box);
    const previous = document.activeElement;
    const close = () => { back.remove(); document.removeEventListener('keydown', onKey); previous?.focus?.(); onClose?.(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    document.addEventListener('keydown', onKey);
    box.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
    document.body.appendChild(back);
    const first = $('input, select, textarea, button:not([data-close])', box);
    (first || box).focus?.();
    return { el: box, close };
  }

  function confirmDialog(title, text, okLabel = 'Tasdiqlash', danger = false) {
    return new Promise((resolve) => {
      let answered = false;
      const m = modal(html`
        <div class="modal-head"><h3>${title}</h3></div>
        <p class="ink-2">${text}</p>
        <div class="row" style="justify-content:flex-end;margin-top:22px">
          <button class="btn btn-ghost" data-close>Bekor qilish</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${okLabel}</button>
        </div>`, { onClose: () => { if (!answered) resolve(false); } });
      $('[data-ok]', m.el).addEventListener('click', () => { answered = true; resolve(true); m.close(); });
    });
  }

  async function withBusy(btn, fn) {
    if (btn.disabled) return;
    const html0 = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>';
    try { return await fn(); } finally { btn.disabled = false; btn.innerHTML = html0; }
  }

  const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  /* ------------------------------------------------------------ ma'lumotnoma (meta) */
  let metaPromise;
  const meta = () => (metaPromise ||= api('/meta'));

  function renderHeader(active) {
    const host = $('#site-header');
    if (!host) return;
    const cs = session('customer').get();
    mount(host, html`
      <div class="wrap nav">
        <a class="brand" href="/" aria-label="UzGrape bosh sahifa">${brandMark()}<span>UzGrape</span></a>
        <nav class="nav-links" id="nav-links" aria-label="Asosiy">
          <a href="/#katalog">Uzum navlari</a>
          <a href="/#kalkulyator">Narx kalkulyatori</a>
          <a href="/#yetkazish">Yetkazish</a>
          <a href="/#kuzatish">Buyurtmani kuzatish</a>
        </nav>
        <div class="nav-actions">
          <a class="btn btn-ghost btn-sm hide-sm" href="/admin-login.html">${icon('lock', 15)}Admin panel</a>
          ${cs ? html`<a class="btn btn-primary btn-sm" href="/account.html">Mening panelim</a>`
               : html`<a class="btn btn-primary btn-sm" href="/login.html">Mijoz paneli</a>`}
          <button class="btn btn-ghost btn-icon nav-toggle" id="nav-toggle" aria-label="Menyu" aria-expanded="false" aria-controls="nav-links">${icon('menu', 20)}</button>
        </div>
      </div>`);
    const toggle = $('#nav-toggle'), links = $('#nav-links');
    toggle.addEventListener('click', () => { const open = links.classList.toggle('open'); toggle.setAttribute('aria-expanded', open); });
    links.addEventListener('click', (e) => { if (e.target.tagName === 'A') links.classList.remove('open'); });
    const onScroll = () => host.classList.toggle('scrolled', window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  window.UG = { Safe, raw, esc, html, mount, $, $$, store, session, api, ApiError, fmt, icon, statusBadge, payBadge, grapeArt, brandMark, mix, toast, modal, confirmDialog, withBusy, debounce, meta, renderHeader, STATUS_LABEL, PAY_LABEL };
})();
