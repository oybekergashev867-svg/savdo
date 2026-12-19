/* UzGrape — kirish va ro'yxatdan o'tish (mijoz va admin sahifalari uchun umumiy) */
(function () {
  'use strict';
  const { html, mount, $, api, icon, grapeArt, session, withBusy, meta } = UG;
  const role = document.body.dataset.role;           // 'customer' | 'admin'
  const home = role === 'admin' ? '/admin.html' : '/account.html';

  mount($('#brand-mark'), UG.brandMark());
  $('#brand-mark svg').style.cssText = 'width:30px;height:30px';

  const perks = role === 'admin'
    ? [['chart', 'Tushum, hajm va faol shartnomalar'], ['warehouse', 'Ombor: kirdi-chiqdi jurnali'], ['trend', 'Uzumga talab darajasi va oylik/yillik hisobot']]
    : [['calendar', 'Yetib borish sanasi oldindan'], ['truck', 'Yo\'ldagi yukni bosqichma-bosqich kuzatish'], ['file', 'Invoice va Packing List bir tugmada']];
  mount($('#perks'), html`${perks.map(([ic, t]) => html`<li>${icon(ic, 18)}<span>${t}</span></li>`)}`);

  function safeNext() {
    const n = new URLSearchParams(location.search).get('next');
    return n && n.startsWith('/') && !n.startsWith('//') ? n : home;
  }

  // Allaqachon kirgan bo'lsa — to'g'ridan-to'g'ri panelga
  const existing = session(role).get();
  if (existing?.token) {
    api('/auth/me', { role, redirect: false }).then(() => { location.replace(safeNext()); }).catch(() => session(role).clear());
  }

  // Namuna uzum shingillari (faqat mijoz sahifasi)
  meta().then((M) => {
    if ($('#vines')) {
      const sample = [
        { id: 5, name: 'Nimrang', color_hex: '#a44a7a', shape: 'oval' },
        { id: 1, name: 'Husayni', color_hex: '#c9d86b', shape: 'long' },
        { id: 4, name: 'Toyfi', color_hex: '#d98aa6', shape: 'oval' },
      ];
      mount($('#vines'), html`${sample.map((v) => grapeArt(v))}`);
    }
    if ($('#countries')) $('#countries').innerHTML = M.countries.map((c) => `<option value="${UG.esc(c.name)}">`).join('');
    const demo = role === 'admin' ? M.demo_admin : M.demo_customer;
    if (demo) {
      const note = $('#demo-note');
      note.hidden = false;
      mount(note, html`Demo rejim. ${role === 'admin' ? 'Administrator' : 'Mijoz'}: <b>${demo.email}</b> / <b>${demo.password}</b><br><button type="button" id="fill-demo">Avtomatik to'ldirish</button>`);
      $('#fill-demo').addEventListener('click', () => { $('#l-email').value = demo.email; $('#l-pass').value = demo.password; $('#l-pass').focus(); });
    }
  }).catch(() => {});

  function showError(id, msg) { const el = $(id); el.textContent = msg; el.hidden = !msg; }

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('#l-error', '');
    const email = $('#l-email').value.trim(), password = $('#l-pass').value;
    if (!email || !password) { showError('#l-error', 'Email va parolni kiriting.'); return; }
    await withBusy(e.submitter || $('#login-form button[type=submit]'), async () => {
      try {
        const path = role === 'admin' ? '/auth/admin/login' : '/auth/login';
        const data = await api(path, { method: 'POST', body: { email, password } });
        session(role).set(data);
        location.href = safeNext();
      } catch (err) { showError('#l-error', err.message); }
    });
  });

  /* ---- ro'yxatdan o'tish (faqat mijoz) ---- */
  if (role === 'customer') {
    const setTab = (name) => {
      $('#login-form').hidden = name !== 'login';
      $('#register-form').hidden = name !== 'register';
      document.querySelector(`input[name=tab][value=${name}]`).checked = true;
      history.replaceState(null, '', name === 'register' ? '#register' : location.pathname + location.search);
    };
    $('#tabs').addEventListener('change', (e) => setTab(e.target.value));
    if (location.hash === '#register') setTab('register');

    $('#register-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      showError('#r-error', '');
      const body = {
        name: $('#r-name').value, company: $('#r-company').value, email: $('#r-email').value, phone: $('#r-phone').value,
        country: $('#r-country').value, password: $('#r-pass').value,
      };
      await withBusy(e.submitter || $('#register-form button[type=submit]'), async () => {
        try {
          const data = await api('/auth/register', { method: 'POST', body });
          session('customer').set(data);
          location.href = safeNext();
        } catch (err) { showError('#r-error', err.message); }
      });
    });
  }
})();
